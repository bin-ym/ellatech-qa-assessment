# Ella API — QA/DevOps Assessment Submission

**Candidate:** Binyam Tagel
**Date:** August 2026

## Summary

This submission covers exploratory testing, test case design, unit testing,
API testing (Postman), performance testing (k6), CI pipeline setup, Docker
troubleshooting, environment documentation, a health check endpoint, and a
deployment runbook for the Ella API (NestJS + PostgreSQL).

Five real bugs were found through exploratory testing and code review — all
five were fixed, and each fix was verified either manually (via Swagger/curl)
or with an automated unit test.

## How to run this project

See the main `README.md` for full setup instructions. Quick start:

```bash
npm install
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
npm run migration:generate
npm run migration:run
npm run start:dev
```

Full stack via Docker:
```bash
docker compose up -d --build
```
App available at `http://localhost:4000`, Swagger at `http://localhost:4000/api`,
health check at `http://localhost:4000/health`.

## What was tested

- **Exploratory testing** across all three modules (Users, Products,
  Transactions) — happy paths, validation failures, edge cases (negative
  numbers, decimals, missing fields, wrong types, non-existent references,
  boundary values).
- **Formal test cases** written for the Transactions and Users modules
  (`qa/test-cases.md`), covering positive, negative, and edge scenarios with
  documented expected vs. actual results.
- **Unit tests** for the Transactions module (`src/transactions/transactions.service.spec.ts`,
  9 tests, all passing) — including a test written to prove BUG-002 before the
  fix, then confirmed passing after.
- **API testing** via a full Postman collection (`qa/postman-collection.json`,
  26 requests with built-in assertions) covering all endpoints across all
  three modules.
- **Performance testing** via k6 (`qa/k6-script.js`) load-testing `GET /products`.

## Bugs found (see full detail in `qa/BUGS.md`)

| ID | Title | Severity | Status |
|---|---|---|---|
| BUG-001 | Duplicate email returns fake success instead of 409 | High | Fixed |
| BUG-002 | Product stock increases instead of decreasing on purchase | Critical | Fixed |
| BUG-003 | Product price accepts negative values | Medium | Fixed |
| BUG-004 | User email accepts invalid format | Medium | Fixed |
| BUG-005 | Auto-run migrations never execute in Docker deployment (wrong glob path) | Critical | Fixed |
| OBS-001 | userId accepts numeric strings (type coercion) | Low / Info | N/A |

BUG-002 and BUG-005 are the most significant: BUG-002 inverted core e-commerce
business logic (stock grew instead of depleting), and BUG-005 meant every fresh
Docker deployment would silently boot with zero database schema — both are the
kind of defect that would pass a superficial smoke test ("the app started!")
while being completely broken underneath.

## Performance testing summary

**Endpoint tested:** `GET /products`
**Why this endpoint:** read-only, no side effects, realistic high-traffic route
for an e-commerce API.
**Load profile:** ramping from 0→10 VUs (steady baseline), spiking to 50 VUs,
then ramping down, over ~2m10s total.

**Results:**
- 3,087 requests, **0 failures**, 100% check pass rate
- Latency: avg 7.98ms, median 4.88ms, **p95 23.2ms**, max 118.28ms
- Both thresholds passed (p95 < 300ms, error rate < 1%)

**Assumptions & limitations:** run against a local Docker instance with a
small dataset and no network latency — this is a useful smoke-level
performance baseline, not a production capacity estimate. A real assessment
would need a realistic dataset size, concurrent write load (not just reads),
and testing against a deployed (non-localhost) environment.

## DevOps work

- **CI pipeline** (`.github/workflows/ci.yml`): runs lint, build, and unit
  tests on every push/PR to any branch; fails on any step failure. See
  `devops/ci-notes.md` for the plan to extend this toward CD.
- **Docker troubleshooting**: full stack (`docker compose up -d --build`)
  verified working end-to-end after fixing BUG-005. See
  `devops/deployment-runbook.md` Section 6 for all issues hit and their fixes.
- **Environment configuration**: documented in `devops/environment-notes.md`,
  including the important `DB_HOST` distinction between local and
  containerized runs, and real setup issues encountered (Windows CRLF
  corruption, local Postgres port conflicts).
- **Health check**: added `GET /health`, verifying both app liveness and live
  DB connectivity (not just a static "ok").
- **Deployment runbook**: `devops/deployment-runbook.md` — build, deploy,
  rollback, and 6 documented common-failure scenarios with fixes.

## Assumptions, limitations, and what I'd improve with more time

- Test-cases.md covers Users and Transactions in depth; Products has strong
  exploratory coverage (see BUGS.md) but no formal test-cases table — would
  add with more time.
- `qa/test-cases.md` has two items (TC-08, TC-09 for Users) that were
  originally deferred and later executed — flagged in file history for
  transparency.
- No e2e tests (`npm run test:e2e`) were added; only unit tests. CI does not
  yet run a Postgres service container, since it isn't needed for the current
  unit test suite — would be required if e2e tests are added later.
- No authentication/authorization exists on any endpoint in this API as
  provided — out of scope to add, but worth flagging as a production gap.
- `npm audit` reports 49 vulnerabilities in dependencies (3 low, 22 moderate,
  22 high, 2 critical) — not addressed in this submission since fixing them
  risked breaking changes outside the assessment's scope, but would be a
  priority before any real deployment.