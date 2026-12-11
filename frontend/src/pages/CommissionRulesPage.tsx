import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  getCommissionRules, createCommissionRule, deleteCommissionRule,
  getCommissionRoleOrder, updateCommissionRoleOrder,
  type CommissionRule, type CommissionRuleInput,
} from '../api/commissions';
import { getAllUsers, getServices, getParts } from '../api';

const ROLE_LABELS: Record<string, string> = { master: 'Мастер', reception: 'Приёмщик', admin: 'Админ' };

const SCOPES: Array<{ value: CommissionRuleInput['scope']; label: string }> = [
  { value: 'global', label: 'Все заказы' },
  { value: 'role', label: 'Роль' },
  { value: 'category', label: 'Категория запчастей' },
  { value: 'service', label: 'Услуга' },
  { value: 'part', label: 'Запчасть' },
];

export function CommissionRulesPage() {
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [users, setUsers] = useState<Array<{ id: number; name: string }>>([]);
  const [services, setServices] = useState<Array<{ id: number; name: string }>>([]);
  const [parts, setParts] = useState<Array<{ id: number; name: string }>>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [roleOrder, setRoleOrder] = useState<string[]>(['master', 'reception', 'admin']);

  const [form, setForm] = useState<CommissionRuleInput>({
    scope: 'global', calc_base: 'amount', percent: 40, per_unit: false, priority: 0,
  });

  async function load() {
    try {
      const [r, u, s, p] = await Promise.all([
        getCommissionRules(), getAllUsers(), getServices(), getParts(),
      ]);
      setRules(r.rules);
      const orderRes = await getCommissionRoleOrder().catch(() => null);
      if (orderRes?.commission_role_order?.length) setRoleOrder(orderRes.commission_role_order);
      setUsers(u.map(x => ({ id: x.id, name: x.name })));
      setServices(s.map(x => ({ id: x.id, name: x.name })));
      setParts(p.map(x => ({ id: x.id, name: x.name })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки');
    }
  }

  useEffect(() => { load(); }, []);

  async function handleCreate() {
    setSaving(true);
    setError('');
    try {
      await createCommissionRule(form);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally { setSaving(false); }
  }

  return (
    <div>
      <div className="page-header"><h2>Правила комиссий</h2></div>
      {error && <div className="glass-error">⚠ {error}</div>}

      <div className="glass-card">
        <div className="glass-card-legend">Порядок ролей в каскаде</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {roleOrder.map((role, index) => (
            <div key={role} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="ro-badge">{ROLE_LABELS[role] || role}</span>
              <button className="btn-icon" disabled={index === 0} title="Выше"
                onClick={() => {
                  const next = [...roleOrder];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  setRoleOrder(next);
                }}>↑</button>
              <button className="btn-icon" disabled={index === roleOrder.length - 1} title="Ниже"
                onClick={() => {
                  const next = [...roleOrder];
                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                  setRoleOrder(next);
                }}>↓</button>
              {index < roleOrder.length - 1 && <span style={{ color: 'var(--text-muted)' }}>→</span>}
            </div>
          ))}
          <button className="btn-secondary" style={{ marginLeft: 12 }}
            onClick={async () => { await updateCommissionRoleOrder(roleOrder); }}>
            Сохранить порядок
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
          Каждая роль берёт процент от остатка базы после предыдущих ролей.
        </div>
      </div>

      <div className="glass-card">
        <div className="glass-card-legend">Новое правило</div>
        <div className="glass-grid glass-grid-3">
          <div>
            <label className="glass-label">Область</label>
            <select className="glass-select" value={form.scope}
              onChange={e => setForm(p => ({ ...p, scope: e.target.value as CommissionRuleInput['scope'], scope_id: null }))}>
              {SCOPES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>

          {form.scope === 'service' && (
            <div>
              <label className="glass-label">Услуга</label>
              <select className="glass-select" value={form.scope_id ?? ''}
                onChange={e => setForm(p => ({ ...p, scope_id: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">— Выберите —</option>
                {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}

          {form.scope === 'part' && (
            <div>
              <label className="glass-label">Запчасть</label>
              <select className="glass-select" value={form.scope_id ?? ''}
                onChange={e => setForm(p => ({ ...p, scope_id: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">— Выберите —</option>
                {parts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}

          {form.scope === 'role' && (
            <div>
              <label className="glass-label">Роль</label>
              <select className="glass-select" value={form.role ?? ''}
                onChange={e => setForm(p => ({ ...p, role: e.target.value || null }))}>
                <option value="">— Любая —</option>
                <option value="master">Мастер</option>
                <option value="reception">Приёмщик</option>
                <option value="admin">Админ</option>
              </select>
            </div>
          )}

          <div>
            <label className="glass-label">Сотрудник</label>
            <select className="glass-select" value={form.user_id ?? ''}
              onChange={e => setForm(p => ({ ...p, user_id: e.target.value ? Number(e.target.value) : null }))}>
              <option value="">— Все —</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>

          <div>
            <label className="glass-label">База расчёта</label>
            <select className="glass-select" value={form.calc_base}
              onChange={e => setForm(p => ({ ...p, calc_base: e.target.value as 'amount' | 'profit' }))}>
              <option value="amount">От суммы</option>
              <option value="profit">От прибыли</option>
            </select>
          </div>

          <div>
            <label className="glass-label">Процент, %</label>
            <input className="glass-input" type="number" min={0} max={100} value={form.percent}
              onChange={e => setForm(p => ({ ...p, percent: Number(e.target.value) }))} />
          </div>

          <div>
            <label className="glass-label">Порог суммы, ₸</label>
            <input className="glass-input" type="number" min={0} placeholder="без порога"
              value={form.min_amount ?? ''}
              onChange={e => setForm(p => ({ ...p, min_amount: e.target.value ? Number(e.target.value) : null }))} />
          </div>

          <div>
            <label className="glass-label">Приоритет</label>
            <input className="glass-input" type="number" value={form.priority}
              onChange={e => setForm(p => ({ ...p, priority: Number(e.target.value) }))} />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', marginTop: 22 }}>
            <input type="checkbox" checked={form.per_unit}
              onChange={e => setForm(p => ({ ...p, per_unit: e.target.checked }))} />
            Процент с единицы × количество
          </label>
        </div>

        <div style={{ marginTop: 12 }}>
          <button className="btn-primary" onClick={handleCreate} disabled={saving}>
            {saving ? 'Сохраняю…' : 'Добавить правило'}
          </button>
        </div>
      </div>

      <div className="glass-card">
        <div className="glass-card-legend">Действующие правила</div>
        {rules.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Правил нет — комиссия считается по старой логике (процент услуги / сотрудника / заказа).</div>
        ) : (
          <table className="ro-table" style={{ fontSize: 13 }}>
            <thead>
              <tr><th>Область</th><th>Объект</th><th>Сотрудник</th><th>База</th><th>%</th><th>Порог</th><th>За единицу</th><th /></tr>
            </thead>
            <tbody>
              {rules.map(r => (
                <tr key={r.id}>
                  <td>{SCOPES.find(s => s.value === r.scope)?.label ?? r.scope}</td>
                  <td>{r.scope_name || r.role || '—'}</td>
                  <td>{r.user_name || 'Все'}</td>
                  <td>{r.calc_base === 'profit' ? 'прибыль' : 'сумма'}</td>
                  <td>{Number(r.percent)}%</td>
                  <td>{r.min_amount ? `${Number(r.min_amount)} ₸` : '—'}</td>
                  <td>{r.per_unit ? 'да' : 'нет'}</td>
                  <td>
                    <button className="btn-icon" title="Удалить"
                      onClick={async () => { await deleteCommissionRule(r.id); load(); }}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
