import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  InMemoryTokenBucketLimiter,
  RATE_LIMIT_TIERS,
  createRateLimitMiddleware,
  resolveRateLimitRule,
} from "./lib/rate-limiter";
import { app as mainApp } from "./index";

function createTestApp(
  limiter = new InMemoryTokenBucketLimiter(),
  overrides?: Parameters<typeof createRateLimitMiddleware>[1],
  options?: Parameters<typeof createRateLimitMiddleware>[2]
) {
  const testApp = new Hono();
  testApp.use("/api/v1/*", createRateLimitMiddleware(limiter, overrides, options));
  testApp.get("/api/v1/health", (c) => c.json({ ok: true }));
  testApp.get("/api/v1/ready", (c) => c.json({ ok: true }));
  testApp.post("/api/v1/auth/login", (c) => c.json({ ok: true }));
  testApp.post("/api/v1/memes/validate", (c) => c.json({ ok: true }));
  testApp.get("/api/v1/templates", (c) => c.json({ templates: [] }));
  return testApp;
}

describe("rate-limiter", () => {
  it("refills tokens over time and prunes stale buckets", () => {
    const limiter = new InMemoryTokenBucketLimiter({ cleanupIntervalMs: 1_000 });
    const t0 = 10_000;

    expect(limiter.check("ip:1:auth", 2, 10_000, t0).allowed).toBe(true);
    expect(limiter.check("ip:1:auth", 2, 10_000, t0).allowed).toBe(true);

    const blocked = limiter.check("ip:1:auth", 2, 10_000, t0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Halfway through the 10s window, 1 token has refilled (2 tokens / 10s).
    const refilled = limiter.check("ip:1:auth", 2, 10_000, t0 + 5_000);
    expect(refilled.allowed).toBe(true);

    // After a full idle window, stale entries are automatically pruned.
    expect(limiter.size).toBe(1);
    limiter.check("ip:2:read", 10, 10_000, t0 + 20_000);
    expect(limiter.size).toBe(1);
  });

  it("classifies routes into auth, render, write, and read buckets", () => {
    expect(resolveRateLimitRule("POST", "/api/v1/auth/login", "anon").bucket).toBe("auth");
    expect(resolveRateLimitRule("POST", "/api/v1/auth/register", "anon").bucket).toBe("auth");
    expect(resolveRateLimitRule("PUT", "/api/v1/memes/abc/image", "anon").bucket).toBe("render");
    expect(resolveRateLimitRule("POST", "/api/v1/ai/generate", "anon").bucket).toBe("render");
    expect(resolveRateLimitRule("POST", "/api/v1/memes", "anon").bucket).toBe("write");
    expect(resolveRateLimitRule("GET", "/api/v1/templates", "anon").bucket).toBe("read");
  });

  it("trips auth, write, and read buckets with 429, Retry-After, and RateLimit-* headers", async () => {
    let now = 1_000_000;
    const limiter = new InMemoryTokenBucketLimiter();
    const testApp = createTestApp(limiter, undefined, { now: () => now });
    const ipHeaders = { "cf-connecting-ip": "203.0.113.10" };

    // Auth bucket
    const authLimit = RATE_LIMIT_TIERS.anon.auth.limit;
    for (let i = 0; i < authLimit; i++) {
      const res = await testApp.request("/api/v1/auth/login", { method: "POST", headers: ipHeaders });
      expect(res.status).toBe(200);
      expect(res.headers.get("RateLimit-Limit")).toBe(String(authLimit));
      expect(res.headers.get("RateLimit-Remaining")).toBe(String(authLimit - 1 - i));
      expect(res.headers.get("RateLimit-Reset")).not.toBeNull();
    }
    const auth429 = await testApp.request("/api/v1/auth/login", { method: "POST", headers: ipHeaders });
    expect(auth429.status).toBe(429);
    expect(auth429.headers.get("Retry-After")).not.toBeNull();
    expect(auth429.headers.get("RateLimit-Remaining")).toBe("0");
    expect(await auth429.json()).toMatchObject({
      error: "rate_limit_exceeded",
      bucket: "auth",
    });

    // Write bucket
    const writeLimit = RATE_LIMIT_TIERS.anon.write.limit;
    for (let i = 0; i < writeLimit; i++) {
      const res = await testApp.request("/api/v1/memes/validate", { method: "POST", headers: ipHeaders });
      expect(res.status).toBe(200);
    }
    const write429 = await testApp.request("/api/v1/memes/validate", { method: "POST", headers: ipHeaders });
    expect(write429.status).toBe(429);
    expect(write429.headers.get("Retry-After")).not.toBeNull();
    expect(await write429.json()).toMatchObject({
      error: "rate_limit_exceeded",
      bucket: "write",
    });

    // Read bucket
    const readLimit = RATE_LIMIT_TIERS.anon.read.limit;
    for (let i = 0; i < readLimit; i++) {
      const res = await testApp.request("/api/v1/templates", { headers: ipHeaders });
      expect(res.status).toBe(200);
    }
    const read429 = await testApp.request("/api/v1/templates", { headers: ipHeaders });
    expect(read429.status).toBe(429);
    expect(read429.headers.get("Retry-After")).not.toBeNull();
    expect(await read429.json()).toMatchObject({
      error: "rate_limit_exceeded",
      bucket: "read",
    });
  });

  it("allows higher bursts for api_key principals than anon", async () => {
    const anonWrite = RATE_LIMIT_TIERS.anon.write.limit;
    const apiKeyWrite = RATE_LIMIT_TIERS.api_key.write.limit;
    expect(apiKeyWrite).toBeGreaterThan(anonWrite);

    const limiter = new InMemoryTokenBucketLimiter();
    const testApp = createTestApp(limiter, undefined, { now: () => 2_000_000 });
    const agentHeaders = {
      "cf-connecting-ip": "203.0.113.20",
      Authorization: "Bearer meme_testagentkey1234567890",
    };

    // Exceeds anon write limit, but api_key requests still succeed.
    for (let i = 0; i < anonWrite + 5; i++) {
      const res = await testApp.request("/api/v1/memes/validate", {
        method: "POST",
        headers: agentHeaders,
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("RateLimit-Limit")).toBe(String(apiKeyWrite));
    }
  });

  it("exempts /api/v1/health and /api/v1/ready from rate limiting", async () => {
    const testApp = createTestApp(
      new InMemoryTokenBucketLimiter(),
      { anon: { read: { limit: 1, windowMs: 60_000 } } },
      { now: () => 3_000_000 }
    );
    const headers = { "cf-connecting-ip": "203.0.113.30" };

    for (let i = 0; i < 5; i++) {
      expect((await testApp.request("/api/v1/health", { headers })).status).toBe(200);
      expect((await testApp.request("/api/v1/ready", { headers })).status).toBe(200);
    }

    // Normal read route still respects the override of 1.
    expect((await testApp.request("/api/v1/templates", { headers })).status).toBe(200);
    expect((await testApp.request("/api/v1/templates", { headers })).status).toBe(429);
  });

  it("applies config overrides immediately without changing middleware code", async () => {
    const testApp = createTestApp(
      new InMemoryTokenBucketLimiter(),
      { anon: { read: { limit: 2, windowMs: 60_000 } } },
      { now: () => 4_000_000 }
    );
    const headers = { "cf-connecting-ip": "203.0.113.40" };

    const r1 = await testApp.request("/api/v1/templates", { headers });
    expect(r1.status).toBe(200);
    expect(r1.headers.get("RateLimit-Limit")).toBe("2");
    expect(r1.headers.get("RateLimit-Remaining")).toBe("1");

    const r2 = await testApp.request("/api/v1/templates", { headers });
    expect(r2.status).toBe(200);
    expect(r2.headers.get("RateLimit-Remaining")).toBe("0");

    const r3 = await testApp.request("/api/v1/templates", { headers });
    expect(r3.status).toBe(429);
    expect(r3.headers.get("Retry-After")).not.toBeNull();
  });

  it("wires rate-limit headers into the main API app", async () => {
    const res = await mainApp.request("/api/v1/templates", {
      headers: { "cf-connecting-ip": "198.51.100.77" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("RateLimit-Limit")).toBe(String(RATE_LIMIT_TIERS.anon.read.limit));
    expect(res.headers.get("RateLimit-Remaining")).not.toBeNull();
    expect(res.headers.get("RateLimit-Reset")).not.toBeNull();
    // Preserves existing security headers.
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
