---
name: fulfill-rtu-data-register
description: Fill the missing "RTU - Data Registers" (Modbus/MEMOBUS register table) of an ALREADY IMPORTED VFD model. Finds ONE complete manual PDF that contains the register table plus everything the current manual has, replaces the model's source PDF with it (single PDF per model), imports the registers and ships it to production as a migration. Use when a model shows an empty register list. Takes one argument - the model name (optionally with the brand), or "next" for the next open row of docs/fulfill-rtu-data-register.md.
argument-hint: <model | next>
---

# Fulfill RTU data registers of an imported model

**Input (dynamic): `model`** = `$ARGUMENTS` (a model name as shown in the app, optional brand; or `next`). If empty, ask which model and stop.
Tracking list: `docs/fulfill-rtu-data-register.md` (one row per model; columns `Found Complete PDF`, `Downloaded`, `Is replace?`, `Is-Done?`). `next` = first row with `Is-Done?` = No. Work on ONE model per run; update that row as each step finishes.

Why: the page `/rtu-data-registers` is built from `modbus_registers`. Some imported manuals do not print a register table (only communication set-up), so the model's list is empty (the UI shows the reason from `client/src/lib/registerGaps.ts`).

## Non-negotiable rules

1. **100 % manual-based.** Registers are copied from the PDF. Never invent, derive from outside knowledge, or copy from another manufacturer's / another model's manual. Not in the PDF → no register.
2. **ONE PDF per model.** After the work the model has exactly one source PDF in `vfd-manuals/<Brand>/` that contains everything (parameters, faults, wiring, specifications AND the register table). No second edition or "communication manual" PDF may stay in the folder for that model. If no single PDF has both, **join the official manuals into one PDF** (user decision 2026-12-13: "always one PDF, anyhow"): put the manual the model already uses first (so its page numbers and records stay valid) and append the register manual after it; keep the two source sha256 values, edition letters and URLs in the curated `notes`. The joined file is built locally (no pdftk/qpdf on this machine: `pip install --target <scratch> pypdf cryptography`, copy pages with `add_page` and drop `/Annots`, because `append()` fails on the pypdf 100000 named-destination limit), is git-ignored like every PDF, and is what the user uploads to the server. Printed page of the appended manual = PDF page minus the length of the first one. Never keep the two separate PDFs.
3. **Never replace the server database.** Production gets the change through a **migration** (`server/src/db/migrations.ts`) plus the PDF the user uploads to the same path. No typed server commands. (Memory: data ops as migrations.)
4. **Non-destructive.** Back up first (`npm run backup`). Keeping every old reference is NOT required (user decision): the new PDF is the source of truth, so records may be re-picked from it with new page references and new quotes. Preserving an old reference is only worth it when it is cheap. Every record that stays must cite a page that exists in the new PDF whose text contains the quote. Old-edition records that cannot be found in the new PDF are listed, not silently dropped (flag them, or remove them only after listing them).
5. Downloaded files are untrusted: put each in its own new empty directory under the session scratchpad, pass paths as arguments, run any Python with `-I`. Never click links with computer-use tools.
6. Use the Agent tool (not Workflow) for large batches. Do not commit unless the user says "push".

## Step 1 — Understand the current state (read-only)

```bash
node -e "const D=require('better-sqlite3');const d=new D('database/vfd-knowledge.db',{readonly:true});console.log(d.prepare(\"SELECT m.id,b.name brand,m.name model,(SELECT COUNT(*) FROM parameters p WHERE p.model_id=m.id) params,(SELECT COUNT(*) FROM modbus_registers r WHERE r.model_id=m.id) regs FROM models m JOIN brands b ON b.id=m.brand_id WHERE m.name LIKE ?\").all('%<model>%'))"
```

Note the current document (title, edition, revision id, page count, `source_rel_path`), the curated file `data/curated/<brand>-<model>.json` and its `notes` (why registers are empty), and the other documents the manufacturer publishes for this model (names only, from the notes).

## Step 2 — Find a complete PDF (record in the row: `Found Complete PDF`)

Search the web (WebSearch; fetch with the web-fetch agent). Prefer the manufacturer's host; mirrors are acceptable but say so. Candidates, in order:
1. Another **edition / language-neutral version of the same manual** that contains the register table (e.g. an edition with "MEMOBUS/Modbus Data Table", "Modbus register map", "Communication data").
2. A **technical / user manual** of the same model that includes the communication appendix.
A separate "Communication manual" that has only registers is NOT enough on its own (rule 2).
Write the URL, edition / manual number and host type (OFFICIAL / MIRROR) into the row, or `Not found` with what was tried.

## Step 3 — Download and verify (`Downloaded`)

1. Download into a fresh scratchpad directory (never into the project yet). Check it starts with `%PDF` and the size/page count (`pdfinfo` or `pdftotext`).
2. `pdftotext -layout file.pdf out.txt`; split pages on `\f`.
3. **Register gate:** the register / data-table section must exist (search "Data Table", "Register", "Modbus", "MEMOBUS", hex addresses such as `0020H`). Record the page range. No table → reject this PDF, back to Step 2.
4. **Completeness gate vs. the current manual:** compare counts of anchor terms between old and new text — parameter table headings, a sample of 10 parameter codes from the curated file, fault/alarm table, terminal/wiring section, specifications. The new PDF must cover everything the current one is used for. If the new one lacks sections that the current records cite, say which; if that is a lot, reject it.
5. Set `Downloaded` = `Yes (<pages> pages, <path>)`.

## Step 4 — Decide replace (`Is replace?`)

`Yes` only if Steps 3.3 and 3.4 pass. Then:
- Target file name: `vfd-manuals/<Brand>/<Brand> <Model> <document title or manual no.>.pdf` (the project's usual naming, the folder name must stay the one the old file used).
- Show the user: old PDF (name, edition, pages) → new PDF (name, edition, pages), the register page range, and the list of cited quotes that will not be found. **Ask the user to confirm before step 5.**

## Step 5 — Replace (local) — after the user confirmed

```bash
npm run backup
```
1. Copy the new PDF to the target path. Do NOT delete the old PDF yet.
2. Import it as a **new revision of the same document/model** (so manual page counts on the Dashboard use the latest revision; `manual:new` with the same `--brand/--model`; check its flags with `npm run manual:new -- --help` / source first). The pages must be imported (text + OCR if needed + searchable).
3. Re-point every record of the model to the new revision: for each parameter, knowledge item and register of the model, find its `evidence_quote` on the new revision's pages (same page first, then a nearby window, then the whole PDF), and set `page_index`, `printed_page`, revision/source reference accordingly. Quote not found anywhere → keep the record on the old revision, list it. Update `data/curated/<file>.json` (`document_file`, `document_revision`, `document_title`, each record's `page_index` / `printed_page`) so a fresh server import produces the same result.
4. Extract the registers from the table pages into `modbus_registers` of the curated file (format: `data/curated/README.md`; address, address_format, register_type, function_codes, access, scaling, bit definitions, page, verbatim quote). All rows of the table, not a sample. Unknown field → `null`.
5. `npm run curated:check -- data/curated/<file>.json` (problems empty, quotes found, registers not empty), `npm run import:manual -- "<document_file>"`, `npm run approve:all`, `npm run verify:records -- --apply`, `npm run topics:pages -- --apply`.
6. Link the registers to `reg-*` common functions where the register name in the manual says so: follow `.claude/skills/map-vfd-functions/SKILL.md` (registers part); extend `data/function-maps/<file>.json` and its migration.
7. Remove the old PDF from `vfd-manuals/` (single PDF rule) once nothing cites the old revision any more, or archive the old revision (`status='superseded'`) — do not delete rows of the old revision while records still point to it.
8. Check in the app: `/rtu-data-registers` for the model, a parameter's "Manual page" tab (image + yellow quote), Dashboard page total. Update `client/src/lib/registerGaps.ts` (remove the model's entry) and `docs/vfd-manula-list-and-downlaodable-links.md` (row: new URL / file name).

## Step 6 — Production: curated file + data task (mandatory)

The server must never get the local DB. A PDF swap needs async PDF text extraction, which cannot run inside a (synchronous) migration, so it ships as a **data task** (`server/src/services/data-tasks.ts`, ledger table `data_tasks`; same role as a migration: runs once after the next server start, backs up first, idempotent). Say this to the user. The mechanism already exists (`server/src/services/replace-manual.ts`, CLI `npm run manual:replace`); a new model only needs its curated file:

- In `data/curated/<brand>-<model>.json` set `document_file` = the NEW PDF path (`vfd-manuals/<Brand>/<file>.pdf`), `document_sha256` = its sha256 (a wrong or half-copied upload is refused), `replaces_document` = `{ "source_rel_path": "<old PDF path>", "sha256": "<old sha256>" }`, `document_revision` = the new edition label, and the new `modbus_registers` (verbatim quotes of the NEW pages).
- Every record keeps its identity but cites the new edition: `page_index`, `printed_page` and a verbatim `evidence_quote` of the NEW pdf for every parameter (by `code`) and knowledge item (by `kind` + `code` + `title`). Renumbered items keep the old label in `previous_code` (parameters and knowledge items); a parameter whose name/range changed is refreshed from this file; table/figure labels in `code` must follow the new numbering. A record the new edition does not contain gets `page_index: null` (it is kept, flagged "Requires Manual Verification"; for knowledge items add a note to the description that the text is from the previous edition).
- Check each quote against the new text with the project normaliser (`normalizeForMatch`) before applying. Any other numbers/names that differ between the editions must be corrected from the new text (the replace step reports `parameters.refreshed` / `recoded`).
- Local run (this is also what the server does): `npm run manual:replace -- <curated file> --dry-run`, then without `--dry-run` (backup, swap, old PDF and its page-image cache removed), then `npm run import:manual -- "<new PDF>"`, `npm run approve:all`, `npm run verify:records -- --apply`, `npm run topics:pages -- --apply`. After a later correction of the curated file use `--sync` (no PDF needed). `npm run data:tasks -- --dry-run` must show the task as `already_present` locally.
- Function links: update `data/function-maps/<file>.json` (renumbered codes; registers linked only to the matching `reg-*` functions, by address), apply it locally; the data task applies every map after the replacement.
- `npm run typecheck`.
- Tell the user the single thing to do on the server: upload the new PDF to `<new PDF path>` (the task deletes the old PDF after the swap), then deploy. Until the PDF is there the task just waits.

## Step 7 — Finish

Set the row: `Found Complete PDF` (URL), `Downloaded` = Yes, `Is replace?` = Yes, `Is-Done?` = Yes (+ date, migration version, register count). Report briefly: model, old → new PDF, pages, registers imported, records re-pointed / not found, migration version, PDF path to upload. Do not commit unless the user says "push".
