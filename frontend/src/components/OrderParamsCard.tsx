import type { CreateOrderInput, Location } from '../api';
import { SOURCES } from '../constants';

interface Props {
  form: CreateOrderInput;
  setForm: (updater: (prev: CreateOrderInput) => CreateOrderInput) => void;
  masters: Array<{ id: number; name: string }>;
  locations: Location[];
}

export function OrderParamsCard({ form, setForm, locations }: Props) {
  const today = new Date().toISOString().split('T')[0];

  return (
    <div className="glass-card">
      <div className="glass-card-legend">Параметры заказа</div>
      <div className="glass-grid glass-grid-2">
        <div>
          <label className="glass-label">Откуда узнали о нас *</label>
          <select className="glass-select" value={form.source || ''} onChange={e => setForm(prev => ({ ...prev, source: e.target.value }))} required>
            <option value="" disabled>— Выберите —</option>
            {SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        {locations.length > 0 && (
          <div>
            <label className="glass-label">Локация *</label>
            <select className="glass-select" value={form.location_id || ''} onChange={e => setForm(prev => ({ ...prev, location_id: e.target.value ? Number(e.target.value) : undefined }))} required>
              <option value="" disabled>— Выберите локацию —</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.name}{l.address ? ` (${l.address})` : ''}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="glass-grid glass-grid-3" style={{ marginTop: 8 }}>
        <div>
          <label className="glass-label">Предв. стоимость</label>
          <input className="glass-input" type="number" placeholder="0" value={form.estimated_cost ?? ''} onChange={e => setForm(prev => ({ ...prev, estimated_cost: e.target.value ? Number(e.target.value) : undefined }))} />
        </div>
        <div>
          <label className="glass-label">Скидка</label>
          <input className="glass-input" type="number" placeholder="0" value={form.discount ?? ''} onChange={e => setForm(prev => ({ ...prev, discount: e.target.value ? Number(e.target.value) : undefined }))} />
        </div>
        <div>
          <label className="glass-label">Срок (дедлайн)</label>
          <input className="glass-input" type="date" value={form.deadline || ''} onChange={e => setForm(prev => ({ ...prev, deadline: e.target.value }))} min={today} />
        </div>
      </div>
    </div>
  );
}
