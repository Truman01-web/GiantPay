import { z } from 'zod';

export const createPaymentLinkSchema = z
  .object({
    name: z.string().trim().min(2, 'Give this link a name').max(120),
    mode: z.literal('FIXED'),
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    description: z.string().max(500).optional(),
    customerReference: z.string().max(100).optional(),
    reusable: z.boolean(),
    maxSuccessfulPayments: z.number().int().positive().max(2_147_483_647).nullable(),
    expiresAt: z.string().optional(),
    redirectUrl: z.string().url('Enter a valid URL').max(2048).optional().or(z.literal('')),
  })
  .refine((data) => data.mode !== 'FIXED' || (data.amountMinor != null && data.amountMinor > 0), {
    message: 'Enter an amount for a fixed-price link',
    path: ['amountMinor'],
  })
  .refine((data) => data.reusable || (data.maxSuccessfulPayments == null || data.maxSuccessfulPayments === 1), {
    message: 'A single-use link accepts only one successful payment',
    path: ['maxSuccessfulPayments'],
  })
  .refine((data) => !data.expiresAt || new Date(`${data.expiresAt}T23:59:59.999`).getTime() > Date.now(), {
    message: 'Choose a future expiry date',
    path: ['expiresAt'],
  })
  .refine((data) => {
    if (!data.redirectUrl) return true;
    try {
      const url = new URL(data.redirectUrl);
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
    } catch {
      return false;
    }
  }, {
    message: 'Use an HTTPS URL without credentials or a fragment',
    path: ['redirectUrl'],
  });

export type CreatePaymentLinkFormValues = z.infer<typeof createPaymentLinkSchema>;
