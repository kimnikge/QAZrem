import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { NotFoundError, BadRequestError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildPatchQuery } from '../lib/query-builder.js';
import { createStockDocument, postStockDocument } from '../services/warehouse/document.service.js';
import { createNotification, checkStockAlerts } from '../services/notifications.service.js';

export const suppliersRouter = Router();

suppliersRouter.use(requireAuth);

const createSupplierSchema = z.object({
  name: z.string().min(2),
  contact_person: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  notes: z.string().optional(),
});

const updateSupplierSchema = createSupplierSchema.partial();

// GET /suppliers — список поставщиков
suppliersRouter.get('/', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM part_movements pm WHERE pm.supplier_id = s.id) AS deliveries_count
       FROM suppliers s
       ORDER BY s.name`
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// GET /suppliers/:id
suppliersRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM suppliers WHERE id = $1', [id]);
    if (result.rows.length === 0) throw new NotFoundError('Поставщик');
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// POST /suppliers — создать поставщика
suppliersRouter.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const input = createSupplierSchema.parse(req.body);
    const result = await pool.query(
      `INSERT INTO suppliers (name, contact_person, phone, email, notes)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [input.name, input.contact_person || null, input.phone || null, input.email || null, input.notes || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// PATCH /suppliers/:id
suppliersRouter.patch('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const input = updateSupplierSchema.parse(req.body);

    const patch = buildPatchQuery(
      input,
      ['name', 'contact_person', 'phone', 'email', 'notes'],
      'suppliers',
      id,
    );

    if (!patch) {
      res.json({ message: 'Нет полей для обновления' });
      return;
    }

    const result = await pool.query(
      `${patch.sql} RETURNING *`,
      patch.values,
    );

    if (result.rows.length === 0) throw new NotFoundError('Поставщик');
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// DELETE /suppliers/:id
suppliersRouter.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM suppliers WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) throw new NotFoundError('Поставщик');
    res.json({ message: 'Поставщик удалён' });
  } catch (error) {
    next(error);
  }
});

// ============================================================
// POST /suppliers/:id/return — возврат партии поставщику
// ============================================================
suppliersRouter.post('/:id/return', requireRole('admin'), async (req, res, next) => {
  try {
    const supplierId = parseInt(req.params.id);
    const { batch_id, part_id, quantity, reason } = z.object({
      batch_id: z.number().int().positive(),
      part_id: z.number().int().positive(),
      quantity: z.number().int().positive(),
      reason: z.string().optional(),
    }).parse(req.body);

    const batch = await pool.query(
      'SELECT id, part_id, batch_number, supplier_id FROM part_batches WHERE id = $1 AND supplier_id = $2',
      [batch_id, supplierId],
    );
    if (batch.rows.length === 0) throw new NotFoundError('Партия у этого поставщика');
    if (Number(batch.rows[0].part_id) !== part_id) {
      throw new BadRequestError('Партия принадлежит другой запчасти');
    }

    const loc = await pool.query(
      'SELECT id FROM locations WHERE is_stock_location = TRUE ORDER BY id LIMIT 1',
    );
    if (loc.rows.length === 0) throw new BadRequestError('Не найден склад');

    const created = await createStockDocument({
      doc_type: 'supplier_return',
      from_location_id: loc.rows[0].id,
      supplier_id: supplierId,
      reason: reason ?? null,
      comment: reason ?? null,
      items: [{ part_id, quantity, batch_id }],
    }, req.user!.userId);

    await postStockDocument((created as any).id, req.user!.userId);

    await createNotification('return_supplier', `Возврат поставщику: партия ${batch.rows[0].batch_number}`, {
      part_id, quantity, batch_id, supplier_id: supplierId,
    });
    await checkStockAlerts(part_id);

    res.json({
      message: `Возврат поставщику: партия ${batch.rows[0].batch_number}, ${quantity}шт`,
      reason: reason || null,
    });
  } catch (error) {
    next(error);
  }
});
