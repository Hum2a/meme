/**
 * Deterministic `$0` Prompt-to-Meme Flow & History engine.
 *
 * Edge-safe (zero Node-only dependencies), deterministic, and local (`$0` cost).
 * Covers:
 * - PRJ-4663: Aspect-ratio & platform presets
 * - PRJ-4664: Negative prompt / keep-out token list parser & filter
 * - PRJ-4666: Three-variant deterministic generator
 * - PRJ-4667: Remix-this-meme prompt edit applier
 * - PRJ-4668: Prompt history, favourites & rerun-with-new-seed store
 * - PRJ-4669: Inspect-the-prompt transparency payload builder
 */

import {
  type MemeDocument,
  MemeDocumentSchema,
  SCHEMA_VERSION,
  TEXT_EFFECT_PRESETS,
  type TextEffectPreset,
  type TextLayer,
} from "./schemas";
import {
  type PromptSafetyCategory,
  type PromptSafetyResult,
  screenAiPrompt,
} from "./safety";

/* -------------------------------------------------------------------------- */
/* PRJ-4663: Aspect-ratio & platform presets                                  */
/* -------------------------------------------------------------------------- */

export type PromptPlatformPresetId =
  | "ig-square"
  | "ig-portrait"
  | "ig-reel"
  | "x-card"
  | "discord-embed"
  | "youtube-thumb";

export interface PromptPlatformPreset {
  readonly id: PromptPlatformPresetId;
  readonly label: string;
  readonly platform: string;
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
  readonly maxCaptionChars: number;
  readonly safeZoneNote: string;
}

export const PROMPT_PLATFORM_PRESETS: Record<
  PromptPlatformPresetId,
  PromptPlatformPreset
> = {
  "ig-square": {
    id: "ig-square",
    label: "Instagram Square",
    platform: "Instagram",
    aspectRatio: "1:1",
    width: 1080,
    height: 1080,
    maxCaptionChars: 2200,
    safeZoneNote: "Keep text inside the center 88% to avoid grid edge cropping.",
  },
  "ig-portrait": {
    id: "ig-portrait",
    label: "Instagram Portrait",
    platform: "Instagram",
    aspectRatio: "4:5",
    width: 1080,
    height: 1350,
    maxCaptionChars: 2200,
    safeZoneNote: "Keep key text within the middle 4:5 safe band for feed and profile previews.",
  },
  "ig-reel": {
    id: "ig-reel",
    label: "Instagram Reel",
    platform: "Instagram",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    maxCaptionChars: 2200,
    safeZoneNote: "Avoid the top 12% and bottom 20% where Reels UI overlays appear.",
  },
  "x-card": {
    id: "x-card",
    label: "X Card",
    platform: "X",
    aspectRatio: "16:9",
    width: 1200,
    height: 675,
    maxCaptionChars: 280,
    safeZoneNote: "Full 16:9 frame displays cleanly in timeline cards without cropping.",
  },
  "discord-embed": {
    id: "discord-embed",
    label: "Discord Embed",
    platform: "Discord",
    aspectRatio: "1.91:1",
    width: 1200,
    height: 630,
    maxCaptionChars: 2000,
    safeZoneNote: "Leave generous horizontal margin for compact embed thumbnails.",
  },
  "youtube-thumb": {
    id: "youtube-thumb",
    label: "YouTube Thumbnail",
    platform: "YouTube",
    aspectRatio: "16:9",
    width: 1280,
    height: 720,
    maxCaptionChars: 100,
    safeZoneNote: "Keep the bottom-right corner clear for the video duration badge.",
  },
} as const;

export function getPromptPlatformPreset(
  id: PromptPlatformPresetId
): PromptPlatformPreset {
  return PROMPT_PLATFORM_PRESETS[id];
}

/* -------------------------------------------------------------------------- */
/* Deterministic hashing & PRNG (edge-safe, zero Node deps)                   */
/* -------------------------------------------------------------------------- */

function hashStringToSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function deriveSeed(baseSeed: number, salt: number | string): number {
  return hashStringToSeed(`${baseSeed >>> 0}:${salt}`);
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/* -------------------------------------------------------------------------- */
/* PRJ-4664: Negative prompt / keep-out token list parser & filter            */
/* -------------------------------------------------------------------------- */

/**
 * Parses a raw keep-out / negative prompt string (comma, semicolon, or newline
 * delimited) or string array into a deduplicated lowercase list of terms.
 */
export function parseKeepOutList(raw: string | readonly string[]): string[] {
  const parts =
    typeof raw === "string" ? raw.split(/[,;\n\r]+/) : Array.from(raw);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const cleaned = normalizeWhitespace(part).toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }

  return result;
}

export interface KeepOutFilterResult {
  filtered: string;
  removedTerms: string[];
}

/**
 * Removes keep-out terms from text using case-insensitive word-boundary
 * matching and cleans up leftover spacing/punctuation artifacts.
 */
export function applyKeepOutFilter(
  text: string,
  keepOutTerms: readonly string[]
): KeepOutFilterResult {
  const normalizedTerms = parseKeepOutList(keepOutTerms);
  if (!text.trim() || normalizedTerms.length === 0) {
    return { filtered: normalizeWhitespace(text), removedTerms: [] };
  }

  // Match longer phrases first so multi-word keep-out entries win cleanly.
  const ordered = [...normalizedTerms].sort((a, b) => b.length - a.length);
  let filtered = text;
  const removedTerms: string[] = [];

  for (const term of ordered) {
    const escaped = escapeRegExp(term).replace(/\s+/g, "\\s+");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu");
    if (pattern.test(filtered)) {
      removedTerms.push(term);
      filtered = filtered.replace(pattern, " ");
    }
  }

  filtered = filtered
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:]){2,}/g, "$1")
    .replace(/^[\s,;:]+|[\s,;:]+$/g, "");
  filtered = normalizeWhitespace(filtered);

  return { filtered, removedTerms };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4666: Three-variant deterministic generator                            */
/* -------------------------------------------------------------------------- */

export interface GenerateVariantsInput {
  prompt: string;
  presetId: PromptPlatformPresetId;
  seed?: number;
  keepOut?: string | readonly string[];
  templateId?: string;
  createdBy?: "human" | "agent";
}

export interface PromptVariant {
  id: string;
  index: 0 | 1 | 2;
  label: string;
  angle: string;
  seed: number;
  templateId: string;
  styleSummary: string;
  effectPreset: TextEffectPreset;
  fontId: string;
  layerCount: number;
  wordCount: number;
  document: MemeDocument;
}

export interface GenerateVariantsResult {
  variants: [PromptVariant, PromptVariant, PromptVariant];
  baseSeed: number;
  preset: PromptPlatformPreset;
  rawPrompt: string;
  finalPrompt: string;
  keepOutTerms: string[];
  removedTerms: string[];
  costUsd: 0;
  deterministic: true;
  safety: PromptSafetyResult;
}

const DEFAULT_TEMPLATE_IDS = [
  "two-panel-classic",
  "editorial-split",
  "bold-statement",
] as const;

const VARIANT_FONT_MAP = {
  impact: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif",
  inter: "'Inter', system-ui, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
} as const;

const LEAD_INS = [
  "POV:",
  "Nobody:",
  "Me trying to explain:",
  "Average day when:",
] as const;

const PUNCHLINE_TAGS = [
  "and somehow it worked",
  "zero regrets, maximum chaos",
  "peak engineering energy",
  "we shipped it anyway",
] as const;

function splitPromptIntoHookAndPunchline(prompt: string): {
  hook: string;
  punchline: string;
} {
  const cleaned = normalizeWhitespace(prompt);
  if (!cleaned) {
    return { hook: "WHEN THE PLAN", punchline: "GOES SIDEWAYS" };
  }

  const separators = [/\s*[:|]\s*/, /\s+[—–-]\s+/, /\s*\/\s*/, /\.\s+/];
  for (const sep of separators) {
    const parts = cleaned.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return {
        hook: parts[0],
        punchline: parts.slice(1).join(" "),
      };
    }
  }

  const words = cleaned.split(" ");
  if (words.length <= 3) {
    return { hook: cleaned, punchline: "AND IT STILL WORKS" };
  }

  const midpoint = Math.ceil(words.length / 2);
  return {
    hook: words.slice(0, midpoint).join(" "),
    punchline: words.slice(midpoint).join(" "),
  };
}

function getEffectPatch(preset: TextEffectPreset) {
  const found = TEXT_EFFECT_PRESETS.find((p) => p.id === preset);
  return found ? { ...found.patch } : { effectPreset: "none" as const };
}

function buildVariantDocument(params: {
  id: string;
  templateId: string;
  preset: PromptPlatformPreset;
  layers: TextLayer[];
  altText: string;
  captionText: string;
  captionMode: "short" | "long-lore-drop";
  createdBy: "human" | "agent";
}): MemeDocument {
  const candidate = {
    schemaVersion: SCHEMA_VERSION,
    id: params.id,
    templateId: params.templateId,
    width: params.preset.width,
    height: params.preset.height,
    layers: params.layers,
    altText: params.altText.slice(0, 1000),
    captionMode: params.captionMode,
    captionText: params.captionText.slice(0, 2200),
    createdBy: params.createdBy,
  };
  return MemeDocumentSchema.parse(candidate) as MemeDocument;
}

/**
 * Deterministically generates 3 distinct, schema-valid MemeDocument v1
 * variants at `$0` cost for the supplied prompt, platform preset, seed, and
 * optional keep-out list.
 */
export function generateThreeVariants(
  input: GenerateVariantsInput
): GenerateVariantsResult {
  const rawPrompt = input.prompt;
  const safety = screenAiPrompt(rawPrompt);
  if (!safety.ok) {
    throw new Error(safety.reason);
  }

  const preset = getPromptPlatformPreset(input.presetId);
  const keepOutTerms = parseKeepOutList(input.keepOut ?? []);
  const filterResult = applyKeepOutFilter(rawPrompt, keepOutTerms);
  const finalPrompt = filterResult.filtered;
  const baseSeed =
    typeof input.seed === "number" && Number.isFinite(input.seed)
      ? input.seed >>> 0
      : hashStringToSeed(`${preset.id}:${finalPrompt}:${keepOutTerms.join("|")}`);

  const createdBy = input.createdBy ?? "agent";
  const { hook, punchline } = splitPromptIntoHookAndPunchline(finalPrompt);

  const safeText = (text: string, fallback: string) => {
    const out = applyKeepOutFilter(text, keepOutTerms).filtered;
    return out.length > 0 ? out : fallback;
  };

  // Variant 1: Classic top/bottom meme outline
  const seed1 = deriveSeed(baseSeed, "variant-1");
  const rng1 = createMulberry32(seed1);
  const v1TopText = safeText(hook, "WHEN IT HAPPENS");
  const v1BottomText = safeText(punchline, "NO NOTES");
  const v1Template = input.templateId ?? DEFAULT_TEMPLATE_IDS[0];
  const v1Layers: TextLayer[] = [
    {
      id: "layer-top",
      text: v1TopText.slice(0, 400),
      x: 0.5,
      y: preset.id === "ig-reel" ? 0.2 : 0.14,
      maxWidth: 0.9,
      fontSize: 0.08,
      fontFamily: VARIANT_FONT_MAP.impact,
      fill: "#FFFFFF",
      stroke: "#000000",
      strokeWidth: 6,
      uppercase: true,
      align: "center",
      ...getEffectPatch("outline"),
    },
    {
      id: "layer-bottom",
      text: v1BottomText.slice(0, 400),
      x: 0.5,
      y: preset.id === "ig-reel" ? 0.72 : 0.86,
      maxWidth: 0.9,
      fontSize: 0.08,
      fontFamily: VARIANT_FONT_MAP.impact,
      fill: "#FFFFFF",
      stroke: "#000000",
      strokeWidth: 6,
      uppercase: true,
      align: "center",
      ...getEffectPatch("outline"),
    },
  ];
  const v1Id = `var-${baseSeed.toString(16)}-a-${Math.floor(rng1() * 1000)}`;
  const v1Caption = safeText(
    `${v1TopText} — ${v1BottomText}`,
    "Classic meme caption"
  ).slice(0, preset.maxCaptionChars);
  const v1Doc = buildVariantDocument({
    id: v1Id,
    templateId: v1Template,
    preset,
    layers: v1Layers,
    altText: `Classic meme (${preset.label}): ${v1TopText} / ${v1BottomText}`,
    captionText: v1Caption,
    captionMode: "short",
    createdBy,
  });

  // Variant 2: Editorial split with lead-in badge
  const seed2 = deriveSeed(baseSeed, "variant-2");
  const rng2 = createMulberry32(seed2);
  const leadIn = LEAD_INS[Math.floor(rng2() * LEAD_INS.length)];
  const v2LeadText = safeText(leadIn, "NOTE:");
  const v2MainText = safeText(
    finalPrompt || `${hook} ${punchline}`,
    "Pure editorial chaos"
  );
  const v2Template = input.templateId ?? DEFAULT_TEMPLATE_IDS[1];
  const v2Layers: TextLayer[] = [
    {
      id: "layer-kicker",
      text: v2LeadText.slice(0, 400),
      x: 0.5,
      y: preset.id === "ig-reel" ? 0.28 : 0.24,
      maxWidth: 0.82,
      fontSize: 0.045,
      fontFamily: VARIANT_FONT_MAP.inter,
      fill: "#fde047",
      stroke: "#18181b",
      strokeWidth: 3,
      uppercase: true,
      align: "center",
      ...getEffectPatch("retro"),
    },
    {
      id: "layer-headline",
      text: v2MainText.slice(0, 400),
      x: 0.5,
      y: 0.52,
      maxWidth: 0.86,
      fontSize: 0.07,
      fontFamily: VARIANT_FONT_MAP.serif,
      fill: "#fef08a",
      stroke: "#7c2d12",
      strokeWidth: 3,
      uppercase: false,
      align: "center",
      ...getEffectPatch("retro"),
    },
  ];
  const v2Id = `var-${baseSeed.toString(16)}-b-${Math.floor(rng2() * 1000)}`;
  const v2Caption = safeText(
    `${v2LeadText} ${v2MainText}`,
    "Editorial meme caption"
  ).slice(0, preset.maxCaptionChars);
  const v2Doc = buildVariantDocument({
    id: v2Id,
    templateId: v2Template,
    preset,
    layers: v2Layers,
    altText: `Editorial meme (${preset.label}): ${v2LeadText} ${v2MainText}`,
    captionText: v2Caption,
    captionMode: "short",
    createdBy,
  });

  // Variant 3: Bold neon statement + punchline kicker
  const seed3 = deriveSeed(baseSeed, "variant-3");
  const rng3 = createMulberry32(seed3);
  const tag = PUNCHLINE_TAGS[Math.floor(rng3() * PUNCHLINE_TAGS.length)];
  const v3MainText = safeText(finalPrompt || hook, "SHIP IT ANYWAY");
  const v3TagText = safeText(tag, "and somehow it worked");
  const v3Template = input.templateId ?? DEFAULT_TEMPLATE_IDS[2];
  const v3Layers: TextLayer[] = [
    {
      id: "layer-statement",
      text: v3MainText.slice(0, 400),
      x: 0.5,
      y: 0.44,
      maxWidth: 0.88,
      fontSize: 0.085,
      fontFamily: VARIANT_FONT_MAP.impact,
      fill: "#FFFFFF",
      stroke: "#22d3ee",
      strokeWidth: 2,
      uppercase: true,
      align: "center",
      ...getEffectPatch("neon"),
    },
    {
      id: "layer-tag",
      text: v3TagText.slice(0, 400),
      x: 0.5,
      y: preset.id === "ig-reel" ? 0.68 : 0.74,
      maxWidth: 0.8,
      fontSize: 0.04,
      fontFamily: VARIANT_FONT_MAP.inter,
      fill: "#18181b",
      stroke: "#FFFFFF",
      strokeWidth: 10,
      uppercase: false,
      align: "center",
      ...getEffectPatch("sticker"),
    },
  ];
  const v3Id = `var-${baseSeed.toString(16)}-c-${Math.floor(rng3() * 1000)}`;
  const v3Caption = safeText(
    `${v3MainText} (${v3TagText})`,
    "Statement meme caption"
  ).slice(0, preset.maxCaptionChars);
  const v3Doc = buildVariantDocument({
    id: v3Id,
    templateId: v3Template,
    preset,
    layers: v3Layers,
    altText: `Bold neon meme (${preset.label}): ${v3MainText} — ${v3TagText}`,
    captionText: v3Caption,
    captionMode: "long-lore-drop",
    createdBy,
  });

  const variants: [PromptVariant, PromptVariant, PromptVariant] = [
    {
      id: v1Id,
      index: 0,
      label: "Variant A · Classic Punchline",
      angle: "Two-beat top/bottom setup and payoff",
      seed: seed1,
      templateId: v1Template,
      styleSummary: "Impact outline, high-contrast uppercase",
      effectPreset: "outline",
      fontId: "impact",
      layerCount: v1Layers.length,
      wordCount: countWords(`${v1TopText} ${v1BottomText}`),
      document: v1Doc,
    },
    {
      id: v2Id,
      index: 1,
      label: "Variant B · Editorial Split",
      angle: "Kicker lead-in with warm editorial headline",
      seed: seed2,
      templateId: v2Template,
      styleSummary: "Retro offset, serif headline + sans kicker",
      effectPreset: "retro",
      fontId: "serif",
      layerCount: v2Layers.length,
      wordCount: countWords(`${v2LeadText} ${v2MainText}`),
      document: v2Doc,
    },
    {
      id: v3Id,
      index: 2,
      label: "Variant C · Bold Statement",
      angle: "Single hero statement with sticker footnote",
      seed: seed3,
      templateId: v3Template,
      styleSummary: "Neon glow centerpiece with sticker tag",
      effectPreset: "neon",
      fontId: "impact",
      layerCount: v3Layers.length,
      wordCount: countWords(`${v3MainText} ${v3TagText}`),
      document: v3Doc,
    },
  ];

  return {
    variants,
    baseSeed,
    preset,
    rawPrompt,
    finalPrompt,
    keepOutTerms,
    removedTerms: filterResult.removedTerms,
    costUsd: 0,
    deterministic: true,
    safety,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4667: Remix-this-meme prompt edit applier                              */
/* -------------------------------------------------------------------------- */

export interface PromptRemixEdit {
  prompt: string;
  targetLayerId?: string;
  replaceText?: string;
  keepOut?: string | readonly string[];
  presetId?: PromptPlatformPresetId;
  effectPreset?: TextEffectPreset;
  fontFamily?: string;
  uppercase?: boolean;
  fill?: string;
  stroke?: string;
}

function cloneLayer(layer: TextLayer): TextLayer {
  return {
    ...layer,
    ...(layer.gradientStops ? { gradientStops: [...layer.gradientStops] } : {}),
  };
}

function detectEffectCue(prompt: string): TextEffectPreset | undefined {
  const lower = prompt.toLowerCase();
  if (/\bneon\b/.test(lower)) return "neon";
  if (/\bretro\b/.test(lower)) return "retro";
  if (/\bsticker\b/.test(lower)) return "sticker";
  if (/\b3d\b/.test(lower)) return "3d";
  if (/\boutline\b/.test(lower)) return "outline";
  return undefined;
}

function parseReplaceCue(prompt: string): { from: string; to: string } | null {
  const match = prompt.match(
    /\b(?:replace|change|swap)\s+["']?([^"']+?)["']?\s+(?:with|to)\s+["']?([^"']+?)["']?$/i
  );
  if (!match) return null;
  const from = match[1].trim();
  const to = match[2].trim();
  if (!from || !to) return null;
  return { from, to };
}

/**
 * Applies a prompt-driven remix edit to an existing MemeDocument without
 * mutating the input document or its unaffected layers.
 */
export function applyPromptRemixEdit(
  doc: MemeDocument,
  edit: PromptRemixEdit
): MemeDocument {
  const safety = screenAiPrompt(edit.prompt);
  if (!safety.ok) {
    throw new Error(safety.reason);
  }

  const keepOutTerms = parseKeepOutList(edit.keepOut ?? []);
  const lowerPrompt = edit.prompt.toLowerCase();
  const effectCue = edit.effectPreset ?? detectEffectCue(edit.prompt);
  const replaceCue = parseReplaceCue(edit.prompt.trim());
  const wantsUppercase =
    edit.uppercase !== undefined
      ? edit.uppercase
      : /\buppercase\b/.test(lowerPrompt)
        ? true
        : /\blower ?case\b/.test(lowerPrompt)
          ? false
          : undefined;
  const sizeDelta = /\b(?:bigger|larger)\b/.test(lowerPrompt)
    ? 0.015
    : /\bsmaller\b/.test(lowerPrompt)
      ? -0.015
      : 0;

  const hasTarget = edit.targetLayerId !== undefined;
  const targetExists =
    hasTarget && doc.layers.some((layer) => layer.id === edit.targetLayerId);

  const nextLayers: TextLayer[] = doc.layers.map((layer) => {
    const cloned = cloneLayer(layer);
    const shouldPatch = hasTarget
      ? layer.id === edit.targetLayerId
      : Boolean(
          (replaceCue &&
            cloned.text.toLowerCase().includes(replaceCue.from.toLowerCase())) ||
            edit.replaceText !== undefined ||
            effectCue !== undefined ||
            edit.fontFamily !== undefined ||
            wantsUppercase !== undefined ||
            edit.fill !== undefined ||
            edit.stroke !== undefined ||
            sizeDelta !== 0 ||
            keepOutTerms.length > 0
        );

    if (!shouldPatch) {
      return cloned;
    }

    if (edit.replaceText !== undefined) {
      cloned.text = edit.replaceText.slice(0, 400);
    } else if (replaceCue) {
      const rx = new RegExp(escapeRegExp(replaceCue.from), "gi");
      if (rx.test(cloned.text)) {
        cloned.text = cloned.text.replace(rx, replaceCue.to).slice(0, 400);
      }
    }

    if (keepOutTerms.length > 0) {
      cloned.text = applyKeepOutFilter(cloned.text, keepOutTerms).filtered.slice(
        0,
        400
      );
    }

    if (effectCue !== undefined) {
      Object.assign(cloned, getEffectPatch(effectCue));
    }

    if (edit.fontFamily !== undefined) {
      cloned.fontFamily = edit.fontFamily;
    }

    if (wantsUppercase !== undefined) {
      cloned.uppercase = wantsUppercase;
    }

    if (edit.fill !== undefined) {
      cloned.fill = edit.fill;
    }

    if (edit.stroke !== undefined) {
      cloned.stroke = edit.stroke;
    }

    if (sizeDelta !== 0) {
      const current = cloned.fontSize ?? 0.075;
      cloned.fontSize = Number(
        Math.min(0.25, Math.max(0.01, current + sizeDelta)).toFixed(4)
      );
    }

    return cloned;
  });

  if (hasTarget && !targetExists && edit.replaceText !== undefined) {
    // Do not silently corrupt existing layers if the target ID does not exist.
  }

  const preset = edit.presetId
    ? getPromptPlatformPreset(edit.presetId)
    : undefined;

  const nextCaption =
    doc.captionText !== undefined && keepOutTerms.length > 0
      ? applyKeepOutFilter(doc.captionText, keepOutTerms).filtered.slice(0, 2200)
      : doc.captionText;

  const nextDoc: MemeDocument = {
    ...doc,
    width: preset ? preset.width : doc.width,
    height: preset ? preset.height : doc.height,
    layers: nextLayers,
    ...(nextCaption !== undefined ? { captionText: nextCaption } : {}),
    ...(doc.imageCrop ? { imageCrop: { ...doc.imageCrop } } : {}),
    ...(doc.imageMask ? { imageMask: { ...doc.imageMask } } : {}),
    ...(doc.imageAdjustments
      ? { imageAdjustments: { ...doc.imageAdjustments } }
      : {}),
  };

  return MemeDocumentSchema.parse(nextDoc) as MemeDocument;
}

/* -------------------------------------------------------------------------- */
/* PRJ-4668: Prompt history, favourites & rerun-with-new-seed store           */
/* -------------------------------------------------------------------------- */

export interface PromptHistoryEntry {
  id: string;
  prompt: string;
  presetId: PromptPlatformPresetId;
  seed: number;
  keepOut: string[];
  favourite: boolean;
  createdAt: string;
  rerunOfId?: string;
  variantIds?: string[];
}

export interface RecordPromptHistoryInput {
  id?: string;
  prompt: string;
  presetId: PromptPlatformPresetId;
  seed: number;
  keepOut?: string | readonly string[];
  favourite?: boolean;
  createdAt?: string;
  rerunOfId?: string;
  variantIds?: string[];
}

export interface ListPromptHistoryOptions {
  favouritesOnly?: boolean;
  presetId?: PromptPlatformPresetId;
  query?: string;
}

export interface PromptHistoryStore {
  record(entry: RecordPromptHistoryInput): PromptHistoryEntry;
  list(options?: ListPromptHistoryOptions): PromptHistoryEntry[];
  get(id: string): PromptHistoryEntry | undefined;
  toggleFavourite(id: string): PromptHistoryEntry | undefined;
  setFavourite(id: string, favourite: boolean): PromptHistoryEntry | undefined;
  remove(id: string): boolean;
  clear(): void;
  rerunWithNewSeed(id: string, newSeed?: number): GenerateVariantsResult;
}

function cloneHistoryEntry(entry: PromptHistoryEntry): PromptHistoryEntry {
  return {
    ...entry,
    keepOut: [...entry.keepOut],
    ...(entry.variantIds ? { variantIds: [...entry.variantIds] } : {}),
  };
}

/**
 * Creates an in-memory, edge-safe prompt history store supporting favourites,
 * filtering, and deterministic rerun-with-new-seed generation.
 */
export function createPromptHistoryStore(
  initialEntries: readonly PromptHistoryEntry[] = []
): PromptHistoryStore {
  const entries: PromptHistoryEntry[] = initialEntries.map(cloneHistoryEntry);
  let counter = entries.length;

  const findIndex = (id: string) => entries.findIndex((e) => e.id === id);

  return {
    record(input) {
      counter += 1;
      const keepOut = parseKeepOutList(input.keepOut ?? []);
      const entry: PromptHistoryEntry = {
        id:
          input.id ??
          `ph-${hashStringToSeed(`${counter}:${input.seed}:${input.prompt}`).toString(16)}-${counter}`,
        prompt: input.prompt,
        presetId: input.presetId,
        seed: input.seed >>> 0,
        keepOut,
        favourite: Boolean(input.favourite),
        createdAt: input.createdAt ?? new Date().toISOString(),
        ...(input.rerunOfId !== undefined ? { rerunOfId: input.rerunOfId } : {}),
        ...(input.variantIds ? { variantIds: [...input.variantIds] } : {}),
      };
      entries.unshift(entry);
      return cloneHistoryEntry(entry);
    },

    list(options) {
      const query = options?.query?.trim().toLowerCase() ?? "";
      return entries
        .filter((entry) => {
          if (options?.favouritesOnly && !entry.favourite) return false;
          if (options?.presetId && entry.presetId !== options.presetId) {
            return false;
          }
          if (query && !entry.prompt.toLowerCase().includes(query)) {
            return false;
          }
          return true;
        })
        .map(cloneHistoryEntry);
    },

    get(id) {
      const idx = findIndex(id);
      return idx === -1 ? undefined : cloneHistoryEntry(entries[idx]);
    },

    toggleFavourite(id) {
      const idx = findIndex(id);
      if (idx === -1) return undefined;
      entries[idx] = {
        ...entries[idx],
        favourite: !entries[idx].favourite,
      };
      return cloneHistoryEntry(entries[idx]);
    },

    setFavourite(id, favourite) {
      const idx = findIndex(id);
      if (idx === -1) return undefined;
      entries[idx] = {
        ...entries[idx],
        favourite: Boolean(favourite),
      };
      return cloneHistoryEntry(entries[idx]);
    },

    remove(id) {
      const idx = findIndex(id);
      if (idx === -1) return false;
      entries.splice(idx, 1);
      return true;
    },

    clear() {
      entries.length = 0;
    },

    rerunWithNewSeed(id, newSeed) {
      const idx = findIndex(id);
      if (idx === -1) {
        throw new Error(`Prompt history entry "${id}" not found.`);
      }
      const original = entries[idx];
      const nextSeed =
        typeof newSeed === "number" && Number.isFinite(newSeed)
          ? newSeed >>> 0
          : deriveSeed(original.seed, `rerun-${counter + 1}`);

      const result = generateThreeVariants({
        prompt: original.prompt,
        presetId: original.presetId,
        seed: nextSeed,
        keepOut: original.keepOut,
      });

      this.record({
        prompt: original.prompt,
        presetId: original.presetId,
        seed: nextSeed,
        keepOut: original.keepOut,
        rerunOfId: original.id,
        variantIds: result.variants.map((v) => v.id),
      });

      return result;
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4669: Inspect-the-prompt transparency payload builder                  */
/* -------------------------------------------------------------------------- */

export interface PromptTransparencyInput {
  prompt: string;
  presetId: PromptPlatformPresetId;
  seed: number;
  keepOut?: string | readonly string[];
  generatedAt?: string;
}

export interface PromptTransparencySafetySummary {
  ok: boolean;
  categories: PromptSafetyCategory[];
  reason?: string;
  checkedAt: string;
}

export interface PromptTransparencyReport {
  rawPrompt: string;
  finalPrompt: string;
  activeKeepOutTerms: string[];
  removedTerms: string[];
  seed: number;
  preset: PromptPlatformPreset;
  costUsd: 0;
  costLabel: "$0";
  deterministic: true;
  provider: "local-deterministic";
  safety: PromptTransparencySafetySummary;
  generatedAt: string;
}

/**
 * Builds an inspectable transparency payload detailing the exact prompt sent
 * through the local deterministic generator, active keep-out terms, seed,
 * preset, `$0` cost, and safety screening summary.
 */
export function buildPromptTransparencyReport(
  input: PromptTransparencyInput
): PromptTransparencyReport {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const preset = getPromptPlatformPreset(input.presetId);
  const activeKeepOutTerms = parseKeepOutList(input.keepOut ?? []);
  const { filtered, removedTerms } = applyKeepOutFilter(
    input.prompt,
    activeKeepOutTerms
  );
  const safetyResult = screenAiPrompt(input.prompt);

  const safety: PromptTransparencySafetySummary = safetyResult.ok
    ? {
        ok: true,
        categories: [],
        checkedAt: generatedAt,
      }
    : {
        ok: false,
        categories: [...safetyResult.categories],
        reason: safetyResult.reason,
        checkedAt: generatedAt,
      };

  return {
    rawPrompt: input.prompt,
    finalPrompt: filtered,
    activeKeepOutTerms,
    removedTerms,
    seed: input.seed >>> 0,
    preset,
    costUsd: 0,
    costLabel: "$0",
    deterministic: true,
    provider: "local-deterministic",
    safety,
    generatedAt,
  };
}
