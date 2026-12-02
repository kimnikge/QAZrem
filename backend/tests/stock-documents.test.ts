/**
 * Интеграционные тесты Phase 2: документы склада.
 * draft → posted → cancelled, движения и сторно.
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
let receiptId = 0;
let receiptBatchId = 0;

function auth() { return { Authorization: `Bearer ${token}` }; }

async function stockAt(locationId: number): Promise<number> {
  const res = await request(app)
    .get(`/warehouse/stock?location_id=${locationId}&search=${encodeURIComponent(`TEST-doc-${ts}`)}`)
    .set(auth());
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
    name: `TEST-doc-${ts}`,
    sku: `TEST-DOC-${ts}`,
    purchase_price: 100,
    selling_price: 200,
    quantity: 0,
    min_quantity: 1,
  }).expect(201);
  partId = part.body.id;
});

afterAll(async () => {
  await closePool();
});

describe('Документы склада (Phase 2)', () => {
  it('создаёт черновик оприходования', async () => {
    const res = await request(app)
      .post('/warehouse/receipts')
      .set(auth())
      .send({
        to_location_id: locationA,
        supplier_id: supplierId,
        comment: 'TEST receipt',
        items: [{ part_id: partId, quantity: 10, purchase_price: 100, selling_price: 200 }],
      })
      .expect(201);

    expect(res.body.status).toBe('draft');
    expect(res.body.number).toMatch(/^REC-/);
    receiptId = res.body.id;
  });

  it('не меняет остаток до проведения', async () => {
    expect(await stockAt(locationA)).toBe(0);
  });

  it('проводит оприходование и создаёт партию', async () => {
    const res = await request(app)
      .post(`/warehouse/documents/${receiptId}/post`)
      .set(auth())
      .expect(200);
    expect(res.body.status).toBe('posted');
    expect(res.body.items[0].batch_id).toBeGreaterThan(0);
    receiptBatchId = res.body.items[0].batch_id;
    expect(await stockAt(locationA)).toBe(10);
  });

  it('не даёт редактировать проведённый документ', async () => {
    await request(app)
      .patch(`/warehouse/documents/${receiptId}`)
      .set(auth())
      .send({ comment: 'changed' })
      .expect(400);
  });

  it('отменяет проведённое оприходование и сторнирует остаток', async () => {
    const res = await request(app)
      .post(`/warehouse/documents/${receiptId}/cancel`)
      .set(auth())
      .expect(200);
    expect(res.body.status).toBe('cancelled');
    expect(await stockAt(locationA)).toBe(0);

    const history = await request(app)
      .get(`/warehouse/products/${partId}/history`)
      .set(auth())
      .expect(200);
    expect(history.body.movements.some((m: any) => m.type === 'reversal')).toBe(true);
  });

  it('создаёт и проводит списание', async () => {
    // снова принимаем 10
    const receipt = await request(app)
      .post('/warehouse/receipts')
      .set(auth())
      .send({
        to_location_id: locationA,
        supplier_id: supplierId,
        items: [{ part_id: partId, quantity: 10 }],
      })
      .expect(201);
    const postedReceipt = await request(app)
      .post(`/warehouse/documents/${receipt.body.id}/post`)
      .set(auth())
      .expect(200);
    receiptBatchId = postedReceipt.body.items[0].batch_id;

    const doc = await request(app)
      .post('/warehouse/writeoffs')
      .set(auth())
      .send({ from_location_id: locationA, reason: 'TEST writeoff', items: [{ part_id: partId, quantity: 3 }] })
      .expect(201);
    expect(doc.body.status).toBe('draft');
    await request(app).post(`/warehouse/documents/${doc.body.id}/post`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(7);

    await request(app).post(`/warehouse/documents/${doc.body.id}/cancel`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(10);
  });

  it('создаёт и проводит перемещение между складами', async () => {
    const doc = await request(app)
      .post('/warehouse/transfers')
      .set(auth())
      .send({
        from_location_id: locationA,
        to_location_id: locationB,
        items: [{ part_id: partId, quantity: 2 }],
      })
      .expect(201);
    await request(app).post(`/warehouse/documents/${doc.body.id}/post`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(8);
    expect(await stockAt(locationB)).toBe(2);

    await request(app).post(`/warehouse/documents/${doc.body.id}/cancel`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(10);
    expect(await stockAt(locationB)).toBe(0);
  });

  it('создаёт и проводит возврат поставщику', async () => {
    const doc = await request(app)
      .post('/warehouse/supplier-returns')
      .set(auth())
      .send({
        from_location_id: locationA,
        supplier_id: supplierId,
        items: [{ part_id: partId, quantity: 1, batch_id: receiptBatchId }],
      })
      .expect(201);
    await request(app).post(`/warehouse/documents/${doc.body.id}/post`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(9);
  });

  it('показывает список и карточку документа с лентой событий', async () => {
    const list = await request(app)
      .get(`/warehouse/documents?type=receipt`)
      .set(auth())
      .expect(200);
    expect(Array.isArray(list.body)).toBe(true);
    expect(list.body.some((d: any) => d.doc_type === 'receipt')).toBe(true);

    const card = await request(app)
      .get(`/warehouse/documents/${receiptId}`)
      .set(auth())
      .expect(200);
    expect(card.body.events.length).toBeGreaterThanOrEqual(2);
  });

  it('сохраняет инварианты после документов', async () => {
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
    expect(row.quantity).toBe(9);
  });
});
