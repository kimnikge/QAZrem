import { useEffect, useMemo, useState } from 'react';
import { Trash2, Wrench, Package, X } from 'lucide-react';
import { getParts, getServices, createService, createPart, type Part, type Service } from '../api';
import { getCategoryTree, type CategoryTree } from '../api/warehouse';
import type { Location } from '../api/locations';

type SelectedPart = {
  part_id: number;
  quantity: number;
  name: string;
  sku: string;
  selling_price: string;
  location_id: number;
  unit?: string;
};

type SelectedService = { service_id?: number; quantity: number; name: string; price: string; technician_id?: number | null; custom?: boolean };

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
  /** Скидка по заказу — для блока «Промежуточный итог / Итого» */
  discount?: number;
}

type PickerTab = 'all' | 'service' | 'part' | 'bundle';

export function OrderPartsTab({ selectedParts, onPartsChange, selectedServices, onServicesChange, locations = [], masterName, masters = [], discount = 0 }: Props) {
  const [allParts, setAllParts] = useState<Part[]>([]);
  const [allServices, setAllServices] = useState<Service[]>([]);
  const [categories, setCategories] = useState<CategoryTree[]>([]);
  const [loading, setLoading] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>('all');
  const [pickerCategory, setPickerCategory] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');

  const [newOpen, setNewOpen] = useState<'part' | 'service' | null>(null);
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCost, setNewCost] = useState('');
  const [newSku, setNewSku] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [showStock, setShowStock] = useState(true);
  const [gearOpen, setGearOpen] = useState(false);
  const [dragging, setDragging] = useState<{ type: 'part' | 'service'; index: number } | null>(null);

  function moveItem(type: 'part' | 'service', from: number, to: number) {
    if (from === to || to < 0) return;
    if (type === 'part') {
      if (to >= selectedParts.length) return;
      const next = [...selectedParts];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      onPartsChange(next);
    } else {
      if (to >= selectedServices.length) return;
      const next = [...selectedServices];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      onServicesChange(next);
    }
  }

  useEffect(() => {
    setLoading(true);
    Promise.all([
      getParts().then(setAllParts).catch(() => {}),
      getServices().then(setAllServices).catch(() => {}),
      getCategoryTree().then(setCategories).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, []);

  // ── добавление в заказ ──────────────────────────────────
  function addPart(partId: number) {
    const part = allParts.find((p) => p.id === partId);
    if (!part || part.quantity < 1) return;
    const existing = selectedParts.find((p) => p.part_id === part.id);
    if (existing) {
      onPartsChange(selectedParts.map((p) => p.part_id === part.id ? { ...p, quantity: p.quantity + 1 } : p));
    } else {
      onPartsChange([...selectedParts, {
        part_id: part.id, quantity: 1, name: part.name, sku: part.sku,
        selling_price: part.selling_price, location_id: locations[0]?.id ?? 0, unit: part.unit,
      }]);
    }
  }

  function addService(serviceId: number) {
    const svc = allServices.find((s) => s.id === serviceId);
    if (!svc) return;
    const existing = selectedServices.find((s) => s.service_id === svc.id);
    if (existing) {
      onServicesChange(selectedServices.map((s) => s.service_id === svc.id ? { ...s, quantity: s.quantity + 1 } : s));
    } else {
      onServicesChange([...selectedServices, { service_id: svc.id, quantity: 1, name: svc.name, price: svc.price }]);
    }
  }

  function addAdhocService() {
    const name = newName.trim();
    const price = Number(newPrice);
    if (name.length < 2 || !Number.isFinite(price) || price < 0) { setCreateError('Укажите название и цену'); return; }
    onServicesChange([...selectedServices, { quantity: 1, name, price: String(price), custom: true }]);
    setNewOpen(null); setNewName(''); setNewPrice(''); setCreateError('');
  }

  async function handleCreateService() {
    const name = newName.trim();
    const price = Number(newPrice);
    if (name.length < 2 || !Number.isFinite(price) || price < 0) { setCreateError('Укажите название и цену'); return; }
    setCreating(true); setCreateError('');
    try {
      const created = await createService({ name, price, master_commission_pct: 0 });
      const fresh = await getServices().catch(() => null);
      if (fresh) setAllServices(fresh);
      onServicesChange([...selectedServices, { service_id: created.id, quantity: 1, name: created.name, price: String(created.price) }]);
      setNewOpen(null); setNewName(''); setNewPrice('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Не удалось создать услугу');
    } finally { setCreating(false); }
  }

  async function handleCreatePart() {
    const name = newName.trim();
    const sell = Number(newPrice);
    const buy = Number(newCost) || 0;
    if (name.length < 2 || !Number.isFinite(sell) || sell < 0) { setCreateError('Укажите название и цену продажи'); return; }
    setCreating(true); setCreateError('');
    try {
      const created = await createPart({ name, sku: newSku.trim() || undefined, purchase_price: buy, selling_price: sell, quantity: 0 });
      const fresh = await getParts().catch(() => null);
      if (fresh) setAllParts(fresh);
      onPartsChange([...selectedParts, {
        part_id: created.id, quantity: 1, name: created.name, sku: created.sku,
        selling_price: String(created.selling_price), location_id: locations[0]?.id ?? 0, unit: created.unit,
      }]);
      setNewOpen(null); setNewName(''); setNewPrice(''); setNewCost(''); setNewSku('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Не удалось создать запчасть');
    } finally { setCreating(false); }
  }

  // ── правки строк ────────────────────────────────────────
  function removePart(partId: number) { onPartsChange(selectedParts.filter((p) => p.part_id !== partId)); }
  function removeService(target: number | string) {
    onServicesChange(selectedServices.filter((s) => (typeof target === 'number' ? s.service_id !== target : s.name !== target)));
  }
  function updatePartQty(partId: number, qty: number) {
    if (qty < 1) return;
    onPartsChange(selectedParts.map((p) => p.part_id === partId ? { ...p, quantity: qty } : p));
  }
  function updatePartLocation(partId: number, locationId: number) {
    onPartsChange(selectedParts.map((p) => p.part_id === partId ? { ...p, location_id: locationId } : p));
  }
  function updateServiceQty(target: number | string, qty: number) {
    if (qty < 1) return;
    onServicesChange(selectedServices.map((s) => ((typeof target === 'number' ? s.service_id === target : s.name === target) ? { ...s, quantity: qty } : s)));
  }
  function updateServiceTechnician(target: number | string, technicianId: number | null) {
    onServicesChange(selectedServices.map((s) => ((typeof target === 'number' ? s.service_id === target : s.name === target) ? { ...s, technician_id: technicianId } : s)));
  }

  const partsTotal = selectedParts.reduce((sum, p) => sum + Number(p.selling_price) * p.quantity, 0);
  const servicesTotal = selectedServices.reduce((sum, s) => sum + Number(s.price) * s.quantity, 0);
  const total = partsTotal + servicesTotal;

  // ── каталог: список под текущую вкладку и категорию ─────
  const q = pickerQuery.trim().toLowerCase();
  const showServices = pickerTab === 'all' || pickerTab === 'service';
  const showParts = pickerTab === 'all' || pickerTab === 'part';

  const serviceOptions = useMemo(() => (showServices ? allServices.filter(s => !q || s.name.toLowerCase().includes(q)) : []), [allServices, showServices, q]);
  const partOptions = useMemo(() => (showParts
    ? allParts.filter(p => (pickerCategory === null || p.category_id === pickerCategory) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)))
    : []), [allParts, showParts, pickerCategory, q]);

  const categoryFlat = useMemo(() => {
    const byParent = new Map<number | null, CategoryTree[]>();
    for (const c of categories) {
      const list = byParent.get(c.parent_id) ?? [];
      list.push(c);
      byParent.set(c.parent_id, list);
    }
    const out: CategoryTree[] = [];
    const walk = (parent: number | null) => {
      for (const c of byParent.get(parent) ?? []) { out.push(c); walk(c.id); }
    };
    walk(null);
    return out;
  }, [categories]);

  if (loading) return <div className="glass-empty">Загрузка...</div>;

  return (
    <div className="glass-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="glass-card-legend" style={{ margin: 0 }}>Работы и товары</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Техник: {masterName || 'не назначен'}</div>
        </div>
        <button type="button" className="glass-btn glass-btn-secondary" style={{ fontSize: 13 }}
          onClick={() => setPickerOpen(true)}>
          <Wrench size={14} /> Добавить позицию
        </button>
      </div>

      {pickerOpen && (
        <div className="catalog-picker">
          <div className="catalog-picker-head">
            <input className="glass-input" autoFocus placeholder="Наименование, артикул или код…"
              value={pickerQuery} onChange={e => setPickerQuery(e.target.value)} />
            <div style={{ position: 'relative' }}>
              <button type="button" className="icon-btn" title="Настройки" onClick={() => setGearOpen(v => !v)}>⚙</button>
              {gearOpen && (
                <div className="ticket-menu" style={{ right: 0 }}>
                  <label className="ticket-menu-item" style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={showStock} onChange={e => setShowStock(e.target.checked)} />
                    Показывать остатки
                  </label>
                </div>
              )}
            </div>
            <button type="button" className="icon-btn" onClick={() => { setPickerOpen(false); setNewOpen(null); }}><X size={16} /></button>
          </div>

          <div className="catalog-picker-tabs">
            {([['all', 'Все позиции'], ['service', 'Услуги'], ['part', 'Товары'], ['bundle', 'Наборы']] as const).map(([key, label]) => (
              <button key={key} type="button" className={pickerTab === key ? 'active' : ''}
                onClick={() => { setPickerTab(key); setPickerCategory(null); }}>{label}</button>
            ))}
          </div>

          <div className="catalog-picker-body">
            {pickerTab !== 'service' && pickerTab !== 'bundle' && (
              <div className="catalog-picker-cats">
                <button type="button" className={pickerCategory === null ? 'active' : ''} onClick={() => setPickerCategory(null)}>
                  Все товары
                </button>
                {categoryFlat.map(c => (
                  <button key={c.id} type="button" style={{ paddingLeft: 8 + c.depth * 10 }}
                    className={pickerCategory === c.id ? 'active' : ''} onClick={() => setPickerCategory(c.id)}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            <div className="catalog-picker-list">
              {serviceOptions.map(s => (
                <button key={'s' + s.id} type="button" className="catalog-picker-item" onClick={() => addService(s.id)}>
                  <Wrench size={13} style={{ color: 'var(--primary)' }} />
                  <span style={{ flex: 1 }}>{s.name}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{Number(s.price)} ₸</span>
                </button>
              ))}
              {partOptions.map(p => (
                <button key={'p' + p.id} type="button" className="catalog-picker-item"
                  disabled={p.quantity < 1} onClick={() => addPart(p.id)}>
                  <Package size={13} style={{ color: '#f59e0b' }} />
                  <span style={{ flex: 1 }}>{p.name}{p.sku && !/^ROAPP-/.test(p.sku) && <span style={{ color: 'var(--text-muted)', fontSize: 11 }}> {p.sku}</span>}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{Number(p.selling_price)} ₸{showStock ? ` · ост. ${p.quantity}` : ''}</span>
                </button>
              ))}
              {pickerTab === 'bundle' && (
                <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: 12 }}>
                  Наборов нет — эта сущность пока не реализована.
                </div>
              )}
              {serviceOptions.length + partOptions.length === 0 && pickerTab !== 'bundle' && (
                <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: 12 }}>Ничего не найдено</div>
              )}
            </div>
          </div>

          <div className="catalog-picker-foot">
            <button type="button" className="glass-btn glass-btn-secondary" style={{ fontSize: 12 }}
              onClick={() => { setNewOpen(newOpen === 'service' ? null : 'service'); setCreateError(''); setPickerTab('service'); }}>
              + Новая услуга
            </button>
            <button type="button" className="glass-btn glass-btn-secondary" style={{ fontSize: 12 }}
              onClick={() => { setNewOpen(newOpen === 'part' ? null : 'part'); setCreateError(''); setPickerTab('part'); }}>
              + Новая запчасть
            </button>
            <button type="button" className="glass-btn glass-btn-ghost" style={{ fontSize: 12 }} onClick={() => setPickerOpen(false)}>
              Закрыть
            </button>
          </div>

          {newOpen !== null && (
            <div className="catalog-picker-create">
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                {newOpen === 'service' ? 'Новая услуга' : 'Новая запчасть'}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="glass-input" placeholder="Название *" value={newName} onChange={e => setNewName(e.target.value)} style={{ flex: 2, minWidth: 160 }} />
                {newOpen === 'part' && (
                  <input className="glass-input" placeholder="Артикул" value={newSku} onChange={e => setNewSku(e.target.value)} style={{ flex: 1, minWidth: 100 }} />
                )}
                {newOpen === 'part' && (
                  <input className="glass-input" type="number" placeholder="Закупка, ₸" value={newCost} onChange={e => setNewCost(e.target.value)} style={{ flex: 1, minWidth: 100 }} />
                )}
                <input className="glass-input" type="number" placeholder="Цена, ₸ *" value={newPrice} onChange={e => setNewPrice(e.target.value)} style={{ flex: 1, minWidth: 100 }} />
              </div>
              {createError && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 6 }}>{createError}</div>}
              <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <button type="button" className="glass-btn glass-btn-primary" style={{ fontSize: 12 }} disabled={creating}
                  onClick={newOpen === 'service' ? handleCreateService : handleCreatePart}>
                  {creating ? 'Создаю…' : 'Создать и добавить'}
                </button>
                {newOpen === 'service' && (
                  <button type="button" className="glass-btn glass-btn-secondary" style={{ fontSize: 12 }} onClick={addAdhocService}>
                    Добавить как разовую
                  </button>
                )}
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {newOpen === 'service' ? 'разовая не попадёт в справочник' : ''}
                </span>
              </div>
            </div>
          )}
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

      {selectedParts.map((p) => (
        <div key={`part-${p.part_id}`} className="glass-part-row" draggable
          onDragStart={() => setDragging({ type: 'part', index: selectedParts.indexOf(p) })}
          onDragOver={e => e.preventDefault()}
          onDrop={() => { if (dragging && dragging.type === 'part') moveItem('part', dragging.index, selectedParts.indexOf(p)); setDragging(null); }}>
          <Package size={12} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{p.name} <span style={{ color: '#9aa0a6', fontSize: 12 }}>{p.sku}</span></span>
          <span style={{ fontWeight: 500 }}>{Number(p.selling_price)} ₸</span>
          <select value={p.location_id || ''} onChange={(e) => updatePartLocation(p.part_id, Number(e.target.value))} title="Склад списания"
            style={{ padding: '5px 6px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 11, background: 'var(--card-bg)', maxWidth: 150 }}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input type="number" min={1} value={p.quantity} onChange={(e) => updatePartQty(p.part_id, Number(e.target.value))}
              style={{ width: 56, padding: '6px 8px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 13, textAlign: 'center' }} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.unit || 'шт'}</span>
          </span>
          <span style={{ fontWeight: 600 }}>{Number(p.selling_price) * p.quantity} ₸</span>
          <button type="button" onClick={() => removePart(p.part_id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ea4335', padding: 4 }}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}

      {selectedServices.map((s) => (
        <div key={`svc-${s.service_id ?? s.name}`} className="glass-part-row" style={{ marginTop: 4 }} draggable
          onDragStart={() => setDragging({ type: 'service', index: selectedServices.indexOf(s) })}
          onDragOver={e => e.preventDefault()}
          onDrop={() => { if (dragging && dragging.type === 'service') moveItem('service', dragging.index, selectedServices.indexOf(s)); setDragging(null); }}>
          <Wrench size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{s.name}{s.custom && <span style={{ color: '#9aa0a6', fontSize: 11 }}> · разовая</span>}</span>
          <span style={{ fontWeight: 500 }}>{Number(s.price)} ₸</span>
          <select value={s.technician_id ?? ''} onChange={(e) => updateServiceTechnician(s.service_id ?? s.name, e.target.value ? Number(e.target.value) : null)} title="Техник по строке"
            style={{ padding: '5px 6px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 11, background: 'var(--card-bg)', maxWidth: 130 }}>
            <option value="">— Техник —</option>
            {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <input type="number" min={1} value={s.quantity} onChange={(e) => updateServiceQty(s.service_id ?? s.name, Number(e.target.value))}
            style={{ width: 56, padding: '6px 8px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, fontSize: 13, textAlign: 'center' }} />
          <span style={{ fontWeight: 600 }}>{Number(s.price) * s.quantity} ₸</span>
          <button type="button" onClick={() => removeService(s.service_id ?? s.name)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ea4335', padding: 4 }}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}

      {selectedParts.length === 0 && selectedServices.length === 0 && (
        <div className="glass-empty" style={{ padding: '14px 0' }}>
          Пока ничего не добавлено. Нажмите «Добавить позицию».
        </div>
      )}

      {(selectedParts.length > 0 || selectedServices.length > 0) && (
        <div className="items-summary">
          <div><span>Промежуточный итог</span><strong>{total} ₸</strong></div>
          <div><span>Итого скидка</span><strong>{discount > 0 ? `−${discount} ₸` : '0 ₸'}</strong></div>
          <div className="items-summary-total"><span>Итого</span><strong>{Math.max(0, total - discount)} ₸</strong></div>
          <div className="items-summary-hint">запчасти {partsTotal} ₸ · услуги {servicesTotal} ₸</div>
        </div>
      )}
    </div>
  );
}
