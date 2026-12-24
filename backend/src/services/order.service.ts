// ═══════════════════════════════════════════════════════════
// Order Service — слой бизнес-логики для заказов.
//
// Принимает snake_case (контракт API/БД) — роутер передаёт
// данные напрямую после Zod-валидации, без преобразований.
// ═══════════════════════════════════════════════════════════

import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import { logOrderEvent } from './order-events.service.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { withdrawFifo } from '../lib/fifo.js';
import { STATUS_TRANSITIONS } from '../types/domain.js';
import { sendTelegramMessage } from './telegram.js';
import { createNotification, checkStockAlerts } from './notifications.service.js';

// ─── Константы ──────────────────────────────────────────

/** Процент комиссии мастера по умолчанию */
const DEFAULT_COMMISSION_PCT = 50;

/** Склад, с которого списывается запчасть: явный или первый реальный. */
async function resolveStockLocation(
  client: PoolClient,
  locationId?: number | null,
): Promise<number> {
  if (locationId) {
    const res = await client.query(
      'SELECT id FROM locations WHERE id = $1 AND is_stock_location = TRUE',
      [locationId],
    );
    if (res.rows.length === 0) throw new BadRequestError('Выбранный склад не найден');
    return res.rows[0].id;
  }

  const res = await client.query(
    'SELECT id FROM locations WHERE is_stock_location = TRUE ORDER BY id LIMIT 1',
  );
  if (res.rows.length === 0) throw new BadRequestError('Не найден склад для списания');
  return res.rows[0].id;
}

/**
 * Создаёт проведённый writeoff-документ для списания запчасти в заказ
 * и привязывает движения к документу. Работает в транзакции заказа.
 */
async function createOrderWriteoffDocument(
  client: PoolClient,
  orderId: number,
  partId: number,
  quantity: number,
  userId: number,
  locationId: number,
  sellingPrice: number,
  usedBatches: Array<{ batchId: number; batchNumber: string; qty: number; price: number; locationId: number }>,
): Promise<number> {
  const seq = await client.query(`SELECT nextval('stock_document_number_seq')::int AS n`);
  const number = `WOF-${String(seq.rows[0].n).padStart(6, '0')}`;

  const doc = await client.query(
    `INSERT INTO stock_documents
      (doc_type, number, status, from_location_id, order_id, comment,
       created_by, posted_at)
     VALUES ('writeoff', $1, 'posted', $2, $3, 'Списание в заказ', $4, NOW())
     RETURNING id`,
    [number, locationId, orderId, userId],
  );
  const documentId = doc.rows[0].id;

  const first = usedBatches[0];
  const item = await client.query(
    `INSERT INTO stock_document_items
      (document_id, part_id, batch_id, quantity, purchase_price, selling_price)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [documentId, partId, first?.batchId ?? null, quantity, first?.price ?? 0, sellingPrice],
  );
  const itemId = item.rows[0].id;

  for (const batch of usedBatches) {
    await client.query(
      `INSERT INTO part_movements
        (part_id, type, quantity, order_id, document, batch_id, batch_number,
         location_id, document_id, document_item_id)
       VALUES ($1, 'outgoing', $2, $3, $4, $5, $6, $7, $8, $9)`,
      [partId, batch.qty, orderId, number, batch.batchId, batch.batchNumber,
       batch.locationId, documentId, itemId],
    );
  }

  await client.query(
    `INSERT INTO stock_document_events (document_id, user_id, event_type, payload)
     VALUES ($1, $2, 'created', $3), ($1, $2, 'posted', $4)`,
    [documentId, userId, JSON.stringify({ number }), JSON.stringify({ order_id: orderId })],
  );

  return documentId;
}

// ─── Пересчёт стоимости заказа ─────────────────────────

export async function recalcOrderCost(
  client: PoolClient | typeof pool,
  orderId: number,
): Promise<void> {
  const result = await client.query(
    `SELECT
      COALESCE((SELECT SUM(op.selling_price_at_moment * op.quantity_used) FROM order_parts op WHERE op.order_id = $1), 0) +
      COALESCE((SELECT SUM(osrv.price_at_moment * osrv.quantity) FROM order_services osrv WHERE osrv.order_id = $1), 0) AS total`,
    [orderId],
  );
  const cost = Math.round(Number(result.rows[0].total));
  await client.query('UPDATE orders SET cost = $1 WHERE id = $2', [cost, orderId]);
}

// ─── Создание заказа ────────────────────────────────────

/**
 * Принимает результат Zod-валидации (snake_case) напрямую.
 * Роутер: `const input = schema.parse(req.body); createOrder(input, req.user!.userId);`
 */
export async function createOrder(
  input: Record<string, unknown>,
  createdByUserId: number,
): Promise<number> {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    let deviceId: number;

    // Скидка не может превышать стоимость — проверяем ДО выбора сценария,
    // иначе при создании по device_id проверка пропускалась.
    const discount = Number(input.discount ?? 0);
    const estimatedCost = Number(input.estimated_cost ?? 0);
    if (discount > estimatedCost) {
      throw new BadRequestError('Скидка не может превышать стоимость заказа');
    }

    if (input.device_id) {
      // Сценарий A: существующее устройство
      const device = await dbClient.query(
        'SELECT id, brand, model FROM devices WHERE id = $1',
        [input.device_id],
      );
      if (device.rows.length === 0) throw new NotFoundError('Устройство');
      deviceId = device.rows[0].id;

      await dbClient.query(
        `INSERT INTO device_catalog (brand, model) VALUES ($1, $2) ON CONFLICT (brand, model) DO NOTHING`,
        [device.rows[0].brand, device.rows[0].model],
      );
    } else {
      const clientData = input.client as Record<string, string> | undefined;
      const deviceData = input.device as Record<string, string> | undefined;

      if (!clientData || !deviceData) {
        throw new BadRequestError('Не указаны данные клиента и устройства');
      }

      let clientResult = await dbClient.query(
        'SELECT id FROM clients WHERE phone = $1',
        [clientData.phone],
      );

      let clientId: number;
      if (clientResult.rows.length > 0) {
        clientId = clientResult.rows[0].id;
      } else {
        clientResult = await dbClient.query(
          `INSERT INTO clients (name, surname, phone, phone2, email, address) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [clientData.name, clientData.surname || null, clientData.phone, clientData.phone2 || null, clientData.email || null, clientData.address || null],
        );
        clientId = clientResult.rows[0].id;
      }

      // Одно поле «IMEI / Серийный номер» как в ROApp:
      // 14–16 цифр → devices.imei, иначе → devices.serial_number
      const identRaw = String(deviceData.imei ?? '').trim();
      const identSerial = String(deviceData.serial_number ?? '').trim();
      const ident = identRaw || identSerial;
      if (!ident) throw new BadRequestError('Укажите IMEI или серийный номер');
      const looksImei = /^\d{14,16}$/.test(ident);
      const imeiValue = looksImei ? ident : null;
      const serialValue = looksImei ? (identSerial || null) : ident;

      const deviceResult = await dbClient.query(
        `INSERT INTO devices (client_id, brand, model, imei, serial_number, color)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [clientId, deviceData.brand, deviceData.model, imeiValue, serialValue, deviceData.color || null],
      );
      deviceId = deviceResult.rows[0].id;

      await dbClient.query(
        `INSERT INTO device_catalog (brand, model) VALUES ($1, $2) ON CONFLICT (brand, model) DO NOTHING`,
        [deviceData.brand, deviceData.model],
      );
    }

    // --- Комиссия мастера ---
    let masterCommissionPct = input.master_commission_pct as number | undefined;
    const masterId = input.master_id as number | undefined;

    if (masterCommissionPct === undefined && masterId) {
      const masterUser = await dbClient.query(
        'SELECT default_commission_pct FROM users WHERE id = $1',
        [masterId],
      );
      masterCommissionPct = masterUser.rows.length > 0
        ? Number(masterUser.rows[0].default_commission_pct)
        : DEFAULT_COMMISSION_PCT;
    }
    if (masterCommissionPct === undefined) masterCommissionPct = DEFAULT_COMMISSION_PCT;

    // --- Создаём заказ ---
    const statusResult = await dbClient.query("SELECT id FROM order_statuses WHERE slug = 'new'");
    const newStatusId = statusResult.rows[0].id;

    const orderResult = await dbClient.query(
      `INSERT INTO orders (device_id, master_id, status_id, issue_description, deadline, priority, source,
        estimated_cost, discount, master_commission_pct, group_id, location_id,
        password, face_id, completeness, condition, appearance, manager_notes, order_type, image_url, created_by,
        is_urgent, prepayment)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
       RETURNING id`,
      [
        deviceId, masterId || null, newStatusId,
        input.issue_description, input.deadline || null,
        input.priority || 'normal', input.source || null,
        input.estimated_cost || 0, input.discount || 0,
        masterCommissionPct, input.group_id || null, input.location_id || null,
        input.password || null, input.face_id || false,
        input.completeness || null, input.condition || null,
        input.appearance || null, input.manager_notes || null,
        input.order_type || 'paid', input.image_url || null,
        createdByUserId,
        input.is_urgent === true, input.prepayment ?? 0,
      ],
    );
    const orderId: number = orderResult.rows[0].id;

    // --- История ---
    await dbClient.query(
      `INSERT INTO order_history (order_id, user_id, from_status_id, to_status_id, comment)
       VALUES ($1, $2, NULL, $3, 'Создан заказ')`,
      [orderId, createdByUserId, newStatusId],
    );

    // --- Списание запчастей (FIFO) ---
    const parts = (input.parts as Array<{ part_id: number; quantity: number; location_id?: number | null }> | undefined) ?? [];
    await writeoffParts(dbClient, orderId, createdByUserId, parts);

    // --- Добавление услуг ---
    const services = (input.services as Array<{ service_id: number; quantity: number; technician_id?: number | null }> | undefined) ?? [];
    await assignServices(dbClient, orderId, services);

    // Стоимость заказа = сумма списанных запчастей и услуг.
    // Без этого вызова заказ, созданный сразу с запчастями/услугами,
    // оставался бы с cost = 0 до первого изменения состава.
    await recalcOrderCost(dbClient, orderId);

    await dbClient.query('COMMIT');

    // Журнал пишем после COMMIT: событие ссылается на заказ по FK.
    await logOrderEvent({ orderId, userId: createdByUserId, kind: 'created', newValue: 'заказ создан' });

    notifyNewOrder(orderId).catch((err) =>
      console.error('Telegram notification failed:', err instanceof Error ? err.message : err),
    );

    // Уведомления склада: проверка остатков после списания (Блок 11 ТЗ)
    for (const p of parts) {
      await checkStockAlerts(p.part_id);
    }

    return orderId;
  } catch (error) {
    await dbClient.query('ROLLBACK');
    throw error;
  } finally {
    dbClient.release();
  }
}

// ─── Смена статуса ─────────────────────────────────────

export async function updateOrderStatus(
  orderId: number,
  newSlug: string,
  userId: number,
  comment?: string,
): Promise<void> {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const order = await dbClient.query(
      `SELECT o.status_id, o.cost, o.discount, os.slug AS current_slug, os.is_final
       FROM orders o JOIN order_statuses os ON os.id = o.status_id WHERE o.id = $1`,
      [orderId],
    );
    if (order.rows.length === 0) throw new NotFoundError('Заказ');

    const { current_slug, is_final, cost, discount } = order.rows[0];

    if (is_final) throw new BadRequestError('Нельзя изменить статус финального заказа');

    const allowedSlugs = STATUS_TRANSITIONS[current_slug] || [];
    if (!(allowedSlugs as readonly string[]).includes(newSlug)) {
      throw new BadRequestError(
        `Нельзя перевести заказ из статуса «${current_slug}» в «${newSlug}»`,
      );
    }

    const newStatus = await dbClient.query(
      'SELECT id, is_final FROM order_statuses WHERE slug = $1',
      [newSlug],
    );
    if (newStatus.rows.length === 0) throw new NotFoundError('Статус');

    const newStatusId = newStatus.rows[0].id;

    if (newSlug === 'completed') {
      const paymentSum = await dbClient.query(
        'SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payments WHERE order_id = $1 AND refunded_at IS NULL',
        [orderId],
      );
      const totalPaid = Math.round(Number(paymentSum.rows[0].total_paid));
      const totalCost = Math.round(Number(cost)) - Math.round(Number(discount));
      if (totalPaid < totalCost) {
        throw new BadRequestError(
          `Нельзя выдать заказ: не полностью оплачен (оплачено ${totalPaid} из ${totalCost} ₸)`,
        );
      }
    }

    let updateSql = 'UPDATE orders SET status_id = $1';
    const updateParams: unknown[] = [newStatusId];

    if (newSlug === 'completed') {
      updateSql += ', completed_at = NOW()';
    }

    updateSql += ' WHERE id = $2 RETURNING id';
    updateParams.push(orderId);
    await dbClient.query(updateSql, updateParams);

    // При отмене заказа — авто-снятие всех активных резервов (Блок 6.1 ТЗ)
    let cancelledReservations = 0;
    if (newSlug === 'cancelled') {
      const cancelled = await dbClient.query(
        `UPDATE reservations SET status = 'cancelled'
         WHERE order_id = $1 AND status = 'active'
         RETURNING id`,
        [orderId],
      );
      cancelledReservations = cancelled.rows.length;
    }

    await dbClient.query(
      `INSERT INTO order_history (order_id, user_id, from_status_id, to_status_id, comment)
       VALUES ($1, $2, $3, $4, $5)`,
      [orderId, userId, order.rows[0].status_id, newStatusId, comment || null],
    );

    await dbClient.query('COMMIT');

    notifyStatusChange(orderId, newSlug).catch((err) =>
      console.error('Telegram status notification failed:', err instanceof Error ? err.message : err),
    );

    // Уведомление: снятие с резерва при отмене заказа (Блок 11 ТЗ)
    if (newSlug === 'cancelled' && cancelledReservations > 0) {
      await createNotification('reservation_cancelled', `Заказ #${orderId} отменён — снято резервов: ${cancelledReservations}`, {
        order_id: orderId,
        count: cancelledReservations,
      });
    }
  } catch (error) {
    await dbClient.query('ROLLBACK');
    throw error;
  } finally {
    dbClient.release();
  }
}

// ─── Списание запчасти на заказ (FIFO) ─────────────────

export async function assignPartToOrder(
  orderId: number,
  partId: number,
  quantity: number,
  userId: number,
  locationId?: number | null,
): Promise<{ part_name: string; quantity: number }> {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const order = await dbClient.query(
      `SELECT o.id, os.is_final FROM orders o
       JOIN order_statuses os ON os.id = o.status_id WHERE o.id = $1`,
      [orderId],
    );
    if (order.rows.length === 0) throw new NotFoundError('Заказ');
    if (order.rows[0].is_final) throw new BadRequestError('Нельзя списать запчасть на завершённый заказ');

    const part = await dbClient.query(
      'SELECT id, name, selling_price, quantity FROM parts WHERE id = $1 FOR UPDATE',
      [partId],
    );
    if (part.rows.length === 0) throw new NotFoundError('Запчасть');

    const { name, selling_price, quantity: stockQty } = part.rows[0];
    if (stockQty < quantity) {
      throw new BadRequestError(
        `Недостаточно запчастей "${name}". Доступно: ${stockQty}, требуется: ${quantity}`,
      );
    }

    const stockLocationId = await resolveStockLocation(dbClient, locationId);

    // FIFO-списание по партиям (единая реализация в lib/fifo.ts)
    const usedBatches = await withdrawFifo(
      dbClient,
      partId,
      quantity,
      (missing) => `Недостаточно на выбранном складе: не хватает ${missing}шт.`,
      stockLocationId,
    );

    const writeoffDocumentId = await createOrderWriteoffDocument(
      dbClient, orderId, partId, quantity, userId, stockLocationId,
      Number(selling_price), usedBatches,
    );

    for (const batch of usedBatches) {
      await dbClient.query(
        `INSERT INTO order_parts
          (order_id, part_id, quantity_used, purchase_price_at_moment,
           selling_price_at_moment, batch_id, location_id, writeoff_document_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [orderId, partId, batch.qty, batch.price, selling_price, batch.batchId,
         batch.locationId, writeoffDocumentId],
      );
    }

    // parts.quantity и part_locations пересчитываются триггерами part_batch_stock

    // Перевод активных резервов заказа в 'used'
    await consumeReservations(dbClient, orderId, partId, quantity);

    await recalcOrderCost(dbClient, orderId);

    await dbClient.query('COMMIT');
    return { part_name: name, quantity };
  } catch (error) {
    await dbClient.query('ROLLBACK');
    throw error;
  } finally {
    dbClient.release();
  }
}

// ─── Приватные хелперы ─────────────────────────────────

async function writeoffParts(
  client: PoolClient,
  orderId: number,
  userId: number,
  parts: Array<{ part_id: number; quantity: number; location_id?: number | null }>,
): Promise<void> {
  for (const part of parts) {
    const stock = await client.query(
      'SELECT id, quantity, selling_price FROM parts WHERE id = $1 FOR UPDATE',
      [part.part_id],
    );
    if (stock.rows.length === 0) throw new NotFoundError(`Запчасть с id=${part.part_id}`);
    if (stock.rows[0].quantity < part.quantity) {
      throw new BadRequestError(
        `Недостаточно запчасти #${part.part_id} (остаток: ${stock.rows[0].quantity}, требуется: ${part.quantity})`,
      );
    }

    const sellingPrice = Number(stock.rows[0].selling_price);
    const stockLocationId = await resolveStockLocation(client, part.location_id);

    // FIFO-списание по партиям (единая реализация в lib/fifo.ts)
    const usedBatches = await withdrawFifo(
      client,
      part.part_id,
      part.quantity,
      (missing) =>
        `Недостаточно запчасти #${part.part_id} на выбранном складе: не хватает ${missing}шт`,
      stockLocationId,
    );

    const writeoffDocumentId = await createOrderWriteoffDocument(
      client, orderId, part.part_id, part.quantity, userId,
      stockLocationId, sellingPrice, usedBatches,
    );

    for (const batch of usedBatches) {
      await client.query(
        `INSERT INTO order_parts
          (order_id, part_id, quantity_used, purchase_price_at_moment,
           selling_price_at_moment, batch_id, location_id, writeoff_document_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [orderId, part.part_id, batch.qty, batch.price, sellingPrice, batch.batchId,
         batch.locationId, writeoffDocumentId],
      );
    }

    // parts.quantity и part_locations пересчитываются триггерами part_batch_stock

    // Перевод активных резервов заказа в 'used'
    await consumeReservations(client, orderId, part.part_id, part.quantity);
  }
}

// ─── Жизненный цикл резервов (Блок 6.1 ТЗ) ─────────────

/**
 * Переводит активные резервы заказа в 'used' при списании запчасти.
 * Частичное использование: активный резерв уменьшается,
 * использованная часть фиксируется отдельной записью со статусом 'used'.
 */
async function consumeReservations(
  client: PoolClient,
  orderId: number,
  partId: number,
  quantity: number,
): Promise<void> {
  const active = await client.query(
    `SELECT id, part_id, batch_id, order_id, quantity, reserved_by, expires_at
     FROM reservations
     WHERE order_id = $1 AND part_id = $2 AND status = 'active'
     ORDER BY id
     FOR UPDATE`,
    [orderId, partId],
  );

  let remaining = quantity;
  for (const res of active.rows) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, res.quantity);
    remaining -= take;

    if (take === res.quantity) {
      await client.query(
        `UPDATE reservations SET status = 'used' WHERE id = $1`,
        [res.id],
      );
    } else {
      await client.query(
        `UPDATE reservations SET quantity = quantity - $1 WHERE id = $2`,
        [take, res.id],
      );
      await client.query(
        `INSERT INTO reservations (part_id, batch_id, order_id, quantity, reserved_by, reserved_at, expires_at, status)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'used')`,
        [res.part_id, res.batch_id, res.order_id, take, res.reserved_by, res.expires_at],
      );
    }
  }
}

async function assignServices(
  client: PoolClient,
  orderId: number,
  services: Array<{ service_id?: number; name?: string; price?: number; quantity: number; technician_id?: number | null }>,
): Promise<void> {
  for (const svc of services) {
    let resolvedId = svc.service_id;
    let resolvedPrice = Number(svc.price ?? 0);
    let resolvedCommission = 0;

    // Разовая услуга: пишем в справочник с флагом is_temporary — она не появится в списке услуг.
    if (resolvedId === undefined && svc.name) {
      const inserted = await client.query(
        `INSERT INTO services (name, price, master_commission_pct, is_temporary)
         VALUES ($1, $2, 0, TRUE) RETURNING id`,
        [svc.name, resolvedPrice],
      );
      resolvedId = inserted.rows[0].id;
    }

    const svcResult = await client.query(
      'SELECT price, master_commission_pct FROM services WHERE id = $1',
      [resolvedId],
    );
    if (svcResult.rows.length === 0) throw new NotFoundError(`Услуга с id=${resolvedId}`);
    resolvedPrice = Number(svcResult.rows[0].price);
    resolvedCommission = Number(svcResult.rows[0].master_commission_pct);

    await client.query(
      `INSERT INTO order_services (order_id, service_id, quantity, price_at_moment, master_commission_pct_at_moment, technician_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, resolvedId, svc.quantity || 1,
       resolvedPrice, resolvedCommission,
       svc.technician_id ?? null],
    );
  }
}

async function notifyNewOrder(orderId: number): Promise<void> {
  const order = await pool.query(
    `SELECT o.id, c.name AS client_name, c.phone, d.brand, d.model, o.issue_description
     FROM orders o JOIN devices d ON d.id = o.device_id JOIN clients c ON c.id = d.client_id
     WHERE o.id = $1`,
    [orderId],
  );
  if (order.rows.length === 0) return;

  const o = order.rows[0];
  await sendTelegramMessage(
    `<b>🆕 Новый заказ</b>\n№${o.id} | ${o.brand} ${o.model}\nКлиент: ${o.client_name} (${o.phone})\nПроблема: ${o.issue_description}`,
  );
}

async function notifyStatusChange(orderId: number, newSlug: string): Promise<void> {
  const statusNames: Record<string, string> = {
    new: 'Новая', diagnosis: 'Диагностика', waiting_parts: 'Ожидание запчасти',
    repair: 'Ремонт', ready: 'Готов к выдаче', completed: 'Выдан', cancelled: 'Отказ',
  };

  const order = await pool.query(
    `SELECT o.id, c.name AS client_name, d.brand, d.model
     FROM orders o JOIN devices d ON d.id = o.device_id JOIN clients c ON c.id = d.client_id
     WHERE o.id = $1`,
    [orderId],
  );
  if (order.rows.length === 0) return;

  const o = order.rows[0];
  await sendTelegramMessage(
    `<b>📋 Статус заказа изменён</b>\n№${o.id} | ${o.brand} ${o.model}\nКлиент: ${o.client_name}\nНовый статус: ${statusNames[newSlug] || newSlug}`,
  );
}
