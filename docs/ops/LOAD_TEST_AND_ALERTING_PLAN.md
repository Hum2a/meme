# Load Testing, Alerting & Abuse Analytics Plan

Covers **PRJ-4384** (load & soak testing), **PRJ-4391** (error tracking & alerting thresholds), and **PRJ-4395** (audit & abuse analytics anomaly detection) for `@meme/api` running on Cloudflare Workers (free-tier compatible defaults).

---

## 1. Load & Soak Testing Plan (PRJ-4384)

### Target Endpoints

| Endpoint | Method | Auth | Rate-Limit Bucket | Smoke Profile | Peak Profile | Soak Profile |
| --- | --- | --- | --- | --- | --- | --- |
| `/api/v1/health` | `GET` | None | Exempt | 5 RPS, 1 min | 50 RPS, 5 min | 10 RPS, 30 min |
| `/api/v1/templates` | `GET` | None | `read` | 5 RPS, 1 min | 40 RPS, 5 min | 10 RPS, 30 min |
| `/api/v1/memes` | `POST` | Session / API key | `write` | 2 RPS, 1 min | 15 RPS, 5 min | 5 RPS, 30 min |
| `/api/v1/mcp` | `POST` | API key (`meme_*`) | `write` | 2 RPS, 1 min | 20 RPS, 5 min | 5 RPS, 30 min |

### Pass / Fail SLO Targets

- **Availability:** 5xx rate `< 0.5%` under peak load; `< 0.1%` during soak.
- **Latency (edge-to-origin):**
  - `GET /api/v1/health`: p95 `< 50 ms`, p99 `< 150 ms`.
  - `GET /api/v1/templates`: p95 `< 150 ms`, p99 `< 350 ms`.
  - `POST /api/v1/memes`: p95 `< 300 ms`, p99 `< 600 ms`.
  - `POST /api/v1/mcp`: p95 `< 350 ms`, p99 `< 750 ms`.
- **Rate Limiting:** Verify excess anonymous traffic returns `429` with `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` headers while `/api/v1/health` stays `200`.
- **Memory & Isolate Health:** Zero unbounded map growth during 30-minute soak (confirm token bucket and signup velocity pruning keep memory flat).

### Execution Notes

1. Run smoke tests against local `wrangler dev` or staging before peak/soak runs.
2. Never run peak/soak profiles against production with unthrottled anonymous IPs or real user accounts.
3. For `POST /api/v1/memes` and `POST /api/v1/mcp`, use a dedicated staging test API key (`meme_*`) and clean up created records after the run.
4. Record tool output (e.g., `k6` or `autocannon` summary JSON), Worker CPU time, and D1 rows read/written per run.

---

## 2. Error Tracking & Alerting Thresholds (PRJ-4391)

### Structured Logging Signals

Emit structured JSON logs from Worker handlers with:
- `ts`, `level` (`info` | `warn` | `error`), `route`, `method`, `status`, `latencyMs`
- `principal` (`anon` | `session` | `api_key`) and truncated `keyPrefix` (never log raw tokens, cookies, or secrets)
- `requestId` (`cf-ray` header when present)

### Alert Thresholds

| Signal | Window | Warning | Critical | Action |
| --- | --- | --- | --- | --- |
| 5xx error rate (all `/api/v1/*`) | 5 min | `> 1%` (min 20 reqs) | `> 5%` (min 20 reqs) | Inspect Worker logs / recent deploy; roll back if regression |
| `/api/v1/health` failure | 1 min | 2 consecutive fails | 5 consecutive fails | Check Cloudflare status, D1/R2 bindings, and route health |
| p95 latency (`GET /api/v1/templates`) | 5 min | `> 400 ms` | `> 1000 ms` | Check D1 query plans and cold-start spikes |
| 429 rate-limit ratio | 5 min | `> 15%` of total traffic | `> 40%` of total traffic | Identify abusive IP/key prefixes; review Turnstile / tier caps |
| Auth failure spike (`401`/`403`) | 5 min | `> 25` events/min | `> 100` events/min | Check credential stuffing or leaked/revoked agent keys |
| Turnstile verification failures | 10 min | `> 30%` fail rate | `> 70%` fail rate | Confirm secret/sitekey match and Cloudflare Siteverify reachability |

### Error Tracking Integration

- Start with Cloudflare Workers Logs / Logpush (zero extra cost on free tier).
- Optionally forward unhandled exceptions (`status >= 500`) to Sentry via lightweight `fetch` reporter when `SENTRY_DSN` is configured; skip silently when unset.

---

## 3. Audit & Abuse Analytics Notes (PRJ-4395)

Helper module: [`apps/api/src/lib/abuse-guard.ts`](../../apps/api/src/lib/abuse-guard.ts)

### Implemented Guardrails

1. **Disposable email check (`isDisposableEmail`)** — blocks known temporary email domains (and subdomains) during signup before persisting accounts.
2. **Signup velocity limit (`checkSignupVelocity`)** — sliding-window per-IP cap (default: `5` attempts/hour) returning `{ allowed, count, retryAfterSeconds }`.
3. **Turnstile verifier (`verifyTurnstileToken`)** — skips cleanly when `TURNSTILE_SECRET_KEY` is unset (local dev / free tier), fails closed when the secret is configured and the token is missing, and verifies against Cloudflare Siteverify when both are present.
4. **Agent API key anomaly detector (`detectAgentKeyAnomaly`)** — inspects rolling event windows (default: `5 min`) and flags any `keyPrefix` with:
   - `high_error_ratio`: `>= 50%` of requests returning `401`/`403`/`429` (with at least `10` requests in window).
   - `burst_volume`: `>= 100` total requests in window.
   - `high_error_ratio_and_burst`: both conditions triggered simultaneously.

### Operational Response Playbook

- **Key flagged for `high_error_ratio`:** Check whether the client is using a revoked/expired key or hammering rate limits. Rotate or revoke if unauthorized.
- **Key flagged for `burst_volume`:** Confirm expected automation batch; otherwise tighten per-key rate limits or temporarily disable the key prefix.
- **High signup velocity + disposable domains:** Enable `TURNSTILE_SECRET_KEY` in Worker secrets so registration requires a valid Cloudflare Turnstile token.
- **Data retention:** Log only truncated `keyPrefix`, status code, and timestamp for anomaly detection; never persist raw API keys or plaintext emails in audit logs.
