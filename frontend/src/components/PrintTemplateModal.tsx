import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Undo2, Redo2, Bold, Italic, Underline, Strikethrough, AlignLeft, AlignCenter, AlignRight, List, ListOrdered, Table2, Minus } from 'lucide-react';
import {
  getPrintTemplate, getTemplateVariables,
  createPrintTemplate, updatePrintTemplate,
  samplePreviewPrintTemplate,
  type TemplateVariable
} from '../api';

type Props = {
  mode: 'create' | 'edit';
  templateId?: number;
  onClose: () => void;
  onSaved: () => void;
};

function ToolbarButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="pt-tool" title={title} aria-label={title}
      onMouseDown={e => e.preventDefault()} onClick={onClick}>{children}</button>
  );
}

export function PrintTemplateModal({ mode, templateId, onClose, onSaved }: Props) {
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [lang, setLang] = useState<'ru' | 'kz'>('ru');
  const [variables, setVariables] = useState<TemplateVariable[]>([]);
  const [previewHtml, setPreviewHtml] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(mode === 'edit');
  const [sourceMode, setSourceMode] = useState(false);
  const [variableSearch, setVariableSearch] = useState('');
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const savedRange = useRef<Range | null>(null);

  useEffect(() => {
    getTemplateVariables().then(setVariables).catch(() => {});
    if (mode === 'edit' && templateId) {
      getPrintTemplate(templateId).then(t => {
        setName(t.name);
        setContent(t.content);
        setIsDefault(t.is_default);
        setLang((t.lang as 'ru' | 'kz') || 'ru');
      }).catch(err => setError(err.message)).finally(() => setLoading(false));
    }
  }, [mode, templateId]);

  // Живой предпросмотр
  useEffect(() => {
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(async () => {
      if (!content.trim()) { setPreviewHtml(''); return; }
      try {
        const res = await samplePreviewPrintTemplate(content);
        setPreviewHtml(res.html);
      } catch { /* игнорируем */ }
    }, 400);
    return () => { if (previewTimer.current) clearTimeout(previewTimer.current); };
  }, [content]);

  // Синхронизируем contentEditable с состоянием только когда HTML меняется извне
  // (загрузка шаблона, переключение HTML-кода, вставка переменной).
  useEffect(() => {
    const el = editorRef.current;
    if (el && !sourceMode && el.innerHTML !== content) el.innerHTML = content;
  }, [content, sourceMode, loading]);

  function saveSelection() {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel || sel.rangeCount === 0 || !el) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) savedRange.current = range.cloneRange();
  }

  function restoreSelection() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (savedRange.current && el.contains(savedRange.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    } else {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function exec(command: string, value?: string) {
    restoreSelection();
    document.execCommand(command, false, value);
    if (editorRef.current) {
      setContent(editorRef.current.innerHTML);
      saveSelection();
    }
  }

  function insertVariable(key: string) {
    if (sourceMode) {
      const ta = textareaRef.current;
      const start = ta?.selectionStart ?? content.length;
      const end = ta?.selectionEnd ?? content.length;
      setContent(content.slice(0, start) + key + content.slice(end));
      requestAnimationFrame(() => {
        ta?.focus();
        ta?.setSelectionRange(start + key.length, start + key.length);
      });
      return;
    }
    restoreSelection();
    document.execCommand('insertText', false, key);
    if (editorRef.current) {
      setContent(editorRef.current.innerHTML);
      saveSelection();
    }
  }

  function insertTable() {
    const rows = Number(window.prompt('Количество строк:', '3'));
    if (!Number.isInteger(rows) || rows < 1 || rows > 40) return;
    const cols = Number(window.prompt('Количество столбцов:', '3'));
    if (!Number.isInteger(cols) || cols < 1 || cols > 12) return;
    let tbody = '';
    for (let r = 0; r < rows; r++) {
      tbody += '<tr>';
      for (let c = 0; c < cols; c++) {
        tbody += '<td style="border:1px solid #9ca3af;padding:4px 6px">' + (r === 0 ? 'Заголовок' : '') + '</td>';
      }
      tbody += '</tr>';
    }
    const tableHtml = '<table style="width:100%;border-collapse:collapse"><tbody>' + tbody + '</tbody></table><p><br></p>';
    exec('insertHTML', tableHtml);
  }

  function toggleSourceMode() {
    savedRange.current = null;
    setSourceMode(v => !v);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!content.trim()) { setError('Добавьте содержимое шаблона'); return; }
    setSaving(true);
    try {
      if (mode === 'create') {
        await createPrintTemplate({ name, content, is_default: isDefault, lang });
      } else if (templateId) {
        await updatePrintTemplate(templateId, { name, content, is_default: isDefault, lang });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return (
    <div className="pt-backdrop" onClick={onClose}>
      <div className="pt-modal pt-modal-loading">Загрузка...</div>
    </div>
  );

  const search = variableSearch.trim().toLowerCase();
  const filteredVariables = variables.filter(v => !search || v.label.toLowerCase().includes(search) || v.key.toLowerCase().includes(search));
  const groupedVars: Record<string, TemplateVariable[]> = {};
  for (const v of filteredVariables) {
    if (!groupedVars[v.group]) groupedVars[v.group] = [];
    groupedVars[v.group].push(v);
  }
  const langLabels: Record<string, string> = { ru: '🇷🇺 Русский', kz: '🇰🇿 Қазақша' };

  return (
    <div className="pt-backdrop" onClick={onClose}>
      <form onSubmit={handleSubmit} onClick={e => e.stopPropagation()} className="pt-modal">
        <div className="pt-head">
          <div>
            <h3>{mode === 'create' ? 'Новый шаблон документа' : 'Редактировать шаблон'}</h3>
            <p className="pt-subtitle">Текст, таблицы и переменные заказа — с живым предпросмотром.</p>
          </div>
          <button type="button" className="pt-close" onClick={onClose} aria-label="Закрыть">×</button>
        </div>
        {error && <div className="error-message">{error}</div>}

        <div className="pt-meta">
          <div className="pt-field" style={{ flex: 1, minWidth: 220 }}>
            <label className="pt-label">Название</label>
            <input className="pt-input" value={name} onChange={e => setName(e.target.value)} required placeholder="Например: Акт выполненных работ" />
          </div>
          <div className="pt-field">
            <label className="pt-label">Язык</label>
            <div className="pt-seg">
              {(['ru', 'kz'] as const).map(l => (
                <button key={l} type="button" className={lang === l ? 'active' : ''} onClick={() => setLang(l)}>{langLabels[l]}</button>
              ))}
            </div>
          </div>
          <label className="pt-default">
            <input type="checkbox" checked={isDefault} onChange={e => setIsDefault(e.target.checked)} />
            По умолчанию
          </label>
        </div>

        <div className="pt-body">
          <div className="pt-editor-col">
            <div className="pt-col-head">
              <span>Содержимое документа</span>
              <button type="button" className="pt-link" onClick={toggleSourceMode}>
                {sourceMode ? 'Визуальный редактор' : 'HTML-код'}
              </button>
            </div>
            {sourceMode ? (
              <textarea ref={textareaRef} className="pt-source" value={content} onChange={e => setContent(e.target.value)} spellCheck={false} />
            ) : (
              <>
                <div className="pt-toolbar">
                  <ToolbarButton title="Отменить" onClick={() => exec('undo')}><Undo2 size={15} /></ToolbarButton>
                  <ToolbarButton title="Повторить" onClick={() => exec('redo')}><Redo2 size={15} /></ToolbarButton>
                  <span className="pt-tool-sep" />
                  <select className="pt-select" aria-label="Стиль абзаца" defaultValue=""
                    onChange={e => { const v = e.target.value; e.target.value = ''; if (v) exec('formatBlock', v); }}>
                    <option value="">Стиль</option>
                    <option value="P">Обычный текст</option>
                    <option value="H1">Заголовок 1</option>
                    <option value="H2">Заголовок 2</option>
                    <option value="H3">Заголовок 3</option>
                  </select>
                  <select className="pt-select" aria-label="Размер текста" defaultValue=""
                    onChange={e => { const v = e.target.value; e.target.value = ''; if (v) exec('fontSize', v); }}>
                    <option value="">Размер</option>
                    <option value="2">Мелкий</option>
                    <option value="3">Обычный</option>
                    <option value="4">Крупный</option>
                    <option value="5">Большой</option>
                    <option value="6">Очень большой</option>
                  </select>
                  <input type="color" className="pt-color" title="Цвет текста" defaultValue="#1f2937"
                    onChange={e => exec('foreColor', e.target.value)} />
                  <span className="pt-tool-sep" />
                  <ToolbarButton title="Жирный" onClick={() => exec('bold')}><Bold size={15} /></ToolbarButton>
                  <ToolbarButton title="Курсив" onClick={() => exec('italic')}><Italic size={15} /></ToolbarButton>
                  <ToolbarButton title="Подчёркнутый" onClick={() => exec('underline')}><Underline size={15} /></ToolbarButton>
                  <ToolbarButton title="Зачёркнутый" onClick={() => exec('strikeThrough')}><Strikethrough size={15} /></ToolbarButton>
                  <span className="pt-tool-sep" />
                  <ToolbarButton title="По левому краю" onClick={() => exec('justifyLeft')}><AlignLeft size={15} /></ToolbarButton>
                  <ToolbarButton title="По центру" onClick={() => exec('justifyCenter')}><AlignCenter size={15} /></ToolbarButton>
                  <ToolbarButton title="По правому краю" onClick={() => exec('justifyRight')}><AlignRight size={15} /></ToolbarButton>
                  <span className="pt-tool-sep" />
                  <ToolbarButton title="Маркированный список" onClick={() => exec('insertUnorderedList')}><List size={15} /></ToolbarButton>
                  <ToolbarButton title="Нумерованный список" onClick={() => exec('insertOrderedList')}><ListOrdered size={15} /></ToolbarButton>
                  <ToolbarButton title="Вставить таблицу" onClick={insertTable}><Table2 size={15} /></ToolbarButton>
                  <ToolbarButton title="Разрыв страницы" onClick={() => exec('insertHTML', '<div style="page-break-after: always; break-after: page;"></div><p><br></p>')}><Minus size={15} /></ToolbarButton>
                </div>
                <div ref={editorRef} className="pt-editor" contentEditable suppressContentEditableWarning
                  data-placeholder="Начните вводить текст документа…"
                  onInput={e => { setContent(e.currentTarget.innerHTML); saveSelection(); }}
                  onMouseUp={saveSelection} onKeyUp={saveSelection} onBlur={saveSelection} />
              </>
            )}
          </div>

          <aside className="pt-vars">
            <div className="pt-col-head"><span>Переменные</span></div>
            <input className="pt-input pt-vars-search" placeholder="Поиск переменной…" value={variableSearch}
              onChange={e => setVariableSearch(e.target.value)} />
            <div className="pt-vars-list">
              {Object.entries(groupedVars).map(([group, vars]) => (
                <div key={group} className="pt-var-group">
                  <div className="pt-var-group-title">{group}</div>
                  {vars.map(v => (
                    <button key={v.key} type="button" className="pt-var" title={v.label}
                      onMouseDown={e => e.preventDefault()} onClick={() => insertVariable(v.key)}>
                      <span className="pt-var-key">{v.key}</span>
                      <span className="pt-var-label">{v.label}</span>
                    </button>
                  ))}
                </div>
              ))}
              {filteredVariables.length === 0 && <div className="pt-vars-empty">Переменные не найдены</div>}
            </div>
          </aside>

          <div className="pt-preview-col">
            <div className="pt-col-head"><span>Предпросмотр</span></div>
            <div className="pt-preview">
              {previewHtml ? (
                <iframe
                  srcDoc={'<html><head><style>body{font-family:Arial,sans-serif;font-size:12px;padding:16px;color:#1f2937}table{width:100%;border-collapse:collapse;margin:8px 0}td,th{padding:6px 8px;border:1px solid #d1d5db;text-align:left;font-size:11px}code{background:#f3f4f6;padding:1px 4px;border-radius:3px}h1{font-size:18px}h3{font-size:14px}</style></head><body>' + previewHtml + '</body></html>'}
                  style={{ width: '100%', height: '100%', border: 'none' }}
                  title="Предпросмотр"
                />
              ) : (
                <div className="pt-preview-empty">Начните вводить текст или HTML — здесь появится, как будет выглядеть документ</div>
              )}
            </div>
          </div>
        </div>

        <div className="pt-footer">
          <span className="pt-hint">Переменная вставляется в позицию курсора</span>
          <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Сохранение...' : mode === 'create' ? 'Создать шаблон' : 'Сохранить'}
          </button>
        </div>
      </form>
    </div>
  );
}
