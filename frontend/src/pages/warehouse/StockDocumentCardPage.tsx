import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import {
  DOC_TYPE_LABELS,
  cancelStockDocument,
  getStockDocument,
  postStockDocument,
  receiveStockDocument,
  type StockDocument,
} from '../../api/stockDocuments';
import { StockDocumentModal } from './StockDocumentModal';

function statusLabel(status: string) {
  return status === 'draft' ? 'Черновик'
    : status === 'in_transit' ? 'В пути'
    : status === 'posted' ? 'Проведён' : 'Отменён';
}

const EVENT_LABELS: Record<string, string> = {
  created: 'Создан',
  updated: 'Изменён',
  posted: 'Проведён',
  cancelled: 'Отменён',
};

export function StockDocumentCardPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<StockDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      setDoc(await getStockDocument(Number(id)));
    } catch (e: any) {
      setError(e?.message || 'Документ не найден');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [id]);

  async function handlePost() {
    if (!doc || !confirm('Провести документ?')) return;
    setBusy(true);
    try { setDoc(await postStockDocument(doc.id)); }
    catch (e: any) { alert(e?.message || 'Ошибка проведения'); }
    finally { setBusy(false); }
  }

  async function handleReceive() {
    if (!doc || !confirm('Принять перемещение на склад-получатель?')) return;
    setBusy(true);
    try { setDoc(await receiveStockDocument(doc.id)); }
    catch (e: any) { alert(e?.message || 'Ошибка приёмки'); }
    finally { setBusy(false); }
  }

  async function handleCancel() {
    if (!doc || !confirm('Отменить документ? Для проведённого будут созданы обратные движения.')) return;
    setBusy(true);
    try { setDoc(await cancelStockDocument(doc.id)); }
    catch (e: any) { alert(e?.message || 'Ошибка отмены'); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="loading">Загрузка...</div>;
  if (error) return <div className="error-message">{error}</div>;
  if (!doc) return <div className="error-message">Документ не найден</div>;

  return (
    <div>
      <div className="page-header">
        <div className="page-title">
          <button className="btn-icon" onClick={() => navigate('/warehouse/stock')} title="Назад"><ArrowLeft size={18} /></button>
          <h2>{DOC_TYPE_LABELS[doc.doc_type]} {doc.number}</h2>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={() => navigate(`/warehouse/documents/${doc.id}/print`)}><Printer size={15} /> Печать</button>
          {doc.status === 'draft' && <button className="btn-secondary" onClick={() => setShowEdit(true)}>Редактировать</button>}
          {doc.status === 'draft' && <button className="btn-primary" disabled={busy} onClick={handlePost}>Провести</button>}
          {doc.status === 'in_transit' && <button className="btn-primary" disabled={busy} onClick={handleReceive}>Принять на склад</button>}
          {doc.status !== 'cancelled' && !doc.order_id && <button className="btn-secondary" disabled={busy} onClick={handleCancel} style={{ color: '#ef4444' }}>Отменить</button>}
          {doc.order_id && <span style={{ fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center' }}>Отмена — возвратом из заказа</span>}
        </div>
      </div>

      <div className="detail-card">
        <div className="detail-row"><span>Статус</span><strong>{statusLabel(doc.status)}</strong></div>
        <div className="detail-row"><span>Дата</span><strong>{new Date(doc.created_at).toLocaleString('ru-RU')}</strong></div>
        <div className="detail-row"><span>Склад</span><strong>{doc.doc_type === 'transfer' ? `${doc.from_location_name || '—'} → ${doc.to_location_name || '—'}` : (doc.to_location_name || doc.from_location_name || '—')}</strong></div>
        <div className="detail-row"><span>Поставщик</span><strong>{doc.supplier_name || '—'}</strong></div>
        <div className="detail-row"><span>Автор</span><strong>{doc.created_by_name}</strong></div>
        {doc.reason && <div className="detail-row"><span>Причина</span><strong>{doc.reason}</strong></div>}
        {doc.comment && <div className="detail-row"><span>Комментарий</span><strong>{doc.comment}</strong></div>}
      </div>

      <div className="detail-card">
        <h3>Позиции</h3>
        <table className="table">
          <thead><tr><th>Товар</th><th>Партия</th><th>Кол-во</th><th>Закуп</th><th>Продажа</th></tr></thead>
          <tbody>
            {(doc.items || []).map((item) => (
              <tr key={item.id}>
                <td>{item.part_name} <span style={{ color: '#9aa0a6', fontSize: 12 }}>({item.sku})</span></td>
                <td>{item.batch_number || '—'}</td>
                <td>{item.quantity}</td>
                <td>{item.purchase_price ? `${Math.round(Number(item.purchase_price))} ₸` : '—'}</td>
                <td>{item.selling_price ? `${Math.round(Number(item.selling_price))} ₸` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showEdit && (
        <StockDocumentModal
          type={doc.doc_type}
          initial={doc}
          onClose={() => setShowEdit(false)}
          onCreated={() => { void load(); }}
        />
      )}

      <div className="detail-card">
        <h3>Лента событий</h3>
        {(doc.events || []).map((event) => (
          <div key={event.id} className="history-item">
            <div className="history-status"><strong>{EVENT_LABELS[event.event_type] || event.event_type}</strong></div>
            <div className="history-meta">{event.user_name || 'Система'} · {new Date(event.created_at).toLocaleString('ru-RU')}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
