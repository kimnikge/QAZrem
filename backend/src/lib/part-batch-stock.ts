// ═══════════════════════════════════════════════════════════
// Партии по складам (Phase 1).
//
// Единственный слой, который меняет part_batch_stock.
// Триггеры миграции 1721050000000 поддерживают:
//   part_batches.current_quantity = SUM(part_batch_stock.quantity)
//   part_locations.quantity       = SUM(part_batch_stock.quantity)
//   parts.quantity                = SUM(part_batches.current_quantity)
// ═══════════════════════════════════════════════════════════

import type { PoolClient } from 'pg';
import { BadRequestError } from './errors.js';
import { getDefaultLocationId } from './part-locations.js';

export interface BatchStockUsage {
  batchId: number;
  batchNumber: string;
  qty: number;
  price: number;
  locationId: number;
}

async function resolveLocationId(
  client: PoolClient,
  locationId: number | null | undefined,
): Promise<number> {
  return locationId ?? (await getDefaultLocationId(client));
}

/** Зачислить количество конкретной партии на склад. */
export async function depositBatchStock(
  client: PoolClient,
  batchId: number,
  locationId: number | null | undefined,
  qty: number,
): Promise<number> {
  const locId = await resolveLocationId(client, locationId);

  await client.query(
    `INSERT INTO part_batch_stock (batch_id, location_id, quantity, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (batch_id, location_id)
     DO UPDATE SET quantity = part_batch_stock.quantity + EXCLUDED.quantity,
                   updated_at = NOW()`,
    [batchId, locId, qty],
  );

  return locId;
}

/**
 * FIFO-списание по складу (locationId задан) или по всем складам
 * (locationId = null — совместимость со старым поведением).
 */
export async function withdrawBatchStockFifo(
  client: PoolClient,
  partId: number,
  qty: number,
  locationId?: number | null,
  errorMessage?: (missing: number) => string,
): Promise<BatchStockUsage[]> {
  const params: unknown[] = [partId];
  let where = 'pb.part_id = $1 AND pbs.quantity > 0';

  if (locationId) {
    params.push(locationId);
    where += ` AND pbs.location_id = $${params.length}`;
  }

  const rows = await client.query(
    `SELECT pbs.batch_id, pbs.location_id, pbs.quantity,
            pb.batch_number, pb.purchase_price
     FROM part_batch_stock pbs
     JOIN part_batches pb ON pb.id = pbs.batch_id
     WHERE ${where}
     ORDER BY pb.expiry_date ASC NULLS LAST, pb.received_at ASC, pb.id ASC, pbs.location_id ASC
     FOR UPDATE OF pbs`,
    params,
  );

  const used: BatchStockUsage[] = [];
  let remaining = qty;

  for (const row of rows.rows) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(row.quantity));
    remaining -= take;

    await client.query(
      `UPDATE part_batch_stock
       SET quantity = quantity - $1, updated_at = NOW()
       WHERE batch_id = $2 AND location_id = $3`,
      [take, row.batch_id, row.location_id],
    );

    used.push({
      batchId: row.batch_id,
      batchNumber: row.batch_number,
      qty: take,
      price: Number(row.purchase_price),
      locationId: row.location_id,
    });
  }

  if (remaining > 0) {
    throw new BadRequestError(
      errorMessage
        ? errorMessage(remaining)
        : `Недостаточно остатка на складе: не хватает ${remaining}шт.`,
    );
  }

  return used;
}

/** Снять количество конкретной партии (для возврата поставщику). */
export async function withdrawBatchStockForBatch(
  client: PoolClient,
  batchId: number,
  partId: number,
  qty: number,
  locationId?: number | null,
): Promise<BatchStockUsage[]> {
  const params: unknown[] = [batchId, partId];
  let where = 'pbs.batch_id = $1 AND pb.part_id = $2 AND pbs.quantity > 0';
  if (locationId) {
    params.push(locationId);
    where += ` AND pbs.location_id = $${params.length}`;
  }

  const rows = await client.query(
    `SELECT pbs.batch_id, pbs.location_id, pbs.quantity,
            pb.batch_number, pb.purchase_price
     FROM part_batch_stock pbs
     JOIN part_batches pb ON pb.id = pbs.batch_id
     WHERE ${where}
     ORDER BY pbs.location_id ASC
     FOR UPDATE OF pbs`,
    params,
  );

  const used: BatchStockUsage[] = [];
  let remaining = qty;

  for (const row of rows.rows) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(row.quantity));
    remaining -= take;

    await client.query(
      `UPDATE part_batch_stock
       SET quantity = quantity - $1, updated_at = NOW()
       WHERE batch_id = $2 AND location_id = $3`,
      [take, row.batch_id, row.location_id],
    );

    used.push({
      batchId: row.batch_id,
      batchNumber: row.batch_number,
      qty: take,
      price: Number(row.purchase_price),
      locationId: row.location_id,
    });
  }

  if (remaining > 0) {
    throw new BadRequestError(`Недостаточно остатка в партии: не хватает ${remaining}шт.`);
  }

  return used;
}

/** Перемещение между складами с сохранением партий. */
export async function transferBatchStock(
  client: PoolClient,
  partId: number,
  fromLocationId: number,
  toLocationId: number,
  qty: number,
): Promise<BatchStockUsage[]> {
  const used = await withdrawBatchStockFifo(
    client,
    partId,
    qty,
    fromLocationId,
    (missing) => `Недостаточно на складе-источнике: не хватает ${missing}шт.`,
  );

  for (const u of used) {
    await depositBatchStock(client, u.batchId, toLocationId, u.qty);
  }

  return used;
}

/** Остаток конкретной партии на складе. */
export async function getBatchStockBalance(
  client: PoolClient,
  batchId: number,
  locationId: number,
): Promise<number> {
  const res = await client.query(
    `SELECT COALESCE(quantity, 0)::int AS qty
     FROM part_batch_stock
     WHERE batch_id = $1 AND location_id = $2`,
    [batchId, locationId],
  );
  return res.rows[0]?.qty ?? 0;
}

/**
 * Создать служебную партию для возврата старой позиции заказа,
 * у которой не было batch_id, и зачислить её на склад.
 */
export async function createReturnBatch(
  client: PoolClient,
  partId: number,
  qty: number,
  purchasePrice: number,
  locationId?: number | null,
): Promise<{ batchId: number; batchNumber: string; locationId: number }> {
  const supplier = await client.query('SELECT id FROM suppliers ORDER BY id LIMIT 1');
  let supplierId: number;

  if (supplier.rows.length > 0) {
    supplierId = supplier.rows[0].id;
  } else {
    const created = await client.query(
      `INSERT INTO suppliers (name, notes)
       VALUES ('Неизвестный поставщик (система)', 'Автосоздан для возвратов')
       RETURNING id`,
    );
    supplierId = created.rows[0].id;
  }

  const batchNumber = `RETURN-${partId}-${Date.now()}`;
  const batch = await client.query(
    `INSERT INTO part_batches (
       part_id, batch_number, supplier_id, purchase_price,
       initial_quantity, current_quantity, received_at
     )
     VALUES ($1, $2, $3, $4, $5, 0, CURRENT_DATE)
     RETURNING id`,
    [partId, batchNumber, supplierId, purchasePrice, qty],
  );

  const locId = await depositBatchStock(client, batch.rows[0].id, locationId, qty);

  return {
    batchId: batch.rows[0].id,
    batchNumber,
    locationId: locId,
  };
}
