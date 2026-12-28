export interface StickerItem {
  id: string;
  name: string;
  category: string;
  tags: readonly string[];
  svgMarkup?: string;
  url?: string;
}

export interface SearchStickersOptions {
  query?: string;
  category?: string;
}

export type StickerAnimationPresetId =
  | "none"
  | "bounce"
  | "spin"
  | "pulse"
  | "shake";

export interface StickerAnimationPreset {
  id: StickerAnimationPresetId;
  label: string;
  className: string;
  cssAnimation: string;
  durationMs: number;
  iterationCount: string;
  timingFunction: string;
  keyframes: string;
}

/**
 * Case-insensitive search across sticker name and tags with an optional category filter (PRJ-4561).
 * Treating an empty/whitespace category or `"all"` (case-insensitive) as unfiltered.
 */
export function searchStickers<T extends StickerItem>(
  stickers: readonly T[],
  options: SearchStickersOptions = {},
): T[] {
  const normalizedQuery = options.query?.trim().toLowerCase() ?? "";
  const normalizedCategory = options.category?.trim().toLowerCase() ?? "";
  const filterByCategory =
    normalizedCategory.length > 0 && normalizedCategory !== "all";

  return stickers.filter((sticker) => {
    if (filterByCategory && sticker.category.trim().toLowerCase() !== normalizedCategory) {
      return false;
    }

    if (normalizedQuery.length === 0) {
      return true;
    }

    if (sticker.name.toLowerCase().includes(normalizedQuery)) {
      return true;
    }

    return sticker.tags.some((tag) =>
      tag.toLowerCase().includes(normalizedQuery),
    );
  });
}

/**
 * Records a sticker ID in a most-recently-used list (PRJ-4561).
 * Moves `stickerId` to the front, deduplicates, and caps length at `maxRecents`.
 */
export function recordRecentSticker(
  recentIds: readonly string[],
  stickerId: string,
  maxRecents = 12,
): string[] {
  if (!Number.isFinite(maxRecents) || maxRecents <= 0) {
    return [];
  }

  const limit = Math.floor(maxRecents);
  const trimmedId = stickerId.trim();
  const seen = new Set<string>();
  const result: string[] = [];

  if (trimmedId.length > 0) {
    seen.add(trimmedId);
    result.push(trimmedId);
  }

  for (const existing of recentIds) {
    if (result.length >= limit) {
      break;
    }
    const candidate = existing.trim();
    if (candidate.length === 0 || seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    result.push(candidate);
  }

  return result;
}

/**
 * Sticker animation preset metadata providing CSS animation shorthand and `@keyframes` (PRJ-4567).
 */
export const STICKER_ANIMATION_PRESETS: Record<
  StickerAnimationPresetId,
  StickerAnimationPreset
> = {
  none: {
    id: "none",
    label: "None",
    className: "sticker-anim-none",
    cssAnimation: "none",
    durationMs: 0,
    iterationCount: "1",
    timingFunction: "linear",
    keyframes: "",
  },
  bounce: {
    id: "bounce",
    label: "Bounce",
    className: "sticker-anim-bounce",
    cssAnimation: "sticker-bounce 900ms cubic-bezier(0.28, 0.84, 0.42, 1) infinite",
    durationMs: 900,
    iterationCount: "infinite",
    timingFunction: "cubic-bezier(0.28, 0.84, 0.42, 1)",
    keyframes: `@keyframes sticker-bounce {
  0%, 100% { transform: translateY(0) scale(1); }
  40% { transform: translateY(-14%) scale(1.04, 0.96); }
  70% { transform: translateY(0) scale(0.96, 1.04); }
}`,
  },
  spin: {
    id: "spin",
    label: "Spin",
    className: "sticker-anim-spin",
    cssAnimation: "sticker-spin 1600ms linear infinite",
    durationMs: 1600,
    iterationCount: "infinite",
    timingFunction: "linear",
    keyframes: `@keyframes sticker-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}`,
  },
  pulse: {
    id: "pulse",
    label: "Pulse",
    className: "sticker-anim-pulse",
    cssAnimation: "sticker-pulse 1100ms ease-in-out infinite",
    durationMs: 1100,
    iterationCount: "infinite",
    timingFunction: "ease-in-out",
    keyframes: `@keyframes sticker-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.1); }
}`,
  },
  shake: {
    id: "shake",
    label: "Shake",
    className: "sticker-anim-shake",
    cssAnimation: "sticker-shake 550ms ease-in-out infinite",
    durationMs: 550,
    iterationCount: "infinite",
    timingFunction: "ease-in-out",
    keyframes: `@keyframes sticker-shake {
  0%, 100% { transform: translateX(0) rotate(0deg); }
  20% { transform: translateX(-6%) rotate(-4deg); }
  40% { transform: translateX(6%) rotate(4deg); }
  60% { transform: translateX(-4%) rotate(-2deg); }
  80% { transform: translateX(4%) rotate(2deg); }
}`,
  },
};

const SAFE_COLOR_PATTERN = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\(\s*[\d.\s,%/-]+\))$/;

function sanitizeOutlineColor(color: string): string {
  const trimmed = color.trim();
  if (SAFE_COLOR_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return "#ffffff";
}

function sanitizeSvgMarkup(svgMarkup: string): string {
  return svgMarkup
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, "");
}

/**
 * Wraps safe SVG markup in a container applying a CSS drop-shadow sticker border filter (PRJ-4565).
 */
export function wrapSvgWithStickerOutline(
  svgMarkup: string,
  outlineColor = "#ffffff",
  outlineWidth = 4,
): string {
  const safeSvg = sanitizeSvgMarkup(svgMarkup);
  const safeColor = sanitizeOutlineColor(outlineColor);
  const width =
    Number.isFinite(outlineWidth) && outlineWidth > 0 ? outlineWidth : 0;

  if (width === 0) {
    return `<span class="sticker-outline" style="display:inline-block;line-height:0;filter:none;">${safeSvg}</span>`;
  }

  const w = Number.isInteger(width) ? String(width) : width.toFixed(2);
  const filter = [
    `drop-shadow(${w}px 0 0 ${safeColor})`,
    `drop-shadow(-${w}px 0 0 ${safeColor})`,
    `drop-shadow(0 ${w}px 0 ${safeColor})`,
    `drop-shadow(0 -${w}px 0 ${safeColor})`,
  ].join(" ");

  return `<span class="sticker-outline" style="display:inline-block;line-height:0;filter:${filter};">${safeSvg}</span>`;
}
