/**
 * Replace the source PDF of an ALREADY IMPORTED manual by a newer / more complete edition - in place.
 *
 * Why in place: every parameter, knowledge item, bookmark, annotation, function link and verification trail of the model hangs on the
 * existing document / revision / page rows. The rows stay; their content (pages, page numbers, quotes) is replaced, so nothing the
 * users built on top is lost and the model keeps exactly ONE source PDF.
 *
 * How the records find their new page: the curated extraction file (data/curated/<brand>-<model>.json, in git) is the mapping. It already
 * carries, for every parameter (by code) and every knowledge item (by kind + code + title), the page and the verbatim quote in the NEW
 * edition. A record the new edition does not contain keeps its text but loses its page link and is flagged "Requires Manual Verification".
 *
 * The curated file declares the swap:
 *   "document_file":        "vfd-manuals/OMRON/<new>.pdf"           (the new PDF, the only one that stays)
 *   "document_sha256":      "<sha256 of the new PDF>"               (guard: a wrong / half-copied upload is never imported)
 *   "replaces_document":    { "source_rel_path": "vfd-manuals/OMRON/<old>.pdf", "sha256": "<sha256 of the old PDF>" }
 *
 * Idempotent: once the revision carries the new sha256 nothing is done again. Page text needs async PDF extraction, so this cannot run
 * inside a (synchronous) migration; the data-task runner (services/data-tasks.ts) and `npm run manual:replace` call it.
 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { config, storagePaths } from '../config.js';
import { sha256 } from '../lib/util.js';
import { createBackup } from './backup.js';
import { matchQuote } from './ingestion/DocumentIngestionService.js';
import { extractPdfText, renderPdfPage } from './ingestion/pdf.js';
import { ocrImage } from './ingestion/ocr.js';
import type { CuratedFile, CuratedKnowledge, CuratedParameter } from './ingestion/curated.js';

type DB = Database.Database;
type Log = (m: string) => void;

export interface ReplaceCurated extends CuratedFile {
  document_sha256?: string | null;
  replaces_document?: { source_rel_path: string; sha256?: string | null } | null;
}

export interface ReplaceCheck {
  state: 'replace' | 'already_replaced' | 'not_applicable' | 'waiting_for_pdf' | 'pdf_mismatch';
  detail: string;
  revisionId?: number;
  newPdf?: string;
}

const slash = (p: string) => p.replace(/\\/g, '/');
const low = (p: string) => slash(p).toLowerCase();
const kiKey = (kind: string, code: string | null | undefined, title: string) => `${kind}|${(code ?? '').trim()}|${title.trim()}`;

export function loadCurated(file: string): ReplaceCurated {
  const abs = path.isAbsolute(file) ? file : fs.existsSync(path.join(config.curatedDir, file)) ? path.join(config.curatedDir, file) : path.resolve(config.root, file);
  const data = JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^﻿/, '')) as ReplaceCurated;
  (data as any)._file = path.basename(abs);
  return data;
}

/** Decides whether this database still has to swap the PDF for the one the curated file declares. Cheap: no PDF parsing. */
export function checkReplace(db: DB, c: ReplaceCurated): ReplaceCheck {
  if (!c.replaces_document?.source_rel_path || !c.document_file) return { state: 'not_applicable', detail: 'the curated file does not declare a replaced PDF' };
  const oldRel = low(c.replaces_document.source_rel_path);
  const newRel = low(c.document_file);
  const bySrc = (rel: string) => db.prepare("SELECT id, sha256, source_rel_path FROM document_revisions WHERE lower(replace(source_rel_path, char(92), '/')) = ? ORDER BY id DESC LIMIT 1").get(rel) as { id: number; sha256: string; source_rel_path: string } | undefined;
  const done = bySrc(newRel);
  if (done) return { state: 'already_replaced', detail: 'the new PDF is already the source of its revision', revisionId: done.id };
  const old = bySrc(oldRel);
  if (!old) return { state: 'not_applicable', detail: 'the replaced PDF was never imported on this database (a normal import brings the new PDF)' };
  const abs = path.resolve(config.root, c.document_file);
  if (!fs.existsSync(abs)) return { state: 'waiting_for_pdf', detail: `upload ${slash(c.document_file)} to the server`, revisionId: old.id, newPdf: abs };
  const hash = sha256(fs.readFileSync(abs));
  if (hash === old.sha256) return { state: 'already_replaced', detail: 'the file on disk is the one already imported', revisionId: old.id };
  if (c.document_sha256 && hash !== c.document_sha256) return { state: 'pdf_mismatch', detail: `${slash(c.document_file)} has sha256 ${hash.slice(0, 12)}… but the extraction file expects ${c.document_sha256.slice(0, 12)}… (wrong or incomplete upload)`, revisionId: old.id, newPdf: abs };
  return { state: 'replace', detail: 'ready', revisionId: old.id, newPdf: abs };
}

export interface ReplaceResult {
  ok: boolean;
  status: 'replaced' | 'dry_run' | ReplaceCheck['state'] | 'failed';
  detail?: string;
  revisionId?: number;
  pages?: { old: number; new: number; ocr: number };
  parameters?: { total: number; moved: number; flagged: number; refreshed?: number; recoded?: number };
  knowledge?: { total: number; moved: number; flagged: number; recoded: number };
  anchors?: { total: number; kept: number; moved: number; detached: number };
  filesRemoved?: string[];
  backup?: string | null;
}

interface NewPage { pageIndex: number; text: string; source: 'pdf-text' | 'ocr' | 'none'; conf: number | null; width: number | null; height: number | null }

async function readNewPages(abs: string, hash: string, log: Log): Promise<{ pages: NewPage[]; ocr: number }> {
  const ex = await extractPdfText(abs, (p) => { if (p.pageIndex % 100 === 0) log(`  text: page ${p.pageIndex}`); });
  const pages: NewPage[] = ex.pages.map((p) => ({ pageIndex: p.pageIndex, text: p.text, source: p.text.length >= 30 ? 'pdf-text' : 'none', conf: null, width: p.width, height: p.height }));
  let ocr = 0;
  for (const p of pages.filter((x) => x.source === 'none')) {
    try {
      const o = await ocrImage(await renderPdfPage(abs, p.pageIndex, 2, `sha-${hash.slice(0, 16)}`));
      if (o.text.length >= 5) { p.text = o.text; p.source = 'ocr'; p.conf = o.confidence; ocr++; }
    } catch { /* the page stays without text; reported through text_layer_pages */ }
  }
  return { pages, ocr };
}

const audit = (db: DB, entityType: string, entityId: number | null, op: string, prev: unknown, next: unknown) =>
  db.prepare('INSERT INTO audit_log(entity_type, entity_id, operation, previous_json, new_json, source, import_job_id, user_id, approval_status) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(entityType, entityId, op, prev == null ? null : JSON.stringify(prev), next == null ? null : JSON.stringify(next), 'replace-manual', null, null, null);

/** Re-points / refreshes every record of the revision to the pages now stored (runs inside the caller's transaction). Idempotent. */
function syncRecords(db: DB, c: ReplaceCurated, revisionId: number, pages: { pageIndex: number; text: string }[], pageId: Map<number, number>, result: ReplaceResult) {
  const textOf = new Map(pages.map((p) => [p.pageIndex, p.text]));
  const curParams = new Map<string, CuratedParameter>();
  for (const p of c.parameters ?? []) if (p?.code) curParams.set(String(p.code).trim(), p);
  const curKi = new Map<string, CuratedKnowledge>();
  const curKiByTitle = new Map<string, CuratedKnowledge[]>();
  const curKiPrev = new Map<string, CuratedKnowledge>(); // the label the item had in the replaced edition (renumbered tables / figures)
  for (const k of c.knowledge_items ?? []) {
    if (!k?.kind || !k?.title) continue;
    curKi.set(kiKey(k.kind, k.code, k.title), k);
    if ('previous_code' in k) curKiPrev.set(kiKey(k.kind, (k as any).previous_code, k.title), k);
    const t = `${k.kind}|${k.title.trim()}`;
    curKiByTitle.set(t, [...(curKiByTitle.get(t) ?? []), k]);
  }
  const validPage = (n: number | null | undefined): n is number => Number.isInteger(n) && (n as number) >= 1 && textOf.has(n as number);
  const admin = db.prepare("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1").get() as { id: number } | undefined;

  // ---- parameter values: the extraction of THIS edition is the truth. Renamed codes keep their row (previous_code); a changed name /
  // range / option list is refreshed; every change is audited. A row whose NAME changed is another parameter now, so it is rewritten completely.
  {
    const norm = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v).replace(/\s+/g, ' ').trim());
    const modelIds = (db.prepare('SELECT model_id FROM document_models WHERE document_id = (SELECT document_id FROM document_revisions WHERE id = ?)').all(revisionId) as { model_id: number }[]).map((r) => r.model_id);
    const COLS: [keyof CuratedParameter, string][] = [['name', 'name'], ['description', 'description_en'], ['unit', 'unit'], ['default_value', 'default_value'], ['min_value', 'min_value'], ['max_value', 'max_value'], ['resolution', 'resolution'], ['setting_conditions', 'setting_conditions'], ['options', 'options_json'], ['param_group', 'param_group']];
    const val = (rec: CuratedParameter, k: keyof CuratedParameter) => (k === 'options' ? (rec.options?.length ? JSON.stringify(rec.options) : null) : norm(rec[k]));
    for (const modelId of modelIds) {
      const byCode = new Map((db.prepare('SELECT * FROM parameters WHERE model_id = ?').all(modelId) as any[]).map((r) => [String(r.code), r]));
      for (const rec of c.parameters ?? []) {
        if (!rec?.code) continue;
        let row = byCode.get(rec.code);
        const prev = (rec as any).previous_code as string | undefined;
        if (!row && prev && byCode.has(prev)) {
          row = byCode.get(prev);
          db.prepare('UPDATE parameters SET code = ? WHERE id = ?').run(rec.code, row.id);
          db.prepare("UPDATE staged_records SET payload_json = json_set(payload_json, '$.code', ?) WHERE revision_id = ? AND record_type = 'parameter' AND json_extract(payload_json, '$.code') = ?").run(rec.code, revisionId, prev);
          audit(db, 'parameter', row.id, 'renumbered_in_new_edition', { code: prev }, { code: rec.code });
          byCode.delete(prev); byCode.set(rec.code, row); row.code = rec.code;
          result.parameters!.recoded = (result.parameters!.recoded ?? 0) + 1;
        }
        if (!row) continue;
        // another parameter now (the manual reuses the number for different content): the names share (almost) no word
        const words = (n: unknown) => new Set((String(n ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? []).map((w) => w.replace(/s$/, '')));
        const [wa, wb] = [words(rec.name), words(row.name)];
        const sim = [...wa].filter((w) => wb.has(w)).length / (new Set([...wa, ...wb]).size || 1);
        const rewrite = norm(rec.name) !== null && norm(rec.name) !== norm(row.name) && sim < 0.34;
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        for (const [k, col] of COLS) {
          const nv = val(rec, k);
          const ov = col === 'options_json' ? (row.options_json ? JSON.stringify(JSON.parse(row.options_json)) : null) : norm(row[col]);
          if (nv === ov || (nv === null && !rewrite)) continue;
          before[col] = row[col]; after[col] = nv;
        }
        if (rewrite) {
          // links to a common function / category described the OLD parameter: drop them (the function-map files link the new one)
          Object.assign(before, { common_function_id: row.common_function_id, category_id: row.category_id, equivalence: row.equivalence, equivalence_note: row.equivalence_note, importance: row.importance });
          Object.assign(after, { common_function_id: null, category_id: null, equivalence: null, equivalence_note: null, importance: rec.importance ?? row.importance });
        }
        if (Object.keys(after).length) {
          db.prepare(`UPDATE parameters SET ${Object.keys(after).map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(...Object.values(after), row.id);
          audit(db, 'parameter', row.id, 'edition_update', before, after);
          result.parameters!.refreshed = (result.parameters!.refreshed ?? 0) + 1;
        }
      }
    }
  }

  // ---- parameters: re-point the evidence of each one
  const evidence = db.prepare(
    `SELECT sr.id sr_id, p.id param_id, p.code, p.verification_status
       FROM evidence_records e JOIN source_references sr ON sr.id = e.source_reference_id JOIN parameters p ON p.id = e.entity_id
      WHERE e.entity_type = 'parameter' AND sr.revision_id = ?`,
  ).all(revisionId) as { sr_id: number; param_id: number; code: string; verification_status: string }[];
  const setSr = db.prepare('UPDATE source_references SET page_id = ?, page_index = ?, printed_page = ?, extracted_text = COALESCE(?, extracted_text), quote_match = ?, page_verified = 0 WHERE id = ?');
  const setPv = db.prepare("UPDATE parameters SET verification_status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?");
  const logV = db.prepare('INSERT INTO verification_records(entity_type, entity_id, action, from_status, to_status, note, user_id) VALUES (?,?,?,?,?,?,?)');
  const setStaged = db.prepare("UPDATE staged_records SET payload_json = json_set(payload_json, '$.page_index', ?, '$.printed_page', ?, '$.evidence_quote', COALESCE(?, json_extract(payload_json, '$.evidence_quote'))), quote_match = ? WHERE revision_id = ? AND record_type = 'parameter' AND json_extract(payload_json, '$.code') = ?");
  for (const e of evidence) {
    result.parameters!.total++;
    const rec = curParams.get(String(e.code).trim());
    const pg = rec?.page_index;
    let to: string;
    let note: string;
    if (rec && validPage(pg)) {
      const qm = matchQuote(textOf.get(pg), rec.evidence_quote);
      setSr.run(pageId.get(pg)!, pg, rec.printed_page ?? null, rec.evidence_quote ?? null, qm, e.sr_id);
      setStaged.run(pg, rec.printed_page ?? null, rec.evidence_quote ?? null, qm, revisionId, e.code);
      to = 'Unverified'; note = `manual PDF replaced: now cited on page ${pg}; re-verification pending`;
      result.parameters!.moved++;
    } else {
      setSr.run(null, null, null, null, 'not_found', e.sr_id);
      setStaged.run(null, null, null, 'not_found', revisionId, e.code);
      to = 'Requires Manual Verification'; note = 'manual PDF replaced: this edition does not contain this record';
      result.parameters!.flagged++;
    }
    if (e.verification_status !== to) {
      setPv.run(to, e.param_id);
      if (admin) logV.run('parameter', e.param_id, 'set_status', e.verification_status, to, note, admin.id);
    }
  }

  // ---- knowledge items (faults, warnings, wiring ...)
  const items = db.prepare('SELECT id, model_id, kind, code, title, verification_status, evidence_status FROM knowledge_items WHERE revision_id = ?').all(revisionId) as any[];
  db.prepare('DELETE FROM knowledge_item_pages WHERE revision_id = ?').run(revisionId); // rebuilt below + by `npm run topics:pages`
  const setKi = db.prepare("UPDATE knowledge_items SET code = ?, page_index = ?, printed_page = ?, section = COALESCE(?, section), evidence_quote = COALESCE(?, evidence_quote), quote_match = ?, evidence_status = ?, verification_status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?");
  const insKp = db.prepare("INSERT OR IGNORE INTO knowledge_item_pages(item_id, revision_id, page_index, printed_page, role) VALUES (?,?,?,?,'primary')");
  const taken = new Set(items.map((i) => `${i.model_id}|${kiKey(i.kind, i.code, i.title)}`));
  for (const it of items) {
    result.knowledge!.total++;
    let rec = curKi.get(kiKey(it.kind, it.code, it.title)) ?? curKiPrev.get(kiKey(it.kind, it.code, it.title));
    if (!rec) { const alt = curKiByTitle.get(`${it.kind}|${String(it.title).trim()}`); if (alt?.length === 1) rec = alt[0]; }
    const pg = rec?.page_index;
    let code: string | null = it.code;
    if (rec && (rec.code ?? null) !== (it.code ?? null)) {
      const newKey = `${it.model_id}|${kiKey(it.kind, rec.code, it.title)}`;
      if (!taken.has(newKey)) { taken.delete(`${it.model_id}|${kiKey(it.kind, it.code, it.title)}`); taken.add(newKey); code = rec.code ?? null; result.knowledge!.recoded++; }
    }
    if (rec && validPage(pg)) {
      const qm = matchQuote(textOf.get(pg), rec.evidence_quote);
      const ok = qm === 'exact' || qm === 'normalized';
      setKi.run(code, pg, rec.printed_page ?? null, rec.section ?? null, rec.evidence_quote ?? null, qm, ok ? 'Explicitly Documented' : 'Unverified', ok ? 'Unverified' : 'Requires Manual Verification', it.id);
      insKp.run(it.id, revisionId, pg, rec.printed_page ?? null);
      result.knowledge!.moved++;
    } else {
      setKi.run(code, null, null, null, null, 'not_found', 'Unverified', 'Requires Manual Verification', it.id);
      result.knowledge!.flagged++;
    }
  }

  // ---- annotations anchored on the old pages: keep when the text is still there, else move / flag for re-attachment
  const anchors = db.prepare('SELECT a.id, a.selected_text, a.document_page_id, a.start_offset, p.page_index FROM research_text_anchors a LEFT JOIN document_pages p ON p.id = a.document_page_id WHERE a.revision_id = ?').all(revisionId) as any[];
  const setA = db.prepare('UPDATE research_text_anchors SET document_page_id = ?, start_offset = ?, end_offset = ?, anchor_status = ? WHERE id = ?');
  for (const a of anchors) {
    result.anchors!.total++;
    const sel = String(a.selected_text ?? '');
    const here = a.page_index ? textOf.get(a.page_index) ?? '' : '';
    let at = sel && here ? here.indexOf(sel) : -1;
    if (at >= 0) { setA.run(a.document_page_id, at, at + sel.length, 'active', a.id); result.anchors!.kept++; continue; }
    const hits = sel ? pages.filter((p) => p.text.includes(sel)) : [];
    if (hits.length === 1) { at = hits[0].text.indexOf(sel); setA.run(pageId.get(hits[0].pageIndex)!, at, at + sel.length, 'active', a.id); result.anchors!.moved++; continue; }
    setA.run(a.page_index && textOf.has(a.page_index) ? a.document_page_id : null, null, null, 'requires_reattachment', a.id);
    result.anchors!.detached++;
  }
}

export async function replaceModelManual(db: DB, c: ReplaceCurated, opts: { dryRun?: boolean; log?: Log } = {}): Promise<ReplaceResult> {
  const log = opts.log ?? (() => {});
  const chk = checkReplace(db, c);
  if (chk.state !== 'replace') return { ok: chk.state === 'already_replaced' || chk.state === 'not_applicable', status: chk.state, detail: chk.detail, revisionId: chk.revisionId };
  const revisionId = chk.revisionId!;
  const abs = chk.newPdf!;
  const buf = fs.readFileSync(abs);
  const hash = sha256(buf);
  if (!/^%PDF-/.test(buf.subarray(0, 8).toString('latin1'))) return { ok: false, status: 'failed', detail: 'the new file is not a PDF', revisionId };
  if (!buf.subarray(Math.max(0, buf.length - 2048)).toString('latin1').includes('%%EOF')) return { ok: false, status: 'failed', detail: 'the new PDF has no %%EOF marker (incomplete copy?)', revisionId };

  log(`Reading ${slash(c.document_file)} (${buf.length} bytes)`);
  const { pages, ocr } = await readNewPages(abs, hash, log);
  const withText = pages.filter((p) => p.source !== 'none').length;
  if (!pages.length || withText < pages.length * 0.5) return { ok: false, status: 'failed', detail: `the new PDF has no usable text (${withText}/${pages.length} pages)`, revisionId };

  const rev = db.prepare('SELECT * FROM document_revisions WHERE id = ?').get(revisionId) as any;
  const oldPageCount = (db.prepare('SELECT COUNT(*) n FROM document_pages WHERE revision_id = ?').get(revisionId) as { n: number }).n;
  const result: ReplaceResult = {
    ok: true, status: opts.dryRun ? 'dry_run' : 'replaced', revisionId,
    pages: { old: oldPageCount, new: pages.length, ocr },
    parameters: { total: 0, moved: 0, flagged: 0 }, knowledge: { total: 0, moved: 0, flagged: 0, recoded: 0 }, anchors: { total: 0, kept: 0, moved: 0, detached: 0 }, filesRemoved: [],
  };


  const run = db.transaction(() => {
    // ---- pages: same rows (ids stay), new content; surplus rows are removed at the end
    const pageId = new Map<number, number>();
    const existing = new Map((db.prepare('SELECT id, page_index FROM document_pages WHERE revision_id = ?').all(revisionId) as { id: number; page_index: number }[]).map((r) => [r.page_index, r.id]));
    const upd = db.prepare('UPDATE document_pages SET text = ?, text_source = ?, ocr_confidence = ?, char_count = ?, width = ?, height = ?, printed_page = NULL, image_rel_path = NULL WHERE id = ?');
    const ins = db.prepare('INSERT INTO document_pages(revision_id, page_index, text, text_source, ocr_confidence, char_count, width, height, image_rel_path) VALUES (?,?,?,?,?,?,?,?,NULL)');
    for (const p of pages) {
      const id = existing.get(p.pageIndex);
      if (id) { upd.run(p.text || null, p.source, p.conf, p.text.length, p.width, p.height, id); pageId.set(p.pageIndex, id); }
      else pageId.set(p.pageIndex, Number(ins.run(revisionId, p.pageIndex, p.text || null, p.source, p.conf, p.text.length, p.width, p.height).lastInsertRowid));
    }

    syncRecords(db, c, revisionId, pages, pageId, result);


    // ---- surplus old pages (the new edition is shorter), then the revision / document rows
    const newIdx = new Set(pages.map((p) => p.pageIndex));
    for (const [pi, id] of existing) if (!newIdx.has(pi)) db.prepare('DELETE FROM document_pages WHERE id = ?').run(id);
    db.prepare(
      `UPDATE document_revisions SET revision_label = COALESCE(?, revision_label), source_rel_path = ?, original_filename = ?, file_format = 'pdf', mime = 'application/pdf', file_size = ?, sha256 = ?, page_count = ?, text_layer_pages = ?, ocr_status = ?, status = 'current' WHERE id = ?`,
    ).run(c.document_revision ?? null, slash(c.document_file), path.basename(abs), buf.length, hash, pages.length, withText, ocr ? 'completed' : 'not_needed', revisionId);
    if (c.document_title) db.prepare("UPDATE documents SET title = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(c.document_title, rev.document_id);
    audit(db, 'document', rev.document_id, 'replace_manual', { source_rel_path: rev.source_rel_path, sha256: rev.sha256, page_count: rev.page_count, revision_label: rev.revision_label }, { source_rel_path: slash(c.document_file), sha256: hash, page_count: pages.length, revision_label: c.document_revision ?? rev.revision_label, result });
  });

  if (opts.dryRun) {
    // a dry run still shows what would happen: run the transaction and roll it back
    try { db.transaction(() => { run(); throw new Error('__rollback__'); })(); } catch (e: any) { if (e?.message !== '__rollback__') return { ok: false, status: 'failed', detail: String(e?.message ?? e), revisionId }; }
    return result;
  }

  try {
    result.backup = createBackup(db, `replace-manual-${String((c as any)._file ?? 'manual').replace(/\.json$/i, '')}`).relPath;
    run();
  } catch (e: any) {
    return { ok: false, status: 'failed', detail: String(e?.message ?? e), revisionId, backup: result.backup ?? null };
  }

  // ---- files: searchable-text dump, page-image cache of the old file, and the old PDF itself (one PDF per model)
  try {
    fs.mkdirSync(storagePaths.extractedText(), { recursive: true });
    fs.writeFileSync(path.join(storagePaths.extractedText(), `rev-${revisionId}.txt`), pages.map((p) => `=== page ${p.pageIndex} [${p.source}] ===\n${p.text}`).join('\n\n'));
  } catch { /* the dump is a convenience copy */ }
  const manualsRoot = path.resolve(config.manualsDir);
  const oldAbs = path.resolve(config.root, c.replaces_document!.source_rel_path);
  const stillUsed = (db.prepare("SELECT COUNT(*) n FROM document_revisions WHERE lower(replace(source_rel_path, char(92), '/')) = ?").get(low(c.replaces_document!.source_rel_path)) as { n: number }).n;
  if (!stillUsed && oldAbs !== abs && oldAbs.startsWith(manualsRoot + path.sep) && fs.existsSync(oldAbs)) {
    try { fs.unlinkSync(oldAbs); result.filesRemoved!.push(slash(path.relative(config.root, oldAbs))); } catch (e: any) { log(`  could not remove the old PDF: ${e?.message}`); }
  }
  try {
    const oldKey = c.replaces_document?.sha256 ? `sha-${c.replaces_document.sha256.slice(0, 16)}` : null;
    const cache = oldKey ? path.join(storagePaths.pageImages(), oldKey) : null;
    if (cache && fs.existsSync(cache)) { fs.rmSync(cache, { recursive: true, force: true }); result.filesRemoved!.push(slash(path.relative(config.root, cache))); }
  } catch { /* cache only */ }
  return result;
}

/**
 * Re-applies the record mapping of the curated file to the pages already stored for the revision (no PDF needed). Use it after the
 * curated file was corrected following a swap; safe to repeat.
 */
export function syncManualRecords(db: DB, c: ReplaceCurated, opts: { dryRun?: boolean } = {}): ReplaceResult {
  const row = db.prepare("SELECT id FROM document_revisions WHERE lower(replace(source_rel_path, char(92), '/')) = ? ORDER BY id DESC LIMIT 1").get(low(c.document_file)) as { id: number } | undefined;
  if (!row) return { ok: false, status: 'not_applicable', detail: 'the curated PDF is not the source of any revision (run manual:replace first)' };
  const pageRows = db.prepare('SELECT id, page_index, text FROM document_pages WHERE revision_id = ?').all(row.id) as { id: number; page_index: number; text: string | null }[];
  const pages = pageRows.map((p) => ({ pageIndex: p.page_index, text: p.text ?? '' }));
  const pageId = new Map(pageRows.map((p) => [p.page_index, p.id]));
  const result: ReplaceResult = { ok: true, status: opts.dryRun ? 'dry_run' : 'replaced', revisionId: row.id, parameters: { total: 0, moved: 0, flagged: 0 }, knowledge: { total: 0, moved: 0, flagged: 0, recoded: 0 }, anchors: { total: 0, kept: 0, moved: 0, detached: 0 } };
  const tx = db.transaction(() => { syncRecords(db, c, row.id, pages, pageId, result); if (opts.dryRun) throw new Error('__rollback__'); });
  try {
    if (!opts.dryRun) result.backup = createBackup(db, `sync-manual-${String((c as any)._file ?? 'manual').replace(/\.json$/i, '')}`).relPath;
    tx();
  } catch (e: any) { if (e?.message !== '__rollback__') return { ok: false, status: 'failed', detail: String(e?.message ?? e), revisionId: row.id }; }
  return result;
}
