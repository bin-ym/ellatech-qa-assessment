# Deployment Runbook — Ella API

**Owner:** QA/DevOps Assessment
**Last updated:** 2026-08-04
**Service:** Ella API (NestJS + PostgreSQL, containerized)

---

## 1. Overview

This service is a NestJS API backed by PostgreSQL 16, run via Docker Compose in
both dev and full-stack deployment modes. This runbook covers building, deploying,
rolling back, and diagnosing common failures.

---

## 2. Build

### Local build (no Docker)
```bash
npm ci
npm run build
```
Output goes to `dist/`. Run with `npm run start:prod` (executes `dist/main.js`).

### Docker image build
```bash
docker compose up -d --build
```
Builds the app image from `Dockerfile` and starts both the app and Postgres
containers defined in `docker-compose.yml`.

To build the image standalone (e.g. for pushing to a registry):
```bash
docker build -t ella-api:<tag> .
```

---

## 3. Deploy

### Standard deploy sequence
1. Pull latest code / merge to `main`.
2. Ensure `.env` (or platform secrets) are set correctly for the target
   environment — see `devops/environment-notes.md`, especially the `DB_HOST`
   distinction between local and containerized runs.
3. Build and start the stack:
```bash
   docker compose up -d --build
```
4. Run pending migrations against the target database:
```bash
   npm run migration:run
```
   (Run this from a context with the correct `DB_HOST`/credentials for the
   target environment — inside the app container or with env vars pointed at
   the target DB.)
5. Verify health (see Section 5).

### CI/CD note
Currently, CI (`.github/workflows/ci.yml`) runs lint/build/test on every push
and PR but does **not** auto-deploy. See `devops/ci-notes.md` for the planned
extension toward CD (build+push image, deploy job gated on CI success, staging
auto-deploy / production manual approval).

---

## 4. Rollback

Since there is no CD pipeline wired up yet, rollback today is manual:

1. **Application rollback**: redeploy the previous known-good image tag /
   commit:
```bash
   git checkout <previous-good-commit>
   docker compose up -d --build
```
2. **Database rollback**: if a migration was part of the bad deploy and needs
   reverting:
```bash
   npm run migration:revert
```
   This reverts the most recently applied migration only — run once per
   migration to undo, in reverse order, if multiple were applied.
3. **Verify** the previous version is serving traffic correctly (Section 5)
   before considering the rollback complete.

**Caution:** `migration:revert` only works cleanly if the migration's `down()`
method is correctly implemented. Always test revert paths in a non-production
environment first.

---

## 5. Health Verification

After any deploy or rollback:

```bash
curl http://localhost:4000/
```
(root route — should return a basic response, confirming the app is up)

Check Swagger loads (confirms routes are registered):http://localhost:4000/api
Check DB connectivity indirectly via a real endpoint:
```bash
curl http://localhost:4000/users
```
A `200` with a JSON array (even empty) confirms the app can reach Postgres.

Check container health directly:
```bash
docker ps
```
Postgres container should show `(healthy)` — it has a `pg_isready` healthcheck
configured in `docker-compose.dev.yml`.

---

## 6. Common Failures & Fixes

### 6.1 `password authentication failed for user "postgres"`
**Cause A — stale Docker volume:** if the DB container was previously
initialized with different credentials, Postgres skips re-initialization on
restart and keeps the old password, ignoring the current `.env`.
**Fix:**
```bash
docker compose -f docker-compose.dev.yml down -v
docker compose -f docker-compose.dev.yml up -d
```
The `-v` flag removes the volume, forcing a clean re-init.

**Cause B — Windows CRLF corruption in `.env`:** Git Bash can check out `.env`
with `\r\n` line endings, silently appending a carriage return to values (e.g.
`postgres\r`), which fails auth even though the value looks correct.
**Fix:**
```bash
sed -i 's/\r$//' .env
```

**Cause C — port conflict with a locally installed Postgres:** if Postgres is
also installed natively on the host (common on Windows/macOS dev machines), it
may already be bound to port 5432, silently intercepting connections meant for
the Docker container. Both processes show up on `netstat -ano | grep 5432`.
**Fix:** stop the local Postgres service, or remap the Docker container to a
different host port and update `DB_PORT` accordingly.

**Diagnosis tip:** test the container directly to isolate whether it's a
credentials issue or a routing issue:
```bash
docker exec -it shop-db psql -U postgres -d ella -c "SELECT 1;"
```
If this succeeds but the app still can't connect, it's a routing/port issue,
not a credentials issue.

### 6.2 `No migrations are pending` on a fresh database
**Cause:** the repository does not ship pre-generated migration files in
`src/migrations/` — they must be generated once against the current entities
before they can be run.
**Fix:**
```bash
npm run migration:generate
npm run migration:run
```

### 6.3 Build fails with TypeScript errors after `npm install`
**Cause:** npm's newer default behavior blocks postinstall scripts for some
packages (e.g. `@swc/core`) unless explicitly approved, which can cause build
tooling to misbehave.
**Fix:**
```bash
npm install-scripts ls
npm install-scripts approve @swc/core
```

### 6.4 Container fails to start / stock/db data looks wrong after a transaction
**Not an infrastructure issue** — see `qa/BUGS.md` BUG-002 (now fixed): product
stock previously incremented instead of decrementing on transaction creation.
If this regresses, check `TransactionsService.create()` for `product.quantity -=
dto.quantity`.

### 6.5 `docker compose up` warns `the attribute 'version' is obsolete`
**Cause:** `docker-compose.dev.yml` / `docker-compose.yml` include a legacy
top-level `version:` key not needed by Compose v2.
**Fix:** cosmetic only, safe to ignore or remove the `version:` line.

### 6.6 `relation "X" does not exist` despite a healthy DB connection (Docker deploy only)
**Cause:** `app.module.ts`'s auto-run migration glob path
(`dist/migrations/*.js`) doesn't match the actual compiled output location
(`dist/src/migrations/*.js`), so `migrationsRun: true` silently runs zero
migrations on container startup. `/health` reports the DB as connected
because the connection itself succeeds — only the schema is missing.
**Fix:** correct the glob in `app.module.ts` to `dist/src/migrations/*.js`,
then rebuild: `docker compose down -v && docker compose up -d --build`.
**Diagnosis tip:** check what's actually inside the container's `dist/`
folder rather than assuming the glob is correct:
```bash
docker exec -it shop-api sh -c "ls dist/migrations 2>&1; ls dist/src/migrations 2>&1"
```