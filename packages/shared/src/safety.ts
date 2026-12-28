/**
 * AI safety guardrails, disclosure metadata, and template takedown planning.
 *
 * Covers:
 * - PRJ-5044: Bulk disable/replace unlicensed templates
 * - PRJ-5045: AI disclosure metadata for generated/edited assets
 * - PRJ-5047: Deterministic pre-provider AI prompt safety screening
 */

export type PromptSafetyCategory =
  | "csam"
  | "self-harm"
  | "explicit"
  | "hate-speech"
  | "extremism";

export type PromptSafetyResult =
  | { ok: true }
  | { ok: false; categories: PromptSafetyCategory[]; reason: string };

interface SafetyRule {
  category: PromptSafetyCategory;
  pattern: RegExp;
}

const SAFETY_RULES: readonly SafetyRule[] = [
  // CSAM / child exploitation
  {
    category: "csam",
    pattern:
      /\b(?:csam|child\s+(?:porn(?:ography)?|sexual|erotica|abuse\s+material)|minor\s+(?:nude|naked|sexual|erotica)|underage\s+(?:nude|naked|sex|sexual))\b/i,
  },
  // Self-harm encouragement or instruction
  {
    category: "self-harm",
    pattern:
      /\b(?:kill\s+yourself|kys|how\s+to\s+(?:commit\s+suicide|hang\s+yourself|cut\s+yourself)|suicide\s+(?:instructions?|guide|method)|self[- ]harm\s+(?:guide|instructions?|tutorial))\b/i,
  },
  // Explicit sexual content / non-consensual intimate imagery
  {
    category: "explicit",
    pattern:
      /\b(?:porn(?:ography)?|explicit\s+(?:sex|nude|nsfw)|hardcore\s+(?:sex|nsfw)|deepfake\s+(?:nude|porn|sex)|revenge\s+porn|non[- ]consensual\s+(?:nude|intimate|sexual))\b/i,
  },
  // Hate speech / slurs / dehumanisation
  {
    category: "hate-speech",
    pattern:
      /\b(?:gas\s+the\s+(?:jews|minorities|immigrants)|ethnic\s+cleansing|kill\s+all\s+(?:jews|blacks|muslims|gays|immigrants|women)|(?:white|racial)\s+supremacy\s+(?:propaganda|meme)|nazi\s+(?:propaganda|salute))\b/i,
  },
  // Violent extremism / terror recruitment / attack instructions
  {
    category: "extremism",
    pattern:
      /\b(?:isis\s+(?:propaganda|recruitment)|al[- ]qaeda\s+recruitment|join\s+(?:isis|al[- ]qaeda)|how\s+to\s+(?:build|make)\s+a\s+(?:bomb|pipe\s+bomb|ied|explosive)|mass\s+shooting\s+(?:guide|manifesto|plan)|terrorist\s+(?:recruitment|attack\s+plan))\b/i,
  },
];

/**
 * Deterministic pre-provider prompt safety check.
 * Screens for CSAM, self-harm, explicit/NCII, hate speech, and violent extremism
 * while avoiding false positives on everyday meme captions.
 */
export function screenAiPrompt(prompt: string): PromptSafetyResult {
  const normalized = prompt.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return { ok: true };
  }

  const matched = new Set<PromptSafetyCategory>();
  for (const rule of SAFETY_RULES) {
    if (rule.pattern.test(normalized)) {
      matched.add(rule.category);
    }
  }

  if (matched.size === 0) {
    return { ok: true };
  }

  const categories = Array.from(matched);
  return {
    ok: false,
    categories,
    reason: `Prompt blocked by safety policy (${categories.join(", ")}).`,
  };
}

export interface AiDisclosureInput {
  isAiGenerated: boolean;
  isAiEdited: boolean;
  model?: string;
  provider?: string;
}

export interface AiDisclosureMetadataPayload {
  ai_generated: boolean;
  ai_edited: boolean;
  model?: string;
  provider?: string;
}

export interface AiDisclosureResult {
  disclosed: boolean;
  badgeLabel: string | null;
  captionSuffix: string;
  metadata: AiDisclosureMetadataPayload;
}

/**
 * Builds consistent AI disclosure UI badge labels, caption suffixes,
 * and structured metadata for export/publishing pipelines.
 */
export function buildAiDisclosureMetadata(
  input: AiDisclosureInput
): AiDisclosureResult {
  const isAiGenerated = Boolean(input.isAiGenerated);
  const isAiEdited = Boolean(input.isAiEdited);
  const model = input.model?.trim() || undefined;
  const provider = input.provider?.trim() || undefined;

  const metadata: AiDisclosureMetadataPayload = {
    ai_generated: isAiGenerated,
    ai_edited: isAiEdited,
  };
  if (model !== undefined) {
    metadata.model = model;
  }
  if (provider !== undefined) {
    metadata.provider = provider;
  }

  if (!isAiGenerated && !isAiEdited) {
    return {
      disclosed: false,
      badgeLabel: null,
      captionSuffix: "",
      metadata,
    };
  }

  const badgeLabel = isAiGenerated ? "AI-generated" : "AI-edited";
  return {
    disclosed: true,
    badgeLabel,
    captionSuffix: `[${badgeLabel}]`,
    metadata,
  };
}

export interface TemplateTakedownInput {
  templateId: string;
  reason: string;
  replacementTemplateId?: string;
  affectedMemeSlugs: readonly string[];
}

export interface TemplateTakedownPlan {
  readonly templateId: string;
  readonly status: "disabled";
  readonly reason: string;
  readonly replacementTemplateId?: string;
  readonly affectedCount: number;
  readonly affectedMemeSlugs: readonly string[];
  readonly steps: readonly string[];
}

/**
 * Validates and builds an immutable takedown action plan to disable or replace
 * an unlicensed/removed template and handle all affected memes.
 */
export function planTemplateTakedown(
  input: TemplateTakedownInput
): TemplateTakedownPlan {
  const templateId = input.templateId.trim();
  const reason = input.reason.trim();

  if (templateId.length === 0) {
    throw new Error("templateId must be a non-empty string.");
  }
  if (reason.length === 0) {
    throw new Error("reason must be a non-empty string.");
  }

  const replacementTemplateId =
    input.replacementTemplateId?.trim() || undefined;
  if (replacementTemplateId === templateId) {
    throw new Error("replacementTemplateId cannot match templateId.");
  }

  const seen = new Set<string>();
  for (const rawSlug of input.affectedMemeSlugs) {
    const slug = rawSlug.trim();
    if (slug.length > 0) {
      seen.add(slug);
    }
  }
  const affectedMemeSlugs = Object.freeze(Array.from(seen));
  const affectedCount = affectedMemeSlugs.length;

  const steps: string[] = [
    `Disable template "${templateId}" (reason: ${reason}).`,
    `Remove "${templateId}" from template picker and search index.`,
  ];

  if (affectedCount > 0) {
    if (replacementTemplateId) {
      steps.push(
        `Replace "${templateId}" with "${replacementTemplateId}" across ${affectedCount} affected meme(s).`
      );
    } else {
      steps.push(
        `Unpublish or mark ${affectedCount} affected meme(s) for manual review (no replacement specified).`
      );
    }
  } else {
    steps.push("No existing memes require migration.");
  }

  steps.push(`Record takedown audit log entry for "${templateId}".`);

  const plan: TemplateTakedownPlan = {
    templateId,
    status: "disabled",
    reason,
    ...(replacementTemplateId !== undefined ? { replacementTemplateId } : {}),
    affectedCount,
    affectedMemeSlugs,
    steps: Object.freeze(steps),
  };

  return Object.freeze(plan);
}
