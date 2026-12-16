# 08 — PG1: SQLite → Postgres (final phase)

**Owns:** `backend/config/settings.py` (DB block), `backend/pyproject.toml`, `docker-compose.yml` (root, new), `backend/items/search.py` (new), migrations for search indexes, `.github/workflows/ci.yml` (DB service), `Makefile` (db targets)
**Depends on:** Q4 (everything else done)
**Why last:** the app is fully built and tested on SQLite first. This phase changes infrastructure and upgrades search quality without touching the API contract.

## Steps

### 1. Local Postgres
- Root `docker-compose.yml`:
  ```yaml
  services:
    db:
      image: postgres:17
      environment: { POSTGRES_DB: ecom, POSTGRES_USER: ecom, POSTGRES_PASSWORD: ecom }
      ports: ["5432:5432"]
      volumes: [pgdata:/var/lib/postgresql/data]
      healthcheck: { test: ["CMD-SHELL", "pg_isready -U ecom"], interval: 2s, retries: 30 }
  volumes: { pgdata: {} }
  ```
- Makefile: `db-up` (`docker compose up -d db`), `db-down`, `db-reset` (drop volume, migrate, seed), `db-shell`.
- If Docker isn't available, document `brew install postgresql@17` as an alternative.

### 2. Django config
- `uv add "psycopg[binary]"`.
- `.env.example`: `DATABASE_URL=postgres://ecom:ecom@127.0.0.1:5432/ecom`. Keep SQLite as the fallback default so a no-Docker setup still works.
- `CONN_MAX_AGE=60`, `CONN_HEALTH_CHECKS=True`.
- Add `django.contrib.postgres` to `INSTALLED_APPS` (only when the engine is Postgres, or always if every environment is Postgres from now on. Decide and document it).

### 3. Data migration
- Data is reproducible from `manage.py seed`, so the default path is **migrate + seed on Postgres**.
- If the user has real data in SQLite worth keeping (orders/reviews/users they created): `manage.py dumpdata --natural-foreign --natural-primary -e contenttypes -e auth.permission -e admin.logentry -e sessions > dump.json` on SQLite, then `loaddata dump.json` on Postgres, then reset sequences (`sqlsequencereset`). **Ask the user** which path they want before running it.

### 4. Upgrade search (contract-compatible)
- `items/search.py`:
  - `SearchVector("name", weight="A") + SearchVector("brand__name", weight="A") + SearchVector("category__name", weight="B") + SearchVector("short_description", weight="B") + SearchVector("description", weight="C")`.
  - Stored generated column or `GinIndex` on an expression: add `search_vector = SearchVectorField(null=True)` to `Item`, updated in `save()` / a post-save signal + a `GinIndex(fields=["search_vector"])`. A data migration backfills it.
  - Query: `SearchQuery(q, search_type="websearch")`, `annotate(rank=SearchRank(F("search_vector"), query))`, filter `search_vector=query`.
  - Typo tolerance: `pg_trgm` extension (`TrigramExtension()` migration) + `TrigramWordSimilarity("q", "name") > 0.3` as an OR fallback when FTS returns < 3 results.
  - `sort=relevance` now orders by `-rank` (then `-sales_count`). It was a `featured` fallback on SQLite.
- Facets keep working unchanged (they reuse the FilterSet).
- Keep the SQLite `icontains` path behind `connection.vendor != "postgresql"` so tests can still run on SQLite locally if needed. CI runs on Postgres.

### 5. Concurrency correctness
- Re-run the checkout race test (two concurrent `place_order` calls for the last unit in stock), now meaningful because `select_for_update` really locks on Postgres. Exactly one succeeds.
- Add `CheckConstraint(stock__gte=0)` (already implied by PositiveIntegerField; verify it's enforced at the DB level).

### 6. CI
- `services: postgres:17` in the backend and e2e jobs. `DATABASE_URL` set accordingly.

## Acceptance
- `make db-up && make setup && make dev` runs the whole app on Postgres. All pytest + Playwright suites pass.
- `/search?q=macbok` (typo) still finds the MacBook Air. `q=apple watch` ranks Apple Watch first.
- Concurrency test passes on Postgres.
- No API contract changes (`schema.yml` diff empty except possibly descriptions).
