/**
 * Интеграционные тесты Phase 1: партии по складам.
 *
 * Проверяют:
 * - part_batch_stock как источник истины;
 * - FIFO только в рамках выбранного склада;
 * - инварианты parts.quantity / part_batches / part_locations;
 * - историю движения товара.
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

let token = '';
let partId = 0;
let supplierId = 0;
let locationA = 0;
let locationB = 0;
const ts = Date.now();

function auth() { return { Authorization: `Bearer ${token}` }; }

beforeAll(async () => {
  const login = await request(app)
    .post('/auth/login')
    .send({ login: ADMIN_LOGIN, password: ADMIN_PASSWORD })
    .expect(200);
  token = login.body.token;

  const locations = await request(app).get('/locations').set(auth()).expect(200);
  const stockLocations = locations.body.filter((l: any) => l.is_stock_location !== false);
  expect(stockLocations.length).toBeGreaterThanOrEqual(2);
  locationA = stockLocations[0].id;
  locationB = stockLocations[1].id;

  // Служебная локация не должна быть складом
  const systemLocation = locations.body.find((l: any) => l.name === 'Общий склад (система)');
  if (systemLocation) expect(systemLocation.is_stock_location).toBe(false);

  const suppliers = await request(app).get('/suppliers').set(auth()).expect(200);
  if (suppliers.body.length > 0) {
    supplierId = suppliers.body[0].id;
  } else {
    const created = await request(app)
      .post('/suppliers')
      .set(auth())
      .send({ name: `TEST-supplier-${ts}` })
      .expect(201);
    supplierId = created.body.id;
  }

  const part = await request(app)
    .post('/parts')
    .set(auth())
    .send({
      name: `TEST-склад-партии-${ts}`,
      sku: `TEST-PBS-${ts}`,
      purchase_price: 100,
      selling_price: 200,
      quantity: 0,
      min_quantity: 1,
    })
    .expect(201);
  partId = part.body.id;
});

afterAll(async () => {
  // Удаляем фикстуру; проверяем, что каскад партий/движений не падает
  if (partId) {
    await request(app).delete(`/parts/${partId}`).set(auth());
  }
  await closePool();
});

describe('Партии по складам (Phase 1)', () => {
  it('оприходует партии на два разных склада', async () => {
    await request(app)
      .post('/parts/movement')
      .set(auth())
      .send({
        part_id: partId,
        quantity: 10,
        supplier_id: supplierId,
        batch_number: `BATCH-A-${ts}`,
        location_id: locationA,
      })
      .expect(201);

    await request(app)
      .post('/parts/movement')
      .set(auth())
      .send({
        part_id: partId,
        quantity: 5,
        supplier_id: supplierId,
        batch_number: `BATCH-B-${ts}`,
        location_id: locationB,
      })
      .expect(201);
  });

  it('показывает остаток по выбранному складу и разбивку', async () => {
    const res = await request(app)
      .get(`/warehouse/stock?location_id=${locationA}&search=${encodeURIComponent(`TEST-склад-партии-${ts}`)}`)
      .set(auth())
      .expect(200);

    const part = res.body.find((p: any) => p.id === partId);
    expect(part).toBeTruthy();
    expect(part.quantity).toBe(15);
    expect(part.stock_quantity).toBe(10);
    expect(part.stock_locations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location_id: locationA, quantity: 10 }),
        expect.objectContaining({ location_id: locationB, quantity: 5 }),
      ]),
    );
  });

  it('НЕ даёт списать больше, чем есть на выбранном складе', async () => {
    await request(app)
      .post('/parts/writeoff')
      .set(auth())
      .send({ part_id: partId, quantity: 12, location_id: locationA })
      .expect(400);
  });

  it('списывает FIFO только с выбранного склада', async () => {
    await request(app)
      .post('/parts/writeoff')
      .set(auth())
      .send({ part_id: partId, quantity: 6, location_id: locationA })
      .expect(200);

    const res = await request(app)
      .get(`/warehouse/stock?location_id=${locationA}&search=${encodeURIComponent(`TEST-склад-партии-${ts}`)}`)
      .set(auth())
      .expect(200);
    const part = res.body.find((p: any) => p.id === partId);
    expect(part.stock_quantity).toBe(4);
  });

  it('переносит остаток между складами с сохранением партии', async () => {
    await request(app)
      .post('/parts/transfer')
      .set(auth())
      .send({
        part_id: partId,
        quantity: 2,
        from_location_id: locationA,
        to_location_id: locationB,
      })
      .expect(200);

    const res = await request(app)
      .get(`/warehouse/stock?search=${encodeURIComponent(`TEST-склад-партии-${ts}`)}`)
      .set(auth())
      .expect(200);
    const part = res.body.find((p: any) => p.id === partId);
    expect(part.quantity).toBe(9);
    const a = part.stock_locations.find((s: any) => s.location_id === locationA);
    const b = part.stock_locations.find((s: any) => s.location_id === locationB);
    expect(a.quantity).toBe(2);
    expect(b.quantity).toBe(7);
  });

  it('сохраняет инварианты parts / batches / stock / locations', async () => {
    const res = await pool.query(
      `SELECT
         p.quantity,
         COALESCE((SELECT SUM(pb.current_quantity)::int FROM part_batches pb WHERE pb.part_id = p.id), 0) AS batch_qty,
         COALESCE((
           SELECT SUM(s.quantity)::int
           FROM part_batch_stock s
           JOIN part_batches pb ON pb.id = s.batch_id
           WHERE pb.part_id = p.id
         ), 0) AS stock_qty,
         COALESCE((SELECT SUM(pl.quantity)::int FROM part_locations pl WHERE pl.part_id = p.id), 0) AS location_qty
       FROM parts p WHERE p.id = $1`,
      [partId],
    );
    const row = res.rows[0];
    expect(row.quantity).toBe(9);
    expect(row.batch_qty).toBe(9);
    expect(row.stock_qty).toBe(9);
    expect(row.location_qty).toBe(9);
  });

  it('отдаёт историю движения товара', async () => {
    const res = await request(app)
      .get(`/warehouse/products/${partId}/history`)
      .set(auth())
      .expect(200);

    expect(res.body.part.id).toBe(partId);
    expect(res.body.movements.length).toBeGreaterThanOrEqual(4);
    expect(res.body.movements.some((m: any) => m.type === 'incoming')).toBe(true);
    expect(res.body.movements.some((m: any) => m.type === 'writeoff')).toBe(true);
    expect(res.body.movements.some((m: any) => m.type === 'transfer')).toBe(true);
  });
});
