# Foody Clear — NestJS Backend

Foody Clear is an open-source food management application that brings product catalogs, inventory, shopping, meal preparation, planning, and nutrition tracking together in one place.

This repository contains **the NestJS backend API** for Foody Clear. It owns the business rules, persistence, calculations, and HTTP endpoints consumed by the Angular frontend.

> The project is currently in **alpha** (`1.0.0-alpha.1`): it is under active development, and breaking changes may still occur.

## Documentation

The frontend repository contains the navigable [English documentation](https://github.com/ATOKODO/foody-clear-front/tree/main/docs), including installation, user guides, HTTP API reference, configuration, Docker/HTTPS deployment, backups and troubleshooting.

From a sibling `foody-clear-front` checkout, run `npm run docs:install` and `npm run docs:dev`, then open **http://localhost:5173**. The documentation site runs independently of the backend and database.

## Features

- **Food catalog**: products, barcodes, prices, units, portions, categories, generic products, tags, and nutrition values.
- **Open Food Facts lookup**: read-only barcode lookup, normalized product information and nutrition, bounded cache, request deduplication, timeouts and upstream rate-limit handling.
- **Inventory management**: multiple inventories, normalized quantities, stock reconciliation, and purchase-event tracking.
- **Shopping lists**: reusable templates, item check-off, list generation, and conversion of purchased items into inventory.
- **Meal prep**: reusable dishes and meals, stock availability calculations, and recipe shopping-list generation.
- **Planning**: time slots, day sets, templates, food cycles, and dated cycle assignments.
- **Daily tracking**: consumed products, bulk entries, external meals, manual templates, and conversion of planned items into actual entries.
- **Nutrition calculations**: accumulated nutrition values, daily targets, quantity normalization, and time-slot resolution.
- **Nutrition ownership**: nutrition values are managed through products, cycles, day sets and slots. There is no standalone `/nutrition-value` CRUD endpoint; shared nutrition models and stored data remain in use.
- **Statistics and reporting**: expense timelines, nutrition-goal tracking, purchase exclusions, price corrections, and product price history.
- **Database lifecycle**: PostgreSQL persistence, TypeORM migrations, and optional schema initialization for an empty local database.

## Roadmap and Deployment Scope

The next product capabilities planned across Foody Clear include:

- **Multiple profiles**, with isolated food data, goals, planning, and history for each profile.
- **Offline data synchronization**, beyond the frontend's existing PWA application shell, with this backend remaining the source of persisted data.

For now, Foody Clear is intended to remain a **locally hosted application**. Cloud services, remote accounts, and authentication are not part of the current scope. The separate frontend/backend architecture is maintained to preserve clear responsibilities, business boundaries, and data flows, even though both applications are designed to run locally.

## An Entirely Vibe-Coded Project

Foody Clear is a full-scale experiment designed to test the capabilities of coding models on a real-world backend: API design, data modeling, migrations, business rules, architecture, automated testing, regression fixing, and continuous refactoring.

The backend predates the current Angular frontend. Its earliest versions were created by **directly copying and pasting code generated with ChatGPT-4o**. However, the large majority of the current project was built from early February 2026 onward, following the arrival of **GPT-5.3-Codex**, and continued with **GPT-5.4, GPT-5.5, and GPT-5.6**.

As with the frontend, this work was carried out using only **OpenAI's Plus plan**. The project was produced almost entirely with OpenAI models, under human direction. This history is documented transparently because evaluating how these models can build, maintain, test, and restructure a growing backend over time is one of the project's core goals.

Development and refactoring are guided in particular by:

- **NestJS and TypeScript conventions**, to keep modules, dependency injection, DTOs, and services consistent;
- **ESLint and Prettier**, for static analysis and formatting;
- **Jest and coverage reports**, to validate behavior and protect refactorings;
- **SonarQube Community**, to guide fixes, reduce technical debt, and support architectural improvements.

These tools serve as guardrails, but they do not replace a critical review of generated code.

## Tech Stack

- NestJS 11 and TypeScript
- PostgreSQL 17
- TypeORM with versioned migrations
- Class Validator and Class Transformer
- RxJS and Luxon
- Jest and Supertest
- ESLint and Prettier
- SonarQube Community
- Docker Compose for the local database

## Architecture

The application is organized as a modular NestJS monolith. Business capabilities are grouped into catalog, inventory, planning, reporting, shopping-list, and meal-prep areas.

The codebase is progressively moving toward clearer bounded contexts. The planning context already separates domain models, application use cases and ports, and TypeORM infrastructure adapters.

```text
src/
├── contexts/      # Bounded contexts, domain logic, use cases, ports, and adapters
├── database/      # TypeORM configuration and migrations
├── product/       # Product catalog, quantities, prices, and nutrition
├── inventory/     # Inventories, stock, and purchase events
├── shopping-list/ # Shopping lists and reusable templates
├── meal-prep/     # Prepared dishes and meals
├── input-day/     # Daily consumption and external entries
├── cycle/         # Food cycles and their composition
├── template/      # Reusable planning templates
└── statistics/    # Expenses, nutrition reporting, and price history
```

## Prerequisites

- Node.js
- npm
- Docker and Docker Compose, or a compatible local PostgreSQL instance

## Environment Configuration

Create a `.env` file at the project root:

```dotenv
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=foody_clear
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres

PORT=3000
SYNC=false
AUTO_SYNC_ON_EMPTY_DB=true
RUN_MIGRATIONS=true
```

When the public PostgreSQL schema is empty, `AUTO_SYNC_ON_EMPTY_DB=true` allows the application to initialize it from the TypeORM entities. On an existing schema, `RUN_MIGRATIONS=true` applies pending migrations during startup.

## Installation and Development

Install the dependencies:

```bash
npm ci
```

Start the local PostgreSQL database:

```bash
docker compose up -d db
```

Launch the API in watch mode:

```bash
npm run start:dev
```

The API listens on [http://localhost:3000](http://localhost:3000) by default.

## MCP for local agents

The backend build includes a Model Context Protocol server that uses the running Foody Clear API. After `npm ci` and `npm run build`, configure your MCP client to launch `node` with the absolute path to `dist/mcp/main.js` as its argument. Use the client's standard I/O transport. For a terminal launch, run `npm run --silent start:mcp`.

- `FOODY_CLEAR_API_URL` defaults to `http://localhost:3000`. Use the frontend origin followed by `/api` when connecting through the production proxy.
- `FOODY_CLEAR_MCP_READ_ONLY=true` makes only read tools available. By default tools can also change the data in the running instance.

See the [agent setup guide](https://github.com/ATOKODO/foody-clear-front/blob/main/docs/reference/mcp.md) for a client configuration example and workflows.

## Available Commands

```bash
npm run start:dev          # Start the API in watch mode
npm run build              # Create a production build in dist/
npm run start:prod         # Run the compiled production build
npm run --silent start:mcp # Launch the local MCP server over standard I/O
npm run lint               # Run ESLint and automatically apply fixes
npm run format             # Format source and test files with Prettier
npm test                   # Run unit tests
npm run test:watch         # Run unit tests in watch mode
npm run test:cov           # Run unit tests with coverage
npm run test:e2e           # Run end-to-end tests
npm run sonar              # Generate coverage and run SonarScanner
npm run migration:run      # Apply pending TypeORM migrations
npm run migration:revert   # Revert the latest TypeORM migration
```

## Open Food Facts product lookup

`GET /open-food-facts/products/:barcode` reads a product using the [Open Food Facts tutorial's API v2](https://openfoodfacts.github.io/openfoodfacts-server/api/tutorial-off-api/) (`GET /api/v2/product/{barcode}.json?fields=…&lc=fr`). The production host is `world.openfoodfacts.org`. No account is required for reads and no write operation is exposed. This endpoint does not save or alter the local catalog.

The barcode must contain 8, 12, 13 or 14 digits, including leading zeros. The response contains `barcode`, `name`, `brands`, `quantity`, `quantityPerUnit`, `quantityUnit`, `ingredients`, `allergens`, `nutriScore`, `imageUrl`, `sourceUrl`, and `nutritionValues`. Missing fields remain null or empty. Package quantities use OFF's normalized g/ml fields; nutrition uses standardized `_100g` fields, not the contributor's units or per-serving values. Liquids measured in ml use `PER_100ML`.

Reads use an identifying User-Agent, an eight-second timeout, a ten-minute in-memory cache capped at 200 products (including not-found responses), and concurrent-request deduplication. At most 15 uncached upstream reads per minute are sent by each backend instance. Errors return 400 (invalid code), 404 (missing product), 429 (rate limit), 502 (invalid upstream response), 503 (unavailable upstream), or 504 (timeout). Failures other than missing products are not cached. Multiple backend instances behind one external IP must share an upstream limiter if deployed that way.

Optional environment configuration:

```dotenv
# Set a real contact for your installation; the fallback identifies the project's GitHub repository.
OPEN_FOOD_FACTS_USER_AGENT="FoodyClear/1.0.0-alpha.1 (your-contact@example.com)"
# Use staging for development/smoke tests; defaults to production.
OPEN_FOOD_FACTS_ENV=staging
```

The staging host `world.openfoodfacts.net` uses the documented `off:off` basic authentication automatically. Unit and HTTP tests mock external requests. API v2 remains supported for compatibility; the [current API introduction](https://openfoodfacts.github.io/openfoodfacts-server/api/) recommends v3 for future integrations. The adapter is isolated in `src/open-food-facts` for migration.

Data attribution is displayed in the frontend and copied into imported product notes. Open Food Facts database data is available under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/); product images use [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/). See the [mobile deployment guide](../foody-clear-front/deploy/mobile/README.md) for the HTTPS setup required by installation and camera access.

## Forks and Contributions

The source code is public and may be **forked**, studied, and adapted in accordance with the AGPL-3.0 license. You are free to use a fork to experiment, explore other approaches, or continue your own version of the project.

However, **external contributions are not currently open**. Pull requests are therefore not being requested and may not be reviewed. This position may change once the project and its collaboration framework are sufficiently stable.

## License

This project is distributed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See the [LICENSE](LICENSE) file for the full terms.
