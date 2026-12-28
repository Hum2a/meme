import { describe, expect, it } from "vitest";
import {
  getRolloutBucket,
  isInPercentageRollout,
  shouldTriggerAutoRollback,
  validateRuntimeConfig,
} from "./lib/rollouts";

describe("validateRuntimeConfig (PRJ-5249)", () => {
  it("applies safe defaults with $0 AI spend cap when env is empty", () => {
    const config = validateRuntimeConfig({});

    expect(config).toEqual({
      ENVIRONMENT: "development",
      PUBLIC_ORIGIN: "http://localhost:8787",
      DEFAULT_AI_SPEND_CAP_USD: 0,
      CORS_ORIGIN: "*",
      ADMIN_EMAILS: [],
    });
  });

  it("parses valid explicit configuration values", () => {
    const config = validateRuntimeConfig({
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://meme.example.com",
      DEFAULT_AI_SPEND_CAP_USD: "12.5",
      CORS_ORIGIN: "https://app.example.com, https://admin.example.com",
      ADMIN_EMAILS: "Owner@Example.com, ops@example.com ",
    });

    expect(config).toEqual({
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://meme.example.com",
      DEFAULT_AI_SPEND_CAP_USD: 12.5,
      CORS_ORIGIN: "https://app.example.com, https://admin.example.com",
      ADMIN_EMAILS: ["owner@example.com", "ops@example.com"],
    });
  });

  it("rejects negative AI spend caps", () => {
    expect(() =>
      validateRuntimeConfig({ DEFAULT_AI_SPEND_CAP_USD: -1 })
    ).toThrow();
    expect(() =>
      validateRuntimeConfig({ DEFAULT_AI_SPEND_CAP_USD: "-0.01" })
    ).toThrow();
  });

  it("rejects invalid PUBLIC_ORIGIN and CORS_ORIGIN URLs", () => {
    expect(() =>
      validateRuntimeConfig({ PUBLIC_ORIGIN: "not-a-url" })
    ).toThrow();
    expect(() =>
      validateRuntimeConfig({ PUBLIC_ORIGIN: "ftp://meme.example.com" })
    ).toThrow();
    expect(() =>
      validateRuntimeConfig({ CORS_ORIGIN: "https://ok.example.com,bad-url" })
    ).toThrow();
  });

  it("rejects invalid ENVIRONMENT and ADMIN_EMAILS entries", () => {
    expect(() =>
      validateRuntimeConfig({ ENVIRONMENT: "local" })
    ).toThrow();
    expect(() =>
      validateRuntimeConfig({ ADMIN_EMAILS: "not-an-email" })
    ).toThrow();
  });
});

describe("isInPercentageRollout (PRJ-5247)", () => {
  it("produces deterministic FNV-1a buckets in range 0..99", () => {
    const bucketA = getRolloutBucket("new_editor_v2", "user-123");
    const bucketB = getRolloutBucket("new_editor_v2", "user-123");

    expect(bucketA).toBe(bucketB);
    expect(bucketA).toBeGreaterThanOrEqual(0);
    expect(bucketA).toBeLessThan(100);
  });

  it("returns false for 0% rollout and true for 100% rollout", () => {
    for (let i = 0; i < 50; i++) {
      const subjectId = `user-${i}`;
      expect(
        isInPercentageRollout({
          flagKey: "ai_caption_v2",
          subjectId,
          percentage: 0,
        })
      ).toBe(false);
      expect(
        isInPercentageRollout({
          flagKey: "ai_caption_v2",
          subjectId,
          percentage: 100,
        })
      ).toBe(true);
    }
  });

  it("always enables rollout for beta cohort regardless of percentage", () => {
    expect(
      isInPercentageRollout({
        flagKey: "ai_caption_v2",
        subjectId: "user-beta-0",
        percentage: 0,
        cohort: "beta",
      })
    ).toBe(true);
  });

  it("keeps 25% rollout sticky per subject and reasonably distributed", () => {
    let included = 0;
    const total = 1000;

    for (let i = 0; i < total; i++) {
      const subjectId = `subject-${i}`;
      const first = isInPercentageRollout({
        flagKey: "templates_ranker",
        subjectId,
        percentage: 25,
      });
      const second = isInPercentageRollout({
        flagKey: "templates_ranker",
        subjectId,
        percentage: 25,
      });
      expect(first).toBe(second);
      if (first) included += 1;
    }

    expect(included).toBeGreaterThan(180);
    expect(included).toBeLessThan(320);
  });
});

describe("shouldTriggerAutoRollback (PRJ-5248)", () => {
  it("does not roll back when metrics are within default thresholds", () => {
    const result = shouldTriggerAutoRollback({
      errorRatePct: 5,
      p95LatencyMs: 2000,
    });

    expect(result).toEqual({
      rollback: false,
      reasons: [],
    });
  });

  it("rolls back when error rate exceeds threshold", () => {
    const result = shouldTriggerAutoRollback({
      errorRatePct: 5.1,
      p95LatencyMs: 1200,
    });

    expect(result.rollback).toBe(true);
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]).toContain("error_rate_exceeded");
  });

  it("rolls back when p95 latency exceeds threshold", () => {
    const result = shouldTriggerAutoRollback({
      errorRatePct: 1.2,
      p95LatencyMs: 2500,
    });

    expect(result.rollback).toBe(true);
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]).toContain("p95_latency_exceeded");
  });

  it("reports both reasons and respects custom thresholds", () => {
    const result = shouldTriggerAutoRollback({
      errorRatePct: 3,
      p95LatencyMs: 900,
      maxErrorRatePct: 2,
      maxP95LatencyMs: 800,
    });

    expect(result.rollback).toBe(true);
    expect(result.reasons).toHaveLength(2);
    expect(result.reasons[0]).toContain("error_rate_exceeded");
    expect(result.reasons[1]).toContain("p95_latency_exceeded");
  });
});
