import type { Paginated } from '@/types/common';
import { apiClient } from './client';

export interface Payout {
  id: string;
  reference: string;
  providerTransactionReference: string | null;
  amount: { amountMinor: number; currency: string };
  merchantFeeQuote: { amountMinor: number; currency: string };
  totalDebitQuote: { amountMinor: number; currency: string };
  merchantFeeCharged: { amountMinor: number; currency: string };
  providerFeeDeductionRule: 'CC'|'CM'|null;
  providerFee: { amountMinor: number; currency: string } | null;
  connectorId: number;
  connectorType: 'MOBILE_MONEY' | 'BANK';
  beneficiaryName: string;
  beneficiaryAccountNumber: string;
  description: string;
  status: string;
  providerResponseCode: string | null;
  providerStatusCode: string | null;
  failureCode: string | null;
  requestedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface PayoutCapabilities {
  provider: 'onekhusa';
  environment: 'sandbox';
  currency: 'MWK';
  authLevel: 2 | 4 | 6;
  providerFeeDeductionRule: 'CC' | 'CM';
  connectors: Array<{ id: number; label: string; type: 'MOBILE_MONEY' | 'BANK' }>;
  amountLimitMinor: number;
  dailyLimitMinor: number;
  merchantFeeBasisPoints: number;
  merchantFeeFixedMinor: number;
}

export interface PayoutQuote {
  currency: 'MWK';
  amountMinor: number;
  merchantChargeMinor: string;
  estimatedTotalDebitMinor: string;
  providerFeeDeductionRule: 'CC'|'CM';
  estimatedBeneficiaryAmountMinor: string;
  providerFeeEstimate: { totalMinor: string; [key: string]: string | 'CC' | 'CM' };
  providerQuoteIsEstimate: true;
}

export interface PayoutBeneficiary {
  id: string;
  connectorId: number;
  connectorType: 'MOBILE_MONEY' | 'BANK';
  beneficiaryName: string;
  accountNumber: string;
  createdAt: string;
}

export const payoutsApi = {
  capabilities: (options?: { signal?: AbortSignal }) => apiClient.get<PayoutCapabilities>('/payouts/capabilities', options),
  quote: (input: { amountMinor: number; currency: 'MWK'; connectorId: number }, options?: { signal?: AbortSignal }) => apiClient.post<PayoutQuote>('/payouts/quote', input, options),
  beneficiaries: (options?: { signal?: AbortSignal }) => apiClient.get<{ data: PayoutBeneficiary[] }>('/payouts/beneficiaries', options),
  saveBeneficiary: (input: { connectorId: number; beneficiaryName: string; beneficiaryAccountNumber: string }) => apiClient.post<PayoutBeneficiary>('/payouts/beneficiaries', input),
  removeBeneficiary: (id: string) => apiClient.delete<void>(`/payouts/beneficiaries/${id}`),
  balance: (options?: { signal?: AbortSignal }) => apiClient.get<{ currency: 'MWK'; availableMinor: string; reservedMinor: string; expectedReservedMinor: string; reconciled: boolean }>('/payouts/balance', options),
  list: (params: { page: number; pageSize: number }, options?: { signal?: AbortSignal }) => {
    const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
    return apiClient.get<Paginated<Payout>>(`/payouts?${query}`, options);
  },
  create: (input: { amountMinor: number; merchantFeeMinor: string; currency: 'MWK'; connectorId: number; beneficiaryId?: string; beneficiaryName?: string; beneficiaryAccountNumber?: string; description: string }, idempotencyKey: string) =>
    apiClient.post<Payout>('/payouts', input, { idempotencyKey }),
  approve: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/approve`, {}, { idempotencyKey }),
  providerApprove: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/provider-approve`, {}, { idempotencyKey }),
  reject: (id: string, reason: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/reject`, { reason }, { idempotencyKey }),
  refresh: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/refresh`, {}, { idempotencyKey }),
};
