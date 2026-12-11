# HelloWorld → Microservices: Implementation Plan

This is the working plan for splitting the HelloWorld monolith (`server/`) into microservices.
It is written to be executed phase by phase by Claude Code. Read `CLAUDE.md` for the working rules.

Status legend for checklists: `[ ]` not started, `[~]` in progress, `[x]` done. Update this file as work lands.

---

## 1. Current state (as of the start of this plan)

- **Frontend:** React 18 (CRA / `react-scripts` 5) at the repo root, built into nginx (`Dockerfile`, `nginx.conf`).
  API base URL is baked at build time via `REACT_APP_BASE_URL`. All endpoints are listed in `src/services/apis.js`.
- **Backend:** one Express app, `server/index.js`, with 7 route groups:
  `/api/v1/auth`, `/profile`, `/course`, `/payment`, `/reach`, `/ai`, `/certificate`.
  It has 10 Mongoose models in one database (`test`): User, Profile, OTP, Course, Section, SubSection, Category,
  RatingAndReview, CourseProgress, Certificate. It uses third-party services for media (Cloudinary), payments (Razorpay), email (nodemailer SMTP) and AI (Gemini, `@google/genai`).
- **Platform:**
  - **Cluster:** kind (1 control plane + 2 workers, `kind-config.yaml`), ingress-nginx, a single-node `mongo:6` StatefulSet.
  - **Deployment:** ArgoCD auto-syncs `k8s/` (`argocd/application.yaml`).
  - **Terraform (`terraform/`):** installs ingress-nginx, metrics-server, ArgoCD, loki-stack and kube-prometheus-stack. **Terraform is removed entirely in Phase 1** (D11).
  - **CI (`.github/workflows/ci.yml`):** test → build → Trivy scan → push to GHCR → `sed`-bump image tags → commit `[skip ci]`.
  - **Bootstrap:** `rebuild.ps1` rebuilds the cluster and creates `backend-secrets` from `server/.env`.
- **Node:** `.nvmrc` says v16.18.0 and the Dockerfiles use `node:18-alpine`. Both are end of life.

### Coupling hot spots (why this is hard)
- `Course` is the hub. Enrollment is stored twice: in `Course.studentsEnroled[]` and in `User.courses[]` / `User.courseProgress[]`.
  Reviews hang off `Course.ratingAndReviews[]`, and categories hold `Category.courses[]`.
- `controllers/payments.js#enrollStudents` writes Course, CourseProgress and User and sends email, all in one request with no transaction.
- `profile.js#deleteAccount` and `Course.js#deleteCourse` mutate several domains.
- `getCourseDetails` and `getEnrolledCourses` populate across 4–5 collections.
- `models/OTP.js` sends email from a Mongoose pre-save hook.

### Known bugs and security gaps (fixed in Phase 0 unless noted)
1. `DELETE /course/deleteCourse` has **no auth middleware**, so anyone can delete any course.
2. `getFullCourseDetails` has its enrollment check commented out, so any logged-in user gets every video URL.
3. Section, subsection and `editCourse` routes check the instructor role but not **ownership** of the course.
4. The JWT is signed with `role: user.role`, but the schema field is `accountType`. The role is therefore always undefined, and the role middleware
   (`isStudent`/`isInstructor`/`isAdmin`) does a DB lookup on every request.
5. `GET /course/getReviews` is public and returns reviewer **email addresses**.
6. `verifyPayment`: when `enrollStudents` errors it can send a response and then `verifyPayment` sends another ("headers already sent").
   There is no Razorpay webhook, so a closed tab after payment means the student is charged but not enrolled. Enrollment is not idempotent.
7. `sendPaymentSuccessEmail` never sends a response on success.
8. CORS is `origin: "*"` with `credentials: true`.
9. Trivy runs with `exit-code: "0"`, so scans never fail the build.
10. Committed to git: `terraform/terraform.tfstate*`, `terraform/.terraform/**` (provider .exe binaries), `mongo-backup/**`,
    `mongo-backup-kind/**` (contain real user data). The Grafana admin password defaults to `admin123` in `variables.tf`.
    The mongo backups are untracked in Phase 0. The `terraform/` folder is deleted with Terraform in Phase 1. Purging history is owner-only (§11).

Found while writing the Phase 0 characterization tests (all fixed in Phase 0):

11. `getAllCourses` / `getCourseDetails` (public) populated the whole instructor user: email, bcrypt hash and the password-reset
    `token`, which allowed taking over instructor accounts. Profile PII (phone, gender, birth date) was public too.
12. `POST /auth/sendotp` returned the OTP in its response, and its collision loop (`while (result)`) never regenerated, so a
    collision blocked the process forever.
13. Signup accepted `accountType: "Admin"` from the request body.
14. The password-reset link pointed at a hardcoded third-party `vercel.app` domain.
15. `updateCourseProgress` accepted lectures from other courses, which could unlock a certificate without finishing the course.
16. `verifyPayment` enrolled whatever `courses` the client sent (the signature covers only `order_id|payment_id`), so a student
    could pay for a cheap course and enroll in an expensive one. Errors thrown outside a handler's try/catch crashed the process
    (Express 4 does not catch async errors).

---

## 2. Final decisions

| # | Topic | Decision | Notes |
|---|---|---|---|
| D1 | Message broker | **RabbitMQ 4.x** via the official **RabbitMQ Cluster Operator**, plus the **Messaging Topology Operator** for vhost/users/permissions | Cluster Operator 2.20+ needs **cert-manager**. Vendor the pinned release manifests into the repo (don't apply `latest` URLs). 1 node on kind, 3 in prod. All queues are **quorum** queues. |
| D2 | Edge / gateway | **Replace ingress-nginx with Gateway API**, implemented by **Traefik v3** (Gateway provider), hostPort 80/443 on the `ingress-ready` node | ingress-nginx was retired upstream in March 2026 (no more security fixes). Do this in Phase 1, before any extraction. Envoy Gateway is the fallback if Traefik blocks something. |
| D3 | Database | **MongoDB 8.x replica set** via **MongoDB Controllers for Kubernetes (MCK)** with a `MongoDBCommunity` resource. 1 member on kind, 3 in prod. **One database + one user per service** (readWrite on its own DB only) | A replica set is required for transactions (outbox) and change streams. MCK replaced the old Community Operator. Migrate the data from `mongo:6` by dump/restore. |
| D4 | Async reliability | **Transactional outbox** in every producer + **idempotent consumers** (`processed_events` collection keyed by event id, written in the same transaction as the side effect) | Publisher confirms on, persistent messages, `messageId = event.id`. |
| D5 | Sync calls | REST over cluster DNS on `/internal/*` routes, which are **never** exposed by the gateway. Protected by NetworkPolicy. Timeouts 2s, 2 retries with jitter on idempotent GETs only | No sync call cycles (see §5). |
| D6 | Auth | identity signs **RS256** JWTs `{ id, email, accountType }` and serves a JWKS. A shared `@helloworld/common/auth` verifies locally and does role checks from the token | Keep the 24h lifetime and the same cookie + Bearer behaviour, so the frontend is unchanged. Services accept the old HS256 tokens for 24h after cutover, then that code is removed. Refresh tokens are a non-goal. |
| D7 | Course deletion | A course **with enrollments** is **archived** (`status: "Archived"`): hidden from the catalog and not purchasable, but enrolled students keep access. Hard delete only when there are zero enrollments | Today a delete silently removes paid access. |
| D8 | Instructor account deletion | Their courses become **Archived** (students keep access); the instructor snapshot on the course is kept | Today their courses are orphaned. |
| D9 | Student account deletion | Delete their enrollments, progress and reviews (recompute ratings). **Keep certificates** (public, verifiable, already store name snapshots). Keep orders for accounting (userId only, no PII) | |
| D10 | K8s packaging | **One shared Helm chart** `deploy/charts/service` + `deploy/services/<name>/values.yaml`; **ArgoCD ApplicationSet** (git files generator) → one Application per service | CI bumps `image.tag` with `yq`, not `sed`. |
| D11 | Who installs what | **No Terraform.** `rebuild.ps1` creates the kind cluster and does a pinned `helm install` of **ArgoCD only**, then applies one root Application (`deploy/root-app.yaml`, app-of-apps). **ArgoCD installs everything else** from Git with sync waves: (1) cluster-wide controllers as Helm-source Applications in `platform/apps/`: cert-manager, Traefik, metrics-server, MCK, the RabbitMQ Cluster + Topology operators, Sealed Secrets, kube-prometheus-stack, Loki, Tempo and the OTel Collector; then (2) app-level resources: the `RabbitmqCluster`, `MongoDBCommunity`, `Gateway`/`HTTPRoute`s, the topology CRs and all services | Carry over the two settings the old Terraform "baked in": the hostPort/nodeSelector/toleration placement of the edge controller (now on Traefik), and metrics-server `--kubelet-insecure-tls`. Grafana's admin password comes from a SealedSecret (`grafana.admin.existingSecret`) instead of a Terraform variable. |
| D12 | Secrets | **Sealed Secrets** (GitOps-friendly, no external store needed on kind). **One secret per service** with only the keys that service needs | Replaces the `kubectl create secret` step in `rebuild.ps1`. Verify the controller image source at install time. The sealing key changes on every fresh cluster unless it is restored. `rebuild.ps1` must therefore restore a backed-up key (kept **outside** the repo) before the controller starts, so existing SealedSecrets still decrypt. |
| D13 | Observability | pino JSON logs (→ existing Promtail/Loki), `prom-client` `/metrics` + ServiceMonitor, OpenTelemetry Node SDK auto-instrumentation (http, express, mongodb, amqplib) → OTel Collector → **Tempo**, RabbitMQ Prometheus plugin + ServiceMonitor | Alerts: DLQ depth > 0, queue backlog, 5xx rate, p95 latency. loki-stack/Promtail are deprecated upstream; moving to the `grafana/loki` chart + Alloy is optional (Phase 1 stretch). |
| D14 | Runtime and libraries | **Node 24 LTS** (`node:24-alpine`), Express 4, Mongoose 8, `amqplib` (behind our own reconnecting wrapper), `zod` (env + request + event validation), `pino`, `prom-client`, `jose` (JWT/JWKS) | Check current stable versions when you add each dependency, and pin them. |
| D15 | Repo layout | **npm workspaces monorepo**: `apps/web` (frontend), `services/*`, `packages/*`, `deploy/*`, `platform/*` | Use `git mv` to keep history. |
| D16 | Testing | Jest + supertest; `mongodb-memory-server` in replica-set mode; RabbitMQ via a CI service container; zod contract tests for every event; one end-to-end smoke script against docker compose | Never use `mongo-backup*` data in tests. Write fixtures. |
| D17 | Public API compatibility | **Keep every existing `/api/v1/...` path and response shape**, except the explicit "expand" fields in Phase 0 and the new endpoints listed in §6 | Gateway routing does the strangling (Exact matches beat PathPrefix). |
| D18 | Frontend scope | CRA stays. Only the changes in §8. Moving to Vite is a non-goal | |
| D19 | Media uploads | Keep server-side Cloudinary uploads at first. Phase 4 stretch: signed direct-to-Cloudinary uploads for lecture videos | Removes 100MB bodies through the gateway and `/tmp`. |
| D20 | AI scaling | ai-summary worker HPA on CPU first; **KEDA** RabbitMQ scaler on `ai-summary.jobs` depth as a stretch goal | |

---

## 3. Target services

| Service | Owns (its own Mongo DB) | Public routes it serves (existing paths kept) |
|---|---|---|
| `identity` | users, profiles, otps, outbox | `/api/v1/auth/*`, `/api/v1/profile/{getUserDetails,updateProfile,updateDisplayPicture,deleteProfile}` (Exact), JWKS |
| `course` | courses, sections, subsections, categories, outbox | all remaining `/api/v1/course/*`: course/section/subsection CRUD, `getAllCourses`, `getCourseDetails`, `getFullCourseDetails`, `getInstructorCourses`, category routes |
| `enrollment` | enrollments, courseprogresses, course_projection, outbox, processed_events | `/api/v1/profile/getEnrolledCourses` (Exact), `/api/v1/course/updateCourseProgress` (Exact), new `/api/v1/enrollment/*` |
| `payment` | orders, outbox, processed_events | `/api/v1/payment/*` (+ new webhook), `/api/v1/profile/instructorDashboard` (Exact) |
| `review` | ratingandreviews, outbox, processed_events | `/api/v1/course/{createRating,getAverageRating,getReviews}` (Exact) |
| `certificate` | certificates | `/api/v1/certificate/*` |
| `ai-summary` (api + worker, same image, `ROLE=api|worker`) | summaries, jobs | `/api/v1/ai/*` |
| `notification` | processed_events, (optional) email_log | `/api/v1/reach/*` + all transactional email |
| `web` (frontend) | — | `/` |

### Data model changes
- **Enrollment** (new, enrollment DB): `{ _id, userId, courseId, orderId|null, status: "active"|"revoked", enrolledAt }`, unique on `(userId, courseId)`.
- **CourseProgress** (moves as is): `{ courseID, userId, completedVideos[] }`, unique on `(userId, courseID)`.
- **course_projection** (enrollment DB, built from course events): `{ courseId, courseName, courseDescription, thumbnail, instructorId, status, lectures: [{ subSectionId, sectionId, durationSec }], totalDurationSec }`.
- **Course** (course DB): **remove** `studentsEnroled[]` and `ratingAndReviews[]`. **Add** `enrolledCount`, `ratingAvg`, `ratingCount`, `instructorSnapshot { id, firstName, lastName, image, about }`, and `status` enum `Draft|Published|Archived`.
- **Category**: remove `courses[]`; query `Course.find({ category, status: "Published" })` instead.
- **User**: remove `courses[]`, `courseProgress[]`.
- **Order** (new, payment DB): `{ _id, userId, razorpayOrderId (unique), razorpayPaymentId, amount, currency, status: "created"|"paid"|"failed", items: [{ courseId, courseName, instructorId, price }], source: "live"|"backfill", createdAt, paidAt }`.
- **RatingAndReview** (review DB): add snapshots `userSnapshot { firstName, lastName, image }` and `courseName`. **Never return email.**
- **Summary** (ai DB): `{ subSectionId (unique), videoUrl, summary, model, createdAt }`. Regenerate when the stored `videoUrl` differs from the current one.
- **Job** (ai DB): `{ _id, subSectionId, courseId, userId, status: "queued"|"running"|"done"|"failed", error, createdAt, updatedAt }`.

---

## 4. Events (RabbitMQ)

### Envelope (`packages/contracts`)
```ts
{ id: uuid, type: string, version: 1, occurredAt: ISO8601, producer: string,
  correlationId: string /* x-request-id */, data: { ... } }
```

### Catalog
| Type (routing key) | Producer | Consumers | `data` |
|---|---|---|---|
| `otp.requested` | identity | notification | `{ email, otp }` |
| `password.changed` | identity | notification | `{ userId }` |
| `password.reset_requested` | identity | notification | `{ email, resetUrl }` |
| `user.updated` | identity | course, review | `{ userId, firstName, lastName, image, about }` |
| `user.deleted` | identity | enrollment, review, course | `{ userId, accountType }` |
| `course.upserted` | course | enrollment | the projection fields (see §3) |
| `course.archived` | course | enrollment | `{ courseId }` |
| `course.deleted` | course | enrollment | `{ courseId }` (only possible with zero enrollments) |
| `payment.captured` | payment | enrollment, notification | `{ orderId, userId, amount, currency, razorpayPaymentId, items[] }` |
| `enrollment.created` | enrollment | course, notification | `{ userId, courseId, orderId }` |
| `enrollment.revoked` | enrollment | course | `{ userId, courseId, reason }` |
| `rating.summary_changed` | review | course | `{ courseId, ratingAvg, ratingCount }` |

Command queue (not pub/sub): `ai-summary.jobs` ← `{ jobId, subSectionId, courseId, userId }`.

Notification gets recipient email/name with a sync `GET /internal/users/:id` call to identity (served by the monolith until Phase 3).
A failed lookup is retried through the retry queue.

### Topology
- Vhost `helloworld`. One RabbitMQ user per service (Topology Operator `User` + `Permission` CRs; credentials in that service's secret).
- Exchange `helloworld.events`: topic, durable. Routing key = event type.
- Exchange `helloworld.commands`: direct, durable.
- Per consumer queue `<service>.events`: quorum, `x-delivery-limit: 5`, `x-dead-letter-exchange: ""`, `x-dead-letter-routing-key: <service>.events.dlq`.
  It is bound to `helloworld.events` with only the keys that service consumes.
- Per consumer retry queue `<service>.events.retry`: `x-message-ttl: 10000`, `x-dead-letter-exchange: ""`, `x-dead-letter-routing-key: <service>.events`.
  On a transient error the consumer republishes to the retry queue with an incremented `x-attempt` header and acks the original.
  After 5 attempts it publishes to the DLQ. Do **not** retry through `helloworld.events`, because that would duplicate delivery to other services.
- DLQ `<service>.events.dlq`: quorum, no consumer. Alert when depth > 0.
- `ai-summary.jobs`: quorum, `x-delivery-limit: 3`, DLX to `ai-summary.jobs.dlq`, prefetch 1.
- Exchanges and queues are asserted in code at startup (`packages/common/bus`). Vhost, users and permissions come from the Topology Operator.

---

## 5. Internal sync APIs (`/internal/*`, cluster-only)

| Callee | Endpoint | Used by |
|---|---|---|
| identity | `GET /internal/users/:id` → `{ id, email, firstName, lastName, accountType, image, about }`; `POST /internal/users/batch { ids }` | notification, certificate, review, course (backfill) |
| course | `POST /internal/courses/purchase-info { ids }` → `[{ id, courseName, price, status, instructorId }]` | payment |
| course | `POST /internal/courses/batch { ids }` → summaries | payment (dashboard), enrollment (backfill) |
| course | `GET /internal/subsections/:id?courseId=` → `{ belongsToCourse, title, description, videoUrl }` | ai-summary |
| enrollment | `GET /internal/enrollments/:userId/:courseId` → `{ enrolled, completed, completedCount, totalLectures, completedVideos[] }` | course (`getFullCourseDetails`), review, certificate, ai-summary, payment |

Dependency direction (sync): payment → course, enrollment; course → enrollment; review → enrollment, identity;
certificate → enrollment, course, identity; ai-summary → enrollment, course; notification → identity, course.
**enrollment makes no sync calls** (it uses `course_projection`). There are no cycles. Keep it that way.

Additions found in Phase 0 (the modular monolith already follows them):
- notification → course: the enrollment email needs the course name, and `enrollment.created` carries only ids
  (`POST /internal/courses/batch` once extracted).
- course → identity: `createCourse` checks that the instructor account exists (`GET /internal/users/:id`).
- review → course is **temporary**: `addLegacyReviewRef` keeps `Course.ratingAndReviews` in step and goes away in Phase 4a,
  when that field is dropped.

---

## 6. New public endpoints

| Endpoint | Service | Purpose |
|---|---|---|
| `GET /api/v1/enrollment/me/:courseId` → `{ success, data: { enrolled, completedVideos[] } }` (house `{ success, data }` wrapper; 400 for a malformed id) | enrollment (monolith until Phase 4) | Replaces `course.studentsEnroled.includes(user._id)` in the frontend |
| `POST /api/v1/payment/webhook/razorpay` | payment | Razorpay `payment.captured` / `order.paid`. Verify `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET` on the **raw** body; idempotent on `razorpayOrderId` |
| `POST /api/v1/ai/summarize-video` (existing path, new semantics) | ai-summary | Cache hit → `200 { success, data: { summary } }` (same shape as today). Miss → `202 { success, data: { jobId } }` |
| `GET /api/v1/ai/jobs/:jobId` | ai-summary | `{ status, summary? , error? }` for polling |
| `GET /.well-known/jwks.json` (internal) and `GET /api/v1/auth/.well-known/jwks.json` | identity | Public keys for JWT verification |

---

## 7. Repo layout (target)

```
apps/web/                     # current frontend (git mv from repo root: src/, public/, package.json, Dockerfile, nginx.conf, tailwind/prettier configs)
services/
  monolith/                   # git mv server/ → services/monolith/ in Phase 1; shrinks every phase; deleted in Phase 5
  identity/ course/ enrollment/ payment/ review/ certificate/ ai-summary/ notification/
    src/{app.js,server.js,routes/,controllers/,models/,consumers/,internal/}
    test/
    Dockerfile                # FROM node:24-alpine, non-root, npm ci --omit=dev -w <service>
    package.json
packages/
  common/                     # config, logger, http app factory, errors, auth, mongo, outbox, bus, http-client, otel, health, metrics
  contracts/                  # zod schemas: event envelope + each event + internal API payloads
deploy/
  charts/service/             # Deployment, Service, ConfigMap, HPA, PDB, ServiceMonitor, NetworkPolicy, SealedSecret ref
  services/<name>/values.yaml
  applicationset.yaml
  root-app.yaml               # app-of-apps: points ArgoCD at platform/apps, platform/* and deploy/applicationset.yaml
platform/                     # everything ArgoCD installs (sync waves: -5 controllers, -3 operator CRs, -2 data, -1 gateway, 0 services)
  apps/                       # one ArgoCD Application per controller (Helm source, pinned chart version + values)
  rabbitmq/                   # RabbitmqCluster, Vhost, Users, Permissions
  mongodb/                    # MongoDBCommunity + per-service users
  gateway/                    # Gateway + HTTPRoutes
  vendor/                     # pinned upstream manifests (rabbitmq cluster-operator, messaging-topology-operator) if not Helm-installable
scripts/migrations/           # idempotent Node migration scripts with --dry-run
rebuild.ps1                   # kind create → helm install argocd (pinned) → restore sealing key → apply root-app → wait → restore data
docker-compose.yml            # rabbitmq:4-management, mongo:8 --replSet rs0 (+ init), all services, web
```

### `packages/common` contract (keep it small; no business logic)
- `config(schema)`: zod-validated `process.env`; fail fast on missing vars.
- `createApp({ name, routes, internalRoutes })`: express.json, cookie-parser, CORS (origin = `CLIENT_URL`), request id (`x-request-id`), pino-http, error handler, `/healthz`, `/readyz` (checks Mongo + RabbitMQ), `/metrics`.
- `auth`: `authenticate` (cookie `token` / body `token` / `Authorization: Bearer`, same precedence as today), `requireRole("Student"|"Instructor"|"Admin")`, JWKS cache. A temporary `ALLOW_LEGACY_HS256` flag supports the Phase 3 transition.
- `mongo`: `connect(uri)`, `withTransaction(fn)`.
- `outbox`: `outbox.add(session, event)`; `startOutboxRelay({ intervalMs: 500 })` publishes with confirms and marks `sentAt`.
- `bus`: `connectBus()`, `publish(event)`, `consume({ queue, bindings, handler })`. `consume` handles idempotency (`processed_events`), retry/DLQ, and zod validation against `contracts`.
- `httpClient(baseUrl)`: fetch with `AbortSignal.timeout(2000)`, retries only for GET, propagates `x-request-id` + `traceparent`.
- `otel`: `require("@helloworld/common/otel")` as the first line of each `server.js`.

---

## 8. Frontend changes (all in `apps/web/src`)

| Where | Today | Change |
|---|---|---|
| `components/core/Course/CourseDetailsCard.jsx` | `course?.studentsEnroled.includes(user?._id)` | call `GET /enrollment/me/:courseId` (new `enrollmentEndpoints` in `services/apis.js`) |
| `pages/CourseDetails.jsx` | `studentsEnroled.length`, `ratingAndReviews.length`, `GetAvgRating(ratingAndReviews)` | `enrolledCount`, `ratingCount`, `ratingAvg` |
| `components/core/Dashboard/Instructor.jsx` | `course.studentsEnroled.length` | `course.enrolledCount` |
| `components/core/Catalog/Course_Card.jsx`, `Dashboard/Cart/RenderCartCourses.jsx` | `ratingAndReviews` array | `ratingAvg` / `ratingCount` |
| payment success flow (`services/operations/studentFeaturesAPI.js`) | assumes instant enrollment | after verify, poll `GET /enrollment/me/:courseId` (≤10s, 500ms interval), then navigate |
| `components/core/ViewCourse/AISummaryPanel.jsx` (+ `services/operations/aiAPI.js`) | waits on one long request | handle `202 { jobId }` and poll `GET /ai/jobs/:jobId` |
| `apps/web/nginx.conf` | proxies `/api/` to `backend` with hardcoded resolver `10.96.0.10` | delete the `/api` block; the gateway owns routing |

Use **expand/contract**: the monolith adds the new fields and endpoint first (Phase 0), the frontend switches, and the old fields are removed later (Phase 5).

---

## 9. Phases

Each phase is one branch and one PR (or a short stack). Don't start a phase until the previous phase's exit criteria pass **and the owner says go**.
Effort figures are rough, for one developer.

### Phase 0: Stabilize and modularize the monolith (1–2 weeks) · branch `phase-0-modular-monolith`
- [x] Node 24 LTS: `.nvmrc`, both Dockerfiles, CI `setup-node`.
- [x] Test harness: Jest + supertest + `mongodb-memory-server` (replSet). Write **characterization tests for every route** in `server/routes/*`
      (status codes + response shape), using fixture factories. Add `"test"` scripts so CI actually runs them.
- [x] Security fixes 1–5 and 8 from §1: auth + ownership on `deleteCourse` (and D7 archive semantics), enrollment check in `getFullCourseDetails`,
      ownership checks on section/subsection/`editCourse`, JWT payload `accountType`, role middleware reads the token (no DB lookup), drop `email` from `getReviews`,
      CORS origin = `CLIENT_URL`.
- [x] Payment fixes 6–7: a single response path, idempotent enrollment, `sendPaymentSuccessEmail` responds.
- [x] Restructure into `server/modules/{identity,course,enrollment,payment,review,certificate,ai,notification}`, each with
      `routes/ controllers/ models/ service.js`. Cross-module access goes **only** through the other module's `service.js`.
      Enforce with ESLint `no-restricted-imports` (no importing another module's `models/`).
- [x] **Introduce the `enrollments` collection now** (enrollment module), backfilled from `Course.studentsEnroled ∪ User.courses`
      (`scripts/migrations/phase-0-enrollments.js`, idempotent, `--dry-run`). All enrollment reads use it.
      Stop reading and writing `User.courses` / `User.courseProgress` (leave the data in place until Phase 5). Keep writing `Course.studentsEnroled` for now.
- [x] Expand fields: add `enrolledCount`, `ratingAvg`, `ratingCount` to course responses; add `GET /api/v1/enrollment/me/:courseId`.
      Ship the frontend changes from §8 except the payment polling and AI polling.
- [x] In-process event bus (`server/lib/events.js`): every `mailSender` call moves into notification module listeners.
      Remove the OTP pre-save email hook; emit `otp.requested` explicitly.
- [x] `/healthz`, `/readyz`, pino logs with request id; update the k8s probes.
- [x] Repo hygiene: `.gitignore` `mongo-backup*/` and `*.env` variants; `git rm --cached` the mongo backups. (Terraform files are deleted in Phase 1.)
      **Do not rewrite history.** Write the purge and rotation steps into `docs/SECURITY_FOLLOWUPS.md` for the owner.
- **Exit:** all tests green in CI; the app works end to end on kind; no cross-module model imports; no email sent from controllers or models.

**Phase 0 notes (as built):**
- Also fixed, with tests (§1 items 11–16 below): the public instructor document leak, the OTP in the `sendotp` response and its
  collision loop, Admin self-signup, the reset link domain, lectures from other courses counting as progress, `verifyPayment`
  enrolling the client-supplied course list (courses are now read from the Razorpay order notes; max 10 per order), and async
  handler errors crashing the process.
- The module boundary rule is ESLint `no-restricted-syntax` on `require()` (the server is CommonJS; core `no-restricted-imports`
  only sees `import`). `test/architecture.test.js` checks that it fires.
- `getEnrolledCourses` and `updateCourseProgress` compose course content with enrollment data, so they live in the **course**
  module until enrollment has `course_projection` (Phase 4b). This keeps the enrollment module free of calls to course (§5).
- The payment receipt email is sent once, on a successful `verifyPayment` (`payment.captured`, amount from the order);
  `sendPaymentSuccessEmail` only validates and responds.
- Phase 0 code uses no Mongo transactions: kind still runs a standalone `mongo:6` until Phase 1. Idempotency comes from unique
  indexes and upserts.
- The `apps/web/nginx.conf` row of §8 is left for Phase 1 (it depends on the gateway).
- Data migration runbook: `docs/runbooks/phase-0-enrollments.md`. Owner follow-ups: `docs/SECURITY_FOLLOWUPS.md`.

### Phase 1: Platform (1–2 weeks) · branch `phase-1-platform`
- [ ] Tests: move the mongodb-memory-server binary from 6.0.x (matches today's `mongo:6`) to 8.0.x and Mongoose 7 → 8 together with the MCK migration.
- [ ] CI rewrite: keep "PR builds push only `:<sha>`, never `:latest`" (added in Phase 0) and the `npm run lint` + test steps.
- [ ] Monorepo: `git mv` the frontend → `apps/web`, `server/` → `services/monolith`; root `package.json` with workspaces; fix Dockerfile contexts and CI paths.
- [ ] `packages/common` and `packages/contracts` per §7, with unit tests. The monolith adopts `common` (app factory, logger, auth, health, metrics, otel).
- [ ] Helm chart `deploy/charts/service` + `deploy/services/{monolith,web}/values.yaml`; ApplicationSet replaces `argocd/application.yaml`; delete `k8s/` once it's replaced.
- [ ] **Remove Terraform (D11).** Delete the whole `terraform/` folder (including the state files and `.terraform/` binaries).
      Recreate what it installed as ArgoCD Applications in `platform/apps/`: metrics-server (`--kubelet-insecure-tls`), kube-prometheus-stack (Grafana password from a SealedSecret,
      Loki data source), Loki. Add cert-manager, Traefik (Gateway API provider, hostPort 80/443, nodeSelector `ingress-ready=true`, control-plane toleration),
      MCK, the RabbitMQ Cluster + Topology operators (pinned), Sealed Secrets, Tempo and the OTel Collector.
      Namespaces come from `CreateNamespace=true` sync options or plain `Namespace` manifests. **Drop ingress-nginx** once the Traefik routes are verified.
- [ ] Rewrite `rebuild.ps1` per §7: `kind create cluster --config kind-config.yaml` (skip if it exists) → pinned `helm install argocd` →
      restore the Sealed Secrets key if a backup exists → `kubectl apply -f deploy/root-app.yaml` → wait for the apps to be Healthy → restore data → smoke check.
      Prerequisites on the owner's machine: `kind`, `kubectl`, `helm`, `mongorestore`. The `terraform` and `argocd` CLIs are no longer needed.
- [ ] `platform/`: `RabbitmqCluster` (1 replica, quorum default), Vhost/Users/Permissions; `MongoDBCommunity` (1 member, Mongo 8, per-service users);
      `Gateway` + `HTTPRoute`s reproducing today's routing (`/api` → monolith, `/` → web). Make sure 100MB uploads still work through Traefik.
- [ ] Data move: `mongodump` from the old `mongo:6` StatefulSet → `mongorestore` into the MCK replica set (script + runbook in `docs/runbooks/`). Then remove the old StatefulSet.
- [ ] Secrets: one SealedSecret per service. Update `rebuild.ps1` (no more `kubectl create secret` from `.env`). Document how to seal a new value.
- [ ] CI: `dorny/paths-filter` matrix (a `packages/*` change rebuilds all services); per-service test/build/Trivy (`exit-code: 1`, `severity: CRITICAL`,
      `ignore-unfixed: true`)/push; bump `deploy/services/<name>/values.yaml` `image.tag` with `yq`; keep the `[skip ci]` commit-back.
- [ ] docker-compose for local dev: rabbitmq:4-management, mongo:8 `--replSet rs0` + init container, monolith, web.
- [ ] Observability: ServiceMonitors (monolith, RabbitMQ), Grafana dashboards (RED per service, RabbitMQ queues/DLQs), alert rules from D13.
- **Exit:** `rebuild.ps1` takes a fresh kind cluster to a working app with only kind + Helm (ArgoCD) + ArgoCD doing the work; no Terraform left in the repo;
  traffic flows through Traefik; traces visible in Tempo; ingress-nginx is gone.

### Phase 2: Extract the low-coupling services (1–2 weeks) · branch `phase-2-edge-services`
- [ ] Monolith: the in-process bus is replaced by **outbox → RabbitMQ** for the events in §4 that it produces (all of them, until each producer is extracted).
- [ ] Monolith serves the `/internal/*` endpoints from §5, so new services have stable internal APIs before the owners are extracted.
- [ ] `notification`: consumers for `otp.requested`, `password.changed`, `password.reset_requested`, `payment.captured`, `enrollment.created`;
      move `server/mail/templates/*` + `mailSender`; serve `/api/v1/reach/contact`.
- [ ] `ai-summary`: api + worker; `summaries` cache; job flow per §6; access check via enrollment internal API; video URL via course internal API;
      temp files cleaned up in `finally`. Frontend AI polling (§8).
- [ ] `certificate`: generate + verify; `assets/logo.png`; copy the `certificates` collection (`scripts/migrations/phase-2-certificates.js`).
- [ ] HTTPRoutes: PathPrefix `/api/v1/reach` → notification, `/api/v1/ai` → ai-summary, `/api/v1/certificate` → certificate.
- [ ] Delete the extracted code from the monolith.
- **Exit:** e2e smoke passes; DLQs empty after the e2e run; the monolith has no SMTP, Gemini or pdfkit dependencies.

### Phase 3: identity (1 week) · branch `phase-3-identity`
- [ ] RS256 key pair in a SealedSecret; JWKS endpoints; `common/auth` verifies RS256 and also accepts legacy HS256 while `ALLOW_LEGACY_HS256=true`.
- [ ] Move `users`, `profiles`, `otps` to the identity DB (`scripts/migrations/phase-3-identity.js`). `/internal/users/*` now comes from identity.
- [ ] Course module in the monolith: add `instructorSnapshot` (backfill via `POST /internal/users/batch`; keep it fresh from `user.updated`); stop `populate("instructor")`.
- [ ] `deleteAccount` → identity deletes the user + profile and emits `user.deleted`; monolith modules consume it per D8/D9.
- [ ] HTTPRoutes: PathPrefix `/api/v1/auth` → identity; Exact `/api/v1/profile/{getUserDetails,updateProfile,updateDisplayPicture,deleteProfile}` → identity.
- [ ] After 24h in an environment: set `ALLOW_LEGACY_HS256=false`, then delete that code path.
- **Exit:** login, signup, OTP, password reset and account delete all work; no service other than identity reads the users collection.

### Phase 4: The course hub (2–3 weeks)
**4a · branch `phase-4a-course-review`**
- [ ] `course` service: courses, sections, subsections, categories; drop `studentsEnroled`/`ratingAndReviews`/`Category.courses` from the new schema;
      `enrolledCount` from `enrollment.created`/`revoked`; `ratingAvg`/`ratingCount` from `rating.summary_changed`; emit `course.upserted`/`archived`/`deleted`;
      `getFullCourseDetails` gets its access check + `completedVideos` from `GET /internal/enrollments/:userId/:courseId` (response shape unchanged).
- [ ] `review` service: snapshots per §3; enrollment check via internal API; emit `rating.summary_changed`; consume `user.updated`/`user.deleted`.
- [ ] Migrations: copy the course-domain collections and the reviews; compute `enrolledCount`/`ratingAvg`/`ratingCount`/snapshots.
- [ ] HTTPRoutes: Exact `/api/v1/course/{createRating,getAverageRating,getReviews}` → review; PathPrefix `/api/v1/course` → course
      (keep Exact `/api/v1/course/updateCourseProgress` → monolith until 4b).

**4b · branch `phase-4b-enrollment-payment`**
- [ ] `enrollment` service: enrollments, courseprogresses, `course_projection` (consume `course.*`; one-time backfill via `POST /internal/courses/batch`);
      consume `payment.captured` → Enrollment + CourseProgress (idempotent) → `enrollment.created`; consume `course.archived` (no-op for access per D7),
      `course.deleted`, `user.deleted`; serve `getEnrolledCourses` (same response shape, computed from the projection), `updateCourseProgress`, `/enrollment/me/:courseId`, internal API.
- [ ] `payment` service: Order model; `capturePayment` (prices/status from course; reject Draft/Archived and already-enrolled);
      `verifyPayment` and the **webhook** both mark the order paid via the same idempotent function and emit `payment.captured`;
      `instructorDashboard` from orders (same response shape).
      Backfill orders from existing enrollments at current price with `source: "backfill"`.
      Local kind can't receive Razorpay webhooks without a tunnel, so document that and rely on `verifyPayment` locally.
- [ ] Frontend payment polling (§8).
- [ ] HTTPRoutes: PathPrefix `/api/v1/payment` → payment; PathPrefix `/api/v1/enrollment` → enrollment; Exact `/api/v1/course/updateCourseProgress` and
      `/api/v1/profile/getEnrolledCourses` → enrollment; Exact `/api/v1/profile/instructorDashboard` → payment.
- [ ] Stretch: signed direct Cloudinary uploads for lecture videos (D19); KEDA for ai-summary (D20).
- **Exit:** buy → enroll → progress → certificate works end to end; closing the tab right after payment still enrolls (webhook path, verified with a tunnel or a simulated webhook test);
  no requests reach the monolith (check gateway metrics for 48h).

### Phase 5: Decommission (< 1 week) · branch `phase-5-decommission`
- [ ] Remove the monolith deployment, chart values and HTTPRoutes; delete `services/monolith`.
- [ ] Contract step: back up, then drop legacy fields/collections from the old `test` DB (`studentsEnroled`, `User.courses`, `User.courseProgress`,
      `ratingAndReviews`, `Category.courses`) and the old DB itself once everything is verified.
- [ ] Update `README.md` architecture section + diagram; write `docs/architecture.md` (services, events, internal APIs, runbooks).
- **Exit:** clean rebuild from scratch with `rebuild.ps1`; all dashboards green; DLQs empty.

---

## 10. Non-goals for this migration
Refresh tokens, a service mesh / mTLS, a CRA → Vite migration, API v2 path redesign, multi-cluster, Kafka, and any new product features from the README roadmap.

## 11. Owner-only follow-ups (Claude Code must not do these)
- Rotate the ArgoCD admin password (it sat in plain text in `cmd.txt`), and rotate every key in `server/.env` if the zip or repo was shared.
- Purge `terraform.tfstate*`, `terraform/.terraform/`, `mongo-backup*/` from git history (`git filter-repo`), then force-push. This is destructive and coordinated by the owner.
- Create the Razorpay webhook in the Razorpay dashboard and supply `RAZORPAY_WEBHOOK_SECRET`.
- After Sealed Secrets is first installed, back up its sealing key to a safe place **outside** the repo. `rebuild.ps1` restores it on every fresh cluster.
