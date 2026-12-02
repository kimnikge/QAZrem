import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { getPart, type Part } from '../../api/parts';
import { Barcode } from '../../components/Barcode';

export function WarehouseLabelPrintPage() {
  const { partId } = useParams<{ partId: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [part, setPart] = useState<Part | null>(null);
  const [loading, setLoading] = useState(true);
  const copies = Math.max(1, Math.min(50, Number(params.get('copies') || 1)));

  useEffect(() => {
    if (!partId) return;
    getPart(Number(partId)).then(setPart).catch(console.error).finally(() => setLoading(false));
  }, [partId]);

  if (loading) return <div className="loading">Загрузка...</div>;
  if (!part) return <div className="error-message">Товар не найден</div>;

  return (
    <div style={{ background: '#fff', color: '#111', minHeight: '100vh', padding: 16 }}>
      <style>{`@media print { .no-print { display: none !important; } @page { margin: 4mm; } }`}</style>
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <button className="btn-secondary" onClick={() => navigate(-1)}><ArrowLeft size={15} /> Назад</button>
        <button className="btn-primary" onClick={() => window.print()}><Printer size={15} /> Печать</button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {Array.from({ length: copies }).map((_, index) => (
          <div
            key={index}
            style={{
              width: '58mm', minHeight: '40mm', padding: '3mm', boxSizing: 'border-box',
              border: '1px dashed #bbb', display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2, marginBottom: 2 }}>{part.name}</div>
            <div style={{ fontSize: 9, color: '#555', marginBottom: 2 }}>{part.sku}</div>
            <Barcode value={part.sku || `PART-${part.id}`} height={34} width={1.2} />
            <div style={{ fontSize: 11, fontWeight: 600, marginTop: 2 }}>{Math.round(Number(part.selling_price))} ₸</div>
          </div>
        ))}
      </div>
    </div>
  );
}
