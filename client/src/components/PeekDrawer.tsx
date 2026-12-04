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
  const [closing, close] = useAnimatedClose(onClose);
  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);
  const [frameLoading, setFrameLoading] = useState(true);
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
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    const key = e.key.toLowerCase();
    const direction = key === 'arrowup' || key === 'w' ? 'prev' : key === 'arrowdown' || key === 's' ? 'next' : null;
    if (direction && navigationRef.current(direction)) e.preventDefault();
  };
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); else handleNavigationKey(e); };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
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
      <aside className="peek" role="dialog" aria-label={title ?? 'Preview'} style={{ width: `min(${width}px, 100vw)` }}>
        {items && <div className="peek-item-nav" aria-label="Navigate items">
          <button type="button" className="small icon-only" disabled={(index ?? 0) <= 0} aria-label="Previous item" title={mobile ? 'Previous item' : 'Previous item (W / ↑)'} onClick={() => navigationRef.current('prev')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg></button>
          <button type="button" className="small icon-only" disabled={(index ?? 0) >= items.length - 1} aria-label="Next item" title={mobile ? 'Next item' : 'Next item (S / ↓)'} onClick={() => navigationRef.current('next')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6" /></svg></button>
        </div>}
        <div className="peek-resize" role="separator" aria-orientation="vertical" aria-label="Drag to resize" title="Drag to resize" onPointerDown={startDrag} onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onDoubleClick={() => { setWidth(820); try { localStorage.removeItem('peek_width'); } catch { /* ignore */ } }} />
        <div className="peek-head">
          <b className="peek-title">{title ?? 'Preview'}</b>
          <Link to={to} className="btn small" onClick={close} title="Open this page in the main window">Open full page ↗</Link>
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
          <iframe key={src} className="peek-frame" src={src} title={title ?? 'Preview'} onLoad={(e) => { try { e.currentTarget.contentDocument?.addEventListener('keydown', handleNavigationKey, true); } catch { /* cross-origin frames cannot receive shortcuts */ } setFrameLoading(false); }} />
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
