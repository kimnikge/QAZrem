import { useState } from 'react';
import { createPortal } from 'react-dom';
import { type Order } from '../api';
import { STATUS_TRANSITIONS, STATUS_LABELS_SHORT, STATUS_CSS } from '../constants';
import { StatusMenu } from './StatusMenu';

export type ColumnKey = 'id' | 'status' | 'priority' | 'deadline' | 'client' | 'device' | 'issue' | 'master' | 'group' | 'cost';

export const defaultColumns: { key: ColumnKey; label: string }[] = [
  { key: 'id', label: '№' }, { key: 'status', label: 'Статус' }, { key: 'priority', label: '⚡' },
  { key: 'deadline', label: 'Срок' }, { key: 'client', label: 'Клиент' }, { key: 'device', label: 'Устройство' },
  { key: 'issue', label: 'Проблема' }, { key: 'master', label: 'Мастер' }, { key: 'group', label: 'Группа' },
  { key: 'cost', label: 'Сумма' },
];

export function loadColumnOrder(): ColumnKey[] {
  try {
    const saved = localStorage.getItem('qazrem_columns');
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      const keys = defaultColumns.map(c => c.key) as string[];
      if (
        Array.isArray(parsed) &&
        parsed.length === keys.length &&
        new Set(parsed).size === keys.length &&
        parsed.every(k => typeof k === 'string' && keys.includes(k))
      ) return parsed as ColumnKey[];
    }
  } catch {}
  return defaultColumns.map(c => c.key);
}

export function saveColumnOrder(order: ColumnKey[]) {
  try { localStorage.setItem('qazrem_columns', JSON.stringify(order)); } catch {}
}

// Сброс порядка колонок: не читаем localStorage (там лежит текущий порядок),
// а удаляем сохранённое значение и возвращаем порядок по умолчанию.
export function resetColumnOrder(): ColumnKey[] {
  try { localStorage.removeItem('qazrem_columns'); } catch {}
  return defaultColumns.map(c => c.key);
}

interface Props {
  orders: Order[];
  compact: boolean;
  colOrder: ColumnKey[];
  dragCol: ColumnKey | null;
  statusDropdownId: number | null;
  canChangeStatus: boolean;
  onColOrderChange: (order: ColumnKey[]) => void;
  onDragColChange: (key: ColumnKey | null) => void;
  onStatusDropdownChange: (id: number | null) => void;
  onStatusChange: (orderId: number, slug: string) => void;
  onRowClick: (order: Order) => void;
  selected?: Set<number>;
  onToggleSelect?: (id: number) => void;
  onToggleSelectAll?: () => void;
}

export function DashboardTable({ orders, compact, colOrder, dragCol, statusDropdownId,
  canChangeStatus, onColOrderChange, onDragColChange, onStatusDropdownChange, onStatusChange, onRowClick,
  selected, onToggleSelect, onToggleSelectAll }: Props) {

  const [copiedImei, setCopiedImei] = useState<number | null>(null);
  // Меню статуса рендерим через portal: .ro-table-wrap{overflow:auto} обрезал его по высоте таблицы.
  const [statusMenuPos, setStatusMenuPos] = useState<{ left: number; top: number } | null>(null);

  function copyImei(e: React.MouseEvent, orderId: number, imei: string) {
    e.stopPropagation();
    navigator.clipboard.writeText(imei).then(() => {
      setCopiedImei(orderId);
      setTimeout(() => setCopiedImei(null), 1500);
    }).catch(() => {});
  }

  const colWidth: Record<ColumnKey, number> = {
    id: 80, status: 132, priority: 44, deadline: 70, client: 152,
    device: 172, issue: 168, master: 110, group: 92, cost: 92,
  };
  function moveColumn(from: ColumnKey, to: ColumnKey) {
    if (!from || !to || from === to) return;
    const no = [...colOrder];
    const fi = no.indexOf(from), ti = no.indexOf(to);
    if (fi < 0 || ti < 0) return;
    no.splice(fi, 1);
    no.splice(ti, 0, from);
    onColOrderChange(no);
    saveColumnOrder(no);
  }

  function startColumnDrag(e: React.MouseEvent, key: ColumnKey) {
    if (e.button !== 0) return;
    e.preventDefault();
    onDragColChange(key);
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mouseup', onUp);
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const th = el?.closest('th') as HTMLElement | null;
      const target = th?.dataset.col as ColumnKey | undefined;
      onDragColChange(null);
      if (target) moveColumn(key, target);
    };
    window.addEventListener('mouseup', onUp);
  }

  function renderCell(key: ColumnKey, o: Order) {
    switch (key) {
      case 'id':
        return <td key={key} className="ro-cell-id" style={{ fontWeight: 600 }}>
          №{o.id}{o.is_overdue && <span className="ro-overdue-dot" title="Просрочен">!</span>}
        </td>;
      case 'status': {
        const available = canChangeStatus ? (STATUS_TRANSITIONS[o.status_slug] || []) : [];
        const isOpen = statusDropdownId === o.id;
        return <td key={key} style={{ position: 'relative' }}>
          <div className="ro-status-wrap">
            <span className={`ro-badge ${STATUS_CSS[o.status_slug]}${available.length > 0 ? ' clickable' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                if (available.length === 0) return;
                if (isOpen) { onStatusDropdownChange(null); return; }
                const rect = e.currentTarget.getBoundingClientRect();
                setStatusMenuPos({ left: rect.left, top: rect.bottom + 4 });
                onStatusDropdownChange(o.id);
              }}>
              {STATUS_LABELS_SHORT[o.status_slug]}{available.length > 0 && <span className="ro-badge-arrow">▾</span>}
            </span>
            <span className="ro-meta-line">{o.created_by_name || ''}{o.created_by_name && o.created_at ? ' · ' : ''}{o.created_at ? new Date(o.created_at).toLocaleDateString() : ''}</span>
          </div>
          {isOpen && available.length > 0 && statusMenuPos && createPortal(
            <div className="status-dropdown status-dropdown-floating"
              style={{ left: statusMenuPos.left, top: statusMenuPos.top }}
              onClick={e => e.stopPropagation()}>
              <StatusMenu currentSlug={o.status_slug} allowedSlugs={available}
                onSelect={slug => onStatusChange(o.id, slug)} />
            </div>,
            document.body
          )}
        </td>;
      }
      case 'priority':
        return <td key={key} style={{ textAlign: 'center' }}>
          {o.priority === 'urgent' && <span className="ro-priority urgent">!</span>}
          {o.priority === 'critical' && <span className="ro-priority critical">!!</span>}
        </td>;
      case 'deadline':
        return <td key={key} className={`ro-cell-date${o.is_overdue ? ' overdue' : ''}`}>
          {o.deadline ? new Date(o.deadline).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) : '—'}
        </td>;
      case 'client':
        return <td key={key}>
          <div className="ro-cell-client">
            <div className="ro-client-name">{o.client_name}</div>
            <div className="ro-client-phone">{o.client_phone}</div>
          </div>
        </td>;
      case 'device':
        return <td key={key} className="ro-cell-device">
          <div className="ro-device-name">{o.brand} {o.model}</div>
          <div className="ro-device-imei" onClick={(e) => copyImei(e, o.id, o.imei || o.serial_number || '')} title="Копировать IMEI / серийный номер">
            {o.imei || o.serial_number || ''}
            {copiedImei === o.id ? <span className="ro-imei-copied">Скопировано</span> : <span className="ro-imei-copy-icon">📋</span>}
          </div>
        </td>;
      case 'issue':
        return <td key={key} className="ro-cell-desc">{o.issue_description}</td>;
      case 'master':
        return <td key={key}>
          <span className={o.master_name ? 'ro-master-name' : 'ro-master-empty'}>{o.master_name || '—'}</span>
        </td>;
      case 'group':
        return <td key={key}>
          <span className={o.group_name ? 'ro-group-tag' : 'ro-group-empty'}>{o.group_name || '—'}</span>
        </td>;
      case 'cost':
        return <td key={key} className="ro-cell-price" style={{ fontWeight: 600 }}>
          {Math.round(Number(o.cost)) > 0 ? `${Math.round(Number(o.cost))} ₸` : '0 ₸'}
        </td>;
      default:
        return <td key={key}></td>;
    }
  }

  return (
    <div className="ro-table-wrap">
      <table className={`ro-table${compact ? ' compact' : ''}`} style={{ tableLayout: 'fixed', width: '100%' }}>
        <colgroup>
          {onToggleSelectAll && <col style={{ width: 40 }} />}
          {colOrder.map(key => <col key={key} style={{ width: colWidth[key] }} />)}
        </colgroup>
        <thead><tr>
          {onToggleSelectAll && (
            <th style={{ paddingLeft: 8 }}>
              <input type="checkbox"
                checked={orders.length > 0 && orders.every(o => selected?.has(o.id))}
                onChange={onToggleSelectAll} title="Выбрать все" />
            </th>
          )}
          {colOrder.map(key => {
            const col = defaultColumns.find(c => c.key === key)!;
            return <th key={key} data-col={key}
              onMouseDown={e => startColumnDrag(e, key)}
              style={{ cursor: 'grab', opacity: dragCol === key ? 0.4 : 1, transition: 'opacity 0.15s' }}
              title="Перетащите чтобы изменить порядок">{col.label}</th>;
          })}
        </tr></thead>
        <tbody>
          {orders.map(o => {
            const priClass = o.priority !== 'normal' ? ` priority-${o.priority}` : '';
            return <tr key={o.id} className={`ro-row${o.is_overdue ? ' overdue' : ''}${priClass}${selected?.has(o.id) ? ' selected' : ''}`}
              onClick={() => onRowClick(o)}>
              {onToggleSelectAll && (
                <td style={{ paddingLeft: 8 }} onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={selected?.has(o.id) ?? false} onChange={() => onToggleSelect?.(o.id)} />
                </td>
              )}
              {colOrder.map(key => renderCell(key, o))}</tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
