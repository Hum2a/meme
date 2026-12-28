/**
 * Batch 52 (`slice-k` IG Format Spec Validator & Carousel Builder):
 * - PRJ-5350: Instagram format decision matrix
 * - PRJ-5351: Carousel slide outline builder
 * - PRJ-5355: Feed grid 1:1 cover focal-point crop
 * - PRJ-5357: Pre-queue Instagram post spec validator
 */

import { INSTAGRAM_MAX_CAPTION_CHARS } from "./cross-post";

export const IG_FORMATS = ["feed-post", "carousel", "reel", "story"] as const;
export type IgFormat = (typeof IG_FORMATS)[number];

export const IG_MEME_TYPES = [
  "single-joke",
  "deep-lore",
  "comparison",
  "reaction",
  "announcement",
] as const;
export type IgMemeType = (typeof IG_MEME_TYPES)[number];

export const IG_CAROUSEL_MAX_SLIDES = 10;

const MB = 1024 * 1024;

export interface IgFormatSpec {
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly minAspectRatio: number;
  readonly maxAspectRatio: number;
  readonly maxBytes: number;
  readonly maxVideoBytes?: number;
  readonly minDurationSec?: number;
  readonly maxDurationSec?: number;
  readonly requireDuration?: boolean;
  readonly maxCaptionChars: number;
}

export const IG_POST_SPECS: Readonly<Record<IgFormat, IgFormatSpec>> = {
  "feed-post": {
    minWidth: 320,
    maxWidth: 1440,
    minAspectRatio: 4 / 5, // 0.8
    maxAspectRatio: 1.91,
    maxBytes: 8 * MB,
    maxCaptionChars: INSTAGRAM_MAX_CAPTION_CHARS,
  },
  carousel: {
    minWidth: 320,
    maxWidth: 1440,
    minAspectRatio: 4 / 5, // 0.8
    maxAspectRatio: 1.91,
    maxBytes: 8 * MB,
    maxCaptionChars: INSTAGRAM_MAX_CAPTION_CHARS,
  },
  reel: {
    minWidth: 500,
    maxWidth: 1920,
    minAspectRatio: 0.5,
    maxAspectRatio: 0.65,
    maxBytes: 100 * MB,
    minDurationSec: 3,
    maxDurationSec: 90,
    requireDuration: true,
    maxCaptionChars: INSTAGRAM_MAX_CAPTION_CHARS,
  },
  story: {
    minWidth: 500,
    maxWidth: 1920,
    minAspectRatio: 0.5,
    maxAspectRatio: 0.65,
    maxBytes: 8 * MB,
    maxVideoBytes: 100 * MB,
    minDurationSec: 1,
    maxDurationSec: 60,
    requireDuration: false,
    maxCaptionChars: INSTAGRAM_MAX_CAPTION_CHARS,
  },
};

/* -------------------------------------------------------------------------- */
/* PRJ-5350: Format decision matrix                                           */
/* -------------------------------------------------------------------------- */

export interface RecommendIgFormatInput {
  memeType: IgMemeType;
  hasMultipleSlides?: boolean;
  hasAudio?: boolean;
}

export interface IgFormatRecommendation {
  format: IgFormat;
  rationale: string;
}

export function recommendIgFormat({
  memeType,
  hasMultipleSlides = false,
  hasAudio = false,
}: RecommendIgFormatInput): IgFormatRecommendation {
  if (hasAudio) {
    return {
      format: "reel",
      rationale: "Audio-driven content performs best as a Reel for discovery and watch-time.",
    };
  }

  if (hasMultipleSlides) {
    return {
      format: "carousel",
      rationale: "Multi-slide memes belong in a Carousel so viewers can swipe through each beat.",
    };
  }

  switch (memeType) {
    case "deep-lore":
      return {
        format: "carousel",
        rationale: "Deep lore reads best when broken into swipeable Carousel slides with a hook and payoff.",
      };
    case "comparison":
      return {
        format: "carousel",
        rationale: "Comparisons work well as Carousel slides to isolate each option and reveal the verdict.",
      };
    case "announcement":
      return {
        format: "story",
        rationale: "Timely announcements fit Stories best for urgency and direct interactive stickers.",
      };
    case "reaction":
      return {
        format: "feed-post",
        rationale: "Static reaction memes work best as a single Feed Post for fast shares and saves.",
      };
    case "single-joke":
      return {
        format: "feed-post",
        rationale: "Single-joke punchlines land fastest as a standalone Feed Post.",
      };
  }
}

/* -------------------------------------------------------------------------- */
/* PRJ-5351: Carousel slide builder                                           */
/* -------------------------------------------------------------------------- */

export type CarouselSlideRole = "hook" | "lore" | "cta";

export interface CarouselSlide {
  index: number;
  role: CarouselSlideRole;
  text: string;
}

export interface BuildCarouselOutlineInput {
  hookLine: string;
  lorePoints: readonly string[];
  ctaLine: string;
  maxSlides?: number;
}

export interface CarouselOutline {
  slides: CarouselSlide[];
  totalSlides: number;
  truncatedLoreCount: number;
}

export function buildCarouselOutline({
  hookLine,
  lorePoints,
  ctaLine,
  maxSlides = IG_CAROUSEL_MAX_SLIDES,
}: BuildCarouselOutlineInput): CarouselOutline {
  const effectiveMax = Math.min(IG_CAROUSEL_MAX_SLIDES, Math.max(1, Math.floor(maxSlides)));
  const cleanedHook = hookLine.trim();
  const cleanedCta = ctaLine.trim();
  const cleanedLore = lorePoints.map((point) => point.trim()).filter(Boolean);

  if (effectiveMax === 1) {
    return {
      slides: [{ index: 1, role: "hook", text: cleanedHook }],
      totalSlides: 1,
      truncatedLoreCount: cleanedLore.length,
    };
  }

  const loreBudget = Math.max(0, effectiveMax - 2);
  const includedLore = cleanedLore.slice(0, loreBudget);
  const truncatedLoreCount = cleanedLore.length - includedLore.length;

  const rawSlides: Array<{ role: CarouselSlideRole; text: string }> = [
    { role: "hook", text: cleanedHook },
    ...includedLore.map((text) => ({ role: "lore" as const, text })),
    { role: "cta", text: cleanedCta },
  ];

  const slides: CarouselSlide[] = rawSlides.map((slide, i) => ({
    index: i + 1,
    role: slide.role,
    text: slide.text,
  }));

  return {
    slides,
    totalSlides: slides.length,
    truncatedLoreCount,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5355: Feed cover focal-point crop                                      */
/* -------------------------------------------------------------------------- */

export interface FeedGridCropInput {
  srcWidth: number;
  srcHeight: number;
  focalX?: number;
  focalY?: number;
}

export interface FeedGridCropResult {
  x: number;
  y: number;
  width: number;
  height: number;
  focalX: number;
  focalY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeFeedGridCrop({
  srcWidth,
  srcHeight,
  focalX = 0.5,
  focalY = 0.5,
}: FeedGridCropInput): FeedGridCropResult {
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    throw new RangeError("srcWidth and srcHeight must be positive finite numbers.");
  }

  const clampedFocalX = Number.isFinite(focalX) ? clamp(focalX, 0, 1) : 0.5;
  const clampedFocalY = Number.isFinite(focalY) ? clamp(focalY, 0, 1) : 0.5;

  const side = Math.min(srcWidth, srcHeight);
  const rawX = clampedFocalX * srcWidth - side / 2;
  const rawY = clampedFocalY * srcHeight - side / 2;

  const x = Math.round(clamp(rawX, 0, srcWidth - side));
  const y = Math.round(clamp(rawY, 0, srcHeight - side));
  const roundedSide = Math.round(side);

  return {
    x: clamp(x, 0, Math.max(0, srcWidth - roundedSide)),
    y: clamp(y, 0, Math.max(0, srcHeight - roundedSide)),
    width: roundedSide,
    height: roundedSide,
    focalX: clampedFocalX,
    focalY: clampedFocalY,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5357: Pre-queue IG spec validator                                      */
/* -------------------------------------------------------------------------- */

export interface ValidateIgPostSpecInput {
  format: IgFormat;
  width: number;
  height: number;
  sizeBytes: number;
  durationSec?: number;
  caption: string;
}

export type IgPostValidationField =
  | "width"
  | "height"
  | "aspectRatio"
  | "sizeBytes"
  | "durationSec"
  | "caption";

export interface IgPostValidationIssue {
  code: string;
  field: IgPostValidationField;
  message: string;
}

export interface IgPostValidationResult {
  ok: boolean;
  issues: IgPostValidationIssue[];
}

export function validateIgPostSpec({
  format,
  width,
  height,
  sizeBytes,
  durationSec,
  caption,
}: ValidateIgPostSpecInput): IgPostValidationResult {
  const spec = IG_POST_SPECS[format];
  const issues: IgPostValidationIssue[] = [];

  const validWidth = Number.isFinite(width) && width > 0;
  const validHeight = Number.isFinite(height) && height > 0;

  if (!validWidth) {
    issues.push({
      code: "invalid-width",
      field: "width",
      message: "Width must be a positive finite number.",
    });
  } else if (width < spec.minWidth || width > spec.maxWidth) {
    issues.push({
      code: "width-out-of-range",
      field: "width",
      message: `${format} width must be between ${spec.minWidth}px and ${spec.maxWidth}px (got ${width}px).`,
    });
  }

  if (!validHeight) {
    issues.push({
      code: "invalid-height",
      field: "height",
      message: "Height must be a positive finite number.",
    });
  }

  if (validWidth && validHeight) {
    const aspectRatio = width / height;
    const epsilon = 0.001;
    if (
      aspectRatio < spec.minAspectRatio - epsilon ||
      aspectRatio > spec.maxAspectRatio + epsilon
    ) {
      issues.push({
        code: "aspect-ratio-out-of-range",
        field: "aspectRatio",
        message: `${format} aspect ratio must be between ${spec.minAspectRatio.toFixed(2)} and ${spec.maxAspectRatio.toFixed(2)} (got ${aspectRatio.toFixed(2)}).`,
      });
    }
  }

  const maxAllowedBytes =
    durationSec !== undefined && spec.maxVideoBytes !== undefined
      ? spec.maxVideoBytes
      : spec.maxBytes;

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    issues.push({
      code: "invalid-size",
      field: "sizeBytes",
      message: "File size must be a positive finite number of bytes.",
    });
  } else if (sizeBytes > maxAllowedBytes) {
    const maxMb = (maxAllowedBytes / MB).toFixed(0);
    issues.push({
      code: "file-too-large",
      field: "sizeBytes",
      message: `${format} file size exceeds the ${maxMb} MB limit.`,
    });
  }

  if (spec.requireDuration && durationSec === undefined) {
    issues.push({
      code: "duration-required",
      field: "durationSec",
      message: `${format} requires a duration between ${spec.minDurationSec}s and ${spec.maxDurationSec}s.`,
    });
  } else if (durationSec !== undefined) {
    if (!Number.isFinite(durationSec) || durationSec < 0) {
      issues.push({
        code: "invalid-duration",
        field: "durationSec",
        message: "Duration must be a non-negative finite number of seconds.",
      });
    } else if (spec.minDurationSec !== undefined && durationSec < spec.minDurationSec) {
      issues.push({
        code: "duration-too-short",
        field: "durationSec",
        message: `${format} duration must be at least ${spec.minDurationSec}s (got ${durationSec}s).`,
      });
    } else if (spec.maxDurationSec !== undefined && durationSec > spec.maxDurationSec) {
      issues.push({
        code: "duration-too-long",
        field: "durationSec",
        message: `${format} duration must be at most ${spec.maxDurationSec}s (got ${durationSec}s).`,
      });
    }
  }

  if (caption.length > spec.maxCaptionChars) {
    issues.push({
      code: "caption-too-long",
      field: "caption",
      message: `Caption exceeds the ${spec.maxCaptionChars}-character Instagram limit (got ${caption.length}).`,
    });
  }

  return {
    ok: issues.length === 0,
    issues,
  };
}
