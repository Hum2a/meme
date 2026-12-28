# ADR-0001: Rate-Limit Counter Store

- **Status:** Accepted (v1 default)
- **Date:** 2026-12-28
- **Tickets:** PRJ-4365, PRJ-4366
- **Related:** [0000-decision-log.md](./0000-decision-log.md) (#7 Cache/config, #9 Durable Objects)

## Context

`meme.humza.website` runs on a single Cloudflare Worker (`apps/api`) serving anonymous humans, authenticated session users, and automated MCP/REST agents (`Bearer meme_*`). We need tiered rate limiting with standard response headers (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After`) to protect authentication endpoints, write/render paths, and read APIs without violating the **free-tier / `$0` default spend** constraint or adding unnecessary latency.

Health and readiness probes (`/api/v1/health`, `/api/v1/ready`) must never be throttled.

## Options Considered

### Option A: In-Worker / Edge In-Memory Token Bucket (Chosen for v1)

Store token buckets in a module-scoped `Map` inside each Cloudflare Worker isolate, with automatic stale-entry cleanup when idle for a full window.

- **Pros:** Zero external bindings, `$0` cost, sub-millisecond check latency, no D1 write contention, works identically in local Vitest / Miniflare.
- **Cons:** Counters are scoped per isolate (eventually loose under heavy multi-POP distributed bursts) and reset on isolate eviction or deploy.

### Option B: Durable Objects per Principal/Bucket Key (v2 Upgrade Path)

Route rate-limit checks to a single-threaded Durable Object keyed by `{principal}:{id}:{bucket}` using strong consistency and in-memory/storage counters.

- **Pros:** Globally exact counts across all edge POPs, atomic token-bucket updates, no D1 write amplification, built-in alarms for cleanup.
- **Cons:** Extra Wrangler binding and DO class deployment, small per-request cross-region RPC latency, consumes DO request/duration quota.

### Option C: D1 Counter Rows (Rejected for Hot Path)

Persist sliding-window or fixed-window counters in SQLite via Cloudflare D1 on every API request.

- **Pros:** Durable across deploys, reuses existing D1 binding.
- **Cons:** Turns every read-only API call into a D1 write, adds measurable latency, exhausts free-tier daily row-write limits quickly, and risks lock contention under burst traffic.

## Trade-Off Summary

| Criterion | Option A (In-Memory) | Option B (Durable Objects) | Option C (D1 Rows) |
|---|---|---|---|
| Consistency | Per-isolate (loose) | Globally strong | Globally strong (high contention) |
| Added Latency | `< 0.1 ms` | `~5–30 ms` (nearest DO) | `~5–25 ms` (write lock) |
| Free-Tier Cost | `$0` (no bindings) | Quota-bound (DO requests) | High (write amplification) |
| Operational Complexity | Low | Medium (DO binding + class) | Low–Medium |
| Burst Protection | Good per-POP | Exact global | Poor under spike |

## Decision

Adopt **Option A (`InMemoryTokenBucketLimiter`)** for v1, encapsulated behind the `RateLimiter` interface in `apps/api/src/lib/rate-limiter.ts`. This delivers immediate protection against accidental loops, scraping, and auth brute-force at `$0` cost while keeping a clean seam for upgrading to **Option B (Durable Objects)** once global precision is warranted.

## Chosen Thresholds (v1 Conservative Free-Tier Defaults)

All windows are `60,000 ms` (1 minute). `api_key` principals receive higher bursts than `anon` callers.

| Principal Class | Key Basis | `auth` (strict) | `render` (moderate) | `write` (moderate) | `read` (generous) |
|---|---|---|---|---|---|
| `anon` | `cf-connecting-ip` / `x-forwarded-for` | 10 / min | 20 / min | 30 / min | 120 / min |
| `session` | SHA-256 prefix of `meme_session` cookie | 20 / min | 40 / min | 60 / min | 240 / min |
| `api_key` | SHA-256 prefix of `Bearer meme_*` token | 30 / min | 80 / min | 120 / min | 600 / min |

### Bucket Mapping

- **`auth`:** `/api/v1/auth/login`, `/api/v1/auth/register`, `/api/v1/auth/logout`, and mutating `/api/v1/auth/*` routes.
- **`render`:** `PUT /api/v1/memes/:slug/image`, `/api/v1/ai/generate`, `/api/v1/captions/generate-lore`, `/api/v1/ig/dry-run`.
- **`write`:** Remaining `POST` / `PUT` / `PATCH` / `DELETE` routes under `/api/v1/*` (including `/api/v1/mcp`).
- **`read`:** Remaining `GET` / `HEAD` / `OPTIONS` routes under `/api/v1/*`.
- **Exempt:** `/api/v1/health`, `/api/v1/ready`.

### Response Contract

Every non-exempt `/api/v1/*` response includes:

- `RateLimit-Limit`
- `RateLimit-Remaining`
- `RateLimit-Reset` (seconds until bucket reset / next available token)

When exhausted, the middleware returns HTTP `429`:

- Header: `Retry-After: <seconds>`
- Body: `{ "error": "rate_limit_exceeded", "bucket": "<bucket>", "retryAfterSeconds": <seconds> }`

## Exact Swap Path to Durable Objects (Option B)

When traffic justifies globally exact rate limiting (e.g., sustained multi-POP abuse or SLA-backed API keys):

1. **Add a Durable Object class** (e.g. `apps/api/src/lib/rate-limit-do.ts`):
   - Expose a `fetch` handler (or RPC method) that runs the same token-bucket math inside the DO's single thread and returns `RateLimitResult` JSON.
2. **Add a `DurableObjectRateLimiter` adapter** implementing `RateLimiter`:
   ```ts
   export class DurableObjectRateLimiter implements RateLimiter {
     constructor(private readonly ns: DurableObjectNamespace) {}

     async check(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
       const stub = this.ns.get(this.ns.idFromName(key));
       const res = await stub.fetch("https://rate-limiter/check", {
         method: "POST",
         body: JSON.stringify({ limit, windowMs, now }),
       });
       return res.json<RateLimitResult>();
     }
   }
   ```
3. **Declare the binding in `apps/api/wrangler.jsonc`** (`durable_objects.bindings` + migration entry).
4. **Swap the instance in `apps/api/src/index.ts`** (pass `new DurableObjectRateLimiter(c.env.RATE_LIMITER)` when bound, falling back to `InMemoryTokenBucketLimiter` locally).
5. **No route handlers or middleware logic change**, and existing tests remain valid.
