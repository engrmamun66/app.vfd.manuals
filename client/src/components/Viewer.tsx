import { PdfSplitButton } from './OriginalPdfButton';
import { getOverlayRoot } from '../lib/overlayRoot';
import { useSplitAvailable } from './PageTools';
import { FullscreenIcon, SplitIcon } from './icons';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../lib/api';
import { useAuth, useUiSettings } from '../lib/auth';
import { Annotatable, AnnotationScope } from './Annotatable';
import { usePremium } from '../lib/premium';
import { ErrorBox, QuoteBadge, useAnimatedClose, useAsync, useMobileViewport } from './ui';

/** Resizable two-pane layout. Ratio/enabled state persisted per user in SQLite via settings. */
export function SplitView({ enabled, left, right, leftTitle, rightTitle }: { enabled: boolean; left: ReactNode; right: ReactNode; leftTitle: string; rightTitle: ReactNode }) {
  const { settings, updateSettings } = useAuth();
  useSplitAvailable();
  const sv = settings?.split_view ?? { enabled: false, ratio: 0.55, collapsed: null };
  const [ratio, setRatio] = useState(sv.ratio);
  const [drag, setDrag] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<'left' | 'right' | null>(sv.collapsed);
  useEffect(() => setRatio(sv.ratio), [sv.ratio]);
  if (!enabled) return <>{left}</>;
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    setDrag(true);
    const move = (ev: MouseEvent) => {
      const r = wrap.current!.getBoundingClientRect();
      setRatio(Math.min(0.85, Math.max(0.15, (ev.clientX - r.left) / r.width)));
    };
    const up = (ev: MouseEvent) => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      setDrag(false);
      const r = wrap.current!.getBoundingClientRect();
      updateSettings({ split_view: { ...sv, enabled: true, ratio: Math.min(0.85, Math.max(0.15, (ev.clientX - r.left) / r.width)) } } as any);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  };
  const keyResize = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const nr = Math.min(0.85, Math.max(0.15, ratio + (e.key === 'ArrowLeft' ? -0.03 : 0.03)));
      setRatio(nr);
      updateSettings({ split_view: { ...sv, enabled: true, ratio: nr } } as any);
    }
  };
  const col = (c: 'left' | 'right' | null) => {
    setCollapsed(c);
    updateSettings({ split_view: { ...sv, enabled: true, collapsed: c } } as any);
  };
  const lw = collapsed === 'left' ? '0%' : collapsed === 'right' ? '100%' : `${ratio * 100}%`;
  const rw = collapsed === 'right' ? '0%' : collapsed === 'left' ? '100%' : `${(1 - ratio) * 100}%`;
  return (
    <div className="split" ref={wrap}>
      {collapsed !== 'left' && (
        <section className="pane" style={{ width: `calc(${lw} - 4px)` }} aria-label={leftTitle}>
          <div className="pane-title"><span>{leftTitle}</span><button className="small ghost" onClick={() => col(collapsed === 'right' ? null : 'right')}>{collapsed === 'right' ? 'Restore' : 'Expand'}</button></div>
          <div className="pane-body">{left}</div>
        </section>
      )}
      {!collapsed && <div className={`divider ${drag ? 'drag' : ''}`} role="separator" aria-orientation="vertical" tabIndex={0} aria-label="Resize panes (arrow keys)" onMouseDown={start} onKeyDown={keyResize} />}
      {collapsed !== 'right' && (
        <section className="pane" style={{ width: `calc(${rw} - 4px)` }} aria-label="Source evidence">
          <div className="pane-title"><span>{rightTitle}</span><button className="small ghost" onClick={() => col(collapsed === 'left' ? null : 'left')}>{collapsed === 'left' ? 'Restore' : 'Expand'}</button></div>
          <div className="pane-body">{right}</div>
        </section>
      )}
    </div>
  );
}

export function SplitToggle() {
  const mobile = useMobileViewport();
  const { settings, updateSettings } = useAuth();
  const sv = settings?.split_view ?? { enabled: false, ratio: 0.55, collapsed: null };
  return (
    <button className="small" aria-pressed={sv.enabled} title={mobile ? `Split view: ${sv.enabled ? 'ON' : 'OFF'}` : `Split view: ${sv.enabled ? 'ON' : 'OFF'} (Ctrl/Cmd + .)`} onClick={() => updateSettings({ split_view: { ...sv, enabled: !sv.enabled, collapsed: null } } as any)}>
      <SplitIcon on={sv.enabled} /> Split
    </button>
  );
}


interface Run { s: string; x: number; y: number; w: number; h: number }
const normRun = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();

/** The runs of the page that make up the cited evidence quote: the best cluster of runs lying on the same part of the page. */
function quoteRuns(items: Run[], quote: string | null | undefined): Set<number> {
  const out = new Set<number>();
  const q = ` ${normRun(quote ?? '')} `;
  if (q.trim().length < 2) return out;
  const cand: { i: number; y: number; len: number }[] = [];
  items.forEach((it, i) => { const n = normRun(it.s); if (n.length >= 2 && q.includes(` ${n} `)) cand.push({ i, y: it.y, len: n.length }); });
  if (!cand.length) return out;
  cand.sort((a, b) => a.y - b.y);
  const clusters: typeof cand[] = [[cand[0]]];
  for (let k = 1; k < cand.length; k++) (cand[k].y - cand[k - 1].y < 0.07 ? clusters[clusters.length - 1] : clusters[clusters.push([]) - 1]).push(cand[k]);
  const best = clusters.reduce((a, b) => (b.reduce((n, c) => n + c.len, 0) > a.reduce((n, c) => n + c.len, 0) ? b : a));
  best.forEach((c) => out.add(c.i));
  return out;
}

/**
 * A text layer over the page image: the original design stays, and the text can be selected and copied.
 * The runs of the cited evidence quote are marked on the image. Positions come from the PDF itself.
 */
function TextOverlay({ revisionId, page, quote }: { revisionId: number; page: number; quote?: string | null }) {
  const { data } = useAsync<{ items: Run[] }>(() => get(`/revisions/${revisionId}/pages/${page}/words`), [revisionId, page]);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const items = data?.items ?? [];
  const marked = useMemo(() => quoteRuns(items, quote), [data, quote]); // eslint-disable-line react-hooks/exhaustive-deps
  // stretch / shrink every run so its width equals the width it has on the page
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !size.w) return;
    const spans = Array.from(el.children) as HTMLElement[];
    spans.forEach((sp) => { sp.style.transform = 'none'; });
    spans.forEach((sp, i) => {
      const nat = sp.getBoundingClientRect().width;
      const want = items[i].w * size.w;
      if (nat > 0) sp.style.transform = `scaleX(${want / nat})`;
    });
  }, [data, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className="ptl" data-ann-key={`${revisionId}:${page}`}>
      {items.map((it, i) => (
        <span key={i} className={marked.has(i) ? 'hl' : undefined} style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, fontSize: it.h * size.h }}>{it.s}</span>
      ))}
    </div>
  );
}

function PageViewerSkeleton({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className={`pv-skeleton${embedded ? ' pv-embed-manual' : ''}`} role="status" aria-label="Loading manual page">
      <div className="pv-skeleton-heading"><span className="sk" /><span className="sk" /></div>
      <div className="pv-skeleton-controls"><span className="sk" /><span className="sk" /><span className="sk" /></div>
      <div className="page-img-wrap pv-page-loading"><div className="pv-image-skeleton"><span className="sk" /></div></div>
    </div>
  );
}

function ManualPageThumbnail({ revisionId, page, selected, selectedRef, loadImage, visible, onSelect }: { revisionId: number; page: number; selected: boolean; selectedRef?: (element: HTMLButtonElement | null) => void; loadImage: boolean; visible: boolean; onSelect: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <button ref={selectedRef} data-manual-page={page} type="button" aria-pressed={selected} className={`pv-page-gallery-item${selected ? ' selected' : ''}`} onClick={onSelect} title={`Go to PDF page ${page}`}>
      <span className="pv-page-thumbnail">
        {loadImage && <img src={`/api/revisions/${revisionId}/pages/${page}/image?scale=0.5`} alt="" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} style={{ opacity: loaded ? 1 : 0 }} />}
        {visible && !loaded && <span className="pv-page-thumb-skeleton sk" aria-hidden="true" />}
      </span>
      <span>{page}</span>
    </button>
  );
}

const pageViewerKeyStack: symbol[] = [];

/** Original manufacturer page: image (zoom/pan) and extracted text (annotatable). Never replaces the image with OCR. */
export function PageViewer({ revisionId, page, onPage, quoteMatch, highlightQuote, compact, overlay, inModal, headSlot, resetShortcut, resetPage, closeFull, hideQuote }: { hideQuote?: boolean; revisionId: number; page: number; onPage?: (p: number) => void; quoteMatch?: string | null; highlightQuote?: string | null; compact?: boolean; overlay?: boolean; inModal?: boolean; headSlot?: HTMLElement | null; resetShortcut?: boolean; resetPage?: () => void; closeFull?: () => void }) {
  const mobile = useMobileViewport();
  const [full, setFull] = useState(false);
  const { textMappingLocked, highlightLocked } = usePremium(); // Super Admin sets these in Premium Settings
  const mapOn = !textMappingLocked;
  const hlOn = !highlightLocked;
  const loc = useLocation();
  const navigate = useNavigate();
  // on a manual page address (/library/revision/…) the tab lives in the URL (?tab=text): search results, annotations and bookmarks
  // reopen the page on "Searchable text" when that is where the match / note is
  const onPageRoute = loc.pathname.startsWith('/library/revision/');
  const canOpenFull = !inModal && !onPageRoute;
  // the text tab is a working view for the Super Admin (functional analysis); users see the page image only
  const { user: viewerUser, settings: viewerSettings, updateSettings } = useAuth();
  const isSuper = viewerUser?.role === 'super_admin';
  const savedRelativeTray = viewerSettings?.ui_settings?.relative_manual_page_tray !== false;
  const { showSearchableText } = useUiSettings();
  const canText = isSuper && showSearchableText; // the Super Admin switches it on in Settings → UI settings (off by default)
  const inDrawer = document.documentElement.classList.contains('embed'); // search side drawer: always the page image with its selectable text layer
  const overlayRoot = getOverlayRoot();
  const [controlsHost, setControlsHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!inDrawer || inModal) { setControlsHost(null); return; }
    const host = document.querySelector<HTMLElement>('.research-controls-slot');
    setControlsHost(host);
    return () => setControlsHost(null);
  }, [inDrawer, inModal]);
  const urlTab: 'image' | 'text' = !inDrawer && canText && onPageRoute && new URLSearchParams(loc.search).get('tab') === 'text' ? 'text' : 'image';
  const [tab, setTabState] = useState<'image' | 'text'>(urlTab);
  useEffect(() => { setTabState(urlTab); }, [urlTab, page]);
  const setTab = (t: 'image' | 'text') => {
    setTabState(t);
    if (onPageRoute) navigate({ pathname: loc.pathname, search: t === 'text' ? '?tab=text' : '' }, { replace: true });
  };
  // the zoom the user chose is kept for every manual page (Ctrl+0 resets it)
  const [zoom, setZoom] = useState(() => { try { const z = Number(localStorage.getItem('pv_zoom')); return z >= 0.5 && z <= 3 ? z : 1; } catch { return 1; } });
  useEffect(() => { try { localStorage.setItem('pv_zoom', String(zoom)); } catch { /* ignore */ } }, [zoom]);
  // in relative mode a collapsed tray stays collapsed the next time a page opens (the mode itself stays on)
  const trayCollapsed = () => { try { return localStorage.getItem('pv_tray_collapsed') === '1'; } catch { return false; } };
  const [pagePickerOpen, setPagePickerOpen] = useState(savedRelativeTray && !trayCollapsed());
  const [pagePickerClosing, setPagePickerClosing] = useState(false);
  const [relativeTray, setRelativeTray] = useState(savedRelativeTray);
  const [relativeTrayWidth, setRelativeTrayWidth] = useState(() => Math.min(300, Math.max(120, window.innerWidth * .55)));
  const [relativeTrayLeaving, setRelativeTrayLeaving] = useState(false);
  const relativeTrayActive = relativeTray && (pagePickerOpen || pagePickerClosing);
  const trayResizeDrag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const pagePickerCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pagePickerState = useRef({ open: false, closing: false });
  pagePickerState.current = { open: pagePickerOpen, closing: pagePickerClosing };
  useEffect(() => {
    setRelativeTray(savedRelativeTray);
    if (savedRelativeTray && !trayCollapsed()) setPagePickerOpen(true);
  }, [savedRelativeTray]);
  const selectedPageButton = useRef<HTMLButtonElement>(null);
  const galleryControlRef = useRef<HTMLDivElement>(null);
  const galleryRef = useRef<HTMLDivElement>(null);
  const galleryDebounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [visibleGalleryPages, setVisibleGalleryPages] = useState<Set<number>>(() => new Set());
  const [requestedGalleryPages, setRequestedGalleryPages] = useState<Set<number>>(() => new Set());
  const relativeTrayRef = useRef(relativeTray);
  relativeTrayRef.current = relativeTray;
  const rememberCollapsed = (collapsed: boolean) => { if (!relativeTrayRef.current) return; try { localStorage.setItem('pv_tray_collapsed', collapsed ? '1' : '0'); } catch { /* ignore */ } };
  const openPagePicker = () => {
    rememberCollapsed(false);
    if (pagePickerCloseTimer.current) clearTimeout(pagePickerCloseTimer.current);
    pagePickerCloseTimer.current = undefined;
    pagePickerState.current = { open: true, closing: false };
    setPagePickerClosing(false);
    setPagePickerOpen(true);
  };
  const closePagePicker = () => {
    if (!pagePickerState.current.open || pagePickerState.current.closing) return;
    rememberCollapsed(true);
    pagePickerState.current.closing = true;
    setPagePickerClosing(true);
    pagePickerCloseTimer.current = setTimeout(() => {
      pagePickerState.current = { open: false, closing: false };
      setPagePickerOpen(false);
      setPagePickerClosing(false);
      pagePickerCloseTimer.current = undefined;
    }, 300);
  };
  const [relativeTrayAnimate, setRelativeTrayAnimate] = useState(false);
  const updateRelativeTray = async (enabled: boolean) => {
    setRelativeTrayAnimate(true);
    if (!enabled && relativeTrayActive) {
      // animate the column back to the floating tray before switching the mode off
      setRelativeTrayLeaving(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      setRelativeTrayLeaving(false);
    }
    setRelativeTray(enabled);
    try {
      await updateSettings({ ui_settings: { ...(viewerSettings?.ui_settings ?? {}), relative_manual_page_tray: enabled } });
    } catch {
      setRelativeTray(savedRelativeTray);
    }
  };
  const startRelativeTrayResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    trayResizeDrag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: relativeTrayWidth };
  };
  const moveRelativeTrayResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = trayResizeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const maxWidth = Math.min(600, window.innerWidth * .55);
    const minWidth = Math.min(180, maxWidth);
    setRelativeTrayWidth(Math.max(minWidth, Math.min(maxWidth, drag.startWidth + event.clientX - drag.startX)));
  };
  const stopRelativeTrayResize = () => { trayResizeDrag.current = null; };
  useEffect(() => () => { if (pagePickerCloseTimer.current) clearTimeout(pagePickerCloseTimer.current); }, []);
  const getVisibleGalleryPages = () => {
    const root = galleryRef.current;
    if (!root) return new Set<number>();
    const bounds = root.getBoundingClientRect();
    const pages = new Set<number>();
    root.querySelectorAll<HTMLElement>('[data-manual-page]').forEach((card) => {
      const rect = card.getBoundingClientRect();
      if (rect.bottom > bounds.top && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right) {
        pages.add(Number(card.dataset.manualPage));
      }
    });
    return pages;
  };
  const scheduleVisibleGalleryPages = () => {
    if (galleryDebounce.current) clearTimeout(galleryDebounce.current);
    setVisibleGalleryPages((current) => current.size ? new Set() : current);
    galleryDebounce.current = setTimeout(() => {
      const visiblePages = getVisibleGalleryPages();
      setVisibleGalleryPages(visiblePages);
      setRequestedGalleryPages((current) => new Set([...current, ...visiblePages]));
      galleryDebounce.current = undefined;
    }, 100);
  };
  const { data, error, loading } = useAsync(() => get(`/revisions/${revisionId}/pages/${page}`), [revisionId, page]);
  const [imgErr, setImgErr] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState(''); // the image URL that has finished loading
  useEffect(() => setImgErr(false), [revisionId, page]);
  const pageCount: number | undefined = data?.revision?.page_count;
  const toggleRelativeRef = useRef<() => void>(() => {});
  toggleRelativeRef.current = () => {
    if (relativeTrayLeaving) return;
    if (!pagePickerOpen || pagePickerClosing) { openPagePicker(); if (!relativeTray) void updateRelativeTray(true); return; }
    void updateRelativeTray(!relativeTray);
  };
  const pageKeys = useRef(Symbol('page-viewer'));
  const pageKeysActive = useRef({ page, pageCount, onPage, resetPage, closeFull });
  pageKeysActive.current = { page, pageCount, onPage, resetPage, closeFull };
  useEffect(() => {
    if (!onPage && !canOpenFull) return;
    const keyId = pageKeys.current;
    const keyWindow = inDrawer ? overlayRoot.ownerDocument.defaultView ?? window : window;
    const keyWindows = keyWindow === window ? [window] : [window, keyWindow];
    pageViewerKeyStack.push(keyId);
    let digits = '';
    let digitTimer: ReturnType<typeof setTimeout> | undefined;
    const clearDigits = () => { if (digitTimer) clearTimeout(digitTimer); digitTimer = undefined; digits = ''; };
    const onKey = (e: KeyboardEvent) => {
      if (pageViewerKeyStack[pageViewerKeyStack.length - 1] !== keyId) return;
      const key = e.key.toLowerCase();
      const zoomIn = e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd';
      const zoomOut = e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract';
      const openPageTray = e.key === '.' || e.key === '>';
      const closePageTray = e.key === ',' || e.key === '<';
      const shiftShortcut = ['w', 'a', 's', 'd', 'f'].includes(key) || zoomIn || zoomOut || openPageTray || closePageTray;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === '0') {
        clearDigits();
        e.preventDefault();
        e.stopImmediatePropagation();
        setZoom(1);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !shiftShortcut) || e.defaultPrevented) return;
      if (!inModal && keyWindow.document.querySelector('.fs-modal.pv-full')) return; // the full-screen copy handles the keys
      if (zoomIn || zoomOut) {
        clearDigits();
        e.preventDefault();
        e.stopImmediatePropagation();
        setZoom((currentZoom) => Math.min(3, Math.max(0.5, currentZoom + (zoomIn ? 0.25 : -0.25))));
        return;
      }
      const current = pageKeysActive.current;
      if (canOpenFull && key === 'f') {
        clearDigits();
        e.preventDefault();
        setFull(true);
        return;
      }
      if (inModal && current.closeFull && key === 'f') {
        clearDigits();
        e.preventDefault();
        current.closeFull();
        return;
      }
      if (key === 'r' && !e.shiftKey && current.onPage && current.pageCount && current.pageCount > 1) {
        clearDigits();
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleRelativeRef.current();
        return;
      }
      if (openPageTray && current.onPage && current.pageCount && current.pageCount > 1) {
        clearDigits();
        e.preventDefault();
        e.stopImmediatePropagation();
        openPagePicker();
        return;
      }
      if (closePageTray) {
        clearDigits();
        e.preventDefault();
        e.stopImmediatePropagation();
        closePagePicker();
        return;
      }
      if (inModal && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || ['w', 's', 't', 'b'].includes(key))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const manualViewport = keyWindow.document.querySelector<HTMLElement>('.fs-modal.pv-full .page-img-wrap');
        const distance = Math.max(120, (manualViewport?.clientHeight ?? keyWindow.innerHeight) * 0.75);
        const down = e.key === 'ArrowDown' || key === 's' || key === 'b';
        const behavior: ScrollBehavior = keyWindow.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (manualViewport) manualViewport.scrollBy({ top: down ? distance : -distance, behavior });
        return;
      }
      if (!inModal && (e.key === 'PageUp' || e.key === 'PageDown' || (!inDrawer && (key === 't' || key === 'b')))) {
        // manual page: Page Up / Page Down, T (toward the top) and B (toward the bottom) scroll the page; the side drawer handles T/B itself
        const doc = keyWindow.document;
        // relative mode: the page image sits in its own scroll column; otherwise the image box or the page scrolls
        const scrollable = (el: HTMLElement | null) => (el && el.scrollHeight > el.clientHeight + 4 ? el : null);
        const box = scrollable(doc.querySelector<HTMLElement>('.pv-page-image-scroll.relative')) ?? scrollable(doc.querySelector<HTMLElement>('.page-img-wrap')) ?? doc.querySelector<HTMLElement>('.main');
        if (box) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const down = e.key === 'PageDown' || key === 'b';
          const behavior: ScrollBehavior = keyWindow.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
          box.scrollBy({ top: (down ? 1 : -1) * Math.max(120, box.clientHeight * 0.85), behavior });
          return;
        }
      }
      if (!inDrawer && !e.shiftKey && (key === 'g' || key === 'h')) { // the side drawer handles G/H itself
        // G scrolls the page image to the left, H to the right (when it overflows horizontally)
        const doc = keyWindow.document;
        const wide = (el: HTMLElement | null) => (el && el.scrollWidth > el.clientWidth + 4 ? el : null);
        const box = inModal
          ? wide(doc.querySelector<HTMLElement>('.fs-modal.pv-full .page-img-wrap'))
          : wide(doc.querySelector<HTMLElement>('.pv-page-image-scroll.relative')) ?? wide(doc.querySelector<HTMLElement>('.page-img-wrap')) ?? wide(doc.querySelector<HTMLElement>('.main'));
        if (box) {
          clearDigits();
          e.preventDefault();
          e.stopImmediatePropagation();
          const behavior: ScrollBehavior = keyWindow.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
          box.scrollBy({ left: (key === 'h' ? 1 : -1) * Math.max(120, box.clientWidth * 0.6), behavior });
          return;
        }
      }
      if (!current.onPage) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        digits = (digits + e.key).slice(0, 5);
        if (digitTimer) clearTimeout(digitTimer);
        digitTimer = setTimeout(() => {
          const state = pageKeysActive.current;
          const requested = Number(digits);
          clearDigits();
          if (!state.pageCount || !state.onPage) return;
          if (requested === 0) {
            if (state.resetPage) state.resetPage();
            else if (state.page !== 1) state.onPage(1);
            return;
          }
          if (requested <= state.pageCount && requested !== state.page) {
            state.onPage(requested);
          }
        }, 700);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || key === 'a' || key === 'd') {
        if (document.documentElement.classList.contains('embed') && document.querySelector('.mt-wrap') && (key === 'a' || key === 'd')) return;
        clearDigits();
        const delta = e.key === 'ArrowLeft' || key === 'a' ? -1 : 1;
        const targetPage = current.page + delta;
        if (current.pageCount && targetPage >= 1 && targetPage <= current.pageCount) {
          e.preventDefault();
          current.onPage?.(targetPage);
        }
      } else if (e.key === 'Escape' && digits) clearDigits();
    };
    keyWindows.forEach((targetWindow) => targetWindow.addEventListener('keydown', onKey, true));
    return () => {
      keyWindows.forEach((targetWindow) => targetWindow.removeEventListener('keydown', onKey, true));
      clearDigits();
      const index = pageViewerKeyStack.indexOf(keyId);
      if (index >= 0) pageViewerKeyStack.splice(index, 1);
    };
  }, [Boolean(onPage), canOpenFull, inModal, inDrawer, overlayRoot]);
  const pageDataReady = !!data && Number(data.revision.id) === Number(revisionId) && Number(data.page.page_index) === Number(page);
  useEffect(() => {
    if (!pagePickerOpen) {
      if (galleryDebounce.current) clearTimeout(galleryDebounce.current);
      galleryDebounce.current = undefined;
      setVisibleGalleryPages(new Set());
      setRequestedGalleryPages(new Set());
      return;
    }
    if (pagePickerClosing) return;
    if (!pageDataReady) return;
    const frame = requestAnimationFrame(() => {
      const gallery = galleryRef.current;
      const selected = selectedPageButton.current;
      if (gallery && selected) {
        const galleryBounds = gallery.getBoundingClientRect();
        const selectedBounds = selected.getBoundingClientRect();
        if (selectedBounds.top < galleryBounds.top) gallery.scrollTop -= galleryBounds.top - selectedBounds.top;
        else if (selectedBounds.bottom > galleryBounds.bottom) gallery.scrollTop += selectedBounds.bottom - galleryBounds.bottom;
        selected.focus({ preventScroll: true });
      }
      scheduleVisibleGalleryPages();
    });
    return () => {
      cancelAnimationFrame(frame);
      if (galleryDebounce.current) clearTimeout(galleryDebounce.current);
      galleryDebounce.current = undefined;
    };
  }, [pagePickerOpen, pagePickerClosing, page, pageDataReady]);
  useEffect(() => {
    if (!pagePickerOpen || relativeTray) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !galleryControlRef.current?.contains(event.target)) closePagePicker();
    };
    document.addEventListener('pointerdown', closeOnOutsidePress, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress, true);
  }, [pagePickerOpen, pagePickerClosing, relativeTray]);
  if (error) return <ErrorBox e={error} />;
  if (!data) return <PageViewerSkeleton embedded={inDrawer && tab === 'image'} />;
  const rev = data.revision;
  const p = data.page;
  const pageMatches = Number(data.revision.id) === Number(revisionId) && Number(p.page_index) === Number(page);
  const pageLoading = loading || !pageMatches;
  const scale = zoom <= 1 ? 1.5 : zoom <= 2 ? 2.5 : 3;
  const imgSrc = `/api/revisions/${revisionId}/pages/${page}/image?scale=${scale}`;
  const imgLoaded = loadedSrc === imgSrc;
  const headerEl = (<>
  {!compact && !hideQuote && <div className="row between" style={{ marginBottom: 8 }}>
    <div>
      <b>{rev.title}</b>
      {!inModal && <div className="pv-page-meta">
        <span>{rev.revision_label || 'Revision unlabelled'}</span>
        <span>PDF page {page} of {rev.page_count}</span>
      </div>}
    </div>
  </div>}
  </>);
  const quoteEl = (<>
  {highlightQuote && !compact && !hideQuote && (
    <details className="evidence-quote" title="Text recorded as evidence for this value"><summary className="faint" style={{ cursor: 'pointer' }}>Evidence quote</summary><div className="pv-quote-pop">{highlightQuote}</div></details>
  )}
  </>);
  const controlsEl = (
  <div className="row pv-controls" style={{ marginBottom: controlsHost ? 0 : 8 }}>
    <span className="small-text" style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }} title="Current page / total pages">{page}/{rev.page_count}</span>
    <button type="button" className="small pv-page-nav" disabled={!onPage || page <= 1} title={mobile ? 'Previous PDF page' : inDrawer ? 'Previous PDF page (Left Arrow)' : 'Previous PDF page (Left Arrow or A)'} aria-keyshortcuts={inDrawer ? 'ArrowLeft' : 'ArrowLeft A'} onClick={() => onPage?.(page - 1)} aria-label="Previous page">← <span className="pv-lbl">Prev page</span></button>
    <button type="button" className="small pv-page-nav" disabled={!onPage || page >= rev.page_count} title={mobile ? 'Next PDF page' : inDrawer ? 'Next PDF page (Right Arrow)' : 'Next PDF page (Right Arrow or D)'} aria-keyshortcuts={inDrawer ? 'ArrowRight' : 'ArrowRight D'} onClick={() => onPage?.(page + 1)} aria-label="Next page"><span className="pv-lbl">Next page</span> →</button>
    {resetShortcut && <span className="small-text muted pv-reset-hint">Press 0 to reset</span>}
    <span className="viewer-actions">
      {!inModal && quoteMatch !== undefined && quoteMatch !== 'normalized' && <QuoteBadge s={quoteMatch} />}
      <PdfSplitButton revisionId={revisionId} label={rev.title ?? 'manual'} page={page} />
      {canOpenFull && <button type="button" className="small" onClick={() => setFull(true)} aria-label="Full screen" aria-keyshortcuts="F" title={mobile ? 'Show this manual page in full screen' : 'Show this manual page in full screen (F)'}><FullscreenIcon /> <span className="pv-lbl">Full Screen</span></button>}
    </span>
  </div>
  );
  const inHead = !!(inModal && headSlot);
  const controlsInTabs = inDrawer && !inModal && !!controlsHost;
  return (
    <div className={inModal ? 'pv-content-full' : inDrawer && tab === 'image' ? 'pv-embed-manual' : undefined}>
      {inHead ? createPortal(<div className="pv-head-bar">{headerEl}{controlsEl}</div>, headSlot!) : <>{headerEl}{quoteEl}{!controlsInTabs && controlsEl}</>}
      {controlsInTabs && createPortal(controlsEl, controlsHost!)}
      {pageLoading && tab !== 'image' ? (
        <div className="page-img-wrap pv-page-loading" aria-busy="true" role="status" aria-label={`Loading page ${page}`}>
          <div className="pv-image-skeleton"><span className="sk" /></div>
        </div>
      ) : tab === 'image' ? (
        imgErr ? (
          <div className="err">The page image could not be rendered. The original file may be missing — check the Documentation Library.</div>
        ) : (
          <div className={`page-img-wrap pv-page-gallery${relativeTrayActive ? ' relative' : ''}`} aria-busy={!imgLoaded} style={!imgLoaded ? { minHeight: 'calc(100vh - 220px)', position: 'relative' } : undefined}>
          {onPage && pageCount && pageCount > 1 && <div ref={galleryControlRef} style={relativeTrayActive ? { width: relativeTrayWidth } : undefined} className={`pv-page-gallery-control${relativeTrayActive ? ' relative' : ''}${relativeTray && !pagePickerOpen && !pagePickerClosing ? ' collapsed-jump' : ''}${relativeTrayLeaving ? ' leaving' : ''}${relativeTrayAnimate ? ' animate' : ''}`}>
            <div className="pv-page-gallery-tools">
              <button type="button" className="pv-page-gallery-toggle" onClick={() => pagePickerOpen && !pagePickerClosing ? closePagePicker() : openPagePicker()} aria-label={pagePickerOpen ? 'Hide manual pages' : 'Show all manual pages'} aria-expanded={pagePickerOpen && !pagePickerClosing} title="Browse pages (., > to open; , or < to close)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
              </button>
              {(pagePickerOpen || pagePickerClosing) && <>
                <label className={`pv-page-gallery-relative${pagePickerClosing ? ' closing' : ' opening'}`} title="Press (R) key">
                  <input type="checkbox" checked={relativeTray && !relativeTrayLeaving}onChange={(event) => { void updateRelativeTray(event.target.checked); }} />
                  <span>Relative mode</span>
                </label>
                <span className={`pv-page-gallery-zoom${pagePickerClosing ? ' closing' : ' opening'}`} role="group" aria-label="Zoom">
                  <button type="button" className="small" onClick={() => setZoom(1)} aria-label="Fit to screen" title="Fit to screen (Ctrl+0)">Fit</button>
                  <button type="button" className="small" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} disabled={zoom <= 0.5} aria-label="Zoom out" title="Zoom out (-)">-</button>
                  <button type="button" className="small" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} disabled={zoom >= 3} aria-label="Zoom in" title="Zoom in (+)">+</button>
                </span>
              </>}
            </div>
            {relativeTray && !pagePickerOpen && !pagePickerClosing && <div className="pv-page-jump collapsed">
              <button type="button" className="pv-page-jump-btn" disabled={page <= 1} aria-label="Previous page" title="Previous PDF page" onClick={() => onPage(page - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>
              <button type="button" className="pv-page-jump-btn" disabled={page >= rev.page_count} aria-label="Next page" title="Next PDF page" onClick={() => onPage(page + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></button>
            </div>}
              {pagePickerOpen && <div ref={galleryRef} className={`pv-page-gallery-list${pagePickerClosing ? ' closing' : ''}`} role="group" aria-label="Manual pages" onScroll={scheduleVisibleGalleryPages}>
                {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
                  <ManualPageThumbnail key={pageNumber} revisionId={revisionId} page={pageNumber} selected={pageNumber === page} selectedRef={pageNumber === page ? (element) => { selectedPageButton.current = element; } : undefined} visible={visibleGalleryPages.has(pageNumber)} loadImage={requestedGalleryPages.has(pageNumber)} onSelect={() => onPage?.(pageNumber)} />
                ))}
              </div>}
              {relativeTrayActive && <div className="pv-page-gallery-resize" role="separator" aria-orientation="vertical" aria-label="Resize page tray" tabIndex={0} onPointerDown={startRelativeTrayResize} onPointerMove={moveRelativeTrayResize} onPointerUp={stopRelativeTrayResize} onPointerCancel={stopRelativeTrayResize} onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const delta = event.key === 'ArrowRight' ? 20 : -20; setRelativeTrayWidth((width) => Math.max(120, Math.min(Math.min(600, window.innerWidth * .55), width + delta))); } }} />}
            </div>}
            <div className={`pv-page-image-scroll${relativeTrayActive ? ' relative' : ''}`}>
              {!imgLoaded && <div className="pv-image-skeleton" role="status" aria-label={`Loading page image ${page}`}><span className="sk" /></div>}
              <div className="pv-page-image" style={{ position: 'relative', flex: 'none', width: `${zoom * 100}%`, minWidth: '50%' }}>
                <img key={imgSrc} src={imgSrc} alt={`Manufacturer manual page ${page}`} style={{ display: 'block', width: '100%', opacity: imgLoaded ? 1 : 0, transition: 'opacity .2s ease' }} onLoad={() => setLoadedSrc(imgSrc)} onError={() => setImgErr(true)} ref={(el) => { if (el?.complete && el.naturalWidth > 0 && loadedSrc !== imgSrc) setLoadedSrc(imgSrc); }} />
                {overlay && mapOn && imgLoaded && <TextOverlay key={`${revisionId}:${page}:${relativeTrayActive ? 'r' : 'f'}`} revisionId={revisionId} page={page} quote={hlOn ? highlightQuote : null} />}
              </div>
            </div>
            {relativeTrayActive && onPage && <div className="pv-page-jump" style={{ left: pagePickerOpen ? relativeTrayWidth + 16 : 44 }}>
              <button type="button" className="pv-page-jump-btn" disabled={page <= 1} aria-label="Previous page" title="Previous PDF page" onClick={() => onPage(page - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>
              <button type="button" className="pv-page-jump-btn" disabled={page >= rev.page_count} aria-label="Next page" title="Next PDF page" onClick={() => onPage(page + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></button>
            </div>}
          </div>
        )
      ) : p.text ? (
        <AnnotationScope researchUrl={`/library/revision/${revisionId}/page/${page}?tab=text`} context={{ entityType: 'document_page', entityId: p.id, documentId: rev.document_id, revisionId, pageId: p.id }}>
          <div className="small-text muted" style={{ marginBottom: 6 }}>This is the text found in the PDF, used for search, highlights and notes. Its layout differs from the page: for tables and exact design see the <b>Page image</b> tab.</div>
          {p.text_source === 'ocr' && <div className="ok-box small-text">OCR text — may contain recognition errors. Verify against the page image.</div>}
          <Annotatable as="pre" contentKey={`docpage:${revisionId}:${page}`} text={p.text} className="mono" />
        </AnnotationScope>
      ) : (
        <div className="empty">No extractable text for this page. Use the page image; selection-based annotation is unavailable without a text layer.</div>
      )}
      {!inModal && !inDrawer && data.references?.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary>{data.references.length} record(s) cite this page</summary>
          {data.references.map((r: any) => (
            <div key={r.id} className="small-text" style={{ margin: '4px 0' }}>
              <Link to={`/${r.entity_type === 'parameter' ? 'parameter' : 'register'}/${r.entity_id}`}>{r.entity_type} #{r.entity_id}</Link> · {r.role} {r.section ? `· ${r.section}` : ''}
            </div>
          ))}
        </details>
      )}
      {full && <FullPage revisionId={revisionId} page={page} quoteMatch={quoteMatch} highlightQuote={highlightQuote} overlay={overlay} onClose={() => setFull(false)} />}
    </div>
  );
}

/** Full-screen copy of the "Manual page" tab (page image, zoom, paging). */
export function FullPage({ revisionId, page, quoteMatch, highlightQuote, overlay, onClose: onClosed, onPageChange }: { revisionId: number; page: number; quoteMatch?: string | null; highlightQuote?: string | null; overlay?: boolean; onClose: () => void; onPageChange?: (p: number) => void }) {
  const mobile = useMobileViewport();
  const [p, setP] = useState(page);
  const [closing, onClose] = useAnimatedClose(onClosed);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const overlayRoot = getOverlayRoot();
  const first = useRef(page);
  useEffect(() => { onPageChange?.(p); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && onClose();
    overlayRoot.ownerDocument.addEventListener('keydown', esc);
    return () => overlayRoot.ownerDocument.removeEventListener('keydown', esc);
  }, [onClose, overlayRoot]);
  return createPortal(
    <div className={`fs-modal pv-full ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" aria-label="Manual page">
      <div className="fs-head pv-fs-head"><div className="pv-head-slot" ref={setSlot} /><button type="button" className="pv-close" onClick={onClose} aria-label="Close full screen" aria-keyshortcuts="F Escape" title={mobile ? 'Close full screen' : 'Close full screen (F)'} autoFocus><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>
      <div style={{ flex: 1, overflow: 'auto', padding: '8px 16px' }}>
        <PageViewer revisionId={revisionId} page={p} onPage={setP} resetPage={() => setP(first.current)} closeFull={onClose} quoteMatch={p === first.current ? quoteMatch : undefined} highlightQuote={p === first.current ? highlightQuote : undefined} overlay={overlay} inModal headSlot={slot} />
      </div>
    </div>,
    overlayRoot,
  );
}

/**
 * "Manual" button for a table row: opens the cited manual page in a full-screen modal (Esc closes).
 * The open modal lives in the address (?mp=<rowId>:<page>), so a saved comment / bookmark on this page re-opens the same modal.
 */
export function ManualButton({ manual, rowId }: { manual?: { revision_id: number; page: number; quote?: string | null } | null; rowId: string }) {
  const [sp, setSp] = useSearchParams();
  const cur = sp.get('mp') ?? '';
  const open = cur.startsWith(`${rowId}:`);
  const shown = open ? Number(cur.slice(rowId.length + 1)) || manual?.page || 1 : 0;
  if (!manual?.revision_id || !manual.page) return <span className="faint">—</span>;
  const setMp = (v: string | null, replace: boolean) => { const n = new URLSearchParams(sp); if (v) n.set('mp', v); else n.delete('mp'); setSp(n, { replace }); };
  return (
    <>
      <button type="button" className="small" onClick={(e) => { e.stopPropagation(); setMp(`${rowId}:${manual.page}`, false); }} title="Show the manual page for this row">Manual</button>
      {open && <FullPage revisionId={manual.revision_id} page={shown} highlightQuote={manual.quote} overlay onClose={() => setMp(null, true)} onPageChange={(p) => { if (p !== shown) setMp(`${rowId}:${p}`, true); }} />}
    </>
  );
}
