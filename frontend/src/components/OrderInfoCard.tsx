import { useEffect, useState } from 'react';
import type { OrderDetail, OrderGroup } from '../api';
import { getCatalogDirectory } from '../api';
import { STATUS_LABELS } from '../constants';

interface Props {
  order: OrderDetail;
  editing: boolean;
  editCost: string; onEditCost: (v: string) => void;
  editDiscount: string; onEditDiscount: (v: string) => void;
  editDiagnosis: string; onEditDiagnosis: (v: string) => void;
  editComment: string; onEditComment: (v: string) => void;
  editGroupId: string; onEditGroupId: (v: string) => void;
  groups: OrderGroup[];
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ro-info-line">
      <span>{label}</span>
      <div className="ro-info-value">{children}</div>
    </div>
  );
}

export function OrderInfoCard({ order, editing, editCost, onEditCost, editDiscount, onEditDiscount,
  editDiagnosis, onEditDiagnosis, editComment, onEditComment, editGroupId, onEditGroupId, groups }: Props) {

  const finalCost = Math.max(0, Math.round(Number(order.cost)) - Math.round(Number(order.discount)));
  const totalPaid = order.payments
    .filter(p => !p.refunded_at)
    .reduce((s, p) => s + Math.round(Number(p.amount)), 0);
  const remaining = finalCost - totalPaid;

  // Группа устройства — из справочника каталога (по бренду и модели)
  const [deviceGroup, setDeviceGroup] = useState('');
  useEffect(() => {
    let alive = true;
    getCatalogDirectory()
      .then((d) => {
        if (!alive) return;
        const row = d.models.find((m) => m.brand === order.brand && m.model === order.model);
        if (row?.group_name) setDeviceGroup(row.group_name);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [order.brand, order.model]);

  const inputStyle = { width: '100%', padding: '5px 9px', border: '1px solid var(--border)', borderRadius: 7, fontSize: 13 };

  return (
    <div className="detail-card ro-info">
      <div className="ro-info-top">
        <span className="ro-info-top-label">Исполнитель</span>
        <span className="ro-info-avatar">{(order.master_name || '—').trim().slice(0, 1)}</span>
        <span className="ro-info-top-name">{order.master_name || 'Не назначен'}</span>
      </div>

      <div className="ro-info-h">Клиент</div>
      <div className="ro-info-box">
        <div className="ro-info-name">{order.client_name}</div>
        <Line label="Мобильный"><b>{order.client_phone}</b></Line>
        <Line label="Менеджер"><b>{order.master_name || '—'}</b></Line>
        <Line label="Тип"><b>{order.order_type === 'warranty' ? 'По гарантии' : 'Платный'}</b></Line>
      </div>

      <div className="ro-info-h">Откуда узнали о нас</div>
      <div className="ro-info-box">
        <Line label="Источник"><b>{order.source || '—'}</b></Line>
      </div>

      <div className="ro-info-h">Изделие и неисправности</div>
      <div className="ro-info-box">
        <div className="ro-info-device">
          {deviceGroup ? <span className="ro-info-group">{deviceGroup} </span> : null}
          {order.brand} {order.model}
        </div>
        {(order.imei || order.serial_number) && (
          <Line label={order.imei ? 'IMEI' : 'Серийный номер'}><b>{order.imei || order.serial_number}</b></Line>
        )}
        {order.imei && order.serial_number && <Line label="Серийный номер"><b>{order.serial_number}</b></Line>}
        {order.color && <Line label="Цвет"><b>{order.color}</b></Line>}
        {order.condition && <Line label="Состояние"><b>{order.condition}</b></Line>}
        {order.completeness && <Line label="Комплектация"><span className="ro-info-text">{order.completeness}</span></Line>}
        {order.appearance && <Line label="Внешний вид"><span className="ro-info-text">{order.appearance}</span></Line>}
        {order.password && <Line label="Пароль"><b>{order.password}</b></Line>}
        {order.face_id && <Line label="Face ID"><b>Да</b></Line>}
      </div>

      {order.image_url && (
        <div style={{ marginTop: 8 }}>
          <img src={order.image_url} alt="Фото устройства" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)' }} />
        </div>
      )}

      <div className="ro-info-h">Неисправность</div>
      <div className="ro-info-box ro-info-text">{order.issue_description || '—'}</div>

      <div className="ro-info-h">Параметры</div>
      <div className="ro-info-box">
        {editing ? (
          <>
            <label className="ro-info-editlabel">Диагноз</label>
            <input style={inputStyle} value={editDiagnosis} onChange={e => onEditDiagnosis(e.target.value)} />
            <label className="ro-info-editlabel">Группа</label>
            <select style={inputStyle} value={editGroupId} onChange={e => onEditGroupId(e.target.value)}>
              <option value="">— Без группы —</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <label className="ro-info-editlabel">Комментарий</label>
            <input style={inputStyle} value={editComment} onChange={e => onEditComment(e.target.value)} />
          </>
        ) : (
          <>
            {order.diagnosis && <Line label="Диагноз"><span className="ro-info-text">{order.diagnosis}</span></Line>}
            <Line label="Группа"><b>{order.group_name || '—'}</b></Line>
            <Line label="Статус"><b>{STATUS_LABELS[order.status_slug]}</b></Line>
            <Line label="Локация"><b>{order.location_name || '—'}</b></Line>
            {order.internal_comment && <Line label="Комментарий"><span className="ro-info-text">{order.internal_comment}</span></Line>}
            {order.manager_notes && <Line label="Заметки"><span className="ro-info-text">{order.manager_notes}</span></Line>}
          </>
        )}
      </div>

      <div className="ro-info-h">Финансы</div>
      <div className="ro-info-box">
        {editing ? (
          <>
            <label className="ro-info-editlabel">Стоимость</label>
            <input style={{ ...inputStyle, textAlign: 'right' }} type="number" value={editCost} onChange={e => onEditCost(e.target.value)} />
            <label className="ro-info-editlabel">Скидка</label>
            <input style={{ ...inputStyle, textAlign: 'right' }} type="number" value={editDiscount} onChange={e => onEditDiscount(e.target.value)} />
          </>
        ) : (
          <>
            <Line label="Стоимость"><b>{Math.round(Number(order.cost)).toLocaleString('ru-RU')} ₸</b></Line>
            {Math.round(Number(order.discount)) > 0 && <Line label="Скидка"><b style={{ color: '#ef4444' }}>−{Math.round(Number(order.discount)).toLocaleString('ru-RU')} ₸</b></Line>}
          </>
        )}
        <Line label="Итого"><b className="ro-info-total">{finalCost.toLocaleString('ru-RU')} ₸</b></Line>
        <Line label="Предоплата"><b>{Math.round(Number(order.prepaid)).toLocaleString('ru-RU')} ₸</b></Line>
        <Line label="Оплачено всего"><b>{totalPaid.toLocaleString('ru-RU')} ₸</b></Line>
        {remaining > 0 ? (
          <Line label="Остаток"><b style={{ color: '#ef4444' }}>{remaining.toLocaleString('ru-RU')} ₸</b></Line>
        ) : (
          <Line label="Остаток"><b style={{ color: '#22c55e' }}>0 ₸ ✓</b></Line>
        )}
      </div>
    </div>
  );
}
