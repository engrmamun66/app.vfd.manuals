import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { escSnippet } from '../pages/ModbusTools';
import { useModels } from '../lib/models';
import { PeekDrawer } from './PeekDrawer';

interface Row { sub?: string; key: string; to: string; title: string; code?: string | null; meta?: string; tag?: string; snippet?: string; page?: string; match?: number }
interface Group { id: string; title: string; icon?: string; full?: string; hint: string; rows: Row[]; snippetLines?: number }

const KIND_LABEL: Record<string, string> = { fault: 'Fault', alarm: 'Alarm', warning: 'Warning', troubleshooting: 'Troubleshooting', wiring: 'Wiring', installation: 'Installation', safety: 'Safety', specification: 'Specification', communication: 'Communication', maintenance: 'Maintenance', note: 'Note' };
const INITIAL = 5;

/** The header search results: grouped, each result says what it is, where it is from and why it matched. */
export function SearchResults({ data, scope = [], onGo, onClose, full = false }: { data: any; scope?: string[]; onGo: (to: string) => void; onClose: () => void; full?: boolean }) {
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<string | null>(null); // highlighted group: set by a chip click, then follows the section under the mouse
  const rootRef = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<{ to: string; title: string; items?: { to: string; title: string }[]; index?: number; selectedModel?: number | null } | null>(null);
  useEffect(() => {
    if (!peek) return;
    const row = rootRef.current?.querySelector<HTMLElement>('.sr-row.peek-current');
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [peek?.to]);
  const { allModels, label, icon, selected, select } = useModels();
  const navigatePeek = async (target: NonNullable<typeof peek>) => {
    if (target.selectedModel !== undefined) { try { await select(target.selectedModel); } catch { /* keep drawer navigation responsive if preference saving fails */ } }
    setPeek(target);
  };
  // results are grouped by VFD model (brand + model); what is not tied to one model (common functions, model names) comes first
  const groups = useMemo<Group[]>(() => {
    const aliasOf = (name: string) => { const m = allModels.find((x) => `${x.brand} ${x.name}` === name); return m ? label(m) : name; }; // the model's alias (tab name) when it has one
    const iconOf = (name: string) => { const m = allModels.find((x) => `${x.brand} ${x.name}` === name); return m ? icon(m) : ''; }; // the icon the user picked for the model tab
    type R = Row & { model?: string; type: string };
    const rows: R[] = [
      ...(data.parameters ?? []).map((p: any): R => ({ key: `p${p.id}`, to: `/parameter/${p.id}`, code: p.code, title: p.name ?? '', tag: 'Parameter', model: `${p.brand} ${p.model}`, sub: 'Parameters', type: 'params' })),
      ...(data.registers ?? []).map((r: any): R => ({ key: `r${r.id}`, to: `/register/${r.id}`, code: r.original_address, title: r.name ?? '', tag: 'Register', model: `${r.brand} ${r.model}`, sub: 'Modbus registers', type: 'regs' })),
      ...(data.topics ?? []).map((t: any): R => ({ key: `t${t.id}`, to: `/knowledge/${t.kind}?q=${encodeURIComponent(t.code ?? t.title)}`, code: t.code, title: t.title, tag: KIND_LABEL[t.kind] ?? t.kind, meta: t.section || undefined, snippet: t.snippet, model: `${t.brand} ${t.model}`, sub: 'Manual topics', type: 'topics' })),
      ...(data.pages ?? []).map((p: any): R => ({ key: `pg${p.page_id}`, to: `/library/revision/${p.revision_id}/page/${p.page_index}?tab=text`, title: p.document_title, page: `Page ${p.printed_page || p.page_index}`, match: p.match, snippet: p.snippet, model: p.brand && p.model ? `${p.brand} ${p.model}` : undefined, sub: 'Manual text', type: 'pages' })),
    ];
    // pasted sentences are most likely from a manual page; short words and codes are most likely a parameter
    const words = String(data.q ?? '').trim().split(/\s+/).length;
    const typeOrder = words >= 3 ? ['topics', 'pages', 'params', 'regs'] : ['params', 'regs', 'topics', 'pages'];
    rows.sort((x, y) => typeOrder.indexOf(x.type) - typeOrder.indexOf(y.type));
    const by = new Map<string, R[]>();
    for (const r of rows) { const k = r.model ?? 'Other manuals'; by.set(k, [...(by.get(k) ?? []), r]); }
    const modelGroups: Group[] = [...by.entries()]
      .sort((x, y) => (x[0] === 'Other manuals' ? 1 : 0) - (y[0] === 'Other manuals' ? 1 : 0) || y[1].length - x[1].length)
      .map(([name, rs]) => ({ id: `m-${name.replace(/[^A-Za-z0-9]+/g, '-')}`, title: aliasOf(name), icon: iconOf(name), full: name, hint: [...new Set(rs.map((r) => r.tag))].slice(0, 4).join(' · '), rows: rs, snippetLines: 2 }));
    const fns: Group = { id: 'functions', title: 'Common functions', hint: 'Same function across brands', rows: (data.functions ?? []).map((f: any) => ({ key: `f${f.id}`, to: `/function/${f.slug}`, title: f.name, meta: f.category })) };
    const models: Group = { id: 'models', title: 'Models', hint: 'Drives', rows: (data.models ?? []).map((m: any) => ({ key: `m${m.id}`, to: `/model/${m.id}`, title: m.name, meta: m.brand })) };
    return [fns, models, ...modelGroups].filter((g) => g.rows.length);
  }, [data, allModels, label, icon]);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const jump = (id: string) => {
    setActive(id);
    const el = document.getElementById(`sr-${id}`);
    if (!el) return;
    if (!full) { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    // search page: instant scroll, stopping just under the sticky header and chips
    const root = rootRef.current;
    const top = (parseFloat(getComputedStyle(root!).getPropertyValue('--sr-top')) || 0) + (root?.querySelector<HTMLElement>('.sr-head')?.offsetHeight ?? 0) + (root?.querySelector<HTMLElement>('.sr-chips')?.offsetHeight ?? 0);
    el.style.scrollMarginTop = `${top}px`;
    el.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
  };

  return (
    <div ref={rootRef} className={`sr ${full ? 'sr-page' : ''}`} role="region" aria-label="Search results">
      <div className="sr-head">
        <div className="sr-title"><b>{total ? `${total} result${total === 1 ? '' : 's'}` : 'No results'}</b> <span className="muted">for “{data.q}”{scope.length > 0 && <> in <b>{scope.map((x) => `@${x}`).join(', ')}</b></>}</span></div>
        <button className="small ghost" onClick={onClose} aria-label="Close search results">Close</button>
      </div>
      {groups.length > 1 && (
        <div className="sr-chips" role="navigation" aria-label="Jump to a result group">
          {groups.map((g) => <button key={g.id} type="button" className={`sr-chip ${active === g.id ? 'on' : ''}`} onClick={() => jump(g.id)}>{g.icon && <span className="sr-ico" aria-hidden="true">{g.icon}</span>}{g.title} <span>{g.rows.length}</span></button>)}
        </div>
      )}
      {!total && <p className="muted sr-empty">Nothing in the database matches. Try fewer or different words, a parameter code (for example F001) or a register address (for example 0x2103).</p>}
      {groups.map((g) => {
        const shown = full || more[g.id] ? g.rows : g.rows.slice(0, INITIAL);
        const navigationItems = shown.map((r) => ({ key: r.key, to: r.to, title: `${r.code ? r.code + ' — ' : ''}${r.title}` }));
        return (
          <section key={g.id} id={`sr-${g.id}`} className={`sr-group ${active === g.id ? 'on' : ''}`} onMouseEnter={() => setActive(g.id)}>
            <h3 className="sr-group-title" title={g.full}>{g.icon && <span className="sr-ico" aria-hidden="true">{g.icon}</span>}{g.title} <span className="sr-count">{g.rows.length}</span><span className="sr-hint">{g.hint}</span></h3>
            {shown.map((r, i) => (
              <Fragment key={r.key}>
              {r.sub && r.sub !== shown[i - 1]?.sub && <div className="sr-sub">{r.sub}<span>{g.rows.filter((x) => x.sub === r.sub).length}</span></div>}
              <div className="sr-item">
              <a href={r.to} className={`sr-row ${peek?.to === r.to ? 'peek-current' : ''}`} onClick={(e) => { e.preventDefault(); const index = navigationItems.findIndex((item) => item.key === r.key); setPeek({ to: r.to, title: `${r.code ? r.code + ' — ' : ''}${r.title}`, items: navigationItems, index, selectedModel: selected }); }}>
                <div className="sr-line">
                  {r.code && <span className="sr-code">{r.code}</span>}
                  <span className="sr-main">{r.title}</span>
                  {r.tag && <span className="badge dashed">{r.tag}</span>}
                  {r.page && <span className="badge strong">{r.page}</span>}
                  {r.match !== undefined && (r.match >= 100 ? <span className="sr-match full" title="Every word you typed is on this page">Best match</span> : <span className="sr-match" title="Share of your words found on this page">{r.match}% of your words</span>)}
                </div>
                {r.meta && <div className="sr-meta">{r.meta}</div>}
                {r.snippet && <div className="sr-snippet" style={{ WebkitLineClamp: g.snippetLines ?? 3 }} dangerouslySetInnerHTML={{ __html: escSnippet(r.snippet) }} />}
              </a>
              <button type="button" className="small sr-open" onClick={() => onGo(r.to)} title="Open this page">Open</button>
              </div>
              </Fragment>
            ))}
            {!full && g.rows.length > INITIAL && (
              <button type="button" className="sr-more" onClick={() => setMore((m) => ({ ...m, [g.id]: !m[g.id] }))}>{more[g.id] ? 'Show fewer' : `Show ${g.rows.length - INITIAL} more`}</button>
            )}
          </section>
        );
      })}
      {peek && <PeekDrawer {...peek} onNavigate={navigatePeek} onClose={() => setPeek(null)} />}
    </div>
  );
}

/** Placeholder shaped like the results (chips, model headings, rows) with a shimmer, shown while a search runs. */
export function SearchSkeleton({ full = false }: { full?: boolean }) {
  return (
    <div className={`sr sr-skel ${full ? 'sr-page' : ''}`} role="status" aria-live="polite" aria-label="Searching">
      <div className="sr-head"><span className="sk" style={{ width: 180, height: 14 }} /></div>
      <div className="sr-chips">{[70, 90, 60, 80, 66].map((w, i) => <span key={i} className="sk" style={{ width: w, height: 24, borderRadius: 999 }} />)}</div>
      {[0, 1, 2].map((g) => (
        <div key={g} className="sr-group">
          <div className="sr-group-title"><span className="sk" style={{ width: 120, height: 12 }} /></div>
          {[0, 1, 2].map((r) => (
            <div key={r} className="sr-row" style={{ pointerEvents: 'none' }}>
              <div className="sr-line"><span className="sk" style={{ width: 54, height: 16 }} /><span className="sk" style={{ width: `${40 + ((g * 3 + r) * 13) % 35}%`, height: 14 }} /></div>
              <span className="sk" style={{ width: `${55 + ((g + r * 7) * 11) % 35}%`, height: 10, marginTop: 8 }} />
            </div>
          ))}
        </div>
      ))}
      <span className="sr-only">Searching…</span>
    </div>
  );
}
