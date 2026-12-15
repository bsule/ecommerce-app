# TanStack Start Migration — Master Plan

This folder is the **single source of truth** for rebuilding the storefront on **TanStack Start** while keeping (and upgrading) the **Django REST** backend. Multiple agents will work in parallel; this file tells you how to coordinate.

| File | What it contains | Who reads it |
|---|---|---|
| `README.md` (this) | Goals, decisions, phases, task board, agent rules | **Everyone, first** |
| `01-architecture.md` | Target architecture, repo layout, auth/BFF flow, data flow, env, ports, conventions | **Everyone** |
| `02-api-contract.md` | Every Django endpoint, request/response JSON, error codes | Everyone touching data |
| `03-backend-tasks.md` | Backend tasks `P0-1`, `B1`–`B7` | Backend agents |
| `04-frontend-foundation.md` | Frontend tasks `P0-2`, `F1`–`F4` | Frontend agents |
| `05-frontend-features.md` | Frontend feature tasks `F5`–`F12` | Frontend agents |
| `06-design-system.md` | Visual direction, tokens, components, page wireframes | All UI work |
| `07-quality-and-release.md` | Testing strategy, `Q1`–`Q4`, stretch `S1`–`S3` | QA / cutover agents |
| `08-postgres.md` | Final phase `PG1`: SQLite → Postgres + full-text search | Last |
| `STATUS.md` | Live task board (one line per task) | Everyone updates their own line |

---

## 1. Goals

1. Replace `frontend/ecommerceReact` (React 18 + Vite + Redux/RTK Query + Bootstrap, plain JS) with a new **TypeScript TanStack Start** app at `frontend/web`.
2. Full **redesign** (see `06-design-system.md`), plus features that use what TanStack does well and Next.js doesn't:
   - type-safe, Zod-validated **URL search params** as filter state
   - type-safe links/params everywhere
   - **route masking** (product quick-view modal with a real URL)
   - **intent preloading** (hover → data loads before the click)
   - **selective SSR** per route (`true` / `'data-only'` / `false`)
   - **server functions + typed middleware** as a backend-for-frontend (BFF) over Django
   - **streaming** non-critical data (reviews, related) with Suspense
   - **view transitions** (product image morph grid → PDP, directional pagination)
   - **TanStack DB** live/optimistic cart + local collections (wishlist, recently viewed, compare)
   - **TanStack Pacer** (debounced search/filters/quantity sync), **TanStack Form**, **TanStack Table/Virtual** (stretch admin)
   - **server routes** (`/sitemap.xml`, `/robots.txt`, `/api/health`)
3. Keep the Django project's **structure** (apps `users`, `items`, `cart`) and add `core`, `reviews`, `orders`. Endpoints get upgraded and cleaned up (breaking changes are allowed; the old frontend is not maintained).
4. **Postgres comes last** (`08-postgres.md`). Everything before that runs on SQLite.

### Non-goals
- No custom Django user model (keep `django.contrib.auth.User`).
- No real payments in the core plan (mock card processing; Stripe is stretch `S2`).
- No production deployment in the core plan (stretch `S3`).
- Old frontend is **not** kept working once backend endpoints change.

---

## 2. Decisions already made (defaults — change here before kickoff if you disagree)

| Topic | Decision |
|---|---|
| Frontend location | `frontend/web` (new). Old `frontend/ecommerceReact` deleted in `Q4`. |
| Package manager | **npm** (Node 24 is installed; pnpm/bun are not). |
| Language | TypeScript `strict`. |
| Backend layout | Move Django project out of the committed venv to `backend/`. Python via **uv**, Python 3.13, **Django 5.2 LTS**. |
| Auth model | **BFF**: browser never sees JWTs. Start server functions hold access/refresh JWTs in **httpOnly cookies** and call Django server-to-server. |
| JWT refresh rotation | **Off** (`ROTATE_REFRESH_TOKENS=False`). Avoids refresh races between parallel server-function calls. Logout blacklists the refresh token. |
| Guest cart | **Yes.** Anonymous users get a cart identified by a UUID token (httpOnly cookie on the Start side, `X-Cart-Token` header to Django). Merged into the user cart on login/signup. |
| Checkout | Requires login. **Mock payment** (Luhn-validated test card, specific number triggers decline). Stripe test mode = stretch `S2`. |
| Admin | Django admin (polished). TanStack Table admin dashboard = stretch `S1`. |
| Styling | Tailwind CSS v4 + shadcn/ui (Radix) + lucide icons. **Bootstrap removed.** |
| Data fetching | TanStack Query (via `@tanstack/react-router-ssr-query`) for server state; TanStack DB for cart + local collections. **No Redux.** |
| API types | `drf-spectacular` → `backend/schema.yml` (committed) → `openapi-typescript` → `frontend/web/src/lib/api/schema.gen.ts`; `openapi-fetch` client on the server. |
| Money | Decimal **strings** in JSON (`"899.99"`). Frontend formats with `Intl.NumberFormat`; never does authoritative money math. |
| Pagination | Page-number, `page_size` default 12 (max 48). |
| Catalog data | Existing 16 products re-seeded from a hand-written fixture with brands, specs, categories, sale prices, dates (`B2`). |
| Store name | Placeholder constant `SITE.name` in `src/lib/site.ts` (default `"Ecom"`). |
| Deploy target | Not decided; use the default Node server output for now. |

---

## 3. Phases & dependency graph

```
PHASE 0  ── P0-1 Backend restructure ───────────┐        P0-2 Scaffold frontend/web ──┐
                                                │                                     │
PHASE 1  ── B1 Core/settings/schema ──┬─ B2 Catalog models+seed ─┬─ B3 Catalog API   F1 Design system & tooling
                                      │                          ├─ B4 Reviews       F2 Data layer (needs B1 schema; regen after B3)
                                      ├─ B5 Auth/users           │                   F3 Auth BFF (needs F2, B5)
                                      └─ B6 Cart v2 (needs B2) ──┴─ B7 Orders        F4 App shell + shared commerce components (needs F1, F2)

PHASE 2  ── F5 Catalog pages (F4,B3) ── F9 Quick view (F5,F6)
            F6 Product page (F4,B3,B4)
            F7 Cart: TanStack DB + drawer (F3,B6)  ── F10 Checkout/orders/account (F3,F7,B7)
            F8 Command palette (F2,F4)
            F11 Compare/wishlist/recently viewed (F5,F6)
            F12 Home page (F4,B3)

PHASE 3  ── Q1 E2E suite · Q2 a11y/perf pass · Q3 SEO server routes · Q4 Cutover (delete old app, README, CI)
PHASE 4  ── (stretch) S1 Admin dashboard · S2 Stripe test mode · S3 Deploy
PHASE 5  ── PG1 Postgres + full-text search
```

### Maximum parallelism by wave
| Wave | Can run concurrently |
|---|---|
| 1 | `P0-1`, `P0-2` |
| 2 | `B1`, `F1` |
| 3 | `B2`, `B5`, `F2` (F2 starts against the contract doc; regenerates types when B3 lands) |
| 4 | `B3`, `B4`, `B6`, `F3`, `F4` |
| 5 | `B7`, `F5`, `F6`, `F7`, `F8`, `F12` |
| 6 | `F9`, `F10`, `F11`, `Q3` |
| 7 | `Q1`, `Q2` → `Q4` |
| 8 | `S1`–`S3` (optional) → `PG1` |

**Critical path:** `P0-1 → B1 → B2 → B3 → F5 → F9 → Q1 → Q4 → PG1`.

---

## 3b. Risk register

| Risk | Impact | Mitigation |
|---|---|---|
| TanStack APIs changed since this plan was written (fast-moving) | Compile errors, wasted time | Rule 7: follow the installed types; P0-2 pins versions in `package.json`; note any renames in `STATUS.md` so other agents see them |
| TanStack DB is **beta** | Cart bugs, SSR issues | F7 sits behind the fixed `useCart`/`useCartActions` interface, with an approved fallback to Query optimistic mutations; collections are client-only |
| Module-level collections leaking across SSR requests | Users see other users' carts | Collections are **never** created on the server (F7/F11 guard) |
| JWT refresh races | Random logouts | Rotation off + per-request refresh dedupe (F3) |
| All Django traffic comes from one IP (BFF) | Throttling hits every user at once | `X-Forwarded-For` + `NUM_PROXIES`. Django must not be publicly reachable |
| View Transitions not supported in some browsers | No animation | Progressive enhancement only, no polyfill; navigation still works |
| Duplicate `view-transition-name` on one page | Transition aborted (console error) | F6 rule: one element per name per page |
| Only 16 products | Filters/pagination look thin | `page_size` 12 still paginates; optional `seed --bulk` (S1) for volume testing |
| Parallel agents editing shared files | Merge conflicts | Ownership table (`01-architecture.md` §9), pre-wired URLs (B1), slot components (F4), stub interfaces (F4) |
| Schema drift between Django and the frontend | Runtime type errors | `schema.yml` committed + `make check` diff guard + contract change log in `STATUS.md` |

## 4. Rules for agents (read carefully)

1. **Read first:** this README → `01-architecture.md` → `02-api-contract.md` → your task section → `06-design-system.md` if UI.
2. **Claim a task** by changing its line in `STATUS.md` to `🟡 in progress (agent/branch)`. Don't start a task whose dependencies aren't `✅`, unless the task says it can begin early against the contract.
3. **Branch/worktree per task:** `task/<ID>-<slug>` (e.g. `task/F5-catalog`). One PR per task. PR title: `[F5] Catalog pages`.
4. **Owned paths:** every task lists the paths it owns. Only edit files you own. If you need something changed elsewhere:
   - shared **append-only** files (listed in `01-architecture.md` §9) → small additive edit, call it out in the PR;
   - otherwise → write a "Requests" section in your PR and tell the user / owning task.
5. **Contract changes:** if you change an endpoint shape, update `02-api-contract.md` **and** regenerate `backend/schema.yml` in the same PR, then note it in `STATUS.md` so frontend agents run `npm run gen:api`.
6. **Generated files are never hand-edited:** `frontend/web/src/routeTree.gen.ts`, `frontend/web/src/lib/api/schema.gen.ts`, `backend/schema.yml`, `frontend/web/src/components/ui/*` (shadcn output; small style tweaks allowed). On merge conflicts, regenerate.
7. **Verify library APIs against installed versions.** TanStack moves fast. The plan uses names from the docs as of Dec 2026 (e.g. `createServerFn().validator()`, `createMiddleware({ type: 'function' })`, `queryClient.query()` in loaders). If the installed version differs (e.g. `.inputValidator`), follow the installed types and leave a one-line note in your PR.
8. **Definition of Done (every task):**
   - Acceptance criteria in the task all pass.
   - `make check` passes (backend + frontend lint/typecheck/tests/build — see `07-quality-and-release.md` §1).
   - New backend endpoints have pytest tests; new frontend logic has Vitest tests where specified.
   - UI tasks: screenshots in the PR for **desktop + mobile (390px)** × **light + dark**.
   - No `console.log`, no `any` without a `// reason:` comment, no TODOs without a task ID.
   - `STATUS.md` line set to `✅ done (PR #)`.
9. **Never commit secrets.** `.env` files are gitignored; update `.env.example` instead.
10. Don't add dependencies outside the lists in `01-architecture.md` §4 without noting why in the PR.
