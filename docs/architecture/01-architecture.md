# 01 — Architecture

Localstead is one TanStack Start app in front of one Django REST Framework API.
It serves two products: the Localstead services marketplace under `/services`
and the Ecom electronics store at `/`.

## 1. System overview

```
┌──────────── Browser ─────────────┐
│ TanStack Router (client nav)     │   product images: Django /media/ ─────────────────────────┐
│ TanStack Query cache             │                                                           │
│ TanStack DB (cart, saved items)  │                                                           │
└───────────────┬──────────────────┘                                                           │
                │ HTML (SSR, streaming) + server-function RPC (same origin, cookies)           │
┌───────────────▼──────────────────────────────────────────┐                                   │
│ TanStack Start server (Node, :3000)                      │                                   │
│  • SSR and server functions (createServerFn)             │                                   │
│  • session helpers in src/server/session.server.ts       │                                   │
│  • server routes: /api/health, /sitemap.xml, /robots.txt │                                   │
│    and the provider .ics export                          │                                   │
│  • cookies: ec_access, ec_refresh, ec_cart, theme        │                                   │
└───────────────┬──────────────────────────────────────────┘                                   │
                │ server-to-server HTTP: Bearer access token, X-Cart-Token                      │
┌───────────────▼──────────────────────────────────────────┐                                   │
│ Django 5.2 + DRF (:8000)                                 │◄──────────────────────────────────┘
│  apps: core, users, items, reviews, cart, orders,        │
│        services (Localstead)                             │
│  SimpleJWT, drf-spectacular, django-filter               │
│  SQLite by default, PostgreSQL via DATABASE_URL          │
└──────────────────────────────────────────────────────────┘
```

A separate worker process, `manage.py run_service_jobs --interval 30`, shares the
Django database. It expires marketplace requests, delivers queued appointment
emails with retries, imports calendar files and writes a heartbeat. Marketplace
booking guarantees, such as non-overlapping appointments, rely on PostgreSQL
exclusion constraints. Their concurrency tests skip themselves on SQLite.

**Key principle:** the browser only talks to the Start server (plus Django media
for images). Every Django call happens on the Start server inside a server
function, so JWTs never reach browser JavaScript and Django needs no CORS.

## 2. Repo layout

```
localstead/
├── Makefile                  # setup, dev, seed, schema, check, e2e, db-* targets
├── AGENTS.md                 # working notes for coding agents
├── .github/workflows/ci.yml  # backend, web and e2e jobs
├── docs/
│   ├── architecture/         # this doc, API contract, design system
│   ├── marketplace-runbook.md
│   ├── service-marketplace-plan.md   # plan and acceptance record
│   └── plan-archive/         # finished storefront migration plan
├── backend/
│   ├── config/               # settings, urls, wsgi, asgi
│   ├── core/  users/  items/  reviews/  cart/  orders/
│   ├── services/             # Localstead: providers, listings, availability, bookings,
│   │                         # quotes, payments, reviews, staff queues, worker commands
│   ├── seed_media/           # committed seed images (media/ is generated)
│   └── schema.yml            # generated OpenAPI document (committed)
└── frontend/web/             # TanStack Start app
    ├── e2e/                  # Playwright specs (+ backend.ts helpers)
    └── src/
        ├── router.tsx  routeTree.gen.ts (generated)
        ├── routes/           # file routes, see §5
        ├── server/           # django.server.ts (API client), session.server.ts (cookies, refresh)
        ├── lib/              # server functions and helpers per area; api/schema.gen.ts (generated)
        ├── components/       # store and marketplace components; ui/ holds shadcn primitives
        ├── styles/           # app.css (store, Tailwind v4) and services.css (Localstead)
        └── tests/            # Vitest unit tests
```

Backend tests live next to each app as `test_*.py` or in a `tests/` package.

## 3. Ports, env, commands

| Service | URL |
|---|---|
| Start | `http://localhost:3000` |
| Django | `http://127.0.0.1:8000` (admin at `/admin/`, Swagger UI at `/api/docs/` in DEBUG) |
| E2E | Django `:8001`, store build `:3001`, the same build with `SERVICES_HOME=true` on `:3002` |

**Backend `.env`** (see `backend/.env.example`): `DJANGO_SECRET_KEY`,
`DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, `DATABASE_URL` (SQLite when unset),
`MEDIA_PUBLIC_URL`, `TRUSTED_PROXY_COUNT`. Marketplace settings (fee, throttles,
worker staleness, email, Stripe test keys) are listed with defaults at the end of
the example file.

**Frontend `.env`** (see `frontend/web/.env.example`). These are server-only and
take no `VITE_` prefix: `DJANGO_API_URL`, `COOKIE_SECURE`, and optionally
`SERVICES_HOME=true` to make `/services` the homepage (`/?shop=true` keeps the
store). Read `process.env.*` inside handlers, never at module top level.

| Target | What it does |
|---|---|
| `make setup` | `uv sync`, migrate, seed the store; `npm ci` in `frontend/web` |
| `make dev` | Django and the Start dev server in parallel |
| `make marketplace-demo` | Migrate and load Localstead demo workshops and one account per role |
| `make schema` | Regenerate `backend/schema.yml` and `src/lib/api/schema.gen.ts` |
| `make check` | Backend: ruff, Django checks, migration check, pytest. Web: lint, typecheck, Vitest, build |
| `make e2e` | Playwright on Chromium and WebKit against throwaway local services |
| `make db-setup` / `db-up` / `db-down` / `db-shell` | PostgreSQL 17 in Docker |

## 4. Dependencies

**Backend (uv):** `django~=5.2`, `djangorestframework`,
`djangorestframework-simplejwt`, `django-filter`, `drf-spectacular`,
`django-environ`, `pillow`, `psycopg[binary]`, `stripe`, `icalendar`,
`recurring-ical-events`. Dev: `pytest`, `pytest-django`, `ruff`, `factory-boy`.

**Frontend (npm):** TanStack Start, Router, Query (with SSR integration), DB,
Form, Pacer, Table and Virtual; React 19; `openapi-fetch` with
`openapi-typescript`; `zod`; Tailwind v4 with shadcn/Radix primitives
(`radix-ui`), `cmdk`, `vaul`, `sonner`, `lucide-react`, Geist fonts; Stripe
Elements. Quality: ESLint with the TanStack Query and Router plugins, Prettier,
Vitest, Playwright with `@axe-core/playwright`.

## 5. Route map (`frontend/web/src/routes/`)

**Ecom store**

| URL | File | Notes |
|---|---|---|
| `/` | `index.tsx` | Home. Redirects to `/services` when `SERVICES_HOME=true` (unless `?shop=true`). |
| `/c/$slug`, `/collections/$name`, `/search` | `c/$slug.tsx`, `collections/$name.tsx`, `search.tsx` | Catalog with filters in the URL |
| `/products/$slug` | `products/$slug.tsx` | Product detail and reviews |
| `/cart`, `/checkout`, `/payment/$number` | `cart.tsx`, `checkout.tsx`, `payment/$number.tsx` | Cart, checkout, Stripe test payment |
| `/order/$number`, `/confirmation/$number` | `order/$number.tsx`, `confirmation/$number.tsx` | Order status |
| `/wishlist`, `/compare` | `wishlist.tsx`, `compare.tsx` | Browser-local saved items |
| `/account`, `/login`, `/signup` | `account.tsx`, `login.tsx`, `signup.tsx` | Account and auth |
| `/admin`, `/admin/orders`, `/admin/products` | `admin.tsx`, `admin/*` | Staff dashboard |
| `/api/health`, `/sitemap.xml`, `/robots.txt` | server routes | |

**Localstead marketplace**, all under the `services.tsx` layout (header,
footer, session loader):

| URL | File | Notes |
|---|---|---|
| `/services` | `services/index.tsx` | Discovery: ZIP, query, category, price, mode, date and page in the URL |
| `/services/$slug` | `services/$slug.tsx` | Listing, terms, verified reviews, report listing |
| `/services/$slug/book` | `services/$slug.book.tsx` | `ssr: 'data-only'`. `?date=&start=` survive sign-in; notes are kept in sessionStorage. |
| `/services/appointments` | `services/appointments.tsx` | Customer appointments, actions, payment, review, notification settings |
| `/services/jobs` | `services/jobs.tsx` | Job posts and quotes (customer and provider views) |
| `/services/apply` | `services/apply.tsx` | Provider application: draft, submit, revise |
| `/services/workspace`, `/services/workspace/$provider` | `services/workspace/*` | Role-gated requests, listings, hours, service area, team, payouts |
| `/services/workspace/$provider/preview/$listing` | `services/workspace/$provider_.preview.$listing.tsx` | Customer view before publishing |
| `/services/workspace/$provider/calendar` | `services/workspace/$provider.calendar.ts` | Server route: private .ics export |
| `/services/staff` | `services/staff.tsx` | Staff queues (`?queue=&show=&q=`) and worker health |
| `/services/login`, `/signup`, `/forgot-password`, `/reset-password` | `services/*.tsx` | Branded account screens. Redirects are allow-listed in `lib/auth-redirect.ts`. |

## 6. Auth and session

Cookies are set by the Start server: `httpOnly`, `SameSite=Lax`, `Path=/`, and
`Secure` when `COOKIE_SECURE=true`.

| Cookie | Value | Max-Age |
|---|---|---|
| `ec_access` | Django access JWT | 60 min |
| `ec_refresh` | Django refresh JWT | 30 days |
| `ec_cart` | guest cart UUID | 30 days |
| `theme` | `light`, `dark` or `system` (not httpOnly) | 1 year |

`sessionClient()` in `src/server/session.server.ts` returns an `openapi-fetch`
client for Django. When a refresh cookie exists and the access token is missing
or expiring, it refreshes once per request (shared through a `WeakMap` keyed by
the request) and rewrites `ec_access`. Login stores both tokens and merges the
guest cart; logout deletes the auth cookies. Route loaders that need a user call
`getSession()` and `throw redirect(...)` to the matching login page.

Django trusts `X-Forwarded-For` from exactly `TRUSTED_PROXY_COUNT` proxies for
throttling. Auth endpoints are throttled to 10 requests per minute by default.

## 7. Data fetching

- Server functions (`createServerFn`) live in `src/lib/*.ts` for each area, or
  next to the component that uses them. They call `sessionClient()` and return
  plain data. Mutations used by forms return messages rather than throwing, so
  errors survive serialization.
- Loaders fetch with `context.queryClient.ensureQueryData(...)` or call server
  functions directly. Components read SSR data with `useSuspenseQuery`, and use
  `useQuery` for client-only panels such as notification settings.
- The generated API types in `src/lib/api/schema.gen.ts` type every Django call.
  Regenerate them with `make schema`; never edit them by hand.

## 8. Code conventions

- TypeScript strict, `@/` → `src/`. Server-only modules end in `.server.ts`.
- Route options follow the TanStack Router ESLint order (for example `loader`
  before `head`).
- Store styling uses `styles/app.css` (Tailwind v4 tokens and plain CSS).
  Localstead styling lives in `styles/services.css` under `.market` and
  `.market-palette` (see [design system](06-design-system.md#7-localstead-marketplace)).
- Accessibility: every control is keyboard reachable and labelled; Radix
  primitives for menus and dialogs; axe runs in the e2e suite.
- Python: ruff (format and lint), business logic in modules rather than views,
  thin views.
