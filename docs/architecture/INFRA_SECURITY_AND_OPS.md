# Infrastructure, Security, Privacy & Observability Spec

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4362–PRJ-4398

## 1. Caching, Rate Limiting & Feature Flags (PRJ-4364–PRJ-4369)
- **Caching matrix:**
  - `/cdn/memes/*.png` → `Cache-Control: public, max-age=31536000, immutable` (R2 ETag).
  - `/api/v1/templates`, `/api/v1/openapi.json`, `/llms.txt` → edge-cacheable read endpoints.
  - `/api/v1/auth/*` → never cached (`private, no-store`).
- **Rate limiting:** D1-backed token bucket planned per IP/user/API key (`PRJ-4366`); no Durable Objects required in v1.
- **Bot/abuse controls:** Salted PBKDF2 password hashing, minimum 8-char passwords, 8 MB image upload cap, scoped API keys (`meme_...`). Turnstile optional on public signup once traffic requires it.
- **Config layering:** Defaults in code → `wrangler.jsonc` `vars` → Cloudflare Secrets (`wrangler secret put`) → local `.dev.vars` (gitignored).

## 2. Security, Privacy & Input Limits (PRJ-4370–PRJ-4376)
- **Secrets inventory:** Zero secrets in git. GitHub Actions deploy uses `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` repo secrets only.
- **Security headers (live on Worker):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`.
- **CORS:** Echoed origin with `credentials: true` for same-origin `meme.humza.website` and local dev.
- **Input validation limits (Zod):**
  - Max text layers per meme: `20`
  - Max caption text per layer: `400` chars
  - Max IG caption length: `2,200` chars
  - Max canvas size: `4096 × 4096`
  - Max R2 image upload: `8 MB`
- **Privacy / PII minimization:** Anonymous creation stores **zero** PII. Accounts store email, optional display name, hashed password, and hashed API keys only.
- **Accessibility & i18n hooks:** Semantic HTML, `aria-label` on canvas, alt-text field in IG dry-run checklist, high-contrast dark & light paper tokens.

## 3. Data Ops, Cost Model & DR (PRJ-4377–PRJ-4388)
- **Migrations:** Forward-only SQL files in `apps/api/migrations/` (`0001_init.sql`, `0002_extended_schema.sql`), applied automatically in `.github/workflows/deploy.yml`.
- **D1 Backup:** Cloudflare D1 Time Travel (7d Free / 30d Paid) + SQL schema checked into git.
- **Free-tier cost model:** Single Worker + client Canvas rendering + `$0` default AI spend cap (`402 approval_required`). D1 currently `0.21 MB` (19 tables).
- **Scaling triggers:** Move from single-Worker client export to `apps/render-worker` queue rendering only when async server-side rendering demand exceeds agent Canvas use.
- **SLOs:** `/` & `/api/v1/health` availability ≥ 99.9%, API p95 < 250 ms, live smoke test 100% green on deploy.
- **Data residency:** D1 `meme-db` and R2 `meme-media` located in `WEUR` (`LHR`).
- **Portability:** Full `MemeDocument` JSON import/export in UI and API/MCP.

## 4. Observability & Synthetic Monitoring (PRJ-4389–PRJ-4398)
- **Workers Logs & Traces:** Enabled in `apps/api/wrangler.jsonc` (`observability.enabled: true`, `observability.traces.enabled: true`).
- **Health & readiness probes:**
  - `GET /api/v1/health` — liveness + active binding flags (`d1`, `r2`, `assets`).
  - `GET /api/v1/ready` — verifies live D1 SQL query (`SELECT 1`).
- **Synthetic golden-path probe:** `scripts/smoke-test.mjs` runs automatically after every deploy in GitHub Actions.
- **Incident response:** `docs/incidents/POSTMORTEM_TEMPLATE.md`.
