import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { get, patch, post, put, fmtDate } from '../lib/api';
import { toast } from '../components/toast';
import { useAuth } from '../lib/auth';
import { ModelTabs } from '../components/ModelTabs';
import { OriginalPdfButton } from '../components/OriginalPdfButton';
import { StarIcon } from '../components/icons';
import { ImportanceBadge } from './Knowledge';
import { useModels } from '../lib/models';
import { useUiSettings } from '../lib/auth';
import { CompactModal, PageMenu, SimpleTable, PageNoteBar, PageNoteModal, PageNoteTools, usePageNote, isDefaultOption, renderDefaultTextMatches } from '../components/PageMenu';
import { registerGapReason } from '../lib/registerGaps';
import { Crumbs, ModelName, Tip, truncate, ErrorBox, EquivBadge, EvBadge, InfoIcon, Loading, Pager, QuoteBadge, SearchBox, Val, VerifBadge, download, useAsync, useMobileViewport, Modal } from '../components/ui';
import { useRowPeek } from '../components/PeekDrawer';
import { pdfUrl } from '../components/OriginalPdfButton';
import { usePageInfo } from '../components/PageTools';
import { ManualButton, PageViewer, SplitView } from '../components/Viewer';
import { Annotatable, AnnotationScope } from '../components/Annotatable';
import { SaveBookmarkButton } from './Bookmarks';
import { useMyCategories } from '../lib/myCategories';
import { CategoryPicker, MineIcon, ParameterMyCategories } from '../components/MyCategories';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ============ Dashboard ============
export function Dashboard() {
  const { data, error, loading } = useAsync(() => get('/dashboard'), []);
  const [listTab, setListTab] = useState<'models' | 'manuals'>('models');
  if (loading) return <div className="page"><Loading /></div>;
  if (error) return <div className="page"><ErrorBox e={error} /></div>;
  const t = data.totals;
  const stats: [string, number][] = [
    ['Brands', t.brands], ['VFD Models', t.models], ['Document Pages', t.pages],
    ['Parameters', t.parameters], ['Verified Parameters', t.verifiedParameters], ['Modbus Registers', t.modbusRegisters], ['Verified Registers', t.verifiedRegisters],
    ['Open Verification Tasks', t.openTasks],
  ];
  return (
    <div className="page">
      <PageNoteTools title="Dashboard" />
      <h1>Dashboard</h1>
      <p className="muted">All figures are counted live from the database.</p>
      <div className="stat-grid">{stats.map(([l, v]) => <div className="stat" key={l}><b>{v}</b><span>{l}</span></div>)}
        <div className="stat start-card"><b>Start here</b><span>Browse every parameter of every model.</span><Link to="/parameters" className="start-btn">Let's Start</Link></div></div>
      <DashCharts data={data} />
      <div className="tabs" role="tablist" aria-label="Models and manuals" style={{ maxWidth: 420, marginTop: 8 }}>
        {([['models', `Models (${data.models.length})`], ['manuals', `Manuals (${(data.manuals ?? []).length})`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={listTab === k} className={`tab ${listTab === k ? 'active' : ''}`} onClick={() => setListTab(k)}>{l}</button>)}
      </div>
      {listTab === 'models' && (
        <div>
          <div className="table-wrap"><table><thead><tr><th>Brand</th><th>Model</th><th>Parameters</th><th>Registers</th></tr></thead>
            <tbody>{data.models.map((m: any) => <tr key={m.id}><td>{m.brand}</td><td><Link to={`/model/${m.id}`}><ModelName name={m.name} brand={m.brand} /></Link></td><td className="num">{m.params}</td><td className="num">{m.registers}</td></tr>)}
              {!data.models.length && <tr><td colSpan={4} className="muted">No models yet — import documents in Documentation Library → Import.</td></tr>}</tbody></table></div>
        </div>
      )}
      {listTab === 'manuals' && (
      <div className="table-wrap"><table><thead><tr><th>Manual</th><th>Brand</th><th className="num">Pages</th><th>Link</th></tr></thead>
        <tbody>{(data.manuals ?? []).map((d: any) => <tr key={d.id}><td><Link to={`/library/document/${d.id}`}>{d.title}</Link></td><td>{d.brand ?? '—'}</td><td className="num">{d.pages ?? '—'}</td><td>{d.revision_id ? <a className="open-link" href={pdfUrl(d.revision_id, `${d.brand ?? ''} ${d.title}`)} target="_blank" rel="noreferrer">Open <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3l-9 9M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></svg></a> : '—'}</td></tr>)}
          {!(data.manuals ?? []).length && <tr><td colSpan={4} className="muted">No manuals imported yet.</td></tr>}</tbody>
        {(data.manuals ?? []).length > 0 && <tfoot><tr><th colSpan={2}>Total ({data.manuals.length} manuals)</th><th className="num">{data.manuals.reduce((n: number, d: any) => n + (d.pages ?? 0), 0)}</th><th /></tr></tfoot>}</table></div>
      )}
    </div>
  );
}

/** Dashboard charts (plain SVG / CSS, no chart library). */
// same colour family as the bars: follows the theme / accent colour
const PAL = ['var(--inv-bg)', 'color-mix(in srgb, var(--inv-bg) 62%, #3b82f6)', 'color-mix(in srgb, var(--inv-bg) 30%, var(--bg-alt))', 'color-mix(in srgb, var(--inv-bg) 14%, var(--bg-alt))'];
function Donut({ items }: { items: { label: string; n: number }[] }) {
  const total = items.reduce((a, b) => a + b.n, 0) || 1;
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="Parameters by importance">
        <g transform="rotate(-90 70 70)" fill="none" strokeWidth="22">
          {items.map((it, i) => { const len = (it.n / total) * C; const el = <circle key={it.label} cx="70" cy="70" r={R} style={{ stroke: PAL[i % PAL.length] }} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} />; off += len; return el; })}
        </g>
        <text x="70" y="67" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor">{total.toLocaleString()}</text>
        <text x="70" y="84" textAnchor="middle" fontSize="9" fill="currentColor" opacity=".65">parameters</text>
      </svg>
      <ul className="legend">{items.map((it, i) => <li key={it.label}><i style={{ background: PAL[i % PAL.length] }} />{it.label} <b>{it.n.toLocaleString()}</b> <span className="muted">({Math.round((it.n / total) * 100)}%)</span></li>)}</ul>
    </div>
  );
}
function Bars({ rows, max, fmt }: { rows: { label: string; n: number; sub?: string }[]; max?: number; fmt?: (n: number) => string }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.n));
  return <div className="bars">{rows.map((r) => <div className="bar-row" key={r.label}><span className="bar-label" title={r.label}>{r.label}</span><span className="bar-track"><i style={{ width: `${Math.max(1.5, (r.n / m) * 100)}%` }} /></span><b className="bar-val">{fmt ? fmt(r.n) : r.n.toLocaleString()}</b></div>)}</div>;
}
function DashCharts({ data }: { data: any }) {
  const a = data.analytics ?? { importance: [], knowledgeKinds: [], brands: [] };
  const order = ['Important', 'Medium', 'Optional', 'Unrated'];
  const imp = [...a.importance].sort((x: any, y: any) => order.indexOf(x.label) - order.indexOf(y.label));
  const vb: any[] = data.verificationBreakdown ?? [];
  const verif = (t: string) => { const rows = vb.filter((x) => x.t === t); const tot = rows.reduce((n, x) => n + x.n, 0); const ok = rows.filter((x) => x.s === 'Verified').reduce((n, x) => n + x.n, 0); return { tot, ok, pct: tot ? Math.round((ok / tot) * 100) : 0 }; };
  const vp = verif('parameter'), vr = verif('register');
  const models = [...data.models].sort((x: any, y: any) => y.params - x.params).slice(0, 12);
  const kinds = a.knowledgeKinds.slice(0, 11);
  return (
    <div className="charts">
      <section className="chart-card"><h3>Parameters by importance</h3><Donut items={imp} /></section>
      <section className="chart-card"><h3>Verification coverage</h3>
        <Bars rows={[{ label: 'Parameters', n: vp.pct }, { label: 'Registers', n: vr.pct }]} max={100} fmt={(n) => `${n}%`} />
        <p className="small-text muted">Parameters verified: {vp.ok.toLocaleString()} of {vp.tot.toLocaleString()}. Registers verified: {vr.ok.toLocaleString()} of {vr.tot.toLocaleString()}.</p>
        <h3 style={{ marginTop: 14 }}>Parameters by brand</h3>
        <Bars rows={a.brands.filter((b: any) => b.params > 0).map((b: any) => ({ label: b.label, n: b.params }))} />
      </section>
      <section className="chart-card"><h3>Knowledge items by kind</h3><Bars rows={kinds.map((k: any) => ({ label: k.label, n: k.n }))} /></section>
      <section className="chart-card wide"><h3>Parameters per model (top 12)</h3><Bars rows={models.map((m: any) => ({ label: `${m.brand} ${m.name}`, n: m.params }))} /></section>
    </div>
  );
}

// ============ Parameters explorer ============
export function Parameters({ category, userCategory }: { category?: string; userCategory?: number }) {
  const { peekClick, openPeek, currentPeek } = useRowPeek();
  const [sp, setSp] = useSearchParams();
  const q = Object.fromEntries(sp.entries());
  const page = Number(q.page) || 1;
  const { selected } = useModels();
  const { showVerification, showVerificationCol, showEvidence, showExportCsv, showExportJson, showStars, accessButtons } = useUiSettings();
  const { data: tax } = useAsync(() => get('/taxonomy'), []);
  const mineCats = useMyCategories();
  const { data, error, loading, setData, reload } = useAsync(() => get('/parameters', { ...q, verification: showVerification ? q.verification : undefined, evidence: showEvidence ? q.evidence : undefined, model: selected, category: category ?? q.category, ucat: userCategory ?? q.ucat, order_scope: `${window.location.pathname}|${selected ?? ''}`, page, limit: 50 }), [sp.toString(), category, userCategory, selected, showVerification, showEvidence]);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v); else n.delete(k);
    n.delete('page');
    setSp(n, { replace: true });
  };
  const { settings } = useAuth();
  const split = !!settings?.split_view?.enabled;
  const [preview, setPreview] = useState<number | null>(null);
  const [compactOpen, setCompactOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [simple, setSimple] = useState(() => { try { return localStorage.getItem('params_simple') === '1'; } catch { return false; } });
  const setSimpleView = (v: boolean) => { setSimple(v); try { localStorage.setItem('params_simple', v ? '1' : '0'); } catch { /* ignore */ } };
  const activePeekId = Number(currentPeek?.to.match(/^\/parameter\/(\d+)$/)?.[1]) || null;
  const openParameterInSidebar = (r: any) => {
    const rows = data?.rows ?? [];
    const items = rows.map((row: any) => ({ to: `/parameter/${row.id}`, title: `${row.code}${row.name ? ` — ${row.name}` : ''}` }));
    const index = rows.findIndex((row: any) => row.id === r.id);
    if (index >= 0) openPeek(items[index].to, items[index].title, { items, index, selectedModel: selected });
  };
  const [rowNumberMode, setRowNumberMode] = useState(false);
  const rowNumberModeRef = useRef(false);
  rowNumberModeRef.current = rowNumberMode;
  const rowNumberDigits = useRef('');
  const rowNumberTimer = useRef<number | undefined>(undefined);
  const rowNumberHideTimer = useRef<number | undefined>(undefined);
  const parameterRowsRef = useRef<any[]>([]);
  parameterRowsRef.current = data?.rows ?? [];
  const parameterOpenRef = useRef(openParameterInSidebar);
  parameterOpenRef.current = openParameterInSidebar;
  const sidebarActiveRef = useRef(!!currentPeek);
  sidebarActiveRef.current = !!currentPeek;
  useEffect(() => {
    const clearDigits = () => { rowNumberDigits.current = ''; window.clearTimeout(rowNumberTimer.current); };
    const hideNumbers = () => { window.clearTimeout(rowNumberHideTimer.current); rowNumberModeRef.current = false; setRowNumberMode(false); };
    const onKey = (e: KeyboardEvent) => {
      if (!window.location.pathname.startsWith('/kb/')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]') || sidebarActiveRef.current) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape' && rowNumberModeRef.current) { e.preventDefault(); clearDigits(); hideNumbers(); return; }
      if (e.key.toLowerCase() === 'r' || e.code === 'KeyR') {
        e.preventDefault();
        clearDigits();
        if (rowNumberModeRef.current) hideNumbers();
        else {
          rowNumberModeRef.current = true;
          setRowNumberMode(true);
          window.clearTimeout(rowNumberHideTimer.current);
          rowNumberHideTimer.current = window.setTimeout(hideNumbers, 5000);
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || key === 'w' || key === 's') {
        e.preventDefault();
        const main = document.querySelector<HTMLElement>('.main');
        const distance = Math.max(120, (main?.clientHeight ?? window.innerHeight) * 0.75);
        const top = e.key === 'ArrowDown' || key === 's' ? distance : -distance;
        const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (main) main.scrollBy({ top, behavior }); else window.scrollBy({ top, behavior });
        return;
      }
      if (!rowNumberModeRef.current || !/^\d$/.test(e.key)) return;
      e.preventDefault();
      window.clearTimeout(rowNumberHideTimer.current);
      rowNumberDigits.current = `${rowNumberDigits.current}${e.key}`.slice(0, 6);
      window.clearTimeout(rowNumberTimer.current);
      rowNumberTimer.current = window.setTimeout(() => {
        const rowNumber = Number(rowNumberDigits.current);
        clearDigits();
        const row = parameterRowsRef.current[rowNumber - 1];
        if (!row) return;
        hideNumbers();
        parameterOpenRef.current(row);
      }, 650);
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); clearDigits(); window.clearTimeout(rowNumberHideTimer.current); };
  }, []);
  // With no row/sidebar active, Right or D opens the first visible parameter.
  // This works the same way in the regular and simple table layouts.
  const firstRowNavRef = useRef({ rows: data?.rows ?? [], open: openParameterInSidebar, disabled: false });
  firstRowNavRef.current = { rows: data?.rows ?? [], open: openParameterInSidebar, disabled: !!currentPeek || compactOpen || noteOpen || sorting || rowNumberMode };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!window.location.pathname.startsWith('/kb/')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (e.key !== 'ArrowRight' && key !== 'd' && e.code !== 'KeyD') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      const state = firstRowNavRef.current;
      if (state.disabled || !state.rows.length) return;
      e.preventDefault();
      state.open(state.rows[0]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // Alt/Option + V: simple view on / off. Alt/Option + C: Simple view modal
  const simpleRef = useRef(simple);
  simpleRef.current = simple;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (e.code === 'KeyV') { e.preventDefault(); setSimpleView(!simpleRef.current); }
      else if (e.code === 'KeyC') { e.preventDefault(); setCompactOpen((o) => !o); } // Simple view modal
      else if (e.code === 'KeyE') { e.preventDefault(); setNoteOpen(true); }
      else if (e.code === 'KeyS') { e.preventDefault(); setSorting(true); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [sortCol, setSortCol] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  useEffect(() => {
    if (!sorting) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSorting(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [sorting]);
  const pagePath = useLocation().pathname;
  const note = usePageNote(pagePath);
  // sort animation (FLIP): remember where each row was, then slide it from there to its new place
  const rowEls = useRef(new Map<number, HTMLElement>());
  useEffect(() => {
    const id = Number(currentPeek?.to.match(/^\/parameter\/(\d+)$/)?.[1]);
    if (!id) return;
    rowEls.current.get(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [currentPeek?.to]);
  const firstTops = useRef<{ tops: Map<number, number>; moved: number } | null>(null);
  useLayoutEffect(() => {
    const f = firstTops.current;
    if (!f) return;
    firstTops.current = null;
    rowEls.current.forEach((el, id) => {
      const before = f.tops.get(id);
      if (before === undefined) return;
      const dy = before - el.getBoundingClientRect().top;
      if (!dy) return;
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      void el.offsetHeight;
      el.style.transition = 'transform .32s cubic-bezier(.2,.8,.2,1), background-color .9s';
      el.style.transform = '';
      if (id === f.moved) { el.classList.add('row-moved'); setTimeout(() => el.classList.remove('row-moved'), 900); }
    });
  }, [data?.rows]);
  // click a column's icon: sort this page by it (ascending, then descending) and keep that as the user's order
  const sortBy = async (key: 'code' | 'name' | 'function_name') => {
    if (!data) return;
    const dir: 1 | -1 = sortCol?.key === key && sortCol.dir === 1 ? -1 : 1;
    setSortCol({ key, dir });
    try {
      const tops = new Map<number, number>();
      rowEls.current.forEach((el, id) => tops.set(id, el.getBoundingClientRect().top));
      await post('/parameters/sort-order', {
        scope: `${window.location.pathname}|${selected ?? ''}`, key, dir,
        query: { model: selected, category: category ?? q.category, ucat: userCategory ?? q.ucat }, // the whole page data, not just what the filters show now
      });
      firstTops.current = { tops, moved: -1 };
      reload();
    } catch { toast('Could not sort', 'error'); }
  };
  const moveRow = (i: number, d: number) => {
    if (!data) return;
    const tops = new Map<number, number>();
    rowEls.current.forEach((el, id) => tops.set(id, el.getBoundingClientRect().top));
    firstTops.current = { tops, moved: data.rows[i].id };
    const rows = [...data.rows];
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    setSortCol(null);
    [rows[i], rows[j]] = [rows[j], rows[i]];
    setData({ ...data, rows });
    put('/me/param-order', { scope: `${window.location.pathname}|${selected ?? ''}`, offset: (data.page - 1) * data.limit, ids: rows.map((r: any) => r.id) }).catch(() => toast('Could not save the order', 'error'));
  };
  const sortBtn = (key: 'code' | 'name' | 'function_name') => sorting && (
    <button type="button" className={`th-sort ${sortCol?.key === key ? 'on' : ''}`} aria-label={`Sort by ${key === 'function_name' ? 'common function' : key}: ${sortCol?.key === key && sortCol.dir === 1 ? 'descending' : 'ascending'}`} title={sortCol?.key === key && sortCol.dir === 1 ? 'Descending' : 'Ascending'} onClick={() => sortBy(key)}>
      <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M6 1L10 6H2z" fill="currentColor" opacity={sortCol?.key === key && sortCol.dir === -1 ? 0.25 : 1} /><path d="M6 13L2 8h8z" fill="currentColor" opacity={sortCol?.key === key && sortCol.dir === 1 ? 0.25 : 1} /></svg>
    </button>
  );
  const myName = userCategory ? mineCats.categories.find((c) => c.id === userCategory)?.name ?? (mineCats.loaded ? 'Category not found' : '…') : null;
  const catName = myName ?? (category && tax ? tax.find((c: any) => c.slug === category)?.name : null);
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Knowledge Base', to: '/parameters' }, { label: catName ?? 'All Parameters' }]} />
      <div className="row between"><h1>{myName && <><MineIcon size={20} /> </>}{catName ?? 'All Parameters'}</h1>
        <div className="row">{showExportCsv && <button className="small" onClick={() => download(`/export?scope=parameters&format=csv${category ? '&category=' + category : ''}`)}>Export CSV</button>}{showExportJson && <button className="small" onClick={() => download(`/export?scope=parameters&format=json${category ? '&category=' + category : ''}`)}>Export JSON</button>}</div></div>
      <ModelTabs />
      <SplitView enabled={split} leftTitle="Parameters" rightTitle="Record preview" right={<RecordPreview kind="parameter" id={preview} />} left={<>
      <div className="row params-filters" style={{ marginBottom: 12 }}>
        {sorting && <button type="button" className="small primary" style={{ order: 98, marginLeft: 'auto' }} onClick={() => setSorting(false)}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginRight: 5, verticalAlign: '-2px' }}><path d="M5 12.5l4.5 4.5L19 7" /></svg>Done</button>}
        {!sorting && <span style={{ order: 99, marginLeft: 'auto' }}><PageMenu hasNote={!!note.html} onCompact={() => setCompactOpen(true)} onNote={() => setNoteOpen(true)} onSort={() => setSorting(true)} simpleOn={simple} onSimple={setSimpleView} /></span>}
        <SearchBox icon="filter" placeholder="Filter this list: code, name, description…" value={q.q ?? ''} onChange={(v) => set('q', v)} style={{ minWidth: 300 }} aria-label="Search parameters" />
        {showStars && <div className="star-group" role="radiogroup" aria-label="Importance">{([['', 'All', 0], ['Important', '3 stars — Important', 3], ['Medium', '2 stars — Medium', 2], ['Optional', '1 star — Optional', 1]] as [string, string, number][]).map(([v, label, n]) => <button key={v} role="radio" aria-checked={(q.importance ?? '') === v} title={label} className={(q.importance ?? '') === v ? 'active' : ''} onClick={() => set('importance', v)}>{n === 0 ? 'All' : Array.from({ length: n }, (_, i) => <StarIcon key={i} />)}</button>)}</div>}
        {!showStars && <select className="ctl" value={q.importance ?? ''} onChange={(e) => set('importance', e.target.value)} aria-label="Importance"><option value="">Any importance</option><option>Important</option><option>Medium</option><option>Optional</option></select>}
        {showEvidence && <select className="ctl" value={q.evidence ?? ''} onChange={(e) => set('evidence', e.target.value)} aria-label="Evidence status"><option value="">Any evidence</option>{['Explicitly Documented', 'Calculated from Documented Data', 'Cross-Referenced', 'Unverified', 'Conflicting'].map((s) => <option key={s}>{s}</option>)}</select>}
        {accessButtons && <div className="star-group" role="radiogroup" aria-label="Access">{([['', 'All'], ['Read', 'Read'], ['Write', 'Write']] as [string, string][]).map(([v, l]) => <button key={v} role="radio" aria-checked={(q.access ?? '') === v} aria-label={l} className={(q.access ?? '') === v ? 'active' : ''} onClick={() => set('access', v)}><span className="lbl-full">{l}</span><span className="lbl-short">{l === 'All' ? 'All' : l[0]}</span></button>)}</div>}
        {!accessButtons && <select className="ctl" value={q.access ?? ''} onChange={(e) => set('access', e.target.value)} aria-label="Access type"><option value="">Read / Write</option><option>Read</option><option>Write</option></select>}
        {showVerification && <select className="ctl" value={q.verification ?? ''} onChange={(e) => set('verification', e.target.value)} aria-label="Verification status"><option value="">Any verification</option>{['Verified', 'Unverified', 'Requires Manual Verification', 'Documentation Conflict'].map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      <ErrorBox e={error} />
      <PageNoteBar html={note.html} onEdit={() => setNoteOpen(true)} />
      {compactOpen && <CompactModal rows={data?.rows ?? []} onClose={() => setCompactOpen(false)} onOpenSidebar={openParameterInSidebar} activeId={activePeekId} />}
      {noteOpen && <PageNoteModal path={pagePath} title={catName ?? 'All Parameters'} initial={note.html} onClose={() => setNoteOpen(false)} onSaved={note.setHtml} />}
      {loading && !data ? <Loading /> : (
        <>
          {simple && !sorting ? (
            <div className="table-wrap"><SimpleTable rows={data?.rows ?? []} renderCode={(r) => <Link to={`/parameter/${r.id}`}>{r.code}</Link>} onOpenSidebar={openParameterInSidebar} activeId={activePeekId} rowNumbers={rowNumberMode} /></div>
          ) : (
          <div className="table-wrap"><table>
            <thead><tr>{sorting && <th aria-label="Move" style={{ width: 64 }}>Move</th>}<th>Brand / Model</th><th>Code{sortBtn('code')}</th><th>Name{sortBtn('name')}</th><th>Common function{sortBtn('function_name')}</th><th>Unit</th><th>Default</th><th>Range</th><th>Importance</th>{showVerificationCol && <th>Verification</th>}<th>Action</th></tr></thead>
            <tbody>{data?.rows.map((p: any, ri: number) => (
              <tr key={p.id} ref={(el) => { if (el) rowEls.current.set(p.id, el); else rowEls.current.delete(p.id); }} className={`${split && preview === p.id ? 'sel ' : ''}${currentPeek?.to === `/parameter/${p.id}` ? 'peek-current' : ''}`} style={{ cursor: sorting ? 'default' : 'pointer' }} onClick={(e) => { if (sorting) return; const target = e.target as HTMLElement; if (target.closest('[data-annotation-target], [role="button"], button, input, select, textarea, summary, label')) return; if (split) { if (!target.closest('a')) setPreview(p.id); } else {
                const rows = data?.rows ?? [];
                const items = rows.map((row: any) => ({ to: `/parameter/${row.id}`, title: `${row.code}${row.name ? ` — ${row.name}` : ''}` }));
                peekClick(e, items[ri].to, items[ri].title, { items, index: ri, selectedModel: selected });
              } }}>
                {sorting && <td className={`sort-cell ${rowNumberMode ? 'row-number-cell' : ''}`}>{rowNumberMode && <span className="row-number-hint">{ri + 1}</span>}<button type="button" className="small icon-only" disabled={ri === 0} aria-label="Move up" title="Move up" onClick={() => moveRow(ri, -1)}>▲</button><button type="button" className="small icon-only" disabled={ri >= (data?.rows.length ?? 0) - 1} aria-label="Move down" title="Move down" onClick={() => moveRow(ri, 1)}>▼</button></td>}
                <td className={rowNumberMode && !sorting ? 'row-number-cell' : undefined}>{rowNumberMode && !sorting && <span className="row-number-hint">{ri + 1}</span>}<div className={rowNumberMode && !sorting ? 'row-number-content' : undefined}>{p.brand}<div className="small-text muted"><ModelName name={p.model} brand={p.brand} /></div></div></td>
                <td className="code"><Link to={`/parameter/${p.id}`} onClick={(e) => { if (split) { e.preventDefault(); setPreview(p.id); } }}>{p.code}</Link></td>
                <td>{p.name ?? <Val v={null} />}</td>
                <td>{p.function_slug ? <Link to={`/function/${p.function_slug}`}>{p.function_name}</Link> : <span className="faint">Unmapped</span>}</td>
                <td><Val v={p.unit} /></td><td><Val v={p.default_value} /></td>
                <td>{p.min_value || p.max_value ? `${p.min_value ?? '?'} … ${p.max_value ?? '?'}` : <Val v={null} />}</td>
                <td><ImportanceBadge v={p.importance} /></td>
                {showVerificationCol && <td><VerifBadge s={p.verification_status} /></td>}
                <td onClick={(e) => e.stopPropagation()}><div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}><ManualButton rowId={`p${p.id}`} manual={p.manual} /><CategoryPicker parameterId={p.id} value={p.my_category_ids ?? []} onChange={(ids) => { if (userCategory && !ids.includes(userCategory)) reload(); else data && setData({ ...data, rows: data.rows.map((r: any) => (r.id === p.id ? { ...r, my_category_ids: ids } : r)) }); }} /></div></td>
              </tr>))}
              {!data?.rows.length && <tr><td colSpan={(showVerificationCol ? 10 : 9) + (sorting ? 1 : 0)} className="empty">No parameters match. Parameters appear after staged import records are approved in the Verification Center.</td></tr>}</tbody></table></div>
          )}
          {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />}
        </>)}
      </>} />
    </div>
  );
}

// ============ Common function → brand implementations ============
export function FunctionPage() {
  const { peekClick } = useRowPeek();
  const { slug: fslug } = useParams();
  const { data: raw, error, loading } = useAsync(() => get(`/functions/${fslug}`), [fslug]);
  const { selected } = useModels();
  const data = raw && selected ? { ...raw, parameters: raw.parameters.filter((p: any) => p.model_id === selected), registers: raw.registers.filter((r: any) => r.model_id === selected) } : raw;
  usePageInfo(data ? { title: data.name, context: { entityType: 'common_function', functionSlug: fslug } } : null);
  if (error) return <div className="page"><ErrorBox e={error} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Knowledge Base', to: '/parameters' }, { label: data.category, to: `/kb/${data.category_slug}` }, { label: data.name }]} />
      <PageNoteTools title="Function" />
      <div className="row between" style={{ marginBottom: 8 }}>
        <h1 style={{ margin: 0 }}>{data.name} <InfoIcon title={data.name} text={data.short_description || 'No description recorded.'} /></h1>
      </div>
      {data.short_description && <p className="muted prose">{data.short_description} <span className="badge dashed">generic concept — not a manufacturer fact</span></p>}
      <ModelTabs />
      <h2>Brand-specific implementations</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Brand / Model</th><th>Code</th><th>Manufacturer name</th><th>Default</th><th>Range</th><th>Equivalence</th><th>Verification</th><th>Source</th></tr></thead>
        <tbody>{data.parameters.map((p: any) => (
          <tr key={p.id} style={{ cursor: 'pointer' }} onClick={(e) => peekClick(e, `/parameter/${p.id}`, `${p.code}${p.name ? ' — ' + p.name : ''}`)}>
            <td>{p.brand}<div className="small-text muted"><ModelName name={p.model} brand={p.brand} /></div></td>
            <td className="code"><Link to={`/parameter/${p.id}`}>{p.code}</Link></td><td>{p.name}</td>
            <td><Val v={p.default_value} unit={p.unit} /></td><td>{p.min_value || p.max_value ? `${p.min_value ?? '?'} … ${p.max_value ?? '?'}` : <Val v={null} />}</td>
            <td><EquivBadge s={p.equivalence} note={p.equivalence_note} />{p.equivalence_note && <div className="small-text muted" style={{ maxWidth: 280 }}>{p.equivalence_note}</div>}</td>
            <td><VerifBadge s={p.verification_status} /></td>
            <td className="small-text">{p.evidence_count} evidence</td>
          </tr>))}
          {!data.parameters.length && <tr><td colSpan={8} className="muted">Not Documented — no approved parameter is mapped to this function yet.</td></tr>}</tbody></table></div>
      {data.registers.length > 0 && (<><h2 style={{ marginTop: 20 }}>Modbus registers</h2>
        <div className="table-wrap"><table><thead><tr><th>Brand / Model</th><th>Original address</th><th>Name</th><th>Access</th><th>Scaling</th><th>Verification</th></tr></thead>
          <tbody>{data.registers.map((r: any) => <tr key={r.id} style={{ cursor: 'pointer' }} onClick={(e) => peekClick(e, `/register/${r.id}`, `${r.original_address}${r.name ? ' — ' + r.name : ''}`)}><td>{r.brand}<div className="small-text muted"><ModelName name={r.model} brand={r.brand} /></div></td><td className="code"><Link to={`/register/${r.id}`}>{r.original_address}</Link></td><td>{r.name}</td><td><Val v={r.access} /></td><td><Val v={r.scaling} /></td><td><VerifBadge s={r.verification_status} /></td></tr>)}</tbody></table></div></>)}
      {data.modelsWithoutRecord.length > 0 && <p className="muted small-text" style={{ marginTop: 14 }}>No record for this function (shown as <i>Not Documented</i> in comparison): {data.modelsWithoutRecord.map((m: any) => `${m.brand} ${m.name}`).join(', ')}.</p>}
    </div>
  );
}

// ============ Research detail pages (dynamic URLs) ============
const LEVELS = [['overview', 'Details'], ['explanation', 'Explanation'], ['original', 'Manual page']] as const;
/** Earlier tab addresses (/detailed, /advanced, /source, /purpose, /scaling) open the tab that now holds that content. */
const LEVEL_ALIAS: Record<string, string> = { detailed: 'explanation', advanced: 'explanation', source: 'overview', purpose: 'overview', scaling: 'overview' };
const levelOf = (lv?: string) => { const k = LEVEL_ALIAS[lv ?? ''] ?? lv; return (LEVELS.find(([x]) => x === k)?.[0] ?? 'overview') as string; };

function EvidenceList({ evidence, selected, onSelect }: { evidence: any[]; selected: number | null; onSelect: (i: number) => void }) {
  if (!evidence.length) return <div className="err">Page Reference Not Verified — no source reference is recorded for this record.</div>;
  return (
    <div className="stack">
      {evidence.map((e, i) => (
        <div className="card" key={e.id} style={selected === i ? { borderColor: 'var(--fg)' } : undefined}>
          <div className="row between">
            <div><b>{e.document_title}</b> <span className="badge dashed">{e.role}</span> <EvBadge s={e.evidence_status} /></div>
            <QuoteBadge s={e.quote_match} />
          </div>
          <div className="small-text muted">
            {e.revision_label ? `Revision ${e.revision_label} · ` : ''}{e.original_filename} · PDF page index <b>{e.page_index ?? '?'}</b>
            {e.printed_page ? ` · printed page ${e.printed_page}` : ''}
            {e.section ? ` · Section: ${e.section}` : ''}{e.table_ref ? ` · ${e.table_ref}` : ''}
          </div>
          {e.extracted_text && <div className="evidence-quote">{e.extracted_text}</div>}
          <div className="row">
            <button className="small" onClick={() => onSelect(i)}>Show page here</button>
            {e.page_index && <Link className="btn small" to={`/library/revision/${e.revision_id}/page/${e.page_index}`}>Open in viewer</Link>}
            <a className="btn small" href={pdfUrl(e.revision_id, `${e.brand ?? ''} ${e.model ?? e.document_title ?? 'manual'}`, e.page_index ?? 1)} target="_blank" rel="noreferrer">Open original PDF <span aria-hidden="true">↗</span></a>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Vertical tabs: section names on the left, the chosen section's content on the right. */
function VTabs({ tabs }: { tabs: { key: string; label: string; count?: number; empty?: boolean; hint?: string; body: ReactNode }[] }) {
  const visibleTabs = tabs.filter((t) => !t.empty);
  const [k, setK] = useState(visibleTabs[0]?.key);
  const cur = visibleTabs.find((t) => t.key === k) ?? visibleTabs[0];
  if (!cur) return null;
  return (
    <div className="vtabs">
      <div className="vtabs-list" role="tablist" aria-orientation="vertical">
        {visibleTabs.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={cur.key === t.key} className={`vtab ${cur.key === t.key ? 'active' : ''}`} onClick={() => setK(t.key)}>
            <span>{t.label}</span>{t.count != null && <span className="badge dashed">{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="vtabs-panel" role="tabpanel">
        <h3>{cur.label}</h3>{cur.hint && <p className="small-text muted vtabs-hint">{cur.hint}</p>}
        {cur.body}
      </div>
    </div>
  );
}

function Explanations({ items }: { items: any[] }) {
  if (!items.length) return <p className="muted">No curated explanation has been added. Only text documented in the manual is shown on this page.</p>;
  return <>{items.filter((x) => x.is_current).map((x) => <div key={x.id} className="card" style={{ marginBottom: 8 }}><span className="badge">{x.level}</span> <span className="badge dashed">{x.language}</span> <EvBadge s={x.evidence_status} /><p style={{ whiteSpace: 'pre-wrap' }}>{x.body}</p></div>)}</>;
}

function Related({ d, kind }: { d: any; kind: 'parameter' | 'register' }) {
  return (
    <div className="stack">
      {d.relationships?.length > 0 && (
        <div><h3>Relationships</h3><div className="table-wrap"><table><thead><tr><th>Kind</th><th>Related item</th><th>Note</th></tr></thead><tbody>
          {d.relationships.map((r: any) => (
            <tr key={r.id}><td><span className={`badge ${r.relation_kind.startsWith('documented') ? 'strong' : 'dashed'}`}>{r.relation_kind.replace(/_/g, ' ')}</span></td>
              <td>{r.other?.missing ? 'Unavailable' : <Link to={`/${r.other.type === 'parameter' ? 'parameter' : r.other.type === 'modbus_register' ? 'register' : 'function'}/${r.other.type === 'common_function' ? r.other.slug : r.other.id}`}>{r.other.brand ? `${r.other.brand} ${r.other.model} — ` : ''}{r.other.label} {r.other.name && r.other.type !== 'common_function' ? r.other.name : ''}</Link>}</td><td className="small-text">{r.note}</td></tr>))}
        </tbody></table></div><p className="small-text muted">“Research suggestion” is not an established technical dependency. Only “documented” kinds cite a manual.</p></div>
      )}
      {kind === 'parameter' && d.sameModelSameFunction?.length > 0 && <div><h3>Other parameters of this model with the same common function</h3>{d.sameModelSameFunction.map((s: any) => <div key={s.id}><Link to={`/parameter/${s.id}`}>{s.code}</Link> {s.name} <EquivBadge s={s.equivalence} /></div>)}</div>}
      {kind === 'parameter' && d.registers?.length > 0 && <div><h3>Modbus registers mapped to the same function (this model)</h3>{d.registers.map((r: any) => <div key={r.id}><Link to={`/register/${r.id}`} className="code">{r.original_address}</Link> {r.name}</div>)}</div>}
      {kind === 'register' && d.communicationParameters?.length > 0 && <div><h3>Communication parameters of this model</h3>{d.communicationParameters.map((p: any) => <div key={p.id}><Link to={`/parameter/${p.id}`} className="code">{p.code}</Link> {p.name} <span className="muted small-text">({p.function_name})</span></div>)}</div>}
      {d.otherBrandImplementations?.length > 0 && <div><h3>Same function in other brands/models</h3><div className="table-wrap"><table className="exp-table"><thead><tr><th>Brand / model</th><th>{kind === 'register' ? 'Address' : 'Code'}</th><th>Name</th><th>Match</th></tr></thead><tbody>{d.otherBrandImplementations.map((s: any) => <tr key={s.id}><td><b>{s.brand}</b> <span className="muted"><ModelName name={s.model} /></span></td><td><Link to={`/${kind}/${s.id}`} className="code">{s.code ?? s.original_address}</Link></td><td>{s.name}</td><td>{s.equivalence && <EquivBadge s={s.equivalence} />}</td></tr>)}</tbody></table></div></div>}
      {kind === 'register' && d.sameModelRegisters?.length > 0 && <details><summary>Other registers of this model ({d.sameModelRegisters.length})</summary>{d.sameModelRegisters.map((r: any) => <div key={r.id}><Link to={`/register/${r.id}`} className="code">{r.original_address}</Link> {r.name}</div>)}</details>}
    </div>
  );
}

/** Resolve short ids (/parameter/:id, /register/:id) to the canonical research URL. */
export function ResolveEntity({ kind }: { kind: 'parameter' | 'register' }) {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const lv = /^[a-z]+$/.test(sp.get('level') ?? '') ? `/${sp.get('level')}` : '';
  const { data, error } = useAsync(() => get(kind === 'parameter' ? `/parameters/${id}` : `/registers/${id}`), [id]);
  if (error) return <div className="page"><ErrorBox e={error} /><p>This research target is unavailable. It was not redirected elsewhere.</p></div>;
  if (!data) return <div className="page"><Loading /></div>;
  return <Navigate replace to={kind === 'parameter' ? `/research/parameters/${data.brand_slug}/${data.model_slug ?? slug(data.model)}/${data.id}${lv}` : `/research/modbus/${data.brand_slug}/${slug(data.model)}/registers/${data.id}${lv}`} />;
}

function RecordSummary({ id }: { id: number }) {
  const { data: d, error } = useAsync(() => get(`/parameters/${id}`), [id]);
  if (error) return <ErrorBox e={error} />;
  if (!d) return <Loading />;
  return (
    <div className="stack">
      <h3><Link to={`/parameter/${d.id}`}>{d.brand} <ModelName name={d.model} /> — <span className="mono">{d.code}</span></Link></h3>
      <div className="row"><VerifBadge s={d.verification_status} /><EquivBadge s={d.equivalence} note={d.equivalence_note} /></div>
      <div className="table-wrap"><table><tbody>
        <Field k="Name">{d.name ?? <Val v={null} />}</Field><Field k="Unit"><Val v={d.unit} /></Field><Field k="Default"><Val v={d.default_value} /></Field>
        <Field k="Minimum"><Val v={d.min_value} /></Field><Field k="Maximum"><Val v={d.max_value} /></Field><Field k="Access"><Val v={d.access_type} /></Field>
        <Field k="Description">{d.description_en ?? <Val v={null} />}</Field>
      </tbody></table></div>
      {d.equivalence_note && <div className="ok-box small-text">{d.equivalence_note}</div>}
      {d.evidence[0] ? <div className="small-text muted">Source: {d.evidence[0].document_title}, PDF page {d.evidence[0].page_index}{d.evidence[0].printed_page ? ` (printed ${d.evidence[0].printed_page})` : ''} — <Link to={`/library/revision/${d.evidence[0].revision_id}/page/${d.evidence[0].page_index}`}>open page</Link></div> : <div className="small-text">Page Reference Not Verified</div>}
    </div>
  );
}

/** Right-pane preview used by list pages in split view: record summary + the original manual page. */
function RecordPreview({ kind, id }: { kind: 'parameter' | 'register'; id: number | null }) {
  const { data: d, error } = useAsync(() => (id ? get(kind === 'parameter' ? `/parameters/${id}` : `/registers/${id}`) : Promise.resolve(null)), [kind, id]);
  const [po, setPo] = useState<number | null>(null);
  useEffect(() => setPo(null), [id]);
  if (!id) return <div className="empty">Click a record on the left to open it here.</div>;
  if (error) return <ErrorBox e={error} />;
  if (!d) return <Loading />;
  const ev = d.evidence?.[0];
  return (
    <div className="stack">
      <h3><Link to={`/${kind}/${d.id}`}>{d.brand} <ModelName name={d.model} /> — <span className="mono">{kind === 'parameter' ? d.code : d.original_address}</span></Link> <span className="small-text muted">(open full page)</span></h3>
      <div className="row"><VerifBadge s={d.verification_status} />{kind === 'parameter' && <><EvBadge s={d.evidence_status} /><EquivBadge s={d.equivalence} note={d.equivalence_note} /></>}</div>
      <div className="table-wrap"><table><tbody>
        {kind === 'parameter' ? (<>
          <Field k="Name">{d.name ?? <Val v={null} />}</Field><Field k="Unit"><Val v={d.unit} /></Field><Field k="Default"><Val v={d.default_value} /></Field>
          <Field k="Minimum"><Val v={d.min_value} /></Field><Field k="Maximum"><Val v={d.max_value} /></Field><Field k="Access"><Val v={d.access_type} /></Field>
          <Field k="Description">{d.description_en ?? <Val v={null} />}</Field>
        </>) : (<>
          <Field k="Name">{d.name ?? <Val v={null} />}</Field><Field k="Function code(s)"><Val v={d.function_codes} /></Field><Field k="Access"><Val v={d.access} /></Field>
          <Field k="Data type"><Val v={d.data_type} /></Field><Field k="Scaling"><Val v={d.scaling} /></Field><Field k="Unit"><Val v={d.unit} /></Field>
          <Field k="Description">{d.description ?? <Val v={null} />}</Field>
        </>)}
      </tbody></table></div>
      {ev ? <PageViewer overlay revisionId={ev.revision_id} page={po ?? ev.page_index ?? 1} onPage={setPo} resetPage={() => setPo(null)} quoteMatch={ev.quote_match} highlightQuote={ev.extracted_text} /> : <p className="muted small-text">No source page is linked to this record.</p>}
    </div>
  );
}

function ResearchFrame({ crumbs, title, subtitle, level, base, evidence, children, entity, contextExtra, others, modelTabs }: any) {
  const { settings } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [sel, setSel] = useState<number | null>(0);
  const [pageOverride, setPageOverride] = useState<number | null>(null);
  const [rightMode, setRightMode] = useState<'source' | number>('source');
  const pageRef = useRef<HTMLDivElement>(null);
  const previousLevel = useRef(level);
  useResearchTabShortcuts();
  const ev = evidence[sel ?? 0];
  const split = settings?.split_view?.enabled;
  usePageInfo({ title: typeof title === 'string' ? title : undefined, context: { ...contextExtra, depth: level }, modelId: modelTabs?.modelId });
  useEffect(() => setPageOverride(null), [sel]);
  useLayoutEffect(() => {
    if (previousLevel.current === level) return;
    previousLevel.current = level;
    const page = pageRef.current;
    if (!page) return;
    page.classList.remove('research-view-shake');
    void page.offsetWidth;
    page.classList.add('research-view-shake');
    const timer = setTimeout(() => page.classList.remove('research-view-shake'), 320);
    return () => clearTimeout(timer);
  }, [level]);
  const body = (
    <>
      <ResearchLevelTabs level={level} onSelect={(k) => nav(`${base}/${k === 'overview' ? '' : k}`.replace(/\/$/, ''))} />
      {typeof children === 'function' ? children({ sel, setSel, ev, pageOverride, setPageOverride }) : children}
    </>
  );
  return (
    <AnnotationScope researchUrl={loc.pathname} context={{ ...contextExtra, level }}>
      <div ref={pageRef} className="page">
        <Crumbs items={crumbs} />
        <PageNoteTools title="Details" />
        <div className="row between" style={{ marginBottom: 8 }}>
          <div><h1 style={{ marginBottom: 2 }}>{title}</h1><div className="muted">{subtitle}</div></div>
        </div>
        {modelTabs && <ModelTabs record={modelTabs} />}
        <SplitView
          enabled={!!split && (!!ev || rightMode !== 'source')}
          leftTitle="Research"
          rightTitle={
            <span className="row">
              <select value={String(rightMode)} onChange={(e) => setRightMode(e.target.value === 'source' ? 'source' : Number(e.target.value))} aria-label="Right pane content">
                <option value="source">Original manual page{ev ? ` (p.${pageOverride ?? ev.page_index})` : ''}</option>
                {(others ?? []).map((o: any) => <option key={o.id} value={o.id}>Compare: {o.brand} {truncate(o.model)} {o.code}</option>)}
              </select>
            </span>
          }
          left={body}
          right={rightMode !== 'source' ? <RecordSummary id={rightMode} /> : ev ? <PageViewer overlay revisionId={ev.revision_id} page={pageOverride ?? ev.page_index ?? 1} onPage={setPageOverride} resetPage={() => setPageOverride(null)} quoteMatch={ev.quote_match} highlightQuote={ev.extracted_text} /> : null}
        />
      </div>
    </AnnotationScope>
  );
}

function useResearchTabShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      const key = e.key.toLowerCase();
      const index = key === 'z' || e.code === 'KeyZ' ? 0 : key === 'x' || e.code === 'KeyX' ? 1 : key === 'c' || e.code === 'KeyC' ? 2 : -1;
      if (index < 0) return;
      const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.page .tabs[role="tablist"] > button[role="tab"]'));
      const destination = tabs[index];
      if (!destination) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      destination.click();
      destination.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
}

function ResearchLevelTabs({ level, onSelect }: { level: string; onSelect: (level: string) => void }) {
  const mobile = useMobileViewport();
  const shortcuts = ['Z', 'X', 'C'];
  return (
    <div className="research-level-bar">
      <div className="tabs research-level-tabs" role="tablist">
        {LEVELS.map(([key, label], index) => (
          <button key={key} role="tab" aria-selected={level === key} aria-keyshortcuts={shortcuts[index]} title={mobile ? undefined : `${label} (${shortcuts[index]})`} className={`tab ${level === key ? 'active' : ''}`} onClick={() => onSelect(key)}>{label}</button>
        ))}
      </div>
      <div className="research-controls-slot" />
    </div>
  );
}

function Field({ k, children, help }: { k: string; children: any; help?: string }) {
  return <tr><th style={{ width: 200, textTransform: 'none', letterSpacing: 0, fontSize: '.84rem' }}>{k} {help && <InfoIcon title={k} text={help} />}</th><td>{children}</td></tr>;
}

export function ParameterResearch() {
  const { id, level: lv, brand, model } = useParams();
  const level = levelOf(lv);
  const { data: d, error, loading, reload } = useAsync(() => get(`/parameters/${id}`), [id]);
  const { settings, user } = useAuth();
  if (error) return <div className="page"><ErrorBox e={error} /><p>The referenced parameter is unavailable. You are not being redirected to a different record.</p></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const base = `/research/parameters/${brand}/${model}/${id}`;
  return (
    <ResearchFrame
      level={level} base={base} evidence={d.evidence} others={d.otherBrandImplementations.concat(d.sameModelSameFunction)}
      crumbs={[{ label: 'Home', to: '/' }, { label: d.category ?? 'Parameters', to: d.category_slug ? `/kb/${d.category_slug}` : '/parameters' }, ...(d.function_slug ? [{ label: d.function_name, to: `/function/${d.function_slug}` }] : []), { label: <>{d.brand} <ModelName name={d.model} /></>, to: `/model/${d.model_id}` }, { label: `Parameter ${d.code}` }, { label: LEVELS.find(([k]) => k === level)![1] }]}
      title={<span><span className="mono">{d.code}</span> — {d.name ?? 'Unnamed in extraction'} <InfoIcon title={d.function_name ?? d.code} text={d.function_short || d.description_en || 'No short description recorded.'} more={`${base}/explanation`} /></span>}
      subtitle={<>{d.brand} <ModelName name={d.model} /> · {d.function_name ? <>common function: <Link to={`/function/${d.function_slug}`}>{d.function_name}</Link></> : 'not mapped to a common function'}</>}
      entity={d}
      modelTabs={{ kind: 'parameter', modelId: d.model_id, level, counterparts: d.otherBrandImplementations }}
      contextExtra={{ entityType: 'parameter', entityId: d.id, parameterId: d.id, brandId: d.brand_id, modelId: d.model_id }}
    >
      {({ sel, setSel, pageOverride, setPageOverride }: any) => (
        <>
          {level === 'overview' && (
            <div className="stack">
              {d.is_demo ? <div className="row"><span className="badge warn">DEMO DATA – NOT VERIFIED</span></div> : null}
              <div className="table-wrap"><table className="research-fields"><tbody>
                <Field k="Manufacturer parameter">{d.code}</Field><Field k="Manufacturer name">{d.name ?? <Val v={null} />}</Field>
                <Field k="Description (English)">{d.description_en ? <Annotatable as="span" contentKey={`param:${d.id}:desc`} text={d.description_en} /> : <Val v={null} />}</Field>
                <Field k="Unit"><Val v={d.unit} /></Field><Field k="Default value" help="Exactly as printed in the manual. Destination/capacity-dependent defaults keep the manual's wording."><div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'space-between' }}><div><Val v={d.default_value} /></div>{d.options?.length > 0 && (<div style={{ minWidth: 220, flex: '0 1 60%' }}><div className="small-text faint" style={{ fontWeight: 600, marginBottom: 4 }}>Option values</div><table className="exp-table"><tbody>{(() => { const matches = d.options.map((o: any) => isDefaultOption(d.default_value, String(o.value), o.label)); const primary = matches.indexOf(true); return d.options.map((o: any, k: number) => { const matched = matches[k]; const selected = matched && k === primary; return <tr key={k} className={selected ? 'exp-opt-selected' : matched ? 'exp-opt-related' : undefined}><td style={{ width: 60 }}><span className={`exp-val code ${selected ? 'cv-selected' : matched ? 'cv-related' : ''}`}>{o.value}</span></td><td>{matched ? renderDefaultTextMatches(o.label, d.default_value) : o.label}</td></tr>; }); })()}</tbody></table></div>)}</div></Field>
                <Field k="Minimum"><Val v={d.min_value} /></Field><Field k="Maximum"><Val v={d.max_value} /></Field><Field k="Resolution"><Val v={d.resolution} /></Field>
                <Field k="Access"><Val v={d.access_type} /></Field>
                {d.menus?.length > 0 && <Field k="Also in menus"><div className="row">{d.menus.map((m: any) => <Link key={m.id} to={`/kb/${m.slug}`} className="badge">{m.name}</Link>)}</div></Field>}
                {d.links?.length > 0 && <Field k="Also used for"><div className="row">{d.links.map((l: any) => <Link key={l.function_id} to={`/function/${l.slug}`} className="badge" title={l.equivalence ?? 'Not classified'}>{l.name}{l.equivalence ? ` · ${l.equivalence}` : ''}</Link>)}</div></Field>}
                <Field k="My categories" help="Your own private categories. Only you can see them."><ParameterMyCategories parameterId={d.id} /></Field>
              </tbody></table></div>
              {d.equivalence_note && <div className="ok-box"><b>Equivalence note:</b> {d.equivalence_note}</div>}
              {d.my_menus?.length > 0 && <div className="small-text"><b>My menus:</b> {d.my_menus.map((m: any) => <Link key={m.id} to={`/kb/${m.slug}`} className="badge" style={{ marginLeft: 4 }}>{m.name}</Link>)}</div>}
              {d.my_links?.length > 0 && <div className="small-text"><b>My functions:</b> {d.my_links.map((l: any) => <Link key={l.function_id} to={`/function/${l.slug}`} className="badge" title={l.equivalence ?? 'Not classified'} style={{ marginLeft: 4 }}>{l.name}{l.equivalence ? ` · ${l.equivalence}` : ''}</Link>)}</div>}
              <FunctionsEditor key={`fn-${d.id}-${(d.my_menus ?? []).length}-${(d.menus ?? []).length}`} d={d} onSaved={reload} admin={user?.role === 'super_admin'} />
              {user?.role === 'super_admin' && <ParameterEditor d={d} onSaved={reload} />}
              <h3>Source in the manual</h3>
              <EvidenceList evidence={d.evidence} selected={sel} onSelect={setSel} />
            </div>
          )}
          {level === 'explanation' && (
            <div className="stack">
              <VTabs tabs={[
                { key: 'desc', label: 'Description', empty: !d.description_en, hint: 'As documented in the manual', body: d.description_en ? <div className="prose"><Annotatable contentKey={`param:${d.id}:desc`} text={d.description_en} /></div> : <p className="muted">Not documented.</p> },
                { key: 'cond', label: 'Setting conditions', empty: !d.setting_conditions, hint: 'When it can or cannot be changed', body: d.setting_conditions ? <div className="exp-note"><Annotatable contentKey={`param:${d.id}:cond`} text={d.setting_conditions} /></div> : <p className="muted">Not documented.</p> },
                { key: 'cur', label: 'Curated explanations', empty: !d.explanations.some((x: any) => x.is_current && (x.level === 'short' || x.level === 'detailed')), body: <Explanations items={d.explanations.filter((x: any) => x.level === 'short' || x.level === 'detailed')} /> },
                { key: 'rel', label: 'Related', hint: 'Same function in this and other models', body: <Related d={d} kind="parameter" /> },
                { key: 'adv', label: 'Advanced technical', empty: !d.explanations.some((x: any) => x.is_current && (x.level === 'advanced' || x.level === 'manufacturer')), body: <Explanations items={d.explanations.filter((x: any) => x.level === 'advanced' || x.level === 'manufacturer')} /> },
                { key: 'diff', label: 'Brand / model differences', empty: !d.otherBrandImplementations.length, count: d.otherBrandImplementations.length || undefined, body: d.otherBrandImplementations.length ? <div className="table-wrap"><table><thead><tr><th>Brand / Model</th><th>Code</th><th>Equivalence</th><th>Explanation</th></tr></thead><tbody>{d.otherBrandImplementations.map((s: any) => <tr key={s.id}><td>{s.brand} <ModelName name={s.model} /></td><td className="code"><Link to={`/parameter/${s.id}`}>{s.code}</Link></td><td><EquivBadge s={s.equivalence} /></td><td className="small-text">{s.name}</td></tr>)}</tbody></table></div> : <p className="muted">No other implementation of this function is recorded.</p> },
                { key: 'comm', label: 'Communication', empty: !d.registers.length, hint: 'Modbus registers mapped to this function', body: d.registers.length ? <div>{d.registers.map((r: any) => <div key={r.id}><Link to={`/register/${r.id}`} className="code">{r.original_address}</Link> {r.name}</div>)}</div> : <p className="muted">Not documented.</p> },
                { key: 'ver', label: 'Verification history', empty: !d.verificationHistory.length, body: d.verificationHistory.length ? <ul>{d.verificationHistory.map((v: any) => <li key={v.id} className="small-text">{fmtDate(v.created_at)} — {v.action}: {v.from_status ?? '—'} → {v.to_status} {v.note ? `(${v.note})` : ''}</li>)}</ul> : <p className="muted">No manual verification recorded yet.</p> },
              ]} />
            </div>
          )}
          {level === 'original' && (d.evidence.length ? <div className="stack">{d.evidence.length > 1 && <EvidenceList evidence={d.evidence} selected={sel} onSelect={setSel} />}{d.evidence[sel ?? 0] && <PageViewer compact overlay revisionId={d.evidence[sel ?? 0].revision_id} page={pageOverride ?? d.evidence[sel ?? 0].page_index ?? 1} onPage={setPageOverride} resetPage={() => setPageOverride(null)} quoteMatch={d.evidence[sel ?? 0].quote_match} highlightQuote={d.evidence[sel ?? 0].extracted_text} />}</div> : <EvidenceList evidence={[]} selected={null} onSelect={() => {}} />)}
        </>
      )}
    </ResearchFrame>
  );
}

const REG_TABS = LEVELS.map(([k]) => k);
export function RegisterResearch() {
  const { id, brand, model, level: lv } = useParams();
  const level = levelOf(lv);
  const { data: d, error, loading } = useAsync(() => get(`/registers/${id}`), [id]);
  const nav = useNavigate();
  if (error) return <div className="page"><ErrorBox e={error} /><p>The referenced register is unavailable. You are not being redirected to a different record.</p></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const base = `/research/modbus/${brand}/${model}/registers/${id}`;
  return (
    <AnnotationScope researchUrl={`${base}${level === 'overview' ? '' : '/' + level}`} context={{ entityType: 'modbus_register', entityId: d.id, registerId: d.id, brandId: d.brand_id, modelId: d.model_id, depth: level }}>
      <RegisterBody d={d} base={base} level={level} nav={nav} />
    </AnnotationScope>
  );
}
function RegisterBody({ d, base, level, nav }: any) {
  const { settings } = useAuth();
  const [sel, setSel] = useState<number | null>(0);
  const ev = d.evidence[sel ?? 0];
  const split = settings?.split_view?.enabled;
  const [po, setPo] = useState<number | null>(null);
  useResearchTabShortcuts();
  usePageInfo({ title: `${d.brand} ${d.model} — ${d.original_address} ${d.name}`, context: { entityType: 'modbus_register', entityId: d.id, brandId: d.brand_id, modelId: d.model_id, depth: level }, modelId: d.model_id });
  useEffect(() => setPo(null), [sel]);
  const loc = useLocation();
  const body = (
    <>
      <ResearchLevelTabs level={level} onSelect={(k) => nav(k === 'overview' ? base : `${base}/${k}`)} />
      {level === 'overview' && (<div className="stack">
        <div className="table-wrap"><table><tbody>
          <Field k="Original manufacturer address" help="Kept exactly as printed. Never altered by conversion.">{d.original_address}</Field>
          <Field k="Original address format"><Val v={d.address_format} /></Field>
          <Field k="Register type / object"><Val v={d.register_type} /></Field><Field k="Function code(s)"><Val v={d.function_codes} /></Field>
          <Field k="Access"><Val v={d.access} /></Field><Field k="Data length (words)"><Val v={d.data_length_words} /></Field><Field k="Data type"><Val v={d.data_type} /></Field>
          <Field k="Scaling"><Val v={d.scaling} /></Field><Field k="Unit"><Val v={d.unit} /></Field>
          <Field k="Common function">{d.function_slug ? <Link to={`/function/${d.function_slug}`}>{d.function_name}</Link> : <Val v={null} />}</Field>
          <Field k="Verification"><VerifBadge s={d.verification_status} /> <EvBadge s={d.evidence_status} /></Field>
        </tbody></table></div>
        <h3>Description</h3>{d.description ? <div className="prose"><Annotatable contentKey={`reg:${d.id}:desc`} text={d.description} /></div> : <p className="muted">Not Documented</p>}
        {d.bit_definitions?.length > 0 && <><h3>Bit definitions (as documented)</h3><div className="table-wrap"><table><thead><tr><th>Bit</th><th>Meaning</th></tr></thead><tbody>{d.bit_definitions.map((b: any, i: number) => <tr key={i}><td className="code">{b.bit}</td><td>{b.meaning}</td></tr>)}</tbody></table></div></>}
        <h3>Related</h3><Related d={d} kind="register" />
        <h3>Scaling &amp; addressing</h3>
        <div className="table-wrap"><table><tbody><Field k="Scaling factor (documented)"><Val v={d.scaling} /></Field><Field k="Unit"><Val v={d.unit} /></Field><Field k="Data type"><Val v={d.data_type} /></Field><Field k="Byte order / word order"><Val v={d.byte_order} /> / <Val v={d.word_order} /></Field></tbody></table></div>
        <h3>Mathematical address conversions <InfoIcon title="Conversion only" text="These are base-16/base-10 arithmetic on the original address. They do NOT claim a valid PLC address, a 4xxxx reference, or a zero/one-based convention. That depends on the communication manual and PLC instruction." /></h3>
        {d.conversions.length ? <div className="table-wrap"><table><thead><tr><th>Representation</th><th>Value</th><th>Method</th></tr></thead><tbody>{d.conversions.map((c: any) => <tr key={c.representation}><td>{c.representation}</td><td className="code">{c.value}</td><td className="mono">{c.method}</td></tr>)}</tbody></table></div> : <p className="muted">No mathematical conversion stored (address is not a plain number, e.g. a parameter-derived or symbolic address).</p>}
        <h3>Source in the manual</h3>
        <EvidenceList evidence={d.evidence} selected={sel} onSelect={setSel} />
      </div>)}
      {level === 'explanation' && <div className="stack"><Explanations items={d.explanations} />{d.restrictions && <><h3>Communication restrictions</h3><p>{d.restrictions}</p></>}</div>}
      {level === 'original' && (d.evidence.length ? <div className="stack">{d.evidence.length > 1 && <EvidenceList evidence={d.evidence} selected={sel} onSelect={setSel} />}{ev && <PageViewer compact overlay revisionId={ev.revision_id} page={po ?? ev.page_index ?? 1} onPage={setPo} resetPage={() => setPo(null)} quoteMatch={ev.quote_match} highlightQuote={ev.extracted_text} />}</div> : <div className="err">Page Reference Not Verified — no source recorded.</div>)}
    </>
  );
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Modbus', to: '/rtu-data-registers' }, { label: d.brand, to: `/rtu-data-registers?brand=${d.brand_slug}` }, { label: <ModelName name={d.model} brand={d.brand} />, to: `/model/${d.model_id}` }, { label: `Register ${d.original_address}` }, { label: level }]} />
      <PageNoteTools title="Register" />
      <div className="row between" style={{ marginBottom: 8 }}>
        <div><h1 style={{ marginBottom: 2 }}><span className="mono">{d.original_address}</span> — {d.name} <InfoIcon title={d.name} text={d.description || 'No description recorded.'} more={`${base}/purpose`} /></h1><div className="muted">{d.brand} {d.model}</div></div>
      </div>
      <ModelTabs record={{ kind: 'register', modelId: d.model_id, level, counterparts: d.otherBrandImplementations ?? [] }} />
      <SplitView enabled={!!split && !!ev} leftTitle="Research" rightTitle={<span>Original manual {ev ? `· p.${po ?? ev.page_index}` : ''}</span>} left={body}
        right={ev ? <PageViewer overlay revisionId={ev.revision_id} page={po ?? ev.page_index ?? 1} onPage={setPo} resetPage={() => setPo(null)} quoteMatch={ev.quote_match} highlightQuote={ev.extracted_text} /> : null} />
      <span hidden>{loc.key}</span>
    </div>
  );
}

// ============ Models ============
export function ModelPage() {
  const { id } = useParams();
  const { data: m, error, loading } = useAsync(() => get(`/models/${id}`), [id]);
  const { data: params } = useAsync(() => get('/parameters', { model: id, limit: 500 }), [id]);
  const { data: regs } = useAsync(() => get('/registers', { model: id, limit: 500 }), [id]);
  if (error) return <div className="page"><ErrorBox e={error} /></div>;
  if (!m) return <div className="page"><Loading /></div>;
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Knowledge Base', to: '/parameters' }, { label: m.brand }, { label: m.name }]} />
      <PageNoteTools title="Model" />
      <h1>{m.brand} <ModelName name={m.name} /></h1>
      <div className="row"><span className={`badge ${m.identification_status === 'verified' ? 'solid' : 'dashed'}`}>Identification: {m.identification_status.replace('_', ' ')}</span></div>
      <h2 style={{ marginTop: 16 }}>Source documents</h2>
      <div className="table-wrap"><table><thead><tr><th>Document</th><th>Revision</th><th>Pages</th><th>Link status</th></tr></thead><tbody>{m.documents.map((d: any) => <tr key={d.id}><td><Link to={`/library/document/${d.id}`}>{d.title}</Link><div className="small-text muted">{d.original_filename}</div></td><td>{d.revision_label ?? <Val v={null} />}</td><td className="num">{d.page_count}</td><td><span className="badge dashed">{d.relation_status}</span></td></tr>)}{!m.documents.length && <tr><td colSpan={4} className="muted">No linked document.</td></tr>}</tbody></table></div>
      <div className="grid2" style={{ marginTop: 16 }}>
        <div><h2>Parameters ({params?.total ?? '…'})</h2>{params?.rows.slice(0, 200).map((p: any) => <div key={p.id}><Link to={`/parameter/${p.id}`} className="code">{p.code}</Link> {p.name} {p.verification_status !== 'Unverified' && <VerifBadge s={p.verification_status} />}</div>)}{params && !params.total && <p className="muted">No approved parameters yet.</p>}</div>
        <div><h2>Modbus registers ({regs?.total ?? '…'})</h2>{regs?.rows.map((r: any) => <div key={r.id}><Link to={`/register/${r.id}`} className="code">{r.original_address}</Link> {r.name}</div>)}{regs && !regs.total && <p className="muted">No approved registers yet.</p>}</div>
      </div>
    </div>
  );
}

// ============ Comparison ============
export function Compare() {
  const { showExportCsv, showExportJson } = useUiSettings();
  const { label: modelLabel } = useModels();
  const { data: models } = useAsync(() => get('/models'), []);
  const { data: tax } = useAsync(() => get('/taxonomy'), []);
  const [sp, setSp] = useSearchParams();
  const sel = (sp.get('models') ?? '').split(',').filter(Boolean).map(Number);
  const category = sp.get('category') ?? '';
  const fn = sp.get('function') ?? '';
  const { data, error, loading } = useAsync(() => (sel.length ? get('/compare', { models: sel.join(','), category, function: fn }) : Promise.resolve(null)), [sel.join(','), category, fn]);
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n, { replace: true }); };
  const toggle = (id: number) => upd('models', (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id].slice(0, 10)).join(','));
  const fns = useMemo(() => tax?.flatMap((c: any) => (!category || c.slug === category ? c.functions : [])) ?? [], [tax, category]);
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Multi-Brand Comparison' }]} />
      <PageNoteTools title="Multi-Brand Comparison" />
      <h1>Multi-Brand Comparison</h1>
      <div className="card alt" style={{ marginBottom: 12 }}>
        <b>Select 2–10 models</b>
        <div className="row" style={{ marginTop: 6 }}>{models?.map((m: any) => <label key={m.id} title={`${m.brand} ${m.name}`} style={{ display: 'inline-flex', gap: 5, alignItems: 'center', margin: 0, color: 'var(--fg)', fontWeight: 400 }}><input type="checkbox" checked={sel.includes(m.id)} onChange={() => toggle(m.id)} />{m.brand} {modelLabel(m)} <span className="faint small-text">({m.param_count}p/{m.register_count}r)</span></label>)}</div>
        <div className="row" style={{ marginTop: 10 }}>
          <select className="ctl" value={category} onChange={(e) => { upd('category', e.target.value); upd('function', ''); }} aria-label="Category"><option value="">All categories</option>{tax?.map((c: any) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
          <select className="ctl" value={fn} onChange={(e) => upd('function', e.target.value)} aria-label="Common function"><option value="">All functions</option>{fns.map((f: any) => <option key={f.slug} value={f.slug}>{f.name}</option>)}</select>
          {sel.length > 0 && <>{showExportCsv && <button className="small" onClick={() => download(`/compare?models=${sel.join(',')}&category=${category}&function=${fn}&format=csv`)}>Export CSV</button>}{showExportJson && <button className="small" onClick={() => download(`/compare?models=${sel.join(',')}&category=${category}&function=${fn}&format=json`)}>Export JSON</button>}</>}
        </div>
      </div>
      <div className="legend" style={{ marginBottom: 8 }}><span>Cells show only approved, documented records. “Not Documented” = no record for that model.</span><span><span className="badge strong">Exact Equivalent</span> grouped as direct equivalents; others explained.</span></div>
      <ErrorBox e={error} />
      {!sel.length ? <div className="empty">Choose at least one model to start.</div> : loading ? <Loading /> : data && (
        <div className="table-wrap"><table className="cmp">
          <thead><tr><th>Category / Function</th>{data.models.map((m: any) => <th className="model" key={m.id} title={`${m.brand} ${m.name}`}>{m.brand}<br />{modelLabel(m)}</th>)}</tr></thead>
          <tbody>{data.rows.map((r: any) => (
            <tr key={r.function.id}>
              <td><div className="small-text muted">{r.function.category}</div><Link to={`/function/${r.function.slug}`}><b>{r.function.name}</b></Link> <InfoIcon title={r.function.name} text={r.function.short_description || ''} more={`/function/${r.function.slug}`} /></td>
              {data.models.map((m: any) => {
                const cell = r.cells[m.id] ?? [];
                if (!cell.length) return <td key={m.id} className="missing">Not Documented</td>;
                return (
                  <td key={m.id}>{cell.map((c: any) => (
                    <div key={c.kind + c.id} style={{ marginBottom: 8 }}>
                      <Link to={`/${c.kind === 'parameter' ? 'parameter' : 'register'}/${c.id}`} className="code"><b>{c.kind === 'parameter' ? c.code : c.original_address}</b></Link> <span className="small-text">{c.name}</span>{c.linked && <> <span className="badge dashed" title="The manual ties this parameter to this function; it is not a direct one-to-one parameter.">related</span></>}
                      {c.kind === 'parameter' ? (
                        <div className="small-text muted">{c.default_value ? `default ${c.default_value}` : ''}{c.min_value || c.max_value ? ` · ${c.min_value ?? '?'}…${c.max_value ?? '?'}` : ''} {c.unit ?? ''}</div>
                      ) : <div className="small-text muted">{c.access ?? ''} {c.scaling ?? ''}</div>}
                      <div><EquivBadge s={c.equivalence} note={c.equivalence_note} /> <VerifBadge s={c.verification_status} /></div>
                      {c.equivalence && c.equivalence !== 'Exact Equivalent' && c.equivalence_note && <div className="small-text" style={{ maxWidth: 300 }}>↳ {c.equivalence_note}</div>}
                      {c.source ? <div className="small-text faint"><Link to={`/library/revision/${c.source.revision_id}/page/${c.source.page_index}`}>src: p.{c.source.page_index}{c.source.printed_page ? ` (printed ${c.source.printed_page})` : ''}</Link></div> : <div className="small-text faint">Page Reference Not Verified</div>}
                    </div>))}</td>
                );
              })}
            </tr>))}
            {!data.rows.length && <tr><td colSpan={data.models.length + 1} className="muted">No approved records for the selected models/filters yet.</td></tr>}</tbody></table></div>
      )}
    </div>
  );
}

// ============ Register explorer ============
/** Simple view of the register list: address, name and access only. */
function SimpleRegisterTable({ rows, onOpen, rowNumbers = false, activeId = null }: { rows: any[]; onOpen: (r: any) => void; rowNumbers?: boolean; activeId?: number | null }) {
  return (
    <table className="cv-table">
      <thead><tr><th>Address</th><th>Name</th><th>Access</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id} className={activeId === r.id ? 'peek-current' : undefined} style={{ cursor: 'pointer' }} onClick={() => onOpen(r)}>
            <td className={`code ${rowNumbers ? 'row-number-cell' : ''}`}>{rowNumbers && <span className="row-number-hint">{i + 1}</span>}{r.original_address}</td>
            <td>{r.name ?? <Val v={null} />}</td>
            <td><Val v={r.access} /></td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={3} className="empty">No registers on this page.</td></tr>}
      </tbody>
    </table>
  );
}

export function Registers() {
  const { peekClick, openPeek, currentPeek } = useRowPeek();
  const [sp, setSp] = useSearchParams();
  const q = Object.fromEntries(sp.entries());
  const { selected, models: allModels } = useModels();
  const { showVerification, showVerificationCol, showExportCsv, showExportJson, accessButtons } = useUiSettings();
  const orderScope = `${window.location.pathname}|${selected ?? ''}`;
  const { data, error, loading, setData } = useAsync(() => get('/registers', { ...q, verification: showVerification ? q.verification : undefined, model: selected, page: q.page || 1, limit: 100, order_scope: orderScope }), [sp.toString(), selected, showVerification]);
  const [sorting, setSorting] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const [simple, setSimple] = useState(() => { try { return localStorage.getItem('regs_simple') === '1'; } catch { return false; } });
  const setSimpleView = (v: boolean) => { setSimple(v); try { localStorage.setItem('regs_simple', v ? '1' : '0'); } catch { /* ignore */ } };
  const moveRow = (i: number, d: number) => {
    if (!data) return;
    const rows = [...data.rows];
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    setData({ ...data, rows });
    put('/me/register-order', { scope: orderScope, offset: (data.page - 1) * data.limit, ids: rows.map((x: any) => x.id) }).catch(() => toast('Could not save the order', 'error'));
  };
  const activeRegId = Number(currentPeek?.to.match(/^\/register\/(\d+)$/)?.[1]) || null;
  const openRegister = (row: any) => {
    const rows = data?.rows ?? [];
    const items = rows.map((r: any) => ({ to: `/register/${r.id}`, title: `${r.original_address}${r.name ? ` — ${r.name}` : ''}` }));
    const index = rows.findIndex((r: any) => r.id === row.id);
    if (index >= 0) openPeek(items[index].to, items[index].title, { items, index, selectedModel: selected });
  };
  const { settings } = useAuth();
  const split = !!settings?.split_view?.enabled;
  const [preview, setPreview] = useState<number | null>(null);
  const [rowNumberMode, setRowNumberMode] = useState(false);
  const rowNumberModeRef = useRef(false);
  rowNumberModeRef.current = rowNumberMode;
  const rowDigits = useRef('');
  const rowTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const rowsRef = useRef<any[]>([]);
  rowsRef.current = data?.rows ?? [];
  const selectRowRef = useRef<(row: any) => void>(() => {});
  selectRowRef.current = (row) => {
    if (split) { setPreview(row.id); return; }
    const rows = data?.rows ?? [];
    const items = rows.map((r: any) => ({ to: `/register/${r.id}`, title: `${r.original_address}${r.name ? ` — ${r.name}` : ''}` }));
    const index = rows.findIndex((r: any) => r.id === row.id);
    if (index >= 0) openPeek(items[index].to, items[index].title, { items, index, selectedModel: selected });
  };
  const activeRef = useRef(false);
  activeRef.current = preview !== null || !!currentPeek;
  useEffect(() => {
    const clearDigits = () => { rowDigits.current = ''; window.clearTimeout(rowTimer.current); };
    const hideNumbers = () => { window.clearTimeout(hideTimer.current); rowNumberModeRef.current = false; setRowNumberMode(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]') || activeRef.current) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape' && rowNumberModeRef.current) { e.preventDefault(); clearDigits(); hideNumbers(); return; }
      if (key === 'r' || e.code === 'KeyR') {
        e.preventDefault(); clearDigits();
        if (rowNumberModeRef.current) hideNumbers();
        else { rowNumberModeRef.current = true; setRowNumberMode(true); window.clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(hideNumbers, 5000); }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || key === 'w' || key === 's') {
        e.preventDefault();
        const main = document.querySelector<HTMLElement>('.main');
        const distance = Math.max(120, (main?.clientHeight ?? window.innerHeight) * 0.75);
        const top = e.key === 'ArrowDown' || key === 's' ? distance : -distance;
        const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (main) main.scrollBy({ top, behavior }); else window.scrollBy({ top, behavior });
        return;
      }
      if (rowNumberModeRef.current && /^\d$/.test(e.key)) {
        e.preventDefault(); window.clearTimeout(hideTimer.current);
        rowDigits.current = `${rowDigits.current}${e.key}`.slice(0, 6);
        window.clearTimeout(rowTimer.current);
        rowTimer.current = window.setTimeout(() => {
          const row = rowsRef.current[Number(rowDigits.current) - 1]; clearDigits();
          if (!row) return;
          hideNumbers(); selectRowRef.current(row);
        }, 650);
        return;
      }
      if (!rowNumberModeRef.current && (e.key === 'ArrowRight' || key === 'd') && rowsRef.current.length) {
        e.preventDefault(); selectRowRef.current(rowsRef.current[0]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); clearDigits(); window.clearTimeout(hideTimer.current); };
  }, []);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); n.delete('page'); setSp(n, { replace: true }); };
  const pagePath = useLocation().pathname;
  const note = usePageNote(pagePath);
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (e.code === 'KeyE') { e.preventDefault(); setNoteOpen(true); }
      else if (e.code === 'KeyS') { e.preventDefault(); setSorting(true); }
      else if (e.code === 'KeyC') { e.preventDefault(); setCompactOpen((o) => !o); }
      else if (e.code === 'KeyV') { e.preventDefault(); setSimpleView(!simpleRef.current); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const simpleRef = useRef(simple);
  simpleRef.current = simple;
  useEffect(() => {
    if (!sorting) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSorting(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [sorting]);
  const selModelName = selected !== null ? allModels.find((m) => m.id === selected)?.name : undefined;
  const filtered = !!(q.q || q.access || q.verification);
  const gapReason = !filtered ? registerGapReason(selModelName) : null;
  const emptyNote = gapReason ? (
    <div className="empty-reason" role="note">
      <b>No Modbus registers for {selModelName}.</b> {gapReason}<br />
      <span className="muted">This is a gap in the source manual, not an import error. Communication facts that the manual does document are under <Link to="/knowledge/communication">Communication</Link>.</span>
    </div>
  ) : <>No registers match.</>;
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Modbus & RS485' }, { label: 'RTU - Data Registers' }]} />
      <div className="row between"><h1>RTU - Data Registers</h1><div className="row">{showExportCsv && <button className="small" onClick={() => download('/export?scope=registers&format=csv')}>Export CSV</button>}{showExportJson && <button className="small" onClick={() => download('/export?scope=registers&format=json')}>Export JSON</button>}</div></div>
      <ModelTabs />
      <SplitView enabled={split} leftTitle="Registers" rightTitle="Record preview" right={<RecordPreview kind="register" id={preview} />} left={<>
      <div className="row" style={{ marginBottom: 12 }}>
        {sorting && <button type="button" className="small primary" style={{ order: 98, marginLeft: 'auto' }} onClick={() => setSorting(false)}>Done</button>}
        {!sorting && <span style={{ order: 99, marginLeft: 'auto' }}><PageMenu hasNote={!!note.html} onNote={() => setNoteOpen(true)} onCompact={() => setCompactOpen(true)} onSort={() => setSorting(true)} simpleOn={simple} onSimple={setSimpleView} /></span>}
        <SearchBox icon="filter" placeholder="Filter this list: address (2103, 0x2103, 40100) or name…" value={q.q ?? ''} onChange={(v) => set('q', v)} style={{ minWidth: 340 }} aria-label="Search registers" />
        {accessButtons && <div className="star-group" role="radiogroup" aria-label="Access">{([['', 'All'], ['Read', 'Read'], ['Write', 'Write']] as [string, string][]).map(([v, l]) => <button key={v} role="radio" aria-checked={(q.access ?? '') === v} className={(q.access ?? '') === v ? 'active' : ''} onClick={() => set('access', v)}>{l}</button>)}</div>}
        {!accessButtons && <select className="ctl" value={q.access ?? ''} onChange={(e) => set('access', e.target.value)} aria-label="Access"><option value="">Read / Write</option><option>Read</option><option>Write</option></select>}
        {showVerification && <select className="ctl" value={q.verification ?? ''} onChange={(e) => set('verification', e.target.value)} aria-label="Verification"><option value="">Any verification</option>{['Verified', 'Unverified', 'Requires Manual Verification', 'Documentation Conflict'].map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      <p className="muted small-text">Search matches only addresses present in the database (original text and stored mathematical conversions).</p>
      <ErrorBox e={error} />
      <PageNoteBar html={note.html} onEdit={() => setNoteOpen(true)} />
      {noteOpen && <PageNoteModal path={pagePath} title="RTU - Data Registers" initial={note.html} onClose={() => setNoteOpen(false)} onSaved={note.setHtml} />}
      {compactOpen && <Modal title="Simple view" onClose={() => setCompactOpen(false)} wide tall><div className="table-wrap cv-modal-table-wrap" style={{ maxHeight: 'calc(100vh - 130px)', overflowY: 'auto', overflowX: 'hidden' }}><SimpleRegisterTable rows={data?.rows ?? []} onOpen={openRegister} activeId={activeRegId} /></div></Modal>}
      {loading && !data ? <Loading /> : simple && !sorting ? (
        <div className="table-wrap"><SimpleRegisterTable rows={data?.rows ?? []} onOpen={openRegister} rowNumbers={rowNumberMode} activeId={activeRegId} />{!!data && !data.rows.length && <div className="empty">{emptyNote}</div>}</div>
      ) : (<>
        <div className="table-wrap"><table><thead><tr>{sorting && <th aria-label="Move" style={{ width: 64 }}>Move</th>}<th>Brand / Model</th><th>Original address</th><th>Math. conversion</th><th>Name</th><th>FC</th><th>Access</th><th>Type</th><th>Scaling</th>{showVerificationCol && <th>Verification</th>}<th>Action</th></tr></thead>
          <tbody>{data?.rows.map((r: any, rowIndex: number) => (
            <tr key={r.id} className={`${split && preview === r.id ? 'sel ' : ''}${currentPeek?.to === `/register/${r.id}` ? 'peek-current' : ''}`.trim()} style={{ cursor: sorting ? 'default' : 'pointer' }} onClick={(e) => { if (sorting) return; if (split) { if (!(e.target as HTMLElement).closest('a')) setPreview(r.id); } else if (!(e.target as HTMLElement).closest('a, button, input, select, textarea, summary, label') && !window.getSelection()?.toString()) selectRowRef.current(r); }}>{sorting && <td className="sort-cell"><button type="button" className="small icon-only" disabled={rowIndex === 0} aria-label="Move up" title="Move up" onClick={() => moveRow(rowIndex, -1)}>▲</button><button type="button" className="small icon-only" disabled={rowIndex >= (data?.rows.length ?? 0) - 1} aria-label="Move down" title="Move down" onClick={() => moveRow(rowIndex, 1)}>▼</button></td>}<td className={rowNumberMode ? 'row-number-cell' : undefined}>{rowNumberMode && <span className="row-number-hint">{rowIndex + 1}</span>}<div className={rowNumberMode ? 'row-number-content' : undefined}>{r.brand}<div className="small-text muted"><ModelName name={r.model} brand={r.brand} /></div></div></td>
              <td className="code"><Link to={`/register/${r.id}`} onClick={(e) => { if (split) { e.preventDefault(); setPreview(r.id); } }}>{r.original_address}</Link><div className="small-text faint">{r.address_format ?? ''}</div></td>
              <td className="code small-text">{r.conversions.length ? r.conversions.map((c: any) => <div key={c.representation}>{c.representation}: {c.value}</div>) : <span className="faint">—</span>}</td>
              <td>{r.name}{r.function_name && <div className="small-text muted">{r.function_name}</div>}</td><td className="code"><Val v={r.function_codes} /></td><td><Val v={r.access} /></td><td><Val v={r.data_type} /></td><td><Val v={r.scaling} /></td>{showVerificationCol && <td><VerifBadge s={r.verification_status} /></td>}<td><ManualButton rowId={`r${r.id}`} manual={r.manual} /></td></tr>))}
            {!data?.rows.length && <tr><td colSpan={(showVerificationCol ? 10 : 9) + (sorting ? 1 : 0)} className="empty">{emptyNote}</td></tr>}</tbody></table></div>
        {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />}</>)}
      </>} />
    </div>
  );
}

/** Super Admin: Bengali description, common-function mapping, equivalence, explanations. Manufacturer values are never edited here. */
type FnLink = { function_id: string; equivalence: string; note: string };
const toRows = (l: any[] | undefined): FnLink[] => (l ?? []).map((x) => ({ function_id: String(x.function_id), equivalence: x.equivalence ?? '', note: x.note ?? '' }));
const toBody = (l: FnLink[]) => l.filter((x) => x.function_id).map((x) => ({ function_id: Number(x.function_id), equivalence: x.equivalence || null, note: x.note || null }));

/**
 * Sidebar menus of a parameter, one compact block for everybody. The common function stays the one the parameter already has;
 * only the menu is chosen. "For me": private extra menus. "For everyone" (Super Admin): extra menus every user sees, and the main function.
 */
function FunctionsEditor({ d, onSaved, admin }: { d: any; onSaved: () => void; admin: boolean }) {
  const { data: tax } = useAsync(() => get('/taxonomy'), []);
  const [scope, setScope] = useState<'me' | 'all'>(admin ? 'all' : 'me');
  const [cf, setCf] = useState<string>(d.common_function_id ? String(d.common_function_id) : '');
  const [eq, setEq] = useState<string>(d.equivalence ?? '');
  const [note, setNote] = useState<string>(d.equivalence_note ?? '');
  const [allMenus, setAllMenus] = useState<string[]>((d.menus ?? []).map((m: any) => String(m.id)));
  const [meMenus, setMeMenus] = useState<string[]>((d.my_menus ?? []).map((m: any) => String(m.id)));
  const [msg, setMsg] = useState<any>(null);
  const all = scope === 'all';
  const menus = all ? allMenus : meMenus;
  const setMenus = all ? setAllMenus : setMeMenus;
  const ownMenu = tax?.find((c: any) => c.id === d.category_id);
  const fnName = d.function_name ?? 'not mapped to a common function';
  const menuOptions = <>{tax?.filter((c: any) => c.id !== d.category_id).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</>;
  const save = async () => {
    try {
      const body = menus.filter(Boolean).map(Number);
      if (all) await patch(`/parameters/${d.id}`, { common_function_id: cf ? Number(cf) : null, equivalence: eq || null, equivalence_note: note, menus: body });
      else await put(`/parameters/${d.id}/my-menus`, { menus: body });
      setMsg({ ok: 'Saved' });
      onSaved();
    } catch (e) { setMsg(e); }
  };
  return (
    <details className="card alt fn-ed">
      <summary><b>Show in other menus</b> <span className="muted small-text">{admin ? '— for everyone or only for you' : '— only you see these'}</span></summary>
      {admin && (
        <div className="fn-scope" role="group" aria-label="Who sees the change">
          <button type="button" className={all ? 'on' : ''} onClick={() => { setScope('all'); setMsg(null); }}>For everyone</button>
          <button type="button" className={!all ? 'on' : ''} onClick={() => { setScope('me'); setMsg(null); }}>Only for me</button>
        </div>
      )}
      <div className="fn-rows">
        <div className="fn-row fn-fixed">
          {all ? (
            <>
              <select aria-label="Common function" value={cf} onChange={(e) => setCf(e.target.value)}><option value="">(unmapped)</option>{tax?.map((c: any) => <optgroup key={c.slug} label={c.name}>{c.functions.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup>)}</select>
              <select aria-label="Equivalence" value={eq} onChange={(e) => setEq(e.target.value)}><option value="">Equivalence…</option>{EQUIV.map((x) => <option key={x}>{x}</option>)}</select>
            </>
          ) : (
            <>
              <span className="fn-static" title="Common function (unchanged)">{fnName}</span>
              <span className="fn-static muted">{ownMenu ? `menu: ${ownMenu.name}` : ''}</span>
            </>
          )}
          <span className="fn-main" title="Current common function">current</span>
        </div>
        {menus.map((m, i) => (
          <div key={i} className="fn-row">
            <select aria-label="Menu" value={m} onChange={(e) => setMenus((a) => a.map((x, k) => (k === i ? e.target.value : x)))}><option value="">Select menu…</option>{menuOptions}</select>
            <span className="fn-static muted" title="The common function stays the same">{fnName}</span>
            <button type="button" className="ghost fn-x" aria-label="Remove this menu" title="Remove" onClick={() => setMenus((a) => a.filter((_, k) => k !== i))}>✕</button>
          </div>
        ))}
        {all && <input className="fn-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Equivalence note (optional)" aria-label="Equivalence note" />}
      </div>
      <div className="fn-foot">
        <button type="button" className="small" onClick={() => setMenus((a) => [...a, ''])}>+ Menu</button>
        <span className="spacer" />
        {msg?.ok && <span className="ok small-text">{msg.ok}</span>}
        <button type="button" className="small primary" onClick={save}>{all ? 'Save for everyone' : 'Save for me'}</button>
      </div>
      {msg instanceof Error && <ErrorBox e={msg} />}
    </details>
  );
}

const EQUIV = ['Exact Equivalent', 'Functionally Similar', 'Partially Equivalent', 'Not Equivalent', 'Insufficient Documentation'];
function ParameterEditor({ d, onSaved }: { d: any; onSaved: () => void }) {
  const [ex, setEx] = useState({ level: 'short', language: 'en', body: '', cite: true });
  const [msg, setMsg] = useState<any>(null);
  const addExplanation = async () => {
    try {
      await post('/explanations', { entity_type: 'parameter', entity_id: d.id, level: ex.level, language: ex.language, body: ex.body, source_reference_id: ex.cite ? d.evidence[0]?.source_reference_id : undefined });
      setEx({ ...ex, body: '' });
      setMsg({ ok: 'Explanation added' });
      onSaved();
    } catch (e) { setMsg(e); }
  };
  return (
    <details className="card alt fn-ed">
      <summary><b>Add technical explanation (Super Admin)</b> <span className="muted small-text">— manufacturer values are not editable here</span></summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <div className="row"><select className="small" value={ex.level} onChange={(e) => setEx({ ...ex, level: e.target.value })} aria-label="Level">{['short', 'detailed', 'advanced', 'manufacturer'].map((x) => <option key={x}>{x}</option>)}</select>
          <select className="small" value={ex.language} onChange={(e) => setEx({ ...ex, language: e.target.value })} aria-label="Language"><option value="en">English</option></select>
          <label style={{ display: 'inline-flex', gap: 5, margin: 0 }}><input type="checkbox" checked={ex.cite} onChange={(e) => setEx({ ...ex, cite: e.target.checked })} /> cites this record’s first source</label></div>
        <textarea value={ex.body} onChange={(e) => setEx({ ...ex, body: e.target.value })} aria-label="Explanation text" placeholder="Only statements supported by the manual. Without a citation it is stored as Unverified." />
        <div><button className="small" disabled={!ex.body.trim()} onClick={addExplanation}>Add explanation</button></div>
        {msg && (msg instanceof Error ? <ErrorBox e={msg} /> : <div className="ok-box" role="status">{msg.ok}</div>)}
      </div>
    </details>
  );
}
