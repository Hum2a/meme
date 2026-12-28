export type TypographyStepName =
  | "xs"
  | "sm"
  | "base"
  | "lg"
  | "xl"
  | "2xl"
  | "3xl"
  | "4xl";

export interface TypographyStep {
  name: TypographyStepName;
  sizePx: number;
  lineHeight: number;
  weight: number;
}

/**
 * Ordered typography scale from xs to 4xl with pixel sizes, line-height ratios,
 * and standard numeric font weights.
 */
export const TYPOGRAPHY_SCALE: readonly TypographyStep[] = [
  { name: "xs", sizePx: 12, lineHeight: 1.33, weight: 400 },
  { name: "sm", sizePx: 14, lineHeight: 1.43, weight: 400 },
  { name: "base", sizePx: 16, lineHeight: 1.5, weight: 400 },
  { name: "lg", sizePx: 18, lineHeight: 1.56, weight: 500 },
  { name: "xl", sizePx: 20, lineHeight: 1.4, weight: 600 },
  { name: "2xl", sizePx: 24, lineHeight: 1.33, weight: 600 },
  { name: "3xl", sizePx: 30, lineHeight: 1.2, weight: 700 },
  { name: "4xl", sizePx: 36, lineHeight: 1.11, weight: 700 },
];

export const MIN_LINE_HEIGHT_RATIO = 1.0;
export const MAX_LINE_HEIGHT_RATIO = 2.0;

const KEBAB_CASE_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function normalizeHex(hex: string): string {
  const lower = hex.toLowerCase();
  if (lower.length === 4) {
    return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  }
  return lower;
}

export interface TokenLintIssue {
  token: string;
  value: string;
  code: "invalid-name" | "invalid-hex" | "duplicate-value";
  severity: "error" | "warning";
  message: string;
}

export interface DuplicateTokenGroup {
  value: string;
  tokens: string[];
}

export interface ColorTokenLintResult {
  valid: boolean;
  issues: TokenLintIssue[];
  errors: string[];
  duplicates: DuplicateTokenGroup[];
}

/**
 * Lints a color token map (PRJ-4419):
 * - Token names must be lowercase kebab-case.
 * - Token values must be valid #RGB or #RRGGBB hex strings.
 * - Duplicate normalized hex values across tokens are flagged as warnings.
 */
export function lintColorTokens(
  tokens: Record<string, string>
): ColorTokenLintResult {
  const issues: TokenLintIssue[] = [];
  const errors: string[] = [];
  const valueToTokens = new Map<string, string[]>();

  for (const [token, value] of Object.entries(tokens)) {
    if (!KEBAB_CASE_RE.test(token)) {
      const message = `Token name "${token}" must be lowercase kebab-case.`;
      issues.push({
        token,
        value,
        code: "invalid-name",
        severity: "error",
        message,
      });
      errors.push(message);
    }

    if (typeof value !== "string" || !HEX_COLOR_RE.test(value)) {
      const message = `Token "${token}" has invalid hex color "${String(value)}" (expected #RGB or #RRGGBB).`;
      issues.push({
        token,
        value: String(value),
        code: "invalid-hex",
        severity: "error",
        message,
      });
      errors.push(message);
      continue;
    }

    const normalized = normalizeHex(value);
    const existing = valueToTokens.get(normalized);
    if (existing) {
      existing.push(token);
      issues.push({
        token,
        value: normalized,
        code: "duplicate-value",
        severity: "warning",
        message: `Token "${token}" duplicates color ${normalized} already assigned to "${existing[0]}".`,
      });
    } else {
      valueToTokens.set(normalized, [token]);
    }
  }

  const duplicates: DuplicateTokenGroup[] = [];
  for (const [value, tokenNames] of valueToTokens.entries()) {
    if (tokenNames.length > 1) {
      duplicates.push({ value, tokens: tokenNames });
    }
  }

  return {
    valid: errors.length === 0,
    issues,
    errors,
    duplicates,
  };
}

export interface TypographyLintIssue {
  step: string;
  code:
    | "empty-scale"
    | "invalid-size"
    | "non-monotonic-size"
    | "invalid-line-height"
    | "invalid-weight";
  message: string;
}

export interface TypographyScaleLintResult {
  valid: boolean;
  issues: TypographyLintIssue[];
  errors: string[];
}

/**
 * Validates a typography scale (PRJ-4429):
 * - Scale must not be empty.
 * - sizePx must be finite, positive, and strictly increasing across steps.
 * - lineHeight must be within [1.0, 2.0].
 * - weight must be a finite positive number.
 */
export function lintTypographyScale(
  scale: readonly TypographyStep[] = TYPOGRAPHY_SCALE
): TypographyScaleLintResult {
  const issues: TypographyLintIssue[] = [];

  if (scale.length === 0) {
    issues.push({
      step: "",
      code: "empty-scale",
      message: "Typography scale must contain at least one step.",
    });
    return {
      valid: false,
      issues,
      errors: issues.map((i) => i.message),
    };
  }

  let previousSize = -Infinity;
  let previousStep = "";

  for (const entry of scale) {
    if (!Number.isFinite(entry.sizePx) || entry.sizePx <= 0) {
      issues.push({
        step: entry.name,
        code: "invalid-size",
        message: `Step "${entry.name}" has invalid sizePx (${entry.sizePx}); expected a finite positive number.`,
      });
    } else if (entry.sizePx <= previousSize) {
      issues.push({
        step: entry.name,
        code: "non-monotonic-size",
        message: `Step "${entry.name}" sizePx (${entry.sizePx}) must be strictly greater than "${previousStep}" (${previousSize}).`,
      });
    }

    if (
      !Number.isFinite(entry.lineHeight) ||
      entry.lineHeight < MIN_LINE_HEIGHT_RATIO ||
      entry.lineHeight > MAX_LINE_HEIGHT_RATIO
    ) {
      issues.push({
        step: entry.name,
        code: "invalid-line-height",
        message: `Step "${entry.name}" lineHeight (${entry.lineHeight}) must be between ${MIN_LINE_HEIGHT_RATIO} and ${MAX_LINE_HEIGHT_RATIO}.`,
      });
    }

    if (!Number.isFinite(entry.weight) || entry.weight <= 0) {
      issues.push({
        step: entry.name,
        code: "invalid-weight",
        message: `Step "${entry.name}" has invalid weight (${entry.weight}); expected a finite positive number.`,
      });
    }

    if (Number.isFinite(entry.sizePx) && entry.sizePx > 0) {
      previousSize = entry.sizePx;
      previousStep = entry.name;
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    errors: issues.map((i) => i.message),
  };
}
