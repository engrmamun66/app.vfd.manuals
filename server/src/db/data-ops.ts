/**
 * Data operations that run inside migrations (and from the CLI tools): they take the DB as a parameter, never use the
 * singleton, never throw for "nothing to do" cases (model not on this server, user data in the way, ...) - they report and skip,
 * so a migration can never block the server start because of data.
 */
import fs from 'node:fs';
import type Database from 'better-sqlite3';

type DB = Database.Database;

const EQUIV = ['Exact Equivalent', 'Functionally Similar', 'Partially Equivalent', 'Insufficient Documentation'];
const jsonOrNull = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));
const audit = (db: DB, entityType: string, entityId: number | null, operation: string, previous: unknown, next: unknown, source: string) =>
  db.prepare('INSERT INTO audit_log(entity_type, entity_id, operation, previous_json, new_json, source, import_job_id, user_id, approval_status) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(entityType, entityId, operation, jsonOrNull(previous), jsonOrNull(next), source, null, null, null);
const count = (db: DB, sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n;
const inList = (a: number[]) => (a.length ? a.join(',') : 'NULL');

export function findModel(db: DB, brand: string | null | undefined, name: string): { id: number; name: string; brand_id: number; brand: string }[] {
  const rows = db.prepare('SELECT m.id, m.name, m.brand_id, b.name brand FROM models m JOIN brands b ON b.id = m.brand_id WHERE lower(m.name) = lower(?) OR lower(m.name) LIKE lower(?)').all(name, `${name} %`) as any[];
  return brand ? rows.filter((r) => r.brand.toLowerCase() === brand.toLowerCase()) : rows;
}

// ---------------------------------------------------------------- function mapping
export interface FunctionMap {
  brand?: string | null;
  model: string;
  parameters?: { code: string; common_function: string; equivalence: string; equivalence_note?: string | null }[];
  registers?: { address: string; common_function: string }[];
}

/** Links parameters / registers of one model to common functions (and so to the category menus). Existing links stay unless overwrite. */
export function applyFunctionMap(db: DB, map: FunctionMap, o: { apply: boolean; overwrite?: boolean; source: string }) {
  const found = findModel(db, map.brand, String(map.model));
  const rep: any = { model: `${map.brand ?? ''} ${map.model}`.trim(), status: 'ok', parameters: { listed: 0, linked: 0, kept: 0, missing: 0 }, registers: { listed: 0, linked: 0, kept: 0, missing: 0 }, byFunction: {} as Record<string, number>, problems: [] as string[] };
  if (found.length !== 1) { rep.status = found.length === 0 ? 'model_not_found' : 'model_ambiguous'; return rep; }
  const model = found[0];
  const fn = new Map((db.prepare('SELECT id, slug, category_id FROM common_functions').all() as any[]).map((f) => [f.slug, f]));
  const seen = new Set<string>();
  for (const e of map.parameters ?? []) {
    rep.parameters.listed++;
    const f = fn.get(e.common_function);
    if (!f) { rep.problems.push(`parameter ${e.code}: unknown common_function "${e.common_function}"`); continue; }
    if (!EQUIV.includes(e.equivalence)) { rep.problems.push(`parameter ${e.code}: equivalence must be one of ${EQUIV.join(' | ')}`); continue; }
    if (e.equivalence !== 'Exact Equivalent' && !e.equivalence_note) { rep.problems.push(`parameter ${e.code}: equivalence_note is required when equivalence is not Exact Equivalent`); continue; }
    if (seen.has(`p:${e.code}`)) { rep.problems.push(`parameter ${e.code}: listed twice`); continue; }
    seen.add(`p:${e.code}`);
    const row = db.prepare('SELECT id, common_function_id, category_id, equivalence FROM parameters WHERE model_id = ? AND code = ?').get(model.id, e.code) as any;
    if (!row) { rep.parameters.missing++; rep.problems.push(`parameter ${e.code}: not found in ${rep.model}`); continue; }
    if (row.common_function_id && !o.overwrite) { rep.parameters.kept++; continue; }
    if (o.apply) {
      db.prepare("UPDATE parameters SET common_function_id = ?, category_id = ?, equivalence = ?, equivalence_note = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(f.id, f.category_id, e.equivalence, e.equivalence_note ?? null, row.id);
      audit(db, 'parameter', row.id, 'map_common_function', { common_function_id: row.common_function_id, category_id: row.category_id, equivalence: row.equivalence }, { common_function_id: f.id, category_id: f.category_id, equivalence: e.equivalence }, o.source);
    }
    rep.parameters.linked++;
    rep.byFunction[e.common_function] = (rep.byFunction[e.common_function] ?? 0) + 1;
  }
  for (const e of map.registers ?? []) {
    rep.registers.listed++;
    const f = fn.get(e.common_function);
    if (!f) { rep.problems.push(`register ${e.address}: unknown common_function "${e.common_function}"`); continue; }
    const rows = db.prepare('SELECT id, common_function_id FROM modbus_registers WHERE model_id = ? AND original_address = ?').all(model.id, e.address) as any[];
    if (!rows.length) { rep.registers.missing++; rep.problems.push(`register ${e.address}: not found in ${rep.model}`); continue; }
    for (const row of rows) {
      if (row.common_function_id && !o.overwrite) { rep.registers.kept++; continue; }
      if (o.apply) {
        db.prepare("UPDATE modbus_registers SET common_function_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(f.id, row.id);
        audit(db, 'modbus_register', row.id, 'map_common_function', { common_function_id: row.common_function_id }, { common_function_id: f.id }, o.source);
      }
      rep.registers.linked++;
    }
  }
  return rep;
}

/** Same, reading a map file (data/function-maps/*.json). A missing / unreadable file is reported, never thrown. */
export function applyFunctionMapFile(db: DB, file: string, o: { apply: boolean; overwrite?: boolean }) {
  let map: FunctionMap;
  try { map = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e: any) { return { model: file, status: 'file_unreadable', problems: [String(e.message)] } as any; }
  return applyFunctionMap(db, map, { ...o, source: `function-map:${file.split(/[\\/]/).pop()}` });
}

// ---------------------------------------------------------------- remove a manual
/**
 * Removes a model with its manual(s): pages, revisions, knowledge items, links, display settings.
 * Refuses (status 'refused', nothing removed) when the model has parameters / registers, or when users have bookmarks / annotations on it
 * (unless includeUserData). A manual also linked to another model is only unlinked. The brand goes only when nothing else uses it.
 */
export function removeModelManual(db: DB, o: { brand?: string | null; model: string; apply: boolean; includeUserData?: boolean; source: string }) {
  const found = findModel(db, o.brand, o.model).filter((r) => r.name.toLowerCase() === o.model.toLowerCase());
  const rep: any = { model: `${o.brand ?? ''} ${o.model}`.trim(), status: 'ok' };
  if (found.length !== 1) { rep.status = found.length === 0 ? 'model_not_found' : 'model_ambiguous'; return rep; }
  const m = found[0];
  const params = count(db, 'SELECT COUNT(*) n FROM parameters WHERE model_id = ?', m.id);
  const regs = count(db, 'SELECT COUNT(*) n FROM modbus_registers WHERE model_id = ?', m.id);
  if (params || regs) return { ...rep, status: 'refused', reason: `${m.brand} ${m.name} has ${params} parameters and ${regs} Modbus registers; only models without technical records can be removed` };

  const docIds = (db.prepare('SELECT document_id FROM document_models WHERE model_id = ?').all(m.id) as any[]).map((r) => r.document_id as number);
  const delDocs = docIds.filter((d) => count(db, 'SELECT COUNT(*) n FROM document_models WHERE document_id = ? AND model_id <> ?', d, m.id) === 0);
  const revIds = delDocs.flatMap((d) => (db.prepare('SELECT id FROM document_revisions WHERE document_id = ?').all(d) as any[]).map((r) => r.id as number));
  const counts = {
    knowledge_items: count(db, `SELECT COUNT(*) n FROM knowledge_items WHERE model_id = ? OR revision_id IN (${inList(revIds)})`, m.id),
    document_pages: count(db, `SELECT COUNT(*) n FROM document_pages WHERE revision_id IN (${inList(revIds)})`),
    revisions: revIds.length,
    documents_deleted: delDocs.length,
    documents_only_unlinked: docIds.length - delDocs.length,
  };
  const user = {
    research_bookmarks: count(db, 'SELECT COUNT(*) n FROM research_bookmarks WHERE model_id = ?', m.id),
    research_text_anchors: count(db, `SELECT COUNT(*) n FROM research_text_anchors WHERE model_id = ? OR document_id IN (${inList(delDocs)}) OR revision_id IN (${inList(revIds)})`, m.id),
  };
  Object.assign(rep, { remove: counts, user_data_pointing_here: user });
  if ((user.research_bookmarks || user.research_text_anchors) && !o.includeUserData) return { ...rep, status: 'refused', reason: 'users have bookmarks / annotations on this model or manual; nothing removed' };
  if (!o.apply) return rep;

  if (o.includeUserData) {
    db.prepare(`DELETE FROM research_text_anchors WHERE model_id = ? OR document_id IN (${inList(delDocs)}) OR revision_id IN (${inList(revIds)})`).run(m.id);
    db.prepare('DELETE FROM research_bookmarks WHERE model_id = ?').run(m.id);
  }
  db.prepare(`DELETE FROM knowledge_item_pages WHERE revision_id IN (${inList(revIds)}) OR item_id IN (SELECT id FROM knowledge_items WHERE model_id = ?)`).run(m.id);
  db.prepare(`DELETE FROM knowledge_items WHERE model_id = ? OR revision_id IN (${inList(revIds)})`).run(m.id);
  db.prepare(`DELETE FROM source_references WHERE revision_id IN (${inList(revIds)})`).run();
  db.prepare(`DELETE FROM staged_records WHERE revision_id IN (${inList(revIds)})`).run();
  db.prepare(`DELETE FROM document_pages WHERE revision_id IN (${inList(revIds)})`).run();
  db.prepare(`DELETE FROM document_revisions WHERE id IN (${inList(revIds)})`).run();
  db.prepare('DELETE FROM document_models WHERE model_id = ?').run(m.id);
  db.prepare(`DELETE FROM documents WHERE id IN (${inList(delDocs)})`).run();
  db.prepare("DELETE FROM content_display WHERE entity_type = 'model' AND entity_id = ?").run(m.id);
  db.prepare(`DELETE FROM content_display WHERE entity_type = 'document' AND entity_id IN (${inList(delDocs)})`).run();
  db.prepare('DELETE FROM models WHERE id = ?').run(m.id);
  const brandLeft = count(db, 'SELECT COUNT(*) n FROM models WHERE brand_id = ?', m.brand_id) + count(db, 'SELECT COUNT(*) n FROM documents WHERE brand_id = ?', m.brand_id)
    + count(db, 'SELECT COUNT(*) n FROM research_bookmarks WHERE brand_id = ?', m.brand_id) + count(db, 'SELECT COUNT(*) n FROM research_text_anchors WHERE brand_id = ?', m.brand_id);
  if (brandLeft === 0) {
    db.prepare("DELETE FROM content_display WHERE entity_type = 'brand' AND entity_id = ?").run(m.brand_id);
    db.prepare('DELETE FROM brands WHERE id = ?').run(m.brand_id);
    rep.brand_removed = m.brand;
  }
  audit(db, 'model', m.id, 'remove_manual', { brand: m.brand, model: m.name, counts }, null, o.source);
  rep.status = 'removed';
  return rep;
}
