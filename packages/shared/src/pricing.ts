/**
 * Transparent pricing model and no-dark-patterns guard.
 *
 * Covers:
 * - PRJ-5259: Transparent pricing tiers (anonymous & free: $0, watermark-free export,
 *   unlimited local edits, $0 AI cap by default; optional paid pro tier)
 * - PRJ-5260: No-dark-patterns guard for checkout/pricing copy and ethical checkout invariants
 */

export type PricingTierId = "anonymous" | "free" | "pro";

export interface PricingTierConfig {
  id: PricingTierId;
  label: string;
  monthlyPriceUsd: number;
  priceLabel: string;
  watermarkFreeExport: boolean;
  unlimitedLocalEdits: boolean;
  localEditsLimit: number | null;
  aiCapUsdByDefault: number;
  requiresAccount: boolean;
  autoRenewDisclosureRequired: boolean;
  cancelPathAlwaysVisible: boolean;
  summary: string;
  includedFeatures: readonly string[];
}

export const PRICING_TIERS: Readonly<Record<PricingTierId, PricingTierConfig>> = {
  anonymous: {
    id: "anonymous",
    label: "Anonymous",
    monthlyPriceUsd: 0,
    priceLabel: "$0 (No account required)",
    watermarkFreeExport: true,
    unlimitedLocalEdits: true,
    localEditsLimit: null,
    aiCapUsdByDefault: 0,
    requiresAccount: false,
    autoRenewDisclosureRequired: false,
    cancelPathAlwaysVisible: true,
    summary: "Create and export memes locally with zero cost, zero watermarks, and no sign-up.",
    includedFeatures: [
      "$0 cost with no credit card required",
      "Watermark-free PNG/WebP/JPEG exports",
      "Unlimited local template edits",
      "$0 AI spend cap by default (paid AI off)",
    ],
  },
  free: {
    id: "free",
    label: "Free",
    monthlyPriceUsd: 0,
    priceLabel: "$0 (Free forever)",
    watermarkFreeExport: true,
    unlimitedLocalEdits: true,
    localEditsLimit: null,
    aiCapUsdByDefault: 0,
    requiresAccount: true,
    autoRenewDisclosureRequired: false,
    cancelPathAlwaysVisible: true,
    summary: "Save projects across sessions for free with full watermark-free exports and $0 AI cap by default.",
    includedFeatures: [
      "$0/month forever with no hidden fees",
      "Watermark-free PNG/WebP/JPEG exports",
      "Unlimited local template edits",
      "$0 AI spend cap by default (opt-in only)",
      "Cross-session saves and preferences",
    ],
  },
  pro: {
    id: "pro",
    label: "Pro",
    monthlyPriceUsd: 9,
    priceLabel: "$9/month (Optional)",
    watermarkFreeExport: true,
    unlimitedLocalEdits: true,
    localEditsLimit: null,
    aiCapUsdByDefault: 5,
    requiresAccount: true,
    autoRenewDisclosureRequired: true,
    cancelPathAlwaysVisible: true,
    summary: "Optional monthly plan with transparent billing, upfront totals, one-click cancellation, and a capped AI allowance.",
    includedFeatures: [
      "Transparent $9/month billing shown upfront",
      "Watermark-free PNG/WebP/JPEG exports",
      "Unlimited local template edits",
      "Default $5/month hard AI spend cap",
      "Cancel anytime from Account Settings",
    ],
  },
} as const;

export type DarkPatternCategory =
  | "false_scarcity"
  | "artificial_urgency"
  | "hidden_auto_renew"
  | "pre_checked_option"
  | "confirmshaming";

export interface DarkPatternRule {
  category: DarkPatternCategory;
  label: string;
  pattern: RegExp;
  reason: string;
}

export interface DarkPatternFinding {
  category: DarkPatternCategory;
  label: string;
  match: string;
  reason: string;
}

export interface DarkPatternCheckResult {
  clean: boolean;
  findings: DarkPatternFinding[];
}

const DARK_PATTERN_RULES: readonly DarkPatternRule[] = [
  {
    category: "false_scarcity",
    label: "only 1 left",
    pattern: /\bonly\s+\d+\s+left\b/i,
    reason: "Artificial scarcity pressures users with misleading availability claims.",
  },
  {
    category: "artificial_urgency",
    label: "hurry",
    pattern: /\bhurry\b/i,
    reason: "Artificial urgency rushes users into unplanned purchases or upgrades.",
  },
  {
    category: "artificial_urgency",
    label: "limited time only",
    pattern: /\blimited[\s-]time\s+only\b/i,
    reason: "Countdown or limited-time pressure obscures calm price comparison.",
  },
  {
    category: "hidden_auto_renew",
    label: "auto-renew hidden",
    pattern: /\b(?:auto[\s-]?renew\s+hidden|hidden\s+auto[\s-]?renew|automatically\s+renews?\s+in\s+(?:the\s+)?fine\s+print)\b/i,
    reason: "Recurring charges must be disclosed plainly upfront, never buried or hidden.",
  },
  {
    category: "pre_checked_option",
    label: "pre-checked",
    pattern: /\b(?:pre[\s-]?checked|pre[\s-]?selected\s+add[\s-]?on|already\s+checked\s+for\s+you)\b/i,
    reason: "Optional add-ons and paid upgrades must never be pre-checked or pre-selected.",
  },
  {
    category: "confirmshaming",
    label: "confirmshaming",
    pattern: /\b(?:confirmshaming|no\s+thanks,\s*i\s+(?:prefer|hate|love\s+paying\s+more)|no,\s*i\s+don'?t\s+want\s+to\s+save|i'?ll\s+pay\s+full\s+price)\b/i,
    reason: "Decline options must be neutral and respectful, never manipulative or shaming.",
  },
];

/**
 * Scans pricing or checkout copy for deceptive dark patterns (PRJ-5260).
 */
export function checkDarkPatterns(copy: string): DarkPatternCheckResult {
  const findings: DarkPatternFinding[] = [];

  for (const rule of DARK_PATTERN_RULES) {
    const match = rule.pattern.exec(copy);
    if (match) {
      findings.push({
        category: rule.category,
        label: rule.label,
        match: match[0],
        reason: rule.reason,
      });
    }
  }

  return {
    clean: findings.length === 0,
    findings,
  };
}

export interface CheckoutOptionsInput {
  preselectedAddOns: boolean;
  cancelPathVisible: boolean;
  totalShownUpfront: boolean;
}

export type CheckoutViolationCode =
  | "preselected_add_ons"
  | "hidden_cancel_path"
  | "hidden_total";

export interface CheckoutViolation {
  code: CheckoutViolationCode;
  message: string;
}

export interface CheckoutValidationResult {
  valid: boolean;
  violations: CheckoutViolation[];
}

/**
 * Enforces ethical checkout invariants (PRJ-5260):
 * - No preselected add-ons
 * - Visible cancel path
 * - Full total shown upfront
 */
export function validateCheckoutOptions(options: CheckoutOptionsInput): CheckoutValidationResult {
  const violations: CheckoutViolation[] = [];

  if (options.preselectedAddOns) {
    violations.push({
      code: "preselected_add_ons",
      message: "Add-ons must not be preselected at checkout.",
    });
  }

  if (!options.cancelPathVisible) {
    violations.push({
      code: "hidden_cancel_path",
      message: "The cancellation path must remain clearly visible before and after checkout.",
    });
  }

  if (!options.totalShownUpfront) {
    violations.push({
      code: "hidden_total",
      message: "The full total due must be shown upfront before the user confirms payment.",
    });
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
