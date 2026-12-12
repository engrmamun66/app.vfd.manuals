import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OriginalPdfButton } from './OriginalPdfButton';

/** 20 default tab icons. */
export const TAB_ICONS = ['⭐', '🔥', '✅', '🩸', '⚙️', '🔧', '⚡', '🔌', '🔋', '💡', '🌀', '❄️', '💧', '🏭', '🚀', '📊', '⚠️', '🛑', '🎯', '🔒'];

export interface PopPos { top: number; left: number }
/** Popup position next to an element, kept inside the window. */
export const popPos = (el: HTMLElement): PopPos => {
  const r = el.getBoundingClientRect();
  return { top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 150)), left: Math.max(8, Math.min(r.left, window.innerWidth - 356)) };
};

/** Grid of the 20 default icons with "Remove icon". Closes on Escape, outside click and scroll. */
export function IconPopup({ pos, value, onPick, onClose, anchor, pdfModelId }: { pos: PopPos; value: string; onPick: (v: string) => void; onClose: () => void; anchor?: HTMLElement | null; pdfModelId?: number }) {
  useEffect(() => {
    const close = (e: Event) => { const t = e.target as HTMLElement; if (!t.closest?.('.icon-pop') && !anchor?.contains(t)) onClose(); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc); window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', close, true); };
  }, [anchor, onClose]);
  return createPortal(
    <div className="icon-pop" role="dialog" aria-label="Choose an icon" style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 1000, width: 340, boxSizing: 'border-box', padding: 8, background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--border, #888)', borderRadius: 8, boxShadow: '0 6px 24px rgba(0,0,0,.25)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, minmax(0, 1fr))', gap: 2 }}>
        {TAB_ICONS.map((ic) => (
          <button key={ic} type="button" className="ghost" aria-label={`Use icon ${ic}`} aria-pressed={ic === value} onClick={() => { onPick(ic); onClose(); }} style={{ boxSizing: 'border-box', width: '100%', minWidth: 0, padding: 2, fontSize: 18, lineHeight: 1.4, outline: ic === value ? '2px solid currentColor' : undefined }}>{ic}</button>
        ))}
      </div>
      <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: pdfModelId != null ? 'space-between' : 'flex-end', gap: 8 }}>{pdfModelId != null && <OriginalPdfButton modelId={pdfModelId} />}<button type="button" className="small" onClick={() => { onPick(''); onClose(); }} disabled={!value}>Remove icon</button></div>
    </div>,
    document.body,
  );
}

/** Button that opens the icon popup; ✕ clears the choice. */
export function IconPicker({ value, label, onPick }: { value: string; label: string; onPick: (v: string) => void }) {
  const [pos, setPos] = useState<PopPos | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} type="button" className="small" aria-label={`Icon for ${label}`} aria-haspopup="dialog" aria-expanded={!!pos} title="Choose an icon" onClick={() => (pos ? setPos(null) : setPos(popPos(btn.current!)))} style={{ minWidth: 40 }}>{value || '＋'}</button>
      {value && <button type="button" className="ghost small" aria-label={`Remove icon of ${label}`} title="Remove icon" onClick={() => onPick('')}>✕</button>}
      {pos && <IconPopup pos={pos} value={value} onPick={onPick} onClose={() => setPos(null)} anchor={btn.current} />}
    </>
  );
}
