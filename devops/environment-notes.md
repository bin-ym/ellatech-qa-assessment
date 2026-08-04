# Environment Configuration Notes

## Source of truth

`.env.example` in the repo root lists all required variables:

PORT=4000
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_DATABASE=ella

These are consumed in three places:
- `src/app.module.ts` (NestJS `ConfigModule`, used by the running app)
- `data-source.ts` (TypeORM CLI, used for migrations)
- `docker-compose.dev.yml` / `docker-compose.yml` (interpolated into the Postgres
  container's own env vars)

## Variables

| Variable | Description | Example |
|---|---|---|
| `PORT` | Port the NestJS app listens on | `4000` |
| `DB_HOST` | Postgres host the app/CLI connects to | `localhost` (local dev) or `db` (inside Docker Compose) |
| `DB_PORT` | Postgres port | `5432` |
| `DB_USERNAME` | Postgres user | `postgres` |
| `DB_PASSWORD` | Postgres password | `postgres` |
| `DB_DATABASE` | Postgres database name | `ella` |

## Critical gotcha: `DB_HOST` differs depending on how you run the app

- **Running the app locally** (`npm run start:dev`) **against a Dockerized DB only**
  (`docker compose -f docker-compose.dev.yml up -d`): use `DB_HOST=localhost`,
  since the app process is on the host machine and Postgres is exposed on
  `localhost:5432` via the container's port mapping.
- **Running the full stack in Docker** (`docker compose up -d --build`, app +
  DB both containerized): `DB_HOST` must be the Docker Compose **service name**
  (`db`), not `localhost` — containers reach each other by service name over the
  Compose network, not via the host's loopback address. This is not called out
  explicitly anywhere except a comment in `.env.example`; easy to miss.

## Environment-by-environment notes

### Development (local)
- Use `.env` copied from `.env.example`, defaults are fine.
- DB runs via `docker compose -f docker-compose.dev.yml up -d` (Postgres only,
  app runs natively via `npm run start:dev` with hot reload).
- Migrations must be generated once (`npm run migration:generate`) since no
  migration files ship with the repo, then run (`npm run migration:run`).

### Testing (CI)
- Unit tests (`npm test`) require **no environment variables and no database at
  all** — `TransactionsService`/`UsersService` tests use mocked TypeORM
  repositories via `@nestjs/testing`. This is why `.github/workflows/ci.yml`
  does not spin up a Postgres service container.
- If e2e tests (`npm run test:e2e`) are added to CI in the future, a real
  Postgres service container **would** be required, along with a dedicated
  `.env.test` (or CI-injected secrets) pointing at that ephemeral DB — never the
  dev database.

### Staging / Production (not provisioned in this repo, described for planning)
- Same variable names, but values sourced from the hosting platform's secret
  manager (e.g. GitHub Actions secrets, AWS Secrets Manager, or the PaaS's env
  var UI) rather than a committed `.env` file.
- `DB_HOST`/`DB_PASSWORD` would point to a managed Postgres instance (e.g. RDS),
  not a local container.
- `PORT` may be overridden by the platform (many PaaS providers inject their own
  `PORT` and expect the app to bind to it — worth confirming `main.ts` reads
  `process.env.PORT` correctly, which it does via `ConfigModule`).

## Real issues hit during local setup (see also devops/deployment-runbook.md)

1. **Windows CRLF line endings in `.env`**: Git Bash checked out `.env.example`
   with `\r\n` line endings, so `DB_PASSWORD` was silently `postgres\r`,
   causing `password authentication failed` even though the value looked
   correct in the terminal. Fixed with `sed -i 's/\r$//' .env`. Worth adding a
   `.gitattributes` entry (`* text=auto eol=lf`) to prevent this for future
   contributors on Windows.

2. **Local Postgres service port conflict**: A Windows-installed
   `postgresql-x64-17` service was already listening on port `5432`, silently
   intercepting the app's DB connections meant for the Docker container (both
   bound to `0.0.0.0:5432`, visible via `netstat -ano | grep 5432` showing two
   PIDs). No error indicated *why* auth failed — it looked identical to a
   credentials issue. Fixed by stopping the local Postgres Windows service.
   This is a common pitfall for anyone with Postgres already installed
   natively; worth flagging in onboarding docs for future engineers.

   3. **Auto-run migrations silently no-op in the Docker deployment path**: The
   containerized app (`docker-compose.yml`) relies on `migrationsRun: true` in
   `app.module.ts` to create tables on startup, but the configured glob path
   (`dist/migrations/*.js`) didn't match where migrations actually compile to
   (`dist/src/migrations/*.js`). The app started successfully and `/health`
   reported the DB as connected, but every table was missing, causing `500`
   errors on first real use. Not something visible from environment variables
   alone — it's a build-output path issue. See BUG-005 in `qa/BUGS.md` and
   the deployment runbook for the fix. This only affects the Docker deploy
   path; local dev (`npm run migration:run`) was never affected.