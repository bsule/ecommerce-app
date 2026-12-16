# Ecom

Ecom is a TanStack Start storefront backed by Django REST Framework. Local development uses SQLite and seeded demo products.

## Run locally

Install Node.js 24 with npm and [uv](https://docs.astral.sh/uv/), then run:

```sh
make setup
make dev
```

The storefront runs on [localhost:3000](http://localhost:3000). Django serves [admin](http://127.0.0.1:8000/admin/) and [API docs](http://127.0.0.1:8000/api/docs/) on port 8000.

For the [local services pilot](http://localhost:3000/services), apply migrations and seed the fictional workshops using the same database configuration as the dev server.

```sh
uv run --project backend python backend/manage.py migrate
uv run --project backend python backend/manage.py seed_services
```

Try ZIP `94110` or `94103` to browse the demo listings. `make marketplace-demo` also creates one demo account per role (customer, owner, manager, scheduler, support and operations staff). The [marketplace runbook](docs/marketplace-runbook.md) covers setup, demo roles, staff review, the worker, payments, reports, the homepage switch and troubleshooting. The [marketplace plan](docs/service-marketplace-plan.md) records what was built and how each acceptance gate is verified.

The example environment files in `backend` and `frontend/web` document optional local settings. To create a Django admin account, run `cd backend && uv run python manage.py createsuperuser`.

Checkout uses test card `4242 4242 4242 4242` for approval and `4000 0000 0000 0002` for decline. Use any future expiration date and any three-digit security code.

## Checks

- `make check` runs Django checks, migration checks, pytest, frontend lint, TypeScript, Vitest, and the Node production build.
- `make schema` validates and regenerates the OpenAPI document and TypeScript API types.
- `cd frontend/web && npx playwright install chromium webkit` installs Chromium and WebKit. Run `make e2e` from the root to test against isolated local services on ports 3001 and 8001.

See the [migration task board](docs/plan-archive/STATUS.md) for implementation status.

## Architecture

```mermaid
flowchart LR
    Browser --> Web["TanStack Start"]
    Web --> |"Server functions and OpenAPI client"| Django["Django REST Framework"]
    Django --> SQLite
    Browser --> |"Product images"| Media["Django media in development"]
```

- [Architecture](docs/architecture/01-architecture.md)
- [API contract](docs/architecture/02-api-contract.md)
- [Design system](docs/architecture/06-design-system.md)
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

To test the provider calendar, create a local account, then run the seed command
again with `--provider-user YOUR_USERNAME` using the dev database configuration.
This links the account to Spoke House. Choose a time from a separate customer
account and confirm it in the [provider workspace](http://localhost:3000/services/workspace).
For local expiry processing, run `uv run --project backend python backend/manage.py expire_service_bookings`.

Run `uv run --project backend python backend/manage.py run_service_jobs --interval 30`
for background expiry and booking notifications. Local email is printed to the worker
console. Run `uv run --project backend python backend/manage.py service_pilot_report`
for aggregate metrics. Set `SERVICES_HOME=true` for the frontend process to try the
services homepage cutover. The retail homepage is still accessible at `/?shop=true`.

For a confirmed Localstead appointment, open **Sandbox payment** under **My
appointments** to simulate a successful or declined charge. A staff account
linked to the provider workspace can record a refund or a payout after service
completion. The sandbox stores a local journal and moves no money. Check the
journal with `uv run --project backend python backend/manage.py reconcile_service_payments`
using the dev database configuration.

To refresh external busy times in the local worker, add
`--calendar-directory /path/to/calendar-exports` to `run_service_jobs --interval 30`.
Name each file `<provider-slug>.ics`. Replace files to refresh the next 61 days.
Use a valid empty calendar to clear a feed. Missing or unreadable files preserve
the last successful import. Browser uploads and worker feeds are stored separately.

To try Stripe-hosted appointment checkout locally, set `SERVICE_STRIPE_TEST_KEY`
to a Stripe test secret key and `SERVICE_STRIPE_WEBHOOK_SECRET` to the signing
secret from Stripe CLI forwarding to
`http://127.0.0.1:8000/api/services/stripe-webhook/`. Set `SERVICE_WEB_ORIGIN`
if the storefront runs somewhere other than `http://localhost:3000`.
Test checkout appears under the confirmed customer's appointment. Live keys
are rejected. Stripe-settled appointments appear in the same local journal,
while the simulator remains available when no processor is configured.

For test transfers, use a Stripe test platform with Connect enabled. The
provider owner opens **Stripe test account** in the workspace and completes
hosted onboarding. Once the account can receive transfers, a staff account
with access to the provider workspace can transfer a completed appointment's
remaining balance. This sends funds to the connected **test Stripe balance**.
It does not initiate or verify a bank payout. Forward refund status events to
the same webhook to reconcile pending refunds.
