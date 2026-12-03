/**
 * Runs the data tasks (manual imports from curated files + PDFs, then function maps) by hand. The server runs them by itself after start.
 *
 *   npm run data:tasks                 # run pending tasks now
 *   npm run data:tasks -- --dry-run    # only list what would happen
 *   npm run data:tasks -- --retry      # run failed tasks again
 *   npm run data:tasks -- --status     # not finished tasks (waiting_for_pdf = upload the PDF to that path), done / failed rows, count of already present manuals
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { runDataTasks } from '../services/data-tasks.js';

const argv = process.argv.slice(2);
await bootstrap(() => {});
const db = getDb();
if (argv.includes('--status')) {
  const ledger = db.prepare('SELECT name, status, detail, started_at, finished_at FROM data_tasks ORDER BY name').all() as { name: string; status: string }[];
  const pending = (await runDataTasks(db, { dryRun: true })).filter((r) => r.status !== 'already_present');
  console.log(JSON.stringify({ not_finished: pending, ledger: ledger.filter((r) => r.status !== 'already_present'), already_present: ledger.filter((r) => r.status === 'already_present').length }, null, 2));
  process.exit(0);
}
const res = await runDataTasks(db, { retryFailed: argv.includes('--retry'), dryRun: argv.includes('--dry-run') });
console.log(JSON.stringify(res, null, 2));
process.exit(res.some((r) => r.status === 'failed') ? 2 : 0);
