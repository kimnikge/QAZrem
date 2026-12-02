import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Printer, ArrowLeft } from 'lucide-react';
import { DOC_TYPE_LABELS, getStockDocument, type StockDocument, type StockDocumentType } from '../../api/stockDocuments';

type Lang = 'ru' | 'kz';

const T = {
  ru: {
    title: 'Документ склада',
    number: 'Номер',
    date: 'Дата',
    warehouse: 'Склад',
    supplier: 'Поставщик',
    author: 'Сотрудник',
    status: 'Статус',
    product: 'Товар',
    batch: 'Партия',
    qty: 'Кол-во',
    price: 'Цена',
    sum: 'Сумма',
    total: 'Итого',
    signature: 'Подпись',
    accepted: 'Принял',
    handed: 'Сдал',
    draft: 'Черновик',
    posted: 'Проведён',
    cancelled: 'Отменён',
    print: 'Печать',
    back: 'Назад',
    receipt: 'Акт оприходования',
    writeoff: 'Акт списания',
    transfer: 'Накладная перемещения',
    supplier_return: 'Возврат поставщику',
  },
  kz: {
    title: 'Қойма құжаты',
    number: 'Нөмірі',
    date: 'Күні',
    warehouse: 'Қойма',
    supplier: 'Жеткізуші',
    author: 'Қызметкер',
    status: 'Мәртебесі',
    product: 'Тауар',
    batch: 'Партия',
    qty: 'Саны',
    price: 'Бағасы',
    sum: 'Сомасы',
    total: 'Барлығы',
    signature: 'Қолы',
    accepted: 'Қабылдады',
    handed: 'Тапсырды',
    draft: 'Жоба',
    posted: 'Өткізілді',
    cancelled: 'Жойылды',
    print: 'Басып шығару',
    back: 'Артқа',
    receipt: 'Кіріске алу актісі',
    writeoff: 'Есептен шығару актісі',
    transfer: 'Ауыстыру жүкқұжаты',
    supplier_return: 'Жеткізушіге қайтару',
  },
} as const;

const TYPE_TITLE: Record<StockDocumentType, keyof typeof T['ru']> = {
  receipt: 'receipt',
  writeoff: 'writeoff',
  transfer: 'transfer',
  supplier_return: 'supplier_return',
};

export function StockDocumentPrintPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<StockDocument | null>(null);
  const [lang, setLang] = useState<Lang>('ru');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    getStockDocument(Number(id)).then(setDoc).catch(console.error).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="loading">Загрузка...</div>;
  if (!doc) return <div className="error-message">Документ не найден</div>;

  const t = T[lang];
  const total = (doc.items || []).reduce(
    (sum, item) => sum + Number(item.quantity) * Number(item.purchase_price || item.selling_price || 0),
    0,
  );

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

      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <h2 style={{ marginBottom: 4 }}>{t[TYPE_TITLE[doc.doc_type]]}</h2>
        <div style={{ fontSize: 13, color: '#555', marginBottom: 16 }}>{t.title}</div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 16 }}>
          <tbody>
            <tr><td style={cellLabel}>{t.number}</td><td style={cellValue}>{doc.number}</td><td style={cellLabel}>{t.date}</td><td style={cellValue}>{new Date(doc.created_at).toLocaleString('ru-RU')}</td></tr>
            <tr><td style={cellLabel}>{t.warehouse}</td><td style={cellValue} colSpan={3}>{doc.doc_type === 'transfer' ? `${doc.from_location_name || '—'} → ${doc.to_location_name || '—'}` : (doc.to_location_name || doc.from_location_name || '—')}</td></tr>
            <tr><td style={cellLabel}>{t.supplier}</td><td style={cellValue}>{doc.supplier_name || '—'}</td><td style={cellLabel}>{t.author}</td><td style={cellValue}>{doc.created_by_name}</td></tr>
          </tbody>
        </table>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr>
              <th style={th}>№</th>
              <th style={th}>{t.product}</th>
              <th style={th}>{t.batch}</th>
              <th style={th}>{t.qty}</th>
              <th style={th}>{t.price}</th>
              <th style={th}>{t.sum}</th>
            </tr>
          </thead>
          <tbody>
            {(doc.items || []).map((item, index) => {
              const price = Number(item.purchase_price || item.selling_price || 0);
              return (
                <tr key={item.id}>
                  <td style={td}>{index + 1}</td>
                  <td style={td}>{item.part_name} ({item.sku})</td>
                  <td style={td}>{item.batch_number || '—'}</td>
                  <td style={td}>{item.quantity}</td>
                  <td style={td}>{Math.round(price)}</td>
                  <td style={td}>{Math.round(price * item.quantity)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td style={{ ...td, fontWeight: 700 }} colSpan={5}>{t.total}</td>
              <td style={{ ...td, fontWeight: 700 }}>{Math.round(total)}</td>
            </tr>
          </tfoot>
        </table>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 48, fontSize: 13 }}>
          <div>{t.handed}: ____________________</div>
          <div>{t.accepted}: ____________________</div>
        </div>
      </div>
    </div>
  );
}

const cellLabel: React.CSSProperties = { padding: '6px 8px', border: '1px solid #ddd', background: '#f7f7f7', width: 110, fontWeight: 600 };
const cellValue: React.CSSProperties = { padding: '6px 8px', border: '1px solid #ddd' };
const th: React.CSSProperties = { padding: '7px 8px', border: '1px solid #333', background: '#eee', textAlign: 'left' };
const td: React.CSSProperties = { padding: '6px 8px', border: '1px solid #999' };
