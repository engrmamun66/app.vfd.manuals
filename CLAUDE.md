# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

VFD Knowledge Hub: a local multi-user web app (React + Vite client, Express server, SQLite via `better-sqlite3`) for searching VFD manuals. **Every technical fact must come from the manuals in `vfd-manuals/`; never invent values.** Unknown → `null`. See `README.md` (import pipeline, roles, backup) and `AGENTS.md` (style, testing, commit rules) for the rest.

## Commands

```bash
npm run dev            # tsx watch server; serves API and the Vite client on one port (PORT in .env, default 3000)
npm run typecheck      # tsc for server (tsconfig.server.json) AND client (client/tsconfig.json). No linter/formatter exists.
npm run build          # vite build (client) + tsc (server → dist-server/); `npm start` runs it with --prod
npm test               # vitest, all of tests/api.test.ts (temp DB)
npx vitest run tests/api.test.ts -t "name fragment"   # a single test
npm run test:e2e       # Playwright (seeded temp DB, serial); run only when asked
npm run migrate        # apply migrations (needed on the server after pulling a new one)
npm run backup         # verified DB backup (also taken automatically before migrations)
```

Manual import / data CLIs (`manual:new`, `import:manual`, `curated:check`, `approve:all`, `verify:records`, `topics:pages`, `map:functions`, `data:tasks`) are driven by the project skills in `.claude/skills/` (`/import-new-vfd-manual`, `/map-vfd-functions`). Deploy steps: `how-to/deploy-to-production.md`; per-manual server commands: `how-to/after-import-vfd/`.

## Architecture

**Server** (`server/src`): `app.ts` wires routers in a deliberate order. Public routers (`/auth`, `/tutorials`) are mounted *before* `requireAuth()` + `requireCsrf`; everything after is behind the session gate, with `requireSuperAdmin` for `/admin/*` and `/premium-admin`. `kbRouter` (`routes/kb.ts`) holds the read API (parameters, registers, knowledge, search); `routes/me.ts` holds per-user data (settings, page notes, row order); `services/` holds ingestion, search (FTS5 + regex mode), presence (socket.io), premium, backup. Auth is server-side sessions in SQLite (`auth/sessions.ts`): device-type limits, impersonation and one-time login links are excluded from device limits.

**Database**: schema changes are numbered entries in `server/src/db/migrations.ts` (highest is the last entry). Never edit an applied migration; add a new one. Production DB changes (data fixes, cleanups) must also be migrations, not hand-run commands. Runtime data (`database/`, `storage/`) is not source.

**Data flow for manuals**: PDF → ingestion (text, OCR for pages without a text layer, page images, FTS) → *staged* records → Verification Center approve/reject → `Unverified` → `Verified` only when `verify:records` finds the quote on the cited page. Curated extraction files live in `data/curated/*.json` (format: `data/curated/README.md`); every record needs a verbatim `evidence_quote`. Conflicts never overwrite; both sources are kept.

**Client** (`client/src`): single `styles.css` (append new blocks at the end; no CSS modules), `App.tsx` holds routes, the shell, header `GlobalSearch` and overlay menu. `pages/KB.tsx` is the large parameter / register / function explorer. Cross-cutting pieces: `lib/auth.tsx` (session + `ui_settings`), `lib/nav.ts` (sidebar), `components/ModelTabs.tsx` (model filter, sticky), `PageAnnotations.tsx` (highlight + comment on any page text, CSS Custom Highlight API), `PeekDrawer.tsx` (row click opens the record in a resizable iframe drawer with `?embed=1`), `PageMenu.tsx` (hamburger: page note, sort data, simple view).

**Per-user settings**: `ui_settings` is validated in `routes/me.ts` and defaulted in `services/settings.ts`; admin-wide values live in `app_settings`. A new user setting needs both places plus `SettingsModal.tsx`.

## Conventions that bite

- Reply in Bangla when the user writes Bangla (romanized too); keep answers short. Commit/push only when asked; branch `develop`.
- Mobile breakpoints in use: 640px (manual modal), 900px (auth art), 960px (search, list filter rows). Several 960px rules use `!important` on `.row:has(> .searchbox) > *`; override with a more specific selector.
- Sidebar-menu membership of a parameter comes from its common function plus `parameter_menu_links` / `user_parameter_menu_links`; `paramFilters` in `kb.ts` must honour all of them.
- Rich-text page notes are sanitized server-side (`sanitizeNote` in `routes/me.ts`); never render stored HTML that skipped it.
- Six tests in `tests/api.test.ts` already fail for unrelated reasons (registration 202/201, ui_settings default, feedback ×4); do not treat them as regressions.
