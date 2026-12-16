# 03 — Backend Tasks

Every endpoint shape referenced here is defined in `02-api-contract.md`. Each task ends with: tests passing, `uv run python manage.py spectacular --file schema.yml --validate` clean, `schema.yml` committed.

---

## P0-1 — Backend restructure

**Owns:** `backend/**`, root `Makefile`, root `.gitignore`, `.editorconfig`
**Depends on:** —
**Why:** The Django project lives inside a committed Windows virtualenv (`backend/myenv/`, with `Lib/site-packages`, `.pyc` files and `db.sqlite3` all in git). The secret key is hardcoded.

### Steps
1. `git mv backend/myenv/ecommerceDjango/* backend/` (manage.py, apps, project package, media).
2. Rename project package `ecommerceDjango` → `config` (update `manage.py`, `wsgi.py`, `asgi.py`, `ROOT_URLCONF`, `WSGI_APPLICATION`, `DJANGO_SETTINGS_MODULE`).
3. Copy the current product images to `backend/seed_media/items/` (the 16 files referenced by `items_items.image` in the current DB — get the list with `sqlite3 db.sqlite3 "select id, image from items_items"`). Rename them to `<slug>.<ext>` per the table in B2. Leave the rest of `media/` alone (it becomes gitignored).
4. **Before deleting the DB**, export current data for reference: `sqlite3 backend/myenv/ecommerceDjango/db.sqlite3 ".mode json" "select * from items_items" > docs/plan/reference/items_v1.json` (B2 uses it to write the fixture).
5. `git rm -r --cached backend/myenv` and delete the rest of the venv directory from disk (`Lib/`, `Scripts/`, `pyvenv.cfg` etc.). Ask the user before deleting anything that isn't the venv or project files.
6. Remove from git: `db.sqlite3`, all `__pycache__/`, `media/`.
7. Create `backend/pyproject.toml` (uv project, `requires-python = ">=3.13"`), `.python-version` (`3.13`), dependencies from `01-architecture.md` §4. `uv sync`.
8. Root `.gitignore`: `.venv/`, `__pycache__/`, `*.pyc`, `backend/db.sqlite3`, `backend/media/`, `.env`, `node_modules/`, `.DS_Store`, `frontend/web/.output/`, `frontend/web/.tanstack/`, `playwright-report/`, `test-results/`.
9. Root `Makefile` with targets from `01-architecture.md` §3 (targets whose tools don't exist yet may echo "not yet available").
10. Ruff config in `pyproject.toml` (line length 100, isort rules).
11. Minimal settings change only: read `SECRET_KEY`/`DEBUG` from env with dev defaults (B1 does the full rewrite).
12. Verify: `cd backend && uv run python manage.py migrate && uv run python manage.py check && uv run python manage.py runserver` works with the existing migrations.

### Acceptance
- `git ls-files | grep -c myenv` → `0`. No `.pyc`, `db.sqlite3` or `media/` tracked.
- `make setup && make dev-backend` works on a clean clone (macOS).
- Old migrations still apply cleanly on a fresh DB.

---

## B1 — Core app, settings, error envelope, pagination, OpenAPI

**Owns:** `backend/config/**`, `backend/core/**`, `backend/conftest.py`, `backend/pyproject.toml` (deps), `backend/.env.example`
**Depends on:** P0-1

### Steps
1. **Settings rewrite** with `django-environ` (`env = environ.Env()`; read `backend/.env` if present):
   - `SECRET_KEY`, `DEBUG`, `ALLOWED_HOSTS`, `DATABASES = {"default": env.db("DATABASE_URL", default="sqlite:///db.sqlite3")}`.
   - `MEDIA_ROOT = BASE_DIR / "media"`, `MEDIA_URL = "/media/"`, `MEDIA_PUBLIC_URL = env("MEDIA_PUBLIC_URL", default="http://127.0.0.1:8000/media/")`.
   - Remove `corsheaders` (app + middleware + settings).
   - `INSTALLED_APPS += ["django_filters", "drf_spectacular", "core", "users", "items", "reviews", "cart", "orders"]` (create **empty** `reviews` and `orders` app skeletons so later tasks don't touch settings).
   - Store settings block: `NEW_ARRIVAL_DAYS = 60`, `FREE_SHIPPING_THRESHOLD = Decimal("100.00")`, `FLAT_SHIPPING = Decimal("9.99")`, `TAX_RATE = Decimal("0.08")`.
   - `REST_FRAMEWORK`:
     ```python
     {
       "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"]
           + (["rest_framework.authentication.SessionAuthentication"] if DEBUG else []),
       "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
       "DEFAULT_PAGINATION_CLASS": "core.pagination.PageNumberPagination",
       "PAGE_SIZE": 12,
       "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
       "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
       "EXCEPTION_HANDLER": "core.exceptions.exception_handler",
       "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle", "rest_framework.throttling.UserRateThrottle"],
       "DEFAULT_THROTTLE_RATES": {"anon": "600/min", "user": "1200/min", "auth": "10/min"},
       "NUM_PROXIES": env.int("TRUSTED_PROXY_COUNT", default=1),
       "COERCE_DECIMAL_TO_STRING": True,
     }
     ```
   - `SIMPLE_JWT`: access 60 min, refresh 30 days, `ROTATE_REFRESH_TOKENS=False`, `BLACKLIST_AFTER_ROTATION=False`, `UPDATE_LAST_LOGIN=True`.
   - `SPECTACULAR_SETTINGS`: title "Ecom API", version "2.0.0", `COMPONENT_SPLIT_REQUEST=True`, `SERVE_INCLUDE_SCHEMA=False`, enum name overrides for sort enums if collisions appear.
   - Tests: `DEFAULT_THROTTLE_RATES` effectively disabled when `TESTING` (override in `conftest.py` via `settings` fixture).
2. **`core/pagination.py`** — `PageNumberPagination` with `page_size_query_param="page_size"`, `max_page_size=48`; response adds `page`, `page_size`, `total_pages`. Provide `get_paginated_response_schema` so spectacular documents it.
3. **`core/exceptions.py`** — `exception_handler(exc, context)` wraps DRF's handler into the error envelope:
   - `ValidationError` → `validation_error` with `fields` (flatten `non_field_errors` into `message`).
   - `NotAuthenticated`/`AuthenticationFailed`/`InvalidToken` → `not_authenticated` (or `token_invalid` for refresh endpoint — B5 raises a custom exception).
   - `PermissionDenied` → `permission_denied`; `NotFound`/`Http404` → `not_found`; `Throttled` → `throttled` + `retry_after`.
   - `core.exceptions.ApiException(code, message, status, details=None)` base class for domain errors (`ItemNotFound`, `InsufficientStock`, `CartEmpty`, `CardDeclined`, `AlreadyReviewed`).
   - Unhandled exceptions → `500 server_error` when `DEBUG=False` (let Django debug page show when `DEBUG=True`).
4. **`core/money.py`** — `to_cents`, `quantize(Decimal)` (2 dp, ROUND_HALF_UP).
5. **`core/media.py`** — `absolute_media_url(field_file) -> str | None` using `MEDIA_PUBLIC_URL` (don't depend on `request`).
6. **`core/views.py`** — `health` view (`AllowAny`, `{"status":"ok"}`).
7. **`config/urls.py`** — pre-wire everything so other tasks never edit it:
   ```python
   urlpatterns = [
     path("admin/", admin.site.urls),
     path("api/health/", core_views.health),
     path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
     path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),   # DEBUG only
     path("api/users/", include("users.urls")),
     path("api/items/", include("items.urls")),             # B3 (includes reviews nested routes from reviews.urls_nested)
     path("api/categories/", include("items.urls_categories")),
     path("api/brands/", include("items.urls_brands")),
     path("api/reviews/", include("reviews.urls")),
     path("api/cart/", include("cart.urls")),
     path("api/orders/", include("orders.urls")),
   ] + static(MEDIA_URL, document_root=MEDIA_ROOT) if DEBUG
   ```
   Create empty `urlpatterns = []` stub modules for any not yet implemented. For nested review routes, `items/urls.py` must `include("reviews.urls_nested")` under `<slug:slug>/reviews/` — B1 adds that include line with an empty stub so B3/B4 don't collide.
8. **Testing setup:** `pytest.ini`/pyproject config (`DJANGO_SETTINGS_MODULE=config.settings`), `conftest.py` with fixtures `api_client`, `user`, `auth_client(user)` (forces JWT auth), `staff_client`.
9. Makefile: `schema` target → `uv run python manage.py spectacular --file schema.yml --validate`.

### Acceptance
- `GET /api/health/` → 200; `GET /api/schema/` returns valid OpenAPI; `/api/docs/` renders in DEBUG.
- A test hitting an unknown URL under DRF returns the error envelope; a validation error returns `fields`.
- Pagination envelope test.
- `manage.py check --deploy` warnings only for expected dev settings.

---

## B2 — Catalog models + seed

**Owns:** `backend/items/models.py`, `backend/items/admin.py`, `backend/items/migrations/**`, `backend/items/fixtures/**`, `backend/items/management/**`, `backend/seed_media/**`, `backend/items/tests/test_models.py`, `backend/items/tests/test_seed.py`. Also `backend/cart/migrations/**` (regeneration only).
**Depends on:** B1

### Models
```python
class Category(models.Model):
    name = CharField(max_length=60)
    slug = SlugField(unique=True)
    parent = ForeignKey("self", null=True, blank=True, related_name="children", on_delete=PROTECT)
    description = TextField(blank=True)
    image = ImageField(upload_to="categories/", null=True, blank=True)
    position = PositiveSmallIntegerField(default=0)
    class Meta: ordering = ["position", "name"]; verbose_name_plural = "categories"
    def descendant_ids(self) -> list[int]  # self + all descendants (tree is ≤3 levels; iterative query ok)
    def breadcrumbs(self) -> list["Category"]  # root → self

class Brand(models.Model):
    name = CharField(max_length=60, unique=True)
    slug = SlugField(unique=True)

class Item(models.Model):              # renamed from `items`
    name = CharField(max_length=200)
    slug = SlugField(max_length=220, unique=True)
    brand = ForeignKey(Brand, on_delete=PROTECT, related_name="items")
    category = ForeignKey(Category, on_delete=PROTECT, related_name="items")
    short_description = CharField(max_length=280, blank=True)
    description = TextField(blank=True)
    price = DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    compare_at_price = DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    stock = PositiveIntegerField(default=0)
    is_active = BooleanField(default=True)
    is_featured = BooleanField(default=False)
    sales_count = PositiveIntegerField(default=0)
    rating_avg = DecimalField(max_digits=3, decimal_places=2, default=0)   # denormalized from reviews (B4)
    review_count = PositiveIntegerField(default=0)                          # denormalized
    specs = JSONField(default=list, blank=True)   # [{"label": str, "value": str}]
    image = ImageField(upload_to="items/", null=True, blank=True)           # primary
    created_at = DateTimeField(default=timezone.now)   # NOT auto_now_add, so seed can backdate
    updated_at = DateTimeField(auto_now=True)
    class Meta:
        ordering = ["-is_featured", "-sales_count", "name"]
        indexes = [Index(fields=["price"]), Index(fields=["created_at"]), Index(fields=["sales_count"]), Index(fields=["rating_avg"])]
        constraints = [CheckConstraint(condition=Q(compare_at_price__isnull=True) | Q(compare_at_price__gt=F("price")), name="compare_at_gt_price")]
    # properties: on_sale, discount_percent, is_new, in_stock

class ItemImage(models.Model):
    item = ForeignKey(Item, related_name="images", on_delete=CASCADE)
    image = ImageField(upload_to="items/")
    alt = CharField(max_length=200, blank=True)
    position = PositiveSmallIntegerField(default=0)
    class Meta: ordering = ["position", "id"]
```
- `Item.objects` default manager stays unfiltered; add `Item.active = ActiveManager()` (or a queryset method `.active()`); all public views use `.active()`.
- Use `slugify` + uniqueness suffix in `save()` when slug blank.
- Validate `specs` shape in `clean()`.

### Migrations
There is no production data. **Reset migrations** for `items` and `cart` (delete old migration files, `makemigrations` fresh `0001_initial`). `cart` models stay unchanged in this task except the FK target rename (`items.Item`); B6 changes cart models.

### Admin (polish)
- `ItemAdmin`: `list_display = (thumbnail, name, brand, category, price, compare_at_price, stock, is_active, is_featured, rating_avg, sales_count)`, `list_filter = (category, brand, is_active, is_featured)`, `search_fields = (name, slug, brand__name)`, `prepopulated_fields = {"slug": ("name",)}`, `list_editable = (price, stock, is_active, is_featured)`, `ItemImageInline`, readonly `rating_avg, review_count, sales_count, created_at`.
- `CategoryAdmin` with parent, position (list_editable). `BrandAdmin`.

### Seed data — `items/fixtures/catalog.json` + `manage.py seed`
Hand-author the fixture from `docs/plan/reference/items_v1.json` (exported in P0-1). Keep each item's existing name, price, description and image. Add brand, category, slug, short_description, 4–8 specs, stock and flags.

Category tree (position order):
| Parent | Children |
|---|---|
| `computers` Computers | `laptops` Laptops, `tablets` Tablets |
| `mobile` Mobile | `phones` Phones, `wearables` Wearables |
| `entertainment` Entertainment | `tv` TVs, `gaming` Gaming, `audio` Audio |
| `accessories` Accessories | `keyboards-mice` Keyboards & Mice |

Items (old id → new data):
| old id | name | slug | brand | category | compare_at | flags |
|---|---|---|---|---|---|---|
| 1 | Nintendo Switch | nintendo-switch | Nintendo | gaming | — | best-seller |
| 2 | Xbox One → **rename "Xbox Series S"** (description says Series S) | xbox-series-s | Microsoft | gaming | 299.99 | sale |
| 4 | iPhone 15 | iphone-15 | Apple | phones | 999.99 | sale, new, featured, best-seller |
| 5 | iPad Air | ipad-air | Apple | tablets | 449.99 | sale, new |
| 6 | Samsung Galaxy A15 | samsung-galaxy-a15 | Samsung | phones | — | |
| 7 | Samsung Galaxy S23 FE | samsung-galaxy-s23-fe | Samsung | phones | 599.99 | sale |
| 8 | MacBook Air 13-inch | macbook-air-13 | Apple | laptops | — | new, featured, best-seller |
| 9 | Motorola One Ace | motorola-one-ace | Motorola | phones | — | |
| 10 | HP Envy 14" | hp-envy-14 | HP | laptops | — | new |
| 11 | AirPods Max - Space Gray | airpods-max-space-gray | Apple | audio | — | featured |
| 12 | LG C3 Series OLED | lg-c3-oled | LG | tv | — | featured |
| 13 | Microsoft Surface Pro | microsoft-surface-pro | Microsoft | laptops | 1099.99 | sale, best-seller |
| 14 | Apple Watch Series 10 | apple-watch-series-10 | Apple | wearables | 429.99 | sale, new, best-seller |
| 15 | Apple AirPods 4 | apple-airpods-4 | Apple | audio | — | new, best-seller |
| 16 | Razer Huntsman TKL | razer-huntsman-tkl | Razer | keyboards-mice | 219.99 | sale, new |
| 17 | Basilisk V3 Gaming Mouse | razer-basilisk-v3 | Razer | keyboards-mice | — | new, best-seller |

(These come from the old hardcoded pages: Savings = sale; New & Trending = new; Best Sellers = high `sales_count`.)
- "new" → `created_at` within last 30 days at seed time; others 90–400 days ago.
- "best-seller" → `sales_count` 300–900; others 20–250.
- Stock: 0 for **one** item (e.g. Motorola One Ace) so out-of-stock UI is testable; 3 for one item (low stock); else 8–40.
- Fixture also keeps `seed_rating` (the v1 `review_avg`) per item; it is not a model field. B4's review seeder targets it.
- Specs: use consistent labels across a category (phones: Display, Chip, Storage, Camera, Battery, Weight; laptops: Display, Chip, Memory, Storage, Battery, Weight; etc.).

`manage.py seed [--reset]`:
1. `--reset` → delete orders, reviews, carts, items, brands, categories (not users unless `--reset-users`).
2. Copy `seed_media/**` → `MEDIA_ROOT` (skip existing).
3. Load categories/brands/items from fixture (idempotent by slug).
4. Create dev users (only if `DEBUG`): `admin` / `admin12345!` (superuser), `demo` / `demo12345!`, plus 12 reviewer users `reviewer01..12`.
5. Call `reviews.services.seed_reviews(seed=42)` **if** the reviews app is implemented (guarded `try/except ImportError` or feature check) — B4 implements it.
6. Call `orders.services.seed_orders(seed=42)` the same way (B7 implements it: 2 historical orders for `demo`).
7. Print a summary.

### Acceptance
- `make seed` on a fresh DB produces 16 active items, 8 brands, 13 categories, images visible at `/media/items/<slug>.<ext>`.
- Model tests: `on_sale`, `discount_percent`, `is_new`, check constraint, `descendant_ids`, `breadcrumbs`.
- Seed is idempotent (run twice → same counts).

---

## B3 — Catalog API

**Owns:** `backend/items/{serializers,filters,views,urls,urls_categories,urls_brands,services}.py`, `backend/items/tests/test_api_*.py`
**Depends on:** B2

### Steps
1. **Serializers:** `BrandRefSerializer`, `CategoryRefSerializer`, `ItemSummarySerializer`, `ItemDetailSerializer`, `CategoryTreeSerializer` (recursive), `CategoryDetailSerializer`, `BrandSerializer`, `FacetsSerializer` (for schema). Image URLs via `core.media.absolute_media_url`.
2. **`filters.py` — `ItemFilter(django_filters.FilterSet)`** implementing every param in the contract. Comma-separated lists via `BaseInFilter`/custom `CharFilter` method. `category` filter uses `descendant_ids`. `sort` via `OrderingFilter`-like custom method mapping enum → order_by (validate enum → 400). `discount` sort annotates `discount_pct = (compare_at_price - price) / compare_at_price` with `Coalesce(..., 0)`.
3. **Querysets** use `select_related("brand", "category")` (+ `prefetch_related("images")` for detail). Must be ≤ 3 queries for the list (count + page + nothing N+1). Add a test with `django_assert_max_num_queries`.
4. **Facets service** (`services.compute_facets(params) -> dict`): for each facet, apply all filters except its own (re-instantiate the FilterSet with that param removed), then `values("brand__slug","brand__name").annotate(count=Count("id"))`, etc. Price min/max computed without `min_price/max_price`.
5. **Views** (all `AllowAny`, `.active()` items):
   - `ItemListView` (`ListCreateAPIView`; create staff-only via `IsAdminOrReadOnly` kept from v1 `permissions.py`)
   - `ItemFacetsView` (`APIView`)
   - `ItemDetailView` (`RetrieveUpdateDestroyAPIView`, `lookup_field="slug"`; DELETE = soft delete; 404 → `ItemNotFound`)
   - `ItemRelatedView`
   - `CategoryTreeView` (single query + build tree in Python; item counts via one aggregate query)
   - `CategoryDetailView`, `BrandListView`
6. **URL order:** `facets/` must be declared before `<slug:slug>/`.
7. `ids` param: preserve given order with `Case/When` ordering; reject > 8 ids.
8. `@extend_schema` decorators so query params/enums/responses show in `schema.yml` (sort enum, comma lists as `string`).

### Tests (`items/tests/test_api_items.py`, `test_api_facets.py`, `test_api_categories.py`)
- Each filter individually + combined (`category=mobile&brand=apple&on_sale=true`).
- Each sort order; invalid sort → 400 envelope.
- Pagination bounds (`page_size=100` → 48; `page=999` → 404 envelope).
- Facet "exclude own filter" semantics (brand=apple still returns samsung count).
- Detail by slug; inactive item → 404 `item_not_found`.
- Related excludes self, ≤ 8.
- Category tree counts include descendants.
- Query-count test.

### Acceptance
All contract §3 endpoints match the documented JSON exactly (snapshot-style assertions on keys). `schema.yml` regenerated & committed; STATUS.md contract log updated → frontend runs `npm run gen:api`.

---

## B4 — Reviews

**Owns:** `backend/reviews/**`
**Depends on:** B2 (can start in parallel with B3; nested URLs via the stub include B1 created)

### Model
```python
class Review(models.Model):
    item = ForeignKey("items.Item", related_name="reviews", on_delete=CASCADE)
    user = ForeignKey(User, related_name="reviews", on_delete=CASCADE)
    rating = PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    title = CharField(max_length=120)
    body = TextField(max_length=4000)
    created_at = DateTimeField(default=timezone.now)
    class Meta:
        ordering = ["-created_at"]
        constraints = [UniqueConstraint(fields=["item", "user"], name="one_review_per_user_item")]
```
### Services (`reviews/services.py`)
- `recompute_item_rating(item_id)` — aggregate Avg/Count, quantize to 2 dp, `Item.objects.filter(id=…).update(...)`.
- `create_review(user, item, data)` — in `transaction.atomic()`; IntegrityError → `AlreadyReviewed`; then recompute.
- `delete_review(review)` — atomic + recompute.
- `is_verified_purchase(user_id, item_id)` — checks `orders.OrderLine` existence **if orders app has models** (guard with `apps.is_installed` + try/except LookupError until B7 lands).
- `seed_reviews(seed: int)` — deterministic: for each item, 3–8 reviews from `reviewer01..12` with ratings sampled so the average lands near the item's v1 `review_avg` (from fixture field `seed_rating`), realistic short titles/bodies from a small phrase bank; then recompute all.

### API
- `reviews/urls_nested.py` (mounted under `/api/items/<slug>/reviews/`): `""` → list/create; `"summary/"` → summary.
- `reviews/urls.py` (mounted under `/api/reviews/`): `"<int:pk>/"` → delete.
- Pagination: page_size 5 for reviews (custom pagination subclass).
- `is_mine` requires request user; `author.display_name` rule per contract.
- Sort param `newest|highest|lowest`.

### Tests
Create (auth required), duplicate → 409, invalid rating → 400, delete own vs other's (403) vs staff, summary histogram, rating recompute on create/delete, seeding determinism.

### Acceptance
Contract §4 matches. After `make seed`, every item has 3–8 reviews and non-zero `rating_avg`.

---

## B5 — Auth / users

**Owns:** `backend/users/**`
**Depends on:** B1

### Steps
1. `RegisterSerializer` (contract validation rules; case-insensitive uniqueness via `iexact`; run `validate_password`). Response `{ "user": … }`.
2. `LoginView` — subclass `TokenObtainPairView` with a serializer that authenticates case-insensitively (look up `User` by `username__iexact`, then authenticate with the real username) and adds `user` to the response. Throttle scope `auth`. Wrong credentials → 401 `not_authenticated` "Invalid username or password."
3. `RefreshView` — `TokenRefreshView`; map `InvalidToken`/`TokenError` → 401 `token_invalid`.
4. `LogoutView` — requires auth; blacklist; idempotent 204.
5. `MeView` — `RetrieveUpdateAPIView` (`first_name`, `last_name`, `email` writable; email uniqueness check).
6. `ChangePasswordView` — validates current, runs validators, `set_password`, 204. (Existing refresh tokens are not revoked — note in code; acceptable.)
7. URLs: `register/`, `login/`, `token/refresh/`, `logout/`, `me/`, `me/password/`. Remove old `user/`.

### Tests
Register happy/duplicate (case-insensitive)/password mismatch/weak password; login happy/case-insensitive/wrong; refresh ok/blacklisted after logout; me get/patch; password change; throttle scope (enable throttle in that one test).

### Acceptance
Contract §2 matches; login response includes `user`.

---

## B6 — Cart v2

**Owns:** `backend/cart/**`
**Depends on:** B2 (and B5 for merge auth tests)

### Models
```python
class Cart(models.Model):
    user = OneToOneField(User, null=True, blank=True, on_delete=CASCADE, related_name="cart")
    token = UUIDField(default=uuid.uuid4, unique=True, editable=False)
    created_at = DateTimeField(auto_now_add=True)
    updated_at = DateTimeField(auto_now=True)

class CartLine(models.Model):          # was CartItem
    cart = ForeignKey(Cart, related_name="lines", on_delete=CASCADE)
    item = ForeignKey("items.Item", on_delete=CASCADE)
    quantity = PositiveIntegerField(validators=[MinValueValidator(1)])
    added_at = DateTimeField(auto_now_add=True)
    class Meta:
        ordering = ["added_at", "id"]
        constraints = [UniqueConstraint(fields=["cart", "item"], name="unique_cart_item")]
```
### Services (`cart/services.py`) — all money math here
- `resolve_cart(request, create: bool) -> Cart | None` per contract §5 identity rules (`X-Cart-Token` parsed as UUID; malformed → treated as absent).
- `add_line(cart, item_id, qty)`, `set_quantity(cart, item_id, qty)`, `remove_line(cart, item_id)`, `clear(cart)`, `merge(guest_token, user_cart)`.
- Stock enforcement raises `InsufficientStock(item_id, available)`.
- `serialize_cart(cart | None)` → contract `Cart` (empty representation when None). Subtotal via `sum(line.item.price * qty)` with `quantize`.
- Use `select_for_update()` on the cart row for mutations (no-op on SQLite but correct for PG1).
- Management command `prune_guest_carts --days 30`.

### Views
`CartView` (GET, DELETE), `CartLinesView` (POST), `CartLineDetailView` (PATCH, DELETE), `CartMergeView` (POST, auth). All `AllowAny` except merge. Every response = full `Cart`.

### Tests
Guest create-on-mutation returns token; GET without token returns empty, creates nothing; token reuse; auth user ignores token; add accumulates; set to 0 removes; stock errors with `available`; inactive items dropped; merge sums & caps & deletes guest cart; merge unknown token is no-op; query counts (≤ 4 per request).

### Acceptance
Contract §5 matches. Old `/add/` & `/remove/` removed.

---

## B7 — Orders & checkout

**Owns:** `backend/orders/**`
**Depends on:** B6, B5

### Models
```python
class Order(models.Model):
    class Status(TextChoices): PENDING="pending"; PAID="paid"; SHIPPED="shipped"; DELIVERED="delivered"; CANCELLED="cancelled"
    number = CharField(max_length=16, unique=True)          # "EC-" + 8 chars Crockford base32
    user = ForeignKey(User, related_name="orders", on_delete=PROTECT)
    status = CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    email = EmailField()
    ship_full_name, ship_line1, ship_line2, ship_city, ship_region, ship_postal_code = CharFields
    ship_country = CharField(max_length=2)
    subtotal, shipping, tax, total = DecimalField(10,2)
    payment_brand = CharField(max_length=20); payment_last4 = CharField(max_length=4)
    idempotency_key = UUIDField()
    created_at = DateTimeField(auto_now_add=True)
    class Meta:
        ordering = ["-created_at"]
        constraints = [UniqueConstraint(fields=["user", "idempotency_key"], name="unique_order_idem")]

class OrderLine(models.Model):
    order = ForeignKey(Order, related_name="lines", on_delete=CASCADE)
    item = ForeignKey("items.Item", null=True, on_delete=SET_NULL)
    item_name = CharField(max_length=200); item_slug = SlugField(max_length=220); item_image = CharField(max_length=255, blank=True)
    unit_price = DecimalField(10,2); quantity = PositiveIntegerField(); line_total = DecimalField(10,2)
```
### Services
- `quote(cart) -> Quote` (settings-driven rules; `CartEmpty` if no lines).
- `mock_charge(payment) -> (brand, last4)` — Luhn, expiry (end of month), cvc; `4000000000000002` → `CardDeclined`.
- `place_order(user, payload, idempotency_key) -> (order, created: bool)` — exactly the atomic sequence in contract §6. Re-check stock with `select_for_update()` on items. Lines snapshot name/slug/image path/price.
- `generate_order_number()` with retry on collision.

### Views/URLs
`quote/` (GET), `""` (GET list paginated / POST create), `<str:number>/` (GET). Missing `Idempotency-Key` → 400 `validation_error` with field `idempotency_key`.

### Admin
`OrderAdmin` with `OrderLineInline` (readonly), list filters by status/date, search by number/email; admin action "mark shipped".

### Tests
Quote rules (under/over threshold, tax rounding); place order happy path (stock decremented, sales_count incremented, cart cleared, totals correct); declined card leaves everything untouched; insufficient stock rollback; idempotent retry returns same order with 200; other user's order → 404; empty cart → 400. Concurrency test optional (SQLite limits).

After B7 merges, B4's `is_verified_purchase` starts returning true for purchased items — add one integration test in `orders/tests` that covers it.

### Acceptance
Contract §6 matches. `orders.services.seed_orders(seed)` exists. When B2's `seed` command calls it, it creates 2 historical orders for `demo` (only when DEBUG is on).
