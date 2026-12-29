# REST API v1 Capability Matrix

> Source of truth for `slice-f` (`PRJ-4770`–`4784`, `PRJ-4805`, `PRJ-4807`, `PRJ-4827`–`4832`).
> Contract helpers live in [`apps/api/src/lib/rest-v1-spec.ts`](../../apps/api/src/lib/rest-v1-spec.ts) and verified against live routes in [`apps/api/src/index.ts`](../../apps/api/src/index.ts).

## Status Legend

- **Live** — Mounted directly in `apps/api/src/index.ts` and serving traffic on the Worker.
- **Contract-helper-backed** — Contract, validation, envelope, quota, job store, or catalog specification implemented and unit-tested in `apps/api/src/lib/rest-v1-spec.ts`, ready to mount without breaking existing routes.

## Envelope, Caching & Diagnostics Contracts

| Concern | Helper / Symbol | Tickets | Notes |
|---------|----------------|---------|-------|
| Success envelope | `okEnvelope(data, meta?)` | PRJ-4770, PRJ-4827 | Canonical `{ ok: true, data, meta: { apiVersion: "v1", timestamp, requestId? } }` |
| Error envelope | `errorEnvelope(code, message, options?)` | PRJ-4770, PRJ-4827 | Canonical `{ ok: false, error: { code, message, status, retryable, hint?, details?, docsUrl? }, meta }` |
| Rate-limit headers & 429 | `rateLimitHeaders`, `rateLimit429Payload` | PRJ-4827 | Matches `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After` from `rate-limiter.ts` |
| Weak ETag | `buildWeakEtag(payload)` | PRJ-4828 | Deterministic edge-safe `W/"<16-hex>"` (canonicalized JSON keys, zero Node deps) |
| Daily quotas | `DailyQuotaTracker` | PRJ-4829 | Per-key UTC daily `renders` & `aiCalls` limits, usage snapshots, reset |
| Async jobs | `InMemoryAsyncJobStore` | PRJ-4830 | Enqueue `render`/`batch`/`export`/`ai_caption`, priority (`high > normal > low`), FIFO ties, idempotency, cancel |
| Auth diagnostics | `buildAuthDiagnostics` | PRJ-4805 | Safe 401/403 payload for `GET /api/v1/auth/me` (never leaks raw tokens/hashes) |
| Bulk validation | `validateBulkOperation` | PRJ-4784 | Bounded `multi_get`, `delete`, `tag`, `visibility` capped at `MAX_BULK_ITEMS = 50` |
| Observability | `buildObservabilitySnapshot` | PRJ-4832 | Request count, p50/p95/p99/avg latency, 5xx error rate, alert status & severity (reuses `ops-signals.ts`) |

## Endpoint Matrix

| Domain | Method | Path | Status | Auth | Bucket | Tickets |
|--------|--------|------|--------|------|--------|---------|
| Templates | `GET` | `/api/v1/templates` | Live | Public | `read` | PRJ-4770, PRJ-4771 |
| Templates | `GET` | `/api/v1/templates/:id` | Live | Public | `read` | PRJ-4771 |
| Create | `POST` | `/api/v1/memes/validate` | Live | Public | `write` | PRJ-4772 |
| Create | `POST` | `/api/v1/memes` | Live | Optional | `write` | PRJ-4772 |
| Create | `POST` | `/api/v1/posts` | Live | Optional | `write` | PRJ-4772 |
| Render | `POST` | `/api/v1/posts/render` | Live | Public | `render` | PRJ-4773 |
| Render | `POST` | `/api/v1/memes/:slug/render` | Contract-helper-backed | Optional | `render` | PRJ-4773, PRJ-4830 |
| One-shot Render | `POST` | `/api/v1/render` | Contract-helper-backed | Optional | `render` | PRJ-4774 |
| CRUD | `GET` | `/api/v1/memes` | Live | Public | `read` | PRJ-4775, PRJ-4780 |
| CRUD | `GET` | `/api/v1/memes/:slug` | Live | Public | `read` | PRJ-4775 |
| CRUD | `PATCH` | `/api/v1/memes/:slug` | Contract-helper-backed | Session/Key | `write` | PRJ-4775 |
| CRUD | `DELETE` | `/api/v1/memes/:slug` | Live | Session/Key | `write` | PRJ-4775 |
| Uploads | `PUT` | `/api/v1/memes/:slug/image` | Live | Optional | `render` | PRJ-4776 |
| Uploads | `POST` | `/api/v1/uploads` | Contract-helper-backed | Session/Key | `write` | PRJ-4776 |
| Uploads / CDN | `GET` | `/cdn/*` | Live | Public | `read` | PRJ-4776, PRJ-4828 |
| Custom Templates | `GET` | `/api/v1/template-requests` | Live | Public | `read` | PRJ-4777 |
| Custom Templates | `POST` | `/api/v1/template-requests` | Live | Optional | `write` | PRJ-4777 |
| Custom Templates | `POST` | `/api/v1/template-requests/:id/vote` | Live | Optional | `write` | PRJ-4777 |
| Custom Templates | `POST` | `/api/v1/templates/custom` | Contract-helper-backed | Session/Key | `write` | PRJ-4777 |
| Custom Templates | `DELETE` | `/api/v1/templates/custom/:id` | Contract-helper-backed | Session/Key | `write` | PRJ-4777 |
| AI Captions | `POST` | `/api/v1/captions/check` | Live | Public | `write` | PRJ-4778 |
| AI Captions | `POST` | `/api/v1/captions/generate-lore` | Live | Public | `render` | PRJ-4778 |
| AI Captions | `POST` | `/api/v1/ai/estimate` | Live | Public | `write` | PRJ-4779 |
| AI Captions | `POST` | `/api/v1/ai/generate` | Live | Optional | `render` | PRJ-4779, PRJ-4829 |
| AI Captions | `POST` | `/api/v1/ai/rewrite` | Contract-helper-backed | Session/Key | `render` | PRJ-4779, PRJ-4829 |
| Gallery | `GET` | `/api/v1/gallery` | Contract-helper-backed | Public | `read` | PRJ-4780 |
| Social | `POST` | `/api/v1/memes/:slug/reactions` | Contract-helper-backed | Session/Key | `write` | PRJ-4781 |
| Social | `POST` | `/api/v1/memes/:slug/remix` | Contract-helper-backed | Session/Key | `write` | PRJ-4781 |
| Social / Safety | `POST` | `/api/v1/moderation/reports` | Live | Optional | `write` | PRJ-4781 |
| Social / Safety | `GET` | `/api/v1/moderation/reports` | Live | Admin | `read` | PRJ-4781 |
| Collections | `GET` | `/api/v1/collections` | Contract-helper-backed | Optional | `read` | PRJ-4782 |
| Collections | `POST` | `/api/v1/collections` | Contract-helper-backed | Session/Key | `write` | PRJ-4782 |
| Collections | `PATCH` | `/api/v1/collections/:id/items` | Contract-helper-backed | Session/Key | `write` | PRJ-4782 |
| Share | `GET` | `/m/:slug` | Live | Public | `read` | PRJ-4783 |
| Share | `GET` | `/api/v1/oembed` | Live | Public | `read` | PRJ-4783 |
| Share | `POST` | `/api/v1/memes/:slug/share` | Contract-helper-backed | Optional | `write` | PRJ-4783 |
| Bulk | `POST` | `/api/v1/memes/bulk` | Contract-helper-backed | Session/Key | `write` | PRJ-4784 |
| Async Jobs | `POST` | `/api/v1/jobs` | Contract-helper-backed | Session/Key | `render` | PRJ-4830 |
| Async Jobs | `GET` | `/api/v1/jobs/:id` | Contract-helper-backed | Session/Key | `read` | PRJ-4830 |
| Async Jobs | `DELETE` | `/api/v1/jobs/:id` | Contract-helper-backed | Session/Key | `write` | PRJ-4830 |
| Auth | `GET` | `/api/v1/auth/me` | Live | Optional | `read` | PRJ-4805, PRJ-4807 |
| Auth | `GET` | `/api/v1/auth/api-keys` | Live | Session/Key | `read` | PRJ-4805, PRJ-4807 |
| Auth | `POST` | `/api/v1/auth/api-keys` | Live | Session/Key | `auth` | PRJ-4807 |
| Auth | `DELETE` | `/api/v1/auth/api-keys/:id` | Live | Session/Key | `auth` | PRJ-4807 |
| Quotas | `GET` | `/api/v1/usage` | Contract-helper-backed | Session/Key | `read` | PRJ-4829 |
| Observability | `GET` | `/api/v1/health` | Live | Public | `read` | PRJ-4831, PRJ-4832 |
| Observability | `GET` | `/api/v1/ready` | Live | Public | `read` | PRJ-4831, PRJ-4832 |
| Observability | `GET` | `/api/v1/stats` | Live | Public | `read` | PRJ-4832 |
| Observability | `GET` | `/api/v1/openapi.json` | Live | Public | `read` | PRJ-4770, PRJ-4831 |
| Observability | `GET` | `/api/v1/admin/overview` | Live | Admin | `read` | PRJ-4832 |

## Other Live Routes in `apps/api/src/index.ts` (Outside `REST_ENDPOINT_CATALOG`)

For completeness, the Worker also mounts:

- Auth lifecycle: `GET /api/v1/auth/config`, `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`
- Growth / IG / MCP: `POST /api/v1/ig/dry-run`, `GET /api/v1/mcp/tools`, `POST /api/v1/mcp`
- Flags / Telemetry / Analytics / Admin: `GET /api/v1/flags`, `POST /api/v1/telemetry`, `POST /api/v1/analytics/events`, `POST /api/v1/admin/flags/:key`, `GET /api/v1/admin/audit`
- Crawler / Discovery: `GET /llms.txt`, `GET /robots.txt`, `GET /sitemap.xml`

## Verification

- Unit tests: `npx vitest run apps/api/src/lib/rest-v1-spec.test.ts`
- Type check: `npm --workspace @meme/api exec -- tsc --noEmit --singleThreaded`
