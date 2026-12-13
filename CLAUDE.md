# CLAUDE.md: HelloWorld

HelloWorld is a MERN EdTech platform (React SPA + Express/Mongoose API) deployed to a local kind cluster with ArgoCD (GitOps) and GitHub Actions.
**Terraform is being removed (Phase 1).** Don't add Terraform code. ArgoCD installs everything except itself, and `rebuild.ps1` bootstraps ArgoCD with Helm.
We are migrating the Express monolith to microservices. **`MICROSERVICES_PLAN.md` is the source of truth.** Read it before starting any task, and
keep its checklists updated as work lands.

## How to work
- Work one phase at a time, on the branch named in the plan. Finish the phase's exit criteria, then stop and summarize for the owner.
  Don't start the next phase until the owner says go.
- Before changing behaviour, make sure a test covers it (Phase 0 adds characterization tests for every route). Run the tests for every workspace you touched
  (`npm test -w <workspace>`, or `npm test --workspaces` from Phase 1 on) before each commit.
- Commit messages follow the existing style: `feat: …`, `fix: …`, `chore: …`, `ci: …`, `refactor: …`, `test: …`, `docs: …`.
- Keep every existing public `/api/v1/...` path and response shape unless the plan explicitly changes it (plan §6 and §8).
- Services never touch another service's database. Cross-service reads use `/internal/*` HTTP APIs (plan §5) or events (plan §4). Don't add sync call cycles.
- Event producers write to their outbox inside the same Mongo transaction as the state change. Consumers must be idempotent.
- Shared code goes in `packages/common` (infrastructure only) and `packages/contracts` (zod schemas). No business logic in shared packages.
- When adding a dependency, Helm chart or operator, look up the current stable version and pin it. Don't guess versions, and don't apply `latest` URLs.

## Hard rules
- Never read, print, copy or commit real secrets. `.env` files stay untracked; only `.env.example` files with placeholder values are committed.
  Secrets in the cluster are SealedSecrets.
- Never rewrite git history, force-push, or delete branches. History purges are owner-only (plan §11).
- Ask first before running anything that changes the owner's cluster: `rebuild.ps1`, `helm install/upgrade/uninstall`, `kubectl apply/delete`
  (never delete PVCs or namespaces without explicit approval), or data-migration scripts without `--dry-run`.
  Prefer `helm template`, `kubectl diff`, `kubectl apply --dry-run=server` and script dry runs, and show the output.
- Never use data from `mongo-backup/` or `mongo-backup-kind/` in tests or fixtures. It contains real personal data.
- Don't expose `/internal/*` routes through the Gateway, and never return user email addresses from public endpoints other than the user's own profile.

## Environment notes
- The owner develops on Windows (PowerShell). Keep `rebuild.ps1` working. Write migration and utility scripts in Node so they are cross-platform.
- Local cluster: kind `helloworld` (`kind-config.yaml`). App host is `helloworld.local`. ArgoCD tracks the `main` branch of the GitHub repo.
- Target runtime: Node 24 LTS (`node:24-alpine`), Express 4, Mongoose 8, RabbitMQ 4.x, MongoDB 8.x replica set, Traefik (Gateway API).

## Useful commands (update as the repo changes)
- Local stack: `docker compose up --build`
- Tests: `npm test --workspaces` (Phase 1+), `cd server && npm test` (Phase 0). Backend tests run against an in-memory
  MongoDB replica set and test doubles for nodemailer, Cloudinary, Razorpay and Gemini (`server/__mocks__`); they never reach real services.
- Backend lint (includes the module-boundary rules): `cd server && npm run lint`
- Frontend tests: `CI=true npm test -- --watchAll=false` (repo root)
- Phase 0 data migration: `node scripts/migrations/phase-0-enrollments.js --dry-run` with `MONGODB_URL` set
  (runbook: `docs/runbooks/phase-0-enrollments.md`)
- Cluster rebuild: `./rebuild.ps1`
- ArgoCD UI: `kubectl -n argocd port-forward svc/argocd-server 8080:443`
- Mongo: `kubectl port-forward -n helloworld svc/mongodb 27018:27017` (changes in Phase 1 with MCK)
