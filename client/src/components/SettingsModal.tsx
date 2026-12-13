import { FeedbackModal } from './FeedbackModal';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../lib/auth';
import { MonitorIcon, MoonIcon, SunIcon } from './icons';
import { shortName, useModels } from '../lib/models';
import { patch as patchApi, post as postApi } from '../lib/api';
import { AdminSettings, MySettings } from '../pages/Admin';
import { MyCategoriesManager } from './MyCategories';
import { ChangePassword } from '../pages/AuthPages';
import { SubmitPayment } from './SubmitPayment';
import { IconPicker } from './IconPicker';

/** Model tab list editor. `defaultMode` (Super Admin page): edits the default alias/order for all users instead of the user's own. */
export function ModelAliases({ defaultMode = false }: { defaultMode?: boolean } = {}) {
  const { settings, updateSettings } = useAuth();
  const { allModels: sorted, isOn: isOnUser, defaults, reloadDefaults } = useModels(); // sorted: the user's order, then the default order
  const dflt = defaultMode; // Super Admin page: editing the defaults for everybody
  const models = dflt ? [...sorted].sort((a, b) => { const x = defaults.order.indexOf(a.id), y = defaults.order.indexOf(b.id); return (x < 0 ? 1e9 : x) - (y < 0 ? 1e9 : y); }) : sorted;
  const isOn = (id: number) => (dflt ? true : isOnUser(id));
  const aliases = (dflt ? defaults.aliases : (settings?.model_aliases ?? {})) as Record<string, string>;
  const off = (settings?.hidden_models ?? []) as number[];
  const [err, setErr] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const run = async (p: Record<string, unknown>) => {
    try {
      setErr(null);
      if (dflt) { // Super Admin defaults live in the application settings
        const q: Record<string, unknown> = {};
        if ('model_aliases' in p) q.default_model_aliases = p.model_aliases;
        if ('model_order' in p) q.default_model_order = p.model_order;
        await patchApi('/admin/settings', q);
        reloadDefaults();
      } else await updateSettings(p);
    } catch (e: any) { setErr(e.message); }
  };
  const save = (id: number, value: string) => {
    const v = value.trim();
    if (v === (aliases[String(id)] ?? '')) return;
    const next = { ...aliases };
    if (v) next[String(id)] = v; else delete next[String(id)];
    return run({ model_aliases: next });
  };
  const icons = (settings?.model_icons ?? {}) as Record<string, string>;
  const saveIcon = (id: number, value: string) => {
    const seg = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value.trim())].map((s) => s.segment);
    const v = seg[0] ?? ''; // keep only the first character / emoji
    if (v === (icons[String(id)] ?? '')) return;
    const next = { ...icons };
    if (v) next[String(id)] = v; else delete next[String(id)];
    return run({ model_icons: next });
  };
  const toggle = (id: number, on: boolean) => run({ hidden_models: on ? off.filter((x) => x !== id) : [...off, id] });
  const allOn = models.length > 0 && models.every((m) => isOn(m.id));
  const noneOn = models.every((m) => !isOn(m.id));
  const toggleAll = () => run({ hidden_models: allOn ? models.map((m) => m.id) : [] }); // all on -> hide every tab, otherwise show every tab

  // FLIP animation: rows slide from their old position to the new one when the order changes
  const body = useRef<HTMLTableSectionElement>(null);
  const tops = useRef(new Map<string, number>());
  const snapshot = () => body.current?.querySelectorAll<HTMLElement>('tr[data-id]').forEach((tr) => tops.current.set(tr.dataset.id!, tr.getBoundingClientRect().top));
  const orderKey = models.map((m) => m.id).join(',');
  useLayoutEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (tops.current.size) {
      body.current?.querySelectorAll<HTMLElement>('tr[data-id]').forEach((tr) => {
        const old = tops.current.get(tr.dataset.id!);
        const now = tr.getBoundingClientRect().top;
        if (!reduce && old !== undefined && Math.abs(old - now) > 1) {
          tr.style.transition = 'none';
          tr.style.transform = `translateY(${old - now}px)`;
          tr.getBoundingClientRect(); // force reflow
          tr.style.transition = 'transform .3s ease';
          tr.style.transform = '';
        }
      });
      tops.current.clear();
    }
  }, [orderKey]);

  const reorder = (id: number, toIndex: number) => {
    const ids = models.map((m) => m.id);
    const from = ids.indexOf(id);
    if (from < 0 || toIndex < 0 || toIndex >= ids.length || from === toIndex) return;
    ids.splice(from, 1);
    ids.splice(toIndex, 0, id);
    snapshot();
    return run({ model_order: ids });
  };

  return (
    <div style={{ maxWidth: 860 }}>
      {dflt ? (
        <p className="muted small-text">Default tab names and order for <b>every user</b>. Users can still set their own alias and order in Settings → Model aliases; theirs win.</p>
      ) : (
      <p className="muted small-text">
        Your personal model list: <b>drag a row</b> (or use ▲ ▼) to choose which model comes first — the tabs follow this order. Alias: a short name (1–16 characters); empty shows the short model name. Icon: pick one of 20 icons shown before the tab name; ✕ removes it.
        Switch a model Off to hide its tab. Everything here is personal and only affects your view. Empty alias / order not set: the Super Admin default is used.
        {(settings?.model_order ?? []).length > 0 && <> <button className="small" onClick={() => run({ model_order: [] })}>Use default order</button></>}
      </p>
      )}
      {err && <div className="err" role="alert">{err}</div>}
      <div className="table-wrap"><table>
        <thead><tr><th style={{ width: 90 }}>Order</th><th>Brand</th><th>Model</th><th>Alias</th>{!dflt && <th>Icon</th>}{!dflt && <><th>Status</th><th>
          <div className="row" style={{ flexWrap: 'nowrap', gap: 8 }}>
            <button role="switch" aria-checked={allOn} aria-label="Show all model tabs" title={allOn ? 'All models On — click to switch every tab Off' : noneOn ? 'All models Off — click to switch every tab On' : 'Some models Off — click to switch every tab On'} className={`switch ${allOn ? 'on' : ''}`} onClick={toggleAll} disabled={!models.length}><span /></button>
          </div></th></>}</tr></thead>
        <tbody ref={body}>
          {models.map((m, i) => (
            <tr key={m.id} data-id={m.id} draggable
              onDragStart={(e) => { setDragId(m.id); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
              onDrop={(e) => { e.preventDefault(); if (dragId !== null) reorder(dragId, i); setDragId(null); }}
              onDragEnd={() => setDragId(null)}
              style={{ opacity: dragId === m.id ? 0.45 : 1 }}>
              <td style={{ whiteSpace: 'nowrap' }}>
                <span aria-hidden="true" style={{ cursor: 'grab', marginRight: 6 }} title="Drag to reorder">⋮⋮</span>
                <button className="ghost small" aria-label={`Move ${m.brand} ${m.name} up`} disabled={i === 0} onClick={() => reorder(m.id, i - 1)}>▲</button>
                <button className="ghost small" aria-label={`Move ${m.brand} ${m.name} down`} disabled={i === models.length - 1} onClick={() => reorder(m.id, i + 1)}>▼</button>
              </td>
              <td>{m.brand}</td><td>{m.name}</td>
              <td><input aria-label={`Alias for ${m.brand} ${m.name}`} maxLength={16} placeholder={(dflt ? '' : defaults.aliases[String(m.id)]) || shortName(m.name)} key={`${dflt}-${aliases[String(m.id)] ?? ''}`} defaultValue={aliases[String(m.id)] ?? ''} onBlur={(e) => save(m.id, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} onDragStart={(e) => e.stopPropagation()} style={{ width: 160 }} /></td>
              {!dflt && <td style={{ whiteSpace: 'nowrap' }}>
                <IconPicker value={icons[String(m.id)] ?? ''} label={`${m.brand} ${m.name}`} onPick={(v) => saveIcon(m.id, v)} />
              </td>}
              {!dflt && <><td><span className={`badge ${isOn(m.id) ? 'strong' : 'dashed'}`}>{isOn(m.id) ? 'On' : 'Off'}</span></td>
              <td><button role="switch" aria-checked={isOn(m.id)} aria-label={`Show ${m.brand} ${m.name} tab`} className={`switch ${isOn(m.id) ? 'on' : ''}`} onClick={() => toggle(m.id, !isOn(m.id))}><span /></button></td></>}
            </tr>))}
          {!models.length && <tr><td colSpan={7} className="empty">No models yet.</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

function UiSettings() {
  const { settings, updateSettings, user } = useAuth();
  const u = (settings?.ui_settings ?? {}) as { show_verification_filter?: boolean; show_evidence_filter?: boolean; show_export_csv?: boolean; show_export_json?: boolean; show_searchable_text?: boolean; show_verification_column?: boolean; importance_filter_style?: 'dropdown' | 'stars'; access_filter_style?: 'dropdown' | 'buttons'; selection_menu_autohide?: boolean; compact_ui?: boolean; multi_tab_view?: boolean; multi_tab_view_mobile?: boolean; tab_tooltip_pos?: 'top' | 'bottom'; sticky_model_tabs?: boolean; show_model_tabs_in_drawer?: boolean; use_regex_search?: boolean; show_regex_mobile?: boolean };
  const [err, setErr] = useState<string | null>(null);
  const set = async (k: keyof typeof u, v: boolean | string) => {
    try { setErr(null); await updateSettings({ ui_settings: { ...u, [k]: v } } as any); } catch (e: any) { setErr(e.message); }
  };
  type RowKey = Exclude<keyof typeof u, 'importance_filter_style' | 'access_filter_style' | 'selection_menu_autohide' | 'show_verification_column' | 'compact_ui' | 'multi_tab_view' | 'multi_tab_view_mobile' | 'tab_tooltip_pos' | 'sticky_model_tabs' | 'use_regex_search' | 'show_regex_mobile'>;
  const rows: [RowKey, string, string][] = [
    ['show_verification_filter', 'Show verification dropdown', 'Adds the "Any verification" filter to the Parameters and Modbus Register lists.'],
    ['show_model_tabs_in_drawer', 'Show model tabs in side drawer', 'Shows the model tabs when a page is opened in the side drawer. Hidden by default to leave more room for the page.'],
  ];
  return (
    <div style={{ maxWidth: 720 }}>
      <p className="muted small-text">Optional interface elements. Personal: they only change your own view.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="table-wrap"><table className="ui-set">
        <thead><tr><th>Setting</th><th>Status</th><th>Switch</th></tr></thead>
        <tbody>
          <tr>
            <td><b>Importance filter style</b><div className="small-text muted">How the importance filter appears on the Parameters list: a dropdown, or an All / 3 / 2 / 1 star button group (3 = Important, 2 = Medium, 1 = Optional).</div></td>
            <td><span className="badge strong">{u.importance_filter_style === 'stars' ? 'Stars' : 'Dropdown'}</span></td>
            <td><div className="seg" role="radiogroup" aria-label="Importance filter style">
              {([['dropdown', 'Dropdown'], ['stars', 'Stars']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={(u.importance_filter_style ?? 'dropdown') === k} className={(u.importance_filter_style ?? 'dropdown') === k ? 'active' : ''} onClick={() => set('importance_filter_style', k)}>{l}</button>)}
            </div></td>
          </tr>
          <tr>
            <td><b>Access filter style</b><div className="small-text muted">How the Read / Write filter appears on the Parameters and Modbus Register lists: a dropdown, or an All / Read / Write button group.</div></td>
            <td><span className="badge strong">{u.access_filter_style === 'buttons' ? 'Buttons' : 'Dropdown'}</span></td>
            <td><div className="seg" role="radiogroup" aria-label="Access filter style">
              {([['dropdown', 'Dropdown'], ['buttons', 'Buttons']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={(u.access_filter_style ?? 'dropdown') === k} className={(u.access_filter_style ?? 'dropdown') === k ? 'active' : ''} onClick={() => set('access_filter_style', k)}>{l}</button>)}
            </div></td>
          </tr>
          <tr>
            <td><b>Show Verification column</b><div className="small-text muted">Shows the "Verification" status column in the Parameters, Modbus Register, Knowledge and Communication Settings tables.</div></td>
            <td><span className={`badge ${u.show_verification_column !== false ? 'strong' : 'dashed'}`}>{u.show_verification_column !== false ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.show_verification_column !== false} aria-label="Show Verification column" className={`switch ${u.show_verification_column !== false ? 'on' : ''}`} onClick={() => set('show_verification_column', u.show_verification_column === false)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Model tab tooltip position</b><div className="small-text muted">Where the tooltip appears when you hover a model tab: above or below it.</div></td>
            <td><span className="badge strong">{u.tab_tooltip_pos === 'bottom' ? 'Bottom' : 'Top'}</span></td>
            <td><div className="seg" role="radiogroup" aria-label="Model tab tooltip position">
              {([['top', 'Top'], ['bottom', 'Bottom']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={(u.tab_tooltip_pos ?? 'top') === k} className={(u.tab_tooltip_pos ?? 'top') === k ? 'active' : ''} onClick={() => set('tab_tooltip_pos', k)}>{l}</button>)}
            </div></td>
          </tr>
          <tr>
            <td><b>Use regular expression search</b><div className="small-text muted">Adds a Normal / Regex switch to the header search box. In Regex mode the text you type is a regular expression, for example F0\d{2}.</div></td>
            <td><span className={`badge ${u.use_regex_search === true ? 'strong' : 'dashed'}`}>{u.use_regex_search === true ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.use_regex_search === true} aria-label="Use regular expression search" className={`switch ${u.use_regex_search === true ? 'on' : ''}`} onClick={() => set('use_regex_search', u.use_regex_search !== true)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Show regular expression search in mobile</b><div className="small-text muted">Shows the N / R switch in the header search box on phones. Works only when "Use regular expression search" is on.</div></td>
            <td><span className={`badge ${u.show_regex_mobile === true ? 'strong' : 'dashed'}`}>{u.show_regex_mobile === true ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.show_regex_mobile === true} aria-label="Show regular expression search in mobile" className={`switch ${u.show_regex_mobile === true ? 'on' : ''}`} onClick={() => set('show_regex_mobile', u.show_regex_mobile !== true)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Sticky model tabs</b><div className="small-text muted">The model tabs stay at the top of the page while you scroll down.</div></td>
            <td><span className={`badge ${u.sticky_model_tabs !== false ? 'strong' : 'dashed'}`}>{u.sticky_model_tabs !== false ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.sticky_model_tabs !== false} aria-label="Sticky model tabs" className={`switch ${u.sticky_model_tabs !== false ? 'on' : ''}`} onClick={() => set('sticky_model_tabs', u.sticky_model_tabs === false)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Use multitab view — Desktop</b><div className="small-text muted">With many models, the tabs wrap into several rows (like a Windows tab control) and the row of the selected tab sits next to the content. Off: one scrolling row.</div></td>
            <td><span className={`badge ${u.multi_tab_view !== false ? 'strong' : 'dashed'}`}>{u.multi_tab_view !== false ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.multi_tab_view !== false} aria-label="Use multitab view on desktop" className={`switch ${u.multi_tab_view !== false ? 'on' : ''}`} onClick={() => set('multi_tab_view', u.multi_tab_view === false)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Use multitab view — Mobile</b><div className="small-text muted">Same as above, for phones and tablets (screens up to 960 px wide).</div></td>
            <td><span className={`badge ${u.multi_tab_view_mobile === true ? 'strong' : 'dashed'}`}>{u.multi_tab_view_mobile === true ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.multi_tab_view_mobile === true} aria-label="Use multitab view on mobile" className={`switch ${u.multi_tab_view_mobile === true ? 'on' : ''}`} onClick={() => set('multi_tab_view_mobile', u.multi_tab_view_mobile !== true)}><span /></button></td>
          </tr>
          <tr>
            <td><b>Use very compact UI</b><div className="small-text muted">Hides the breadcrumb trail and page title at the top of each page; only the Back button stays.</div></td>
            <td><span className={`badge ${u.compact_ui === true ? 'strong' : 'dashed'}`}>{u.compact_ui === true ? 'On' : 'Off'}</span></td>
            <td><button role="switch" aria-checked={u.compact_ui === true} aria-label="Use very compact UI" className={`switch ${u.compact_ui === true ? 'on' : ''}`} onClick={() => set('compact_ui', u.compact_ui !== true)}><span /></button></td>
          </tr>
          {rows.map(([k, label, hint]) => {
            const on = u[k] === true;
            return (
              <tr key={k}>
                <td><b>{label}</b><div className="small-text muted">{hint}</div></td>
                <td><span className={`badge ${on ? 'strong' : 'dashed'}`}>{on ? 'On' : 'Off'}</span></td>
                <td><button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => set(k as any, !on)}><span /></button></td>
              </tr>);
          })}
        </tbody>
      </table></div>
    </div>
  );
}

const ACCENTS: [string, string, string][] = [['mono', 'Black & white', 'linear-gradient(90deg,#0a0a0a 50%,#fff 50%)'], ['blue', 'Blue', '#1d4ed8'], ['green', 'Green', '#15803d'], ['red', 'Red', '#b91c1c'], ['orange', 'Orange', '#c2410c'], ['purple', 'Purple', '#6d28d9'], ['teal', 'Teal', '#0f766e']];

/** Puts every setting of the UI settings tab (theme, accent, optional elements, page transition) back to its default. */
function ResetUi() {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const reset = async () => {
    if (!window.confirm('Reset all UI settings (theme, colors, optional elements, page transition) to the default?')) return;
    try { setBusy(true); setErr(null); await postApi('/me/settings/reset-ui'); await refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={{ maxWidth: 720, marginTop: 16 }}>
      {err && <div className="err" role="alert">{err}</div>}
      <button onClick={reset} disabled={busy}>Back to default</button>
    </div>
  );
}

function ThemeSetting() {
  const { settings, updateSettings } = useAuth();
  const accent = settings?.accent ?? 'mono';
  const pickAccent = async (k: string) => { try { setErr(null); await updateSettings({ accent: k } as any); } catch (e: any) { setErr(e.message); } };
  const cur = (settings?.theme ?? 'light') as 'system' | 'light' | 'dark';
  const [err, setErr] = useState<string | null>(null);
  const pick = async (k: 'system' | 'light' | 'dark') => { try { setErr(null); await updateSettings({ theme: k } as any); } catch (e: any) { setErr(e.message); } };
  const opts = [['system', 'System', <MonitorIcon key="s" />], ['light', 'Light', <SunIcon key="l" />], ['dark', 'Dark', <MoonIcon key="d" />]] as const;
  return (
    <div style={{ maxWidth: 720, marginBottom: 28 }}>
      <h2>Theme</h2>
      <p className="muted small-text">Light, dark, or follow your device (System). Applies on desktop and mobile. Personal: it only changes your own view.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row" role="radiogroup" aria-label="Theme mode">
        {opts.map(([k, label, icon]) => (
          <button key={k} role="radio" aria-checked={cur === k} className={cur === k ? 'primary' : ''} onClick={() => pick(k)} style={{ gap: 8 }}>{icon}{label}</button>
        ))}
      </div>
      <h3 style={{ marginTop: 18 }}>Accent color</h3>
      <p className="muted small-text">Color of primary buttons, focus rings and highlights. Default is black &amp; white.</p>
      <div className="row" role="radiogroup" aria-label="Accent color">
        {ACCENTS.map(([k, label, c]) => (
          <button key={k} role="radio" aria-checked={accent === k} className={accent === k ? 'primary' : ''} onClick={() => pickAccent(k)} style={{ gap: 8 }}>
            <span aria-hidden style={{ width: 14, height: 14, borderRadius: '50%', background: c, border: '1px solid var(--line-strong)', display: 'inline-block' }} />{label}
          </button>
        ))}
      </div>
    </div>
  );
}

const TRANSITIONS: [string, string][] = [['none', 'None'], ['fade', 'Fade'], ['slide-up', 'Slide up'], ['slide-left', 'Slide from right'], ['slide-right', 'Slide from left'], ['zoom-in', 'Zoom in'], ['zoom-out', 'Zoom out'], ['blur', 'Blur in'], ['flip', 'Tilt']];

function PageTransition() {
  const { settings, updateSettings } = useAuth();
  const cur = settings?.page_transition ?? 'slide-up';
  const [n, setN] = useState(0); // bumps to replay the preview
  const ms = settings?.page_transition_ms ?? 300;
  const [draft, setDraft] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pick = async (k: string) => {
    setN((x) => x + 1);
    try { setErr(null); await updateSettings({ page_transition: k } as any); } catch (e: any) { setErr(e.message); }
  };
  const saveMs = async (v: number) => {
    setDraft(null); setN((x) => x + 1);
    try { setErr(null); await updateSettings({ page_transition_ms: v } as any); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div style={{ maxWidth: 720, marginTop: 28 }}>
      <h2>Page transition</h2>
      <p className="muted small-text">Animation played when you navigate to another page. Personal: it only changes your own view.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row" role="radiogroup" aria-label="Page transition">
        {TRANSITIONS.map(([k, l]) => <button key={k} role="radio" aria-checked={cur === k} className={cur === k ? 'primary small' : 'small'} onClick={() => pick(k)}>{l}</button>)}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <label htmlFor="pt-speed" style={{ margin: 0 }}>Speed</label>
        <span className="small-text muted">Fast</span>
        <input id="pt-speed" className="range" type="range" min={100} max={2000} step={100} style={{ width: 260, '--pct': `${(((draft ?? ms) - 100) / 1900) * 100}%` } as React.CSSProperties} value={draft ?? ms} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={() => draft !== null && saveMs(draft)} onKeyUp={() => draft !== null && saveMs(draft)} />
        <span className="small-text muted">Slow</span>
        <span className="small-text">{draft ?? ms} ms</span>
      </div>
      <div key={n} className={`pt-preview ${cur !== 'none' ? `pt-${cur}` : ''}`} style={{ '--pt-ms': `${draft ?? ms}ms` } as React.CSSProperties}><b>Preview</b><div className="small-text muted">This is how the next page will appear.</div></div>
    </div>
  );
}

/** Full-screen settings: profile, preferences, model aliases, security and (Super Admin) application settings. */
export function SettingsModal({ onClose: onClosed, initialTab }: { onClose: () => void; initialTab?: string }) {
  const [closing, setClosing] = useState(false);
  const onClose = () => { if (!closing) { setClosing(true); window.setTimeout(onClosed, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220); } };
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const tabs = [['ui', 'UI settings'], ['models', 'Model aliases'], ['categories', 'My categories'], ['profile', 'Profile & Preferences'], ...(isAdmin ? [] : [['payment', 'Submit Payment']]), ['security', 'Change password'], ['message', 'Feedback'], ...(isAdmin ? [['app', 'Application & Backups']] : [])] as [string, string][];
  // reopen on the tab the user last used (an explicit initialTab wins)
  const [tab, setTabState] = useState(() => {
    if (initialTab) return initialTab;
    let saved: string | null = null;
    try { saved = localStorage.getItem('settings_tab'); } catch { /* storage blocked */ }
    return saved && saved !== 'message' && tabs.some(([k]) => k === saved) ? saved : 'ui';
  });
  const setTab = (k: string) => {
    setTabState(k);
    if (k !== 'message') try { localStorage.setItem('settings_tab', k); } catch { /* storage blocked */ }
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    const closeNow = () => onClose();
    window.addEventListener('close-settings', closeNow);
    return () => { document.removeEventListener('keydown', esc); window.removeEventListener('close-settings', closeNow); };
  }, [onClose]);
  return (
    <div className={`fs-modal ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" aria-label="Settings">
      <div className="fs-head"><h2>Settings</h2><button onClick={onClose} aria-label="Close settings">✕ Close</button></div>
      <div className="fs-body">
        <div className="fs-tabs" role="tablist" aria-orientation="vertical">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`${tab === k ? 'active' : ''} ${k === 'message' ? 'mobile-only' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="fs-content">
          <h2 className="fs-title">{tabs.find(([k]) => k === tab)?.[1]}</h2>
          {tab === 'profile' && <MySettings embedded />}
          {tab === 'models' && <ModelAliases />}
          {tab === 'categories' && <MyCategoriesManager />}
          {tab === 'ui' && <><ThemeSetting /><UiSettings /><PageTransition /><ResetUi /></>}
          {tab === 'security' && <ChangePassword embedded />}
          {tab === 'message' && <FeedbackModal onClose={() => setTab('ui')} />}
          {tab === 'payment' && !isAdmin && <SubmitPayment />}
          {tab === 'app' && isAdmin && <AdminSettings embedded />}
        </div>
      </div>
    </div>
  );
}
