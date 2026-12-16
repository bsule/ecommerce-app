# 05 — Frontend Feature Tasks

All tasks assume F1–F4 are done (except where noted). Use the shared commerce components and interfaces from F4. Don't fork them; if one needs a new prop, add it (additive) and mention it in the PR.

Showcase features are tagged **[TS-★]** (TanStack-specific). Each of these **must** have a short comment block at the top of the implementing file explaining the technique, since this project is partly a learning showcase.

---

## F5 — Catalog pages: URL-driven filters, facets, pagination, collections, search

**Owns:** `src/routes/_shop/c.$category.tsx`, `src/routes/_shop/collections.$collection.tsx`, `src/routes/_shop/search.tsx`, `src/components/catalog/**`, `src/lib/queries/catalog-page.ts`, `src/hooks/useCatalogNavigation.ts`. Additive: `router.tsx` (view transition options)
**Depends on:** F4, B3

### Shared `CatalogPage` architecture
All three routes render `<CatalogView>` with a different **base filter**:
| Route | Base params | Title / header |
|---|---|---|
| `/c/$category` | `{ category: params.category }` | Category name, description, breadcrumbs, child-category chips |
| `/collections/$collection` | `deals` → `{ on_sale: true }` default sort `discount`; `new` → `{ new: true }` default sort `newest`; `best-sellers` → `{}` default sort `best_selling` | Collection hero (eyebrow, title, one-line copy) |
| `/search` | `{ q: search.q }`, default sort `relevance` | "Results for "q"" + result count; if no `q` → popular categories |

`params.collection` validated with `params: { parse: p => ({ collection: z.enum(['deals','new','best-sellers']).parse(p.collection) }) }`. Invalid → `notFound()`.

### Route definition pattern [TS-★ typed search params + loaderDeps]
```ts
export const Route = createFileRoute('/_shop/c/$category')({
  validateSearch: catalogSearchSchema,
  search: { middlewares: [stripSearchParams(catalogSearchDefaults)] },   // clean URLs
  loaderDeps: ({ search: { view, quickView, ...rest } }) => rest,       // view/quickView changes don't refetch
  loader: async ({ context: { queryClient }, params, deps }) => {
    const listParams = toItemListParams(deps, { category: params.category })
    await Promise.all([
      queryClient.query(categoryQuery(params.category)),     // awaited: header
      queryClient.query(itemsQuery(listParams)),             // awaited: grid (SEO)
    ])
    void queryClient.query(facetsQuery(listParams))          // streamed: sidebar counts (or prefetch API of installed version)
  },
  head: ({ loaderData, params }) => ({ meta: [{ title: … }, { name: 'description', content: … }] }),
  component: CategoryPage,
})
```

### Components (`src/components/catalog/`)
1. **`CatalogView`**: layout of header + toolbar + (sidebar | grid) + pagination.
2. **`FilterSidebar`** (desktop ≥ lg, sticky; mobile → `Sheet` from a "Filters (n)" button):
   - **Category** (only on `/search` and collections): radio-like list from `facets.categories` with counts.
   - **Brand**: checkbox list from `facets.brands` with counts. Show 6, "Show all" expands. Selected values stay visible even at count 0.
   - **Price**: dual-thumb `Slider` bounded by `facets.price` plus two numeric inputs. **[TS-★ Pacer]** Updates go through `useDebouncedCallback` (300 ms) → `navigate({ search: prev => ({ ...prev, min, max, page: 1 }), replace: true })`.
   - **Rating**: "4★ & up", "3★ & up" … with counts.
   - **Availability**: switches "In stock only", "On sale".
   - Every filter change resets `page` to 1 and uses `replace: true` for slider/typing, `push` for discrete clicks (so Back undoes a checkbox).
   - Each section is an `Accordion` item. Open state is local.
3. **`ActiveFilterChips`**: one chip per active filter ("Apple ✕", "$100–$500 ✕", "4★+ ✕", "On sale ✕"), plus "Clear all". Implemented as `<Link search={prev => …}>` so they're real links [TS-★ type-safe search updates].
4. **`CatalogToolbar`**: result count ("16 products"), `SortSelect` (labels: Featured, Best match (only with q), Price: Low→High, Price: High→Low, Top rated, Newest, Best selling, Biggest discount), grid/list `ToggleGroup` (writes `view` to the URL).
5. **`CatalogPagination`**: numbered pages with ellipsis plus prev/next. Each page number is a `<Link search={prev => ({ ...prev, page: n })} preload="intent">`. **[TS-★ intent preloading]** Hovering "Next" fetches page 2. After navigating, scroll to the top of the grid (not the page) with `resetScroll: false` plus a manual scroll.
6. **Facet loading UX:** the grid uses `keepPreviousData` and dims to 60% opacity with `aria-busy` while fetching a new filter combination. Facet counts suspend inside their own `<Suspense>` with skeleton rows (streamed).
7. **Empty results:** `EmptyState` "No products match these filters", a "Clear filters" button, and suggestions (`itemsQuery({ featured: true, page_size: 4 })`).
8. **Child category chips** on parent categories (e.g. `/c/mobile` shows "Phones · Wearables").

### View transitions [TS-★]
- Router-level: `defaultViewTransition: { types: ({ fromLocation, toLocation }) => … }` returning:
  - `['paginate-forward']` / `['paginate-back']` when only `page` changes (compare numbers) → CSS slides the grid region (`view-transition-name: catalog-grid`) left/right.
  - `['to-product']` when going from a catalog route to `/products/$slug` (morph, see F6).
  - Otherwise `['fade']`.
- CSS lives in `src/styles/transitions.css` (F5 creates it; F6 appends). Use `:active-view-transition-type(paginate-forward)` selectors. Duration 280 ms, `var(--ease-out)`. Respect reduced motion.
- Browsers without View Transitions just navigate normally (no polyfill).

### Hook: `useCatalogNavigation()`
Wraps `useNavigate({ from: Route.fullPath })` + `Route.useSearch()` and exposes `setFilter(key, value)`, `toggleBrand(slug)`, `setPriceRange(min, max)`, `clearAll()`, `setSort`, `setView`. Always resets the page. Unit-test the pure reducer part (`nextSearch(prev, action)`).

### Acceptance
- `/c/phones?brand=["apple"]&sort=price_asc` (or the custom-serialized equivalent) SSRs the filtered grid (view-source shows only Apple phones, sorted).
- Every filter interaction updates the URL. Back/forward restores filters **and** results. Sharing the URL reproduces the view.
- Garbage URL params (`?page=abc&sort=lol`) render defaults with no error. Default values don't appear in the URL.
- Facet counts follow the "exclude own filter" semantics.
- Hovering a pagination link triggers the next page's query (visible in devtools); clicking renders instantly.
- `/collections/deals` shows only sale items sorted by discount; `/collections/new`; `/collections/best-sellers`.
- Mobile: filters in a Sheet with an "Apply"-free live update and a "Show N results" close button.
- Vitest: `nextSearch` reducer, `toItemListParams` per collection preset.

---

## F6 — Product detail page (PDP)

**Owns:** `src/routes/_shop/products.$slug.tsx`, `src/components/product/**`. Append-only: `src/styles/transitions.css`
**Depends on:** F4, B3, B4 (cart via the F4 stub interface; F7 makes it real)

### Loader [TS-★ streaming]
```ts
loader: async ({ context: { queryClient }, params: { slug } }) => {
  const item = await queryClient.query(itemQuery(slug))       // awaited (LCP, SEO). notFound thrown by server fn
  void queryClient.query(relatedQuery(slug))                  // streamed
  void queryClient.query(reviewSummaryQuery(slug))            // streamed
  void queryClient.query(reviewsQuery(slug, 1, 'newest'))     // streamed
  return { title: item.name }
},
head: ({ loaderData }) => ({ meta: [title, description, og:title, og:image, og:type=product] }),  // JSON-LD added by Q3
```
`validateSearch`: `{ reviewsPage: number = 1, reviewsSort: 'newest'|'highest'|'lowest' = 'newest' }` with `.catch` and stripped defaults. Review pagination is URL state too.

### Layout (see `06-design-system.md` §5.3)
1. **Breadcrumbs** from `item.breadcrumbs` + item name.
2. **`ProductGallery`** (left, sticky on desktop): main `ProductImage size="hero"` with `viewTransitionName: product-${id}` **[TS-★ view transition morph from the card]**, thumbnail strip (images[]), keyboard arrows to switch, click → zoom `Dialog` (full-screen image with pan on mouse move). Mobile: swipeable scroll-snap carousel with dots.
3. **`ProductInfo`** (right): brand (link to `/search?brand=…` or the brand filter on the category), name (h1), `Rating` (click scrolls to reviews), `Price` (large), `StockBadge`, short description, **quantity stepper** (1..min(stock, 10)), **Add to cart** (primary, full width) + **wishlist** heart. When out of stock → disabled "Out of stock", plus a "Notify me" button (toast only).
   - Add to cart → `useCartActions().add({ item, quantity })` → opens the cart drawer (F7) and shows a success toast with a "View cart" action.
   - Perks list: free shipping over $100 (from the Quote rules), 30-day returns, 1-year warranty (static).
4. **Tabs / sections** below: **Overview** (description), **Specs** (definition list table from `item.specs`), **Reviews**.
5. **`ReviewsSection`** inside `<Suspense fallback={<ReviewsSkeleton/>}>`:
   - Summary card: big average, stars, count, histogram bars (each clickable to sort… keep simple: histogram is display-only).
   - Sort select (URL state), paginated list (URL state, `preload="intent"` on page links), each review: stars, title, body, author, date, "Verified purchase" badge, "Delete" if `is_mine`.
   - **Write a review**: if logged out → "Sign in to write a review" link with `redirect`. If logged in and not yet reviewed → TanStack Form (rating radio as stars, title, body) → `createReview` → on success invalidate `reviews*` and `item` queries, toast. `already_reviewed` → inline message.
6. **Related products** `ProductRail` inside `<Suspense>` (skeleton rail).
7. **Recently viewed** rail (F11 provides `useRecentlyViewed`). PDP calls `record(item)` in an effect. The rail excludes the current item. Client-only (wrap in `ClientOnly`).
8. **Sticky add-to-cart bar** (mobile, and desktop once the main button scrolls out of view, via IntersectionObserver): thumbnail, name, price, Add button.

### View transitions [TS-★]
- Card image and PDP hero share `view-transition-name: product-<id>`. Exactly **one** element per page may have that name, so the related rail and recently viewed on the PDP must **not** set names for the current product (exclude the item; set names only on hover/click of the card if duplicates are possible, e.g. by applying the name via `onClick` just before navigating).
- `::view-transition-group(product-*)` animation 350 ms `var(--ease-out)`. The rest of the page crossfades.

### Acceptance
- PDP HTML (view-source) contains the name, price, description and specs. Reviews and related stream in after the shell. With JS disabled the core info is still readable.
- Navigating from a grid card morphs the image into the hero in Chrome/Safari. Back morphs back.
- Unknown slug → styled 404 with status 404 (check the network tab).
- Review create/delete flows work and update the average without a reload.
- Lighthouse performance on PDP ≥ 90 (desktop) locally, CLS < 0.05.

---

## F7 — Cart: TanStack DB, drawer, cart page, guest merge

**Owns:** `src/lib/cart/**` (replaces the stub), `src/lib/collections/cart.ts`, `src/server/fns/cart.ts`, `src/lib/queries/cart.ts`, `src/components/cart/**`, `src/routes/_shop/cart.tsx`. One-line edit in `components/layout/slots.tsx` (mount `CartDrawer`) and `CartButton`
**Depends on:** F3, B6

### Server fns (`fns/cart.ts`, all with `djangoMiddleware`)
`getCart` (GET), `addCartLine({ item_id, quantity })`, `setCartLineQuantity({ item_id, quantity })`, `removeCartLine({ item_id })`, `clearCart()`. All return the full `Cart`. The middleware persists any returned guest `token` into `ec_cart`. Mutations **throw** `ApiError` (the DB collection handlers need rejection to roll back), and the UI maps `insufficient_stock` to a toast: "Only N left".

### TanStack DB cart collection [TS-★ TanStack DB optimistic + live queries]
- `cartCollection` = `createCollection(queryCollectionOptions({ queryKey: qk.cart, queryFn: () => getCart().then(c => c.lines.map(toRow)), getKey: row => row.itemId, queryClient, onInsert, onUpdate, onDelete }))`.
  - Row shape: `{ itemId, slug, name, image, unitPrice, compareAtPrice, stock, quantity }` (strings for money).
  - `onInsert` → `addCartLine`; `onUpdate` → `setCartLineQuantity`; `onDelete` → `removeCartLine`. After each, refetch/`writeUpsert` with the server truth. Throwing rolls back the optimistic state.
  - "Add" for an item already in the cart = `update(itemId, draft => { draft.quantity += n })`.
- **SSR safety:** collections are module-level singletons. **Create the collection only on the client** (lazy getter guarded by `typeof window !== 'undefined'`), bound to the router's `queryClient`. On the server, `useCart()` returns `{ lines: [], itemCount: 0, isReady: false }`. The cart badge renders without a count during SSR, then fills in after hydration (fixed-size badge slot, so no CLS).
- `useCart()` = `useLiveQuery(q => q.from({ line: cartCollection }))` → derive `itemCount` and an **estimated** `subtotal` (sum of `unitPrice*quantity` using integer cents math in `format.ts` helpers). Label it "Subtotal" (server totals are authoritative at checkout).
- **Fallback:** if TanStack DB (beta) blocks you, implement the same `useCart`/`useCartActions` interface with TanStack Query optimistic mutations (`onMutate`/`setQueryData`/rollback). Note the decision in the PR. The interface must not change.
- **[TS-★ Pacer]** Quantity stepper: the UI updates immediately; persisting to the collection is debounced (`useDebouncedCallback`, 400 ms) so rapid +/+/+ sends one PATCH.
- Auth events: subscribe to the `src/lib/cart/events.ts` emitter (F3 emits `login`/`logout`). On login → refetch (the server merged the guest cart). On logout → clear the local collection and refetch (empty guest cart).

### UI
1. **`CartDrawer`** (Sheet from the right, 420px; full screen on mobile): header "Your cart (n)", lines (`CartLine`: image, name link, unit price, stepper, remove ✕ with an undo toast that re-adds), free-shipping progress bar ("Add $23.50 more for free shipping" → bar fills; threshold from `SITE.freeShippingThreshold` = "100.00", which must match Django settings), subtotal, "Checkout" (→ `/checkout`, which redirects to login if needed, then returns) and "View cart". Empty state with links to collections. Opens automatically after `add()`.
2. **`CartButton`** (header): bag icon + count badge with a small bump animation when the count increases; click opens the drawer.
3. **`/cart` page** [TS-★ selective SSR]: `ssr: 'data-only'`. The loader fetches the cart on the server (`getCart` via the Query cache) so the data is in the HTML payload, but the component renders on the client (where the collection lives). Two-column layout: lines table (bigger stepper, line totals) and a summary card (subtotal, shipping estimate, "Taxes calculated at checkout", Checkout button), plus a "You might also like" rail (`itemsQuery({ featured: true, exclude: cartIds })`).
4. Line items whose stock dropped below the quantity show a warning and a "Fix" button that sets the quantity to the available stock.

### Acceptance
- Logged out: add 2 items → refresh → still there (cookie `ec_cart`). Log in → the lines merge into the user cart. Log out → the cart is empty.
- Clicking Add updates the badge in < 16 ms (optimistic). With Django stopped, Add shows an error toast and the badge rolls back.
- Rapid stepper clicks → a single PATCH (network tab).
- Stock limit → toast "Only 3 left", and the quantity snaps back.
- `/cart` HTML response contains the cart data payload, and the component renders client-side (view-source shows no rendered cart markup — expected for `data-only`).
- Vitest: cents math, row mapping, debounce behavior (fake timers).

---

## F8 — ⌘K command palette search

**Owns:** `src/components/search/**`, `src/lib/collections/recent-searches.ts`. One-line edit in `components/layout/slots.tsx`
**Depends on:** F2, F4

### Behavior [TS-★ Pacer + Query + type-safe navigation]
- Opens with ⌘K / Ctrl+K / `/` (when not typing in an input), or the header search trigger (via `palette-context`).
- shadcn `CommandDialog` (cmdk) with `shouldFilter={false}` (the server filters).
- Input → `useDebouncedValue(query, { wait: 200 })` (Pacer) → `useQuery({ ...itemsQuery({ q, page_size: 6 }), enabled: q.length >= 2, placeholderData: keepPreviousData })`.
- Groups:
  - **Products** (image thumb, name, brand, price). Enter → `navigate({ to: '/products/$slug', params })`.
  - **Categories** (client-filtered from the cached `categoriesQuery`).
  - **Recent searches** (shown when the input is empty; local collection or `localStorage`, max 6, with clear).
  - **Quick links** when empty: Deals, New arrivals, Best sellers, Your orders (if logged in), Toggle theme.
  - Last item: "Search for "q" →" → `/search?q=`.
- Highlights the matched substring in names. Shows a spinner in the input while fetching. Shows "No results for "q"" plus suggestions.
- Preload: when a product result gets keyboard or mouse focus, call `router.preloadRoute({ to: '/products/$slug', params })` so Enter is instant **[TS-★ programmatic preloading]**.
- Mobile: full-screen dialog.

### Acceptance
- Typing "app" shows Apple products in ≤ 1 request per 200 ms of typing.
- Fully keyboard operable, focus trapped, Esc closes and returns focus to the trigger.
- Selecting a product navigates instantly (preloaded).

---

## F9 — Quick view via route masking [TS-★ route masking]

**Owns:** `src/components/product/QuickView*.tsx` (new files only), `src/hooks/useQuickView.ts`. Additive edits: catalog route components (F5) to render `<QuickViewDialog/>`, `ProductCard` `onQuickView` wiring, `router.tsx` (`routeMasks` if using the declarative approach)
**Depends on:** F5, F6

### Design
- Catalog routes already accept `quickView?: string` in search (F2 schema) and exclude it from `loaderDeps`.
- The "Quick view" button on `ProductCard` renders:
  ```tsx
  <Link
    to="."                                      // current catalog route
    search={prev => ({ ...prev, quickView: item.slug })}
    mask={{ to: '/products/$slug', params: { slug: item.slug }, unmaskOnReload: true }}
    resetScroll={false}
    preload="intent"
  />
  ```
  The address bar shows `/products/<slug>`. Refreshing loads the real PDP (`unmaskOnReload`). Sharing the URL is always the real PDP.
- The catalog component renders `<QuickViewDialog slug={search.quickView} />` when it's set. The dialog uses `useSuspenseQuery(itemQuery(slug))` (already preloaded on hover) and reuses F6's `ProductGallery` (compact mode) and `ProductInfo` (compact mode: no tabs, plus a "View full details →" link to the PDP).
- Closing (Esc, overlay click, ✕) → `navigate({ search: ({ quickView, ...rest }) => rest, mask: undefined, resetScroll: false })` or `router.history.back()` when the previous entry is the same catalog URL. The grid scroll position is preserved.
- Browser Back while the dialog is open closes it (the search param disappears).
- Add to cart inside the quick view works and opens the drawer (close the dialog first).

### Acceptance
- Click Quick view → modal opens, URL shows `/products/iphone-15`, the grid stays behind it, scroll unchanged.
- Refresh → full PDP. Back → modal closed, same scroll position.
- Opening a quick view doesn't refetch the catalog (`loaderDeps` excludes `quickView`).
- Focus management/a11y per Radix Dialog.

---

## F10 — Checkout, order confirmation, account & orders

**Owns:** `src/routes/_shop/_authed/checkout.tsx`, `src/routes/_shop/_authed/checkout.success.$number.tsx`, `src/routes/_shop/_authed/account*.tsx`, `src/server/fns/orders.ts`, `src/lib/queries/orders.ts`, `src/components/checkout/**`, `src/components/account/**`
**Depends on:** F3, F7, B7

### Server fns (`requireAuthMiddleware`)
`getQuote` (GET), `placeOrder` (POST, Zod mirrors contract §6, returns `Result<Order>`. The idempotency key is generated **client-side once per checkout page mount** (`crypto.randomUUID()`) and passed in, so a double-submit or retry is safe), `listOrders({ page })`, `getOrder({ number })` (404 → notFound).

### `/checkout` [TS-★ selective SSR `'data-only'` + TanStack Form]
- `ssr: 'data-only'`. The loader awaits `quoteQuery()` and the cart. If the cart is empty → `throw redirect({ to: '/cart' })`.
- Single page, three sections in an accordion-like stepper (each collapses to a summary row with "Edit" once valid): **1. Contact** (email prefilled from session), **2. Shipping** (full name, line1, line2, city, region, postal, country select defaulting to US), **3. Payment** (card number with auto-spacing and brand icon detection, MM/YY, CVC, name. A dev-only hint shows test cards: `4242 4242 4242 4242` approves, `4000 0000 0000 0002` declines).
- **TanStack Form** with a Zod schema per section, `onBlur` validation, async-free. Server `fields` errors map back onto fields (e.g. `shipping_address.postal_code`).
- Right column (sticky): order summary. Lines (read from `useCart()`), subtotal/shipping/tax/total from **`quoteQuery`** (authoritative), free-shipping note.
- Submit → `placeOrder`. Pending: the button shows "Placing order…" and the form is disabled. Outcomes:
  - `ok` → invalidate cart (and clear the collection), `navigate({ to: '/checkout/success/$number', replace: true })`.
  - `card_declined` → error on the payment section ("Your card was declined"), stays on page.
  - `insufficient_stock` → toast + refetch the cart/quote, link back to the cart.
- Saves the shipping address in `localStorage` for next time (client-only; prefill).

### `/checkout/success/$number`
Confirmation: animated check, order number (mono, copy button), email note, line summary, totals, shipping address, "Continue shopping" and "View order" buttons.

### Account
- `/account`: profile card (TanStack Form for first/last/email → `updateProfile`), change-password form (`changePassword`), log out button.
- `/account/orders`: paginated table/list (`OrderSummary`: number, date, status badge, item thumbnails, total). Page in the URL search (`validateSearch`). Rows link to the detail.
- `/account/orders/$number`: order detail (lines with links to the PDP, totals, address, payment brand/last4, status timeline: Placed → Paid → Shipped → Delivered).

### Acceptance
- Logged-out "Checkout" → `/login?redirect=/checkout` → back to checkout after login with the merged cart.
- Happy path creates an order, empties the cart, shows the confirmation. Double-clicking submit creates exactly one order.
- The decline card shows an inline error. Out-of-stock races are handled.
- Orders list/detail show seeded and new orders. Another user's order number → 404.
- Vitest: Luhn/brand detection helpers, card formatting, Zod schemas.

---

## F11 — Compare, wishlist, recently viewed

**Owns:** `src/lib/collections/{wishlist,compare,recently-viewed}.ts` (replace F4 stubs), `src/routes/_shop/compare.tsx`, `src/routes/_shop/wishlist.tsx`, `src/components/compare/**`, `src/components/wishlist/**`
**Depends on:** F5, F6

### Local collections [TS-★ TanStack DB local collections]
- `localStorageCollectionOptions` (or `localOnlyCollectionOptions` + manual persistence if unavailable) for `wishlist` (rows = `ItemSummary` snapshot + `addedAt`), `recentlyViewed` (max 12, newest first, dedup by id), `compare` (max 4 ids + snapshot).
- Client-only creation (same SSR guard as F7). Hooks return empty, `isReady=false` on the server. Consumers wrap their UI in `ClientOnly` or render placeholders.
- Cross-tab sync via the `storage` event (built into the localStorage collection if supported).

### Compare [TS-★ URL as state]
- `ProductCard` gets a "Compare" checkbox (visible on hover/focus, and always on touch). `CompareTray`: a fixed bottom bar showing selected thumbnails (max 4), "Compare (n)" button → `/compare?ids=4,8,13` (`validateSearch: z.object({ ids: z.array(z.number().int()).max(4) })` with a custom comma (de)serializer, or the default array encoding).
- `/compare` route (SSR): loader → `itemsQuery({ ids })` (keep the order). It renders from the URL only, so the link is shareable without local state.
- Table: sticky first column (spec labels), columns per product (image, name, price, rating, stock, add to cart, remove ✕ → updates the URL). Rows: union of all `specs[].label` in first-seen order, plus Brand/Category/Rating/Price rows. A "Highlight differences" toggle dims rows where all values are equal. Horizontal scroll on mobile with a sticky label column.

### Wishlist
- Heart toggle on `ProductCard` and PDP (filled when saved, toast with undo).
- `/wishlist` (`ssr: false` — purely local): grid of saved items with "Move to cart" and "Remove". Empty state.
- Refresh prices: on mount, fetch `itemsQuery({ ids: wishlistIds })` and show "Price dropped" badges when current < saved snapshot.

### Recently viewed
- `record(item)` from the PDP. `ProductRail` on the PDP (F6) and on the home page (F12) if non-empty.

### Acceptance
- Compare URL opened in a fresh browser renders the same table (SSR).
- Wishlist and recently viewed survive reload and sync across two tabs.
- No hydration mismatch warnings from the local collections.

---

## F12 — Home page

**Owns:** `src/routes/_shop/index.tsx`, `src/components/home/**`
**Depends on:** F4, B3

### Sections (see the `06-design-system.md` §5.1 wireframe)
1. **Hero bento grid** (desktop 4×2 tiles; mobile stacked):
   - Large tile: featured product #1 (big image, name, price, "Shop now"). Its image has the `viewTransitionName` for the PDP morph.
   - Medium tiles: a "Deals — up to N% off" collection tile (N = max `discount_percent` from `itemsQuery({ on_sale: true, sort: 'discount', page_size: 1 })`), a "New arrivals" tile, and one category tile (e.g. Audio) with a product image.
   - Small tiles: category quick links with icons.
2. **Shop by category**: horizontal list of top-level categories (icon or image + count) → `/c/$slug`.
3. **Deals rail** (`on_sale`, sort `discount`), **New arrivals rail**, **Best sellers rail** (ranked numbers 1–8 overlaid).
4. **Recently viewed** rail (F11, client-only, hidden if empty).
5. **Value props** strip (free shipping over $100, 30-day returns, secure checkout).
6. **Newsletter** CTA (reuse the footer component, larger variant).

### Data
Loader awaits the hero data (featured items, `page_size: 5`) and **streams** the rails (each rail in its own Suspense with a skeleton). Category list comes from the layout's cached `categoriesQuery`.

### Acceptance
- LCP element = hero image with `priority` (eager, `fetchpriority="high"`). LCP < 2.0 s locally on desktop.
- All tiles/rails link correctly, and hovering preloads.
- Looks intentional at 390, 768, 1280 and 1536 widths.
