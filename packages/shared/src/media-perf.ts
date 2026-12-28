/**
 * Media Performance, Responsive Images & OG SVG Card helpers.
 *
 * Edge-safe (zero Node-only dependencies) utilities covering:
 * - PRJ-5083: Responsive `srcset` & `sizes` generation
 * - PRJ-5084: `<picture>` source descriptors (AVIF, WebP, JPEG/PNG fallback)
 * - PRJ-5086: Aspect-ratio reservation / CLS prevention
 * - PRJ-5092: Hero/LCP loading attribute resolver
 * - PRJ-5093: Export byte-cap optimization planner
 * - PRJ-5094: OG/share card dimensions & safe XML escaping
 * - PRJ-5098: OG/share SVG card generator (strictly 1200x630)
 */

export const DEFAULT_IMAGE_WIDTHS: readonly number[] = [
  320, 640, 768, 1024, 1280, 1600,
] as const;

export const OG_CARD_WIDTH = 1200;
export const OG_CARD_HEIGHT = 630;

export type PictureFormat = "avif" | "webp" | "jpeg" | "png";
export type ModernPictureFormat = "avif" | "webp";
export type FallbackPictureFormat = "jpeg" | "png";

export interface SizeRule {
  readonly maxWidth?: number;
  readonly size: string;
}

export interface PictureSourceDescriptor {
  readonly format: PictureFormat;
  readonly type: `image/${PictureFormat}`;
  readonly srcSet: string;
  readonly sizes?: string;
}

export interface PictureSourcesResult {
  readonly sources: readonly PictureSourceDescriptor[];
  readonly fallback: PictureSourceDescriptor;
}

export interface BuildPictureSourcesOptions {
  readonly urlBuilder: (width: number, format: PictureFormat) => string;
  readonly widths?: readonly number[];
  readonly maxWidth?: number;
  readonly sizes?: string;
  readonly formats?: readonly ModernPictureFormat[];
  readonly fallbackFormat?: FallbackPictureFormat;
}

export interface ReservedDimensions {
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: string;
  readonly numericRatio: number;
}

export interface ImageLoadingAttrs {
  readonly loading: "eager" | "lazy";
  readonly fetchPriority: "high" | "auto";
  readonly decoding: "sync" | "async";
}

export interface ResolveImageLoadingOptions {
  readonly isHero?: boolean;
  readonly isLcp?: boolean;
  readonly belowFold?: boolean;
}

export type ExportOptimizationFormat = "avif" | "webp" | "jpeg" | "png";

export interface ExportOptimizationStep {
  readonly format: ExportOptimizationFormat;
  readonly quality: number;
  readonly estimatedBytes: number;
}

export interface PlanExportOptimizationInput {
  readonly targetMaxBytes: number;
  readonly initialBytes: number;
  readonly hasTransparency?: boolean;
  readonly preferredFormats?: readonly ExportOptimizationFormat[];
  readonly qualityLadder?: readonly number[];
  readonly estimateBytes?: (
    format: ExportOptimizationFormat,
    quality: number,
    initialBytes: number
  ) => number;
}

export interface ExportOptimizationPlan {
  readonly format: ExportOptimizationFormat;
  readonly quality: number;
  readonly estimatedBytes: number;
  readonly targetMaxBytes: number;
  readonly fitsByteCap: boolean;
  readonly attempts: readonly ExportOptimizationStep[];
}

export interface OgCardOptions {
  readonly title: string;
  readonly subtitle?: string;
  readonly author?: string;
  readonly brand?: string;
  readonly badge?: string;
  readonly backgroundColor?: string;
  readonly accentColor?: string;
  readonly textColor?: string;
  readonly mutedColor?: string;
}

const DEFAULT_QUALITY_LADDER: readonly number[] = [
  90, 82, 75, 68, 60, 50, 40,
] as const;

const FORMAT_BASE_RATIO: Readonly<Record<ExportOptimizationFormat, number>> = {
  avif: 0.38,
  webp: 0.52,
  jpeg: 0.62,
  png: 1.0,
};

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

// XML 1.0 illegal control characters (excluding \t, \n, \r)
const XML_INVALID_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function normalizeWidths(
  widths: readonly number[],
  maxWidth?: number
): number[] {
  const unique = new Set<number>();

  for (const raw of widths) {
    if (!Number.isFinite(raw) || raw <= 0) {
      continue;
    }
    const w = Math.round(raw);
    if (maxWidth !== undefined && Number.isFinite(maxWidth) && maxWidth > 0) {
      if (w <= Math.round(maxWidth)) {
        unique.add(w);
      }
    } else {
      unique.add(w);
    }
  }

  if (
    unique.size === 0 &&
    maxWidth !== undefined &&
    Number.isFinite(maxWidth) &&
    maxWidth > 0
  ) {
    unique.add(Math.round(maxWidth));
  }

  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Build a responsive `srcset` string from a URL builder and candidate widths.
 *
 * Invalid/non-positive widths are ignored, duplicates are removed, results are
 * sorted ascending, and widths above `maxWidth` (when provided) are excluded
 * to prevent upscaling.
 */
export function buildSrcSet(
  urlBuilder: (width: number) => string,
  widths: readonly number[] = DEFAULT_IMAGE_WIDTHS,
  maxWidth?: number
): string {
  const resolved = normalizeWidths(widths, maxWidth);
  return resolved.map((width) => `${urlBuilder(width)} ${width}w`).join(", ");
}

/**
 * Build a responsive `sizes` attribute string from breakpoint rules.
 */
export function buildSizes(
  rules: readonly SizeRule[],
  fallback = "100vw"
): string {
  const parts: string[] = [];
  for (const rule of rules) {
    const size = rule.size.trim();
    if (!size) continue;
    if (
      rule.maxWidth !== undefined &&
      Number.isFinite(rule.maxWidth) &&
      rule.maxWidth > 0
    ) {
      parts.push(`(max-width: ${Math.round(rule.maxWidth)}px) ${size}`);
    } else {
      parts.push(size);
    }
  }
  if (parts.length === 0) {
    return fallback;
  }
  const lastRuleHasQuery =
    rules[rules.length - 1]?.maxWidth !== undefined &&
    Number.isFinite(rules[rules.length - 1]?.maxWidth);
  if (lastRuleHasQuery && fallback.trim()) {
    parts.push(fallback.trim());
  }
  return parts.join(", ");
}

/**
 * Build `<picture>` source descriptors ordered modern-first (`avif`, `webp`)
 * plus a `jpeg` or `png` fallback descriptor.
 */
export function buildPictureSources(
  options: BuildPictureSourcesOptions
): PictureSourcesResult {
  const {
    urlBuilder,
    widths = DEFAULT_IMAGE_WIDTHS,
    maxWidth,
    sizes,
    formats = ["avif", "webp"],
    fallbackFormat = "jpeg",
  } = options;

  const makeDescriptor = (format: PictureFormat): PictureSourceDescriptor => {
    const srcSet = buildSrcSet(
      (width) => urlBuilder(width, format),
      widths,
      maxWidth
    );
    return sizes !== undefined
      ? { format, type: `image/${format}`, srcSet, sizes }
      : { format, type: `image/${format}`, srcSet };
  };

  const sources = formats.map((format) => makeDescriptor(format));
  const fallback = makeDescriptor(fallbackFormat);

  return { sources, fallback };
}

/**
 * Compute intrinsic or target-width reserved dimensions and CSS `aspect-ratio`
 * to prevent Cumulative Layout Shift (CLS).
 */
export function computeReservedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  targetWidth?: number
): ReservedDimensions {
  if (!Number.isFinite(naturalWidth) || naturalWidth <= 0) {
    throw new RangeError(
      `naturalWidth must be a finite positive number, received: ${String(naturalWidth)}`
    );
  }
  if (!Number.isFinite(naturalHeight) || naturalHeight <= 0) {
    throw new RangeError(
      `naturalHeight must be a finite positive number, received: ${String(naturalHeight)}`
    );
  }

  let width: number;
  let height: number;

  if (targetWidth !== undefined) {
    if (!Number.isFinite(targetWidth) || targetWidth <= 0) {
      throw new RangeError(
        `targetWidth must be a finite positive number, received: ${String(targetWidth)}`
      );
    }
    width = Math.max(1, Math.round(targetWidth));
    height = Math.max(1, Math.round((targetWidth * naturalHeight) / naturalWidth));
  } else {
    width = Math.max(1, Math.round(naturalWidth));
    height = Math.max(1, Math.round(naturalHeight));
  }

  const ratioDivisor = gcd(naturalWidth, naturalHeight);
  const ratioW = Math.max(1, Math.round(naturalWidth) / ratioDivisor);
  const ratioH = Math.max(1, Math.round(naturalHeight) / ratioDivisor);

  return {
    width,
    height,
    aspectRatio: `${ratioW} / ${ratioH}`,
    numericRatio: naturalWidth / naturalHeight,
  };
}

/**
 * Resolve HTML image loading attributes (`loading`, `fetchPriority`, `decoding`).
 *
 * Hero / LCP images resolve to `eager` + `high` fetchPriority (`sync` decoding).
 * Below-the-fold (or default) images resolve to `lazy` + `auto` (`async` decoding).
 */
export function resolveImageLoadingAttrs(
  options: ResolveImageLoadingOptions = {}
): ImageLoadingAttrs {
  if (options.isHero || options.isLcp) {
    return {
      loading: "eager",
      fetchPriority: "high",
      decoding: "sync",
    };
  }

  return {
    loading: "lazy",
    fetchPriority: "auto",
    decoding: "async",
  };
}

function defaultEstimateExportBytes(
  format: ExportOptimizationFormat,
  quality: number,
  initialBytes: number
): number {
  if (initialBytes === 0) return 0;
  const base = FORMAT_BASE_RATIO[format];
  if (format === "png") {
    return Math.round(initialBytes * base);
  }
  // Quality factor scales smoothly between ~0.35 (q=1) and ~1.0 (q=100)
  const clampedQ = Math.min(100, Math.max(1, quality));
  const qualityFactor = 0.35 + 0.65 * (clampedQ / 100);
  return Math.max(1, Math.round(initialBytes * base * qualityFactor));
}

/**
 * Plan an export format and quality ladder selection to stay under a target byte cap.
 *
 * Tries each format in preference order across a descending quality ladder and
 * returns the first candidate whose estimated size fits within `targetMaxBytes`.
 * If no candidate fits, returns the smallest attempted candidate with
 * `fitsByteCap: false`.
 */
export function planExportOptimization(
  input: PlanExportOptimizationInput
): ExportOptimizationPlan {
  const {
    targetMaxBytes,
    initialBytes,
    hasTransparency = false,
    preferredFormats,
    qualityLadder = DEFAULT_QUALITY_LADDER,
    estimateBytes = defaultEstimateExportBytes,
  } = input;

  if (!Number.isFinite(targetMaxBytes) || targetMaxBytes <= 0) {
    throw new RangeError(
      `targetMaxBytes must be a finite positive number, received: ${String(targetMaxBytes)}`
    );
  }
  if (!Number.isFinite(initialBytes) || initialBytes < 0) {
    throw new RangeError(
      `initialBytes must be a finite non-negative number, received: ${String(initialBytes)}`
    );
  }

  const formats: readonly ExportOptimizationFormat[] =
    preferredFormats && preferredFormats.length > 0
      ? preferredFormats
      : hasTransparency
        ? ["avif", "webp", "png"]
        : ["avif", "webp", "jpeg"];

  const sortedQualities = Array.from(
    new Set(
      qualityLadder
        .filter((q) => Number.isFinite(q))
        .map((q) => Math.min(100, Math.max(1, Math.round(q))))
    )
  ).sort((a, b) => b - a);

  if (sortedQualities.length === 0) {
    sortedQualities.push(...DEFAULT_QUALITY_LADDER);
  }

  const attempts: ExportOptimizationStep[] = [];
  let smallest: ExportOptimizationStep | null = null;

  for (const format of formats) {
    const qualities = format === "png" ? [100] : sortedQualities;
    for (const quality of qualities) {
      const estimatedBytes = estimateBytes(format, quality, initialBytes);
      const step: ExportOptimizationStep = { format, quality, estimatedBytes };
      attempts.push(step);

      if (!smallest || step.estimatedBytes < smallest.estimatedBytes) {
        smallest = step;
      }

      if (estimatedBytes <= targetMaxBytes) {
        return {
          format,
          quality,
          estimatedBytes,
          targetMaxBytes,
          fitsByteCap: true,
          attempts,
        };
      }
    }
  }

  const fallback = smallest ?? {
    format: formats[0],
    quality: sortedQualities[sortedQualities.length - 1],
    estimatedBytes: initialBytes,
  };

  return {
    format: fallback.format,
    quality: fallback.quality,
    estimatedBytes: fallback.estimatedBytes,
    targetMaxBytes,
    fitsByteCap: false,
    attempts,
  };
}

/**
 * Escape text safely for XML/SVG text nodes and quoted attributes.
 * Strips XML 1.0 forbidden control characters.
 */
export function escapeXml(input: string): string {
  return String(input)
    .replace(XML_INVALID_CHARS_RE, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return SAFE_HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function wrapText(
  text: string,
  maxCharsPerLine: number,
  maxLines: number
): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const words = cleaned.split(" ");
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;

    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] =
          last.length >= maxCharsPerLine
            ? `${last.slice(0, maxCharsPerLine - 1)}…`
            : `${last}…`;
        return lines;
      }
    }

    if (word.length > maxCharsPerLine) {
      current = `${word.slice(0, maxCharsPerLine - 1)}…`;
      if (lines.length === maxLines - 1 && i < words.length - 1) {
        lines.push(current);
        return lines;
      }
    } else {
      current = word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  return lines;
}

/**
 * Generate a safe, edge-compatible Open Graph / share card SVG.
 *
 * Dimensions are strictly fixed to `1200x630`. All user-supplied text is
 * XML-escaped and colors are validated as hex values to prevent XSS or broken SVG.
 */
export function buildOgCardSvg(options: OgCardOptions): string {
  const bg = sanitizeColor(options.backgroundColor, "#0f172a");
  const accent = sanitizeColor(options.accentColor, "#38bdf8");
  const textColor = sanitizeColor(options.textColor, "#f8fafc");
  const mutedColor = sanitizeColor(options.mutedColor, "#94a3b8");

  const titleLines = wrapText(options.title, 32, 3);
  const subtitleLines = options.subtitle
    ? wrapText(options.subtitle, 56, 2)
    : [];

  const ariaLabel = escapeXml(
    [options.brand, options.title, options.subtitle]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(" — ")
  );

  const badgeMarkup = options.badge?.trim()
    ? `<g transform="translate(80, 72)">
    <rect x="0" y="0" rx="20" ry="20" width="${Math.max(120, Math.min(420, options.badge.trim().length * 14 + 44))}" height="40" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="1.5"/>
    <text x="22" y="26" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" fill="${accent}">${escapeXml(options.badge.trim())}</text>
  </g>`
    : "";

  const titleStartY = badgeMarkup ? 210 : 190;
  const titleLineHeight = 76;
  const titleMarkup =
    titleLines.length > 0
      ? `<text x="80" y="${titleStartY}" font-family="system-ui, -apple-system, sans-serif" font-size="64" font-weight="800" fill="${textColor}">${titleLines
          .map(
            (line, idx) =>
              `<tspan x="80" dy="${idx === 0 ? 0 : titleLineHeight}">${escapeXml(line)}</tspan>`
          )
          .join("")}</text>`
      : "";

  const subtitleStartY = titleStartY + titleLines.length * titleLineHeight + 16;
  const subtitleMarkup =
    subtitleLines.length > 0
      ? `<text x="80" y="${subtitleStartY}" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="400" fill="${mutedColor}">${subtitleLines
          .map(
            (line, idx) =>
              `<tspan x="80" dy="${idx === 0 ? 0 : 40}">${escapeXml(line)}</tspan>`
          )
          .join("")}</text>`
      : "";

  const footerParts: string[] = [];
  if (options.author?.trim()) {
    footerParts.push(
      `<text x="80" y="560" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="600" fill="${mutedColor}">${escapeXml(options.author.trim())}</text>`
    );
  }
  if (options.brand?.trim()) {
    footerParts.push(
      `<text x="1120" y="560" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="800" fill="${accent}">${escapeXml(options.brand.trim())}</text>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_CARD_WIDTH}" height="${OG_CARD_HEIGHT}" viewBox="0 0 ${OG_CARD_WIDTH} ${OG_CARD_HEIGHT}" role="img" aria-label="${ariaLabel}">
  <rect x="0" y="0" width="${OG_CARD_WIDTH}" height="${OG_CARD_HEIGHT}" fill="${bg}"/>
  <rect x="0" y="0" width="${OG_CARD_WIDTH}" height="10" fill="${accent}"/>
  <rect x="48" y="40" width="${OG_CARD_WIDTH - 96}" height="${OG_CARD_HEIGHT - 80}" rx="24" ry="24" fill="none" stroke="${mutedColor}" stroke-opacity="0.2" stroke-width="2"/>
  ${badgeMarkup}
  ${titleMarkup}
  ${subtitleMarkup}
  ${footerParts.join("\n  ")}
</svg>`;
}
