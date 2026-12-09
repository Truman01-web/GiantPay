export type PaymentLinkEffectiveStatus = 'ACTIVE' | 'PENDING' | 'PAID' | 'EXPIRED' | 'DISABLED';

type PaymentLinkStatusSource = {
  status: string;
  reusable: boolean;
  max_successful_payments: number | string | null;
  successful_payments_count: number | string;
  reserved_payment_count?: number | string | null;
  expires_at: Date | string | null;
};

/** Derive link state from persisted link data and persisted payment reservations. */
export function paymentLinkEffectiveStatus(link: PaymentLinkStatusSource, now = Date.now()): PaymentLinkEffectiveStatus {
  if (link.status !== 'ACTIVE') return 'DISABLED';
  const successes = Number(link.successful_payments_count);
  const limit = link.reusable ? link.max_successful_payments : 1;
  if (limit != null && successes >= Number(limit)) return 'PAID';
  if (link.expires_at && new Date(link.expires_at).getTime() <= now) return 'EXPIRED';
  if (limit != null && Number(link.reserved_payment_count ?? 0) >= Number(limit)) return 'PENDING';
  return 'ACTIVE';
}

export function paymentLinkPublicStatus(link: PaymentLinkStatusSource, now = Date.now()): 'READY' | 'PENDING' | 'PAID' | 'EXPIRED' | 'DISABLED' {
  const status = paymentLinkEffectiveStatus(link, now);
  return status === 'ACTIVE' ? 'READY' : status;
}
