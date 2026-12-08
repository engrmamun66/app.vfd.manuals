import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { get } from '../lib/api';
import { Crumbs, ErrorBox, Loading, Pager, SearchBox, VerifBadge, useAsync, ModelName } from '../components/ui';
import { usePageNoteUi } from '../components/PageMenu';
import { ModelTabs } from '../components/ModelTabs';
import { useModels } from '../lib/models';
import { useUiSettings } from '../lib/auth';
import { ManualButton, PageViewer } from '../components/Viewer';
import { useRowPeek } from '../components/PeekDrawer';
import { StarIcon } from '../components/icons';

/** One-line description shown under each topic page title. */
const KIND_HELP: Record<string, string> = {
  fault: 'Fault and alarm codes: meaning, cause and remedy, as printed in the manual.',
  alarm: 'Alarm and warning-display codes of the drive.',
  warning: 'Warnings and cautions printed in the manual.',
  troubleshooting: 'Symptoms and how the manual says to diagnose and fix them.',
  wiring: 'Terminals, terminal blocks, wiring diagrams and wiring cautions.',
  installation: 'Mounting, environment, clearances and installation rules.',
  safety: 'Safety instructions, dangers and protective requirements.',
  specification: 'Ratings, capacities, dimensions and technical specifications.',
  communication: 'RS485 / Modbus and communication-related manual topics.',
  maintenance: 'Inspection, periodic maintenance and parts replacement.',
  note: 'Other notes and explanations from the manual.',
};

function scrollKnowledgeRowToTop(row: Element) {
  const scroller = row.closest<HTMLElement>('.main');
  if (!scroller) { row.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const topbar = scroller.querySelector<HTMLElement>('.topbar');
  const topbarBottom = topbar?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top;
  const tabs = scroller.querySelector<HTMLElement>('.mt-wrap .mt-multi, .mt-wrap > .model-tabs');
  const tabsBottom = tabs?.getBoundingClientRect().bottom ?? topbarBottom;
  const offset = Math.max(topbarBottom, tabsBottom);
  const top = scroller.scrollTop + row.getBoundingClientRect().top - offset - 10;
  scroller.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

export const KIND_LABELS: Record<string, string> = {
  fault: 'Faults / Alarms',
  alarm: 'Alarms',
  warning: 'Warnings',
  troubleshooting: 'Troubleshooting',
  wiring: 'Wiring & Terminals',
  installation: 'Installation',
  safety: 'Safety',
  specification: 'Specifications',
  communication: 'Communication',
  maintenance: 'Maintenance',
  note: 'Notes',
};

export function ImportanceBadge({ v }: { v?: string | null }) {
  if (!v) return <span className="faint small-text">—</span>;
  const { showStars } = useUiSettings();
  const n = v === 'Important' ? 3 : v === 'Medium' ? 2 : v === 'Optional' ? 1 : 0;
  if (showStars && n) return <span title={`${v}`} aria-label={`${v}: ${n} of 3 stars`} style={{ display: 'inline-flex', gap: 1 }}>{Array.from({ length: n }, (_, i) => <StarIcon key={i} />)}</span>;
  return <span style={{ fontWeight: v === 'Important' || v === 'Medium' ? 700 : 400 }}>{v}</span>;
}

/** Faults, alarms, warnings, troubleshooting, wiring, installation, specs and other non-parameter manual knowledge. */
export function KnowledgePage() {
  const pageNote = usePageNoteUi('Knowledge');
  const { showVerificationCol } = useUiSettings();
  const { kind = '' } = useParams();
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  const { selected } = useModels();
  const q = sp.get('q') ?? '';
  const page = Number(sp.get('page')) || 1;
  const open = Number(sp.get('row')) || null; // the open row lives in the address, so a saved comment re-opens the same row
  const [leaving, setLeaving] = useState<number | null>(null); // row whose details are still sliding shut
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [rowMove, setRowMove] = useState<{ from: number | null; to: number; direction: 'up' | 'down' } | null>(null);
  const [rowNumberMode, setRowNumberMode] = useState(false);
  const rowNumberModeRef = useRef(false);
  rowNumberModeRef.current = rowNumberMode;
  const rowNumberDigits = useRef('');
  const rowNumberTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rowNumberHideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rowMoveRef = useRef(rowMove);
  rowMoveRef.current = rowMove;
  const rowMoveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { openPeek, currentPeek } = useRowPeek();
  const peekRow = (r: any) => {
    const rows: any[] = data?.rows ?? [];
    const items = rows.map((x) => ({ to: `/knowledge-item/${x.id}`, title: `${KIND_LABELS[x.kind] ?? x.kind}: ${x.code ? x.code + ' — ' : ''}${x.title}` }));
    const index = rows.findIndex((x) => x.id === r.id);
    if (index >= 0) openPeek(items[index].to, items[index].title, { items, index, selectedModel: selected });
  };
  const toggle = (id: number) => {
    const hit = (data?.rows ?? []).find((x: any) => x.id === id);
    if (hit) { peekRow(hit); return; }
    clearTimeout(leaveTimer.current);
    if (open !== null && open !== id) { setLeaving(open); leaveTimer.current = setTimeout(() => setLeaving(null), 260); }
    else if (open === id) { setLeaving(id); leaveTimer.current = setTimeout(() => setLeaving(null), 260); }
    const n = new URLSearchParams(sp);
    if (open === id) n.delete('row'); else n.set('row', String(id));
    setSp(n, { replace: true });
  };
  const { data, error, loading } = useAsync(() => get('/knowledge', { model: selected, kind: kind === 'fault' ? 'fault,alarm' : kind, q, page, limit: 50 }), [selected, kind, q, page]);
  const rowNav = useRef({ open, rows: data?.rows ?? [], toggle });
  rowNav.current = { open, rows: data?.rows ?? [], toggle };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      const shiftRowNav = e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || key === 's' || key === 'w');
      if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !shiftRowNav) || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      const clearNumber = () => { rowNumberDigits.current = ''; clearTimeout(rowNumberTimer.current); };
      const hideNumbers = () => { clearTimeout(rowNumberHideTimer.current); rowNumberModeRef.current = false; setRowNumberMode(false); };
      if (e.key === 'Escape' && rowNumberModeRef.current) {
        e.preventDefault();
        clearNumber();
        hideNumbers();
        return;
      }
      if (e.key === 'Escape') {
        const { open: openId, toggle: toggleRow } = rowNav.current;
        if (openId !== null) { e.preventDefault(); toggleRow(openId); }
        return;
      }
      if (key === 'r' || e.code === 'KeyR') {
        e.preventDefault();
        clearNumber();
        if (rowNumberModeRef.current) hideNumbers();
        else {
          rowNumberModeRef.current = true;
          setRowNumberMode(true);
          clearTimeout(rowNumberHideTimer.current);
          rowNumberHideTimer.current = setTimeout(hideNumbers, 5000);
        }
        return;
      }
      if (rowNumberModeRef.current && /^\d$/.test(e.key)) {
        e.preventDefault();
        clearTimeout(rowNumberHideTimer.current);
        rowNumberDigits.current = `${rowNumberDigits.current}${e.key}`.slice(0, 6);
        clearTimeout(rowNumberTimer.current);
        rowNumberTimer.current = setTimeout(() => {
          const rowNumber = Number(rowNumberDigits.current);
          clearNumber();
          const { open: openId, rows, toggle: moveTo } = rowNav.current;
          const destination = rows[rowNumber - 1];
          if (!destination) return;
          hideNumbers();
          if (openId === destination.id) {
            const rowEl = document.querySelector('tr.kn-open');
            if (rowEl) scrollKnowledgeRowToTop(rowEl);
            return;
          }
          clearTimeout(rowMoveTimer.current);
          setRowMove({ from: openId, to: destination.id, direction: openId === null || rows.findIndex((r: any) => r.id === destination.id) > rows.findIndex((r: any) => r.id === openId) ? 'down' : 'up' });
          rowMoveTimer.current = setTimeout(() => setRowMove(null), 900);
          moveTo(destination.id);
        }, 650);
        return;
      }
      if (shiftRowNav) {
        const { open: openId, rows, toggle: moveTo } = rowNav.current;
        const currentIndex = openId === null ? -1 : rows.findIndex((r: any) => r.id === openId);
        if (currentIndex < 0) return;
        const down = e.key === 'ArrowDown' || key === 's';
        const destination = rows[currentIndex + (down ? 1 : -1)];
        if (!destination) return;
        e.preventDefault();
        clearTimeout(rowMoveTimer.current);
        setRowMove({ from: openId, to: destination.id, direction: down ? 'down' : 'up' });
        rowMoveTimer.current = setTimeout(() => setRowMove(null), 900);
        moveTo(destination.id);
        return;
      }
      if (key === 't' || key === 'b') {
        const manualViewport = document.querySelector<HTMLElement>('.kn-detail .page-img-wrap');
        if (manualViewport) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const distance = Math.max(120, manualViewport.clientHeight * 0.75);
          const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
          manualViewport.scrollBy({ top: key === 'b' ? distance : -distance, behavior });
          return;
        }
      }
      const down = e.key === 'ArrowDown' || key === 's';
      const up = e.key === 'ArrowUp' || key === 'w';
      if (down || up) {
        e.preventDefault();
        const main = document.querySelector<HTMLElement>('.main');
        const distance = Math.max(120, (main?.clientHeight ?? window.innerHeight) * 0.75);
        const top = down ? distance : -distance;
        const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (main) main.scrollBy({ top, behavior }); else window.scrollBy({ top, behavior });
        return;
      }
      if (rowNumberModeRef.current || (e.key !== 'ArrowRight' && key !== 'd')) return;
      const { open: openId, rows, toggle: moveTo } = rowNav.current;
      if (openId !== null || !rows.length) return;
      e.preventDefault();
      clearTimeout(rowMoveTimer.current);
      setRowMove({ from: null, to: rows[0].id, direction: 'down' });
      rowMoveTimer.current = setTimeout(() => setRowMove(null), 900);
      moveTo(rows[0].id);
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(rowMoveTimer.current); clearTimeout(rowNumberTimer.current); clearTimeout(rowNumberHideTimer.current); };
  }, []);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v); else n.delete(k);
    if (k !== 'page') n.delete('page');
    n.delete('row');
    setSp(n, { replace: true });
  };
  useEffect(() => {
    if (!open || !data) return;
    const row = document.querySelector('tr.kn-open');
    if (!row) return;
    const keyboardMove = rowMoveRef.current;
    if (keyboardMove && keyboardMove.to !== open) return;
    if (keyboardMove?.to === open) {
      const timer = setTimeout(() => {
        if (rowNav.current.open !== open || rowMoveRef.current?.to !== open) return;
        const destination = document.querySelector('tr.kn-open');
        if (destination) scrollKnowledgeRowToTop(destination);
      }, 280);
      return () => clearTimeout(timer);
    }
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [data, open, rowMove]);
  if (kind === 'alarm') return <Navigate to={`/knowledge/fault${loc.search}`} replace />; // faults and alarms share one page
  if (!KIND_LABELS[kind]) return <Navigate to="/knowledge/fault" replace />;
  const label = KIND_LABELS[kind];
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Knowledge Base', to: '/parameters' }, { label }]} />
      <div style={{ marginBottom: 8 }}><h1 style={{ margin: 0 }}>{label}</h1><p className="muted" style={{ margin: '4px 0 0' }}>{KIND_HELP[kind]}</p></div>
      <ModelTabs />
      <div className="row" style={{ marginBottom: 12 }}>
        {pageNote.menu}
        <SearchBox icon="filter" placeholder="Filter topics: code, title, cause, remedy…" value={q} onChange={(v) => set('q', v)} style={{ minWidth: 300 }} aria-label="Search topics" />
      </div>
      {pageNote.extras}
      <ErrorBox e={error} />
      {loading && !data ? <Loading /> : (
        <>
          <div className="table-wrap"><table>
            <thead><tr><th>Model</th><th>Code</th><th>Title</th><th>Importance</th>{showVerificationCol && <th>Verification</th>}<th>Source</th><th>Action</th></tr></thead>
            <tbody>
              {data?.rows.map((r: any, rowIndex: number) => (
                <Fragment key={r.id}>
                  <tr onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) peekRow(r); }} className={`kn-row ${currentPeek?.to === `/knowledge-item/${r.id}` ? 'peek-current' : ''} ${open === r.id ? 'kn-open' : ''} ${rowMove?.from === r.id ? 'kn-nav-from' : ''} ${rowMove && rowMove.to === r.id ? `kn-nav-to kn-nav-${rowMove.direction}` : ''}`} aria-expanded={open === r.id}>
                    <td className={rowNumberMode ? 'row-number-cell' : undefined}>{rowNumberMode && <span className="row-number-hint">{rowIndex + 1}</span>}<div className={rowNumberMode ? 'row-number-content' : undefined}>{r.brand}<div className="small-text muted"><ModelName name={r.model} brand={r.brand} /></div></div></td>
                    <td className="code">{r.code ?? <span className="faint">—</span>}{kind === 'fault' && r.kind === 'alarm' && <div className="small-text muted">Alarm</div>}</td>
                    <td>{rowMove && rowMove.to === r.id && <span className={`kn-nav-arrow ${rowMove.direction}`} aria-hidden="true">{rowMove.direction === 'down' ? <>&#8595;</> : <>&#8593;</>}</span>}<b>{r.title}</b>{r.description && <div className="small-text muted" style={{ maxWidth: 520 }}>{open === r.id ? r.description : r.description.slice(0, 120) + (r.description.length > 120 ? '…' : '')}</div>}</td>
                    <td><ImportanceBadge v={r.importance} /></td>
                    {showVerificationCol && <td><VerifBadge s={r.verification_status} /></td>}
                    <td className="small-text">{r.pages?.length ? r.pages.map((pg: any, i: number) => <Fragment key={pg.page_index}>{i > 0 && ', '}<Link to={`/library/revision/${pg.revision_id}/page/${pg.page_index}`} onClick={(e) => e.stopPropagation()}>p.{pg.printed_page ?? pg.page_index}</Link></Fragment>) : '—'}</td>
                    <td onClick={(e) => e.stopPropagation()}><ManualButton rowId={`k${r.id}`} manual={r.revision_id && r.page_index ? { revision_id: r.revision_id, page: r.page_index, quote: r.evidence_quote } : null} /></td>
                  </tr>
                  {(open === r.id || leaving === r.id) && (
                    <tr className="kn-detail"><td colSpan={showVerificationCol ? 7 : 6}>
                      <Slide open={open === r.id}>
                        {r.cause && <p><b>Cause:</b> {r.cause}</p>}
                        {r.remedy && <p><b>Remedy:</b> {r.remedy}</p>}
                        {r.section && <p className="small-text muted">Section: {r.section}</p>}
                        {r.details && <pre className="mono small-text" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(r.details, null, 2)}</pre>}
                        <ManualPages pages={r.pages ?? []} quote={r.evidence_quote} quotePage={r.page_index} quoteRevision={r.revision_id} />
                      </Slide>
                    </td></tr>)}
                </Fragment>))}
              {!data?.rows.length && <tr><td colSpan={showVerificationCol ? 7 : 6} className="empty">No topics yet for this selection. They appear after a manual's extraction file with knowledge_items is imported.</td></tr>}
            </tbody>
          </table></div>
          {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={(p) => set('page', String(p))} />}
        </>)}
    </div>
  );
}

/** The raw manual page images of a topic: one tab per page (primary first), shown with the standard page viewer. */
function ManualPages({ pages, quote, quotePage, quoteRevision }: { pages: { revision_id: number; page_index: number; printed_page: string | null; role: string }[]; quote?: string | null; quotePage?: number | null; quoteRevision?: number | null }) {
  const [sel, setSel] = useState(0);
  const [viewPage, setViewPage] = useState<number | null>(null);
  if (!pages.length) return <p className="small-text faint">No manual page is linked to this topic.</p>;
  const cur = pages[Math.min(sel, pages.length - 1)];
  return (
    <div className="manual-source" onClick={(e) => e.stopPropagation()}>
      <div className="manual-source-pages" role="tablist" aria-label="Manual pages">
        <div className="manual-source-label"><b>Source pages</b><span className="small-text muted">{pages.length} linked {pages.length === 1 ? 'page' : 'pages'}</span></div>
        {pages.map((pg, i) => (
          <button key={pg.page_index} role="tab" aria-selected={i === sel} className={i === sel ? 'primary small' : 'small'} onClick={() => { setSel(i); setViewPage(pg.page_index); }} title={`${pg.role === 'primary' ? 'Main source page' : 'Related source page'} - PDF page ${pg.page_index}${pg.printed_page ? ` - printed page ${pg.printed_page}` : ''}`}>
            p.{pg.printed_page ?? pg.page_index}{pg.role === 'primary' ? ' ★' : ''}
          </button>
        ))}
      </div>
      <PageViewer overlay hideQuote revisionId={cur.revision_id} page={viewPage ?? cur.page_index} highlightQuote={cur.page_index === quotePage && cur.revision_id === quoteRevision ? quote : null} onPage={setViewPage} resetShortcut resetPage={() => { setSel(0); setViewPage(pages[0]?.page_index ?? null); }} />
    </div>
  );
}

/** Details that slide open and shut (grid-rows 0fr ↔ 1fr), so the change in height is animated. */
function Slide({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(open)); return () => cancelAnimationFrame(id); }, [open]);
  return <div className={`slide ${shown ? 'on' : ''}`}><div className="slide-in">{children}</div></div>;
}

/** One knowledge item (fault, wiring ...) on its own page; opened in the side drawer from the topic lists. Two tabs: Details and Manual page. */
export function KnowledgeItemPage() {
  const { id = '' } = useParams();
  const { data, error, loading } = useAsync(() => get('/knowledge', { id, limit: 1 }), [id]);
  const [tab, setTab] = useState<'details' | 'manual'>('details');
  const [sel, setSel] = useState(0);
  const [viewPage, setViewPage] = useState<number | null>(null);
  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'z') setTab('details');
      else if (key === 'x' || key === 'c') setTab('manual');
    };
    window.addEventListener('keyup', onKeyUp);
    return () => window.removeEventListener('keyup', onKeyUp);
  }, []);
  const r = data?.rows?.[0];
  if (error) return <div className="page"><ErrorBox e={error} /></div>;
  if (loading && !data) return <div className="page"><Loading /></div>;
  if (!r) return <div className="page"><p className="empty">Topic not found.</p></div>;
  const pages: any[] = r.pages ?? [];
  const cur = pages[Math.min(sel, pages.length - 1)];
  return (
    <div className="page kn-item">
      <div className="research-level-bar">
        <div className="tabs research-level-tabs" role="tablist">
          {([['details', 'Details'], ['manual', 'Manual page']] as const).map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)} title={`${label} (${k === 'details' ? 'Z' : 'X or C'})`}>{label}</button>)}
        </div>
        <div className="research-controls-slot" />
      </div>
      {tab === 'details' ? (
        <>
          <h1 style={{ margin: '8px 0 4px' }}>{r.code ? `${r.code} — ` : ''}{r.title}</h1>
          <p className="small-text muted">{r.brand} <ModelName name={r.model} brand={r.brand} /> · <ImportanceBadge v={r.importance} /></p>
          {r.description && <p>{r.description}</p>}
          {r.cause && <p><b>Cause:</b> {r.cause}</p>}
          {r.remedy && <p><b>Remedy:</b> {r.remedy}</p>}
          {r.section && <p className="small-text muted">Section: {r.section}</p>}
          {r.details && <pre className="mono small-text" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(r.details, null, 2)}</pre>}
        </>
      ) : !cur ? <p className="small-text faint">No manual page is linked to this topic.</p> : (
        <>
          {pages.length > 1 && (
            <div className="manual-source-pages" role="tablist" aria-label="Manual pages" style={{ margin: '8px 0' }}>
              {pages.map((pg, i) => <button key={pg.page_index} role="tab" aria-selected={i === sel} className={i === sel ? 'primary small' : 'small'} onClick={() => { setSel(i); setViewPage(pg.page_index); }}>p.{pg.printed_page ?? pg.page_index}{pg.role === 'primary' ? ' ★' : ''}</button>)}
            </div>
          )}
          <PageViewer overlay hideQuote revisionId={cur.revision_id} page={viewPage ?? cur.page_index} highlightQuote={cur.page_index === r.page_index && cur.revision_id === r.revision_id ? r.evidence_quote : null} onPage={setViewPage} resetPage={() => { setSel(0); setViewPage(pages[0]?.page_index ?? null); }} />
        </>
      )}
    </div>
  );
}
