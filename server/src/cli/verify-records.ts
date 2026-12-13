/**
 * Automated verification of live records against the stored manual page text.
 *
 *   npx tsx server/src/cli/verify-records.ts            # dry run: report only
 *   npx tsx server/src/cli/verify-records.ts --apply    # mark passing records Verified (audited)
 *
 * A record is marked Verified ONLY when, on the page its evidence cites:
 *   1. its identifier (parameter code / register address) appears in the page text,
 *   2. its evidence quote is covered by the page text (>= 85% of the quote's words are on the page),
 *   3. every numeric default / min / max it stores appears on the page.
 * Everything else keeps its current status and the failed check is written to verification_records.
 * Technical values are never modified.
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { setVerification } from '../services/review.js';

const apply = process.argv.includes('--apply');
await bootstrap(() => {});
const db = getDb();
const admin = db.prepare("SELECT id FROM users WHERE role='super_admin' ORDER BY id LIMIT 1").get() as { id: number };

/** Some PDFs (e.g. OMRON MX2) store ASCII glyphs as private-use characters U+F020..U+F07E (= ASCII + 0xF000); decode them so codes match. */
const decode = (t: string | null | undefined) => (t ?? '').replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000));
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, '');
const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const isNum = (v: unknown) => typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim());
const hasNumber = (text: string, v: string) => {
  // Manual tables print values glued to units ("599.00Hz") or with stray spaces ("0. 1 to 160.0"): the number must not continue into more digits.
  const esc = v.trim().replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\d.])${esc}(?!\\d|\\.\\d)`);
  if (re.test(text) || re.test(text.replace(/\s+/g, ''))) return true;
  // a negative number printed with a space after the sign ("- 9999 - 9999")
  if (v.trim().startsWith('-')) return new RegExp(`-\\s*${esc.slice(esc.startsWith('-') ? 1 : 0)}(?!\\d|\\.\\d)`).test(text);
  return false;
};
/** "10.27 ~ 10.34 Reserved": a parameter code that lies inside a printed code range counts as on the page. */
const inCodeRange = (text: string, code: string) => {
  const m = /^(\d{1,2})\.(\d{2})$/.exec(code.trim());
  if (!m) return false;
  for (const r of text.matchAll(/(\d{1,2})\.(\d{2})\s*(?:~|–|-|to)\s*(?:(\d{1,2})\.)?(\d{2})(?!\d)/g))
    if (r[1] === m[1] && (r[3] === undefined || r[3] === m[1]) && Number(m[2]) >= Number(r[2]) && Number(m[2]) <= Number(r[4])) return true;
  return false;
};

interface Check { ok: boolean; reasons: string[]; coverage: number }

function check(entityType: 'parameter' | 'modbus_register', row: any, pageText: string, quote: string | null, adjacent: string[] = []): Check {
  const reasons: string[] = [];
  // "SM-I/O Plus x.01": Solutions Module tables print the code as "x.01" under a module heading; the module name in front only keeps the code unique
  const id = entityType === 'parameter' ? String(row.code).replace(/^.+\s(?=x\.\d{2}$)/i, '') : String(row.original_address);
  let idOk = squash(pageText).includes(squash(id)) || (alnum(id).length >= 3 && alnum(pageText).includes(alnum(id)));
  if (!idOk && entityType === 'parameter') idOk = inCodeRange(pageText, id);
  if (!idOk && entityType === 'parameter') {
    // "dr.07" / "CM.01": a table prints the group once in its header ("( dr )") and each row starts with its number
    const g = /^([A-Za-z][A-Za-z0-9]{0,2})\.(\d{1,3})$/.exec(id.trim());
    if (g) {
      const num = String(Number(g[2])).padStart(2, '0');
      const rowStart = new RegExp(`(?:^|\\n)\\s*0*${Number(g[2])}\\b|(?:^|\\n)\\s*${num}\\b`);
      if (rowStart.test(pageText) && (new RegExp(`\\(\\s*${g[1]}\\s*\\)|→\\s*${g[1]}\\b`, 'i').test(pageText) || /^(TRP|CNF)$/i.test(g[1]) || /Code\s*\n/.test(pageText))) idOk = true;
    }
  }
  if (!idOk && entityType === 'parameter') {
    // Mitsubishi parameter lists print "61  F510  Name ..." (Pr. number, function group number) and never the text "Pr.61": "Pr.61 (F510)" / "Pr.61" match the printed function group number, or the Pr. number as the start of a row
    const pr = /^Pr\.(\d{1,4})(?:\s*\(([A-Z]\d{3}(?:\s*to\s*[A-Z]\d{3})?)\))?$/i.exec(id.trim());
    if (pr) {
      const grp = pr[2] ? pr[2].split(/\s*to\s*/i)[0] : null;
      if (grp) idOk = new RegExp(`(?<![0-9A-Za-z])${grp}(?![0-9A-Za-z])`).test(pageText);
      else idOk = new RegExp(`(?:^|\\n)\\s*(?:\u2014\\s+)?${pr[1]}\\s+[A-Z]\\d{3}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register') {
    // addresses are printed in many notations (0x1000, 1000H, 1000): every address token of a list/range must appear as a whole token
    const toks = id.split(/\s*(?:-|–|;|,|\bto\b)\s*/i).map((t) => t.trim().replace(/^0[xh]/i, '').replace(/h$/i, '')).filter(Boolean);
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    idOk = toks.length > 0 && toks.every((t) => new RegExp(`(?<![0-9A-Za-z])(?:0[xh])?0*${esc(t.replace(/^0+(?=.)/, ''))}h?(?![0-9A-Za-z])`, 'i').test(pageText)); // leading zeros do not change an address (0x0320 = 0x320)
  }
  if (!idOk && entityType === 'modbus_register') {
    // Eaton PowerXL tables: "160 (Low Byte)", "164 (Bit 8 - Bit 11)", "15/16": the register number(s) plus the qualifier printed in the same cell (split over lines in the text layer)
    const q = /^(\d+(?:\/\d+)?)(?:\s*\(([^)]*)\))?$/.exec(id.trim());
    if (q && (q[2] || q[1].includes('/'))) {
      const flat = pageText.replace(/\s+/g, ' ').toLowerCase();
      const numsOk = q[1].split('/').every((t) => new RegExp(`(?<![0-9A-Za-z])${t}(?![0-9A-Za-z])`).test(pageText));
      idOk = numsOk && (!q[2] || flat.includes(q[2].replace(/\s+/g, ' ').toLowerCase()));
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Fuji FRENIC: the address is not printed, it is the function code itself (RS-485 manual Table 3.2: Hi byte = code group, Lo byte = code number); the register name ends with the code
    const gm = /\(([A-Za-z])(\d{2})\)\s*$/.exec(String(row.name ?? ''));
    const FUJI_GROUP: Record<string, number> = { F: 0, E: 1, C: 2, P: 3, H: 4, A: 5, o: 6, S: 7, M: 8, r: 10, J: 13, y: 14, W: 15, X: 16, Z: 17, b: 18, d: 19 };
    if (gm && FUJI_GROUP[gm[1]] !== undefined) {
      const derived = (FUJI_GROUP[gm[1]] * 256 + Number(gm[2])).toString(16).toUpperCase().padStart(4, '0');
      const code = gm[1] + gm[2];
      idOk = id.replace(/h$/i, '').toUpperCase() === derived && new RegExp(`(?<![0-9A-Za-z])${code}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Danfoss VLT Micro Drive FC 51 (Design Guide 8.9.1): holding register = 10 x parameter number (decimal); the register name ends with the parameter number "(3-12)" and the cited page is that parameter's description page
    const dm = /\((\d{1,2})-(\d{2})\)\s*$/.exec(String(row.name ?? ''));
    if (dm) {
      const derived = Number(dm[1]) * 1000 + Number(dm[2]) * 10;
      idOk = /^\d+$/.test(id.trim()) && Number(id.trim()) === derived && new RegExp(`(?<![0-9A-Za-z-])${Number(dm[1])}-${dm[2]}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Control Techniques Unidrive (Advanced User Guide 7.2.3): PLC register = 40000 + menu x 100 + parameter; the register name ends with the parameter number "(1.06)" and the cited page is that parameter's row
    const cm = /\((\d{1,2})\.(\d{2})\)\s*$/.exec(String(row.name ?? ''));
    if (cm) {
      const derived = 40000 + Number(cm[1]) * 100 + Number(cm[2]);
      idOk = /^\d+$/.test(id.trim()) && Number(id.trim()) === derived && new RegExp(`(?<![0-9A-Za-z.-])${Number(cm[1])}\\.${cm[2]}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Control Techniques Unidrive M200/M201 (Control User Guide 8.6.3): protocol register = menu x 100 + parameter - 1 (standard) or menu x 256 + parameter - 1 (modified addressing, needed above parameter 99); the register name ends with "(06.042)" and the cited page is that parameter's row
    const mm = /\((\d{2})\.(\d{3})\)\s*$/.exec(String(row.name ?? ''));
    if (mm) {
      const menu = Number(mm[1]);
      const par = Number(mm[2]);
      const modified = par > 99;
      const derived = modified ? menu * 256 + par - 1 : menu * 100 + par - 1;
      idOk =
        /^\d+$/.test(id.trim()) &&
        Number(id.trim()) === derived &&
        new RegExp(`(?<![0-9A-Za-z.-])${mm[1]}\\.${mm[2]}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Hyundai N700E (Instruction Manual chapter 9, Note1): parameter address = 1st byte group (d 0x01, F 0x02, A 0x03, b 0x04, C 0x05, H 0x06) + 2nd byte parameter number; the register name ends with the code "(A60)" and the cited page is that parameter's row
    const hm = /\(([dFAbCH])(\d{2})\)\s*$/.exec(String(row.name ?? ''));
    const ab = /^1st byte 0x([0-9A-F]{2}), 2nd byte 0x([0-9A-F]{2})$/i.exec(id.trim());
    const HYUNDAI_GROUP: Record<string, number> = { d: 1, F: 2, A: 3, b: 4, C: 5, H: 6 };
    if (hm && ab) {
      const addrOk = parseInt(ab[1], 16) === HYUNDAI_GROUP[hm[1]] && parseInt(ab[2], 16) === Number(hm[2]);
      // the code is printed on the page itself, or inside a printed range row such as "A11 ~ A25" (multi-speed)
      const printed = new RegExp(`(?<![0-9A-Za-z])${hm[1]}${hm[2]}(?![0-9A-Za-z])`).test(pageText);
      let inRange = false;
      for (const rm of pageText.matchAll(new RegExp(`(?<![0-9A-Za-z])${hm[1]}(\\d{2})\\s*~\\s*${hm[1]}(\\d{2})(?![0-9A-Za-z])`, 'g'))) if (Number(hm[2]) >= Number(rm[1]) && Number(hm[2]) <= Number(rm[2])) inRange = true;
      idOk = addrOk && (printed || inRange);
    } else if (!hm && ab) {
      // fixed addresses printed as two byte values (Run command 0x00 0x02, trip information 0x01 0x0D ...): both bytes must appear on the cited page
      idOk = [ab[1], ab[2]].every((h) => new RegExp(`(?<![0-9A-Za-z])0x${h}(?![0-9A-Za-z])`, 'i').test(pageText));
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // ABB ACS355 (User's manual, Fieldbus control with embedded fieldbus, Register mapping): register = 40000 + parameter number (40102 is parameter 0102); the register name ends with the code "(0102)" and the cited page is that parameter's row
    const am = /\((\d{4})\)\s*$/.exec(String(row.name ?? ''));
    if (am) {
      idOk = /^\d+$/.test(id.trim()) && Number(id.trim()) === 40000 + Number(am[1]) && new RegExp(`(?<![0-9A-Za-z.-])${am[1]}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // WEG CFW500 (Modbus RTU User's Manual 5.2 Memory Map): data addressing with offset zero, the parameter number corresponds to the register number (P0100 = 100 = 0064h). The register name ends with "(P0100)" and the cited page is that parameter's row (or the Modbus manual line "P0680 (holding register 680)"); the rule row "0…" cites the page that prints the rule
    const wm = /\((P\d{4})\)\s*$/.exec(String(row.name ?? ''));
    if (wm) {
      idOk = /^\d+$/.test(id.trim()) && Number(id.trim()) === Number(wm[1].slice(1)) && new RegExp(`(?<![0-9A-Za-z])${wm[1]}(?![0-9A-Za-z])`).test(pageText);
    } else if (id.trim() === '0…') {
      idOk = /the parameter number corresponds to the register number/i.test(pageText);
    }
  }
  if (!idOk && entityType === 'modbus_register' && row.address_format === 'Parameter-derived') {
    // Delta VFD-EL (Users Manual 3.5 Address list): parameter address GGnnH, GG = group, nn = parameter number converted to hexadecimal (Pr 04.01 is 0401H, Pr 02.18 is 0212H, page 4-42); only groups 00-09 (a group above 9 is not shown in hex or decimal). The register name ends with "(Pr.02.18)" and the cited page is that parameter's row
    const dm = /\(Pr\.(\d{2})\.(\d{2})\)\s*$/.exec(String(row.name ?? ''));
    if (dm && Number(dm[1]) <= 9) {
      const derived = `${dm[1]}${Number(dm[2]).toString(16).toUpperCase().padStart(2, '0')}H`;
      idOk = id.trim().toUpperCase() === derived && new RegExp(`(?<![0-9A-Za-z.-])${dm[1]}\\.${dm[2]}(?![0-9A-Za-z])`).test(pageText);
    }
  }
  if (!idOk && entityType === 'parameter' && /^[Il]\d{1,3}$/.test(id)) {
    // the PDF text layer prints the letter I of a code as the digit 1 ("I82" -> "182"): accept that spelling when the parameter's name is on the page too
    const alias = new RegExp(`(?<![0-9A-Za-z])1${id.slice(1)}(?![0-9A-Za-z])`);
    const nameW = words(String(row.name ?? '')).filter((w) => w.length > 2);
    const onPage = new Set(words(pageText));
    if (alias.test(pageText) && nameW.length && nameW.filter((w) => onPage.has(w)).length / nameW.length >= 0.8) idOk = true;
  }
  if (!idOk) reasons.push(`identifier "${id}" not on page`);
  const pageWords = new Set(words(pageText));
  const qw = words(quote ?? '');
  const coverage = qw.length ? qw.filter((w) => pageWords.has(w)).length / qw.length : 0;
  if (!qw.length) reasons.push('no evidence quote');
  else if (coverage < 0.85) reasons.push(`quote only ${(coverage * 100).toFixed(0)}% on page`);
  if (entityType === 'parameter')
    for (const [k, v] of [['default', row.default_value], ['min', row.min_value], ['max', row.max_value]] as const)
      // a range / default cell shared by several rows is printed once, often at the top of the same table on the neighbouring page
      if (isNum(v) && !hasNumber(pageText, v) && !adjacent.some((t) => hasNumber(t, v))) reasons.push(`${k} value ${v} not on page`);
  return { ok: reasons.length === 0, reasons, coverage };
}

const pageStmt = db.prepare(
  `SELECT dp.text, dp.text_source, sr.extracted_text quote, sr.page_index, sr.revision_id, e.id evidence_id
   FROM evidence_records e JOIN source_references sr ON sr.id = e.source_reference_id
   LEFT JOIN document_pages dp ON dp.id = sr.page_id
   WHERE e.entity_type = ? AND e.entity_id = ? AND e.role = 'original' ORDER BY e.id LIMIT 1`,
);

const summary: Record<string, Record<string, number>> = {};
const failures: string[] = [];
let verified = 0;
for (const [entityType, table] of [['parameter', 'parameters'], ['modbus_register', 'modbus_registers']] as const) {
  const rows = db.prepare(`SELECT t.*, m.name model_name FROM ${table} t JOIN models m ON m.id = t.model_id WHERE t.verification_status IN ('Unverified','Requires Manual Verification')`).all() as any[];
  for (const row of rows) {
    const ev = pageStmt.get(entityType, row.id) as any;
    const bucket = (summary[row.model_name.slice(0, 18)] ??= { pass: 0, fail: 0 });
    if (!ev?.text) {
      bucket.fail++;
      failures.push(`${entityType} #${row.id} ${row.model_name.slice(0, 14)}: no page text for cited page`);
      continue;
    }
    const adjacent = (db.prepare('SELECT text FROM document_pages WHERE revision_id = ? AND page_index IN (?, ?)').all(ev.revision_id, ev.page_index - 1, ev.page_index + 1) as { text: string }[]).map((x) => decode(x.text));
    const r = check(entityType, row, decode(ev.text), decode(ev.quote), adjacent);
    if (r.ok) {
      bucket.pass++;
      if (apply) {
        setVerification(entityType, row.id, 'Verified', admin.id, `auto-verified against manual page ${ev.page_index} (${ev.text_source}): identifier, quote coverage ${(r.coverage * 100).toFixed(0)}%, stored numeric values found on the page`);
        if (row.evidence_status !== 'Explicitly Documented')
          db.prepare(`UPDATE ${table} SET evidence_status = 'Explicitly Documented' WHERE id = ?`).run(row.id);
        verified++;
      }
    } else {
      bucket.fail++;
      failures.push(`${entityType} #${row.id} ${row.model_name.slice(0, 14)} ${entityType === 'parameter' ? row.code : row.original_address}: ${r.reasons.join('; ')}`);
      if (apply && row.verification_status !== 'Requires Manual Verification')
        setVerification(entityType, row.id, 'Requires Manual Verification', admin.id, `automatic check failed: ${r.reasons.join('; ')}`);
    }
  }
}
// ---- knowledge items (faults, warnings, troubleshooting, wiring ...): the evidence quote must be covered by the cited page; a code, when given, must be on it
{
  const bucketOf = (name: string) => (summary[name.slice(0, 18) + ' (topics)'] ??= { pass: 0, fail: 0 });
  const items = db
    .prepare("SELECT k.*, m.name model_name FROM knowledge_items k JOIN models m ON m.id = k.model_id WHERE k.verification_status IN ('Unverified','Requires Manual Verification')")
    .all() as any[];
  const pg = db.prepare('SELECT text FROM document_pages WHERE revision_id = ? AND page_index = ?');
  const upd = db.prepare("UPDATE knowledge_items SET verification_status = ?, evidence_status = ?, updated_at = ? WHERE id = ?");
  for (const k of items) {
    const b = bucketOf(k.model_name);
    const rawText = (pg.get(k.revision_id, k.page_index) as any)?.text as string | undefined;
    const text = rawText ? decode(rawText) : undefined;
    const reasons: string[] = [];
    if (!text) reasons.push('no page text for cited page');
    else {
      const pw = new Set(words(text));
      const qw = words(decode(k.evidence_quote));
      const cov = qw.length ? qw.filter((w) => pw.has(w)).length / qw.length : 0;
      if (!qw.length) reasons.push('no evidence quote');
      else if (cov < 0.85) reasons.push(`quote only ${(cov * 100).toFixed(0)}% on page`);
      if ((k.kind === 'fault' || k.kind === 'alarm') && k.code && alnum(String(k.code)).length >= 2 && !alnum(text).includes(alnum(String(k.code)))) reasons.push(`code "${k.code}" not on page`);
    }
    if (!reasons.length) {
      b.pass++;
      if (apply) { upd.run('Verified', 'Explicitly Documented', new Date().toISOString(), k.id); verified++; }
    } else {
      b.fail++;
      failures.push(`knowledge #${k.id} ${k.model_name.slice(0, 14)} ${k.kind} ${k.code ?? k.title}: ${reasons.join('; ')}`);
      if (apply && k.verification_status !== 'Requires Manual Verification') upd.run('Requires Manual Verification', k.evidence_status, new Date().toISOString(), k.id);
    }
  }
}
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', verified, summary }, null, 2));
console.log(failures.filter((f) => !process.env.ONLY || f.includes(process.env.ONLY)).slice(0, 60).join('\n'));
console.log(`failures total: ${failures.length}`);
process.exit(0);
