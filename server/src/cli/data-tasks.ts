/**
 * Runs the data tasks (manual imports from curated files + PDFs, then function maps) by hand. The server runs them by itself after start.
 *
 *   npm run data:tasks                 # run pending tasks now
 *   npm run data:tasks -- --dry-run    # only list what would happen
 *   npm run data:tasks -- --retry      # run failed tasks again
 *   npm run data:tasks -- --status     # show the ledger (table data_tasks)
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { runDataTasks } from '../services/data-tasks.js';

const argv = process.argv.slice(2);
await bootstrap(() => {});
const db = getDb();
if (argv.includes('--status')) {
  console.log(JSON.stringify(db.prepare('SELECT name, status, detail, started_at, finished_at FROM data_tasks ORDER BY name').all(), null, 2));
  process.exit(0);
}
const res = await runDataTasks(db, { retryFailed: argv.includes('--retry'), dryRun: argv.includes('--dry-run') });
console.log(JSON.stringify(res, null, 2));
process.exit(res.some((r) => r.status === 'failed') ? 2 : 0);
