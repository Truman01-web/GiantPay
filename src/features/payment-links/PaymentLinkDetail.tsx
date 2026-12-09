import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ExternalLink, Ban } from 'lucide-react';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Breadcrumbs } from '@/components/navigation/Breadcrumbs';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { ConfirmationDialog } from '@/components/ui/ConfirmationDialog';
import { StatusBadge } from '@/components/data-display/StatusBadge';
import { AmountDisplay } from '@/components/data-display/AmountDisplay';
import { DataTable, type DataTableColumn } from '@/components/data-display/DataTable';
import { Pagination } from '@/components/data-display/Pagination';
import { Skeleton } from '@/components/feedback/Skeleton';
import { ErrorState } from '@/components/feedback/ErrorState';
import { usePermission } from '@/hooks/useSession';
import { ApiError } from '@/services/api/errors';
import { usePaymentLinkDetail, usePaymentLinkPayments, useDisablePaymentLink } from './usePaymentLinksQueries';
import type { PaymentLinkPayment } from '@/types/payments';
import { format } from 'date-fns';

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[length:var(--text-help)] text-[var(--color-neutral-500)]">{label}</dt>
      <dd className="mt-0.5 text-[length:var(--text-body)] text-[var(--color-navy-900)]">{value}</dd>
    </div>
  );
}

export function PaymentLinkDetail() {
  const { id } = useParams<{ id: string }>();
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const query = usePaymentLinkDetail(id);
  const paymentsQuery = usePaymentLinkPayments(id, { page: paymentsPage, pageSize: 10 });
  const disableLink = useDisablePaymentLink();
  const canManage = usePermission('payments.links:manage');

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-56" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return <ErrorState title="We couldn't load this link" message={query.error instanceof ApiError ? query.error.message : 'Please try again.'} onRetry={() => query.refetch()} />;
  }

  const link = query.data;

  const paymentColumns: DataTableColumn<PaymentLinkPayment>[] = [
    { id: 'reference', header: 'Reference', cell: (payment) => <span className="font-mono text-xs">{payment.reference}</span> },
    { id: 'amount', header: 'Amount', numeric: true, cell: (payment) => <AmountDisplay amountMinor={payment.amount.amountMinor} currency={payment.amount.currency} size="sm" /> },
    { id: 'channel', header: 'Method', cell: (payment) => payment.channel === 'MOBILE_MONEY' ? 'Mobile money' : payment.channel === 'BANK_TRANSFER' ? 'Bank transfer' : 'Card', hideBelow: 'sm' },
    { id: 'status', header: 'Status', cell: (payment) => <StatusBadge status={payment.status} /> },
    { id: 'created', header: 'Created', cell: (payment) => format(new Date(payment.createdAt), 'd MMM yyyy, HH:mm'), hideBelow: 'md' },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={<Breadcrumbs items={[{ label: 'Payment links', to: '/payment-links' }, { label: link.name }]} />}
        title={link.name}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={link.status} />
            {canManage && ['ACTIVE', 'PENDING'].includes(link.status) && (
              <Button variant="destructive" size="sm" onClick={() => setConfirmDisable(true)}>
                <Ban className="h-4 w-4" aria-hidden="true" />
                Disable link
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent>
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-neutral-200)] bg-[var(--color-neutral-50)] p-3">
              <span className="truncate text-[length:var(--text-label)] text-[var(--color-neutral-700)]">{link.url}</span>
              <div className="flex shrink-0 items-center gap-1">
                <CopyButton value={link.url} />
                <Button asChild size="sm" variant="ghost">
                  <a href={link.url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </Button>
              </div>
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              <Field label="Amount" value={link.amount ? <AmountDisplay amountMinor={link.amount.amountMinor} currency={link.amount.currency} size="sm" /> : 'Customer entered'} />
              <Field label="Type" value={link.reusable ? 'Reusable' : 'Single-use'} />
              <Field label="Max successful payments" value={link.maxSuccessfulPayments ?? 'Unlimited'} />
              <Field label="Successful payments" value={link.successfulPaymentsCount} />
              <Field label="Created" value={format(new Date(link.createdAt), 'd MMM yyyy')} />
              <Field label="Expires" value={link.expiresAt ? format(new Date(link.expiresAt), 'd MMM yyyy') : 'Never'} />
              <Field label="Customer reference" value={link.customerReference ?? '—'} />
              <Field label="Redirect URL" value={link.redirectUrl ?? '—'} />
            </dl>
            {link.description && (
              <div className="mt-4 border-t border-[var(--color-neutral-200)] pt-4">
                <Field label="Description" value={link.description} />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="mt-6" aria-labelledby="payment-link-history-heading">
        <div className="mb-3">
          <h2 id="payment-link-history-heading" className="text-[length:var(--text-h3)] font-semibold text-[var(--color-navy-900)]">Payment history</h2>
          <p className="mt-1 text-[length:var(--text-body)] text-[var(--color-neutral-600)]">Payments started from this link, with their latest verified status.</p>
        </div>
        {paymentsQuery.isError ? (
          <Card><CardContent><ErrorState title="We couldn't load payment history" message={paymentsQuery.error instanceof ApiError ? paymentsQuery.error.message : 'Please try again.'} onRetry={() => paymentsQuery.refetch()} /></CardContent></Card>
        ) : (
          <>
            <DataTable
              caption="Payment link payment history"
              columns={paymentColumns}
              data={paymentsQuery.data?.data ?? []}
              getRowKey={(payment) => payment.id}
              loading={paymentsQuery.isPending}
              emptyTitle="No payments yet"
              emptyDescription="Payments made through this link will appear here."
            />
            {paymentsQuery.data && (
              <div className="rounded-b-[var(--radius-md)] border border-t-0 border-[var(--color-neutral-200)] bg-white">
                <Pagination page={paymentsPage} pageSize={10} total={paymentsQuery.data.total} onPageChange={setPaymentsPage} />
              </div>
            )}
          </>
        )}
      </section>

      <ConfirmationDialog
        open={confirmDisable}
        onOpenChange={setConfirmDisable}
        title="Disable this payment link?"
        description="Customers will no longer be able to pay through this link. This cannot be undone from here."
        destructive
        confirmLabel="Disable link"
        loading={disableLink.isPending}
        onConfirm={() =>
          disableLink.mutate(link.id, {
            onSuccess: () => setConfirmDisable(false),
          })
        }
      />
    </div>
  );
}
