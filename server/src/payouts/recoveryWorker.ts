import { randomUUID } from 'node:crypto';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { transaction } from '../db.js';
import { operationalMetrics } from '../operations/metrics.js';
import { applyOutcome, payoutProviderFeeMinor, payoutStatusFromProvider, payoutStatusMatchesIntent, type PayoutStatus } from './routes.js';
import { OneKhusaPayoutProvider, type OneKhusaPayoutStatus } from './oneKhusaPayoutProvider.js';

type RecoveryRow = Record<string, any> & { id: string; provider_transaction_reference: string | null; source_reference_number: string; requested_at: string; status: PayoutStatus; recovery_attempt_count: number };

/** Reconciles existing OneKhusa payout intents using inquiry-only calls. It never submits or approves a payout. */
export class OneKhusaPayoutRecoveryWorker {
  private running = false;
  private stopped = false;
  constructor(private readonly db: Db, private readonly config: Config, private readonly provider: Pick<OneKhusaPayoutProvider,'getPayout'|'findPayouts'>, private readonly batchSize = 10, private readonly leaseSeconds = 60) {}

  stop() { this.stopped = true; }
  async drain() { while (this.running) await new Promise(resolve => setTimeout(resolve, 10)); }

  async tick() {
    if (this.running || this.stopped) return;
    this.running = true;
    const token = randomUUID();
    try {
      const rows = await transaction(this.db, async client => (await client.query<RecoveryRow>(`WITH candidates AS (
          SELECT id FROM payouts WHERE status IN ('SUBMITTING','PROCESSING','UNCERTAIN','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL')
            AND recovery_next_at<=now() AND (recovery_lease_until IS NULL OR recovery_lease_until<=now())
          ORDER BY recovery_next_at,updated_at,id FOR UPDATE SKIP LOCKED LIMIT $1
        ) UPDATE payouts p SET recovery_lease_token=$2,recovery_lease_until=now()+($3::text||' seconds')::interval,
          recovery_attempt_count=p.recovery_attempt_count+1 FROM candidates c WHERE p.id=c.id RETURNING p.*`,[this.batchSize,token,this.leaseSeconds])).rows);
      for (const row of rows) {
        if (this.stopped) break;
        await this.reconcile(row,token);
      }
      if (rows.length) operationalMetrics.increment('worker_jobs_total',{worker:'onekhusa_payout_recovery',outcome:'CLAIMED'},rows.length);
    } finally { this.running = false; }
  }

  private async reconcile(row: RecoveryRow, token: string) {
    let outcome: 'RECONCILED'|'NO_MATCH'|'CONFLICT'|'ERROR' = 'ERROR';
    let errorCode: string | null = null;
    try {
      const date = new Date(row.requested_at).toISOString().slice(0,10);
      const matches = row.provider_transaction_reference
        ? [await this.provider.getPayout(row.provider_transaction_reference)]
        : await this.provider.findPayouts(row.source_reference_number,date);
      if (!matches.length) { outcome='NO_MATCH'; errorCode='PROVIDER_RECORD_NOT_YET_VISIBLE'; return; }
      if (matches.length !== 1) { outcome='CONFLICT'; errorCode='PROVIDER_MATCH_AMBIGUOUS'; return; }
      const status: OneKhusaPayoutStatus = matches[0]!;
      if ((row.provider_transaction_reference && status.transactionReferenceNumber!==row.provider_transaction_reference) || !payoutStatusMatchesIntent(status,row,this.config)) {
        outcome='CONFLICT'; errorCode='PROVIDER_DATA_CONFLICT'; return;
      }
      const next=payoutStatusFromProvider(status,this.config.ONEKHUSA_PAYOUT_AUTH_LEVEL!,Boolean(row.reviewed_by));
      if (next===row.status && row.provider_transaction_reference===status.transactionReferenceNumber) {
        outcome='RECONCILED';
        return;
      }
      const applied=await applyOutcome(this.db,row,next,{
        providerTransactionReference:status.transactionReferenceNumber,
        providerStatusCode:status.transactionStatusCode,
        providerResponseCode:status.responseCode??null,
        providerFeeMinor:payoutProviderFeeMinor(status.transactionFee,next==='SUCCEEDED'),
      },null,token);
      if(!applied){outcome='CONFLICT';errorCode='RECOVERY_LEASE_LOST';return;}
      outcome='RECONCILED';
    } catch {
      outcome='ERROR'; errorCode='PROVIDER_INQUIRY_FAILED';
    } finally {
      const delaySeconds=Math.min(900,15*2**Math.min(row.recovery_attempt_count,6));
      await this.db.query(`UPDATE payouts SET recovery_lease_token=NULL,recovery_lease_until=NULL,
        recovery_next_at=now()+($1::text||' seconds')::interval,recovery_last_error=$2
        WHERE id=$3 AND recovery_lease_token=$4`,[delaySeconds,errorCode,row.id,token]);
      operationalMetrics.increment('worker_jobs_total',{worker:'onekhusa_payout_recovery',outcome});
    }
  }
}
