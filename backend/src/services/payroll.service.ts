/**
 * Зарплатный контур: начисление комиссий на баланс сотрудника и выплаты.
 *
 * Правило ROApp: комиссия начисляется, когда заказ закрыт; при отмене/возврате
 * начисление сторнируется. Баланс = сумма всех записей журнала.
 */
import { pool } from '../db/pool.js';
import { computeOrderCommissions } from './commission.service.js';

export type LedgerEntry = {
  id: number;
  employee_id: number;
  employee_name: string | null;
  kind: 'accrual' | 'payout' | 'adjustment';
  order_id: number | null;
  amount: string;
  comment: string | null;
  created_at: string;
};

/** Начислить комиссии по заказу. Повторный вызов сначала сторнирует прошлое начисление. */
export async function accrueOrder(orderId: number, userId: number, comment?: string): Promise<{ accrued: number; total: number }> {
  await reverseOrder(orderId, userId, 'Пересчёт начисления');

  const result = await computeOrderCommissions(orderId);
  let accrued = 0;
  for (const entry of result.by_employee) {
    if (!entry.employee_id || entry.total <= 0) continue;
    await pool.query(
      `INSERT INTO employee_ledger (employee_id, kind, order_id, amount, comment, created_by)
       VALUES ($1, 'accrual', $2, $3, $4, $5)`,
      [entry.employee_id, orderId, entry.total, comment ?? `Комиссия по заказу №${orderId}`, userId],
    );
    accrued += entry.total;
  }
  return { accrued, total: result.total };
}

/** Сторнировать начисления по заказу (отмена заказа или пересчёт). */
export async function reverseOrder(orderId: number, userId: number, comment = 'Сторно начисления'): Promise<number> {
  const existing = await pool.query(
    `SELECT employee_id, COALESCE(SUM(amount), 0) AS total
       FROM employee_ledger
      WHERE order_id = $1 AND kind IN ('accrual', 'adjustment')
      GROUP BY employee_id`,
    [orderId],
  );
  let reversed = 0;
  for (const row of existing.rows) {
    if (Number(row.total) === 0) continue;
    await pool.query(
      `INSERT INTO employee_ledger (employee_id, kind, order_id, amount, comment, created_by)
       VALUES ($1, 'adjustment', $2, $3, $4, $5)`,
      [row.employee_id, orderId, -Number(row.total), comment, userId],
    );
    reversed += Number(row.total);
  }
  return reversed;
}

/** Выплата сотруднику: уменьшает баланс. */
export async function createPayout(employeeId: number, amount: number, userId: number, comment?: string): Promise<void> {
  await pool.query(
    `INSERT INTO employee_ledger (employee_id, kind, amount, comment, created_by)
     VALUES ($1, 'payout', $2, $3, $4)`,
    [employeeId, -Math.abs(amount), comment ?? 'Выплата', userId],
  );
}

/** Балансы по сотрудникам. */
export async function balances(): Promise<Array<{ employee_id: number; employee_name: string; accrued: number; paid: number; balance: number }>> {
  const result = await pool.query(
    `SELECT l.employee_id, u.name AS employee_name,
            COALESCE(SUM(CASE WHEN l.kind IN ('accrual', 'adjustment') THEN l.amount ELSE 0 END), 0) AS accrued,
            COALESCE(SUM(CASE WHEN l.kind = 'payout' THEN -l.amount ELSE 0 END), 0) AS paid,
            COALESCE(SUM(l.amount), 0) AS balance
       FROM employee_ledger l
       JOIN users u ON u.id = l.employee_id
      GROUP BY l.employee_id, u.name
      ORDER BY balance DESC`,
  );
  return result.rows.map(r => ({
    employee_id: r.employee_id, employee_name: r.employee_name,
    accrued: Number(r.accrued), paid: Number(r.paid), balance: Number(r.balance),
  }));
}

/** Журнал по сотруднику. */
export async function ledger(employeeId: number, limit = 200): Promise<LedgerEntry[]> {
  const result = await pool.query(
    `SELECT l.*, u.name AS employee_name
       FROM employee_ledger l
       LEFT JOIN users u ON u.id = l.employee_id
      WHERE l.employee_id = $1
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT $2`,
    [employeeId, limit],
  );
  return result.rows as LedgerEntry[];
}
