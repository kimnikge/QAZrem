import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  createStockDocument,
  updateStockDocument,
  getPartBatches,
  DOC_TYPE_LABELS,
  type CreateStockDocumentInput,
  type PartBatchStock,
  type StockDocument,
  type StockDocumentType,
} from '../../api/stockDocuments';
import { getParts, type Part } from '../../api/parts';
import { getSuppliers, type Supplier } from '../../api/suppliers';
import { getLocations, type Location } from '../../api/locations';

type Row = {
  part_id: string;
  quantity: number;
  purchase_price: string;
  batch_number: string;
  batch_id: string;
  expiry_date: string;
};

interface Props {
  type: StockDocumentType;
  initial?: StockDocument;
  onClose: () => void;
  onCreated: () => void;
}

export function StockDocumentModal({ type, initial, onClose, onCreated }: Props) {
  const [locations, setLocations] = useState<Location[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [batches, setBatches] = useState<Record<string, PartBatchStock[]>>({});

  const [fromLocationId, setFromLocationId] = useState<number>(initial?.from_location_id ?? 0);
  const [toLocationId, setToLocationId] = useState<number>(initial?.to_location_id ?? 0);
  const [supplierId, setSupplierId] = useState<number>(initial?.supplier_id ?? 0);
  const [reason, setReason] = useState(initial?.reason ?? '');
  const [comment, setComment] = useState(initial?.comment ?? '');
  const [isMultiStep, setIsMultiStep] = useState<boolean>(initial?.is_multi_step ?? false);
  const [rows, setRows] = useState<Row[]>(
    initial?.items && initial.items.length > 0
      ? initial.items.map((item) => ({
          part_id: String(item.part_id),
          quantity: item.quantity,
          purchase_price: item.purchase_price ? String(Math.round(Number(item.purchase_price))) : '',
          batch_number: item.batch_number ?? '',
          batch_id: item.batch_id ? String(item.batch_id) : '',
          expiry_date: item.expiry_date ?? '',
        }))
      : [{ part_id: '', quantity: 1, purchase_price: '', batch_number: '', batch_id: '', expiry_date: '' }],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getLocations().then((list) => {
      const stock = list.filter((l) => l.is_stock_location !== false);
      setLocations(stock);
      if (stock.length > 0) {
        setFromLocationId((current) => current || stock[0].id);
        setToLocationId((current) => current || stock[0].id);
      }
    }).catch(() => {});
    getSuppliers().then(setSuppliers).catch(() => {});
    getParts().then(setParts).catch(() => {});
  }, []);

  const needsFrom = type !== 'receipt';
  const needsTo = type === 'receipt' || type === 'transfer';
  const needsSupplier = type === 'receipt' || type === 'supplier_return';
  const needsBatches = type === 'supplier_return';

  const selectedParts = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);

  async function loadBatches(partId: number) {
    if (!partId || !needsBatches) return;
    try {
      const list = await getPartBatches(partId, fromLocationId || undefined);
      setBatches((prev) => ({ ...prev, [partId]: list }));
    } catch {
      setBatches((prev) => ({ ...prev, [partId]: [] }));
    }
  }

  useEffect(() => {
    if (!initial?.items || !needsBatches) return;
    for (const item of initial.items) void loadBatches(item.part_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts.length, fromLocationId]);

  function updateRow(index: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function handlePartChange(index: number, value: string) {
    const part = selectedParts.get(Number(value));
    updateRow(index, {
      part_id: value,
      purchase_price: part ? String(Math.round(Number(part.purchase_price))) : '',
      batch_id: '',
    });
    if (value) void loadBatches(Number(value));
  }

  async function handleSave() {
    setError('');
    const items = rows
      .filter((row) => row.part_id && Number(row.quantity) > 0)
      .map((row) => ({
        part_id: Number(row.part_id),
        quantity: Math.round(Number(row.quantity)),
        purchase_price: row.purchase_price === '' ? null : Math.round(Number(row.purchase_price)),
        batch_number: type === 'receipt' ? (row.batch_number || null) : null,
        expiry_date: type === 'receipt' ? (row.expiry_date || null) : null,
        batch_id: type === 'supplier_return' && row.batch_id ? Number(row.batch_id) : null,
      }));

    if (items.length === 0) {
      setError('Добавьте хотя бы одну строку');
      return;
    }
    if (needsFrom && !fromLocationId) {
      setError('Выберите склад');
      return;
    }
    if (needsTo && !toLocationId) {
      setError('Выберите склад-получатель');
      return;
    }
    if (needsSupplier && !supplierId) {
      setError('Выберите поставщика');
      return;
    }
    if (type === 'supplier_return' && items.some((item) => !item.batch_id)) {
      setError('Для каждой строки выберите партию');
      return;
    }

    const input: CreateStockDocumentInput = {
      from_location_id: needsFrom ? fromLocationId : null,
      to_location_id: needsTo ? toLocationId : null,
      supplier_id: needsSupplier ? supplierId : null,
      is_multi_step: type === 'transfer' ? isMultiStep : false,
      reason: type === 'writeoff' ? (reason || null) : null,
      comment: comment || null,
      items,
    };

    setSaving(true);
    try {
      if (initial) {
        await updateStockDocument(initial.id, input);
      } else {
        await createStockDocument(type, input);
      }
      onCreated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200 }} onClick={onClose}>
      <div style={{ background: 'var(--card-bg)', borderRadius: 12, padding: 24, width: 'min(900px, 94vw)', maxHeight: '90vh', overflow: 'auto', boxShadow: '0 12px 40px rgba(0,0,0,0.25)' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>{initial ? 'Редактировать' : 'Новый документ'}: {DOC_TYPE_LABELS[type]}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 24, color: '#5f6368' }}><X size={18} /></button>
        </div>

        {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: 8, borderRadius: 6, marginBottom: 12, fontSize: 13 }}>{error}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 16 }}>
          {needsFrom && (
            <label style={{ fontSize: 12, color: '#5f6368' }}>Склад
              <select value={fromLocationId || ''} onChange={(e) => setFromLocationId(Number(e.target.value))} style={selectStyle}>
                <option value="">— выберите —</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}
          {needsTo && (
            <label style={{ fontSize: 12, color: '#5f6368' }}>Склад-получатель
              <select value={toLocationId || ''} onChange={(e) => setToLocationId(Number(e.target.value))} style={selectStyle}>
                <option value="">— выберите —</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}
          {needsSupplier && (
            <label style={{ fontSize: 12, color: '#5f6368' }}>Поставщик
              <select value={supplierId || ''} onChange={(e) => setSupplierId(Number(e.target.value))} style={selectStyle}>
                <option value="">— выберите —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          {type === 'writeoff' && (
            <label style={{ fontSize: 12, color: '#5f6368' }}>Причина
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Брак, утеря..." style={inputStyle} />
            </label>
          )}
          <label style={{ fontSize: 12, color: '#5f6368' }}>Комментарий
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий" style={inputStyle} />
          </label>
        </div>

        {type === 'transfer' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12 }}>
            <input type="checkbox" checked={isMultiStep} onChange={(e) => setIsMultiStep(e.target.checked)} />
            Многоэтапное перемещение: сначала в «В пути», затем приёмка на склад
          </label>
        )}

        <table className="table" style={{ marginBottom: 12 }}>
          <thead>
            <tr>
              <th>Товар</th>
              <th style={{ width: 90 }}>Кол-во</th>
              {type === 'receipt' && <th style={{ width: 120 }}>Закуп. цена</th>}
              {type === 'receipt' && <th style={{ width: 150 }}>№ партии</th>}
              {type === 'receipt' && <th style={{ width: 140 }}>Срок годности</th>}
              {type === 'supplier_return' && <th style={{ width: 220 }}>Партия</th>}
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const part = selectedParts.get(Number(row.part_id));
              const batchOptions = part ? (batches[part.id] || []) : [];
              return (
                <tr key={index}>
                  <td>
                    <select value={row.part_id} onChange={(e) => handlePartChange(index, e.target.value)} style={{ ...selectStyle, marginBottom: 0 }}>
                      <option value="">— выберите товар —</option>
                      {parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                    </select>
                  </td>
                  <td>
                    <input type="number" min={1} value={row.quantity} onChange={(e) => updateRow(index, { quantity: Math.max(1, Math.round(Number(e.target.value))) })} style={{ ...inputStyle, marginBottom: 0 }} />
                  </td>
                  {type === 'receipt' && (
                    <td><input type="number" value={row.purchase_price} onChange={(e) => updateRow(index, { purchase_price: e.target.value })} style={{ ...inputStyle, marginBottom: 0 }} /></td>
                  )}
                  {type === 'receipt' && (
                    <td><input value={row.batch_number} onChange={(e) => updateRow(index, { batch_number: e.target.value })} placeholder="авто" style={{ ...inputStyle, marginBottom: 0 }} /></td>
                  )}
                  {type === 'receipt' && (
                    <td><input type="date" value={row.expiry_date} onChange={(e) => updateRow(index, { expiry_date: e.target.value })} style={{ ...inputStyle, marginBottom: 0 }} /></td>
                  )}
                  {type === 'supplier_return' && (
                    <td>
                      <select value={row.batch_id} onChange={(e) => updateRow(index, { batch_id: e.target.value })} style={{ ...selectStyle, marginBottom: 0 }}>
                        <option value="">— партия —</option>
                        {batchOptions.map((b) => (
                          <option key={`${b.id}-${b.location_id}`} value={b.id}>
                            {b.batch_number} · {b.location_name} · {b.quantity} шт
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td>
                    <button onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))} disabled={rows.length === 1} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}>×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <button className="btn-secondary" onClick={() => setRows((prev) => [...prev, { part_id: '', quantity: 1, purchase_price: '', batch_number: '', batch_id: '', expiry_date: '' }])}>+ Строка</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-secondary" onClick={onClose}>Отмена</button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Сохранение...' : 'Создать черновик'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 10px', border: '1px solid var(--border)',
  borderRadius: 6, fontSize: 13, marginTop: 4, background: 'var(--card-bg)',
};
const selectStyle: React.CSSProperties = { ...inputStyle };
