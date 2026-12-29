/**
 * Edge-safe AI image generation specs, edits, styles, seeds, recovery, and provenance.
 *
 * Zero Node-only dependencies. Reuses `$0` default spend gate (`./policy`),
 * prompt safety & disclosure helpers (`./safety`), IP/consent guardrails
 * (`./ai-policy`), retry backoff (`./providers`), and panel geometry (`./panel-layouts`).
 *
 * Covers:
 * - PRJ-4685: Text-to-image base generation spec stripping baked caption text
 * - PRJ-4686: Image edit-by-instruction spec
 * - PRJ-4687: Inpainting mask & feather validator
 * - PRJ-4688: Outpainting aspect-ratio extension planner
 * - PRJ-4689: Style presets (photo, cartoon, anime, pixel, sticker, 3d-render)
 * - PRJ-4690: Character consistency reference-image spec
 * - PRJ-4691: Deterministic seed control & rerun helper
 * - PRJ-4692: Face/hand quick-fix pass spec
 * - PRJ-4693: Transparent sticker cutout spec
 * - PRJ-4694: Panel-by-panel shared-style comic spec
 * - PRJ-4695: Generation failure recovery retry ladder & partial-result manifest
 * - PRJ-4696: AI watermark & provenance metadata helper
 */

import {
  buildRefusalResponse,
  checkCopyrightPrompt,
  type CopyrightCheckResult,
  type LikenessConsentResult,
  type LikenessSubjectType,
  type RefusalResponse,
  validateLikenessConsent,
} from "./ai-policy";
import { computePanelRects, type PanelLayoutId, type PanelRect } from "./panel-layouts";
import { DEFAULT_AI_SPEND_CAP_USD, estimateAiCost } from "./policy";
import { computeRetryBackoffMs } from "./providers";
import {
  buildAiDisclosureMetadata,
  type AiDisclosureResult,
  type PromptSafetyResult,
  screenAiPrompt,
} from "./safety";
import type { AiEstimateResponse } from "./schemas";

/* -------------------------------------------------------------------------- */
/* Shared constants & edge-safe utilities                                     */
/* -------------------------------------------------------------------------- */

export const MAX_IMAGE_SEED = 0xffffffff;
export const MIN_IMAGE_DIMENSION_PX = 200;
export const MAX_IMAGE_DIMENSION_PX = 4096;
export const DEFAULT_IMAGE_WIDTH_PX = 1080;
export const DEFAULT_IMAGE_HEIGHT_PX = 1080;

export type AiImageQuality = "draft" | "hd";
export type AiImageGenerationKind = "ai-image-draft" | "ai-image-hd";

export const BASE_NO_TEXT_NEGATIVE_TOKENS: readonly string[] = [
  "text",
  "caption",
  "subtitles",
  "speech bubble text",
  "watermark",
  "logo",
  "letters",
  "words",
  "typography",
  "impact font",
] as const;

export interface AiImageSpendGate {
  readonly kind: AiImageGenerationKind;
  readonly unitCount: number;
  readonly defaultCapUsd: number;
  readonly estimatedCostUsd: number;
  readonly requiresApproval: boolean;
  readonly approvalConfirmed: boolean;
  readonly executionAllowed: boolean;
  readonly estimate: AiEstimateResponse;
  readonly reason: string;
}

function qualityToGenerationKind(quality: AiImageQuality = "draft"): AiImageGenerationKind {
  return quality === "hd" ? "ai-image-hd" : "ai-image-draft";
}

function evaluateImageSpendGate(
  quality: AiImageQuality | undefined,
  unitCount: number,
  approvalConfirmed = false,
  capUsd = DEFAULT_AI_SPEND_CAP_USD
): AiImageSpendGate {
  const kind = qualityToGenerationKind(quality);
  const safeCount = Number.isFinite(unitCount) ? Math.max(1, Math.floor(unitCount)) : 1;
  const safeCap = Number.isFinite(capUsd) ? Math.max(0, capUsd) : DEFAULT_AI_SPEND_CAP_USD;
  const estimate = estimateAiCost(kind, safeCount, safeCap);
  const confirmed = approvalConfirmed === true;
  const executionAllowed = !estimate.requiresApproval || confirmed;

  let reason: string;
  if (!estimate.requiresApproval) {
    reason = `Estimated cost $${estimate.estimatedCostUsd.toFixed(4)} is within the $${safeCap.toFixed(2)} cap.`;
  } else if (confirmed) {
    reason = `Explicit approval confirmed for estimated $${estimate.estimatedCostUsd.toFixed(4)} (${kind} x${safeCount}).`;
  } else {
    reason = `Blocked by $${safeCap.toFixed(2)} default spend gate: estimated $${estimate.estimatedCostUsd.toFixed(4)} (${kind} x${safeCount}) requires explicit human approval.`;
  }

  return {
    kind,
    unitCount: safeCount,
    defaultCapUsd: safeCap,
    estimatedCostUsd: estimate.estimatedCostUsd,
    requiresApproval: estimate.requiresApproval,
    approvalConfirmed: confirmed,
    executionAllowed,
    estimate,
    reason,
  };
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
}

function dedupeTokens(groups: ReadonlyArray<readonly string[]>): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of groups) {
    for (const raw of group) {
      const token = raw.trim().toLowerCase();
      if (token.length > 0 && !seen.has(token)) {
        seen.add(token);
        out.push(token);
      }
    }
  }
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function slugifyToken(value: string, fallback = "subject"): string {
  const slug = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug.length > 0 ? slug : fallback;
}

function fnv1a32Hex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function isValidHexColor(value: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value.trim());
}

function screenPromptAndCopyright(prompt: string):
  | { ok: true; safety: PromptSafetyResult; copyright: CopyrightCheckResult }
  | {
      ok: false;
      safety: PromptSafetyResult;
      copyright: CopyrightCheckResult;
      refusal: RefusalResponse;
      error: string;
    } {
  const safety = screenAiPrompt(prompt);
  const copyright = checkCopyrightPrompt(prompt);

  if (!safety.ok) {
    return {
      ok: false,
      safety,
      copyright,
      error: safety.reason,
      refusal: buildRefusalResponse({ category: "safety", detail: safety.reason }),
    };
  }

  if (copyright.flagged) {
    const detail = copyright.reason ?? "Protected franchise terms detected.";
    return {
      ok: false,
      safety,
      copyright,
      error: detail,
      refusal: buildRefusalResponse({
        category: "copyright",
        detail: `${detail} Suggested alternative: ${copyright.alternatives[0]}`,
      }),
    };
  }

  return { ok: true, safety, copyright };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4689: Style presets                                                    */
/* -------------------------------------------------------------------------- */

export const AI_IMAGE_STYLE_IDS = [
  "photo",
  "cartoon",
  "anime",
  "pixel",
  "sticker",
  "3d-render",
] as const;

export type AiImageStyleId = (typeof AI_IMAGE_STYLE_IDS)[number];

export interface AiImageStylePreset {
  readonly id: AiImageStyleId;
  readonly label: string;
  readonly description: string;
  readonly promptSuffix: string;
  readonly negativeTokens: readonly string[];
  readonly guidanceScale: number;
  readonly recommendedSteps: number;
  readonly supportsTransparency: boolean;
  readonly defaultPaletteNote: string;
}

/**
 * Curated copyright-safe style presets for AI image generation (PRJ-4689).
 */
export const AI_IMAGE_STYLE_PRESETS: Readonly<Record<AiImageStyleId, AiImageStylePreset>> = {
  photo: {
    id: "photo",
    label: "Photo",
    description: "Natural candid photography with realistic lighting and shallow depth of field.",
    promptSuffix:
      "candid editorial photograph, natural lighting, 35mm lens, sharp focus, authentic textures, clean composition",
    negativeTokens: ["illustration", "cartoon", "3d render", "cgi", "painting", "plastic skin"],
    guidanceScale: 6.5,
    recommendedSteps: 28,
    supportsTransparency: false,
    defaultPaletteNote: "true-to-life natural color grading with balanced shadows",
  },
  cartoon: {
    id: "cartoon",
    label: "Cartoon",
    description: "Expressive hand-inked vector-style cartoon with bold outlines and punchy shapes.",
    promptSuffix:
      "original expressive 2D cartoon illustration, bold clean ink outlines, flat cel shading, vivid playful colors",
    negativeTokens: ["photorealistic", "grainy photo", "noisy texture", "blurry lines"],
    guidanceScale: 7.5,
    recommendedSteps: 24,
    supportsTransparency: true,
    defaultPaletteNote: "high-contrast flat editorial colors with dark ink outlines",
  },
  anime: {
    id: "anime",
    label: "Anime",
    description: "Crisp modern cel-animated illustration with dramatic lighting and expressive eyes.",
    promptSuffix:
      "original modern cel-animated illustration, crisp lineart, dramatic rim lighting, expressive framing, clean painted background",
    negativeTokens: ["photorealistic", "muddy lineart", "western comic halftone", "low contrast"],
    guidanceScale: 7.5,
    recommendedSteps: 28,
    supportsTransparency: false,
    defaultPaletteNote: "luminous key lighting with cool ambient shadow tones",
  },
  pixel: {
    id: "pixel",
    label: "Pixel Art",
    description: "Retro low-resolution pixel grid aesthetic with crisp hard edges and curated palette.",
    promptSuffix:
      "original crisp 16-bit pixel art sprite scene, sharp square pixels, limited cohesive color palette, clean dithering, zero blur",
    negativeTokens: ["anti-aliasing", "photorealistic", "smooth gradient", "blurry", "3d render"],
    guidanceScale: 8.0,
    recommendedSteps: 22,
    supportsTransparency: true,
    defaultPaletteNote: "indexed retro 16-to-32 color palette with crisp contrast",
  },
  sticker: {
    id: "sticker",
    label: "Sticker",
    description: "Die-cut isolated sticker artwork with bold contours ready for transparent cutouts.",
    promptSuffix:
      "isolated die-cut vinyl sticker design, centered single subject, clean thick border contour, solid flat lighting, no background clutter",
    negativeTokens: ["busy background", "horizon", "cropped subject", "photographic grain", "frame"],
    guidanceScale: 8.0,
    recommendedSteps: 24,
    supportsTransparency: true,
    defaultPaletteNote: "saturated spot colors framed by a crisp die-cut outline",
  },
  "3d-render": {
    id: "3d-render",
    label: "3D Render",
    description: "Stylized clay and vinyl-toy 3D scene with soft studio global illumination.",
    promptSuffix:
      "original stylized 3D clay and matte vinyl render, soft studio three-point lighting, subtle ambient occlusion, clean minimalist backdrop",
    negativeTokens: ["2d sketch", "flat drawing", "grainy photo", "harsh noise", "messy wireframe"],
    guidanceScale: 7.0,
    recommendedSteps: 30,
    supportsTransparency: true,
    defaultPaletteNote: "soft studio key light with tactile matte pastel materials",
  },
};

export function getAiImageStylePreset(styleId: AiImageStyleId): AiImageStylePreset {
  return AI_IMAGE_STYLE_PRESETS[styleId];
}

/* -------------------------------------------------------------------------- */
/* PRJ-4691: Deterministic seed control & rerun helper                        */
/* -------------------------------------------------------------------------- */

export interface NormalizedImageSeed {
  readonly seed: number;
  readonly pinned: boolean;
}

/**
 * Coerces an optional seed into a deterministic unsigned 32-bit integer.
 * Missing or non-finite values default to `0` with `pinned: false`.
 */
export function normalizeImageSeed(seed?: number): NormalizedImageSeed {
  if (seed === undefined || !Number.isFinite(seed)) {
    return { seed: 0, pinned: false };
  }
  const coerced = Math.trunc(seed) >>> 0;
  return { seed: coerced, pinned: true };
}

/**
 * Deterministically derives a child uint32 seed from a parent seed and salt.
 */
export function deriveDeterministicSeed(baseSeed: number, salt: string | number): number {
  const base = normalizeImageSeed(baseSeed).seed;
  const hex = fnv1a32Hex(`${base}:${String(salt)}`);
  return Number.parseInt(hex, 16) >>> 0;
}

export type SeedRerunMode = "exact" | "increment" | "offset" | "batch";

export interface SeedRerunPlanInput {
  baseSeed: number;
  mode: SeedRerunMode;
  offset?: number;
  count?: number;
  promptChanged?: boolean;
  styleChanged?: boolean;
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
}

export interface SeedRerunPlan {
  readonly mode: SeedRerunMode;
  readonly baseSeed: number;
  readonly seeds: readonly number[];
  readonly reproducible: boolean;
  readonly driftNote: string;
  readonly spendGate: AiImageSpendGate;
}

/**
 * Plans exact reruns, incremented seeds, offset jumps, or reproducible batches (PRJ-4691).
 */
export function buildSeedRerunPlan(input: SeedRerunPlanInput): SeedRerunPlan {
  const baseSeed = normalizeImageSeed(input.baseSeed).seed;
  const promptChanged = Boolean(input.promptChanged);
  const styleChanged = Boolean(input.styleChanged);
  const seeds: number[] = [];

  switch (input.mode) {
    case "exact":
      seeds.push(baseSeed);
      break;
    case "increment":
      seeds.push((baseSeed + 1) >>> 0);
      break;
    case "offset": {
      const safeOffset =
        input.offset !== undefined && Number.isFinite(input.offset)
          ? Math.trunc(input.offset)
          : 1;
      seeds.push((baseSeed + safeOffset) >>> 0);
      break;
    }
    case "batch": {
      const count =
        input.count !== undefined && Number.isFinite(input.count)
          ? clamp(Math.floor(input.count), 1, 12)
          : 4;
      const seen = new Set<number>();
      for (let i = 0; i < count; i += 1) {
        let candidate = deriveDeterministicSeed(baseSeed, `batch:${i}`);
        while (seen.has(candidate)) {
          candidate = (candidate + 1) >>> 0;
        }
        seen.add(candidate);
        seeds.push(candidate);
      }
      break;
    }
  }

  const reproducible = input.mode === "exact" && !promptChanged && !styleChanged;
  let driftNote: string;
  if (reproducible) {
    driftNote = `Exact rerun pinned to seed ${baseSeed} with unchanged prompt and style.`;
  } else if (input.mode === "exact") {
    driftNote =
      "Seed is pinned, but prompt or style changed — output composition may drift from the previous run.";
  } else {
    driftNote = `Generated ${seeds.length} deterministic ${input.mode} seed(s) derived from base seed ${baseSeed}.`;
  }

  return {
    mode: input.mode,
    baseSeed,
    seeds,
    reproducible,
    driftNote,
    spendGate: evaluateImageSpendGate(
      input.quality,
      seeds.length,
      input.approvalConfirmed,
      input.capUsd
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4685: Text-to-image base generation spec (strips baked caption text)   */
/* -------------------------------------------------------------------------- */

export interface StripBakedCaptionResult {
  readonly cleanPrompt: string;
  readonly strippedSegments: readonly string[];
  readonly hadBakedTextRequest: boolean;
}

const BAKED_CAPTION_PATTERNS: readonly RegExp[] = [
  /,?\s*\b(?:with|adding|including|featuring|showing)\s+(?:the\s+)?(?:meme\s+)?(?:top|bottom|bold|white|black|big)?\s*(?:text|caption|captions|title|subtitle|subtitles|headline|words?|letters?|label)\s*(?:saying|reading|that\s+says|that\s+reads|:)?\s*(?:"[^"]*"|'[^']*')/gi,
  /,?\s*\b(?:top|bottom|meme)\s+(?:text|caption)\s*:?\s*(?:"[^"]*"|'[^']*'|[^,.;\n]+)/gi,
  /,?\s*\b(?:caption|subtitle|headline)\s*:\s*(?:"[^"]*"|'[^']*'|[^,.;\n]+)/gi,
  /,?\s*\b(?:that\s+says|that\s+reads|saying|reading|labeled|labelled)\s+(?:"[^"]*"|'[^']*')/gi,
  /,?\s*\b(?:in|with|using)\s+(?:classic\s+|bold\s+|white\s+)?impact\s+font\b/gi,
  /,?\s*\bwhite\s+(?:bold\s+)?(?:text|letters|caption)\s+with\s+(?:a\s+)?black\s+(?:outline|border|stroke)\b/gi,
  /,?\s*\bno\s+baked\s+text\b/gi,
];

/**
 * Strips baked caption/text directives from an image prompt so text stays in
 * crisp, editable `TextLayer` overlays instead of being distorted inside pixels.
 */
export function stripBakedCaptionText(rawPrompt: string): StripBakedCaptionResult {
  const original = normalizeWhitespace(rawPrompt ?? "");
  if (original.length === 0) {
    return {
      cleanPrompt: "",
      strippedSegments: [],
      hadBakedTextRequest: false,
    };
  }

  let working = original;
  const strippedSegments: string[] = [];

  for (const pattern of BAKED_CAPTION_PATTERNS) {
    const regex = new RegExp(pattern.source, pattern.flags);
    working = working.replace(regex, (match) => {
      const cleanedMatch = match.replace(/^,\s*/, "").trim();
      if (cleanedMatch.length > 0) {
        strippedSegments.push(cleanedMatch);
      }
      return " ";
    });
  }

  const cleanPrompt = working
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/,{2,}/g, ",")
    .replace(/^[,\s.;:]+|[,\s.;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return {
    cleanPrompt,
    strippedSegments,
    hadBakedTextRequest: strippedSegments.length > 0,
  };
}

export interface BaseImageGenSpecInput {
  prompt: string;
  style?: AiImageStyleId;
  width?: number;
  height?: number;
  seed?: number;
  quality?: AiImageQuality;
  negativeTokens?: readonly string[];
  approvalConfirmed?: boolean;
  capUsd?: number;
  provider?: string;
  model?: string;
}

export interface BaseImageGenSpec {
  readonly mode: "text-to-image";
  readonly originalPrompt: string;
  readonly cleanPrompt: string;
  readonly styledPrompt: string;
  readonly strippedCaptionSegments: readonly string[];
  readonly hadBakedTextRequest: boolean;
  readonly style: AiImageStylePreset;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly seedPinned: boolean;
  readonly negativeTokens: readonly string[];
  readonly noTextEnforced: true;
  readonly guidanceScale: number;
  readonly steps: number;
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type BaseImageGenSpecResult =
  | { ok: true; spec: BaseImageGenSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      safety?: PromptSafetyResult;
      copyright?: CopyrightCheckResult;
      spendGate: AiImageSpendGate;
    };

function validateDimensions(
  width: number,
  height: number
): { ok: true; width: number; height: number } | { ok: false; error: string } {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return { ok: false, error: "Image width and height must be integer pixel counts." };
  }
  if (
    width < MIN_IMAGE_DIMENSION_PX ||
    width > MAX_IMAGE_DIMENSION_PX ||
    height < MIN_IMAGE_DIMENSION_PX ||
    height > MAX_IMAGE_DIMENSION_PX
  ) {
    return {
      ok: false,
      error: `Image dimensions must be between ${MIN_IMAGE_DIMENSION_PX}px and ${MAX_IMAGE_DIMENSION_PX}px.`,
    };
  }
  return { ok: true, width, height };
}

/**
 * Builds a validated text-to-image base generation spec with baked caption text
 * stripped out and `$0` spend-gate enforcement (PRJ-4685).
 */
export function buildBaseImageGenSpec(
  input: BaseImageGenSpecInput
): BaseImageGenSpecResult {
  const spendGate = evaluateImageSpendGate(
    input.quality,
    1,
    input.approvalConfirmed,
    input.capUsd
  );

  const rawPrompt = normalizeWhitespace(input.prompt ?? "");
  if (rawPrompt.length === 0) {
    const error = "Image generation prompt must be non-empty.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const check = screenPromptAndCopyright(rawPrompt);
  if (!check.ok) {
    return {
      ok: false,
      error: check.error,
      refusal: check.refusal,
      safety: check.safety,
      copyright: check.copyright,
      spendGate,
    };
  }

  const dims = validateDimensions(
    input.width ?? DEFAULT_IMAGE_WIDTH_PX,
    input.height ?? DEFAULT_IMAGE_HEIGHT_PX
  );
  if (!dims.ok) {
    return {
      ok: false,
      error: dims.error,
      refusal: buildRefusalResponse({ category: "policy", detail: dims.error }),
      safety: check.safety,
      copyright: check.copyright,
      spendGate,
    };
  }

  const stripped = stripBakedCaptionText(rawPrompt);
  if (stripped.cleanPrompt.length === 0) {
    const error =
      "Prompt only contained caption text instructions. Describe the visual scene separately and put captions in editable text layers.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      safety: check.safety,
      copyright: check.copyright,
      spendGate,
    };
  }

  const style = getAiImageStylePreset(input.style ?? "cartoon");
  const { seed, pinned } = normalizeImageSeed(input.seed);
  const negativeTokens = dedupeTokens([
    BASE_NO_TEXT_NEGATIVE_TOKENS,
    style.negativeTokens,
    input.negativeTokens ?? [],
  ]);

  const warnings: string[] = [];
  if (stripped.hadBakedTextRequest) {
    warnings.push(
      `Stripped ${stripped.strippedSegments.length} baked caption instruction(s) so captions remain editable TextLayers.`
    );
  }
  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  const styledPrompt = `${stripped.cleanPrompt}, ${style.promptSuffix}`;
  const disclosure = buildAiDisclosureMetadata({
    isAiGenerated: true,
    isAiEdited: false,
    provider: input.provider,
    model: input.model,
  });

  return {
    ok: true,
    spec: {
      mode: "text-to-image",
      originalPrompt: rawPrompt,
      cleanPrompt: stripped.cleanPrompt,
      styledPrompt,
      strippedCaptionSegments: stripped.strippedSegments,
      hadBakedTextRequest: stripped.hadBakedTextRequest,
      style,
      width: dims.width,
      height: dims.height,
      seed,
      seedPinned: pinned,
      negativeTokens,
      noTextEnforced: true,
      guidanceScale: style.guidanceScale,
      steps: style.recommendedSteps,
      spendGate,
      disclosure,
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4686: Image edit-by-instruction spec                                   */
/* -------------------------------------------------------------------------- */

export type ImageEditStrengthPreset = "subtle" | "balanced" | "strong";

const EDIT_STRENGTH_VALUES: Record<ImageEditStrengthPreset, number> = {
  subtle: 0.28,
  balanced: 0.5,
  strong: 0.75,
};

export interface ImageEditSpecInput {
  sourceImageId: string;
  instruction: string;
  style?: AiImageStyleId;
  strength?: ImageEditStrengthPreset;
  denoisingStrength?: number;
  preserveComposition?: boolean;
  preserveIdentity?: boolean;
  usesRealPersonPhoto?: boolean;
  consentConfirmed?: boolean;
  subjectType?: LikenessSubjectType;
  seed?: number;
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
  provider?: string;
  model?: string;
}

export interface ImageEditSpec {
  readonly mode: "image-edit";
  readonly sourceImageId: string;
  readonly instruction: string;
  readonly cleanInstruction: string;
  readonly style: AiImageStylePreset | null;
  readonly denoisingStrength: number;
  readonly preserveComposition: boolean;
  readonly preserveIdentity: boolean;
  readonly seed: number;
  readonly seedPinned: boolean;
  readonly negativeTokens: readonly string[];
  readonly likenessConsent: LikenessConsentResult;
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type ImageEditSpecResult =
  | { ok: true; spec: ImageEditSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      spendGate: AiImageSpendGate;
      likenessConsent?: LikenessConsentResult;
      safety?: PromptSafetyResult;
      copyright?: CopyrightCheckResult;
    };

/**
 * Builds a validated edit-by-instruction spec enforcing likeness consent,
 * prompt safety, IP checks, and the `$0` default spend gate (PRJ-4686).
 */
export function buildImageEditSpec(input: ImageEditSpecInput): ImageEditSpecResult {
  const spendGate = evaluateImageSpendGate(
    input.quality,
    1,
    input.approvalConfirmed,
    input.capUsd
  );

  const sourceImageId = input.sourceImageId.trim();
  if (sourceImageId.length === 0) {
    const error = "sourceImageId must be a non-empty string.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const likenessConsent = validateLikenessConsent({
    usesRealPersonPhoto: Boolean(input.usesRealPersonPhoto),
    consentConfirmed: input.consentConfirmed === true,
    subjectType: input.subjectType,
  });
  if (!likenessConsent.allowed) {
    const error = likenessConsent.reason ?? "Likeness consent is required.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "likeness-consent", detail: error }),
      likenessConsent,
      spendGate,
    };
  }

  const rawInstruction = normalizeWhitespace(input.instruction ?? "");
  if (rawInstruction.length === 0) {
    const error = "Edit instruction must be non-empty.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      likenessConsent,
      spendGate,
    };
  }

  const check = screenPromptAndCopyright(rawInstruction);
  if (!check.ok) {
    return {
      ok: false,
      error: check.error,
      refusal: check.refusal,
      likenessConsent,
      safety: check.safety,
      copyright: check.copyright,
      spendGate,
    };
  }

  const stripped = stripBakedCaptionText(rawInstruction);
  const cleanInstruction = stripped.cleanPrompt || rawInstruction;
  const style = input.style ? getAiImageStylePreset(input.style) : null;
  const { seed, pinned } = normalizeImageSeed(input.seed);

  const rawStrength =
    input.denoisingStrength !== undefined && Number.isFinite(input.denoisingStrength)
      ? input.denoisingStrength
      : EDIT_STRENGTH_VALUES[input.strength ?? "balanced"];
  const denoisingStrength = round4(clamp(rawStrength, 0.05, 0.95));

  const warnings: string[] = [];
  if (stripped.hadBakedTextRequest) {
    warnings.push(
      "Stripped baked text instruction from edit prompt; apply meme captions as editable TextLayers."
    );
  }
  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  return {
    ok: true,
    spec: {
      mode: "image-edit",
      sourceImageId,
      instruction: rawInstruction,
      cleanInstruction,
      style,
      denoisingStrength,
      preserveComposition: input.preserveComposition ?? true,
      preserveIdentity: input.preserveIdentity ?? true,
      seed,
      seedPinned: pinned,
      negativeTokens: dedupeTokens([
        BASE_NO_TEXT_NEGATIVE_TOKENS,
        style?.negativeTokens ?? [],
      ]),
      likenessConsent,
      spendGate,
      disclosure: buildAiDisclosureMetadata({
        isAiGenerated: false,
        isAiEdited: true,
        provider: input.provider,
        model: input.model,
      }),
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4687: Inpainting mask & feather validator                              */
/* -------------------------------------------------------------------------- */

export interface NormalizedPoint {
  readonly x: number;
  readonly y: number;
}

export interface NormalizedRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type InpaintMaskShape =
  | { readonly kind: "rect"; readonly rect: NormalizedRect }
  | {
      readonly kind: "ellipse";
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
    }
  | { readonly kind: "polygon"; readonly points: readonly NormalizedPoint[] };

export interface InpaintMaskSpecInput {
  canvasWidth: number;
  canvasHeight: number;
  regions: readonly InpaintMaskShape[];
  featherPx?: number;
  invert?: boolean;
  expansionPx?: number;
  prompt?: string;
}

export interface InpaintMaskValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly regionCount: number;
  readonly invert: boolean;
  readonly featherPx: number;
  readonly maxAllowedFeatherPx: number;
  readonly featherRatio: number;
  readonly expansionPx: number;
  readonly estimatedCoverageRatio: number;
  readonly safety?: PromptSafetyResult;
}

const MAX_INPAINT_REGIONS = 32;
const MAX_FEATHER_PX = 64;
const MAX_EXPANSION_PX = 32;
const BOUND_TOLERANCE = 0.001;

function polygonArea(points: readonly NormalizedPoint[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Validates normalized inpainting mask regions, feather radius bounds,
 * expansion padding, coverage ratios, and optional prompt safety (PRJ-4687).
 */
export function validateInpaintMaskSpec(
  input: InpaintMaskSpecInput
): InpaintMaskValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const { canvasWidth, canvasHeight } = input;
  const dimsValid =
    Number.isInteger(canvasWidth) &&
    Number.isInteger(canvasHeight) &&
    canvasWidth >= 64 &&
    canvasHeight >= 64 &&
    canvasWidth <= MAX_IMAGE_DIMENSION_PX &&
    canvasHeight <= MAX_IMAGE_DIMENSION_PX;

  if (!dimsValid) {
    errors.push(
      `Canvas dimensions must be integers between 64px and ${MAX_IMAGE_DIMENSION_PX}px.`
    );
  }

  const minSide = dimsValid ? Math.min(canvasWidth, canvasHeight) : 64;
  const maxAllowedFeatherPx = Math.min(MAX_FEATHER_PX, Math.floor(minSide * 0.15));

  const featherPx = input.featherPx ?? Math.min(12, maxAllowedFeatherPx);
  if (!Number.isFinite(featherPx) || featherPx < 0) {
    errors.push("featherPx must be a non-negative finite number.");
  } else if (featherPx > maxAllowedFeatherPx) {
    errors.push(
      `featherPx (${featherPx}) exceeds max allowed (${maxAllowedFeatherPx}px) for a ${canvasWidth}x${canvasHeight} canvas.`
    );
  } else if (featherPx === 0) {
    warnings.push(
      "featherPx is 0; hard mask edges can create visible seams. Consider 6-16px feathering."
    );
  }

  const expansionPx = input.expansionPx ?? 0;
  if (!Number.isFinite(expansionPx) || expansionPx < 0 || expansionPx > MAX_EXPANSION_PX) {
    errors.push(`expansionPx must be between 0 and ${MAX_EXPANSION_PX}px.`);
  }

  const regions = input.regions ?? [];
  if (regions.length === 0) {
    errors.push("At least one inpaint mask region is required.");
  } else if (regions.length > MAX_INPAINT_REGIONS) {
    errors.push(`Too many mask regions (${regions.length}); max is ${MAX_INPAINT_REGIONS}.`);
  }

  let totalArea = 0;

  regions.forEach((region, index) => {
    const label = `Region #${index + 1}`;
    if (region.kind === "rect") {
      const { x, y, width, height } = region.rect;
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height)
      ) {
        errors.push(`${label} rect contains non-finite coordinates.`);
        return;
      }
      if (x < 0 || y < 0 || width <= 0 || height <= 0) {
        errors.push(`${label} rect must have x>=0, y>=0, width>0, height>0.`);
        return;
      }
      if (x + width > 1 + BOUND_TOLERANCE || y + height > 1 + BOUND_TOLERANCE) {
        errors.push(`${label} rect exceeds normalized [0, 1] canvas bounds.`);
        return;
      }
      totalArea += width * height;
    } else if (region.kind === "ellipse") {
      const { cx, cy, rx, ry } = region;
      if (
        !Number.isFinite(cx) ||
        !Number.isFinite(cy) ||
        !Number.isFinite(rx) ||
        !Number.isFinite(ry)
      ) {
        errors.push(`${label} ellipse contains non-finite coordinates.`);
        return;
      }
      if (rx <= 0 || ry <= 0) {
        errors.push(`${label} ellipse radii (rx, ry) must be > 0.`);
        return;
      }
      if (
        cx - rx < -BOUND_TOLERANCE ||
        cx + rx > 1 + BOUND_TOLERANCE ||
        cy - ry < -BOUND_TOLERANCE ||
        cy + ry > 1 + BOUND_TOLERANCE
      ) {
        errors.push(`${label} ellipse exceeds normalized [0, 1] canvas bounds.`);
        return;
      }
      totalArea += Math.PI * rx * ry;
    } else if (region.kind === "polygon") {
      if (region.points.length < 3) {
        errors.push(`${label} polygon must contain at least 3 points.`);
        return;
      }
      let outOfBounds = false;
      for (const pt of region.points) {
        if (
          !Number.isFinite(pt.x) ||
          !Number.isFinite(pt.y) ||
          pt.x < 0 ||
          pt.x > 1 ||
          pt.y < 0 ||
          pt.y > 1
        ) {
          outOfBounds = true;
          break;
        }
      }
      if (outOfBounds) {
        errors.push(`${label} polygon points must be finite and within [0, 1].`);
        return;
      }
      const area = polygonArea(region.points);
      if (area < 0.0001) {
        errors.push(`${label} polygon area is degenerate (nearly zero).`);
        return;
      }
      totalArea += area;
    }
  });

  const invert = Boolean(input.invert);
  const clampedArea = clamp(totalArea, 0, 1);
  const estimatedCoverageRatio = round4(invert ? 1 - clampedArea : clampedArea);

  if (regions.length > 0 && errors.length === 0) {
    if (estimatedCoverageRatio < 0.005) {
      warnings.push(
        "Masked area covers less than 0.5% of the canvas; consider expanding the mask or increasing feathering."
      );
    } else if (estimatedCoverageRatio > 0.85) {
      warnings.push(
        "Masked area covers more than 85% of the canvas; a full regeneration may produce cleaner results."
      );
    }
  }

  let safety: PromptSafetyResult | undefined;
  if (input.prompt !== undefined && input.prompt.trim().length > 0) {
    safety = screenAiPrompt(input.prompt);
    if (!safety.ok) {
      errors.push(safety.reason);
    }
  }

  const safeFeather = Number.isFinite(featherPx) ? Math.max(0, featherPx) : 0;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    regionCount: regions.length,
    invert,
    featherPx: safeFeather,
    maxAllowedFeatherPx,
    featherRatio: round4(minSide > 0 ? safeFeather / minSide : 0),
    expansionPx: Number.isFinite(expansionPx) ? Math.max(0, expansionPx) : 0,
    estimatedCoverageRatio,
    ...(safety ? { safety } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4688: Outpainting aspect-ratio extension planner                       */
/* -------------------------------------------------------------------------- */

export type OutpaintAnchor =
  | "center"
  | "top"
  | "bottom"
  | "left"
  | "right"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export interface OutpaintBoundsInput {
  srcWidth: number;
  srcHeight: number;
  targetAspectRatio: string | number;
  anchor?: OutpaintAnchor;
  maxScaleFactor?: number;
  seamBlendPx?: number;
  maxDimensionPx?: number;
}

export interface OutpaintMaskZone {
  readonly edge: "top" | "right" | "bottom" | "left";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface OutpaintBoundsPlan {
  readonly ok: true;
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly targetAspect: number;
  readonly srcPlacement: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly padding: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly expandedAxes: readonly ("horizontal" | "vertical")[];
  readonly scaleFactor: number;
  readonly seamBlendPx: number;
  readonly needsOutpaint: boolean;
  readonly maskZones: readonly OutpaintMaskZone[];
  readonly warnings: readonly string[];
}

export type OutpaintBoundsResult =
  | OutpaintBoundsPlan
  | { readonly ok: false; readonly error: string };

function parseAspectRatio(input: string | number): number | null {
  if (typeof input === "number") {
    return Number.isFinite(input) && input > 0 ? input : null;
  }
  const trimmed = input.trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*[:/xX]\s*(\d+(?:\.\d+)?)$/);
  if (!match) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return null;
  }
  return w / h;
}

/**
 * Plans outpainting extension bounds to reach a target aspect ratio without
 * cropping any portion of the source image (PRJ-4688).
 */
export function planOutpaintBounds(input: OutpaintBoundsInput): OutpaintBoundsResult {
  const { srcWidth, srcHeight } = input;
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { ok: false, error: "Source width and height must be positive numbers." };
  }

  const targetAspect = parseAspectRatio(input.targetAspectRatio);
  if (targetAspect === null) {
    return { ok: false, error: `Invalid targetAspectRatio: "${String(input.targetAspectRatio)}".` };
  }

  const anchor: OutpaintAnchor = input.anchor ?? "center";
  const maxScaleFactor =
    input.maxScaleFactor !== undefined && Number.isFinite(input.maxScaleFactor)
      ? Math.max(1, input.maxScaleFactor)
      : 2.5;
  const maxDimensionPx =
    input.maxDimensionPx !== undefined && Number.isFinite(input.maxDimensionPx)
      ? clamp(Math.floor(input.maxDimensionPx), 256, MAX_IMAGE_DIMENSION_PX)
      : MAX_IMAGE_DIMENSION_PX;
  const rawSeamBlend = input.seamBlendPx ?? 24;
  const seamBlendPx = Number.isFinite(rawSeamBlend) ? clamp(Math.round(rawSeamBlend), 0, 128) : 24;

  const srcAspect = srcWidth / srcHeight;
  let canvasWidth = Math.round(srcWidth);
  let canvasHeight = Math.round(srcHeight);

  if (Math.abs(srcAspect - targetAspect) > 0.005) {
    if (srcAspect > targetAspect) {
      // Expand vertically (top/bottom)
      canvasHeight = Math.ceil(srcWidth / targetAspect);
    } else {
      // Expand horizontally (left/right)
      canvasWidth = Math.ceil(srcHeight * targetAspect);
    }
  }

  const rawScaleFactor = Math.max(canvasWidth / srcWidth, canvasHeight / srcHeight);
  if (rawScaleFactor > maxScaleFactor) {
    return {
      ok: false,
      error: `Requested aspect ratio requires ${rawScaleFactor.toFixed(2)}x expansion, exceeding maxScaleFactor (${maxScaleFactor.toFixed(2)}x).`,
    };
  }

  const warnings: string[] = [];
  let downscale = 1;
  const maxSide = Math.max(canvasWidth, canvasHeight);
  if (maxSide > maxDimensionPx) {
    downscale = maxDimensionPx / maxSide;
    warnings.push(
      `Outpaint canvas downscaled from ${canvasWidth}x${canvasHeight} to fit maxDimensionPx (${maxDimensionPx}px).`
    );
  }

  const targetWidth = Math.max(1, Math.round(canvasWidth * downscale));
  const targetHeight = Math.max(1, Math.round(canvasHeight * downscale));
  const placedWidth = Math.max(1, Math.round(srcWidth * downscale));
  const placedHeight = Math.max(1, Math.round(srcHeight * downscale));

  const extraX = Math.max(0, targetWidth - placedWidth);
  const extraY = Math.max(0, targetHeight - placedHeight);

  let left = Math.floor(extraX / 2);
  if (anchor === "left" || anchor === "top-left" || anchor === "bottom-left") {
    left = 0;
  } else if (anchor === "right" || anchor === "top-right" || anchor === "bottom-right") {
    left = extraX;
  }
  const right = extraX - left;

  let top = Math.floor(extraY / 2);
  if (anchor === "top" || anchor === "top-left" || anchor === "top-right") {
    top = 0;
  } else if (anchor === "bottom" || anchor === "bottom-left" || anchor === "bottom-right") {
    top = extraY;
  }
  const bottom = extraY - top;

  const maskZones: OutpaintMaskZone[] = [];
  if (top > 0) {
    maskZones.push({ edge: "top", x: 0, y: 0, width: targetWidth, height: top });
  }
  if (bottom > 0) {
    maskZones.push({
      edge: "bottom",
      x: 0,
      y: top + placedHeight,
      width: targetWidth,
      height: bottom,
    });
  }
  if (left > 0) {
    maskZones.push({ edge: "left", x: 0, y: top, width: left, height: placedHeight });
  }
  if (right > 0) {
    maskZones.push({
      edge: "right",
      x: left + placedWidth,
      y: top,
      width: right,
      height: placedHeight,
    });
  }

  const expandedAxes: ("horizontal" | "vertical")[] = [];
  if (extraX > 0) expandedAxes.push("horizontal");
  if (extraY > 0) expandedAxes.push("vertical");

  return {
    ok: true,
    targetWidth,
    targetHeight,
    targetAspect: round4(targetAspect),
    srcPlacement: {
      x: left,
      y: top,
      width: placedWidth,
      height: placedHeight,
    },
    padding: { top, right, bottom, left },
    expandedAxes,
    scaleFactor: round4(rawScaleFactor),
    seamBlendPx,
    needsOutpaint: maskZones.length > 0,
    maskZones,
    warnings,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4690: Character consistency reference-image spec                       */
/* -------------------------------------------------------------------------- */

export type CharacterReferenceRole = "identity" | "outfit" | "pose" | "style";

const DEFAULT_REFERENCE_WEIGHTS: Record<CharacterReferenceRole, number> = {
  identity: 0.85,
  outfit: 0.7,
  pose: 0.65,
  style: 0.6,
};

export interface CharacterReferenceImageInput {
  assetId: string;
  role: CharacterReferenceRole;
  weight?: number;
  description?: string;
  usesRealPersonPhoto?: boolean;
  consentConfirmed?: boolean;
  subjectType?: LikenessSubjectType;
}

export interface NormalizedCharacterReference {
  readonly assetId: string;
  readonly role: CharacterReferenceRole;
  readonly weight: number;
  readonly description: string;
  readonly likenessConsent: LikenessConsentResult;
}

export interface CharacterReferenceSpecInput {
  characterName: string;
  characterDescription: string;
  references: readonly CharacterReferenceImageInput[];
  style?: AiImageStyleId;
  seed?: number;
  maxReferences?: number;
  prompt?: string;
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
}

export interface CharacterReferenceSpec {
  readonly characterName: string;
  readonly characterToken: string;
  readonly characterDescription: string;
  readonly consistencyPromptAnchor: string;
  readonly style: AiImageStylePreset;
  readonly seed: number;
  readonly references: readonly NormalizedCharacterReference[];
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type CharacterReferenceSpecResult =
  | { ok: true; spec: CharacterReferenceSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      spendGate: AiImageSpendGate;
    };

/**
 * Builds a validated character-consistency reference-image spec (PRJ-4690).
 */
export function buildCharacterReferenceSpec(
  input: CharacterReferenceSpecInput
): CharacterReferenceSpecResult {
  const spendGate = evaluateImageSpendGate(
    input.quality,
    1,
    input.approvalConfirmed,
    input.capUsd
  );

  const characterName = normalizeWhitespace(input.characterName ?? "");
  const characterDescription = normalizeWhitespace(input.characterDescription ?? "");
  if (characterName.length === 0 || characterDescription.length === 0) {
    const error = "characterName and characterDescription are required.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const maxReferences =
    input.maxReferences !== undefined && Number.isFinite(input.maxReferences)
      ? clamp(Math.floor(input.maxReferences), 1, 8)
      : 4;
  if (!input.references || input.references.length === 0) {
    const error = "At least one reference image is required for character consistency.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }
  if (input.references.length > maxReferences) {
    const error = `Too many reference images (${input.references.length}); maximum allowed is ${maxReferences}.`;
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const textChecks = [characterName, characterDescription, input.prompt ?? ""];
  const normalizedRefs: NormalizedCharacterReference[] = [];
  for (const ref of input.references) {
    const assetId = ref.assetId.trim();
    if (assetId.length === 0) {
      const error = "Each reference image must include a non-empty assetId.";
      return {
        ok: false,
        error,
        refusal: buildRefusalResponse({ category: "policy", detail: error }),
        spendGate,
      };
    }

    const consent = validateLikenessConsent({
      usesRealPersonPhoto: Boolean(ref.usesRealPersonPhoto),
      consentConfirmed: ref.consentConfirmed === true,
      subjectType: ref.subjectType,
    });
    if (!consent.allowed) {
      const error =
        consent.reason ?? `Consent is required for reference asset "${assetId}".`;
      return {
        ok: false,
        error,
        refusal: buildRefusalResponse({ category: "likeness-consent", detail: error }),
        spendGate,
      };
    }

    const description = normalizeWhitespace(ref.description ?? "");
    if (description.length > 0) {
      textChecks.push(description);
    }

    const weight =
      ref.weight !== undefined && Number.isFinite(ref.weight)
        ? round4(clamp(ref.weight, 0.1, 1.0))
        : DEFAULT_REFERENCE_WEIGHTS[ref.role];

    normalizedRefs.push({
      assetId,
      role: ref.role,
      weight,
      description,
      likenessConsent: consent,
    });
  }

  for (const text of textChecks) {
    if (text.trim().length === 0) continue;
    const check = screenPromptAndCopyright(text);
    if (!check.ok) {
      return {
        ok: false,
        error: check.error,
        refusal: check.refusal,
        spendGate,
      };
    }
  }

  const style = getAiImageStylePreset(input.style ?? "cartoon");
  const seed = normalizeImageSeed(input.seed).seed;
  const hash = fnv1a32Hex(`${characterName}|${characterDescription}|${style.id}`);
  const characterToken = `char-${slugifyToken(characterName, "character")}-${hash.slice(0, 6)}`;

  const warnings: string[] = [];
  if (!normalizedRefs.some((r) => r.role === "identity")) {
    warnings.push(
      "No 'identity' reference provided; facial/character drift between generations may increase."
    );
  }
  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  const consistencyPromptAnchor = `[${characterToken}] ${characterDescription}, consistent design and proportions, ${style.promptSuffix}`;

  return {
    ok: true,
    spec: {
      characterName,
      characterToken,
      characterDescription,
      consistencyPromptAnchor,
      style,
      seed,
      references: normalizedRefs,
      spendGate,
      disclosure: buildAiDisclosureMetadata({
        isAiGenerated: true,
        isAiEdited: false,
      }),
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4692: Face/hand quick-fix pass spec                                    */
/* -------------------------------------------------------------------------- */

export type QuickFixTarget = "face" | "hands" | "eyes" | "face-and-hands";

const QUICK_FIX_DEFAULTS: Record<
  QuickFixTarget,
  {
    readonly prompt: string;
    readonly denoisingStrength: number;
    readonly featherPx: number;
    readonly negativeTokens: readonly string[];
  }
> = {
  face: {
    prompt: "refine natural facial proportions, sharp clean features, consistent lighting",
    denoisingStrength: 0.32,
    featherPx: 14,
    negativeTokens: ["distorted face", "asymmetrical features", "blurry face", "uncanny"],
  },
  eyes: {
    prompt: "crisp symmetric eyes, natural catchlights, aligned gaze, clean iris detail",
    denoisingStrength: 0.25,
    featherPx: 10,
    negativeTokens: ["crossed eyes", "asymmetrical eyes", "melted pupils", "blurry eyes"],
  },
  hands: {
    prompt: "anatomically accurate hands, five natural fingers per hand, clean joint articulation",
    denoisingStrength: 0.38,
    featherPx: 12,
    negativeTokens: ["extra fingers", "fused fingers", "missing fingers", "malformed hands", "mutated hands"],
  },
  "face-and-hands": {
    prompt:
      "refine natural facial proportions and anatomically accurate five-fingered hands, consistent lighting",
    denoisingStrength: 0.35,
    featherPx: 14,
    negativeTokens: [
      "distorted face",
      "asymmetrical eyes",
      "extra fingers",
      "fused fingers",
      "malformed hands",
    ],
  },
};

export interface QuickFixPassSpecInput {
  sourceImageId: string;
  target: QuickFixTarget;
  regions?: readonly NormalizedRect[];
  canvasWidth?: number;
  canvasHeight?: number;
  usesRealPersonPhoto?: boolean;
  consentConfirmed?: boolean;
  subjectType?: LikenessSubjectType;
  seed?: number;
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
}

export interface QuickFixPassSpec {
  readonly mode: "quick-fix-pass";
  readonly sourceImageId: string;
  readonly target: QuickFixTarget;
  readonly repairPrompt: string;
  readonly denoisingStrength: number;
  readonly featherPx: number;
  readonly negativeTokens: readonly string[];
  readonly preserveOriginalComposition: true;
  readonly regions: readonly NormalizedRect[];
  readonly maskValidation: InpaintMaskValidationResult | null;
  readonly seed: number;
  readonly likenessConsent: LikenessConsentResult;
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type QuickFixPassSpecResult =
  | { ok: true; spec: QuickFixPassSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      spendGate: AiImageSpendGate;
      maskValidation?: InpaintMaskValidationResult;
    };

/**
 * Builds a conservative inpaint repair pass spec for faces, eyes, or hands (PRJ-4692).
 */
export function buildQuickFixPassSpec(
  input: QuickFixPassSpecInput
): QuickFixPassSpecResult {
  const spendGate = evaluateImageSpendGate(
    input.quality,
    1,
    input.approvalConfirmed,
    input.capUsd
  );

  const sourceImageId = input.sourceImageId.trim();
  if (sourceImageId.length === 0) {
    const error = "sourceImageId must be a non-empty string.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const likenessConsent = validateLikenessConsent({
    usesRealPersonPhoto: Boolean(input.usesRealPersonPhoto),
    consentConfirmed: input.consentConfirmed === true,
    subjectType: input.subjectType,
  });
  if (!likenessConsent.allowed) {
    const error = likenessConsent.reason ?? "Likeness consent is required.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "likeness-consent", detail: error }),
      spendGate,
    };
  }

  const defaults = QUICK_FIX_DEFAULTS[input.target];
  const regions = input.regions ?? [];
  let maskValidation: InpaintMaskValidationResult | null = null;

  if (regions.length > 0) {
    maskValidation = validateInpaintMaskSpec({
      canvasWidth: input.canvasWidth ?? DEFAULT_IMAGE_WIDTH_PX,
      canvasHeight: input.canvasHeight ?? DEFAULT_IMAGE_HEIGHT_PX,
      regions: regions.map((rect) => ({ kind: "rect", rect })),
      featherPx: defaults.featherPx,
      prompt: defaults.prompt,
    });
    if (!maskValidation.ok) {
      const error = maskValidation.errors.join(" ");
      return {
        ok: false,
        error,
        refusal: buildRefusalResponse({ category: "policy", detail: error }),
        maskValidation,
        spendGate,
      };
    }
  }

  const warnings: string[] = [];
  if (regions.length === 0) {
    warnings.push(
      `No explicit region boxes supplied; detector pass should auto-locate ${input.target} before applying edits.`
    );
  }
  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  return {
    ok: true,
    spec: {
      mode: "quick-fix-pass",
      sourceImageId,
      target: input.target,
      repairPrompt: defaults.prompt,
      denoisingStrength: defaults.denoisingStrength,
      featherPx: defaults.featherPx,
      negativeTokens: dedupeTokens([BASE_NO_TEXT_NEGATIVE_TOKENS, defaults.negativeTokens]),
      preserveOriginalComposition: true,
      regions,
      maskValidation,
      seed: normalizeImageSeed(input.seed).seed,
      likenessConsent,
      spendGate,
      disclosure: buildAiDisclosureMetadata({
        isAiGenerated: false,
        isAiEdited: true,
      }),
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4693: Transparent sticker cutout spec                                  */
/* -------------------------------------------------------------------------- */

export interface StickerCutoutSpecInput {
  subject: string;
  outlinePx?: number;
  outlineColorHex?: string;
  paddingPx?: number;
  size?: number;
  dropShadow?: boolean;
  style?: AiImageStyleId;
  seed?: number;
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
}

export interface StickerCutoutSpec {
  readonly mode: "sticker-cutout";
  readonly subject: string;
  readonly prompt: string;
  readonly style: AiImageStylePreset;
  readonly size: number;
  readonly outputFormat: "png";
  readonly transparentBackground: true;
  readonly alphaChannel: true;
  readonly backgroundRemovalPass: true;
  readonly outlinePx: number;
  readonly outlineColorHex: string;
  readonly paddingPx: number;
  readonly dropShadow: boolean;
  readonly safeContentSizePx: number;
  readonly negativeTokens: readonly string[];
  readonly seed: number;
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type StickerCutoutSpecResult =
  | { ok: true; spec: StickerCutoutSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      spendGate: AiImageSpendGate;
    };

/**
 * Builds a transparent PNG die-cut sticker generation & cutout spec (PRJ-4693).
 */
export function buildStickerCutoutSpec(
  input: StickerCutoutSpecInput
): StickerCutoutSpecResult {
  const spendGate = evaluateImageSpendGate(
    input.quality,
    1,
    input.approvalConfirmed,
    input.capUsd
  );

  const rawSubject = normalizeWhitespace(input.subject ?? "");
  if (rawSubject.length === 0) {
    const error = "Sticker subject must be non-empty.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const check = screenPromptAndCopyright(rawSubject);
  if (!check.ok) {
    return {
      ok: false,
      error: check.error,
      refusal: check.refusal,
      spendGate,
    };
  }

  const size = input.size ?? 512;
  if (!Number.isInteger(size) || size < 256 || size > 1024) {
    const error = "Sticker size must be an integer between 256px and 1024px.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const outlinePx = input.outlinePx ?? 12;
  if (!Number.isFinite(outlinePx) || outlinePx < 0 || outlinePx > 32) {
    const error = "outlinePx must be between 0 and 32px.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const outlineColorHex = (input.outlineColorHex ?? "#FFFFFF").trim();
  if (!isValidHexColor(outlineColorHex)) {
    const error = `Invalid outlineColorHex "${outlineColorHex}". Expected #RGB, #RRGGBB, or #RRGGBBAA.`;
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const paddingPx = input.paddingPx ?? 24;
  if (!Number.isFinite(paddingPx) || paddingPx < 0 || paddingPx > 128) {
    const error = "paddingPx must be between 0 and 128px.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const safeContentSizePx = Math.floor(size - 2 * (paddingPx + outlinePx));
  if (safeContentSizePx < 64) {
    const error =
      "paddingPx and outlinePx leave less than 64px for the sticker subject. Reduce margin or increase size.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const stripped = stripBakedCaptionText(rawSubject);
  const subject = stripped.cleanPrompt || rawSubject;
  const style = getAiImageStylePreset(input.style ?? "sticker");
  const warnings: string[] = [];

  if (!style.supportsTransparency) {
    warnings.push(
      `Style "${style.id}" is normally opaque; background removal pass will isolate the subject automatically.`
    );
  }
  if (stripped.hadBakedTextRequest) {
    warnings.push(
      "Stripped baked caption text from sticker prompt; place text overlays separately."
    );
  }
  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  return {
    ok: true,
    spec: {
      mode: "sticker-cutout",
      subject,
      prompt: `${subject}, centered single subject, clean silhouette, plain solid chroma backdrop for cutout, ${style.promptSuffix}`,
      style,
      size,
      outputFormat: "png",
      transparentBackground: true,
      alphaChannel: true,
      backgroundRemovalPass: true,
      outlinePx,
      outlineColorHex,
      paddingPx,
      dropShadow: input.dropShadow ?? true,
      safeContentSizePx,
      negativeTokens: dedupeTokens([
        BASE_NO_TEXT_NEGATIVE_TOKENS,
        style.negativeTokens,
        ["busy background", "scenery", "cropped edges", "multiple subjects"],
      ]),
      seed: normalizeImageSeed(input.seed).seed,
      spendGate,
      disclosure: buildAiDisclosureMetadata({
        isAiGenerated: true,
        isAiEdited: false,
      }),
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4694: Panel-by-panel shared-style comic spec                           */
/* -------------------------------------------------------------------------- */

export interface ComicPanelInput {
  prompt: string;
  caption?: string;
  characterRefs?: readonly string[];
  cameraHint?: string;
}

export interface ComicPanelBatchSpecInput {
  layoutId: PanelLayoutId;
  width: number;
  height: number;
  gapPx?: number;
  style: AiImageStyleId;
  sharedSeed: number;
  sharedPaletteNote?: string;
  panels: readonly ComicPanelInput[];
  quality?: AiImageQuality;
  approvalConfirmed?: boolean;
  capUsd?: number;
}

export interface ComicPanelSpecItem {
  readonly index: number;
  readonly rect: PanelRect;
  readonly seed: number;
  readonly cleanPrompt: string;
  readonly styledPrompt: string;
  readonly editableCaption: string;
  readonly hadBakedTextRequest: boolean;
  readonly characterRefs: readonly string[];
  readonly cameraHint: string | null;
}

export interface ComicPanelBatchSpec {
  readonly mode: "comic-panel-batch";
  readonly layoutId: PanelLayoutId;
  readonly canvas: {
    readonly width: number;
    readonly height: number;
    readonly gapPx: number;
  };
  readonly style: AiImageStylePreset;
  readonly sharedSeed: number;
  readonly sharedStyleAnchor: string;
  readonly sharedNegativeTokens: readonly string[];
  readonly panels: readonly ComicPanelSpecItem[];
  readonly spendGate: AiImageSpendGate;
  readonly disclosure: AiDisclosureResult;
  readonly warnings: readonly string[];
}

export type ComicPanelBatchSpecResult =
  | { ok: true; spec: ComicPanelBatchSpec }
  | {
      ok: false;
      error: string;
      refusal: RefusalResponse;
      spendGate: AiImageSpendGate;
    };

/**
 * Plans a multi-panel comic batch sharing style, palette anchor, negative tokens,
 * and deterministic per-panel seeds derived from `sharedSeed` (PRJ-4694).
 */
export function buildComicPanelBatchSpec(
  input: ComicPanelBatchSpecInput
): ComicPanelBatchSpecResult {
  const gapPx = input.gapPx ?? 12;
  const count = input.panels?.length ?? 0;
  const spendGate = evaluateImageSpendGate(
    input.quality,
    Math.max(1, count),
    input.approvalConfirmed,
    input.capUsd
  );

  let rects: PanelRect[];
  try {
    rects = computePanelRects(input.layoutId, input.width, input.height, gapPx);
  } catch (err) {
    const error = err instanceof Error ? err.message : "Invalid comic panel layout.";
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  if (count !== rects.length) {
    const error = `Layout "${input.layoutId}" requires ${rects.length} panel(s), received ${count}.`;
    return {
      ok: false,
      error,
      refusal: buildRefusalResponse({ category: "policy", detail: error }),
      spendGate,
    };
  }

  const style = getAiImageStylePreset(input.style);
  const sharedSeed = normalizeImageSeed(input.sharedSeed).seed;
  const paletteNote = normalizeWhitespace(
    input.sharedPaletteNote ?? style.defaultPaletteNote
  );
  const sharedStyleAnchor = `${style.promptSuffix}, cohesive palette: ${paletteNote}, unified character design across all panels`;
  const sharedNegativeTokens = dedupeTokens([
    BASE_NO_TEXT_NEGATIVE_TOKENS,
    style.negativeTokens,
    ["inconsistent style", "panel border artifacts", "speech bubbles"],
  ]);

  const warnings: string[] = [];
  const panelSpecs: ComicPanelSpecItem[] = [];

  for (let i = 0; i < rects.length; i += 1) {
    const panel = input.panels[i];
    const rawPrompt = normalizeWhitespace(panel.prompt ?? "");
    if (rawPrompt.length === 0) {
      const error = `Panel #${i + 1} prompt must be non-empty.`;
      return {
        ok: false,
        error,
        refusal: buildRefusalResponse({ category: "policy", detail: error }),
        spendGate,
      };
    }

    const check = screenPromptAndCopyright(rawPrompt);
    if (!check.ok) {
      return {
        ok: false,
        error: `Panel #${i + 1}: ${check.error}`,
        refusal: check.refusal,
        spendGate,
      };
    }

    if (panel.caption && panel.caption.trim().length > 0) {
      const capSafety = screenAiPrompt(panel.caption);
      if (!capSafety.ok) {
        return {
          ok: false,
          error: `Panel #${i + 1} caption: ${capSafety.reason}`,
          refusal: buildRefusalResponse({ category: "safety", detail: capSafety.reason }),
          spendGate,
        };
      }
    }

    const stripped = stripBakedCaptionText(rawPrompt);
    if (stripped.hadBakedTextRequest) {
      warnings.push(
        `Panel #${i + 1}: stripped baked caption text; store captions in editableCaption.`
      );
    }

    const cleanPrompt = stripped.cleanPrompt || rawPrompt;
    const cameraHint = panel.cameraHint ? normalizeWhitespace(panel.cameraHint) : null;
    const styledPrompt = cameraHint
      ? `${cameraHint}, ${cleanPrompt}, ${sharedStyleAnchor}`
      : `${cleanPrompt}, ${sharedStyleAnchor}`;

    panelSpecs.push({
      index: i,
      rect: rects[i],
      seed: deriveDeterministicSeed(sharedSeed, `panel:${i}`),
      cleanPrompt,
      styledPrompt,
      editableCaption: normalizeWhitespace(panel.caption ?? ""),
      hadBakedTextRequest: stripped.hadBakedTextRequest,
      characterRefs: (panel.characterRefs ?? []).map((r) => r.trim()).filter(Boolean),
      cameraHint,
    });
  }

  if (!spendGate.executionAllowed) {
    warnings.push(spendGate.reason);
  }

  return {
    ok: true,
    spec: {
      mode: "comic-panel-batch",
      layoutId: input.layoutId,
      canvas: { width: input.width, height: input.height, gapPx },
      style,
      sharedSeed,
      sharedStyleAnchor,
      sharedNegativeTokens,
      panels: panelSpecs,
      spendGate,
      disclosure: buildAiDisclosureMetadata({
        isAiGenerated: true,
        isAiEdited: false,
      }),
      warnings,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4695: Failure recovery retry ladder & partial-result manifest          */
/* -------------------------------------------------------------------------- */

export type GenerationFailureKind =
  | "rate_limit"
  | "timeout"
  | "provider_5xx"
  | "network"
  | "safety_block"
  | "policy_block"
  | "invalid_input"
  | "budget_exceeded"
  | "unknown";

export type RecoveryFallbackAction =
  | "retry_same_provider"
  | "downgrade_to_draft"
  | "reduce_resolution"
  | "manual_editor_fallback";

export interface RetryLadderStep {
  readonly attempt: number;
  readonly delayMs: number;
  readonly action: RecoveryFallbackAction;
  readonly quality: AiImageQuality;
  readonly resolutionScale: number;
  readonly requiresNewApproval: boolean;
  readonly note: string;
}

export interface PartialGenerationManifestInput {
  totalItems: number;
  succeededIndices: readonly number[];
  failedIndices: readonly number[];
  failureKind?: GenerationFailureKind;
}

export interface PartialGenerationManifest {
  readonly status: "complete" | "partial" | "failed";
  readonly totalItems: number;
  readonly succeededIndices: readonly number[];
  readonly failedIndices: readonly number[];
  readonly pendingIndices: readonly number[];
  readonly retryOnlyIndices: readonly number[];
  readonly canKeepPartial: boolean;
  readonly summary: string;
}

export interface GenerationRetryPlanInput {
  failureKind: GenerationFailureKind;
  attempt: number;
  maxRetries?: number;
  quality?: AiImageQuality;
  httpStatus?: number;
  totalItems?: number;
  succeededIndices?: readonly number[];
  failedIndices?: readonly number[];
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export interface GenerationRetryPlan {
  readonly failureKind: GenerationFailureKind;
  readonly retryable: boolean;
  readonly currentAttempt: number;
  readonly maxRetries: number;
  readonly remainingRetries: number;
  readonly nextDelayMs: number | null;
  readonly recommendedAction: RecoveryFallbackAction;
  readonly requiresApprovalToRetry: boolean;
  readonly ladder: readonly RetryLadderStep[];
  readonly partialManifest: PartialGenerationManifest | null;
  readonly explanation: string;
}

const NON_RETRYABLE_FAILURES = new Set<GenerationFailureKind>([
  "safety_block",
  "policy_block",
  "invalid_input",
  "budget_exceeded",
]);

function normalizeIndexList(indices: readonly number[], totalItems: number): number[] {
  const seen = new Set<number>();
  for (const idx of indices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < totalItems) {
      seen.add(idx);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Builds a partial-result manifest so callers can preserve completed panels/variants
 * and retry only failed indices without double-billing (PRJ-4695).
 */
export function buildPartialGenerationManifest(
  input: PartialGenerationManifestInput
): PartialGenerationManifest {
  const totalItems = Number.isInteger(input.totalItems)
    ? Math.max(0, input.totalItems)
    : 0;
  const succeededIndices = normalizeIndexList(input.succeededIndices ?? [], totalItems);
  const succeededSet = new Set(succeededIndices);
  const failedIndices = normalizeIndexList(input.failedIndices ?? [], totalItems).filter(
    (idx) => !succeededSet.has(idx)
  );
  const failedSet = new Set(failedIndices);
  const pendingIndices: number[] = [];

  for (let i = 0; i < totalItems; i += 1) {
    if (!succeededSet.has(i) && !failedSet.has(i)) {
      pendingIndices.push(i);
    }
  }

  let status: "complete" | "partial" | "failed";
  if (totalItems > 0 && succeededIndices.length === totalItems) {
    status = "complete";
  } else if (succeededIndices.length > 0) {
    status = "partial";
  } else {
    status = "failed";
  }

  const canKeepPartial = succeededIndices.length > 0 && status === "partial";
  const retryOnlyIndices = [...failedIndices, ...pendingIndices];
  const failureSuffix = input.failureKind ? ` (failure: ${input.failureKind})` : "";
  const summary =
    status === "complete"
      ? `All ${totalItems} item(s) completed.`
      : status === "partial"
        ? `${succeededIndices.length}/${totalItems} item(s) succeeded${failureSuffix}; keep completed outputs and retry only ${retryOnlyIndices.length} item(s).`
        : `0/${totalItems} item(s) succeeded${failureSuffix}; fallback or retry required.`;

  return {
    status,
    totalItems,
    succeededIndices,
    failedIndices,
    pendingIndices,
    retryOnlyIndices,
    canKeepPartial,
    summary,
  };
}

/**
 * Builds a deterministic failure recovery retry ladder using `computeRetryBackoffMs`
 * plus an optional partial-result manifest (PRJ-4695).
 */
export function buildGenerationRetryPlan(
  input: GenerationRetryPlanInput
): GenerationRetryPlan {
  const currentAttempt = Number.isFinite(input.attempt)
    ? Math.max(0, Math.floor(input.attempt))
    : 0;
  const maxRetries = Number.isFinite(input.maxRetries)
    ? clamp(Math.floor(input.maxRetries ?? 3), 0, 5)
    : 3;
  const quality: AiImageQuality = input.quality ?? "draft";
  const partialManifest =
    input.totalItems !== undefined
      ? buildPartialGenerationManifest({
          totalItems: input.totalItems,
          succeededIndices: input.succeededIndices ?? [],
          failedIndices: input.failedIndices ?? [],
          failureKind: input.failureKind,
        })
      : null;

  if (NON_RETRYABLE_FAILURES.has(input.failureKind)) {
    return {
      failureKind: input.failureKind,
      retryable: false,
      currentAttempt,
      maxRetries,
      remainingRetries: 0,
      nextDelayMs: null,
      recommendedAction: "manual_editor_fallback",
      requiresApprovalToRetry: false,
      ladder: [],
      partialManifest,
      explanation: `Failure "${input.failureKind}" is not retryable. Switch to the manual editor or update the request.`,
    };
  }

  const status = input.failureKind === "rate_limit" ? 429 : input.httpStatus;
  const remainingRetries = Math.max(0, maxRetries - currentAttempt);
  const ladder: RetryLadderStep[] = [];

  for (let i = 0; i < remainingRetries; i += 1) {
    const attemptNumber = currentAttempt + i + 1;
    const delayMs = computeRetryBackoffMs(attemptNumber - 1, {
      baseMs: input.baseBackoffMs,
      maxMs: input.maxBackoffMs,
      status,
    });

    let action: RecoveryFallbackAction;
    let stepQuality: AiImageQuality = quality;
    let resolutionScale = 1;
    let note: string;

    if (attemptNumber === 1) {
      action = "retry_same_provider";
      note = `Retry attempt #${attemptNumber} with backoff (${delayMs}ms) at current settings.`;
    } else if (attemptNumber === 2 && quality === "hd") {
      action = "downgrade_to_draft";
      stepQuality = "draft";
      note = `Retry attempt #${attemptNumber} downgrading HD to draft after ${delayMs}ms backoff.`;
    } else {
      action = "reduce_resolution";
      stepQuality = "draft";
      resolutionScale = attemptNumber >= 3 ? 0.5 : 0.75;
      note = `Retry attempt #${attemptNumber} at ${Math.round(resolutionScale * 100)}% draft resolution after ${delayMs}ms backoff.`;
    }

    ladder.push({
      attempt: attemptNumber,
      delayMs,
      action,
      quality: stepQuality,
      resolutionScale,
      requiresNewApproval: true,
      note,
    });
  }

  const nextStep = ladder[0] ?? null;
  const recommendedAction: RecoveryFallbackAction = nextStep
    ? nextStep.action
    : "manual_editor_fallback";

  return {
    failureKind: input.failureKind,
    retryable: remainingRetries > 0,
    currentAttempt,
    maxRetries,
    remainingRetries,
    nextDelayMs: nextStep ? nextStep.delayMs : null,
    recommendedAction,
    requiresApprovalToRetry: remainingRetries > 0,
    ladder,
    partialManifest,
    explanation:
      remainingRetries > 0
        ? `Transient failure "${input.failureKind}". ${remainingRetries} retry step(s) remain; explicit approval is required before incurring another paid attempt.`
        : `Retries exhausted (${currentAttempt}/${maxRetries}) for "${input.failureKind}". Keep any partial results and continue in the manual editor.`,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4696: AI watermark & provenance metadata helper                        */
/* -------------------------------------------------------------------------- */

export type AiWatermarkPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left";

export type AiProvenanceOperation =
  | "text-to-image"
  | "edit"
  | "inpaint"
  | "outpaint"
  | "quick-fix"
  | "sticker-cutout"
  | "comic-panel";

export interface AiWatermarkSpec {
  readonly enabled: boolean;
  readonly visible: boolean;
  readonly label: string;
  readonly position: AiWatermarkPosition;
  readonly opacity: number;
  readonly removableByUser: boolean;
}

export interface AiProvenanceEnvelopeInput {
  isAiGenerated: boolean;
  isAiEdited: boolean;
  provider?: string;
  model?: string;
  seed?: number;
  prompt?: string;
  style?: AiImageStyleId;
  createdAtIso?: string;
  watermarkEnabled?: boolean;
  watermarkPosition?: AiWatermarkPosition;
  watermarkOpacity?: number;
  parentAssetId?: string;
  operation?: AiProvenanceOperation;
}

export interface AiProvenanceEnvelope {
  readonly version: "meme-ai-provenance.v1";
  readonly provenanceId: string;
  readonly disclosure: AiDisclosureResult;
  readonly c2paLike: {
    readonly claimGenerator: string;
    readonly digitalSourceType:
      | "trainedAlgorithmicMedia"
      | "compositeWithTrainedAlgorithmicMedia"
      | "humanCaptured";
    readonly createdAtIso: string;
    readonly operation: AiProvenanceOperation | "manual";
    readonly promptHash: string | null;
    readonly seed: number | null;
    readonly style: AiImageStyleId | null;
    readonly parentAssetId: string | null;
  };
  readonly watermark: AiWatermarkSpec;
  readonly exportHeaders: Readonly<Record<string, string>>;
  readonly metadataFields: Readonly<Record<string, string>>;
}

/**
 * Builds an edge-safe AI watermark & C2PA-inspired provenance envelope reusing
 * `buildAiDisclosureMetadata`. Raw prompts are hashed so user text is never
 * leaked into export metadata or response headers (PRJ-4696).
 */
export function buildAiProvenanceEnvelope(
  input: AiProvenanceEnvelopeInput
): AiProvenanceEnvelope {
  const disclosure = buildAiDisclosureMetadata({
    isAiGenerated: input.isAiGenerated,
    isAiEdited: input.isAiEdited,
    provider: input.provider,
    model: input.model,
  });

  const digitalSourceType = disclosure.metadata.ai_generated
    ? "trainedAlgorithmicMedia"
    : disclosure.metadata.ai_edited
      ? "compositeWithTrainedAlgorithmicMedia"
      : "humanCaptured";

  const createdAtIso = input.createdAtIso?.trim() || "1970-01-01T00:00:00.000Z";
  const operation: AiProvenanceOperation | "manual" =
    input.operation ??
    (disclosure.metadata.ai_generated
      ? "text-to-image"
      : disclosure.metadata.ai_edited
        ? "edit"
        : "manual");

  const normalizedPrompt = input.prompt ? normalizeWhitespace(input.prompt) : "";
  const promptHash =
    normalizedPrompt.length > 0 ? `fnv1a32:${fnv1a32Hex(normalizedPrompt)}` : null;
  const seed =
    input.seed !== undefined && Number.isFinite(input.seed)
      ? normalizeImageSeed(input.seed).seed
      : null;
  const style = input.style ?? null;
  const parentAssetId = input.parentAssetId?.trim() || null;

  const provenanceSeed = [
    digitalSourceType,
    operation,
    disclosure.metadata.provider ?? "none",
    disclosure.metadata.model ?? "none",
    promptHash ?? "none",
    seed === null ? "none" : String(seed),
    style ?? "none",
    parentAssetId ?? "none",
    createdAtIso,
  ].join("|");
  const provenanceId = `prov-${fnv1a32Hex(provenanceSeed)}`;

  const watermarkEnabled =
    input.watermarkEnabled !== undefined
      ? Boolean(input.watermarkEnabled)
      : disclosure.disclosed;
  const watermarkOpacity =
    input.watermarkOpacity !== undefined && Number.isFinite(input.watermarkOpacity)
      ? round4(clamp(input.watermarkOpacity, 0.15, 1))
      : 0.72;
  const watermark: AiWatermarkSpec = {
    enabled: watermarkEnabled,
    visible: watermarkEnabled,
    label: disclosure.badgeLabel ?? "Created on meme.humza.website",
    position: input.watermarkPosition ?? "bottom-right",
    opacity: watermarkOpacity,
    removableByUser: !disclosure.disclosed,
  };

  const exportHeaders: Record<string, string> = {
    "X-AI-Provenance-Version": "meme-ai-provenance.v1",
    "X-AI-Provenance-Id": provenanceId,
    "X-AI-Disclosure": disclosure.badgeLabel ?? "none",
    "X-AI-Source-Type": digitalSourceType,
  };
  if (disclosure.metadata.provider) {
    exportHeaders["X-AI-Provider"] = disclosure.metadata.provider;
  }
  if (disclosure.metadata.model) {
    exportHeaders["X-AI-Model"] = disclosure.metadata.model;
  }
  if (seed !== null) {
    exportHeaders["X-AI-Seed"] = String(seed);
  }

  const metadataFields: Record<string, string> = {
    provenance_version: "meme-ai-provenance.v1",
    provenance_id: provenanceId,
    ai_generated: String(disclosure.metadata.ai_generated),
    ai_edited: String(disclosure.metadata.ai_edited),
    digital_source_type: digitalSourceType,
    operation,
    created_at: createdAtIso,
    watermark_enabled: String(watermark.enabled),
  };
  if (disclosure.metadata.provider) {
    metadataFields.ai_provider = disclosure.metadata.provider;
  }
  if (disclosure.metadata.model) {
    metadataFields.ai_model = disclosure.metadata.model;
  }
  if (promptHash) {
    metadataFields.prompt_hash = promptHash;
  }
  if (seed !== null) {
    metadataFields.seed = String(seed);
  }
  if (style) {
    metadataFields.style = style;
  }
  if (parentAssetId) {
    metadataFields.parent_asset_id = parentAssetId;
  }

  return {
    version: "meme-ai-provenance.v1",
    provenanceId,
    disclosure,
    c2paLike: {
      claimGenerator: "meme-humza-website/shared",
      digitalSourceType,
      createdAtIso,
      operation,
      promptHash,
      seed,
      style,
      parentAssetId,
    },
    watermark,
    exportHeaders,
    metadataFields,
  };
}
