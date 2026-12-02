import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Printer, ExternalLink } from 'lucide-react';
import {
  DOC_TYPE_LABELS,
  cancelStockDocument,
  getStockDocuments,
  postStockDocument,
  receiveStockDocument,
  type StockDocument,
  type StockDocumentType,
} from '../../api/stockDocuments';
import { usePermission } from '../../hooks/usePermission';
import { StockDocumentModal } from './StockDocumentModal';

const PERMISSION: Record<StockDocumentType, string> = {
  receipt: 'parts.receive',
  writeoff: 'parts.writeoff',
  transfer: 'parts.transfer',
  supplier_return: 'parts.supplier_return',
};

function statusBadge(status: string) {
  const map: Record<string, { label: string; color: string }> = {
    draft: { label: 'Черновик', color: '#6b7280' },
    in_transit: { label: 'В пути', color: '#f59e0b' },
    posted: { label: 'Проведён', color: '#10b981' },
    cancelled: { label: 'Отменён', color: '#ef4444' },
  };
  const s = map[status] || { label: status, color: '#6b7280' };
  return <span style={{ background: s.color, color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 11, fontWeight: 600 }}>{s.label}</span>;
}

export function StockDocumentsPage({ type }: { type: StockDocumentType }) {
  const navigate = useNavigate();
  const canCreate = usePermission(PERMISSION[type]);
  const [documents, setDocuments] = useState<StockDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      setDocuments(await getStockDocuments({ type }));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [type]);

  async function handlePost(id: number) {
    if (!confirm('Провести документ? Остатки будут изменены.')) return;
    setBusyId(id);
    try { await postStockDocument(id); await load(); }
    catch (e: any) { alert(e?.message || 'Ошибка проведения'); }
    finally { setBusyId(null); }
  }

  async function handleReceive(id: number) {
    if (!confirm('Принять перемещение на склад-получатель?')) return;
    setBusyId(id);
    try { await receiveStockDocument(id); await load(); }
    catch (e: any) { alert(e?.message || 'Ошибка приёмки'); }
    finally { setBusyId(null); }
  }

  async function handleCancel(id: number) {
    if (!confirm('Отменить документ? Для проведённого будут созданы обратные движения.')) return;
    setBusyId(id);
    try { await cancelStockDocument(id); await load(); }
    catch (e: any) { alert(e?.message || 'Ошибка отмены'); }
    finally { setBusyId(null); }
  }

  return (
    <div>
      <div className="page-header">
        <div className="page-title">
          <h2>{DOC_TYPE_LABELS[type]}</h2>
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{documents.length} документов</span>
        </div>
        {canCreate && (
          <button className="btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> Новый документ
          </button>
        )}
      </div>

      {loading ? <div className="loading">Загрузка...</div> : documents.length === 0 ? (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: '#9aa0a6' }}>
          Документов пока нет
        </div>
      ) : (
        <div className="ro-table-wrap">
          <table className="ro-table">
            <thead>
              <tr>
                <th>Номер</th>
                <th>Дата</th>
                <th>Статус</th>
                <th>Склад</th>
                <th>Поставщик</th>
                <th>Позиций</th>
                <th>Кол-во</th>
                <th>Автор</th>
                <th style={{ width: 150 }}></th>
              </tr>
            </thead>
            <tbody>
              {documents.map((doc) => (
                <tr key={doc.id}>
                  <td><strong>{doc.number}</strong></td>
                  <td>{new Date(doc.created_at).toLocaleString('ru-RU')}</td>
                  <td>{statusBadge(doc.status)}</td>
                  <td>
                    {doc.doc_type === 'transfer'
                      ? `${doc.from_location_name || '—'} → ${doc.to_location_name || '—'}`
                      : (doc.to_location_name || doc.from_location_name || '—')}
                  </td>
                  <td>{doc.supplier_name || '—'}</td>
                  <td>{doc.items_count ?? 0}</td>
                  <td>{doc.total_quantity ?? 0}</td>
                  <td>{doc.created_by_name}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button className="btn-icon" title="Открыть" onClick={() => navigate(`/warehouse/documents/${doc.id}`)}><ExternalLink size={15} /></button>
                      <button className="btn-icon" title="Печать" onClick={() => navigate(`/warehouse/documents/${doc.id}/print`)}><Printer size={15} /></button>
                      {doc.status === 'draft' && (
                        <button className="btn-icon" title="Провести" disabled={busyId === doc.id} onClick={() => handlePost(doc.id)} style={{ color: '#10b981' }}>✓</button>
                      )}
                      {doc.status === 'in_transit' && (
                        <button className="btn-icon" title="Принять" disabled={busyId === doc.id} onClick={() => handleReceive(doc.id)} style={{ color: '#10b981' }}>⇥</button>
                      )}
                      {doc.status !== 'cancelled' && !doc.order_id && (
                        <button className="btn-icon" title="Отменить" disabled={busyId === doc.id} onClick={() => handleCancel(doc.id)} style={{ color: '#ef4444' }}>×</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <StockDocumentModal
          type={type}
          onClose={() => setShowCreate(false)}
          onCreated={() => { void load(); }}
        />
      )}
    </div>
  );
}
