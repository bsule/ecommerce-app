# 02 — API Contract (Django REST, v2)

Base URL: `${DJANGO_API_URL}/api`. JSON everywhere. Trailing slashes **required**. This doc is the human source of truth; `backend/schema.yml` is the machine one. Keep them in sync (see README rule 5).

## 0. Conventions

### Auth
- `Authorization: Bearer <access JWT>` (only the Start server sends this).
- 🔓 = public, 🔐 = authenticated, 🛡 = staff.

### Cart identity
- `X-Cart-Token: <uuid>` identifies a **guest** cart when unauthenticated. Ignored when authenticated.

### Pagination envelope (all list endpoints marked *paginated*)
Query: `page` (1-based, default 1), `page_size` (default 12, max 48).
```json
{
  "count": 16, "page": 1, "page_size": 12, "total_pages": 2,
  "next": "…?page=2", "previous": null,
  "results": [ ... ]
}
```

### Error envelope (every non-2xx response)
```json
{
  "error": {
    "code": "validation_error",
    "message": "Some fields are invalid.",
    "fields": { "email": ["Enter a valid email address."] },
    "details": {}
  }
}
```
`fields` only on validation errors; `details` optional machine data.

| HTTP | `code` | When |
|---|---|---|
| 400 | `validation_error` | serializer/field errors |
| 400 | `insufficient_stock` | quantity > stock. `details: { "item_id", "available" }` |
| 400 | `cart_empty` | checkout with empty cart |
| 400 | `card_declined` | mock payment declined |
| 401 | `not_authenticated` | missing/invalid credentials or token |
| 401 | `token_invalid` | refresh token invalid/blacklisted |
| 403 | `permission_denied` | not allowed |
| 404 | `not_found` | generic |
| 404 | `item_not_found` | item id/slug unknown or inactive |
| 409 | `already_reviewed` | user already reviewed item |
| 429 | `throttled` | rate limited. `details: { "retry_after" }` |
| 500 | `server_error` | unhandled |

### Money & numbers
- Money: decimal strings with 2 dp: `"899.99"`.
- `rating_avg`: decimal string 2 dp `"4.67"`; `"0.00"` when no reviews.
- Timestamps: ISO 8601 UTC `"2026-12-14T18:00:00Z"`.
- Image URLs: absolute, built from `MEDIA_PUBLIC_URL`; may be `null`.

---

## 1. Core

### `GET /api/health/` 🔓
`200 {"status": "ok"}`

### `GET /api/schema/` 🔓 (OpenAPI YAML) · `GET /api/docs/` (Swagger UI, DEBUG only)

---

## 2. Users — `/api/users/`

### Shared shape: `User`
```json
{ "id": 3, "username": "demo", "email": "demo@example.com", "first_name": "Demo", "last_name": "User", "date_joined": "2026-12-01T10:00:00Z" }
```

### `POST /api/users/register/` 🔓 · throttle scope `auth`
Request:
```json
{ "username": "demo", "email": "demo@example.com", "first_name": "Demo", "last_name": "User", "password": "…", "password2": "…" }
```
Validation: username unique (case-insensitive), email unique (case-insensitive) & valid, Django password validators, `password == password2` (error on `password2`).
`201 { "user": User }`

### `POST /api/users/login/` 🔓 · throttle scope `auth`
Request `{ "username": "demo", "password": "…" }` (username match is case-insensitive).
`200 { "access": "<jwt>", "refresh": "<jwt>", "user": User }`
`401 not_authenticated` with message `"Invalid username or password."`

### `POST /api/users/token/refresh/` 🔓
Request `{ "refresh": "<jwt>" }` → `200 { "access": "<jwt>" }` (rotation OFF, so no new refresh). `401 token_invalid`.

### `POST /api/users/logout/` 🔐
Request `{ "refresh": "<jwt>" }` → `204`. Blacklists the refresh token. Invalid token → still `204` (idempotent).

### `GET /api/users/me/` 🔐 → `200 User`
### `PATCH /api/users/me/` 🔐
Request any of `{ "first_name", "last_name", "email" }` → `200 User`.
### `POST /api/users/me/password/` 🔐 · throttle scope `auth`
Request `{ "current_password": "…", "new_password": "…" }` → `204`. Wrong current → `400 validation_error` on `current_password`.

---

## 3. Catalog — items, categories, brands

### Shared shapes

`BrandRef` `{ "slug": "apple", "name": "Apple" }`
`CategoryRef` `{ "slug": "phones", "name": "Phones" }`

`ItemSummary` (list cards):
```json
{
  "id": 4,
  "slug": "iphone-15",
  "name": "iPhone 15",
  "brand": { "slug": "apple", "name": "Apple" },
  "category": { "slug": "phones", "name": "Phones" },
  "short_description": "Dynamic Island, 48MP camera, USB-C.",
  "price": "899.99",
  "compare_at_price": "999.99",
  "on_sale": true,
  "discount_percent": 10,
  "is_new": true,
  "is_featured": true,
  "rating_avg": "4.67",
  "review_count": 6,
  "stock": 9,
  "in_stock": true,
  "image": "http://127.0.0.1:8000/media/items/iphone-15.png"
}
```
- `on_sale` = `compare_at_price` is set and `> price`.
- `discount_percent` = `round((compare_at_price - price) / compare_at_price * 100)`; `0` when not on sale.
- `is_new` = `created_at >= now - NEW_ARRIVAL_DAYS` (setting, default 60).
- `compare_at_price` may be `null`.

`ItemDetail` = `ItemSummary` + :
```json
{
  "description": "Long text…",
  "images": [ { "url": "http://…/media/items/iphone-15.png", "alt": "iPhone 15 front" } ],
  "specs": [ { "label": "Display", "value": "6.1\" Super Retina XDR" }, { "label": "Storage", "value": "128 GB" } ],
  "breadcrumbs": [ { "slug": "mobile", "name": "Mobile" }, { "slug": "phones", "name": "Phones" } ],
  "created_at": "2026-11-20T00:00:00Z"
}
```
`images` always includes the primary image first. `specs` is an ordered list; labels are reused across items so Compare can align rows.

### `GET /api/items/` 🔓 *paginated* → `results: ItemSummary[]`
Query params (all optional, combinable):

| Param | Type | Meaning |
|---|---|---|
| `q` | string | Search name, brand name, category name, short_description (case-insensitive contains on SQLite; FTS in PG1) |
| `category` | slug | Category **or any descendant** |
| `brand` | comma-separated slugs | e.g. `apple,samsung` (OR) |
| `min_price`, `max_price` | decimal | inclusive |
| `min_rating` | int 1–4 | `rating_avg >= n` |
| `in_stock` | `true` | `stock > 0` |
| `on_sale` | `true` | on sale |
| `new` | `true` | `is_new` |
| `featured` | `true` | `is_featured` |
| `ids` | comma-separated ints | exact ids (max 8; used by Compare/recently viewed). Order of results follows `ids` order. |
| `exclude` | comma-separated ints | exclude ids |
| `sort` | enum | `featured` (default without `q`) · `relevance` (default with `q` on PostgreSQL; falls back to `featured` on SQLite) · `price_asc` · `price_desc` · `rating` · `newest` · `best_selling` · `discount` |

Only `is_active=True` items are ever returned.

Sort definitions: `featured` = `-is_featured, -sales_count, name`; `rating` = `-rating_avg, -review_count`; `newest` = `-created_at`; `best_selling` = `-sales_count`; `discount` = `-discount_percent` (annotated), then `price`. All sorts get `id` as final tiebreaker.

Invalid param values → `400 validation_error` (e.g. `sort=foo`).

### `GET /api/items/facets/` 🔓
Accepts the **same params** as the list (pagination/sort ignored). Each facet is computed with all active filters **except its own** (so selecting Apple still shows Samsung's count).
```json
{
  "total": 9,
  "categories": [ { "slug": "phones", "name": "Phones", "count": 4 } ],
  "brands": [ { "slug": "apple", "name": "Apple", "count": 5 } ],
  "price": { "min": "89.99", "max": "1449.99" },
  "ratings": [ { "min_rating": 4, "count": 12 }, { "min_rating": 3, "count": 15 } ],
  "in_stock": 16,
  "on_sale": 7,
  "new": 8
}
```
Facet lists exclude zero counts except currently selected values (so the UI can still show/uncheck them).

### `GET /api/items/<slug>/` 🔓 → `200 ItemDetail` · `404 item_not_found`
### `GET /api/items/<slug>/related/` 🔓 → `200 ItemSummary[]` (not paginated)
Up to 8: same category first (by `-sales_count`), then same brand, then featured; never includes the item itself.

### `GET /api/categories/` 🔓 → tree (not paginated)
```json
[
  { "slug": "mobile", "name": "Mobile", "description": "…", "image": null, "item_count": 5,
    "children": [ { "slug": "phones", "name": "Phones", "description": "…", "image": null, "item_count": 4, "children": [] } ] }
]
```
Ordered by `position, name`. `item_count` includes descendants, active items only.

### `GET /api/categories/<slug>/` 🔓
```json
{ "slug": "phones", "name": "Phones", "description": "…", "image": null, "item_count": 4,
  "breadcrumbs": [ { "slug": "mobile", "name": "Mobile" }, { "slug": "phones", "name": "Phones" } ],
  "children": [] }
```

### `GET /api/brands/` 🔓 → `[ { "slug": "apple", "name": "Apple", "item_count": 5 } ]`

### Staff write endpoints (used by S1 admin; Django admin works regardless)
`POST /api/items/` 🛡, `PATCH /api/items/<slug>/` 🛡, `DELETE /api/items/<slug>/` 🛡 (soft delete → `is_active=false`). Body = writable `ItemDetail` fields using `brand`/`category` slugs. Low priority; B3 may implement minimally.

---

## 4. Reviews

`Review`:
```json
{ "id": 12, "rating": 5, "title": "Great phone", "body": "…", "author": { "display_name": "Demo U." },
  "verified_purchase": true, "is_mine": false, "created_at": "2026-12-01T12:00:00Z" }
```
`display_name` = first name + last initial, else username.

### `GET /api/items/<slug>/reviews/` 🔓 *paginated* (page_size default 5) → `results: Review[]`
Query: `sort` = `newest` (default) · `highest` · `lowest`.
### `GET /api/items/<slug>/reviews/summary/` 🔓
```json
{ "rating_avg": "4.67", "review_count": 6, "histogram": { "5": 4, "4": 2, "3": 0, "2": 0, "1": 0 } }
```
### `POST /api/items/<slug>/reviews/` 🔐
Request `{ "rating": 1-5, "title": "≤120 chars", "body": "≤4000 chars" }` → `201 Review`. `409 already_reviewed`.
### `DELETE /api/reviews/<id>/` 🔐 (own review only; staff any) → `204`

Creating/deleting a review recomputes the item's `rating_avg` and `review_count` in the same transaction.

---

## 5. Cart — `/api/cart/`

Identity resolution (every cart endpoint):
1. Authenticated → the user's cart (created if missing).
2. Else valid `X-Cart-Token` of a guest cart → that cart.
3. Else → for `GET`, return an empty cart with `token: null` (nothing created); for mutations, create a guest cart and return its `token`.

`Cart`:
```json
{
  "token": "6f1c…",            // guest carts only; null for user carts
  "lines": [
    {
      "item": { "id": 4, "slug": "iphone-15", "name": "iPhone 15", "image": "http://…", "price": "899.99",
                "compare_at_price": "999.99", "stock": 9, "in_stock": true },
      "quantity": 2,
      "line_total": "1799.98"
    }
  ],
  "item_count": 2,               // sum of quantities
  "subtotal": "1799.98",
  "updated_at": "2026-12-14T18:00:00Z"
}
```
Lines ordered by `added_at` ascending. Lines whose item became inactive are dropped on read.

### `GET /api/cart/` 🔓 → `200 Cart`
### `POST /api/cart/lines/` 🔓
Request `{ "item_id": 4, "quantity": 1 }` (quantity ≥ 1, default 1). **Adds** to existing quantity. → `200 Cart`.
Errors: `404 item_not_found`, `400 insufficient_stock` if resulting quantity > stock (`details.available`).
### `PATCH /api/cart/lines/<item_id>/` 🔓
Request `{ "quantity": 3 }` — **sets** quantity; `0` removes the line. → `200 Cart`. Same errors; `404 not_found` if line absent.
### `DELETE /api/cart/lines/<item_id>/` 🔓 → `200 Cart` (idempotent)
### `DELETE /api/cart/` 🔓 → `200 Cart` (empty)
### `POST /api/cart/merge/` 🔐
Request `{ "token": "<guest uuid>" }` → merges guest lines into the user cart (quantities summed, capped at stock), deletes the guest cart → `200 Cart`. Unknown token → `200` with the unchanged user cart.

---

## 6. Orders — `/api/orders/` (all 🔐)

`Address`:
```json
{ "full_name": "Demo User", "line1": "1 Main St", "line2": "", "city": "Austin", "region": "TX", "postal_code": "78701", "country": "US" }
```
`Quote`:
```json
{ "subtotal": "1799.98", "shipping": "0.00", "tax": "144.00", "total": "1943.98", "free_shipping_threshold": "100.00", "item_count": 2 }
```
Rules (settings): shipping `9.99` if subtotal < `100.00`, else `0.00`; tax = `8%` of subtotal, rounded half-up to cents.

`Order`:
```json
{
  "number": "EC-7F3K9Q2M",
  "status": "paid",                         // pending | paid | shipped | delivered | cancelled
  "email": "demo@example.com",
  "shipping_address": Address,
  "lines": [ { "item_id": 4, "slug": "iphone-15", "name": "iPhone 15", "image": "http://…", "unit_price": "899.99", "quantity": 2, "line_total": "1799.98" } ],
  "subtotal": "1799.98", "shipping": "0.00", "tax": "144.00", "total": "1943.98",
  "payment": { "brand": "visa", "last4": "4242" },
  "created_at": "2026-12-14T18:00:00Z"
}
```
`OrderSummary` (list) = `number, status, total, item_count, created_at, preview_images (≤4 urls)`.

### `GET /api/orders/quote/` → `200 Quote` for the current user's cart. `400 cart_empty`.
### `POST /api/orders/`
Headers: `Idempotency-Key: <uuid>` (required). Same key + same user → returns the original order with `200`.
Request:
```json
{
  "email": "demo@example.com",
  "shipping_address": Address,
  "payment": { "card_number": "4242424242424242", "exp_month": 12, "exp_year": 2030, "cvc": "123", "name_on_card": "Demo User" }
}
```
Mock payment rules: Luhn-valid number, not expired, 3–4 digit cvc → approve. `4000000000000002` → `400 card_declined`. Brand from prefix (4 visa, 51–55 mastercard, 34/37 amex, else `card`). Only brand + last4 are stored.
Atomic: lock items (`select_for_update`), verify stock (`400 insufficient_stock`), decrement stock, increment `sales_count`, snapshot lines, create order (`status=paid`), clear cart. → `201 Order`.
### `GET /api/orders/` *paginated* → `results: OrderSummary[]` (newest first)
### `GET /api/orders/<number>/` → `200 Order` (own only; else `404 not_found`)

---

## 7. Throttle scopes
| Scope | Rate |
|---|---|
| `auth` | 10/min per client IP |
| `anon` | 600/min |
| `user` | 1200/min |
Client IP = `X-Forwarded-For` with `NUM_PROXIES = TRUSTED_PROXY_COUNT`.

## 8. Removed / renamed vs. v1
| v1 | v2 |
|---|---|
| `GET /api/items/<int:pk>` | `GET /api/items/<slug>/` |
| `GET /api/users/user/` (returned "Token is valid") | `GET /api/users/me/` (returns User) |
| `POST /api/cart/add/` `{item, quantity}` | `POST /api/cart/lines/` `{item_id, quantity}` |
| `DELETE /api/cart/remove/` `{item}` | `DELETE /api/cart/lines/<item_id>/` |
| Item fields `review_avg`, `total_reviews`, `amount_in_stock`, `category` (id), `category_name` | `rating_avg`, `review_count`, `stock`/`in_stock`, `category` (ref) |
| Login returned `{access, refresh}` | `{access, refresh, user}` |
| Refresh returned rotated refresh | returns `{access}` only |

## 9. Local staff dashboard

All staff endpoints require a session whose user has `is_staff=true`. The user
response includes the read-only `is_staff` field.

- `GET /api/admin/stats/` returns settled revenue, settled order count, average
  order value, and up to five top-selling products.
- `GET /api/admin/products/` lists products, including hidden products. Standard
  pagination applies.
- `PATCH /api/admin/products/<id>/` accepts `price`, `stock`, and `is_active`.
- `PATCH /api/admin/products/visibility/` accepts up to 250 product `ids` and `is_active`, and returns the number of updated products.
- `GET /api/admin/orders/` lists orders and their lines. Standard pagination applies.
- `PATCH /api/admin/orders/<number>/` accepts `{"status":"shipped"}`. The order
  must be paid. Repeating shipment returns the shipped order.

## 10. Optional Stripe test checkout

`GET /api/payments/config/` identifies the configured provider. The default mock
provider uses the existing order endpoint. Stripe mode uses these authenticated
endpoints:

- `POST /api/payments/stripe/intent/` accepts `email` and `shipping_address`
  with an `Idempotency-Key` UUID header. It reserves inventory and returns
  the pending `order` and its `client_secret`.
- `GET /api/payments/stripe/intent/<number>/` resumes the signed-in customer's
  pending payment. Both payment responses prohibit caching.

`POST /api/payments/stripe/webhook/` accepts signed Stripe test events. A
successful matching payment marks the order paid. Cancellation releases its
reservation. Repeated events preserve the original outcome.
