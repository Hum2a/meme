import { describe, expect, it } from "vitest";
import {
  DEFAULT_UNIT_COSTS_USD,
  buildRenderCacheKey,
  estimateUnitEconomics,
  evaluateProviderBudget,
  scoreAbuseRisk,
  selectAiRoute,
} from "./unit-economics";

describe("unit-economics (PRJ-5273..PRJ-5277)", () => {
  describe("estimateUnitEconomics (PRJ-5273)", () => {
    it("estimates positive margin for a typical pro user", () => {
      const result = estimateUnitEconomics({
        plan: "pro",
        exports: 200,
        renders: 250,
        aiCalls: 50,
        emailCount: 10,
      });

      expect(result.plan).toBe("pro");
      expect(result.monthlyRevenueUsd).toBe(9);
      expect(result.exportCostUsd).toBeCloseTo(200 * DEFAULT_UNIT_COSTS_USD.export, 6);
      expect(result.renderCostUsd).toBeCloseTo(250 * DEFAULT_UNIT_COSTS_USD.render, 6);
      expect(result.aiCostUsd).toBeCloseTo(50 * DEFAULT_UNIT_COSTS_USD.aiCall, 6);
      expect(result.emailCostUsd).toBeCloseTo(10 * DEFAULT_UNIT_COSTS_USD.email, 6);
      expect(result.grossMarginUsd).toBeGreaterThan(8);
      expect(result.grossMarginPercent).toBeGreaterThan(90);
      expect(result.sustainable).toBe(true);
    });

    it("marks free tier sustainable with zero AI calls and low edge usage", () => {
      const result = estimateUnitEconomics({
        plan: "free",
        exports: 50,
        renders: 50,
        aiCalls: 0,
      });

      expect(result.monthlyRevenueUsd).toBe(0);
      expect(result.grossMarginPercent).toBeNull();
      expect(result.aiCostUsd).toBe(0);
      expect(result.sustainable).toBe(true);
    });

    it("marks free tier unsustainable when AI calls are incurred", () => {
      const result = estimateUnitEconomics({
        plan: "free",
        exports: 10,
        aiCalls: 2,
      });

      expect(result.aiCostUsd).toBeGreaterThan(0);
      expect(result.sustainable).toBe(false);
    });

    it("marks pro tier unsustainable when costs exceed monthly revenue", () => {
      const result = estimateUnitEconomics({
        plan: "pro",
        aiCalls: 1000,
        aiCostPerCallUsd: 0.02,
      });

      expect(result.totalCostUsd).toBe(20);
      expect(result.grossMarginUsd).toBe(-11);
      expect(result.sustainable).toBe(false);
    });
  });

  describe("evaluateProviderBudget (PRJ-5274)", () => {
    it.each(["cloudflare", "ai", "email"] as const)(
      "returns ok below warning threshold for %s",
      (provider) => {
        const res = evaluateProviderBudget({
          provider,
          spentUsd: 2,
          budgetUsd: 10,
        });
        expect(res.status).toBe("ok");
        expect(res.shouldAlert).toBe(false);
        expect(res.blocked).toBe(false);
        expect(res.remainingUsd).toBe(8);
        expect(res.utilizationRatio).toBe(0.2);
      }
    );

    it("returns warning at or above the warning threshold", () => {
      const res = evaluateProviderBudget({
        provider: "cloudflare",
        spentUsd: 8,
        budgetUsd: 10,
      });
      expect(res.status).toBe("warning");
      expect(res.shouldAlert).toBe(true);
      expect(res.blocked).toBe(false);
      expect(res.remainingUsd).toBe(2);
    });

    it("returns hard_cap at or above 100% budget", () => {
      const res = evaluateProviderBudget({
        provider: "email",
        spentUsd: 10,
        budgetUsd: 10,
      });
      expect(res.status).toBe("hard_cap");
      expect(res.shouldAlert).toBe(true);
      expect(res.blocked).toBe(true);
      expect(res.remainingUsd).toBe(0);
    });

    it("handles $0 budget cleanly for ai provider", () => {
      expect(
        evaluateProviderBudget({ provider: "ai", spentUsd: 0, budgetUsd: 0 })
      ).toMatchObject({
        status: "ok",
        shouldAlert: false,
        blocked: false,
      });

      expect(
        evaluateProviderBudget({ provider: "ai", spentUsd: 0.01, budgetUsd: 0 })
      ).toMatchObject({
        status: "hard_cap",
        shouldAlert: true,
        blocked: true,
      });
    });
  });

  describe("buildRenderCacheKey (PRJ-5275)", () => {
    it("produces identical SHA-256 keys regardless of object key order", () => {
      const a = buildRenderCacheKey({
        templateId: "drake",
        format: "png",
        width: 1080,
        height: 1080,
        layers: [{ text: "top", y: 10, x: 20 }],
      });
      const b = buildRenderCacheKey({
        layers: [{ x: 20, text: "top", y: 10 }],
        height: 1080,
        format: "png",
        templateId: "drake",
        width: 1080,
      });

      expect(a.contentHash).toMatch(/^[a-f0-9]{64}$/);
      expect(a.key).toBe(b.key);
      expect(a.contentHash).toBe(b.contentHash);
      expect(a.dedupeKey).toBe(b.dedupeKey);
      expect(a.key).toBe(`render:v1:${a.contentHash}`);
    });

    it("changes key when render content changes", () => {
      const a = buildRenderCacheKey({
        templateId: "drake",
        format: "png",
        caption: "one",
      });
      const b = buildRenderCacheKey({
        templateId: "drake",
        format: "png",
        caption: "two",
      });

      expect(a.contentHash).not.toBe(b.contentHash);
      expect(a.key).not.toBe(b.key);
    });

    it("omits undefined properties and respects custom version prefix", () => {
      const a = buildRenderCacheKey({
        templateId: "doge",
        format: "webp",
        version: "v2",
        caption: "wow",
        extra: undefined,
      });
      const b = buildRenderCacheKey({
        templateId: "doge",
        format: "webp",
        version: "v2",
        caption: "wow",
      });

      expect(a.key.startsWith("render:v2:")).toBe(true);
      expect(a.contentHash).toBe(b.contentHash);
    });
  });

  describe("selectAiRoute (PRJ-5276)", () => {
    it("defaults to deterministic $0 local route when AI cap is $0", () => {
      const decision = selectAiRoute({
        task: "caption_rewrite",
        aiCapUsd: 0,
        approvalConfirmed: true,
      });

      expect(decision.route).toBe("deterministic_local");
      expect(decision.provider).toBe("local");
      expect(decision.estimatedUsd).toBe(0);
      expect(decision.fallbackUsed).toBe(true);
      expect(decision.reason).toBe("ai_cap_zero");
    });

    it("falls back to local when kill switch is engaged or approval is missing", () => {
      expect(
        selectAiRoute({
          task: "caption_rewrite",
          aiCapUsd: 5,
          approvalConfirmed: true,
          killSwitchEngaged: true,
        }).reason
      ).toBe("kill_switch");

      expect(
        selectAiRoute({
          task: "caption_rewrite",
          aiCapUsd: 5,
          approvalConfirmed: false,
        }).reason
      ).toBe("approval_required");
    });

    it("falls back to local when token cap is exceeded", () => {
      const decision = selectAiRoute({
        task: "caption_rewrite",
        aiCapUsd: 5,
        approvalConfirmed: true,
        maxInputTokens: 500,
        maxOutputTokens: 100,
        requestedInputTokens: 650,
      });

      expect(decision.route).toBe("deterministic_local");
      expect(decision.tokenCapExceeded).toBe(true);
      expect(decision.reason).toBe("token_cap_exceeded");
    });

    it("falls back to local when projected spend exceeds cap", () => {
      const decision = selectAiRoute({
        task: "caption_rewrite",
        aiCapUsd: 1,
        currentSpentUsd: 0.995,
        estimatedUsd: 0.01,
        approvalConfirmed: true,
      });

      expect(decision.route).toBe("deterministic_local");
      expect(decision.reason).toBe("budget_cap_exceeded");
    });

    it("selects paid_ai when approved and within budget and token caps", () => {
      const decision = selectAiRoute({
        task: "caption_rewrite",
        aiCapUsd: 5,
        currentSpentUsd: 1,
        estimatedUsd: 0.01,
        approvalConfirmed: true,
        requestedInputTokens: 200,
        requestedOutputTokens: 80,
      });

      expect(decision.route).toBe("paid_ai");
      expect(decision.provider).toBe("paid");
      expect(decision.estimatedUsd).toBe(0.01);
      expect(decision.fallbackUsed).toBe(false);
      expect(decision.tokenCapExceeded).toBe(false);
      expect(decision.reason).toBe("approved_within_cap");
    });
  });

  describe("scoreAbuseRisk (PRJ-5277)", () => {
    it("scores clean verified signup as low risk / allow", () => {
      const result = scoreAbuseRisk({
        email: "alice@example.com",
        signupVelocityPerHour: 1,
        ipBurstCount: 3,
        verificationMissing: false,
      });

      expect(result.score).toBe(0);
      expect(result.level).toBe("low");
      expect(result.action).toBe("allow");
      expect(result.signals).toEqual([]);
    });

    it("detects disposable email domains and missing verification", () => {
      const result = scoreAbuseRisk({
        email: "bot@sub.mailinator.com",
        verificationMissing: true,
      });

      expect(result.score).toBe(55);
      expect(result.level).toBe("high");
      expect(result.action).toBe("challenge");
      expect(result.signals).toEqual(["disposable_email", "missing_verification"]);
    });

    it("blocks critical risk combining velocity, burst, disposable email, and no verification", () => {
      const result = scoreAbuseRisk({
        isDisposableEmail: true,
        verificationMissing: true,
        signupVelocityPerHour: 12,
        ipBurstCount: 150,
      });

      expect(result.score).toBe(100);
      expect(result.level).toBe("critical");
      expect(result.action).toBe("block");
      expect(result.signals).toEqual([
        "disposable_email",
        "missing_verification",
        "signup_velocity_extreme",
        "ip_burst_extreme",
      ]);
    });

    it("scores elevated velocity and burst appropriately", () => {
      const result = scoreAbuseRisk({
        email: "user@example.org",
        signupVelocityPerHour: 3,
        ipBurstCount: 25,
      });

      expect(result.score).toBe(20);
      expect(result.level).toBe("low");
      expect(result.action).toBe("allow");
      expect(result.signals).toEqual([
        "signup_velocity_elevated",
        "ip_burst_elevated",
      ]);
    });
  });
});
