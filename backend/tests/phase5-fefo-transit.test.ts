/**
 * Интеграционные тесты Phase 5: FEFO и многоэтапные перемещения.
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
let transitId = 0;
let supplierId = 0;
let partId = 0;

function auth() { return { Authorization: `Bearer ${token}` }; }

async function stockAt(locationId: number): Promise<number> {
  const res = await request(app)
    .get(`/warehouse/stock?location_id=${locationId}&search=${encodeURIComponent(`TEST-p5-${ts}`)}`)
    .set(auth())
    .expect(200);
  return Number(res.body.find((p: any) => p.id === partId)?.stock_quantity ?? 0);
}

async function transitStock(): Promise<number> {
  const res = await pool.query(
    `SELECT COALESCE(SUM(s.quantity), 0)::int AS qty
     FROM part_batch_stock s
     JOIN part_batches pb ON pb.id = s.batch_id
     WHERE pb.part_id = $1 AND s.location_id = $2`,
    [partId, transitId],
  );
  return Number(res.rows[0].qty);
}

async function createTransfer(doc: { qty: number; multi?: boolean }) {
  const res = await request(app)
    .post('/warehouse/transfers')
    .set(auth())
    .send({
      from_location_id: locationA,
      to_location_id: locationB,
      is_multi_step: doc.multi === true,
      items: [{ part_id: partId, quantity: doc.qty }],
    })
    .expect(201);
  return res.body.id as number;
}

beforeAll(async () => {
  const login = await request(app).post('/auth/login')
    .send({ login: ADMIN_LOGIN, password: ADMIN_PASSWORD }).expect(200);
  token = login.body.token;

  const locs = await request(app).get('/locations').set(auth()).expect(200);
  const stockLocs = locs.body.filter((l: any) => l.is_stock_location !== false);
  locationA = stockLocs[0].id;
  locationB = stockLocs[1].id;
  const transit = locs.body.find((l: any) => l.is_transit === true);
  expect(transit).toBeTruthy();
  transitId = transit.id;

  const suppliers = await request(app).get('/suppliers').set(auth()).expect(200);
  supplierId = suppliers.body[0].id;

  const part = await request(app).post('/parts').set(auth()).send({
    name: `TEST-p5-${ts}`,
    sku: `TEST-P5-${ts}`,
    purchase_price: 100,
    selling_price: 200,
    quantity: 0,
    min_quantity: 0,
  }).expect(201);
  partId = part.body.id;
});

afterAll(async () => {
  await closePool();
});

describe('FEFO и многоэтапные перемещения (Phase 5)', () => {
  it('принимает партии с разным сроком годности', async () => {
    const late = await request(app).post('/warehouse/receipts').set(auth()).send({
      to_location_id: locationA,
      supplier_id: supplierId,
      items: [{
        part_id: partId, quantity: 5, expiry_date: '2027-12-31',
        batch_number: `P5-LATE-${ts}`,
      }],
    }).expect(201);
    await request(app).post(`/warehouse/documents/${late.body.id}/post`).set(auth()).expect(200);

    const early = await request(app).post('/warehouse/receipts').set(auth()).send({
      to_location_id: locationA,
      supplier_id: supplierId,
      items: [{
        part_id: partId, quantity: 5, expiry_date: '2027-01-31',
        batch_number: `P5-EARLY-${ts}`,
      }],
    }).expect(201);
    await request(app).post(`/warehouse/documents/${early.body.id}/post`).set(auth()).expect(200);

    expect(await stockAt(locationA)).toBe(10);
  });

  it('списывает FEFO — сначала партию с более ранним сроком', async () => {
    await request(app)
      .post('/parts/writeoff')
      .set(auth())
      .send({ part_id: partId, quantity: 6, location_id: locationA })
      .expect(200);

    const batches = await pool.query(
      `SELECT batch_number, current_quantity, expiry_date
       FROM part_batches WHERE part_id = $1 ORDER BY expiry_date`,
      [partId],
    );
    const early = batches.rows.find((b: any) => b.batch_number === `P5-EARLY-${ts}`);
    const late = batches.rows.find((b: any) => b.batch_number === `P5-LATE-${ts}`);
    expect(Number(early.current_quantity)).toBe(0);
    expect(Number(late.current_quantity)).toBe(4);
    expect(await stockAt(locationA)).toBe(4);
  });

  it('отправляет многоэтапное перемещение в «В пути» и принимает на склад', async () => {
    const docId = await createTransfer({ qty: 2, multi: true });
    const posted = await request(app).post(`/warehouse/documents/${docId}/post`).set(auth()).expect(200);
    expect(posted.body.status).toBe('in_transit');
    expect(await stockAt(locationA)).toBe(2);
    expect(await stockAt(locationB)).toBe(0);
    expect(await transitStock()).toBe(2);

    const received = await request(app).post(`/warehouse/documents/${docId}/receive`).set(auth()).expect(200);
    expect(received.body.status).toBe('posted');
    expect(await stockAt(locationA)).toBe(2);
    expect(await stockAt(locationB)).toBe(2);
    expect(await transitStock()).toBe(0);
  });

  it('отменяет перемещение из «В пути» с возвратом на исходный склад', async () => {
    const docId = await createTransfer({ qty: 1, multi: true });
    await request(app).post(`/warehouse/documents/${docId}/post`).set(auth()).expect(200);
    expect(await transitStock()).toBe(1);
    expect(await stockAt(locationA)).toBe(1);

    await request(app).post(`/warehouse/documents/${docId}/cancel`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(2);
    expect(await transitStock()).toBe(0);
  });

  it('отменяет проведённое многоэтапное перемещение по цепочке', async () => {
    const docId = await createTransfer({ qty: 1, multi: true });
    await request(app).post(`/warehouse/documents/${docId}/post`).set(auth()).expect(200);
    await request(app).post(`/warehouse/documents/${docId}/receive`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(1);
    expect(await stockAt(locationB)).toBe(3);

    await request(app).post(`/warehouse/documents/${docId}/cancel`).set(auth()).expect(200);
    expect(await stockAt(locationA)).toBe(2);
    expect(await stockAt(locationB)).toBe(2);
    expect(await transitStock()).toBe(0);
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
    expect(row.quantity).toBe(4);
  });
});
