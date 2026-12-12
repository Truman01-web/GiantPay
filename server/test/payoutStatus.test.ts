import { describe, expect, it } from 'vitest';
import { payoutStatusFromProvider } from '../src/payouts/routes.js';

describe('OneKhusa payout authorization levels', () => {
  it('uses OneKhusa levelNumber 1 for initiator-only transfers', () => {
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'P' }, 1, false)).toBe('PROCESSING');
  });

  it('maps levelNumber 2 to the provider approver step', () => {
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'P' }, 2, false)).toBe('PROVIDER_PENDING_APPROVAL');
  });

  it('maps levelNumber 3 to reviewer, then approver, steps', () => {
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'P' }, 3, false)).toBe('PROVIDER_PENDING_REVIEW');
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'P' }, 3, true)).toBe('PROVIDER_PENDING_APPROVAL');
  });

  it('keeps final provider states independent of authorization level', () => {
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'S' }, 1, false)).toBe('SUCCEEDED');
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'F' }, 2, false)).toBe('FAILED');
    expect(payoutStatusFromProvider({ transactionReferenceNumber: 't', transactionStatusCode: 'R' }, 3, true)).toBe('REVERSED');
  });
});
