/**
 * Server-side entitlements and plan/limit enforcement.
 *
 * Covers:
 * - PRJ-5265: Edge-safe tier entitlements enforcement across anonymous, free, and pro plans
 *
 * Reuses pricing tier definitions from `@meme/shared` so limits and defaults
 * stay single-sourced across client and API. Exports are always free and
 * watermark-free; paid AI defaults to a $0 cap on anonymous/free tiers and
 * requires explicit approval on all tiers.
 */

import { PRICING_TIERS, type PricingTierId } from "@meme/shared";

export type PlanTier = PricingTierId;

export type EntitlementAction =
  | "export"
  | "saved_memes"
  | "custom_templates"
  | "api_keys"
  | "ai_spend";

export type EntitlementDenialReason =
  | "account_required"
  | "saved_memes_limit_exceeded"
  | "custom_templates_limit_exceeded"
  | "api_keys_limit_exceeded"
  | "approval_required"
  | "kill_switch"
  | "ai_cap_exceeded";

export interface PlanEntitlements {
  plan: PlanTier;
  requiresAccount: boolean;
  watermarkFreeExport: boolean;
  /** `null` means unlimited. */
  exportsLimit: number | null;
  maxSavedMemes: number;
  maxCustomTemplates: number;
  maxApiKeys: number;
  aiSpendCapUsd: number;
}

export interface EntitlementUsage {
  savedMemes?: number;
  customTemplates?: number;
  apiKeys?: number;
  currentAiSpendUsd?: number;
  estimatedUsd?: number;
  approvalConfirmed?: boolean;
  killSwitchEngaged?: boolean;
}

export interface EntitlementDecision {
  allowed: boolean;
  reason?: EntitlementDenialReason;
  limit?: number | null;
  remaining?: number | null;
}

const MICRO_USD_SCALE = 1_000_000;

function toMicroUsd(amountUsd: number): number {
  return Math.round(amountUsd * MICRO_USD_SCALE);
}

function roundUsd(amountUsd: number): number {
  return Math.max(0, toMicroUsd(amountUsd)) / MICRO_USD_SCALE;
}

export const PLAN_ENTITLEMENTS: Readonly<Record<PlanTier, PlanEntitlements>> = {
  anonymous: {
    plan: "anonymous",
    requiresAccount: PRICING_TIERS.anonymous.requiresAccount,
    watermarkFreeExport: PRICING_TIERS.anonymous.watermarkFreeExport,
    exportsLimit: null,
    maxSavedMemes: 0,
    maxCustomTemplates: 0,
    maxApiKeys: 0,
    aiSpendCapUsd: PRICING_TIERS.anonymous.aiCapUsdByDefault,
  },
  free: {
    plan: "free",
    requiresAccount: PRICING_TIERS.free.requiresAccount,
    watermarkFreeExport: PRICING_TIERS.free.watermarkFreeExport,
    exportsLimit: null,
    maxSavedMemes: 500,
    maxCustomTemplates: 25,
    maxApiKeys: 2,
    aiSpendCapUsd: PRICING_TIERS.free.aiCapUsdByDefault,
  },
  pro: {
    plan: "pro",
    requiresAccount: PRICING_TIERS.pro.requiresAccount,
    watermarkFreeExport: PRICING_TIERS.pro.watermarkFreeExport,
    exportsLimit: null,
    maxSavedMemes: 5_000,
    maxCustomTemplates: 250,
    maxApiKeys: 10,
    aiSpendCapUsd: PRICING_TIERS.pro.aiCapUsdByDefault,
  },
};

/**
 * Returns the server-side entitlements for a plan tier.
 * Unknown runtime values fail closed to the most restrictive `anonymous` tier.
 */
export function getEntitlements(plan: PlanTier): PlanEntitlements {
  const entry = PLAN_ENTITLEMENTS[plan] ?? PLAN_ENTITLEMENTS.anonymous;
  return { ...entry };
}

function checkCountLimit(
  usedRaw: number | undefined,
  limit: number,
  exceededReason:
    | "saved_memes_limit_exceeded"
    | "custom_templates_limit_exceeded"
    | "api_keys_limit_exceeded"
): EntitlementDecision {
  if (limit <= 0) {
    return {
      allowed: false,
      reason: "account_required",
      limit: 0,
      remaining: 0,
    };
  }

  const used = Math.max(0, Math.floor(usedRaw ?? 0));
  if (used >= limit) {
    return {
      allowed: false,
      reason: exceededReason,
      limit,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    limit,
    remaining: limit - used,
  };
}

/**
 * Enforces plan limits for exports, saved memes, custom templates, API keys,
 * and AI spend.
 */
export function checkEntitlement(
  plan: PlanTier,
  action: EntitlementAction,
  usage: EntitlementUsage = {}
): EntitlementDecision {
  const entitlements = getEntitlements(plan);

  switch (action) {
    case "export":
      // Exports are always free, unlimited, and watermark-free across all tiers.
      return {
        allowed: true,
        limit: null,
        remaining: null,
      };

    case "saved_memes":
      return checkCountLimit(
        usage.savedMemes,
        entitlements.maxSavedMemes,
        "saved_memes_limit_exceeded"
      );

    case "custom_templates":
      return checkCountLimit(
        usage.customTemplates,
        entitlements.maxCustomTemplates,
        "custom_templates_limit_exceeded"
      );

    case "api_keys":
      return checkCountLimit(
        usage.apiKeys,
        entitlements.maxApiKeys,
        "api_keys_limit_exceeded"
      );

    case "ai_spend": {
      const capUsd = entitlements.aiSpendCapUsd;
      const capMicro = toMicroUsd(Math.max(0, capUsd));
      const spentMicro = toMicroUsd(Math.max(0, usage.currentAiSpendUsd ?? 0));
      const estimatedMicro = toMicroUsd(Math.max(0, usage.estimatedUsd ?? 0));
      const remainingBeforeUsd = roundUsd(Math.max(0, capMicro - spentMicro) / MICRO_USD_SCALE);

      if (usage.killSwitchEngaged) {
        return {
          allowed: false,
          reason: "kill_switch",
          limit: capUsd,
          remaining: remainingBeforeUsd,
        };
      }

      if (estimatedMicro === 0) {
        return {
          allowed: true,
          limit: capUsd,
          remaining: remainingBeforeUsd,
        };
      }

      if (usage.approvalConfirmed !== true) {
        return {
          allowed: false,
          reason: "approval_required",
          limit: capUsd,
          remaining: remainingBeforeUsd,
        };
      }

      if (spentMicro + estimatedMicro > capMicro) {
        return {
          allowed: false,
          reason: "ai_cap_exceeded",
          limit: capUsd,
          remaining: remainingBeforeUsd,
        };
      }

      const remainingAfterUsd = roundUsd((capMicro - (spentMicro + estimatedMicro)) / MICRO_USD_SCALE);
      return {
        allowed: true,
        limit: capUsd,
        remaining: remainingAfterUsd,
      };
    }
  }
}
