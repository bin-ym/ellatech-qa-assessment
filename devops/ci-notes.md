# CI/CD Pipeline Notes

## Current CI Pipeline (.github/workflows/ci.yml)

Triggers on every push and pull request to any branch. Runs four steps in order:
1. Install dependencies (`npm ci`)
2. Lint (`npm run lint`)
3. Build (`npm run build`)
4. Unit tests (`npm test -- --ci --coverage`)

Any step failing fails the whole job, satisfying the requirement that the pipeline
fail on any error.

## Why no database service in CI

The unit test suite (see `transactions.service.spec.ts`) uses mocked TypeORM
repositories via `@nestjs/testing`, not a real Postgres connection. This keeps CI
fast and avoids flakiness from container startup timing. If e2e tests
(`npm run test:e2e`) were added to this pipeline in the future, a
`postgres` service container would be needed at that point, using
`services:` with health checks, matching the credentials in `.env.example`.

## Extending toward Continuous Deployment

To extend this into CD, I would:

1. **Add a build-and-push Docker image step**, triggered only on merges to `main`
   (using `if: github.ref == 'refs/heads/main'`), that builds the image from the
   existing `Dockerfile` and pushes it to a registry (e.g. GitHub Container Registry
   or Docker Hub), tagged with the commit SHA and `latest`.

2. **Add a deploy job** that depends on the build job succeeding
   (`needs: build-and-test`), which triggers a deployment to the target
   environment — e.g. via `aws ecs update-service`, a Kubernetes rollout, or a
   platform-specific deploy action (Render, Railway, Fly.io, etc. depending on
   chosen host).

3. **Gate staging vs production deploys** using GitHub Environments with required
   reviewers for production, so merges to `main` auto-deploy to staging, but
   production requires manual approval — a common, low-risk pattern for small teams.

4. **Run database migrations as a deploy step** (`npm run migration:run`) against
   the target environment's database before the new app version starts serving
   traffic, with a rollback plan documented in `deployment-runbook.md` if a
   migration fails partway through.

5. **Secrets management**: DB credentials, registry tokens, etc. would live in
   GitHub Actions encrypted secrets (`Settings > Secrets and variables > Actions`),
   never committed to the repo — referenced in the workflow as
   `${{ secrets.DB_PASSWORD }}` etc.