import { describe, expect, it } from "vitest";
import {
  buildWeeklyOpsDigest,
  computeGoldenSignals,
  routeAlertSeverity,
} from "./lib/ops-signals";

describe("computeGoldenSignals", () => {
  it("computes p50, p95, p99 percentiles, errorRatePct, and status", () => {
    const latencies = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100ms
    const result = computeGoldenSignals(latencies, 200, 1);

    expect(result).toEqual({
      p50Ms: 50,
      p95Ms: 95,
      p99Ms: 99,
      errorRatePct: 0.5,
      status: "healthy",
      totalRequests: 200,
      errorCount: 1,
    });
  });

  it("handles empty requests safely with zeros and healthy status", () => {
    expect(computeGoldenSignals([], 0, 0)).toEqual({
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      errorRatePct: 0,
      status: "healthy",
      totalRequests: 0,
      errorCount: 0,
    });

    expect(computeGoldenSignals([120, 240], 0, 3)).toEqual({
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      errorRatePct: 0,
      status: "healthy",
      totalRequests: 0,
      errorCount: 0,
    });
  });

  it("classifies degraded and critical thresholds", () => {
    const degraded = computeGoldenSignals([200, 900], 100, 1);
    expect(degraded.status).toBe("degraded");
    expect(degraded.p95Ms).toBe(900);

    const criticalByError = computeGoldenSignals([50, 100], 100, 5);
    expect(criticalByError.status).toBe("critical");
    expect(criticalByError.errorRatePct).toBe(5);

    const criticalByLatency = computeGoldenSignals([100, 2100], 100, 0);
    expect(criticalByLatency.status).toBe("critical");
  });

  it("filters non-finite or negative latency values and clamps errorCount", () => {
    const result = computeGoldenSignals([Number.NaN, -10, 40, 80, Number.POSITIVE_INFINITY], 2, 10);
    expect(result.p50Ms).toBe(40);
    expect(result.p95Ms).toBe(80);
    expect(result.errorCount).toBe(2);
    expect(result.errorRatePct).toBe(100);
  });
});

describe("routeAlertSeverity", () => {
  it("keeps quiet traffic at none and minor blips in digest for solo on-call noise control", () => {
    expect(
      routeAlertSeverity({ errorRatePct: 0.1, p95Ms: 250, quotaHitRatePct: 5 })
    ).toBe("none");

    expect(
      routeAlertSeverity({ errorRatePct: 0.6, p95Ms: 300, quotaHitRatePct: 0 })
    ).toBe("digest");

    expect(
      routeAlertSeverity({ errorRatePct: 0, p95Ms: 700, quotaHitRatePct: 30 })
    ).toBe("digest");
  });

  it("escalates sustained issues to email and severe outages to page", () => {
    expect(
      routeAlertSeverity({ errorRatePct: 2.5, p95Ms: 500, quotaHitRatePct: 0 })
    ).toBe("email");

    expect(
      routeAlertSeverity({ errorRatePct: 0.2, p95Ms: 1300, quotaHitRatePct: 85 })
    ).toBe("email");

    expect(
      routeAlertSeverity({ errorRatePct: 5, p95Ms: 300, quotaHitRatePct: 0 })
    ).toBe("page");

    expect(
      routeAlertSeverity({ errorRatePct: 0.1, p95Ms: 2500, quotaHitRatePct: 0 })
    ).toBe("page");
  });
});

describe("buildWeeklyOpsDigest", () => {
  it("produces structured JSON and concise markdown sorted by error count", () => {
    const signals = computeGoldenSignals([100, 200, 300, 400], 1000, 12);
    const digest = buildWeeklyOpsDigest({
      periodLabel: "2026-W52",
      signals,
      aiSpendUsd: 14.378,
      quotaHits: 42,
      topErrorEvents: [
        { event: "ig_rate_limit", count: 3 },
        { event: "gemini_timeout", count: 9 },
      ],
    });

    expect(digest.json).toEqual({
      periodLabel: "2026-W52",
      status: "degraded",
      p50Ms: 200,
      p95Ms: 400,
      p99Ms: 400,
      errorRatePct: 1.2,
      totalRequests: 1000,
      errorCount: 12,
      aiSpendUsd: 14.38,
      quotaHits: 42,
      topErrorEvents: [
        { event: "gemini_timeout", count: 9 },
        { event: "ig_rate_limit", count: 3 },
      ],
    });

    expect(digest.markdown).toContain("# Weekly Ops Digest — 2026-W52");
    expect(digest.markdown).toContain("**Status:** DEGRADED");
    expect(digest.markdown).toContain("- Requests: 1000 (12 errors, 1.2%)");
    expect(digest.markdown).toContain("- Latency: p50 200ms | p95 400ms | p99 400ms");
    expect(digest.markdown).toContain("- AI Spend: $14.38");
    expect(digest.markdown).toContain("- Quota Hits: 42");
    expect(digest.markdown.indexOf("gemini_timeout")).toBeLessThan(
      digest.markdown.indexOf("ig_rate_limit")
    );
  });

  it("renders None when there are no top error events", () => {
    const signals = computeGoldenSignals([50], 10, 0);
    const digest = buildWeeklyOpsDigest({
      periodLabel: "2026-W53",
      signals,
      aiSpendUsd: 0,
      quotaHits: 0,
      topErrorEvents: [],
    });

    expect(digest.markdown).toContain("## Top Error Events\n- None");
  });
});
