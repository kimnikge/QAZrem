import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { NotFoundError, BadRequestError } from '../../lib/errors.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { createNotification } from '../../services/notifications.service.js';
import { buildPatchQuery } from '../../lib/query-builder.js';
import {
  createStockDocument,
  postStockDocument,
} from '../../services/warehouse/document.service.js';

export const warehouseInventoryRouter = Router();

warehouseInventoryRouter.use(requireAuth);

// ============================================================
// Схемы
// ============================================================

const createSheetSchema = z.object({
  location_id: z.number().int().positive().optional().nullable(),
  category_id: z.number().int().positive().optional().nullable(),
  notes: z.string().optional(),
});

const reconcileSchema = z.object({
  items: z.array(z.object({
    item_id: z.number().int().positive(),
    resolution_type: z.enum(['writeoff', 'receipt', 'transfer', 'category_change', 'unknown']).optional(),
    location_id: z.number().int().positive().optional().nullable(),
    category_id: z.number().int().positive().optional().nullable(),
  })).optional(),
});

const updateItemSchema = z.object({
  actual_quantity: z.number().int().nonnegative().nullable(),
  notes: z.string().optional(),
});

const createEquipmentSchema = z.object({
  name: z.string().min(1),
  master_id: z.number().int().positive(),
  quantity: z.number().int().positive().default(1),
  notes: z.string().optional(),
});

function buildInventorySummary(items: Array<Record<string, any>>) {
  const counted = items.filter((i) => i.actual_quantity !== null && i.actual_quantity !== undefined);
  const discrepancies = counted.filter((i) => Number(i.actual_quantity) !== Number(i.expected_quantity));
  const surplus = discrepancies.filter((i) => Number(i.actual_quantity) > Number(i.expected_quantity));
  const shortage = discrepancies.filter((i) => Number(i.actual_quantity) < Number(i.expected_quantity));

  return {
    items_count: items.length,
    counted: counted.length,
    pending: items.length - counted.length,
    discrepancies: discrepancies.length,
    surplus: surplus.length,
    shortage: shortage.length,
    expected_total: items.reduce((sum, i) => sum + Number(i.expected_quantity), 0),
    actual_total: counted.reduce((sum, i) => sum + Number(i.actual_quantity), 0),
    net_discrepancy: counted.reduce(
      (sum, i) => sum + Number(i.actual_quantity) - Number(i.expected_quantity),
      0,
    ),
  };
}

// ============================================================
// ИНВЕНТАРИЗАЦИЯ
// ============================================================

// GET /warehouse/inventory — список ведомостей
warehouseInventoryRouter.get('/', async (req, res, next) => {
  try {
    const { status } = req.query;
    let sql = `
      SELECT s.*, u.name AS created_by_name, l.name AS location_name
      FROM inventory_sheets s
      JOIN users u ON u.id = s.created_by
      LEFT JOIN locations l ON l.id = s.location_id
    `;
    const params: unknown[] = [];

    if (status) {
      sql += ' WHERE s.status = $1';
      params.push(status);
    }

    sql += ' ORDER BY s.created_at DESC LIMIT 50';
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// POST /warehouse/inventory — создать ведомость
warehouseInventoryRouter.post('/', requirePermission('inventory.manage'), async (req, res, next) => {
  const dbClient = await pool.connect();
  try {
    const input = createSheetSchema.parse(req.body);

    let locationId = input.location_id ?? null;
    if (!locationId) {
      const defaultLocation = await pool.query(
        'SELECT id FROM locations WHERE is_stock_location = TRUE ORDER BY id LIMIT 1',
      );
      locationId = defaultLocation.rows[0]?.id ?? null;
    }
    if (!locationId) throw new BadRequestError('Не найден склад для инвентаризации');

    await dbClient.query('BEGIN');

    const sheet = await dbClient.query(
      `INSERT INTO inventory_sheets (location_id, category_id, created_by, status, notes)
       VALUES ($1, $2, $3, 'draft', $4) RETURNING *`,
      [locationId, input.category_id ?? null, req.user!.userId, input.notes ?? null]
    );

    // Снимок остатков выбранного склада (а не общий parts.quantity)
    await dbClient.query(
      `INSERT INTO inventory_items (sheet_id, part_id, expected_quantity)
       SELECT $1, p.id, COALESCE((
         SELECT SUM(s.quantity)::int
         FROM part_batch_stock s
         JOIN part_batches pb ON pb.id = s.batch_id
         WHERE pb.part_id = p.id AND s.location_id = $2
       ), 0)
       FROM parts p
       WHERE p.is_active = TRUE
         AND (
           $3::int IS NULL
           OR p.category_id = $3
           OR EXISTS (
             SELECT 1 FROM part_category_links pcl
             WHERE pcl.part_id = p.id AND pcl.category_id = $3
           )
         )`,
      [sheet.rows[0].id, locationId, input.category_id ?? null]
    );

    await dbClient.query('COMMIT');

    const fullSheet = await pool.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM inventory_items WHERE sheet_id = s.id)::int AS items_count,
        l.name AS location_name
       FROM inventory_sheets s
       LEFT JOIN locations l ON l.id = s.location_id
       WHERE s.id = $1`,
      [sheet.rows[0].id]
    );
    res.status(201).json(fullSheet.rows[0]);
  } catch (error) {
    await dbClient.query('ROLLBACK');
    next(error);
  } finally {
    dbClient.release();
  }
});

// ============================================================
// ОБОРУДОВАНИЕ МАСТЕРОВ (должно быть ДО /:id!)
// ============================================================

// GET /warehouse/inventory/equipment — всё оборудование
warehouseInventoryRouter.get('/equipment', async (req, res, next) => {
  try {
    const { master_id } = req.query;
    let sql = `
      SELECT e.*, u.name AS master_name
      FROM equipment e
      JOIN users u ON u.id = e.master_id
    `;
    const params: unknown[] = [];

    if (master_id) {
      sql += ' WHERE e.master_id = $1';
      params.push(Number(master_id));
    }

    sql += ' ORDER BY u.name, e.name';
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// POST /warehouse/inventory/equipment — добавить оборудование
warehouseInventoryRouter.post('/equipment', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const input = createEquipmentSchema.parse(req.body);
    const result = await pool.query(
      `INSERT INTO equipment (name, master_id, quantity, notes)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [input.name, input.master_id, input.quantity, input.notes || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// PATCH /warehouse/inventory/equipment/:id
warehouseInventoryRouter.patch('/equipment/:id', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const input = createEquipmentSchema.partial().parse(req.body);

    const patch = buildPatchQuery(
      input,
      ['name', 'master_id', 'quantity', 'notes'],
      'equipment',
      id,
    );

    if (!patch) {
      res.json({ message: 'Нет полей для обновления' });
      return;
    }

    const result = await pool.query(`${patch.sql} RETURNING *`, patch.values);
    if (result.rows.length === 0) throw new NotFoundError('Оборудование');
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// DELETE /warehouse/inventory/equipment/:id
warehouseInventoryRouter.delete('/equipment/:id', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'DELETE FROM equipment WHERE id = $1 RETURNING *', [id]
    );
    if (result.rows.length === 0) throw new NotFoundError('Оборудование');
    res.json({ message: 'Оборудование удалено' });
  } catch (error) {
    next(error);
  }
});

// GET /warehouse/inventory/:id — строки ведомости (должен быть ПОСЛЕ /equipment!)
warehouseInventoryRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    const sheet = await pool.query(
      `SELECT s.*, u.name AS created_by_name, l.name AS location_name
       FROM inventory_sheets s
       JOIN users u ON u.id = s.created_by
       LEFT JOIN locations l ON l.id = s.location_id
       WHERE s.id = $1`,
      [id]
    );
    if (sheet.rows.length === 0) throw new NotFoundError('Ведомость');

    const items = await pool.query(
      `SELECT ii.*, p.name AS part_name, p.sku,
        l.name AS resolution_location_name, c.name AS resolution_category_name,
        (COALESCE(ii.actual_quantity, ii.expected_quantity) - ii.expected_quantity) AS discrepancy
       FROM inventory_items ii
       JOIN parts p ON p.id = ii.part_id
       LEFT JOIN locations l ON l.id = ii.resolution_location_id
       LEFT JOIN part_categories c ON c.id = ii.resolution_category_id
       WHERE ii.sheet_id = $1
       ORDER BY p.name`,
      [id]
    );

    res.json({
      ...sheet.rows[0],
      items: items.rows,
      summary: buildInventorySummary(items.rows),
    });
  } catch (error) {
    next(error);
  }
});

// POST /warehouse/inventory/:id/reconcile — свести расхождения
warehouseInventoryRouter.post('/:id/reconcile', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const sheetId = z.coerce.number().int().positive().parse(req.params.id);
    const input = reconcileSchema.parse(req.body ?? {});

    const sheetResult = await pool.query(
      'SELECT * FROM inventory_sheets WHERE id = $1',
      [sheetId],
    );
    if (sheetResult.rows.length === 0) throw new NotFoundError('Ведомость');
    const sheet = sheetResult.rows[0];
    if (sheet.status === 'cancelled') throw new BadRequestError('Ведомость отменена');

    const locationId = sheet.location_id
      ? Number(sheet.location_id)
      : (await pool.query('SELECT id FROM locations WHERE is_stock_location = TRUE ORDER BY id LIMIT 1')).rows[0]?.id;
    if (!locationId) throw new BadRequestError('У ведомости не указан склад');

    const overrides = new Map<number, { resolution_type?: string; location_id?: number | null; category_id?: number | null }>();
    for (const item of input.items ?? []) overrides.set(item.item_id, item);

    const itemsResult = await pool.query(
      'SELECT * FROM inventory_items WHERE sheet_id = $1 ORDER BY id',
      [sheetId],
    );

    let supplierId: number | null = null;
    const getSupplier = async (): Promise<number> => {
      if (supplierId) return supplierId;
      const existing = await pool.query('SELECT id FROM suppliers ORDER BY id LIMIT 1');
      if (existing.rows.length > 0) {
        supplierId = existing.rows[0].id;
      } else {
        const created = await pool.query(
          `INSERT INTO suppliers (name, notes)
           VALUES ('Инвентаризация', 'Служебный поставщик для излишков')
           RETURNING id`,
        );
        supplierId = created.rows[0].id;
      }
      return supplierId as number;
    };

    let processed = 0;

    for (const item of itemsResult.rows) {
      if (item.actual_quantity === null || item.actual_quantity === undefined) continue;
      if (item.resolution_type) continue;
      const expected = Number(item.expected_quantity);
      const actual = Number(item.actual_quantity);
      const diff = actual - expected;
      if (diff === 0) continue;

      const override = overrides.get(Number(item.id));
      const resolutionType = override?.resolution_type
        ?? (diff < 0 ? 'writeoff' : 'receipt');

      let documentId: number | null = null;
      let resolutionLocationId: number | null = null;
      let resolutionCategoryId: number | null = null;

      if (resolutionType === 'writeoff') {
        if (diff > 0) throw new BadRequestError('Недостача должна быть отрицательной');
        const created = await createStockDocument({
          doc_type: 'writeoff',
          from_location_id: locationId,
          reason: `Инвентаризация #${sheetId}`,
          comment: `Недостача по ведомости #${sheetId}`,
          items: [{ part_id: item.part_id, quantity: Math.abs(diff) }],
        }, req.user!.userId) as any;
        const posted = await postStockDocument(created.id, req.user!.userId);
        documentId = posted.id as number;
      } else if (resolutionType === 'receipt') {
        if (diff < 0) throw new BadRequestError('Излишек должен быть положительным');
        const sup = await getSupplier();
        const created = await createStockDocument({
          doc_type: 'receipt',
          to_location_id: locationId,
          supplier_id: sup,
          reason: `Инвентаризация #${sheetId}`,
          comment: `Излишек по ведомости #${sheetId}`,
          items: [{
            part_id: item.part_id,
            quantity: diff,
            batch_number: `INV-${sheetId}-${item.id}`,
          }],
        }, req.user!.userId) as any;
        const posted = await postStockDocument(created.id, req.user!.userId);
        documentId = posted.id as number;
      } else if (resolutionType === 'transfer') {
        const targetLocationId = override?.location_id ?? null;
        if (!targetLocationId) throw new BadRequestError('Для перемещения укажите склад');
        if (Number(targetLocationId) === Number(locationId)) {
          throw new BadRequestError('Склады перемещения совпадают');
        }
        const fromLocation = diff < 0 ? locationId : targetLocationId;
        const toLocation = diff < 0 ? targetLocationId : locationId;
        const created = await createStockDocument({
          doc_type: 'transfer',
          from_location_id: fromLocation,
          to_location_id: toLocation,
          reason: `Инвентаризация #${sheetId}`,
          comment: `Перемещение по ведомости #${sheetId}`,
          items: [{ part_id: item.part_id, quantity: Math.abs(diff) }],
        }, req.user!.userId) as any;
        const posted = await postStockDocument(created.id, req.user!.userId);
        documentId = posted.id as number;
        resolutionLocationId = Number(targetLocationId);
      } else if (resolutionType === 'category_change') {
        const categoryId = override?.category_id ?? sheet.category_id;
        if (!categoryId) throw new BadRequestError('Для смены категории укажите категорию');
        await pool.query('UPDATE part_category_links SET is_primary = FALSE WHERE part_id = $1', [item.part_id]);
        await pool.query(
          `INSERT INTO part_category_links (part_id, category_id, is_primary)
           VALUES ($1, $2, TRUE)
           ON CONFLICT (part_id, category_id) DO UPDATE SET is_primary = TRUE`,
          [item.part_id, categoryId],
        );
        await pool.query('UPDATE parts SET category_id = $1 WHERE id = $2', [categoryId, item.part_id]);
        resolutionCategoryId = Number(categoryId);
      } else if (resolutionType === 'unknown') {
        // остаток не трогаем — расхождение отмечено как неизвестное
      } else {
        throw new BadRequestError('Неизвестный тип сведения');
      }

      await pool.query(
        `UPDATE inventory_items
         SET resolution_type = $1, resolution_document_id = $2,
             resolution_location_id = $3, resolution_category_id = $4,
             resolved_at = NOW()
         WHERE id = $5`,
        [resolutionType, documentId, resolutionLocationId, resolutionCategoryId, item.id],
      );
      processed++;
    }

    const unresolved = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM inventory_items
       WHERE sheet_id = $1 AND actual_quantity IS NOT NULL
         AND actual_quantity <> expected_quantity
         AND resolution_type IS NULL`,
      [sheetId],
    );
    if (unresolved.rows[0].cnt === 0) {
      await pool.query('UPDATE inventory_sheets SET reconciled_at = COALESCE(reconciled_at, NOW()) WHERE id = $1', [sheetId]);
    }

    const detail = await pool.query(
      `SELECT ii.*, p.name AS part_name, p.sku,
        l.name AS resolution_location_name, c.name AS resolution_category_name,
        (COALESCE(ii.actual_quantity, ii.expected_quantity) - ii.expected_quantity) AS discrepancy
       FROM inventory_items ii
       JOIN parts p ON p.id = ii.part_id
       LEFT JOIN locations l ON l.id = ii.resolution_location_id
       LEFT JOIN part_categories c ON c.id = ii.resolution_category_id
       WHERE ii.sheet_id = $1 ORDER BY p.name`,
      [sheetId],
    );
    const sheetOut = await pool.query(
      `SELECT s.*, u.name AS created_by_name, l.name AS location_name
       FROM inventory_sheets s
       JOIN users u ON u.id = s.created_by
       LEFT JOIN locations l ON l.id = s.location_id
       WHERE s.id = $1`,
      [sheetId],
    );

    res.json({
      ...sheetOut.rows[0],
      items: detail.rows,
      summary: buildInventorySummary(detail.rows),
      processed,
      reconciled: unresolved.rows[0].cnt === 0,
    });
  } catch (error) {
    next(error);
  }
});

// PATCH /warehouse/inventory/:id/status — сменить статус
warehouseInventoryRouter.patch('/:id/status', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['draft', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      throw new BadRequestError('Недопустимый статус');
    }

    const result = await pool.query(
      `UPDATE inventory_sheets SET status = $1${status === 'completed' ? ', completed_at = NOW()' : ''} WHERE id = $2 RETURNING *`,
      [status, id]
    );
    if (result.rows.length === 0) throw new NotFoundError('Ведомость');

    // Уведомление о расхождениях при завершении инвентаризации (Блок 11 ТЗ)
    if (status === 'completed') {
      const disc = await pool.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(ii.actual_quantity - ii.expected_quantity), 0)::int AS net
         FROM inventory_items ii
         WHERE ii.sheet_id = $1
           AND ii.actual_quantity IS NOT NULL
           AND ii.actual_quantity <> ii.expected_quantity`,
        [id],
      );
      if (disc.rows[0].cnt > 0) {
        await createNotification('inventory', `Инвентаризация #${id} завершена: расхождений ${disc.rows[0].cnt}`, {
          sheet_id: Number(id),
          discrepancies: disc.rows[0].cnt,
          net: disc.rows[0].net,
        });
      }
    }

    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// PATCH /warehouse/inventory/items/:itemId — обновить строку
warehouseInventoryRouter.patch('/items/:itemId', requirePermission('inventory.manage'), async (req, res, next) => {
  try {
    const { itemId } = req.params;
    const input = updateItemSchema.parse(req.body);

    const result = await pool.query(
      `UPDATE inventory_items SET actual_quantity = $1, notes = $2
       WHERE id = $3 RETURNING *`,
      [input.actual_quantity, input.notes || null, itemId]
    );
    if (result.rows.length === 0) throw new NotFoundError('Строка ведомости');
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});
