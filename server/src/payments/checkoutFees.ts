import type { InitiatePaymentInput } from '../providers/types.js';

/** Calculates a percentage fee in integer minor units using half-up rounding. */
export function calculatePercentageFeeMinor(amountMinor: number, basisPoints: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Invalid checkout amount');
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) throw new Error('Invalid fee basis points');
  const feeMinor = (BigInt(amountMinor) * BigInt(basisPoints) + 5_000n) / 10_000n;
  if (feeMinor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Checkout fee exceeds safe integer range');
  return Number(feeMinor);
}

/** Calculates the existing QR checkout fee in integer minor units using half-up rounding. */
export function calculateQrCheckoutFeeMinor(amountMinor: number, channel: InitiatePaymentInput['channel']): number {
  return calculatePercentageFeeMinor(amountMinor, channel === 'BANK_TRANSFER' ? 200 : 300);
}
