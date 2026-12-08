import { Fragment, Suspense, createContext, lazy, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { get } from './lib/api';
import { AuthProvider, useAuth, useUiSettings } from './lib/auth';
import { escSnippet, AddressConverter, CommSettings } from './pages/ModbusTools';
import { ChangePassword, Login, LoginLink, Register } from './pages/AuthPages';
import { Compare, Dashboard, FunctionPage, ModelPage, ParameterResearch, Parameters, RegisterResearch, Registers, ResolveEntity } from './pages/KB';
import { KnowledgePage, KnowledgeItemPage } from './pages/Knowledge';
import { BookmarksPage } from './pages/Bookmarks';
import { PremiumProvider, usePremium } from './lib/premium';
import { ADMIN_HOME, adminSections, isAdminPath, mainSections } from './lib/nav';
import { MyCategoriesProvider, useMyCategories } from './lib/myCategories';
import { MineIcon, MyCategoriesModal } from './components/MyCategories';
import { SearchResults, SearchSkeleton } from './components/SearchResults';
import { SearchPage } from './pages/SearchPage';
import { PeekProvider } from './components/PeekDrawer';
import { TutorialsModal, VideoIcon, useTutorials } from './components/Tutorials';
import { AdminTutorials } from './pages/AdminTutorials';
import { PageAnnotations } from './components/PageAnnotations';
import { FeedbackModal } from './components/FeedbackModal';
import { AdminCache, AdminContent, AdminLogs, AdminSettings, AdminUsers, MySettings } from './pages/Admin';
import { AdminEmails } from './pages/AdminEmails';
import { Loading, SearchBox, useAsync } from './components/ui';
import { ModelsProvider, incomingKey, useModels, type IncomingRow, type ModelRow } from './lib/models';
import { NavIcon, hasNavIcon } from './components/icons';
import { PageToolbar, PageToolsProvider, TitleLinePdf } from './components/PageTools';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SettingsModal } from './components/SettingsModal';
import { OpenInPhoneModal } from './components/OpenInPhone';
import { DialogProvider } from './components/dialogs';

// rarely used pages are loaded on demand so the first page load stays small
const lazyPage = <T extends Record<string, any>>(load: () => Promise<T>, name: keyof T & string) => lazy(() => load().then((m) => ({ default: m[name] })));
const ModelTabsAdmin = lazyPage(() => import('./pages/ModelTabsAdmin'), 'ModelTabsAdmin');
const AnnotationsPage = lazyPage(() => import('./pages/AnnotationsPage'), 'AnnotationsPage');
const DocumentPage = lazyPage(() => import('./pages/Library'), 'DocumentPage');
const Library = lazyPage(() => import('./pages/Library'), 'Library');
const RevisionViewer = lazyPage(() => import('./pages/Library'), 'RevisionViewer');
const VerificationCenter = lazyPage(() => import('./pages/Verification'), 'VerificationCenter');
const FeedbackAdmin = lazyPage(() => import('./pages/Feedback'), 'FeedbackAdmin');
const PaymentsAdmin = lazyPage(() => import('./pages/PremiumAdmin'), 'PaymentsAdmin');
const PremiumSettings = lazyPage(() => import('./pages/PremiumAdmin'), 'PremiumSettings');
const PricingAdmin = lazyPage(() => import('./pages/PremiumAdmin'), 'PricingAdmin');
const SubscriptionsAdmin = lazyPage(() => import('./pages/PremiumAdmin'), 'SubscriptionsAdmin');
const PrivacyPolicy = lazyPage(() => import('./pages/PrivacyPolicy'), 'PrivacyPolicy');

const HotkeyCtx = createContext<{ keys: Map<string, string>; show: boolean }>({ keys: new Map(), show: false });

/** Collapsed sidebar (icon rail): hovering an item shows its full name to the right. */
const RailCtx = createContext<{ rail: boolean; show: (e: React.SyntheticEvent<HTMLElement>) => void; hide: () => void }>({ rail: false, show: () => {}, hide: () => {} });
const textOf = (n: React.ReactNode): string => (typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : '');

function Nav({ to, children, sub, mine }: { to: string; children: React.ReactNode; sub?: boolean; mine?: boolean }) {
  const { keys, show } = useContext(HotkeyCtx);
  const k = keys.get(to);
  const { menuLocked, openPlans } = usePremium();
  const locked = menuLocked(to);
  const { rail, show: showTip, hide } = useContext(RailCtx);
  if (rail) {
    const label = textOf(children).trim();
    return <NavLink to={to} end aria-label={label} onMouseEnter={showTip} onFocus={showTip} onMouseLeave={hide} onBlur={hide} onClick={(e) => { hide(); if (locked) { e.preventDefault(); openPlans('This menu is a Pro feature.'); } }} className={({ isActive }) => `nav-link ${sub ? 'sub' : ''} ${mine ? 'mine' : ''} ${locked ? 'locked' : ''} ${isActive ? 'active' : ''}`}>{!sub && !mine && hasNavIcon(to) ? <NavIcon to={to} /> : <span className="rail-letter" aria-hidden="true">{label.charAt(0)}</span>}</NavLink>;
  }
  return <NavLink to={to} end onClick={(e) => { if (locked) { e.preventDefault(); openPlans('This menu is a Pro feature.'); } }} className={({ isActive }) => `nav-link ${sub ? 'sub' : ''} ${mine ? 'mine' : ''} ${locked ? 'locked' : ''} ${isActive ? 'active' : ''}`}>{!sub && !mine && to !== '/parameters' && <NavIcon to={to} />}{children}{locked && <LockIcon />}{show && k && <kbd className="key-badge" aria-hidden="true">{k.toUpperCase()}</kbd>}</NavLink>;
}

export const LockIcon = () => (
  <svg className="nav-lock" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Pro"><rect x="4" y="11" width="16" height="10" rx="1" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
);

/** Shown instead of a page the Super Admin marked as Pro-only. */
function LockedPage() {
  const { openPlans, status } = usePremium();
  const m = status?.pricingPlans?.[0]?.monthly_price;
  return (
    <div className="page locked-page">
      <div className="locked-card">
        <span className="locked-badge" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /><path d="M12 15v2" /></svg>
        </span>
        <span className="badge solid">PRO</span>
        <h1>Pro feature</h1>
        <p className="muted">This page is part of the Pro plan. Upgrade to open it and unlock everything else.</p>
        <ul className="locked-list">
          <li>Every menu and VFD model unlocked</li>
          <li>Unlimited comments, highlights and bookmarks</li>
          <li>Request new VFD manuals, with 24/7 support</li>
        </ul>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="primary" onClick={() => openPlans('This page is a Pro feature.')}>See plans{m ? ` — from ৳${m}/month` : ''}</button>
          <Link className="btn" to="/">Back to Dashboard</Link>
        </div>
      </div>
    </div>
  );
}

/** Assigns each nav item a unique letter: word initials first, then any remaining letter of its label, then digits. */
function assignHotkeys(items: [string, string][]) {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const [to, label] of items) {
    const words = label.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const cands = [...words.map((w) => w[0]), ...words.join('').split(''), ...'1234567890'.split('')];
    const k = cands.find((c) => /[a-z0-9]/.test(c) && !used.has(c));
    if (k) { used.add(k); map.set(to, k); }
  }
  return map;
}

/** One @ suggestion: a model that is imported, or an incoming one (manual collected, not imported yet). */
type Sug = { model?: ModelRow; inc?: IncomingRow };
const alnum = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Header search. Type "@" to pick one or more VFD models (partial or full name; Tab / Enter selects).
 * A picked model stays in the box as a short chip and the search then runs only inside the manuals of the picked models.
 */
// opened inside the search side drawer (?embed=1 in an iframe): the page is shown without the sidebar and header
try { if (window.self !== window.top && new URLSearchParams(window.location.search).has('embed')) document.documentElement.classList.add('embed'); } catch { /* cross-origin parent: ignore */ }

function GlobalSearch() {
  const [phone, setPhone] = useState(() => window.matchMedia?.('(max-width: 960px)').matches ?? false);
  useEffect(() => { const mq = window.matchMedia?.('(max-width: 960px)'); if (!mq) return; const on = () => setPhone(mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); }, []);
  const [q, setQ] = useState('');
  // search mode: normal (forgiving word search) or regex (the text is a regular expression); remembered in this browser
  const [mode, setModeState] = useState<'normal' | 'regex'>(() => { try { return localStorage.getItem('gs_mode') === 'regex' ? 'regex' : 'normal'; } catch { return 'normal'; } });
  const setMode = (m: 'normal' | 'regex') => { setModeState(m); try { localStorage.setItem('gs_mode', m); } catch { /* ignore */ } inputRef.current?.focus(); };
  const { useRegexSearch, showRegexMobile } = useUiSettings();
  const regexSwitch = useRegexSearch && (!phone || showRegexMobile); // the Normal / Regex switch is a user setting (off by default, and off on phones unless chosen)
  const regex = regexSwitch && mode === 'regex';
  const [picked, setPicked] = useState<ModelRow[]>([]);
  const [open, setOpen] = useState(false);
  const [sugIdx, setSugIdx] = useState(0);
  const { selected, allModels, label, incoming, selectIncoming } = useModels();
  const { searchLocked, openPlans, modelLocked } = usePremium();
  const inputRef = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

  // "@partial name" typed at a word start → model suggestions (only while something matches)
  const at = q.lastIndexOf('@');
  const mention = !regex && at >= 0 && (at === 0 || /\s/.test(q[at - 1])) ? q.slice(at + 1) : null;
  const suggestions = useMemo(() => {
    if (mention === null) return [] as Sug[];
    const toks = mention.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (hay0: string) => { const hay = hay0.toLowerCase(); const flat = alnum(hay); return toks.every((t) => hay.includes(t) || flat.includes(alnum(t))); };
    const real: Sug[] = allModels
      .filter((m) => !picked.some((p) => p.id === m.id))
      .filter((m) => fits(`${m.brand} ${m.name} ${label(m)}`))
      .map((m) => ({ model: m }));
    const soon: Sug[] = incoming.filter((i) => fits(`${i.brand} ${i.name} ${i.label}`)).map((i) => ({ inc: i }));
    return [...real, ...soon].slice(0, 8);
  }, [mention, allModels, picked, label, incoming]);
  const mentioning = mention !== null && suggestions.length > 0;
  useEffect(() => { setSugIdx(0); }, [mention]);

  const searchText = (mentioning ? q.slice(0, at) : q).trim();
  const scope = picked.map((m) => m.id).join(',');
  const { data, error: searchError, loading: searching } = useAsync(() => (!searchLocked && searchText ? get('/search', { q: searchText, ...(scope ? { models: scope } : { model: selected }), ...(regex ? { regex: '1' } : {}) }) : Promise.resolve(null)), [searchText, scope, selected, searchLocked, regex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); inputRef.current?.focus(); inputRef.current?.select(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // a click anywhere outside the search box and its results closes the results popup (the side drawer opened from a result is outside too, but must stay)
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (e.button !== 0) return; const t = e.target as Element; if (!boxRef.current?.contains(t) && !t.closest?.('.peek-bg')) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const go = (to: string) => { setOpen(false); setQ(''); setPicked([]); nav(to); };

  const pick = (s: Sug) => {
    if (s.inc) { // not imported yet: nothing to search in, open its "coming soon" tab instead
      selectIncoming(incomingKey(s.inc)); setQ(q.slice(0, at).replace(/\s+$/, '')); setOpen(false); return;
    }
    const m = s.model!;
    if (modelLocked(m.id)) { openPlans(`${m.brand} ${m.name} is a Pro model.`); return; }
    setPicked((p) => [...p, m]);
    setQ(q.slice(0, at).replace(/\s+$/, ''));
    setOpen(true);
    inputRef.current?.focus();
  };
  const lastEsc = useRef(0);
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Esc twice in a row clears everything: the text and the picked VFDs
    if (e.key === 'Escape') {
      const now = Date.now();
      const double = now - lastEsc.current < 700;
      lastEsc.current = now;
      if (double) { e.preventDefault(); setQ(''); setPicked([]); setOpen(false); lastEsc.current = 0; return; }
    }
    if (mentioning) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSugIdx((i) => (i + 1) % suggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSugIdx((i) => (i - 1 + suggestions.length) % suggestions.length); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); pick(suggestions[Math.min(sugIdx, suggestions.length - 1)]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setQ(q.slice(0, at).trimEnd()); return; }
    }
    if (e.key === 'Enter' && searchText) { e.preventDefault(); setOpen(false); nav(`/search-results?q=${encodeURIComponent(searchText)}${scope ? `&models=${scope}` : ''}${regex ? '&regex=1' : ''}`); return; }
    if (e.key === 'Escape') setOpen(false);
    if (e.key === 'Backspace' && !q && picked.length) setPicked((p) => p.slice(0, -1));
  };
  const lockedMsg = () => openPlans('Search is a Pro feature.');
  const hasAny = !!q || picked.length > 0;

  return (
    <div className="search" style={{ position: 'relative' }} ref={boxRef}>
      <div className={`gs-box ${hasAny ? 'gs-has-clear' : ''} ${regexSwitch ? '' : 'gs-no-mode'}`} onMouseDown={(e) => { if (e.target !== inputRef.current && !(e.target as Element).closest('button')) { e.preventDefault(); inputRef.current?.focus(); } }}>
        <svg className="gs-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
        {picked.map((m) => (
          <span key={m.id} className="gs-chip" title={`Searching only in ${m.brand} ${m.name}`}>@{label(m)}<button type="button" aria-label={`Remove ${label(m)} from the search`} onClick={() => { setPicked((p) => p.filter((x) => x.id !== m.id)); inputRef.current?.focus(); }}>✕</button></span>
        ))}
        <input
          ref={inputRef}
          title={phone && (navigator.maxTouchPoints > 0 || window.innerWidth <= 640) ? 'Search. Type @ to search inside chosen VFD manuals' : `Search (${mod} + K). Type @ to search inside chosen VFD manuals`}
          placeholder={regex ? 'Regular expression, e.g. F0\\d{2}' : picked.length ? 'Search in the selected VFD…' : phone ? 'Search anything' : `Search anything, @ = pick a VFD ( ${mod} + K )`}
          value={q}
          onChange={(e) => { if (searchLocked) { lockedMsg(); return; } setQ(e.target.value); setOpen(true); }}
          onFocus={() => { if (searchLocked) { inputRef.current?.blur(); lockedMsg(); return; } setOpen(true); }}
          onKeyDown={onKeyDown}
          aria-label="Global search"
          aria-autocomplete="list"
          aria-expanded={mentioning}
          autoComplete="off"
        />
        {regexSwitch && <span className="gs-mode" role="group" aria-label="Search mode">
          <button type="button" className={mode === 'normal' ? 'on' : ''} aria-pressed={mode === 'normal'} onClick={() => setMode('normal')} title="Normal search: words, forgiving spelling" aria-label="Normal search">{phone ? 'N' : 'Normal'}</button>
          <button type="button" className={mode === 'regex' ? 'on' : ''} aria-pressed={mode === 'regex'} onClick={() => setMode('regex')} title="Regex search: the text is a regular expression, e.g. F0\d{2} or ^0x21" aria-label="Regex search">{phone ? 'R' : 'Regex'}</button>
        </span>}
        {hasAny && <button type="button" className="gs-clear ghost" aria-label="Clear search" title="Clear" onClick={() => { setQ(''); setPicked([]); inputRef.current?.focus(); }}>✕</button>}
      </div>
      {open && mentioning && (
        <div className="popover gs-sug" role="listbox" aria-label="VFD models">
          {suggestions.map((s, i) => (
            <div key={s.model ? s.model.id : `inc-${incomingKey(s.inc!)}`} role="option" aria-selected={i === sugIdx} className={`gs-opt ${i === sugIdx ? 'on' : ''}`} onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setSugIdx(i)}>
              <span className="gs-opt-main">@{s.model ? label(s.model) : s.inc!.label}{s.model && modelLocked(s.model.id) && <span aria-hidden="true"> 🔒</span>}{s.inc && <span className="tab-badge soon gs-soon">Incoming</span>}</span>
              <span className="gs-opt-sub">{s.model ? `${s.model.brand} · ${s.model.name}` : `${s.inc!.brand} · ${s.inc!.name}`}</span>
            </div>
          ))}
          <div className="gs-sug-foot"><kbd>Tab</kbd> select · <kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Esc</kbd> cancel</div>
        </div>
      )}
      {open && !mentioning && searchText && searchError && !searching && (
        <div className="popover search-pop" style={{ top: '100%', left: 0 }}><div className="err" role="alert" style={{ margin: 12 }}>{(searchError as any).message || String(searchError)}</div></div>)}
      {open && !mentioning && searchText && searching && !data && (
        <div className="popover search-pop" style={{ top: '100%', left: 0 }}><SearchSkeleton /></div>)}
      {open && !mentioning && data && (
        <div className="popover search-pop" style={{ top: '100%', left: 0 }}>
          <SearchResults data={data} scope={picked.map((m) => label(m))} onGo={go} onClose={() => setOpen(false)} />
        </div>)}
    </div>
  );
}

function Shell() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <PremiumProvider><ModelsProvider><MyCategoriesProvider><PeekProvider><ShellInner /></PeekProvider></MyCategoriesProvider></ModelsProvider></PremiumProvider>;
}

function ShellInner() {
  const { user, logout, settings, updateSettings, impersonation, stopImpersonation } = useAuth();
  const loc = useLocation();
  const { status: premStatus, openPlans: openPlansNow } = usePremium();
  const mainRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const [savedSidebarScroll] = useState(() => { try { const n = Number(localStorage.getItem('sidebar-scroll-top')); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } });
  const sidebarScrollRestored = useRef(false);
  const splitRef = useRef({ settings, updateSettings });
  splitRef.current = { settings, updateSettings };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<string | undefined>(undefined);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(() => { try { return localStorage.getItem('nav-cats-open') !== '0'; } catch { return true; } });
  const toggleCats = () => setCatsOpen((o) => { try { localStorage.setItem('nav-cats-open', o ? '0' : '1'); } catch { /* ignore */ } return !o; });
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('sidebar-collapsed') === '1'; } catch { return false; } });
  // phones/tablets: the sidebar is an off-canvas drawer opened by the menu button
  const MOBILE_Q = '(max-width: 960px)';
  const [isMobile, setIsMobile] = useState(() => window.matchMedia?.(MOBILE_Q).matches ?? false);
  const compactMobile = isMobile && (navigator.maxTouchPoints > 0 || window.innerWidth <= 640);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.(MOBILE_Q);
    if (!mq) return;
    const on = () => { setIsMobile(mq.matches); setNavOpen(false); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => { setNavOpen(false); }, [loc.pathname]);
  const rail = !isMobile && collapsed;
  // mobile drawer: a leftward swipe closes it
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipeStart = (e: React.TouchEvent) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const swipeEnd = (e: React.TouchEvent) => {
    const st = swipe.current; swipe.current = null;
    if (!st || !isMobile) return;
    const dx = e.changedTouches[0].clientX - st.x, dy = e.changedTouches[0].clientY - st.y;
    if (dx < -50 && Math.abs(dx) > Math.abs(dy) * 1.5) setNavOpen(false);
  };
  const saveSidebarScroll = (e: React.UIEvent<HTMLElement>) => {
    try { localStorage.setItem('sidebar-scroll-top', String(e.currentTarget.scrollTop)); } catch { /* ignore */ }
  };
  // the Superadmin Panel button returns to the last Super Admin page that was open
  const [lastAdmin, setLastAdmin] = useState<string>(() => { try { const v = localStorage.getItem('last_admin_route') || ''; return isAdminPath(v.split('?')[0]) ? v : ADMIN_HOME; } catch { return ADMIN_HOME; } });
  // "Back to app" returns to the last normal page that was open
  const [lastApp, setLastApp] = useState<string>(() => { try { const v = localStorage.getItem('last_app_route') || '/'; return v.startsWith('/') && !isAdminPath(v.split('?')[0]) ? v : '/'; } catch { return '/'; } });
  useEffect(() => {
    if (document.documentElement.classList.contains('embed')) return; // the search side drawer must not change the remembered pages
    const v = loc.pathname + loc.search;
    const admin = isAdminPath(loc.pathname);
    if (admin) setLastAdmin(v); else setLastApp(v);
    try { localStorage.setItem(admin ? 'last_admin_route' : 'last_app_route', v); } catch { /* ignore */ }
  }, [loc.pathname, loc.search]);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [tutOpen, setTutOpen] = useState(false);
  const { list: tutorials, reload: reloadTutorials } = useTutorials('in'); // In-app video tutorials (the menu item shows only when there are some)
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'o' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setMoreOpen(!moreOpen);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [moreOpen]);
  useEffect(() => { if (moreOpen) reloadTutorials(); }, [moreOpen]); // eslint-disable-line react-hooks/exhaustive-deps // sidebar "overlay menu" (Settings, Get Pro, Bookmarks, Annotations)
  const [tbOpen, setTbOpen] = useState(false); // mobile header: Annotations / Save / Open PDF row
  useEffect(() => { setMoreOpen(false); }, [loc.pathname]);
  const [railTip, setRailTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const railCtx = useMemo(() => ({ rail, show: (e: React.SyntheticEvent<HTMLElement>) => { const el = e.currentTarget; const r = el.getBoundingClientRect(); setRailTip({ text: el.getAttribute('aria-label') ?? el.textContent ?? '', x: r.right + 6, y: r.top + r.height / 2 }); }, hide: () => setRailTip(null) }), [rail]);
  useEffect(() => { if (!rail) setRailTip(null); }, [rail]);
  const toggleSidebar = () => window.matchMedia?.(MOBILE_Q).matches ? setNavOpen((o) => !o) : setCollapsed((c) => { try { localStorage.setItem('sidebar-collapsed', c ? '0' : '1'); } catch { /* ignore */ } return !c; });
  const { data: tax } = useAsync(() => get('/taxonomy'), []);
  const mine = useMyCategories();
  const isAdmin = user?.role === 'super_admin';
  const nav = useNavigate();
  useEffect(() => {
    if (!/^\/(knowledge|modbus)(\/|$)/.test(loc.pathname)) return;
    const onScrollKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      const down = e.key === 'ArrowDown' || key === 's';
      const up = e.key === 'ArrowUp' || key === 'w';
      if (!down && !up) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (document.querySelector('.drawer-bg')) return;
      e.preventDefault();
      const main = document.querySelector<HTMLElement>('.main');
      const distance = Math.max(120, (main?.clientHeight ?? window.innerHeight) * 0.75);
      const top = down ? distance : -distance;
      const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (main) main.scrollBy({ top, behavior }); else window.scrollBy({ top, behavior });
    };
    window.addEventListener('keydown', onScrollKey);
    return () => window.removeEventListener('keydown', onScrollKey);
  }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'q' && e.code !== 'KeyQ') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (((window.history.state?.idx as number | undefined) ?? 0) <= 0) return;
      e.preventDefault();
      nav(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav]);
  const inAdmin = isAdmin && isAdminPath(loc.pathname);
  const { isPro, openPlans, menuLocked, categoryLocked } = usePremium();
  const sections = useMemo(() => (inAdmin ? adminSections : mainSections(tax)), [tax, inAdmin]);
  // collapsible sections; the section holding the current page always opens
  const [secState, setSecState] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('nav-sections') ?? '{}'); } catch { return {}; } });
  const isOpen = (t: string) => secState[t] ?? true;
  const toggleSec = (t: string) => setSecState((s) => { const n = { ...s, [t]: !(s[t] ?? true) }; try { localStorage.setItem('nav-sections', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const here = loc.pathname;
  useEffect(() => {
    const sec = sections.find((s) => s.title && s.items.some(([to]) => to === '/' ? false : here === to || here.startsWith(to + '/')));
    if (sec?.title && !(secState[sec.title] ?? true)) setSecState((s) => ({ ...s, [sec.title!]: true }));
  }, [here]); // eslint-disable-line react-hooks/exhaustive-deps
  // sidebar filter: while typing, every section opens and only matching items stay
  const [navQ, setNavQ] = useState('');
  useEffect(() => {
    if (!savedSidebarScroll || sidebarScrollRestored.current) return;
    const el = sidebarRef.current;
    if (!el) return;
    let frames = 0;
    let frame = 0;
    const restore = () => {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      if (max >= savedSidebarScroll || frames >= 120) {
        el.scrollTop = Math.min(savedSidebarScroll, max);
        sidebarScrollRestored.current = true;
      } else {
        frames += 1;
        frame = requestAnimationFrame(restore);
      }
    };
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [savedSidebarScroll, sections, secState, rail, catsOpen, navQ, mine.categories.length]);
  const q = navQ.trim().toLowerCase();
  const hit = (label: string) => label.toLowerCase().includes(q);
  const showCats = catsOpen || !!q;
  const titles = sections.map((s) => s.title).filter(Boolean) as string[];
  const allOpen = titles.every(isOpen) && catsOpen;
  const toggleAll = () => {
    const next = !allOpen;
    const n = Object.fromEntries(titles.map((t) => [t, next]));
    setSecState(n); setCatsOpen(next);
    try { localStorage.setItem('nav-sections', JSON.stringify(n)); localStorage.setItem('nav-cats-open', next ? '1' : '0'); } catch { /* ignore */ }
  };
  const toggleAllRef = useRef(toggleAll);
  toggleAllRef.current = toggleAll;
  const firstMatch = q ? (sections.flatMap((sec) => sec.items.filter(([, l]) => hit(l)).map(([to]) => to))[0] ?? (mine.categories.find((c) => hit(c.name)) ? `/my/${mine.categories.find((c) => hit(c.name))!.id}` : null)) : null;
  const keys = useMemo(() => assignHotkeys(sections.flatMap((s) => s.items.filter(([to]) => to !== '/knowledge').map(([to, label]): [string, string] => [to, label]))), [sections]);

  // / toggles the sidebar when focus is not in a text-entry control.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.isContentEditable || !!target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !typing) { e.preventDefault(); toggleSidebar(); }
      // Ctrl/Cmd + ; collapses / expands all menu groups.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === ';') { e.preventDefault(); toggleAllRef.current(); }
      // Ctrl/Cmd + . toggles split view.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === '.') {
        e.preventDefault();
        const { settings: st, updateSettings: up } = splitRef.current;
        const sv = st?.split_view ?? { enabled: false, ratio: 0.55, collapsed: null };
        up({ split_view: { ...sv, enabled: !sv.enabled, collapsed: null } } as any);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Alt (Option on Mac) tapped alone → show letter badges for 5 s; pressing a letter jumps to that page.
  const [showKeys, setShowKeys] = useState(false);
  const live = useRef({ keys, nav, show: false });
  live.current = { keys, nav, show: showKeys };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let altAlone = false;
    const hide = () => { clearTimeout(timer); setShowKeys(false); };
    const reveal = () => { clearTimeout(timer); setShowKeys(true); timer = setTimeout(() => setShowKeys(false), 5000); };
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Alt') { if (!e.repeat) altAlone = true; return; }
      altAlone = false;
      if (!live.current.show) return;
      if (e.key === 'Escape') return hide();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const to = [...live.current.keys].find(([, v]) => v === k)?.[0];
      if (to) { e.preventDefault(); hide(); live.current.nav(to); }
      else if (k.length === 1) hide();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      if (altAlone) { e.preventDefault(); live.current.show ? hide() : reveal(); }
      altAlone = false;
    };
    const blur = () => { altAlone = false; };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('blur', blur); };
  }, []);
  if (!user) return null;
  if (user.mustChangePassword && !impersonation) return <ChangePassword forced />;
  return (
    <PageToolsProvider><HotkeyCtx.Provider value={{ keys, show: showKeys }}><RailCtx.Provider value={railCtx}>
    <>
    {impersonation && (
      <div className="impersonation-bar" role="status">
        <span>Proxy ({user.email})</span>
        <button type="button" className="small" onClick={() => stopImpersonation()}><span className="imp-long">Return to admin</span><span className="imp-short">Return</span></button>
      </div>
    )}
    <div className={`app ${!isMobile && collapsed ? 'collapsed' : ''} ${isMobile && navOpen ? 'nav-open' : ''}`}>
      {isMobile && navOpen && <div className="nav-backdrop" onClick={() => setNavOpen(false)} onTouchStart={swipeStart} onTouchEnd={swipeEnd} aria-hidden="true" />}
      <aside ref={sidebarRef} className="sidebar" onScroll={saveSidebarScroll} onTouchStart={swipeStart} onTouchEnd={swipeEnd} aria-label="Main navigation" aria-hidden={isMobile ? !navOpen : undefined}>
        <div className="nav-sticky">
        <Link to="/" className="brand" title="Go to Dashboard" aria-label="VFD Knowledge Hub — go to Dashboard"><span className="brand-flip" aria-hidden="true"><img src="/favicon.svg" alt="" width="34" height="34" className="brand-logo bf-front" /><img src="/neta-logo.jpg" alt="" width="34" height="34" className="brand-logo bf-back" /><i className="bf-side bf-right" /><i className="bf-side bf-left" /></span><div className="brand-txt"><b>VFD Knowledge Hub</b><span className="brand-powered" aria-label="Powered by NETA"><span className="bp-text" aria-hidden="true">{Array.from('Powered by NETA').map((c, k) => <em key={k} style={{ animationDelay: `${k * 0.09}s` }}>{c === ' ' ? ' ' : c}</em>)}</span><span className="bp-lines" aria-hidden="true"><i className="bp-line" /><i className="bp-line" /><i className="bp-line" /></span></span></div></Link>
        <div className="nav-filter"><SearchBox icon="filter" placeholder="Filter menu…" value={navQ} onChange={setNavQ} aria-label="Filter menu" onKeyDown={(e) => { if (e.key === 'Escape') setNavQ(''); if (e.key === 'Enter' && firstMatch) { nav(firstMatch); setNavQ(''); } }} />
          <button type="button" className="nav-all ghost" onClick={toggleAll} aria-label={allOpen ? 'Collapse all groups' : 'Expand all groups'} title={compactMobile ? (allOpen ? 'Collapse all groups' : 'Expand all groups') : `${allOpen ? 'Collapse all groups' : 'Expand all groups'} (${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} + ;)`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{allOpen ? <path d="M7 20l5-5 5 5M7 4l5 5 5-5" /> : <path d="M7 15l5 5 5-5M7 9l5-5 5 5" />}</svg>
          </button></div>
        </div>
        {sections.filter((sec) => !q || sec.items.some(([to, label, sub]) => hit(label) || (to === '/knowledge' && mine.categories.some((c) => hit(c.name))))).map((sec, i) => (
          <Fragment key={i}>
            {sec.title && rail && i > 0 && <div className="rail-sep" aria-hidden="true" />}
            {sec.title && !rail && <button type="button" className="nav-group nav-group-btn" aria-expanded={q ? true : isOpen(sec.title)} onClick={() => toggleSec(sec.title!)}><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: isOpen(sec.title) ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><path d="M9 6l6 6-6 6" /></svg>{sec.title}</button>}
            {(!sec.title || rail || q || isOpen(sec.title)) && sec.items.map(([to, label, sub]) => {
              if (sub && !showCats) return null;
              if (q && !hit(label) && !(to === '/parameters' && sec.items.some(([, l, s]) => s && hit(l))) && !(to === '/knowledge' && mine.categories.some((c) => hit(c.name)))) return null;
              if (to === '/knowledge') return (
                <Fragment key={to}>
                  {showCats && mine.categories.filter((c) => !q || hit(c.name)).map((c) => <Nav key={`my${c.id}`} to={`/my/${c.id}`} sub mine><MineIcon /> {c.name}</Nav>)}
                  {showCats && !q && (
                    <div className="nav-add-row">
                      <button type="button" className="nav-add ghost" onClick={() => (categoryLocked ? openPlans('Custom categories are a Pro feature.') : mine.openManager())} title="Create a category of your own">+ Add category</button>
                      <button type="button" className="nav-gear ghost" aria-label="Manage my categories in Settings" title="Manage my categories (settings)" onClick={() => { setSettingsTab('categories'); setSettingsOpen(true); }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                      </button>
                    </div>
                  )}
                </Fragment>
              );
              if (to !== '/parameters') return <Nav key={to} to={to} sub={sub}>{label}</Nav>;
              return (
                <div key={to} className="nav-parent" onClickCapture={(e) => { if (isMobile && !catsOpen && (e.target as HTMLElement).closest('a.nav-link')) toggleCats(); /* mobile: opening All Parameters also expands its categories */ }}>
                  <Nav to={to}>{label}</Nav>
                  <button type="button" className="nav-toggle ghost" aria-expanded={catsOpen} aria-label={catsOpen ? 'Collapse parameter categories' : 'Expand parameter categories'} title={catsOpen ? 'Collapse' : 'Expand'} onClick={toggleCats}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: catsOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><path d="M9 6l6 6-6 6" /></svg></button>
                </div>
              );
            })}
          </Fragment>
        ))}
        <div className="grow" />
        <div className="nav-bottom">
        {isAdmin && (
          <Link to={inAdmin ? lastApp : lastAdmin} className="admin-panel-btn" title={inAdmin ? 'Return to the application' : 'Open the Super Admin panel'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{inAdmin ? <path d="M19 12H5M12 19l-7-7 7-7" /> : <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />}</svg>
            {inAdmin ? 'Back to app' : 'Superadmin Panel'}
          </Link>
        )}
        {!isAdmin && premStatus?.plan === 'trial' && premStatus.trialEndsAt && (() => {
          const ms = new Date(premStatus.trialEndsAt).getTime() - Date.now();
          const left = ms >= 86_400_000 ? `${Math.floor(ms / 86_400_000)} day${Math.floor(ms / 86_400_000) > 1 ? 's' : ''} left` : `${Math.max(1, Math.floor(ms / 3_600_000))} hour${Math.floor(ms / 3_600_000) > 1 ? 's' : ''} left`;
          return (
            <button type="button" className="trial-note" onClick={() => openPlansNow()} title="Your free full access ends on this date. Click to see the plans.">
              <span className="trial-head">Free full access <span className="trial-left">· {left}</span></span>
              <span className="trial-date">Until {new Date(premStatus.trialEndsAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
            </button>
          );
        })()}
        <div className={`more-wrap ${moreOpen ? 'open' : ''}`}>
          <div className="more-panel" role="menu" aria-label="Overlay menu" aria-hidden={!moreOpen}>
            {!inAdmin && <button type="button" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Settings" onClick={() => { setMoreOpen(false); setSettingsTab(undefined); setSettingsOpen(true); setNavOpen(false); }}><svg className="nav-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg><span>Settings</span></button>}
            {!isAdmin && !isPro && <button type="button" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title={isPro ? 'You have Pro access' : 'See Pro plans'} onClick={() => { setMoreOpen(false); setNavOpen(false); openPlans(); }}><svg className="nav-ico" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1z" /></svg><span>{isPro ? 'Pro' : 'Get Pro'}</span></button>}
            <Link to="/bookmarks" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Bookmarks"><NavIcon to="/bookmarks" /><span>Bookmarks</span></Link>
            <Link to="/annotations" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Annotations"><NavIcon to="/annotations" /><span>Annotations</span></Link>
            {tutorials.length > 0 && <button type="button" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Video tutorials" onClick={() => { setMoreOpen(false); setNavOpen(false); setTutOpen(true); }}><VideoIcon /><span>Tutorials</span></button>}
            <button type="button" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Open in phone" onClick={() => { setMoreOpen(false); setNavOpen(false); setPhoneOpen(true); }}><svg className="nav-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2" /><line x1="11" y1="18" x2="13" y2="18" /></svg><span>Open in phone</span></button>
            <Link to="/privacy" role="menuitem" tabIndex={moreOpen ? 0 : -1} className="more-item" title="Privacy Policy"><svg className="nav-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg><span>Privacy Policy</span></Link>
          </div>
          <button type="button" className="more-toggle" aria-expanded={moreOpen} aria-label={moreOpen ? 'Collapse overlay menu' : 'Open overlay menu'} title={moreOpen ? 'Collapse overlay menu' : 'More: Settings, Get Pro, Bookmarks, Annotations'} onClick={() => setMoreOpen((o) => !o)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{moreOpen ? <path d="M6 9l6 6 6-6" /> : <path d="M6 15l6-6 6 6" />}</svg>
          </button>
        </div>
        <div className="userbox">
          <span className="avatar" aria-hidden="true">{(user.displayName ?? user.email).trim().charAt(0).toUpperCase()}</span>
          <span className="who" title={`${user.displayName ?? user.email} — ${user.email}`}>{user.displayName ?? user.email}</span>
          <span className="role-chip">{isAdmin ? 'Super Admin' : 'User'}</span>
          <button className="signout" onClick={logout} aria-label="Sign out" title="Sign out">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
          </button>
        </div>
        </div>
      </aside>
      {phoneOpen && <OpenInPhoneModal onClose={() => setPhoneOpen(false)} />}
      {tutOpen && <TutorialsModal list={tutorials} onClose={() => setTutOpen(false)} />}
      <div className="main" ref={mainRef}>
        <TitleLinePdf scrollRef={mainRef} />
        <div className={`topbar ${tbOpen ? 'tb-open' : ''}`}>
          <button className="ghost icon-btn" onClick={toggleSidebar} aria-label={(isMobile ? !navOpen : collapsed) ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={isMobile ? navOpen : !collapsed} aria-keyshortcuts="/" title={isMobile ? (navOpen ? 'Collapse sidebar' : 'Expand sidebar') : `${collapsed ? 'Expand sidebar' : 'Collapse sidebar'} (/)`}>☰</button>
          {settings?.ui_settings?.compact_ui === true && ((window.history.state?.idx as number | undefined) ?? 0) > 0 && <button type="button" className="small topbar-back" onClick={() => nav(-1)} title="Back Now (Q)" aria-label="Back" aria-keyshortcuts="Q"><svg className="back-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg><svg className="back-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg><span className="back-txt">Back</span></button>}
          <GlobalSearch />
          <button type="button" className="ghost icon-btn tb-toggle" aria-expanded={tbOpen} aria-label={tbOpen ? 'Hide page tools' : 'Show page tools'} title={tbOpen ? 'Hide Annotations, Save and Open PDF' : 'Show Annotations, Save and Open PDF'} onClick={() => setTbOpen((o) => !o)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: tbOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="M6 9l6 6 6-6" /></svg></button>
          <span className="spacer" />
          <PageToolbar extra={!inAdmin && <button type="button" className="small tb-settings" onClick={() => { setSettingsTab(undefined); setSettingsOpen(true); }} aria-label="Settings" title="Settings"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg> Settings</button>} />
          {!inAdmin && <button className="small send-request" onClick={() => setFeedbackOpen(true)} title="Send a request or complaint to the administrator">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg> Send message
          </button>}
          {!isAdmin && <button type="button" className={`small get-pro hide-mobile ${isPro ? 'is-pro' : ''}`} onClick={() => openPlans()} title={isPro ? 'You have Pro access' : 'See Pro plans'}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1z" /></svg> <span className="gp-label">{isPro ? 'Pro' : 'Get Pro'}</span>
          </button>}
          {!inAdmin && <button className="ghost icon-btn hide-mobile" onClick={() => { setSettingsTab(undefined); setSettingsOpen(true); }} aria-label="Settings" title="Settings">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </button>}
        </div>
        <MyCategoriesModal />
        <PageAnnotations />
        {settingsOpen && <SettingsModal initialTab={settingsTab} onClose={() => setSettingsOpen(false)} />}
        {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
        <div key={loc.pathname} className={settings?.page_transition && settings.page_transition !== 'none' ? `pt-${settings.page_transition}` : undefined} style={{ '--pt-ms': `${settings?.page_transition_ms ?? 300}ms` } as React.CSSProperties}><ErrorBoundary resetKey={loc.pathname}>{!inAdmin && menuLocked(loc.pathname) ? <LockedPage /> : <Outlet />}</ErrorBoundary></div>
      </div>
    </div>
    </>
    {railTip && <div className="rail-tip" role="tooltip" style={{ left: railTip.x, top: railTip.y }}>{railTip.text}</div>}
    </RailCtx.Provider></HotkeyCtx.Provider></PageToolsProvider>
  );
}

function MyCategoryRoute() {
  const { id } = useParams();
  return <Parameters key={`my${id}`} userCategory={Number(id)} />;
}

function CategoryRoute() {
  const { slug } = useParams();
  return <Parameters key={slug} category={slug!} />;
}

export default function App() {
  const { loading } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  return (
    <Suspense fallback={<div className="page"><Loading /></div>}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/login-link" element={<LoginLink />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route element={<Shell />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/parameters" element={<Parameters />} />
        <Route path="/kb/:slug" element={<CategoryRoute />} />
        <Route path="/my/:id" element={<MyCategoryRoute />} />
        <Route path="/knowledge" element={<Navigate to="/knowledge/fault" replace />} />
        <Route path="/knowledge/:kind" element={<KnowledgePage />} />
        <Route path="/knowledge-item/:id" element={<KnowledgeItemPage />} />
        <Route path="/function/:slug" element={<FunctionPage />} />
        <Route path="/model/:id" element={<ModelPage />} />
        <Route path="/parameter/:id" element={<ResolveEntity kind="parameter" />} />
        <Route path="/register/:id" element={<ResolveEntity kind="register" />} />
        <Route path="/research/parameters/:brand/:model/:id/:level?" element={<ParameterResearch />} />
        <Route path="/research/modbus/:brand/:model/registers/:id/:level?" element={<RegisterResearch />} />
        <Route path="/rtu-data-registers" element={<Registers />} />
        <Route path="/modbus/rtu-data-registers" element={<MovedTo to="/rtu-data-registers" />} />
        <Route path="/modbus/registers" element={<MovedTo to="/rtu-data-registers" />} />
        <Route path="/modbus/communication" element={<CommSettings />} />
        <Route path="/modbus/converter" element={<AddressConverter />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/bookmarks" element={<BookmarksPage />} />
        <Route path="/search-results" element={<SearchPage />} />
        <Route path="/annotations" element={<AnnotationsPage />} />
        <Route path="/library" element={<Library />} />
        <Route path="/library/document/:id" element={<DocumentPage />} />
        <Route path="/library/revision/:rid/page/:page" element={<RevisionViewer />} />
        <Route path="/superadmin" element={<Navigate to="/superadmin/subscriptions" replace />} />
        <Route path="/superadmin/pricing" element={<AdminOnly><PricingAdmin /></AdminOnly>} />
        <Route path="/superadmin/subscriptions" element={<AdminOnly><SubscriptionsAdmin /></AdminOnly>} />
        <Route path="/superadmin/payments" element={<AdminOnly><PaymentsAdmin /></AdminOnly>} />
        <Route path="/superadmin/premium" element={<AdminOnly><PremiumSettings /></AdminOnly>} />
        <Route path="/superadmin/verification" element={<AdminOnly><VerificationCenter /></AdminOnly>} />
        <Route path="/superadmin/content" element={<AdminOnly><AdminContent /></AdminOnly>} />
        <Route path="/superadmin/users" element={<AdminOnly><AdminUsers /></AdminOnly>} />
        <Route path="/superadmin/emails" element={<AdminOnly><AdminEmails /></AdminOnly>} />
        <Route path="/superadmin/requests" element={<AdminOnly><FeedbackAdmin /></AdminOnly>} />
        <Route path="/superadmin/logs" element={<AdminOnly><AdminLogs /></AdminOnly>} />
        <Route path="/superadmin/model-tabs" element={<AdminOnly><ModelTabsAdmin /></AdminOnly>} />
        <Route path="/superadmin/tutorials" element={<AdminOnly><AdminTutorials /></AdminOnly>} />
        <Route path="/superadmin/cache" element={<AdminOnly><AdminCache /></AdminOnly>} />
        <Route path="/superadmin/settings" element={<AdminOnly><AdminSettings /></AdminOnly>} />
        {/* earlier addresses keep working */}
        <Route path="/verification" element={<MovedTo to="/superadmin/verification" />} />
        <Route path="/admin/content" element={<MovedTo to="/superadmin/content" />} />
        <Route path="/admin/users" element={<MovedTo to="/superadmin/users" />} />
        <Route path="/admin/requests" element={<MovedTo to="/superadmin/requests" />} />
        <Route path="/admin/logs" element={<MovedTo to="/superadmin/logs" />} />
        <Route path="/admin/settings" element={<MovedTo to="/superadmin/settings" />} />
        <Route path="/settings" element={<MySettings />} />
        <Route path="/settings/password" element={<ChangePassword />} />
        <Route path="*" element={<div className="page"><h1>Not found</h1><Link to="/">Home</Link></div>} />
      </Route>
    </Routes>
    </Suspense>
  );
}

function MovedTo({ to }: { to: string }) {
  const l = useLocation();
  return <Navigate to={to + l.search} replace />;
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'super_admin' ? <>{children}</> : <div className="page"><h1>Not permitted</h1><p>This area requires the Super Admin role.</p></div>;
}

export const Root = () => (
  <BrowserRouter>
    <AuthProvider>
      <DialogProvider>
        <App />
      </DialogProvider>
    </AuthProvider>
  </BrowserRouter>
);
