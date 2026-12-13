import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { incomingKey, useModels } from '../lib/models';
import { usePremium } from '../lib/premium';
import { toast } from './toast';
import { IconPopup, popPos, type PopPos } from './IconPicker';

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
  const { counts, models, selected, select, label, icon, incoming, incomingSel, selectIncoming } = useModels();
  const today = new Date().toISOString().slice(0, 10);
  const { modelLocked, openPlans } = usePremium();
  const nav = useNavigate();
  const counterpart = (modelId: number) => record?.counterparts.find((c) => c.model_id === modelId);
  const choose = async (id: number | null) => {
    hide();
    await select(id);
    if (!record || id === null || id === record.modelId) return;
    const c = counterpart(id);
    nav(c ? `/${record.kind}/${c.id}${record.level && record.level !== 'original' ? `?level=${record.level}` : ''}` : record.kind === 'parameter' ? '/parameters' : '/rtu-data-registers');
  };
  const [tip, setTip] = useState<TipState | null>(null);
  const { settings, updateSettings } = useAuth();
  // click on the selected tab: toggle the icon popup (set or remove its icon)
  const [iconFor, setIconFor] = useState<{ id: number; pos: PopPos; anchor: HTMLElement } | null>(null);
  const setIcon = (id: number, v: string) => {
    const next = { ...((settings?.model_icons ?? {}) as Record<string, string>) };
    if (v) next[String(id)] = v; else delete next[String(id)];
    return updateSettings({ model_icons: next } as any).catch(() => {});
  };
  const [mobile, setMobile] = useState(() => !!window.matchMedia?.('(max-width: 960px)').matches);
  useEffect(() => { const mq = window.matchMedia?.('(max-width: 960px)'); if (!mq) return; const on = () => setMobile(mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); }, []);
  // multitab view is a separate setting for desktop and for mobile
  const multi = mobile ? settings?.ui_settings?.multi_tab_view_mobile === true : settings?.ui_settings?.multi_tab_view !== false;
  const top = settings?.ui_settings?.tab_tooltip_pos !== 'bottom';
  const sticky = settings?.ui_settings?.sticky_model_tabs !== false;
  const [stickyTop, setStickyTop] = useState(0); // sticks right under the top bar
  // Multi-row tabs (like a Windows tab control): tabs wrap into rows, and the row that holds the selected tab moves to the bottom, next to the content.
  const [rows, setRows] = useState<number[][] | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  const sig = models.map((m) => icon(m) + label(m)).join('|') + '#' + incoming.map((i) => i.label).join('|') + (multi ? '+' : '-');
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
  // stuck = pinned under the top bar while the page is scrolled (gets a shadow)
  const stickyEl = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!sticky) { setStuck(false); return; }
    const chk = () => { const el = stickyEl.current; if (el) setStuck(el.getBoundingClientRect().top <= stickyTop + 1); };
    chk();
    window.addEventListener('scroll', chk, true);
    window.addEventListener('resize', chk);
    return () => { window.removeEventListener('scroll', chk, true); window.removeEventListener('resize', chk); };
  }, [sticky, stickyTop]);
  const incomingOpen = incomingSel ? incoming.find((i) => incomingKey(i) === incomingSel) : undefined;
  const activeIdx = incomingOpen ? models.length + 1 + incoming.indexOf(incomingOpen) : selected === null ? 0 : models.findIndex((m) => m.id === selected) + 1;
  useEffect(() => {
    const onModelArrow = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      const direction = e.key === 'ArrowLeft' || key === 'a' || e.code === 'KeyA' ? -1 : e.key === 'ArrowRight' || key === 'd' || e.code === 'KeyD' ? 1 : 0;
      if (!direction) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      const tabs = wrapRef.current?.querySelectorAll<HTMLButtonElement>('button[role="tab"][data-i]');
      if (!tabs?.length) return;
      const overlays = document.querySelectorAll<HTMLElement>('.peek-bg:not(.closing), .modal-bg:not(.closing), .fs-modal:not(.closing)');
      const topOverlay = overlays[overlays.length - 1];
      if (topOverlay && !topOverlay.contains(wrapRef.current)) return;
      const current = Array.from(tabs).findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
      const destination = tabs[current + direction];
      if (!destination) return;
      e.preventDefault();
      destination.click();
    };
    document.addEventListener('keydown', onModelArrow);
    return () => document.removeEventListener('keydown', onModelArrow);
  }, []);
  // single-row (scrolling) tab bar: bring the selected tab into view after a reload or a change of selection
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = scrollRef.current;
    const tab = bar?.querySelector<HTMLElement>('button[role="tab"][aria-selected="true"]');
    if (!bar || !tab) return;
    const br = bar.getBoundingClientRect(), tr = tab.getBoundingClientRect();
    const left = bar.scrollLeft + (tr.left - br.left) - (br.width - tr.width) / 2; // centred
    bar.scrollTo({ left: Math.max(0, left), behavior: 'auto' });
  }, [multi, activeIdx, models.length]);
  let ordered = rows;
  if (rows) { // the row with the selected tab goes last (touches the content), the others keep their order above it
    const at = rows.findIndex((r) => r.includes(activeIdx));
    ordered = at < 0 ? rows : [...rows.slice(0, at), ...rows.slice(at + 1), rows[at]];
  }
  // Animation: when another tab is chosen the rows swap places; every tab glides from its old spot to the new one, so it is clear what moved where.
  const flip = useRef<{ rects: Map<number, { x: number; y: number }>; active: number; rowsMode: boolean }>({ rects: new Map(), active: -1, rowsMode: false });
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !ordered) { flip.current = { rects: new Map(), active: activeIdx, rowsMode: false }; return; }
    const base = wrap.getBoundingClientRect();
    const now = new Map<number, { x: number; y: number }>();
    const kids = Array.from(wrap.querySelectorAll<HTMLElement>('[data-i]'));
    for (const k of kids) { const r = k.getBoundingClientRect(); now.set(Number(k.dataset.i), { x: r.left - base.left, y: r.top - base.top }); }
    const prev = flip.current;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prev.rowsMode && prev.active !== activeIdx && !reduce) {
      for (const k of kids) {
        const i = Number(k.dataset.i), a = prev.rects.get(i), b = now.get(i);
        if (!a || !b) continue;
        const dx = a.x - b.x, dy = a.y - b.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        k.animate([{ transform: `translate(${dx}px, ${dy}px)`, zIndex: 3 }, { transform: 'none', zIndex: 3 }], { duration: 380, easing: 'cubic-bezier(.22,.8,.3,1)' });
      }
    }
    flip.current = { rects: now, active: activeIdx, rowsMode: true };
  }, [ordered, activeIdx]);
  const inDrawer = document.documentElement.classList.contains('embed');
  if (!models.length || (inDrawer && settings?.ui_settings?.show_model_tabs_in_drawer !== true)) return null;
  // standard tooltip: shown on hover AND keyboard focus, rendered in a portal so the scrolling tab bar cannot clip it
  const show = (el: HTMLElement, text: string) => {
    const r = el.getBoundingClientRect();
    setTip({ text, x: r.left + r.width / 2, y: top ? r.top - 8 : r.bottom + 8, top });
  };
  const hide = () => { window.clearTimeout(tipTimer.current); setTip(null); };
  // hovering a tab shows its tooltip after 0.8 s; keyboard focus shows it at once
  const props = (text: string) => ({ 'aria-label': text, 'aria-describedby': undefined, onMouseEnter: (e: React.MouseEvent<HTMLElement>) => { const el = e.currentTarget; window.clearTimeout(tipTimer.current); tipTimer.current = window.setTimeout(() => show(el, text), 800); }, onFocus: (e: React.FocusEvent<HTMLElement>) => { window.clearTimeout(tipTimer.current); show(e.currentTarget, text); }, onMouseLeave: hide, onBlur: hide, onContextMenu: (e: React.MouseEvent<HTMLElement>) => { e.preventDefault(); hide(); const done = () => toast('Copied: ' + text); const fallback = () => { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch { /* ignore */ } t.remove(); }; if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback(); } });
  const tabs = [
    <button key="all" data-i={0} role="tab" aria-selected={selected === null && !incomingSel} className={selected === null && !incomingSel ? 'active' : ''} onClick={() => choose(null)} {...props(`Show all models — Imported ${counts.imported} · Active ${counts.active} · Displaying ${models.length}`)}>All<span className="tab-count" aria-hidden="true">{models.length}</span></button>,
    ...models.map((m, n) => {
      const isCurrent = record?.modelId === m.id;
      const missing = !!record && !isCurrent && !counterpart(m.id);
      const tip = !record ? `${m.brand} ${m.name}` : isCurrent ? `${m.brand} ${m.name} (this record)` : missing ? `${m.brand} ${m.name} — no equivalent record documented, opens the list` : `${m.brand} ${m.name} — open the equivalent record`;
      return (
        <button key={m.id} data-i={n + 1} role="tab" aria-selected={selected === m.id && !incomingSel} className={`${selected === m.id && !incomingSel ? 'active' : ''} ${isCurrent ? 'current' : ''} ${missing ? 'dim' : ''}`} onClick={(e) => { if (modelLocked(m.id)) return openPlans(`${m.brand} ${m.name} is a Pro model.`); if (selected === m.id && !incomingSel) { hide(); const el = e.currentTarget; const pos = popPos(el); setIconFor((cur) => (cur?.id === m.id ? null : { id: m.id, pos, anchor: el })); return; } setIconFor(null); choose(m.id); }} {...props(modelLocked(m.id) ? `${tip} — Pro` : tip)}>
          {icon(m) && <span className="tab-icon" aria-hidden="true">{icon(m)} </span>}{label(m)}{modelLocked(m.id) && <span className="tab-lock" aria-hidden="true"> 🔒</span>}{m.new_until && m.new_until >= today && <span className="tab-badge new">New</span>}
        </button>
      );
    }),
    ...incoming.map((i, n) => (
      <button key={`inc-${incomingKey(i)}`} data-i={models.length + 1 + n} role="tab" aria-selected={incomingSel === incomingKey(i)} className={`incoming ${incomingSel === incomingKey(i) ? 'active' : ''}`} onClick={() => { hide(); selectIncoming(incomingKey(i)); }} {...props(`${i.brand} ${i.name} — incoming, coming soon`)}>
        {i.label}<span className="tab-badge soon">Incoming</span>
      </button>
    )),
  ];
  return (
    <>
      <div ref={stickyEl} className={`mt-wrap ${sticky ? 'mt-sticky' : ''} ${stuck ? 'mt-stuck' : ''} ${incomingOpen ? 'mt-incoming' : ''}`} style={sticky ? { top: stickyTop } : undefined}>
      {!multi ? (
        <div ref={scrollRef} className="model-tabs" role="tablist" aria-label="Model filter" onScroll={hide}>{tabs}</div>
      ) : (
        <div className="mt-multi" role="tablist" aria-label="Model filter" ref={wrapRef}>
          {ordered ? ordered.map((row, i) => <div key={i} className="model-tabs mt-row" role="presentation">{row.map((n) => tabs[n])}</div>) : <div className="model-tabs mt-row mt-measure" role="presentation">{tabs}</div>}
        </div>
      )}
      </div>
      {incomingOpen && (
        <div className="mt-soon" role="status">
          <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          <span className="badge dashed">Incoming</span>
          <h2>{incomingOpen.brand} {incomingOpen.name}</h2>
          <p className="lead">Coming soon</p>
          <p className="muted">The manual of this drive is collected and is waiting to be imported. When it is ready it appears here as a normal model tab with its parameters, Modbus registers, faults and manual pages.</p>
          <button type="button" onClick={() => selectIncoming(null)}>Back to the models</button>
        </div>
      )}
      {iconFor && <IconPopup pdfModelId={iconFor.id} pos={iconFor.pos} anchor={iconFor.anchor} value={(settings?.model_icons ?? {})[String(iconFor.id)] ?? ''} onPick={(v) => setIcon(iconFor.id, v)} onClose={() => setIconFor(null)} />}
      {tip && createPortal(<div className={`tooltip ${tip.top ? 'tip-top' : ''}`} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>, document.body)}
    </>
  );
}
