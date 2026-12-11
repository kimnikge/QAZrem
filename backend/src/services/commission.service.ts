/**
 * Расчёт комиссий по заказу — модель ROApp, включая каскад по ролям.
 *
 * Правило ищется «самое конкретное выигрывает»:
 *   service / part → category → role → global.
 *
 * Каскад по ролям (как в ROApp): роли считаются сверху вниз, каждая следующая
 * берёт процент от остатка базы после вычета предыдущих комиссий.
 *
 * База: amount — сумма строки, profit — сумма минус закупка.
 * per_unit: процент берётся с единицы и умножается на количество.
 * min_amount: правило применяется, только если сумма строки не меньше порога.
 */
import { pool } from '../db/pool.js';

export type CommissionBase = 'amount' | 'profit';

/** Порядок ролей по умолчанию: сверху вниз, как в ROApp. Переопределяется в app_settings. */
export const ROLE_ORDER = ['master', 'reception', 'admin'] as const;
export type CommissionRole = typeof ROLE_ORDER[number];

type Rule = {
  id: number;
  scope: 'global' | 'role' | 'category' | 'service' | 'part';
  scope_id: number | null;
  user_id: number | null;
  role: string | null;
  calc_base: CommissionBase;
  percent: string | number;
  min_amount: string | number | null;
  per_unit: boolean;
  priority: number;
};

export type CommissionChainStep = {
  role: CommissionRole;
  percent: number;
  base: number;
  commission: number;
  remaining: number;
  employee_id: number | null;
  employee_name: string | null;
};

export type CommissionLine = {
  kind: 'service' | 'part';
  ref_id: number;
  name: string;
  quantity: number;
  amount: number;
  profit: number;
  employee_id: number | null;
  employee_name: string | null;
  calc_base: CommissionBase;
  percent: number;
  commission: number;
  rule_source: string;
  chain: CommissionChainStep[];
};

export type CommissionResult = {
  lines: CommissionLine[];
  by_employee: Array<{ employee_id: number | null; employee_name: string | null; total: number }>;
  total: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Наиболее конкретное правило, не относящееся к ролям. */
function pickBaseRule(rules: Rule[], employeeId: number | null, kind: 'service' | 'part', refId: number, categoryId: number | null): Rule | undefined {
  const forEmployee = (r: Rule) => r.user_id === null || r.user_id === employeeId;
  const tests: Array<(r: Rule) => boolean> = [
    (r) => r.scope === kind && r.scope_id === refId,
    (r) => r.scope === 'category' && categoryId !== null && r.scope_id === categoryId,
    (r) => r.scope === 'global' && r.user_id === employeeId,
    (r) => r.scope === 'global',
  ];
  for (const test of tests) {
    const found = rules.filter((r) => r.scope !== 'role' && forEmployee(r) && test(r)).sort((a, b) => b.priority - a.priority)[0];
    if (found) return found;
  }
  return undefined;
}

/** Правила каскада: роль + (конкретный сотрудник важнее общего правила). */
function roleRule(rules: Rule[], role: CommissionRole, employeeId: number | null): Rule | undefined {
  const candidates = rules.filter((r) => r.scope === 'role' && r.role === role && (r.user_id === null || r.user_id === employeeId));
  return candidates.sort((a, b) => {
    if (a.user_id !== b.user_id) return a.user_id === null ? 1 : -1; // конкретный сотрудник первым
    return b.priority - a.priority;
  })[0];
}

/** Порядок ролей из настроек; при любой проблеме — порядок по умолчанию. */
async function loadRoleOrder(): Promise<CommissionRole[]> {
  try {
    const res = await pool.query("SELECT value FROM app_settings WHERE key = 'commission_role_order'");
    const value = res.rows[0]?.value;
    if (Array.isArray(value)) {
      const order = value.filter((role): role is CommissionRole => (ROLE_ORDER as readonly string[]).includes(String(role)));
      if (order.length > 0) return order;
    }
  } catch { /* таблицы может не быть — работаем по умолчанию */ }
  return [...ROLE_ORDER];
}

export async function computeOrderCommissions(orderId: number): Promise<CommissionResult> {
  const orderRes = await pool.query(
    'SELECT id, master_id, created_by, master_commission_pct FROM orders WHERE id = $1',
    [orderId],
  );
  if (orderRes.rows.length === 0) throw new Error('Заказ не найден');
  const order = orderRes.rows[0];

  const servicesRes = await pool.query(
    `SELECT osrv.service_id, osrv.quantity, osrv.price_at_moment, osrv.technician_id,
            osrv.master_commission_pct_at_moment, s.name, s.master_commission_pct,
            u.name AS technician_name
       FROM order_services osrv
       JOIN services s ON s.id = osrv.service_id
       LEFT JOIN users u ON u.id = osrv.technician_id
      WHERE osrv.order_id = $1`,
    [orderId],
  );

  const partsRes = await pool.query(
    `SELECT op.part_id, op.quantity_used, op.selling_price_at_moment, op.purchase_price_at_moment,
            p.name, p.category_id
       FROM order_parts op
       JOIN parts p ON p.id = op.part_id
      WHERE op.order_id = $1`,
    [orderId],
  );

  const rulesRes = await pool.query('SELECT * FROM commission_rules');
  const rules = rulesRes.rows as Rule[];
  const roleOrder = await loadRoleOrder();

  const employeeNames = new Map<number, string>();
  const ids = new Set<number>();
  for (const row of servicesRes.rows) if (row.technician_id) ids.add(row.technician_id);
  if (order.master_id) ids.add(order.master_id);
  if (order.created_by) ids.add(order.created_by);
  if (ids.size > 0) {
    const usersRes = await pool.query('SELECT id, name FROM users WHERE id = ANY($1)', [[...ids]]);
    for (const u of usersRes.rows) employeeNames.set(u.id, u.name);
  }

  const lines: CommissionLine[] = [];

  function buildLine(input: {
    kind: 'service' | 'part';
    refId: number;
    name: string;
    quantity: number;
    amount: number;
    profit: number;
    categoryId: number | null;
    technicianId: number | null;
    fallbackPercent: number;
  }): CommissionLine {
    const ownerId = input.technicianId ?? order.master_id ?? null;
    const baseRule = pickBaseRule(rules, ownerId, input.kind, input.refId, input.categoryId);
    const calcBase: CommissionBase = baseRule?.calc_base ?? 'amount';
    const base = calcBase === 'profit' ? input.profit : input.amount;
    const thresholdOk = !baseRule || baseRule.min_amount === null || input.amount >= Number(baseRule.min_amount);

    const roleEmployees: Record<CommissionRole, number | null> = {
      master: input.technicianId ?? order.master_id ?? null,
      reception: order.created_by ?? null,
      admin: null,
    };

    const chain: CommissionChainStep[] = [];
    let remaining = base;

    for (const role of roleOrder) {
      const rule = roleRule(rules, role, roleEmployees[role]);
      if (!rule) continue;
      const percent = Number(rule.percent);
      const commission = thresholdOk ? round2(remaining * percent / 100) : 0;
      remaining = round2(remaining - commission);
      chain.push({
        role, percent, base: round2(remaining + commission), commission, remaining,
        employee_id: roleEmployees[role],
        employee_name: roleEmployees[role] ? employeeNames.get(roleEmployees[role]!) ?? null : null,
      });
    }

    if (chain.length > 0) {
      const total = round2(chain.reduce((sum, step) => sum + step.commission, 0));
      return {
        kind: input.kind, ref_id: input.refId, name: input.name, quantity: input.quantity,
        amount: round2(input.amount), profit: round2(input.profit),
        employee_id: ownerId, employee_name: ownerId ? employeeNames.get(ownerId) ?? null : null,
        calc_base: calcBase, percent: round2(chain.reduce((sum, s) => sum + s.percent, 0)),
        commission: total, rule_source: 'каскад ролей', chain,
      };
    }

    // Фолбэк без каскада: старое поведение.
    const percent = baseRule ? Number(baseRule.percent) : input.fallbackPercent;
    const commission = thresholdOk ? round2(base * percent / 100) : 0;
    return {
      kind: input.kind, ref_id: input.refId, name: input.name, quantity: input.quantity,
      amount: round2(input.amount), profit: round2(input.profit),
      employee_id: ownerId, employee_name: ownerId ? employeeNames.get(ownerId) ?? null : null,
      calc_base: calcBase, percent, commission,
      rule_source: baseRule ? baseRule.scope : 'old-default', chain: [],
    };
  }

  for (const row of servicesRes.rows) {
    const quantity = Number(row.quantity) || 1;
    const unit = Number(row.price_at_moment) || 0;
    lines.push(buildLine({
      kind: 'service', refId: row.service_id, name: row.name, quantity,
      amount: unit * quantity, profit: unit * quantity, categoryId: null,
      technicianId: row.technician_id ?? null,
      fallbackPercent: Number(row.master_commission_pct_at_moment ?? row.master_commission_pct ?? order.master_commission_pct ?? 0),
    }));
  }

  for (const row of partsRes.rows) {
    const quantity = Number(row.quantity_used) || 1;
    const unit = Number(row.selling_price_at_moment) || 0;
    const purchase = Number(row.purchase_price_at_moment) || 0;
    lines.push(buildLine({
      kind: 'part', refId: row.part_id, name: row.name, quantity,
      amount: unit * quantity, profit: (unit - purchase) * quantity,
      categoryId: row.category_id ?? null,
      technicianId: order.master_id ?? null,
      fallbackPercent: Number(order.master_commission_pct ?? 0),
    }));
  }

  const byEmployee = new Map<string, { employee_id: number | null; employee_name: string | null; total: number }>();
  function addTo(employeeId: number | null, employeeName: string | null, amount: number) {
    const key = String(employeeId ?? 'none');
    const current = byEmployee.get(key) ?? { employee_id: employeeId, employee_name: employeeName, total: 0 };
    current.total = round2(current.total + amount);
    if (!current.employee_name && employeeName) current.employee_name = employeeName;
    byEmployee.set(key, current);
  }

  for (const line of lines) {
    if (line.chain.length > 0) {
      for (const step of line.chain) addTo(step.employee_id, step.employee_name, step.commission);
    } else {
      addTo(line.employee_id, line.employee_name, line.commission);
    }
  }

  return {
    lines,
    by_employee: [...byEmployee.values()].sort((a, b) => b.total - a.total),
    total: round2(lines.reduce((sum, line) => sum + line.commission, 0)),
  };
}
