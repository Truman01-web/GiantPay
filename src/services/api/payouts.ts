import type { Paginated } from '@/types/common';
import { apiClient } from './client';

export interface Payout {
  id: string;
  reference: string;
  providerTransactionReference: string | null;
  amount: { amountMinor: number; currency: string };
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
  connectors: Array<{ id: number; label: string; type: 'MOBILE_MONEY' | 'BANK' }>;
  amountLimitMinor: number;
  dailyLimitMinor: number;
}

export const payoutsApi = {
  capabilities: (options?: { signal?: AbortSignal }) => apiClient.get<PayoutCapabilities>('/payouts/capabilities', options),
  list: (params: { page: number; pageSize: number }, options?: { signal?: AbortSignal }) => {
    const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
    return apiClient.get<Paginated<Payout>>(`/payouts?${query}`, options);
  },
  create: (input: { amountMinor: number; currency: 'MWK'; connectorId: number; beneficiaryName: string; beneficiaryAccountNumber: string; description: string }, idempotencyKey: string) =>
    apiClient.post<Payout>('/payouts', input, { idempotencyKey }),
  approve: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/approve`, {}, { idempotencyKey }),
  providerApprove: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/provider-approve`, {}, { idempotencyKey }),
  reject: (id: string, reason: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/reject`, { reason }, { idempotencyKey }),
  refresh: (id: string, idempotencyKey: string) => apiClient.post<Payout>(`/payouts/${id}/refresh`, {}, { idempotencyKey }),
};
