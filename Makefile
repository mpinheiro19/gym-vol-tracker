UV := uv run --project backend
API_HOST ?= 0.0.0.0
API_PORT ?= 8000

.PHONY: install db-up db-down migrate seed create-user set-password api mobile gen-client check-client lint test test-backend test-js format

install: ## Install backend and JS dependencies
	uv sync --project backend
	pnpm install

db-up: ## Start Postgres (docker compose) and wait until healthy
	docker compose up -d --wait db

db-down: ## Stop Postgres
	docker compose stop db

migrate: ## Apply database migrations
	cd backend && uv run alembic upgrade head

seed: ## Create or update the exercise catalog from backend/src/gymvol/catalog/exercises.toml
	$(UV) gymvol-catalog seed

create-user: ## Create the single user (asks for the fields and the password)
	$(UV) gymvol-user create

set-password: ## Reset the user's password and sign out all sessions: make set-password EMAIL=...
	@test -n "$(EMAIL)" || (echo "usage: make set-password EMAIL=you@example.com" && exit 2)
	$(UV) gymvol-user set-password --email "$(EMAIL)"

api: ## Run the API with hot reload
	$(UV) uvicorn gymvol.main:app --reload --host $(API_HOST) --port $(API_PORT)

mobile: ## Start the Expo dev server
	pnpm --filter mobile start

gen-client: ## Export OpenAPI from the backend and regenerate the TS client
	$(UV) gymvol-export-openapi packages/api-client/openapi.json
	pnpm gen-client

check-client: gen-client ## Fail if the generated client is out of date
	git diff --exit-code -- packages/api-client

lint: ## Lint and format-check everything, plus typecheck
	$(UV) ruff check backend
	$(UV) ruff format --check backend
	pnpm lint
	pnpm format:check
	pnpm typecheck

test: test-backend test-js ## Run all tests (backend needs `make db-up`)

test-backend: ## Run backend tests (needs `make db-up`)
	$(UV) pytest backend

test-js: ## Run JS tests (Jest; pure logic only)
	pnpm test

format: ## Auto-format backend and JS
	$(UV) ruff format backend
	$(UV) ruff check --fix backend
	pnpm format
