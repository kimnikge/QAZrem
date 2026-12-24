import { FormEvent, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createOrder, getMasters, getLocations, getOrderGroups, getCatalog, getCatalogDirectory, searchDeviceByImei, type CatalogEntry, type CatalogDirectory, type CreateOrderInput, type Location, type OrderGroup } from '../api';
import { useEffect } from 'react';
import { Plus, UserPlus, Wrench, Package, X } from 'lucide-react';
import { OrderPartsTab } from '../components/OrderPartsTab';
import { OrderParamsCard } from '../components/OrderParamsCard';
import { useOrderAutocomplete } from '../hooks/useOrderAutocomplete';
import { useLocationContext } from '../context/LocationContext';
import { getClients, createClient, clientFullName, type Client } from '../api/clients';

const EMPTY_FORM: CreateOrderInput = {
  client: { name: '', phone: '', email: '', address: '' },
  device: { brand: '', model: '', imei: '', serial_number: '', color: '' },
  issue_description: '',
  source: 'звонок',
};

type SubmitMode = 'create' | 'create_open' | 'create_new';
type Tab = 'general' | 'items';

export function CreateOrderPage() {
  const navigate = useNavigate();
  const [masters, setMasters] = useState<Array<{ id: number; name: string }>>([]);
  const [groups, setGroups] = useState<OrderGroup[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [catalogDir, setCatalogDir] = useState<CatalogDirectory | null>(null);
  const [deviceGroup, setDeviceGroup] = useState('');

  const ac = useOrderAutocomplete();
  const { currentLocationId } = useLocationContext();

  const [tab, setTab] = useState<Tab>('general');
  const [form, setForm] = useState<CreateOrderInput>({ ...EMPTY_FORM, client: { ...EMPTY_FORM.client }, device: { ...EMPTY_FORM.device } });
  const [error, setError] = useState('');
  // Клиент как в ROApp: поиск + «+» (новый клиент) + «▾» (весь список)
  const [allClients, setAllClients] = useState<Client[]>([]);
  const [clientsOpen, setClientsOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClient, setNewClient] = useState({ name: '', surname: '', phone: '', phone2: '', email: '', address: '' });
  const [newClientError, setNewClientError] = useState('');
  const [savingClient, setSavingClient] = useState(false);
  const [selectedParts, setSelectedParts] = useState<Array<{ part_id: number; quantity: number; name: string; sku: string; selling_price: string; location_id: number }>>([]);
  const [selectedServices, setSelectedServices] = useState<Array<{ service_id?: number; quantity: number; name: string; price: string; technician_id?: number | null; custom?: boolean }>>([]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Текущая локация из шапки → подставляем в новый заказ (можно сменить вручную)
  useEffect(() => {
    if (currentLocationId) setForm(p => (p.location_id ? p : { ...p, location_id: currentLocationId }));
  }, [currentLocationId]);

  useEffect(() => {
    getMasters().then(setMasters).catch(() => {});
    getOrderGroups().then(setGroups).catch(() => {});
    getLocations().then((rows) => setLocations(rows.filter((row) => row.is_stock_location !== false))).catch(() => {});
    getCatalog({ limit: 1000 }).then((res) => setCatalog(res.items)).catch(() => {});
    getCatalogDirectory().then(setCatalogDir).catch(() => {});
  }, []);

  // Группы устройства: справочник «групп заказов» + значения из справочника каталога устройств
  const deviceGroups = useMemo(() => {
    const names = new Set<string>();
    for (const g of groups) if (g.name) names.add(g.name);
    if (catalogDir) { for (const g of catalogDir.groups) names.add(g); }
    else { for (const i of catalog) if (i.group_name) names.add(i.group_name); }
    return [...names].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [catalog, catalogDir, groups]);
  const deviceBrands = useMemo(() => {
    if (catalogDir) {
      const s = new Set<string>();
      for (const b of catalogDir.brands) if (!deviceGroup || b.group_name === deviceGroup) s.add(b.brand);
      return [...s].sort();
    }
    return [...new Set(catalog.filter((i) => !deviceGroup || i.group_name === deviceGroup).map((i) => i.brand))].sort();
  }, [catalogDir, catalog, deviceGroup]);
  const deviceModels = useMemo(() => {
    if (catalogDir) {
      return [...new Set(catalogDir.models
        .filter((m) => m.brand === form.device.brand && (!deviceGroup || m.group_name === deviceGroup))
        .map((m) => m.model))];
    }
    return catalog.filter((i) => i.brand === form.device.brand && (!deviceGroup || i.group_name === deviceGroup)).map((i) => i.model);
  }, [catalogDir, catalog, deviceGroup, form.device.brand]);

  const itemsTotal = useMemo(() => {
    const parts = selectedParts.reduce((sum, p) => sum + Number(p.selling_price) * p.quantity, 0);
    const services = selectedServices.reduce((sum, s) => sum + Number(s.price) * s.quantity, 0);
    return parts + services;
  }, [selectedParts, selectedServices]);

  const isDirty = Boolean(
    form.client.name || form.client.phone || form.device.imei || form.issue_description || selectedParts.length || selectedServices.length,
  );

  function chooseClient(c: { id: number; name: string; surname?: string | null; phone: string; phone2?: string | null; email?: string | null; address?: string | null }) {
    const data = ac.selectClientData(c);
    setForm(p => ({ ...p, client: data }));
    setClientsOpen(false);
  }

  async function toggleClientList() {
    if (clientsOpen) { setClientsOpen(false); return; }
    setClientsOpen(true);
    try {
      const rows = await getClients({ limit: 300 });
      setAllClients(rows);
    } catch { setAllClients([]); }
  }

  async function saveNewClient() {
    setNewClientError('');
    if (newClient.name.trim().length < 2) { setNewClientError('Укажите имя клиента'); return; }
    if (newClient.phone.trim().length < 5) { setNewClientError('Укажите телефон'); return; }
    setSavingClient(true);
    try {
      const created = await createClient({
        name: newClient.name.trim(), surname: newClient.surname.trim() || undefined,
        phone: newClient.phone.trim(), phone2: newClient.phone2.trim() || undefined,
        email: newClient.email.trim() || undefined, address: newClient.address.trim() || undefined,
      });
      chooseClient(created);
      setNewClientOpen(false);
      setNewClient({ name: '', surname: '', phone: '', phone2: '', email: '', address: '' });
    } catch (err) {
      setNewClientError(err instanceof Error ? err.message : 'Не удалось создать клиента');
    } finally {
      setSavingClient(false);
    }
  }

  function setClient(f: 'name' | 'phone' | 'email' | 'address', v: string) {
    setForm(p => ({ ...p, client: { ...p.client, [f]: v } }));
  }
  // Генерация IMEI (15 цифр, контрольная цифра по Луну) — как «Сгенерировать» в ROApp
  async function generateIdentifier() {
    const luhn = (base14: number[]): string => {
      let sum = 0;
      for (let i = 0; i < 14; i++) {
        let d = base14[i];
        if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
      }
      const check = (10 - (sum % 10)) % 10;
      return base14.join('') + String(check);
    };
    for (let attempt = 0; attempt < 8; attempt++) {
      const digits = Array.from({ length: 14 }, (_, i) => i === 0 ? 3 + Math.floor(Math.random() * 7) : Math.floor(Math.random() * 10));
      const candidate = luhn(digits);
      try {
        const res = await searchDeviceByImei(candidate.slice(-4));
        if (res.some((d) => d.imei === candidate)) continue;
      } catch { /* если поиск недоступен — просто подставляем */ }
      setDevice('imei', candidate);
      return;
    }
    setDevice('imei', luhn(Array.from({ length: 14 }, (_, i) => i === 0 ? 3 + Math.floor(Math.random() * 7) : Math.floor(Math.random() * 10))));
  }

  function setDevice(f: 'brand' | 'model' | 'imei' | 'serial_number' | 'color', v: string) {
    setForm(p => ({ ...p, device: { ...p.device, [f]: v } }));
  }

  function resetForm() {
    setForm({ ...EMPTY_FORM, client: { ...EMPTY_FORM.client }, device: { ...EMPTY_FORM.device } });
    setSelectedParts([]);
    setSelectedServices([]);
    ac.clearClient();
  }

  function handleCancel() {
    if (isDirty && !window.confirm('Данные заказа не сохранены. Выйти без сохранения?')) return;
    navigate('/');
  }

  async function handleSubmit(e: FormEvent | { preventDefault: () => void }, mode: SubmitMode) {
    e.preventDefault();
    setError('');
    if (!form.client.name.trim() || !form.client.phone.trim()) {
      setError('Укажите клиента — выберите из списка или создайте нового');
      setTab('general');
      return;
    }
    try {
      const payload: CreateOrderInput = {
        ...form,
        master_id: form.master_id ? Number(form.master_id) : undefined,
        estimated_cost: form.estimated_cost ? Number(form.estimated_cost) : undefined,
        discount: form.discount ? Number(form.discount) : undefined,
        deadline: form.deadline || undefined,
        priority: (form.priority as 'normal' | 'urgent' | 'critical') || undefined,
        source: form.source,
        parts: selectedParts.length > 0 ? selectedParts.map(p => ({ part_id: p.part_id, quantity: p.quantity, location_id: p.location_id || undefined })) : undefined,
        services: selectedServices.length > 0 ? selectedServices.map(s => (s.custom || s.service_id === undefined
          ? { name: s.name, price: Number(s.price), quantity: s.quantity, technician_id: s.technician_id ?? null }
          : { service_id: s.service_id, quantity: s.quantity, technician_id: s.technician_id ?? null })) : undefined,
        group_id: form.group_id || undefined,
        location_id: form.location_id || undefined,
        password: form.password || undefined,
        face_id: form.face_id,
        completeness: form.completeness || undefined,
        condition: form.condition || undefined,
        appearance: form.appearance || undefined,
        manager_notes: form.manager_notes || undefined,
        order_type: form.order_type || undefined,
        is_urgent: form.is_urgent === true,
        prepayment: form.prepayment ? Number(form.prepayment) : 0,
        image_url: form.image_url || undefined,
        client: { ...form.client, email: form.client.email || undefined, address: form.client.address || undefined },
        device: { ...form.device, serial_number: form.device.serial_number || undefined, color: form.device.color || undefined },
      };
      const res = await createOrder(payload);
      if (mode === 'create_open') {
        navigate('/orders/' + res.id);
      } else if (mode === 'create') {
        navigate('/');
      } else {
        resetForm();
        setTab('general');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания');
    }
  }

  return (
    <div className="order-create roapp-panel">
      <div className="page-header">
        <h2>Новый заказ</h2>
        <button type="button" className="icon-btn" onClick={handleCancel} title="Закрыть"><X size={18} /></button>
      </div>

      {error && <div className="glass-error">⚠ {error}</div>}

      <form
        onSubmit={(e) => handleSubmit(e, 'create_open')}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}
      >
        <div className="create-body">
        <div className="create-main">
        <div className="roapp-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'general'} className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}>
            Общая информация
          </button>
          <button type="button" role="tab" aria-selected={tab === 'items'} className={tab === 'items' ? 'active' : ''} onClick={() => setTab('items')}>
            Работы и товары{selectedParts.length + selectedServices.length > 0 ? ` · ${selectedParts.length + selectedServices.length}` : ''}
          </button>
        </div>

        <div className="form-scroll">
        {tab === 'general' && (
          <>
            <div className="glass-card">
              <div className="glass-grid glass-grid-2">
                <div>
                  <label className="glass-label">Тип заказа</label>
                  <select className="glass-select" value={form.order_type || 'paid'} onChange={e => setForm(p => ({ ...p, order_type: e.target.value as 'paid' | 'warranty' }))}>
                    <option value="paid">Платный</option>
                    <option value="warranty">По гарантии</option>
                  </select>
                </div>
                <div>
                  <label className="glass-label">Менеджер</label>
                  <select className="glass-select" value={form.master_id || ''} onChange={e => setForm(p => ({ ...p, master_id: e.target.value ? Number(e.target.value) : undefined }))}>
                    <option value="">— Не назначен —</option>
                    {masters.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="glass-card">
              <div className="glass-card-legend">Клиент</div>
              <div className="ro-client-line">
                <label className="glass-label">Клиент <span className="ro-req">*</span></label>
                <div className="ro-client-combo">
                  <input type="text" value={ac.clientQuery} onChange={e => ac.handleClientSearch(e.target.value)}
                    onBlur={ac.hideSuggestions}
                    placeholder="Введите имя, номер телефона или IMEI" autoFocus
                    className="glass-search ro-client-input" />
                  <button type="button" className="ro-client-inbtn" title="Новый клиент"
                    onClick={() => {
                      setNewClientError('');
                      setNewClient({ name: ac.selectedClientId ? '' : ac.clientQuery.trim(), surname: '', phone: '', phone2: '', email: '', address: '' });
                      setNewClientOpen(true);
                    }}>+</button>
                  <button type="button" className="ro-client-inbtn" title="Все клиенты"
                    onClick={toggleClientList}>▾</button>
                  {ac.showClientSuggestions && <div className="glass-suggestions">{ac.clientSuggestions.map(item => (
                    <div key={item.client.id} className="glass-suggestion-item" onMouseDown={() => chooseClient(item.client)}>
                      <div style={{ fontWeight: 500, fontSize: 14 }}>{clientFullName(item.client)}</div>
                      <div style={{ fontSize: 12, color: '#5f6368', marginTop: 2 }}>{item.client.phone}{item.devices.length > 0 && <span> · {item.devices.map(d => d.brand + ' ' + d.model).join(', ')}</span>}</div>
                    </div>))}</div>}
                  {clientsOpen && (
                    <div className="glass-suggestions ro-client-list">
                      {allClients
                        .filter(c => {
                          const q = ac.clientQuery.trim().toLowerCase();
                          return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                        })
                        .map(c => (
                          <div key={c.id} className="glass-suggestion-item" onMouseDown={() => chooseClient(c)}>
                            <div style={{ fontWeight: 500, fontSize: 14 }}>{clientFullName(c)}</div>
                            <div style={{ fontSize: 12, color: '#5f6368' }}>{c.phone}{c.phone2 ? ' · ' + c.phone2 : ''}</div>
                          </div>
                        ))}
                      {allClients.length === 0 && <div className="ro-client-empty">Клиентов пока нет — нажмите «+», чтобы создать</div>}
                    </div>
                  )}
                </div>
              </div>
              {ac.selectedClientId && <div className="glass-found-badge">
                <UserPlus size={14} /> Клиент выбран: {[form.client.name, form.client.surname].filter(Boolean).join(' ')} · {form.client.phone}
                <button type="button" className="ro-client-clear" title="Сбросить клиента"
                  onClick={() => { const c = ac.clearClient(); setForm(p => ({ ...p, client: c })); }}>×</button>
              </div>}
            </div>

            <div className="glass-card">
              <div className="glass-card-legend">Изделие и неисправности</div>
              <div style={{ marginBottom: 10 }}>
                <label className="glass-label">Группа устройства</label>
                <select className="glass-select" value={deviceGroup}
                  onChange={e => { setDeviceGroup(e.target.value); setForm(prev => ({ ...prev, device: { ...prev.device, brand: '', model: '' } })); }}>
                  <option value="">— Все группы —</option>
                  {deviceGroups.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div className="glass-grid glass-grid-3">
                <div>
                  <label className="glass-label">Бренд *</label>
                  <select className="glass-select" value={form.device.brand}
                    onChange={e => setForm(prev => ({ ...prev, device: { ...prev.device, brand: e.target.value, model: '' } }))} required>
                    <option value="">— Выберите бренд —</option>
                    {deviceBrands.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className="glass-label">Модель *</label>
                  <select className="glass-select" value={form.device.model}
                    onChange={e => setDevice('model', e.target.value)} required disabled={!form.device.brand}>
                    <option value="">{form.device.brand ? '— Выберите модель —' : 'Сначала бренд'}</option>
                    {deviceModels.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="glass-label">Цвет</label>
                  <input className="glass-input" placeholder="Цвет" value={form.device.color || ''} onChange={e => setDevice('color', e.target.value)} />
                </div>
              </div>
              <div style={{ marginTop: 10, position: 'relative' }}>
                <label className="glass-label">IMEI / Серийный номер *</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="glass-input" placeholder="IMEI (15 цифр) или серийный номер" value={form.device.imei}
                    onChange={e => { setDevice('imei', e.target.value); ac.handleImeiInput(e.target.value); }}
                    onBlur={ac.hideSuggestions} required style={{ flex: 1 }} />
                  <button type="button" className="glass-btn glass-btn-secondary" onClick={generateIdentifier} title="Сгенерировать IMEI (15 цифр)">Сгенерировать</button>
                </div>
                {ac.showImei && <div className="glass-suggestions">{ac.imeiSuggestions.map(dev => (
                  <div key={dev.device_id} className="glass-suggestion-item" onMouseDown={() => { const d = ac.selectImeiDevice(dev); setForm(p => ({ ...p, client: d.client, device: { ...p.device, ...d.device, color: '' } })); }}>
                    <strong>{dev.brand} {dev.model}</strong>
                    <div style={{ color: '#5f6368', fontSize: 12 }}>{dev.client_name} · {dev.client_phone} · {dev.imei}</div>
                  </div>))}</div>}
              </div>
              <textarea className="glass-textarea" placeholder="Описание неисправности *" value={form.issue_description}
                onChange={e => setForm(p => ({ ...p, issue_description: e.target.value }))} required rows={2} style={{ marginTop: 10 }} />

              <div className="glass-grid glass-grid-3" style={{ marginTop: 10 }}>
                <input className="glass-input" placeholder="Пароль устройства" value={form.password || ''}
                  onChange={e => setForm(p => ({ ...p, password: e.target.value }))} />
                <select className="glass-select" value={form.condition || ''}
                  onChange={e => setForm(p => ({ ...p, condition: e.target.value }))}>
                  <option value="">— Состояние —</option>
                  <option value="Отличное">Отличное</option>
                  <option value="Царапины">Царапины</option>
                  <option value="Потёртости">Потёртости</option>
                  <option value="Сколы">Сколы</option>
                  <option value="Вмятина">Вмятина</option>
                  <option value="Треснут экран">Треснут экран</option>
                  <option value="Разбит полностью">Разбит полностью</option>
                  <option value="Погнут">Погнут</option>
                </select>
                <div />
              </div>
              <div className="glass-grid glass-grid-2" style={{ marginTop: 8 }}>
                <input className="glass-input" placeholder="Комплектация" value={form.completeness || ''} onChange={e => setForm(p => ({ ...p, completeness: e.target.value }))} />
                <input className="glass-input" placeholder="Особый внешний вид" value={form.appearance || ''} onChange={e => setForm(p => ({ ...p, appearance: e.target.value }))} />
              </div>
              <textarea className="glass-textarea" placeholder="Заметки менеджера (видны только сотрудникам)" value={form.manager_notes || ''} onChange={e => setForm(p => ({ ...p, manager_notes: e.target.value }))} rows={2} style={{ marginTop: 8 }} />
            </div>

            <div className="glass-card">
              <div className="glass-card-legend">Дополнительная информация</div>
              <div className="glass-grid glass-grid-2">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.is_urgent === true} onChange={e => setForm(prev => ({ ...prev, is_urgent: e.target.checked }))} />
                  Срочный заказ
                </label>
                <div>
                  <label className="glass-label">Предоплата, ₸</label>
                  <input className="glass-input" type="number" min={0} placeholder="0"
                    value={form.prepayment ?? ''}
                    onChange={e => setForm(prev => ({ ...prev, prepayment: e.target.value ? Number(e.target.value) : undefined }))} />
                </div>
              </div>
            </div>

            <OrderParamsCard form={form} setForm={setForm} masters={masters} locations={locations} />
          </>
        )}

        {tab === 'items' && (
          <OrderPartsTab
            selectedParts={selectedParts}
            onPartsChange={setSelectedParts}
            selectedServices={selectedServices}
            onServicesChange={setSelectedServices}
            locations={locations}
            masterName={masters.find(m => m.id === form.master_id)?.name}
            masters={masters}
            discount={Number(form.discount) || 0}
          />
        )}

        </div>
        </div>

        <aside className="create-side">
          <div className="ticket-side-tabs">
            <button type="button" className="roapp-tab active">Все события</button>
            <button type="button" className="roapp-tab">Комментарии</button>
          </div>
          <div className="create-side-empty">
            <div style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '28px 12px' }}>
              Здесь пока ничего нет.<br />События появятся после создания заказа.
            </div>
          </div>
          <div className="ticket-comment">
            <input className="glass-input" placeholder="Комментарий…" disabled title="Доступно после создания заказа" />
            <button type="button" className="btn-secondary" disabled>Добавить</button>
          </div>
        </aside>
        </div>

        <div className="roapp-footer">
          <div className="roapp-footer-left">
            <button type="button" className="glass-btn glass-btn-secondary" onClick={() => handleSubmit({ preventDefault() {} }, 'create')}>Создать</button>
            <button type="submit" className="glass-btn glass-btn-primary">Создать и открыть</button>
          </div>
          <div className="roapp-footer-right">
            <span className="roapp-total">Итого: {itemsTotal.toLocaleString('ru-RU')} ₸</span>
            <button type="button" className="glass-btn glass-btn-secondary" onClick={() => handleSubmit({ preventDefault() {} }, 'create_new')}>
              <Plus size={16} /> Сохранить и создать ещё
            </button>
            <button type="button" className="glass-btn glass-btn-ghost" onClick={handleCancel}>Отмена</button>
          </div>
        </div>
      </form>

      {newClientOpen && (
        <div className="ro-modal-backdrop" onMouseDown={() => setNewClientOpen(false)}>
          <div className="ro-modal" onMouseDown={e => e.stopPropagation()}>
            <div className="ro-modal-head">
              <h3>Новый клиент</h3>
              <button type="button" className="icon-btn" onClick={() => setNewClientOpen(false)}><X size={16} /></button>
            </div>
            {newClientError && <div className="glass-error">⚠ {newClientError}</div>}
            <div className="ro-modal-body">
              <label className="glass-label">Имя <span className="ro-req">*</span></label>
              <input className="glass-input" value={newClient.name} autoFocus
                onChange={e => setNewClient(p => ({ ...p, name: e.target.value }))} placeholder="Имя клиента" />
              <label className="glass-label" style={{ marginTop: 10 }}>Фамилия</label>
              <input className="glass-input" value={newClient.surname}
                onChange={e => setNewClient(p => ({ ...p, surname: e.target.value }))} placeholder="Фамилия" />
              <label className="glass-label" style={{ marginTop: 10 }}>Телефон <span className="ro-req">*</span></label>
              <input className="glass-input" value={newClient.phone}
                onChange={e => setNewClient(p => ({ ...p, phone: e.target.value }))} placeholder="+7 700 000 00 00" />
              <label className="glass-label" style={{ marginTop: 10 }}>Телефон 2</label>
              <input className="glass-input" value={newClient.phone2}
                onChange={e => setNewClient(p => ({ ...p, phone2: e.target.value }))} placeholder="Дополнительный телефон" />
              <label className="glass-label" style={{ marginTop: 10 }}>Email</label>
              <input className="glass-input" value={newClient.email}
                onChange={e => setNewClient(p => ({ ...p, email: e.target.value }))} placeholder="необязательно" />
              <label className="glass-label" style={{ marginTop: 10 }}>Адрес</label>
              <input className="glass-input" value={newClient.address}
                onChange={e => setNewClient(p => ({ ...p, address: e.target.value }))} placeholder="необязательно" />
            </div>
            <div className="ro-modal-foot">
              <button type="button" className="glass-btn glass-btn-secondary" onClick={() => setNewClientOpen(false)}>Отмена</button>
              <button type="button" className="glass-btn glass-btn-primary" disabled={savingClient} onClick={saveNewClient}>
                {savingClient ? 'Сохраняем…' : 'Создать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
