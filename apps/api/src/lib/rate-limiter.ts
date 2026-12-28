/**
 * Edge-safe rate limiting abstraction for @meme/api.
 *
 * Designed behind the `RateLimiter` interface so the v1 in-memory token bucket
 * can be swapped for Cloudflare Durable Objects (or KV) later without modifying
 * route handlers or middleware wiring.
 *
 * See: docs/adr/0001-rate-limit-store.md (PRJ-4365 / PRJ-4366)
 */

import type { MiddlewareHandler } from "hono";
import { parseCookie, SESSION_COOKIE_NAME, sha256Hex } from "./auth";

export type RateLimitPrincipal = "anon" | "session" | "api_key";

export type RateLimitBucket = "auth" | "render" | "write" | "read";

export interface RateLimitBucketConfig {
  /** Maximum requests (tokens) allowed per window. */
  limit: number;
  /** Window duration in milliseconds. */
  windowMs: number;
}

export interface RateLimitRule extends RateLimitBucketConfig {
  bucket: RateLimitBucket;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Unix timestamp (ms) when the bucket next has full capacity or a token. */
  resetAtMs: number;
  /** Seconds until reset for the `RateLimit-Reset` header. */
  resetSeconds: number;
  /** Seconds to wait before retrying (0 when allowed, >= 1 when throttled). */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(
    key: string,
    limit: number,
    windowMs: number,
    now?: number
  ): Promise<RateLimitResult> | RateLimitResult;
}

export type RateLimitTiersConfig = Record<
  RateLimitPrincipal,
  Record<RateLimitBucket, RateLimitBucketConfig>
>;

export type RateLimitOverrides = Partial<{
  [P in RateLimitPrincipal]: Partial<{
    [B in RateLimitBucket]: Partial<RateLimitBucketConfig>;
  }>;
}>;

export interface RateLimitMiddlewareOptions {
  /** Paths exempted from rate limiting (defaults to health & readiness endpoints). */
  exemptPaths?: readonly string[];
  /** Custom clock for deterministic testing. */
  now?: () => number;
}

export const DEFAULT_EXEMPT_PATHS = ["/api/v1/health", "/api/v1/ready"] as const;

/**
 * Conservative v1 free-tier rate-limit tiers.
 *
 * - `anon`: unauthenticated clients keyed by IP address.
 * - `session`: signed-in human users keyed by hashed session token.
 * - `api_key`: agent callers with Bearer `meme_*` keys (higher burst).
 */
export const RATE_LIMIT_TIERS: RateLimitTiersConfig = {
  anon: {
    auth: { limit: 10, windowMs: 60_000 },
    render: { limit: 20, windowMs: 60_000 },
    write: { limit: 30, windowMs: 60_000 },
    read: { limit: 120, windowMs: 60_000 },
  },
  session: {
    auth: { limit: 20, windowMs: 60_000 },
    render: { limit: 40, windowMs: 60_000 },
    write: { limit: 60, windowMs: 60_000 },
    read: { limit: 240, windowMs: 60_000 },
  },
  api_key: {
    auth: { limit: 30, windowMs: 60_000 },
    render: { limit: 80, windowMs: 60_000 },
    write: { limit: 120, windowMs: 60_000 },
    read: { limit: 600, windowMs: 60_000 },
  },
};

interface TokenBucketEntry {
  tokens: number;
  lastRefillMs: number;
  capacity: number;
  windowMs: number;
}

export interface InMemoryTokenBucketOptions {
  /** Minimum interval between automatic stale-entry sweeps (ms). */
  cleanupIntervalMs?: number;
  /** Sweep when map size reaches this threshold even before interval expires. */
  maxEntriesBeforeCleanup?: number;
}

/**
 * v1 per-isolate in-memory token bucket limiter.
 * Zero external bindings, zero latency overhead, automatic stale-entry cleanup.
 */
export class InMemoryTokenBucketLimiter implements RateLimiter {
  private readonly buckets = new Map<string, TokenBucketEntry>();
  private readonly cleanupIntervalMs: number;
  private readonly maxEntriesBeforeCleanup: number;
  private lastCleanupMs = 0;

  constructor(options: InMemoryTokenBucketOptions = {}) {
    this.cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
    this.maxEntriesBeforeCleanup = options.maxEntriesBeforeCleanup ?? 5_000;
  }

  get size(): number {
    return this.buckets.size;
  }

  prune(now = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.buckets) {
      // Once idle for at least one full window, the bucket would be completely refilled anyway.
      if (now - entry.lastRefillMs >= entry.windowMs) {
        this.buckets.delete(key);
        removed++;
      }
    }
    this.lastCleanupMs = now;
    return removed;
  }

  check(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now()
  ): RateLimitResult {
    if (
      now - this.lastCleanupMs >= this.cleanupIntervalMs ||
      this.buckets.size >= this.maxEntriesBeforeCleanup
    ) {
      this.prune(now);
    }

    const safeLimit = Math.max(1, limit);
    const safeWindowMs = Math.max(1, windowMs);
    const refillRatePerMs = safeLimit / safeWindowMs;

    let entry = this.buckets.get(key);
    if (!entry) {
      entry = {
        tokens: safeLimit,
        lastRefillMs: now,
        capacity: safeLimit,
        windowMs: safeWindowMs,
      };
      this.buckets.set(key, entry);
    } else {
      const elapsed = Math.max(0, now - entry.lastRefillMs);
      entry.tokens = Math.min(safeLimit, entry.tokens + elapsed * refillRatePerMs);
      entry.lastRefillMs = now;
      entry.capacity = safeLimit;
      entry.windowMs = safeWindowMs;
    }

    if (entry.tokens >= 1) {
      entry.tokens -= 1;
      const remaining = Math.floor(entry.tokens);
      const msToFull = Math.ceil((safeLimit - entry.tokens) / refillRatePerMs);
      return {
        allowed: true,
        limit: safeLimit,
        remaining,
        resetAtMs: now + msToFull,
        resetSeconds: Math.max(0, Math.ceil(msToFull / 1000)),
        retryAfterSeconds: 0,
      };
    }

    const msToNextToken = Math.ceil((1 - entry.tokens) / refillRatePerMs);
    const retryAfterSeconds = Math.max(1, Math.ceil(msToNextToken / 1000));
    return {
      allowed: false,
      limit: safeLimit,
      remaining: 0,
      resetAtMs: now + msToNextToken,
      resetSeconds: retryAfterSeconds,
      retryAfterSeconds,
    };
  }
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path;
}

export function classifyRouteBucket(method: string, path: string): RateLimitBucket {
  const m = method.toUpperCase();
  const p = normalizePath(path);

  // Strict auth bucket for login/register/logout and mutating auth endpoints.
  if (
    p === "/api/v1/auth/login" ||
    p === "/api/v1/auth/register" ||
    p === "/api/v1/auth/logout" ||
    (p.startsWith("/api/v1/auth") && m !== "GET" && m !== "HEAD" && m !== "OPTIONS")
  ) {
    return "auth";
  }

  // Moderate render bucket for image uploads, generation, and dry-run packaging.
  if (
    /^\/api\/v1\/memes\/[^/]+\/image$/.test(p) ||
    p === "/api/v1/ai/generate" ||
    p === "/api/v1/captions/generate-lore" ||
    p === "/api/v1/ig/dry-run"
  ) {
    return "render";
  }

  // Moderate write bucket for remaining mutating API calls (including MCP RPC).
  if (m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE") {
    return "write";
  }

  return "read";
}

export function resolveRateLimitRule(
  method: string,
  path: string,
  principal: RateLimitPrincipal,
  overrides?: RateLimitOverrides
): RateLimitRule {
  const bucket = classifyRouteBucket(method, path);
  const base = RATE_LIMIT_TIERS[principal][bucket];
  const override = overrides?.[principal]?.[bucket];

  return {
    bucket,
    limit: override?.limit ?? base.limit,
    windowMs: override?.windowMs ?? base.windowMs,
  };
}

interface PrincipalIdentity {
  principal: RateLimitPrincipal;
  id: string;
}

async function resolvePrincipalIdentity(
  authHeader: string | undefined,
  cookieHeader: string | undefined,
  cfConnectingIp: string | undefined,
  xForwardedFor: string | undefined
): Promise<PrincipalIdentity> {
  if (authHeader?.startsWith("Bearer meme_")) {
    const rawKey = authHeader.slice(7).trim();
    if (rawKey.length > 0) {
      const digest = await sha256Hex(rawKey);
      return { principal: "api_key", id: digest.slice(0, 16) };
    }
  }

  const sessionToken = parseCookie(cookieHeader, SESSION_COOKIE_NAME);
  if (sessionToken) {
    const digest = await sha256Hex(sessionToken);
    return { principal: "session", id: digest.slice(0, 16) };
  }

  const ip =
    cfConnectingIp?.trim() ||
    xForwardedFor?.split(",")[0]?.trim() ||
    "unknown";
  return { principal: "anon", id: ip };
}

/**
 * Hono middleware enforcing tiered rate limits on `/api/v1/*` routes.
 *
 * - Skips exempt paths (`/api/v1/health`, `/api/v1/ready` by default).
 * - Sets `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` on every API response.
 * - Returns HTTP `429` JSON with `Retry-After` header when exhausted.
 */
export function createRateLimitMiddleware(
  limiter: RateLimiter,
  overrides?: RateLimitOverrides,
  options?: RateLimitMiddlewareOptions
): MiddlewareHandler {
  const exemptSet = new Set(
    (options?.exemptPaths ?? DEFAULT_EXEMPT_PATHS).map(normalizePath)
  );
  const clock = options?.now ?? (() => Date.now());

  return async (c, next) => {
    const path = normalizePath(c.req.path);
    if (exemptSet.has(path)) {
      return next();
    }

    const identity = await resolvePrincipalIdentity(
      c.req.header("authorization"),
      c.req.header("cookie"),
      c.req.header("cf-connecting-ip"),
      c.req.header("x-forwarded-for")
    );

    const rule = resolveRateLimitRule(
      c.req.method,
      path,
      identity.principal,
      overrides
    );
    const key = `${identity.principal}:${identity.id}:${rule.bucket}`;
    const result = await limiter.check(key, rule.limit, rule.windowMs, clock());

    c.header("RateLimit-Limit", String(result.limit));
    c.header("RateLimit-Remaining", String(result.remaining));
    c.header("RateLimit-Reset", String(result.resetSeconds));

    if (!result.allowed) {
      c.header("Retry-After", String(result.retryAfterSeconds));
      return c.json(
        {
          error: "rate_limit_exceeded",
          bucket: rule.bucket,
          retryAfterSeconds: result.retryAfterSeconds,
        },
        429
      );
    }

    return next();
  };
}
