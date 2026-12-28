/**
 * In-memory idempotency store and billing plan entitlement resolver.
 *
 * Covers:
 * - PRJ-5238: Idempotent request caching for billing/mutation endpoints
 * - PRJ-5287: Plan entitlement guarantees (watermark-free creation/export on
 *   all plans, $0 AI spend cap unless explicitly enabled)
 *
 * Pure, edge-safe helpers with zero external dependencies.
 */

export const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface IdempotencyEntry<T = unknown> {
  key: string;
  status: number;
  body: T;
  expiresAtMs: number;
}

export type IdempotencyLookupResult<T = unknown> =
  | { hit: true; status: number; body: T }
  | { hit: false };

/**
 * In-memory TTL cache keyed by `Idempotency-Key`.
 *
 * Duplicate keys within their TTL return `{ hit: true, status, body }`.
 * Expired entries are evicted lazily on read and eagerly via `prune()`.
 */
export class InMemoryIdempotencyStore {
  private readonly entries = new Map<string, IdempotencyEntry>();
  private readonly defaultTtlMs: number;
  private readonly now: () => number;

  constructor(
    defaultTtlMs: number = DEFAULT_IDEMPOTENCY_TTL_MS,
    now: () => number = () => Date.now()
  ) {
    if (!Number.isFinite(defaultTtlMs) || defaultTtlMs <= 0) {
      throw new RangeError("defaultTtlMs must be a positive finite number");
    }
    this.defaultTtlMs = defaultTtlMs;
    this.now = now;
  }

  /**
   * Returns the number of currently stored entries (including not-yet-pruned expired ones).
   */
  get size(): number {
    return this.entries.size;
  }

  /**
   * Looks up a cached response for `key`.
   *
   * Returns `{ hit: true, status, body }` when present and unexpired, or
   * `{ hit: false }` when missing or expired (removing expired entries).
   */
  get<T = unknown>(key: string, nowMs: number = this.now()): IdempotencyLookupResult<T> {
    const normalizedKey = key.trim();
    if (!normalizedKey) {
      return { hit: false };
    }

    const entry = this.entries.get(normalizedKey);
    if (!entry) {
      return { hit: false };
    }

    if (nowMs >= entry.expiresAtMs) {
      this.entries.delete(normalizedKey);
      return { hit: false };
    }

    return {
      hit: true,
      status: entry.status,
      body: entry.body as T,
    };
  }

  /**
   * Stores a response under `key` with the given TTL (defaults to 24h).
   */
  set<T = unknown>(
    key: string,
    status: number,
    body: T,
    ttlMs: number = this.defaultTtlMs,
    nowMs: number = this.now()
  ): IdempotencyEntry<T> {
    const normalizedKey = key.trim();
    if (!normalizedKey) {
      throw new RangeError("Idempotency key must be a non-empty string");
    }
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new RangeError("ttlMs must be a positive finite number");
    }

    const entry: IdempotencyEntry<T> = {
      key: normalizedKey,
      status,
      body,
      expiresAtMs: nowMs + ttlMs,
    };

    this.entries.set(normalizedKey, entry);
    return { ...entry };
  }

  /**
   * Removes all expired entries as of `nowMs` and returns the count evicted.
   */
  prune(nowMs: number = this.now()): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (nowMs >= entry.expiresAtMs) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * Clears all entries from the store.
   */
  clear(): void {
    this.entries.clear();
  }
}

export type PlanTier = "anonymous" | "free" | "pro";

export interface ResolveEntitlementsOptions {
  /** Must be `true` to permit a non-zero AI spend cap. Defaults to `false`. */
  aiSpendEnabled?: boolean;
  /** Optional AI spend cap in USD, applied only when `aiSpendEnabled` is `true`. */
  aiSpendCapUsd?: number;
}

export interface PlanEntitlements {
  plan: PlanTier;
  watermarkFreeExport: true;
  canCreateMemes: true;
  aiSpendCapUsd: number;
  cloudSync: boolean;
  prioritySupport: boolean;
}

/**
 * Resolves effective feature entitlements for a billing plan.
 *
 * Guarantees across ALL plans (`anonymous`, `free`, `pro`):
 * - `watermarkFreeExport: true`
 * - `canCreateMemes: true`
 * - `aiSpendCapUsd: 0` unless `options.aiSpendEnabled === true`
 */
export function resolveEntitlements(
  plan: PlanTier,
  options: ResolveEntitlementsOptions = {}
): PlanEntitlements {
  const aiSpendCapUsd =
    options.aiSpendEnabled === true &&
    typeof options.aiSpendCapUsd === "number" &&
    Number.isFinite(options.aiSpendCapUsd) &&
    options.aiSpendCapUsd > 0
      ? options.aiSpendCapUsd
      : 0;

  switch (plan) {
    case "anonymous":
      return {
        plan: "anonymous",
        watermarkFreeExport: true,
        canCreateMemes: true,
        aiSpendCapUsd,
        cloudSync: false,
        prioritySupport: false,
      };
    case "free":
      return {
        plan: "free",
        watermarkFreeExport: true,
        canCreateMemes: true,
        aiSpendCapUsd,
        cloudSync: true,
        prioritySupport: false,
      };
    case "pro":
      return {
        plan: "pro",
        watermarkFreeExport: true,
        canCreateMemes: true,
        aiSpendCapUsd,
        cloudSync: true,
        prioritySupport: true,
      };
  }
}
