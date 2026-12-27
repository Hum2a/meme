import { z } from "zod";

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
});
export type TextLayer = z.infer<typeof TextLayerSchema>;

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
  /** Data-URI or relative asset URL (all built-ins are original inline SVG data URIs) */
  artworkSvg: z.string(),
  defaultLayers: z.array(TextLayerSchema),
});
export type Template = z.infer<typeof TemplateSchema>;

export const MemeDocumentSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string().optional(),
  templateId: z.string().min(1),
  width: z.number().int().min(200).max(4096),
  height: z.number().int().min(200).max(4096),
  layers: z.array(TextLayerSchema).max(20),
  /** Optional BYO background image data URL (client-side only for anonymous users) */
  customBackgroundDataUrl: z.string().optional(),
  altText: z.string().max(1000).optional(),
  captionMode: z
    .enum(["short", "long-lore-drop"])
    .default("short"),
  captionText: z.string().max(2200).optional(),
  createdBy: z.enum(["human", "agent"]).default("human"),
});
export type MemeDocument = z.infer<typeof MemeDocumentSchema>;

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
