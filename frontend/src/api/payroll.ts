import { request } from './client';

export type PayrollBalance = { employee_id: number; employee_name: string; accrued: number; paid: number; balance: number };
export type LedgerEntry = {
  id: number; employee_id: number; employee_name: string | null;
  kind: 'accrual' | 'payout' | 'adjustment';
  order_id: number | null; amount: string; comment: string | null; created_at: string;
};

export function getPayrollBalances() {
  return request<{ balances: PayrollBalance[] }>('/payroll/balances');
}

export function getPayrollLedger(employeeId: number) {
  return request<{ entries: LedgerEntry[] }>(`/payroll/ledger/${employeeId}`);
}

export function createPayout(employee_id: number, amount: number, comment?: string) {
  return request('/payroll/payouts', { method: 'POST', body: JSON.stringify({ employee_id, amount, comment }) });
}

export function accrueOrderPayroll(orderId: number) {
  return request(`/payroll/orders/${orderId}/accrue`, { method: 'POST', body: '{}' });
}
