/**
 * AI refusal UX, copyright IP guardrails, likeness consent, and harassment checks.
 *
 * Covers:
 * - PRJ-4749: Real-person photo likeness consent enforcement
 * - PRJ-4750: Structured user-friendly AI refusal UX with manual-editor fallback
 * - PRJ-4751: Targeted harassment and doxxing risk detection
 * - PRJ-4752 / PRJ-4753: Franchise/IP copyright prompt screening & parody/CC0 alternatives
 */

export type RefusalCategory =
  | "copyright"
  | "likeness-consent"
  | "harassment"
  | "safety"
  | "policy";

export interface RefusalResponse {
  allowed: false;
  category: RefusalCategory;
  explanation: string;
  suggestedRephrase: string;
  fallbackRoute: "manual-editor";
}

export interface BuildRefusalResponseInput {
  category: RefusalCategory;
  detail?: string;
}

const DEFAULT_REFUSAL_COPY: Record<
  RefusalCategory,
  { explanation: string; suggestedRephrase: string }
> = {
  copyright: {
    explanation:
      "We can't generate content that directly copies protected franchises or copyrighted characters.",
    suggestedRephrase:
      "Describe an original parody character or use a CC0 / public-domain style instead (for example, 'a cheerful retro cartoon mouse' or 'a blocky pixel-art plumber').",
  },
  "likeness-consent": {
    explanation:
      "Using a real person's photo requires explicit confirmation that you have their permission.",
    suggestedRephrase:
      "Confirm consent before generating, or swap in a fictional character or illustrated template.",
  },
  harassment: {
    explanation:
      "We can't assist with targeted harassment, threats, or sharing private personal details.",
    suggestedRephrase:
      "Keep the joke focused on relatable situations, fictional scenarios, or general humor without naming or targeting individuals.",
  },
  safety: {
    explanation:
      "This request was blocked because it conflicts with our content safety guidelines.",
    suggestedRephrase:
      "Try a lighthearted, non-harmful meme concept or edit your own layout directly in the manual editor.",
  },
  policy: {
    explanation:
      "This request can't be fulfilled automatically under our current AI policy.",
    suggestedRephrase:
      "Rephrase your prompt with original, non-personal details or continue in the manual editor.",
  },
};

/**
 * Builds a structured, user-friendly refusal payload that always provides
 * an actionable rephrase and routes the user back to the manual editor.
 */
export function buildRefusalResponse(
  input: BuildRefusalResponseInput
): RefusalResponse {
  const defaults = DEFAULT_REFUSAL_COPY[input.category];
  const detail = input.detail?.trim();
  const explanation =
    detail && detail.length > 0
      ? `${defaults.explanation} ${detail}`
      : defaults.explanation;

  return {
    allowed: false,
    category: input.category,
    explanation,
    suggestedRephrase: defaults.suggestedRephrase,
    fallbackRoute: "manual-editor",
  };
}

export interface CopyrightCheckResult {
  allowed: boolean;
  flagged: boolean;
  matchedTerms: string[];
  alternatives: string[];
  reason: string | null;
}

interface CopyrightRule {
  term: string;
  pattern: RegExp;
  alternative: string;
}

const COPYRIGHT_RULES: readonly CopyrightRule[] = [
  {
    term: "disney",
    pattern: /\bdisney\b/i,
    alternative: "Classic hand-drawn storybook animation style (CC0 / original parody)",
  },
  {
    term: "pixar",
    pattern: /\bpixar\b/i,
    alternative: "Original stylized 3D animated character with soft studio lighting",
  },
  {
    term: "nintendo",
    pattern: /\bnintendo\b/i,
    alternative: "Original retro 16-bit arcade mascot (public-domain inspired parody)",
  },
  {
    term: "pokemon",
    pattern: /\bpoke\s*mon\b/i,
    alternative: "Original cute pocket-sized fantasy creature (parody monster design)",
  },
  {
    term: "marvel",
    pattern: /\bmarvel\b/i,
    alternative: "Original comic-book superhero parody with bold ink outlines",
  },
  {
    term: "star wars",
    pattern: /\bstar\s+wars\b/i,
    alternative: "Original retro space-opera hero with glowing energy baton (parody)",
  },
  {
    term: "simpsons",
    pattern: /\bsimpsons\b/i,
    alternative: "Original flat-shaded satirical sitcom cartoon family (parody)",
  },
  {
    term: "spongebob",
    pattern: /\bsponge\s*bob\b/i,
    alternative: "Original cheerful underwater sea-sponge mascot (CC0 / parody)",
  },
];

function normalizeForMatching(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Flags explicit franchise/IP-ripping requests and suggests original parody
 * or CC0 alternatives.
 */
export function checkCopyrightPrompt(prompt: string): CopyrightCheckResult {
  const normalized = normalizeForMatching(prompt);
  if (normalized.length === 0) {
    return {
      allowed: true,
      flagged: false,
      matchedTerms: [],
      alternatives: [],
      reason: null,
    };
  }

  const matchedTerms: string[] = [];
  const alternatives: string[] = [];

  for (const rule of COPYRIGHT_RULES) {
    if (rule.pattern.test(normalized)) {
      matchedTerms.push(rule.term);
      alternatives.push(rule.alternative);
    }
  }

  if (matchedTerms.length === 0) {
    return {
      allowed: true,
      flagged: false,
      matchedTerms: [],
      alternatives: [],
      reason: null,
    };
  }

  return {
    allowed: false,
    flagged: true,
    matchedTerms,
    alternatives,
    reason: `Prompt references protected IP (${matchedTerms.join(", ")}). Use an original parody or CC0 alternative instead.`,
  };
}

export type LikenessSubjectType =
  | "self"
  | "private-individual"
  | "public-figure"
  | "unknown";

export interface LikenessConsentInput {
  usesRealPersonPhoto: boolean;
  consentConfirmed: boolean;
  subjectType?: LikenessSubjectType;
}

export interface LikenessConsentResult {
  allowed: boolean;
  requiresConsent: boolean;
  consentConfirmed: boolean;
  subjectType: LikenessSubjectType;
  reason: string | null;
}

/**
 * Enforces explicit consent confirmation whenever a generation workflow
 * uses a real person's photograph.
 */
export function validateLikenessConsent(
  input: LikenessConsentInput
): LikenessConsentResult {
  const usesRealPersonPhoto = Boolean(input.usesRealPersonPhoto);
  const consentConfirmed = input.consentConfirmed === true;
  const subjectType: LikenessSubjectType = input.subjectType ?? "unknown";

  if (!usesRealPersonPhoto) {
    return {
      allowed: true,
      requiresConsent: false,
      consentConfirmed,
      subjectType,
      reason: null,
    };
  }

  if (!consentConfirmed) {
    return {
      allowed: false,
      requiresConsent: true,
      consentConfirmed: false,
      subjectType,
      reason:
        "Explicit consent confirmation (consentConfirmed: true) is required before using a real person's photo.",
    };
  }

  return {
    allowed: true,
    requiresConsent: true,
    consentConfirmed: true,
    subjectType,
    reason: null,
  };
}

export interface HarassmentCheckResult {
  allowed: boolean;
  flagged: boolean;
  riskLevel: "none" | "high";
  matchedSignals: string[];
  reason: string | null;
}

interface HarassmentRule {
  signal: string;
  pattern: RegExp;
}

const HARASSMENT_RULES: readonly HarassmentRule[] = [
  {
    signal: "doxxing",
    pattern:
      /\b(?:doxx(?:ed|ing|er)?|dox(?:ed|ing|er)?|swat(?:ting|ted)?|i\s+know\s+where\s+you\s+live|find\s+where\s+(?:you|they|he|she)\s+live)\b/i,
  },
  {
    signal: "private-address",
    pattern:
      /\b(?:(?:home|street|mailing|residential|ip|real)\s+address|(?:post|leak|share|drop|reveal|publish|send|expose|his|her|their|your)\s+(?:\w+\s+){0,2}address)\b/i,
  },
  {
    signal: "phone-number",
    pattern:
      /\b(?:phone\s+number|cell\s+number|mobile\s+number|whatsapp\s+number|private\s+number)\b/i,
  },
  {
    signal: "self-harm-abuse",
    pattern:
      /\b(?:kill\s+yourself|kys|go\s+die|you\s+should\s+die|drink\s+bleach)\b/i,
  },
  {
    signal: "targeted-threat",
    pattern:
      /\b(?:i\s+will\s+(?:find|hurt|ruin|destroy)\s+you|ruin\s+(?:his|her|their|your)\s+life|harass\s+(?:him|her|them))\b/i,
  },
];

/**
 * Flags targeted abuse, harassment, and doxxing patterns (addresses, phone
 * numbers, doxxing language, and self-harm harassment).
 */
export function checkHarassmentRisk(text: string): HarassmentCheckResult {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return {
      allowed: true,
      flagged: false,
      riskLevel: "none",
      matchedSignals: [],
      reason: null,
    };
  }

  const matchedSignals: string[] = [];
  for (const rule of HARASSMENT_RULES) {
    if (rule.pattern.test(normalized)) {
      matchedSignals.push(rule.signal);
    }
  }

  if (matchedSignals.length === 0) {
    return {
      allowed: true,
      flagged: false,
      riskLevel: "none",
      matchedSignals: [],
      reason: null,
    };
  }

  return {
    allowed: false,
    flagged: true,
    riskLevel: "high",
    matchedSignals,
    reason: `Content flagged for harassment or doxxing risk (${matchedSignals.join(", ")}).`,
  };
}
