import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Wrench, Package, Search } from 'lucide-react';
import { getParts, assignPartToOrder, deleteOrderPart, getServices, assignServiceToOrder, deleteOrderService, type Part, type Service } from '../api';
import { getLocations, type Location } from '../api/locations';
import { useAuth } from '../context/AuthContext';

type OrderPart = {
  id: number;
  part_id: number;
  part_name: string;
  sku: string;
  quantity_used: number;
  selling_price_at_moment: string;
  location_id: number | null;
  location_name: string | null;
  writeoff_document_id: number | null;
};
type OrderService = {
  service_id: number; service_name: string; quantity: number; price_at_moment: string;
  master_commission_pct_at_moment: number;
  technician_id?: number | null; technician_name?: string | null;
};

interface Props {
  orderId: number;
  initialParts: OrderPart[];
  initialServices: OrderService[];
  onRefresh: () => void;
  onError: (msg: string) => void;
  readOnly?: boolean;
  /** Локация заказа — откуда по умолчанию списывать запчасть */
  orderLocationId?: number | null;
  discount?: number;
}

type SearchItem = { kind: 'service' | 'part'; id: number; name: string; price: number; extra: string };

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

export function OrderPartsSection({ orderId, initialParts, initialServices, onRefresh, onError, readOnly = false, orderLocationId, discount = 0 }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isMaster = user?.role === 'master';
  const canManageParts = isAdmin || isMaster;
  const canRemovePart = isAdmin;
  const canManageServices = isAdmin || isMaster || user?.role === 'reception';

  const [allParts, setAllParts] = useState<Part[]>([]);
  const [allServices, setAllServices] = useState<Service[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    getParts().then(setAllParts).catch(() => {});
    getServices().then(setAllServices).catch(() => {});
    getLocations().then((rows) => setLocations(rows.filter((r) => r.is_stock_location !== false))).catch(() => {});
  }, []);

  // Поиск по каталогу: услуги + запчасти (название, артикул)
  const results = useMemo<SearchItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const services: SearchItem[] = allServices
      .filter((s) => s.name.toLowerCase().includes(q))
      .slice(0, 10)
      .map((s) => ({ kind: 'service', id: s.id, name: s.name, price: Number(s.price), extra: 'Услуга · ' + fmt(Number(s.price)) + ' ₸' }));
    const parts: SearchItem[] = allParts
      .filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q))
      .slice(0, 10)
      .map((p) => ({ kind: 'part', id: p.id, name: p.name, price: Number(p.selling_price), extra: (p.sku ? 'Артикул: ' + p.sku + ' · ' : '') + 'остаток ' + p.quantity + ' шт' }));
    return [...services, ...parts];
  }, [query, allServices, allParts]);

  async function addItem(it: SearchItem) {
    setBusy(it.kind + '-' + it.id);
    try {
      if (it.kind === 'service') {
        await assignServiceToOrder(orderId, it.id, 1);
      } else {
        const loc = orderLocationId || locations[0]?.id;
        await assignPartToOrder(orderId, it.id, 1, loc || undefined);
      }
      setQuery('');
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ошибка добавления');
    } finally {
      setBusy(null);
    }
  }

  async function handleRemovePart(partId: number) {
    if (!confirm('Вернуть запчасть на склад?')) return;
    try { await deleteOrderPart(orderId, partId); onRefresh(); }
    catch (err) { onError(err instanceof Error ? err.message : 'Ошибка возврата'); }
  }

  async function handleRemoveService(serviceId: number) {
    if (!confirm('Удалить услугу из заказа?')) return;
    try { await deleteOrderService(orderId, serviceId); onRefresh(); }
    catch (err) { onError(err instanceof Error ? err.message : 'Ошибка удаления'); }
  }

  const partsSum = initialParts.reduce((s, p) => s + Number(p.selling_price_at_moment) * p.quantity_used, 0);
  const servicesSum = initialServices.reduce((s, x) => s + Number(x.price_at_moment) * x.quantity, 0);
  const subtotal = partsSum + servicesSum;
  const total = Math.max(0, subtotal - discount);
  const hasItems = initialParts.length > 0 || initialServices.length > 0;

  return (
    <div className="ors">
      {!readOnly && (
        <div className="ors-search-wrap">
          <Search size={15} className="ors-search-icon" />
          <input
            className="ors-search"
            placeholder="Наименование, штрихкод, код, артикул или серийный номер"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {results.length > 0 && (
            <div className="ors-suggest">
              {results.map((it) => (
                <button
                  key={it.kind + '-' + it.id}
                  type="button"
                  className="ors-suggest-item"
                  disabled={busy !== null}
                  onClick={() => addItem(it)}
                >
                  {it.kind === 'service' ? <Wrench size={14} /> : <Package size={14} />}
                  <span className="ors-suggest-name">{it.name}</span>
                  <span className="ors-suggest-extra">{it.extra}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasItems ? (
        <>
          <table className="ors-table">
            <thead>
              <tr>
                <th>Наименование</th>
                <th style={{ width: 110 }}>Цена, ₸</th>
                <th style={{ width: 70 }}>Кол-во</th>
                <th style={{ width: 110 }}>Сумма, ₸</th>
                <th style={{ width: 36 }} />
              </tr>
            </thead>
            <tbody>
              {initialServices.map((s) => (
                <tr key={'svc-' + s.service_id}>
                  <td>
                    <div className="ors-name">
                      <Wrench size={15} className="ors-icon-svc" />
                      <div>
                        <div className="ors-title">{s.service_name}</div>
                        <div className="ors-sub">Услуга{s.technician_name ? ' · ' + s.technician_name : ''}</div>
                      </div>
                    </div>
                  </td>
                  <td className="ors-num">{fmt(Number(s.price_at_moment))}</td>
                  <td className="ors-num">{s.quantity} шт</td>
                  <td className="ors-num ors-sum">{fmt(Number(s.price_at_moment) * s.quantity)}</td>
                  <td>
                    {!readOnly && canManageServices && (
                      <button className="ors-del" title="Удалить услугу" onClick={() => handleRemoveService(s.service_id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {initialParts.map((p) => (
                <tr key={'part-' + p.id}>
                  <td>
                    <div className="ors-name">
                      <Package size={15} className="ors-icon-part" />
                      <div>
                        <div className="ors-title">{p.part_name}</div>
                        <div className="ors-sub">
                          {p.sku ? 'Артикул: ' + p.sku : 'Запчасть'}
                          {p.location_name ? ' · ' + p.location_name : ''}
                          {p.writeoff_document_id ? (
                            <> · <Link to={'/warehouse/documents/' + p.writeoff_document_id} style={{ color: 'var(--primary)' }}>документ</Link></>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="ors-num">{fmt(Number(p.selling_price_at_moment))}</td>
                  <td className="ors-num">{p.quantity_used} шт</td>
                  <td className="ors-num ors-sum">{fmt(Number(p.selling_price_at_moment) * p.quantity_used)}</td>
                  <td>
                    {!readOnly && canRemovePart && (
                      <button className="ors-del" title="Вернуть на склад" onClick={() => handleRemovePart(p.id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ors-totals">
            <div><span>Промежуточный итог</span><strong>{fmt(subtotal)} ₸</strong></div>
            <div><span>Итого скидка</span><strong>{discount > 0 ? '−' + fmt(discount) + ' ₸' : '0 ₸'}</strong></div>
            <div className="ors-total-row"><span>Итого</span><strong>{fmt(total)} ₸</strong></div>
          </div>
        </>
      ) : (
        <div className="ors-empty">
          {readOnly ? 'В заказе нет услуг и товаров' : 'Пока ничего не добавлено — начните вводить название услуги или товара в поиск'}
        </div>
      )}

      {!readOnly && !canManageParts && !canManageServices && (
        <div className="ors-empty">Недостаточно прав для изменения состава заказа</div>
      )}
    </div>
  );
}
