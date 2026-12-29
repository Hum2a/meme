/**
 * Spec-driven rendering, portability, batch (up to 50), animated validation,
 * image slot resolution, signed hotlink URLs, unfurl payloads, and social meta.
 *
 * Edge-safe: zero Node-only dependencies (pure JS SHA-256 / HMAC-SHA256).
 * Covers PRJ-4808, 4812, 4813, 4821, 4833, 4834, 4835, 4836, 4837, 4838,
 * 4840, 4841, 4845, 4846, 4847.
 */

import { z } from "zod";
import {
  FONT_OPTIONS,
  MemeDocumentSchema,
  SCHEMA_VERSION,
  TextAlignSchema,
  TextEffectPresetSchema,
  type MemeDocument,
  type TextLayer,
} from "./schemas";
import { escapeHtmlText } from "./text-security";

export const SPEC_SCHEMA_ID =
  "https://meme.humza.website/schemas/meme-document.v1.json" as const;
export const DEFAULT_PUBLIC_ORIGIN = "https://meme.humza.website" as const;
export const MAX_BATCH_RENDER_ITEMS = 50 as const;
export const SUPPORTED_ANIMATED_FORMATS = ["gif", "mp4", "webm"] as const;
export const DEFAULT_HOTLINK_TTL_SECONDS = 3600 as const;
export const MAX_HOTLINK_TTL_SECONDS = 86_400 as const;
export const DEFAULT_AI_SLOT_CAP_USD = 0 as const;

// ---------------------------------------------------------------------------
// 1. Edge-safe pure-JS SHA-256 & HMAC-SHA256 (FIPS 180-4 / RFC 2104)
// ---------------------------------------------------------------------------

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

const textEncoder = new TextEncoder();

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Bytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;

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
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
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

    for (let i = 0; i < 64; i += 1) {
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

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Pure-JS synchronous SHA-256 hex digest (edge-safe).
 */
export function sha256Hex(message: string): string {
  return bytesToHex(sha256Bytes(textEncoder.encode(message)));
}

/**
 * Pure-JS synchronous HMAC-SHA256 hex digest (RFC 2104, edge-safe).
 */
export function hmacSha256Hex(secret: string, message: string): string {
  const blockSize = 64;
  let keyBytes: Uint8Array = textEncoder.encode(secret);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(keyBytes);

  const ipad = new Uint8Array(blockSize);
  const opad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    ipad[i] = paddedKey[i] ^ 0x36;
    opad[i] = paddedKey[i] ^ 0x5c;
  }

  const msgBytes = textEncoder.encode(message);
  const inner = new Uint8Array(blockSize + msgBytes.length);
  inner.set(ipad);
  inner.set(msgBytes, blockSize);
  const innerHash = sha256Bytes(inner);

  const outer = new Uint8Array(blockSize + innerHash.length);
  outer.set(opad);
  outer.set(innerHash, blockSize);
  return bytesToHex(sha256Bytes(outer));
}

/**
 * Constant-time hex string equality check.
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// 2. JSON Schema Export for MemeDocument v1 (PRJ-4808 / PRJ-4812)
// ---------------------------------------------------------------------------

export interface ExportJsonSchemaOptions {
  schemaId?: string;
  title?: string;
}

export function exportMemeDocumentJsonSchema(
  options: ExportJsonSchemaOptions = {},
): Record<string, unknown> {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: options.schemaId ?? SPEC_SCHEMA_ID,
    title: options.title ?? "MemeDocument v1",
    description:
      "Canonical portable specification for a meme.humza.website document (schemaVersion 1).",
    type: "object",
    additionalProperties: false,
    required: ["schemaVersion", "templateId", "width", "height", "layers"],
    properties: {
      schemaVersion: { const: SCHEMA_VERSION },
      id: { type: "string" },
      templateId: { type: "string", minLength: 1 },
      width: { type: "integer", minimum: 200, maximum: 4096 },
      height: { type: "integer", minimum: 200, maximum: 4096 },
      layers: {
        type: "array",
        maxItems: 20,
        items: { $ref: "#/$defs/TextLayer" },
      },
      customBackgroundDataUrl: { type: "string", maxLength: 12_000_000 },
      backgroundImageUrl: { type: "string", maxLength: 12_000_000 },
      subjectImageUrl: { type: "string", maxLength: 12_000_000 },
      insetImageUrl: { type: "string", maxLength: 12_000_000 },
      imageLayers: {
        type: "array",
        maxItems: 6,
        items: { $ref: "#/$defs/ImageLayer" },
      },
      imageCrop: { $ref: "#/$defs/CropRect" },
      imageMask: { $ref: "#/$defs/ImageMask" },
      imageAdjustments: { $ref: "#/$defs/ImageAdjustments" },
      altText: { type: "string", maxLength: 1000 },
      captionMode: {
        type: "string",
        enum: ["short", "long-lore-drop"],
        default: "short",
      },
      captionText: { type: "string", maxLength: 2200 },
      createdBy: {
        type: "string",
        enum: ["human", "agent"],
        default: "human",
      },
    },
    $defs: {
      TextLayer: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text", "x", "y"],
        properties: {
          id: { type: "string", minLength: 1 },
          text: { type: "string", maxLength: 400 },
          x: { type: "number", minimum: 0, maximum: 1 },
          y: { type: "number", minimum: 0, maximum: 1 },
          maxWidth: { type: "number", minimum: 0.1, maximum: 1, default: 0.9 },
          fontSize: {
            type: "number",
            minimum: 0.01,
            maximum: 0.25,
            default: 0.075,
          },
          fontFamily: {
            type: "string",
            default: "Impact, 'Arial Black', sans-serif",
          },
          fill: { type: "string", default: "#FFFFFF" },
          stroke: { type: "string", default: "#000000" },
          strokeWidth: { type: "number", minimum: 0, maximum: 16, default: 6 },
          uppercase: { type: "boolean", default: true },
          align: {
            type: "string",
            enum: ["left", "center", "right"],
            default: "center",
          },
          opacity: { type: "number", minimum: 0, maximum: 1, default: 1 },
          hidden: { type: "boolean", default: false },
          locked: { type: "boolean", default: false },
          rotation: { type: "number", minimum: -180, maximum: 180, default: 0 },
          shadowBlur: { type: "number", minimum: 0, maximum: 40, default: 0 },
          shadowColor: { type: "string", default: "rgba(0,0,0,0.7)" },
          effectPreset: {
            type: "string",
            enum: ["none", "outline", "neon", "retro", "3d", "sticker"],
            default: "none",
          },
          arcBend: { type: "number", minimum: -100, maximum: 100, default: 0 },
          arcFlip: { type: "boolean", default: false },
          gradientEnabled: { type: "boolean", default: false },
          gradientAngle: {
            type: "number",
            minimum: 0,
            maximum: 360,
            default: 90,
          },
          gradientStops: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            items: { type: "string", pattern: "^#[0-9a-fA-F]{3,8}$" },
            default: ["#6366f1", "#ec4899"],
          },
        },
      },
      ImageLayer: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", minLength: 1, maxLength: 12_000_000 },
          role: {
            type: "string",
            enum: ["background", "subject", "inset", "overlay"],
            default: "overlay",
          },
          x: { type: "number", minimum: 0, maximum: 1 },
          y: { type: "number", minimum: 0, maximum: 1 },
          width: { type: "number", minimum: 0.05, maximum: 1 },
          height: { type: "number", minimum: 0.05, maximum: 1 },
          shape: { type: "string", enum: ["rect", "circle", "rounded"] },
          fit: {
            type: "string",
            enum: ["cover", "contain"],
            default: "cover",
          },
          opacity: { type: "number", minimum: 0, maximum: 1, default: 1 },
        },
      },
      CropRect: {
        type: "object",
        properties: {
          x: { type: "number", minimum: 0, maximum: 1 },
          y: { type: "number", minimum: 0, maximum: 1 },
          width: { type: "number", minimum: 0.01, maximum: 1 },
          height: { type: "number", minimum: 0.01, maximum: 1 },
        },
      },
      ImageMask: {
        type: "object",
        properties: {
          shape: { type: "string" },
        },
      },
      ImageAdjustments: {
        type: "object",
        properties: {
          brightness: { type: "number" },
          contrast: { type: "number" },
          saturation: { type: "number" },
          blur: { type: "number" },
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Spec Portability Round-Trip Validator (PRJ-4813)
// ---------------------------------------------------------------------------

export interface SpecPortabilityIssue {
  path: string;
  message: string;
}

export interface SpecPortabilityResult {
  ok: boolean;
  normalized?: MemeDocument;
  serialized?: string;
  issues: SpecPortabilityIssue[];
  preservedFields: string[];
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stableSortValue(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = stableSortValue(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministic canonical JSON serialization with sorted keys.
 */
export function canonicalizeMemeDocument(doc: MemeDocument): string {
  return JSON.stringify(stableSortValue(MemeDocumentSchema.parse(doc)));
}

function collectDiffs(
  a: unknown,
  b: unknown,
  path: string,
  issues: SpecPortabilityIssue[],
): void {
  if (Object.is(a, b)) return;
  if (typeof a !== typeof b || a === null || b === null) {
    issues.push({
      path,
      message: `Value changed during round-trip (${JSON.stringify(a)} -> ${JSON.stringify(b)})`,
    });
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      issues.push({
        path,
        message: `Array length changed during round-trip (${a.length} -> ${b.length})`,
      });
      return;
    }
    for (let i = 0; i < a.length; i += 1) {
      collectDiffs(a[i], b[i], `${path}[${i}]`, issues);
    }
    return;
  }
  if (typeof a === "object" && typeof b === "object") {
    const ra = a as Record<string, unknown>;
    const rb = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
    for (const key of keys) {
      const nextPath = path ? `${path}.${key}` : key;
      if (ra[key] === undefined && rb[key] === undefined) continue;
      collectDiffs(ra[key], rb[key], nextPath, issues);
    }
    return;
  }
  issues.push({
    path,
    message: `Value mismatch (${String(a)} -> ${String(b)})`,
  });
}

/**
 * Validates that a MemeDocument v1 survives schema validation, canonical JSON
 * serialization, JSON parsing, and re-validation with zero field drift.
 */
export function validateSpecPortabilityRoundTrip(
  input: unknown,
): SpecPortabilityResult {
  const first = MemeDocumentSchema.safeParse(input);
  if (!first.success) {
    return {
      ok: false,
      issues: first.error.issues.map((issue) => ({
        path: issue.path.join(".") || "$",
        message: issue.message,
      })),
      preservedFields: [],
    };
  }

  let serialized: string;
  let reparsedJson: unknown;
  try {
    serialized = canonicalizeMemeDocument(first.data);
    reparsedJson = JSON.parse(serialized);
  } catch (err) {
    return {
      ok: false,
      issues: [
        {
          path: "$",
          message:
            err instanceof Error
              ? `JSON round-trip failed: ${err.message}`
              : "JSON round-trip failed",
        },
      ],
      preservedFields: [],
    };
  }

  const second = MemeDocumentSchema.safeParse(reparsedJson);
  if (!second.success) {
    return {
      ok: false,
      issues: second.error.issues.map((issue) => ({
        path: issue.path.join(".") || "$",
        message: `Re-validation failed: ${issue.message}`,
      })),
      preservedFields: [],
    };
  }

  const issues: SpecPortabilityIssue[] = [];
  collectDiffs(first.data, second.data, "", issues);

  const preservedFields = Object.keys(second.data)
    .filter((key) => (second.data as Record<string, unknown>)[key] !== undefined)
    .sort();

  return {
    ok: issues.length === 0,
    normalized: second.data,
    serialized,
    issues,
    preservedFields,
  };
}

// ---------------------------------------------------------------------------
// 4. Full Text Styling Spec (PRJ-4838)
// ---------------------------------------------------------------------------

export const FullTextStyleSchema = z.object({
  fontFamily: z.string().min(1).default(FONT_OPTIONS[0].value),
  fontWeight: z.number().int().min(100).max(900).default(900),
  fontStyle: z.enum(["normal", "italic"]).default("normal"),
  fontSize: z.number().min(0.01).max(0.25).default(0.075),
  lineHeight: z.number().min(0.8).max(3).default(1.15),
  letterSpacing: z.number().min(-5).max(20).default(0),
  wordSpacing: z.number().min(-10).max(40).default(0),
  uppercase: z.boolean().default(true),
  align: TextAlignSchema.default("center"),
  verticalAlign: z.enum(["top", "middle", "bottom"]).default("middle"),
  fill: z.string().min(1).default("#FFFFFF"),
  stroke: z.string().min(1).default("#000000"),
  strokeWidth: z.number().min(0).max(16).default(6),
  strokeJoin: z.enum(["round", "miter", "bevel"]).default("round"),
  paintOrder: z.enum(["stroke-first", "fill-first"]).default("stroke-first"),
  opacity: z.number().min(0).max(1).default(1),
  shadowOffsetX: z.number().min(-40).max(40).default(0),
  shadowOffsetY: z.number().min(-40).max(40).default(0),
  shadowBlur: z.number().min(0).max(40).default(0),
  shadowColor: z.string().min(1).default("rgba(0,0,0,0.7)"),
  backgroundColor: z.string().optional(),
  backgroundPaddingX: z.number().min(0).max(80).default(0),
  backgroundPaddingY: z.number().min(0).max(80).default(0),
  backgroundBorderRadius: z.number().min(0).max(60).default(0),
  effectPreset: TextEffectPresetSchema.default("none"),
  arcBend: z.number().min(-100).max(100).default(0),
  arcFlip: z.boolean().default(false),
  gradientEnabled: z.boolean().default(false),
  gradientAngle: z.number().min(0).max(360).default(90),
  gradientStops: z
    .array(z.string().regex(/^#[0-9a-fA-F]{3,8}$/))
    .min(2)
    .max(4)
    .default(["#6366f1", "#ec4899"]),
});

export type FullTextStyle = z.infer<typeof FullTextStyleSchema>;
export type FullTextStyleInput = Partial<TextLayer> & Partial<FullTextStyle>;

/**
 * Resolves a partial layer/style override into a validated FullTextStyle.
 */
export function resolveFullTextStyle(input: FullTextStyleInput): FullTextStyle {
  return FullTextStyleSchema.parse({
    fontFamily: input.fontFamily,
    fontWeight: input.fontWeight,
    fontStyle: input.fontStyle,
    fontSize: input.fontSize,
    lineHeight: input.lineHeight,
    letterSpacing: input.letterSpacing,
    wordSpacing: input.wordSpacing,
    uppercase: input.uppercase,
    align: input.align,
    verticalAlign: input.verticalAlign,
    fill: input.fill,
    stroke: input.stroke,
    strokeWidth: input.strokeWidth,
    strokeJoin: input.strokeJoin,
    paintOrder: input.paintOrder,
    opacity: input.opacity,
    shadowOffsetX: input.shadowOffsetX,
    shadowOffsetY: input.shadowOffsetY,
    shadowBlur: input.shadowBlur,
    shadowColor: input.shadowColor,
    backgroundColor: input.backgroundColor,
    backgroundPaddingX: input.backgroundPaddingX,
    backgroundPaddingY: input.backgroundPaddingY,
    backgroundBorderRadius: input.backgroundBorderRadius,
    effectPreset: input.effectPreset,
    arcBend: input.arcBend,
    arcFlip: input.arcFlip,
    gradientEnabled: input.gradientEnabled,
    gradientAngle: input.gradientAngle,
    gradientStops: input.gradientStops,
  });
}

// ---------------------------------------------------------------------------
// 5. Render-Parity Font & Wrap Spec (PRJ-4821 / PRJ-4833)
// ---------------------------------------------------------------------------

export interface FontParityEntry {
  readonly id: string;
  readonly cssStack: string;
  readonly canonicalFamily: string;
  readonly avgCharWidthRatio: number;
  readonly uppercaseWidthBoost: number;
  readonly lineHeightFactor: number;
  readonly fallbackMetrics: {
    readonly ascentRatio: number;
    readonly descentRatio: number;
  };
}

export const RENDER_PARITY_FONTS: readonly FontParityEntry[] = [
  {
    id: "impact",
    cssStack: FONT_OPTIONS[0].value,
    canonicalFamily: "Archivo Black",
    avgCharWidthRatio: 0.56,
    uppercaseWidthBoost: 1.08,
    lineHeightFactor: 1.08,
    fallbackMetrics: { ascentRatio: 0.88, descentRatio: 0.2 },
  },
  {
    id: "inter",
    cssStack: FONT_OPTIONS[1].value,
    canonicalFamily: "Inter",
    avgCharWidthRatio: 0.52,
    uppercaseWidthBoost: 1.12,
    lineHeightFactor: 1.2,
    fallbackMetrics: { ascentRatio: 0.85, descentRatio: 0.22 },
  },
  {
    id: "serif",
    cssStack: FONT_OPTIONS[2].value,
    canonicalFamily: "Georgia",
    avgCharWidthRatio: 0.5,
    uppercaseWidthBoost: 1.15,
    lineHeightFactor: 1.22,
    fallbackMetrics: { ascentRatio: 0.84, descentRatio: 0.24 },
  },
  {
    id: "mono",
    cssStack: FONT_OPTIONS[3].value,
    canonicalFamily: "ui-monospace",
    avgCharWidthRatio: 0.6,
    uppercaseWidthBoost: 1.0,
    lineHeightFactor: 1.25,
    fallbackMetrics: { ascentRatio: 0.82, descentRatio: 0.22 },
  },
] as const;

export function resolveParityFont(fontFamily?: string): FontParityEntry {
  if (!fontFamily || fontFamily.trim().length === 0) {
    return RENDER_PARITY_FONTS[0];
  }
  const normalized = fontFamily.toLowerCase();
  if (normalized.includes("mono") || normalized.includes("menlo")) {
    return RENDER_PARITY_FONTS[3];
  }
  if (
    normalized.includes("georgia") ||
    normalized.includes("times") ||
    normalized.includes("serif")
  ) {
    if (!normalized.includes("sans-serif")) {
      return RENDER_PARITY_FONTS[2];
    }
  }
  if (normalized.includes("inter") || normalized.includes("system-ui")) {
    return RENDER_PARITY_FONTS[1];
  }
  return RENDER_PARITY_FONTS[0];
}

export interface ComputeRenderParityWrapInput {
  text: string;
  canvasWidth: number;
  canvasHeight: number;
  maxWidth?: number;
  fontSize?: number;
  fontFamily?: string;
  uppercase?: boolean;
  lineHeight?: number;
  letterSpacing?: number;
  maxLines?: number;
}

export interface WrappedTextSpec {
  lines: string[];
  fontSizePx: number;
  lineHeightPx: number;
  maxWidthPx: number;
  totalHeightPx: number;
  fontId: string;
  cssStack: string;
  truncated: boolean;
}

function estimateTextWidthPx(
  text: string,
  fontSizePx: number,
  font: FontParityEntry,
  uppercase: boolean,
  letterSpacing: number,
): number {
  if (text.length === 0) return 0;
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === " ") {
      width += fontSizePx * 0.28;
    } else if (/[ilI1.,:;|!']/.test(ch)) {
      width += fontSizePx * font.avgCharWidthRatio * 0.55;
    } else if (/[mwMW@]/.test(ch)) {
      width += fontSizePx * font.avgCharWidthRatio * 1.35;
    } else {
      const boost = uppercase ? font.uppercaseWidthBoost : 1;
      width += fontSizePx * font.avgCharWidthRatio * boost;
    }
  }
  if (text.length > 1) {
    width += (text.length - 1) * letterSpacing;
  }
  return width;
}

/**
 * Deterministic cross-runtime word-wrapping used to keep browser Canvas and
 * headless edge rendering aligned.
 */
export function computeRenderParityWrap(
  input: ComputeRenderParityWrapInput,
): WrappedTextSpec {
  const font = resolveParityFont(input.fontFamily);
  const uppercase = input.uppercase ?? true;
  const maxWidthFraction = Math.min(1, Math.max(0.1, input.maxWidth ?? 0.9));
  const fontSizeFraction = Math.min(0.25, Math.max(0.01, input.fontSize ?? 0.075));
  const maxWidthPx = Math.max(1, Math.round(input.canvasWidth * maxWidthFraction));
  const fontSizePx = Math.max(8, Math.round(input.canvasHeight * fontSizeFraction));
  const lineHeightFactor = input.lineHeight ?? font.lineHeightFactor;
  const lineHeightPx = Math.max(fontSizePx, Math.round(fontSizePx * lineHeightFactor));
  const letterSpacing = input.letterSpacing ?? 0;

  const transformed = uppercase ? input.text.toUpperCase() : input.text;
  const paragraphs = transformed.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }

    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (
        estimateTextWidthPx(candidate, fontSizePx, font, uppercase, letterSpacing) <=
        maxWidthPx
      ) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = "";
      }

      if (
        estimateTextWidthPx(word, fontSizePx, font, uppercase, letterSpacing) <=
        maxWidthPx
      ) {
        current = word;
      } else {
        // Hard-break an oversized single token so lines stay inside maxWidthPx.
        let chunk = "";
        for (const ch of word) {
          const next = chunk + ch;
          if (
            chunk.length > 0 &&
            estimateTextWidthPx(next, fontSizePx, font, uppercase, letterSpacing) >
              maxWidthPx
          ) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = next;
          }
        }
        current = chunk;
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  let truncated = false;
  let finalLines = lines.length > 0 ? lines : [""];
  if (
    typeof input.maxLines === "number" &&
    input.maxLines > 0 &&
    finalLines.length > input.maxLines
  ) {
    finalLines = finalLines.slice(0, input.maxLines);
    const lastIdx = finalLines.length - 1;
    finalLines[lastIdx] = `${finalLines[lastIdx].replace(/\s+$/, "")}…`;
    truncated = true;
  }

  return {
    lines: finalLines,
    fontSizePx,
    lineHeightPx,
    maxWidthPx,
    totalHeightPx: finalLines.length * lineHeightPx,
    fontId: font.id,
    cssStack: font.cssStack,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// 6. Headless Render Descriptor (PRJ-4821)
// ---------------------------------------------------------------------------

export type RenderOutputFormat = "png" | "jpeg" | "webp" | "svg";

export interface HeadlessRenderLayerDescriptor {
  id: string;
  text: string;
  xPx: number;
  yPx: number;
  maxWidthPx: number;
  rotationDeg: number;
  hidden: boolean;
  locked: boolean;
  style: FullTextStyle;
  wrap: WrappedTextSpec;
}

export interface HeadlessRenderDescriptor {
  schemaVersion: typeof SCHEMA_VERSION;
  engine: "headless-edge-v1";
  templateId: string;
  width: number;
  height: number;
  format: RenderOutputFormat;
  scale: 1 | 2 | 3;
  scaledWidth: number;
  scaledHeight: number;
  quality: number;
  background: {
    kind: "template" | "custom-data-url" | "url";
    ref: string;
  };
  layers: HeadlessRenderLayerDescriptor[];
  cacheKey: string;
  estimatedCostUsd: 0;
}

export interface HeadlessRenderOptions {
  format?: RenderOutputFormat;
  scale?: 1 | 2 | 3;
  quality?: number;
}

/**
 * Builds a deterministic headless render descriptor with pixel coordinates,
 * resolved full text styles, parity-wrapped lines, and a SHA-256 cache key.
 */
export function buildHeadlessRenderDescriptor(
  doc: MemeDocument,
  options: HeadlessRenderOptions = {},
): HeadlessRenderDescriptor {
  const parsed = MemeDocumentSchema.parse(doc);
  const format: RenderOutputFormat = options.format ?? "png";
  const scale: 1 | 2 | 3 = options.scale ?? 1;
  const quality = Math.min(1, Math.max(0.1, options.quality ?? 0.92));

  const background: HeadlessRenderDescriptor["background"] =
    parsed.customBackgroundDataUrl
      ? { kind: "custom-data-url", ref: sha256Hex(parsed.customBackgroundDataUrl) }
      : parsed.backgroundImageUrl
        ? { kind: "url", ref: parsed.backgroundImageUrl }
        : { kind: "template", ref: parsed.templateId };

  const layers: HeadlessRenderLayerDescriptor[] = parsed.layers.map((layer) => {
    const style = resolveFullTextStyle(layer);
    const wrap = computeRenderParityWrap({
      text: layer.text,
      canvasWidth: parsed.width,
      canvasHeight: parsed.height,
      maxWidth: layer.maxWidth,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      uppercase: style.uppercase,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
    });
    return {
      id: layer.id,
      text: layer.text,
      xPx: Math.round(layer.x * parsed.width),
      yPx: Math.round(layer.y * parsed.height),
      maxWidthPx: wrap.maxWidthPx,
      rotationDeg: style.arcBend !== 0 ? layer.rotation ?? 0 : layer.rotation ?? 0,
      hidden: Boolean(layer.hidden),
      locked: Boolean(layer.locked),
      style,
      wrap,
    };
  });

  const cacheKey = sha256Hex(
    JSON.stringify({
      doc: stableSortValue(parsed),
      format,
      scale,
      quality,
      engine: "headless-edge-v1",
    }),
  );

  return {
    schemaVersion: SCHEMA_VERSION,
    engine: "headless-edge-v1",
    templateId: parsed.templateId,
    width: parsed.width,
    height: parsed.height,
    format,
    scale,
    scaledWidth: parsed.width * scale,
    scaledHeight: parsed.height * scale,
    quality,
    background,
    layers,
    cacheKey,
    estimatedCostUsd: 0,
  };
}

// ---------------------------------------------------------------------------
// 7. Animated GIF / MP4 / WebM Render Request Validator (PRJ-4834)
// ---------------------------------------------------------------------------

export const AnimatedFormatSchema = z.enum(SUPPORTED_ANIMATED_FORMATS);
export type AnimatedFormat = z.infer<typeof AnimatedFormatSchema>;

export const AnimatedLayerTrackSchema = z.object({
  layerId: z.string().min(1),
  preset: z.enum(["none", "fade-in", "pop", "slide-up", "bounce"]).optional(),
  textEffect: z.enum(["none", "wiggle", "rainbow", "blink"]).optional(),
  startMs: z.number().int().nonnegative().optional(),
  endMs: z.number().int().positive().optional(),
});

export const AnimatedRenderRequestSchema = z.object({
  document: MemeDocumentSchema,
  format: AnimatedFormatSchema,
  fps: z.number().int().min(1).max(60).default(24),
  durationMs: z.number().int().min(200).max(30_000).default(3000),
  loop: z.boolean().default(true),
  loopCount: z.number().int().min(0).max(100).default(0),
  quality: z.number().min(0.1).max(1).default(0.85),
  width: z.number().int().min(120).max(1920).optional(),
  height: z.number().int().min(120).max(1920).optional(),
  maxBytes: z.number().int().min(10_240).max(50_000_000).default(10_000_000),
  layerAnimations: z.array(AnimatedLayerTrackSchema).max(20).optional(),
});
export type AnimatedRenderRequest = z.infer<typeof AnimatedRenderRequestSchema>;

const ANIMATED_CODEC_MAP: Record<AnimatedFormat, string> = {
  gif: "gif89a",
  mp4: "h264/yuv420p",
  webm: "vp9/opus-none",
};

export type AnimatedValidationResult =
  | {
      ok: true;
      value: AnimatedRenderRequest;
      codec: string;
      totalFrames: number;
      estimatedDurationSec: number;
      estimatedBytes: number;
    }
  | {
      ok: false;
      issues: SpecPortabilityIssue[];
    };

/**
 * Validates an animated GIF/MP4/WebM render request against frame, FPS,
 * codec, layer reference, and size budgets.
 */
export function validateAnimatedRenderRequest(
  input: unknown,
): AnimatedValidationResult {
  const parsed = AnimatedRenderRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join(".") || "$",
        message: issue.message,
      })),
    };
  }

  const req = parsed.data;
  const issues: SpecPortabilityIssue[] = [];

  if (req.format === "gif" && req.fps > 30) {
    issues.push({
      path: "fps",
      message: "GIF format supports at most 30 fps for reliable playback.",
    });
  }

  const totalFrames = Math.ceil((req.durationMs / 1000) * req.fps);
  if (totalFrames > 600) {
    issues.push({
      path: "durationMs",
      message: `Total frame count (${totalFrames}) exceeds maximum of 600 frames.`,
    });
  }

  const layerIds = new Set(req.document.layers.map((layer) => layer.id));
  if (req.layerAnimations) {
    req.layerAnimations.forEach((track, idx) => {
      if (!layerIds.has(track.layerId)) {
        issues.push({
          path: `layerAnimations[${idx}].layerId`,
          message: `Unknown layerId "${track.layerId}" in document.`,
        });
      }
      if (
        track.startMs !== undefined &&
        track.endMs !== undefined &&
        track.endMs <= track.startMs
      ) {
        issues.push({
          path: `layerAnimations[${idx}].endMs`,
          message: "endMs must be greater than startMs.",
        });
      }
      if (track.endMs !== undefined && track.endMs > req.durationMs) {
        issues.push({
          path: `layerAnimations[${idx}].endMs`,
          message: `endMs (${track.endMs}) exceeds animation durationMs (${req.durationMs}).`,
        });
      }
    });
  }

  const width = req.width ?? req.document.width;
  const height = req.height ?? req.document.height;
  const pixels = width * height;
  const bppByFormat: Record<AnimatedFormat, number> = {
    gif: 0.12,
    mp4: 0.015 + 0.045 * req.quality,
    webm: 0.012 + 0.038 * req.quality,
  };
  const estimatedBytes = Math.round(
    2048 + pixels * bppByFormat[req.format] * Math.max(1, totalFrames * 0.25),
  );

  if (estimatedBytes > req.maxBytes) {
    issues.push({
      path: "maxBytes",
      message: `Estimated output (${estimatedBytes} bytes) exceeds maxBytes (${req.maxBytes} bytes).`,
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: req,
    codec: ANIMATED_CODEC_MAP[req.format],
    totalFrames,
    estimatedDurationSec: Number((req.durationMs / 1000).toFixed(3)),
    estimatedBytes,
  };
}

// ---------------------------------------------------------------------------
// 8. Batch Up-To-50 Validator & Manifest Builder (PRJ-4835)
// ---------------------------------------------------------------------------

export const BatchRenderItemSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  filename: z.string().min(1).max(160).optional(),
  document: MemeDocumentSchema,
  format: z.enum(["png", "jpeg", "webp"]).default("png"),
  scale: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  quality: z.number().min(0.1).max(1).default(0.92),
  tags: z.array(z.string().max(40)).max(10).optional(),
});

export const BatchRenderRequestSchema = z.object({
  batchId: z.string().min(1).max(128).optional(),
  items: z.array(BatchRenderItemSchema).min(1).max(MAX_BATCH_RENDER_ITEMS),
  failFast: z.boolean().default(false),
  webhookUrl: z.string().url().optional(),
});

export type BatchRenderItem = z.infer<typeof BatchRenderItemSchema>;
export type BatchRenderRequest = z.infer<typeof BatchRenderRequestSchema>;
export type BatchRenderRequestInput = z.input<typeof BatchRenderRequestSchema>;

export interface BatchManifestEntry {
  index: number;
  id: string;
  filename: string;
  templateId: string;
  format: "png" | "jpeg" | "webp";
  width: number;
  height: number;
  scale: 1 | 2 | 3;
  cacheKey: string;
  status: "queued";
}

export interface BatchRenderManifest {
  batchId: string;
  createdAt: string;
  totalItems: number;
  maxBatchSize: typeof MAX_BATCH_RENDER_ITEMS;
  failFast: boolean;
  webhookUrl: string | null;
  formatCounts: Record<"png" | "jpeg" | "webp", number>;
  estimatedCostUsd: 0;
  items: BatchManifestEntry[];
}

export type BatchValidationResult =
  | { ok: true; value: BatchRenderRequest }
  | { ok: false; issues: SpecPortabilityIssue[] };

function sanitizeFilenameBase(raw: string, fallback: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : fallback;
}

/**
 * Validates a batch render request containing 1..50 items.
 */
export function validateBatchRenderRequest(
  input: unknown,
): BatchValidationResult {
  const parsed = BatchRenderRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join(".") || "$",
        message: issue.message,
      })),
    };
  }

  const issues: SpecPortabilityIssue[] = [];
  const seenIds = new Set<string>();
  parsed.data.items.forEach((item, idx) => {
    if (item.id) {
      if (seenIds.has(item.id)) {
        issues.push({
          path: `items[${idx}].id`,
          message: `Duplicate batch item id "${item.id}".`,
        });
      }
      seenIds.add(item.id);
    }
  });

  if (parsed.data.webhookUrl) {
    try {
      const url = new URL(parsed.data.webhookUrl);
      if (url.protocol !== "https:") {
        issues.push({
          path: "webhookUrl",
          message: "webhookUrl must use https://.",
        });
      }
    } catch {
      issues.push({ path: "webhookUrl", message: "Invalid webhookUrl." });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: parsed.data };
}

/**
 * Builds a deterministic render manifest for a validated batch of up to 50 memes.
 */
export function buildBatchRenderManifest(
  request: BatchRenderRequestInput,
  options: { createdAtIso?: string } = {},
): BatchRenderManifest {
  const validation = validateBatchRenderRequest(request);
  if (!validation.ok) {
    throw new Error(
      `Invalid batch render request: ${validation.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
    );
  }

  const validated = validation.value;
  const formatCounts: Record<"png" | "jpeg" | "webp", number> = {
    png: 0,
    jpeg: 0,
    webp: 0,
  };
  const padWidth = Math.max(2, String(validated.items.length).length);

  const items: BatchManifestEntry[] = validated.items.map((item, index) => {
    formatCounts[item.format] += 1;
    const id = item.id ?? `item-${String(index + 1).padStart(padWidth, "0")}`;
    const base = item.filename
      ? sanitizeFilenameBase(item.filename.replace(/\.[a-z0-9]+$/i, ""), id)
      : sanitizeFilenameBase(`${item.document.templateId}-${index + 1}`, id);
    const descriptor = buildHeadlessRenderDescriptor(item.document, {
      format: item.format,
      scale: item.scale,
      quality: item.quality,
    });
    return {
      index,
      id,
      filename: `${base}.${item.format}`,
      templateId: item.document.templateId,
      format: item.format,
      width: descriptor.scaledWidth,
      height: descriptor.scaledHeight,
      scale: item.scale,
      cacheKey: descriptor.cacheKey,
      status: "queued",
    };
  });

  const batchId =
    validated.batchId ??
    `batch_${sha256Hex(items.map((i) => i.cacheKey).join(":")).slice(0, 16)}`;

  return {
    batchId,
    createdAt: options.createdAtIso ?? new Date().toISOString(),
    totalItems: items.length,
    maxBatchSize: MAX_BATCH_RENDER_ITEMS,
    failFast: validated.failFast,
    webhookUrl: validated.webhookUrl ?? null,
    formatCounts,
    estimatedCostUsd: 0,
    items,
  };
}

// ---------------------------------------------------------------------------
// 9. Image Slot Resolver (asset_id / URL / $0-gated AI slot) (PRJ-4836 / 4837)
// ---------------------------------------------------------------------------

export type ImageSlotSource =
  | { kind: "asset_id"; assetId: string }
  | { kind: "url"; url: string }
  | {
      kind: "ai_prompt";
      prompt: string;
      estimatedUsd?: number;
      approvalConfirmed?: boolean;
      killSwitchEngaged?: boolean;
    };

export type ImageSlotErrorCode =
  | "invalid_asset_id"
  | "asset_not_found"
  | "blocked_url"
  | "empty_prompt"
  | "kill_switch"
  | "approval_required";

export interface ImageSlotResolution {
  ok: boolean;
  kind: ImageSlotSource["kind"];
  resolvedUrl?: string;
  errorCode?: ImageSlotErrorCode;
  reason?: string;
  estimatedUsd: number;
  requiresApproval: boolean;
}

export interface ResolveImageSlotOptions {
  cdnOrigin?: string;
  allowedAssetIds?: readonly string[];
  defaultAiCapUsd?: number;
  killSwitchEngaged?: boolean;
  allowInsecureLocalhost?: boolean;
}

const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * Resolves an image slot from an internal `asset_id`, a safe external URL,
 * or a `$0`-gated AI image prompt slot.
 */
export function resolveImageSlot(
  slot: ImageSlotSource,
  options: ResolveImageSlotOptions = {},
): ImageSlotResolution {
  const cdnOrigin = (options.cdnOrigin ?? DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/, "");

  if (slot.kind === "asset_id") {
    const id = slot.assetId.trim();
    if (!SAFE_ASSET_ID_RE.test(id) || id.includes("..")) {
      return {
        ok: false,
        kind: "asset_id",
        errorCode: "invalid_asset_id",
        reason: "assetId must match /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/ without traversal.",
        estimatedUsd: 0,
        requiresApproval: false,
      };
    }
    if (options.allowedAssetIds && !options.allowedAssetIds.includes(id)) {
      return {
        ok: false,
        kind: "asset_id",
        errorCode: "asset_not_found",
        reason: `Asset "${id}" was not found in the allowed asset registry.`,
        estimatedUsd: 0,
        requiresApproval: false,
      };
    }
    return {
      ok: true,
      kind: "asset_id",
      resolvedUrl: `${cdnOrigin}/cdn/assets/${encodeURIComponent(id)}`,
      estimatedUsd: 0,
      requiresApproval: false,
    };
  }

  if (slot.kind === "url") {
    let parsed: URL;
    try {
      parsed = new URL(slot.url.trim());
    } catch {
      return {
        ok: false,
        kind: "url",
        errorCode: "blocked_url",
        reason: "URL could not be parsed.",
        estimatedUsd: 0,
        requiresApproval: false,
      };
    }

    const isLocalDev =
      options.allowInsecureLocalhost === true &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");

    if (parsed.protocol !== "https:" && !isLocalDev) {
      return {
        ok: false,
        kind: "url",
        errorCode: "blocked_url",
        reason: "Only https:// image URLs are allowed.",
        estimatedUsd: 0,
        requiresApproval: false,
      };
    }

    if (!isLocalDev && isPrivateOrBlockedHost(parsed.hostname)) {
      return {
        ok: false,
        kind: "url",
        errorCode: "blocked_url",
        reason: `Host "${parsed.hostname}" is blocked (SSRF protection).`,
        estimatedUsd: 0,
        requiresApproval: false,
      };
    }

    return {
      ok: true,
      kind: "url",
      resolvedUrl: parsed.toString(),
      estimatedUsd: 0,
      requiresApproval: false,
    };
  }

  // kind === "ai_prompt" ($0-gated by default)
  const prompt = slot.prompt.trim();
  const estimatedUsd = Math.max(0, Number(slot.estimatedUsd ?? 0.05));
  const capUsd = Math.max(0, options.defaultAiCapUsd ?? DEFAULT_AI_SLOT_CAP_USD);
  const killSwitchEngaged = Boolean(
    options.killSwitchEngaged || slot.killSwitchEngaged,
  );

  if (prompt.length === 0) {
    return {
      ok: false,
      kind: "ai_prompt",
      errorCode: "empty_prompt",
      reason: "AI image slot prompt cannot be empty.",
      estimatedUsd,
      requiresApproval: estimatedUsd > capUsd,
    };
  }

  if (killSwitchEngaged) {
    return {
      ok: false,
      kind: "ai_prompt",
      errorCode: "kill_switch",
      reason:
        "AI image generation is disabled by the kill switch. Use an asset_id or https:// URL instead.",
      estimatedUsd,
      requiresApproval: estimatedUsd > capUsd,
    };
  }

  const requiresApproval = estimatedUsd > capUsd;
  if (requiresApproval && slot.approvalConfirmed !== true) {
    return {
      ok: false,
      kind: "ai_prompt",
      errorCode: "approval_required",
      reason: `Estimated AI image cost ($${estimatedUsd.toFixed(2)}) exceeds the default $${capUsd.toFixed(2)} cap. Explicit approval is required.`,
      estimatedUsd,
      requiresApproval: true,
    };
  }

  return {
    ok: true,
    kind: "ai_prompt",
    resolvedUrl: `${cdnOrigin}/api/v1/ai/slots/${sha256Hex(prompt).slice(0, 16)}`,
    estimatedUsd,
    requiresApproval,
  };
}

// ---------------------------------------------------------------------------
// 10. Signed Hotlink URL Builder & Verifier (PRJ-4840 / PRJ-4841)
// ---------------------------------------------------------------------------

export interface BuildSignedHotlinkInput {
  origin?: string;
  assetKey: string;
  secret: string;
  ttlSeconds?: number;
  nowEpochSeconds?: number;
  format?: "png" | "jpeg" | "webp" | "gif" | "mp4" | "webm";
  maxWidth?: number;
}

export interface SignedHotlinkUrlResult {
  url: string;
  assetKey: string;
  expiresAt: number;
  signature: string;
}

function normalizeAssetKey(raw: string): string {
  const key = raw.trim().replace(/^\/+/, "");
  if (!key || key.includes("..") || key.includes("\\") || key.includes("\0")) {
    throw new Error("Invalid assetKey for signed hotlink URL.");
  }
  return key;
}

function canonicalHotlinkPayload(params: {
  assetKey: string;
  exp: number;
  format?: string;
  maxWidth?: number;
}): string {
  return `v1|key=${params.assetKey}|exp=${params.exp}|fmt=${params.format ?? ""}|w=${params.maxWidth ?? ""}`;
}

/**
 * Builds an HMAC-SHA256 signed hotlink URL with bounded expiry.
 */
export function buildSignedHotlinkUrl(
  input: BuildSignedHotlinkInput,
): SignedHotlinkUrlResult {
  if (!input.secret || input.secret.trim().length === 0) {
    throw new Error("Signing secret is required.");
  }
  const assetKey = normalizeAssetKey(input.assetKey);
  const origin = (input.origin ?? DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/, "");
  const now = Math.floor(input.nowEpochSeconds ?? Date.now() / 1000);
  const ttlRaw = input.ttlSeconds ?? DEFAULT_HOTLINK_TTL_SECONDS;
  if (!Number.isFinite(ttlRaw) || ttlRaw < 1) {
    throw new Error("ttlSeconds must be at least 1.");
  }
  const ttlSeconds = Math.min(MAX_HOTLINK_TTL_SECONDS, Math.floor(ttlRaw));
  const expiresAt = now + ttlSeconds;

  const maxWidth =
    typeof input.maxWidth === "number" && Number.isFinite(input.maxWidth)
      ? Math.max(16, Math.min(4096, Math.round(input.maxWidth)))
      : undefined;

  const payload = canonicalHotlinkPayload({
    assetKey,
    exp: expiresAt,
    format: input.format,
    maxWidth,
  });
  const signature = hmacSha256Hex(input.secret, payload);

  const encodedPath = assetKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = new URL(`${origin}/cdn/${encodedPath}`);
  url.searchParams.set("exp", String(expiresAt));
  if (input.format) url.searchParams.set("fmt", input.format);
  if (maxWidth !== undefined) url.searchParams.set("w", String(maxWidth));
  url.searchParams.set("sig", signature);

  return {
    url: url.toString(),
    assetKey,
    expiresAt,
    signature,
  };
}

export type SignedHotlinkVerificationResult =
  | {
      ok: true;
      assetKey: string;
      expiresAt: number;
      format?: string;
      maxWidth?: number;
    }
  | {
      ok: false;
      reason:
        | "empty_secret"
        | "invalid_url"
        | "missing_params"
        | "invalid_expiry"
        | "expired"
        | "invalid_signature";
    };

/**
 * Verifies an HMAC-SHA256 signed hotlink URL including expiry and constant-time
 * signature check.
 */
export function verifySignedHotlinkUrl(input: {
  url: string;
  secret: string;
  nowEpochSeconds?: number;
}): SignedHotlinkVerificationResult {
  if (!input.secret || input.secret.trim().length === 0) {
    return { ok: false, reason: "empty_secret" };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (!parsed.pathname.startsWith("/cdn/")) {
    return { ok: false, reason: "invalid_url" };
  }

  let assetKey: string;
  try {
    assetKey = normalizeAssetKey(
      parsed.pathname
        .slice("/cdn/".length)
        .split("/")
        .map((segment) => decodeURIComponent(segment))
        .join("/"),
    );
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  const expStr = parsed.searchParams.get("exp");
  const sig = parsed.searchParams.get("sig");
  if (!expStr || !sig) {
    return { ok: false, reason: "missing_params" };
  }

  if (!/^\d+$/.test(expStr)) {
    return { ok: false, reason: "invalid_expiry" };
  }
  const expiresAt = Number(expStr);
  const now = Math.floor(input.nowEpochSeconds ?? Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
    return { ok: false, reason: "invalid_expiry" };
  }
  if (now > expiresAt) {
    return { ok: false, reason: "expired" };
  }

  const format = parsed.searchParams.get("fmt") ?? undefined;
  const wStr = parsed.searchParams.get("w");
  const maxWidth = wStr && /^\d+$/.test(wStr) ? Number(wStr) : undefined;

  const expected = hmacSha256Hex(
    input.secret,
    canonicalHotlinkPayload({ assetKey, exp: expiresAt, format, maxWidth }),
  );
  if (!timingSafeEqualHex(sig.toLowerCase(), expected)) {
    return { ok: false, reason: "invalid_signature" };
  }

  return {
    ok: true,
    assetKey,
    expiresAt,
    ...(format ? { format } : {}),
    ...(maxWidth !== undefined ? { maxWidth } : {}),
  };
}

// ---------------------------------------------------------------------------
// 11. WordPress / Notion / Slack Unfurl Payloads (PRJ-4845 / PRJ-4846)
// ---------------------------------------------------------------------------

export interface UnfurlInput {
  title: string;
  description: string;
  pageUrl: string;
  imageUrl: string;
  width?: number;
  height?: number;
  authorName?: string;
  siteName?: string;
  templateName?: string;
  altText?: string;
}

export interface WordPressOEmbedPayload {
  version: "1.0";
  type: "photo";
  provider_name: string;
  provider_url: string;
  title: string;
  author_name: string;
  url: string;
  width: number;
  height: number;
  thumbnail_url: string;
  thumbnail_width: number;
  thumbnail_height: number;
  html: string;
}

export function buildWordPressOEmbedPayload(
  input: UnfurlInput,
): WordPressOEmbedPayload {
  const width = Math.max(1, Math.round(input.width ?? 1080));
  const height = Math.max(1, Math.round(input.height ?? 1080));
  const siteName = input.siteName ?? "meme.humza.website";
  const authorName = input.authorName ?? siteName;
  const alt = escapeHtmlText(input.altText ?? input.title);
  const safeHref = escapeHtmlText(input.pageUrl);
  const safeSrc = escapeHtmlText(input.imageUrl);

  return {
    version: "1.0",
    type: "photo",
    provider_name: siteName,
    provider_url: DEFAULT_PUBLIC_ORIGIN,
    title: input.title,
    author_name: authorName,
    url: input.imageUrl,
    width,
    height,
    thumbnail_url: input.imageUrl,
    thumbnail_width: width,
    thumbnail_height: height,
    html: `<a href="${safeHref}" rel="noopener noreferrer"><img src="${safeSrc}" alt="${alt}" width="${width}" height="${height}" /></a>`,
  };
}

export interface NotionUnfurlPayload {
  type: "embed";
  url: string;
  title: string;
  description: string;
  imageUrl: string;
  provider: string;
  attributes: Array<{ id: string; name: string; value: string }>;
  embedBlock: {
    object: "block";
    type: "embed";
    embed: { url: string; caption: Array<{ type: "text"; text: { content: string } }> };
  };
}

export function buildNotionEmbedPayload(input: UnfurlInput): NotionUnfurlPayload {
  const width = Math.max(1, Math.round(input.width ?? 1080));
  const height = Math.max(1, Math.round(input.height ?? 1080));
  const attributes: NotionUnfurlPayload["attributes"] = [
    { id: "dimensions", name: "Dimensions", value: `${width}×${height}` },
  ];
  if (input.templateName) {
    attributes.push({ id: "template", name: "Template", value: input.templateName });
  }
  if (input.authorName) {
    attributes.push({ id: "author", name: "Creator", value: input.authorName });
  }

  return {
    type: "embed",
    url: input.pageUrl,
    title: input.title,
    description: input.description,
    imageUrl: input.imageUrl,
    provider: input.siteName ?? "meme.humza.website",
    attributes,
    embedBlock: {
      object: "block",
      type: "embed",
      embed: {
        url: input.pageUrl,
        caption: [{ type: "text", text: { content: input.title } }],
      },
    },
  };
}

export interface SlackUnfurlPayload {
  text: string;
  blocks: Array<Record<string, unknown>>;
  attachments: Array<{
    fallback: string;
    title: string;
    title_link: string;
    text: string;
    image_url: string;
  }>;
}

export function buildSlackUnfurlPayload(input: UnfurlInput): SlackUnfurlPayload {
  const siteName = input.siteName ?? "meme.humza.website";
  const contextText = input.templateName
    ? `${siteName} · ${input.templateName}`
    : siteName;

  return {
    text: input.title,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*<${input.pageUrl}|${input.title}>*\n${input.description}`,
        },
      },
      {
        type: "image",
        image_url: input.imageUrl,
        alt_text: input.altText ?? input.title,
      },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: contextText }],
      },
    ],
    attachments: [
      {
        fallback: `${input.title} — ${input.pageUrl}`,
        title: input.title,
        title_link: input.pageUrl,
        text: input.description,
        image_url: input.imageUrl,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 12. OpenGraph / Twitter Card Meta Builder (PRJ-4847)
// ---------------------------------------------------------------------------

export interface SocialMetaTag {
  attr: "property" | "name";
  key: string;
  content: string;
}

export interface SocialMetaInput extends UnfurlInput {
  twitterHandle?: string;
  cardType?: "summary_large_image" | "summary";
}

export interface SocialMetaResult {
  title: string;
  canonicalUrl: string;
  tags: SocialMetaTag[];
  html: string;
}

/**
 * Builds escaped OpenGraph and Twitter Card meta tags for meme share pages.
 */
export function buildSocialCardMeta(input: SocialMetaInput): SocialMetaResult {
  const siteName = input.siteName ?? "meme.humza.website";
  const cardType = input.cardType ?? "summary_large_image";
  const alt = input.altText ?? input.title;
  const width = Math.max(1, Math.round(input.width ?? 1080));
  const height = Math.max(1, Math.round(input.height ?? 1080));

  const tags: SocialMetaTag[] = [
    { attr: "property", key: "og:type", content: "website" },
    { attr: "property", key: "og:site_name", content: siteName },
    { attr: "property", key: "og:title", content: input.title },
    { attr: "property", key: "og:description", content: input.description },
    { attr: "property", key: "og:url", content: input.pageUrl },
    { attr: "property", key: "og:image", content: input.imageUrl },
    { attr: "property", key: "og:image:alt", content: alt },
    { attr: "property", key: "og:image:width", content: String(width) },
    { attr: "property", key: "og:image:height", content: String(height) },
    { attr: "name", key: "twitter:card", content: cardType },
    { attr: "name", key: "twitter:title", content: input.title },
    { attr: "name", key: "twitter:description", content: input.description },
    { attr: "name", key: "twitter:image", content: input.imageUrl },
    { attr: "name", key: "twitter:image:alt", content: alt },
  ];

  if (input.twitterHandle) {
    tags.push({
      attr: "name",
      key: "twitter:site",
      content: input.twitterHandle.startsWith("@")
        ? input.twitterHandle
        : `@${input.twitterHandle}`,
    });
  }

  const html = tags
    .map(
      (tag) =>
        `<meta ${tag.attr}="${escapeHtmlText(tag.key)}" content="${escapeHtmlText(tag.content)}" />`,
    )
    .join("\n");

  return {
    title: input.title,
    canonicalUrl: input.pageUrl,
    tags,
    html,
  };
}
