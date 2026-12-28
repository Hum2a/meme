import { describe, expect, it } from "vitest";
import {
  PLAN_ENTITLEMENTS,
  checkEntitlement,
  getEntitlements,
  type PlanTier,
} from "./entitlements";

describe("entitlements (PRJ-5265)", () => {
  describe("getEntitlements", () => {
    it("returns expected defaults for anonymous, free, and pro tiers", () => {
      const anon = getEntitlements("anonymous");
      expect(anon.requiresAccount).toBe(false);
      expect(anon.watermarkFreeExport).toBe(true);
      expect(anon.exportsLimit).toBeNull();
      expect(anon.maxSavedMemes).toBe(0);
      expect(anon.maxCustomTemplates).toBe(0);
      expect(anon.maxApiKeys).toBe(0);
      expect(anon.aiSpendCapUsd).toBe(0);

      const free = getEntitlements("free");
      expect(free.requiresAccount).toBe(true);
      expect(free.watermarkFreeExport).toBe(true);
      expect(free.exportsLimit).toBeNull();
      expect(free.maxSavedMemes).toBeGreaterThan(0);
      expect(free.maxCustomTemplates).toBeGreaterThan(0);
      expect(free.maxApiKeys).toBeGreaterThan(0);
      expect(free.aiSpendCapUsd).toBe(0);

      const pro = getEntitlements("pro");
      expect(pro.requiresAccount).toBe(true);
      expect(pro.watermarkFreeExport).toBe(true);
      expect(pro.exportsLimit).toBeNull();
      expect(pro.maxSavedMemes).toBeGreaterThan(free.maxSavedMemes);
      expect(pro.maxCustomTemplates).toBeGreaterThan(free.maxCustomTemplates);
      expect(pro.maxApiKeys).toBeGreaterThan(free.maxApiKeys);
      expect(pro.aiSpendCapUsd).toBe(5);
    });

    it("returns a defensive copy so callers cannot mutate PLAN_ENTITLEMENTS", () => {
      const copy = getEntitlements("free");
      copy.maxSavedMemes = 999_999;
      expect(PLAN_ENTITLEMENTS.free.maxSavedMemes).toBe(500);
    });

    it("fails closed to anonymous entitlements for unknown runtime plan strings", () => {
      const unknown = getEntitlements("enterprise" as PlanTier);
      expect(unknown).toEqual(PLAN_ENTITLEMENTS.anonymous);
    });
  });

  describe("export entitlement", () => {
    it.each<PlanTier>(["anonymous", "free", "pro"])(
      "always allows unlimited watermark-free exports on %s",
      (plan) => {
        expect(checkEntitlement(plan, "export")).toEqual({
          allowed: true,
          limit: null,
          remaining: null,
        });
      }
    );
  });

  describe("saved_memes entitlement", () => {
    it("denies anonymous users with account_required", () => {
      expect(checkEntitlement("anonymous", "saved_memes", { savedMemes: 0 })).toEqual({
        allowed: false,
        reason: "account_required",
        limit: 0,
        remaining: 0,
      });
    });

    it("reports remaining count for free users within limit", () => {
      expect(checkEntitlement("free", "saved_memes", { savedMemes: 120 })).toEqual({
        allowed: true,
        limit: 500,
        remaining: 380,
      });
    });

    it("denies free users at or over the limit", () => {
      expect(checkEntitlement("free", "saved_memes", { savedMemes: 500 })).toEqual({
        allowed: false,
        reason: "saved_memes_limit_exceeded",
        limit: 500,
        remaining: 0,
      });
    });

    it("allows pro users well past the free limit", () => {
      expect(checkEntitlement("pro", "saved_memes", { savedMemes: 500 })).toEqual({
        allowed: true,
        limit: 5_000,
        remaining: 4_500,
      });
    });
  });

  describe("custom_templates entitlement", () => {
    it("denies anonymous users with account_required", () => {
      expect(checkEntitlement("anonymous", "custom_templates")).toEqual({
        allowed: false,
        reason: "account_required",
        limit: 0,
        remaining: 0,
      });
    });

    it("enforces free tier cap and allows pro tier expansion", () => {
      expect(
        checkEntitlement("free", "custom_templates", { customTemplates: 25 })
      ).toEqual({
        allowed: false,
        reason: "custom_templates_limit_exceeded",
        limit: 25,
        remaining: 0,
      });

      expect(
        checkEntitlement("pro", "custom_templates", { customTemplates: 25 })
      ).toEqual({
        allowed: true,
        limit: 250,
        remaining: 225,
      });
    });
  });

  describe("api_keys entitlement", () => {
    it("denies anonymous users with account_required", () => {
      expect(checkEntitlement("anonymous", "api_keys")).toEqual({
        allowed: false,
        reason: "account_required",
        limit: 0,
        remaining: 0,
      });
    });

    it("enforces free and pro API key limits", () => {
      expect(checkEntitlement("free", "api_keys", { apiKeys: 1 })).toEqual({
        allowed: true,
        limit: 2,
        remaining: 1,
      });
      expect(checkEntitlement("free", "api_keys", { apiKeys: 2 })).toEqual({
        allowed: false,
        reason: "api_keys_limit_exceeded",
        limit: 2,
        remaining: 0,
      });
      expect(checkEntitlement("pro", "api_keys", { apiKeys: 9 })).toEqual({
        allowed: true,
        limit: 10,
        remaining: 1,
      });
    });
  });

  describe("ai_spend entitlement", () => {
    it("allows $0 estimated AI spend on anonymous and free tiers", () => {
      expect(
        checkEntitlement("anonymous", "ai_spend", { estimatedUsd: 0 })
      ).toEqual({
        allowed: true,
        limit: 0,
        remaining: 0,
      });
      expect(
        checkEntitlement("free", "ai_spend", { estimatedUsd: 0 })
      ).toEqual({
        allowed: true,
        limit: 0,
        remaining: 0,
      });
    });

    it("returns approval_required for any paid AI call without explicit approval", () => {
      expect(
        checkEntitlement("free", "ai_spend", {
          estimatedUsd: 0.01,
          approvalConfirmed: false,
        })
      ).toEqual({
        allowed: false,
        reason: "approval_required",
        limit: 0,
        remaining: 0,
      });

      expect(
        checkEntitlement("pro", "ai_spend", {
          estimatedUsd: 0.05,
          currentAiSpendUsd: 1,
        })
      ).toEqual({
        allowed: false,
        reason: "approval_required",
        limit: 5,
        remaining: 4,
      });
    });

    it("enforces $0 default cap on anonymous and free tiers even when approved", () => {
      expect(
        checkEntitlement("anonymous", "ai_spend", {
          estimatedUsd: 0.01,
          approvalConfirmed: true,
        })
      ).toEqual({
        allowed: false,
        reason: "ai_cap_exceeded",
        limit: 0,
        remaining: 0,
      });

      expect(
        checkEntitlement("free", "ai_spend", {
          estimatedUsd: 0.01,
          approvalConfirmed: true,
        })
      ).toEqual({
        allowed: false,
        reason: "ai_cap_exceeded",
        limit: 0,
        remaining: 0,
      });
    });

    it("allows approved AI spend within pro cap and rejects when over cap", () => {
      expect(
        checkEntitlement("pro", "ai_spend", {
          estimatedUsd: 0.25,
          currentAiSpendUsd: 4.5,
          approvalConfirmed: true,
        })
      ).toEqual({
        allowed: true,
        limit: 5,
        remaining: 0.25,
      });

      expect(
        checkEntitlement("pro", "ai_spend", {
          estimatedUsd: 0.6,
          currentAiSpendUsd: 4.5,
          approvalConfirmed: true,
        })
      ).toEqual({
        allowed: false,
        reason: "ai_cap_exceeded",
        limit: 5,
        remaining: 0.5,
      });
    });

    it("blocks AI spend when kill switch is engaged", () => {
      expect(
        checkEntitlement("pro", "ai_spend", {
          estimatedUsd: 0.01,
          currentAiSpendUsd: 0,
          approvalConfirmed: true,
          killSwitchEngaged: true,
        })
      ).toEqual({
        allowed: false,
        reason: "kill_switch",
        limit: 5,
        remaining: 5,
      });
    });
  });
});
