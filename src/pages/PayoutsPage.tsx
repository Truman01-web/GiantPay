import { useState } from 'react';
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
  const canRequest = usePermission('payouts:request');
  const canApprove = usePermission('payouts:approve');
  const canReview = usePermission('payouts:review');
  const client = useQueryClient();
  const refresh = async () => { await client.invalidateQueries({ queryKey: ['payouts'] }); };
  const caps = useQuery({ queryKey: ['payouts', 'capabilities'], queryFn: ({ signal }) => payoutsApi.capabilities({ signal }) });
  const list = useQuery({ queryKey: ['payouts', 'list', page], queryFn: ({ signal }) => payoutsApi.list({ page, pageSize: 20 }, { signal }) });
  const create = useMutation({ mutationFn: () => payoutsApi.create({ amountMinor: parseMoneyInput(amount, 'MWK')!, currency: 'MWK', connectorId: Number(connectorId), beneficiaryName, beneficiaryAccountNumber, description }, newKey()), onSuccess: async () => { setAmount(''); setBeneficiaryName(''); setBeneficiaryAccountNumber(''); setDescription(''); await refresh(); } });
  const approve = useMutation({ mutationFn: (id: string) => payoutsApi.approve(id, newKey()), onSuccess: refresh });
  const providerApprove = useMutation({ mutationFn: (id: string) => payoutsApi.providerApprove(id, newKey()), onSuccess: refresh });
  const reject = useMutation({ mutationFn: (id: string) => payoutsApi.reject(id, 'Rejected by an authorized merchant approver.', newKey()), onSuccess: refresh });
  const reconcile = useMutation({ mutationFn: (id: string) => payoutsApi.refresh(id, newKey()), onSuccess: refresh });
  const validAmount = parseMoneyInput(amount, 'MWK');

  return <div className="space-y-6">
    <PageHeader title="Payouts" description="Sandbox disbursements through the configured OneKhusa connectors. Provider confirmation determines the final status." />
    {caps.isError && <ErrorState message={caps.error instanceof ApiError ? caps.error.message : 'Payout capabilities are unavailable for this account.'} onRetry={() => caps.refetch()} />}
    {canRequest && caps.data && <section className="rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-white p-5">
      <h2 className="text-lg font-semibold">Request a payout</h2>
      <p className="mt-1 text-sm text-[var(--color-neutral-600)]">A second merchant user must approve the request. Funds remain reserved while OneKhusa processes it. OneKhusa fees are reported after provider confirmation; no unverified fee is estimated here.</p>
      <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <label className="text-sm">Amount (MWK)<input className="mt-1 block w-full rounded border p-2" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
        <label className="text-sm">Connector<select className="mt-1 block w-full rounded border p-2" value={connectorId} onChange={(e) => setConnectorId(e.target.value)} required><option value="">Select connector</option>{caps.data.connectors.map((item) => <option key={item.id} value={item.id}>{item.label} ({item.type === 'BANK' ? 'Bank' : 'Mobile money'})</option>)}</select></label>
        <label className="text-sm">Beneficiary name<input className="mt-1 block w-full rounded border p-2" value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} maxLength={120} required /></label>
        <label className="text-sm">Account or wallet number<input className="mt-1 block w-full rounded border p-2" value={beneficiaryAccountNumber} onChange={(e) => setBeneficiaryAccountNumber(e.target.value)} maxLength={40} required /></label>
        <label className="text-sm md:col-span-2">Description<input className="mt-1 block w-full rounded border p-2" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} required /></label>
        {create.isError && <p className="text-sm text-red-700 md:col-span-2">{create.error instanceof ApiError ? create.error.message : 'The payout request could not be submitted.'}</p>}
        <div className="md:col-span-2"><Button type="submit" loading={create.isPending} disabled={!validAmount || validAmount <= 0 || validAmount > caps.data.amountLimitMinor || !connectorId}>Reserve funds and request approval</Button></div>
      </form>
    </section>}
    {list.isError ? <ErrorState message={list.error instanceof ApiError ? list.error.message : 'We could not load payout history.'} onRetry={() => list.refetch()} /> : <section className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-white">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-[var(--color-neutral-50)]"><tr>{['Reference','Beneficiary','Amount','Status','Provider reference','Actions'].map((x) => <th className="p-3 font-medium" key={x}>{x}</th>)}</tr></thead><tbody>{list.data?.data.map((item) => <tr className="border-t" key={item.id}><td className="p-3 font-medium">{item.reference}</td><td className="p-3">{item.beneficiaryName}<span className="block text-xs text-[var(--color-neutral-500)]">{item.beneficiaryAccountNumber}</span></td><td className="p-3">{formatMinorUnitsExact(String(item.amount.amountMinor), item.amount.currency)}</td><td className="p-3"><StatusBadge status={item.status} /></td><td className="p-3">{item.providerTransactionReference ?? 'Awaiting provider reference'}</td><td className="p-3"><div className="flex gap-2">{canApprove && item.status === 'PENDING_APPROVAL' && <><Button size="sm" onClick={() => approve.mutate(item.id)} loading={approve.isPending}>Approve</Button><Button size="sm" variant="secondary" onClick={() => reject.mutate(item.id)} loading={reject.isPending}>Reject</Button></>}{canReview && ['PROVIDER_PENDING_APPROVAL','PROVIDER_PENDING_REVIEW'].includes(item.status) && <Button size="sm" onClick={() => providerApprove.mutate(item.id)} loading={providerApprove.isPending}>{item.status === 'PROVIDER_PENDING_REVIEW' ? 'Confirm OneKhusa review' : 'Approve at OneKhusa'}</Button>}{!['SUCCEEDED','FAILED','REJECTED','REVERSED'].includes(item.status) && <Button size="sm" variant="secondary" onClick={() => reconcile.mutate(item.id)} loading={reconcile.isPending}>Check status</Button>}</div></td></tr>)}</tbody></table></div>
      {!list.isPending && !list.data?.data.length && <p className="p-6 text-sm text-[var(--color-neutral-600)]">No payouts have been requested.</p>}
      <div className="flex items-center justify-between border-t p-3 text-sm"><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>Previous</Button><span>Page {page} of {Math.max(1, Math.ceil((list.data?.total ?? 0) / 20))}</span><Button size="sm" variant="secondary" disabled={!list.data || page * 20 >= list.data.total} onClick={() => setPage((x) => x + 1)}>Next</Button></div>
    </section>}
  </div>;
}
