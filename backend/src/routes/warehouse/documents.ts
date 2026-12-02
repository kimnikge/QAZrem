// ═══════════════════════════════════════════════════════════
// HTTP-слой документов склада (Phase 2)
// ═══════════════════════════════════════════════════════════

import { Router } from 'express';
import { z } from 'zod';
import { hasPermission } from '../../lib/permissions.js';
import { ForbiddenError } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import {
  cancelStockDocument,
  createStockDocument,
  getStockDocument,
  listStockDocuments,
  postStockDocument,
  receiveStockDocument,
  updateDraftStockDocument,
  type StockDocumentType,
} from '../../services/warehouse/document.service.js';

export const warehouseDocumentsRouter = Router();
warehouseDocumentsRouter.use(requireAuth);

const DOC_PERMISSION: Record<StockDocumentType, string> = {
  receipt: 'parts.receive',
  writeoff: 'parts.writeoff',
  transfer: 'parts.transfer',
  supplier_return: 'parts.supplier_return',
};

const itemSchema = z.object({
  part_id: z.number().int().positive(),
  quantity: z.number().int().positive(),
  batch_id: z.number().int().positive().optional().nullable(),
  batch_number: z.string().optional().nullable(),
  purchase_price: z.number().nonnegative().optional().nullable(),
  selling_price: z.number().nonnegative().optional().nullable(),
  expiry_date: z.string().optional().nullable(),
  comment: z.string().optional().nullable(),
});

const createSchema = z.object({
  from_location_id: z.number().int().positive().optional().nullable(),
  to_location_id: z.number().int().positive().optional().nullable(),
  supplier_id: z.number().int().positive().optional().nullable(),
  order_id: z.number().int().positive().optional().nullable(),
  reason: z.string().optional().nullable(),
  comment: z.string().optional().nullable(),
  is_multi_step: z.boolean().optional(),
  items: z.array(itemSchema).min(1),
});

const updateSchema = createSchema.partial().extend({
  items: z.array(itemSchema).min(1).optional(),
});

async function ensurePermission(userId: number, role: string, type: StockDocumentType): Promise<void> {
  const allowed = await hasPermission(userId, role, DOC_PERMISSION[type]);
  if (!allowed) throw new ForbiddenError('Недостаточно прав для этой складской операции');
}

async function ensureDocumentPermission(
  userId: number,
  role: string,
  documentId: number,
): Promise<void> {
  const doc = await getStockDocument(documentId);
  const type = String(doc.doc_type) as StockDocumentType;
  await ensurePermission(userId, role, type);
}

// GET /warehouse/documents — список документов
warehouseDocumentsRouter.get('/documents', async (req, res, next) => {
  try {
    const query = z.object({
      type: z.string().optional(),
      status: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      location_id: z.coerce.number().int().positive().optional(),
    }).parse(req.query);

    res.json(await listStockDocuments(query));
  } catch (error) { next(error); }
});

// GET /warehouse/documents/:id — карточка документа
warehouseDocumentsRouter.get('/documents/:id', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    res.json(await getStockDocument(id));
  } catch (error) { next(error); }
});

async function createByType(type: StockDocumentType, req: any, res: any, next: any) {
  try {
    await ensurePermission(req.user!.userId, req.user!.role, type);
    const input = createSchema.parse(req.body);
    const doc = await createStockDocument({ ...input, doc_type: type }, req.user!.userId);
    res.status(201).json(doc);
  } catch (error) { next(error); }
}

// POST /warehouse/receipts
warehouseDocumentsRouter.post('/receipts', (req, res, next) => createByType('receipt', req, res, next));
// POST /warehouse/writeoffs
warehouseDocumentsRouter.post('/writeoffs', (req, res, next) => createByType('writeoff', req, res, next));
// POST /warehouse/transfers
warehouseDocumentsRouter.post('/transfers', (req, res, next) => createByType('transfer', req, res, next));
// POST /warehouse/supplier-returns
warehouseDocumentsRouter.post('/supplier-returns', (req, res, next) => createByType('supplier_return', req, res, next));

// PATCH /warehouse/documents/:id — редактирование черновика
warehouseDocumentsRouter.patch('/documents/:id', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    await ensureDocumentPermission(req.user!.userId, req.user!.role, id);
    const input = updateSchema.parse(req.body);
    res.json(await updateDraftStockDocument(id, input, req.user!.userId));
  } catch (error) { next(error); }
});

// POST /warehouse/documents/:id/post — провести
warehouseDocumentsRouter.post('/documents/:id/post', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    await ensureDocumentPermission(req.user!.userId, req.user!.role, id);
    res.json(await postStockDocument(id, req.user!.userId));
  } catch (error) { next(error); }
});

// POST /warehouse/documents/:id/receive — принять многоэтапное перемещение
warehouseDocumentsRouter.post('/documents/:id/receive', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    await ensureDocumentPermission(req.user!.userId, req.user!.role, id);
    res.json(await receiveStockDocument(id, req.user!.userId));
  } catch (error) { next(error); }
});

// POST /warehouse/documents/:id/cancel — отменить/сторнировать
warehouseDocumentsRouter.post('/documents/:id/cancel', async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    await ensureDocumentPermission(req.user!.userId, req.user!.role, id);
    res.json(await cancelStockDocument(id, req.user!.userId));
  } catch (error) { next(error); }
});
