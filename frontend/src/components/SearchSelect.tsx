import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';

export type SearchOption = {
  value: number;
  label: string;
  meta?: string;
  disabled?: boolean;
};

interface Props {
  options: SearchOption[];
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Открыть список сразу после появления (кнопка «Добавить» уже нажата). */
  defaultOpen?: boolean;
  onSelect: (value: number) => void;
}

/**
 * Кастомный выпадающий список вместо нативного <select>.
 * Одинаково работает в Safari/Chrome/Firefox, не растягивается на весь экран
 * и позволяет искать по длинному списку запчастей.
 */
export function SearchSelect({ options, placeholder, searchPlaceholder = 'Поиск...', emptyText = 'Ничего не найдено', defaultOpen = false, onSelect }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => (o.label + ' ' + (o.meta || '')).toLowerCase().includes(q));
  }, [options, query]);

  function choose(option: SearchOption) {
    if (option.disabled) return;
    onSelect(option.value);
    setOpen(false);
    setQuery('');
  }

  return (
    <div ref={rootRef} style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        className="glass-select"
        onClick={() => setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, textAlign: 'left', width: '100%' }}
      >
        <span style={{ color: '#5f6368' }}>{placeholder}</span>
        <ChevronDown size={16} style={{ flexShrink: 0, color: '#5f6368', transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: 'calc(100% + 6px)',
            zIndex: 200, background: 'var(--card-bg)',
            border: '1px solid var(--border)', borderRadius: 10,
            boxShadow: '0 12px 32px rgba(0,0,0,0.18)', overflow: 'hidden',
          }}
        >
          <div style={{ padding: 8, borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', background: 'var(--bg)', borderRadius: 7 }}>
              <Search size={14} style={{ color: '#9aa0a6', flexShrink: 0 }} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                style={{ border: 'none', outline: 'none', background: 'transparent', width: '100%', fontSize: 13, color: 'var(--text)' }}
              />
            </div>
          </div>

          <div style={{ maxHeight: 320, overflowY: 'auto', padding: 6 }}>
            {filtered.length === 0 && (
              <div style={{ padding: '12px 10px', fontSize: 13, color: '#9aa0a6', textAlign: 'center' }}>{emptyText}</div>
            )}
            {filtered.map((option) => (
              <button
                key={option.value}
                type="button"
                disabled={option.disabled}
                onClick={() => choose(option)}
                style={{
                  display: 'block', width: '100%', textAlign: 'left',
                  padding: '9px 10px', border: 'none', borderRadius: 7,
                  background: 'transparent', cursor: option.disabled ? 'not-allowed' : 'pointer',
                  color: option.disabled ? '#b0b0b0' : 'var(--text)', fontSize: 13,
                }}
                onMouseEnter={(e) => { if (!option.disabled) e.currentTarget.style.background = 'var(--bg)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>{option.label}</span>
                  {option.meta && <span style={{ color: '#9aa0a6', flexShrink: 0 }}>{option.meta}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
