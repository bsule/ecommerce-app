# 07 — Quality, Cutover & Stretch Tasks

## 1. `make check` (must pass on every PR)

```
backend:
  uv run ruff check . && uv run ruff format --check .
  uv run python manage.py check
  uv run python manage.py makemigrations --check --dry-run     # no missing migrations
  uv run pytest -q
  uv run python manage.py spectacular --file /tmp/schema.yml --validate --fail-on-warn
  diff -q /tmp/schema.yml schema.yml                            # committed schema is current
web:
  npm run gen:api && git diff --exit-code src/lib/api/schema.gen.ts   # types match committed schema
  npm run lint
  npm run typecheck
  npm run test
  npm run build
```

## 2. Testing strategy

| Layer | Tool | Scope | Owner |
|---|---|---|---|
| Backend unit/API | pytest + pytest-django + factory-boy | Every endpoint in the contract: happy path, auth, validation, error envelope, query counts | Each B-task |
| Frontend unit | Vitest (+ Testing Library for a few components) | Pure logic: search schemas/reducers, format/cents math, Luhn/card helpers, redirect sanitizer, JWT exp helpers, Zod form schemas, cart row mapping | Each F-task |
| Frontend component | Vitest + Testing Library + MSW | Only for tricky interactive pieces: QuantityStepper debounce, FilterSidebar → navigate calls, CommandPalette keyboard | F5, F7, F8 |
| E2E | Playwright (Chromium + WebKit) against real Django (seeded test DB) + real Start dev/preview server | User journeys (below) | Q1 |
| A11y | `@axe-core/playwright` in E2E + manual keyboard pass | Every page | Q2 |
| Perf | Lighthouse CI (local) on `/`, `/c/phones`, `/products/iphone-15` | Budgets below | Q2 |

### Test data
- E2E uses a dedicated SQLite file: `DATABASE_URL=sqlite:///e2e.sqlite3`, `manage.py migrate && manage.py seed --reset` in Playwright `globalSetup`.
- Deterministic seed (`seed=42`). Demo users: `demo/demo12345!`, `admin/admin12345!`.

---

## Q1 — Playwright E2E suite

**Owns:** `frontend/web/e2e/**`, `frontend/web/playwright.config.ts`
**Depends on:** F5–F12

Journeys (one spec file each):
1. `browse.spec.ts`: home → mega menu → Phones → filter Apple + price → URL contains the filters → reload keeps them → Back removes the last filter → sort by price ↓ → page 2 via pagination.
2. `search.spec.ts`: ⌘K → type "air" → arrow down → Enter → lands on the PDP. `/search?q=zzz` shows the empty state.
3. `quickview.spec.ts`: Quick view opens the modal, URL is `/products/…`, Esc closes, scroll position kept, reload on the masked URL shows the full PDP.
4. `pdp.spec.ts`: gallery thumbnails, specs tab, reviews stream in, review pagination updates the URL.
5. `guest-cart.spec.ts`: add 2 items as guest → drawer shows them → reload persists → stepper + remove + undo.
6. `auth.spec.ts`: signup new user → logged in → logout → login with wrong password error → login → redirect back.
7. `merge-and-checkout.spec.ts`: guest adds item → checkout → redirected to login → login → cart merged → fill checkout → decline card shows error → approve card → success page → orders list contains it → cart empty.
8. `wishlist-compare.spec.ts`: heart 2 items → `/wishlist` → compare 3 items → `/compare?ids=…` → open the same URL in a new context → identical table.
9. `review.spec.ts`: logged in user writes a review → the average updates → duplicate review prevented → delete.
10. `theme.spec.ts`: toggle dark → reload → no flash (screenshot of the first paint has the `dark` class).
11. `errors.spec.ts`: unknown product → 404 page with status 404; `/c/does-not-exist` → 404; garbage search params → defaults.
12. `security.spec.ts`: after login, `document.cookie` contains no `ec_access`/`ec_refresh`; server fn endpoints reject cross-origin POST (CSRF).

Acceptance: all specs green on Chromium and WebKit, run via `make e2e`, total runtime < 5 min.

---

## Q2 — Accessibility & performance pass

**Owns:** fixes anywhere (coordinate in PR description), `frontend/web/lighthouserc.json`
**Depends on:** F5–F12

- axe: zero serious/critical violations on all routes (add an `a11y.spec.ts` that visits each route in both themes).
- Keyboard-only walkthrough of journeys 1, 5 and 7. Document the results in the PR.
- Screen reader smoke test (VoiceOver): PDP and cart drawer announcements.
- Budgets (Lighthouse desktop, local production build):
  | Page | Perf | A11y | LCP | CLS | JS (gz, route) |
  |---|---|---|---|---|---|
  | `/` | ≥ 90 | ≥ 95 | < 2.0 s | < 0.05 | < 180 KB |
  | `/c/phones` | ≥ 90 | ≥ 95 | < 2.0 s | < 0.05 | < 180 KB |
  | `/products/iphone-15` | ≥ 90 | ≥ 95 | < 2.0 s | < 0.05 | < 200 KB |
- Image work: add `width`/`height` attributes, `fetchpriority="high"` on LCP images, `decoding="async"` on others. Optional: generate 400/800/1200px WebP variants in the seed command (Pillow) and emit `srcset` (requires a contract addition `image_srcset`; coordinate).
- Check that devtools are excluded from the production bundle.

---

## Q3 — SEO & server routes [TS-★ server routes]

**Owns:** `src/routes/sitemap[.]xml.ts`, `src/routes/robots[.]txt.ts`, `src/lib/seo/**`, head additions in route files (additive)
**Depends on:** F5, F6

- `/sitemap.xml` server route (`server.handlers.GET`): fetch categories + all items (paginate through `listItems` with `page_size=48`) and emit XML with `<loc>` for home, categories, collections and products. `Cache-Control: public, max-age=3600`.
- `/robots.txt`: allow all, disallow `/account`, `/checkout`, `/cart`, `/wishlist`, `/compare`, and point to the sitemap.
- PDP JSON-LD `Product` (name, image, description, brand, sku=slug, offers{price, priceCurrency, availability}, aggregateRating) via `head().scripts`.
- `BreadcrumbList` JSON-LD on catalog pages and the PDP.
- Canonical URLs: catalog pages canonicalize to the path without filters except `page` (`page>1` canonical includes the page). `/search` is `noindex`.
- Open Graph/Twitter meta on home, catalog and PDP.

Acceptance: sitemap validates, Rich Results Test passes for a PDP (manual), and every page has a unique title + description.

---

## Q4 — Cutover

**Owns:** `frontend/ecommerceReact/**` (deletion), root `README.md`, `.github/workflows/ci.yml`, `Makefile` cleanup
**Depends on:** Q1, Q2

1. Confirm feature parity with the old app (login, signup, logout, browse, search, categories, item detail, cart add/remove) and list it in the PR.
2. `git rm -r frontend/ecommerceReact`.
3. CI (`.github/workflows/ci.yml`): jobs `backend` (uv, `make check` backend part), `web` (Node 24, npm ci, web part), `e2e` (needs both; Playwright with browsers cache; upload the report on failure). Trigger on PRs and pushes to main.
4. Rewrite the root `README.md`: stack badges (Django, DRF, TanStack Start/Router/Query/DB/Form/Pacer, Tailwind, shadcn), architecture diagram (from `01-architecture.md`), the "TanStack showcase" list with links to the implementing files, setup (`make setup && make dev`), demo credentials, screenshots/GIFs (record new ones).
5. Move `docs/plan/` → `docs/architecture/` (keep `01`, `02`, `06`. Archive the rest under `docs/plan-archive/`).

---

## Stretch tasks (only after Q4, and only if the user asks)

### S1 — Admin dashboard [TS-★ Table + Virtual + `ssr: false`]
- Routes `/admin` (layout `beforeLoad` requires `user.is_staff`. This needs `is_staff` added to the `User` contract), `/admin/products`, `/admin/orders`.
- `ssr: false` for the whole subtree (dashboard UI doesn't need SSR — a deliberate showcase of selective SSR).
- Products table: TanStack Table (sorting, column filters, global filter, column visibility, row selection), TanStack Virtual for 1000+ rows (seed a `--bulk 1000` option generating variant items), inline edit of price/stock (PATCH `/api/items/<slug>/`) with optimistic updates, and bulk actions (activate/deactivate).
- Orders table: status filter, row expansion with lines, "mark shipped" action (needs a staff endpoint `PATCH /api/orders/<number>/` — contract addition).
- KPI header: revenue (sum of totals), orders count, average order value, top products (one aggregate staff endpoint `GET /api/admin/stats/`).

### S2 — Stripe test-mode payments
- Replace mock payment with a Stripe PaymentIntent: `POST /api/orders/` creates a pending order + PaymentIntent and returns `client_secret`; the frontend uses Stripe Elements; a webhook `POST /api/payments/stripe/webhook/` marks the order paid and decrements stock. Keep mock mode behind `PAYMENTS_PROVIDER=mock|stripe`.

### S3 — Deployment
- Options: Start on Cloudflare Workers / Netlify / a Node host; Django on Fly.io/Render with Postgres (after PG1); media on S3-compatible storage (`django-storages`). Django must only accept traffic from the Start server (private network or shared secret header `X-BFF-Secret` checked by middleware), because Django trusts `X-Forwarded-For` from it.
- Production settings: `DEBUG=false`, `SECURE_*` headers, `COOKIE_SECURE=true`, HTTPS only, `collectstatic` with WhiteNoise for admin static.
