# Hosting, CI/CD, Preview Deploys & Synthetic Monitoring (`slice-j`)

Operational runbook and implementation baseline for `meme.humza.website` (`Hum2a/meme`), grounded in the live single Cloudflare Worker deployment and existing repository tooling.

> **Tickets (`slice-j`, 23 total):** `PRJ-5208`, `PRJ-5210`, `PRJ-5213`, `PRJ-5214`, `PRJ-5215`, `PRJ-5216`, `PRJ-5217`, `PRJ-5219`, `PRJ-5220`, `PRJ-5221`, `PRJ-5222`, `PRJ-5223`, `PRJ-5224`, `PRJ-5225`, `PRJ-5226`, `PRJ-5227`, `PRJ-5228`, `PRJ-5230`, `PRJ-5231`, `PRJ-5233`, `PRJ-5234`, `PRJ-5235`, `PRJ-5239`.
>
> **Related runbooks:** [CLOUDFLARE_DEPLOY_RUNBOOK.md](./CLOUDFLARE_DEPLOY_RUNBOOK.md) · [INCIDENT_RESPONSE_AND_DR_PLAN.md](./INCIDENT_RESPONSE_AND_DR_PLAN.md) · [LOAD_TEST_AND_ALERTING_PLAN.md](./LOAD_TEST_AND_ALERTING_PLAN.md) · [PERFORMANCE_AND_BUNDLE_BUDGETS.md](./PERFORMANCE_AND_BUNDLE_BUDGETS.md) · [SUPPLY_CHAIN_AND_PENTEST.md](../security/SUPPLY_CHAIN_AND_PENTEST.md) · [THREAT_MODEL_AND_LAUNCH_GATE.md](../security/THREAT_MODEL_AND_LAUNCH_GATE.md) · [INFRA_SECURITY_AND_OPS.md](../architecture/INFRA_SECURITY_AND_OPS.md)

---

## 1. Ticket Coverage Index (`slice-j`)

Remote ticket bodies for `PRJ-52xx` are not mirrored into the repo snapshot (`docs/tickets/root-tickets.json` covers `PRJ-4169`–`PRJ-4339`). Each ticket ID is grouped below against the live repository artifacts and target operational controls covered by this runbook.

| Domain | Tickets | Repo Artifact / Source of Truth | Status |
| --- | --- | --- | --- |
| Single Worker hosting, domain, bindings & IaC | `PRJ-5208`, `PRJ-5210` | [`apps/api/wrangler.jsonc`](../../apps/api/wrangler.jsonc) (`meme`, `meme.humza.website`, D1 `meme-db`, R2 `meme-media`, `ASSETS`) | **Live** |
| CI/CD workflows & rollback | `PRJ-5213`, `PRJ-5214`, `PRJ-5215` | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), [`deploy.yml`](../../.github/workflows/deploy.yml), [`rollback.yml`](../../.github/workflows/rollback.yml) | **Live** |
| Security scanning & Dependabot hygiene | `PRJ-5216`, `PRJ-5217` | [`.github/workflows/security.yml`](../../.github/workflows/security.yml), [`.github/dependabot.yml`](../../.github/dependabot.yml), [`scripts/generate-sbom.mjs`](../../scripts/generate-sbom.mjs) | **Live** (`npm audit` advisory pending baseline triage) |
| Preview environments (isolation, seeding, expiry, cleanup) | `PRJ-5219`, `PRJ-5220`, `PRJ-5221`, `PRJ-5222` | Section 4 (target Cloudflare preview Worker / D1 / R2 lifecycle policy) | **Documented target** |
| Expand–contract D1 migrations & staging/prod gates | `PRJ-5223`, `PRJ-5224`, `PRJ-5225`, `PRJ-5226` | [`apps/api/migrations/`](../../apps/api/migrations/), [`deploy.yml`](../../.github/workflows/deploy.yml), [`.github/CODEOWNERS`](../../.github/CODEOWNERS), Section 5 | **Partial** (`0001_init.sql` automated; `0002_extended_schema.sql` manual) |
| Edge security (WAF, Turnstile, security headers, cache policy) | `PRJ-5227`, `PRJ-5228`, `PRJ-5230` | [`apps/api/src/lib/security-headers.ts`](../../apps/api/src/lib/security-headers.ts), [`cache-headers.ts`](../../apps/api/src/lib/cache-headers.ts), [`abuse-guard.ts`](../../apps/api/src/lib/abuse-guard.ts), [`edge-abuse-defence.ts`](../../apps/api/src/lib/edge-abuse-defence.ts) | **Live headers/cache**; Turnstile & WAF rules ready for prod scale |
| Error tracking (Sentry), Web Vitals RUM & logging | `PRJ-5231`, `PRJ-5233`, `PRJ-5234` | [`apps/api/src/lib/logger.ts`](../../apps/api/src/lib/logger.ts), [`admin.ts`](../../apps/api/src/lib/admin.ts) (`POST /api/v1/telemetry`), [`ops-signals.ts`](../../apps/api/src/lib/ops-signals.ts), [`apps/web/src/lib/perf-bundle-suite.ts`](../../apps/web/src/lib/perf-bundle-suite.ts) | **Live logs/telemetry/golden-signals**; optional `SENTRY_DSN` forwarding planned |
| Synthetic monitoring & AI/provider health banner | `PRJ-5235`, `PRJ-5239` | [`scripts/synthetic-check.mjs`](../../scripts/synthetic-check.mjs), [`packages/cli/synthetic-check.test.mjs`](../../packages/cli/synthetic-check.test.mjs), [`scripts/smoke-test.mjs`](../../scripts/smoke-test.mjs), [`apps/api/src/lib/ai-provider-adapters.ts`](../../apps/api/src/lib/ai-provider-adapters.ts) (`buildProviderStatusBanner`) | **Live scripts & aggregator**; schedule cron workflow next |

---

## 2. Live Single-Worker Production Hosting

Production serves both the React/Vite SPA (`apps/web/dist`) and the Hono REST/MCP API (`apps/api/src/index.ts`) from **one Cloudflare Worker** (`meme`) on one origin (`https://meme.humza.website`). Do not split production into separate Pages + API deploys without an ADR.

Source of truth: [`apps/api/wrangler.jsonc`](../../apps/api/wrangler.jsonc)

| Setting / Binding | Live Value | Notes |
| --- | --- | --- |
| Worker `name` | `meme` | Entrypoint `src/index.ts` |
| `account_id` | `e6d408ebc85e159e6e22ee963641d342` | Non-secret Cloudflare account identifier |
| `compatibility_date` | `2026-12-27` | Update periodically after running `npm run typecheck` and `npm test` |
| Custom domain route | `meme.humza.website` (`custom_domain: true`) | Single-origin SPA + API + MCP + `/cdn/*` |
| `ASSETS` | `../web/dist` | `not_found_handling: "single-page-application"` |
| `run_worker_first` | `["/api/*", "/cdn/*", "/m/*", "/llms.txt", "/robots.txt", "/sitemap.xml"]` | Routed to Hono before static asset fallback |
| `DB` (D1) | `meme-db` (`bf9899b1-c1a7-4e5d-a6fc-665f15db3ba8`) | Relational storage (`WEUR` / `LHR`) |
| `MEDIA` (R2) | `meme-media` | Rendered PNGs and uploaded assets served at `/cdn/*` |
| `observability` | `enabled: true`, `traces.enabled: true` | Workers Logs & Traces enabled |
| `vars` | `ENVIRONMENT="production"`, `PUBLIC_ORIGIN="https://meme.humza.website"` | Non-secret runtime variables only |

### Hard Operational Guardrails

- **Default AI spend cap:** `$0` (`DEFAULT_AI_SPEND_CAP_USD = 0` in `packages/shared/src/policy.ts`). Paid AI endpoints stay gated behind cost estimates and explicit human approval.
- **Instagram scope:** Automated posting/queueing is scoped exclusively to `@unsolicited.lore.drops` with `checkCaptionSafety` / no-personal-names validation.
- **Zero secrets in git:** Secrets are stored solely in GitHub Actions Secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and Cloudflare Worker secrets (`wrangler secret put`). Local dev uses gitignored `apps/api/.dev.vars` copied from `.env.example`.

---

## 3. GitHub Actions Workflows & Dependabot

### Active Workflows

| Workflow | File | Triggers | Permissions / Concurrency | Key Steps |
| --- | --- | --- | --- | --- |
| **CI** | `.github/workflows/ci.yml` | `push` / `pull_request` on `main` | Default | Node 22: `npm ci`, `npm run typecheck`, `npm test`, `npm run build` |
| **Deploy to Cloudflare** | `.github/workflows/deploy.yml` | `push` on `main`, `workflow_dispatch` (`run_migrations`, default `"true"`) | `cloudflare-deploy` (`cancel-in-progress: false`) | Verify + build, check `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID`, execute D1 `0001_init.sql`, `wrangler deploy`, run `node scripts/smoke-test.mjs https://meme.humza.website` |
| **Rollback Cloudflare Worker** | `.github/workflows/rollback.yml` | `workflow_dispatch` (optional `version_id`) | `cloudflare-deploy` (`cancel-in-progress: false`) | Verify secrets, run `wrangler rollback --config apps/api/wrangler.jsonc --yes` (with optional `version_id`), run `scripts/smoke-test.mjs` |
| **Security Checks** | `.github/workflows/security.yml` | `pull_request` / `push` on `main`, weekly cron `0 6 * * 1`, `workflow_dispatch` | `contents: read`; `security-${{ github.ref }}` (`cancel-in-progress: true`) | `dependency-audit` (`npm audit --audit-level=high`, currently warning via `continue-on-error: true`), `sbom` (`scripts/generate-sbom.mjs`, 90-day CycloneDX 1.5 artifact), `secret-scan` (blocks accidental credential patterns across tracked files) |

### Dependabot Configuration

Configured in [`.github/dependabot.yml`](../../.github/dependabot.yml):

- **`npm` (`/`):** weekly Monday, grouped `npm-minor-and-patch`, `open-pull-requests-limit: 5`, labels `dependencies`, `npm`.
- **`github-actions` (`/`):** weekly Monday, grouped `github-actions`, `open-pull-requests-limit: 3`, labels `dependencies`, `github-actions`.

### Actions Hardening Backlog

1. Pin third-party `uses:` tags (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v4`) to immutable 40-char commit SHAs with trailing version comments (Dependabot will keep them updated).
2. Remove `continue-on-error: true` from `dependency-audit` in `security.yml` once baseline high/critical triage is complete.
3. Add `node scripts/check-bundle-size.mjs` to `ci.yml` and `node scripts/synthetic-check.mjs https://meme.humza.website` to `deploy.yml` / `rollback.yml`.

### Code Ownership & Token Rotation

- [`.github/CODEOWNERS`](../../.github/CODEOWNERS) assigns `@Hum2a` to `*`, `/.github/workflows/`, `/apps/api/`, `/apps/web/`, and `/packages/shared/`.
- Rotate `CLOUDFLARE_API_TOKEN` (`meme-github-deploy`: Workers Scripts Write, D1 Write, R2 Storage Write) every 90 days via:
  ```bash
  CLOUDFLARE_ADMIN_API_TOKEN="<admin-token>" npm run rotate:cloudflare-deploy-token -- --dry-run
  CLOUDFLARE_ADMIN_API_TOKEN="<admin-token>" npm run rotate:cloudflare-deploy-token
  ```

---

## 4. Preview Deployments: Isolation, Seeding, Expiry & Cleanup

The live repo deploys only `meme` on `main` pushes; PR preview environments are **not yet provisioned** in `deploy.yml`. When enabling PR previews, enforce these four rules so previews never touch production data or accumulate orphaned resources:

### 4.1 Isolation

- **Worker naming:** `meme-pr-<PR_NUMBER>` with `ENVIRONMENT="preview"` and `PUBLIC_ORIGIN="https://meme-pr-<PR_NUMBER>.<workers-subdomain>.workers.dev"`.
- **Never bind production `DB` or `MEDIA`:** Preview configs must use either a dedicated preview D1 database (`meme-db-preview-<PR_NUMBER>` or shared `meme-db-staging` with strict key prefixing) and a dedicated R2 bucket (`meme-media-preview`).
- **Secrets isolation:** Never grant previews `INSTAGRAM_ACCESS_TOKEN`, `GEMINI_API_KEY`, or production `ADMIN_EMAILS`. Keep `DEFAULT_AI_SPEND_CAP_USD = 0`.
- **CORS & Auth:** Restrict `CORS_ORIGIN` to the preview origin (never `*` with credentials). Set `X-Robots-Tag: noindex, nofollow` on preview responses so search engines do not index ephemeral previews.

### 4.2 Deterministic Seeding

- Apply migrations in order (`0001_init.sql`, `0002_extended_schema.sql`) to the isolated preview D1 database.
- Seed only **synthetic, non-PII** sample rows (built-in CC0/original starter templates and demo memes with slug prefix `preview-`). Never copy production `users`, `sessions`, `api_keys`, or `email` values into previews.

### 4.3 Expiry & TTL Policy

- Default preview TTL: **7 days** from the last commit push on the PR, or immediately upon PR close/merge.
- R2 preview bucket lifecycle rule: auto-expire objects under `memes/` and `uploads/` after **14 days** to cap storage cost on the free tier.

### 4.4 Cleanup Workflow

On `pull_request: types: [closed]` (or daily reaper cron checking stale `meme-pr-*` Workers):

1. Delete the ephemeral Worker: `npx -y wrangler@latest delete meme-pr-<PR_NUMBER> --force`.
2. Delete the ephemeral D1 database (if per-PR): `npx -y wrangler@latest d1 delete meme-db-preview-<PR_NUMBER> --skip-confirmation`.
3. Purge preview R2 objects prefixed by `pr-<PR_NUMBER>/` (if using a shared preview bucket).
4. Post a summary comment on the PR confirming teardown without logging tokens or account credentials.

---

## 5. Expand–Contract D1 Migrations & Promotion Gates

### Current State in Repo

`apps/api/migrations/` contains:
- `0001_init.sql` — core tables (`users`, `sessions`, `accounts`, `verifications`, `api_keys`, `templates`, `memes`, `ai_usage_ledger`, `ig_queue_items`).
- `0002_extended_schema.sql` — extended tables (`assets`, `renders`, `credits_ledger`, `collections`, `collection_items`, `signals`, `reports`, `audit_log`, `webhooks`, `idempotency_keys`).

> **Important live caveat:** `.github/workflows/deploy.yml` currently executes only:
> `npx -y wrangler@latest d1 execute meme-db --remote --file=./migrations/0001_init.sql`
> Apply `0002_extended_schema.sql` (and any new migration) explicitly with approval before shipping code that queries those tables, and prefer transitioning to `wrangler d1 migrations apply meme-db --remote` once existing tables are tracked in `d1_migrations`.

### Expand–Contract Rules (Zero-Downtime & Rollback-Safe)

Worker rollbacks (`rollback.yml`) revert code and `ASSETS` immediately, **not** D1 schema changes. Every schema change must therefore remain compatible with the previous Worker version during rollout:

1. **Expand (PR 1):** Add nullable columns, columns with defaults, new tables (`CREATE TABLE IF NOT EXISTS`), or new indexes. Do **not** rename, drop, or narrow existing columns/constraints.
2. **Backfill (script / batch):** Populate new columns idempotently in bounded chunks. Verify row counts and invariants before proceeding.
3. **Dual-read / switch code (PR 2):** Deploy Worker code that writes both old and new shapes (or reads new with safe fallback to old). Run synthetic checks and monitor error rates.
4. **Contract (PR 3, after rollback window closes):** Remove legacy reads/writes and drop deprecated columns/tables only after the previous Worker version is no longer a valid rollback target and a fresh `wrangler d1 export meme-db --remote` backup exists.

### Staging → Production Promotion Gates

| Gate | Requirement | Enforced By |
| --- | --- | --- |
| **1. PR Verification** | `npm run typecheck`, `npm test`, `npm run build` green | `.github/workflows/ci.yml` |
| **2. Security & Supply Chain** | `secret-scan` green, CycloneDX 1.5 SBOM generated, `npm audit` triaged | `.github/workflows/security.yml` |
| **3. Bundle Budget** | `node scripts/check-bundle-size.mjs` (default `250 KB` JS gzip, `35 KB` CSS gzip) | Manual / target CI gate |
| **4. Code Review** | `CODEOWNERS` approval (`@Hum2a`) on workflows, API, web, and shared packages | `.github/CODEOWNERS` |
| **5. Migration Check** | Expand-only SQL verified on local D1 (`--local`) and staging before `--remote` | Operator / PR checklist |
| **6. Serialized Deploy** | Single deploy/rollback at a time (`concurrency.group: cloudflare-deploy`, `cancel-in-progress: false`) | `deploy.yml`, `rollback.yml` |
| **7. Post-Deploy Verification** | `node scripts/smoke-test.mjs https://meme.humza.website` + `node scripts/synthetic-check.mjs https://meme.humza.website` | `deploy.yml` (smoke live; synthetic ready) |
| **8. Rollback Readiness** | Previous Worker version ID intact; rollback via `gh workflow run rollback.yml -R Hum2a/meme` | `.github/workflows/rollback.yml` |

For high-risk launches (e.g., enabling paid AI providers or changing auth/schema), add a GitHub Environment `production` with required reviewer approval and run staging verification first (`ENVIRONMENT="staging"`).

---

## 6. Edge Security: WAF, Turnstile, Headers & Caching

### 6.1 Security Headers (Live)

Configured globally in [`apps/api/src/index.ts`](../../apps/api/src/index.ts) via [`buildSecurityHeaders({ reportOnly: true, enableHsts: true })`](../../apps/api/src/lib/security-headers.ts):

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `X-Frame-Options: SAMEORIGIN`
- `Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'`

**Promotion path to enforcing CSP:** Resolve inline `<script>` tags in `apps/web/public/api-docs.html` and `apps/web/public/status.html` (move to external same-origin `.js` or add CSP nonces/hashes), monitor report-only violations, then switch `reportOnly: false`.

### 6.2 CORS, HTML Escaping & Upload Controls (Live)

Verified in [`apps/api/src/index.ts`](../../apps/api/src/index.ts):
- **CORS:** Explicit origin allowlist matching `CORS_ORIGIN || PUBLIC_ORIGIN || "https://meme.humza.website"` plus local dev regex (`http(s)://(localhost|127.0.0.1)(:port)?`), with `credentials: true`.
- **OG Tag Escaping:** `GET /m/:slug` escapes `slug` with `escapeHtml()` before injecting `<meta property="og:title">`, and URL-encodes `slug` for `og:image` and `og:url`.
- **Upload MIME Allowlist:** `ALLOWED_UPLOAD_MIME_TYPES` restricts uploads to `image/png`, `image/jpeg`, and `image/webp` (`8 MB` cap).
- **Separate UGC Sandbox Policy (helper ready):** `buildSandboxUgcHeaders()` in [`apps/api/src/lib/edge-abuse-defence.ts`](../../apps/api/src/lib/edge-abuse-defence.ts) provides strict `default-src 'none'; sandbox` headers if user-generated content is ever moved to a dedicated sandbox origin.

### 6.3 Cache-Control Matrix (Live)

Applied globally when a handler does not set an explicit header via [`getCacheControlForPath()`](../../apps/api/src/lib/cache-headers.ts):

| Path Pattern | Method | `Cache-Control` |
| --- | --- | --- |
| `/assets/*` | `GET` | `public, max-age=31536000, immutable` |
| `/cdn/*` (middleware default) | `GET` | `public, max-age=86400, stale-while-revalidate=604800` |
| `/cdn/*` (R2 handler override in `index.ts`) | `GET` | `public, max-age=31536000, immutable` |
| `/m/*` | `GET` | `public, max-age=60, stale-while-revalidate=300` |
| `/api/v1/templates`, `/stats`, `/flags` | `GET` | `public, max-age=30, stale-while-revalidate=120` |
| `/`, `/index.html` | `GET` | `no-cache` |
| `/api/v1/auth/*`, `/api/v1/admin/*`, non-`GET`, fallback | Any | `no-store` |

### 6.4 WAF, Rate Limiting & Turnstile

- **Application rate limiting (live):** `InMemoryTokenBucketLimiter` on `/api/v1/*` (`createRateLimitMiddleware` in `apps/api/src/index.ts`), emitting `429` + `Retry-After` and `RateLimit-*` headers. See `docs/adr/0001-rate-limit-store.md` for the Durable Object upgrade trigger.
- **Cloudflare WAF (dashboard config):** Enable Cloudflare Managed Ruleset, Bot Fight Mode (allowlisting verified benign crawlers/agents hitting `/llms.txt`, `/robots.txt`, `/api/v1/mcp`), and edge rate-limiting rules on `POST /api/v1/auth/*` and `PUT /api/v1/memes/*/image`.
- **Turnstile:** Helpers exist in both [`apps/api/src/lib/abuse-guard.ts`](../../apps/api/src/lib/abuse-guard.ts) (skips cleanly when `TURNSTILE_SECRET_KEY` is unset) and [`apps/api/src/lib/edge-abuse-defence.ts`](../../apps/api/src/lib/edge-abuse-defence.ts) (fail-closed variant for strict enforcement). When scaling public registration, provision a Turnstile widget, store `TURNSTILE_SECRET_KEY` via `wrangler secret put`, and add `challenges.cloudflare.com` to CSP `script-src` / `frame-src`.

---

## 7. Observability: Structured Logging, Sentry & Alerting

### 7.1 Workers Logs & Traces (Live)

Enabled in `apps/api/wrangler.jsonc` (`observability.enabled: true`, `observability.traces.enabled: true`).

Tail live logs:
```bash
npx -y wrangler@latest tail meme --config apps/api/wrangler.jsonc
```

### 7.2 Structured Logger & Redaction (`apps/api/src/lib/logger.ts`)

Edge-safe helpers (zero Node dependencies):
- `createRequestId(header)` — reuses valid `x-request-id` (`^[A-Za-z0-9_-]{1,64}$`) or generates `req_<uuid>`.
- `redactLogPayload(input)` — recursively masks `REDACTED_FIELDS` (`password`, `passwordHash`, `authorization`, `cookie`, `set-cookie`, `token`, `apiKey`, `key_hash`, `secret`, `email`, `ip`, `rawCaption`, etc.) and email-like substrings with `[REDACTED]`.
- `shouldSampleLog(level, sampleRate = 0.25)` — always retains `error` and `warn` (100%); samples `info`/`debug`.
- `createStructuredLog(...)` — emits compact single-line JSON records.

### 7.3 Golden Signals, Solo On-Call Routing & Weekly Digest (`apps/api/src/lib/ops-signals.ts`)

- `computeGoldenSignals(latenciesMs, totalRequests, errorCount)` computes `p50Ms`, `p95Ms`, `p99Ms`, `errorRatePct`, and `status`:
  - `critical`: `errorRatePct >= 5%` OR `p95Ms >= 2000 ms` OR `p99Ms >= 5000 ms`
  - `degraded`: `errorRatePct >= 1%` OR `p95Ms >= 800 ms` OR `p99Ms >= 2000 ms`
  - `healthy`: otherwise
- `routeAlertSeverity({ errorRatePct, p95Ms, quotaHitRatePct })` routes noise conservatively for solo on-call:
  - `page`: `errorRatePct >= 5%` OR `p95Ms >= 2500 ms`
  - `email`: `errorRatePct >= 2%` OR `p95Ms >= 1200 ms` OR `quotaHitRatePct >= 80%`
  - `digest`: `errorRatePct >= 0.5%` OR `p95Ms >= 600 ms` OR `quotaHitRatePct >= 25%`
  - `none`: otherwise
- `buildWeeklyOpsDigest(...)` produces JSON + markdown summaries covering golden signals, AI spend (`$0` cap tracking), quota hits, and top error events.

### 7.4 Sentry Integration Plan (Optional, Zero-SDK Footprint)

No Sentry SDK is currently installed to preserve the zero-third-party-script budget on the frontend and minimal Worker bundle size. When enabling external error tracking:

1. Store `SENTRY_DSN` via `npx -y wrangler@latest secret put SENTRY_DSN --config apps/api/wrangler.jsonc` (never in `wrangler.jsonc` or client JS).
2. Forward unhandled Worker exceptions (`status >= 500`) using a lightweight `fetch` reporter (skip silently when `SENTRY_DSN` is unset).
3. Pass every event payload through `redactLogPayload()` before sending so tokens, cookies, API keys, emails, and raw captions never leave Cloudflare.
4. Set `environment` to `c.env.ENVIRONMENT` and `release` to the deployed commit SHA or Worker version ID.
5. Do **not** load browser Sentry JS bundles unless approved under the third-party script policy in [PERFORMANCE_AND_BUNDLE_BUDGETS.md](./PERFORMANCE_AND_BUNDLE_BUDGETS.md). Client errors already report to `POST /api/v1/telemetry` (`kind: "client_error"`).

---

## 8. Web Vitals RUM & Telemetry Intake

Client telemetry uses first-party intake with zero third-party trackers:

- **Endpoint:** `POST /api/v1/telemetry` (returns HTTP `202` on accept, `400` on invalid schema).
- **Schema (`TelemetryEventSchema` in [`apps/api/src/lib/admin.ts`](../../apps/api/src/lib/admin.ts)):**
  - `kind`: `"web_vital" | "perf_mark" | "client_error"`
  - `name`, optional `value` (finite number), `unit`, `route` (max 200 chars), `message`, `stack`, `rating` (`"good" | "needs-improvement" | "poor"`), `timestamp`, `headers`, `meta`.
- **PII / Header Sanitization:** `stripSensitiveHeaders()` and `sanitizeRecord()` drop `authorization`, `cookie`, `set-cookie`, `x-api-key`, `api-key`, `proxy-authorization`, `password`, `token`, and `secret` before buffering.
- **Storage:** Ephemeral in-memory ring buffer (`DEFAULT_MAX_TELEMETRY_EVENTS = 500`), surfaced in `GET /api/v1/admin/overview` (RBAC-gated) and `apps/web/src/components/AdminTab.tsx`.
- **Core Web Vitals Thresholds (`CWV_THRESHOLDS` in `apps/web/src/lib/perf-bundle-suite.ts`):**
  - `LCP`: good `<= 2500 ms`, poor `> 4000 ms`
  - `INP`: good `<= 200 ms`, poor `> 500 ms`
  - `CLS`: good `<= 0.1`, poor `> 0.25`
  - `FCP`: good `<= 1800 ms`, poor `> 3000 ms`
  - `TTFB`: good `<= 800 ms`, poor `> 1800 ms`
- **Privacy rule:** Strip query strings and hash fragments from `route` (`sanitizeRoutePath`) before beacon dispatch. Respect `DNT` / `Sec-GPC` and consent opt-in on `POST /api/v1/analytics/events`.

---

## 9. AI & Provider Health Status Banner

Implemented in [`apps/api/src/lib/ai-provider-adapters.ts`](../../apps/api/src/lib/ai-provider-adapters.ts) (`buildProviderStatusBanner`):

- Aggregates configuration status and live probe results across all configured AI adapters without ever exposing raw API keys (errors are passed through `redactSecretsFromMessage`).
- Emits UI-ready `{ overallStatus, bannerLevel, headline, detail, providers, configuredCount, healthyCount, fallbackActive, generatedAt }`:
  - **Paused (`killSwitchEngaged`):** `overallStatus: "paused"`, `bannerLevel: "warning"`, free deterministic captions & exports remain available.
  - **Zero providers configured (current production `$0` default):** `overallStatus: "offline"`, `bannerLevel: "info"`, headline `"Running on $0 deterministic fallback"`.
  - **All configured providers failing:** `overallStatus: "offline"`, `bannerLevel: "error"`, automatic fallback to deterministic captions.
  - **Partial outage / rate limit (`429`) / degraded:** `overallStatus: "degraded"`, `bannerLevel: "warning"`, fallback routing active.
  - **All healthy:** `overallStatus: "healthy"`, `bannerLevel: "info"`.

---

## 10. Synthetic Monitoring (`scripts/synthetic-check.mjs`)

### Checks & Per-Check Latency Budgets

[`scripts/synthetic-check.mjs`](../../scripts/synthetic-check.mjs) is a zero-dependency Node `>=20` probe that extends [`scripts/smoke-test.mjs`](../../scripts/smoke-test.mjs) with `/api/v1/oembed`, abort timeouts (`--timeout-ms`, default `5000 ms`), JSON output (`--json`), and hard per-check latency budgets. Any HTTP failure, schema failure, timeout, network error, or latency over budget exits with **code `1`**.

| Check Key | Request | Validation | Default Budget |
| --- | --- | --- | ---: |
| `root` | `GET /` | HTTP `200` | `1500 ms` |
| `health` | `GET /api/v1/health` | HTTP `200`, `ok: true`, `bindings.d1`, `bindings.r2`, `bindings.assets` truthy | `500 ms` |
| `stats` | `GET /api/v1/stats` | HTTP `200`, `templates >= 1`, `mcpTools >= 1`, finite `defaultAiSpendCapUsd` | `800 ms` |
| `openapi` | `GET /api/v1/openapi.json` | HTTP `200`, `openapi` starts with `"3."` | `800 ms` |
| `llms` | `GET /llms.txt` | HTTP `200`, body includes `"/api/v1/mcp"` | `800 ms` |
| `oembed` | `GET /api/v1/oembed?url=<origin>/m/<slug>` | HTTP `200`, `version === "1.0"`, `type` string, `provider_name`, `html` includes `<iframe` | `800 ms` |
| `mcp` | `POST /api/v1/mcp` (`tools/list`) | HTTP `200`, `result.tools.length >= 5` | `1000 ms` |

### Usage

```bash
# Run against production with default budgets
node scripts/synthetic-check.mjs https://meme.humza.website

# Machine-readable JSON output with custom budgets and slug
node scripts/synthetic-check.mjs https://meme.humza.website --json --oembed-slug=smoke-1 --budget-health=400

# Override multiple budgets via JSON
node scripts/synthetic-check.mjs https://meme.humza.website --budgets='{"health":400,"mcp":900}'

# Run unit tests (mocked fetch)
npx vitest run packages/cli/synthetic-check.test.mjs
```

### Recommended Scheduled Workflow (Optional)

Add `.github/workflows/synthetic.yml` to run every 15 minutes (or hourly to conserve Actions minutes):

```yaml
name: Synthetic Monitor
on:
  schedule:
    - cron: "*/15 * * * *"
  workflow_dispatch:
permissions:
  contents: read
jobs:
  probe:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: node scripts/synthetic-check.mjs https://meme.humza.website --json
```

Alerting rule: open a SEV-1 / page alert only after **2 consecutive failures** (or 5 consecutive `/api/v1/health` failures per [LOAD_TEST_AND_ALERTING_PLAN.md](./LOAD_TEST_AND_ALERTING_PLAN.md)) to avoid false pages during brief edge routing blips. On confirmed regression, execute `.github/workflows/rollback.yml`.

### Quick Comparison: `smoke-test.mjs` vs `synthetic-check.mjs`

- `scripts/smoke-test.mjs` — 6 checks, no `/api/v1/oembed`, no latency budgets; currently invoked by `deploy.yml` and `rollback.yml`.
- `scripts/synthetic-check.mjs` — 7 checks (adds `/api/v1/oembed`), per-check latency budgets, per-request timeout, `--json`, programmatic exports tested by [`packages/cli/synthetic-check.test.mjs`](../../packages/cli/synthetic-check.test.mjs).
