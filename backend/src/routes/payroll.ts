import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { accrueOrder, reverseOrder, createPayout, balances, ledger } from '../services/payroll.service.js';

export const payrollRouter = Router();
payrollRouter.use(requireAuth, requireRole('admin'));

// GET /payroll/balances — балансы сотрудников
payrollRouter.get('/balances', async (_req, res, next) => {
  try { res.json({ balances: await balances() }); } catch (error) { next(error); }
});

// GET /payroll/ledger/:userId — журнал начислений и выплат
payrollRouter.get('/ledger/:userId([0-9]+)', async (req, res, next) => {
  try { res.json({ entries: await ledger(Number(req.params.userId)) }); } catch (error) { next(error); }
});

// POST /payroll/orders/:id/accrue — начислить комиссии по заказу
payrollRouter.post('/orders/:id([0-9]+)/accrue', async (req, res, next) => {
  try {
    const result = await accrueOrder(Number(req.params.id), req.user!.userId);
    res.json({ message: 'Начислено', ...result });
  } catch (error) { next(error); }
});

// POST /payroll/orders/:id/reverse — сторнировать начисления
payrollRouter.post('/orders/:id([0-9]+)/reverse', async (req, res, next) => {
  try {
    const reversed = await reverseOrder(Number(req.params.id), req.user!.userId);
    res.json({ message: 'Сторнировано', reversed });
  } catch (error) { next(error); }
});

// POST /payroll/payouts — выплата сотруднику
payrollRouter.post('/payouts', async (req, res, next) => {
  try {
    const body = z.object({
      employee_id: z.number().int().positive(),
      amount: z.number().positive(),
      comment: z.string().max(300).optional(),
    }).parse(req.body);
    await createPayout(body.employee_id, body.amount, req.user!.userId, body.comment);
    res.status(201).json({ message: 'Выплата проведена' });
  } catch (error) { next(error); }
});
