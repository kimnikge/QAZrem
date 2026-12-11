import { request } from './client';

export type CommissionRule = {
  id: number;
  scope: 'global' | 'role' | 'category' | 'service' | 'part';
  scope_id: number | null;
  scope_name: string | null;
  user_id: number | null;
  user_name: string | null;
  role: string | null;
  calc_base: 'amount' | 'profit';
  percent: string | number;
  min_amount: string | number | null;
  per_unit: boolean;
  priority: number;
};

export type CommissionRuleInput = {
  scope: CommissionRule['scope'];
  scope_id?: number | null;
  user_id?: number | null;
  role?: string | null;
  calc_base: 'amount' | 'profit';
  percent: number;
  min_amount?: number | null;
  per_unit: boolean;
  priority: number;
};

export function getCommissionRules() {
  return request<{ rules: CommissionRule[] }>('/commission-rules');
}

export function createCommissionRule(input: CommissionRuleInput) {
  return request<CommissionRule>('/commission-rules', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteCommissionRule(id: number) {
  return request(`/commission-rules/${id}`, { method: 'DELETE' });
}

export function getCommissionRoleOrder() {
  return request<{ commission_role_order: string[] | null }>('/settings');
}

export function updateCommissionRoleOrder(order: string[]) {
  return request<{ order: string[] }>('/settings/commission-role-order', {
    method: 'PUT',
    body: JSON.stringify({ order }),
  });
}
