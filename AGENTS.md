# AGENTS.md

Working notes for anyone (human or coding agent) changing this repo. Read the
[README](README.md) for setup and the [architecture doc](docs/architecture/01-architecture.md)
for how the pieces fit.

## What this is

- **Localstead** (`/services`): a local services marketplace. Customers book
  workshops or post jobs for quotes, providers manage listings and calendars,
  staff review and resolve. Backend app: `backend/services/`.
- **Ecom** (`/`): an electronics storefront. Apps: `items`, `cart`, `orders`,
  `reviews`, `users`.
- One TanStack Start app (`frontend/web`) talks to one Django REST API
  (`backend`). The browser never calls Django directly; server functions do.
- Everything runs locally with seeded data and sandbox integrations. There is
  no hosting setup.

## Commands

Run from the repo root unless noted.

| Task | Command |
| --- | --- |
| First setup | `make setup` |
| Dev servers (web :3000, API :8000) | `make dev` (add `SERVICES_HOME=true` to open on `/services`) |
| Marketplace demo data and accounts | `make marketplace-demo` |
| PostgreSQL in Docker | `make db-setup`, then prefix commands with `DATABASE_URL=postgres://ecom:ecom@127.0.0.1:5432/ecom` |
| Background worker | `uv run --project backend python backend/manage.py run_service_jobs --interval 30` |
| All checks | `make check` (or `make check-backend` / `make check-web`) |
| Browser tests | `make e2e` (install browsers once: `cd frontend/web && npx playwright install chromium webkit`) |
| One spec | `cd frontend/web && npx playwright test e2e/service-booking.spec.ts` |
| API schema and types | `make schema` (see the schema rule below) |

Demo accounts: `demo-customer`, `demo-owner`, `demo-manager`, `demo-scheduler`,
`demo-support`, `demo-operations`. The password is in the README.

## Rules that break CI if ignored

1. **Generate the schema on SQLite.** CI runs `spectacular` with no
   `DATABASE_URL` and fails on any diff in `backend/schema.yml`. PostgreSQL
   reports different integer limits, so always regenerate with the variable
   unset: `env -u DATABASE_URL make schema`.
2. **Never hand-edit generated files.** `backend/schema.yml`,
   `frontend/web/src/lib/api/schema.gen.ts` and `src/routeTree.gen.ts` are
   generated. `npm run format` reformats `schema.gen.ts` (there is no
   `.prettierignore`), so run `npm run gen:api` afterwards or CI's
   "types match the schema" check fails.
3. **Commit migrations with model changes.** `make check-backend` runs
   `makemigrations --check`.
4. **Route option order.** The TanStack Router ESLint rule requires a fixed
   order, for example `loader` before `head`.

## Code conventions

- **Backend:** business rules live in modules (`availability.py`,
  `notifications.py`, `fees.py`, …), not in views. Views stay thin.
  `make check-backend` runs `ruff check` and `ruff format --check`.
  Tests sit next to the code as `test_*.py`.
- **Concurrency tests need PostgreSQL.** Booking, quote and review race tests
  skip on SQLite. Run `make check-backend` with `DATABASE_URL` set after
  `make db-up` when you touch availability or booking code.
- **Frontend:** server functions (`createServerFn`) live in `src/lib/*.ts` or
  next to their component and call `sessionClient()` from
  `src/server/session.server.ts`. Modules ending in `.server.ts` are server-only.
  Read `process.env` inside handlers, never at module top level.
- **Loaders and auth:** routes that need a user call `getSession()` in the
  loader and `throw redirect(...)`. Marketplace routes send people to
  `/services/login` with a `redirect` search param, and allowed targets are
  listed in `src/lib/auth-redirect.ts`. Store routes send them to `/login`.
- **Errors:** form mutations return a message instead of throwing so it
  survives serialization. Show it in a `role="alert"` element.

## Marketplace UI

The full guide is [design system §7](docs/architecture/06-design-system.md#7-localstead-marketplace).
The essentials:

- Styles live in `frontend/web/src/styles/services.css`. Use the
  `.market-palette` tokens (`--paper`, `--panel`, `--ink`, `--quiet`, `--edge`,
  `--action`, …), never the store's (`--surface`, `--accent`, purple).
- Popovers portal outside `.market`; add the `market-palette` class to their
  content or they lose the theme.
- Build pages from `PageHeader`, `EmptyState` and `WorkspaceSection` in
  `components/MarketplacePage.tsx`, plus `.market-button`,
  `.market-button-quiet`, `.market-form`, `.market-status`, `.market-banner`.
- **Banned:** coloured left-border accent stripes on cards or callouts, and
  hover underlines on nav, menu or button-style links.
- Controls must respond immediately. Toggles update optimistically and roll
  back on failure; don't disable and dim them while they save.
- Check light and dark themes and a 390px-wide phone layout before calling UI
  work done.

## Tests

- E2E specs (`frontend/web/e2e/`) find controls by label, button text and
  headings, such as `getByLabel('Price (USD)')` or the `section` that contains
  the `Calendar` heading. Renaming visible text means updating the specs in the
  same change.
- `e2e/service-quality.spec.ts` runs axe on marketplace pages. Accessible names
  must contain the visible label, so prefer visible text plus `sr-only` over an
  `aria-label` that differs from it.
- Playwright starts its own servers on :8001, :3001 and :3002 with a throwaway
  database. It does not touch your dev database.
- Auth endpoints are throttled to 10 requests per minute. Scripts that sign in
  repeatedly should sign in once and reuse `storageState`.

## Git and review

- CI runs on every PR and on `main`: `backend` and `web`, then `e2e`. Work on
  a branch and open a PR rather than pushing to `main`, and merge only when all
  three pass.
- Keep commits grouped by feature with a plain-English subject line.
- Never commit `.env` files, `backend/db.sqlite3` or `backend/media/`.
- Update the README, runbook or architecture docs in the same PR when behaviour,
  commands or routes change.
