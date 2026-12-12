import { describe, expect, it } from 'vitest';
import { payoutProviderFeeMinor } from '../src/payouts/routes.js';

describe('payout provider fee bounds', () => {
  it('converts provider fees to integer minor units', () => {
    expect(payoutProviderFeeMinor(12.34, true)).toBe('1234');
  });

  it('rejects provider fees that cannot be returned safely as JSON numbers', () => {
    expect(() => payoutProviderFeeMinor(90_071_992_547_409.92, true)).toThrow(/outside MWK precision/);
  });

  it('requires a provider fee for a successful payout', () => {
    expect(() => payoutProviderFeeMinor(undefined, true)).toThrow(/did not return a provider fee/);
    expect(payoutProviderFeeMinor(undefined, false)).toBeNull();
  });
});
