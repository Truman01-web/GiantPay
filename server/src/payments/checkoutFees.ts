import type { InitiatePaymentInput } from '../providers/types.js';

/** Calculates the existing QR checkout fee in integer minor units using half-up rounding. */
export function calculateQrCheckoutFeeMinor(amountMinor: number, channel: InitiatePaymentInput['channel']): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Invalid checkout amount');
  const basisPoints = channel === 'BANK_TRANSFER' ? 200n : 300n;
  const feeMinor = (BigInt(amountMinor) * basisPoints + 5_000n) / 10_000n;
  if (feeMinor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Checkout fee exceeds safe integer range');
  return Number(feeMinor);
}
