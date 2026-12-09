import { describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.js';
import type { Db } from '../src/db.js';
import { OneKhusaPayoutRecoveryWorker } from '../src/payouts/recoveryWorker.js';

describe('OneKhusa payout recovery worker',()=>{
  it('only inquires when the provider has not made an intent visible and keeps the reservation held',async()=>{
    const row={id:'pout-test',provider_transaction_reference:null,source_reference_number:'GPTESTREF12345',requested_at:'2026-12-09T10:00:00.000Z',status:'UNCERTAIN',recovery_attempt_count:1,reviewed_by:null};
    const clientQuery=vi.fn(async(sql:string)=>({rows:sql.includes('WITH candidates')?[row]:[],rowCount:1}));
    const client={query:clientQuery,release:vi.fn()};
    const poolQuery=vi.fn(async(_sql:string)=>({rows:[],rowCount:1}));
    const db={connect:async()=>client,query:poolQuery} as unknown as Db;
    const provider={getPayout:vi.fn(),findPayouts:vi.fn(async()=>[])};
    const config={ONEKHUSA_PAYOUT_AUTH_LEVEL:4,ONEKHUSA_MERCHANT_ACCOUNT_NUMBER:12345678,PAYOUT_BENEFICIARY_ENCRYPTION_KEY:'e'.repeat(32)} as unknown as Config;
    const worker=new OneKhusaPayoutRecoveryWorker(db,config,provider);
    await worker.tick();
    expect(provider.findPayouts).toHaveBeenCalledWith(row.source_reference_number,'2026-12-09');
    expect(provider.getPayout).not.toHaveBeenCalled();
    expect(clientQuery.mock.calls.some(([sql])=>/INSERT INTO|UPDATE payouts SET status/.test(sql))).toBe(false);
    expect(poolQuery.mock.calls[0]?.[0]).toContain('recovery_lease_token=NULL');
    expect(client.release).toHaveBeenCalledOnce();
  });
});
