.PHONY: setup dev dev-backend dev-web seed schema check check-backend check-web e2e

setup:
	cd backend && uv sync --locked && uv run python manage.py migrate && uv run python manage.py seed
	cd frontend/web && npm ci

dev:
	$(MAKE) -j2 dev-backend dev-web

dev-backend:
	cd backend && uv run python manage.py runserver 8000

dev-web:
	cd frontend/web && npm run dev

seed:
	cd backend && uv run python manage.py seed --reset

schema:
	cd backend && uv run python manage.py spectacular --file schema.yml --validate --fail-on-warn
	cd frontend/web && npm run gen:api

check: check-backend check-web

check-backend:
	cd backend && uv run ruff check && uv run ruff format --check
	cd backend && uv run python manage.py check && uv run python manage.py makemigrations --check --dry-run && uv run pytest -q

check-web:
	cd frontend/web && npm run lint && npm run typecheck && npm test && npm run build

e2e:
	cd frontend/web && npm run e2e
