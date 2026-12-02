/**
 * Интеграционные тесты Phase 4: инвентаризация со сведением.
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
let sheetA = 0;
let writeoffDocId = 0;

function auth() { return { Authorization: `Bearer ${token}` }; }

async function stockAt(locationId: number): Promise<number> {
  const res = await request(app)
    .get(`/warehouse/stock?location_id=${locationId}&search=${encodeURIComponent(`TEST-inv-${ts}`)}`)
    .set(auth())
    .expect(200);
  return Number(res.body.find((p: any) => p.id === partId)?.stock_quantity ?? 0);
}

async function createSheet(locationId: number) {
  const res = await request(app)
    .post('/warehouse/inventory')
    .set(auth())
    .send({ location_id: locationId, notes: `TEST-inv-${ts}` })
    .expect(201);
  return res.body.id as number;
}

async function getItem(sheetId: number) {
  const res = await request(app).get(`/warehouse/inventory/${sheetId}`).set(auth()).expect(200);
  return res.body.items.find((i: any) => i.part_id === partId);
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
    name: `TEST-inv-${ts}`,
    sku: `TEST-INV-${ts}`,
    purchase_price: 80,
    selling_price: 150,
    quantity: 0,
    min_quantity: 0,
  }).expect(201);
  partId = part.body.id;

  await request(app).post('/parts/movement').set(auth()).send({
    part_id: partId, quantity: 10, supplier_id: supplierId,
    batch_number: `INV-A-${ts}`, location_id: locationA,
  }).expect(201);
  await request(app).post('/parts/movement').set(auth()).send({
    part_id: partId, quantity: 5, supplier_id: supplierId,
    batch_number: `INV-B-${ts}`, location_id: locationB,
  }).expect(201);
});

afterAll(async () => {
  await closePool();
});

describe('Инвентаризация со сведением (Phase 4)', () => {
  it('фиксирует остаток выбранного склада и итоги', async () => {
    sheetA = await createSheet(locationA);
    const item = await getItem(sheetA);
    expect(item.expected_quantity).toBe(10);
    expect(item.actual_quantity).toBeNull();

    const res = await request(app).get(`/warehouse/inventory/${sheetA}`).set(auth()).expect(200);
    expect(res.body.summary.items_count).toBeGreaterThan(0);
    expect(res.body.summary.expected_total).toBeGreaterThanOrEqual(10);
  });

  it('сводит недостачу через writeoff-документ', async () => {
    const item = await getItem(sheetA);
    await request(app)
      .patch(`/warehouse/inventory/items/${item.id}`)
      .set(auth())
      .send({ actual_quantity: 7 })
      .expect(200);

    const res = await request(app)
      .post(`/warehouse/inventory/${sheetA}/reconcile`)
      .set(auth())
      .send({})
      .expect(200);

    expect(await stockAt(locationA)).toBe(7);
    const updated = res.body.items.find((i: any) => i.part_id === partId);
    expect(updated.resolution_type).toBe('writeoff');
    expect(updated.resolution_document_id).toBeGreaterThan(0);
    writeoffDocId = updated.resolution_document_id;

    const doc = await request(app).get(`/warehouse/documents/${writeoffDocId}`).set(auth()).expect(200);
    expect(doc.body.doc_type).toBe('writeoff');
    expect(doc.body.status).toBe('posted');
    expect(doc.body.items[0].quantity).toBe(3);
  });

  it('идемпотентно повторяет сведение без новых движений', async () => {
    const before = await stockAt(locationA);
    const res = await request(app)
      .post(`/warehouse/inventory/${sheetA}/reconcile`)
      .set(auth())
      .send({})
      .expect(200);
    expect(res.body.processed).toBe(0);
    expect(await stockAt(locationA)).toBe(before);
  });

  it('сводит излишек через receipt-документ', async () => {
    const sheetB = await createSheet(locationB);
    const item = await getItem(sheetB);
    expect(item.expected_quantity).toBe(5);

    await request(app)
      .patch(`/warehouse/inventory/items/${item.id}`)
      .set(auth())
      .send({ actual_quantity: 8 })
      .expect(200);

    const res = await request(app)
      .post(`/warehouse/inventory/${sheetB}/reconcile`)
      .set(auth())
      .send({})
      .expect(200);

    expect(await stockAt(locationB)).toBe(8);
    const updated = res.body.items.find((i: any) => i.part_id === partId);
    expect(updated.resolution_type).toBe('receipt');
    const doc = await request(app).get(`/warehouse/documents/${updated.resolution_document_id}`).set(auth()).expect(200);
    expect(doc.body.doc_type).toBe('receipt');
    expect(doc.body.items[0].quantity).toBe(3);
  });

  it('сводит расхождение перемещением между складами', async () => {
    const sheetA2 = await createSheet(locationA);
    const item = await getItem(sheetA2);
    expect(item.expected_quantity).toBe(7);

    await request(app)
      .patch(`/warehouse/inventory/items/${item.id}`)
      .set(auth())
      .send({ actual_quantity: 5 })
      .expect(200);

    const res = await request(app)
      .post(`/warehouse/inventory/${sheetA2}/reconcile`)
      .set(auth())
      .send({ items: [{ item_id: item.id, resolution_type: 'transfer', location_id: locationB }] })
      .expect(200);

    expect(await stockAt(locationA)).toBe(5);
    expect(await stockAt(locationB)).toBe(10);
    const updated = res.body.items.find((i: any) => i.part_id === partId);
    expect(updated.resolution_type).toBe('transfer');
    expect(updated.resolution_location_id).toBe(locationB);
  });

  it('помечает неизвестное расхождение без изменения остатка', async () => {
    const sheetA3 = await createSheet(locationA);
    const item = await getItem(sheetA3);
    await request(app)
      .patch(`/warehouse/inventory/items/${item.id}`)
      .set(auth())
      .send({ actual_quantity: 4 })
      .expect(200);

    const res = await request(app)
      .post(`/warehouse/inventory/${sheetA3}/reconcile`)
      .set(auth())
      .send({ items: [{ item_id: item.id, resolution_type: 'unknown' }] })
      .expect(200);

    expect(await stockAt(locationA)).toBe(5);
    const updated = res.body.items.find((i: any) => i.part_id === partId);
    expect(updated.resolution_type).toBe('unknown');
    expect(updated.resolution_document_id).toBeNull();
  });

  it('сводит расхождение сменой категории без изменения остатка', async () => {
    const category = await request(app)
      .post('/warehouse/categories')
      .set(auth())
      .send({ name: `TEST-INV-CAT-${ts}` })
      .expect(201);

    const sheetA4 = await createSheet(locationA);
    const item = await getItem(sheetA4);
    await request(app)
      .patch(`/warehouse/inventory/items/${item.id}`)
      .set(auth())
      .send({ actual_quantity: 4 })
      .expect(200);

    const res = await request(app)
      .post(`/warehouse/inventory/${sheetA4}/reconcile`)
      .set(auth())
      .send({ items: [{ item_id: item.id, resolution_type: 'category_change', category_id: category.body.id }] })
      .expect(200);

    expect(await stockAt(locationA)).toBe(5);
    const updated = res.body.items.find((i: any) => i.part_id === partId);
    expect(updated.resolution_type).toBe('category_change');
    expect(updated.resolution_category_id).toBe(category.body.id);

    const part = await request(app).get(`/parts/${partId}`).set(auth()).expect(200);
    expect(part.body.category_id).toBe(category.body.id);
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
    expect(row.quantity).toBe(15);
  });
});
