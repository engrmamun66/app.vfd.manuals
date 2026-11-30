import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Right-click menu for selected text: add a comment, highlight, copy. Placed at the pointer and kept inside the window. */
export function SelectionMenu({ x, y, text, color, onComment, onHighlight, onCopy, onCancel }: {
  x: number; y: number; text: string; color: string;
  onComment: () => void; onHighlight: () => void; onCopy: () => void; onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, y + height + 8 > window.innerHeight ? y - height : y),
    });
  }, [x, y]);
  const preview = text.replace(/\s+/g, ' ').trim();
  return createPortal(
    <div ref={ref} className="sel-menu" role="group" aria-label="Selected text" style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 140 }} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="sel-menu-head" aria-hidden="true">“{preview.length > 34 ? preview.slice(0, 34) + '…' : preview}”</div>
      <button onClick={onComment}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
        Add Comment
      </button>
      <button onClick={onHighlight}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></svg>
        Highlight
        <span className="sel-dot" aria-hidden="true" style={{ background: `var(--hl-${color})` }} />
      </button>
      <button onClick={onCopy}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
        Copy
      </button>
      <div className="sel-sep" aria-hidden="true" />
      <button className="sel-cancel" onClick={onCancel}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        Cancel
        <kbd aria-hidden="true">Esc</kbd>
      </button>
    </div>,
    document.body,
  );
}

/** True when the pointer (viewport coordinates) is on the current text selection. */
export function pointerOnSelection(e: MouseEvent, range: Range): boolean {
  for (const r of Array.from(range.getClientRects())) {
    if (e.clientX >= r.left - 3 && e.clientX <= r.right + 3 && e.clientY >= r.top - 3 && e.clientY <= r.bottom + 3) return true;
  }
  return false;
}

/** Phones and tablets have no right-click: there the menu keeps opening as soon as the selection is made. */
export const touchOnly = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
