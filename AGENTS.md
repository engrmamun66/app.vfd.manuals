# Repository Guidelines

## Project Structure

- `client/src/` contains the React app, organized into `pages/`, `components/`, and `lib/`; static client assets live in `client/public/`.
- `server/src/` contains the Express/TypeScript server, database code, services, routes, and CLI commands.
- `tests/` holds Vitest integration tests and Playwright browser tests in `tests/e2e/`.
- `data/` stores taxonomy and curated manual data; source manuals belong in `vfd-manuals/`. `database/` and `storage/` hold runtime data and should not be treated as source.
- `docs/` and `how-to/` contain project documentation and workflows.

## Build, Test, and Development

- `npm run dev` starts the development server with watch mode.
- `npm run build` builds the client and compiles the server.
- `npm start` runs the compiled production server.
- `npm run typecheck` checks client and server TypeScript.
- `npm test` runs Vitest integration tests; `npm run test:e2e` runs Playwright tests. Run both with `npm run test:all`.
- Install browser binaries once with `npx playwright install chromium` before running end-to-end tests.

## Coding Style

Use TypeScript for client and server code, React components in `.tsx`, and follow the existing local style: two-space indentation, single quotes, semicolons, and descriptive camelCase names. Use PascalCase for React components and types. Keep pages, reusable components, and server services in their respective directories. No formatter or linter is configured; match nearby code and run `npm run typecheck` after changes.

## Testing

Add API/integration tests under `tests/` as `*.test.ts`; add browser coverage under `tests/e2e/` as `*.spec.ts`. Vitest uses a temporary database; Playwright seeds an isolated database and runs serially. Cover behavior changes, especially authentication, data import/review, and user-facing flows.

## Commits and Pull Requests

Recent history does not establish a consistent commit format. Use a short imperative subject that describes the change, such as `Fix manual search filters`. Pull requests should explain the change and verification performed, link related issues when applicable, and include screenshots for visible UI changes.

## Configuration and Data Safety

Copy `.env.example` to `.env` for local configuration; never commit secrets or production environment values. Make schema changes by adding a migration in `server/src/db/migrations.ts`; do not edit migrations already applied. Treat manuals and curated records as evidence-backed data, and preserve source attribution when changing imports.
