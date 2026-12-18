# 06 — Design System & Page Designs

Sections 1–6 cover the Ecom electronics store. Section 7 covers the Localstead
marketplace, which has its own palette and components.

## 1. Direction: "Editorial tech"

A calm, premium electronics store. Think product photography on soft neutral stages, a lot of whitespace, precise typography, and one confident accent color. Motion is subtle and has a purpose (it shows where things came from), never decorative.

Principles:
1. **Product first.** Images sit on large, consistent "stages". Chrome stays quiet.
2. **One accent.** Use accent color only for primary actions and focus. Sale red only for price and discount info.
3. **Numbers are mono.** Prices, specs, order numbers and counts use Geist Mono with tabular figures. This gives a "spec sheet" feel.
4. **Everything is a link.** Filters, chips, pagination, cards and tiles are real `<Link>`s with intent preloading, so navigation feels instant.
5. **Motion explains.** View transitions connect a card to its PDP. Pagination slides in the direction of travel. Respect `prefers-reduced-motion`.

## 2. Tokens (Tailwind v4 `@theme` in `src/styles/app.css`)

```css
@theme {
  /* Fonts */
  --font-sans: "Geist Variable", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Geist Mono Variable", ui-monospace, monospace;

  /* Neutrals (light) */
  --color-bg:        oklch(0.985 0 0);     /* page */
  --color-surface:   oklch(1 0 0);         /* cards, popovers */
  --color-stage:     oklch(0.965 0.003 250); /* product image stage — ALWAYS light, also in dark mode */
  --color-muted:     oklch(0.955 0 0);
  --color-border:    oklch(0.91 0 0);
  --color-fg:        oklch(0.18 0 0);
  --color-fg-muted:  oklch(0.48 0 0);

  /* Brand / semantic */
  --color-accent:     oklch(0.58 0.2 262);  /* electric blue: primary buttons, focus ring, links on hover */
  --color-accent-fg:  oklch(0.99 0 0);
  --color-sale:       oklch(0.6 0.21 27);   /* sale price, discount pills */
  --color-success:    oklch(0.62 0.15 152); /* in stock, order paid */
  --color-warning:    oklch(0.75 0.15 75);  /* low stock */
  --color-danger:     oklch(0.58 0.22 27);

  /* Radii */
  --radius-sm: 0.5rem; --radius-md: 0.75rem; --radius-lg: 1rem; --radius-xl: 1.5rem; --radius-pill: 999px;

  /* Shadows (used sparingly: popovers, drawer, sticky bar) */
  --shadow-pop: 0 8px 30px -12px oklch(0 0 0 / 0.25);

  /* Motion */
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --duration-fast: 150ms; --duration-base: 220ms; --duration-slow: 350ms;
}

.dark {
  --color-bg:       oklch(0.145 0 0);
  --color-surface:  oklch(0.19 0 0);
  --color-stage:    oklch(0.93 0.003 250);   /* still light: product photos have white backgrounds */
  --color-muted:    oklch(0.23 0 0);
  --color-border:   oklch(0.28 0 0);
  --color-fg:       oklch(0.96 0 0);
  --color-fg-muted: oklch(0.68 0 0);
  --color-accent:   oklch(0.68 0.17 262);
}
```
Map shadcn's CSS variables (`--background`, `--foreground`, `--primary`, `--ring`, …) onto these tokens so shadcn components inherit them.

**Product images:** all seed images are JPG/PNG/WebP with white or transparent backgrounds and inconsistent sizes. Always render them inside a `--color-stage` box with `object-contain`, padding ≈ 8% and `mix-blend-mode: multiply` (which blends white backgrounds into the stage). The stage stays light in dark mode on purpose, like a lit display case.

### Typography scale
| Token | Size / line height / tracking | Use |
|---|---|---|
| `display` | 56/60, -0.035em, 600 (mobile 40/44) | Home hero, collection hero |
| `h1` | 36/40, -0.03em, 600 (mobile 28/32) | PDP name, page titles |
| `h2` | 24/30, -0.02em, 600 | Section headings |
| `h3` | 18/24, -0.01em, 600 | Card titles in rails, panel titles |
| `body` | 15/24, 400 | Default |
| `small` | 13/18, 400 | Meta, captions |
| `eyebrow` | 12/16, +0.08em, 500, uppercase | Section eyebrows |
| `price-lg` | mono 28/32, 500 | PDP price |
| `price` | mono 15/20, 500 | Cards |

### Spacing & layout
- Container: `max-w-[1360px] px-4 sm:px-6 lg:px-8`.
- Section vertical rhythm: `py-12 md:py-20`.
- Grid gaps: cards `gap-x-4 gap-y-8 md:gap-x-6 md:gap-y-10`.
- Header height 64px. Sticky elements offset by `top-16`.

### Iconography
`lucide-react`, 1.5px stroke, sizes 16/20/24. Category icons: Laptop, Tablet, Smartphone, Watch, Tv, Gamepad2, Headphones, Keyboard.

## 3. Component specs (beyond shadcn defaults)

| Component | Spec |
|---|---|
| **Button** | Height sm 32 / md 40 / lg 48. `rounded-pill` for primary CTAs on PDP/drawer, `rounded-md` elsewhere. Primary = accent background. Pressed state `scale-[0.98]`. Focus ring 2px accent with 2px offset. |
| **ProductCard (grid)** | Stage (aspect 1/1, `rounded-lg`) → 12px gap → brand (small, muted) → name (h3-ish 15/20, 500, 2-line clamp) → rating row (stars 14px + count) → price row. Badges float top-left on the stage (pill, 11px uppercase). Hover (pointer devices only): stage background darkens 2%, image `scale(1.03)` over 350ms, action row (Quick view · Add · ♥ · Compare) slides up 8px and fades in over the bottom of the stage. |
| **ProductCard (list)** | Horizontal: 160px stage, info column, right-aligned price + Add button. |
| **Price** | `$899.99` in mono. On sale: price in `--color-sale`, then compare-at `$999.99` muted with line-through, then a `-10%` pill (sale background at 12% opacity, sale text). |
| **Rating** | 5 stars (lucide Star, filled with `currentColor` via an overlay clipped by width%), `text-amber-500`, count muted in parentheses. |
| **Chips** (active filters) | Pill, `bg-muted`, 13px, ✕ icon button with `aria-label="Remove filter Apple"`. |
| **Drawer / Sheet** | 420px wide, surface background, `shadow-pop`, slides over 300ms `--ease-out`, overlay `bg-black/40` with `backdrop-blur-sm`. |
| **Skeletons** | `bg-muted` with a shimmer (gradient sweep 1.2s). Same dimensions as the real content. |
| **Toasts** | sonner, bottom-right (bottom-center on mobile), surface background, 1px border, action button in accent. |
| **Stepper** | `[-] 2 [+]` pill group, 36px tall, mono number, buttons disabled at bounds. |
| **Status badges** | paid = success, shipped = accent, delivered = fg, cancelled = muted, pending = warning. |

## 4. Motion catalogue

| Interaction | Technique | Duration / easing |
|---|---|---|
| Card → PDP image morph | View Transitions API via router (`view-transition-name: product-<id>`) | 350ms `--ease-out` |
| Pagination | VT types `paginate-forward`/`paginate-back` on `catalog-grid`: old slides -24px and fades, new slides in from +24px | 280ms |
| Default route change | VT crossfade root | 180ms |
| Cart badge bump | CSS keyframe `scale 1 → 1.25 → 1` when count increases | 300ms |
| Add to cart button | Label swaps to "Added ✓" for 1.2s (`aria-live="polite"`) | — |
| Drawer / dialog | Radix data-state animations | 250–300ms |
| Free-shipping bar | width transition | 400ms `--ease-out` |
| Hover image zoom | transform scale | 350ms `--ease-out` |
| Reduced motion | All of the above → instant / opacity only | — |

## 5. Page wireframes

### 5.1 Home (desktop)
```
┌ Header: Ecom | Computers ▾ Mobile ▾ Entertainment ▾ Accessories ▾ Deals New Best sellers |  [Search… ⌘K]  ◐  👤  🛍 2 ┐
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌───────────────────────────────┬───────────────┬───────────────┐                                                │
│ │ EYEBROW: Featured             │ DEALS         │ NEW ARRIVALS  │                                                │
│ │ MacBook Air 13"               │ Up to 18% off │ 8 new things  │                                                │
│ │ $999.99   [Shop now]          │  [img]        │  [img]        │                                                │
│ │          [big product image]  ├───────────────┴───────────────┤                                                │
│ │                               │ AUDIO — Hear everything [img] │                                                │
│ └───────────────────────────────┴───────────────────────────────┘                                                │
│ Shop by category   (💻 Laptops 3) (📱 Phones 4) (⌚ Wearables 1) (📺 TVs 1) (🎮 Gaming 2) (🎧 Audio 2) (⌨ Accessories 2) │
│ Deals ─────────────────────────────────────────────── See all →   [card][card][card][card] ‹ ›                   │
│ New arrivals ──────────────────────────────────────── See all →   [card][card][card][card] ‹ ›                   │
│ Best sellers ──────────────────────────────────────── See all →   [1 card][2 card][3 card][4 card]               │
│ Recently viewed (if any)                                                                                         │
│ [🚚 Free shipping over $100]  [↩ 30-day returns]  [🔒 Secure checkout]                                         │
│ Newsletter ─ [email…………] [Subscribe]                                                                             │
└ Footer ─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Catalog (`/c/phones`)
```
Home / Mobile / Phones
Phones                                   ← h1
Find the right phone for you.            ← description
[Phones] [Wearables]                     ← sibling/child chips
┌ Filters ───────────┐  16 products · Apple ✕ · $100–$900 ✕ · Clear all      Sort: [Featured ▾]  [▦][☰]
│ Brand              │  ┌────┐ ┌────┐ ┌────┐ ┌────┐
│ ☑ Apple (1)        │  │card│ │card│ │card│ │card│
│ ☐ Samsung (2)      │  └────┘ └────┘ └────┘ └────┘
│ ☐ Motorola (1)     │  ...
│ Price  ●━━━━━━●    │
│ [$89] – [$999]     │  ‹ Prev  1 [2] 3  Next ›
│ Rating  ★★★★+ (3)  │
│ ☐ In stock only    │
│ ☐ On sale (2)      │
└────────────────────┘
```
Mobile: toolbar = `[Filters (2)] [Sort ▾]` sticky under the header. Filters open a bottom/side Sheet.

### 5.3 Product detail
```
Home / Mobile / Phones / iPhone 15
┌──────────────────────────────┐  APPLE
│                              │  iPhone 15                         ← h1
│        [hero image]          │  ★★★★★ 4.7 (6 reviews)
│                              │  $899.99  $999.99  -10%
└──────────────────────────────┘  ● In stock
[th][th][th]                      Dynamic Island, 48MP camera, USB-C.
                                  [- 1 +]  [ Add to cart ━━━━━━━━ ] [♡]
                                  🚚 Free shipping · ↩ 30-day returns · 🛡 1-year warranty
───────────────────────────────────────────────────────────────────────
[Overview] [Specs] [Reviews (6)]
Display ........ 6.1" Super Retina XDR
Chip ........... A16 Bionic
───────────────────────────────────────────────────────────────────────
Reviews   4.7 ★★★★★  5 ████████ 4 / 4 ███ 2 / …     [Write a review]
  ★★★★★ Great phone — Demo U. · Verified purchase · Dec 1
  ...                                        ‹ 1 2 ›
───────────────────────────────────────────────────────────────────────
You may also like  [card][card][card][card]
Recently viewed    [card][card]
[sticky bar on scroll: thumb · iPhone 15 · $899.99 · Add to cart]
```

### 5.4 Cart drawer
```
┌ Your cart (2) ─────────────── ✕ ┐
│ ▓▓▓▓▓▓▓▓░░ $23.50 to free ship  │
│ [img] iPhone 15        $899.99  │
│       [- 1 +]             ✕     │
│ [img] AirPods 4        $179.99  │
│       [- 1 +]             ✕     │
├─────────────────────────────────┤
│ Subtotal              $1,079.98 │
│ Taxes & shipping at checkout    │
│ [ Checkout ━━━━━━━━━━━━━━━━━━ ] │
│ View cart                       │
└─────────────────────────────────┘
```

### 5.5 Checkout
```
Checkout                                         ┌ Order summary ─────────┐
① Contact     demo@example.com          [Edit]   │ [img] iPhone 15 ×1     │
② Shipping                                        │ [img] AirPods 4 ×1     │
   Full name [..............]                     │ Subtotal     $1,079.98 │
   Address   [..............]                     │ Shipping         Free  │
   [City....] [State ▾] [ZIP...]                  │ Tax             $86.40 │
   Country [United States ▾]                      │ Total        $1,166.38 │
   [Continue]                                     └────────────────────────┘
③ Payment (locked until ② valid)
   [4242 4242 4242 4242  VISA] [12/30] [123]
   [ Place order · $1,166.38 ]
```

### 5.6 Account / orders
Two-column on desktop: left nav (Profile, Orders, Log out); right content. The orders list shows cards with a thumbnail strip, number (mono), date, status badge and total.

### 5.7 Auth pages
Split screen: left 50% = `--color-stage` panel with a 3×3 collage of product images slowly drifting (CSS animation, paused for reduced motion) and the tagline. Right = form card (max-w-sm). Mobile: form only.

## 6. Accessibility checklist (applies to every UI task)
- Color contrast AA in both themes (check accent on bg, muted text).
- Visible focus for all interactive elements (`focus-visible` ring).
- Landmarks: header, nav, main, footer. One h1 per page.
- Dialogs/drawers trap focus and restore it on close (Radix).
- Live regions: cart updates (`aria-live="polite"` "Added iPhone 15 to cart"), result count changes on filter.
- Hit targets ≥ 40px on touch.
- Images: product `alt` = product name (+ view); decorative images `alt=""`.

## 7. Localstead marketplace

Localstead is calm and practical: warm paper backgrounds, deep green actions,
quiet text for secondary details, and generous spacing. All styles live in
`frontend/web/src/styles/services.css`.

### Palette

Tokens are defined on `.market-palette` with `light-dark()`, so both themes come
from one declaration. Popovers portal outside `.market`, so give their content
the `market-palette` class.

| Token | Use |
|---|---|
| `--paper` | Page background and form fields |
| `--panel` | Cards, side cards, menus |
| `--ink` / `--quiet` | Primary text / secondary text and icons |
| `--edge` | Borders and dividers |
| `--action` / `--action-text` | Primary buttons, active nav, focus rings |
| `--amber`, `--info`, `--danger` | Status colours (requested, completed, cancelled or errors) |

Never use the store's tokens (`--surface`, `--accent`, the purple accents) on
marketplace pages.

### Building blocks

- **Page frame:** `MarketplaceHeader` (sticky pill nav and account menu) and the
  footer come from the `services.tsx` layout. Pages start with `PageHeader`
  (eyebrow, title, intro, actions) from `components/MarketplacePage.tsx`.
- **Layout:** `.market-page-grid` gives a main column plus a sticky aside of
  `.market-side-card`s. The provider workspace uses `WorkspaceSection` cards
  in `.market-ws-grid`.
- **Status:** `.market-status` pills coloured by `data-status` (`requested`,
  `confirmed`, `completed`, `cancelled`, `draft`, …). Appointment cards pair a
  pill with a date tile.
- **Buttons:** `.market-button` (primary), `.market-button-quiet` (secondary,
  destructive-but-reversible such as Decline), `.market-icon-button` (icon
  plus `sr-only` text). Group them in `.market-button-row`, right-aligned.
- **Forms:** `.market-form` with `.market-form-row` (`-3`, `-4` variants),
  `fieldset` and `legend` for groups, `.market-check` for checkboxes,
  `.market-hint` for help text. Selects use the themed SVG chevron.
- **Messages:** `.market-banner` for errors, `.market-banner market-banner-ok`
  for success, `EmptyState` for empty lists.
- **Fold rows:** `<details className="market-listing-editor">` gives a row with
  an animated plus/minus marker and an animated height. Motion is skipped when
  `prefers-reduced-motion` is set.

### Rules

- No coloured stripe on the left edge of a card or callout (`border-left`
  accents). Show status with a pill, an icon or a fully tinted box instead.
- No hover underline on nav links, menu links or button-styled links.
- Interactive controls respond immediately. Toggles update optimistically and
  roll back on failure instead of disabling and dimming while they save.
- Keep visible labels stable. E2E tests select controls by label and button
  text, so rename them only together with the specs in `frontend/web/e2e/`.
