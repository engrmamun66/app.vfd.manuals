import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAnimatedClose } from './ui';

/** Side drawer that slides in from the right and shows an app page (loaded without the sidebar and header). */
export function PeekDrawer({ to, title, onClose }: { to: string; title?: string; onClose: () => void }) {
  const [closing, close] = useAnimatedClose(onClose);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const src = `${to}${to.includes('?') ? '&' : '?'}embed=1`;
  return createPortal(
    <div className={`peek-bg ${closing ? 'closing' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <aside className="peek" role="dialog" aria-label={title ?? 'Preview'}>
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
