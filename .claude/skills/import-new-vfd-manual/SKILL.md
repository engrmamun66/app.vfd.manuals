---
name: import-new-vfd-manual
description: Import a NEW VFD (variable frequency drive) manual PDF into the VFD Knowledge Base and extract ALL its parameters (Important / Medium / Optional), Modbus and communication data, faults, alarms, warnings, troubleshooting, wiring, installation and specifications. Use when the user wants to add, import or implement a new VFD manual/model. Takes one argument - the PDF file path.
argument-hint: <filepath-to-manual.pdf>
---

# Import a new VFD manual (full extraction)

**Input (dynamic): `filepath`** = `$ARGUMENTS` — path to the manual PDF (absolute, or relative to the project root).
If `$ARGUMENTS` is empty, ask the user for the PDF path and stop.

Project root: the VFD Knowledge Base repo (contains `package.json`, `vfd-manuals/`, `data/curated/`).
Non-negotiable rules:

1. **100% manual-based.** Every value is copied from the manual. Unknown → `null`. Never invent, assume, or use outside knowledge.
2. **Non-destructive.** Never delete or overwrite other manuals' data. Never overwrite an existing curated file of another manual. Imports are staged; conflicts are kept, not overwritten.
3. **Complete.** Extract ALL parameters, not a sample. A manual that yields only a few dozen parameters is almost certainly incomplete.
4. Use the Bash tool from the project root. Put your helper/parser scripts in the session scratchpad directory, never in the project.

## Step 1 — Preview the PDF (no changes)

```bash
npm run manual:new -- "<filepath>"
```

Read the JSON: `pages`, `pagesWithTextLayer`, `scanned`, `firstPages`.
- Identify **brand**, **model / series**, **revision** and **document title** from the first pages. If the brand or model is not clearly printed, ask the user — do not guess.
- If `scanned` is true: warn the user that OCR text is noisy and a text-based PDF would give far better results; continue only if they accept.
- Reuse the exact existing brand spelling: `node -e "const D=require('better-sqlite3');const db=new D('database/vfd-knowledge.db',{readonly:true});console.log(db.prepare('select name from brands').all())"`.

## Step 2 — Prepare (copy PDF, create extraction stub, import pages)

```bash
npm run backup
npm run manual:new -- "<filepath>" --brand "<Brand>" --model "<Model>" --revision "<revision>" --title "<document title>"
```

This copies the PDF to `vfd-manuals/<Brand>/`, creates `data/curated/<brand>-<model>.json` (stub; never overwrites an existing one) and imports the pages (text, OCR if needed, searchable). Note `revisionId`, `document_file` and `curatedFile` from the output. If `ok` is false, report the error and stop.

**Page counting (must match the Dashboard "Manuals — pages" table).** The dashboard counts, per manual (`documents` row), the `page_count` of its **latest revision** (`MAX(document_revisions.id)`) and sums these for the total. It does not count `document_pages` rows of older revisions. After the import, confirm the new manual is counted correctly:

```bash
node -e "const D=require('better-sqlite3');const d=new D('database/vfd-knowledge.db',{readonly:true});console.log(d.prepare(\"SELECT d.title, r.page_count pages, (SELECT COUNT(*) FROM document_pages p WHERE p.revision_id=r.id) stored FROM documents d JOIN document_revisions r ON r.id=(SELECT MAX(id) FROM document_revisions WHERE document_id=d.id) ORDER BY d.title\").all(), d.prepare(\"SELECT SUM(r.page_count) total FROM documents d JOIN document_revisions r ON r.id=(SELECT MAX(id) FROM document_revisions WHERE document_id=d.id)\").get())"
```

For the new manual, `pages` must equal the PDF page count from Step 1 and `stored`. If they differ, fix the import (re-run it) before extracting. A manual with several imported revisions counts only its newest one.

Edit the stub: set `model_evidence.evidence_quote` to a verbatim quote from page 1 that shows the model/title.

## Step 3 — Extract EVERYTHING into the curated JSON

The exact format and rubric are in `data/curated/README.md` (section "Full-manual extraction (format v2)") — read it first. Manual text is already in SQLite (`database/vfd-knowledge.db`, table `document_pages(revision_id, page_index, printed_page, text)`): open it **read-only** from a node script (`require('better-sqlite3')` with `{readonly:true}`), write a parser for this manual's table layout, review samples against the raw page text, and fix the parser. Odd cases are handled by reading the pages manually. Process large manuals in page-range batches.

Write into the curated file (`parameters`, `modbus_registers`, `knowledge_items`, `notes`):

**A. Parameters — all of them.** For each: `code`, `name`, `description`, `unit`, `default_value`, `min_value`, `max_value`, `resolution`, `access`, `setting_conditions`, `options`, `page_index`, `printed_page`, `section`, `evidence_quote` (verbatim, ≤ 300 chars, must exist on the cited page), plus:
- `param_group` — the group/menu name printed in the manual.
- `importance` — exactly one of:
  - `Important`: needed to commission and run safely — motor nameplate data, run-command source, frequency source/reference, min/max/base frequency, accel/decel time, V/f pattern, motor overload protection, basic I/O function selection, **communication setup** (address, baud rate, parity, protocol, timeout/loss action), reset/lock/initialization, auto-tune.
  - `Medium`: commonly used features — multi-speed, jog, basic PID, carrier frequency, stall prevention, DC braking, auto-restart, analog scaling, skip frequency, S-curve, torque boost, output terminal functions, display/monitor selection.
  - `Optional`: advanced, rarely changed, fine-tuning, read-only monitor values, reserved/manufacturer parameters.
- `common_function` + `equivalence`: only when the manual clearly documents that exact function (slugs: `select slug from common_functions`); otherwise `null`.

**B. Communication.** All Modbus/serial registers in `modbus_registers` (address, function codes, access, scaling, bit definitions, `page_index`, quote). Communication topics that are not registers (framing, CRC, function codes, exception codes, timing, connector pinout, protocol selection) → `knowledge_items` with `kind: "communication"`. If the manual has no register map, say so in `notes`; do not invent one.

**C. `knowledge_items`** (one per item; each with `page_index`, `printed_page`, `section`, verbatim `evidence_quote`, `importance`):
- `fault` / `alarm` — every error/fault/alarm code with `description`, `cause`, `remedy`.
- `warning` / `safety` — every distinct warning/caution/danger statement.
- `troubleshooting` — symptom → cause → remedy entries.
- `wiring` — each terminal / terminal block (main circuit and control circuit): name, function, rating in `details`.
- `installation` — mounting, environment, clearances, cabling requirements.
- `specification` — ratings and technical-specification tables (use `details` for per-model values).
- `maintenance` — inspection/replacement intervals and procedures.
- `note` — other important documented facts.

## Step 4 — Validate (loop until clean)

```bash
npm run curated:check -- data/curated/<file>.json
```

Fix until: `problems` is empty, `quoteMatch.not_found` is ~0 (< 2 %), every parameter has `importance`, and `possibleMissingParameterCodes` has been reviewed (numbers like default values are noise; real missing parameter codes must be added). Re-run after each fix.

## Step 5 — Import, approve, verify

```bash
npm run backup
npm run import:manual -- "<document_file>"      # stages all extracted records + inserts knowledge items
npm run approve:all                             # approves staged records (conflicts are preserved, never overwritten)
npm run verify:records                          # dry run: shows what would be auto-verified
npm run verify:records -- --apply               # marks records Verified only if the page text confirms them
npm run topics:pages -- --apply                # links every manual topic (faults, wiring, installation, ...) to ALL its pages: primary + continuation/related pages proven by the page text
```

`verify:records` marks a record `Verified` only when its code/address, evidence quote and stored numbers are found on the cited page; everything else stays `Requires Manual Verification` with the reason stored.

### Model tab badges (automatic)

- A brand-new model gets the **New** tab badge for `new_model_days` (15) days: the import sets `models.new_until`. The Super Admin can change or clear the date at `/superadmin/model-tabs`.
- The **Incoming** tabs come from `data/incoming-models.json` (manuals collected but not imported). An entry drops out by itself once an imported model's "brand + model name" contains the entry's `match` text. After the import, check that the entry for this manual is gone from the tab bar (`GET /api/models-defaults`, field `incoming`). If it is still there because the names differ, fix its `match` in `data/incoming-models.json` (or delete the entry). For a manual that is not listed yet but was collected, you may add an entry there. Mention the result in the report.

### Link common functions (MANDATORY — do not skip)

A freshly imported model has `common_function = null` on every parameter, so it would NOT appear in the category menus of the sidebar (Basic Parameters, Frequency Configuration, Acceleration & Deceleration, Operation & Command Control, Frequency Reference & Input Sources, Torque & Motor Control, Protection & Fault Management, Digital & Analog I/O, Modbus RTU / RS485, Advanced Configuration). Every import must therefore end with this step. Follow the procedure of the project skill `map-vfd-functions` (file `.claude/skills/map-vfd-functions/SKILL.md`; read it) for the model just imported, using the exact brand and model name of Step 2:

1. dump the model: `npm run -s map:functions -- --dump "<Model>" --brand "<Brand>" --out "<scratchpad>/job.json"` and `--list-functions`;
2. decide the links from the manual text only (unknown → no link), `equivalence` + `equivalence_note` as described in that skill; use Agent batches for large models;
3. write `data/function-maps/<brand-slug>-<model-slug>.json`;
4. dry run until `problems` is empty, then `npm run backup` and `npm run -s map:functions -- data/function-maps/<file>.json --apply`;
5. check that the model has parameters in the category menus (count per category).

Skipping this step is the usual reason a new model looks empty in the category menus. The map file and its migration entry are part of the deliverables.

### Update the manual-links list (automatic)

After the import succeeded, refresh the "Imported?" column of `docs/vfd-manula-list-and-downlaodable-links.md` (Yes = the brand has a manual in the database):

```bash
node scripts/update-manual-links-added.cjs
```

It reads the brands that have documents in `database/vfd-knowledge.db` and rewrites only that column; running it again changes nothing. If the new manual's brand is not a row in that list, tell the user in the report (do not add rows by yourself). Do not commit unless the user says so.

### Server deployment commands file (automatic)

The production server must never get the local database (it would erase users, bookmarks, annotations). Instead the manual is imported again on the server. After the import succeeded, create `how-to/after-import-vfd/command__<brand>-<model>.md` (brand and model in the name, spaces replaced by `-`, e.g. `command__ABB-ACS355.md`, `command__Mitsubishi-Electric-FR-E800.md`). Do not overwrite an existing file of the same name without telling the user. Put all commands in ONE ```bash code block, one command per line, no serial numbers. Content (use the exact `--brand`, `--model`, `--revision`, `--title` of Step 2 and the PDF path with forward slashes, double-quoted):

````markdown
# <Brand> <Model>: server commands

Run in the project folder on the server. The PDF must already be at `<pdf path>`.

```bash
git pull
npm run backup

npm run manual:new -- "<pdf path>" --brand "<Brand>" --model "<Model>" --revision "<revision>" --title "<title>"

npm run import:manual -- "<pdf path>"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
````

The function-linking does NOT go into this file. It is a **migration** (step 7 of `.claude/skills/map-vfd-functions/SKILL.md`): add one entry at the end of `server/src/db/migrations.ts` that calls `mapFunctions('<brand-slug>-<model-slug>.json')`; the map file is in git, so the server applies it by itself on the next start (after an automatic backup). A model that is not on the server yet is skipped by the migration, so on the server: run THIS command file first (imports the manual), then deploy the code with the migration (`git pull`, `npm run build`, restart). If the code was deployed first, run the map once by hand: `npm run -s map:functions -- data/function-maps/<file>.json --apply`.

Background and rules: `how-to/after-import-vfd/after-import-vfd.md`. Mention the new file in the report. Do not commit unless the user says so.

## Step 6 — Report to the user (short)

- Brand / model / pages (latest-revision count, as on the Dashboard) / scanned or text PDF, and the new total pages of all manuals from the query above.
- Counts: parameters (Important / Medium / Optional), Modbus registers, knowledge items per kind.
- How many records are `Verified` vs `Requires Manual Verification` (and why, e.g. scanned pages or glyph-image codes).
- Anything not extractable or uncertain, with page numbers.
- The server command file created in `how-to/after-import-vfd/` (name).
- Whether the "Imported?" column of the manual-links list changed (script output).
- Common-function links: how many parameters / registers were linked and the count per category menu; the map file name and the migration version.
- Where to look in the app: All Parameters (model tab + Importance filter), Register Explorer, the manual-topic menus (Faults, Alarms, Warnings, Troubleshooting, Wiring & Terminals, Installation, Safety, Specifications, Communication, Maintenance, Notes), Manuals (Library). Page images get the selectable text layer by themselves (no extra step). A new model is unlocked for free users unless the Super Admin locks it in Premium Settings.

Do not restart the server; the running app shows the new data after a page refresh.

Undo an import (wrong or incomplete manual): `npm run backup`, then `npm run -s manual:remove -- --model "<Model>" --brand "<Brand>"` (dry run) and `... --apply`. It removes the model, its manual pages and knowledge items, refuses when the model has parameters / registers or when users have bookmarks / annotations on it, and works by name. For production do the removal as a **migration** (add an entry at the end of `server/src/db/migrations.ts` with `run: (db) => { removeModelManual(db, { brand: '<Brand>', model: '<Model>', apply: true, source: 'migration:<n>' }); }`), not as a hand-typed server command: the server runs it on the next start after an automatic backup, and it skips (never fails) when users have bookmarks / annotations on the manual or the model is not there. Also remove the model's entry from `data/incoming-models.json` only if it must not show as Incoming. Also delete the model's curated JSON and its import command file, otherwise a new import is blocked by the old curated file.