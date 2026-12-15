# Ecom

Ecom is a TanStack Start storefront backed by Django REST Framework. Local development uses SQLite and seeded demo products.

## Run locally

Install Node.js 24 with npm and [uv](https://docs.astral.sh/uv/), then run:

```sh
make setup
make dev
```

The storefront runs on [localhost:3000](http://localhost:3000). Django serves [admin](http://127.0.0.1:8000/admin/) and [API docs](http://127.0.0.1:8000/api/docs/) on port 8000.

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
