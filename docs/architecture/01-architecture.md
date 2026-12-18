# 01 — Target Architecture

## 1. System overview

```
┌──────────── Browser ────────────┐
│ TanStack Router (client nav)    │   images: <img src="http://localhost:8000/media/...">  ──────────┐
│ TanStack Query cache            │                                                                 │
│ TanStack DB (cart + local cols) │                                                                 │
└───────────────┬─────────────────┘                                                                 │
                │ HTML (SSR/stream) + server-function RPC (same origin, cookies)                     │
┌───────────────▼─────────────────────────────────────────────┐                                     │
│ TanStack Start server  (Node, :3000)                        │                                     │
│  • SSR + streaming                                          │                                     │
│  • server functions  (src/server/fns/*)                     │                                     │
│  • middleware: django client, auth, cart token, refresh     │                                     │
│  • server routes: /sitemap.xml /robots.txt /api/health      │                                     │
│  • httpOnly cookies: ec_access, ec_refresh, ec_cart, theme  │                                     │
└───────────────┬─────────────────────────────────────────────┘                                     │
                │ server-to-server HTTP, Authorization: Bearer <access>, X-Cart-Token, X-Forwarded-For│
┌───────────────▼─────────────────────────────────────────────┐                                     │
│ Django 5.2 + DRF (:8000)                                    │◄────────────────────────────────────┘
│  apps: core, users, items, reviews, cart, orders, services  │
│  SimpleJWT (blacklist), drf-spectacular, django-filter      │
│  SQLite → (PG1) Postgres                                    │
└─────────────────────────────────────────────────────────────┘
```

A separate worker process, `manage.py run_service_jobs --interval 30`, shares the
Django database. It expires marketplace requests, delivers queued appointment
emails with retries, imports calendar files and writes a heartbeat. Marketplace
booking guarantees, such as non-overlapping appointments, rely on PostgreSQL
exclusion constraints.

**Key principle:** the browser only ever talks to the Start server (plus loading images from Django media). All Django calls happen on the Start server inside server functions. That gives us:
- JWTs never exposed to JS (XSS can't steal them).
- One typed RPC layer; Django can drop CORS.
- A single place to add auth, refresh, cart token and error mapping (middleware).

## 2. Repo layout (after P0-1 / P0-2)

```
ecommerce-app/
├── Makefile                      # dev/test/schema shortcuts (P0-1 creates, others append targets)
├── README.md                     # rewritten in Q4
├── .github/workflows/ci.yml      # Q4
├── docs/plan/                    # this plan
├── backend/
│   ├── pyproject.toml  uv.lock  .python-version  .env.example
│   ├── manage.py
│   ├── config/                   # was ecommerceDjango/ (settings, urls, wsgi, asgi)
│   │   ├── settings.py
│   │   └── urls.py
│   ├── core/                     # NEW: pagination, exceptions, health, shared utils
│   ├── users/
│   ├── items/                    # Category, Brand, Item, ItemImage; catalog API; seed command
│   │   ├── fixtures/catalog.json
│   │   └── management/commands/seed.py
│   ├── reviews/                  # NEW
│   ├── cart/
│   ├── orders/                   # NEW
│   ├── services/                 # Localstead marketplace: providers, listings, availability,
│   │                             # bookings, quotes, payments, reviews, staff queues, worker commands
│   ├── seed_media/               # committed source images for seeding
│   ├── media/                    # gitignored, created by seed
│   ├── schema.yml                # generated OpenAPI (committed)
│   └── tests/ (or per-app tests/)
└── frontend/
    ├── ecommerceReact/           # OLD — deleted in Q4
    └── web/                      # NEW TanStack Start app
        ├── package.json  vite.config.ts  tsconfig.json  components.json  .env.example
        ├── playwright.config.ts  vitest.config.ts
        ├── e2e/
        └── src/
            ├── router.tsx                    # getRouter(): QueryClient, router context, ssr-query integration
            ├── start.ts                      # createStart: global request/function middleware, CSRF
            ├── routeTree.gen.ts              # generated
            ├── styles/app.css                # Tailwind v4 + tokens
            ├── routes/                       # see §5
            ├── server/
            │   ├── django.server.ts          # openapi-fetch client factory (server-only)
            │   ├── cookies.server.ts         # cookie names/options, read/write helpers
            │   ├── jwt.server.ts             # decode exp (no verify) for proactive refresh
            │   ├── errors.ts                 # ApiError, error envelope types, toResult()
            │   ├── middleware.ts             # djangoMiddleware, requireAuthMiddleware
            │   └── fns/                      # createServerFn definitions (safe to import from client)
            │       ├── session.ts  catalog.ts  reviews.ts  cart.ts  orders.ts  theme.ts
            ├── lib/
            │   ├── api/schema.gen.ts         # generated from backend/schema.yml
            │   ├── api/types.ts              # friendly aliases: ItemSummary, ItemDetail, Cart, Order...
            │   ├── queries/                  # queryOptions factories + keys.ts
            │   ├── search/catalog-search.ts  # Zod schema for catalog URL state
            │   ├── cart/                     # useCart()/useCartActions() public interface (F7)
            │   ├── collections/              # TanStack DB collections (cart, wishlist, recent, compare)
            │   ├── format.ts  site.ts  utils.ts (cn)
            ├── components/
            │   ├── ui/                       # shadcn generated primitives
            │   ├── layout/                   # Header, Footer, MegaMenu, MobileNav, NavProgress, ThemeToggle
            │   ├── commerce/                 # ProductCard, ProductGrid, Price, Rating, StockBadge, ProductImage
            │   ├── catalog/  product/  cart/  search/  checkout/  account/  home/  compare/
            └── hooks/
```

## 3. Ports, env, commands

| Service | URL |
|---|---|
| Django | `http://127.0.0.1:8000` (admin at `/admin/`, schema UI at `/api/docs/` in DEBUG) |
| Start | `http://localhost:3000` |

### Backend `.env` (see `backend/.env.example`)
```
DJANGO_SECRET_KEY=dev-insecure-change-me
DJANGO_DEBUG=true
DJANGO_ALLOWED_HOSTS=127.0.0.1,localhost
DATABASE_URL=sqlite:///db.sqlite3
MEDIA_PUBLIC_URL=http://127.0.0.1:8000/media/
TRUSTED_PROXY_COUNT=1            # Start server is the proxy; used for X-Forwarded-For
```
Marketplace settings, such as the fee, throttles, worker staleness, email and
Stripe test keys, are listed with their defaults at the end of
`backend/.env.example`.

### Frontend `.env` (see `frontend/web/.env.example`) — **server-only** (no `VITE_` prefix)
```
DJANGO_API_URL=http://127.0.0.1:8000
COOKIE_SECURE=false
SERVICES_HOME=true               # optional: make /services the homepage (/?shop=true keeps retail)
```
Read `process.env.*` **inside** handlers/middleware, never at module top level.

### Makefile targets (P0-1 creates; tasks append)
```
make setup          # uv sync, migrate, seed; npm ci in frontend/web
make dev            # runs backend + web in parallel (make -j2 dev-backend dev-web)
make dev-backend    # uv run python manage.py runserver 8000
make dev-web        # cd frontend/web && npm run dev
make seed           # uv run python manage.py seed --reset
make schema         # export backend/schema.yml + npm run gen:api
make check          # backend: ruff, manage.py check, pytest, schema --validate; web: lint, typecheck, vitest, build
make e2e            # Playwright (Django :8001 + storefront :3001 + services-home build :3002)
make marketplace-demo  # migrate + seed_services --demo-accounts (one account per marketplace role)
```

## 4. Approved dependencies

**Backend (uv):** `django~=5.2`, `djangorestframework`, `djangorestframework-simplejwt`, `django-filter`, `drf-spectacular`, `django-environ`, `pillow`. Dev: `pytest`, `pytest-django`, `ruff`, `factory-boy`. (`django-cors-headers` removed — not needed with BFF.) `PG1` adds `psycopg[binary]`.

**Frontend (npm):**
- Framework: `@tanstack/react-start`, `@tanstack/react-router`, `react@19`, `react-dom@19`, `vite`, `@vitejs/plugin-react`, `typescript`
- Data: `@tanstack/react-query`, `@tanstack/react-router-ssr-query`, `@tanstack/react-db`, `@tanstack/query-db-collection`, `openapi-fetch`, `openapi-typescript` (dev), `zod` (v4)
- UX: `@tanstack/react-form`, `@tanstack/react-pacer`, `@tanstack/react-table`, `@tanstack/react-virtual`
- UI: `tailwindcss@4`, `@tailwindcss/vite`, shadcn/ui (Radix primitives it pulls in), `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `cmdk`, `sonner`, `@fontsource-variable/geist`, `@fontsource-variable/geist-mono`
- Devtools: `@tanstack/react-devtools` (or router/query devtools packages per installed version)
- Quality: `eslint` (flat config) + `@tanstack/eslint-plugin-query` + `@tanstack/eslint-plugin-router`, `prettier` + `prettier-plugin-tailwindcss`, `vitest`, `@testing-library/react`, `jsdom`, `@playwright/test`, `msw` (unit tests only)

## 5. Route map (file-based, `src/routes/`)

| URL | File | SSR mode | Loader data | Notes |
|---|---|---|---|---|
| (root) | `__root.tsx` | always | `session`, `theme` via `beforeLoad` | shellComponent, HeadContent, Scripts, devtools, Toaster |
| — | `_shop.tsx` | inherit | `categories` | pathless layout: Header, Footer, CartDrawer, CommandPalette |
| `/` | `_shop/index.tsx` | `true` | featured, deals, new, best sellers, categories | F12 |
| `/c/$category` | `_shop/c.$category.tsx` | `true` | category, items(search), facets | F5 |
| `/collections/$collection` | `_shop/collections.$collection.tsx` | `true` | items(preset+search), facets | F5 — `deals` \| `new` \| `best-sellers` |
| `/search` | `_shop/search.tsx` | `true` | items(q+search), facets | F5 |
| `/products/$slug` | `_shop/products.$slug.tsx` | `true` | item (awaited); reviews, related (streamed) | F6 |
| `/compare` | `_shop/compare.tsx` | `true` | items by `ids` | F11 |
| `/wishlist` | `_shop/wishlist.tsx` | `false` | localStorage collection | F11 |
| `/cart` | `_shop/cart.tsx` | `'data-only'` | cart | F7 |
| `/checkout` | `_shop/_authed/checkout.tsx` | `'data-only'` | cart, quote | F10 |
| `/checkout/success/$number` | `_shop/_authed/checkout.success.$number.tsx` | `true` | order | F10 |
| `/account` | `_shop/_authed/account.index.tsx` | `true` | me | F10 |
| `/account/orders` | `_shop/_authed/account.orders.index.tsx` | `true` | orders | F10 |
| `/account/orders/$number` | `_shop/_authed/account.orders.$number.tsx` | `true` | order | F10 |
| `/login`, `/signup` | `_auth/login.tsx`, `_auth/signup.tsx` | `true` | — | F3; redirect away if logged in |
| `/admin/*` | `admin/*` | `false` | — | S1 (stretch) |
| `/sitemap.xml`, `/robots.txt` | server routes | — | — | Q3 |
| `/api/health` | `api/health.ts` server route | — | — | P0-2 |

**Localstead marketplace** (`src/routes/services*`), all under the `services.tsx` layout:

| URL | File | Notes |
|---|---|---|
| `/services` | `services/index.tsx` | Discovery: ZIP, query, category, price, mode, date and page in the URL |
| `/services/$slug` | `services/$slug.tsx` | Listing, terms, verified reviews, report listing |
| `/services/$slug/book` | `services/$slug.book.tsx` | `ssr: 'data-only'`. `?date=&start=` survive sign-in, notes are kept in sessionStorage. |
| `/services/appointments` | `services/appointments.tsx` | Customer appointments, actions, payment, review, notification settings |
| `/services/jobs` | `services/jobs.tsx` | Job posts and quotes (customer and provider views) |
| `/services/apply` | `services/apply.tsx` | Provider application: draft, submit, revise |
| `/services/workspace`, `/services/workspace/$provider` | `services/workspace/*` | Role-gated listings, calendar, coverage, team, payouts, requests |
| `/services/workspace/$provider/preview/$listing` | `services/workspace/$provider_.preview.$listing.tsx` | Customer view before publishing |
| `/services/workspace/$provider/calendar` | `services/workspace/$provider.calendar.ts` | Server route: private .ics export |
| `/services/staff` | `services/staff.tsx` | Staff queues (`?queue=&show=&q=`) and worker health |
| `/services/login`, `/signup`, `/forgot-password`, `/reset-password` | `services/*.tsx` | Branded account and recovery screens. Redirects are allow-listed in `lib/auth-redirect.ts`. |

`_authed` is a pathless layout whose `beforeLoad` throws `redirect({ to: '/login', search: { redirect: location.href } })` when `context.session.user` is null.

**Quick view (F9):** catalog routes accept `?quickView=<slug>`; product card links use `mask` to `/products/$slug` with `unmaskOnReload: true`.

## 6. Auth & session flow (BFF)

Cookies set by the Start server (all `httpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `COOKIE_SECURE=true`):

| Cookie | Value | Max-Age |
|---|---|---|
| `ec_access` | Django access JWT | 60 min |
| `ec_refresh` | Django refresh JWT | 30 days |
| `ec_cart` | guest cart UUID | 30 days |
| `theme` | `light` \| `dark` \| `system` (NOT httpOnly) | 1 year |

**`djangoMiddleware`** (function middleware attached to every server fn that hits Django):
1. Read `ec_access`, `ec_refresh`, `ec_cart`.
2. If `ec_refresh` exists and (`ec_access` missing **or** expires in < 30 s, decoded without verifying) → `POST /api/users/token/refresh/` → set new `ec_access`. If refresh fails with 401 → delete both auth cookies.
3. Build an `openapi-fetch` client with `Authorization: Bearer <access>` (if any), `X-Cart-Token` (if any), `X-Forwarded-For: <client ip>`.
4. Wrap the client so a Django `401` once triggers refresh + retry (one retry max).
5. If any Django response includes a cart `token` (a guest cart was created), set `ec_cart`.
6. Pass `{ django, isAuthenticated }` in `context` via `next({ context })`.

**Login (`login` server fn):** POST Django `/api/users/login/` → set `ec_access` + `ec_refresh` → if `ec_cart` present: POST `/api/cart/merge/` `{ token }` → delete `ec_cart` → return `{ user }`. Client then: `queryClient.setQueryData(sessionKey, { user })`, invalidate `cart`, `router.invalidate()`, navigate to `search.redirect ?? '/'`.

**Signup:** register → then same as login (auto-login).

**Logout:** POST Django `/api/users/logout/` with refresh → delete auth cookies (keep nothing) → client resets session query, clears cart collection, `router.invalidate()`.

**Session in router context:** root `beforeLoad` does `const session = await context.queryClient.fetchQuery(sessionQueryOptions())` (`staleTime: 5 min`) → returns `{ session }`. `getSession` server fn returns `{ user: null }` when there is no valid token (never throws for anon).

**CSRF:** server functions are same-origin; with a custom `src/start.ts` you must register `createCsrfMiddleware` (see Start docs). `SameSite=Lax` cookies are a second layer.

**Throttling:** because all Django traffic comes from the Start server, Django must trust `X-Forwarded-For` from exactly one proxy (`NUM_PROXIES = TRUSTED_PROXY_COUNT`). Django must not be publicly reachable in production (document in S3).

## 7. Data-fetching conventions

- Every read has a **`queryOptions` factory** in `src/lib/queries/*.ts` whose `queryFn` calls a server fn. Keys come only from `src/lib/queries/keys.ts`:
  ```ts
  export const qk = {
    session: ['session'] as const,
    categories: ['categories'] as const,
    category: (slug: string) => ['categories', slug] as const,
    brands: ['brands'] as const,
    items: (params: ItemListParams) => ['items', 'list', params] as const,
    facets: (params: ItemListParams) => ['items', 'facets', params] as const,
    item: (slug: string) => ['items', 'detail', slug] as const,
    related: (slug: string) => ['items', 'related', slug] as const,
    reviews: (slug: string, page: number) => ['reviews', slug, page] as const,
    reviewSummary: (slug: string) => ['reviews', slug, 'summary'] as const,
    cart: ['cart'] as const,
    quote: ['cart', 'quote'] as const,
    orders: (page: number) => ['orders', 'list', page] as const,
    order: (number: string) => ['orders', 'detail', number] as const,
  }
  ```
- **Loaders** prefetch with the loader API the installed Query version recommends (`context.queryClient.query(...)` per current docs; `ensureQueryData` in older versions). **Awaited** = critical above-the-fold data. **Not awaited** = streamed (component uses `useSuspenseQuery` inside `<Suspense>`).
- **Components** read with `useSuspenseQuery(options)` (SSR + streaming) — not `useQuery` for SSR'd data.
- Router options: `defaultPreload: 'intent'`, `defaultPreloadStaleTime: 0` (Query owns caching), `scrollRestoration: true`, `defaultViewTransition` (see F5/F6).
- Default `staleTime`: catalog 60 s, categories/brands 10 min, session 5 min, cart 0 (DB-managed), orders 30 s.
- **Errors:** query server fns **throw** `ApiError` (caught by route `errorComponent`; `not_found` → `throw notFound()`). **Mutation** server fns used by forms **return** a discriminated result `{ ok: true, data } | { ok: false, error: ApiErrorBody }` so field errors survive serialization.

## 8. Code conventions

- TS strict; path alias `@/` → `src/`.
- Server-only modules end in `.server.ts` and are imported only inside server fn handlers / middleware.
- Components: function components, named exports, one component per file for anything reused. Props typed with `type XProps = {...}`.
- Styling: Tailwind utilities + `cn()`; variants via `cva`. No inline styles except `viewTransitionName`.
- Accessibility: every interactive element keyboard reachable; Radix primitives for menus/dialogs; images have meaningful `alt`.
- Python: ruff (format + lint), type hints on services, business logic in `services.py` (not views), views thin.
- Tests colocated: `backend/<app>/tests/test_*.py`; `frontend/web/src/**/*.test.ts(x)`; `frontend/web/e2e/*.spec.ts`.

## 9. Shared files & ownership

| File | Owner | Others may |
|---|---|---|
| `Makefile` | P0-1 | append targets |
| `backend/config/settings.py` | B1 | append app-specific settings in a clearly marked block |
| `backend/config/urls.py` | B1 (pre-wires **all** includes, see B1) | nothing |
| `backend/schema.yml` | generated | regenerate |
| `frontend/web/src/routes/__root.tsx` | F3 (after P0-2 creates it) | F1 may add theme class/script; F4 adds providers |
| `frontend/web/src/router.tsx` | F2 | F5 adds view-transition/route-mask options, F9 adds `routeMasks` |
| `frontend/web/src/start.ts` | F3 | append middleware |
| `frontend/web/src/lib/queries/keys.ts` | F2 | append keys |
| `frontend/web/src/lib/api/types.ts` | F2 | append aliases |
| `frontend/web/src/routes/_shop.tsx` | F4 | F7 mounts CartDrawer, F8 mounts CommandPalette (one line each) |
| `frontend/web/package.json` | P0-2 | add deps from §4 list |
