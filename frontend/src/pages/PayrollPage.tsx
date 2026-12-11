import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { getPayrollBalances, getPayrollLedger, createPayout, type PayrollBalance, type LedgerEntry } from '../api/payroll';

export function PayrollPage() {
  const [rows, setRows] = useState<PayrollBalance[]>([]);
  const [selected, setSelected] = useState<PayrollBalance | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');

  async function load() {
    try {
      const res = await getPayrollBalances();
      setRows(res.balances);
      if (res.balances[0] && !selected) setSelected(res.balances[0]);
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка загрузки'); }
  }

  async function loadLedger(id: number) {
    try { setEntries((await getPayrollLedger(id)).entries); } catch { setEntries([]); }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => { if (selected) loadLedger(selected.employee_id); }, [selected]);

  async function handlePayout() {
    if (!selected) return;
    const value = Number(amount);
    if (!value || value <= 0) { setError('Укажите сумму выплаты'); return; }
    setError('');
    try {
      await createPayout(selected.employee_id, value, comment || undefined);
      setAmount(''); setComment('');
      await load();
      await loadLedger(selected.employee_id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка выплаты'); }
  }

  return (
    <div>
      <div className="page-header"><h2>Зарплата и комиссии</h2></div>
      {error && <div className="glass-error">⚠ {error}</div>}

      <div className="glass-card">
        <div className="glass-card-legend">Балансы сотрудников</div>
        {rows.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            Начислений пока нет. Комиссия начисляется на баланс, когда заказ переходит в «Завершён».
          </div>
        ) : (
          <table className="ro-table" style={{ fontSize: 13 }}>
            <thead><tr><th>Сотрудник</th><th>Начислено</th><th>Выплачено</th><th>Баланс</th><th /></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.employee_id} style={{ cursor: 'pointer' }}
                  onClick={() => setSelected(r)} className={selected?.employee_id === r.employee_id ? 'selected' : ''}>
                  <td>{r.employee_name}</td>
                  <td>{r.accrued.toLocaleString('ru-RU')} ₸</td>
                  <td>{r.paid.toLocaleString('ru-RU')} ₸</td>
                  <td style={{ fontWeight: 600 }}>{r.balance.toLocaleString('ru-RU')} ₸</td>
                  <td>
                    <button className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }}
                      onClick={(e) => { e.stopPropagation(); setSelected(r); }}>
                      <Wallet size={12} /> Выплата
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div className="glass-card">
          <div className="glass-card-legend">Выплата · {selected.employee_name} (баланс {selected.balance.toLocaleString('ru-RU')} ₸)</div>
          <div className="glass-grid glass-grid-3">
            <div>
              <label className="glass-label">Сумма, ₸</label>
              <input className="glass-input" type="number" min={1} value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="glass-label">Комментарий</label>
              <input className="glass-input" value={comment} onChange={e => setComment(e.target.value)} placeholder="необязательно" />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn-primary" onClick={handlePayout}>Провести выплату</button>
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Журнал</div>
            {entries.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Пусто</div>
            ) : (
              <table className="ro-table" style={{ fontSize: 12 }}>
                <thead><tr><th>Дата</th><th>Тип</th><th>Заказ</th><th>Сумма</th><th>Комментарий</th></tr></thead>
                <tbody>
                  {entries.map(e => (
                    <tr key={e.id}>
                      <td>{new Date(e.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                      <td>{e.kind === 'accrual' ? 'Начисление' : e.kind === 'payout' ? 'Выплата' : 'Корректировка'}</td>
                      <td>{e.order_id ? `№${e.order_id}` : '—'}</td>
                      <td style={{ color: Number(e.amount) < 0 ? 'var(--danger)' : 'var(--success)', fontWeight: 600 }}>
                        {Number(e.amount).toLocaleString('ru-RU')} ₸
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{e.comment || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
