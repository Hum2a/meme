/**
 * Edge-safe, deterministic AI image utilities and typed contracts (slice-e:
 * PRJ-4697..PRJ-4708).
 *
 * Pure TypeScript + Zod, zero Node-only or DOM/Canvas dependencies:
 * - Background removal & upscale/de-JPEG request spec validators
 * - OCR bounding-box to editable TextLayer converter
 * - Alt-text builder, caption translation envelope with joke-preservation notes
 * - Voice dictation sanitizer & TTS narration script builder
 * - Image describe/tag normalized contract
 * - Pure RGBA dominant color palette extractor & WCAG contrast caption chooser
 * - Subject-aware smart crop focal reframing calculator
 * - Perceptual difference-hash (dHash) near-duplicate detector
 * - Structured meme-explanation builder
 */

import { z } from "zod";
import { type CropAspect, type CropRect } from "./image-ops";
import { type TextLayer, TextLayerSchema } from "./schemas";
import { stripBidiOverrides } from "./text-security";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

const HEX_COLOR_3_OR_6_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const HEX_HASH_RE = /^[0-9a-fA-F]+$/;
const SAFE_IMAGE_URL_RE =
  /^(?:https?:\/\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,|\/(?!\/))/i;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function cleanText(input: string): string {
  return stripBidiOverrides(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateAtWord(input: string, maxLength: number): { text: string; truncated: boolean } {
  if (input.length <= maxLength) {
    return { text: input, truncated: false };
  }
  if (maxLength <= 3) {
    return { text: input.slice(0, Math.max(0, maxLength)), truncated: true };
  }
  const budget = maxLength - 3;
  const sliced = input.slice(0, budget);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(budget * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return { text: `${cut.trimEnd()}...`, truncated: true };
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 12_000_000) return false;
  return SAFE_IMAGE_URL_RE.test(trimmed);
}

// ---------------------------------------------------------------------------
// 1. Background removal & upscale / de-JPEG spec validators
// ---------------------------------------------------------------------------

export const BackgroundRemovalOutputFormatSchema = z.enum(["png", "webp"]);
export type BackgroundRemovalOutputFormat = z.infer<typeof BackgroundRemovalOutputFormatSchema>;

export const BackgroundRemovalSpecSchema = z.object({
  imageUrl: z.string().min(1).refine(isSafeImageUrl, {
    message: "imageUrl must be an http(s) URL, relative path, or base64 image data URL",
  }),
  outputFormat: BackgroundRemovalOutputFormatSchema.default("png"),
  edgeFeatherPx: z.number().min(0).max(20).default(1),
  alphaMatting: z.boolean().default(false),
  preserveShadow: z.boolean().default(false),
  replaceWithColor: z
    .string()
    .refine((v) => v === "transparent" || HEX_COLOR_3_OR_6_RE.test(v), {
      message: "replaceWithColor must be 'transparent' or a #rgb/#rrggbb hex color",
    })
    .default("transparent"),
  maxDimension: z.number().int().min(64).max(4096).default(2048),
});
export type BackgroundRemovalSpec = z.infer<typeof BackgroundRemovalSpecSchema>;

export type BackgroundRemovalValidationResult =
  | { ok: true; spec: BackgroundRemovalSpec }
  | { ok: false; errors: string[] };

export function validateBackgroundRemovalSpec(
  input: unknown
): BackgroundRemovalValidationResult {
  const parsed = BackgroundRemovalSpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message
      ),
    };
  }
  return { ok: true, spec: parsed.data };
}

export const UpscaleDejpegFormatSchema = z.enum(["png", "webp", "jpeg"]);
export type UpscaleDejpegFormat = z.infer<typeof UpscaleDejpegFormatSchema>;

export const UpscaleScaleFactorSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(4),
]);
export type UpscaleScaleFactor = z.infer<typeof UpscaleScaleFactorSchema>;

export const UpscaleDejpegSpecSchema = z.object({
  imageUrl: z.string().min(1).refine(isSafeImageUrl, {
    message: "imageUrl must be an http(s) URL, relative path, or base64 image data URL",
  }),
  srcWidth: z.number().int().min(1).max(8192),
  srcHeight: z.number().int().min(1).max(8192),
  scaleFactor: UpscaleScaleFactorSchema.default(2),
  dejpegStrength: z.number().min(0).max(100).default(40),
  denoise: z.number().min(0).max(100).default(15),
  sharpen: z.number().min(0).max(100).default(20),
  outputFormat: UpscaleDejpegFormatSchema.default("png"),
  maxOutputDimension: z.number().int().min(64).max(8192).default(4096),
});
export type UpscaleDejpegSpec = z.infer<typeof UpscaleDejpegSpecSchema>;

export type UpscaleDejpegValidationResult =
  | {
      ok: true;
      spec: UpscaleDejpegSpec;
      outputWidth: number;
      outputHeight: number;
    }
  | { ok: false; errors: string[] };

export function validateUpscaleDejpegSpec(input: unknown): UpscaleDejpegValidationResult {
  const parsed = UpscaleDejpegSpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message
      ),
    };
  }

  const spec = parsed.data;
  const outputWidth = spec.srcWidth * spec.scaleFactor;
  const outputHeight = spec.srcHeight * spec.scaleFactor;
  const errors: string[] = [];

  if (outputWidth > spec.maxOutputDimension) {
    errors.push(
      `outputWidth (${outputWidth}) exceeds maxOutputDimension (${spec.maxOutputDimension})`
    );
  }
  if (outputHeight > spec.maxOutputDimension) {
    errors.push(
      `outputHeight (${outputHeight}) exceeds maxOutputDimension (${spec.maxOutputDimension})`
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, spec, outputWidth, outputHeight };
}

// ---------------------------------------------------------------------------
// 2. OCR bounding-box -> editable TextLayer converter
// ---------------------------------------------------------------------------

export const OcrBoundingBoxSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
});
export type OcrBoundingBox = z.infer<typeof OcrBoundingBoxSchema>;

export const OcrBlockSchema = z.object({
  id: z.string().min(1).optional(),
  text: z.string(),
  bbox: OcrBoundingBoxSchema,
  confidence: z.number().min(0).max(1).default(1),
  rotation: z.number().min(-180).max(180).optional(),
  suggestedFill: z.string().optional(),
  suggestedStroke: z.string().optional(),
});
export type OcrBlock = z.infer<typeof OcrBlockSchema>;

export interface OcrToLayersOptions {
  /** Required when converting pixel-space bounding boxes */
  imageWidth?: number;
  /** Required when converting pixel-space bounding boxes */
  imageHeight?: number;
  /** Coordinate interpretation (defaults to "normalized" when no image size is given) */
  coordinateSpace?: "normalized" | "pixel";
  /** Minimum OCR confidence required to keep a block (default 0.35) */
  minConfidence?: number;
  /** Maximum number of returned layers (default 20, matching MemeDocumentSchema) */
  maxLayers?: number;
  /** Multiplier from single-line box height to TextLayer fontSize (default 0.8) */
  fontScaleFactor?: number;
  fontFamily?: string;
  defaultFill?: string;
  defaultStroke?: string;
  defaultAlign?: TextLayer["align"];
  uppercaseMode?: "auto" | "preserve" | "always" | "never";
}

function detectAllUppercase(text: string): boolean {
  const letters = text.match(/\p{L}/gu);
  if (!letters || letters.length < 2) return false;
  return text === text.toUpperCase() && text !== text.toLowerCase();
}

/**
 * Converts OCR bounding-box blocks into validated, editable `TextLayer` objects
 * sorted in deterministic reading order (top-to-bottom, left-to-right).
 */
export function convertOcrBlocksToLayers(
  blocks: readonly OcrBlock[],
  options: OcrToLayersOptions = {}
): TextLayer[] {
  const minConfidence = clamp(options.minConfidence ?? 0.35, 0, 1);
  const maxLayers = Math.max(0, Math.min(20, Math.floor(options.maxLayers ?? 20)));
  const fontScaleFactor = clamp(options.fontScaleFactor ?? 0.8, 0.2, 2);
  const fontFamily = options.fontFamily ?? "Impact, 'Arial Black', sans-serif";
  const defaultFill = options.defaultFill ?? "#FFFFFF";
  const defaultStroke = options.defaultStroke ?? "#000000";
  const defaultAlign = options.defaultAlign ?? "center";
  const uppercaseMode = options.uppercaseMode ?? "auto";

  const hasPixelDims =
    typeof options.imageWidth === "number" &&
    options.imageWidth > 0 &&
    typeof options.imageHeight === "number" &&
    options.imageHeight > 0;

  const coordSpace = options.coordinateSpace ?? (hasPixelDims ? "pixel" : "normalized");
  if (coordSpace === "pixel" && !hasPixelDims) {
    throw new Error(
      "imageWidth and imageHeight (> 0) are required when coordinateSpace is 'pixel'"
    );
  }

  const normalized: Array<{
    block: OcrBlock;
    text: string;
    nx: number;
    ny: number;
    nw: number;
    nh: number;
  }> = [];

  for (const rawBlock of blocks) {
    const confidence = rawBlock.confidence ?? 1;
    if (!Number.isFinite(confidence) || confidence < minConfidence) continue;

    const text = cleanText(rawBlock.text).slice(0, 400);
    if (!text) continue;

    const { x, y, w, h } = rawBlock.bbox;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w <= 0 ||
      h <= 0
    ) {
      continue;
    }

    const scaleX = coordSpace === "pixel" ? options.imageWidth! : 1;
    const scaleY = coordSpace === "pixel" ? options.imageHeight! : 1;

    const nx = clamp(x / scaleX, 0, 1);
    const ny = clamp(y / scaleY, 0, 1);
    const nw = clamp(w / scaleX, 0.001, 1);
    const nh = clamp(h / scaleY, 0.001, 1);

    normalized.push({ block: rawBlock, text, nx, ny, nw, nh });
  }

  // Deterministic reading order: bucket by vertical row tolerance (0.04) then left-to-right.
  normalized.sort((a, b) => {
    const rowDiff = a.ny - b.ny;
    if (Math.abs(rowDiff) > 0.04) return rowDiff;
    return a.nx - b.nx;
  });

  const usedIds = new Set<string>();
  const layers: TextLayer[] = [];

  for (let i = 0; i < normalized.length && layers.length < maxLayers; i++) {
    const item = normalized[i];
    const lineCount = Math.max(1, item.block.text.split(/\r?\n/).filter((l) => l.trim()).length);
    const centerX = round6(clamp(item.nx + item.nw / 2, 0, 1));
    const centerY = round6(clamp(item.ny + item.nh / 2, 0, 1));
    const maxWidth = round6(clamp(item.nw, 0.1, 1));
    const fontSize = round6(clamp((item.nh / lineCount) * fontScaleFactor, 0.01, 0.25));
    const strokeWidth = round4(clamp(fontSize * 70, 2, 10));

    let uppercase: boolean;
    if (uppercaseMode === "always") uppercase = true;
    else if (uppercaseMode === "never" || uppercaseMode === "preserve") uppercase = false;
    else uppercase = detectAllUppercase(item.text);

    const candidateId = item.block.id ? cleanText(item.block.id).replace(/[^a-zA-Z0-9_-]/g, "-") : "";
    let id = candidateId || `ocr-layer-${i + 1}`;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${candidateId || `ocr-layer-${i + 1}`}-${suffix++}`;
    }
    usedIds.add(id);

    const parsed = TextLayerSchema.parse({
      id,
      text: item.text,
      x: centerX,
      y: centerY,
      maxWidth,
      fontSize,
      fontFamily,
      fill:
        item.block.suggestedFill && HEX_COLOR_3_OR_6_RE.test(item.block.suggestedFill)
          ? item.block.suggestedFill
          : defaultFill,
      stroke:
        item.block.suggestedStroke && HEX_COLOR_3_OR_6_RE.test(item.block.suggestedStroke)
          ? item.block.suggestedStroke
          : defaultStroke,
      strokeWidth,
      uppercase,
      align: defaultAlign,
      rotation: clamp(item.block.rotation ?? 0, -180, 180),
    });

    layers.push(parsed);
  }

  return layers;
}

// ---------------------------------------------------------------------------
// 3. Alt-text builder
// ---------------------------------------------------------------------------

export interface ImageUtilityAltTextInput {
  subject?: string;
  sceneSummary?: string;
  templateName?: string;
  visibleText?: readonly string[];
  style?: string;
  maxLength?: number;
}

export interface ImageUtilityAltTextResult {
  altText: string;
  characterCount: number;
  truncated: boolean;
  includesVisibleText: boolean;
}

/**
 * Builds concise, accessible alt text from visual summary metadata and
 * optional visible text layers.
 */
export function buildImageUtilityAltText(
  input: ImageUtilityAltTextInput
): ImageUtilityAltTextResult {
  const maxLength = Math.floor(clamp(input.maxLength ?? 1000, 20, 1000));
  const parts: string[] = [];

  const style = input.style ? cleanText(input.style) : "";
  const templateName = input.templateName ? cleanText(input.templateName) : "";
  const subject = input.subject ? cleanText(input.subject) : "";
  const sceneSummary = input.sceneSummary ? cleanText(input.sceneSummary).replace(/\.+$/, "") : "";

  if (templateName) {
    parts.push(style ? `${style} ${templateName} meme` : `${templateName} meme`);
  } else if (style) {
    parts.push(`${style} meme image`);
  } else {
    parts.push("Meme image");
  }

  if (sceneSummary) {
    parts[0] = `${parts[0]} showing ${sceneSummary}`;
  } else if (subject) {
    parts[0] = `${parts[0]} featuring ${subject}`;
  }

  const dedupedText: string[] = [];
  const seen = new Set<string>();
  for (const snippet of input.visibleText ?? []) {
    const cleaned = cleanText(snippet);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    dedupedText.push(cleaned);
  }

  let composed = `${parts[0].replace(/\.+$/, "")}.`;
  let includesVisibleText = false;
  if (dedupedText.length > 0) {
    const quoted = dedupedText.map((t) => `"${t}"`).join(" / ");
    composed = `${composed} Text reads: ${quoted}.`;
    includesVisibleText = true;
  }

  const { text, truncated } = truncateAtWord(composed, maxLength);
  return {
    altText: text,
    characterCount: text.length,
    truncated,
    includesVisibleText,
  };
}

// ---------------------------------------------------------------------------
// 4. Caption translation envelope with joke-preservation notes
// ---------------------------------------------------------------------------

export const JokeNoteTypeSchema = z.enum([
  "pun",
  "idiom",
  "cultural-reference",
  "wordplay",
  "sarcasm",
  "format-pun",
  "tone",
]);
export type JokeNoteType = z.infer<typeof JokeNoteTypeSchema>;

export const JokePreservationNoteSchema = z.object({
  type: JokeNoteTypeSchema,
  sourcePhrase: z.string().min(1).max(200),
  note: z.string().min(1).max(500),
  adaptationStrategy: z.string().max(300).optional(),
});
export type JokePreservationNote = z.infer<typeof JokePreservationNoteSchema>;

export const TranslationRegisterSchema = z.enum([
  "casual",
  "slang",
  "deadpan",
  "formal",
  "corporate",
]);
export type TranslationRegister = z.infer<typeof TranslationRegisterSchema>;

export const CaptionTranslationEnvelopeSchema = z.object({
  sourceLocale: z.string().min(2).max(20),
  targetLocale: z.string().min(2).max(20),
  register: TranslationRegisterSchema.default("casual"),
  sourceCaptions: z.array(z.string().min(1).max(400)).min(1).max(20),
  translatedCaptions: z.array(z.string().max(400)).max(20).default([]),
  literalBackTranslation: z.array(z.string().max(400)).max(20).optional(),
  jokePreservationNotes: z.array(JokePreservationNoteSchema).max(20).default([]),
  culturalAdaptations: z.array(z.string().min(1).max(300)).max(20).default([]),
  status: z.enum(["draft", "reviewed", "approved"]).default("draft"),
});
export type CaptionTranslationEnvelope = z.infer<typeof CaptionTranslationEnvelopeSchema>;

export interface BuildCaptionTranslationEnvelopeInput {
  sourceLocale: string;
  targetLocale: string;
  sourceCaptions: readonly string[];
  translatedCaptions?: readonly string[];
  literalBackTranslation?: readonly string[];
  register?: TranslationRegister;
  jokePreservationNotes?: readonly JokePreservationNote[];
  culturalAdaptations?: readonly string[];
  status?: "draft" | "reviewed" | "approved";
}

function detectAutomaticJokeNotes(sourceCaptions: readonly string[]): JokePreservationNote[] {
  const notes: JokePreservationNote[] = [];
  const joined = sourceCaptions.join(" \n ");

  if (/\bpov\s*:/i.test(joined)) {
    notes.push({
      type: "format-pun",
      sourcePhrase: "POV:",
      note: "Keep the meme POV framing idiomatic in the target locale rather than translating word-for-word.",
      adaptationStrategy: "Use the target language's standard short-form POV opener.",
    });
  }

  if (/\bnobody\s*:/i.test(joined)) {
    notes.push({
      type: "format-pun",
      sourcePhrase: "Nobody:",
      note: "Deadpan 'Nobody:' setup relies on meme-native silence; avoid adding extra verbs.",
    });
  }

  if (/\b(?:totally|definitely|literally)\b/i.test(joined)) {
    notes.push({
      type: "sarcasm",
      sourcePhrase: "intensifier adverb",
      note: "Check whether intensifiers preserve ironic understatement in the target language.",
    });
  }

  if (sourceCaptions.some((c) => detectAllUppercase(c))) {
    notes.push({
      type: "tone",
      sourcePhrase: "ALL-CAPS emphasis",
      note: "Uppercase conveys comedic yelling or panic; preserve emphasis using target-script conventions.",
    });
  }

  if (/\.\.\./.test(joined)) {
    notes.push({
      type: "tone",
      sourcePhrase: "...",
      note: "Preserve ellipsis timing pause before the punchline.",
    });
  }

  return notes;
}

/**
 * Builds a validated caption translation envelope with explicit or
 * auto-detected joke-preservation notes so comedic timing survives localization.
 */
export function buildCaptionTranslationEnvelope(
  input: BuildCaptionTranslationEnvelopeInput
): CaptionTranslationEnvelope {
  const sourceCaptions = input.sourceCaptions
    .map((c) => cleanText(c).slice(0, 400))
    .filter((c) => c.length > 0);

  const translatedCaptions = (input.translatedCaptions ?? []).map((c) =>
    cleanText(c).slice(0, 400)
  );

  const autoNotes =
    input.jokePreservationNotes && input.jokePreservationNotes.length > 0
      ? [...input.jokePreservationNotes]
      : detectAutomaticJokeNotes(sourceCaptions);

  const culturalAdaptations = (input.culturalAdaptations ?? [])
    .map((a) => cleanText(a).slice(0, 300))
    .filter((a) => a.length > 0);

  const literalBackTranslation = input.literalBackTranslation
    ? input.literalBackTranslation.map((c) => cleanText(c).slice(0, 400))
    : undefined;

  return CaptionTranslationEnvelopeSchema.parse({
    sourceLocale: cleanText(input.sourceLocale),
    targetLocale: cleanText(input.targetLocale),
    register: input.register ?? "casual",
    sourceCaptions,
    translatedCaptions,
    literalBackTranslation,
    jokePreservationNotes: autoNotes.slice(0, 20),
    culturalAdaptations,
    status: input.status ?? "draft",
  });
}

// ---------------------------------------------------------------------------
// 5. Voice dictation -> sanitized meme prompt
// ---------------------------------------------------------------------------

export interface VoiceDictationOptions {
  maxLength?: number;
  convertSpokenPunctuation?: boolean;
  stripWakePhrase?: boolean;
}

export interface SanitizedVoicePromptResult {
  prompt: string;
  removedFillers: string[];
  convertedPunctuationCount: number;
  wasTruncated: boolean;
  isEmpty: boolean;
}

const WAKE_PHRASE_RE =
  /^(?:(?:hey|okay|ok)\s+(?:meme\s*(?:maker|studio|bot)|assistant)\s*[,:.]?\s*|start\s+dictation\s*[,:.]?\s*)/i;

const SPOKEN_PUNCTUATION_RULES: ReadonlyArray<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\s*\b(?:new\s+line|next\s+line|line\s+break)\b\s*/gi, replacement: " | " },
  { pattern: /\s*\bquestion\s+mark\b/gi, replacement: "?" },
  { pattern: /\s*\bexclamation\s+(?:mark|point)\b/gi, replacement: "!" },
  { pattern: /\s*\bcomma\b/gi, replacement: "," },
  { pattern: /\s*\bperiod\b/gi, replacement: "." },
  { pattern: /\s*\bcolon\b/gi, replacement: ":" },
  { pattern: /\s*\bsemicolon\b/gi, replacement: ";" },
  { pattern: /\s*\bslash\b\s*/gi, replacement: " / " },
];

const FILLER_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "so basically", pattern: /\bso\s+basically\b[,]?/gi },
  { label: "you know", pattern: /\byou\s+know\b[,]?/gi },
  { label: "i mean", pattern: /\bi\s+mean\b[,]?/gi },
  { label: "um", pattern: /\b(?:umm+|um)\b[,]?/gi },
  { label: "uh", pattern: /\b(?:uhh+|uh)\b[,]?/gi },
  { label: "er", pattern: /\ber+\b[,]?/gi },
  { label: "ah", pattern: /\bahh+\b[,]?/gi },
];

/**
 * Sanitizes raw speech-to-text dictation into a clean, bounded meme prompt.
 */
export function sanitizeVoiceDictationToPrompt(
  transcript: string,
  options: VoiceDictationOptions = {}
): SanitizedVoicePromptResult {
  const maxLength = Math.floor(clamp(options.maxLength ?? 500, 10, 2000));
  const convertSpokenPunctuation = options.convertSpokenPunctuation ?? true;
  const stripWakePhrase = options.stripWakePhrase ?? true;

  let text = cleanText(transcript ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-");

  if (stripWakePhrase) {
    text = text.replace(WAKE_PHRASE_RE, "").trim();
  }

  let convertedPunctuationCount = 0;
  if (convertSpokenPunctuation) {
    for (const rule of SPOKEN_PUNCTUATION_RULES) {
      text = text.replace(rule.pattern, () => {
        convertedPunctuationCount += 1;
        return rule.replacement;
      });
    }
  }

  const removedFillers: string[] = [];
  for (const filler of FILLER_PATTERNS) {
    if (filler.pattern.test(text)) {
      removedFillers.push(filler.label);
      text = text.replace(filler.pattern, " ");
    }
  }

  // Collapse immediate single-word speech stutters ("the the" -> "the").
  text = text.replace(/\b([a-zA-Z]{1,12})\s+\1\b/gi, "$1");

  // Clean stray punctuation spacing.
  text = text
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/(?:\s*\|\s*){2,}/g, " | ")
    .replace(/^\s*[|,;:]+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

  const { text: prompt, truncated } = truncateAtWord(text, maxLength);
  return {
    prompt,
    removedFillers,
    convertedPunctuationCount,
    wasTruncated: truncated,
    isEmpty: prompt.length === 0,
  };
}

// ---------------------------------------------------------------------------
// 6. TTS narration script builder
// ---------------------------------------------------------------------------

export interface NarrationSegment {
  role: "intro" | "setup" | "layer" | "punchline" | "outro";
  text: string;
  pauseAfterMs: number;
  estimatedDurationMs: number;
}

export interface BuildTtsNarrationOptions {
  title?: string;
  templateName?: string;
  sceneDescription?: string;
  altText?: string;
  layers?: readonly Pick<TextLayer, "text" | "hidden">[];
  pauseMs?: number;
  wordsPerMinute?: number;
  includeIntro?: boolean;
}

export interface TtsNarrationScript {
  segments: NarrationSegment[];
  plainScript: string;
  cueScript: string;
  ssml: string;
  estimatedTotalDurationMs: number;
}

const TTS_ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bPOV\s*:/gi, "Point of view:"],
  [/\bTL;DR\b/gi, "too long, didn't read"],
  [/\bIRL\b/gi, "in real life"],
  [/\bAFK\b/gi, "away from keyboard"],
  [/\bCSS\b/g, "C S S"],
  [/\bAPI\b/g, "A P I"],
  [/\bTBD\b/g, "to be determined"],
  [/\bDM\b/g, "D M"],
];

function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function normalizeForTts(input: string): string {
  let text = cleanText(input);
  for (const [re, replacement] of TTS_ABBREVIATIONS) {
    text = text.replace(re, replacement);
  }
  // Convert shouting ALL-CAPS lines to readable sentence case so TTS won't spell words.
  if (detectAllUppercase(text)) {
    const lower = text.toLowerCase();
    text = lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  if (text && !/[.!?]$/.test(text)) {
    text = `${text}.`;
  }
  return text;
}

function estimateSpeechMs(text: string, wordsPerMinute: number): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  return Math.max(250, Math.round((words / wordsPerMinute) * 60_000));
}

/**
 * Builds a structured TTS narration script with pacing cues and SSML markup
 * from meme metadata and editable layers.
 */
export function buildTtsNarrationScript(
  options: BuildTtsNarrationOptions
): TtsNarrationScript {
  const pauseMs = Math.floor(clamp(options.pauseMs ?? 400, 0, 3000));
  const wordsPerMinute = clamp(options.wordsPerMinute ?? 150, 80, 260);
  const includeIntro = options.includeIntro ?? true;
  const segments: NarrationSegment[] = [];

  const pushSegment = (
    role: NarrationSegment["role"],
    rawText: string,
    pauseAfterMs = pauseMs
  ) => {
    const text = normalizeForTts(rawText);
    if (!text) return;
    segments.push({
      role,
      text,
      pauseAfterMs,
      estimatedDurationMs: estimateSpeechMs(text, wordsPerMinute),
    });
  };

  if (includeIntro) {
    if (options.title && options.templateName) {
      pushSegment("intro", `${options.title}, using the ${options.templateName} meme format`);
    } else if (options.templateName) {
      pushSegment("intro", `${options.templateName} meme`);
    } else if (options.title) {
      pushSegment("intro", options.title);
    }
  }

  if (options.sceneDescription) {
    pushSegment("setup", options.sceneDescription);
  }

  const visibleLayers = (options.layers ?? [])
    .filter((layer) => !layer.hidden)
    .map((layer) => cleanText(layer.text))
    .filter(Boolean);

  visibleLayers.forEach((layerText, idx) => {
    const isLast = idx === visibleLayers.length - 1;
    const role: NarrationSegment["role"] =
      visibleLayers.length >= 2 && isLast
        ? "punchline"
        : idx === 0
          ? "setup"
          : "layer";
    pushSegment(role, layerText, isLast ? Math.round(pauseMs * 0.5) : pauseMs);
  });

  if (segments.length === 0 && options.altText) {
    pushSegment("setup", options.altText, 0);
  }

  const plainScript = segments.map((s) => s.text).join(" ");
  const cueScript = segments
    .map((s, idx) =>
      idx < segments.length - 1 && s.pauseAfterMs > 0
        ? `${s.text} [pause ${s.pauseAfterMs}ms]`
        : s.text
    )
    .join(" ");

  const ssmlParts = segments.map((s, idx) => {
    const escaped = escapeXml(s.text);
    const brk =
      idx < segments.length - 1 && s.pauseAfterMs > 0
        ? `<break time="${s.pauseAfterMs}ms"/>`
        : "";
    return `${escaped}${brk}`;
  });
  const ssml = `<speak>${ssmlParts.join(" ")}</speak>`;

  const estimatedTotalDurationMs = segments.reduce(
    (sum, s, idx) => sum + s.estimatedDurationMs + (idx < segments.length - 1 ? s.pauseAfterMs : 0),
    0
  );

  return {
    segments,
    plainScript,
    cueScript,
    ssml,
    estimatedTotalDurationMs,
  };
}

// ---------------------------------------------------------------------------
// 7. Image describe / tag contract
// ---------------------------------------------------------------------------

export const ImageDescribeRequestSchema = z.object({
  imageUrl: z.string().min(1).refine(isSafeImageUrl, {
    message: "imageUrl must be an http(s) URL, relative path, or base64 image data URL",
  }),
  maxTags: z.number().int().min(1).max(20).default(10),
  includeTextDetection: z.boolean().default(true),
  locale: z.string().min(2).max(20).default("en"),
});
export type ImageDescribeRequest = z.infer<typeof ImageDescribeRequestSchema>;

export const ImageDescribeTagResultSchema = z.object({
  summary: z.string().min(1).max(600),
  tags: z.array(z.string().min(1).max(40)).max(20),
  mood: z.string().min(1).max(60).default("neutral"),
  subjects: z.array(z.string().min(1).max(80)).max(15).default([]),
  dominantColors: z
    .array(z.string().regex(HEX_COLOR_3_OR_6_RE))
    .max(8)
    .default([]),
  containsText: z.boolean().default(false),
  detectedTextSnippets: z.array(z.string().min(1).max(200)).max(20).default([]),
  safetyFlags: z.array(z.string().min(1).max(60)).max(10).default([]),
  confidence: z.number().min(0).max(1).default(0.8),
  modelProvenance: z.string().max(120).optional(),
});
export type ImageDescribeTagResult = z.infer<typeof ImageDescribeTagResultSchema>;

export type NormalizeImageDescribeOutput =
  | { ok: true; data: ImageDescribeTagResult }
  | { ok: false; errors: string[] };

function normalizeTag(tag: string): string {
  return cleanText(tag)
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/**
 * Validates and normalizes an image describe/tag payload (lowercased deduped
 * tags, cleaned snippets, clamped confidence).
 */
export function normalizeImageDescribeResult(
  input: unknown
): NormalizeImageDescribeOutput {
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Input must be an object"] };
  }

  const raw = input as Record<string, unknown>;
  const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
  const tagSet = new Set<string>();
  const tags: string[] = [];
  for (const t of rawTags) {
    if (typeof t !== "string") continue;
    const normalized = normalizeTag(t);
    if (!normalized || tagSet.has(normalized)) continue;
    tagSet.add(normalized);
    tags.push(normalized);
    if (tags.length >= 20) break;
  }

  const rawSubjects = Array.isArray(raw.subjects) ? raw.subjects : [];
  const subjects: string[] = [];
  const subjectSet = new Set<string>();
  for (const s of rawSubjects) {
    if (typeof s !== "string") continue;
    const cleaned = cleanText(s).slice(0, 80);
    if (!cleaned || subjectSet.has(cleaned.toLowerCase())) continue;
    subjectSet.add(cleaned.toLowerCase());
    subjects.push(cleaned);
    if (subjects.length >= 15) break;
  }

  const rawSnippets = Array.isArray(raw.detectedTextSnippets) ? raw.detectedTextSnippets : [];
  const detectedTextSnippets = rawSnippets
    .filter((s): s is string => typeof s === "string")
    .map((s) => cleanText(s).slice(0, 200))
    .filter(Boolean)
    .slice(0, 20);

  const candidate = {
    summary: typeof raw.summary === "string" ? cleanText(raw.summary).slice(0, 600) : "",
    tags,
    mood:
      typeof raw.mood === "string" && cleanText(raw.mood)
        ? cleanText(raw.mood).toLowerCase().slice(0, 60)
        : "neutral",
    subjects,
    dominantColors: Array.isArray(raw.dominantColors)
      ? raw.dominantColors
          .filter((c): c is string => typeof c === "string")
          .map((c) => c.trim().toLowerCase())
          .slice(0, 8)
      : [],
    containsText:
      typeof raw.containsText === "boolean"
        ? raw.containsText
        : detectedTextSnippets.length > 0,
    detectedTextSnippets,
    safetyFlags: Array.isArray(raw.safetyFlags)
      ? raw.safetyFlags
          .filter((f): f is string => typeof f === "string")
          .map((f) => normalizeTag(f))
          .filter(Boolean)
          .slice(0, 10)
      : [],
    confidence:
      typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
        ? clamp(raw.confidence, 0, 1)
        : 0.8,
    modelProvenance:
      typeof raw.modelProvenance === "string"
        ? cleanText(raw.modelProvenance).slice(0, 120)
        : undefined,
  };

  const parsed = ImageDescribeTagResultSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

// ---------------------------------------------------------------------------
// 8. Pure RGBA dominant color palette extractor & contrast chooser
// ---------------------------------------------------------------------------

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface ExtractedColorSwatch {
  hex: string;
  rgb: { r: number; g: number; b: number };
  count: number;
  ratio: number;
  luminance: number;
}

export interface ColorPaletteOptions {
  /** Maximum number of swatches returned (default 5, range 1..16) */
  maxColors?: number;
  /** Minimum alpha channel value (0..255) to include a pixel (default 128) */
  minAlpha?: number;
  /** Pixel stride (defaults to auto-sampling so large images stay fast) */
  sampleStep?: number;
  /** Minimum Euclidean RGB distance between distinct swatches (default 36) */
  mergeDistance?: number;
}

function byteToHex(value: number): string {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0");
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`;
}

function parseHexToRgb(hex: string): { r: number; g: number; b: number } {
  const trimmed = hex.trim();
  if (!HEX_COLOR_3_OR_6_RE.test(trimmed)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const raw = trimmed.slice(1);
  const full =
    raw.length === 3
      ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`
      : raw;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function channelToLinear(channel: number): number {
  const s = clamp(channel, 0, 255) / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Computes WCAG 2.1 relative luminance (0 = black, 1 = white).
 */
export function computeRelativeLuminance(color: string | RgbaColor): number {
  const rgb = typeof color === "string" ? parseHexToRgb(color) : color;
  return (
    0.2126 * channelToLinear(rgb.r) +
    0.7152 * channelToLinear(rgb.g) +
    0.0722 * channelToLinear(rgb.b)
  );
}

/**
 * Computes WCAG 2.1 contrast ratio (1..21) between two colors.
 */
export function computeWcagContrastRatio(
  colorA: string | RgbaColor,
  colorB: string | RgbaColor
): number {
  const lumA = computeRelativeLuminance(colorA);
  const lumB = computeRelativeLuminance(colorB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return round4((lighter + 0.05) / (darker + 0.05));
}

function colorDistanceRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number }
): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Pure RGBA dominant color palette extractor using deterministic quantized
 * histogram bucketing with perceptual RGB distance merging.
 */
export function extractColorPaletteFromRgba(
  rgba: Uint8ClampedArray | Uint8Array | readonly number[],
  width: number,
  height: number,
  options: ColorPaletteOptions = {}
): ExtractedColorSwatch[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("width and height must be positive numbers");
  }
  const pixelCount = Math.floor(width) * Math.floor(height);
  if (rgba.length < pixelCount * 4) {
    throw new Error(
      `RGBA buffer length (${rgba.length}) is smaller than required ${pixelCount * 4}`
    );
  }

  const maxColors = Math.floor(clamp(options.maxColors ?? 5, 1, 16));
  const minAlpha = clamp(options.minAlpha ?? 128, 0, 255);
  const mergeDistance = clamp(options.mergeDistance ?? 36, 0, 442);
  const autoStep = pixelCount > 20_000 ? Math.ceil(pixelCount / 20_000) : 1;
  const sampleStep = Math.max(1, Math.floor(options.sampleStep ?? autoStep));

  // 4-bit per channel quantization (4096 buckets max).
  const buckets = new Map<number, { count: number; sumR: number; sumG: number; sumB: number }>();
  let totalOpaque = 0;

  for (let i = 0; i < pixelCount; i += sampleStep) {
    const offset = i * 4;
    const a = rgba[offset + 3];
    if (a < minAlpha) continue;

    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);

    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
    } else {
      buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
    }
    totalOpaque += 1;
  }

  if (totalOpaque === 0) {
    return [];
  }

  const sorted = Array.from(buckets.entries())
    .map(([key, bucket]) => ({
      key,
      count: bucket.count,
      r: bucket.sumR / bucket.count,
      g: bucket.sumG / bucket.count,
      b: bucket.sumB / bucket.count,
    }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.key - b.key));

  const clusters: Array<{ count: number; sumR: number; sumG: number; sumB: number }> = [];

  for (const entry of sorted) {
    let merged = false;
    for (const cluster of clusters) {
      const centroid = {
        r: cluster.sumR / cluster.count,
        g: cluster.sumG / cluster.count,
        b: cluster.sumB / cluster.count,
      };
      if (colorDistanceRgb(entry, centroid) <= mergeDistance) {
        cluster.count += entry.count;
        cluster.sumR += entry.r * entry.count;
        cluster.sumG += entry.g * entry.count;
        cluster.sumB += entry.b * entry.count;
        merged = true;
        break;
      }
    }
    if (!merged) {
      clusters.push({
        count: entry.count,
        sumR: entry.r * entry.count,
        sumG: entry.g * entry.count,
        sumB: entry.b * entry.count,
      });
    }
  }

  clusters.sort((a, b) => b.count - a.count);

  return clusters.slice(0, maxColors).map((cluster) => {
    const rgb = {
      r: Math.round(cluster.sumR / cluster.count),
      g: Math.round(cluster.sumG / cluster.count),
      b: Math.round(cluster.sumB / cluster.count),
    };
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    return {
      hex,
      rgb,
      count: cluster.count,
      ratio: round4(cluster.count / totalOpaque),
      luminance: round4(computeRelativeLuminance(rgb)),
    };
  });
}

export interface CaptionColorOptions {
  /** Candidate caption fill hex colors (default white, near-black, pale yellow, slate) */
  candidates?: readonly string[];
}

export interface ContrastingCaptionColorResult {
  fill: string;
  stroke: string;
  recommendedStrokeWidth: number;
  contrastRatio: number;
  meetsWcagAA: boolean;
  meetsWcagAALarge: boolean;
  meetsWcagAAA: boolean;
}

const DEFAULT_CAPTION_CANDIDATES = ["#FFFFFF", "#111111", "#FEF08A", "#0F172A"] as const;

/**
 * Picks the highest-contrast caption fill and matching stroke color for a
 * single background color or extracted palette swatch array.
 */
export function pickContrastingCaptionColor(
  background: string | RgbaColor | readonly ExtractedColorSwatch[],
  options: CaptionColorOptions = {}
): ContrastingCaptionColorResult {
  const candidates =
    options.candidates && options.candidates.length > 0
      ? options.candidates
      : DEFAULT_CAPTION_CANDIDATES;

  const refColors: Array<string | RgbaColor> = Array.isArray(background)
    ? background.length > 0
      ? background.map((swatch) => swatch.rgb)
      : ["#000000"]
    : [background];

  let bestFill = candidates[0];
  let bestScore = -1;
  let bestMinContrast = -1;

  for (const candidate of candidates) {
    let minRatio = Infinity;
    let weightedSum = 0;
    let totalWeight = 0;

    for (let i = 0; i < refColors.length; i++) {
      const ratio = computeWcagContrastRatio(candidate, refColors[i]);
      const weight = Array.isArray(background) ? (background[i]?.ratio ?? 1) : 1;
      if (ratio < minRatio) minRatio = ratio;
      weightedSum += ratio * weight;
      totalWeight += weight;
    }

    const avgRatio = totalWeight > 0 ? weightedSum / totalWeight : minRatio;
    // Prefer worst-case safety with weighted average tie-break.
    const score = minRatio * 0.6 + avgRatio * 0.4;

    if (score > bestScore + 1e-6) {
      bestScore = score;
      bestMinContrast = minRatio;
      bestFill = candidate;
    }
  }

  const fillLum = computeRelativeLuminance(bestFill);
  const stroke = fillLum > 0.45 ? "#000000" : "#FFFFFF";
  const contrastRatio = round4(bestMinContrast);

  return {
    fill: bestFill,
    stroke,
    recommendedStrokeWidth: contrastRatio >= 7 ? 3 : 6,
    contrastRatio,
    meetsWcagAA: contrastRatio >= 4.5,
    meetsWcagAALarge: contrastRatio >= 3.0,
    meetsWcagAAA: contrastRatio >= 7.0,
  };
}

// ---------------------------------------------------------------------------
// 9. Smart crop / subject-aware focal reframing calculator
// ---------------------------------------------------------------------------

export interface FocalPoint {
  /** Normalized X (0..1) */
  x: number;
  /** Normalized Y (0..1) */
  y: number;
  weight?: number;
}

export interface SubjectBox {
  /** Normalized left X (0..1) */
  x: number;
  /** Normalized top Y (0..1) */
  y: number;
  /** Normalized width (0..1) */
  w: number;
  /** Normalized height (0..1) */
  h: number;
  weight?: number;
}

export interface SmartCropInput {
  srcWidth: number;
  srcHeight: number;
  targetAspect: CropAspect | number;
  focalPoint?: FocalPoint;
  subjectBoxes?: readonly SubjectBox[];
}

export interface SmartCropResult {
  cropRect: CropRect;
  pixelRect: { x: number; y: number; w: number; h: number };
  focalCenter: { x: number; y: number };
  preservedSubjectCoverage: number;
  clippedSubjects: number;
}

const CROP_ASPECT_MAP: Record<Exclude<CropAspect, "free">, number> = {
  "1:1": 1,
  "4:5": 4 / 5,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
};

function intersectionArea(a: CropRect, b: CropRect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

/**
 * Calculates a normalized subject-aware crop rectangle matching `targetAspect`,
 * shifted toward the weighted focal point / subject bounding boxes and clamped
 * cleanly inside `[0, 1] x [0, 1]`.
 */
export function computeSmartCropRect(input: SmartCropInput): SmartCropResult {
  const { srcWidth, srcHeight, targetAspect, focalPoint, subjectBoxes } = input;
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    throw new Error("srcWidth and srcHeight must be positive numbers");
  }

  let targetRatio: number;
  if (targetAspect === "free") {
    targetRatio = srcWidth / srcHeight;
  } else if (typeof targetAspect === "number") {
    if (!Number.isFinite(targetAspect) || targetAspect <= 0) {
      throw new Error("targetAspect must be a positive number or valid CropAspect");
    }
    targetRatio = targetAspect;
  } else {
    targetRatio = CROP_ASPECT_MAP[targetAspect];
  }

  const srcRatio = srcWidth / srcHeight;
  let cropW = 1;
  let cropH = 1;
  if (srcRatio > targetRatio) {
    cropW = targetRatio / srcRatio;
  } else if (srcRatio < targetRatio) {
    cropH = srcRatio / targetRatio;
  }

  // Compute weighted focal center from explicit focalPoint + subjectBoxes.
  let sumX = 0;
  let sumY = 0;
  let totalWeight = 0;

  if (focalPoint) {
    const w = Math.max(0.01, focalPoint.weight ?? 1);
    sumX += clamp(focalPoint.x, 0, 1) * w;
    sumY += clamp(focalPoint.y, 0, 1) * w;
    totalWeight += w;
  }

  const validBoxes: SubjectBox[] = [];
  for (const box of subjectBoxes ?? []) {
    if (
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y) ||
      !Number.isFinite(box.w) ||
      !Number.isFinite(box.h) ||
      box.w <= 0 ||
      box.h <= 0
    ) {
      continue;
    }
    const clampedBox: SubjectBox = {
      x: clamp(box.x, 0, 1),
      y: clamp(box.y, 0, 1),
      w: Math.min(box.w, 1 - clamp(box.x, 0, 1)),
      h: Math.min(box.h, 1 - clamp(box.y, 0, 1)),
      weight: box.weight,
    };
    if (clampedBox.w <= 0 || clampedBox.h <= 0) continue;
    validBoxes.push(clampedBox);
    const weight = Math.max(0.01, box.weight ?? 1) * (clampedBox.w * clampedBox.h);
    sumX += (clampedBox.x + clampedBox.w / 2) * weight;
    sumY += (clampedBox.y + clampedBox.h / 2) * weight;
    totalWeight += weight;
  }

  const focalCenter =
    totalWeight > 0
      ? { x: round6(clamp(sumX / totalWeight, 0, 1)), y: round6(clamp(sumY / totalWeight, 0, 1)) }
      : { x: 0.5, y: 0.5 };

  const x = round6(clamp(focalCenter.x - cropW / 2, 0, 1 - cropW));
  const y = round6(clamp(focalCenter.y - cropH / 2, 0, 1 - cropH));
  const cropRect: CropRect = {
    x,
    y,
    w: round6(cropW),
    h: round6(cropH),
  };

  let totalArea = 0;
  let preservedArea = 0;
  let clippedSubjects = 0;
  for (const box of validBoxes) {
    const area = box.w * box.h;
    const inter = intersectionArea(cropRect, box);
    totalArea += area;
    preservedArea += inter;
    if (inter < area - 1e-6) {
      clippedSubjects += 1;
    }
  }

  const preservedSubjectCoverage =
    totalArea > 0 ? round4(clamp(preservedArea / totalArea, 0, 1)) : 1;

  const pixelRect = {
    x: Math.round(cropRect.x * srcWidth),
    y: Math.round(cropRect.y * srcHeight),
    w: Math.round(cropRect.w * srcWidth),
    h: Math.round(cropRect.h * srcHeight),
  };

  return {
    cropRect,
    pixelRect,
    focalCenter,
    preservedSubjectCoverage,
    clippedSubjects,
  };
}

// ---------------------------------------------------------------------------
// 10. Perceptual difference-hash (dHash) near-duplicate detector
// ---------------------------------------------------------------------------

export interface HashEntry {
  id: string;
  hash: string;
}

export interface NearDuplicatePair {
  idA: string;
  idB: string;
  distance: number;
  similarity: number;
}

export interface FindNearDuplicatesOptions {
  /** Maximum Hamming distance to classify as near-duplicate (default 6 for 64-bit dHash) */
  maxDistance?: number;
}

const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4] as const;

function sampleBilinear(
  gray: Uint8Array | Uint8ClampedArray | readonly number[],
  srcW: number,
  srcH: number,
  u: number,
  v: number
): number {
  const gx = clamp(u * (srcW - 1), 0, Math.max(0, srcW - 1));
  const gy = clamp(v * (srcH - 1), 0, Math.max(0, srcH - 1));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(x0 + 1, srcW - 1);
  const y1 = Math.min(y0 + 1, srcH - 1);
  const dx = gx - x0;
  const dy = gy - y0;

  const p00 = gray[y0 * srcW + x0];
  const p10 = gray[y0 * srcW + x1];
  const p01 = gray[y1 * srcW + x0];
  const p11 = gray[y1 * srcW + x1];

  const top = p00 * (1 - dx) + p10 * dx;
  const bottom = p01 * (1 - dx) + p11 * dx;
  return top * (1 - dy) + bottom * dy;
}

/**
 * Computes a perceptual horizontal difference hash (dHash) from a single-channel
 * grayscale pixel buffer. Defaults to `hashSize = 8` (64-bit, 16-hex-char hash).
 */
export function computeDHashFromGray(
  gray: Uint8Array | Uint8ClampedArray | readonly number[],
  width: number,
  height: number,
  hashSize = 8
): string {
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || w <= 0 || h <= 0) {
    throw new Error("width and height must be positive numbers");
  }
  if (gray.length < w * h) {
    throw new Error(`Grayscale buffer length (${gray.length}) is smaller than required ${w * h}`);
  }
  const size = Math.floor(hashSize);
  if (size < 2 || size > 16 || size % 2 !== 0) {
    throw new Error("hashSize must be an even integer between 2 and 16");
  }

  const gridW = size + 1;
  const gridH = size;
  const samples = new Float64Array(gridW * gridH);

  for (let y = 0; y < gridH; y++) {
    const v = gridH === 1 ? 0 : (y + 0.5) / gridH;
    for (let x = 0; x < gridW; x++) {
      const u = (x + 0.5) / gridW;
      samples[y * gridW + x] = sampleBilinear(gray, w, h, u, v);
    }
  }

  let hex = "";
  let nibble = 0;
  let bitPos = 3;

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < size; x++) {
      const left = samples[y * gridW + x];
      const right = samples[y * gridW + x + 1];
      if (left > right) {
        nibble |= 1 << bitPos;
      }
      bitPos -= 1;
      if (bitPos < 0) {
        hex += nibble.toString(16);
        nibble = 0;
        bitPos = 3;
      }
    }
  }

  return hex;
}

/**
 * Computes bitwise Hamming distance between two equal-length hex hashes.
 */
export function computeHashHammingDistance(hashA: string, hashB: string): number {
  const a = hashA.trim().toLowerCase();
  const b = hashB.trim().toLowerCase();
  if (!a || !b || a.length !== b.length) {
    throw new Error("Hashes must be non-empty strings of equal length");
  }
  if (!HEX_HASH_RE.test(a) || !HEX_HASH_RE.test(b)) {
    throw new Error("Hashes must contain only hexadecimal characters");
  }

  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    distance += NIBBLE_POPCOUNT[xor];
  }
  return distance;
}

/**
 * Finds all near-duplicate hash pairs within `maxDistance` Hamming distance,
 * deterministically ordered by distance then `(idA, idB)`.
 */
export function findNearDuplicateHashes(
  entries: readonly HashEntry[],
  options: FindNearDuplicatesOptions = {}
): NearDuplicatePair[] {
  const maxDistance = Math.max(0, Math.floor(options.maxDistance ?? 6));
  const pairs: NearDuplicatePair[] = [];

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      const distance = computeHashHammingDistance(a.hash, b.hash);
      if (distance <= maxDistance) {
        const totalBits = a.hash.trim().length * 4;
        const [idA, idB] = a.id <= b.id ? [a.id, b.id] : [b.id, a.id];
        pairs.push({
          idA,
          idB,
          distance,
          similarity: round4(totalBits > 0 ? 1 - distance / totalBits : 1),
        });
      }
    }
  }

  pairs.sort((p1, p2) => {
    if (p1.distance !== p2.distance) return p1.distance - p2.distance;
    const cmpA = p1.idA.localeCompare(p2.idA);
    if (cmpA !== 0) return cmpA;
    return p1.idB.localeCompare(p2.idB);
  });

  return pairs;
}

// ---------------------------------------------------------------------------
// 11. Structured meme-explanation builder
// ---------------------------------------------------------------------------

export interface MemeExplanationInput {
  templateName?: string;
  templateOrigin?: string;
  format?: "classic" | "comparison" | "escalation" | "choice" | "statement" | string;
  layers?: readonly Pick<TextLayer, "text" | "hidden">[];
  visibleText?: readonly string[];
  sceneDescription?: string;
  audience?: string;
  culturalContext?: string;
  tone?: string;
}

export const MemeExplanationSchema = z.object({
  headline: z.string(),
  setup: z.string(),
  punchline: z.string(),
  formatMechanic: z.string(),
  whyItsFunny: z.string(),
  culturalNotes: z.array(z.string()),
  visibleText: z.array(z.string()),
  tone: z.string(),
  accessibilitySummary: z.string(),
  spoilerFreeSummary: z.string(),
});
export type MemeExplanation = z.infer<typeof MemeExplanationSchema>;

const FORMAT_MECHANICS: Record<string, string> = {
  classic:
    "Pairs a relatable setup at the top with a blunt or ironic twist at the bottom.",
  comparison:
    "Places two contrasting options side-by-side to highlight the absurd gap between expectation and reality.",
  escalation:
    "Steps through increasingly exaggerated panels so the joke peaks on the final beat.",
  choice:
    "Frames an exaggerated dilemma where both options feel relatable, painful, or mutually contradictory.",
  statement:
    "Delivers a deadpan hot take or announcement dressed up in mock-official authority.",
};

/**
 * Builds a structured, deterministic explanation of a meme's setup, punchline,
 * comedic mechanic, cultural context, and screen-reader summary.
 */
export function buildMemeExplanation(input: MemeExplanationInput): MemeExplanation {
  const fromLayers = (input.layers ?? [])
    .filter((l) => !l.hidden)
    .map((l) => cleanText(l.text))
    .filter(Boolean);
  const fromDirect = (input.visibleText ?? []).map((t) => cleanText(t)).filter(Boolean);
  const visibleText = fromLayers.length > 0 ? fromLayers : fromDirect;

  const templateName = input.templateName ? cleanText(input.templateName) : "Custom Meme";
  const formatKey = input.format ? cleanText(input.format).toLowerCase() : "";
  const formatMechanic =
    FORMAT_MECHANICS[formatKey] ??
    "Uses visual juxtaposition and short punchy captions to land a relatable joke.";

  const tone = input.tone ? cleanText(input.tone).toLowerCase() : "deadpan";
  const scene = input.sceneDescription ? cleanText(input.sceneDescription) : "";
  const audience = input.audience ? cleanText(input.audience) : "general internet readers";

  const setup = visibleText[0] || scene || `Uses the ${templateName} template.`;
  const punchline =
    visibleText.length >= 2
      ? visibleText[visibleText.length - 1]
      : scene
        ? `Visual payoff: ${scene}`
        : `Single-beat statement: ${setup}`;

  const headline =
    visibleText.length >= 2
      ? `${templateName} joke contrasting "${setup}" with "${punchline}".`
      : `${templateName} ${tone} joke about "${setup}".`;

  const whyItsFunny =
    visibleText.length >= 2
      ? `The joke sets up "${setup}" and pivots to "${punchline}", leaning on ${formatMechanic.toLowerCase()} This lands especially well with ${audience}.`
      : `The humor comes from presenting "${setup}" in a ${tone} ${templateName} framing aimed at ${audience}.`;

  const culturalNotes: string[] = [];
  if (input.templateOrigin) {
    culturalNotes.push(`Template origin: ${cleanText(input.templateOrigin)}`);
  }
  if (input.culturalContext) {
    culturalNotes.push(cleanText(input.culturalContext));
  }
  if (input.audience) {
    culturalNotes.push(`Primary audience: ${audience}.`);
  }

  const accessibilitySummary = buildImageUtilityAltText({
    templateName,
    sceneSummary: scene || undefined,
    visibleText,
    style: tone,
  }).altText;

  const spoilerFreeSummary =
    visibleText.length >= 2
      ? `A ${tone} ${templateName} meme starting with "${setup}" (punchline hidden).`
      : `A ${tone} ${templateName} meme built for ${audience}.`;

  return MemeExplanationSchema.parse({
    headline,
    setup,
    punchline,
    formatMechanic,
    whyItsFunny,
    culturalNotes,
    visibleText,
    tone,
    accessibilitySummary,
    spoilerFreeSummary,
  });
}
