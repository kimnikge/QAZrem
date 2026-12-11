import { useEffect, useState } from 'react';
import { Trash2, Wrench, Package, Plus } from 'lucide-react';
import { getParts, getServices, type Part, type Service } from '../api';
import type { Location } from '../api/locations';
import { SearchSelect } from './SearchSelect';

type SelectedPart = {
  part_id: number;
  quantity: number;
  name: string;
  sku: string;
  selling_price: string;
  location_id: number;
};

type SelectedService = { service_id: number; quantity: number; name: string; price: string; technician_id?: number | null };

interface Props {
  selectedParts: SelectedPart[];
  onPartsChange: (parts: SelectedPart[]) => void;
  selectedServices: SelectedService[];
  onServicesChange: (services: SelectedService[]) => void;
  locations?: Location[];
  /** Мастер заказа — показываем как «Техник», как в ROApp */
  masterName?: string;
  /** Список сотрудников для выбора техника на строку услуги */
  masters?: Array<{ id: number; name: string }>;
}

export function OrderPartsTab({ selectedParts, onPartsChange, selectedServices, onServicesChange, locations = [], masterName, masters = [] }: Props) {
  const [allParts, setAllParts] = useState<Part[]>([]);
  const [allServices, setAllServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(false);
  const [picker, setPicker] = useState<'part' | 'service' | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      getParts().then(setAllParts).catch(() => {}),
      getServices().then(setAllServices).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, []);

  function addPart(partId: number) {
    const part = allParts.find((p) => p.id === partId);
    if (!part) return;
    const existing = selectedParts.find((p) => p.part_id === part.id);
    if (existing) {
      onPartsChange(selectedParts.map((p) => p.part_id === part.id ? { ...p, quantity: p.quantity + 1 } : p));
    } else {
      onPartsChange([...selectedParts, {
        part_id: part.id,
        quantity: 1,
        name: part.name,
        sku: part.sku,
        selling_price: part.selling_price,
        location_id: locations[0]?.id ?? 0,
      }]);
    }
    setPicker(null);
  }

  function addService(serviceId: number) {
    const svc = allServices.find((s) => s.id === serviceId);
    if (!svc) return;
    const existing = selectedServices.find((s) => s.service_id === svc.id);
    if (existing) {
      onServicesChange(selectedServices.map((s) => s.service_id === svc.id ? { ...s, quantity: s.quantity + 1 } : s));
    } else {
      onServicesChange([...selectedServices, {
        service_id: svc.id,
        quantity: 1,
        name: svc.name,
        price: svc.price,
      }]);
    }
    setPicker(null);
  }

  function removePart(partId: number) {
    onPartsChange(selectedParts.filter((p) => p.part_id !== partId));
  }

  function removeService(serviceId: number) {
    onServicesChange(selectedServices.filter((s) => s.service_id !== serviceId));
  }

  function updatePartQty(partId: number, qty: number) {
    if (qty < 1) return;
    onPartsChange(selectedParts.map((p) => p.part_id === partId ? { ...p, quantity: qty } : p));
  }

  function updatePartLocation(partId: number, locationId: number) {
    onPartsChange(selectedParts.map((p) => p.part_id === partId ? { ...p, location_id: locationId } : p));
  }

  function updateServiceTechnician(serviceId: number, technicianId: number | null) {
    onServicesChange(selectedServices.map((s) => s.service_id === serviceId ? { ...s, technician_id: technicianId } : s));
  }

  function updateServiceQty(serviceId: number, qty: number) {
    if (qty < 1) return;
    onServicesChange(selectedServices.map((s) => s.service_id === serviceId ? { ...s, quantity: qty } : s));
  }

  const partsTotal = selectedParts.reduce((sum, p) => sum + Number(p.selling_price) * p.quantity, 0);
  const servicesTotal = selectedServices.reduce((sum, s) => sum + Number(s.price) * s.quantity, 0);
  const total = partsTotal + servicesTotal;

  if (loading) return <div className="glass-empty">Загрузка...</div>;

  return (
    <div className="glass-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="glass-card-legend" style={{ margin: 0 }}>Работы и товары</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            Техник: {masterName || 'не назначен'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="glass-btn glass-btn-secondary"
            onClick={() => setPicker(picker === 'service' ? null : 'service')}
            style={{ fontSize: 13 }}
          >
            <Wrench size={14} /> Добавить услугу
          </button>
          <button
            type="button"
            className="glass-btn glass-btn-secondary"
            onClick={() => setPicker(picker === 'part' ? null : 'part')}
            style={{ fontSize: 13 }}
          >
            <Package size={14} /> Добавить запчасть
          </button>
        </div>
      </div>

      {picker === 'service' && (
        <div style={{ background: 'var(--bg)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
          <label className="glass-label">Выберите услугу</label>
          <SearchSelect
            options={allServices.map((s) => ({
              value: s.id,
              label: s.name,
              meta: `${Number(s.price)} ₸${s.master_commission_pct > 0 ? ` · мастеру ${s.master_commission_pct}%` : ''}`,
            }))}
            placeholder="— Выберите услугу —"
            searchPlaceholder="Поиск услуги..."
            defaultOpen
            onSelect={addService}
          />
          <button type="button" className="glass-btn glass-btn-ghost" onClick={() => setPicker(null)} style={{ marginTop: 8, fontSize: 12 }}>
            Отмена
          </button>
        </div>
      )}

      {picker === 'part' && (
        <div style={{ background: 'var(--bg)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
          <label className="glass-label">Выберите запчасть</label>
          <SearchSelect
            options={allParts.map((p) => ({
              value: p.id,
              label: `${p.name} (${p.sku})`,
              meta: `${Number(p.selling_price)} ₸ · ост. ${p.quantity}`,
              disabled: p.quantity < 1,
            }))}
            placeholder="— Выберите запчасть —"
            searchPlaceholder="Поиск по названию, артикулу..."
            defaultOpen
            onSelect={addPart}
          />
          <button type="button" className="glass-btn glass-btn-ghost" onClick={() => setPicker(null)} style={{ marginTop: 8, fontSize: 12 }}>
            Отмена
          </button>
        </div>
      )}

      {(selectedParts.length > 0 || selectedServices.length > 0) && (
        <div className="roapp-items-head">
          <span>Наименование</span>
          <span>Цена, ₸</span>
          <span>Кол-во</span>
          <span>Сумма, ₸</span>
          <span />
        </div>
      )}

      {selectedParts.length > 0 && (
        <div style={{ marginBottom: selectedServices.length > 0 ? 10 : 0 }}>
          {selectedParts.map((p) => (
            <div key={`part-${p.part_id}`} className="glass-part-row">
              <Package size={12} style={{ color: 'var(--primary)', flexShrink: 0 }} />
              <span style={{ flex: 1 }}>{p.name} <span style={{ color: '#9aa0a6', fontSize: 12 }}>{p.sku}</span></span>
              <span style={{ fontWeight: 500 }}>{Number(p.selling_price)} ₸</span>
              <select
                value={p.location_id || ''}
                onChange={(e) => updatePartLocation(p.part_id, Number(e.target.value))}
                title="Склад списания"
                style={{ padding: '5px 6px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 11, background: 'var(--card-bg)', maxWidth: 150 }}
              >
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <input
                type="number"
                min={1}
                value={p.quantity}
                onChange={(e) => updatePartQty(p.part_id, Number(e.target.value))}
                style={{ width: 56, padding: '6px 8px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 13, textAlign: 'center' }}
              />
              <span style={{ fontWeight: 600 }}>{Number(p.selling_price) * p.quantity} ₸</span>
              <button type="button" onClick={() => removePart(p.part_id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ea4335', padding: 4 }}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {selectedServices.length > 0 && (
        <div>
          {selectedServices.map((s) => (
            <div key={`svc-${s.service_id}`} className="glass-part-row" style={{ marginTop: 4 }}>
              <Wrench size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />
              <span style={{ flex: 1 }}>{s.name}</span>
              <span style={{ fontWeight: 500 }}>{Number(s.price)} ₸</span>
              <select
                value={s.technician_id ?? ''}
                onChange={(e) => updateServiceTechnician(s.service_id, e.target.value ? Number(e.target.value) : null)}
                title="Техник по строке"
                style={{ padding: '5px 6px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 11, background: 'var(--card-bg)', maxWidth: 130 }}
              >
                <option value="">— Техник —</option>
                {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input
                type="number"
                min={1}
                value={s.quantity}
                onChange={(e) => updateServiceQty(s.service_id, Number(e.target.value))}
                style={{ width: 56, padding: '6px 8px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 13, textAlign: 'center' }}
              />
              <span style={{ fontWeight: 600 }}>{Number(s.price) * s.quantity} ₸</span>
              <button type="button" onClick={() => removeService(s.service_id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ea4335', padding: 4 }}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {selectedParts.length === 0 && selectedServices.length === 0 && (
        <div className="glass-empty" style={{ padding: '14px 0' }}>
          Пока ничего не добавлено. Нажмите «Добавить услугу» или «Добавить запчасть».
        </div>
      )}

      {(selectedParts.length > 0 || selectedServices.length > 0) && (
        <div style={{ textAlign: 'right', marginTop: 10, fontWeight: 600, fontSize: 14, color: 'var(--primary)' }}>
          Итого: {total} ₸
          <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
            (запчасти {partsTotal} ₸ + услуги {servicesTotal} ₸)
          </span>
        </div>
      )}
    </div>
  );
}
