# 04 — Frontend Foundation (`frontend/web`)

> TanStack APIs below follow the docs as of Dec 2026 (Start 1.x). **Always check the installed types**. If a name differs (e.g. `.validator` vs `.inputValidator`, `queryClient.query` vs `ensureQueryData`), use the installed one and add a one-line note in your PR.

---

## P0-2 — Scaffold the app

**Owns:** `frontend/web/**` (bootstrap only)
**Depends on:** —

### Steps
1. Create `frontend/web` from the official TanStack Start React template (`npm create @tanstack/start@latest` or the "build from scratch" guide). Use **npm**, TypeScript, React 19. Remove the template's demo routes.
2. `vite.config.ts`:
   ```ts
   import { defineConfig } from 'vite'
   import { tanstackStart } from '@tanstack/react-start/plugin/vite'
   import viteReact from '@vitejs/plugin-react'
   import tailwindcss from '@tailwindcss/vite'
   export default defineConfig({
     server: { port: 3000 },
     resolve: { tsconfigPaths: true },
     plugins: [tailwindcss(), tanstackStart(), viteReact()], // react plugin AFTER start
   })
   ```
3. `tsconfig.json`: `strict: true`, `noUncheckedIndexedAccess: true`, `jsx: react-jsx`, `moduleResolution: Bundler`, `module: ESNext`, `target: ES2022`, `skipLibCheck: true`, `paths: { "@/*": ["./src/*"] }`. **Do not** enable `verbatimModuleSyntax` (Start docs warn against it).
4. `package.json` scripts:
   ```json
   {
     "dev": "vite dev",
     "build": "vite build",
     "start": "node .output/server/index.mjs",
     "typecheck": "tsc --noEmit",
     "lint": "eslint .",
     "format": "prettier --write .",
     "test": "vitest run",
     "test:watch": "vitest",
     "e2e": "playwright test",
     "gen:api": "openapi-typescript ../../backend/schema.yml -o src/lib/api/schema.gen.ts"
   }
   ```
   (Adjust `start` to the actual build output path of the installed Start version.)
5. Minimal `src/router.tsx` (`getRouter()`), `src/routes/__root.tsx` (shell with `HeadContent`/`Scripts`), `src/routes/index.tsx` placeholder "Hello", `src/routes/api/health.ts` server route returning `Response.json({ status: 'ok' })`.
6. `.env.example` per `01-architecture.md` §3. `.gitignore` additions.
7. ESLint flat config (typescript-eslint, react-hooks, `@tanstack/eslint-plugin-query`, `@tanstack/eslint-plugin-router`), Prettier (+ tailwind plugin), Vitest config (jsdom, `@/` alias), Playwright config skeleton (`webServer` entries for Django `make dev-backend` and `npm run dev`, baseURL `http://localhost:3000`).
8. Append Makefile targets `dev-web`, web parts of `check`, `e2e`.

### Acceptance
- `npm run dev` → `http://localhost:3000` renders; `/api/health` returns JSON.
- `npm run typecheck && npm run lint && npm run test && npm run build` pass (with an example test).

---

## F1 — Design system, theme, UI primitives

**Owns:** `src/styles/**`, `src/components/ui/**`, `components.json`, `src/lib/utils.ts`, `src/lib/site.ts`, `src/server/fns/theme.ts`, `src/components/layout/ThemeToggle.tsx`, `src/routes/_dev/design.tsx` (dev-only kitchen-sink page)
**Depends on:** P0-2
**Read:** `06-design-system.md` in full.

### Steps
1. Tailwind v4: `src/styles/app.css` with `@import "tailwindcss";`, `@theme` tokens from `06-design-system.md` §2 (OKLCH colors, radii, fonts, shadows, easing), and a `.dark` variant (`@custom-variant dark (&:where(.dark, .dark *));`). Import fonts `@fontsource-variable/geist` and `@fontsource-variable/geist-mono`.
2. `npx shadcn@latest init` (Tailwind v4 mode, CSS variables, `@/components/ui`). Add primitives: `button, input, label, textarea, select, checkbox, radio-group, slider, switch, badge, card, separator, skeleton, sheet, dialog, drawer, dropdown-menu, navigation-menu, popover, tooltip, tabs, accordion, command, scroll-area, breadcrumb, pagination, sonner, toggle-group, avatar, table, form-field` (whatever exists in shadcn; skip missing). Restyle the defaults to match the tokens (radius, focus ring, font weights). shadcn output can be edited lightly. Don't restructure it.
3. Extra `Button` variants: `primary` (accent), `secondary`, `outline`, `ghost`, `link`, `destructive`; sizes `sm | md | lg | icon`; a `loading` prop showing a spinner and `aria-busy`.
4. **Theme:**
   - `theme` cookie (`light|dark|system`, not httpOnly, 1y).
   - `getTheme` server fn (GET) reads the cookie, default `system`. `setTheme` server fn (POST, validator `z.enum([...])`) sets it.
   - In `__root.tsx` (coordinate with F3, see ownership table): `<html className={theme === 'dark' ? 'dark' : ''} suppressHydrationWarning>`. For `system`, inject a tiny inline `<script>` in head that adds `dark` when `matchMedia('(prefers-color-scheme: dark)')` matches. This prevents a flash of the wrong theme.
   - `ThemeToggle` (dropdown: Light / Dark / System) calls `setTheme` and updates the `<html>` class right away, then `router.invalidate()`.
5. `src/lib/site.ts`: `SITE = { name: 'Ecom', tagline: '…', currency: 'USD', locale: 'en-US' }`.
6. `/_dev/design` route (only registered when `import.meta.env.DEV`; otherwise `notFound()`) that shows every primitive in both themes. It's used for screenshots and review.
7. Reduced motion: global CSS `@media (prefers-reduced-motion: reduce)` disables view-transition animations and long transitions.

### Acceptance
- Kitchen-sink page shows all primitives correctly in light and dark mode with no hydration warnings.
- Theme persists across reloads with no flash (check with throttled CPU).
- Lighthouse a11y on the kitchen-sink page ≥ 95 (color contrast passes in both themes).

---

## F2 — Data layer

**Owns:** `src/router.tsx`, `src/server/django.server.ts`, `src/server/errors.ts`, `src/server/jwt.server.ts`, `src/server/fns/catalog.ts`, `src/server/fns/reviews.ts`, `src/lib/api/**`, `src/lib/queries/{keys,catalog,reviews}.ts`, `src/lib/format.ts`, `src/lib/search/catalog-search.ts`
**Depends on:** P0-2, B1. You can start against `02-api-contract.md` before B3 lands. Hand-write temporary types in `types.ts`, then switch to generated ones and run `npm run gen:api` after B3/B4 merge.

### Steps
1. **Types:** `npm run gen:api` → `src/lib/api/schema.gen.ts`. `src/lib/api/types.ts` exports friendly aliases taken from `components['schemas']`: `User, ItemSummary, ItemDetail, Facets, CategoryNode, CategoryDetail, Brand, Review, ReviewSummary, Cart, CartLine, Quote, Order, OrderSummary, Paginated<T>, ApiErrorBody`.
2. **`errors.ts`** (safe for both client and server):
   ```ts
   export type ApiErrorBody = { code: string; message: string; fields?: Record<string, string[]>; details?: Record<string, unknown> }
   export class ApiError extends Error { constructor(public status: number, public body: ApiErrorBody) { super(body.message) } }
   export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiErrorBody }
   export const isApiErrorCode = (e: unknown, code: string) => ...
   ```
3. **`django.server.ts`**: `createDjangoClient({ access?, cartToken?, forwardedFor? })` returns an `openapi-fetch` `createClient<paths>({ baseUrl: process.env.DJANGO_API_URL + '' })` with headers set and a middleware that turns non-2xx responses into thrown `ApiError` (parse the envelope; fallback `server_error`). Also export `unwrap()`. F3 wraps it with auth/refresh in `djangoMiddleware`. Until F3 lands, catalog fns use an anonymous client directly.
4. **Catalog server fns** (`src/server/fns/catalog.ts`). All `method: 'GET'`, inputs validated with Zod:
   - `listItems({ data: ItemListParams })` → `Paginated<ItemSummary>`
   - `getFacets({ data: ItemListParams })` → `Facets`
   - `getItem({ data: { slug } })` → `ItemDetail` (`item_not_found` → `throw notFound()`)
   - `getRelated({ data: { slug } })`, `listCategories()`, `getCategory({ data: { slug } })` (404 → notFound), `listBrands()`
   - Reviews (`reviews.ts`): `listReviews({ slug, page, sort })`, `getReviewSummary({ slug })`. `createReview` and `deleteReview` are POST, return `Result<…>`, and need auth, so leave TODO(F3) for the auth middleware or add it if F3 has landed.
   - `ItemListParams` Zod schema mirrors contract §3 query params exactly (snake_case, serialized to the query string by a `toQuery()` helper; arrays → comma-joined).
5. **Query options** (`src/lib/queries/catalog.ts`, `reviews.ts`) + `keys.ts` per `01-architecture.md` §7: `itemsQuery(params)`, `facetsQuery(params)`, `itemQuery(slug)`, `relatedQuery(slug)`, `categoriesQuery()`, `categoryQuery(slug)`, `brandsQuery()`, `reviewsQuery(slug, page, sort)`, `reviewSummaryQuery(slug)`. Set `staleTime` per §7. Use `placeholderData: keepPreviousData` for `itemsQuery`/`facetsQuery` so the grid doesn't flash while filters change.
6. **Catalog URL search schema** (`src/lib/search/catalog-search.ts`). Zod v4, used directly in `validateSearch`:
   ```ts
   export const SORTS = ['featured','relevance','price_asc','price_desc','rating','newest','best_selling','discount'] as const
   export const catalogSearchSchema = z.object({
     q: z.string().trim().max(100).optional().catch(undefined),
     brand: z.array(z.string()).optional().catch(undefined),       // ?brand=apple&brand=samsung → TanStack serializes arrays as JSON by default; keep that unless you add custom stringifySearch
     min: z.number().nonnegative().optional().catch(undefined),
     max: z.number().nonnegative().optional().catch(undefined),
     rating: z.number().int().min(1).max(4).optional().catch(undefined),
     inStock: z.boolean().optional().catch(undefined),
     onSale: z.boolean().optional().catch(undefined),
     sort: z.enum(SORTS).default('featured').catch('featured'),
     page: z.number().int().min(1).default(1).catch(1),
     view: z.enum(['grid','list']).default('grid').catch('grid'),
     quickView: z.string().optional().catch(undefined),             // F9
   })
   export type CatalogSearch = z.infer<typeof catalogSearchSchema>
   export const catalogSearchDefaults = { sort: 'featured', page: 1, view: 'grid' } as const
   export function toItemListParams(search: CatalogSearch, base: Partial<ItemListParams>): ItemListParams
   ```
   - Invalid values must **never** produce an error screen (`.catch` everywhere).
   - Unit tests: parsing garbage, defaults, `toItemListParams` mapping (camel → snake, `inStock` → `in_stock=true`, `min` → `min_price`, `view` and `quickView` excluded).
   - Optional nicer URLs: custom `parseSearch`/`stringifySearch` on the router (e.g. `brand=apple,samsung`). Only add it if it stays type-safe, and document it in the PR.
7. **`router.tsx`**:
   ```ts
   export function getRouter() {
     const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 } } })
     const router = createRouter({
       routeTree,
       context: { queryClient, session: undefined! },   // session filled by root beforeLoad (F3)
       scrollRestoration: true,
       defaultPreload: 'intent',
       defaultPreloadStaleTime: 0,
       defaultPendingMs: 150,
       defaultNotFoundComponent: NotFound,                // F4 provides the component (placeholder until then)
     })
     setupRouterSsrQueryIntegration({ router, queryClient })
     return router
   }
   declare module '@tanstack/react-router' { interface Register { router: ReturnType<typeof getRouter> } }
   ```
   Root route created with `createRootRouteWithContext<{ queryClient: QueryClient; session: Session }>()`.
8. **`format.ts`**: `formatPrice("899.99") → "$899.99"` (Intl, `SITE.currency`), `formatDiscount`, `formatDate`, `formatRating("4.67") → "4.7"`, `pluralize`. Unit tests.

### Acceptance
- A temporary route that renders `useSuspenseQuery(itemsQuery({}))` SSRs product names (view source shows them), and hydrates without refetching (check Query devtools).
- Unit tests for search schema + format pass.
- No server-only import leaks into the client bundle. Grep `.output/public` for `DJANGO_API_URL`: it must not appear.

---

## F3 — Auth BFF + session

**Owns:** `src/start.ts`, `src/server/middleware.ts`, `src/server/cookies.server.ts`, `src/server/fns/session.ts`, `src/lib/queries/session.ts`, `src/routes/__root.tsx` (beforeLoad/context parts), `src/routes/_auth.tsx`, `src/routes/_auth/login.tsx`, `src/routes/_auth/signup.tsx`, `src/routes/_shop/_authed.tsx`, `src/components/auth/**`, `src/hooks/useSession.ts`
**Depends on:** F2, B5

### Steps
1. **`cookies.server.ts`**: cookie names and options from `01-architecture.md` §6. Helpers `readAuthCookies()`, `writeAccess(token)`, `writeRefresh(token)`, `clearAuth()`, `readCartToken()`, `writeCartToken()`, `clearCartToken()` using `getCookie`/`setCookie`/`deleteCookie` from `@tanstack/react-start/server`. **Never** set `Set-Cookie` with `setResponseHeader` (it overwrites the other cookies).
2. **`jwt.server.ts`**: `getExp(token): number | null` (base64url-decode the payload, no verify) and `expiresWithin(token, seconds)`.
3. **`middleware.ts`**:
   - `djangoMiddleware = createMiddleware({ type: 'function' }).server(async ({ next }) => { … })` implementing `01-architecture.md` §6 steps 1–6. Get the client IP from the `x-forwarded-for`/remote address of `getRequest()`. Expose `context.django` (client) and `context.isAuthenticated`. Dedupe the refresh within a single request with a request-scoped promise, so parallel calls in one SSR pass refresh once.
   - `requireAuthMiddleware` (composes `djangoMiddleware`) throws `ApiError(401, not_authenticated)` when there's no session.
   - Retrofit F2's catalog/review fns to use `djangoMiddleware` (one-line `.middleware([djangoMiddleware])` each).
4. **`start.ts`**: `createStart(() => ({ requestMiddleware: [csrfMiddleware /* createCsrfMiddleware per docs */], functionMiddleware: [] }))`.
5. **Session server fns** (`fns/session.ts`):
   - `getSession` (GET): no tokens → `{ user: null }`. Otherwise call `/users/me/` → `{ user }`. On 401 after refresh → clear cookies, `{ user: null }`.
   - `login` (POST, Zod `{ username, password }`) → `Result<{ user }>`. Sets cookies and merges the guest cart (§6).
   - `signup` (POST, Zod mirrors register rules: username 3–150 chars, email, names ≤150, password ≥ 8, `password2` equal via `.refine`) → register, then login → `Result<{ user }>`.
   - `logout` (POST) → `{ ok: true }` (always clears cookies, even if Django fails).
   - `updateProfile`, `changePassword` (POST, `requireAuthMiddleware`) → `Result<…>` (used by F10).
6. **`sessionQuery()`** (`staleTime: 5 min`). In `__root.tsx`: `beforeLoad: async ({ context }) => ({ session: await context.queryClient.fetchQuery(sessionQuery()) })`.
   - `useSession()` hook → `{ user, isAuthenticated }` reading `useSuspenseQuery(sessionQuery())`.
   - `useAuthActions()` → `{ login, signup, logout }` wrapping the server fns. On success: set the session query data, invalidate `qk.cart` (and clear the DB cart collection when F7 exists, via an event/callback registry in `src/lib/cart/events.ts`. F7 implements the listener), call `router.invalidate()`, and navigate.
7. **`_authed.tsx`** (pathless, under `_shop`): `beforeLoad: ({ context, location }) => { if (!context.session.user) throw redirect({ to: '/login', search: { redirect: location.href } }) }`.
8. **Pages** (`_auth` layout = centered split screen: left brand panel with large product image collage, right form card; see `06-design-system.md` §5.7):
   - `/login`: `validateSearch: z.object({ redirect: z.string().optional().catch(undefined) })`. Only allow relative redirects (must start with `/` and not `//`). `beforeLoad` redirects to `/` if already logged in. TanStack Form + Zod: username, password (show/hide toggle). Server `fields` errors are mapped onto fields, and a top-level `message` goes in an inline alert. Button shows loading. Link to signup (keeps `redirect`). Show the demo-credentials hint when `import.meta.env.DEV`.
   - `/signup`: first, last, username, email, password, confirm password. A password strength meter (simple heuristic). Same error mapping.
9. Header account menu integration is in F4 (it reads `useSession`).

### Acceptance
- Log in → cookies `ec_access` and `ec_refresh` are httpOnly (check devtools). `document.cookie` shows only `theme`.
- Reload on `/account` while logged in → SSR renders the user's name, with no flash of the logged-out state.
- Set the access-token lifetime to 1 min in Django, wait 2 min, navigate → still logged in (refresh happened), with only one refresh call in the Django log per request.
- Logout → protected routes redirect to `/login?redirect=…`, and after logging in you return to the original page.
- Wrong password shows an inline error. Signup duplicate username shows a field error.
- Vitest: Zod schemas, redirect sanitizer, `jwt.server.ts` helpers.

---

## F4 — App shell + shared commerce components

**Owns:** `src/routes/_shop.tsx`, `src/components/layout/**` (except ThemeToggle), `src/components/commerce/**`, `src/components/feedback/**` (NotFound, ErrorState, EmptyState), `src/routes/__root.tsx` (providers, Toaster, devtools, NavProgress, error/notFound components)
**Depends on:** F1, F2 (F3 for the account menu. Render a "Sign in" link until F3 lands.)
**Read:** `06-design-system.md` §3–§5.

### Layout pieces
1. **`_shop.tsx`** pathless layout. Loader prefetches `categoriesQuery()` (awaited, tiny). Renders `<SiteHeader/>`, `<main id="main">`, `<Outlet/>`, `<SiteFooter/>`. Exposes **mount points** for later tasks: `<CartDrawerSlot/>` (F7) and `<CommandPaletteSlot/>` (F8). These start as `null` components in `components/layout/slots.tsx`. F7 and F8 replace them.
2. **`SiteHeader`** (sticky, 64px, blurred translucent background, hairline bottom border):
   - Left: wordmark (`SITE.name`) linking to `/`.
   - Center (≥ lg): **MegaMenu** (shadcn NavigationMenu) built from the category tree. Each top-level category opens a panel listing its children, a "Shop all <parent>" link, and a featured product tile (`itemsQuery({ category, featured: true, page_size: 1 })`, preloaded on menu hover). Plus plain links: Deals, New, Best Sellers → `/collections/$collection`.
   - Right: search trigger button (looks like an input: "Search products… ⌘K"). It dispatches an `open-command-palette` event, or uses a tiny zustand-free context from `components/layout/palette-context.tsx`, which F8 consumes. Then ThemeToggle, account menu (DropdownMenu: when logged out → Sign in / Create account; when logged in → name, Orders, Account, Log out), and a cart button with a badge (`<CartButton/>` reads `useCart().itemCount` once F7 lands. Until then it links to `/cart` with no badge).
   - Mobile (< lg): hamburger → Sheet with the category accordion + links; the search icon opens the palette.
   - Skip link "Skip to content".
3. **`SiteFooter`**: 4 link columns (Shop: categories; Help: shipping/returns placeholders; Account; About) plus a newsletter input (client-only toast "Subscribed!" — no backend), copyright, and the theme toggle.
4. **`NavProgress`**: thin top progress bar driven by `useRouterState({ select: s => s.status === 'pending' })`, shown after a 150 ms delay.
5. **Feedback components:** `NotFound` (big "404", search input, popular categories), `ErrorState` (message, retry button calling `router.invalidate()`, details when DEV), `EmptyState` (icon, title, body, action).
6. **`__root.tsx`** (F4 parts): QueryClientProvider (if not wrapped by the integration), `<Toaster/>` (sonner, bottom-right), TanStack devtools in DEV only, `errorComponent`/`notFoundComponent`, default `head()` (charset, viewport, title template `"%s · Ecom"`, description, theme-color for both schemes, favicon).

### Shared commerce components (`src/components/commerce/`) — used by F5/F6/F9/F10/F11/F12
| Component | Props | Notes |
|---|---|---|
| `ProductImage` | `src, alt, size: 'card'\|'hero'\|'thumb', viewTransitionName?, priority?` | Always-light "stage" background, `object-contain`, `loading="lazy"` unless `priority`, fixed aspect ratio (no CLS), graceful fallback icon when `src` is null or fails |
| `Price` | `price, compareAt?, size` | Mono font; sale price in sale color with strikethrough compare-at and a "-10%" pill |
| `Rating` | `value: string, count?: number, size` | 5 stars with fractional fill via a clipped overlay (replaces the old StarRating), `aria-label="Rated 4.7 out of 5"` |
| `StockBadge` | `stock` | "In stock" / "Only 3 left" (≤ 3) / "Out of stock" |
| `ProductBadges` | `item` | "New", "-10%", "Best seller" (sales rank isn't in the API, so skip it), "Featured" |
| `ProductCard` | `item: ItemSummary, variant: 'grid'\|'list'\|'compact', priority?, linkProps?` | Whole card is a `<Link to="/products/$slug">` with `preload="intent"`. The image has `viewTransitionName` `product-${id}`. Hover: image scales 1.03 and a secondary action row fades in (**Quick view** button — F9 wires it via the `linkProps`/`onQuickView` prop; **Add to cart** icon button — calls `useCartActions().add` once F7 exists, otherwise hidden; **wishlist heart** — F11). Keyboard: actions reachable by tab and visible on `:focus-within` |
| `ProductGrid` | `items, variant, emptyState?` | Responsive grid: 2 cols mobile, 3 md, 4 xl. List variant = one column of horizontal cards |
| `ProductGridSkeleton` | `count, variant` | Matches the card dimensions exactly |
| `ProductRail` | `title, items, href?` | Horizontal scroll-snap carousel with arrow buttons (hidden on touch), used for related / recently viewed / home |
| `SectionHeading` | `title, eyebrow?, action?` | |

**Interfaces for features not built yet** — create these stubs so feature tasks compile in parallel:
- `src/lib/cart/index.ts` (**F7 owns the implementation**; F4 creates the stub with this exact signature):
  ```ts
  export type AddToCartInput = { item: Pick<ItemSummary, 'id'|'slug'|'name'|'image'|'price'|'compare_at_price'|'stock'|'in_stock'>; quantity?: number }
  export type CartView = { lines: CartLine[]; itemCount: number; subtotal: string; isReady: boolean }
  export function useCart(): CartView                         // stub: empty cart, isReady=false
  export function useCartActions(): {
    add(input: AddToCartInput): Promise<void>                  // stub: navigate to /cart
    setQuantity(itemId: number, quantity: number): Promise<void>
    remove(itemId: number): Promise<void>
    clear(): Promise<void>
  }
  export function useCartDrawer(): { open: boolean; setOpen(open: boolean): void }
  ```
- `src/lib/collections/wishlist.ts` stub (**F11 owns**): `useWishlist(): { has(id): boolean; toggle(item: ItemSummary): void; items: ItemSummary[] }`.
- `src/lib/collections/compare.ts` stub (**F11 owns**): `useCompare(): { ids: number[]; has(id): boolean; toggle(item): void; clear(): void }`.
- `src/lib/collections/recently-viewed.ts` stub (**F11 owns**): `useRecentlyViewed(): { items: ItemSummary[]; record(item: ItemSummary): void }`.

### Acceptance
- Shell renders on every route with no layout shift when the categories load (SSR).
- Mega menu is keyboard accessible (arrow keys, Esc), and mobile nav works at 390px.
- Product components demo at `/_dev/commerce` (F4 owns `src/routes/_dev/commerce.tsx`; dev-only like F1's page) with real seeded items.
- Lighthouse a11y ≥ 95 on `/`.
