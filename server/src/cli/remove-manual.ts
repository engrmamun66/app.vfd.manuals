/**
 * Remove an imported model together with its manual(s): pages, revisions, knowledge items, links, display settings.
 * Used to take back a wrong / incomplete import so the manual can be imported again with the skill.
 *
 *   npx tsx server/src/cli/remove-manual.ts --model "FR-E800" [--brand "Mitsubishi Electric"]            # dry run: shows what would go
 *   npx tsx server/src/cli/remove-manual.ts --model "FR-E800" [--brand "..."] --apply                     # removes (audited)
 *
 * Normally a removal is a MIGRATION (server/src/db/migrations.ts, helper removeModelManual in db/data-ops.ts), so the server does it
 * by itself on the next start, after an automatic backup. This CLI is for a dry run on the local DB first, or for a one-off use.
 * Safety rules (same code as the migration):
 *  - a model that has parameters or Modbus registers is NOT removed;
 *  - bookmarks / annotations of users on the model or manual stop the removal (--include-user-data only on the owner's decision);
 *  - a manual that is also linked to ANOTHER model is only unlinked; the brand goes only when nothing else uses it;
 *  - PDF files in vfd-manuals/ and curated JSON files are not touched.
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { removeModelManual } from '../db/data-ops.js';

const argv = process.argv.slice(2);
const opt = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const model = opt('--model');
if (!model) { console.error('usage: remove-manual.ts --model "<model name>" [--brand "<brand>"] [--apply] [--include-user-data]'); process.exit(1); }
await bootstrap(() => {});
const db = getDb();
const apply = argv.includes('--apply');
const run = db.transaction(() => removeModelManual(db, { brand: opt('--brand'), model, apply, includeUserData: argv.includes('--include-user-data'), source: 'cli:remove-manual' }));
const rep = run();
console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'dry run (add --apply to remove)', ...rep }, null, 2));
process.exit(rep.status === 'refused' || rep.status === 'model_ambiguous' ? 2 : 0);
