import { z } from "zod";

export const CropAspectSchema = z.enum(["free", "1:1", "4:5", "16:9", "9:16"]);
export type CropAspect = z.infer<typeof CropAspectSchema>;

export const CropRectSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
  })
  .refine((r) => r.x + r.w <= 1.001, {
    message: "Crop rect exceeds horizontal bounds (x + w must be <= 1)",
  })
  .refine((r) => r.y + r.h <= 1.001, {
    message: "Crop rect exceeds vertical bounds (y + h must be <= 1)",
  });
export type CropRect = z.infer<typeof CropRectSchema>;

export const DEFAULT_CROP_RECT: CropRect = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
};

const ASPECT_RATIOS: Record<Exclude<CropAspect, "free">, number> = {
  "1:1": 1,
  "4:5": 4 / 5,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
};

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Computes a centered normalized CropRect matching the requested aspect ratio
 * for an image of size (srcWidth x srcHeight).
 */
export function computeAspectCrop(
  aspect: CropAspect,
  srcWidth: number,
  srcHeight: number
): CropRect {
  if (aspect === "free" || !Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { ...DEFAULT_CROP_RECT };
  }

  const targetRatio = ASPECT_RATIOS[aspect];
  const srcRatio = srcWidth / srcHeight;

  if (srcRatio > targetRatio) {
    const w = targetRatio / srcRatio;
    return {
      x: round6((1 - w) / 2),
      y: 0,
      w: round6(w),
      h: 1,
    };
  }

  const h = srcRatio / targetRatio;
  return {
    x: 0,
    y: round6((1 - h) / 2),
    w: 1,
    h: round6(h),
  };
}

export const ImageMaskShapeSchema = z.enum(["none", "circle", "rounded", "star", "blob"]);
export type ImageMaskShape = z.infer<typeof ImageMaskShapeSchema>;

export const ImageMaskSchema = z.object({
  shape: ImageMaskShapeSchema.default("none"),
  feather: z.number().min(0).max(40).default(0),
});
export type ImageMask = z.infer<typeof ImageMaskSchema>;

export const DEFAULT_IMAGE_MASK: ImageMask = {
  shape: "none",
  feather: 0,
};

export const ImageAdjustmentsSchema = z.object({
  brightness: z.number().min(0).max(200).default(100),
  contrast: z.number().min(0).max(200).default(100),
  saturation: z.number().min(0).max(200).default(100),
  hue: z.number().min(-180).max(180).default(0),
  blur: z.number().min(0).max(20).default(0),
  sharpen: z.number().min(0).max(100).default(0),
});
export type ImageAdjustments = z.infer<typeof ImageAdjustmentsSchema>;

export const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  blur: 0,
  sharpen: 0,
};

/**
 * Builds a CSS/Canvas2D `ctx.filter` string from image adjustments.
 * Note: `sharpen` is intentionally omitted here because Canvas2D `ctx.filter`
 * does not support a sharpen function; apply sharpen via a convolution kernel.
 */
export function buildCanvasFilterString(adj: ImageAdjustments): string {
  const parts: string[] = [];

  if (adj.brightness !== 100) {
    parts.push(`brightness(${adj.brightness}%)`);
  }
  if (adj.contrast !== 100) {
    parts.push(`contrast(${adj.contrast}%)`);
  }
  if (adj.saturation !== 100) {
    parts.push(`saturate(${adj.saturation}%)`);
  }
  if (adj.hue !== 0) {
    parts.push(`hue-rotate(${adj.hue}deg)`);
  }
  if (adj.blur > 0) {
    parts.push(`blur(${adj.blur}px)`);
  }

  return parts.length > 0 ? parts.join(" ") : "none";
}

export type SanitizeSvgResult =
  | { ok: true; svg: string; strippedCount: number }
  | { ok: false; error: string };

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const DANGEROUS_PAIRED_TAG_RE =
  /<(script|foreignObject|iframe|object|embed|meta|link)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

const DANGEROUS_SINGLE_TAG_RE =
  /<\/?(script|foreignObject|iframe|object|embed|meta|link)\b[^>]*\/?>/gi;

const EVENT_HANDLER_ATTR_RE =
  /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi;

const UNSAFE_HREF_ATTR_RE =
  /\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^"]*"|'\s*(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^']*'|\s*(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^\s"'=<>`]+)/gi;

const UNSAFE_PROTOCOL_ATTR_RE =
  /\s+(?:src|action|formaction)\s*=\s*(?:"\s*(?:javascript:|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript:|data\s*:\s*text\/html)[^']*'|\s*(?:javascript:|data\s*:\s*text\/html)[^\s"'=<>`]+)/gi;

const UNSAFE_STYLE_URL_RE =
  /url\(\s*(?:"\s*(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^"]*"|'\s*(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^']*'|(?:javascript:|data\s*:\s*text\/html|https?:\/\/)[^)]*)\)/gi;

function shouldRecolorValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized !== "" &&
    normalized !== "none" &&
    normalized !== "transparent" &&
    normalized !== "currentcolor" &&
    normalized !== "inherit" &&
    !normalized.startsWith("url(")
  );
}

function applySvgRecolor(svg: string, recolorHex: string): string {
  // Recolor fill / stroke XML attributes
  let result = svg.replace(
    /\b(fill|stroke)\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (match, attr: string, _quoted: string, dqVal?: string, sqVal?: string) => {
      const val = dqVal ?? sqVal ?? "";
      if (!shouldRecolorValue(val)) return match;
      const quote = dqVal !== undefined ? '"' : "'";
      return `${attr}=${quote}${recolorHex}${quote}`;
    }
  );

  // Recolor fill / stroke CSS declarations inside style attributes
  result = result.replace(/\bstyle\s*=\s*("([^"]*)"|'([^']*)')/gi, (match, _q, dqStyle?: string, sqStyle?: string) => {
    const styleBody = dqStyle ?? sqStyle ?? "";
    const quote = dqStyle !== undefined ? '"' : "'";
    const updatedStyle = styleBody.replace(
      /\b(fill|stroke)\s*:\s*([^;]+)/gi,
      (decl, prop: string, val: string) => {
        if (!shouldRecolorValue(val)) return decl;
        return `${prop}: ${recolorHex}`;
      }
    );
    return updatedStyle === styleBody ? match : `style=${quote}${updatedStyle}${quote}`;
  });

  return result;
}

/**
 * Sanitizes raw SVG markup by removing active/external content and event handlers.
 * Optionally recolors non-`none` fills and strokes when given a valid hex color.
 */
export function sanitizeSvgMarkup(
  rawSvg: string,
  options?: { recolorHex?: string }
): SanitizeSvgResult {
  if (typeof rawSvg !== "string") {
    return { ok: false, error: "Input must be a string containing SVG markup." };
  }

  const trimmed = rawSvg.trim();
  if (!trimmed) {
    return { ok: false, error: "SVG input is empty." };
  }

  const hasSvgOpen = /<svg\b[^>]*>/i.test(trimmed);
  const hasSvgClose = /<\/svg\s*>/i.test(trimmed) || /<svg\b[^>]*\/>/i.test(trimmed);
  if (!hasSvgOpen || !hasSvgClose) {
    return { ok: false, error: "Input does not appear to be valid SVG markup." };
  }

  let strippedCount = 0;
  let svg = trimmed;

  const stripWithCount = (pattern: RegExp, replacement = "") => {
    svg = svg.replace(pattern, () => {
      strippedCount += 1;
      return replacement;
    });
  };

  stripWithCount(DANGEROUS_PAIRED_TAG_RE);
  stripWithCount(DANGEROUS_SINGLE_TAG_RE);
  stripWithCount(EVENT_HANDLER_ATTR_RE);
  stripWithCount(UNSAFE_HREF_ATTR_RE);
  stripWithCount(UNSAFE_PROTOCOL_ATTR_RE);
  stripWithCount(UNSAFE_STYLE_URL_RE, "none");

  svg = svg.trim();

  if (!/<svg\b[^>]*>/i.test(svg)) {
    return { ok: false, error: "SVG root element is missing after sanitization." };
  }

  const recolorHex = options?.recolorHex?.trim();
  if (recolorHex && HEX_COLOR_RE.test(recolorHex)) {
    svg = applySvgRecolor(svg, recolorHex);
  }

  return { ok: true, svg, strippedCount };
}
