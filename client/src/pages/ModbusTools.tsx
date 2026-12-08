import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, put } from '../lib/api';
import { toast } from '../components/toast';
import { Crumbs, InfoIcon, useAsync, ModelName } from '../components/ui';
import { PageNoteTools, usePageNoteUi, CompactModal, SimpleTable } from '../components/PageMenu';
import { useRowPeek } from '../components/PeekDrawer';
import { ModelTabs } from '../components/ModelTabs';
import { useModels } from '../lib/models';
import { useUiSettings } from '../lib/auth';

/** Pure arithmetic only. Never decides that a result is a valid PLC address or a 4xxxx reference. */
function parseAddr(s: string): { value: number; base: 'hex' | 'dec'; error?: string } | { error: string } {
  const t = s.trim();
  if (!t) return { error: '' };
  const hex = /^(?:0x)?([0-9a-f]+)\s*h?$/i.exec(t);
  const explicitHex = /^0x/i.test(t) || /h$/i.test(t) || /[a-f]/i.test(t);
  if (explicitHex && hex) return { value: parseInt(hex[1], 16), base: 'hex' };
  if (/^\d+$/.test(t)) return { value: parseInt(t, 10), base: 'dec' };
  return { error: 'Enter a hexadecimal (2103H, 0x2103) or decimal (8451) number.' };
}

export function AddressConverter() {
  const [hexIn, setHexIn] = useState('2103H');
  const [decIn, setDecIn] = useState('');
  const h = parseAddr(hexIn);
  const d = decIn.trim() ? (/^\d+$/.test(decIn.trim()) ? parseInt(decIn.trim(), 10) : NaN) : null;
  const hv = 'value' in h ? h.value : null;
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Modbus & RS485' }, { label: 'Address Converter' }]} />
      <PageNoteTools title="Address Converter" />
      <h1>Modbus Address Converter</h1>
      <p className="muted prose">Performs <b>mathematical base conversion only</b>. It does not decide that a result is a valid PLC address, a 3xxxx/4xxxx reference, or a zero- or one-based register — that depends on the specific drive communication manual and the PLC instruction used.</p>
      <div className="grid2">
        <div className="card">
          <h3>HEX → Decimal</h3>
          <div className="field"><label htmlFor="hx">Hexadecimal (e.g. 2103H, 0x2103)</label><input id="hx" value={hexIn} onChange={(e) => setHexIn(e.target.value)} className="mono" /></div>
          {'error' in h && h.error ? <div className="err">{h.error}</div> : hv !== null && (
            <table><tbody>
              <tr><th>Original (kept unchanged)</th><td className="code">{hexIn.trim()}</td></tr>
              <tr><th>Decimal</th><td className="code">{hv}</td></tr>
              <tr><th>Calculation</th><td className="code">0x{hv.toString(16).toUpperCase()} = {hv}</td></tr>
              <tr><th>Binary</th><td className="code">{hv.toString(2).padStart(16, '0').replace(/(.{4})/g, '$1 ').trim()}</td></tr>
            </tbody></table>)}
        </div>
        <div className="card">
          <h3>Decimal → HEX</h3>
          <div className="field"><label htmlFor="dc">Decimal (e.g. 8451)</label><input id="dc" value={decIn} onChange={(e) => setDecIn(e.target.value)} className="mono" /></div>
          {d !== null && (Number.isNaN(d) ? <div className="err">Enter a non-negative whole number.</div> : (
            <table><tbody>
              <tr><th>Original (kept unchanged)</th><td className="code">{decIn.trim()}</td></tr>
              <tr><th>Hexadecimal</th><td className="code">0x{d.toString(16).toUpperCase().padStart(4, '0')}</td></tr>
              <tr><th>Calculation</th><td className="code">{d} = 0x{d.toString(16).toUpperCase()}</td></tr>
            </tbody></table>))}
        </div>
      </div>
      <h2 style={{ marginTop: 22 }}>Address representations are not interchangeable <InfoIcon text="Never add 40001 (or any offset) unless the drive manual AND your PLC communication instruction both state that convention." /></h2>
      <div className="table-wrap"><table><thead><tr><th>Term</th><th>Meaning</th><th>Who defines it</th></tr></thead><tbody>
        <tr><td><b>Manufacturer register address</b></td><td>The address exactly as printed in the drive’s manual (e.g. <span className="mono">2103H</span>, <span className="mono">40100</span>). Preserved unchanged in this application.</td><td>Drive manufacturer manual</td></tr>
        <tr><td><b>Modbus PDU address</b></td><td>The 16-bit address field transmitted inside the Modbus request (zero-based numbering of the data model).</td><td>Modbus protocol</td></tr>
        <tr><td><b>One-based register number</b></td><td>A human-oriented numbering where the first register is 1. May differ from the PDU address by 1.</td><td>Vendor documentation / PLC tool</td></tr>
        <tr><td><b>3xxxx / 4xxxx reference</b></td><td>A legacy notation combining object type and a number (e.g. “4xxxx” holding registers).</td><td>Only where a manual explicitly uses it</td></tr>
        <tr><td><b>PLC instruction address</b></td><td>What you type into the PLC communication instruction (e.g. a data pointer / starting address parameter). Its numbering convention is defined by the PLC vendor.</td><td>PLC vendor documentation</td></tr>
      </tbody></table></div>
    </div>
  );
}

export function CommSettings() {
  const { peekClick, openPeek, currentPeek } = useRowPeek();
  const { showVerificationCol } = useUiSettings();
  const { selected } = useModels();
  const orderScope = `${window.location.pathname}|${selected ?? ''}`;
  const { data, setData } = useAsync(() => get('/parameters', { category: 'modbus-rs485', limit: 500, order_scope: orderScope }), [selected]);
  const [sorting, setSorting] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const [simple, setSimple] = useState(() => { try { return localStorage.getItem('commset_simple') === '1'; } catch { return false; } });
  const setSimpleView = (v: boolean) => { setSimple(v); try { localStorage.setItem('commset_simple', v ? '1' : '0'); } catch { /* ignore */ } };
  const simpleRef = useRef(simple);
  simpleRef.current = simple;
  const pageNote = usePageNoteUi('Communication Settings', { onCompact: () => setCompactOpen(true), onSort: () => setSorting(true), simpleOn: simple, onSimple: setSimpleView });
  const rows = data?.rows.filter((p: any) => selected == null || p.model_id === selected) ?? [];
  const moveRow = (i: number, d: number) => {
    const j = i + d;
    if (!data || j < 0 || j >= rows.length) return;
    const moved = [...rows];
    [moved[i], moved[j]] = [moved[j], moved[i]];
    const rest = data.rows.filter((p: any) => !(selected == null || p.model_id === selected));
    setData({ ...data, rows: [...moved, ...rest] });
    put('/me/param-order', { scope: orderScope, offset: 0, ids: moved.map((x: any) => x.id) }).catch(() => toast('Could not save the order', 'error'));
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (e.code === 'KeyS') { e.preventDefault(); setSorting(true); }
      else if (e.code === 'KeyC') { e.preventDefault(); setCompactOpen((o) => !o); }
      else if (e.code === 'KeyV') { e.preventDefault(); setSimpleView(!simpleRef.current); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sorting) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSorting(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [sorting]);
  const [rowNumberMode, setRowNumberMode] = useState(false);
  const rowNumberModeRef = useRef(false);
  rowNumberModeRef.current = rowNumberMode;
  const digits = useRef('');
  const digitTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const rowsRef = useRef<any[]>([]);
  rowsRef.current = rows;
  const openRowRef = useRef<(row: any) => void>(() => {});
  openRowRef.current = (row) => {
    const items = rows.map((r: any) => ({ to: `/parameter/${r.id}`, title: `${r.code}${r.name ? ` — ${r.name}` : ''}` }));
    const index = rows.findIndex((r: any) => r.id === row.id);
    if (index >= 0) openPeek(items[index].to, items[index].title, { items, index, selectedModel: selected });
  };
  const sidebarActiveRef = useRef(!!currentPeek);
  sidebarActiveRef.current = !!currentPeek;
  useEffect(() => {
    const clearDigits = () => { digits.current = ''; window.clearTimeout(digitTimer.current); };
    const hideNumbers = () => { window.clearTimeout(hideTimer.current); rowNumberModeRef.current = false; setRowNumberMode(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      if (document.querySelector('[role="dialog"]') || sidebarActiveRef.current) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape' && rowNumberModeRef.current) { e.preventDefault(); clearDigits(); hideNumbers(); return; }
      if (key === 'r' || e.code === 'KeyR') {
        e.preventDefault(); clearDigits();
        if (rowNumberModeRef.current) hideNumbers();
        else { rowNumberModeRef.current = true; setRowNumberMode(true); window.clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(hideNumbers, 5000); }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || key === 'w' || key === 's') {
        e.preventDefault();
        const main = document.querySelector<HTMLElement>('.main');
        const distance = Math.max(120, (main?.clientHeight ?? window.innerHeight) * 0.75);
        const top = e.key === 'ArrowDown' || key === 's' ? distance : -distance;
        const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (main) main.scrollBy({ top, behavior }); else window.scrollBy({ top, behavior });
        return;
      }
      if (rowNumberModeRef.current && /^\d$/.test(e.key)) {
        e.preventDefault(); window.clearTimeout(hideTimer.current);
        digits.current = `${digits.current}${e.key}`.slice(0, 6);
        window.clearTimeout(digitTimer.current);
        digitTimer.current = window.setTimeout(() => {
          const row = rowsRef.current[Number(digits.current) - 1]; clearDigits();
          if (!row) return;
          hideNumbers(); openRowRef.current(row);
        }, 650);
        return;
      }
      if (!rowNumberModeRef.current && (e.key === 'ArrowRight' || key === 'd') && rowsRef.current.length) {
        e.preventDefault(); openRowRef.current(rowsRef.current[0]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); clearDigits(); window.clearTimeout(hideTimer.current); };
  }, []);
  const byFn = new Map<string, any[]>();
  rows.forEach((p: any) => byFn.set(p.function_name ?? 'Unmapped', [...(byFn.get(p.function_name ?? 'Unmapped') ?? []), p]));
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Modbus & RS485' }, { label: 'Communication Settings' }]} />
      {pageNote.extras}
      {compactOpen && <CompactModal rows={rows} onClose={() => setCompactOpen(false)} onOpenSidebar={(r) => openRowRef.current(r)} activeId={Number(currentPeek?.to.match(/^\/parameter\/(\d+)$/)?.[1]) || null} />}
      <div className="row between" style={{ marginBottom: 8 }}><h1 style={{ margin: 0 }}>Communication Settings</h1></div>
      <p className="muted">Slave address, baud rate, parity/stop bits, timeouts and loss behavior — only parameters from approved records.</p>
      <ModelTabs />
      <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '8px 0' }}>{sorting ? <button type="button" className="small primary" onClick={() => setSorting(false)}>Done</button> : pageNote.menu}</div>
      {simple && !sorting ? <div className="table-wrap"><SimpleTable rows={rows} renderCode={(r) => <Link to={`/parameter/${r.id}`}>{r.code}</Link>} onOpenSidebar={(r) => openRowRef.current(r)} activeId={Number(currentPeek?.to.match(/^\/parameter\/(\d+)$/)?.[1]) || null} /></div> : <div className="table-wrap"><table><thead><tr>{sorting && <th aria-label="Move" style={{ width: 64 }}>Move</th>}<th>Function</th><th>Brand / Model</th><th>Code</th><th>Name</th><th>Default</th><th>Range</th>{showVerificationCol && <th>Verification</th>}</tr></thead><tbody>
        {rows.map((p: any, rowIndex: number) => <tr key={p.id} className={currentPeek?.to === `/parameter/${p.id}` ? 'peek-current' : undefined} style={{ cursor: sorting ? 'default' : 'pointer' }} onClick={(e) => !sorting && !(e.target as HTMLElement).closest('a, button, input, select, textarea, summary, label') && !window.getSelection()?.toString() && openRowRef.current(p)}>{sorting && <td className="sort-cell"><button type="button" className="small icon-only" disabled={rowIndex === 0} aria-label="Move up" title="Move up" onClick={() => moveRow(rowIndex, -1)}>▲</button><button type="button" className="small icon-only" disabled={rowIndex >= rows.length - 1} aria-label="Move down" title="Move down" onClick={() => moveRow(rowIndex, 1)}>▼</button></td>}<td className={rowNumberMode ? 'row-number-cell' : undefined}>{rowNumberMode && <span className="row-number-hint">{rowIndex + 1}</span>}<div className={rowNumberMode ? 'row-number-content' : undefined}>{p.function_name ?? '—'}</div></td><td>{p.brand} <span className="muted"><ModelName name={p.model} /></span></td><td className="code"><Link to={`/parameter/${p.id}`}>{p.code}</Link></td><td>{p.name}</td><td>{p.default_value ?? <span className="faint">Not Documented</span>}</td><td>{p.min_value || p.max_value ? `${p.min_value ?? '?'} … ${p.max_value ?? '?'}` : <span className="faint">Not Documented</span>}</td>{showVerificationCol && <td><span className="badge dashed">{p.verification_status}</span></td>}</tr>)}
        {!rows.length && <tr><td colSpan={(showVerificationCol ? 7 : 6) + (sorting ? 1 : 0)} className="empty">No communication parameters approved yet.</td></tr>}
      </tbody></table></div>}
    </div>
  );
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>');
export const escSnippet = esc;
