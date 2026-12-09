import type pg from 'pg';
import { newId } from '../security.js';

type AccountCode = 'PROVIDER_CLEARING' | 'MERCHANT_PAYABLE' | 'PLATFORM_FEE_REVENUE' | 'TAX_PAYABLE' | 'REFUND_CLEARING' | 'SUSPENSE' | 'MERCHANT_PAYOUT_PENDING' | 'PLATFORM_PROVIDER_EXPENSE';
interface PaymentRow { id: string; merchant_id: string; reference: string; gross_minor: string | number; fee_minor: string | number; tax_minor: string | number; currency: string }

export class LedgerError extends Error {
  constructor(public readonly code: 'ACCOUNTING_DATA_INVALID' | 'LEDGER_ENTRY_NOT_FOUND' | 'LEDGER_REVERSAL_CONFLICT', message: string) { super(message); }
}

function minor(value: string | number, field: string): bigint {
  if (!/^\d+$/.test(String(value))) throw new LedgerError('ACCOUNTING_DATA_INVALID', `${field} must be a non-negative integer.`);
  return BigInt(value);
}

async function account(client: pg.PoolClient, owner: 'PLATFORM' | 'MERCHANT', merchantId: string | null, code: AccountCode, currency: string, name: string) {
  const inserted = await client.query(
    `INSERT INTO ledger_accounts(id,owner_type,merchant_id,code,currency,name) VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(owner_type,merchant_id,code,currency) DO NOTHING RETURNING id`,
    [newId('lac'), owner, merchantId, code, currency, name],
  );
  if (inserted.rowCount) return inserted.rows[0].id as string;
  const existing = await client.query(
    `SELECT id FROM ledger_accounts WHERE owner_type=$1 AND merchant_id IS NOT DISTINCT FROM $2 AND code=$3 AND currency=$4`,
    [owner, merchantId, code, currency],
  );
  return existing.rows[0].id as string;
}

async function postEntry(client: pg.PoolClient, input: {
  merchantId: string; sourceType: string; sourceId: string; sourceEventId: string;
  description: string; actorId?: string | null;
  postings: Array<{ owner: 'PLATFORM' | 'MERCHANT'; merchantId: string | null; code: AccountCode; name: string; direction: 'DEBIT' | 'CREDIT'; amount: bigint; currency: string }>;
}) {
  const inserted = await client.query(
    `INSERT INTO journal_entries(id,merchant_id,source_type,source_id,source_event_id,description,actor_id)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(source_type,source_id,source_event_id) DO NOTHING RETURNING id`,
    [newId('jne'),input.merchantId,input.sourceType,input.sourceId,input.sourceEventId,input.description,input.actorId ?? null],
  );
  if (!inserted.rowCount) {
    const existing = await client.query('SELECT id FROM journal_entries WHERE source_type=$1 AND source_id=$2 AND source_event_id=$3', [input.sourceType,input.sourceId,input.sourceEventId]);
    return { entryId: existing.rows[0].id as string, created: false };
  }
  const entryId = inserted.rows[0].id as string;
  for (const posting of input.postings) {
    if (posting.amount <= 0n) continue;
    const accountId = await account(client,posting.owner,posting.merchantId,posting.code,posting.currency,posting.name);
    await client.query('INSERT INTO journal_postings(id,entry_id,account_id,direction,amount_minor,currency) VALUES($1,$2,$3,$4,$5,$6)',[newId('jnp'),entryId,accountId,posting.direction,posting.amount.toString(),posting.currency]);
  }
  return { entryId, created: true };
}

export async function reservePayout(client: pg.PoolClient, payout: { id: string; merchant_id: string; reference: string; amount_minor: string | number; merchant_fee_minor?: string | number; currency: string }, actorId: string) {
  if (!/^[A-Z]{3}$/.test(payout.currency)) throw new LedgerError('ACCOUNTING_DATA_INVALID','Payout currency is invalid.');
  const principal = minor(payout.amount_minor,'payout amount'), fee = minor(payout.merchant_fee_minor ?? 0,'merchant payout fee');
  const amount = principal + fee;
  if (principal <= 0n) throw new LedgerError('ACCOUNTING_DATA_INVALID','Payout amount must be positive.');
  return postEntry(client,{merchantId:payout.merchant_id,sourceType:'PAYOUT_RESERVATION',sourceId:payout.id,sourceEventId:'reserved',description:`Payout funds reserved ${payout.reference}`,actorId,postings:[
    {owner:'MERCHANT',merchantId:payout.merchant_id,code:'MERCHANT_PAYABLE',name:'Merchant payable',direction:'DEBIT',amount,currency:payout.currency},
    {owner:'MERCHANT',merchantId:payout.merchant_id,code:'MERCHANT_PAYOUT_PENDING',name:'Merchant payout pending',direction:'CREDIT',amount,currency:payout.currency},
  ]});
}

export async function settlePayout(client: pg.PoolClient, payout: { id: string; merchant_id: string; reference: string; amount_minor: string | number; merchant_fee_minor?: string | number; provider_fee_minor: string | number; provider_fee_deduction_rule: 'CC'|'CM'; currency: string; provider_transaction_reference: string }, actorId: string | null = null) {
  if (!/^[A-Z]{3}$/.test(payout.currency)) throw new LedgerError('ACCOUNTING_DATA_INVALID','Payout currency is invalid.');
  if (!['CC','CM'].includes(payout.provider_fee_deduction_rule)) throw new LedgerError('ACCOUNTING_DATA_INVALID','The OneKhusa provider fee deduction rule is unconfirmed.');
  const amount = minor(payout.amount_minor,'payout amount'), merchantFee = minor(payout.merchant_fee_minor ?? 0,'merchant payout fee'), providerFee = minor(payout.provider_fee_minor,'provider fee');
  if (amount <= 0n) throw new LedgerError('ACCOUNTING_DATA_INVALID','Payout amount must be positive.');
  const settled = await postEntry(client,{merchantId:payout.merchant_id,sourceType:'PAYOUT_SETTLEMENT',sourceId:payout.id,sourceEventId:`success:${payout.provider_transaction_reference}`,description:`Payout completed ${payout.reference}`,actorId,postings:[
    {owner:'MERCHANT',merchantId:payout.merchant_id,code:'MERCHANT_PAYOUT_PENDING',name:'Merchant payout pending',direction:'DEBIT',amount:amount+merchantFee,currency:payout.currency},
    {owner:'PLATFORM',merchantId:null,code:'PROVIDER_CLEARING',name:'Provider clearing',direction:'CREDIT',amount,currency:payout.currency},
    ...(merchantFee > 0n ? [{owner:'PLATFORM' as const,merchantId:null,code:'PLATFORM_FEE_REVENUE' as const,name:'Payout fee revenue',direction:'CREDIT' as const,amount:merchantFee,currency:payout.currency}] : []),
  ]});
  if (providerFee > 0n && payout.provider_fee_deduction_rule==='CM') await postEntry(client,{merchantId:payout.merchant_id,sourceType:'PAYOUT_PROVIDER_FEE',sourceId:payout.id,sourceEventId:`fee:${payout.provider_transaction_reference}`,description:`OneKhusa payout processing cost ${payout.reference}`,actorId,postings:[
    {owner:'PLATFORM',merchantId:null,code:'PLATFORM_PROVIDER_EXPENSE',name:'Provider processing expense',direction:'DEBIT',amount:providerFee,currency:payout.currency},
    {owner:'PLATFORM',merchantId:null,code:'PROVIDER_CLEARING',name:'Provider clearing',direction:'CREDIT',amount:providerFee,currency:payout.currency},
  ]});
  return settled;
}

export async function releasePayoutReservation(client: pg.PoolClient, payoutId: string, reason: string, actorId: string | null = null) {
  const reservation = await client.query("SELECT id FROM journal_entries WHERE source_type='PAYOUT_RESERVATION' AND source_id=$1 AND source_event_id='reserved'",[payoutId]);
  if (!reservation.rowCount) return null;
  const priorReversal = await client.query('SELECT id FROM journal_entries WHERE reversed_entry_id=$1',[reservation.rows[0].id]);
  if (priorReversal.rowCount) return priorReversal.rows[0].id as string;
  return reverseJournalEntry(client,reservation.rows[0].id,reason,actorId,`release:${payoutId}`);
}

export async function reversePayoutSettlement(client: pg.PoolClient, payout: { id: string; provider_transaction_reference: string }, reason: string, actorId: string | null = null) {
  const settled = await client.query("SELECT id FROM journal_entries WHERE source_type='PAYOUT_SETTLEMENT' AND source_id=$1 AND source_event_id=$2",[payout.id,`success:${payout.provider_transaction_reference}`]);
  if (!settled.rowCount) throw new LedgerError('LEDGER_ENTRY_NOT_FOUND','Successful payout settlement is missing.');
  const reversal = await client.query('SELECT id FROM journal_entries WHERE reversed_entry_id=$1',[settled.rows[0].id]);
  if (!reversal.rowCount) await reverseJournalEntry(client,settled.rows[0].id,reason,actorId,`reversed:${payout.provider_transaction_reference}`,true);
  const fee = await client.query("SELECT id FROM journal_entries WHERE source_type='PAYOUT_PROVIDER_FEE' AND source_id=$1 AND source_event_id=$2",[payout.id,`fee:${payout.provider_transaction_reference}`]);
  if (fee.rowCount) {
    const feeReversal = await client.query('SELECT id FROM journal_entries WHERE reversed_entry_id=$1',[fee.rows[0].id]);
    if (!feeReversal.rowCount) await reverseJournalEntry(client,fee.rows[0].id,reason,actorId,`fee-reversed:${payout.provider_transaction_reference}`,true);
  }
  return releasePayoutReservation(client,payout.id,reason,actorId);
}

export async function postSuccessfulPayment(client: pg.PoolClient, payment: PaymentRow, sourceEventId: string) {
  if (!/^[A-Z]{3}$/.test(payment.currency)) throw new LedgerError('ACCOUNTING_DATA_INVALID', 'Payment currency is invalid.');
  const gross = minor(payment.gross_minor, 'gross');
  const fee = minor(payment.fee_minor, 'fee');
  const tax = minor(payment.tax_minor, 'tax');
  const net = gross - fee - tax;
  if (gross <= 0n || net < 0n || gross !== net + fee + tax) throw new LedgerError('ACCOUNTING_DATA_INVALID', 'Payment accounting amounts are invalid.');

  const existing = await client.query(`SELECT id FROM journal_entries WHERE source_type='PAYMENT_SUCCESS' AND source_id=$1 AND source_event_id=$2`, [payment.id, sourceEventId]);
  if (existing.rowCount) return { entryId: existing.rows[0].id as string, created: false };

  const provider = await account(client, 'PLATFORM', null, 'PROVIDER_CLEARING', payment.currency, 'Provider clearing');
  const merchant = await account(client, 'MERCHANT', payment.merchant_id, 'MERCHANT_PAYABLE', payment.currency, 'Merchant payable');
  const revenue = fee > 0n ? await account(client, 'PLATFORM', null, 'PLATFORM_FEE_REVENUE', payment.currency, 'Platform fee revenue') : null;
  const taxes = tax > 0n ? await account(client, 'PLATFORM', null, 'TAX_PAYABLE', payment.currency, 'Tax payable') : null;
  const entryId = newId('jne');
  const inserted = await client.query(
    `INSERT INTO journal_entries(id,merchant_id,source_type,source_id,source_event_id,description) VALUES($1,$2,'PAYMENT_SUCCESS',$3,$4,$5)
     ON CONFLICT(source_type,source_id,source_event_id) DO NOTHING RETURNING id`,
    [entryId, payment.merchant_id, payment.id, sourceEventId, `Successful payment ${payment.reference}`],
  );
  if (!inserted.rowCount) {
    const winner = await client.query(`SELECT id FROM journal_entries WHERE source_type='PAYMENT_SUCCESS' AND source_id=$1 AND source_event_id=$2`, [payment.id, sourceEventId]);
    return { entryId: winner.rows[0].id as string, created: false };
  }
  const postings: Array<[string, 'DEBIT' | 'CREDIT', bigint]> = [[provider, 'DEBIT', gross], [merchant, 'CREDIT', net]];
  if (revenue) postings.push([revenue, 'CREDIT', fee]);
  if (taxes) postings.push([taxes, 'CREDIT', tax]);
  for (const [accountId, direction, amount] of postings) {
    if (amount === 0n) continue;
    await client.query(`INSERT INTO journal_postings(id,entry_id,account_id,direction,amount_minor,currency) VALUES($1,$2,$3,$4,$5,$6)`, [newId('jnp'), entryId, accountId, direction, amount.toString(), payment.currency]);
  }
  await client.query(
    `INSERT INTO outbox_events(id,event_type,aggregate_type,aggregate_id,payload,deduplication_key)
     VALUES($1,'payment.succeeded','payment',$2,$3,$4) ON CONFLICT(deduplication_key) DO NOTHING`,
    [newId('obx'), payment.id, { paymentId: payment.id, paymentReference: payment.reference, merchantId: payment.merchant_id, currency: payment.currency, amountMinor: gross.toString(), journalEntryId: entryId }, `payment.succeeded:${payment.id}:${sourceEventId}`],
  );
  return { entryId, created: true };
}

export async function reverseJournalEntry(client: pg.PoolClient, originalId: string, reason: string, actorId: string | null, sourceEventId: string, providerReversal = false) {
  if (reason.trim().length < 3) throw new LedgerError('ACCOUNTING_DATA_INVALID', 'A reversal reason is required.');
  const original = await client.query('SELECT * FROM journal_entries WHERE id=$1', [originalId]);
  if (!original.rowCount) throw new LedgerError('LEDGER_ENTRY_NOT_FOUND', 'Ledger entry was not found.');
  const postings = await client.query('SELECT * FROM journal_postings WHERE entry_id=$1 ORDER BY id', [originalId]);
  const reversalId = newId('jne');
  try {
    await client.query(
      `INSERT INTO journal_entries(id,merchant_id,source_type,source_id,source_event_id,description,reversed_entry_id,reversal_reason,actor_id)
       VALUES($1,$2,$3,$4,$5,$6,$4,$7,$8)`,
      [reversalId, original.rows[0].merchant_id, providerReversal ? 'PROVIDER_REVERSAL' : 'REVERSAL', originalId, sourceEventId, `Reversal of ${originalId}`, reason.trim(), actorId],
    );
  } catch (error: any) {
    if (error?.code === '23505') throw new LedgerError('LEDGER_REVERSAL_CONFLICT', 'Ledger entry has already been reversed.');
    throw error;
  }
  for (const posting of postings.rows) {
    await client.query(`INSERT INTO journal_postings(id,entry_id,account_id,direction,amount_minor,currency) VALUES($1,$2,$3,$4,$5,$6)`, [newId('jnp'), reversalId, posting.account_id, posting.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT', posting.amount_minor, posting.currency]);
  }
  return reversalId;
}
