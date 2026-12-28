import type { ExportFormat } from "./schemas";

export type ExportPlatform = "instagram" | "x" | "discord" | "whatsapp";
export type ExportScale = 1 | 2 | 3;

export interface PlatformExportPreset {
  readonly id: string;
  readonly platform: ExportPlatform;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: string;
  readonly recommendedFormat: ExportFormat;
  /** Optional platform file-size cap in bytes. */
  readonly maxBytes?: number;
  /** Optional note about platform requirements or safe zones. */
  readonly notes?: string;
}

const KB = 1024;
const MB = 1024 * 1024;

export const PLATFORM_EXPORT_PRESETS: readonly PlatformExportPreset[] = [
  {
    id: "ig-square",
    platform: "instagram",
    label: "Instagram Square Post",
    width: 1080,
    height: 1080,
    aspectRatio: "1:1",
    recommendedFormat: "png",
    maxBytes: 30 * MB,
    notes: "Standard square feed post.",
  },
  {
    id: "ig-portrait",
    platform: "instagram",
    label: "Instagram Portrait Post",
    width: 1080,
    height: 1350,
    aspectRatio: "4:5",
    recommendedFormat: "png",
    maxBytes: 30 * MB,
    notes: "Tallest recommended feed aspect ratio.",
  },
  {
    id: "ig-story",
    platform: "instagram",
    label: "Instagram Story",
    width: 1080,
    height: 1920,
    aspectRatio: "9:16",
    recommendedFormat: "png",
    maxBytes: 30 * MB,
    notes: "Keep text clear of top and bottom story UI safe zones.",
  },
  {
    id: "x-image",
    platform: "x",
    label: "X Image Post",
    width: 1200,
    height: 675,
    aspectRatio: "16:9",
    recommendedFormat: "png",
    maxBytes: 5 * MB,
    notes: "Standard landscape post image.",
  },
  {
    id: "x-header",
    platform: "x",
    label: "X Profile Header",
    width: 1500,
    height: 500,
    aspectRatio: "3:1",
    recommendedFormat: "png",
    maxBytes: 5 * MB,
    notes: "Profile banner; bottom-left overlaps avatar on desktop.",
  },
  {
    id: "discord-post",
    platform: "discord",
    label: "Discord Post",
    width: 1280,
    height: 1280,
    aspectRatio: "1:1",
    recommendedFormat: "png",
    maxBytes: 8 * MB,
    notes: "Fits standard non-Nitro Discord 8 MB upload limit.",
  },
  {
    id: "discord-emoji",
    platform: "discord",
    label: "Discord Custom Emoji",
    width: 128,
    height: 128,
    aspectRatio: "1:1",
    recommendedFormat: "png",
    maxBytes: 256 * KB,
    notes: "Discord requires custom emojis to be under 256 KB.",
  },
  {
    id: "discord-sticker",
    platform: "discord",
    label: "Discord Sticker",
    width: 320,
    height: 320,
    aspectRatio: "1:1",
    recommendedFormat: "png",
    maxBytes: 512 * KB,
    notes: "Discord requires static PNG/APNG stickers to be 320×320 and under 512 KB.",
  },
  {
    id: "wa-image",
    platform: "whatsapp",
    label: "WhatsApp Image",
    width: 1080,
    height: 1080,
    aspectRatio: "1:1",
    recommendedFormat: "jpeg",
    maxBytes: 16 * MB,
    notes: "Square image sized to avoid aggressive WhatsApp recompression.",
  },
  {
    id: "wa-sticker",
    platform: "whatsapp",
    label: "WhatsApp Sticker",
    width: 512,
    height: 512,
    aspectRatio: "1:1",
    recommendedFormat: "webp",
    maxBytes: 100 * KB,
    notes: "WhatsApp static stickers must be 512×512 WebP under 100 KB.",
  },
] as const;

export function getPlatformExportPreset(
  presetId: string
): PlatformExportPreset | undefined {
  return PLATFORM_EXPORT_PRESETS.find((preset) => preset.id === presetId);
}

export interface EstimateExportBytesInput {
  width: number;
  height: number;
  format: ExportFormat;
  scale: ExportScale;
  quality?: number;
}

const DEFAULT_LOSSY_QUALITY: Record<Exclude<ExportFormat, "png">, number> = {
  jpeg: 0.92,
  webp: 0.85,
};

function clampQuality(quality: number): number {
  if (!Number.isFinite(quality)) return 0.92;
  return Math.min(1, Math.max(0.1, quality));
}

/**
 * Deterministic encoded byte-size estimator for meme exports.
 * Clamps `quality` into `[0.1, 1.0]` for lossy formats (`jpeg`, `webp`).
 */
export function estimateExportBytes(input: EstimateExportBytesInput): number {
  const { width, height, format, scale, quality } = input;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return 0;
  }

  const safeScale = Math.max(1, Math.min(3, Math.round(scale)));
  const scaledWidth = Math.max(1, Math.round(width) * safeScale);
  const scaledHeight = Math.max(1, Math.round(height) * safeScale);
  const pixels = scaledWidth * scaledHeight;

  if (format === "png") {
    const headerBytes = 4096;
    const bytesPerPixel = 0.55;
    return Math.round(headerBytes + pixels * bytesPerPixel);
  }

  const q = clampQuality(quality ?? DEFAULT_LOSSY_QUALITY[format]);

  if (format === "jpeg") {
    const headerBytes = 2048;
    const bytesPerPixel = 0.04 + 0.32 * q * q;
    return Math.round(headerBytes + pixels * bytesPerPixel);
  }

  // webp
  const headerBytes = 1024;
  const bytesPerPixel = 0.025 + 0.24 * q * q;
  return Math.round(headerBytes + pixels * bytesPerPixel);
}

export interface FormatBatchExportFilenameInput {
  baseSlug: string;
  presetId: string;
  index: number;
  total: number;
  format: ExportFormat;
  dateStamp?: string;
}

function sanitizeSegment(raw: string, fallback: string): string {
  const normalized = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized.length > 0 ? normalized : fallback;
}

/**
 * Formats a safe, filesystem-friendly batch export filename with zero-padded
 * numbering (e.g. `my-meme-ig-portrait-01of03.png`).
 */
export function formatBatchExportFilename(
  input: FormatBatchExportFilenameInput
): string {
  const { baseSlug, presetId, index, total, format, dateStamp } = input;

  const safeSlug = sanitizeSegment(baseSlug, "meme");
  const safePreset = sanitizeSegment(presetId, "export");

  const safeTotal = Math.max(
    1,
    Math.floor(Number.isFinite(total) ? total : 1)
  );
  const safeIndex = Math.max(
    1,
    Math.min(safeTotal, Math.floor(Number.isFinite(index) ? index : 1))
  );

  const padWidth = Math.max(2, String(safeTotal).length);
  const counter = `${String(safeIndex).padStart(padWidth, "0")}of${String(
    safeTotal
  ).padStart(padWidth, "0")}`;

  const parts = [safeSlug, safePreset];
  if (typeof dateStamp === "string" && dateStamp.trim().length > 0) {
    const safeDate = sanitizeSegment(dateStamp, "");
    if (safeDate.length > 0) {
      parts.push(safeDate);
    }
  }
  parts.push(counter);

  return `${parts.join("-")}.${format}`;
}
