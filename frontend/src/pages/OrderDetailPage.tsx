import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, RefreshCw, Save, Trash2, Wrench, Banknote, MessageSquare, CheckCircle2, Package } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getOrder, getOrderStatuses, updateOrderStatus, updateOrder, deleteOrder, getSettings, getOrderGroups, getOrderCommissions,
  type OrderDetail, type AvailableStatus, type SettingsData, type OrderGroup, type CommissionResult,
  getOrderEvents, addOrderComment, type OrderEvent,
  getOrderFiles, uploadOrderFile, deleteOrderFile, orderFileUrl, type OrderFile,
  getPrintTemplates, type PrintTemplateListItem } from '../api';
import { OrderInfoCard } from '../components/OrderInfoCard';
import { OrderPaymentsCard } from '../components/OrderPaymentsCard';
import { OrderPartsSection } from '../components/OrderPartsSection';
import { OrderReservationsSection } from '../components/OrderReservationsSection';
import { STATUS_LABELS } from '../constants';
import { buildOrderPatchBody } from '../utils';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Мастер и админ редактируют заказ; приёмщик — только просмотр и оплата.
  const canEditOrder = user?.role === 'admin' || user?.role === 'master';
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [availableStatuses, setAvailableStatuses] = useState<AvailableStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editCost, setEditCost] = useState('');
  const [editDiscount, setEditDiscount] = useState('');
  const [editDiagnosis, setEditDiagnosis] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editGroupId, setEditGroupId] = useState('');
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [groups, setGroups] = useState<OrderGroup[]>([]);
  const [commissions, setCommissions] = useState<CommissionResult | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [eventTab, setEventTab] = useState<'all' | 'comments'>('all');
  const [commentText, setCommentText] = useState('');
  const [tab, setTab] = useState<'general' | 'items' | 'payments' | 'files'>('general');
  const [statusMenu, setStatusMenu] = useState(false);
  const [actionsMenu, setActionsMenu] = useState(false);
  const [printMenu, setPrintMenu] = useState(false);
  const [files, setFiles] = useState<OrderFile[]>([]);
  const [templates, setTemplates] = useState<PrintTemplateListItem[]>([]);
  const [uploading, setUploading] = useState(false);

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      const [o, s] = await Promise.all([getOrder(Number(id)), getOrderStatuses(Number(id))]);
      setOrder(o); setAvailableStatuses(s.available);
      setEditCost(String(Math.round(Number(o.cost))));
      setEditDiscount(String(Math.round(Number(o.discount))));
      setEditDiagnosis(o.diagnosis || ''); setEditComment(o.internal_comment || '');
      setEditGroupId(o.group_id ? String(o.group_id) : '');
      getSettings().then(setSettings).catch(() => {});
      getOrderGroups().then(setGroups).catch(() => {});
      getOrderCommissions(Number(id)).then(setCommissions).catch(() => {});
      getOrderEvents(Number(id)).then(r => setEvents(r.events)).catch(() => {});
      getOrderFiles(Number(id)).then(r => setFiles(r.files)).catch(() => {});
      getPrintTemplates().then(setTemplates).catch(() => {});
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка загрузки'); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  async function handleSave() {
    if (!order) return;
    setSaving(true);
    try {
      const body = buildOrderPatchBody(order, { editCost, editDiscount, editDiagnosis, editComment, editGroupId });
      if (Object.keys(body).length > 0) {
        await updateOrder(Number(id), body);
      }
      setEditing(false); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка сохранения'); }
    finally { setSaving(false); }
  }

  async function handleStatusChange(slug: string) {
    // Проверка: нельзя выдать неоплаченный заказ
    if (slug === 'completed' && order) {
      const finalCost = Math.max(0, Math.round(Number(order.cost)) - Math.round(Number(order.discount)));
      const totalPaid = order.payments
        .filter(p => !p.refunded_at)
        .reduce((s, p) => s + Math.round(Number(p.amount)), 0);
      if (totalPaid < finalCost) {
        setError(`Нельзя выдать заказ: не полностью оплачен (оплачено ${totalPaid} из ${finalCost} ₸). Примите оплату ниже.`);
        // Прокрутка к блоку оплаты
        const paymentCard = document.querySelector('.detail-card .order-payments-card');
        if (paymentCard) paymentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    try { await updateOrderStatus(Number(id), slug); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Ошибка смены статуса'); }
  }

  async function handleDelete() {
    if (!order) return;
    if (!window.confirm(`Удалить заказ №${order.id}? Действие необратимо: заказ, его позиции и история будут стёрты.`)) return;
    try { await deleteOrder(Number(id)); navigate('/'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Ошибка удаления'); }
  }

  if (loading) return <div className="loading">Загрузка...</div>;
  if (error) return <div className="error-message">{error}</div>;
  if (!order) return <div className="error-message">Заказ не найден</div>;
  const isFinal = order.status_slug === 'completed' || order.status_slug === 'cancelled';
  const statusLabel = STATUS_LABELS[order.status_slug] || order.status_name;
  const finalTotal = Math.max(0, Math.round(Number(order.cost)) - Math.round(Number(order.discount)));
  const paidTotal = order.payments.filter(p => !p.refunded_at).reduce((sum, p) => sum + Math.round(Number(p.amount)), 0);

  // Лента событий как в ROApp: сгруппирована по датам
  const eventGroups = (() => {
    const visible = events.filter(e => eventTab === 'all' || e.kind === 'comment');
    const groups: Array<{ date: string; items: OrderEvent[] }> = [];
    for (const e of visible) {
      const date = new Date(e.created_at).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' });
      const last = groups[groups.length - 1];
      if (last && last.date === date) last.items.push(e);
      else groups.push({ date, items: [e] });
    }
    return groups;
  })();

  return (
    <div className="ticket-page order-panel">
      <div className="page-header ticket-head">
        <Link to="/" className="btn-icon" title="К списку заказов"><ArrowLeft size={20} /></Link>
        <h2 style={{ margin: 0 }}>Заказ №{order.id}</h2>

        <div className="ticket-status" onClick={() => setStatusMenu(v => !v)}>
          <span className="ro-badge">{statusLabel} <span style={{ opacity: 0.6 }}>▾</span></span>
          {statusMenu && canEditOrder && availableStatuses.length > 0 && (
            <div className="ticket-menu" onClick={e => e.stopPropagation()}>
              {availableStatuses.map(s => (
                <button key={s.slug} className="ticket-menu-item"
                  onClick={() => { setStatusMenu(false); handleStatusChange(s.slug); }}>
                  {STATUS_LABELS[s.slug] || s.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ticket-actions">
          <div className="ticket-status" onClick={() => setPrintMenu(v => !v)}>
            <button className="btn-icon" title="Печать"><Printer size={18} /></button>
            {printMenu && (
              <div className="ticket-menu" onClick={e => e.stopPropagation()}>
                <button className="ticket-menu-item" onClick={() => { setPrintMenu(false); navigate(`/print-order/${order.id}`); }}>
                  Печать (по умолчанию)
                </button>
                {templates.map(t => (
                  <button key={t.id} className="ticket-menu-item"
                    onClick={() => { setPrintMenu(false); navigate(`/print-order/${order.id}?template=${t.id}`); }}>
                    {t.name} · {t.lang.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="ticket-status" onClick={() => setActionsMenu(v => !v)}>
            <button className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>Действия ▾</button>
            {actionsMenu && (
              <div className="ticket-menu" onClick={e => e.stopPropagation()}>
                <button className="ticket-menu-item" onClick={() => { setActionsMenu(false); load(); }}>Обновить</button>
                {canEditOrder && !isFinal && (
                  <button className="ticket-menu-item" onClick={() => { setActionsMenu(false); setEditing(true); }}>Редактировать</button>
                )}
                {user?.role === 'admin' && (
                  <button className="ticket-menu-item danger" onClick={() => { setActionsMenu(false); handleDelete(); }}>Удалить заказ</button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {canEditOrder && availableStatuses.length > 0 && !isFinal && (
        <div className="ticket-statusbar">
          <span className="ticket-statusbar-label">Перевести в:</span>
          {availableStatuses.map(s => (
            <button key={s.slug} className="btn-status" onClick={() => handleStatusChange(s.slug)}>
              {STATUS_LABELS[s.slug] || s.name}
            </button>
          ))}
        </div>
      )}

      <div className="ticket-layout">
        <div className="ticket-main">
          <div className="roapp-tabs" role="tablist">
            {([
              ['general', 'Информация о заказе'],
              ['items', 'Услуги и товары'],
              ['payments', 'Счета и платежи'],
              ['files', 'Файлы'],
            ] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key}
                className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
            ))}
          </div>

          {tab === 'general' && (
            <div className="detail-grid">
              <OrderInfoCard order={order} editing={editing}
                editCost={editCost} onEditCost={setEditCost} editDiscount={editDiscount} onEditDiscount={setEditDiscount}
                editDiagnosis={editDiagnosis} onEditDiagnosis={setEditDiagnosis} editComment={editComment} onEditComment={setEditComment}
                editGroupId={editGroupId} onEditGroupId={setEditGroupId} groups={groups} />

              {commissions && commissions.lines.length > 0 && (
                <div className="detail-card">
                  <h3 className="detail-card-title">Комиссии по заказу</h3>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 10 }}>
                    {commissions.by_employee.map(e => (
                      <div key={String(e.employee_id)} style={{ fontSize: 14 }}>
                        <strong>{e.employee_name || 'Без сотрудника'}</strong>
                        <span style={{ color: 'var(--text-muted)' }}> · {e.total.toLocaleString('ru-RU')} ₸</span>
                      </div>
                    ))}
                    <div style={{ marginLeft: 'auto', fontWeight: 600 }}>Итого: {commissions.total.toLocaleString('ru-RU')} ₸</div>
                  </div>
                  <table className="ro-table ro-comm-table" style={{ fontSize: 12 }}>
                    <thead><tr><th>Позиция</th><th>Сумма</th><th>%</th><th>Комиссия</th></tr></thead>
                    <tbody>
                      {commissions.lines.map((line, i) => (
                        <tr key={i}>
                          <td>
                            <div>{line.name}</div>
                            <div className="ro-comm-sub">
                              прибыль {line.profit.toLocaleString('ru-RU')} ₸ · база: {line.calc_base === 'profit' ? 'прибыль' : 'сумма'}
                              {line.rule_source ? ` · ${line.rule_source}` : ''}
                              {line.chain.length > 0 ? ` · ${line.chain.map(s => `${s.role} ${s.percent}%→${s.commission}`).join(' · ')}` : ''}
                            </div>
                          </td>
                          <td className="ro-comm-num">{line.amount.toLocaleString('ru-RU')} ₸</td>
                          <td className="ro-comm-num">{line.percent}%</td>
                          <td className="ro-comm-num" style={{ fontWeight: 600 }}>{line.commission.toLocaleString('ru-RU')} ₸</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'items' && (
            <div className="detail-grid">
              <div className="detail-card">
                <OrderPartsSection orderId={order.id} initialParts={order.parts} initialServices={order.services} readOnly={isFinal} onRefresh={load} onError={setError} orderLocationId={order.location_id} discount={Number(order.discount) || 0} />
              </div>
              <div className="detail-card">
                <OrderReservationsSection orderId={order.id} readOnly={isFinal} />
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div className="detail-grid">
              {order.status_slug === 'ready' ? (
                <div className="detail-card" style={{ border: '2px solid #22c55e', background: '#f0fdf4' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <span style={{ fontSize: 20 }}>💰</span>
                    <div>
                      <h3 style={{ margin: 0, color: '#166534' }}>Клиент забирает устройство — примите оплату</h3>
                      <p style={{ margin: '2px 0 0', fontSize: 13, color: '#166534' }}>Разбейте сумму по кассам и проведите платёж</p>
                    </div>
                  </div>
                  <OrderPaymentsCard order={order} settings={settings} userRole={user?.role} onRefresh={load} onError={setError} />
                </div>
              ) : (
                <OrderPaymentsCard order={order} settings={settings} userRole={user?.role} onRefresh={load} onError={setError} />
              )}
            </div>
          )}

          {tab === 'files' && (
            <div className="detail-grid">
              <div className="detail-card">
                <h3 className="detail-card-title">Файлы</h3>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
                  <input type="file" disabled={uploading}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > 5 * 1024 * 1024) { setError('Файл больше 5 МБ'); return; }
                      setUploading(true);
                      try {
                        const data = await new Promise<string>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
                          reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
                          reader.readAsDataURL(file);
                        });
                        await uploadOrderFile(Number(id), { name: file.name, mime: file.type || 'application/octet-stream', data });
                        const fresh = await getOrderFiles(Number(id)).catch(() => null);
                        if (fresh) setFiles(fresh.files);
                        const ev = await getOrderEvents(Number(id)).catch(() => null);
                        if (ev) setEvents(ev.events);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Ошибка загрузки');
                      } finally {
                        setUploading(false);
                        e.target.value = '';
                      }
                    }} />
                  {uploading && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Загружаю…</span>}
                </div>
                {files.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Файлов нет. До 5 МБ на файл.</div>
                ) : (
                  <table className="ro-table" style={{ fontSize: 13 }}>
                    <thead><tr><th>Файл</th><th>Размер</th><th>Кто</th><th>Когда</th><th /></tr></thead>
                    <tbody>
                      {files.map(f => (
                        <tr key={f.id}>
                          <td style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {f.mime_type.startsWith('image/') && (
                              <img src={orderFileUrl(Number(id), f.id)} alt={f.file_name}
                                style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }} />
                            )}
                            <a href={orderFileUrl(Number(id), f.id)} target="_blank" rel="noreferrer">{f.file_name}</a>
                          </td>
                          <td>{Math.round(f.size_bytes / 1024)} КБ</td>
                          <td>{f.uploaded_by_name || '—'}</td>
                          <td>{new Date(f.created_at).toLocaleDateString('ru-RU')}</td>
                          <td>
                            <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }}
                              onClick={async () => {
                                if (!window.confirm('Удалить файл?')) return;
                                await deleteOrderFile(Number(id), f.id);
                                const fresh = await getOrderFiles(Number(id)).catch(() => null);
                                if (fresh) setFiles(fresh.files);
                              }}>Удалить</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {order.image_url && (
                  <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
                    Ссылка на фото устройства: <a href={order.image_url} target="_blank" rel="noreferrer">{order.image_url}</a>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="ticket-side">
          <div className="ticket-side-tabs">
            <button type="button" className={eventTab === 'all' ? 'roapp-tab active' : 'roapp-tab'} onClick={() => setEventTab('all')}>Все события</button>
            <button type="button" className={eventTab === 'comments' ? 'roapp-tab active' : 'roapp-tab'} onClick={() => setEventTab('comments')}>Комментарии</button>
          </div>

          <div className="ticket-timeline">
            {eventGroups.map(group => (
              <div key={group.date} className="ticket-day">
                <div className="ticket-day-title">{group.date}</div>
                {group.items.map(e => (
                  <div key={e.id} className="ticket-ev">
                    <span className={`ticket-ev-dot ${e.kind}`} />
                    <div className="ticket-ev-body">
                      <div className="ticket-ev-row">
                        <span className={`ticket-ev-badge ${e.kind}`}>
                          {e.kind === 'status' && <CheckCircle2 size={12} />}
                          {e.kind === 'created' && <CheckCircle2 size={12} />}
                          {e.kind === 'field' && <Wrench size={12} />}
                          {e.kind === 'part_added' && <Package size={12} />}
                          {e.kind === 'part_removed' && <Package size={12} />}
                          {e.kind === 'service_added' && <Wrench size={12} />}
                          {e.kind === 'service_removed' && <Wrench size={12} />}
                          {e.kind === 'sum_changed' && <Banknote size={12} />}
                          {e.kind === 'comment' && <MessageSquare size={12} />}
                          {e.kind === 'created' ? 'Создан'
                            : e.kind === 'status' ? (STATUS_LABELS[String(e.new_value)] || String(e.new_value))
                            : e.kind === 'field' ? 'Изменено'
                            : e.kind === 'comment' ? 'Комментарий'
                            : e.kind === 'part_added' ? 'Запчасть добавлена'
                            : e.kind === 'part_removed' ? 'Запчасть убрана'
                            : e.kind === 'service_added' ? 'Работа добавлена'
                            : e.kind === 'service_removed' ? 'Работа убрана'
                            : e.kind === 'sum_changed' ? 'Сумма изменена'
                            : 'Событие'}
                        </span>
                        <span className="ticket-ev-time">
                          {new Date(e.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="ticket-ev-text">
                        {e.kind === 'created' && `Платный от ${e.user_name || '—'}`}
                        {e.kind === 'status' && <>{e.comment ? e.comment : `Статус → ${e.new_value}`}</>}
                        {e.kind === 'field' && <>{e.field}: <code>{e.new_value}</code></>}
                        {e.kind === 'part_added' && <>{e.new_value}</>}
                        {e.kind === 'part_removed' && <>{e.new_value}</>}
                        {e.kind === 'service_added' && <>{e.new_value}</>}
                        {e.kind === 'service_removed' && <>{e.new_value}</>}
                        {e.kind === 'sum_changed' && <>{e.old_value || '0'} ₸ → <strong>{e.new_value} ₸</strong></>}
                        {e.kind === 'comment' && <em>{e.comment}</em>}
                      </div>
                      {e.kind !== 'comment' && (
                        <div className="ticket-ev-meta">{order.brand} {order.model}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ))}
            {events.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Пока пусто</div>}
          </div>

          <div className="ticket-comment">
            <input className="glass-input" placeholder="Комментарий…" value={commentText}
              onChange={e => setCommentText(e.target.value)} />
            <button type="button" className="btn-secondary" disabled={commentText.trim().length === 0}
              onClick={async () => {
                await addOrderComment(Number(id), commentText.trim());
                setCommentText('');
                const fresh = await getOrderEvents(Number(id)).catch(() => null);
                if (fresh) setEvents(fresh.events);
              }}>Добавить</button>
          </div>
        </aside>
      </div>

      <div className="ticket-footer">
        {editing ? (
          <>
            <button type="button" className="btn-primary" disabled={saving}
              onClick={async () => { await handleSave(); navigate('/'); }}>
              {saving ? 'Сохранение...' : 'Сохранить и закрыть'}
            </button>
            <button type="button" className="btn-secondary" onClick={handleSave} disabled={saving}>
              <Save size={16} /> Сохранить
            </button>
          </>
        ) : (
          <>
            {canEditOrder && !isFinal && (
              <button type="button" className="btn-primary" onClick={() => setEditing(true)}>Редактировать</button>
            )}
            <button type="button" className="btn-secondary" onClick={() => navigate('/')}>К списку</button>
          </>
        )}
        <div className="ticket-total">
          <div>Оплачено <strong>{paidTotal.toLocaleString('ru-RU')} ₸</strong></div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Итого {finalTotal.toLocaleString('ru-RU')} ₸</div>
        </div>
      </div>
    </div>
  );
}
