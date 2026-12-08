import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { get, put } from '../lib/api';
import { Modal, ErrorBox } from './ui';
import { toast } from './toast';

/** The user's own rich-text note for a page (path), plus a way to reload it after an edit. */
export function usePageNote(path: string) {
  const [html, setHtml] = useState('');
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(() => {
    get('/me/page-note', { path }).then((r: any) => setHtml(r.html ?? '')).catch(() => setHtml('')).finally(() => setLoaded(true));
  }, [path]);
  useEffect(() => { setLoaded(false); reload(); }, [reload]);
  return { html, loaded, reload, setHtml };
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

/** Hamburger menu on list pages: opens on hover and on click. */
export function PageMenu({ hasNote, onCompact, onNote, onSort, simpleOn, onSimple }: { hasNote: boolean; onCompact?: () => void; onNote: () => void; onSort?: () => void; simpleOn?: boolean; onSimple?: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [mobilePlacement, setMobilePlacement] = useState<{ up: boolean; maxHeight: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shut = () => { setOpen(false); setPinned(false); };
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) shut(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!window.matchMedia('(max-width: 960px)').matches) { setMobilePlacement(null); return; }
      const anchor = box.current?.getBoundingClientRect();
      const menu = pop.current;
      if (!anchor || !menu) return;
      const below = Math.max(0, window.innerHeight - anchor.bottom - 12);
      const above = Math.max(0, anchor.top - 12);
      const up = below < menu.scrollHeight && above > below;
      const maxHeight = up ? above : below;
      setMobilePlacement((current) => current?.up === up && current.maxHeight === maxHeight ? current : { up, maxHeight });
    };
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); document.removeEventListener('scroll', place, true); };
  }, [open]);
  const enter = () => { clearTimeout(timer.current); setOpen(true); };
  const leave = () => { clearTimeout(timer.current); if (!pinned) timer.current = setTimeout(() => setOpen(false), 220); };
  return (
    <div ref={box} className="pm" onMouseEnter={enter} onMouseLeave={leave}>
      <button type="button" className="small pm-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Page menu" title="Page menu" onClick={() => { if (pinned) shut(); else { setPinned(true); setOpen(true); } }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg><span className="pm-lbl">Page Menu</span>
      </button>
      {open && (
        <div ref={pop} className={`pm-pop ${mobilePlacement?.up ? 'up' : ''}`} style={mobilePlacement ? { maxHeight: mobilePlacement.maxHeight } : undefined} role="menu">
          <button type="button" className="pm-item" role="menuitem" onClick={() => { shut(); onNote(); }}>
            {hasNote
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M12 12v6M9 15h6" /></svg>}
            {hasNote ? 'Edit Page note' : 'Add Page note'}<kbd className="pm-key">{isMac ? '⌥ E' : 'Alt + E'}</kbd>
          </button>
          {onSort && (
            <button type="button" className="pm-item" role="menuitem" onClick={() => { shut(); onSort(); }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 4v16M7 4L3.5 7.5M7 4l3.5 3.5M17 20V4m0 16l-3.5-3.5M17 20l3.5-3.5" /></svg>
              Sort page data<kbd className="pm-key">{isMac ? '⌥ S' : 'Alt + S'}</kbd>
            </button>
          )}
          {onCompact && <button type="button" className="pm-item" role="menuitem" onClick={() => { shut(); onCompact(); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></svg>
            Simple view<kbd className="pm-key">{isMac ? '⌥ C' : 'Alt + C'}</kbd>
          </button>}
          {onSimple && (
            <label className="pm-item" role="menuitemcheckbox" aria-checked={!!simpleOn}>
              <input type="checkbox" checked={!!simpleOn} onChange={(e) => onSimple(e.target.checked)} />
              Set simple view<kbd className="pm-key">{isMac ? '⌥ V' : 'Alt + V'}</kbd>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** The note, collapsed, above the table. */
export function PageNoteBar({ html, onEdit }: { html: string; onEdit: () => void }) {
  if (!html) return null;
  return (
    <details className="pn-bar">
      <summary><b>Page note</b><span className="spacer" /><button type="button" className="pn-edit" aria-label="Edit page note" title="Edit page note" onClick={(e) => { e.preventDefault(); onEdit(); }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg></button></summary>
      <div className="pn-body" dangerouslySetInnerHTML={{ __html: html }} />
    </details>
  );
}

const SWATCH = ['#000000', '#c62828', '#ef6c00', '#2e7d32', '#1565c0', '#6a1b9a', '#757575'];
const MARKS = ['#fff59d', '#c8e6c9', '#bbdefb', '#f8bbd0', '#ffe0b2', '#e1bee7'];

/** Modal with a small rich-text editor (no images). */
export function PageNoteModal({ path, title, initial, onClose, onSaved }: { path: string; title: string; initial: string; onClose: () => void; onSaved: (html: string) => void }) {
  const ed = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (ed.current) { ed.current.innerHTML = initial; ed.current.focus(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cmd = (c: string, v?: string) => { ed.current?.focus(); document.execCommand('styleWithCSS', false, 'true'); document.execCommand(c, false, v); };
  const link = () => {
    const u = window.prompt('Link address (https://…)');
    if (u && /^(https?:\/\/|mailto:)/i.test(u.trim())) cmd('createLink', u.trim());
  };
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r: any = await put('/me/page-note', { path, html: ed.current?.innerHTML ?? '' });
      toast(r.html ? 'Page note saved' : 'Page note removed');
      onSaved(r.html ?? '');
      onClose();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const B = ({ c, v, label, children }: { c: string; v?: string; label: string; children: React.ReactNode }) => (
    <button type="button" className="small pn-tool" title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd(c, v)}>{children}</button>
  );
  return (
    <Modal title={`Page note — ${title}`} onClose={onClose} wide tall>
      <div className="pn-tools" role="toolbar" aria-label="Formatting">
        <B c="bold" label="Bold"><b>B</b></B>
        <B c="italic" label="Italic"><i>I</i></B>
        <B c="underline" label="Underline"><u>U</u></B>
        <B c="strikeThrough" label="Strikethrough"><s>S</s></B>
        <span className="pn-sep" />
        <B c="formatBlock" v="h2" label="Heading">H</B>
        <B c="formatBlock" v="p" label="Paragraph">¶</B>
        <B c="insertUnorderedList" label="Bullet list">• List</B>
        <B c="insertOrderedList" label="Numbered list">1. List</B>
        <B c="formatBlock" v="blockquote" label="Quote">❝</B>
        <span className="pn-sep" />
        <B c="justifyLeft" label="Align left">⇤</B>
        <B c="justifyCenter" label="Align center">↔</B>
        <span className="pn-sep" />
        <span className="pn-sw" title="Text color">A{SWATCH.map((c) => <button key={c} type="button" aria-label={`Text color ${c}`} style={{ background: c }} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('foreColor', c)} />)}</span>
        <span className="pn-sw" title="Highlight">▮{MARKS.map((c) => <button key={c} type="button" aria-label={`Highlight ${c}`} style={{ background: c }} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('hiliteColor', c)} />)}</span>
        <span className="pn-sep" />
        <button type="button" className="small pn-tool" title="Link" aria-label="Link" onMouseDown={(e) => e.preventDefault()} onClick={link}>🔗</button>
        <B c="removeFormat" label="Clear formatting">Tx</B>
      </div>
      <div
        ref={ed}
        className="pn-editor"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Page note"
        data-ph="Write your note for this page…"
        onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }}
        onDrop={(e) => e.preventDefault()}
      />
      <p className="small-text muted" style={{ margin: '6px 0 0' }}>Only you can see this note. Images are not supported yet.</p>
      <ErrorBox e={err} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save note'}</button>
      </div>
    </Modal>
  );
}

export interface CompactRow { id: number; code: string; default_value: string | null; options?: { value: string; label: string }[] | null }

function defaultValueTokens(defaultValue: string | null) {
  return defaultValue?.toLocaleLowerCase().match(/-?\d+(?:\.\d+)?|[a-z][a-z0-9_-]*/gi) ?? [];
}

export function isDefaultOption(defaultValue: string | null, optionValue: string, optionLabel: string) {
  if (defaultValue == null) return false;
  const value = String(optionValue).trim().toLocaleLowerCase();
  const text = String(defaultValue).trim().toLocaleLowerCase();
  if (!value || text === value) return !!value;
  const defaultTokens = defaultValueTokens(defaultValue);
  if (defaultTokens.some((token) => token.toLocaleLowerCase() === value)) return true;
  const optionPrefix = optionLabel.split(/\s+[-–—]\s+/)[0];
  const prefixTokens = optionPrefix.match(/-?\d+(?:\.\d+)?|[a-z][a-z0-9_-]*/gi) ?? [];
  return defaultTokens.some((token) => prefixTokens.some((prefix) => prefix.toLocaleLowerCase() === token.toLocaleLowerCase()));
}

export function renderDefaultTextMatches(label: string, defaultValue: string | null) {
  const tokens = [...new Set(defaultValueTokens(defaultValue))].sort((a, b) => b.length - a.length);
  if (!tokens.length) return label;
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(^|[^a-z0-9])(${escaped.join('|')})(?=$|[^a-z0-9])`, 'gi');
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(label)) !== null) {
    const start = match.index + match[1].length;
    const end = start + match[2].length;
    if (start > cursor) parts.push(label.slice(cursor, start));
    parts.push(<mark key={start} className="cv-match-text">{label.slice(start, end)}</mark>);
    cursor = end;
  }
  if (!parts.length) return label;
  if (cursor < label.length) parts.push(label.slice(cursor));
  return parts;
}

/** Very compact list: code, default value and option values only. */
/** The simple table: code, default value and option values only. */
export function SimpleTable({ rows, renderCode, onOpenSidebar, activeId, rowNumbers = false }: { rows: CompactRow[]; renderCode?: (r: CompactRow) => React.ReactNode; onOpenSidebar?: (r: CompactRow) => void; activeId?: number | null; rowNumbers?: boolean }) {
  const tableRef = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (activeId == null) return;
    const row = tableRef.current?.querySelector<HTMLTableRowElement>(`tr[data-parameter-id="${activeId}"]`);
    if (!row) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeId]);
  return (
    <table ref={tableRef} className="cv-table">
      <thead><tr><th>Code</th><th className="cv-default">Default value</th><th><span className="cv-options-desktop">Option values</span><span className="cv-options-mobile">Values</span></th></tr></thead>
      <tbody>
        {rows.map((r, rowIndex) => (
          <tr key={r.id} data-parameter-id={r.id} tabIndex={activeId === r.id ? -1 : undefined} className={activeId === r.id ? 'peek-current' : undefined}>
            <td className={`code cv-code-cell ${rowNumbers ? 'row-number-cell' : ''}`}>{rowNumbers && <span className="row-number-hint">{rowIndex + 1}</span>}{renderCode ? renderCode(r) : r.code}{onOpenSidebar && <button type="button" className="small icon-only cv-sidebar-btn" aria-label={`Open ${r.code} in sidebar`} title="Open in sidebar" onClick={() => onOpenSidebar(r)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></svg><span className="cv-sidebar-label">Open</span></button>}</td>
            <td className="cv-default">{r.default_value ?? <span className="faint">&mdash;</span>}</td>
            <td>{r.options?.length ? (() => {
              const matches = r.options.map((o) => isDefaultOption(r.default_value, o.value, o.label));
              const primary = matches.indexOf(true);
              return r.options.map((o, i) => {
                const matched = matches[i];
                const selected = matched && i === primary;
                return <div key={i} className={`cv-opt ${selected ? 'cv-opt-selected' : ''}`}>
                  <span className={`cv-val code ${selected ? 'cv-selected' : matched ? 'cv-related' : ''}`}>{o.value}</span>
                  <span>{matched ? renderDefaultTextMatches(o.label, r.default_value) : o.label}</span>
                </div>;
              });
            })() : <><span className="cv-options-desktop faint">&mdash;</span><span className="cv-options-mobile cv-mobile-default"><span className="cv-val code">{r.default_value ?? <>&mdash;</>}</span></span></>}</td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={3} className="empty">No parameters on this page.</td></tr>}
      </tbody>
    </table>
  );
}

/** Very compact list: code, default value and option values only. */
export function CompactModal({ rows, onClose, onOpenSidebar, activeId }: { rows: CompactRow[]; onClose: () => void; onOpenSidebar?: (r: CompactRow) => void; activeId?: number | null }) {
  return (
    <Modal title="Simple view" onClose={onClose} wide tall>
      <div className="table-wrap cv-modal-table-wrap" style={{ maxHeight: 'calc(100vh - 130px)', overflowY: 'auto', overflowX: 'hidden' }}>
        <SimpleTable rows={rows} onOpenSidebar={onOpenSidebar} activeId={activeId} />
      </div>
    </Modal>
  );
}

/** Page note state for pages that put the Page Menu button inside their own filter row: `menu` goes at the right end of that row, `extras` (note bar + editor) below it. */
export function usePageNoteUi(title: string, menuProps?: Omit<Parameters<typeof PageMenu>[0], 'hasNote' | 'onNote'>) {
  const path = useLocation().pathname;
  const note = usePageNote(path);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== 'KeyE') return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      e.preventDefault(); setOpen(true);
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  const embed = document.documentElement.classList.contains('embed');
  const menu = embed ? null : <span style={{ order: 99, marginLeft: 'auto' }}><PageMenu {...menuProps} hasNote={!!note.html} onNote={() => setOpen(true)} /></span>;
  const extras = embed ? null : (
    <>
      <PageNoteBar html={note.html} onEdit={() => setOpen(true)} />
      {open && <PageNoteModal path={path} title={title} initial={note.html} onClose={() => setOpen(false)} onSaved={note.setHtml} />}
    </>
  );
  return { menu, extras };
}

/** Page Menu on its own row (right aligned) with its note bar and editor, for pages without a filter row. Place it right below the breadcrumb. */
export function PageNoteTools({ title }: { title: string }) {
  const { menu, extras } = usePageNoteUi(title);
  if (!menu) return null;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>{menu}</div>
      {extras}
    </>
  );
}
