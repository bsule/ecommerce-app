# Task Board

Legend: ⬜ todo · 🟡 in progress (agent / branch) · 🔵 in review (PR #) · ✅ done (PR #) · ⛔ blocked (reason)

Status reflects the local migration branch. 🟡 denotes a working implementation with acceptance criteria still open.

| ID | Task | Depends on | Status |
|---|---|---|---|
| P0-1 | Backend restructure (move out of venv, uv, gitignore, Makefile) | — | ✅ Django relocated, uv lockfile, fresh SQLite migrations and seed source verified |
| P0-2 | Scaffold `frontend/web` (TanStack Start + TS) | — | ✅ TanStack Start scaffold, health route, Node build and npm toolchain verified |
| B1 | Core app, settings/env, deps, error envelope, pagination, OpenAPI schema | P0-1 | ✅ Settings, health, error handler, pagination and generated OpenAPI |
| B2 | Catalog models (Category tree, Brand, Item, ItemImage) + seed | B1 | 🟡 Catalog model extensions, hierarchy, demo data and admin. Preserved existing migrations and internal field names. Detailed specs remain open. |
| B3 | Catalog API (list/filter/sort/facets/detail/related/categories/brands) | B2 | 🟡 Public catalog, filters, facets, categories, brand and related endpoints. Optional staff API and exhaustive query tests remain open. |
| B4 | Reviews app | B2 | 🟡 Review list, create, delete, aggregates and order-backed purchase flags. Browser review flow passes on Chromium and WebKit. Concurrent-write verification remains open. |
| B5 | Auth/users endpoints | B1 | ✅ JWT, registration, profile, password changes and blacklist tested |
| B6 | Cart v2 (guest carts, merge, stock checks) | B2 | 🟡 Guest carts, merge, quantity, stock checks and idempotent removal. Concurrent mutation and database portability checks remain open. |
| B7 | Orders app + checkout | B6, B5 | 🟡 SQLite mock checkout, quote, order snapshots, ownership and idempotent retry tested. Seeded order history and concurrent checkout tests remain open. |
| F1 | Design system, Tailwind v4, shadcn, theme, tooling | P0-2 | 🟡 Tailwind, Geist, responsive layouts and persistent themes. Used native controls and dialogs. Shadcn primitives and design preview remain open. |
| F2 | Data layer (types gen, Django client, query options, catalog server fns) | P0-2, B1 | 🟡 OpenAPI types, typed server functions, SSR Query and Zod search. Shared typed API error/middleware refinements remain open. |
| F3 | Auth BFF (cookies, middleware, session, login/signup pages) | F2, B5 | 🟡 HTTP-only JWTs, login/signup/logout and refresh support. Per-request refresh deduplication and broader redirects remain open. |
| F4 | App shell + shared commerce components | F1, F2 | 🟡 Shared shell, product cards, prices and basic fallbacks. Mega menu and expanded shell components remain open. |
| F5 | Catalog pages (URL filters, facets, pagination, collections, search) | F4, B3 | 🟡 Search, categories, collections, filters and URL pagination. Refined sidebar and per-category filtering remain open. |
| F6 | Product detail page (streaming, view transitions, reviews) | F4, B3, B4 | 🟡 SSR product details, gallery, reviews and streamed related items. Review pagination uses URL state. Sticky add bar remains open. |
| F7 | Cart (TanStack DB, drawer, cart page, guest merge) | F3, B6 | 🟡 Guest cart, drawer, merge and optimistic quantity changes through TanStack Query. TanStack DB cart collection and debounced quantity writes remain open. |
| F8 | ⌘K command palette | F2, F4 | 🟡 Keyboard shortcut, modal search, Pacer debounce and intent loading. Arrow-key result selection passes on Chromium and WebKit. Recent searches remain open. |
| F9 | Quick view (route masking) | F5, F6 | 🟡 Masked quick view, Escape and reload covered on Chromium and WebKit. Focus and scroll regressions need dedicated coverage. |
| F10 | Checkout, order confirmation, account & orders | F3, F7, B7 | 🟡 Checkout, decline handling, profile/password forms and order history. Stepwise checkout and dedicated confirmation page remain open. |
| F11 | Compare, wishlist, recently viewed | F5, F6 | 🟡 TanStack DB local collections and SSR compare links. Price-drop refresh and cross-tab browser tests remain open. |
| F12 | Home page (bento) | F4, B3 | 🟡 Responsive home bento, category links, featured products and recently viewed. Additional merchandising rails remain open. |
| Q1 | Playwright E2E suite | F5–F12 | 🟡 Playwright covers browse, quick view, themes, wishlist/compare, cart, checkout, account and core SEO on Chromium and WebKit. Full planned scenario matrix remains open. |
| Q2 | Accessibility + performance pass | F5–F12 | 🟡 Automated axe in both themes and local Lighthouse desktop budgets verified. VoiceOver and full manual keyboard walkthrough remain open. |
| Q3 | SEO: head meta, JSON-LD, sitemap/robots server routes | F5, F6 | 🟡 Sitemap, robots, noindex search and product metadata. Product and category canonical and breadcrumb metadata are present. External Rich Results validation remains open. |
| Q4 | Cutover: delete old app, README, CI | Q1, Q2 | 🟡 Legacy frontend removed, docs archived, README and CI in place. Hosted CI and remaining Phase 3 verification are pending. |
| S1 | (stretch) Admin dashboard (Table + Virtual, `ssr:false`) | Q4 | 🟡 Local dashboard, virtualized products, inventory edits, status filtering and shipment actions. Bulk visibility, column controls and the optional large-catalog seed are available. |
| S2 | (stretch) Stripe test-mode payments | Q4 | 🟡 Optional Elements checkout, signed webhooks and inventory reconciliation are covered with a mocked Stripe API. Stripe sandbox credentials are needed for an external integration run. |
| S3 | (stretch) Deployment | Q4 | Out of scope. Local use only. |
| PG1 | Postgres + full-text search | Q4 | ✅ Local PostgreSQL 17, migrations and seed, ranked and typo-tolerant search, and concurrent checkout verified. SQLite remains available. |

## Contract change log
- The v2 OpenAPI schema and generated frontend types are current. Run `make schema` after API changes.
- The catalog fixture is derived from the [legacy export](reference/items_v1.json). The archived venv and its database are ignored locally.
