import type { Order } from '../api';

interface Props {
  orders: Order[];
  currentUserId?: number;
  currentUserRole?: string;
}

/** Три кликабельных блока сводки — как в ROApp: Мои заказы / Просроченные / Ждут оплаты */
export function OrderSummary({ orders, currentUserId, currentUserRole }: Props) {
  const activeOrders = orders.filter(o => !['completed', 'cancelled'].includes(o.status_slug));
  const overdueOrders = orders.filter(o => o.is_overdue);
  const myOrders = currentUserId
    ? orders.filter(o => o.master_id === currentUserId && !['completed', 'cancelled'].includes(o.status_slug))
    : [];

  // Неоплаченная сумма: cost - discount - сумма фактических платежей (без возвратов).
  // paid_total считает бэкенд в GET /orders.
  const unpaidTotal = orders
    .filter(o => !['completed', 'cancelled'].includes(o.status_slug))
    .reduce((sum, o) => {
      const total = Math.round(Number(o.cost)) - Math.round(Number(o.discount || 0));
      const paid = Math.round(Number(o.paid_total || 0));
      return sum + Math.max(0, total - paid);
    }, 0);

  const formatMoney = (v: number) => {
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace('.0', '')}M ₸`;
    return v.toLocaleString('ru-RU') + ' ₸';
  };

  const cards = [
    ...(currentUserRole === 'master' ? [{
      key: 'my', label: 'Мои заказы', value: `${myOrders.length} заказа`, color: '#1a73e8'
    }] : []),
    { key: 'overdue', label: 'Просроченные', value: `${overdueOrders.length} заказа`, color: '#ef4444' },
    { key: 'unpaid', label: 'Ждут оплаты', value: formatMoney(unpaidTotal), color: '#f59e0b' },
  ];

  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
      {cards.map(c => (
        <div key={c.key} style={{
          background: 'var(--card-bg)', borderRadius: 8, padding: '6px 12px',
          border: '1px solid var(--border)', borderLeft: `3px solid ${c.color}`,
          cursor: 'pointer', display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 150,
        }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: c.color, fontFamily: 'var(--font-mono)' }}>{c.value}</span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 }}>{c.label}</span>
        </div>
      ))}
    </div>
  );
}
