import express, { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { logOrderEvent } from '../services/order-events.service.js';

export const orderFilesRouter = Router();
orderFilesRouter.use(requireAuth);

/** Куда складываем файлы. Папка создаётся при первом аплоаде. */
const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads', 'orders');

const MAX_BYTES = 5 * 1024 * 1024; // 5 МБ; JSON-парсер для этого маршрута расширен до 8 МБ
const largeJson = express.json({ limit: '8mb' });

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
}

// GET /orders/:id/files — список файлов заказа
orderFilesRouter.get('/:id([0-9]+)/files', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const result = await pool.query(
      `SELECT f.id, f.file_name, f.mime_type, f.size_bytes, f.created_at, u.name AS uploaded_by_name
         FROM order_files f
         LEFT JOIN users u ON u.id = f.uploaded_by
        WHERE f.order_id = $1
        ORDER BY f.created_at DESC`,
      [orderId],
    );
    res.json({ files: result.rows });
  } catch (error) { next(error); }
});

// POST /orders/:id/files — загрузка (base64 в JSON, без multer)
orderFilesRouter.post('/:id([0-9]+)/files', largeJson, requireRole('admin', 'master', 'reception'), async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const { name, mime, data } = req.body ?? {};
    if (typeof data !== 'string' || data.length === 0) throw new BadRequestError('Пустой файл');
    if (!/^[A-Za-z0-9+/=]+$/.test(data)) throw new BadRequestError('Некорректная кодировка файла');

    const buffer = Buffer.from(data, 'base64');
    if (buffer.length > MAX_BYTES) throw new BadRequestError('Файл больше 5 МБ');

    const orderExists = await pool.query('SELECT id FROM orders WHERE id = $1', [orderId]);
    if (orderExists.rows.length === 0) throw new NotFoundError('Заказ');

    const dir = path.join(UPLOAD_ROOT, String(orderId));
    fs.mkdirSync(dir, { recursive: true });
    const stored = `${randomUUID()}-${safeName(String(name ?? 'file'))}`;
    const full = path.join(dir, stored);
    fs.writeFileSync(full, buffer);

    const inserted = await pool.query(
      `INSERT INTO order_files (order_id, file_name, mime_type, size_bytes, storage_path, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [orderId, String(name ?? stored), String(mime ?? 'application/octet-stream'), buffer.length, full, req.user!.userId],
    );

    await logOrderEvent({
      orderId, userId: req.user!.userId, kind: 'comment',
      comment: `Загружен файл: ${String(name ?? stored)}`,
    });

    res.status(201).json({ id: inserted.rows[0].id });
  } catch (error) { next(error); }
});

// GET /orders/:id/files/:fileId — скачать
orderFilesRouter.get('/:id([0-9]+)/files/:fileId([0-9]+)', async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT file_name, mime_type, storage_path FROM order_files WHERE id = $1 AND order_id = $2',
      [Number(req.params.fileId), Number(req.params.id)],
    );
    if (result.rows.length === 0) throw new NotFoundError('Файл');
    const file = result.rows[0];
    if (!fs.existsSync(file.storage_path)) throw new NotFoundError('Файл на диске');
    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.file_name)}"`);
    fs.createReadStream(file.storage_path).pipe(res);
  } catch (error) { next(error); }
});

// DELETE /orders/:id/files/:fileId
orderFilesRouter.delete('/:id([0-9]+)/files/:fileId([0-9]+)', requireRole('admin', 'master'), async (req, res, next) => {
  try {
    const result = await pool.query(
      'DELETE FROM order_files WHERE id = $1 AND order_id = $2 RETURNING storage_path',
      [Number(req.params.fileId), Number(req.params.id)],
    );
    if (result.rows.length === 0) throw new NotFoundError('Файл');
    try { fs.unlinkSync(result.rows[0].storage_path); } catch { /* уже нет */ }
    res.json({ message: 'Файл удалён' });
  } catch (error) { next(error); }
});
