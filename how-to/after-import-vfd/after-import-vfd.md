# After importing a new VFD manual: put it on the production server

**Never replace the server database with your local one.** The database is one SQLite file that holds both the manual data and the user data. Replacing it erases users, sessions, bookmarks, annotations, uploads, subscriptions and payments (`users`, `research_bookmarks`, `research_annotations`, `subscriptions`, `payments`, ...).

The server imports the manual into its own database by itself. **No command file is run by hand.** Everything is in git except the PDF.

## What you do (per new manual)

1. Locally: import with the `import-new-vfd-manual` skill, link functions with `map-vfd-functions`. Commit and push (curated JSON, function map, migration).
2. On the server, upload the PDF by hand to the same path as locally: `vfd-manuals/<Brand>/<file>.pdf` (the path must equal `document_file` in `data/curated/<brand>-<model>.json`; `vfd-manuals/` is git-ignored).
3. Deploy: `git pull && npm install && npm run build && pm2 restart vfd`.

The order of 2 and 3 does not matter. If the PDF arrives later, the next start (or `npm run data:tasks`) imports it.

## What the server does by itself

- **Migrations** (`server/src/db/migrations.ts`): schema, taxonomy, function maps, removal of a wrong manual. Automatic backup first (`pre-migration-vX-to-vY` in `database/backups/`), foreign-key check after.
- **Data tasks** (`server/src/services/data-tasks.ts`, ledger table `data_tasks`, runs in the background after the server starts): for every `data/curated/*.json` whose PDF is on the server and whose manual is not on the database yet it does: backup, `manual:new`, `import:manual`, `approve:all`, `verify:records --apply`, `topics:pages --apply` (the same CLIs as the old command files), then applies all `data/function-maps/*.json` (existing links are kept).
- A manual that is already on the database is skipped (its PDF path has a revision, or the model already has parameters). Nothing of the users' data is touched.

## Useful commands (only when something needs a look)

```bash
npm run data:tasks -- --status     # ledger: done / already_present / failed
npm run data:tasks -- --dry-run    # what would be imported
npm run data:tasks -- --retry      # run a failed task again
```

A failed task is recorded with its reason and is not retried by itself. `DATA_TASKS=off` in `.env` disables the runner.

## Rules

- Do not upload `database/vfd-knowledge.db` over the server database after the first deployment.
- The curated JSON and the PDF must match (same path as `document_file` in the JSON).
- Removing a manual from production = a migration with `removeModelManual` (see the skill), plus deleting its curated JSON so the data task does not import it again.
- The old `how-to/after-import-vfd/command__*.md` files still work as a manual fallback (same steps), but they are no longer needed.
