import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, Tag } from 'lucide-react';
import { getParts, type Part } from '../../api/parts';
import { Barcode } from '../../components/Barcode';

export function WarehouseLabelsPage() {
  const navigate = useNavigate();
  const [parts, setParts] = useState<Part[]>([]);
  const [partId, setPartId] = useState<number>(0);
  const [copies, setCopies] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getParts().then((rows) => {
      setParts(rows);
      setPartId((current) => current || rows[0]?.id || 0);
    }).catch(console.error).finally(() => setLoading(false));
  }, []);

  const part = parts.find((p) => p.id === partId);
  if (loading) return <div className="loading">Загрузка...</div>;

  return (
    <div>
      <div className="page-header">
        <div className="page-title">
          <Tag size={22} />
          <h2>Этикетки и штрихкоды</h2>
        </div>
        {part && (
          <button
            className="btn-primary"
            onClick={() => navigate(`/warehouse/labels/print/${part.id}?copies=${Math.max(1, Math.min(50, copies))}`)}
          >
            <Printer size={15} /> Печать
          </button>
        )}
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 16, display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Товар
          <select value={partId || ''} onChange={(e) => setPartId(Number(e.target.value))}
            style={{ display: 'block', minWidth: 260, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, marginTop: 4, background: 'var(--card-bg)' }}>
            {parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Количество этикеток
          <input type="number" min={1} max={50} value={copies}
            onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
            style={{ display: 'block', width: 120, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, marginTop: 4 }} />
        </label>
      </div>

      {part ? (
        <div className="card" style={{ padding: 20, display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ border: '1px dashed var(--border)', borderRadius: 8, padding: 16, minWidth: 260, textAlign: 'center' }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{part.name}</div>
            <div style={{ fontSize: 11, color: '#666', marginBottom: 6 }}>{part.sku}</div>
            <Barcode value={part.sku || `PART-${part.id}`} height={48} width={1.4} />
            <div style={{ fontSize: 13, marginTop: 6 }}>{Math.round(Number(part.selling_price))} ₸</div>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 380 }}>
            <p>Печать {copies} этикеток формата 58×40 мм. Штрихкод Code128 по артикулу товара.</p>
            <p>Принтер этикеток можно настроить в системном диалоге печати: масштаб 100%, поля минимальные.</p>
          </div>
        </div>
      ) : (
        <div className="glass-empty">Нет товаров</div>
      )}
    </div>
  );
}
