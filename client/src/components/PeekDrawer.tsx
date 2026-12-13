import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAnimatedClose, useMobileViewport } from './ui';
import { useModels } from '../lib/models';

const MIN_W = 360;
const readWidth = () => { try { const n = Number(localStorage.getItem('peek_width')); return Number.isFinite(n) && n >= MIN_W ? n : 820; } catch { return 820; } };

/** Side drawer that slides in from the right and shows an app page (loaded without the sidebar and header). The left edge can be dragged to resize it. */
type PeekTarget = { to: string; title: string };
type Peek = PeekTarget & { items?: PeekTarget[]; index?: number; selectedModel?: number | null };

export function PeekDrawer({ to, title, items, index, selectedModel, onClose, onNavigate }: { to: string; title?: string; items?: PeekTarget[]; index?: number; selectedModel?: number | null; onClose: () => void; onNavigate: (target: Peek) => void }) {
  const mobile = useMobileViewport();
  const { allModels, selected: currentModelId, label: modelLabel } = useModels();
  const titleModel = allModels.find((model) => model.id === (selectedModel ?? currentModelId));
  const brand = titleModel?.brand.trim();
  const modelName = titleModel ? modelLabel(titleModel).trim() : '';
  const modelPrefix = brand && modelName
    ? `${modelName.toLocaleLowerCase().startsWith(brand.toLocaleLowerCase()) ? modelName : `${brand} ${modelName}`} :: `
    : '';
  const sidebarTitle = `${modelPrefix}${title ?? 'Preview'}`;
  const [closing, close] = useAnimatedClose(onClose);
  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);
  const [frameLoading, setFrameLoading] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const tabLabelRef = useRef<string | null>(null); // the record tab (Details / Explanation / Manual page) last chosen; kept until the drawer closes
  const closeRef = useRef(close);
  closeRef.current = close;
  const widthRef = useRef(width);
  widthRef.current = width;
  const navigationRef = useRef<(direction: 'prev' | 'next') => boolean>(() => false);
  navigationRef.current = (direction) => {
    const nextIndex = (index ?? -1) + (direction === 'prev' ? -1 : 1);
    const target = items?.[nextIndex];
    if (!target) return false;
    setFrameLoading(true);
    onNavigate({ ...target, items, index: nextIndex, selectedModel });
    return true;
  };
  const handleNavigationKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || !e.shiftKey) return; // Shift + Arrow Up/Down or W/S moves to the previous/next row; the plain keys scroll the page
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    const key = e.key.toLowerCase();
    const direction = key === 'arrowup' || key === 'w' ? 'prev' : key === 'arrowdown' || key === 's' ? 'next' : null;
    if (direction && navigationRef.current(direction)) e.preventDefault();
  };
  const handleDrawerTabKey = (e: KeyboardEvent): boolean => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return false;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return false;
    const key = e.key.toLowerCase();
    const index = key === 'z' || e.code === 'KeyZ' ? 0 : key === 'x' || e.code === 'KeyX' ? 1 : key === 'c' || e.code === 'KeyC' ? 2 : -1;
    if (index < 0) return false;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return false;
    // These are the record tabs (Details / Explanation / Manual page), not the
    // model tabs above them. The keyboard event runs in the embedded document.
    const tabs = Array.from(doc.querySelectorAll<HTMLButtonElement>('.tabs[role="tablist"] > button[role="tab"]'));
    if (!tabs.length) return false;
    const destination = tabs[index];
    if (!destination) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    destination.click();
    destination.focus();
    return true;
  };
  const handleManualPageKey = (e: KeyboardEvent): boolean => {
    if (e.altKey || e.shiftKey || e.repeat) return false;
    const target = e.target as HTMLElement | null;
    if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return false;
    const doc = iframeRef.current?.contentDocument;
    const win = iframeRef.current?.contentWindow;
    if (!doc || !win) return false;
    const tabs = Array.from(doc.querySelectorAll<HTMLButtonElement>('.page .tabs[role="tablist"] > button[role="tab"]'));
    const activeTab = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
    if (activeTab?.textContent?.trim() !== 'Manual page') return false; // matched by name: the Knowledge item drawer has only two tabs
    const verticalKey = e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key.toLowerCase() === 'w' || e.key.toLowerCase() === 's';
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) return false;
    if (!e.ctrlKey && !e.metaKey && (key === 't' || key === 'b')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const manualViewport = doc.querySelector<HTMLElement>('.pv-page-image-scroll.relative') ?? doc.querySelector<HTMLElement>('.page-img-wrap');
      const distance = Math.max(120, (manualViewport?.clientHeight ?? win.innerHeight) * 0.75);
      const behavior: ScrollBehavior = win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (manualViewport) manualViewport.scrollBy({ top: key === 'b' ? distance : -distance, behavior });
      else win.scrollBy({ top: key === 'b' ? distance : -distance, behavior });
      return true;
    }
    if (key === 'g' || key === 'h') {
      // G scrolls the page image to the left, H to the right
      const manualViewport = doc.querySelector<HTMLElement>('.pv-page-image-scroll.relative') ?? doc.querySelector<HTMLElement>('.page-img-wrap');
      if (!manualViewport || manualViewport.scrollWidth <= manualViewport.clientWidth + 4) return false;
      e.preventDefault();
      e.stopImmediatePropagation();
      const behavior: ScrollBehavior = win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      manualViewport.scrollBy({ left: (key === 'h' ? 1 : -1) * Math.max(120, manualViewport.clientWidth * 0.6), behavior });
      return true;
    }
    if (verticalKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const sidebarViewport = doc.querySelector<HTMLElement>('.main');
      const distance = Math.max(120, (sidebarViewport?.clientHeight ?? win.innerHeight) * 0.75);
      const down = e.key === 'ArrowDown' || key === 's';
      const behavior: ScrollBehavior = win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (sidebarViewport) sidebarViewport.scrollBy({ top: down ? distance : -distance, behavior });
      else win.scrollBy({ top: down ? distance : -distance, behavior });
      return true;
    }
    // Inside the iframe, the viewer already handles left/right and page digits.
    // Only forward those keys when they originate in the parent document.
    if (e.currentTarget === doc) return false;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && !/^\d$/.test(e.key)) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    win.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, bubbles: true, cancelable: true }));
    return true;
  };
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Let a viewer/dialog opened above the drawer consume Escape first.
        if (document.querySelector('.fs-modal, .modal-bg, .drawer-bg')) return;
        close();
      }
      else if (!handleDrawerTabKey(e) && !handleManualPageKey(e)) handleNavigationKey(e);
    };
    document.addEventListener('keydown', keydown, true);
    return () => document.removeEventListener('keydown', keydown, true);
  }, [close, items, index]);
  const clamp = (w: number) => Math.min(Math.max(MIN_W, w), Math.max(MIN_W, window.innerWidth - 40));
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => { if (dragging) setWidth(clamp(window.innerWidth - e.clientX)); };
  const endDrag = () => { if (!dragging) return; setDragging(false); try { localStorage.setItem('peek_width', String(Math.round(widthRef.current))); } catch { /* ignore */ } };
  const src = `${to}${to.includes('?') ? '&' : '?'}embed=1`;
  useEffect(() => { setFrameLoading(true); }, [src]);
  return createPortal(
    <div className={`peek-bg ${closing ? 'closing' : ''} ${dragging ? 'dragging' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <aside className="peek" role="dialog" aria-label={sidebarTitle} style={{ width: `min(${width}px, 100vw)` }}>
        {items && <div className="peek-item-nav" aria-label="Navigate items">
          <button type="button" className="small icon-only" disabled={(index ?? 0) <= 0} aria-label="Previous item" title={mobile ? 'Previous item' : 'Previous item (W / ↑)'} onClick={() => navigationRef.current('prev')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg></button>
          <button type="button" className="small icon-only" disabled={(index ?? 0) >= items.length - 1} aria-label="Next item" title={mobile ? 'Next item' : 'Next item (S / ↓)'} onClick={() => navigationRef.current('next')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6" /></svg></button>
        </div>}
        <div className="peek-resize" role="separator" aria-orientation="vertical" aria-label="Drag to resize" title="Drag to resize" onPointerDown={startDrag} onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onDoubleClick={() => { setWidth(820); try { localStorage.removeItem('peek_width'); } catch { /* ignore */ } }} />
        <div className="peek-head">
          <b className="peek-title">{sidebarTitle}</b>
          <Link to={to} className="btn small peek-open-full" onClick={close} title="Open this page in the main window">Open full page ↗</Link>
          <button type="button" className="small" onClick={close} aria-label="Close preview">Close</button>
        </div>
        <div className="peek-content" aria-busy={frameLoading}>
          {frameLoading && <div className="peek-skeleton" role="status" aria-label="Loading item">
            <span className="sk" style={{ width: '42%', height: 24 }} />
            <span className="sk" style={{ width: '100%', height: 42 }} />
            <span className="sk" style={{ width: '100%', height: 42 }} />
            <span className="sk" style={{ width: '100%', height: 42 }} />
            <span className="sk" style={{ width: '68%', height: 42 }} />
          </div>}
          <iframe ref={iframeRef} key={src} className="peek-frame" src={src} title={sidebarTitle} onLoad={(e) => { try {
            const doc = e.currentTarget.contentDocument;
            if (doc) {
              doc.addEventListener('keydown', handleManualPageKey, true);
              doc.addEventListener('keydown', handleNavigationKey, true);
              const tabSel = '.research-level-tabs > button[role="tab"]';
              doc.addEventListener('click', (ev) => {
                const tab = (ev.target as HTMLElement | null)?.closest?.(tabSel);
                if (tab) tabLabelRef.current = tab.textContent?.trim() ?? null;
              }, true);
              const wanted = tabLabelRef.current;
              if (wanted) { // the record loads after the page shell: wait for its tabs, then open the remembered one
                let tries = 0;
                const timer = window.setInterval(() => {
                  tries += 1;
                  const tabs = Array.from(doc.querySelectorAll<HTMLButtonElement>(tabSel));
                  if (tabs.length) {
                    window.clearInterval(timer);
                    const hit = tabs.find((t) => t.textContent?.trim() === wanted);
                    if (hit && hit.getAttribute('aria-selected') !== 'true') hit.click();
                  } else if (tries > 50) window.clearInterval(timer);
                }, 100);
              }
              doc.addEventListener('keydown', (event) => {
                if (event.key !== 'Escape' || doc.querySelector('[role="dialog"], .modal-bg, .fs-modal')) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                closeRef.current();
              }, true);
            }
          } catch { /* cross-origin frames cannot receive shortcuts */ } setFrameLoading(false); }} />
        </div>
      </aside>
    </div>,
    document.body,
  );
}

const PeekCtx = createContext<{ open: (p: Peek) => void; current: Peek | null }>({ open: () => {}, current: null });

/** Wraps the app shell: owns the one side drawer that row clicks open. */
export function PeekProvider({ children }: { children: ReactNode }) {
  const [peek, setPeek] = useState<Peek | null>(null);
  const { select } = useModels();
  const navigatePeek = async (target: Peek) => {
    if (target.selectedModel !== undefined) { try { await select(target.selectedModel); } catch { /* keep drawer navigation responsive if preference saving fails */ } }
    setPeek(target);
  };
  return (
    <PeekCtx.Provider value={{ open: setPeek, current: peek }}>
      {children}
      {peek && <PeekDrawer {...peek} onNavigate={navigatePeek} onClose={() => setPeek(null)} />}
    </PeekCtx.Provider>
  );
}

/**
 * Row click → side drawer. `peekClick(event, url, title)` goes in a table row's onClick: clicks on links, buttons and other controls
 * (and a text selection) are left alone, a click anywhere else on the row opens the record in the drawer.
 */
export function useRowPeek() {
  const { open, current } = useContext(PeekCtx);
  const openPeek = (to: string, title: string, navigation?: { items?: PeekTarget[]; index?: number; selectedModel?: number | null }) => open({ to, title, ...navigation });
  const peekClick = (e: React.MouseEvent<HTMLElement>, to: string, title: string, navigation?: { items?: PeekTarget[]; index?: number; selectedModel?: number | null }) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, textarea, summary, label, [data-annotation-target], [role="button"], [role="menuitem"], [role="switch"]')) return;
    if (window.getSelection()?.toString()) return; // the user is selecting text
    openPeek(to, title, navigation);
  };
  return { peekClick, openPeek, currentPeek: current };
}
