import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useModels } from '../lib/models';
import { usePremium } from '../lib/premium';

interface TipState { text: string; x: number; y: number; top: boolean }

/** Horizontal model tabs shown under a page title. The selection is global, persisted per user, and filters every query. */
export interface RecordTabs {
  kind: 'parameter' | 'register';
  /** model of the record being viewed */
  modelId: number;
  /** current sub-tab (e.g. 'detailed'); kept when switching to another model's record */
  level?: string;
  /** the same common function in other models (from the record API) */
  counterparts: { id: number; model_id: number; code?: string; original_address?: string }[];
}

/**
 * On a record page (`record` given) the tabs also navigate: a tab opens the equivalent record of that model
 * (same common function) when one is documented; tabs without an equivalent are dimmed and lead to the list for that model.
 */
export function ModelTabs({ record }: { record?: RecordTabs } = {}) {
  const { models, selected, select, label } = useModels();
  const { modelLocked, openPlans } = usePremium();
  const nav = useNavigate();
  const counterpart = (modelId: number) => record?.counterparts.find((c) => c.model_id === modelId);
  const choose = async (id: number | null) => {
    hide();
    await select(id);
    if (!record || id === null || id === record.modelId) return;
    const c = counterpart(id);
    nav(c ? `/${record.kind}/${c.id}${record.level && record.level !== 'overview' ? `?level=${record.level}` : ''}` : record.kind === 'parameter' ? '/parameters' : '/modbus/registers');
  };
  const [tip, setTip] = useState<TipState | null>(null);
  const { settings } = useAuth();
  const multi = settings?.ui_settings?.multi_tab_view !== false;
  const top = settings?.ui_settings?.tab_tooltip_pos !== 'bottom';
  const sticky = settings?.ui_settings?.sticky_model_tabs !== false;
  const [stickyTop, setStickyTop] = useState(0); // sticks right under the top bar
  // Multi-row tabs (like a Windows tab control): tabs wrap into rows, and the row that holds the selected tab moves to the bottom, next to the content.
  const [rows, setRows] = useState<number[][] | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sig = models.map((m) => label(m)).join('|') + (multi ? '+' : '-');
  useLayoutEffect(() => { setRows(null); }, [sig]); // layout changed: measure again
  useLayoutEffect(() => {
    if (!multi || rows) return;
    const kids = Array.from(wrapRef.current?.querySelectorAll<HTMLElement>('[data-i]') ?? []);
    if (!kids.length) return;
    const out: number[][] = [];
    let top = -1;
    for (const k of kids) { if (k.offsetTop !== top) { out.push([]); top = k.offsetTop; } out[out.length - 1].push(Number(k.dataset.i)); }
    setRows(out);
  }, [rows, multi, sig]);
  useEffect(() => { // width change (window resize, sidebar toggle): measure again
    const el = wrapRef.current;
    if (!multi || !el || typeof ResizeObserver === 'undefined') return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; setRows(null); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [multi, models.length > 0]);
  useLayoutEffect(() => {
    if (!sticky) return;
    const bar = document.querySelector<HTMLElement>('.topbar');
    if (!bar) return;
    const upd = () => setStickyTop(bar.offsetHeight);
    upd();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(upd);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [sticky]);
  if (!models.length) return null;
  // standard tooltip: shown on hover AND keyboard focus, rendered in a portal so the scrolling tab bar cannot clip it
  const show = (e: React.SyntheticEvent<HTMLElement>, text: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ text, x: r.left + r.width / 2, y: top ? r.top - 8 : r.bottom + 8, top });
  };
  const hide = () => setTip(null);
  const props = (text: string) => ({ 'aria-label': text, 'aria-describedby': undefined, onMouseEnter: (e: React.MouseEvent<HTMLElement>) => show(e, text), onFocus: (e: React.FocusEvent<HTMLElement>) => show(e, text), onMouseLeave: hide, onBlur: hide });
  const tabs = [
    <button key="all" data-i={0} role="tab" aria-selected={selected === null} className={selected === null ? 'active' : ''} onClick={() => choose(null)} {...props('Show all models')}>All</button>,
    ...models.map((m, n) => {
      const isCurrent = record?.modelId === m.id;
      const missing = !!record && !isCurrent && !counterpart(m.id);
      const tip = !record ? `${m.brand} ${m.name}` : isCurrent ? `${m.brand} ${m.name} (this record)` : missing ? `${m.brand} ${m.name} — no equivalent record documented, opens the list` : `${m.brand} ${m.name} — open the equivalent record`;
      return (
        <button key={m.id} data-i={n + 1} role="tab" aria-selected={selected === m.id} className={`${selected === m.id ? 'active' : ''} ${isCurrent ? 'current' : ''} ${missing ? 'dim' : ''}`} onClick={() => (modelLocked(m.id) ? openPlans(`${m.brand} ${m.name} is a Pro model.`) : choose(m.id))} {...props(modelLocked(m.id) ? `${tip} — Pro` : tip)}>
          {label(m)}{modelLocked(m.id) && <span className="tab-lock" aria-hidden="true"> 🔒</span>}
        </button>
      );
    }),
  ];
  const activeIdx = selected === null ? 0 : models.findIndex((m) => m.id === selected) + 1;
  let ordered = rows;
  if (rows) { // the row with the selected tab goes last (touches the content), the others keep their order above it
    const at = rows.findIndex((r) => r.includes(activeIdx));
    ordered = at < 0 ? rows : [...rows.slice(0, at), ...rows.slice(at + 1), rows[at]];
  }
  return (
    <>
      <div className={`mt-wrap ${sticky ? 'mt-sticky' : ''}`} style={sticky ? { top: stickyTop } : undefined}>
      {!multi ? (
        <div className="model-tabs" role="tablist" aria-label="Model filter" onScroll={hide}>{tabs}</div>
      ) : (
        <div className="mt-multi" role="tablist" aria-label="Model filter" ref={wrapRef}>
          {ordered ? ordered.map((row, i) => <div key={i} className="model-tabs mt-row" role="presentation">{row.map((n) => tabs[n])}</div>) : <div className="model-tabs mt-row mt-measure" role="presentation">{tabs}</div>}
        </div>
      )}
      </div>
      {tip && createPortal(<div className={`tooltip ${tip.top ? 'tip-top' : ''}`} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>, document.body)}
    </>
  );
}
