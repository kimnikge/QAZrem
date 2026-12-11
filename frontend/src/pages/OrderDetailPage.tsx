import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getOrder, getOrderStatuses, updateOrderStatus, updateOrder, deleteOrder, getSettings, getOrderGroups, getOrderCommissions,
  type OrderDetail, type AvailableStatus, type SettingsData, type OrderGroup, type CommissionResult,
  getOrderEvents, addOrderComment, type OrderEvent } from '../api';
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
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка загрузки'); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [id]);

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

  return (
    <div className="ticket-page">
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
          <button className="btn-icon" onClick={() => navigate(`/print-order/${order.id}`)} title="Печать"><Printer size={18} /></button>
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

      <div className="ticket-layout">
        <div className="ticket-main">
          <div className="roapp-tabs" role="tablist">
            {([
              ['general', 'Общая информация'],
              ['items', 'Работы и товары'],
              ['payments', 'Счета и оплата'],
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
                  <table className="ro-table" style={{ fontSize: 12 }}>
                    <thead><tr><th>Позиция</th><th>Сумма</th><th>Прибыль</th><th>База</th><th>%</th><th>Комиссия</th><th>Правило</th></tr></thead>
                    <tbody>
                      {commissions.lines.map((line, i) => (
                        <tr key={i}>
                          <td>{line.name}</td>
                          <td>{line.amount.toLocaleString('ru-RU')} ₸</td>
                          <td>{line.profit.toLocaleString('ru-RU')} ₸</td>
                          <td>{line.calc_base === 'profit' ? 'прибыль' : 'сумма'}</td>
                          <td>{line.percent}%</td>
                          <td style={{ fontWeight: 600 }}>{line.commission.toLocaleString('ru-RU')} ₸</td>
                          <td style={{ color: 'var(--text-muted)' }}>{line.rule_source}</td>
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
                <OrderPartsSection orderId={order.id} initialParts={order.parts} initialServices={order.services} readOnly={isFinal} onRefresh={load} onError={setError} />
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
                {order.image_url ? (
                  <div style={{ fontSize: 13 }}>
                    <a href={order.image_url} target="_blank" rel="noreferrer">{order.image_url}</a>
                  </div>
                ) : (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                    Файлов нет. Сейчас к заказу можно прикрепить только ссылку на фото устройства (поле «Ссылка на фото»).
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
            {events.filter(e => eventTab === 'all' || e.kind === 'comment').map(e => (
              <div key={e.id} className="ticket-event">
                <div className="ticket-event-head">
                  <span className="ticket-event-kind">
                    {e.kind === 'created' ? 'Создан' : e.kind === 'status' ? String(e.new_value) : e.kind === 'field' ? e.field : e.kind === 'comment' ? 'Комментарий' : 'Позиция'}
                  </span>
                  <span className="ticket-event-time">{new Date(e.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className="ticket-event-body">
                  {e.kind === 'created' && 'Заказ создан'}
                  {e.kind === 'status' && <>Статус → <strong>{e.new_value}</strong>{e.comment ? ` · ${e.comment}` : ''}</>}
                  {e.kind === 'field' && <>Новое значение: <code>{e.new_value}</code></>}
                  {e.kind === 'part_added' && <>Запчасть: {e.new_value}</>}
                  {e.kind === 'part_removed' && <>Удалена: {e.new_value}</>}
                  {e.kind === 'comment' && <em>{e.comment}</em>}
                </div>
                <div className="ticket-event-author">{e.user_name || '—'}</div>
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
        <button type="button" className="btn-secondary" onClick={() => navigate('/')}>К списку</button>
        {canEditOrder && !isFinal && (
          editing ? (
            <button className="btn-primary" onClick={handleSave} disabled={saving}><Save size={16} /> {saving ? 'Сохранение...' : 'Сохранить'}</button>
          ) : (
            <button className="btn-secondary" onClick={() => setEditing(true)}>Редактировать</button>
          )
        )}
        <div className="ticket-total">Итого <strong>{finalTotal.toLocaleString('ru-RU')} ₸</strong></div>
      </div>
    </div>
  );
}
