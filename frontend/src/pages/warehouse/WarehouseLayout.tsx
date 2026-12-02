import { NavLink, Outlet } from 'react-router-dom';

const tabs = [
  { to: '/warehouse/stock', label: 'Остатки' },
  { to: '/warehouse/receipts', label: 'Оприходования' },
  { to: '/warehouse/writeoffs', label: 'Списания' },
  { to: '/warehouse/transfers', label: 'Перемещения' },
  { to: '/warehouse/supplier-returns', label: 'Возвраты поставщику' },
  { to: '/warehouse/labels', label: 'Этикетки' },
];

export function WarehouseLayout() {
  return (
    <div>
      <div className="ro-tabs" style={{ marginBottom: 16 }}>
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) => `ro-tab${isActive ? ' active' : ''}`}
            style={{ textDecoration: 'none' }}
          >
            {tab.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  );
}
