import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { getInventorySheet, type InventorySheet, type InventoryItem, type InventorySummary } from '../../api/warehouse';

type Lang = 'ru' | 'kz';

const LABELS = {
  ru: {
    title: 'Инвентаризационная ведомость',
    number: 'Номер',
    date: 'Дата',
    warehouse: 'Склад',
    author: 'Сотрудник',
    product: 'Товар',
    expected: 'Учёт',
    actual: 'Факт',
    diff: 'Отклонение',
    resolution: 'Сведение',
    total: 'Итого',
    signature: 'Подпись',
    handed: 'Сдал',
    accepted: 'Принял',
    back: 'Назад',
    print: 'Печать',
    items: 'Позиций',
    discrepancies: 'Расхождений',
    net: 'Нетто',
    writeoff: 'Списание',
    receipt: 'Оприходование',
    transfer: 'Перемещение',
    category_change: 'Смена категории',
    unknown: 'Неизвестно',
  },
  kz: {
    title: 'Түгендеу ведомосі',
    number: 'Нөмірі',
    date: 'Күні',
    warehouse: 'Қойма',
    author: 'Қызметкер',
    product: 'Тауар',
    expected: 'Есеп',
    actual: 'Нақты',
    diff: 'Айырма',
    resolution: 'Реттеу',
    total: 'Барлығы',
    signature: 'Қолы',
    handed: 'Тапсырды',
    accepted: 'Қабылдады',
    back: 'Артқа',
    print: 'Басып шығару',
    items: 'Позициялар',
    discrepancies: 'Айырмашылықтар',
    net: 'Таза',
    writeoff: 'Есептен шығару',
    receipt: 'Кіріске алу',
    transfer: 'Ауыстыру',
    category_change: 'Санатты өзгерту',
    unknown: 'Белгісіз',
  },
} as const;

export function WarehouseInventoryPrintPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<(InventorySheet & { items: InventoryItem[]; summary: InventorySummary }) | null>(null);
  const [lang, setLang] = useState<Lang>('ru');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    getInventorySheet(Number(id)).then(setSheet).catch(console.error).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="loading">Загрузка...</div>;
  if (!sheet) return <div className="error-message">Ведомость не найдена</div>;

  const t = LABELS[lang];

  return (
    <div style={{ background: '#fff', color: '#111', minHeight: '100vh', padding: 24 }}>
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <button className="btn-secondary" onClick={() => navigate(-1)}><ArrowLeft size={15} /> {t.back}</button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className={`btn-secondary${lang === 'ru' ? ' active' : ''}`} onClick={() => setLang('ru')}>Русский</button>
          <button className={`btn-secondary${lang === 'kz' ? ' active' : ''}`} onClick={() => setLang('kz')}>Қазақша</button>
          <button className="btn-primary" onClick={() => window.print()}><Printer size={15} /> {t.print}</button>
        </div>
      </div>

      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <h2 style={{ marginBottom: 4 }}>{t.title}</h2>
        <div style={{ fontSize: 13, color: '#555', marginBottom: 16 }}>#{sheet.id}</div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 14 }}>
          <tbody>
            <tr><td style={cellLabel}>{t.number}</td><td style={cellValue}>#{sheet.id}</td><td style={cellLabel}>{t.date}</td><td style={cellValue}>{new Date(sheet.created_at).toLocaleString('ru-RU')}</td></tr>
            <tr><td style={cellLabel}>{t.warehouse}</td><td style={cellValue}>{sheet.location_name || '—'}</td><td style={cellLabel}>{t.author}</td><td style={cellValue}>{sheet.created_by_name}</td></tr>
            <tr><td style={cellLabel}>{t.items}</td><td style={cellValue}>{sheet.summary?.items_count ?? sheet.items.length}</td><td style={cellLabel}>{t.discrepancies}</td><td style={cellValue}>{sheet.summary?.discrepancies ?? '—'}</td></tr>
          </tbody>
        </table>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr>
              <th style={th}>№</th>
              <th style={th}>{t.product}</th>
              <th style={th}>{t.expected}</th>
              <th style={th}>{t.actual}</th>
              <th style={th}>{t.diff}</th>
              <th style={th}>{t.resolution}</th>
            </tr>
          </thead>
          <tbody>
            {sheet.items.map((item, index) => {
              const diff = (item.actual_quantity ?? item.expected_quantity) - item.expected_quantity;
              const res = item.resolution_type ? (t[item.resolution_type as keyof typeof t] || item.resolution_type) : '—';
              return (
                <tr key={item.id}>
                  <td style={td}>{index + 1}</td>
                  <td style={td}>{item.part_name} ({item.sku})</td>
                  <td style={td}>{item.expected_quantity}</td>
                  <td style={td}>{item.actual_quantity ?? '—'}</td>
                  <td style={td}>{diff > 0 ? '+' : ''}{diff}</td>
                  <td style={td}>{res}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600 }}>
          {t.net}: {sheet.summary?.net_discrepancy ?? 0}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 48, fontSize: 13 }}>
          <div>{t.handed}: ____________________</div>
          <div>{t.accepted}: ____________________</div>
        </div>
      </div>
    </div>
  );
}

const cellLabel: React.CSSProperties = { padding: '6px 8px', border: '1px solid #ddd', background: '#f7f7f7', width: 120, fontWeight: 600 };
const cellValue: React.CSSProperties = { padding: '6px 8px', border: '1px solid #ddd' };
const th: React.CSSProperties = { padding: '7px 8px', border: '1px solid #333', background: '#eee', textAlign: 'left' };
const td: React.CSSProperties = { padding: '6px 8px', border: '1px solid #999' };
