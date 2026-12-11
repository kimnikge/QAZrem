/**
 * Расчёт комиссий по заказу — модель ROApp.
 *
 * Правило ищется по принципу «самое конкретное выигрывает»:
 *   service (конкретная услуга) → part (конкретная запчасть) → category → role → global.
 * Если правил нет, работает старое поведение: процент услуги, процент пользователя, процент заказа.
 *
 * База расчёта: amount — сумма строки, profit — сумма минус закупка.
 * per_unit: процент берётся с единицы, затем умножается на количество.
 * min_amount: правило применяется только если сумма строки не меньше порога.
 */
import { pool } from '../db/pool.js';

export type CommissionBase = 'amount' | 'profit';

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
};

export type CommissionResult = {
  lines: CommissionLine[];
  by_employee: Array<{ employee_id: number | null; employee_name: string | null; total: number }>;
  total: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

function pickRule(rules: Rule[], employeeId: number | null, kind: 'service' | 'part', refId: number, categoryId: number | null): Rule | undefined {
  const forEmployee = (r: Rule) => r.user_id === null || r.user_id === employeeId;
  const bySpecificity: Array<(r: Rule) => boolean> = [
    (r) => r.scope === kind && r.scope_id === refId,
    (r) => r.scope === 'category' && categoryId !== null && r.scope_id === categoryId,
    (r) => r.scope === 'role' && r.user_id === employeeId,
    (r) => r.scope === 'global',
  ];
  for (const test of bySpecificity) {
    const found = rules.filter((r) => forEmployee(r) && test(r)).sort((a, b) => b.priority - a.priority)[0];
    if (found) return found;
  }
  return undefined;
}

export async function computeOrderCommissions(orderId: number): Promise<CommissionResult> {
  const orderRes = await pool.query(
    'SELECT id, master_id, master_commission_pct FROM orders WHERE id = $1',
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

  const lines: CommissionLine[] = [];

  for (const row of servicesRes.rows) {
    const quantity = Number(row.quantity) || 1;
    const unit = Number(row.price_at_moment) || 0;
    const amount = unit * quantity;
    const employeeId = row.technician_id ?? order.master_id ?? null;
    const rule = pickRule(rules, employeeId, 'service', row.service_id, null);

    let calcBase: CommissionBase = 'amount';
    let percent = Number(row.master_commission_pct_at_moment ?? row.master_commission_pct ?? order.master_commission_pct ?? 0);
    let perUnit = false;
    let ruleSource = 'service-default';
    let thresholdOk = true;

    if (rule) {
      calcBase = rule.calc_base;
      percent = Number(rule.percent);
      perUnit = rule.per_unit;
      ruleSource = rule.scope;
      thresholdOk = rule.min_amount === null || amount >= Number(rule.min_amount);
    }

    const base = calcBase === 'profit' ? amount : amount;
    const commission = thresholdOk
      ? (perUnit ? round2(base / quantity * percent / 100) * quantity : round2(base * percent / 100))
      : 0;

    lines.push({
      kind: 'service', ref_id: row.service_id, name: row.name, quantity,
      amount: round2(amount), profit: round2(amount),
      employee_id: employeeId, employee_name: row.technician_name ?? null,
      calc_base: calcBase, percent, commission: round2(commission), rule_source: ruleSource,
    });
  }

  for (const row of partsRes.rows) {
    const quantity = Number(row.quantity_used) || 1;
    const unit = Number(row.selling_price_at_moment) || 0;
    const purchase = Number(row.purchase_price_at_moment) || 0;
    const amount = unit * quantity;
    const profit = (unit - purchase) * quantity;
    const employeeId = order.master_id ?? null;
    const rule = pickRule(rules, employeeId, 'part', row.part_id, row.category_id ?? null);

    let calcBase: CommissionBase = 'amount';
    let percent = Number(order.master_commission_pct ?? 0);
    let perUnit = false;
    let ruleSource = 'order-default';
    let thresholdOk = true;

    if (rule) {
      calcBase = rule.calc_base;
      percent = Number(rule.percent);
      perUnit = rule.per_unit;
      ruleSource = rule.scope;
      thresholdOk = rule.min_amount === null || amount >= Number(rule.min_amount);
    }

    const base = calcBase === 'profit' ? profit : amount;
    const commission = thresholdOk
      ? (perUnit ? round2(base / quantity * percent / 100) * quantity : round2(base * percent / 100))
      : 0;

    lines.push({
      kind: 'part', ref_id: row.part_id, name: row.name, quantity,
      amount: round2(amount), profit: round2(profit),
      employee_id: employeeId, employee_name: null,
      calc_base: calcBase, percent, commission: round2(commission), rule_source: ruleSource,
    });
  }

  const byEmployee = new Map<string, { employee_id: number | null; employee_name: string | null; total: number }>();
  for (const line of lines) {
    const key = String(line.employee_id ?? 'none');
    const current = byEmployee.get(key) ?? { employee_id: line.employee_id, employee_name: line.employee_name, total: 0 };
    current.total = round2(current.total + line.commission);
    if (!current.employee_name && line.employee_name) current.employee_name = line.employee_name;
    byEmployee.set(key, current);
  }

  return {
    lines,
    by_employee: [...byEmployee.values()].sort((a, b) => b.total - a.total),
    total: round2(lines.reduce((sum, line) => sum + line.commission, 0)),
  };
}
