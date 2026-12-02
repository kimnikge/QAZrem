import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, Plus, Wrench, CheckCircle, XCircle, Printer, RefreshCw, ArrowLeft } from 'lucide-react';
import {
  getInventorySheets, createInventorySheet, getInventorySheet, updateSheetStatus,
  updateInventoryItem, getEquipment, createEquipment, deleteEquipment,
  reconcileInventorySheet, getCategories,
  type InventorySheet, type InventoryItem, type Category, type ReconcileItemInput,
} from '../api/warehouse';
import { getLocations, type Location } from '../api/locations';

type Tab = 'sheets' | 'equipment';

export function WarehouseInventoryPage() {
  const [tab, setTab] = useState<Tab>('sheets');
  const [sheets, setSheets] = useState<InventorySheet[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<any>(null);
  const [equipment, setEquipment] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [locations, setLocations] = useState<Location[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [newLocationId, setNewLocationId] = useState<number>(0);
  const [newCategoryId, setNewCategoryId] = useState<number>(0);
  const [newNotes, setNewNotes] = useState('');
  const [resolutions, setResolutions] = useState<Record<number, { resolution_type?: ReconcileItemInput['resolution_type']; location_id?: number; category_id?: number }>>({});
  const navigate = useNavigate();

  // Форма оборудования
  const [showEquipForm, setShowEquipForm] = useState(false);
  const [equipName, setEquipName] = useState('');
  const [equipMasterId, setEquipMasterId] = useState('');
  const [equipQty, setEquipQty] = useState(1);

  useEffect(() => {
    loadData();
  }, [tab]);

  useEffect(() => {
    getLocations().then((rows) => {
      const stock = rows.filter((row) => row.is_stock_location !== false);
      setLocations(stock);
      setNewLocationId((current) => current || stock[0]?.id || 0);
    }).catch(() => {});
    getCategories().then(setCategories).catch(() => {});
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      if (tab === 'sheets') {
        setSheets(await getInventorySheets());
      } else {
        setEquipment(await getEquipment());
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  async function handleCreateSheet() {
    if (!newLocationId) { alert('Выберите склад'); return; }
    setSaving(true);
    try {
      const sheet = await createInventorySheet({
        location_id: newLocationId,
        category_id: newCategoryId || null,
        notes: newNotes || undefined,
      });
      setShowCreate(false);
      setNewNotes(''); setNewCategoryId(0);
      await loadData();
      if (sheet?.id) await openSheet(sheet.id);
    } catch (e: any) { alert(e?.message || 'Ошибка'); }
    finally { setSaving(false); }
  }

  async function handleReconcile() {
    if (!selectedSheet) return;
    if (!confirm('Свести все расхождения? Будут созданы складские документы.')) return;
    setReconciling(true);
    try {
      const items = Object.entries(resolutions)
        .filter(([, value]) => value.resolution_type)
        .map(([itemId, value]) => ({ item_id: Number(itemId), ...value }));
      await reconcileInventorySheet(selectedSheet.id, items);
      setResolutions({});
      await openSheet(selectedSheet.id);
      await loadData();
    } catch (e: any) { alert(e?.message || 'Ошибка сведения'); }
    finally { setReconciling(false); }
  }

  async function openSheet(id: number) {
    try {
      setSelectedSheet(await getInventorySheet(id));
      setResolutions({});
    } catch (e) { console.error(e); }
  }

  async function saveItem(itemId: number, actualQty: number | null) {
    try {
      await updateInventoryItem(itemId, { actual_quantity: actualQty });
      if (selectedSheet) openSheet(selectedSheet.id);
    } catch (e) { console.error(e); }
  }

  async function changeStatus(id: number, status: string) {
    try {
      await updateSheetStatus(id, status);
      await loadData();
      if (selectedSheet?.id === id) openSheet(id);
    } catch (e) { console.error(e); }
  }

  async function addEquipment() {
    if (!equipName.trim() || !equipMasterId) return;
    try {
      await createEquipment({ name: equipName, master_id: Number(equipMasterId), quantity: equipQty });
      setShowEquipForm(false);
      setEquipName(''); setEquipMasterId(''); setEquipQty(1);
      await loadData();
    } catch (e: any) { alert(e?.message || 'Ошибка'); }
  }

  const statusBadge = (s: string) => {
    const colors: Record<string, string> = { draft: '#6b7280', in_progress: '#f59e0b', completed: '#10b981', cancelled: '#ef4444' };
    const labels: Record<string, string> = { draft: 'Черновик', in_progress: 'В процессе', completed: 'Завершена', cancelled: 'Отменена' };
    return <span style={{ background: colors[s] || '#6b7280', color: '#fff', borderRadius: 8, padding: '2px 8px', fontSize: 11, fontWeight: 500 }}>{labels[s] || s}</span>;
  };

  if (loading) return <div className="loading">Загрузка...</div>;

  return (
    <div>
      <div className="page-header">
        <div className="page-title">
          <ClipboardCheck size={24} />
          <h2>Инвентаризация</h2>
        </div>
        {tab === 'sheets' && (
          <button className="btn-primary" onClick={() => setShowCreate(true)} disabled={saving}>
            <Plus size={16} /> Новая ведомость
          </button>
        )}
        {tab === 'equipment' && (
          <button className="btn-primary" onClick={() => setShowEquipForm(true)}>
            <Plus size={16} /> Добавить оборудование
          </button>
        )}
      </div>

      {/* Табы */}
      <div className="ro-tabs" style={{ marginBottom: 16 }}>
        <button className={`ro-tab${tab === 'sheets' ? ' active' : ''}`} onClick={() => { setTab('sheets'); setSelectedSheet(null); }}>
          <ClipboardCheck size={14} /> Ведомости
        </button>
        <button className={`ro-tab${tab === 'equipment' ? ' active' : ''}`} onClick={() => { setTab('equipment'); setSelectedSheet(null); }}>
          <Wrench size={14} /> Оборудование
        </button>
      </div>

      {/* Ведомости */}
      {tab === 'sheets' && !selectedSheet && (
        <div style={{ background: 'var(--card-bg)', borderRadius: 10, border: '1px solid var(--border)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: 'var(--bg)', borderBottom: '2px solid var(--border)' }}>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>ID</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Статус</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Создал</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Дата</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {sheets.map(s => (
                <tr key={s.id} style={{ borderBottom: '1px solid var(--bg)' }}>
                  <td style={{ padding: '10px 16px' }}><strong>#{s.id}</strong></td>
                  <td style={{ padding: '10px 16px' }}>{statusBadge(s.status)}</td>
                  <td style={{ padding: '10px 16px' }}>{s.created_by_name}</td>
                  <td style={{ padding: '10px 16px' }}>{new Date(s.created_at).toLocaleDateString('ru-RU')}</td>
                  <td style={{ padding: '10px 16px', display: 'flex', gap: 6 }}>
                    <button className="btn-primary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openSheet(s.id)}>Открыть</button>
                    {s.status === 'draft' && <button style={{ fontSize: 12, padding: '4px 8px', background: '#f59e0b', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }} onClick={() => changeStatus(s.id, 'in_progress')}>Начать</button>}
                    {s.status === 'in_progress' && <button style={{ fontSize: 12, padding: '4px 8px', background: '#10b981', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }} onClick={() => changeStatus(s.id, 'completed')}>Завершить</button>}
                  </td>
                </tr>
              ))}
              {sheets.length === 0 && <tr><td colSpan={5} style={{ padding: 20, textAlign: 'center', color: '#9ca3af' }}>Нет ведомостей</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Детали ведомости */}
      {tab === 'sheets' && selectedSheet && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <button onClick={() => setSelectedSheet(null)} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontSize: 14 }}>
              <ArrowLeft size={14} style={{ verticalAlign: 'middle' }} /> Назад к списку
            </button>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                #{selectedSheet.id} · {selectedSheet.location_name || 'склад не указан'} · {statusBadge(selectedSheet.status)}
              </span>
              <button className="btn-secondary" onClick={() => navigate(`/warehouse/inventory/${selectedSheet.id}/print`)}>
                <Printer size={14} /> Печать
              </button>
              <button className="btn-primary" onClick={handleReconcile} disabled={reconciling || selectedSheet.reconciled_at}>
                <RefreshCw size={14} /> {selectedSheet.reconciled_at ? 'Сведено' : (reconciling ? 'Сведение...' : 'Свести расхождения')}
              </button>
            </div>
          </div>

          {selectedSheet.summary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 12 }}>
              {[
                { label: 'Позиций', value: selectedSheet.summary.items_count, color: '#1a73e8' },
                { label: 'Посчитано', value: selectedSheet.summary.counted, color: '#10b981' },
                { label: 'Не посчитано', value: selectedSheet.summary.pending, color: '#6b7280' },
                { label: 'Расхождений', value: selectedSheet.summary.discrepancies, color: '#ef4444' },
                { label: 'Излишки', value: selectedSheet.summary.surplus, color: '#f59e0b' },
                { label: 'Недостачи', value: selectedSheet.summary.shortage, color: '#ef4444' },
                { label: 'Нетто', value: selectedSheet.summary.net_discrepancy, color: selectedSheet.summary.net_discrepancy === 0 ? '#10b981' : '#f59e0b' },
              ].map(card => (
                <div key={card.label} style={{ background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{card.label}</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: card.color }}>{card.value}</div>
                </div>
              ))}
            </div>
          )}

          <div style={{ background: 'var(--card-bg)', borderRadius: 10, border: '1px solid var(--border)', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--bg)', borderBottom: '2px solid var(--border)' }}>
                  <th style={{ padding: '10px 12px', textAlign: 'left' }}>Запчасть</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Учёт</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Факт</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Отклонение</th>
                  <th style={{ padding: '10px 12px', textAlign: 'left' }}>Сведение</th>
                  <th style={{ padding: '10px 12px', textAlign: 'left' }}>Документ</th>
                </tr>
              </thead>
              <tbody>
                {selectedSheet.items?.map((item: InventoryItem) => {
                  const disc = (item.actual_quantity ?? item.expected_quantity) - item.expected_quantity;
                  const resolved = !!item.resolution_type;
                  const override = resolutions[item.id] || {};
                  const type = override.resolution_type ?? '';
                  return (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--bg)' }}>
                      <td style={{ padding: '8px 12px' }}>{item.part_name} <code style={{ fontSize: 11 }}>{item.sku}</code></td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>{item.expected_quantity}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                        <input
                          key={`${item.id}-${item.actual_quantity ?? 'null'}`}
                          type="number"
                          defaultValue={item.actual_quantity ?? ''}
                          disabled={!!selectedSheet.reconciled_at}
                          onBlur={e => {
                            const raw = e.target.value.trim();
                            const prev = item.actual_quantity;
                            if (raw === '') {
                              if (prev !== null && prev !== undefined) saveItem(item.id, null);
                              return;
                            }
                            const v = Math.round(Number(raw));
                            if (v !== prev) saveItem(item.id, v);
                          }}
                          style={{ width: 64, padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4, textAlign: 'right' }}
                        />
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', color: disc === 0 ? '#10b981' : disc > 0 ? '#f59e0b' : '#ef4444', fontWeight: 600 }}>
                        {disc > 0 ? '+' : ''}{disc}
                        {disc === 0 ? <CheckCircle size={13} style={{ marginLeft: 3 }} /> : <XCircle size={13} style={{ marginLeft: 3 }} />}
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        {resolved ? (
                          <span style={{ fontSize: 12, color: '#10b981', fontWeight: 600 }}>
                            {({ writeoff: 'Списано', receipt: 'Оприходовано', transfer: 'Перемещено', category_change: 'Смена категории', unknown: 'Неизвестно' } as Record<string, string>)[item.resolution_type!] || item.resolution_type}
                          </span>
                        ) : disc === 0 ? (
                          <span style={{ fontSize: 12, color: '#9ca3af' }}>—</span>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <select
                              value={type}
                              onChange={e => setResolutions(prev => ({ ...prev, [item.id]: { ...prev[item.id], resolution_type: (e.target.value || undefined) as ReconcileItemInput['resolution_type'] } }))}
                              style={{ padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12, background: 'var(--card-bg)' }}
                            >
                              <option value="">Авто ({disc < 0 ? 'списание' : 'оприходование'})</option>
                              <option value="writeoff">Списать</option>
                              <option value="receipt">Оприходовать</option>
                              <option value="transfer">Переместить</option>
                              <option value="category_change">Сменить категорию</option>
                              <option value="unknown">Неизвестно</option>
                            </select>
                            {type === 'transfer' && (
                              <select
                                value={override.location_id || ''}
                                onChange={e => setResolutions(prev => ({ ...prev, [item.id]: { ...prev[item.id], location_id: Number(e.target.value) || undefined } }))}
                                style={{ padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12, background: 'var(--card-bg)' }}
                              >
                                <option value="">Куда переместить</option>
                                {locations.filter(l => l.id !== selectedSheet.location_id).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                              </select>
                            )}
                            {type === 'category_change' && (
                              <select
                                value={override.category_id || ''}
                                onChange={e => setResolutions(prev => ({ ...prev, [item.id]: { ...prev[item.id], category_id: Number(e.target.value) || undefined } }))}
                                style={{ padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12, background: 'var(--card-bg)' }}
                              >
                                <option value="">Новая категория</option>
                                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                              </select>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        {item.resolution_document_id ? (
                          <button
                            onClick={() => navigate(`/warehouse/documents/${item.resolution_document_id}`)}
                            style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontSize: 12 }}
                          >
                            Документ #{item.resolution_document_id}
                          </button>
                        ) : <span style={{ color: '#9ca3af', fontSize: 12 }}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Оборудование */}
      {tab === 'equipment' && (
        <div style={{ background: 'var(--card-bg)', borderRadius: 10, border: '1px solid var(--border)', padding: 16 }}>
          {Array.from(new Set(equipment.map(e => e.master_name))).map(master => (
            <div key={master} style={{ marginBottom: 16 }}>
              <h4 style={{ fontSize: 14, marginBottom: 8 }}>{master}</h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {equipment.filter(e => e.master_name === master).map(eq => (
                  <div key={eq.id} style={{ background: '#f9fafb', borderRadius: 8, padding: '8px 12px', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                    <Wrench size={14} />
                    <span>{eq.name} ×{eq.quantity}</span>
                    <button onClick={async () => { if (confirm('Удалить?')) { await deleteEquipment(eq.id); loadData(); } }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444' }}>
                      <XCircle size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {equipment.length === 0 && <p style={{ color: '#9ca3af', fontSize: 13 }}>Нет оборудования</p>}
        </div>
      )}

      {/* Модалка: новая ведомость */}
      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setShowCreate(false)}>
          <div style={{ background: 'var(--card-bg)', borderRadius: 12, padding: 24, maxWidth: 460, width: '92%' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12 }}>Новая ведомость</h3>
            <label style={{ fontSize: 12, color: '#5f6368' }}>Склад
              <select value={newLocationId || ''} onChange={e => setNewLocationId(Number(e.target.value))}
                style={{ width: '100%', padding: '9px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginTop: 4, marginBottom: 10, background: 'var(--card-bg)' }}>
                {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, color: '#5f6368' }}>Категория (необязательно)
              <select value={newCategoryId || ''} onChange={e => setNewCategoryId(Number(e.target.value) || 0)}
                style={{ width: '100%', padding: '9px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginTop: 4, marginBottom: 10, background: 'var(--card-bg)' }}>
                <option value="">Все категории</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, color: '#5f6368' }}>Комментарий
              <input value={newNotes} onChange={e => setNewNotes(e.target.value)} placeholder="Например: плановая инвентаризация"
                style={{ width: '100%', padding: '9px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginTop: 4, marginBottom: 14 }} />
            </label>
            <button className="btn-primary" onClick={handleCreateSheet} disabled={saving} style={{ width: '100%' }}>
              {saving ? 'Создание...' : 'Создать ведомость'}
            </button>
          </div>
        </div>
      )}

      {/* Модалка: добавить оборудование */}
      {showEquipForm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setShowEquipForm(false)}>
          <div style={{ background: '#fff', borderRadius: 12, padding: 24, maxWidth: 400, width: '90%' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12 }}>Добавить оборудование</h3>
            <input value={equipName} onChange={e => setEquipName(e.target.value)} placeholder="Название (например: Паяльник)" style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginBottom: 8 }} />
            <input value={equipMasterId} onChange={e => setEquipMasterId(e.target.value)} placeholder="ID мастера" type="number" style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginBottom: 8 }} />
            <input value={equipQty} onChange={e => setEquipQty(Math.round(Number(e.target.value)))} placeholder="Количество" type="number" style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 14, marginBottom: 12 }} />
            <button className="btn-primary" onClick={addEquipment} style={{ width: '100%' }}>Добавить</button>
          </div>
        </div>
      )}
    </div>
  );
}
