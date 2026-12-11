import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { NotFoundError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const commissionRulesRouter = Router();
commissionRulesRouter.use(requireAuth);

const ruleSchema = z.object({
  scope: z.enum(['global', 'role', 'category', 'service', 'part']),
  scope_id: z.number().int().positive().nullable().optional(),
  user_id: z.number().int().positive().nullable().optional(),
  role: z.string().max(20).nullable().optional(),
  calc_base: z.enum(['amount', 'profit']).default('amount'),
  percent: z.number().min(0).max(100),
  min_amount: z.number().min(0).nullable().optional(),
  per_unit: z.boolean().default(false),
  priority: z.number().int().default(0),
});

// GET /commission-rules — список правил
commissionRulesRouter.get('/', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT r.*, u.name AS user_name,
              CASE
                WHEN r.scope = 'service' THEN (SELECT s.name FROM services s WHERE s.id = r.scope_id)
                WHEN r.scope = 'part' THEN (SELECT p.name FROM parts p WHERE p.id = r.scope_id)
                WHEN r.scope = 'category' THEN (SELECT c.name FROM part_categories c WHERE c.id = r.scope_id)
                ELSE NULL
              END AS scope_name
         FROM commission_rules r
         LEFT JOIN users u ON u.id = r.user_id
        ORDER BY r.scope, r.priority DESC, r.id`,
    );
    res.json({ rules: result.rows });
  } catch (error) { next(error); }
});

// POST /commission-rules — создать
commissionRulesRouter.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const input = ruleSchema.parse(req.body);
    const result = await pool.query(
      `INSERT INTO commission_rules (scope, scope_id, user_id, role, calc_base, percent, min_amount, per_unit, priority)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [input.scope, input.scope_id ?? null, input.user_id ?? null, input.role ?? null,
       input.calc_base, input.percent, input.min_amount ?? null, input.per_unit, input.priority],
    );
    res.status(201).json(result.rows[0]);
  } catch (error) { next(error); }
});

// PATCH /commission-rules/:id — изменить
commissionRulesRouter.patch('/:id([0-9]+)', requireRole('admin'), async (req, res, next) => {
  try {
    const input = ruleSchema.partial().parse(req.body);
    const fields: string[] = [];
    const values: unknown[] = [];
    let i = 1;
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) { fields.push(`${key} = $${i++}`); values.push(value); }
    }
    if (fields.length === 0) return res.json({ message: 'Нет изменений' });
    values.push(Number(req.params.id));
    const result = await pool.query(
      `UPDATE commission_rules SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
      values,
    );
    if (result.rows.length === 0) throw new NotFoundError('Правило');
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});

// DELETE /commission-rules/:id
commissionRulesRouter.delete('/:id([0-9]+)', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM commission_rules WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (result.rows.length === 0) throw new NotFoundError('Правило');
    res.json({ message: 'Правило удалено' });
  } catch (error) { next(error); }
});
