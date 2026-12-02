// ═══════════════════════════════════════════════════════════
// Документы склада (Phase 2)
//
// draft → posted → cancelled. Проведённый документ не редактируется.
// Отмена проведённого создаёт обратные движения и запись 'reversal'
// в part_movements; остатки меняются только через part_batch_stock.
// ═══════════════════════════════════════════════════════════

import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { withTransaction } from '../../db/withTransaction.js';
import { BadRequestError, NotFoundError } from '../../lib/errors.js';
import { withdrawFifo } from '../../lib/fifo.js';
import {
  depositBatchStock,
  transferBatchStock,
  withdrawBatchStockForBatch,
  withdrawBatchStockFifo,
} from '../../lib/part-batch-stock.js';

export type StockDocumentType = 'receipt' | 'writeoff' | 'transfer' | 'supplier_return';
export type StockDocumentStatus = 'draft' | 'posted' | 'cancelled';

export interface StockDocumentItemInput {
  part_id: number;
  quantity: number;
  batch_id?: number | null;
  batch_number?: string | null;
  purchase_price?: number | null;
  selling_price?: number | null;
  expiry_date?: string | null;
  comment?: string | null;
}

export interface CreateStockDocumentInput {
  doc_type: StockDocumentType;
  from_location_id?: number | null;
  to_location_id?: number | null;
  supplier_id?: number | null;
  order_id?: number | null;
  reason?: string | null;
  comment?: string | null;
  is_multi_step?: boolean;
  items: StockDocumentItemInput[];
}

const NUMBER_PREFIX: Record<StockDocumentType, string> = {
  receipt: 'REC',
  writeoff: 'WOF',
  transfer: 'TRF',
  supplier_return: 'SRT',
};

async function nextDocumentNumber(client: PoolClient, type: StockDocumentType): Promise<string> {
  const seq = await client.query(`SELECT nextval('stock_document_number_seq')::int AS n`);
  const n = String(seq.rows[0].n).padStart(6, '0');
  return `${NUMBER_PREFIX[type]}-${n}`;
}

async function addEvent(
  client: PoolClient,
  documentId: number,
  userId: number,
  eventType: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  await client.query(
    `INSERT INTO stock_document_events (document_id, user_id, event_type, payload)
     VALUES ($1, $2, $3, $4)`,
    [documentId, userId, eventType, JSON.stringify(payload)],
  );
}

async function getDocumentWithClient(
  client: PoolClient | typeof pool,
  id: number,
): Promise<Record<string, unknown>> {
  const doc = await client.query(
    `SELECT d.*,
       fl.name AS from_location_name,
       tl.name AS to_location_name,
       s.name AS supplier_name,
       u.name AS created_by_name
     FROM stock_documents d
     LEFT JOIN locations fl ON fl.id = d.from_location_id
     LEFT JOIN locations tl ON tl.id = d.to_location_id
     LEFT JOIN suppliers s ON s.id = d.supplier_id
     JOIN users u ON u.id = d.created_by
     WHERE d.id = $1`,
    [id],
  );
  if (doc.rows.length === 0) throw new NotFoundError('Документ склада');

  const items = await client.query(
    `SELECT i.*, p.name AS part_name, p.sku, p.unit
     FROM stock_document_items i
     JOIN parts p ON p.id = i.part_id
     WHERE i.document_id = $1
     ORDER BY i.id`,
    [id],
  );

  const events = await client.query(
    `SELECT e.*, u.name AS user_name
     FROM stock_document_events e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE e.document_id = $1
     ORDER BY e.created_at ASC, e.id ASC`,
    [id],
  );

  return { ...doc.rows[0], items: items.rows, events: events.rows };
}

export async function getStockDocument(id: number): Promise<Record<string, unknown>> {
  return getDocumentWithClient(pool, id);
}

export async function listStockDocuments(filters: {
  type?: string;
  status?: string;
  from?: string;
  to?: string;
  location_id?: number;
}): Promise<Record<string, unknown>[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (filters.type) {
    conditions.push(`d.doc_type = $${idx++}`);
    params.push(filters.type);
  }
  if (filters.status) {
    conditions.push(`d.status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters.from) {
    conditions.push(`d.created_at >= $${idx++}`);
    params.push(filters.from);
  }
  if (filters.to) {
    conditions.push(`d.created_at < ($${idx++}::date + INTERVAL '1 day')`);
    params.push(filters.to);
  }
  if (filters.location_id) {
    conditions.push(`(d.from_location_id = $${idx} OR d.to_location_id = $${idx})`);
    params.push(filters.location_id);
    idx++;
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
  const result = await pool.query(
    `SELECT d.*,
       fl.name AS from_location_name,
       tl.name AS to_location_name,
       s.name AS supplier_name,
       u.name AS created_by_name,
       (SELECT COUNT(*)::int FROM stock_document_items i WHERE i.document_id = d.id) AS items_count,
       (SELECT COALESCE(SUM(i.quantity), 0)::int FROM stock_document_items i WHERE i.document_id = d.id) AS total_quantity
     FROM stock_documents d
     LEFT JOIN locations fl ON fl.id = d.from_location_id
     LEFT JOIN locations tl ON tl.id = d.to_location_id
     LEFT JOIN suppliers s ON s.id = d.supplier_id
     JOIN users u ON u.id = d.created_by
     ${where}
     ORDER BY d.created_at DESC, d.id DESC
     LIMIT 300`,
    params,
  );
  return result.rows;
}

export async function createStockDocument(
  input: CreateStockDocumentInput,
  userId: number,
): Promise<Record<string, unknown>> {
  if (input.items.length === 0) throw new BadRequestError('Документ должен содержать строки');

  return withTransaction(async (client) => {
    const number = await nextDocumentNumber(client, input.doc_type);

    const doc = await client.query(
      `INSERT INTO stock_documents
        (doc_type, number, status, from_location_id, to_location_id,
         supplier_id, order_id, reason, comment, created_by, is_multi_step)
       VALUES ($1, $2, 'draft', $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        input.doc_type,
        number,
        input.from_location_id ?? null,
        input.to_location_id ?? null,
        input.supplier_id ?? null,
        input.order_id ?? null,
        input.reason ?? null,
        input.comment ?? null,
        userId,
        input.is_multi_step === true,
      ],
    );
    const documentId = doc.rows[0].id;

    for (const item of input.items) {
      await client.query(
        `INSERT INTO stock_document_items
          (document_id, part_id, batch_id, batch_number, quantity,
           purchase_price, selling_price, expiry_date, comment)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          documentId,
          item.part_id,
          item.batch_id ?? null,
          item.batch_number ?? null,
          item.quantity,
          item.purchase_price ?? null,
          item.selling_price ?? null,
          item.expiry_date ?? null,
          item.comment ?? null,
        ],
      );
    }

    await addEvent(client, documentId, userId, 'created', { number });
    return getDocumentWithClient(client, documentId);
  });
}

export async function updateDraftStockDocument(
  id: number,
  input: Partial<CreateStockDocumentInput>,
  userId: number,
): Promise<Record<string, unknown>> {
  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT id, doc_type, status FROM stock_documents WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (current.rows.length === 0) throw new NotFoundError('Документ склада');
    if (current.rows[0].status !== 'draft') {
      throw new BadRequestError('Редактировать можно только черновик');
    }

    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    for (const key of ['from_location_id', 'to_location_id', 'supplier_id', 'order_id', 'reason', 'comment'] as const) {
      if (input[key] !== undefined) {
        fields.push(`${key} = $${idx++}`);
        params.push(input[key]);
      }
    }
    if (fields.length > 0) {
      params.push(id);
      await client.query(
        `UPDATE stock_documents SET ${fields.join(', ')} WHERE id = $${idx}`,
        params,
      );
    }

    if (input.items) {
      if (input.items.length === 0) throw new BadRequestError('Документ должен содержать строки');
      await client.query('DELETE FROM stock_document_items WHERE document_id = $1', [id]);
      for (const item of input.items) {
        await client.query(
          `INSERT INTO stock_document_items
            (document_id, part_id, batch_id, batch_number, quantity,
             purchase_price, selling_price, expiry_date, comment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            item.part_id,
            item.batch_id ?? null,
            item.batch_number ?? null,
            item.quantity,
            item.purchase_price ?? null,
            item.selling_price ?? null,
            item.expiry_date ?? null,
            item.comment ?? null,
          ],
        );
      }
    }

    await addEvent(client, id, userId, 'updated');
    return getDocumentWithClient(client, id);
  });
}

async function postReceipt(client: PoolClient, doc: any, items: any[]): Promise<void> {
  if (!doc.to_location_id) throw new BadRequestError('Не указан склад-получатель');
  if (!doc.supplier_id) throw new BadRequestError('Не указан поставщик');

  for (const item of items) {
    const part = await client.query(
      'SELECT id, purchase_price, selling_price FROM parts WHERE id = $1 FOR UPDATE',
      [item.part_id],
    );
    if (part.rows.length === 0) throw new NotFoundError('Запчасть');

    const batchNumber = item.batch_number || `BATCH-${doc.number}-${item.id}`;
    const purchasePrice = item.purchase_price ?? Number(part.rows[0].purchase_price);
    const sellingPrice = item.selling_price ?? Number(part.rows[0].selling_price);

    const batch = await client.query(
      `INSERT INTO part_batches
        (part_id, batch_number, supplier_id, purchase_price,
         initial_quantity, current_quantity, received_at, expiry_date)
       VALUES ($1, $2, $3, $4, $5, $5, CURRENT_DATE, $6)
       ON CONFLICT (part_id, batch_number)
       DO UPDATE SET current_quantity = part_batches.current_quantity + EXCLUDED.current_quantity,
                     expiry_date = COALESCE(EXCLUDED.expiry_date, part_batches.expiry_date)
       RETURNING id`,
      [item.part_id, batchNumber, doc.supplier_id, purchasePrice, item.quantity, item.expiry_date ?? null],
    );
    const batchId = batch.rows[0].id;

    await client.query(
      'UPDATE stock_document_items SET batch_id = $1, batch_number = $2 WHERE id = $3',
      [batchId, batchNumber, item.id],
    );
    await depositBatchStock(client, batchId, doc.to_location_id, item.quantity);

    await client.query(
      `INSERT INTO part_movements
        (part_id, type, quantity, document, batch_id, batch_number,
         location_id, document_id, document_item_id)
       VALUES ($1, 'incoming', $2, $3, $4, $5, $6, $7, $8)`,
      [item.part_id, item.quantity, doc.number, batchId, batchNumber,
       doc.to_location_id, doc.id, item.id],
    );

    // Фиксируем цены на момент прихода в строке документа
    await client.query(
      'UPDATE stock_document_items SET purchase_price = $1, selling_price = $2 WHERE id = $3',
      [purchasePrice, sellingPrice, item.id],
    );
  }
}

async function postWriteoff(client: PoolClient, doc: any, items: any[]): Promise<void> {
  if (!doc.from_location_id) throw new BadRequestError('Не указан склад списания');

  for (const item of items) {
    const used = await withdrawFifo(
      client,
      item.part_id,
      item.quantity,
      (missing) => `Недостаточно остатка на складе: не хватает ${missing}шт.`,
      doc.from_location_id,
    );
    for (const u of used) {
      await client.query(
        `INSERT INTO part_movements
          (part_id, type, quantity, document, batch_id, batch_number,
           location_id, document_id, document_item_id)
         VALUES ($1, 'writeoff', $2, $3, $4, $5, $6, $7, $8)`,
        [item.part_id, u.qty, doc.number, u.batchId, u.batchNumber,
         u.locationId, doc.id, item.id],
      );
    }
  }
}

async function getTransitLocationId(client: PoolClient): Promise<number> {
  const res = await client.query(
    'SELECT id FROM locations WHERE is_transit = TRUE ORDER BY id LIMIT 1',
  );
  if (res.rows.length === 0) throw new BadRequestError('Не найден виртуальный склад «В пути»');
  return res.rows[0].id;
}

async function postTransfer(
  client: PoolClient,
  doc: any,
  items: any[],
  destinationId: number,
): Promise<void> {
  if (!doc.from_location_id || !destinationId) {
    throw new BadRequestError('Не указаны склады отправления/назначения');
  }
  if (doc.from_location_id === destinationId) {
    throw new BadRequestError('Склады отправления и назначения совпадают');
  }

  for (const item of items) {
    const used = await transferBatchStock(
      client,
      item.part_id,
      doc.from_location_id,
      destinationId,
      item.quantity,
    );
    for (const u of used) {
      await client.query(
        `INSERT INTO part_movements
          (part_id, type, quantity, document, batch_id, batch_number,
           from_location_id, to_location_id, document_id, document_item_id)
         VALUES ($1, 'transfer', $2, $3, $4, $5, $6, $7, $8, $9)`,
        [item.part_id, u.qty, doc.number, u.batchId, u.batchNumber,
         doc.from_location_id, destinationId, doc.id, item.id],
      );
    }
  }
}

async function postSupplierReturn(client: PoolClient, doc: any, items: any[]): Promise<void> {
  if (!doc.from_location_id) throw new BadRequestError('Не указан склад возврата');

  for (const item of items) {
    if (!item.batch_id) throw new BadRequestError('Для возврата поставщику нужна партия');
    const used = await withdrawBatchStockForBatch(
      client,
      item.batch_id,
      item.part_id,
      item.quantity,
    );
    for (const u of used) {
      await client.query(
        `INSERT INTO part_movements
          (part_id, type, quantity, document, batch_id, batch_number,
           location_id, supplier_id, document_id, document_item_id)
         VALUES ($1, 'return_supplier', $2, $3, $4, $5, $6, $7, $8, $9)`,
        [item.part_id, u.qty, doc.number, item.batch_id, u.batchNumber,
         u.locationId, doc.supplier_id, doc.id, item.id],
      );
    }
  }
}

export async function postStockDocument(
  id: number,
  userId: number,
): Promise<Record<string, unknown>> {
  return withTransaction(async (client) => {
    const docResult = await client.query(
      'SELECT * FROM stock_documents WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (docResult.rows.length === 0) throw new NotFoundError('Документ склада');
    const doc = docResult.rows[0];
    if (doc.status !== 'draft') throw new BadRequestError('Провести можно только черновик');

    const itemsResult = await client.query(
      'SELECT * FROM stock_document_items WHERE document_id = $1 ORDER BY id',
      [id],
    );
    const items = itemsResult.rows;
    if (items.length === 0) throw new BadRequestError('Документ не содержит строк');

    let transferToTransit = false;

    switch (doc.doc_type) {
      case 'receipt':
        await postReceipt(client, doc, items);
        break;
      case 'writeoff':
        await postWriteoff(client, doc, items);
        break;
      case 'transfer':
        if (doc.is_multi_step) {
          const transitId = await getTransitLocationId(client);
          await postTransfer(client, doc, items, transitId);
          transferToTransit = true;
        } else {
          await postTransfer(client, doc, items, doc.to_location_id);
        }
        break;
      case 'supplier_return':
        await postSupplierReturn(client, doc, items);
        break;
      default:
        throw new BadRequestError('Неизвестный тип документа');
    }

    if (transferToTransit) {
      await client.query(
        `UPDATE stock_documents
         SET status = 'in_transit', posted_at = NOW(), shipped_at = NOW()
         WHERE id = $1`,
        [id],
      );
      await addEvent(client, id, userId, 'shipped');
    } else {
      await client.query(
        `UPDATE stock_documents
         SET status = 'posted', posted_at = NOW()
         WHERE id = $1`,
        [id],
      );
      await addEvent(client, id, userId, 'posted');
    }
    return getDocumentWithClient(client, id);
  });
}

export async function receiveStockDocument(
  id: number,
  userId: number,
): Promise<Record<string, unknown>> {
  return withTransaction(async (client) => {
    const docResult = await client.query(
      'SELECT * FROM stock_documents WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (docResult.rows.length === 0) throw new NotFoundError('Документ склада');
    const doc = docResult.rows[0];
    if (doc.doc_type !== 'transfer' || !doc.is_multi_step) {
      throw new BadRequestError('Принять можно только многоэтапное перемещение');
    }
    if (doc.status !== 'in_transit') {
      throw new BadRequestError('Перемещение не находится в пути');
    }
    if (!doc.to_location_id) throw new BadRequestError('Не указан склад-получатель');

    const transitId = await getTransitLocationId(client);
    const movements = await client.query(
      `SELECT * FROM part_movements
       WHERE document_id = $1 AND type = 'transfer' AND to_location_id = $2
       ORDER BY id`,
      [id, transitId],
    );
    if (movements.rows.length === 0) {
      throw new BadRequestError('В пути нет движений для принятия');
    }

    for (const m of movements.rows) {
      const used = await transferBatchStock(
        client,
        m.part_id,
        transitId,
        doc.to_location_id,
        Number(m.quantity),
      );
      for (const u of used) {
        await client.query(
          `INSERT INTO part_movements
            (part_id, type, quantity, document, batch_id, batch_number,
             from_location_id, to_location_id, document_id, document_item_id)
           VALUES ($1, 'transfer', $2, $3, $4, $5, $6, $7, $8, $9)`,
          [m.part_id, u.qty, doc.number, u.batchId, u.batchNumber,
           transitId, doc.to_location_id, doc.id, m.document_item_id],
        );
      }
    }

    await client.query(
      `UPDATE stock_documents
       SET status = 'posted', received_at = NOW()
       WHERE id = $1`,
      [id],
    );
    await addEvent(client, id, userId, 'received');
    return getDocumentWithClient(client, id);
  });
}

async function reverseMovements(client: PoolClient, doc: any, userId: number): Promise<void> {
  const movements = await client.query(
    `SELECT * FROM part_movements
     WHERE document_id = $1 AND type <> 'reversal'
     ORDER BY id DESC`,
    [doc.id],
  );

  for (const m of movements.rows) {
    const qty = Number(m.quantity);

    if (m.type === 'incoming') {
      const used = await withdrawBatchStockForBatch(client, m.batch_id, m.part_id, qty);
      for (const u of used) {
        await client.query(
          `INSERT INTO part_movements
            (part_id, type, quantity, document, batch_id, batch_number,
             location_id, document_id, document_item_id)
           VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7, $8)`,
          [m.part_id, u.qty, doc.number, u.batchId, u.batchNumber,
           u.locationId, doc.id, m.document_item_id],
        );
      }
    } else if (m.type === 'writeoff') {
      await depositBatchStock(client, m.batch_id, m.location_id, qty);
      await client.query(
        `INSERT INTO part_movements
          (part_id, type, quantity, document, batch_id, batch_number,
           location_id, document_id, document_item_id)
         VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7, $8)`,
        [m.part_id, qty, doc.number, m.batch_id, m.batch_number,
         m.location_id, doc.id, m.document_item_id],
      );
    } else if (m.type === 'transfer') {
      const used = await withdrawBatchStockForBatch(
        client,
        m.batch_id,
        m.part_id,
        qty,
        m.to_location_id,
      );
      for (const u of used) {
        await depositBatchStock(client, u.batchId, m.from_location_id, u.qty);
        await client.query(
          `INSERT INTO part_movements
            (part_id, type, quantity, document, batch_id, batch_number,
             from_location_id, to_location_id, document_id, document_item_id)
           VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7, $8, $9)`,
          [m.part_id, u.qty, doc.number, u.batchId, u.batchNumber,
           m.to_location_id, m.from_location_id, doc.id, m.document_item_id],
        );
      }
    } else if (m.type === 'return_supplier') {
      await depositBatchStock(client, m.batch_id, m.location_id, qty);
      await client.query(
        `INSERT INTO part_movements
          (part_id, type, quantity, document, batch_id, batch_number,
           location_id, document_id, document_item_id)
         VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7, $8)`,
        [m.part_id, qty, doc.number, m.batch_id, m.batch_number,
         m.location_id, doc.id, m.document_item_id],
      );
    }
  }

  await client.query(
    `UPDATE stock_documents
     SET status = 'cancelled', cancelled_at = NOW()
     WHERE id = $1`,
    [doc.id],
  );
  await addEvent(client, doc.id, userId, 'cancelled');
}

export async function cancelStockDocument(
  id: number,
  userId: number,
): Promise<Record<string, unknown>> {
  return withTransaction(async (client) => {
    const docResult = await client.query(
      'SELECT * FROM stock_documents WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (docResult.rows.length === 0) throw new NotFoundError('Документ склада');
    const doc = docResult.rows[0];

    if (doc.status === 'cancelled') {
      throw new BadRequestError('Документ уже отменён');
    }
    if (doc.order_id) {
      throw new BadRequestError('Списание в заказ отменяется возвратом запчасти из заказа');
    }

    if (doc.status === 'draft') {
      await client.query(
        `UPDATE stock_documents
         SET status = 'cancelled', cancelled_at = NOW()
         WHERE id = $1`,
        [id],
      );
      await addEvent(client, id, userId, 'cancelled');
      return getDocumentWithClient(client, id);
    }

    await reverseMovements(client, doc, userId);
    return getDocumentWithClient(client, id);
  });
}
