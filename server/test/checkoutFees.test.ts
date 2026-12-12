import { describe, expect, it } from 'vitest';
import { calculatePercentageFeeMinor, calculateQrCheckoutFeeMinor } from '../src/payments/checkoutFees.js';

describe('QR checkout fee arithmetic', () => {
  it('uses integer half-up rounding for mobile money and card', () => {
    expect(calculateQrCheckoutFeeMinor(1, 'MOBILE_MONEY')).toBe(0);
    expect(calculateQrCheckoutFeeMinor(167, 'MOBILE_MONEY')).toBe(5);
    expect(calculateQrCheckoutFeeMinor(250, 'BANK_TRANSFER')).toBe(5);
  });

  it('stays exact at the maximum safe transaction amount', () => {
    expect(calculateQrCheckoutFeeMinor(Number.MAX_SAFE_INTEGER, 'MOBILE_MONEY')).toBe(270215977642230);
    expect(calculatePercentageFeeMinor(Number.MAX_SAFE_INTEGER, 180)).toBe(162129586585338);
  });

  it('rejects invalid or unsafe amounts', () => {
    expect(() => calculateQrCheckoutFeeMinor(0, 'CARD')).toThrow('Invalid checkout amount');
    expect(() => calculateQrCheckoutFeeMinor(Number.MAX_SAFE_INTEGER + 1, 'CARD')).toThrow('Invalid checkout amount');
    expect(() => calculatePercentageFeeMinor(100, 10_001)).toThrow('Invalid fee basis points');
  });
});
