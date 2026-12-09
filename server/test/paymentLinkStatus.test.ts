import { describe, expect, it } from 'vitest';
import { paymentLinkEffectiveStatus, paymentLinkPublicStatus } from '../src/payments/paymentLinkStatus.js';

const source = (patch: Record<string, unknown> = {}) => ({
  status: 'ACTIVE', reusable: false, max_successful_payments: null,
  successful_payments_count: 0, reserved_payment_count: 0, expires_at: null,
  ...patch,
});

describe('payment link effective status', () => {
  it('reports active, pending, paid, expired and disabled from persisted state', () => {
    expect(paymentLinkEffectiveStatus(source())).toBe('ACTIVE');
    expect(paymentLinkEffectiveStatus(source({ reserved_payment_count: 1 }))).toBe('PENDING');
    expect(paymentLinkEffectiveStatus(source({ successful_payments_count: 1 }))).toBe('PAID');
    expect(paymentLinkEffectiveStatus(source({ expires_at: new Date(0) }), 1)).toBe('EXPIRED');
    expect(paymentLinkEffectiveStatus(source({ status: 'DISABLED' }))).toBe('DISABLED');
  });

  it('keeps reusable links active until configured successful capacity is reached', () => {
    const reusable = source({ reusable: true, max_successful_payments: 3, successful_payments_count: 2 });
    expect(paymentLinkEffectiveStatus(reusable)).toBe('ACTIVE');
    expect(paymentLinkEffectiveStatus({ ...reusable, reserved_payment_count: 3 })).toBe('PENDING');
    expect(paymentLinkEffectiveStatus({ ...reusable, successful_payments_count: 3 })).toBe('PAID');
    expect(paymentLinkPublicStatus(source())).toBe('READY');
  });
});
