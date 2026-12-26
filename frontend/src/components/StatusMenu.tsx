import { STATUS_GROUPS, STATUS_LABELS, STATUS_LABELS_SHORT, STATUS_CSS } from '../constants';

interface Props {
  currentSlug: string;
  /** Статусы, в которые реально можно перейти (STATUS_TRANSITIONS или ответ GET /orders/:id/statuses). */
  allowedSlugs: readonly string[];
  onSelect: (slug: string) => void;
  busy?: boolean;
}

/**
 * Меню смены статуса в стиле ROApp: статусы сгруппированы по смыслу,
 * а переходы, запрещённые логикой (STATUS_TRANSITIONS), показаны, но отключены.
 */
export function StatusMenu({ currentSlug, allowedSlugs, onSelect, busy = false }: Props) {
  const allowed = new Set(allowedSlugs);
  const hasAllowed = allowedSlugs.some(slug => slug !== currentSlug && slug !== '');

  return (
    <div className="status-menu" role="menu" aria-label="Сменить статус">
      {!hasAllowed && <div className="status-menu-empty">Нет доступных переходов</div>}
      {STATUS_GROUPS.map(group => {
        const slugs = group.slugs.filter(slug => slug !== currentSlug);
        if (slugs.length === 0) return null;
        return (
          <div className="status-menu-group" key={group.key}>
            <div className="status-menu-group-title">{group.label}</div>
            <div className="status-menu-options">
              {slugs.map(slug => {
                const canSelect = allowed.has(slug) && !busy;
                const label = STATUS_LABELS[slug] || slug;
                return (
                  <button
                    key={slug}
                    type="button"
                    role="menuitem"
                    className={`status-menu-option ro-badge ${STATUS_CSS[slug] || ''}`}
                    disabled={!canSelect}
                    aria-disabled={!canSelect}
                    title={canSelect ? label : `Переход в статус «${label}» недоступен`}
                    onClick={e => { e.stopPropagation(); if (canSelect) onSelect(slug); }}
                  >
                    {STATUS_LABELS_SHORT[slug] || label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
