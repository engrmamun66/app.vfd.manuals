/**
 * Replaces the source PDF of an already imported manual by the newer / more complete edition its curated file declares
 * (document_file = new PDF, replaces_document = the old one). One PDF per model; every record is re-pointed to the new pages.
 *
 *   npm run manual:replace -- omron-v1000-cimr-vza.json --dry-run     # shows what would change, rolls back
 *   npm run manual:replace -- omron-v1000-cimr-vza.json               # backup, swap, remove the old PDF
 *   npm run manual:replace -- omron-v1000-cimr-vza.json --sync        # PDF already swapped: only re-apply the record mapping (curated file corrected later)
 *
 * Afterwards run: import:manual "<document_file>" (stages the new registers), approve:all, verify:records --apply, topics:pages --apply
 * (the data-task runner does all of it on the server). Prints JSON on stdout.
 */
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { loadCurated, replaceModelManual, syncManualRecords } from '../services/replace-manual.js';
import { shutdownOcr } from '../services/ingestion/ocr.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run manual:replace -- <curated file name> [--dry-run]');
  process.exit(2);
}
await bootstrap(() => {});
const dryRun = args.includes('--dry-run');
const r = args.includes('--sync')
  ? syncManualRecords(getDb(), loadCurated(file), { dryRun })
  : await replaceModelManual(getDb(), loadCurated(file), { dryRun, log: (m) => console.error(m) });
await shutdownOcr();
console.log(JSON.stringify(r, null, 2));
process.exit(r.ok ? 0 : 1);
