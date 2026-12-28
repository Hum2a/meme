import { describe, expect, it } from "vitest";
import {
  PLAIN_ENGLISH_PRICE_LIST,
  buildEstimateCard,
  evaluateSpendGate,
  type EvaluateSpendGateInput,
} from "./cost-control";

const BASE_GATE_INPUT: EvaluateSpendGateInput = {
  action: "ai_image_generation",
  estimatedUsd: 0.05,
  approvalConfirmed: true,
  killSwitchEngaged: false,
  dailySpentUsd: 0.1,
  dailyCapUsd: 1,
  monthlySpentUsd: 1,
  monthlyCapUsd: 10,
  platformDailyBudgetUsd: 100,
  platformDailySpentUsd: 10,
};

describe("@meme/shared cost-control helpers", () => {
  describe("PLAIN_ENGLISH_PRICE_LIST", () => {
    it("marks deterministic captions and exports as $0 free and enabled by default", () => {
      const freeEntries = PLAIN_ENGLISH_PRICE_LIST.filter(
        (entry) => entry.estimatedUsd === 0
      );
      expect(freeEntries.length).toBeGreaterThanOrEqual(2);

      const caption = PLAIN_ENGLISH_PRICE_LIST.find(
        (entry) => entry.action === "deterministic_caption"
      );
      const exportImg = PLAIN_ENGLISH_PRICE_LIST.find(
        (entry) => entry.action === "export_image"
      );

      expect(caption).toBeDefined();
      expect(caption?.priceLabel).toContain("$0");
      expect(caption?.enabledByDefault).toBe(true);
      expect(caption?.isAiAction).toBe(false);

      expect(exportImg).toBeDefined();
      expect(exportImg?.priceLabel).toContain("$0");
      expect(exportImg?.enabledByDefault).toBe(true);
      expect(exportImg?.isAiAction).toBe(false);
    });

    it("keeps all paid AI actions disabled by default", () => {
      const paidAiEntries = PLAIN_ENGLISH_PRICE_LIST.filter(
        (entry) => entry.estimatedUsd > 0 || entry.isAiAction
      );
      expect(paidAiEntries.length).toBeGreaterThan(0);
      for (const entry of paidAiEntries) {
        expect(entry.enabledByDefault).toBe(false);
        expect(entry.isAiAction).toBe(true);
      }
    });
  });

  describe("evaluateSpendGate", () => {
    it("allows $0 deterministic actions even without approval or when caps are exhausted", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        action: "export_image",
        estimatedUsd: 0,
        approvalConfirmed: false,
        killSwitchEngaged: true,
        dailySpentUsd: 10,
        dailyCapUsd: 1,
        monthlySpentUsd: 100,
        monthlyCapUsd: 10,
        platformDailySpentUsd: 200,
        platformDailyBudgetUsd: 100,
      });

      expect(result).toEqual({ allowed: true });
    });

    it("blocks $0 AI actions when the kill switch is explicitly engaged", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        action: "ai_caption_rewrite",
        estimatedUsd: 0,
        approvalConfirmed: true,
        killSwitchEngaged: true,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("kill_switch");
        expect(result.message.length).toBeGreaterThan(0);
      }
    });

    it("blocks paid actions when kill switch is engaged", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        killSwitchEngaged: true,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("kill_switch");
        expect(result.message.toLowerCase()).toContain("kill switch");
      }
    });

    it("blocks paid actions without explicit approval", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        approvalConfirmed: false,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("approval_required");
        expect(result.message).toContain("$0.05");
      }
    });

    it("blocks paid actions exceeding daily user cap", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        dailySpentUsd: 0.96,
        dailyCapUsd: 1,
        estimatedUsd: 0.05,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("daily_cap_exceeded");
        expect(result.message.toLowerCase()).toContain("daily spend cap");
      }
    });

    it("blocks paid actions exceeding monthly user cap", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        monthlySpentUsd: 9.98,
        monthlyCapUsd: 10,
        estimatedUsd: 0.05,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("monthly_cap_exceeded");
        expect(result.message.toLowerCase()).toContain("monthly spend cap");
      }
    });

    it("blocks paid actions exceeding platform daily budget cap", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        platformDailySpentUsd: 99.98,
        platformDailyBudgetUsd: 100,
        estimatedUsd: 0.05,
      });

      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe("platform_budget_exceeded");
        expect(result.message.toLowerCase()).toContain("platform daily budget");
      }
    });

    it("allows approved paid actions exactly at the cap boundary without float drift", () => {
      const result = evaluateSpendGate({
        ...BASE_GATE_INPUT,
        dailySpentUsd: 0.1,
        estimatedUsd: 0.2,
        dailyCapUsd: 0.3,
        monthlySpentUsd: 9.8,
        monthlyCapUsd: 10,
        platformDailySpentUsd: 99.8,
        platformDailyBudgetUsd: 100,
      });

      expect(result).toEqual({ allowed: true });
    });
  });

  describe("buildEstimateCard", () => {
    it("builds a free estimate card without approval or retry warning", () => {
      const card = buildEstimateCard({
        action: "deterministic_caption",
        estimatedUsd: 0,
        isRetry: false,
        retryCount: 0,
      });

      expect(card.action).toBe("deterministic_caption");
      expect(card.isFree).toBe(true);
      expect(card.requiresApproval).toBe(false);
      expect(card.formattedPrice).toBe("$0.00 (Free)");
      expect(card.isRetry).toBe(false);
      expect(card.retryCount).toBe(0);
      expect(card.retryWarning).toBeNull();
    });

    it("builds a paid estimate card with a retry/reroll cost warning when isRetry is true", () => {
      const card = buildEstimateCard({
        action: "ai_image_generation",
        estimatedUsd: 0.05,
        isRetry: true,
        retryCount: 2,
      });

      expect(card.action).toBe("ai_image_generation");
      expect(card.label).toBe("AI image generation");
      expect(card.isFree).toBe(false);
      expect(card.requiresApproval).toBe(true);
      expect(card.formattedPrice).toBe("$0.05");
      expect(card.isRetry).toBe(true);
      expect(card.retryCount).toBe(2);
      expect(card.retryWarning).not.toBeNull();
      expect(card.retryWarning).toContain("Retry #2");
      expect(card.retryWarning).toContain("$0.05");
    });

    it("notes free retries clearly when isRetry is true on a $0 action", () => {
      const card = buildEstimateCard({
        action: "export_image",
        estimatedUsd: 0,
        isRetry: true,
        retryCount: 1,
      });

      expect(card.isFree).toBe(true);
      expect(card.retryWarning).toContain("free");
      expect(card.retryWarning).toContain("$0.00");
    });
  });
});
