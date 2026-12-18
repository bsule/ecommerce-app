# Localstead

Localstead is a TanStack Start app backed by Django REST Framework. It has two
parts:

- **Localstead**, a local services marketplace at `/services`, where customers
  book nearby workshops and providers run their calendars
- **Ecom**, an electronics storefront at `/`

Local development uses SQLite by default, or PostgreSQL in Docker, with seeded
demo products, workshops and accounts. Payments use built-in sandboxes or
optional Stripe test mode.

## Run locally

Install Node.js 24 with npm and [uv](https://docs.astral.sh/uv/), then run:

```sh
make setup
make dev
```

The storefront runs on [localhost:3000](http://localhost:3000). Django serves [admin](http://127.0.0.1:8000/admin/) and [API docs](http://127.0.0.1:8000/api/docs/) on port 8000.

To try the [services marketplace](http://localhost:3000/services), load the demo
workshops and one account per role using the same database as the dev server:

```sh
make marketplace-demo
```

Search ZIP `94110` or `94103`. Every demo account (`demo-customer`,
`demo-owner`, `demo-manager`, `demo-scheduler`, `demo-support`,
`demo-operations`) uses the password `Localstead-demo-2026!`. See
[Localstead services marketplace](#localstead-services-marketplace) below.

The example environment files in `backend` and `frontend/web` document optional local settings. To create a Django admin account, run `cd backend && uv run python manage.py createsuperuser`.

Checkout uses test card `4242 4242 4242 4242` for approval and `4000 0000 0000 0002` for decline. Use any future expiration date and any three-digit security code.

## Checks

- `make check` runs Django checks, migration checks, pytest, frontend lint, TypeScript, Vitest, and the Node production build. The concurrency tests for bookings, quotes and reviews skip themselves on SQLite. Run `DATABASE_URL=postgres://ecom:ecom@127.0.0.1:5432/ecom make check-backend` after `make db-up` to include them.
- `make schema` validates and regenerates the OpenAPI document and TypeScript API types.
- `make marketplace-demo` applies migrations and loads the marketplace demo data. It is safe to repeat.
- `cd frontend/web && npx playwright install chromium webkit` installs Chromium and WebKit. Run `make e2e` from the root to test against isolated local services. Django runs on port 8001 with a throwaway database. The storefront runs on port 3001, and the same build runs on 3002 with the services homepage enabled. Set `ECOM_E2E_POSTGRES_URL` to run the browser tests against a temporary PostgreSQL database instead of SQLite.

See the [migration task board](docs/plan-archive/STATUS.md) for the storefront rewrite. The [marketplace plan](docs/service-marketplace-plan.md#acceptance-record) records how each marketplace acceptance gate is verified.

## Architecture

```mermaid
flowchart LR
    Browser --> Web["TanStack Start"]
    Web --> |"Server functions and OpenAPI client"| Django["Django REST Framework"]
    Django --> DB["SQLite or PostgreSQL"]
    Worker["run_service_jobs worker"] --> DB
    Browser --> |"Product images"| Media["Django media in development"]
```

- [Architecture](docs/architecture/01-architecture.md)
- [API contract](docs/architecture/02-api-contract.md) (`backend/schema.yml` is the generated source of truth)
- [Marketplace runbook](docs/marketplace-runbook.md) and [marketplace plan with acceptance record](docs/service-marketplace-plan.md)
- [Design system](docs/architecture/06-design-system.md), including the
  [Localstead marketplace UI](docs/architecture/06-design-system.md#7-localstead-marketplace)
- [AGENTS.md](AGENTS.md): conventions and gotchas for anyone, human or agent,
  changing the code
- [Catalog routes and query integration](frontend/web/src/lib/catalog.ts)
- [Browser-local wishlist, compare and recent collections](frontend/web/src/lib/saved.ts)

## PostgreSQL development

Run `make db-setup` to start PostgreSQL 17, apply migrations, and seed demo
products. Run `DATABASE_URL=postgres://ecom:ecom@127.0.0.1:5432/ecom make dev`
to use that database. `make db-down` stops the container and retains its volume.
`make db-shell` opens psql.

SQLite is the default when `DATABASE_URL` is unset. PostgreSQL adds ranked
full-text search and typo matching. Setup seeds a separate database from the
catalog fixture. Existing SQLite accounts, reviews, and orders stay in SQLite.

## Local staff dashboard

Create a local staff account using `cd backend && uv run python manage.py
createsuperuser`. For PostgreSQL, use the same `DATABASE_URL` you passed
to `make dev`. Sign in through the storefront and open `/admin` to view sales,
edit product inventory and prices, and mark paid orders shipped.

## Optional local Stripe test mode

The default checkout remains the built-in mock. For Stripe Elements, set
`PAYMENTS_PROVIDER=stripe` and provide a Stripe test secret key, test publishable
key, and webhook signing secret in `backend/.env`. Forward these events with
the Stripe CLI:

```sh
stripe listen --events payment_intent.succeeded,payment_intent.canceled --forward-to http://127.0.0.1:8000/api/payments/stripe/webhook/
```

Use the webhook signing secret printed by that command. Restart Django after
changing the environment. Stripe checkout reserves stock while payment is
pending. To reconcile or release abandoned test reservations older than
30 minutes, run `cd backend && uv run python manage.py expire_stripe_orders`
against the same local database.

[Stripe Payment Intents documentation](https://docs.stripe.com/payments/payment-intents)

For a large local test catalog, run `cd backend && uv run python manage.py seed
--bulk 1000` against your chosen development database.

The demo catalog uses transparent product renders from the [Apple Store](https://www.apple.com/store). Prices and inventory are sample data. Rerunning the seed archives the previous demo listings and keeps historical orders and reviews attached to their original products.

For sample order and review history, run `cd backend && uv run python manage.py
seed_history` after catalog setup. Set a local password for the optional
`demo-buyer` account with `uv run python manage.py changepassword demo-buyer`.

## Localstead services marketplace

The [marketplace runbook](docs/marketplace-runbook.md) is the full operating
guide. It covers setup from an empty database, demo roles, the staff review
flow, the worker, payments, reports, the homepage switch, rollback,
troubleshooting and the product defaults. In short:

- **Customers** search by ZIP, category, price, date and drop-off or in-home
  service. They book exact times, or post a job and compare private quotes.
  They pay in the sandbox and review completed appointments. They can turn
  appointment emails off under **My appointments**.
- **Providers** apply at `/services/apply`. Once staff approve, they manage
  listings (draft, preview, publish, pause), ZIP coverage, weekly and
  date-specific hours, team members and per-person calendars, iCalendar
  import and export, and payouts. Roles are owner, manager and scheduler.
- **Staff** in the **Marketplace support** group can read the queues at
  `/services/staff`. The **Marketplace operations** group can also act on them:
  approve providers, moderate listings and reviews, resolve booking issues,
  refund and pay out. Every action is audited. Django admin has read-only
  audit views.
- **Accounts:** `/services/forgot-password` sends a single-use reset link. Local
  email prints to the console.

Start the background worker with the same database configuration as the API.
It expires overdue requests, delivers and retries appointment emails, and
records a heartbeat:

```sh
uv run --project backend python backend/manage.py run_service_jobs --interval 30
```

Other commands, run with the same database configuration:

| Command | Purpose |
| --- | --- |
| `service_worker_status` | Worker heartbeat. Exits non-zero unless healthy. `GET /api/health/` also reports it. |
| `reconcile_service_payments` | Check every payment journal against its booking, refunds and payout |
| `service_pilot_report --days 30` | Aggregate search, conversion, response-time and cancellation metrics |
| `expire_service_bookings` | Expire overdue requests (the worker also does this) |
| `sync_service_calendars DIR` | Import `<provider-slug>.ics` busy times. Or pass `--calendar-directory DIR` to the worker. |

Set `SERVICES_HOME=true` for the frontend process to make `/services` the
homepage. The electronics store stays at `/?shop=true`. Remove the variable and
restart to roll back. Appointments and payments are unaffected.

The sandbox payment moves no money. For Stripe test mode, including refunds and
Connect payouts, set `SERVICE_STRIPE_TEST_KEY` and
`SERVICE_STRIPE_WEBHOOK_SECRET` (see `backend/.env.example`). Then forward events
to `/api/services/stripe-webhook/` with the Stripe CLI.
