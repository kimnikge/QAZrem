/**
 * Журнал событий заказа — аналог вкладки «All events» в ROApp.
 *
 * Пишем всё, что меняет заказ: создание, смену статуса, правку полей,
 * добавление и удаление услуг/запчастей, платежи и комментарии.
 */
import { pool } from '../db/pool.js';

export type OrderEventKind =
  | 'created' | 'status' | 'field' | 'service_added' | 'service_removed'
  | 'part_added' | 'part_removed' | 'payment' | 'comment' | 'sum_changed';

export type OrderEvent = {
  id: number;
  order_id: number;
  user_id: number | null;
  user_name: string | null;
  kind: OrderEventKind;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  comment: string | null;
  created_at: string;
};

/** Записать событие. Ошибки логирования не должны ломать основную операцию. */
export async function logOrderEvent(input: {
  orderId: number;
  userId?: number | null;
  kind: OrderEventKind;
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  comment?: string | null;
}): Promise<void> {
  const asText = (value: unknown): string | null => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  try {
    await pool.query(
      `INSERT INTO order_events (order_id, user_id, kind, field, old_value, new_value, comment)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [input.orderId, input.userId ?? null, input.kind, input.field ?? null,
       asText(input.oldValue), asText(input.newValue), input.comment ?? null],
    );
  } catch {
    // журнал не должен ронять заказ
  }
}

/** Лента событий заказа, новые сверху. */
export async function listOrderEvents(orderId: number, limit = 200): Promise<OrderEvent[]> {
  const result = await pool.query(
    `SELECT e.*, u.name AS user_name
       FROM order_events e
       LEFT JOIN users u ON u.id = e.user_id
      WHERE e.order_id = $1
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT $2`,
    [orderId, limit],
  );
  return result.rows as OrderEvent[];
}
