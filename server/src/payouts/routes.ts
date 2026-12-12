import { createHash, createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { transaction } from '../db.js';
import { reservePayout, releasePayoutReservation, settlePayout, reversePayoutSettlement } from '../ledger/ledgerService.js';
import { operationalMetrics } from '../operations/metrics.js';
import { rateLimit, type RateLimitStore } from '../rateLimit.js';
import { apiError, authenticateSessionOrApiKey, newId, requirePermission, requireSession, requireStaffPermission } from '../security.js';
import { encryptSecret, decryptSecret } from '../developer/webhookSecurity.js';
import { OneKhusaPayoutError, OneKhusaPayoutProvider, type OneKhusaPayoutStatus, type OneKhusaPayoutWebhook } from './oneKhusaPayoutProvider.js';

const page = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) });
const idempotencyKey = z.string().min(8).max(128);
const payoutBody = z.object({
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  merchantFeeMinor: z.string().regex(/^\d{1,16}$/).optional(),
  currency: z.literal('MWK'),
  connectorId: z.number().int().positive(),
  beneficiaryId: z.string().min(1).max(100).optional(),
  beneficiaryName: z.string().trim().min(2).max(120).optional(),
  beneficiaryAccountNumber: z.string().trim().min(5).max(40).regex(/^[A-Za-z0-9+./ -]+$/).optional(),
  description: z.string().trim().min(3).max(120),
}).strict().superRefine((value,ctx)=>{
  if(value.beneficiaryId && (value.beneficiaryName || value.beneficiaryAccountNumber)) ctx.addIssue({code:'custom',message:'Choose a saved beneficiary or enter beneficiary details.',path:['beneficiaryId']});
  if(!value.beneficiaryId && (!value.beneficiaryName || !value.beneficiaryAccountNumber)) ctx.addIssue({code:'custom',message:'Beneficiary details are required.',path:['beneficiaryName']});
});

export type PayoutStatus = 'PENDING_APPROVAL'|'SUBMITTING'|'PROVIDER_PENDING_REVIEW'|'PROVIDER_PENDING_APPROVAL'|'PROCESSING'|'UNCERTAIN'|'SUCCEEDED'|'FAILED'|'REJECTED'|'REVERSED';
class PayoutError extends Error { constructor(readonly code: string, message: string, readonly statusCode: number) { super(message); } }

function connectors(config: Config): Array<{ id: number; label: string; type: 'MOBILE_MONEY'|'BANK' }> {
  if (!config.ONEKHUSA_PAYOUTS_ENABLED) return [];
  return JSON.parse(config.ONEKHUSA_PAYOUT_CONNECTORS_JSON);
}
function moneyMinor(value: number): bigint | null {
  if (!Number.isFinite(value) || value < 0) return null;
  const text = String(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [units, decimals = ''] = text.split('.');
  const minor = BigInt(units!) * 100n + BigInt((decimals + '00').slice(0,2));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? minor : null;
}
export function payoutProviderFeeMinor(value: number|undefined, required: boolean): string|null {
  if(value===undefined){if(required)throw new PayoutError('PAYOUT_PROVIDER_FEE_MISSING','OneKhusa did not return a provider fee for the successful payout.',409);return null;}
  const amount=moneyMinor(value);
  if(amount===null)throw new PayoutError('PAYOUT_PROVIDER_FEE_INVALID','OneKhusa returned a provider fee outside MWK precision.',409);
  return amount.toString();
}
function sourceReference(id: string) { return `GP${createHash('sha256').update(id).digest('hex').slice(0,22).toUpperCase()}`; }
function providerKey(reference: string, operation: string) { return `giantpay-${createHash('sha256').update(`${reference}:${operation}`).digest('hex').slice(0,40)}`; }
function maskAccount(value: string) { const digits = value.replace(/\D/g,''); return `••••${digits.slice(-4)}`; }
function view(row: any) {
  return {
    id: row.id, reference: row.reference, provider: row.provider, providerTransactionReference: row.provider_transaction_reference,
    amount: { amountMinor: Number(row.amount_minor), currency: row.currency }, merchantFeeQuote: { amountMinor: Number(row.merchant_fee_minor??0), currency: row.currency },
    totalDebitQuote: { amountMinor: Number(BigInt(row.amount_minor)+BigInt(row.merchant_fee_minor??0)), currency: row.currency },
    merchantFeeCharged: { amountMinor: row.status==='SUCCEEDED'?Number(row.merchant_fee_minor??0):0, currency: row.currency },
    providerFeeDeductionRule: row.provider_fee_deduction_rule,
    providerFee: ['SUCCEEDED','REVERSED'].includes(row.status) ? { amountMinor: Number(row.provider_fee_minor), currency: row.currency } : null,
    connectorId: Number(row.connector_id), connectorType: row.connector_type, beneficiaryName: row.beneficiary_name,
    beneficiaryAccountNumber: row.beneficiary_account_masked, description: row.description, status: row.status,
    providerResponseCode: row.provider_response_code, providerStatusCode: row.provider_status_code,
    failureCode: row.failure_code, requestedAt: row.requested_at, updatedAt: row.updated_at, completedAt: row.completed_at,
  };
}
function event(c: any, payout: any, actorId: string | null, type: string, from: string | null, to: string, detail: object = {}) {
  return c.query('INSERT INTO payout_events(id,payout_id,merchant_id,actor_id,event_type,from_status,to_status,detail) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[newId('pev'),payout.id,payout.merchant_id,actorId,type,from,to,detail]);
}
async function audit(c: any, payout: any, actorId: string | null, action: string, metadata: object = {}) {
  return c.query('INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,\'payout\',$5,$6)',[newId('aud'),actorId,payout.merchant_id,action,payout.id,metadata]);
}
async function outbox(c: any, payout: any, type: string) {
  return c.query('INSERT INTO outbox_events(id,event_type,aggregate_type,aggregate_id,payload,deduplication_key) VALUES($1,$2,\'payout\',$3,$4,$5) ON CONFLICT(deduplication_key) DO NOTHING',[newId('obx'),type,payout.id,{ payoutId:payout.id, payoutReference:payout.reference, merchantId:payout.merchant_id, amountMinor:String(payout.amount_minor), currency:payout.currency },`${type}:${payout.id}`]);
}
async function transition(c: any, payout: any, actorId: string | null, status: PayoutStatus, type: string, detail: object = {}, fields: Record<string,unknown> = {}) {
  const updated = (await c.query(`UPDATE payouts SET status=$1,updated_at=now(),version=version+1,
      completed_at=CASE WHEN $1 IN ('SUCCEEDED','FAILED','REJECTED','REVERSED') THEN coalesce(completed_at,now()) ELSE completed_at END,
      provider_response_code=coalesce($2,provider_response_code),provider_status_code=coalesce($3,provider_status_code),
      failure_code=$4,provider_transaction_reference=coalesce($5,provider_transaction_reference),
      approved_by=coalesce($6,approved_by),reviewed_by=coalesce($7,reviewed_by),provider_approved_by=coalesce($8,provider_approved_by),
      provider_fee_minor=coalesce($9,provider_fee_minor)
    WHERE id=$10 RETURNING *`,[status,fields.providerResponseCode??null,fields.providerStatusCode??null,fields.failureCode??null,fields.providerTransactionReference??null,fields.approvedBy??null,fields.reviewedBy??null,fields.providerApprovedBy??null,fields.providerFeeMinor??null,payout.id])).rows[0];
  await event(c,updated,actorId,type,payout.status,status,detail);
  await audit(c,updated,actorId,type.toUpperCase(),{status,provider:updated.provider,...detail});
  if (['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(status)) await outbox(c,updated,`payout.${status.toLowerCase()}`);
  else if (status==='PROCESSING') await outbox(c,updated,'payout.processing');
  return updated;
}
function fail(reply: FastifyReply, request: FastifyRequest, error: unknown) {
  if (error instanceof PayoutError) return reply.code(error.statusCode).send(apiError(request,error.code,error.message));
  if (error instanceof OneKhusaPayoutError) return reply.code(error.definiteRejection ? 422 : 503).send(apiError(request,error.definiteRejection?'PAYOUT_PROVIDER_REJECTED':'PAYOUT_OUTCOME_UNKNOWN',error.definiteRejection?error.message:'The provider outcome is not confirmed. Refresh status before taking further action.'));
  return reply.code(500).send(apiError(request,'PAYOUT_OPERATION_FAILED','The payout operation could not be completed.'));
}
export function payoutStatusFromProvider(status: OneKhusaPayoutStatus, authLevel: number, reviewed: boolean): PayoutStatus {
  switch (status.transactionStatusCode) {
    case 'S': return 'SUCCEEDED';
    case 'F': return 'FAILED';
    case 'R': return 'REVERSED';
    case 'X': case 'C': return 'REJECTED';
    case 'D': return 'PROCESSING';
    case 'P': return authLevel === 6 ? reviewed ? 'PROVIDER_PENDING_APPROVAL' : 'PROVIDER_PENDING_REVIEW' : authLevel === 4 ? 'PROVIDER_PENDING_APPROVAL' : 'PROCESSING';
    case 'T': return 'PROCESSING';
    default: return 'UNCERTAIN';
  }
}
export function payoutStatusMatchesIntent(status: OneKhusaPayoutStatus, payout: any, config: Config) {
  const amount=moneyMinor(status.transactionAmount??status.amountSent??-1),currency=status.sourceCurrencyCode??status.currencyCode;
  return amount===BigInt(payout.amount_minor) && currency===payout.currency && status.sourceReferenceNumber===payout.source_reference_number &&
    (!status.merchantAccountNumber||String(status.merchantAccountNumber)===String(config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER)) &&
    (!status.beneficiaryAccountNumber||String(status.beneficiaryAccountNumber)===decryptSecret(payout.beneficiary_account_ciphertext,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!));
}
export async function registerPayoutRoutes(app: FastifyInstance, config: Config, db: Db, limits: RateLimitStore, provider: OneKhusaPayoutProvider | null) {
  const auth = authenticateSessionOrApiKey(db,config.PASSWORD_PEPPER,limits,config);
  const sessionOnly = async (r: FastifyRequest, p: FastifyReply) => { requireSession(r,p); };
  const platformRead = requireStaffPermission(db,config,'platform.payouts.read');
  const authSecrets = {
    'payout.success': config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS,
    'payout.failed': config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_FAILED,
    'payout.reversed': config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_REVERSED,
  };
  const enabled = (r: FastifyRequest, p: FastifyReply) => {
    if (!config.ONEKHUSA_PAYOUTS_ENABLED || !provider || !config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY)
      return p.code(503).send(apiError(r,'PAYOUTS_DISABLED','OneKhusa sandbox payouts are not enabled for this environment.'));
  };
  const limiter = (key: string, max: number) => rateLimit(limits,config,key,max,60,r=>`${r.actor?.merchantId??r.ip}:${r.actor?.id??'anon'}`);

  app.get('/v1/payouts/capabilities',{preHandler:[auth,requirePermission('payouts:read')]},async(r,p)=>{
    if (enabled(r,p)) return;
    return { provider:'onekhusa', environment:'sandbox', currency:'MWK', authLevel:config.ONEKHUSA_PAYOUT_AUTH_LEVEL!, providerFeeDeductionRule:config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE!, connectors:connectors(config).map(({id,label,type})=>({id,label,type})), amountLimitMinor:config.ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR!, dailyLimitMinor:config.ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR!, merchantFeeBasisPoints:config.PAYOUT_MERCHANT_FEE_BPS!, merchantFeeFixedMinor:config.PAYOUT_MERCHANT_FEE_FIXED_MINOR! };
  });

  app.post('/v1/payouts/quote',{preHandler:[auth,requirePermission('payouts:request'),limiter('payout-quote',30)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const body=z.object({amountMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),currency:z.literal('MWK'),connectorId:z.number().int().positive()}).strict().parse(r.body);
      const connector=connectors(config).find(x=>x.id===body.connectorId);
      if(!connector)throw new PayoutError('PAYOUT_CONNECTOR_UNAVAILABLE','This payout connector is not enabled for the configured OneKhusa sandbox account.',422);
      if(body.amountMinor>config.ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR!)throw new PayoutError('PAYOUT_LIMIT_EXCEEDED','The payout amount exceeds the configured transaction limit.',422);
      const rawFee=BigInt(body.amountMinor)*BigInt(config.PAYOUT_MERCHANT_FEE_BPS!);
      const merchantFeeMinor=(rawFee+5000n)/10000n+BigInt(config.PAYOUT_MERCHANT_FEE_FIXED_MINOR!);
      const transactionAmount=body.amountMinor/100;
      const providerQuote=await provider!.calculatePayoutFee(connector.type==='BANK'?'MBA':'MMW',transactionAmount);
      const components={
        convenienceFeeMinor:moneyMinor(providerQuote.convenienceFeeAmount)?.toString(),
        transactionFeeMinor:moneyMinor(providerQuote.transactionFeeAmount)?.toString(),
        merchantFeeMinor:moneyMinor(providerQuote.merchantFeeAmount)?.toString(),
        governmentLevyMinor:moneyMinor(providerQuote.governmentLevyFeeAmount)?.toString(),
        totalBeforeVatMinor:moneyMinor(providerQuote.totalFeeBeforeVat)?.toString(),
        vatMinor:moneyMinor(providerQuote.vatAmount)?.toString(),
        totalMinor:moneyMinor(providerQuote.netFeeAmount)?.toString(),
      };
      if(Object.values(components).some(x=>x===undefined))throw new OneKhusaPayoutError('OneKhusa returned a fee amount outside MWK precision.');
      const providerFeeMinor=BigInt(components.totalMinor!);
      if(config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE==='CC'&&providerFeeMinor>=BigInt(body.amountMinor))throw new PayoutError('PAYOUT_PROVIDER_FEE_EXCEEDS_AMOUNT','The configured provider fee would leave no positive amount for the beneficiary.',422);
      return {currency:'MWK',amountMinor:body.amountMinor,merchantChargeMinor:merchantFeeMinor.toString(),estimatedTotalDebitMinor:(BigInt(body.amountMinor)+merchantFeeMinor).toString(),providerFeeDeductionRule:config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE,estimatedBeneficiaryAmountMinor:(BigInt(body.amountMinor)-(config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE==='CC'?providerFeeMinor:0n)).toString(),providerFeeEstimate:{...components},providerQuoteIsEstimate:true};
    }catch(e){return fail(p,r,e);}
  });

  app.get('/v1/payouts/balance',{preHandler:[auth,requirePermission('payouts:read')]},async(r,p)=>{
    if(enabled(r,p))return;
    const result=await db.query(`WITH balances AS (
        SELECT a.code,coalesce(sum(CASE j.direction WHEN 'CREDIT' THEN j.amount_minor ELSE -j.amount_minor END),0)::text balance
        FROM ledger_accounts a LEFT JOIN journal_postings j ON j.account_id=a.id
        WHERE a.owner_type='MERCHANT' AND a.merchant_id=$1 AND a.currency='MWK' AND a.code IN ('MERCHANT_PAYABLE','MERCHANT_PAYOUT_PENDING') GROUP BY a.code
      ), expected AS (
        SELECT coalesce(sum(amount_minor+merchant_fee_minor),0)::text pending FROM payouts
        WHERE merchant_id=$1 AND status IN ('PENDING_APPROVAL','SUBMITTING','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL','PROCESSING','UNCERTAIN')
      ) SELECT coalesce((SELECT balance FROM balances WHERE code='MERCHANT_PAYABLE'),'0') available,
        coalesce((SELECT balance FROM balances WHERE code='MERCHANT_PAYOUT_PENDING'),'0') ledgerPending,
        expected.pending, (coalesce((SELECT balance FROM balances WHERE code='MERCHANT_PAYOUT_PENDING'),'0')=expected.pending) reconciled FROM expected`,[r.actor!.merchantId]);
    return {currency:'MWK',availableMinor:result.rows[0].available,reservedMinor:result.rows[0].ledgerpending,expectedReservedMinor:result.rows[0].pending,reconciled:result.rows[0].reconciled};
  });

  app.get('/v1/payouts/beneficiaries',{preHandler:[auth,sessionOnly,requirePermission('payouts:request')]},async(r,p)=>{
    if(enabled(r,p))return;
    const result=await db.query(`SELECT id,connector_id "connectorId",connector_type "connectorType",beneficiary_name "beneficiaryName",account_masked "accountNumber",created_at "createdAt"
      FROM payout_beneficiaries WHERE merchant_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC,id`,[r.actor!.merchantId]);
    return {data:result.rows};
  });

  app.post('/v1/payouts/beneficiaries',{preHandler:[auth,sessionOnly,requirePermission('payouts:request'),limiter('payout-beneficiary-create',20)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const body=z.object({connectorId:z.number().int().positive(),beneficiaryName:z.string().trim().min(2).max(120),beneficiaryAccountNumber:z.string().trim().min(5).max(40).regex(/^[A-Za-z0-9+./ -]+$/)}).strict().parse(r.body);
      const connector=connectors(config).find(x=>x.id===body.connectorId);
      if(!connector)throw new PayoutError('PAYOUT_CONNECTOR_UNAVAILABLE','This payout connector is not enabled for the configured OneKhusa sandbox account.',422);
      const fingerprint=createHmac('sha256',config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!).update(`${body.connectorId}:${body.beneficiaryAccountNumber.replace(/[\s-]/g,'').toLowerCase()}`).digest('hex');
      const actorId=r.actor!.id;
      const result=await transaction(db,async c=>{
        const row=(await c.query(`INSERT INTO payout_beneficiaries(id,merchant_id,connector_id,connector_type,beneficiary_name,account_ciphertext,account_fingerprint,account_masked,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(merchant_id,connector_id,account_fingerprint) DO UPDATE SET beneficiary_name=excluded.beneficiary_name,deleted_at=NULL,updated_at=now()
          RETURNING id,connector_id "connectorId",connector_type "connectorType",beneficiary_name "beneficiaryName",account_masked "accountNumber",created_at "createdAt"`,
          [newId('pbn'),r.actor!.merchantId,body.connectorId,connector.type,body.beneficiaryName,encryptSecret(body.beneficiaryAccountNumber,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!),fingerprint,maskAccount(body.beneficiaryAccountNumber),actorId])).rows[0];
        await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'PAYOUT_BENEFICIARY_SAVED','payout_beneficiary',$4,$5)`,[newId('aud'),actorId,r.actor!.merchantId,row.id,{connectorId:body.connectorId,accountMasked:row.accountNumber}]);
        return row;
      });
      return p.code(201).send(result);
    }catch(e){return fail(p,r,e);}
  });

  app.delete('/v1/payouts/beneficiaries/:id',{preHandler:[auth,sessionOnly,requirePermission('payouts:request'),limiter('payout-beneficiary-delete',20)]},async(r,p)=>{
    if(enabled(r,p))return;
    const id=z.string().min(1).max(100).parse((r.params as any).id);
    const removed=await transaction(db,async c=>{
      const result=await c.query(`UPDATE payout_beneficiaries SET deleted_at=coalesce(deleted_at,now()),updated_at=now() WHERE id=$1 AND merchant_id=$2 AND deleted_at IS NULL RETURNING id`,[id,r.actor!.merchantId]);
      if(!result.rowCount)return false;
      await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'PAYOUT_BENEFICIARY_REMOVED','payout_beneficiary',$4,'{}')`,[newId('aud'),r.actor!.id,r.actor!.merchantId,id]);
      return true;
    });
    if(!removed)return p.code(404).send(apiError(r,'PAYOUT_BENEFICIARY_NOT_FOUND','Saved beneficiary was not found.'));
    return p.code(204).send();
  });

  app.post('/v1/payouts',{preHandler:[auth,requirePermission('payouts:request'),limiter('payout-create',20)]},async(r,p)=>{
    if (enabled(r,p)) return;
    try {
      const body=payoutBody.parse(r.body), key=idempotencyKey.parse(r.headers['idempotency-key']);
      const connector=connectors(config).find(x=>x.id===body.connectorId);
      if (!connector) throw new PayoutError('PAYOUT_CONNECTOR_UNAVAILABLE','This payout connector is not enabled for the configured OneKhusa sandbox account.',422);
      if (body.amountMinor>config.ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR!) throw new PayoutError('PAYOUT_LIMIT_EXCEEDED','The payout amount exceeds the configured transaction limit.',422);
      if (!r.actor?.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.actor.email)) throw new PayoutError('PAYOUT_ACTOR_EMAIL_REQUIRED','A verified merchant user email is required to initiate a OneKhusa disbursement.',422);
      if (r.actor.email.length > 60) throw new PayoutError('PAYOUT_ACTOR_EMAIL_TOO_LONG','The merchant user email exceeds OneKhusa\'s documented operator-name limit.',422);
      const actorId = r.actor.authType==='apiKey' ? r.actor.merchantUserId : r.actor.id;
      if (!actorId) throw new PayoutError('PAYOUT_ACTOR_REQUIRED','The payout request must be associated with a merchant user.',403);
      const amount=BigInt(body.amountMinor), fee=((amount*BigInt(config.PAYOUT_MERCHANT_FEE_BPS!)+5000n)/10000n)+BigInt(config.PAYOUT_MERCHANT_FEE_FIXED_MINOR!), totalDebit=amount+fee;
      if(body.merchantFeeMinor!==undefined&&BigInt(body.merchantFeeMinor)!==fee)throw new PayoutError('PAYOUT_QUOTE_EXPIRED','The payout fee changed after it was quoted. Refresh the quote before confirming.',409);
      if(totalDebit>BigInt(Number.MAX_SAFE_INTEGER))throw new PayoutError('PAYOUT_AMOUNT_INVALID','The payout and fee total cannot be represented safely.',422);
      const fingerprint=createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const result=await transaction(db,async c=>{
        await c.query('SELECT id FROM merchants WHERE id=$1 FOR UPDATE',[r.actor!.merchantId]);
        const prior=await c.query("SELECT response_body FROM idempotency_keys WHERE merchant_id=$1 AND operation='payout-create' AND key=$2",[r.actor!.merchantId,key]);
        if(prior.rowCount){const saved=prior.rows[0].response_body;if(saved.fingerprint!==fingerprint)throw new PayoutError('IDEMPOTENCY_CONFLICT','This idempotency key is already associated with a different payout request.',409);return saved.result;}
        const balances=await c.query(`SELECT coalesce(sum(CASE p.direction WHEN 'CREDIT' THEN p.amount_minor ELSE -p.amount_minor END),0)::text available
          FROM ledger_accounts a LEFT JOIN journal_postings p ON p.account_id=a.id
          WHERE a.owner_type='MERCHANT' AND a.merchant_id=$1 AND a.code='MERCHANT_PAYABLE' AND a.currency='MWK'`,[r.actor!.merchantId]);
        const balance=BigInt(balances.rows[0].available);
        if(balance<totalDebit)throw new PayoutError('INSUFFICIENT_AVAILABLE_BALANCE','The merchant ledger does not have enough available MWK balance for the payout and displayed GiantPay fee.',409);
        const daily=await c.query(`SELECT coalesce(sum(amount_minor+merchant_fee_minor),0)::text reserved FROM payouts WHERE merchant_id=$1 AND requested_at>=date_trunc('day',now()) AND status NOT IN ('FAILED','REJECTED','REVERSED')`,[r.actor!.merchantId]);
        if(BigInt(daily.rows[0].reserved)+totalDebit>BigInt(config.ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR!))throw new PayoutError('PAYOUT_DAILY_LIMIT_EXCEEDED','The payout and fee would exceed the configured daily merchant limit.',422);
        let beneficiaryName=body.beneficiaryName!,beneficiaryAccountNumber=body.beneficiaryAccountNumber!,beneficiaryId:string|null=null;
        if(body.beneficiaryId){
          const saved=(await c.query('SELECT * FROM payout_beneficiaries WHERE id=$1 AND merchant_id=$2 AND connector_id=$3 AND deleted_at IS NULL',[body.beneficiaryId,r.actor!.merchantId,body.connectorId])).rows[0];
          if(!saved)throw new PayoutError('PAYOUT_BENEFICIARY_NOT_FOUND','Saved beneficiary was not found for this payout connector.',404);
          beneficiaryName=saved.beneficiary_name;beneficiaryAccountNumber=decryptSecret(saved.account_ciphertext,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!);beneficiaryId=saved.id;
        }
        const id=newId('pout'), reference=`PO${id.slice(-20).toUpperCase()}`, source=sourceReference(id), encrypted=encryptSecret(beneficiaryAccountNumber,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!);
        const row=(await c.query(`INSERT INTO payouts(id,merchant_id,reference,source_reference_number,provider,connector_id,connector_type,amount_minor,merchant_fee_minor,fee_basis_points,fee_fixed_minor,provider_fee_deduction_rule,beneficiary_id,currency,beneficiary_name,beneficiary_account_ciphertext,beneficiary_account_masked,description,status,requested_by,requested_by_email)
          VALUES($1,$2,$3,$4,'onekhusa',$5,$6,$7,$8,$9,$10,$11,$12,'MWK',$13,$14,$15,$16,'PENDING_APPROVAL',$17,$18) RETURNING *`,[id,r.actor!.merchantId,reference,source,body.connectorId,connector.type,body.amountMinor,fee.toString(),config.PAYOUT_MERCHANT_FEE_BPS,config.PAYOUT_MERCHANT_FEE_FIXED_MINOR,config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE,beneficiaryId,beneficiaryName,encrypted,maskAccount(beneficiaryAccountNumber),body.description,actorId,r.actor!.email])).rows[0];
        await reservePayout(c,row,actorId);
        await event(c,row,actorId,'PAYOUT_REQUESTED',null,'PENDING_APPROVAL',{connectorId:body.connectorId,amountMinor:body.amountMinor,merchantFeeMinor:fee.toString(),totalDebitMinor:totalDebit.toString()});
        await audit(c,row,actorId,'PAYOUT_REQUESTED',{connectorId:body.connectorId,connectorType:connector.type,amountMinor:body.amountMinor,merchantFeeMinor:fee.toString(),totalDebitMinor:totalDebit.toString(),currency:'MWK'});
        await outbox(c,row,'payout.requested');
        const response=view(row);
        await c.query("INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,'payout-create',$2,202,$3)",[r.actor!.merchantId,key,{fingerprint,result:response}]);
        return response;
      });
      return p.code(202).send(result);
    } catch(e){return fail(p,r,e);}
  });

  app.get('/v1/payouts',{preHandler:[auth,requirePermission('payouts:read')]},async(r,p)=>{
    if(enabled(r,p))return;
    const q=page.parse(r.query),[count,rows]=await Promise.all([
      db.query('SELECT count(*) FROM payouts WHERE merchant_id=$1',[r.actor!.merchantId]),
      db.query('SELECT * FROM payouts WHERE merchant_id=$1 ORDER BY requested_at DESC,id DESC LIMIT $2 OFFSET $3',[r.actor!.merchantId,q.pageSize,(q.page-1)*q.pageSize]),
    ]);
    return {data:rows.rows.map(view),page:q.page,pageSize:q.pageSize,total:Number(count.rows[0].count)};
  });

  app.get('/v1/payouts/:id',{preHandler:[auth,requirePermission('payouts:read')]},async(r,p)=>{
    if(enabled(r,p))return;
    const id=z.string().min(1).max(100).parse((r.params as any).id),row=await db.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2',[id,r.actor!.merchantId]);
    if(!row.rowCount)return p.code(404).send(apiError(r,'PAYOUT_NOT_FOUND','Payout not found.'));
    const events=await db.query('SELECT event_type "type",from_status "from",to_status "to",detail,occurred_at "occurredAt" FROM payout_events WHERE payout_id=$1 ORDER BY occurred_at,id',[id]);
    return {...view(row.rows[0]),events:events.rows};
  });

  app.get('/v1/platform/payouts',{preHandler:[platformRead]},async(r,p)=>{
    const q=page.extend({status:z.enum(['PENDING_APPROVAL','SUBMITTING','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL','PROCESSING','UNCERTAIN','SUCCEEDED','FAILED','REJECTED','REVERSED']).optional(),merchantId:z.string().min(1).max(100).optional()}).parse(r.query);
    const result=await db.query(`SELECT * FROM payouts WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR merchant_id=$2)
      ORDER BY requested_at DESC,id DESC LIMIT $3 OFFSET $4`,[q.status??null,q.merchantId??null,q.pageSize,(q.page-1)*q.pageSize]);
    const count=await db.query('SELECT count(*) FROM payouts WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR merchant_id=$2)',[q.status??null,q.merchantId??null]);
    return {data:result.rows.map(view),page:q.page,pageSize:q.pageSize,total:Number(count.rows[0].count)};
  });
  app.get('/v1/platform/payouts/:id',{preHandler:[platformRead]},async(r,p)=>{
    const payoutId=z.string().min(1).max(100).parse((r.params as any).id);
    const row=(await db.query('SELECT * FROM payouts WHERE id=$1',[payoutId])).rows[0];
    if(!row)return p.code(404).send(apiError(r,'PAYOUT_NOT_FOUND','Payout not found.'));
    const [events,receipts]=await Promise.all([
      db.query('SELECT event_type "type",from_status "from",to_status "to",detail,occurred_at "occurredAt" FROM payout_events WHERE payout_id=$1 ORDER BY occurred_at,id',[payoutId]),
      db.query('SELECT event_type,processing_status,received_at,processed_at,failure_code FROM payout_webhook_receipts WHERE source_reference_number=$1 ORDER BY received_at DESC',[row.source_reference_number]),
    ]);
    return {...view(row),merchantId:row.merchant_id,sourceReferenceNumber:row.source_reference_number,events:events.rows,webhookReceipts:receipts.rows};
  });

  app.post('/v1/payouts/:id/reject',{preHandler:[auth,sessionOnly,requirePermission('payouts:approve'),limiter('payout-decision',20)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const payoutId=z.string().min(1).max(100).parse((r.params as any).id),key=idempotencyKey.parse(r.headers['idempotency-key']),body=z.object({reason:z.string().trim().min(3).max(300)}).parse(r.body);
      const result=await transaction(db,async c=>{
        const row=(await c.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2 FOR UPDATE',[payoutId,r.actor!.merchantId])).rows[0];
        if(!row)throw new PayoutError('PAYOUT_NOT_FOUND','Payout not found.',404);
        const prior=await c.query("SELECT response_body FROM idempotency_keys WHERE merchant_id=$1 AND operation=$2 AND key=$3",[r.actor!.merchantId,`payout-reject:${payoutId}`,key]);
        if(prior.rowCount)return prior.rows[0].response_body;
        if(row.requested_by===r.actor!.id)throw new PayoutError('PAYOUT_MAKER_CHECKER_REQUIRED','A different merchant user must reject this payout request.',403);
        if(row.status!=='PENDING_APPROVAL')throw new PayoutError('PAYOUT_STATE_CONFLICT','Only an unapproved payout can be rejected.',409);
        const updated=await transition(c,row,r.actor!.id,'REJECTED','PAYOUT_REJECTED',{reason:body.reason},{failureCode:'MERCHANT_REJECTED'});
        await releasePayoutReservation(c,row.id,body.reason,r.actor!.id);
        const response=view(updated);await c.query("INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,$2,$3,200,$4)",[r.actor!.merchantId,`payout-reject:${payoutId}`,key,response]);return response;
      });
      return result;
    }catch(e){return fail(p,r,e);}
  });

  app.post('/v1/payouts/:id/approve',{preHandler:[auth,sessionOnly,requirePermission('payouts:approve'),limiter('payout-decision',20)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const payoutId=z.string().min(1).max(100).parse((r.params as any).id),key=idempotencyKey.parse(r.headers['idempotency-key']);
      const submission=await transaction(db,async c=>{
        await c.query("SELECT id FROM ledger_accounts WHERE owner_type='PLATFORM' AND code='PROVIDER_CLEARING' AND currency='MWK' FOR UPDATE");
        const row=(await c.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2 FOR UPDATE',[payoutId,r.actor!.merchantId])).rows[0];
        if(!row)throw new PayoutError('PAYOUT_NOT_FOUND','Payout not found.',404);
        const prior=await c.query("SELECT response_body FROM idempotency_keys WHERE merchant_id=$1 AND operation=$2 AND key=$3",[r.actor!.merchantId,`payout-approve:${payoutId}`,key]);
        if(prior.rowCount)return {done:prior.rows[0].response_body};
        if(row.requested_by===r.actor!.id)throw new PayoutError('PAYOUT_MAKER_CHECKER_REQUIRED','A different merchant user must approve this payout request.',403);
        if(row.status!=='PENDING_APPROVAL')throw new PayoutError('PAYOUT_STATE_CONFLICT','This payout is no longer awaiting internal approval.',409);
        const asset=await c.query(`SELECT coalesce(sum(CASE p.direction WHEN 'DEBIT' THEN p.amount_minor ELSE -p.amount_minor END),0)::text available
          FROM ledger_accounts a LEFT JOIN journal_postings p ON p.account_id=a.id WHERE a.owner_type='PLATFORM' AND a.code='PROVIDER_CLEARING' AND a.currency='MWK'`);
        const active=await c.query("SELECT coalesce(sum(amount_minor),0)::text reserved FROM payouts WHERE status IN ('SUBMITTING','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL','PROCESSING','UNCERTAIN')");
        const available=BigInt(asset.rows[0].available)-BigInt(active.rows[0].reserved);
        if(available<BigInt(row.amount_minor))throw new PayoutError('PROVIDER_FLOAT_UNAVAILABLE','The platform provider-clearing ledger does not show enough settled MWK float for this payout.',409);
        const updated=await transition(c,row,r.actor!.id,'SUBMITTING','PAYOUT_APPROVAL_STARTED',{approvedBy:r.actor!.id},{approvedBy:r.actor!.id});
        return {row:updated};
      });
      if ('done' in submission) return submission.done;
      const row=submission.row;
      let acknowledgement;
      try {
        acknowledgement=await provider!.createPayout({
          sourceReferenceNumber:row.source_reference_number,
          beneficiaryName:row.beneficiary_name,
          beneficiaryAccountNumber:decryptSecret(row.beneficiary_account_ciphertext,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!),
          connectorId:Number(row.connector_id),transactionAmount:Number(row.amount_minor)/100,
          transactionDescription:row.description,capturedBy:row.requested_by_email,
        },providerKey(row.source_reference_number,'create'));
      } catch(error) {
        const definite=error instanceof OneKhusaPayoutError && error.definiteRejection;
        await transaction(db,async c=>{
          const current=(await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
          if(['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(current.status))return;
          const updated=await transition(c,current,r.actor!.id,definite?'FAILED':'UNCERTAIN','PAYOUT_PROVIDER_SUBMISSION_FAILED',{errorClass:definite?'provider_rejected':'unknown_outcome'},{failureCode:definite?'PROVIDER_REJECTED':'PROVIDER_OUTCOME_UNKNOWN'});
          if(definite)await releasePayoutReservation(c,current.id,'OneKhusa definitively rejected the payout request.',r.actor!.id);
          await c.query('INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[r.actor!.merchantId,`payout-approve:${payoutId}`,key,definite?422:202,view(updated)]);
        });
        if(error instanceof OneKhusaPayoutError)return fail(p,r,error);
        return p.code(503).send(apiError(r,'PAYOUT_OUTCOME_UNKNOWN','The provider outcome is unknown. Refresh the payout status before taking further action.'));
      }
      if(acknowledgement.merchantAccountNumber!==config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER) {
        await transaction(db,async c=>{const current=(await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];await transition(c,current,r.actor!.id,'UNCERTAIN','PAYOUT_PROVIDER_ACCOUNT_MISMATCH',{}, {providerTransactionReference:acknowledgement.transactionReferenceNumber,providerResponseCode:acknowledgement.responseCode,failureCode:'PROVIDER_ACCOUNT_MISMATCH'});});
        return p.code(503).send(apiError(r,'PAYOUT_OUTCOME_UNKNOWN','The provider acknowledgement did not match the configured merchant account. The payout is held for investigation.'));
      }
      if(acknowledgement.responseCode!=='S100') {
        const uncertain=await transaction(db,async c=>{const current=(await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];return transition(c,current,r.actor!.id,'UNCERTAIN','PAYOUT_PROVIDER_ACKNOWLEDGEMENT_UNCONFIRMED',{responseCode:acknowledgement.responseCode},{providerTransactionReference:acknowledgement.transactionReferenceNumber,providerResponseCode:acknowledgement.responseCode,failureCode:'PROVIDER_ACKNOWLEDGEMENT_UNCONFIRMED'});});
        return p.code(202).send(view(uncertain));
      }
      await transaction(db,async c=>{
        const current=(await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
        if(['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(current.status))return;
        await transition(c,current,r.actor!.id,'SUBMITTING','PAYOUT_PROVIDER_ACCEPTED',{providerResponseCode:acknowledgement.responseCode},{providerTransactionReference:acknowledgement.transactionReferenceNumber,providerResponseCode:acknowledgement.responseCode});
      });
      let finalStatus:PayoutStatus = 'PROCESSING';
      let actionError:unknown=null;
      if(config.ONEKHUSA_PAYOUT_AUTH_LEVEL===4) {
        try { const result=await provider!.approvePayout(acknowledgement.transactionReferenceNumber,r.actor!.email,providerKey(row.source_reference_number,'approve')); if(result.merchantAccountNumber!==config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER||result.responseCode!=='S100')throw new OneKhusaPayoutError('OneKhusa did not confirm the payout approval.'); finalStatus='PROCESSING'; }
        catch(error){actionError=error;finalStatus='UNCERTAIN';}
      } else if(config.ONEKHUSA_PAYOUT_AUTH_LEVEL===6) {
        try { const result=await provider!.reviewPayout(acknowledgement.transactionReferenceNumber,r.actor!.email,providerKey(row.source_reference_number,'review')); if(result.merchantAccountNumber!==config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER||result.responseCode!=='R100')throw new OneKhusaPayoutError('OneKhusa did not confirm the payout review.'); finalStatus='PROVIDER_PENDING_APPROVAL'; }
        catch(error){actionError=error;finalStatus='UNCERTAIN';}
      }
      const updated=await transaction(db,async c=>{
        const current=(await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
        if(['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(current.status))return current;
        const result=await transition(c,current,r.actor!.id,finalStatus,finalStatus==='PROCESSING'?'PAYOUT_PROCESSING':finalStatus==='PROVIDER_PENDING_APPROVAL'?'PAYOUT_PROVIDER_APPROVAL_REQUIRED':'PAYOUT_PROVIDER_REVIEW_REQUIRED',{}, {providerTransactionReference:acknowledgement.transactionReferenceNumber,providerResponseCode:acknowledgement.responseCode,reviewedBy:config.ONEKHUSA_PAYOUT_AUTH_LEVEL===6 && !actionError ? r.actor!.id : null,failureCode:actionError?'PROVIDER_AUTHORIZATION_OUTCOME_UNKNOWN':null});
        await c.query('INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,$2,$3,202,$4) ON CONFLICT DO NOTHING',[r.actor!.merchantId,`payout-approve:${payoutId}`,key,view(result)]);
        return result;
      });
      if(actionError)operationalMetrics.increment('worker_jobs_total',{worker:'payout_provider_authorization',outcome:'ERROR'});
      return p.code(202).send(view(updated));
    }catch(e){return fail(p,r,e);}
  });

  app.post('/v1/payouts/:id/provider-approve',{preHandler:[auth,sessionOnly,requirePermission('payouts:review'),limiter('payout-provider-approve',10)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const payoutId=z.string().min(1).max(100).parse((r.params as any).id),key=idempotencyKey.parse(r.headers['idempotency-key']);
      const row=(await db.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2',[payoutId,r.actor!.merchantId])).rows[0];
      if(!row)return p.code(404).send(apiError(r,'PAYOUT_NOT_FOUND','Payout not found.'));
      const prior=await db.query("SELECT response_body FROM idempotency_keys WHERE merchant_id=$1 AND operation=$2 AND key=$3",[r.actor!.merchantId,`payout-provider-approve:${payoutId}`,key]);
      if(prior.rowCount)return prior.rows[0].response_body;
      const retryingLevel4Approval=config.ONEKHUSA_PAYOUT_AUTH_LEVEL===4&&row.approved_by===r.actor!.id&&['PROVIDER_PENDING_APPROVAL','UNCERTAIN'].includes(row.status);
      const retryingLevel6Review=config.ONEKHUSA_PAYOUT_AUTH_LEVEL===6&&!row.reviewed_by&&row.approved_by===r.actor!.id&&['UNCERTAIN','PROVIDER_PENDING_REVIEW'].includes(row.status);
      if(![4,6].includes(config.ONEKHUSA_PAYOUT_AUTH_LEVEL!) || !['PROVIDER_PENDING_APPROVAL','PROVIDER_PENDING_REVIEW','UNCERTAIN'].includes(row.status) || !row.provider_transaction_reference)
        throw new PayoutError('PAYOUT_STATE_CONFLICT','This payout is not awaiting a safely verifiable OneKhusa provider approval.',409);
      if(row.requested_by===r.actor!.id || (row.approved_by===r.actor!.id&&!retryingLevel4Approval&&!retryingLevel6Review) || (row.reviewed_by&&row.reviewed_by===r.actor!.id))
        throw new PayoutError('PAYOUT_MAKER_CHECKER_REQUIRED','A different merchant user must perform this provider approval.',403);
      if(config.ONEKHUSA_PAYOUT_AUTH_LEVEL===6&&!row.reviewed_by&&!retryingLevel6Review)
        throw new PayoutError('PAYOUT_REVIEW_REQUIRED','The distinct OneKhusa reviewer step must be confirmed before final approval.',409);
      let observed:OneKhusaPayoutStatus;
      try { observed=await provider!.getPayout(row.provider_transaction_reference); }
      catch(error){return fail(p,r,error);}
      if(!payoutStatusMatchesIntent(observed,row,config))throw new PayoutError('PAYOUT_PROVIDER_DATA_CONFLICT','Provider status did not match the payout details; funds remain reserved.',409);
      if(retryingLevel6Review) {
        if(observed.transactionStatusCode!=='P')throw new PayoutError('PAYOUT_PROVIDER_REVIEW_NOT_READY','OneKhusa status does not indicate a payout awaiting review.',409);
        const reviewed=await provider!.reviewPayout(row.provider_transaction_reference,r.actor!.email,providerKey(row.source_reference_number,'review'));
        if(reviewed.merchantAccountNumber!==config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER||reviewed.responseCode!=='R100')throw new OneKhusaPayoutError('OneKhusa did not confirm the payout review.');
        const updated=await transaction(db,async c=>{const current=(await c.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2 FOR UPDATE',[payoutId,r.actor!.merchantId])).rows[0];if(current.status!=='UNCERTAIN')throw new PayoutError('PAYOUT_STATE_CONFLICT','Payout status changed during provider review.',409);const next=await transition(c,current,r.actor!.id,'PROVIDER_PENDING_APPROVAL','PAYOUT_PROVIDER_REVIEW_CONFIRMED',{providerTransactionReference:current.provider_transaction_reference},{reviewedBy:r.actor!.id});await c.query("INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,$2,$3,202,$4)",[r.actor!.merchantId,`payout-provider-approve:${payoutId}`,key,view(next)]);return next;});
        return p.code(202).send(view(updated));
      }
      const observedState=payoutStatusFromProvider(observed,config.ONEKHUSA_PAYOUT_AUTH_LEVEL!,Boolean(row.reviewed_by));
      if(observedState!=='PROVIDER_PENDING_APPROVAL') {
        if(['SUCCEEDED','FAILED','REJECTED','REVERSED','PROCESSING'].includes(observedState)) {
          const reconciled=await applyOutcome(db,row,observedState,{providerTransactionReference:observed.transactionReferenceNumber,providerStatusCode:observed.transactionStatusCode,providerResponseCode:observed.responseCode??null,providerFeeMinor:payoutProviderFeeMinor(observed.transactionFee,observedState==='SUCCEEDED')},r.actor!.id);
          return view(reconciled);
        }
        throw new PayoutError('PAYOUT_PROVIDER_APPROVAL_NOT_READY','OneKhusa has not confirmed that this payout is ready for approval.',409);
      }
      if(observed.transactionStatusCode!=='P')throw new PayoutError('PAYOUT_PROVIDER_STATUS_UNEXPECTED','OneKhusa status does not indicate a pending approval.',409);
      try { const result=await provider!.approvePayout(row.provider_transaction_reference,r.actor!.email,providerKey(row.source_reference_number,'approve')); if(result.merchantAccountNumber!==config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER||result.responseCode!=='S100')throw new OneKhusaPayoutError('OneKhusa did not confirm the payout approval.'); }
      catch(error){ if(error instanceof OneKhusaPayoutError)return fail(p,r,error); throw error; }
      const result=await transaction(db,async c=>{
        const current=(await c.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2 FOR UPDATE',[payoutId,r.actor!.merchantId])).rows[0];
        if(!['PROVIDER_PENDING_APPROVAL','UNCERTAIN'].includes(current.status))throw new PayoutError('PAYOUT_STATE_CONFLICT','Payout status changed during provider approval.',409);
        const updated=await transition(c,current,r.actor!.id,'PROCESSING','PAYOUT_PROVIDER_APPROVED',{providerTransactionReference:current.provider_transaction_reference},{providerApprovedBy:r.actor!.id});
        await c.query("INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,$2,$3,202,$4)",[r.actor!.merchantId,`payout-provider-approve:${payoutId}`,key,view(updated)]);
        return updated;
      });
      return p.code(202).send(view(result));
    }catch(e){return fail(p,r,e);}
  });

  app.post('/v1/payouts/:id/refresh',{preHandler:[auth,requirePermission('payouts:read'),limiter('payout-status-refresh',20)]},async(r,p)=>{
    if(enabled(r,p))return;
    try {
      const payoutId=z.string().min(1).max(100).parse((r.params as any).id),key=idempotencyKey.parse(r.headers['idempotency-key']);
      const row=(await db.query('SELECT * FROM payouts WHERE id=$1 AND merchant_id=$2',[payoutId,r.actor!.merchantId])).rows[0];
      if(!row)return p.code(404).send(apiError(r,'PAYOUT_NOT_FOUND','Payout not found.'));
      if(['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(row.status))return view(row);
      const day=new Date(row.requested_at).toISOString().slice(0,10);
      const matches=row.provider_transaction_reference?[await provider!.getPayout(row.provider_transaction_reference)]:await provider!.findPayouts(row.source_reference_number,day);
      if(matches.length===0)return p.code(202).send({...view(row),message:'No matching provider record is available yet; funds remain reserved and no retry was submitted.'});
      if(matches.length!==1)throw new PayoutError('PAYOUT_PROVIDER_MATCH_AMBIGUOUS','Multiple OneKhusa transactions matched this source reference. Manual investigation is required.',409);
      const status=matches[0]!;
      if(status.transactionReferenceNumber!==row.provider_transaction_reference && row.provider_transaction_reference)
        throw new PayoutError('PAYOUT_PROVIDER_REFERENCE_CONFLICT','Provider status returned a different transaction reference.',409);
      if(!payoutStatusMatchesIntent(status,row,config))
        throw new PayoutError('PAYOUT_PROVIDER_DATA_CONFLICT','Provider details did not match the payout intent; the reservation remains held.',409);
      const updated=await applyOutcome(db,row,payoutStatusFromProvider(status,config.ONEKHUSA_PAYOUT_AUTH_LEVEL!,Boolean(row.reviewed_by)),{
        providerTransactionReference:status.transactionReferenceNumber,providerStatusCode:status.transactionStatusCode,
        providerResponseCode:status.responseCode??null,providerFeeMinor:payoutProviderFeeMinor(status.transactionFee,payoutStatusFromProvider(status,config.ONEKHUSA_PAYOUT_AUTH_LEVEL!,Boolean(row.reviewed_by))==='SUCCEEDED'),
      },null);
      await db.query("INSERT INTO idempotency_keys(merchant_id,operation,key,response_status,response_body) VALUES($1,'payout-refresh',$2,200,$3) ON CONFLICT DO NOTHING",[r.actor!.merchantId,key,view(updated)]);
      return view(updated);
    }catch(e){return fail(p,r,e);}
  });

  app.post('/v1/webhooks/providers/onekhusa/payouts',{bodyLimit:64*1024,preHandler:[limiter('onekhusa-payout-webhook',200)]},async(r,p)=>{
    if(!config.ONEKHUSA_PAYOUTS_ENABLED||!provider)return p.code(404).send(apiError(r,'PAYOUT_WEBHOOK_UNAVAILABLE','OneKhusa payout webhook is not enabled.'));
    const raw=(r as any).rawWebhookBody as Buffer|undefined??Buffer.alloc(0);
    let payload:OneKhusaPayoutWebhook;
    try{payload=provider.parseAndVerifyWebhook(raw,r.headers['x-onekhusa-webhook-event'],r.headers['x-onekhusa-webhook-signature'],authSecrets);}
    catch(error){
      if(error instanceof OneKhusaPayoutError)return p.code(error.httpStatus??401).send(apiError(r,'INVALID_PAYOUT_WEBHOOK',error.message));
      throw error;
    }
    const accountHeader=r.headers['x-onekhusa-merchant-account-number'];
    if(typeof accountHeader!=='string'||!/^\d{8}$/.test(accountHeader)||accountHeader!==String(config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER))return p.code(409).send(apiError(r,'PAYOUT_MERCHANT_ACCOUNT_MISMATCH','Webhook merchant account did not match.'));
    const rawHash=createHash('sha256').update(raw).digest('hex'),eventId=`${payload.event}:${payload.transactionReferenceNumber}`;
    const outcome=await applyPayoutWebhook(db,payload,eventId,rawHash,config);
    if(outcome==='PAYLOAD_CONFLICT')return p.code(409).send(apiError(r,'PAYOUT_WEBHOOK_CONFLICT','Webhook conflicts with the stored payout or a previous event.'));
    if(outcome==='UNKNOWN_PAYOUT')return p.code(404).send(apiError(r,'PAYOUT_NOT_FOUND','Payout reference was not found.'));
    return p.code(200).send('acknowledged');
  });
}

export async function applyOutcome(db:Db, row:any, next:PayoutStatus, fields:Record<string,unknown>, actorId:string|null, recoveryLeaseToken?:string) {
  return transaction(db,async c=>{
    const currentQuery=recoveryLeaseToken
      ? await c.query('SELECT * FROM payouts WHERE id=$1 AND recovery_lease_token=$2 AND recovery_lease_until>now() FOR UPDATE',[row.id,recoveryLeaseToken])
      : await c.query('SELECT * FROM payouts WHERE id=$1 FOR UPDATE',[row.id]);
    const current=currentQuery.rows[0];
    if(!current)return null;
    if(['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(current.status))return current;
    if(next==='SUCCEEDED') {
      if(typeof fields.providerFeeMinor!=='string'||!/^\d+$/.test(fields.providerFeeMinor))throw new PayoutError('PAYOUT_PROVIDER_FEE_MISSING','OneKhusa fee evidence is missing for a successful payout.',409);
      const fee=BigInt(fields.providerFeeMinor);
      const settled={...current,provider_transaction_reference:fields.providerTransactionReference??current.provider_transaction_reference,provider_fee_minor:fee.toString()};
      if(!settled.provider_transaction_reference)throw new PayoutError('PAYOUT_PROVIDER_REFERENCE_MISSING','Provider transaction reference is missing.',409);
      await settlePayout(c,settled,actorId);
    } else if(next==='FAILED'||next==='REJECTED') {
      await releasePayoutReservation(c,current.id,next==='FAILED'?'OneKhusa payout failed.':'OneKhusa payout was rejected.',actorId);
    } else if(next==='REVERSED'&&current.status!=='SUCCEEDED') {
      return transition(c,current,actorId,'UNCERTAIN','PAYOUT_PROVIDER_REVERSAL_UNMATCHED',{reason:'Provider reports reversal but local success settlement is missing.'},{failureCode:'PAYOUT_REVERSAL_WITHOUT_SETTLEMENT'});
    } else if(next==='REVERSED') {
      const settled={...current,provider_transaction_reference:fields.providerTransactionReference??current.provider_transaction_reference};
      if(!settled.provider_transaction_reference)throw new PayoutError('PAYOUT_PROVIDER_REFERENCE_MISSING','Provider transaction reference is missing.',409);
      await reversePayoutSettlement(c,settled,'OneKhusa payout was reversed.',actorId);
    }
    const updated=await transition(c,current,actorId,next,`PAYOUT_${next}`,{},fields);
    return updated;
  });
}

async function applyPayoutWebhook(db:Db,payload:OneKhusaPayoutWebhook,eventId:string,payloadHash:string,config:Config):Promise<'PROCESSED'|'DUPLICATE'|'PAYLOAD_CONFLICT'|'UNKNOWN_PAYOUT'> {
  return transaction(db,async c=>{
    const duplicate=await c.query('SELECT payload_hash FROM payout_webhook_receipts WHERE provider=\'onekhusa\' AND provider_event_id=$1 FOR UPDATE',[eventId]);
    if(duplicate.rowCount)return duplicate.rows[0].payload_hash===payloadHash?'DUPLICATE':'PAYLOAD_CONFLICT';
    const row=(await c.query('SELECT * FROM payouts WHERE source_reference_number=$1 FOR UPDATE',[payload.sourceReferenceNumber])).rows[0];
    if(!row) {
      await c.query(`INSERT INTO payout_webhook_receipts(id,provider,provider_event_id,event_type,payload_hash,signature_verified,processing_status,source_reference_number,provider_transaction_reference,failure_code)
        VALUES($1,'onekhusa',$2,$3,$4,true,'SUSPICIOUS',$5,$6,'UNKNOWN_PAYOUT')`,[newId('pwr'),eventId,payload.event,payloadHash,payload.sourceReferenceNumber,payload.transactionReferenceNumber]);
      return 'UNKNOWN_PAYOUT';
    }
    const amount=moneyMinor(payload.transactionAmount),fee=moneyMinor(payload.transactionFee);
    let valid=amount===BigInt(row.amount_minor) && fee!==null && payload.connectorId===Number(row.connector_id) &&
      payload.beneficiaryAccountNumber===decryptSecret(row.beneficiary_account_ciphertext,config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY!) &&
      (!payload.sourceAccountNumber||payload.sourceAccountNumber===String(config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER)) &&
      (!row.provider_transaction_reference||row.provider_transaction_reference===payload.transactionReferenceNumber);
    if(!valid) {
      await c.query(`INSERT INTO payout_webhook_receipts(id,provider,provider_event_id,event_type,payload_hash,signature_verified,processing_status,source_reference_number,provider_transaction_reference,failure_code)
        VALUES($1,'onekhusa',$2,$3,$4,true,'SUSPICIOUS',$5,$6,'PAYOUT_DATA_MISMATCH')`,[newId('pwr'),eventId,payload.event,payloadHash,payload.sourceReferenceNumber,payload.transactionReferenceNumber]);
      return 'PAYLOAD_CONFLICT';
    }
    const desired:PayoutStatus=payload.event==='payout.success'?'SUCCEEDED':payload.event==='payout.failed'?'FAILED':'REVERSED';
    if(desired==='REVERSED'&&row.status!=='SUCCEEDED')valid=false;
    if(desired!=='REVERSED'&&['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(row.status))valid=false;
    if(!valid) {
      await c.query(`INSERT INTO payout_webhook_receipts(id,provider,provider_event_id,event_type,payload_hash,signature_verified,processing_status,source_reference_number,provider_transaction_reference,failure_code)
        VALUES($1,'onekhusa',$2,$3,$4,true,'SUSPICIOUS',$5,$6,'INVALID_PAYOUT_TRANSITION')`,[newId('pwr'),eventId,payload.event,payloadHash,payload.sourceReferenceNumber,payload.transactionReferenceNumber]);
      return 'PAYLOAD_CONFLICT';
    }
    const current={...row,provider_transaction_reference:payload.transactionReferenceNumber,provider_fee_minor:fee!.toString()};
    if(desired==='SUCCEEDED')await settlePayout(c,current,null);
    if(desired==='FAILED')await releasePayoutReservation(c,row.id,'OneKhusa payout failed.',null);
    if(desired==='REVERSED')await reversePayoutSettlement(c,current,'OneKhusa payout reversal webhook.',null);
    await c.query(`INSERT INTO payout_webhook_receipts(id,provider,provider_event_id,event_type,payload_hash,signature_verified,processing_status,source_reference_number,provider_transaction_reference,processed_at)
      VALUES($1,'onekhusa',$2,$3,$4,true,'PROCESSED',$5,$6,now())`,[newId('pwr'),eventId,payload.event,payloadHash,payload.sourceReferenceNumber,payload.transactionReferenceNumber]);
    const updated=await transition(c,row,null,desired,`PAYOUT_${desired}_WEBHOOK`,{event:payload.event},{providerTransactionReference:payload.transactionReferenceNumber,providerStatusCode:payload.transactionStatusCode,providerResponseCode:payload.responseCode,providerFeeMinor:fee!.toString(),failureCode:null});
    return 'PROCESSED';
  });
}
