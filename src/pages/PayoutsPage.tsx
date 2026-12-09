import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/feedback/ErrorState';
import { StatusBadge } from '@/components/data-display/StatusBadge';
import { ApiError } from '@/services/api/errors';
import { payoutsApi } from '@/services/api/payouts';
import { usePermission } from '@/hooks/useSession';
import { formatMinorUnitsExact, parseMoneyInput } from '@/lib/money';

const newKey = () => crypto.randomUUID();

export default function PayoutsPage() {
  const [page, setPage] = useState(1);
  const [amount, setAmount] = useState('');
  const [connectorId, setConnectorId] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [beneficiaryAccountNumber, setBeneficiaryAccountNumber] = useState('');
  const [description, setDescription] = useState('');
  const [beneficiaryId, setBeneficiaryId] = useState('');
  const [saveBeneficiary, setSaveBeneficiary] = useState(false);
  const [feeConfirmed, setFeeConfirmed] = useState(false);
  const [quoteInput, setQuoteInput] = useState<{ amount: number | null; connectorId: string }>({ amount: null, connectorId: '' });
  const canRequest = usePermission('payouts:request');
  const canApprove = usePermission('payouts:approve');
  const canReview = usePermission('payouts:review');
  const client = useQueryClient();
  const refresh = async () => { await Promise.all([client.invalidateQueries({ queryKey: ['payouts'] }),client.invalidateQueries({queryKey:['payouts','balance']})]); };
  const caps = useQuery({ queryKey: ['payouts', 'capabilities'], queryFn: ({ signal }) => payoutsApi.capabilities({ signal }) });
  const savedBeneficiaries = useQuery({ queryKey: ['payouts','beneficiaries'], queryFn: ({signal}) => payoutsApi.beneficiaries({signal}) });
  const balance = useQuery({ queryKey: ['payouts','balance'], queryFn: ({signal}) => payoutsApi.balance({signal}) });
  const list = useQuery({ queryKey: ['payouts', 'list', page], queryFn: ({ signal }) => payoutsApi.list({ page, pageSize: 20 }, { signal }) });
  const validAmount = parseMoneyInput(amount, 'MWK');
  useEffect(()=>{const timer=window.setTimeout(()=>setQuoteInput({amount:validAmount??null,connectorId}),500);return()=>window.clearTimeout(timer);},[validAmount,connectorId]);
  const quoteInputIsCurrent = quoteInput.amount === validAmount && quoteInput.connectorId === connectorId;
  const quote = useQuery({ queryKey:['payouts','quote',quoteInput.amount,quoteInput.connectorId], queryFn:({signal})=>payoutsApi.quote({amountMinor:quoteInput.amount!,currency:'MWK',connectorId:Number(quoteInput.connectorId)},{signal}), enabled:Boolean(caps.data&&quoteInputIsCurrent&&quoteInput.amount!==null&&quoteInput.amount>0&&connectorId&&quoteInput.amount<=caps.data.amountLimitMinor), retry:false });
  const create = useMutation({ mutationFn: async () => {
    let selectedBeneficiaryId=beneficiaryId||undefined;
    if(!selectedBeneficiaryId&&saveBeneficiary){const saved=await payoutsApi.saveBeneficiary({connectorId:Number(connectorId),beneficiaryName,beneficiaryAccountNumber});selectedBeneficiaryId=saved.id;}
    return payoutsApi.create({ amountMinor: validAmount!, merchantFeeMinor:quote.data!.merchantChargeMinor, currency: 'MWK', connectorId: Number(connectorId), beneficiaryId:selectedBeneficiaryId, ...(selectedBeneficiaryId?{}:{beneficiaryName,beneficiaryAccountNumber}), description }, newKey());
  }, onSuccess: async () => { setAmount(''); setBeneficiaryName(''); setBeneficiaryAccountNumber(''); setDescription(''); setBeneficiaryId(''); setSaveBeneficiary(false); setFeeConfirmed(false); await refresh(); await client.invalidateQueries({queryKey:['payouts','beneficiaries']}); } });
  const approve = useMutation({ mutationFn: (id: string) => payoutsApi.approve(id, newKey()), onSuccess: refresh });
  const providerApprove = useMutation({ mutationFn: (id: string) => payoutsApi.providerApprove(id, newKey()), onSuccess: refresh });
  const reject = useMutation({ mutationFn: (id: string) => payoutsApi.reject(id, 'Rejected by an authorized merchant approver.', newKey()), onSuccess: refresh });
  const reconcile = useMutation({ mutationFn: (id: string) => payoutsApi.refresh(id, newKey()), onSuccess: refresh });
  const removeSavedBeneficiary=useMutation({mutationFn:(id:string)=>payoutsApi.removeBeneficiary(id),onSuccess:async()=>{setBeneficiaryId('');setBeneficiaryName('');setBeneficiaryAccountNumber('');await client.invalidateQueries({queryKey:['payouts','beneficiaries']});}});
  const chosenSavedBeneficiary=savedBeneficiaries.data?.data.find(x=>x.id===beneficiaryId);

  return <div className="space-y-6">
    <PageHeader title="Payouts" description="Sandbox disbursements through the configured OneKhusa connectors. Provider confirmation determines the final status." />
    {caps.isError && <ErrorState message={caps.error instanceof ApiError ? caps.error.message : 'Payout capabilities are unavailable for this account.'} onRetry={() => caps.refetch()} />}
    {caps.data && <section className="rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-white p-4 text-sm">
      <h2 className="font-semibold">Withdrawable balance</h2>
      {balance.isError ? <p className="mt-1 text-red-700">Ledger balance could not be reconciled.</p> : balance.data && <><p className="mt-1">Available: <strong>{formatMinorUnitsExact(balance.data.availableMinor,'MWK')}</strong> · Reserved: {formatMinorUnitsExact(balance.data.reservedMinor,'MWK')}</p><p className={balance.data.reconciled?'text-emerald-700':'text-red-700'}>{balance.data.reconciled?'Payout reservations reconcile with the financial ledger.':'Payout reservation mismatch detected. Contact finance before requesting a payout.'}</p></>}
    </section>}
    {canRequest && caps.data && <section className="rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-white p-5">
      <h2 className="text-lg font-semibold">Request a payout</h2>
      <p className="mt-1 text-sm text-[var(--color-neutral-600)]">A second merchant user must approve. The quote separates GiantPay’s configured charge from OneKhusa’s current fee estimate and applies the confirmed account fee rule.</p>
      <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <label className="text-sm">Amount to send (MWK)<input className="mt-1 block w-full rounded border p-2" inputMode="decimal" value={amount} onChange={(e) => {setAmount(e.target.value);setFeeConfirmed(false);}} required /></label>
        <label className="text-sm">Connector<select className="mt-1 block w-full rounded border p-2" value={connectorId} onChange={(e) => {setConnectorId(e.target.value);setBeneficiaryId('');setFeeConfirmed(false);}} required><option value="">Select connector</option>{caps.data.connectors.map((item) => <option key={item.id} value={item.id}>{item.label} ({item.type === 'BANK' ? 'Bank' : 'Mobile money'})</option>)}</select></label>
        {savedBeneficiaries.data?.data.length ? <label className="text-sm md:col-span-2">Saved beneficiary<select className="mt-1 block w-full rounded border p-2" value={beneficiaryId} onChange={(e)=>{const id=e.target.value;setBeneficiaryId(id);const saved=savedBeneficiaries.data?.data.find(x=>x.id===id);if(saved){setConnectorId(String(saved.connectorId));setBeneficiaryName(saved.beneficiaryName);}else{setBeneficiaryName('');setBeneficiaryAccountNumber('');}}}><option value="">Enter a new beneficiary</option>{savedBeneficiaries.data.data.map(x=><option key={x.id} value={x.id}>{x.beneficiaryName} · {x.accountNumber}</option>)}</select>{chosenSavedBeneficiary&&<Button className="mt-2" size="sm" variant="secondary" type="button" loading={removeSavedBeneficiary.isPending} onClick={()=>removeSavedBeneficiary.mutate(chosenSavedBeneficiary.id)}>Remove saved beneficiary</Button>}</label>:null}
        {!beneficiaryId && <><label className="text-sm">Beneficiary name<input className="mt-1 block w-full rounded border p-2" value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} maxLength={120} required /></label>
        <label className="text-sm">Account or wallet number<input className="mt-1 block w-full rounded border p-2" value={beneficiaryAccountNumber} onChange={(e) => setBeneficiaryAccountNumber(e.target.value)} maxLength={40} required /></label>
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={saveBeneficiary} onChange={(e)=>setSaveBeneficiary(e.target.checked)} />Save this beneficiary securely for later payouts</label></>}
        <label className="text-sm md:col-span-2">Description<input className="mt-1 block w-full rounded border p-2" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} required /></label>
        {quote.data && quote.data.amountMinor===validAmount && <div className="rounded border bg-[var(--color-neutral-50)] p-3 text-sm md:col-span-2"><h3 className="font-semibold">Charges before confirmation</h3><p>Amount submitted to OneKhusa: {formatMinorUnitsExact(String(quote.data.amountMinor),'MWK')}</p><p>GiantPay payout charge: {formatMinorUnitsExact(quote.data.merchantChargeMinor,'MWK')}</p><p className="font-semibold">Total debited from withdrawable balance: {formatMinorUnitsExact(quote.data.estimatedTotalDebitMinor,'MWK')}</p><p>Estimated beneficiary receives: {formatMinorUnitsExact(quote.data.estimatedBeneficiaryAmountMinor,'MWK')}</p><p className="mt-2 text-xs text-[var(--color-neutral-600)]">OneKhusa fee estimate: {formatMinorUnitsExact(quote.data.providerFeeEstimate.totalMinor,'MWK')}. {quote.data.providerFeeDeductionRule==='CC'?'The confirmed CC rule deducts this fee from the payout amount before the beneficiary receives it.':'The confirmed CM rule charges this fee to GiantPay’s OneKhusa merchant account; it is not added to your quoted debit.'} Final provider fees may differ.</p><label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={feeConfirmed} onChange={(e)=>setFeeConfirmed(e.target.checked)} />I reviewed the payout amount and charges above.</label></div>}
        {quote.isError && <p className="text-sm text-red-700 md:col-span-2">A current OneKhusa fee quote is unavailable. The payout cannot be confirmed without a quote.</p>}
        {create.isError && <p className="text-sm text-red-700 md:col-span-2">{create.error instanceof ApiError ? create.error.message : 'The payout request could not be submitted.'}</p>}
        <div className="md:col-span-2"><Button type="submit" loading={create.isPending} disabled={!validAmount || validAmount <= 0 || validAmount > caps.data.amountLimitMinor || !connectorId || !quote.data || !feeConfirmed || (!beneficiaryId&&(!beneficiaryName.trim()||!beneficiaryAccountNumber.trim()))}>Reserve funds and request approval</Button></div>
      </form>
    </section>}
    {list.isError ? <ErrorState message={list.error instanceof ApiError ? list.error.message : 'We could not load payout history.'} onRetry={() => list.refetch()} /> : <section className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-white">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-[var(--color-neutral-50)]"><tr>{['Reference','Beneficiary','Amount','Status','Provider reference','Actions'].map((x) => <th className="p-3 font-medium" key={x}>{x}</th>)}</tr></thead><tbody>{list.data?.data.map((item) => <tr className="border-t" key={item.id}><td className="p-3 font-medium">{item.reference}</td><td className="p-3">{item.beneficiaryName}<span className="block text-xs text-[var(--color-neutral-500)]">{item.beneficiaryAccountNumber}</span></td><td className="p-3">{formatMinorUnitsExact(String(item.amount.amountMinor), item.amount.currency)}</td><td className="p-3"><StatusBadge status={item.status} /></td><td className="p-3">{item.providerTransactionReference ?? 'Awaiting provider reference'}</td><td className="p-3"><div className="flex gap-2">{canApprove && item.status === 'PENDING_APPROVAL' && <><Button size="sm" onClick={() => approve.mutate(item.id)} loading={approve.isPending}>Approve</Button><Button size="sm" variant="secondary" onClick={() => reject.mutate(item.id)} loading={reject.isPending}>Reject</Button></>}{canReview && ['PROVIDER_PENDING_APPROVAL','PROVIDER_PENDING_REVIEW'].includes(item.status) && <Button size="sm" onClick={() => providerApprove.mutate(item.id)} loading={providerApprove.isPending}>{item.status === 'PROVIDER_PENDING_REVIEW' ? 'Confirm OneKhusa review' : 'Approve at OneKhusa'}</Button>}{!['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(item.status) && <Button size="sm" variant="secondary" onClick={() => reconcile.mutate(item.id)} loading={reconcile.isPending}>Check status</Button>}</div></td></tr>)}</tbody></table></div>
      {!list.isPending && !list.data?.data.length && <p className="p-6 text-sm text-[var(--color-neutral-600)]">No payouts have been requested.</p>}
      <div className="flex items-center justify-between border-t p-3 text-sm"><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>Previous</Button><span>Page {page} of {Math.max(1, Math.ceil((list.data?.total ?? 0) / 20))}</span><Button size="sm" variant="secondary" disabled={!list.data || page * 20 >= list.data.total} onClick={() => setPage((x) => x + 1)}>Next</Button></div>
    </section>}
  </div>;
}
