---
name: map-vfd-functions
description: Link the parameters (and Modbus registers) of an ALREADY IMPORTED VFD model to the common functions, so they appear in the category menus (Basic Parameters, Frequency Configuration, Acceleration & Deceleration, Operation & Command Control, Protection, I/O, Modbus, ...). Use when a model's parameters are missing from those sidebar menus. Takes one argument - the model name (optionally with the brand).
argument-hint: <model name> [brand]   e.g.  WJ200   or   "Unidrive SPM" Emerson
---

# Map an imported model's parameters to common functions

**Input (dynamic): `model`** = `$ARGUMENTS` — the model name as shown in the app (for example `WJ200`, `Unidrive SPM`, `AC300`). An optional second word/phrase is the brand (needed only when two brands have a model with the same name).
If `$ARGUMENTS` is empty, ask the user which model and stop.

Why this exists: the category menus (Basic Parameters, Frequency Configuration, ...) are built from the **common function** link of each parameter. A model imported by `import-new-vfd-manual` has `common_function = null` on every parameter, so it shows nothing in those menus (it is still in "All Parameters"). This skill adds the links afterwards, from the manual text.

Project root: the VFD Knowledge Base repo. Put scratch files in the session scratchpad directory, never in the project (except the final map file).

## Non-negotiable rules

1. **100 % manual-based.** Link a parameter only when its name / description / options (all copied from the manual) clearly say it IS that function. Not sure → leave it out (no entry). A missing link is fine; a wrong link is not.
2. **Never use outside knowledge** about the product. Do not infer from the parameter code alone.
3. **Non-destructive.** The tool only writes `common_function_id`, `category_id`, `equivalence`, `equivalence_note`. It never changes technical values, evidence or verification status, and it keeps links that already exist (no `--overwrite` unless the user asks).
4. **The server database is never replaced.** The result is a map file in git plus a **migration** (step 7): the server applies it by itself on the next start, after an automatic backup.
5. Do not use the Workflow tool (only when the user explicitly asks for multi-agent orchestration). Use the Agent tool for batches.

## Step 1 — Find the model and dump its records

```bash
npm run -s map:functions -- --dump "<model>" [--brand "<Brand>"] --out "<scratchpad>/job.json"
npm run -s map:functions -- --list-functions > "<scratchpad>/functions.txt"
```

`job.json` holds the brand, the exact model name, every parameter (`code, name, description, unit, default_value, min_value, max_value, options_json, param_group, setting_conditions, current_function`) and every Modbus register (`address, name, description, access, current_function`). `functions.txt` lists the ~88 allowed functions as `category <TAB> slug <TAB> name`.
If the dump says the model matched 0 or several models, fix the name / add `--brand`.
Skip entries whose `current_function` is already set (they stay as they are).

## Step 2 — Decide the links

For each parameter without a link, pick **at most one** function slug from `functions.txt`, or none.

What counts as a match (examples of the kind of reasoning, not a code list):
- the manual's name/description says "maximum frequency" → `maximum-frequency`;
- "acceleration time 1" → `acceleration-time-1`; "acceleration time 2" → `acceleration-time-2`;
- "frequency reference selection / source" → `frequency-source`; "run command source" → `command-source`;
- motor nameplate items (rated voltage, current, frequency, power, speed, poles, power factor, no-load current) → the `basic-parameters/*` functions;
- each of several steps of one function (multi-speed 1..15, skip frequency 1..3, jog) → the same slug on every one of them;
- communication setup (address, baud rate, parity, timeout, loss action) → the `modbus-rs485/*` functions.
Many parameters of a model (advanced tuning, manufacturer parameters, monitors, counters) will have **no** match. That is expected: most large models end up with only 15–40 % linked.

`equivalence` (required for every link), judged against the function's name, from the manual text:
- `Exact Equivalent` — the manual describes exactly this function;
- `Functionally Similar` — same purpose, behaviour/range/options differ (say how in `equivalence_note`);
- `Partially Equivalent` — covers only part of the function (say which part);
- `Insufficient Documentation` — the manual text is too thin to be sure.
`equivalence_note` is **required** whenever it is not `Exact Equivalent`; otherwise `null`. Write it from the manual's wording only.

Registers: link only to the `reg-*` functions (control word, frequency command, status word, output frequency/current/voltage, DC bus voltage, fault code, parameter access rule), only when the register name in the manual says so.

If the model has more than ~150 unlinked parameters, split `job.json` into chunks of about 120 parameters (cut at menu / group boundaries, using `param_group`, so one agent sees related parameters) and give each chunk to one Agent (Sonnet, at most 20 at once). **Write the brief file (`brief.md` in the scratchpad: rules, equivalence meanings, output format, path of `functions.txt`, manual `revision_id`) BEFORE launching any agent**, and give each agent only the paths of `brief.md`, its chunk and its output file. After the agents finish, check that every expected `map_<n>.json` exists and is valid JSON; an agent that reports a missing brief or file must be re-run. Brief each agent with: these rules, `functions.txt`, its chunk file, the equivalence meanings, the output format below, and that it may read the manual page text read-only (`document_pages`, table `revision_id/page_index/text`, via `better-sqlite3` with `{readonly:true}`) when a description is unclear. Each agent writes `<scratchpad>/map_<n>.json` = `{"parameters":[...],"registers":[...]}` and reports counts. Smaller models: do it yourself in one pass.

Output format of an entry:
```json
{ "code": "A003", "common_function": "base-frequency", "equivalence": "Exact Equivalent", "equivalence_note": null }
{ "address": "0001h", "common_function": "reg-control-word" }
```

## Step 3 — Write the map file

Merge all chunks (no duplicate codes) into `data/function-maps/<brand-slug>-<model-slug>.json` (lower case, spaces → `-`, e.g. `hitachi-wj200.json`). Do not overwrite another model's file.

```json
{ "brand": "<Brand as in the app>", "model": "<model name as in the app>", "parameters": [ ... ], "registers": [ ... ] }
```

## Step 4 — Dry run (loop until clean)

```bash
npm run -s map:functions -- data/function-maps/<file>.json
```

Fix every line in `problems` (unknown slug, missing equivalence note, code not found, duplicate). Review `byFunction`: a function holding a suspiciously large number of parameters usually means over-matching; correct it.

## Step 5 — Apply locally

```bash
npm run backup
npm run -s map:functions -- data/function-maps/<file>.json --apply
```

Every change is written to the audit log. No restart needed; refresh the page.

## Step 6 — Check

Count the model's parameters per category and make sure the menus fill in:

```bash
node -e "const D=require('better-sqlite3');const d=new D('database/vfd-knowledge.db',{readonly:true});console.log(d.prepare(\"SELECT c.name cat, COUNT(*) n FROM parameters p JOIN models m ON m.id=p.model_id LEFT JOIN categories c ON c.id=p.category_id WHERE m.name LIKE ? GROUP BY c.id ORDER BY c.id\").all('<model>%'))"
```

## Step 7 — Migration (this is how production gets it)

Every data operation goes in as a migration, not as a hand-typed server command. Add ONE entry at the END of the `migrations` array in `server/src/db/migrations.ts` (next free `version`, never edit an applied one). Reuse the helper `mapFunctions` that is already defined there; one migration may list several map files:

```ts
  {
    version: <next>,
    name: 'function_maps_<brand>_<model>',
    sql: '',
    run: mapFunctions('<brand-slug>-<model-slug>.json'),
  },
```

Rules for the migration:
- It only reads `data/function-maps/<file>` (committed to git) and runs the same code as `npm run map:functions` (`applyFunctionMapFile` in `server/src/db/data-ops.ts`): 4 columns on `parameters` / `modbus_registers`, audit rows, existing links are kept.
- A model that is not on the database yet (not imported on that server) is SKIPPED, never an error. So the order on the server is: import the manual first (its `command__<Brand>-<Model>.md`), then deploy the code with this migration. If the manual was imported after the deploy, run `npm run -s map:functions -- data/function-maps/<file>.json` (dry run) and `... --apply` once by hand.
- Do not create a separate server command file for the mapping any more.
- Test it: `npm run typecheck`; the migration runs on the next start of the local server (the local database already has the links, so it changes nothing there). To test on a copy of an older backup: copy a backup `.db`, call `runMigrations(openDb(copy))` from a throw-away script in the scratchpad and compare counts.

## Production safety (read before telling the user to deploy)

- A migration runs inside a transaction, after an automatic backup (`pre-migration-vX-to-vY` in `database/backups/`), and the foreign-key check runs afterwards. Nothing else on the server needs to be typed: `git pull`, `npm install`, `npm run build`, `pm2 restart vfd`.
- The operation never deletes, never touches users, bookmarks, annotations, evidence or verification status, and it is safe to run twice.
- Rollback = restore the pre-migration backup (it also reverts the `schema_migrations` row), or add a NEW migration with a corrected map and `overwrite`.

## Step 8 — Report (short)

- Model, number of parameters / registers linked of the total, and per category counts.
- How many `Exact Equivalent` vs others.
- Anything uncertain (functions with few or many matches, parameters whose text was too thin).
- Files created: the map file and the migration (version number).
- Do not commit unless the user says "push".
