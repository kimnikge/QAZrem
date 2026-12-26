import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { NotFoundError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { PRIORITY_LABELS } from '../types/domain.js';

export const printTemplatesRouter = Router();

printTemplatesRouter.use(requireAuth);

const templateSchema = z.object({
  name: z.string().min(1, 'Название обязательно'),
  content: z.string(),
  is_default: z.boolean().optional(),
  lang: z.enum(['ru', 'kz']).optional()
});

const AVAILABLE_VARIABLES = [
  { key: '#ЗАКАЗ-НОМЕР', label: 'Номер заказа', group: 'Заказ' },
  { key: '#ДАТА-ЗАКАЗ-СОЗДАН', label: 'Дата создания заказа', group: 'Заказ' },
  { key: '#ДАТА-ВЫДАЧИ', label: 'Дата выдачи', group: 'Заказ' },
  { key: '#СРОК', label: 'Срок выполнения', group: 'Заказ' },
  { key: '#ТИП-ЗАКАЗА', label: 'Тип заказа', group: 'Заказ' },
  { key: '#ГАРАНТИЯ', label: 'Гарантийный случай (Да/Нет)', group: 'Заказ' },
  { key: '#ПРИОРИТЕТ', label: 'Приоритет', group: 'Заказ' },
  { key: '#ДАТА-СЕГОДНЯ', label: 'Сегодняшняя дата', group: 'Дата' },
  { key: '#КЛИЕНТ-ИМЯ', label: 'Имя клиента', group: 'Клиент' },
  { key: '#КЛИЕНТ-ТЕЛЕФОН', label: 'Телефон клиента', group: 'Клиент' },
  { key: '#КЛИЕНТ-EMAIL', label: 'Email клиента', group: 'Клиент' },
  { key: '#КЛИЕНТ-АДРЕС', label: 'Адрес клиента', group: 'Клиент' },
  { key: '#УСТРОЙСТВО-БРЕНД', label: 'Бренд устройства', group: 'Устройство' },
  { key: '#УСТРОЙСТВО-МОДЕЛЬ', label: 'Модель устройства', group: 'Устройство' },
  { key: '#УСТРОЙСТВО-IMEI', label: 'IMEI', group: 'Устройство' },
  { key: '#УСТРОЙСТВО-SN', label: 'Серийный номер', group: 'Устройство' },
  { key: '#УСТРОЙСТВО-ЦВЕТ', label: 'Цвет', group: 'Устройство' },
  { key: '#НЕИСПРАВНОСТЬ', label: 'Описание неисправности', group: 'Заказ' },
  { key: '#ДИАГНОЗ', label: 'Диагноз', group: 'Заказ' },
  { key: '#СТАТУС', label: 'Статус заказа', group: 'Заказ' },
  { key: '#МАСТЕР', label: 'Имя мастера', group: 'Сотрудники' },
  { key: '#ЛОКАЦИЯ', label: 'Локация (филиал)', group: 'Компания' },
  { key: '#ГРУППА', label: 'Группа заказа', group: 'Заказ' },
  { key: '#СТОИМОСТЬ', label: 'Стоимость', group: 'Финансы' },
  { key: '#СКИДКА', label: 'Скидка', group: 'Финансы' },
  { key: '#ИТОГО', label: 'Итого (стоимость − скидка)', group: 'Финансы' },
  { key: '#ПРЕДОПЛАТА', label: 'Предоплата', group: 'Финансы' },
  { key: '#ОПЛАЧЕНО', label: 'Оплачено всего', group: 'Финансы' },
  { key: '#ОСТАТОК', label: 'Остаток к оплате', group: 'Финансы' },
  { key: '#К-ОПЛАТЕ', label: 'К оплате', group: 'Финансы' },
  { key: '#ТАБЛИЦА-ЗАПЧАСТЕЙ', label: 'Таблица запчастей', group: 'Таблицы' },
  { key: '#ТАБЛИЦА-УСЛУГ', label: 'Таблица услуг', group: 'Таблицы' },
  { key: '#ТАБЛИЦА-ПЛАТЕЖЕЙ', label: 'Таблица платежей', group: 'Таблицы' },
  { key: '#ПОДПИСЬ', label: 'Подпись (QAZRem CRM)', group: 'Прочие' },
];

/** Экранирование пользовательских данных перед вставкой в HTML-шаблон */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function substitute(html: string, data: Record<string, string>): string {
  let result = html;
  for (const [key, value] of Object.entries(data)) {
    // Значения из БД (имя клиента, модель, название запчасти) — недоверенные.
    // HTML-таблицы собираются отдельно и уже содержат экранированные ячейки.
    const safeValue = key === '#ТАБЛИЦА-ЗАПЧАСТЕЙ' || key === '#ТАБЛИЦА-УСЛУГ' || key === '#ТАБЛИЦА-ПЛАТЕЖЕЙ'
      ? value
      : escapeHtml(value);
    result = result.split(key).join(safeValue);
  }
  return result;
}

const SAMPLE_DATA: Record<string, string> = {
  '#ЗАКАЗ-НОМЕР': '2024',
  '#ДАТА-ЗАКАЗ-СОЗДАН': new Date().toLocaleDateString('ru-RU'),
  '#ДАТА-ВЫДАЧИ': '25.12.2024',
  '#СРОК': '28.12.2024',
  '#ТИП-ЗАКАЗА': 'Платный',
  '#ГАРАНТИЯ': 'Нет',
  '#ПРИОРИТЕТ': 'Обычный',
  '#ДАТА-СЕГОДНЯ': new Date().toLocaleDateString('ru-RU'),
  '#КЛИЕНТ-ИМЯ': 'Иванов Иван',
  '#КЛИЕНТ-ТЕЛЕФОН': '+7 (777) 123-45-67',
  '#КЛИЕНТ-EMAIL': 'ivanov@example.com',
  '#КЛИЕНТ-АДРЕС': 'г. Алматы, ул. Абая 10',
  '#УСТРОЙСТВО-БРЕНД': 'Apple',
  '#УСТРОЙСТВО-МОДЕЛЬ': 'iPhone 15 Pro',
  '#УСТРОЙСТВО-IMEI': '356789012345678',
  '#УСТРОЙСТВО-SN': 'F2LQJ4N8PX',
  '#УСТРОЙСТВО-ЦВЕТ': 'Natural Titanium',
  '#НЕИСПРАВНОСТЬ': 'Не включается экран после падения',
  '#ДИАГНОЗ': 'Замена дисплейного модуля',
  '#СТАТУС': 'В ремонте',
  '#МАСТЕР': 'Алексей Петров',
  '#ЛОКАЦИЯ': 'Сервисный центр №1',
  '#ГРУППА': 'Мобильный телефон',
  '#СТОИМОСТЬ': '45000',
  '#СКИДКА': '5000',
  '#ИТОГО': '40000',
  '#ПРЕДОПЛАТА': '10000',
  '#ОПЛАЧЕНО': '10000',
  '#ОСТАТОК': '30000',
  '#К-ОПЛАТЕ': '30000',
  '#ТАБЛИЦА-ЗАПЧАСТЕЙ': '<table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th></tr></thead><tbody><tr><td>Дисплей iPhone 15 Pro</td><td>1</td><td>35000 ₸</td></tr><tr><td>Клей B7000</td><td>1</td><td>2000 ₸</td></tr></tbody></table>',
  '#ТАБЛИЦА-УСЛУГ': '<table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th><th>Сумма</th></tr></thead><tbody><tr><td>Диагностика</td><td>1</td><td>5000 ₸</td><td>5000 ₸</td></tr></tbody></table>',
  '#ТАБЛИЦА-ПЛАТЕЖЕЙ': '<table><thead><tr><th>Сумма</th><th>Способ</th><th>Дата</th></tr></thead><tbody><tr><td>10000 ₸</td><td>Наличные</td><td>' + new Date().toLocaleDateString('ru-RU') + '</td></tr></tbody></table>',
  '#ПОДПИСЬ': 'Документ создан автоматически в QAZRem CRM',
};

// GET /print-templates/variables
printTemplatesRouter.get('/variables', async (_req, res) => {
  res.json(AVAILABLE_VARIABLES);
});

// GET /print-templates/sample-preview?content=... — живой предпросмотр из редактора
printTemplatesRouter.get('/sample-preview', async (req, res, next) => {
  try {
    const content = req.query.content as string | undefined;
    if (!content) { res.json({ html: '<p style="text-align:center;color:#999">Введите содержимое шаблона</p>' }); return; }
    res.json({ html: substitute(content, SAMPLE_DATA) });
  } catch (error) {
    next(error);
  }
});

// GET /print-templates/preview/:orderId?templateId=&lang= — превью с реальным заказом
printTemplatesRouter.get('/preview/:orderId', async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const templateId = req.query.templateId as string | undefined;
    const lang = (req.query.lang as string) || 'ru';

    const orderResult = await pool.query(
      `SELECT o.id, o.issue_description, o.diagnosis, o.cost, o.discount,
        o.prepaid, o.created_at, o.completed_at, o.deadline, o.priority, o.order_type,
        os.name AS status_name,
        d.brand, d.model, d.imei, d.serial_number, d.color,
        c.name AS client_name, c.phone AS client_phone, c.email AS client_email, c.address AS client_address,
        u.name AS master_name, og.name AS group_name, l.name AS location_name
      FROM orders o
      JOIN order_statuses os ON os.id = o.status_id
      JOIN devices d ON d.id = o.device_id
      JOIN clients c ON c.id = d.client_id
      LEFT JOIN users u ON u.id = o.master_id
      LEFT JOIN order_groups og ON og.id = o.group_id
      LEFT JOIN locations l ON l.id = o.location_id
      WHERE o.id = $1`,
      [orderId]
    );
    if (orderResult.rows.length === 0) throw new NotFoundError('Заказ');

    const partsResult = await pool.query(
      `SELECT op.quantity_used, op.selling_price_at_moment, p.name AS part_name
       FROM order_parts op JOIN parts p ON p.id = op.part_id WHERE op.order_id = $1`,
      [orderId]
    );
    const paymentsResult = await pool.query(
      `SELECT p.amount, pm.name AS method_name, p.created_at
       FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id
       WHERE p.order_id = $1 AND p.refunded_at IS NULL ORDER BY p.created_at`,
      [orderId]
    );

    const servicesResult = await pool.query(
      `SELECT osrv.quantity, osrv.price_at_moment, s.name AS service_name
       FROM order_services osrv JOIN services s ON s.id = osrv.service_id
       WHERE osrv.order_id = $1 ORDER BY osrv.id`,
      [orderId]
    );

    const order = orderResult.rows[0];
    const finalCost = Math.max(0, Number(order.cost) - Number(order.discount));
    const toPay = Math.max(0, finalCost - Number(order.prepaid));

    let partsTable = '';
    if (partsResult.rows.length > 0) {
      partsTable = '<table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th></tr></thead><tbody>';
      for (const p of partsResult.rows) partsTable += `<tr><td>${escapeHtml(p.part_name)}</td><td>${p.quantity_used}</td><td>${Math.round(Number(p.selling_price_at_moment))} ₸</td></tr>`;
      partsTable += '</tbody></table>';
    } else partsTable = '<p style="color:#999">—</p>';

    let paymentsTable = '';
    if (paymentsResult.rows.length > 0) {
      paymentsTable = '<table><thead><tr><th>Сумма</th><th>Способ</th><th>Дата</th></tr></thead><tbody>';
      for (const p of paymentsResult.rows) paymentsTable += `<tr><td>${Math.round(Number(p.amount))} ₸</td><td>${escapeHtml(p.method_name)}</td><td>${new Date(p.created_at).toLocaleDateString('ru-RU')}</td></tr>`;
      paymentsTable += '</tbody></table>';
    } else paymentsTable = '<p style="color:#999">—</p>';

    let servicesTable = '';
    if (servicesResult.rows.length > 0) {
      servicesTable = '<table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>';
      for (const s of servicesResult.rows) {
        const price = Math.round(Number(s.price_at_moment));
        servicesTable += `<tr><td>${escapeHtml(s.service_name)}</td><td>${s.quantity}</td><td>${price} ₸</td><td>${price * Number(s.quantity)} ₸</td></tr>`;
      }
      servicesTable += '</tbody></table>';
    } else servicesTable = '<p style="color:#999">—</p>';

    let templateContent: string;
    if (templateId) {
      const tpl = await pool.query('SELECT content FROM print_templates WHERE id = $1', [templateId]);
      if (tpl.rows.length === 0) throw new NotFoundError('Шаблон');
      templateContent = tpl.rows[0].content;
    } else {
      const tpl = await pool.query(
        'SELECT content FROM print_templates WHERE is_default = TRUE AND lang = $1 LIMIT 1',
        [lang]
      );
      templateContent = tpl.rows.length > 0 ? tpl.rows[0].content : '<p>Шаблон не найден</p>';
    }

    const data: Record<string, string> = {
      '#ЗАКАЗ-НОМЕР': String(order.id),
      '#ДАТА-ЗАКАЗ-СОЗДАН': new Date(order.created_at).toLocaleDateString('ru-RU'),
      '#ДАТА-ВЫДАЧИ': order.completed_at ? new Date(order.completed_at).toLocaleDateString('ru-RU') : '—',
      '#СРОК': order.deadline ? new Date(order.deadline).toLocaleDateString('ru-RU') : '—',
      '#ТИП-ЗАКАЗА': order.order_type === 'warranty' ? 'По гарантии' : 'Платный',
      '#ГАРАНТИЯ': order.order_type === 'warranty' ? 'Да' : 'Нет',
      '#ПРИОРИТЕТ': PRIORITY_LABELS[order.priority as keyof typeof PRIORITY_LABELS] || order.priority || '—',
      '#ДАТА-СЕГОДНЯ': new Date().toLocaleDateString('ru-RU'),
      '#КЛИЕНТ-ИМЯ': order.client_name || '—',
      '#КЛИЕНТ-ТЕЛЕФОН': order.client_phone || '—',
      '#КЛИЕНТ-EMAIL': order.client_email || '—',
      '#КЛИЕНТ-АДРЕС': order.client_address || '—',
      '#УСТРОЙСТВО-БРЕНД': order.brand || '—',
      '#УСТРОЙСТВО-МОДЕЛЬ': order.model || '—',
      '#УСТРОЙСТВО-IMEI': order.imei || '—',
      '#УСТРОЙСТВО-SN': order.serial_number || '—',
      '#УСТРОЙСТВО-ЦВЕТ': order.color || '—',
      '#НЕИСПРАВНОСТЬ': order.issue_description || '—',
      '#ДИАГНОЗ': order.diagnosis || '—',
      '#СТАТУС': order.status_name || '—',
      '#МАСТЕР': order.master_name || '—',
      '#ЛОКАЦИЯ': order.location_name || '—',
      '#ГРУППА': order.group_name || '—',
      '#СТОИМОСТЬ': String(Math.round(Number(order.cost))),
      '#СКИДКА': String(Math.round(Number(order.discount))),
      '#ИТОГО': String(finalCost),
      '#ПРЕДОПЛАТА': String(Math.round(Number(order.prepaid))),
      '#ОПЛАЧЕНО': String(paymentsResult.rows.reduce((sum, p) => sum + Math.round(Number(p.amount)), 0)),
      '#ОСТАТОК': String(Math.max(0, finalCost - paymentsResult.rows.reduce((sum, p) => sum + Math.round(Number(p.amount)), 0))),
      '#К-ОПЛАТЕ': String(toPay),
      '#ТАБЛИЦА-ЗАПЧАСТЕЙ': partsTable,
      '#ТАБЛИЦА-УСЛУГ': servicesTable,
      '#ТАБЛИЦА-ПЛАТЕЖЕЙ': paymentsTable,
      '#ПОДПИСЬ': 'Документ создан автоматически в QAZRem CRM',
    };

    res.json({ html: substitute(templateContent, data) });
  } catch (error) {
    next(error);
  }
});

// GET /print-templates — список шаблонов для печати (все авторизованные роли), ?lang=
// Редактирование ниже остаётся только для admin.
printTemplatesRouter.get('/', async (req, res, next) => {
  try {
    const lang = req.query.lang as string | undefined;
    let sql = 'SELECT id, name, is_default, lang, created_at, updated_at FROM print_templates';
    const params: unknown[] = [];
    if (lang) { sql += ' WHERE lang = $1'; params.push(lang); }
    sql += ' ORDER BY lang, is_default DESC, name';
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// GET /print-templates/:id — один шаблон (admin)
printTemplatesRouter.get('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM print_templates WHERE id = $1', [id]);
    if (result.rows.length === 0) throw new NotFoundError('Шаблон');
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// POST /print-templates — создать (admin)
printTemplatesRouter.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const input = templateSchema.parse(req.body);
    if (input.is_default) {
      await pool.query('UPDATE print_templates SET is_default = FALSE WHERE lang = $1', [input.lang ?? 'ru']);
    }
    const result = await pool.query(
      `INSERT INTO print_templates (name, content, is_default, lang)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [input.name, input.content, input.is_default ?? false, input.lang ?? 'ru']
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// PUT /print-templates/:id — обновить (admin)
printTemplatesRouter.put('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const input = templateSchema.parse(req.body);
    const existing = await pool.query('SELECT id FROM print_templates WHERE id = $1', [id]);
    if (existing.rows.length === 0) throw new NotFoundError('Шаблон');
    if (input.is_default) {
      await pool.query('UPDATE print_templates SET is_default = FALSE WHERE lang = $1 AND id != $2', [input.lang ?? 'ru', id]);
    }
    const result = await pool.query(
      `UPDATE print_templates SET name = $1, content = $2, is_default = $3, lang = $4, updated_at = NOW()
       WHERE id = $5 RETURNING *`,
      [input.name, input.content, input.is_default ?? false, input.lang ?? 'ru', id]
    );
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

// DELETE /print-templates/:id — удалить (admin)
printTemplatesRouter.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM print_templates WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) throw new NotFoundError('Шаблон');
    res.json({ message: 'Удалено' });
  } catch (error) {
    next(error);
  }
});
