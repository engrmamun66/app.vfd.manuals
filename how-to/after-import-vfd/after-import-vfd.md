# After importing a new VFD manual: put it on the production server

**Never replace the server database with your local one.** The database is one SQLite file that holds both the manual data and the user data. Replacing it erases users, sessions, bookmarks, annotations, uploads, subscriptions and payments (`users`, `research_bookmarks`, `research_annotations`, `subscriptions`, `payments`, ...).

Instead, import the new manual into the server's own database. The curated JSON files are in git (`data/curated/*.json`) and the PDFs are uploaded by hand (`vfd-manuals/` is gitignored). No user table is touched.

## Steps (run on the server, in the project folder, for each new manual)

1. Get the code and the curated file:

   ```bash
   git pull
   ```

2. Upload the PDF by hand to `vfd-manuals/<Brand>/<file>.pdf` (same folder and file name as locally).

3. Back up, then import the pages. An existing curated file is never overwritten:

   ```bash
   npm run backup
   npm run manual:new -- "vfd-manuals/<Brand>/<file>.pdf" --brand "<Brand>" --model "<Model>" --revision "<revision>" --title "<document title>"
   ```

   Use the same `--brand`, `--model`, `--revision` and `--title` as in the local import (they are in the `document_*` / `brand` / `model` fields of the curated JSON).

4. Import the extracted data, approve, verify and link the topic pages:

   ```bash
   npm run import:manual -- "vfd-manuals/<Brand>/<file>.pdf"
   npm run approve:all
   npm run verify:records -- --apply
   npm run topics:pages -- --apply
   ```

5. No restart is needed. Refresh the page: the new model tab appears with the "New" badge (15 days) and its entry disappears from the "Incoming" tabs.

## Imported so far

| Manual | PDF | `--brand` | `--model` | `--revision` | `--title` |
|---|---|---|---|---|---|
| ABB ACS355 | `vfd-manuals/ABB/ABB ACS355 User_s Manual 3AUA0000066143 Rev E.pdf` | `ABB` | `ACS355` | `Rev E (2020-11-02)` | `ACS355 drives User's manual 3AUA0000066143` |
| Mitsubishi FR-E800 (Connection) | `vfd-manuals/Mitsubishi Electric/Mitsubishi Electric FR-E800 Instruction Manual (Connection) IB(NA)-0600865ENG-C (no full p.pdf` | `Mitsubishi Electric` | `FR-E800` | `Version C (28.10.2020)` | `FR-E800 Instruction Manual (Connection) (200V / 400V CLASS)` |

Models already on the server database (imported earlier) are skipped automatically when the same PDF is found again.

## Rules

- Take `npm run backup` before importing; it keeps a restorable copy in `database/backups/`.
- Do not upload `database/vfd-knowledge.db` over the server database after the first deployment.
- The curated JSON and the PDF must match (same file name as `document_file` in the JSON).
