import { apiClient } from './ApiClient';
import type { ApiResponse } from '../models/ApiModels';
/** depositFee: approximate fee = fixed + amount × rate, from recent provider quotes (absent without history). */
/** minDeposit: smallest deposit NOWPayments currently accepts on this network (absent while unknown). */
/** depositable: false for payout-only networks (the payout wallet); players cannot pay with them. */
export interface PaymentNetwork { network: string; currency: string; asset: 'USDT'; depositable?: boolean; withdrawable?: boolean; minDeposit?: string; depositFee?: { fixed: string; rate: string } }
export interface PaymentOrder { id: string; kind: 'deposit' | 'withdrawal'; network: string; amount: string; fee?: string;
  net?: string; credited?: string; status: string; address?: string; payAmount?: string; expectedCredit?: string; createdAt: string; reviewReason?: string; underpaid?: boolean;
  /** On-chain hash of a sent withdrawal (absent until the provider publishes it). */
  txHash?: string }
/** Live on-chain status of a withdrawal, read by the API from a Polygon node. */
export type ChainState = 'not_sent' | 'not_found' | 'pending' | 'confirming' | 'finalized' | 'failed' | 'mismatch' | 'unavailable';
export interface ChainStatus { state: ChainState; txHash?: string; blockNumber?: number; confirmations?: number; timestamp?: string; received?: string; checkedAt: string }
export interface WithdrawalQuote { id: string; network: string; address: string; net: string; fee: string; amount: string; expiresAt: string }
/** Read-only cost of a withdrawal: provider fee, total debited, and the most the player can receive (null if unknown). */
export interface WithdrawalEstimate {
  network: string; available: string; maxNet: string | null; quotedAt: string;
  requested: { net: string; fee: string; total: string; enough: boolean } | null;
}
export const paymentsApi = {
  async requestReturn(key: string, reason: string) {
    return (await apiClient.post<ApiResponse<{ id: string; status: string }>>('/api/payments/fund-return-requests', { reason }, { headers: { 'Idempotency-Key': key } })).data.data!;
  },
  async networks() { return (await apiClient.get<ApiResponse<PaymentNetwork[]>>('/api/payments/networks')).data.data ?? []; },
  async balance() { return (await apiClient.get<ApiResponse<{ available: string; reserved: string }>>('/api/payments/balance')).data.data!; },
  async limits() { return (await apiClient.get<ApiResponse<{ depositLimit24h: string; sandbox?: boolean }>>('/api/payments/limits')).data.data!; },
  async history() { return (await apiClient.get<ApiResponse<PaymentOrder[]>>('/api/payments/orders')).data.data ?? []; },
  async chainStatus(id: string) { return (await apiClient.get<ApiResponse<ChainStatus>>(`/api/payments/orders/${id}/chain`)).data.data!; },
  async order(id: string) { return (await apiClient.get<ApiResponse<PaymentOrder>>(`/api/payments/orders/${id}`)).data.data!; },
  async deposit(key: string, network: string, amount: string) {
    return (await apiClient.post<ApiResponse<PaymentOrder>>('/api/payments/deposits', { network, amount }, { headers: { 'Idempotency-Key': key } })).data.data!;
  },
  async cancelDeposit(id: string) {
    return (await apiClient.post<ApiResponse<PaymentOrder>>(`/api/payments/deposits/${id}/cancel`)).data.data!;
  },
  async withdrawalEstimate(network: string, amount?: string) {
    return (await apiClient.get<ApiResponse<WithdrawalEstimate>>('/api/payments/withdrawal-estimate', { params: { network, amount } })).data.data!;
  },
  async quote(network: string, address: string, amount: string) {
    return (await apiClient.post<ApiResponse<WithdrawalQuote>>('/api/payments/withdrawal-quotes', { network, address, amount })).data.data!;
  },
  async withdraw(key: string, quoteId: string) {
    return (await apiClient.post<ApiResponse<PaymentOrder>>('/api/payments/withdrawals', { quoteId }, { headers: { 'Idempotency-Key': key } })).data.data!;
  },
  async verify(id: string, code: string, key: string) {
    return (await apiClient.post<ApiResponse<PaymentOrder>>(`/api/payments/withdrawals/${id}/verify`, { code }, { headers: { 'Idempotency-Key': key } })).data.data!;
  },
};
