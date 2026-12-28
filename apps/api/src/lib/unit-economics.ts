/**
 * Unit-economics, provider budgets, deterministic render cache keys,
 * AI routing guards, and free-tier Sybil/abuse risk scoring.
 *
 * Covers:
 * - PRJ-5273: Unit-economics estimator per export / render / AI call vs tier revenue
 * - PRJ-5274: Provider budget alert & hard-cap evaluator (cloudflare, ai, email)
 * - PRJ-5275: Deterministic content-hash render cache & dedupe key builder
 * - PRJ-5276: AI routing & token-cap guard ($0 deterministic local fallback by default)
 * - PRJ-5277: Free-tier Sybil/abuse risk scorer
 *
 * All helpers are pure, synchronous, and edge-safe (no Node-only APIs).
 */

import {
  PLAIN_ENGLISH_PRICE_LIST,
  PRICING_TIERS,
  type PricingTierId,
} from "@meme/shared";
import { isDisposableEmail } from "./abuse-guard";

const DEFAULT_AI_CALL_COST_USD =
  PLAIN_ENGLISH_PRICE_LIST.find((entry) => entry.action === "ai_caption_rewrite")
    ?.estimatedUsd ?? 0.01;

export const DEFAULT_UNIT_COSTS_USD = {
  export: 0.0001,
  render: 0.0002,
  aiCall: DEFAULT_AI_CALL_COST_USD,
  email: 0.0005,
} as const;

const MICRO_USD_SCALE = 1_000_000;

function roundUsd(amountUsd: number): number {
  return Math.round(amountUsd * MICRO_USD_SCALE) / MICRO_USD_SCALE;
}

function nonNegative(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, value);
}

// ---------------------------------------------------------------------------
// PRJ-5273: Unit-economics estimator
// ---------------------------------------------------------------------------

export interface UnitEconomicsInput {
  plan: PricingTierId;
  exports?: number;
  renders?: number;
  aiCalls?: number;
  emailCount?: number;
  exportCostPerUnitUsd?: number;
  renderCostPerUnitUsd?: number;
  aiCostPerCallUsd?: number;
  emailCostPerUnitUsd?: number;
}

export interface UnitEconomicsResult {
  plan: PricingTierId;
  monthlyRevenueUsd: number;
  exportCostUsd: number;
  renderCostUsd: number;
  aiCostUsd: number;
  emailCostUsd: number;
  totalCostUsd: number;
  grossMarginUsd: number;
  grossMarginPercent: number | null;
  costPerExportUsd: number;
  sustainable: boolean;
}

/**
 * Estimates per-account unit economics against tier revenue.
 */
export function estimateUnitEconomics(
  input: UnitEconomicsInput
): UnitEconomicsResult {
  const tier = PRICING_TIERS[input.plan] ?? PRICING_TIERS.anonymous;
  const monthlyRevenueUsd = tier.monthlyPriceUsd;

  const exportsCount = nonNegative(input.exports);
  const rendersCount = nonNegative(input.renders);
  const aiCallsCount = nonNegative(input.aiCalls);
  const emailCount = nonNegative(input.emailCount);

  const exportCostUsd = roundUsd(
    exportsCount * nonNegative(input.exportCostPerUnitUsd ?? DEFAULT_UNIT_COSTS_USD.export)
  );
  const renderCostUsd = roundUsd(
    rendersCount * nonNegative(input.renderCostPerUnitUsd ?? DEFAULT_UNIT_COSTS_USD.render)
  );
  const aiCostUsd = roundUsd(
    aiCallsCount * nonNegative(input.aiCostPerCallUsd ?? DEFAULT_UNIT_COSTS_USD.aiCall)
  );
  const emailCostUsd = roundUsd(
    emailCount * nonNegative(input.emailCostPerUnitUsd ?? DEFAULT_UNIT_COSTS_USD.email)
  );

  const totalCostUsd = roundUsd(exportCostUsd + renderCostUsd + aiCostUsd + emailCostUsd);
  const grossMarginUsd = roundUsd(monthlyRevenueUsd - totalCostUsd);
  const grossMarginPercent =
    monthlyRevenueUsd > 0
      ? Math.round((grossMarginUsd / monthlyRevenueUsd) * 10_000) / 100
      : null;

  const costPerExportUsd =
    exportsCount > 0 ? roundUsd(totalCostUsd / exportsCount) : 0;

  const sustainable =
    monthlyRevenueUsd === 0
      ? aiCostUsd === 0 && totalCostUsd <= 0.05
      : grossMarginUsd >= 0;

  return {
    plan: tier.id,
    monthlyRevenueUsd,
    exportCostUsd,
    renderCostUsd,
    aiCostUsd,
    emailCostUsd,
    totalCostUsd,
    grossMarginUsd,
    grossMarginPercent,
    costPerExportUsd,
    sustainable,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5274: Provider budget alert & hard-cap evaluator
// ---------------------------------------------------------------------------

export type BudgetProvider = "cloudflare" | "ai" | "email";
export type BudgetStatus = "ok" | "warning" | "hard_cap";

export interface ProviderBudgetInput {
  provider: BudgetProvider;
  spentUsd: number;
  budgetUsd: number;
  /** Fraction of budget at which warnings trigger. Default: 0.8 (80%). */
  warningThresholdRatio?: number;
}

export interface ProviderBudgetEvaluation {
  provider: BudgetProvider;
  status: BudgetStatus;
  spentUsd: number;
  budgetUsd: number;
  remainingUsd: number;
  utilizationRatio: number;
  shouldAlert: boolean;
  blocked: boolean;
  message: string;
}

/**
 * Evaluates current spend against a provider budget (`cloudflare`, `ai`, `email`).
 */
export function evaluateProviderBudget(
  input: ProviderBudgetInput
): ProviderBudgetEvaluation {
  const spentUsd = roundUsd(nonNegative(input.spentUsd));
  const budgetUsd = roundUsd(nonNegative(input.budgetUsd));
  const warningThresholdRatio = Math.min(
    1,
    Math.max(0.01, input.warningThresholdRatio ?? 0.8)
  );

  if (budgetUsd === 0) {
    if (spentUsd > 0) {
      return {
        provider: input.provider,
        status: "hard_cap",
        spentUsd,
        budgetUsd,
        remainingUsd: 0,
        utilizationRatio: Infinity,
        shouldAlert: true,
        blocked: true,
        message: `${input.provider} budget is $0.00 and spend ($${spentUsd.toFixed(4)}) exceeds the hard cap.`,
      };
    }

    return {
      provider: input.provider,
      status: "ok",
      spentUsd: 0,
      budgetUsd: 0,
      remainingUsd: 0,
      utilizationRatio: 0,
      shouldAlert: false,
      blocked: false,
      message: `${input.provider} spend is $0.00 within a $0.00 budget.`,
    };
  }

  const remainingUsd = roundUsd(Math.max(0, budgetUsd - spentUsd));
  const utilizationRatio = Math.round((spentUsd / budgetUsd) * 10_000) / 10_000;

  if (spentUsd >= budgetUsd) {
    return {
      provider: input.provider,
      status: "hard_cap",
      spentUsd,
      budgetUsd,
      remainingUsd: 0,
      utilizationRatio,
      shouldAlert: true,
      blocked: true,
      message: `${input.provider} budget hard cap reached ($${spentUsd.toFixed(4)} / $${budgetUsd.toFixed(4)}).`,
    };
  }

  if (utilizationRatio >= warningThresholdRatio) {
    return {
      provider: input.provider,
      status: "warning",
      spentUsd,
      budgetUsd,
      remainingUsd,
      utilizationRatio,
      shouldAlert: true,
      blocked: false,
      message: `${input.provider} budget warning: ${(utilizationRatio * 100).toFixed(1)}% used ($${spentUsd.toFixed(4)} / $${budgetUsd.toFixed(4)}).`,
    };
  }

  return {
    provider: input.provider,
    status: "ok",
    spentUsd,
    budgetUsd,
    remainingUsd,
    utilizationRatio,
    shouldAlert: false,
    blocked: false,
    message: `${input.provider} budget healthy: ${(utilizationRatio * 100).toFixed(1)}% used.`,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5275: Deterministic content-hash render cache & dedupe key builder
// ---------------------------------------------------------------------------

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalize(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

export interface RenderCacheKeyInput {
  templateId: string;
  format: string;
  version?: string;
  [key: string]: unknown;
}

export interface RenderCacheKeyResult {
  key: string;
  contentHash: string;
  dedupeKey: string;
  normalizedInput: string;
}

/**
 * Builds a deterministic, order-independent SHA-256 render cache key and
 * deduplication key for a render request.
 */
export function buildRenderCacheKey(
  input: RenderCacheKeyInput
): RenderCacheKeyResult {
  const version = (input.version ?? "v1").trim() || "v1";
  const normalizedInput = JSON.stringify(canonicalize(input));
  const contentHash = sha256Hex(normalizedInput);

  return {
    key: `render:${version}:${contentHash}`,
    contentHash,
    dedupeKey: `dedupe:${contentHash}`,
    normalizedInput,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5276: AI routing & token-cap guard
// ---------------------------------------------------------------------------

export type AiRouteMode = "deterministic_local" | "paid_ai";

export interface AiRouteInput {
  task: string;
  aiCapUsd: number;
  currentSpentUsd?: number;
  estimatedUsd?: number;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  requestedInputTokens?: number;
  requestedOutputTokens?: number;
  approvalConfirmed?: boolean;
  killSwitchEngaged?: boolean;
  allowPaidAi?: boolean;
}

export interface AiRouteDecision {
  route: AiRouteMode;
  provider: "local" | "paid";
  estimatedUsd: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  tokenCapExceeded: boolean;
  fallbackUsed: boolean;
  reason: string;
}

const DEFAULT_MAX_INPUT_TOKENS = 1_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 250;

/**
 * Routes an AI request to either deterministic $0 local captioning or paid AI.
 * Defaults to deterministic $0 local captioning whenever the AI cap is $0,
 * approval is missing, the kill switch is engaged, or token/budget caps are hit.
 */
export function selectAiRoute(input: AiRouteInput): AiRouteDecision {
  const aiCapUsd = roundUsd(nonNegative(input.aiCapUsd));
  const currentSpentUsd = roundUsd(nonNegative(input.currentSpentUsd));
  const estimatedUsd = roundUsd(
    nonNegative(input.estimatedUsd ?? DEFAULT_UNIT_COSTS_USD.aiCall)
  );
  const maxInputTokens = Math.max(
    1,
    Math.floor(input.maxInputTokens ?? DEFAULT_MAX_INPUT_TOKENS)
  );
  const maxOutputTokens = Math.max(
    1,
    Math.floor(input.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS)
  );
  const requestedInputTokens = Math.max(
    0,
    Math.floor(input.requestedInputTokens ?? 0)
  );
  const requestedOutputTokens = Math.max(
    0,
    Math.floor(input.requestedOutputTokens ?? 0)
  );

  const localFallback = (
    reason: string,
    tokenCapExceeded = false
  ): AiRouteDecision => ({
    route: "deterministic_local",
    provider: "local",
    estimatedUsd: 0,
    maxInputTokens,
    maxOutputTokens,
    tokenCapExceeded,
    fallbackUsed: true,
    reason,
  });

  if (input.killSwitchEngaged) {
    return localFallback("kill_switch");
  }

  if (aiCapUsd === 0) {
    return localFallback("ai_cap_zero");
  }

  if (input.allowPaidAi === false) {
    return localFallback("paid_ai_disabled");
  }

  if (input.approvalConfirmed !== true) {
    return localFallback("approval_required");
  }

  if (
    requestedInputTokens > maxInputTokens ||
    requestedOutputTokens > maxOutputTokens
  ) {
    return localFallback("token_cap_exceeded", true);
  }

  if (roundUsd(currentSpentUsd + estimatedUsd) > aiCapUsd) {
    return localFallback("budget_cap_exceeded");
  }

  return {
    route: "paid_ai",
    provider: "paid",
    estimatedUsd,
    maxInputTokens,
    maxOutputTokens,
    tokenCapExceeded: false,
    fallbackUsed: false,
    reason: "approved_within_cap",
  };
}

// ---------------------------------------------------------------------------
// PRJ-5277: Free-tier Sybil/abuse risk scorer
// ---------------------------------------------------------------------------

export type AbuseRiskLevel = "low" | "medium" | "high" | "critical";
export type AbuseRiskAction = "allow" | "challenge" | "block";

export interface AbuseRiskInput {
  email?: string;
  isDisposableEmail?: boolean;
  signupVelocityPerHour?: number;
  ipBurstCount?: number;
  verificationMissing?: boolean;
}

export interface AbuseRiskResult {
  score: number;
  level: AbuseRiskLevel;
  signals: string[];
  action: AbuseRiskAction;
}

/**
 * Computes a 0..100 Sybil/abuse risk score for free-tier requests by combining
 * signup velocity, disposable email detection, IP burst volume, and missing
 * verification signals.
 */
export function scoreAbuseRisk(input: AbuseRiskInput): AbuseRiskResult {
  let score = 0;
  const signals: string[] = [];

  const disposable =
    input.isDisposableEmail === true ||
    (typeof input.email === "string" && isDisposableEmail(input.email));
  if (disposable) {
    score += 35;
    signals.push("disposable_email");
  }

  if (input.verificationMissing) {
    score += 20;
    signals.push("missing_verification");
  }

  const signupVelocity = nonNegative(input.signupVelocityPerHour);
  if (signupVelocity >= 10) {
    score += 30;
    signals.push("signup_velocity_extreme");
  } else if (signupVelocity >= 5) {
    score += 20;
    signals.push("signup_velocity_high");
  } else if (signupVelocity >= 3) {
    score += 10;
    signals.push("signup_velocity_elevated");
  }

  const ipBurst = nonNegative(input.ipBurstCount);
  if (ipBurst >= 100) {
    score += 30;
    signals.push("ip_burst_extreme");
  } else if (ipBurst >= 50) {
    score += 20;
    signals.push("ip_burst_high");
  } else if (ipBurst >= 20) {
    score += 10;
    signals.push("ip_burst_elevated");
  }

  const clampedScore = Math.min(100, score);

  let level: AbuseRiskLevel;
  let action: AbuseRiskAction;
  if (clampedScore >= 75) {
    level = "critical";
    action = "block";
  } else if (clampedScore >= 50) {
    level = "high";
    action = "challenge";
  } else if (clampedScore >= 25) {
    level = "medium";
    action = "challenge";
  } else {
    level = "low";
    action = "allow";
  }

  return {
    score: clampedScore,
    level,
    signals,
    action,
  };
}
