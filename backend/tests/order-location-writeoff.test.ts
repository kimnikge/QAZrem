/**
 * Интеграционные тесты Phase 3: списание в заказ с выбранного склада.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { closePool, pool } from '../src/db/pool.js';

const ADMIN_LOGIN = process.env.ADMIN_LOGIN;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_LOGIN || !ADMIN_PASSWORD) {
  throw new Error('ADMIN_LOGIN и ADMIN_PASSWORD обязательны для тестов — задайте их в .env');
}

const ts = Date.now();
let token = '';
let locationA = 0;
let locationB = 0;
let supplierId = 0;
let partId = 0;
let orderId = 0;
let opId = 0;
let writeoffDocId = 0;

function auth() { return { Authorization: `Bearer ${token}` }; }

async function stockAt(locationId: number): Promise<number> {
  const res = await request(app)
    .get(`/warehouse/stock?location_id=${locationId}&search=${encodeURIComponent(`TEST-order-loc-${ts}`)}`)
    .set(auth())
    .expect(200);
  return Number(res.body.find((p: any) => p.id === partId)?.stock_quantity ?? 0);
}

beforeAll(async () => {
  const login = await request(app).post('/auth/login')
    .send({ login: ADMIN_LOGIN, password: ADMIN_PASSWORD }).expect(200);
  token = login.body.token;

  const locs = await request(app).get('/locations').set(auth()).expect(200);
  const stockLocs = locs.body.filter((l: any) => l.is_stock_location !== false);
  locationA = stockLocs[0].id;
  locationB = stockLocs[1].id;

  const suppliers = await request(app).get('/suppliers').set(auth()).expect(200);
  supplierId = suppliers.body[0].id;

  const part = await request(app).post('/parts').set(auth()).send({
    name: `TEST-order-loc-${ts}`,
    sku: `TEST-ORDLOC-${ts}`,
    purchase_price: 100,
    selling_price: 250,
    quantity: 0,
    min_quantity: 1,
  }).expect(201);
  partId = part.body.id;

  await request(app).post('/parts/movement').set(auth()).send({
    part_id: partId, quantity: 10, supplier_id: supplierId,
    batch_number: `ORD-A-${ts}`, location_id: locationA,
  }).expect(201);
  await request(app).post('/parts/movement').set(auth()).send({
    part_id: partId, quantity: 5, supplier_id: supplierId,
    batch_number: `ORD-B-${ts}`, location_id: locationB,
  }).expect(201);
});

afterAll(async () => {
  await closePool();
});

describe('Заказ списывает с выбранного склада (Phase 3)', () => {
  it('создаёт заказ и списывает 6 шт со склада A', async () => {
    const order = await request(app).post('/orders').set(auth()).send({
      client: { name: `TEST-клиент-${ts}`, phone: `+7777${String(ts).slice(-6)}` },
      device: { brand: 'Apple', model: 'iPhone 15', imei: `${String(ts).slice(-14)}01` },
      issue_description: 'Тест склада в заказе',
      source: 'test',
      parts: [{ part_id: partId, quantity: 6, location_id: locationA }],
    }).expect(201);
    orderId = order.body.id;

    expect(await stockAt(locationA)).toBe(4);
    expect(await stockAt(locationB)).toBe(5);

    const detail = await request(app).get(`/orders/${orderId}`).set(auth()).expect(200);
    expect(detail.body.parts.length).toBeGreaterThan(0);
    const row = detail.body.parts[0];
    expect(row.location_id).toBe(locationA);
    expect(row.location_name).toBeTruthy();
    expect(row.writeoff_document_id).toBeGreaterThan(0);

    writeoffDocId = row.writeoff_document_id;
    opId = row.id;

    const doc = await request(app).get(`/warehouse/documents/${writeoffDocId}`).set(auth()).expect(200);
    expect(doc.body.doc_type).toBe('writeoff');
    expect(doc.body.status).toBe('posted');
    expect(doc.body.order_id).toBe(orderId);
  });

  it('не даёт списать больше, чем есть на выбранном складе', async () => {
    await request(app)
      .post(`/orders/${orderId}/parts`)
      .set(auth())
      .send({ part_id: partId, quantity: 5, location_id: locationA })
      .expect(400);
    expect(await stockAt(locationA)).toBe(4);
  });

  it('списывает со второго склада и сохраняет его в строке заказа', async () => {
    const res = await request(app)
      .post(`/orders/${orderId}/parts`)
      .set(auth())
      .send({ part_id: partId, quantity: 2, location_id: locationB })
      .expect(200);
    expect(res.body.part_name).toBeTruthy();
    expect(await stockAt(locationA)).toBe(4);
    expect(await stockAt(locationB)).toBe(3);
  });

  it('при создании заказа с запчастями использует переданный склад', async () => {
    const order = await request(app).post('/orders').set(auth()).send({
      client: { name: `TEST-клиент2-${ts}`, phone: `+7778${String(ts).slice(-6)}` },
      device: { brand: 'Samsung', model: 'S24', imei: `${String(ts).slice(-14)}02` },
      issue_description: 'Тест создания с запчастью',
      source: 'test',
      parts: [{ part_id: partId, quantity: 1, location_id: locationB }],
    }).expect(201);

    const detail = await request(app).get(`/orders/${order.body.id}`).set(auth()).expect(200);
    expect(detail.body.parts[0].location_id).toBe(locationB);
    expect(detail.body.parts[0].writeoff_document_id).toBeGreaterThan(0);
    expect(await stockAt(locationB)).toBe(2);
  });

  it('не позволяет отменить документ списания в заказ напрямую', async () => {
    await request(app)
      .post(`/warehouse/documents/${writeoffDocId}/cancel`)
      .set(auth())
      .expect(400);
  });

  it('возврат запчасти из заказа возвращает её на исходный склад', async () => {
    await request(app)
      .delete(`/orders/${orderId}/parts/${opId}`)
      .set(auth())
      .expect(200);

    expect(await stockAt(locationA)).toBe(10);
  });

  it('сохраняет инварианты остатков', async () => {
    const res = await pool.query(
      `SELECT
         p.quantity,
         COALESCE((SELECT SUM(pb.current_quantity)::int FROM part_batches pb WHERE pb.part_id = p.id), 0) AS batch_qty,
         COALESCE((
           SELECT SUM(s.quantity)::int
           FROM part_batch_stock s
           JOIN part_batches pb ON pb.id = s.batch_id
           WHERE pb.part_id = p.id
         ), 0) AS stock_qty
       FROM parts p WHERE p.id = $1`,
      [partId],
    );
    const row = res.rows[0];
    expect(row.quantity).toBe(row.batch_qty);
    expect(row.quantity).toBe(row.stock_qty);
    // 15 принято − 6 (A) − 2 (B) − 1 (второй заказ) + 6 (возврат) = 12
    expect(row.quantity).toBe(12);
  });
});
