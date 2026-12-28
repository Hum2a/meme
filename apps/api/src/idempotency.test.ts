import { describe, expect, it } from "vitest";
import {
  DEFAULT_IDEMPOTENCY_TTL_MS,
  InMemoryIdempotencyStore,
  resolveEntitlements,
} from "./lib/idempotency";

describe("InMemoryIdempotencyStore", () => {
  it("defaults to a 24h TTL", () => {
    expect(DEFAULT_IDEMPOTENCY_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("returns miss before set and hit on duplicate Idempotency-Key", () => {
    let now = 1_000_000;
    const store = new InMemoryIdempotencyStore(undefined, () => now);

    expect(store.get("req-1")).toEqual({ hit: false });
    expect(store.get("   ")).toEqual({ hit: false });

    const stored = store.set("req-1", 201, { ok: true, id: "evt_1" });
    expect(stored).toEqual({
      key: "req-1",
      status: 201,
      body: { ok: true, id: "evt_1" },
      expiresAtMs: now + DEFAULT_IDEMPOTENCY_TTL_MS,
    });

    // Advance just before TTL expires
    now += DEFAULT_IDEMPOTENCY_TTL_MS - 1;
    expect(store.get("req-1")).toEqual({
      hit: true,
      status: 201,
      body: { ok: true, id: "evt_1" },
    });
    expect(store.size).toBe(1);
  });

  it("expires entries at TTL boundary and evicts them lazily on get", () => {
    let now = 5_000;
    const store = new InMemoryIdempotencyStore(1_000, () => now);

    store.set("k1", 200, { cached: true });
    expect(store.size).toBe(1);

    now = 5_999;
    expect(store.get("k1")).toEqual({
      hit: true,
      status: 200,
      body: { cached: true },
    });

    now = 6_000;
    expect(store.get("k1")).toEqual({ hit: false });
    expect(store.size).toBe(0);
  });

  it("prunes only expired entries and returns the evicted count", () => {
    let now = 0;
    const store = new InMemoryIdempotencyStore(1_000, () => now);

    store.set("old-1", 200, { n: 1 }, 1_000);
    store.set("old-2", 200, { n: 2 }, 2_000);
    store.set("fresh", 200, { n: 3 }, 5_000);
    expect(store.size).toBe(3);

    now = 2_500;
    expect(store.prune()).toBe(2);
    expect(store.size).toBe(1);
    expect(store.get("old-1")).toEqual({ hit: false });
    expect(store.get("old-2")).toEqual({ hit: false });
    expect(store.get("fresh")).toEqual({
      hit: true,
      status: 200,
      body: { n: 3 },
    });
  });

  it("rejects empty keys and invalid TTL values", () => {
    const store = new InMemoryIdempotencyStore();
    expect(() => store.set("  ", 200, {})).toThrow(RangeError);
    expect(() => store.set("k", 200, {}, 0)).toThrow(RangeError);
    expect(() => new InMemoryIdempotencyStore(-1)).toThrow(RangeError);
  });
});

describe("resolveEntitlements", () => {
  it("guarantees watermark-free export and meme creation on all plans with $0 default AI cap", () => {
    for (const plan of ["anonymous", "free", "pro"] as const) {
      const ent = resolveEntitlements(plan);
      expect(ent.plan).toBe(plan);
      expect(ent.watermarkFreeExport).toBe(true);
      expect(ent.canCreateMemes).toBe(true);
      expect(ent.aiSpendCapUsd).toBe(0);
    }
  });

  it("keeps aiSpendCapUsd at 0 unless aiSpendEnabled is explicitly true", () => {
    expect(
      resolveEntitlements("pro", { aiSpendCapUsd: 25 }).aiSpendCapUsd
    ).toBe(0);
    expect(
      resolveEntitlements("pro", { aiSpendEnabled: false, aiSpendCapUsd: 25 })
        .aiSpendCapUsd
    ).toBe(0);
    expect(
      resolveEntitlements("pro", { aiSpendEnabled: true, aiSpendCapUsd: 25 })
        .aiSpendCapUsd
    ).toBe(25);
    expect(
      resolveEntitlements("free", { aiSpendEnabled: true, aiSpendCapUsd: 5 })
        .aiSpendCapUsd
    ).toBe(5);
    expect(
      resolveEntitlements("pro", { aiSpendEnabled: true, aiSpendCapUsd: -10 })
        .aiSpendCapUsd
    ).toBe(0);
  });

  it("differentiates cloudSync and prioritySupport appropriately by plan", () => {
    expect(resolveEntitlements("anonymous")).toMatchObject({
      cloudSync: false,
      prioritySupport: false,
    });
    expect(resolveEntitlements("free")).toMatchObject({
      cloudSync: true,
      prioritySupport: false,
    });
    expect(resolveEntitlements("pro")).toMatchObject({
      cloudSync: true,
      prioritySupport: true,
    });
  });
});
