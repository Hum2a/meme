import { describe, expect, it } from "vitest";
import {
  ASYNC_JOB_PRIORITY_RANK,
  DEFAULT_DAILY_QUOTA_LIMITS,
  DailyQuotaTracker,
  InMemoryAsyncJobStore,
  MAX_BULK_ITEMS,
  REST_ENDPOINT_CATALOG,
  buildAuthDiagnostics,
  buildObservabilitySnapshot,
  buildWeakEtag,
  errorEnvelope,
  getCatalogSummary,
  getEndpointsByDomain,
  okEnvelope,
  rateLimit429Payload,
  rateLimitHeaders,
  validateBulkOperation,
  type RestEndpointDomain,
} from "./rest-v1-spec";

describe("rest-v1-spec (slice-f)", () => {
  describe("envelope, error, rate-limit & ETag builders", () => {
    it("builds canonical okEnvelope with meta", () => {
      const env = okEnvelope(
        { id: "m_1", slug: "friday-deploy" },
        { requestId: "req_123", timestamp: "2026-12-29T18:00:00.000Z", cached: true }
      );
      expect(env).toEqual({
        ok: true,
        data: { id: "m_1", slug: "friday-deploy" },
        meta: {
          apiVersion: "v1",
          requestId: "req_123",
          timestamp: "2026-12-29T18:00:00.000Z",
          cached: true,
        },
      });
    });

    it("builds canonical errorEnvelope and infers retryable for 429/503", () => {
      const err400 = errorEnvelope("invalid_input", "Bad payload", {
        status: 400,
        hint: "Check required fields.",
        timestamp: "2026-12-29T18:00:00.000Z",
      });
      expect(err400.ok).toBe(false);
      expect(err400.error.retryable).toBe(false);
      expect(err400.error.status).toBe(400);
      expect(err400.error.hint).toBe("Check required fields.");

      const err503 = errorEnvelope("db_not_configured", "D1 unavailable", {
        status: 503,
        requestId: "req_503",
      });
      expect(err503.error.retryable).toBe(true);
      expect(err503.meta.requestId).toBe("req_503");
    });

    it("formats rateLimitHeaders with optional Retry-After", () => {
      expect(
        rateLimitHeaders({ limit: 80, remaining: 79, resetSeconds: 12 })
      ).toEqual({
        "RateLimit-Limit": "80",
        "RateLimit-Remaining": "79",
        "RateLimit-Reset": "12",
      });

      expect(
        rateLimitHeaders({
          limit: 20,
          remaining: 0,
          resetSeconds: 45.2,
          retryAfterSeconds: 44.1,
        })
      ).toEqual({
        "RateLimit-Limit": "20",
        "RateLimit-Remaining": "0",
        "RateLimit-Reset": "46",
        "Retry-After": "45",
      });
    });

    it("builds canonical 429 rateLimit429Payload", () => {
      const payload = rateLimit429Payload({
        bucket: "render",
        limit: 20,
        resetSeconds: 30,
        retryAfterSeconds: 15,
        requestId: "req_429",
        timestamp: "2026-12-29T18:00:00.000Z",
      });
      expect(payload.ok).toBe(false);
      expect(payload.error.code).toBe("rate_limit_exceeded");
      expect(payload.error.status).toBe(429);
      expect(payload.error.retryable).toBe(true);
      expect(payload.bucket).toBe("render");
      expect(payload.limit).toBe(20);
      expect(payload.retryAfterSeconds).toBe(15);
      expect(payload.meta.requestId).toBe("req_429");
    });

    it("builds deterministic weak ETags independent of object key order", () => {
      const e1 = buildWeakEtag({ b: 2, a: 1, nested: { z: true, y: "hi" } });
      const e2 = buildWeakEtag({ a: 1, b: 2, nested: { y: "hi", z: true } });
      const e3 = buildWeakEtag({ a: 1, b: 3, nested: { y: "hi", z: true } });
      expect(e1).toMatch(/^W\/"[0-9a-f]{16}"$/);
      expect(e1).toBe(e2);
      expect(e1).not.toBe(e3);
      expect(buildWeakEtag(new Uint8Array([1, 2, 3]))).toMatch(/^W\/"[0-9a-f]{16}"$/);
    });
  });

  describe("InMemoryAsyncJobStore (PRJ-4830)", () => {
    it("enqueues, orders by priority then FIFO, completes, and respects idempotencyKey", () => {
      const store = new InMemoryAsyncJobStore<{ slug: string }, { url: string }>();
      const base = Date.UTC(2026, 11, 29, 18, 0, 0);

      const low = store.enqueue({
        kind: "batch",
        priority: "low",
        payload: { slug: "low-1" },
        now: base,
      });
      const normal1 = store.enqueue({
        kind: "render",
        priority: "normal",
        payload: { slug: "norm-1" },
        idempotencyKey: "idem-norm-1",
        now: base + 1,
      });
      const normalDup = store.enqueue({
        kind: "render",
        priority: "high",
        payload: { slug: "norm-1-dup" },
        idempotencyKey: "idem-norm-1",
        now: base + 2,
      });
      const high = store.enqueue({
        kind: "render",
        priority: "high",
        payload: { slug: "high-1" },
        now: base + 3,
      });
      const normal2 = store.enqueue({
        kind: "export",
        priority: "normal",
        payload: { slug: "norm-2" },
        now: base + 4,
      });

      expect(normalDup.id).toBe(normal1.id);
      expect(store.size).toBe(4);
      expect(ASYNC_JOB_PRIORITY_RANK.high).toBeLessThan(ASYNC_JOB_PRIORITY_RANK.normal);

      expect(store.list().map((j) => j.id)).toEqual([
        high.id,
        normal1.id,
        normal2.id,
        low.id,
      ]);

      const next1 = store.dequeueNext(base + 10);
      expect(next1?.id).toBe(high.id);
      expect(next1?.status).toBe("running");

      const done = store.complete(high.id, { url: "https://cdn/high-1.png" }, base + 20);
      expect(done?.status).toBe("succeeded");
      expect(done?.result).toEqual({ url: "https://cdn/high-1.png" });

      expect(store.dequeueNext(base + 30)?.id).toBe(normal1.id);
    });

    it("cancels queued/running jobs and refuses to cancel terminal or missing jobs", () => {
      const store = new InMemoryAsyncJobStore<{ slug: string }>();
      const j = store.enqueue({ kind: "batch", payload: { slug: "a" } });

      expect(store.cancel("missing").reason).toBe("not_found");

      const cancelled = store.cancel(j.id, "user_aborted");
      expect(cancelled.ok).toBe(true);
      expect(store.getStatus(j.id)?.status).toBe("cancelled");
      expect(store.getStatus(j.id)?.cancelReason).toBe("user_aborted");

      expect(store.cancel(j.id).reason).toBe("already_terminal");
      expect(store.dequeueNext()).toBeNull();
    });

    it("marks a job failed cleanly", () => {
      const store = new InMemoryAsyncJobStore();
      const j = store.enqueue({ kind: "ai_caption", payload: { prompt: "hi" } });
      const failed = store.fail(j.id, "provider_timeout");
      expect(failed?.status).toBe("failed");
      expect(failed?.error).toBe("provider_timeout");
    });
  });

  describe("DailyQuotaTracker (PRJ-4829)", () => {
    it("enforces per-key daily renders and aiCalls limits and rolls over at UTC midnight", () => {
      const tracker = new DailyQuotaTracker({ renders: 2, aiCalls: 1 });
      const day1 = Date.UTC(2026, 11, 29, 23, 0, 0);
      const day2 = Date.UTC(2026, 11, 30, 0, 1, 0);

      expect(DEFAULT_DAILY_QUOTA_LIMITS.renders).toBeGreaterThan(0);

      expect(tracker.consume("key_a", "renders", 1, day1).allowed).toBe(true);
      expect(tracker.consume("key_a", "renders", 1, day1).allowed).toBe(true);
      const blocked = tracker.consume("key_a", "renders", 1, day1);
      expect(blocked.allowed).toBe(false);
      expect(blocked.remaining).toBe(0);
      expect(blocked.retryAfterSeconds).toBe(3600);

      // Separate key is independent.
      expect(tracker.consume("key_b", "renders", 1, day1).allowed).toBe(true);

      // AI calls tracked independently.
      expect(tracker.consume("key_a", "aiCalls", 1, day1).allowed).toBe(true);
      expect(tracker.consume("key_a", "aiCalls", 1, day1).allowed).toBe(false);

      const snap1 = tracker.getUsage("key_a", day1);
      expect(snap1.day).toBe("2026-12-29");
      expect(snap1.renders).toEqual({ used: 2, limit: 2, remaining: 0 });
      expect(snap1.aiCalls).toEqual({ used: 1, limit: 1, remaining: 0 });

      // Next UTC day resets usage automatically.
      const snap2 = tracker.getUsage("key_a", day2);
      expect(snap2.day).toBe("2026-12-30");
      expect(snap2.renders).toEqual({ used: 0, limit: 2, remaining: 2 });
    });

    it("supports custom per-key overrides and manual reset", () => {
      const tracker = new DailyQuotaTracker({ renders: 5, aiCalls: 2 });
      tracker.setLimits("key_pro", { renders: 100 });
      const now = Date.UTC(2026, 11, 29, 12, 0, 0);

      tracker.consume("key_pro", "renders", 10, now);
      expect(tracker.getUsage("key_pro", now).renders).toEqual({
        used: 10,
        limit: 100,
        remaining: 90,
      });

      tracker.reset("key_pro");
      expect(tracker.getUsage("key_pro", now).renders.used).toBe(0);
    });
  });

  describe("buildAuthDiagnostics (PRJ-4805)", () => {
    it("produces safe 401 diagnostics and masks long key prefixes", () => {
      const diag = buildAuthDiagnostics({
        status: 401,
        reason: "invalid_token",
        keyPrefix: "meme_secret_should_be_truncated",
        requestId: "req_auth_1",
        timestamp: "2026-12-29T18:00:00.000Z",
      });
      expect(diag.ok).toBe(false);
      expect(diag.authenticated).toBe(false);
      expect(diag.status).toBe(401);
      expect(diag.code).toBe("invalid_token");
      expect(diag.keyPrefix).toBe("meme_secret_...");
      expect(diag.meta.requestId).toBe("req_auth_1");
    });

    it("reports missing scopes for 403 missing_scope and honors wildcard", () => {
      const missing = buildAuthDiagnostics({
        status: 403,
        reason: "missing_scope",
        requiredScopes: ["memes:write", "queue:write"],
        providedScopes: ["memes:read", "memes:write"],
      });
      expect(missing.missingScopes).toEqual(["queue:write"]);
      expect(missing.fix).toContain("queue:write");

      const wildcard = buildAuthDiagnostics({
        status: 403,
        reason: "missing_scope",
        requiredScopes: ["memes:write"],
        providedScopes: ["*"],
      });
      expect(wildcard.missingScopes).toEqual([]);
    });
  });

  describe("validateBulkOperation (PRJ-4784)", () => {
    it("validates bounded multi_get/delete/tag/visibility and deduplicates IDs", () => {
      const multi = validateBulkOperation({
        operation: "multi_get",
        ids: ["meme-1", " meme-2 ", "meme-1"],
      });
      expect(multi.ok).toBe(true);
      if (multi.ok) {
        expect(multi.normalizedIds).toEqual(["meme-1", "meme-2"]);
        expect(multi.duplicateCount).toBe(1);
        expect(multi.count).toBe(2);
      }

      const tag = validateBulkOperation({
        operation: "tag",
        ids: ["m1"],
        tags: ["Tech", "tech", " Friday "],
      });
      expect(tag.ok).toBe(true);
      if (tag.ok) {
        expect(tag.tags).toEqual(["tech", "friday"]);
      }

      const vis = validateBulkOperation({
        operation: "visibility",
        ids: ["m1"],
        visibility: "unlisted",
      });
      expect(vis.ok).toBe(true);
      if (vis.ok) {
        expect(vis.visibility).toBe("unlisted");
      }
    });

    it("rejects empty batches, >50 items, bad operations, and invalid params", () => {
      expect(MAX_BULK_ITEMS).toBe(50);

      const empty = validateBulkOperation({ operation: "delete", ids: [] });
      expect(empty.ok).toBe(false);
      if (!empty.ok) expect(empty.code).toBe("empty_batch");

      const tooMany = validateBulkOperation({
        operation: "multi_get",
        ids: Array.from({ length: 51 }, (_, i) => `meme-${i}`),
      });
      expect(tooMany.ok).toBe(false);
      if (!tooMany.ok) expect(tooMany.code).toBe("batch_limit_exceeded");

      const badOp = validateBulkOperation({ operation: "purge", ids: ["m1"] });
      expect(badOp.ok).toBe(false);
      if (!badOp.ok) expect(badOp.code).toBe("invalid_operation");

      const badVis = validateBulkOperation({
        operation: "visibility",
        ids: ["m1"],
        visibility: "secret",
      });
      expect(badVis.ok).toBe(false);
      if (!badVis.ok) expect(badVis.code).toBe("invalid_params");
    });
  });

  describe("buildObservabilitySnapshot (PRJ-4832)", () => {
    it("computes healthy metrics accurately", () => {
      const snap = buildObservabilitySnapshot({
        windowLabel: "last_15m",
        generatedAt: "2026-12-29T18:00:00.000Z",
        samples: [
          { latencyMs: 10, status: 200 },
          { latencyMs: 20, status: 200 },
          { latencyMs: 30, status: 201 },
          { latencyMs: 40, status: 404 },
          { latencyMs: 50, status: 200 },
        ],
      });
      expect(snap.requestCount).toBe(5);
      expect(snap.errorCount).toBe(0);
      expect(snap.errorRate).toBe(0);
      expect(snap.avgMs).toBe(30);
      expect(snap.p50Ms).toBe(30);
      expect(snap.p95Ms).toBe(50);
      expect(snap.p99Ms).toBe(50);
      expect(snap.alertStatus).toBe("ok");
      expect(snap.alerts).toEqual([]);
      expect(snap.statusBreakdown).toEqual({ "2xx": 4, "4xx": 1 });
    });

    it("triggers critical alerts on high error rate and tail latency", () => {
      const snap = buildObservabilitySnapshot({
        quotaHitRatePct: 85,
        samples: [
          { latencyMs: 100, status: 200 },
          { latencyMs: 2500, status: 500 },
          { latencyMs: 5500, status: 503 },
        ],
      });
      expect(snap.errorCount).toBe(2);
      expect(snap.alertStatus).toBe("critical");
      expect(snap.alertSeverity).toBe("page");
      expect(snap.alerts.some((a) => a.metric === "error_rate" && a.severity === "critical")).toBe(true);
      expect(snap.alerts.some((a) => a.metric === "p95_latency" && a.severity === "critical")).toBe(true);
      expect(snap.alerts.some((a) => a.metric === "p99_latency" && a.severity === "critical")).toBe(true);
      expect(snap.alerts.some((a) => a.metric === "quota_hit_rate" && a.severity === "warning")).toBe(true);
    });
  });

  describe("REST_ENDPOINT_CATALOG", () => {
    it("covers every required REST domain with valid metadata", () => {
      const requiredDomains: RestEndpointDomain[] = [
        "templates",
        "create",
        "render",
        "one_shot_render",
        "crud",
        "uploads",
        "custom_templates",
        "ai_captions",
        "gallery",
        "social",
        "collections",
        "share",
        "bulk",
        "async_jobs",
        "auth",
        "observability",
      ];

      const ids = new Set<string>();
      for (const ep of REST_ENDPOINT_CATALOG) {
        expect(ids.has(ep.id)).toBe(false);
        ids.add(ep.id);
        expect(ep.path.startsWith("/")).toBe(true);
        expect(["live", "contract_helper"]).toContain(ep.status);
        expect(ep.tickets.length).toBeGreaterThan(0);
      }

      for (const domain of requiredDomains) {
        expect(getEndpointsByDomain(domain).length).toBeGreaterThan(0);
      }

      const summary = getCatalogSummary();
      expect(summary.total).toBe(REST_ENDPOINT_CATALOG.length);
      expect(summary.live).toBeGreaterThan(0);
      expect(summary.contractHelper).toBeGreaterThan(0);
      expect(summary.live + summary.contractHelper).toBe(summary.total);
    });
  });
});
