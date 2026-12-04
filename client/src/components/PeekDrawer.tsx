import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAnimatedClose } from './ui';

const MIN_W = 360;
const readWidth = () => { try { const n = Number(localStorage.getItem('peek_width')); return Number.isFinite(n) && n >= MIN_W ? n : 820; } catch { return 820; } };

/** Side drawer that slides in from the right and shows an app page (loaded without the sidebar and header). The left edge can be dragged to resize it. */
export function PeekDrawer({ to, title, onClose }: { to: string; title?: string; onClose: () => void }) {
  const [closing, close] = useAnimatedClose(onClose);
  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (w: number) => Math.min(Math.max(MIN_W, w), Math.max(MIN_W, window.innerWidth - 40));
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => { if (dragging) setWidth(clamp(window.innerWidth - e.clientX)); };
  const endDrag = () => { if (!dragging) return; setDragging(false); try { localStorage.setItem('peek_width', String(Math.round(widthRef.current))); } catch { /* ignore */ } };
  const src = `${to}${to.includes('?') ? '&' : '?'}embed=1`;
  return createPortal(
    <div className={`peek-bg ${closing ? 'closing' : ''} ${dragging ? 'dragging' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <aside className="peek" role="dialog" aria-label={title ?? 'Preview'} style={{ width: `min(${width}px, 100vw)` }}>
        <div className="peek-resize" role="separator" aria-orientation="vertical" aria-label="Drag to resize" title="Drag to resize" onPointerDown={startDrag} onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onDoubleClick={() => { setWidth(820); try { localStorage.removeItem('peek_width'); } catch { /* ignore */ } }} />
        <div className="peek-head">
          <b className="peek-title">{title ?? 'Preview'}</b>
          <Link to={to} className="btn small" onClick={close} title="Open this page in the main window">Open full page ↗</Link>
          <button type="button" className="small" onClick={close} aria-label="Close preview">Close</button>
        </div>
        <iframe className="peek-frame" src={src} title={title ?? 'Preview'} />
      </aside>
    </div>,
    document.body,
  );
}

type Peek = { to: string; title: string };
const PeekCtx = createContext<(p: Peek) => void>(() => {});

/** Wraps the app shell: owns the one side drawer that row clicks open. */
export function PeekProvider({ children }: { children: ReactNode }) {
  const [peek, setPeek] = useState<Peek | null>(null);
  return (
    <PeekCtx.Provider value={setPeek}>
      {children}
      {peek && <PeekDrawer to={peek.to} title={peek.title} onClose={() => setPeek(null)} />}
    </PeekCtx.Provider>
  );
}

/**
 * Row click → side drawer. `peekClick(event, url, title)` goes in a table row's onClick: clicks on links, buttons and other controls
 * (and a text selection) are left alone, a click anywhere else on the row opens the record in the drawer.
 */
export function useRowPeek() {
  const open = useContext(PeekCtx);
  const peekClick = (e: React.MouseEvent<HTMLElement>, to: string, title: string) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, textarea, summary, label, [data-annotation-target], [role="button"], [role="menuitem"], [role="switch"]')) return;
    if (window.getSelection()?.toString()) return; // the user is selecting text
    open({ to, title });
  };
  return { peekClick };
}
