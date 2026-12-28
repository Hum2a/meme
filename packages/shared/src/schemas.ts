import { z } from "zod";
import {
  CropRectSchema,
  ImageAdjustmentsSchema,
  ImageMaskSchema,
} from "./image-ops";

export const SCHEMA_VERSION = 1 as const;

export const LicenseTypeSchema = z.enum([
  "original",
  "cc0",
  "licensed",
  "byo",
]);
export type LicenseType = z.infer<typeof LicenseTypeSchema>;

export const ExportFormatSchema = z.enum(["png", "jpeg", "webp"]);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const TextAlignSchema = z.enum(["left", "center", "right"]);
export type TextAlign = z.infer<typeof TextAlignSchema>;

export const FONT_OPTIONS = [
  { id: "impact", label: "Display Bold (Archivo / Impact)", value: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif" },
  { id: "inter", label: "Inter (Modern)", value: "'Inter', system-ui, sans-serif" },
  { id: "serif", label: "Georgia (Editorial)", value: "Georgia, 'Times New Roman', serif" },
  { id: "mono", label: "Mono (Terminal)", value: "ui-monospace, SFMono-Regular, Menlo, monospace" },
] as const;

export const ASPECT_PRESETS = [
  { id: "1:1", label: "1:1 Square", width: 1080, height: 1080, hint: "IG Feed / Universal" },
  { id: "4:5", label: "4:5 Portrait", width: 1080, height: 1350, hint: "IG Feed Optimal" },
  { id: "9:16", label: "9:16 Vertical", width: 1080, height: 1920, hint: "Reels / Stories" },
  { id: "16:9", label: "16:9 Wide", width: 1280, height: 720, hint: "X / Discord / YT" },
] as const;

export const TextEffectPresetSchema = z.enum([
  "none",
  "outline",
  "neon",
  "retro",
  "3d",
  "sticker",
]);
export type TextEffectPreset = z.infer<typeof TextEffectPresetSchema>;

export const TEXT_EFFECT_PRESETS = [
  {
    id: "none",
    label: "None",
    patch: {
      effectPreset: "none" as const,
      shadowBlur: 0,
      shadowColor: "rgba(0,0,0,0.7)",
    },
  },
  {
    id: "outline",
    label: "Classic Outline",
    patch: {
      effectPreset: "outline" as const,
      stroke: "#000000",
      strokeWidth: 6,
      shadowBlur: 0,
      shadowColor: "rgba(0,0,0,0.7)",
    },
  },
  {
    id: "neon",
    label: "Neon Glow",
    patch: {
      effectPreset: "neon" as const,
      fill: "#FFFFFF",
      stroke: "#22d3ee",
      strokeWidth: 2,
      shadowBlur: 24,
      shadowColor: "#22d3ee",
    },
  },
  {
    id: "retro",
    label: "Retro Offset",
    patch: {
      effectPreset: "retro" as const,
      fill: "#fef08a",
      stroke: "#7c2d12",
      strokeWidth: 3,
      shadowBlur: 0,
      shadowColor: "#f97316",
    },
  },
  {
    id: "3d",
    label: "3D Stack",
    patch: {
      effectPreset: "3d" as const,
      fill: "#FFFFFF",
      stroke: "#18181b",
      strokeWidth: 2,
      shadowBlur: 0,
      shadowColor: "#27272a",
    },
  },
  {
    id: "sticker",
    label: "Sticker Cutout",
    patch: {
      effectPreset: "sticker" as const,
      fill: "#18181b",
      stroke: "#FFFFFF",
      strokeWidth: 10,
      shadowBlur: 12,
      shadowColor: "rgba(0,0,0,0.45)",
    },
  },
] as const;

export const GRADIENT_PRESETS = [
  {
    id: "rainbow",
    label: "Rainbow",
    angle: 90,
    stops: ["#ef4444", "#eab308", "#22c55e", "#6366f1"],
  },
  {
    id: "fire",
    label: "Fire",
    angle: 180,
    stops: ["#fef08a", "#f97316", "#dc2626"],
  },
  {
    id: "ice",
    label: "Ice",
    angle: 180,
    stops: ["#ecfeff", "#22d3ee", "#2563eb"],
  },
  {
    id: "vaporwave",
    label: "Vaporwave",
    angle: 90,
    stops: ["#f472b6", "#c084fc", "#22d3ee"],
  },
] as const;

export const TextLayerSchema = z.object({
  id: z.string().min(1),
  text: z.string().max(400),
  /** Normalized center X (0..1) relative to canvas width */
  x: z.number().min(0).max(1),
  /** Normalized center Y (0..1) relative to canvas height */
  y: z.number().min(0).max(1),
  /** Max line width as fraction of canvas width (0.1..1) */
  maxWidth: z.number().min(0.1).max(1).default(0.9),
  /** Font size as fraction of canvas height (0.01..0.25) */
  fontSize: z.number().min(0.01).max(0.25).default(0.075),
  fontFamily: z.string().default("Impact, 'Arial Black', sans-serif"),
  fill: z.string().default("#FFFFFF"),
  stroke: z.string().default("#000000"),
  strokeWidth: z.number().min(0).max(16).default(6),
  uppercase: z.boolean().default(true),
  align: TextAlignSchema.default("center"),
  opacity: z.number().min(0).max(1).default(1),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
  rotation: z.number().min(-180).max(180).default(0),
  shadowBlur: z.number().min(0).max(40).default(0),
  shadowColor: z.string().default("rgba(0,0,0,0.7)"),
  effectPreset: TextEffectPresetSchema.default("none"),
  /** Circular arc bend (-100..100, 0 = straight) */
  arcBend: z.number().min(-100).max(100).default(0),
  /** Flips reading direction along the arc */
  arcFlip: z.boolean().default(false),
  /** Enables linear gradient text fill */
  gradientEnabled: z.boolean().default(false),
  /** Gradient direction angle in degrees (0..360) */
  gradientAngle: z.number().min(0).max(360).default(90),
  /** Hex color stops for linear gradient (2..4 stops) */
  gradientStops: z
    .array(z.string().regex(/^#[0-9a-fA-F]{3,8}$/))
    .min(2)
    .max(4)
    .default(["#6366f1", "#ec4899"]),
});
export type TextLayer = Omit<
  z.infer<typeof TextLayerSchema>,
  | "opacity"
  | "hidden"
  | "locked"
  | "rotation"
  | "shadowBlur"
  | "shadowColor"
  | "effectPreset"
  | "arcBend"
  | "arcFlip"
  | "gradientEnabled"
  | "gradientAngle"
  | "gradientStops"
> & {
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  rotation?: number;
  shadowBlur?: number;
  shadowColor?: string;
  effectPreset?: TextEffectPreset;
  arcBend?: number;
  arcFlip?: boolean;
  gradientEnabled?: boolean;
  gradientAngle?: number;
  gradientStops?: string[];
};

export const TemplateSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  category: z.enum([
    "classic",
    "comparison",
    "escalation",
    "choice",
    "statement",
  ]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  license: LicenseTypeSchema,
  source: z.string(),
  tags: z.array(z.string()),
  artworkSvg: z.string(),
  defaultLayers: z.array(TextLayerSchema),
});
export type Template = Omit<z.infer<typeof TemplateSchema>, "defaultLayers"> & {
  defaultLayers: TextLayer[];
};

export const MemeDocumentSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string().optional(),
  templateId: z.string().min(1),
  width: z.number().int().min(200).max(4096),
  height: z.number().int().min(200).max(4096),
  layers: z.array(TextLayerSchema).max(20),
  customBackgroundDataUrl: z.string().max(12_000_000).optional(),
  backgroundImageUrl: z.string().max(12_000_000).optional(),
  subjectImageUrl: z.string().max(12_000_000).optional(),
  insetImageUrl: z.string().max(12_000_000).optional(),
  imageLayers: z.array(z.object({url:z.string().min(1).max(12_000_000),role:z.enum(["background","subject","inset","overlay"]).default("overlay"),x:z.number().min(0).max(1).optional(),y:z.number().min(0).max(1).optional(),width:z.number().min(0.05).max(1).optional(),height:z.number().min(0.05).max(1).optional(),shape:z.enum(["rect","circle","rounded"]).optional(),fit:z.enum(["cover","contain"]).default("cover"),opacity:z.number().min(0).max(1).default(1)})).max(6).optional(),
  imageCrop: CropRectSchema.optional(),
  imageMask: ImageMaskSchema.optional(),
  imageAdjustments: ImageAdjustmentsSchema.optional(),
  altText: z.string().max(1000).optional(),
  captionMode: z
    .enum(["short", "long-lore-drop"])
    .default("short"),
  captionText: z.string().max(2200).optional(),
  createdBy: z.enum(["human", "agent"]).default("human"),
});
export type MemeDocument = Omit<z.infer<typeof MemeDocumentSchema>, "layers"> & {
  layers: TextLayer[];
};

export const CaptionCheckRequestSchema = z.object({
  caption: z.string().max(2200),
  account: z.string().default("@unsolicited.lore.drops"),
  mode: z.enum(["short", "long-lore-drop"]).default("long-lore-drop"),
});

export const CaptionCheckResultSchema = z.object({
  ok: z.boolean(),
  account: z.string(),
  characterCount: z.number().int().nonnegative(),
  maxCharacters: z.number().int().positive(),
  warnings: z.array(z.string()),
  flaggedTerms: z.array(z.string()),
});
export type CaptionCheckResult = z.infer<typeof CaptionCheckResultSchema>;

export const AiGenerationKindSchema = z.enum([
  "deterministic-caption",
  "ai-caption",
  "ai-image-draft",
  "ai-image-hd",
]);
export type AiGenerationKind = z.infer<typeof AiGenerationKindSchema>;

export const AiEstimateRequestSchema = z.object({
  kind: AiGenerationKindSchema,
  count: z.number().int().min(1).max(20).default(1),
});

export const AiEstimateResponseSchema = z.object({
  kind: AiGenerationKindSchema,
  count: z.number().int().positive(),
  unitCostUsd: z.number().nonnegative(),
  estimatedCostUsd: z.number().nonnegative(),
  defaultCapUsd: z.number().nonnegative(),
  requiresApproval: z.boolean(),
  note: z.string(),
});
export type AiEstimateResponse = z.infer<typeof AiEstimateResponseSchema>;

export const IgDryRunRequestSchema = z.object({
  document: MemeDocumentSchema,
  account: z.string().default("@unsolicited.lore.drops"),
  altText: z.string().max(1000).default(""),
  scheduledForIso: z.string().optional(),
});
