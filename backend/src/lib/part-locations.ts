// Склады (locations) и склад по умолчанию.
// Остатки ведутся в part_batch_stock; прямой записью в part_locations
// больше не пользуемся — агрегат обновляют триггеры миграции 1721050000000.

import type { PoolClient } from 'pg';
import { BadRequestError } from './errors.js';

/** ID склада по умолчанию (кэш между запросами) */
let defaultLocationId: number | null = null;

/** Возвращает id первого реального склада (is_stock_location = TRUE). */
export async function getDefaultLocationId(client: PoolClient): Promise<number> {
  if (defaultLocationId !== null) return defaultLocationId;

  const res = await client.query(
    `SELECT id FROM locations
     WHERE is_stock_location = TRUE
     ORDER BY id
     LIMIT 1`
  );
  if (res.rows.length === 0) {
    throw new BadRequestError(
      'Не найден склад (locations.is_stock_location = TRUE). Примените миграцию 1721050000000_part_batch_stock'
    );
  }
  const id: number = res.rows[0].id;
  defaultLocationId = id;
  return id;
}
