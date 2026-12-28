/**
 * Cost control, spend caps, kill switch, and plain-English pricing helpers.
 *
 * Covers:
 * - PRJ-4728: Pre-action cost estimate card before any paid call
 * - PRJ-4729: Explicit user approval gate for paid actions
 * - PRJ-4730: Daily/monthly user spend caps and platform-wide daily budget cap
 * - PRJ-4731: Emergency kill switch blocking paid/AI actions while keeping free tools usable
 * - PRJ-4736: Plain-English price list ($0 deterministic captions/exports, paid AI disabled by default)
 * - PRJ-4737: Retry/reroll cost warning on repeated paid attempts
 */

export type SpendGateReason =
  | "kill_switch"
  | "approval_required"
  | "daily_cap_exceeded"
  | "monthly_cap_exceeded"
  | "platform_budget_exceeded";

export type PriceListEntry = {
  action: string;
  label: string;
  estimatedUsd: number;
  priceLabel: string;
  enabledByDefault: boolean;
  isAiAction: boolean;
  description: string;
};

/**
 * Human-readable price list for meme creation actions (PRJ-4736).
 * Deterministic captions and exports are always $0; paid AI actions are disabled by default.
 */
export const PLAIN_ENGLISH_PRICE_LIST: readonly PriceListEntry[] = [
  {
    action: "deterministic_caption",
    label: "Deterministic caption generator",
    estimatedUsd: 0,
    priceLabel: "$0 (Free)",
    enabledByDefault: true,
    isAiAction: false,
    description: "Built-in template captions with instant preview and zero AI cost.",
  },
  {
    action: "export_image",
    label: "Meme image export (PNG/WebP/JPEG)",
    estimatedUsd: 0,
    priceLabel: "$0 (Free)",
    enabledByDefault: true,
    isAiAction: false,
    description: "Unlimited deterministic exports rendered directly without paid API calls.",
  },
  {
    action: "template_edit",
    label: "Manual template editing",
    estimatedUsd: 0,
    priceLabel: "$0 (Free)",
    enabledByDefault: true,
    isAiAction: false,
    description: "Crop, resize, reposition text, and style fonts for free.",
  },
  {
    action: "ai_caption_rewrite",
    label: "AI caption rewrite",
    estimatedUsd: 0.01,
    priceLabel: "~$0.01 per run",
    enabledByDefault: false,
    isAiAction: true,
    description: "Optional paid AI caption rewrite. Disabled by default until enabled and approved.",
  },
  {
    action: "ai_image_generation",
    label: "AI image generation",
    estimatedUsd: 0.05,
    priceLabel: "~$0.05 per image",
    enabledByDefault: false,
    isAiAction: true,
    description: "Optional paid AI image generation. Disabled by default until enabled and approved.",
  },
  {
    action: "ai_background_edit",
    label: "AI background edit",
    estimatedUsd: 0.04,
    priceLabel: "~$0.04 per edit",
    enabledByDefault: false,
    isAiAction: true,
    description: "Optional paid AI background edit or cleanup. Disabled by default until enabled and approved.",
  },
] as const;

const PRICE_LIST_BY_ACTION = new Map<string, PriceListEntry>(
  PLAIN_ENGLISH_PRICE_LIST.map((entry) => [entry.action, entry])
);

const MICRO_USD_SCALE = 1_000_000;

function toMicroUsd(amountUsd: number): number {
  return Math.round(amountUsd * MICRO_USD_SCALE);
}

function roundUsd(amountUsd: number): number {
  return toMicroUsd(amountUsd) / MICRO_USD_SCALE;
}

function formatUsd(amountUsd: number): string {
  const safe = Math.max(0, roundUsd(amountUsd));
  if (safe === 0) {
    return "$0.00";
  }
  const fixed2 = safe.toFixed(2);
  if (Number(fixed2) === safe) {
    return `$${fixed2}`;
  }
  return `$${safe.toFixed(4).replace(/0+$/, "")}`;
}

function isAiActionName(action: string): boolean {
  const entry = PRICE_LIST_BY_ACTION.get(action);
  if (entry) {
    return entry.isAiAction;
  }
  const normalized = action.trim().toLowerCase();
  return (
    normalized === "ai" ||
    normalized.startsWith("ai_") ||
    normalized.startsWith("ai-") ||
    normalized.includes("_ai_") ||
    normalized.endsWith("_ai")
  );
}

export interface EvaluateSpendGateInput {
  action: string;
  estimatedUsd: number;
  approvalConfirmed: boolean;
  killSwitchEngaged: boolean;
  dailySpentUsd: number;
  dailyCapUsd: number;
  monthlySpentUsd: number;
  monthlyCapUsd: number;
  platformDailyBudgetUsd: number;
  platformDailySpentUsd: number;
}

export type SpendGateDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: SpendGateReason;
      message: string;
    };

/**
 * Evaluates whether an action may proceed under kill-switch, explicit approval,
 * user daily/monthly spend caps, and the platform-wide daily budget cap.
 *
 * Zero-cost actions (`estimatedUsd === 0`) always pass unless the kill switch
 * is explicitly engaged for an AI action.
 */
export function evaluateSpendGate(
  input: EvaluateSpendGateInput
): SpendGateDecision {
  const estimatedMicro = toMicroUsd(Math.max(0, input.estimatedUsd));
  const isZeroCost = estimatedMicro === 0;
  const isAi = isAiActionName(input.action);

  if (input.killSwitchEngaged && (!isZeroCost || isAi)) {
    return {
      allowed: false,
      reason: "kill_switch",
      message:
        "Paid and AI actions are temporarily paused by the emergency kill switch. Free deterministic captions and exports remain available.",
    };
  }

  if (isZeroCost) {
    return { allowed: true };
  }

  if (!input.approvalConfirmed) {
    return {
      allowed: false,
      reason: "approval_required",
      message: `Explicit approval is required before running "${input.action}" (${formatUsd(
        input.estimatedUsd
      )} estimated).`,
    };
  }

  if (
    toMicroUsd(input.platformDailySpentUsd) + estimatedMicro >
    toMicroUsd(input.platformDailyBudgetUsd)
  ) {
    return {
      allowed: false,
      reason: "platform_budget_exceeded",
      message: `Platform daily budget cap (${formatUsd(
        input.platformDailyBudgetUsd
      )}) would be exceeded by this ${formatUsd(input.estimatedUsd)} action.`,
    };
  }

  if (
    toMicroUsd(input.monthlySpentUsd) + estimatedMicro >
    toMicroUsd(input.monthlyCapUsd)
  ) {
    return {
      allowed: false,
      reason: "monthly_cap_exceeded",
      message: `Your monthly spend cap (${formatUsd(
        input.monthlyCapUsd
      )}) would be exceeded by this ${formatUsd(input.estimatedUsd)} action.`,
    };
  }

  if (
    toMicroUsd(input.dailySpentUsd) + estimatedMicro >
    toMicroUsd(input.dailyCapUsd)
  ) {
    return {
      allowed: false,
      reason: "daily_cap_exceeded",
      message: `Your daily spend cap (${formatUsd(
        input.dailyCapUsd
      )}) would be exceeded by this ${formatUsd(input.estimatedUsd)} action.`,
    };
  }

  return { allowed: true };
}

export interface BuildEstimateCardInput {
  action: string;
  estimatedUsd: number;
  isRetry?: boolean;
  retryCount?: number;
}

export interface EstimateCard {
  action: string;
  label: string;
  estimatedUsd: number;
  formattedPrice: string;
  isFree: boolean;
  requiresApproval: boolean;
  isRetry: boolean;
  retryCount: number;
  retryWarning: string | null;
  summary: string;
}

/**
 * Builds a structured pre-action cost estimate card (PRJ-4728),
 * including a retry/reroll cost warning whenever `isRetry` is true (PRJ-4737).
 */
export function buildEstimateCard(input: BuildEstimateCardInput): EstimateCard {
  const entry = PRICE_LIST_BY_ACTION.get(input.action);
  const label = entry?.label ?? input.action;
  const estimatedUsd = Math.max(0, roundUsd(input.estimatedUsd));
  const isFree = toMicroUsd(estimatedUsd) === 0;
  const isRetry = Boolean(input.isRetry);
  const retryCount = Math.max(0, Math.floor(input.retryCount ?? (isRetry ? 1 : 0)));
  const formattedPrice = isFree ? "$0.00 (Free)" : formatUsd(estimatedUsd);

  let retryWarning: string | null = null;
  if (isRetry) {
    if (isFree) {
      retryWarning = `Retry #${retryCount}: this action is free ($0.00) and will not charge your budget.`;
    } else {
      retryWarning = `Retry #${retryCount}: rerolling or retrying incurs another ${formattedPrice} charge on top of previous attempts.`;
    }
  }

  const summary = isFree
    ? `${label}: ${formattedPrice}. No approval or spend required.`
    : `${label}: estimated ${formattedPrice}. Explicit approval is required before running.`;

  return {
    action: input.action,
    label,
    estimatedUsd,
    formattedPrice,
    isFree,
    requiresApproval: !isFree,
    isRetry,
    retryCount,
    retryWarning,
    summary,
  };
}
