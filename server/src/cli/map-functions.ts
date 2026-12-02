/**
 * Link the parameters / Modbus registers of an already imported model to the common functions
 * (which also puts them into the category menus: Basic Parameters, Frequency Configuration, ...).
 *
 *   npx tsx server/src/cli/map-functions.ts --list-functions
 *   npx tsx server/src/cli/map-functions.ts --dump "WJ200" --out jobs.json   # parameters/registers of a model, for the extraction work
 *   npx tsx server/src/cli/map-functions.ts data/function-maps/hitachi-wj200.json            # dry run: validates, shows counts
 *   npx tsx server/src/cli/map-functions.ts data/function-maps/hitachi-wj200.json --apply    # writes (audited)
 *
 * Map file (the model is found by brand + model NAME, so the same file works on the server, where ids differ):
 *   { "brand": "Hitachi", "model": "WJ200",
 *     "parameters": [ { "code": "A003", "common_function": "base-frequency", "equivalence": "Exact Equivalent", "equivalence_note": null } ],
 *     "registers":  [ { "address": "0001h", "common_function": "reg-control-word" } ] }
 *
 * Only common_function_id, category_id (taken from the function), equivalence and equivalence_note are written.
 * Technical values, evidence and verification status are never touched. Existing links are kept unless --overwrite is given.
 */
import fs from 'node:fs';
import { bootstrap } from '../bootstrap.js';
import { getDb } from '../db/index.js';
import { applyFunctionMapFile } from '../db/data-ops.js';

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };

await bootstrap(() => {});
const db = getDb();

if (flag('--list-functions')) {
  const rows = db.prepare('SELECT f.slug, f.name, c.slug cat FROM common_functions f JOIN categories c ON c.id = f.category_id ORDER BY c.id, f.id').all() as any[];
  console.log(rows.map((r) => `${r.cat}\t${r.slug}\t${r.name}`).join('\n'));
  process.exit(0);
}

const findModel = (brand: string | null, name: string) => {
  const rows = db.prepare('SELECT m.id, m.name, b.name brand FROM models m JOIN brands b ON b.id = m.brand_id WHERE lower(m.name) = lower(?) OR lower(m.name) LIKE lower(?)').all(name, `${name} %`) as any[];
  const hit = brand ? rows.filter((r) => r.brand.toLowerCase() === brand.toLowerCase()) : rows;
  if (hit.length !== 1) throw new Error(`model "${brand ?? ''} ${name}" matched ${hit.length} models: ${hit.map((r) => `${r.brand} ${r.name}`).join('; ') || 'none'}`);
  return hit[0] as { id: number; name: string; brand: string };
};

const dump = opt('--dump');
if (dump) {
  const m = findModel(opt('--brand') ?? null, dump);
  const params = db.prepare(`SELECT p.code, p.name, p.description_en description, p.unit, p.default_value, p.min_value, p.max_value, p.options_json, p.param_group, p.setting_conditions, f.slug current_function
    FROM parameters p LEFT JOIN common_functions f ON f.id = p.common_function_id WHERE p.model_id = ? AND p.is_demo = 0 ORDER BY p.id`).all(m.id);
  const regs = db.prepare(`SELECT r.original_address address, r.name, r.description, r.access, f.slug current_function FROM modbus_registers r LEFT JOIN common_functions f ON f.id = r.common_function_id WHERE r.model_id = ? AND r.is_demo = 0 ORDER BY r.id`).all(m.id);
  const out = { brand: m.brand, model: m.name, parameters: params, registers: regs };
  const file = opt('--out');
  if (file) { fs.writeFileSync(file, JSON.stringify(out, null, 1)); console.log(`${m.brand} ${m.name}: ${params.length} parameters, ${regs.length} registers -> ${file}`); } else console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const mapFile = argv.find((a) => a.endsWith('.json'));
if (!mapFile) { console.error('usage: map-functions.ts <map.json> [--apply] [--overwrite] | --dump "<model>" [--brand B] [--out file] | --list-functions'); process.exit(1); }
const apply = flag('--apply');
const rep = applyFunctionMapFile(db, mapFile, { apply, overwrite: flag('--overwrite') });
const problems: string[] = rep.problems ?? [];
console.log(JSON.stringify({ mode: apply ? 'APPLIED' : 'dry run (add --apply to write)', ...rep, problems: problems.slice(0, 60), problemCount: problems.length }, null, 2));
process.exit(rep.status !== 'ok' || problems.length ? 2 : 0);
