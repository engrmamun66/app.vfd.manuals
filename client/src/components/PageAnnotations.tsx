import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { SelectionMenu, pointerOnSelection, touchOnly } from './SelectionMenu';
import { AnnotationEditor, AnnotationPanel, AnnotationScope, hashText, locate, type Ann } from './Annotatable';

/**
 * Highlight + comment on ANY text of a page (lists, tables, headings, ...).
 *
 * - A selection inside one text block (cell, paragraph, heading, ...) gets the same "Add Comment / Highlight" menu.
 * - The annotation is stored under a content-based key: page path + table-row context + the block's text.
 *   It is painted with the CSS Custom Highlight API, so React-rendered DOM is never modified.
 * - Blocks that already are <Annotatable> (descriptions, manual page text) keep their own mechanism and are skipped here.
 */
const BLOCK = 'td,th,p,li,dd,dt,h1,h2,h3,h4,h5,h6,label,pre,blockquote,.small-text';
const SKIP = 'input,textarea,select,button,a,[contenteditable="true"],.annot-host,.pager,.sel-menu';
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function rowContext(el: Element) {
  const cell = el.closest('td,th');
  const tr = el.closest('tr');
  if (!tr || !cell) return '';
  const cells = Array.from(tr.children);
  return `${cells.slice(0, 2).map((c) => norm(c.textContent ?? '')).join('|')}#${cells.indexOf(cell)}`;
}
/** The text layer over a manual page image: one annotatable block per page, keyed by manual revision + page (same everywhere the page is shown). */
const PTL = '.ptl';
/** Character offset of a point inside the element's text nodes (Selection.toString() adds line breaks between absolutely placed spans, so it is not used for offsets). */
function offsetIn(el: Element, node: Node, off: number): number {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let n: Node | null;
  while ((n = w.nextNode())) { if (n === node) return pos + off; pos += (n.textContent ?? '').length; }
  return pos;
}
const keyFor = (el: Element, pathHash: string) => el.matches(PTL) ? `ui:pageimg:${el.getAttribute('data-ann-key') ?? ''}` : `ui:${pathHash}:${hashText(rowContext(el))}:${hashText(norm(el.textContent ?? ''))}`;

/** The text of a block the way offsets are counted: textContent (not normalised, so offsets stay valid). */
function rangeFromOffsets(el: Element, start: number, end: number): Range | null {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let n: Node | null;
  const r = document.createRange();
  let started = false;
  while ((n = w.nextNode())) {
    const len = (n.textContent ?? '').length;
    if (!started && start < pos + len) { r.setStart(n, start - pos); started = true; }
    if (started && end <= pos + len) { r.setEnd(n, end - pos); return r; }
    pos += len;
  }
  return null;
}

const supported = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof (window as any).Highlight === 'function';

interface Hit { range: Range; anns: Ann[] }

/** Page-wide notes and highlights; not on Superadmin Panel pages. */
export function PageAnnotations() {
  const path = useLocation().pathname;
  // no comments / highlights on the Dashboard (/) and in the Super Admin panel
  return path === '/' || path.startsWith('/superadmin') ? null : <PageAnnotationsOn />;
}

function PageAnnotationsOn() {
  const loc = useLocation();
  const { settings } = useAuth();
  const [anns, setAnns] = useState<Ann[]>([]);
  const [version, setVersion] = useState(0);
  const [menu, setMenu] = useState<null | { x: number; y: number; el: Element; sel: { text: string; start: number; end: number; prefix: string; suffix: string } }>(null);
  const [editor, setEditor] = useState<null | { key: string; hash: string; sel: any; ann?: Ann }>(null);
  const [panel, setPanel] = useState<null | Ann[]>(null);
  const hits = useRef<Hit[]>([]);
  const scrolled = useRef('');
  const pathHash = hashText(loc.pathname);
  const d = settings?.annotation_display ?? { showOthersPublic: true, showOwn: true, showHighlightBackgrounds: true };

  // load this page's annotations
  useEffect(() => {
    let live = true;
    Promise.all([get<Ann[]>('/annotations/for-prefix', { prefix: `ui:${pathHash}:` }), get<Ann[]>('/annotations/for-prefix', { prefix: 'ui:pageimg:' })])
      .then(([a, b]) => live && setAnns([...a, ...b])).catch(() => live && setAnns([]));
    return () => { live = false; };
  }, [pathHash, version]);

  // text that carries a comment gets a dashed frame with a small filled triangle in its top-right corner (the highlight itself is drawn by CSS.highlights, which cannot do borders)
  const drawMarks = useCallback(() => {
    let layer = document.getElementById('ann-marks');
    if (!layer) { layer = document.createElement('div'); layer.id = 'ann-marks'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer); }
    layer.textContent = '';
    for (const h of hits.current) {
      const a = h.anns[0];
      if (!a?.comment) continue;
      const rects = Array.from(h.range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
      if (!rects.length) continue;
      const node = h.range.commonAncestorContainer;
      const host = node.nodeType === 1 ? (node as Element) : node.parentElement;
      const probe = rects[0];
      const at = document.elementFromPoint(probe.left + probe.width / 2, probe.top + probe.height / 2);
      if (!host || !at || !host.contains(at)) continue; // scrolled out of view, or covered by a header / dialog
      rects.forEach((r, i) => {
        const box = document.createElement('div');
        box.className = i === rects.length - 1 ? 'am tri' : 'am';
        box.style.cssText = `left:${r.left - 1}px;top:${r.top - 1}px;width:${r.width + 2}px;height:${r.height + 2}px;--am:${a.color ? `color-mix(in srgb, var(--hl-${a.color}) 40%, #000)` : 'var(--fg-muted)'}`;
        layer!.appendChild(box);
      });
    }
  }, []);
  useEffect(() => {
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawMarks); };
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', again, true); window.removeEventListener('resize', again); document.getElementById('ann-marks')?.remove(); };
  }, [drawMarks]);

  const paint = useCallback(() => {
    hits.current = [];
    if (!supported) return;
    const reg = (CSS as any).highlights as Map<string, unknown>;
    for (const k of Array.from(reg.keys())) if (k.startsWith('ann-')) reg.delete(k);
    const visible = anns.filter((a) => (a.isOwn ? d.showOwn : d.showOthersPublic));
    if (!visible.length) { drawMarks(); return; }
    const byKey = new Map<string, Ann[]>();
    for (const a of visible) byKey.set(a.anchor.contentKey, [...(byKey.get(a.anchor.contentKey) ?? []), a]);
    const root = document.querySelector('.main .page');
    if (!root) return;
    const groups = new Map<string, Range[]>();
    const add = (name: string, r: Range) => groups.set(name, [...(groups.get(name) ?? []), r]);
    const blocks = [...Array.from(root.querySelectorAll(BLOCK)).filter((el) => !el.closest(PTL)), ...Array.from(document.querySelectorAll(PTL))];
    blocks.forEach((el) => {
      if (el.closest('.annot-host')) return;
      const found = byKey.get(keyFor(el, pathHash));
      if (!found) return;
      const text = el.textContent ?? '';
      for (const a of found) {
        const at = locate(text, a);
        const range = at && rangeFromOffsets(el, at.start, at.end);
        if (!range) continue;
        hits.current.push({ range, anns: [a] });
        if (a.color && d.showHighlightBackgrounds) add(`ann-${a.color}`, range);
        add(a.isOwn ? 'ann-own' : 'ann-other', range);
      }
    });
    for (const [name, ranges] of groups) reg.set(name, new (window as any).Highlight(...ranges));
    drawMarks();
    // opened from the notes list (?ann=<id>): scroll to that exact highlight, once (after the row / modal has finished opening)
    const target = Number(new URLSearchParams(window.location.search).get('ann')) || 0;
    if (target && scrolled.current !== `${loc.pathname}${loc.search}`) {
      const h = hits.current.find((x) => x.anns.some((a) => a.id === target));
      if (h) {
        scrolled.current = `${loc.pathname}${loc.search}`;
        setTimeout(() => {
          h.range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          // flash the exact text so it is clear what the note is about
          reg.set('focus-ann', new (window as any).Highlight(h.range));
          setTimeout(() => reg.delete('focus-ann'), 3500);
        }, 450);
      }
    }
  }, [anns, pathHash, loc.search, d.showOwn, d.showOthersPublic, d.showHighlightBackgrounds, drawMarks]);

  // repaint when the page content changes (rows, pagination, filters, data loading)
  useEffect(() => {
    paint();
    const root = document.querySelector('.main');
    if (!root) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(paint, 200); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => { clearTimeout(t); mo.disconnect(); if (supported) for (const k of Array.from(((CSS as any).highlights as Map<string, unknown>).keys())) if (k.startsWith('ann-')) ((CSS as any).highlights as Map<string, unknown>).delete(k); };
  }, [paint]);

  const autoHide = useRef(true);
  autoHide.current = settings?.ui_settings?.selection_menu_autohide !== false;
  // selection → floating menu
  useEffect(() => {
    const hide = () => { if (autoHide.current) setMenu(null); };
    // what is selected right now (inside one text block or on a manual page image), or null
    const read = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || !s.rangeCount) return null;
      const r = s.getRangeAt(0);
      const root = document.querySelector('.main .page');
      const anc = r.commonAncestorContainer.nodeType === 1 ? (r.commonAncestorContainer as Element) : r.commonAncestorContainer.parentElement;
      if (!anc) return null;
      const layer = anc.closest(PTL);
      let el: Element | null;
      let start: number;
      let end: number;
      let text: string;
      let selected: string;
      if (layer) {
        // selection on a manual page image: offsets are counted in the text layer's own text
        el = layer;
        text = layer.textContent ?? '';
        start = offsetIn(layer, r.startContainer, r.startOffset);
        end = offsetIn(layer, r.endContainer, r.endOffset);
        selected = text.slice(start, end);
        if (!selected.trim() || selected.length > 5000) return null;
      } else {
        if (!root || !root.contains(anc)) return null;
        if (anc.closest(SKIP)) return null;
        el = anc.closest(BLOCK);
        if (!el || !root.contains(el) || el.closest('.annot-host')) return null;
        selected = r.toString();
        if (!selected.trim() || selected.length > 5000) return null;
        const pre = document.createRange();
        pre.selectNodeContents(el);
        pre.setEnd(r.startContainer, r.startOffset);
        start = pre.toString().length;
        text = el.textContent ?? '';
        end = start + selected.length;
        if (text.slice(start, end) !== selected) return null;
      }
      return { r, el, sel: { text: selected, start, end, prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32) } };
    };
    // desktop: the menu opens on a right-click that lands on the selected text
    const onContext = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest('.sel-menu')) return;
      const m = read();
      if (!m || !pointerOnSelection(e, m.r)) return hide();
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, el: m.el, sel: m.sel });
    };
    // touch screens: no right-click, so the menu opens when the selection is made
    const onUp = (e: MouseEvent) => {
      if (!touchOnly() || (e.target as Element | null)?.closest('.sel-menu')) return;
      setTimeout(() => {
        const m = read();
        if (!m) return hide();
        const rect = m.r.getBoundingClientRect();
        setMenu({ x: rect.left, y: rect.bottom + 6, el: m.el, sel: m.sel });
      }, 0);
    };
    const onDown = (e: MouseEvent) => { if (autoHide.current && !(e.target as Element | null)?.closest('.sel-menu')) setMenu(null); };
    document.addEventListener('mouseup', onUp);
    document.addEventListener('contextmenu', onContext);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('mouseup', onUp); document.removeEventListener('contextmenu', onContext); document.removeEventListener('mousedown', onDown); };
  }, []);

  // click on a highlighted text → annotation panel
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!hits.current.length) return;
      const t = e.target as Element | null;
      if (!t || !(t.closest('.main .page') || t.closest(PTL)) || t.closest('a,button,input,select,textarea,.annot-host,.sel-menu')) return;
      const doc = document as any;
      let node: Node | null = null;
      let offset = 0;
      if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(e.clientX, e.clientY); node = p?.offsetNode ?? null; offset = p?.offset ?? 0; }
      else if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(e.clientX, e.clientY); node = r?.startContainer ?? null; offset = r?.startOffset ?? 0; }
      if (!node) return;
      const found = hits.current.filter((h) => { try { return h.range.isPointInRange(node!, offset); } catch { return false; } });
      if (found.length) {
        e.preventDefault();
        e.stopPropagation();
        window.getSelection()?.removeAllRanges();
        setPanel(found.flatMap((h) => h.anns));
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const url = (loc.pathname + loc.search).replace(/([?&])ann=\d+&?/, '$1').replace(/[?&]$/, ''); // a saved address never carries the scroll target of an earlier visit
  const quickHighlight = async () => {
    if (!menu) return;
    await post('/annotations', {
      contentKey: keyFor(menu.el, pathHash),
      contentHash: hashText(menu.el.textContent ?? ''),
      selectedText: menu.sel.text,
      start: menu.sel.start,
      end: menu.sel.end,
      prefix: menu.sel.prefix,
      suffix: menu.sel.suffix,
      color: settings?.default_highlight_color || 'green',
      visibility: 'private',
      researchUrl: url,
      context: {},
    });
    window.getSelection()?.removeAllRanges();
    setMenu(null);
    setVersion((v) => v + 1);
  };

  return (
    <AnnotationScope researchUrl={url} context={{}}>
      {menu && (
        <SelectionMenu
          x={menu.x}
          y={menu.y}
          text={menu.sel.text}
          color={settings?.default_highlight_color || 'green'}
          onComment={() => { setEditor({ key: keyFor(menu.el, pathHash), hash: hashText(menu.el.textContent ?? ''), sel: menu.sel }); setMenu(null); }}
          onHighlight={quickHighlight}
          onCopy={() => { navigator.clipboard?.writeText(menu.sel.text); setMenu(null); }}
          onCancel={() => { setMenu(null); window.getSelection()?.removeAllRanges(); }}
        />
      )}
      {editor && (
        <AnnotationEditor
          contentKey={editor.key}
          contentHash={editor.hash}
          sel={editor.sel}
          ann={editor.ann}
          onClose={() => { setEditor(null); window.getSelection()?.removeAllRanges(); }}
          onSaved={() => { setEditor(null); window.getSelection()?.removeAllRanges(); setVersion((v) => v + 1); }}
        />
      )}
      {panel && (
        <AnnotationPanel
          anns={panel}
          onClose={() => setPanel(null)}
          onEdit={(a) => { setPanel(null); setEditor({ key: a.anchor.contentKey, hash: a.anchor.contentHash ?? '', sel: { text: a.anchor.selectedText }, ann: a }); }}
          onChanged={() => { setPanel(null); setVersion((v) => v + 1); }}
        />
      )}
    </AnnotationScope>
  );
}
