/**
 * Remove an imported model together with its manual(s): pages, revisions, knowledge items, links, display settings.
 * Used to take back a wrong / incomplete import so the manual can be imported again with the skill.
 *
 *   npx tsx server/src/cli/remove-manual.ts --model "FR-E800" [--brand "Mitsubishi Electric"]            # dry run: shows what would go
 *   npx tsx server/src/cli/remove-manual.ts --model "FR-E800" [--brand "..."] --apply                     # removes (audited)
 *
 * The model is found by NAME (and brand), so the same command works on the server where ids differ.
 * Safety rules:
 *  - a model that has parameters or Modbus registers is NOT removed (those have many dependent records); the tool stops and says so;
 *  - user data (research bookmarks, annotations) that points to the model / manual is never deleted silently:
 *    the tool stops and reports the counts; add --include-user-data only when the owner has decided that those must go too;
 *  - a manual that is also linked to ANOTHER model is only unlinked from this one, not deleted;
 *  - the brand is removed only when it has no other model and no other document;
 *  - the PDF files in vfd-manuals/ and the curated JSON files are not touched.
 * Run `npm run backup` first.
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { audit } from '../lib/audit.js';

const argv = process.argv.slice(2);
const opt = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const apply = argv.includes('--apply');
const includeUserData = argv.includes('--include-user-data');
const modelName = opt('--model');
const brandName = opt('--brand');
if (!modelName) { console.error('usage: remove-manual.ts --model "<model name>" [--brand "<brand>"] [--apply] [--include-user-data]'); process.exit(1); }

await bootstrap(() => {});
const db = getDb();
const n = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n;

const found = db.prepare('SELECT m.id, m.name, m.brand_id, b.name brand FROM models m JOIN brands b ON b.id = m.brand_id WHERE lower(m.name) = lower(?)').all(modelName) as any[];
const hit = brandName ? found.filter((r) => r.brand.toLowerCase() === brandName.toLowerCase()) : found;
if (hit.length !== 1) { console.error(`model "${brandName ?? ''} ${modelName}" matched ${hit.length} models: ${hit.map((r) => `${r.brand} ${r.name}`).join('; ') || 'none (nothing to remove)'}`); process.exit(hit.length === 0 ? 0 : 1); }
const m = hit[0] as { id: number; name: string; brand_id: number; brand: string };

const params = n('SELECT COUNT(*) n FROM parameters WHERE model_id = ?', m.id);
const regs = n('SELECT COUNT(*) n FROM modbus_registers WHERE model_id = ?', m.id);
if (params || regs) {
  console.error(JSON.stringify({ refused: `${m.brand} ${m.name} has ${params} parameters and ${regs} Modbus registers. This tool removes only models without technical records (they have many dependent records).` }, null, 2));
  process.exit(2);
}

const docIds = (db.prepare('SELECT document_id FROM document_models WHERE model_id = ?').all(m.id) as any[]).map((r) => r.document_id as number);
const delDocs = docIds.filter((d) => n('SELECT COUNT(*) n FROM document_models WHERE document_id = ? AND model_id <> ?', d, m.id) === 0);
const keepDocs = docIds.filter((d) => !delDocs.includes(d));
const revIds = delDocs.flatMap((d) => (db.prepare('SELECT id FROM document_revisions WHERE document_id = ?').all(d) as any[]).map((r) => r.id as number));
const inList = (a: number[]) => (a.length ? a.join(',') : 'NULL');

const counts = {
  knowledge_items: n(`SELECT COUNT(*) n FROM knowledge_items WHERE model_id = ? OR revision_id IN (${inList(revIds)})`, m.id),
  document_pages: n(`SELECT COUNT(*) n FROM document_pages WHERE revision_id IN (${inList(revIds)})`),
  revisions: revIds.length,
  documents_deleted: delDocs.length,
  documents_only_unlinked: keepDocs.length,
  source_references: n(`SELECT COUNT(*) n FROM source_references WHERE revision_id IN (${inList(revIds)})`),
  staged_records: n(`SELECT COUNT(*) n FROM staged_records WHERE revision_id IN (${inList(revIds)})`),
};
const user = {
  research_bookmarks: n('SELECT COUNT(*) n FROM research_bookmarks WHERE model_id = ?', m.id),
  research_text_anchors: n(`SELECT COUNT(*) n FROM research_text_anchors WHERE model_id = ? OR document_id IN (${inList(delDocs)}) OR revision_id IN (${inList(revIds)})`, m.id),
};
const report: Record<string, unknown> = { mode: apply ? 'APPLY' : 'dry run (add --apply to remove)', model: `${m.brand} ${m.name}`, remove: counts, user_data_pointing_here: user };

if ((user.research_bookmarks || user.research_text_anchors) && !includeUserData) {
  console.log(JSON.stringify({ ...report, refused: 'Users have bookmarks / annotations on this model or manual. Nothing was removed. Decide with the owner; --include-user-data deletes them too.' }, null, 2));
  process.exit(2);
}
if (!apply) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

const admin = db.prepare("SELECT id FROM users WHERE role='super_admin' ORDER BY id LIMIT 1").get() as { id: number };
const run = db.transaction(() => {
  if (includeUserData) {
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
  const brandLeft = n('SELECT COUNT(*) n FROM models WHERE brand_id = ?', m.brand_id) + n('SELECT COUNT(*) n FROM documents WHERE brand_id = ?', m.brand_id) + n('SELECT COUNT(*) n FROM research_bookmarks WHERE brand_id = ?', m.brand_id) + n('SELECT COUNT(*) n FROM research_text_anchors WHERE brand_id = ?', m.brand_id);
  if (brandLeft === 0) {
    db.prepare("DELETE FROM content_display WHERE entity_type = 'brand' AND entity_id = ?").run(m.brand_id);
    db.prepare('DELETE FROM brands WHERE id = ?').run(m.brand_id);
    report.brand_removed = m.brand;
  }
  audit({ entityType: 'model', entityId: m.id, operation: 'remove_manual', previous: { brand: m.brand, model: m.name, counts }, next: null, userId: admin.id, source: 'cli:remove-manual' });
});
run();
console.log(JSON.stringify({ ...report, done: true }, null, 2));
process.exit(0);
