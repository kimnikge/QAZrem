// ═══════════════════════════════════════════════════════════
// Остатки по складам (Phase 1)
// GET /warehouse/stock, GET /warehouse/products/:id/history
// ═══════════════════════════════════════════════════════════

import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { hidePurchasePrice } from '../../lib/permissions.js';
import { requireAuth } from '../../middleware/auth.js';

export const warehouseStockRouter = Router();
warehouseStockRouter.use(requireAuth);

// ============================================================
// GET /warehouse/stock — остатки по складам
// ============================================================
warehouseStockRouter.get('/stock', async (req, res, next) => {
  try {
    const query = z.object({
      location_id: z.coerce.number().int().positive().optional(),
      category_id: z.coerce.number().int().positive().optional(),
      tag_id: z.coerce.number().int().positive().optional(),
      search: z.string().optional(),
      low_stock: z.enum(['true', 'false']).optional(),
      inactive: z.enum(['true', 'false']).optional(),
    }).parse(req.query);

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.inactive !== 'true') {
      conditions.push('p.is_active = TRUE');
    }
    if (query.low_stock === 'true') {
      conditions.push('p.quantity <= p.min_quantity');
    }
    if (query.category_id) {
      conditions.push(`(p.category_id = $${idx} OR EXISTS (
        SELECT 1 FROM part_category_links pcl
        WHERE pcl.part_id = p.id AND pcl.category_id = $${idx}
      ))`);
      params.push(query.category_id);
      idx++;
    }
    if (query.tag_id) {
      conditions.push(`EXISTS (
        SELECT 1 FROM part_tags pt WHERE pt.part_id = p.id AND pt.tag_id = $${idx++}
      )`);
      params.push(query.tag_id);
    }
    if (query.search) {
      conditions.push(`(p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR p.model_name ILIKE $${idx})`);
      params.push(`%${query.search}%`);
      idx++;
    }

    const locationParam = query.location_id ?? null;
    params.push(locationParam);
    const locationIdx = idx;

    let sql = `
      SELECT p.id, p.name, p.sku, p.quantity, p.min_quantity,
        p.purchase_price, p.selling_price, p.unit, p.is_active,
        p.category_id, p.model_name, p.photo_url, p.attributes,
        pc.name AS category_name,
        COALESCE((
          SELECT SUM(s.quantity)::int
          FROM part_batch_stock s
          JOIN part_batches pb ON pb.id = s.batch_id
          WHERE pb.part_id = p.id
            AND ($${locationIdx}::int IS NULL OR s.location_id = $${locationIdx})
        ), 0) AS stock_quantity,
        COALESCE((
          SELECT json_agg(json_build_object(
            'location_id', l.id,
            'location_name', l.name,
            'quantity', x.quantity
          ) ORDER BY l.id)
          FROM (
            SELECT s.location_id, SUM(s.quantity)::int AS quantity
            FROM part_batch_stock s
            JOIN part_batches pb ON pb.id = s.batch_id
            WHERE pb.part_id = p.id
            GROUP BY s.location_id
          ) x
          JOIN locations l ON l.id = x.location_id
        ), '[]'::json) AS stock_locations,
        COALESCE((
          SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color))
          FROM part_tags pt JOIN tags t ON t.id = pt.tag_id
          WHERE pt.part_id = p.id
        ), '[]'::json) AS tags,
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', c.id, 'name', c.name, 'is_primary', pcl.is_primary
          ))
          FROM part_category_links pcl
          JOIN part_categories c ON c.id = pcl.category_id
          WHERE pcl.part_id = p.id
        ), '[]'::json) AS categories
      FROM parts p
      LEFT JOIN part_categories pc ON pc.id = p.category_id
    `;

    if (conditions.length > 0) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY p.name';

    const result = await pool.query(sql, params);
    const rows = await hidePurchasePrice(req.user, result.rows);
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

// ============================================================
// GET /warehouse/parts/:id/batches — партии с остатком
// ============================================================
warehouseStockRouter.get('/parts/:id/batches', async (req, res, next) => {
  try {
    const partId = z.coerce.number().int().positive().parse(req.params.id);
    const query = z.object({
      location_id: z.coerce.number().int().positive().optional(),
    }).parse(req.query);

    const params: unknown[] = [partId];
    let where = 'pb.part_id = $1 AND s.quantity > 0';
    if (query.location_id) {
      params.push(query.location_id);
      where += ` AND s.location_id = $${params.length}`;
    }

    const result = await pool.query(
      `SELECT pb.id, pb.batch_number, pb.purchase_price, pb.received_at,
              s.location_id, l.name AS location_name, s.quantity
       FROM part_batch_stock s
       JOIN part_batches pb ON pb.id = s.batch_id
       JOIN locations l ON l.id = s.location_id
       WHERE ${where}
       ORDER BY pb.received_at ASC, pb.id ASC`,
      params,
    );

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// ============================================================
// GET /warehouse/products/:id/history — история движения товара
// ============================================================
warehouseStockRouter.get('/products/:id/history', async (req, res, next) => {
  try {
    const partId = z.coerce.number().int().positive().parse(req.params.id);

    const part = await pool.query(
      'SELECT id, name, sku, unit, quantity FROM parts WHERE id = $1',
      [partId],
    );
    if (part.rows.length === 0) {
      res.status(404).json({ error: 'Запчасть не найдена' });
      return;
    }

    const movements = await pool.query(
      `SELECT
         pm.id, pm.type, pm.quantity, pm.document, pm.created_at,
         pm.batch_id, pm.batch_number,
         pm.from_location_id, pm.to_location_id,
         pm.location_id,
         fl.name AS from_location_name,
         tl.name AS to_location_name,
         l.name AS location_name
       FROM part_movements pm
       LEFT JOIN locations fl ON fl.id = pm.from_location_id
       LEFT JOIN locations tl ON tl.id = pm.to_location_id
       LEFT JOIN locations l ON l.id = pm.location_id
       WHERE pm.part_id = $1
       ORDER BY pm.created_at DESC
       LIMIT 300`,
      [partId],
    );

    res.json({
      part: part.rows[0],
      movements: movements.rows,
    });
  } catch (error) {
    next(error);
  }
});
