import { describe, expect, it } from "vitest";
import {
  PRICING_TIERS,
  checkDarkPatterns,
  validateCheckoutOptions,
} from "./pricing";

describe("PRICING_TIERS (PRJ-5259)", () => {
  it("guarantees $0, watermark-free export, unlimited local edits, and $0 AI cap for anonymous", () => {
    const tier = PRICING_TIERS.anonymous;
    expect(tier.id).toBe("anonymous");
    expect(tier.monthlyPriceUsd).toBe(0);
    expect(tier.watermarkFreeExport).toBe(true);
    expect(tier.unlimitedLocalEdits).toBe(true);
    expect(tier.localEditsLimit).toBeNull();
    expect(tier.aiCapUsdByDefault).toBe(0);
    expect(tier.requiresAccount).toBe(false);
    expect(tier.autoRenewDisclosureRequired).toBe(false);
    expect(tier.cancelPathAlwaysVisible).toBe(true);
  });

  it("guarantees $0, watermark-free export, unlimited local edits, and $0 AI cap for free", () => {
    const tier = PRICING_TIERS.free;
    expect(tier.id).toBe("free");
    expect(tier.monthlyPriceUsd).toBe(0);
    expect(tier.watermarkFreeExport).toBe(true);
    expect(tier.unlimitedLocalEdits).toBe(true);
    expect(tier.localEditsLimit).toBeNull();
    expect(tier.aiCapUsdByDefault).toBe(0);
    expect(tier.requiresAccount).toBe(true);
    expect(tier.autoRenewDisclosureRequired).toBe(false);
    expect(tier.cancelPathAlwaysVisible).toBe(true);
  });

  it("configures pro as a transparent optional paid tier with visible cancellation and upfront renewal disclosure", () => {
    const tier = PRICING_TIERS.pro;
    expect(tier.id).toBe("pro");
    expect(tier.monthlyPriceUsd).toBeGreaterThan(0);
    expect(tier.watermarkFreeExport).toBe(true);
    expect(tier.unlimitedLocalEdits).toBe(true);
    expect(tier.aiCapUsdByDefault).toBeGreaterThan(0);
    expect(tier.autoRenewDisclosureRequired).toBe(true);
    expect(tier.cancelPathAlwaysVisible).toBe(true);
  });

  it("keeps all tier summaries and feature lists free of dark patterns", () => {
    for (const tier of Object.values(PRICING_TIERS)) {
      const combined = [tier.label, tier.priceLabel, tier.summary, ...tier.includedFeatures].join(" ");
      expect(checkDarkPatterns(combined).clean).toBe(true);
    }
  });
});

describe("checkDarkPatterns (PRJ-5260)", () => {
  it.each([
    ["only 1 left", "false_scarcity"],
    ["Hurry! Upgrade before midnight.", "artificial_urgency"],
    ["This deal is for a limited time only.", "artificial_urgency"],
    ["Subscription includes auto-renew hidden in settings.", "hidden_auto_renew"],
    ["Extras are pre-checked to save you time.", "pre_checked_option"],
    ["Using confirmshaming copy on the decline button.", "confirmshaming"],
    ["No thanks, I prefer paying full price for less.", "confirmshaming"],
  ] as const)("flags deceptive copy: %s", (copy, expectedCategory) => {
    const result = checkDarkPatterns(copy);
    expect(result.clean).toBe(false);
    expect(result.findings.some((f) => f.category === expectedCategory)).toBe(true);
  });

  it("reports multiple findings when several dark patterns appear together", () => {
    const result = checkDarkPatterns("Hurry! Only 1 left, limited time only, add-ons pre-checked.");
    expect(result.clean).toBe(false);
    expect(result.findings.length).toBeGreaterThanOrEqual(4);
  });

  it.each([
    "Free tier is $0/month with watermark-free exports and unlimited local edits.",
    "Optional Pro plan is $9/month. Cancel anytime from Account Settings.",
    "Paid AI features are disabled by default ($0 cap) until you opt in.",
    "Total due today: $9.00. Renews monthly unless canceled. No thanks, stay on Free.",
  ])("allows clean, transparent copy: %s", (copy) => {
    const result = checkDarkPatterns(copy);
    expect(result.clean).toBe(true);
    expect(result.findings).toEqual([]);
  });
});

describe("validateCheckoutOptions (PRJ-5260)", () => {
  it("passes when ethical checkout invariants are all satisfied", () => {
    const result = validateCheckoutOptions({
      preselectedAddOns: false,
      cancelPathVisible: true,
      totalShownUpfront: true,
    });
    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("flags preselected add-ons", () => {
    const result = validateCheckoutOptions({
      preselectedAddOns: true,
      cancelPathVisible: true,
      totalShownUpfront: true,
    });
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(["preselected_add_ons"]);
  });

  it("flags hidden cancel path", () => {
    const result = validateCheckoutOptions({
      preselectedAddOns: false,
      cancelPathVisible: false,
      totalShownUpfront: true,
    });
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(["hidden_cancel_path"]);
  });

  it("flags missing upfront total", () => {
    const result = validateCheckoutOptions({
      preselectedAddOns: false,
      cancelPathVisible: true,
      totalShownUpfront: false,
    });
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(["hidden_total"]);
  });

  it("reports all violations when every invariant is broken", () => {
    const result = validateCheckoutOptions({
      preselectedAddOns: true,
      cancelPathVisible: false,
      totalShownUpfront: false,
    });
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual([
      "preselected_add_ons",
      "hidden_cancel_path",
      "hidden_total",
    ]);
  });
});
