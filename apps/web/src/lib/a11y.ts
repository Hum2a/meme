export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface WcagAaOptions {
  largeText?: boolean;
}

export type StatusKey = "ok" | "warning" | "error" | "paused" | "queued" | "posted";

export interface StatusA11yMeta {
  readonly label: string;
  readonly icon: string;
  readonly ariaLabel: string;
}

export interface NudgeDelta {
  dx: number;
  dy: number;
}

export interface AccessibleAltTextInput {
  alt?: string | null;
  templateName?: string | null;
  captions?: readonly (string | null | undefined)[];
  maxLength?: number;
  fallback?: string;
}

const DEFAULT_ALT_MAX_LENGTH = 200;
const PLACEHOLDER_ALT_VALUES = new Set([
  "image",
  "img",
  "photo",
  "picture",
  "graphic",
  "meme",
  "untitled",
  "undefined",
  "null",
]);

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(255, Math.max(0, value));
}

function srgbToLinear(channel: number): number {
  const normalized = clampChannel(channel) / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

function resolveRgb(color: string | RgbColor): RgbColor {
  if (typeof color === "string") {
    const parsed = hexToRgb(color);
    if (!parsed) {
      throw new RangeError(`Invalid hex color: "${color}"`);
    }
    return parsed;
  }
  return color;
}

/**
 * Parse a 3-digit or 6-digit hex color string (with or without leading `#`)
 * into RGB components in the `[0, 255]` range. Returns `null` when invalid.
 */
export function hexToRgb(hex: string): RgbColor | null {
  if (typeof hex !== "string") return null;
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0] + cleaned[0];
    const g = cleaned[1] + cleaned[1];
    const b = cleaned[2] + cleaned[2];
    return {
      r: parseInt(r, 16),
      g: parseInt(g, 16),
      b: parseInt(b, 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  return null;
}

/**
 * Compute WCAG 2.2 relative luminance in the `[0, 1]` range.
 */
export function relativeLuminance(color: RgbColor | string): number {
  const rgb = resolveRgb(color);
  return (
    0.2126 * srgbToLinear(rgb.r) +
    0.7152 * srgbToLinear(rgb.g) +
    0.0722 * srgbToLinear(rgb.b)
  );
}

/**
 * Compute WCAG 2.2 contrast ratio between two colors in the `[1, 21]` range.
 */
export function contrastRatio(
  foreground: string | RgbColor,
  background: string | RgbColor,
): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Check whether two colors meet WCAG 2.2 AA text contrast:
 * - Normal text: `>= 4.5:1`
 * - Large text: `>= 3.0:1`
 */
export function meetsWcagAa(
  foreground: string | RgbColor,
  background: string | RgbColor,
  options?: WcagAaOptions | boolean,
): boolean {
  const largeText = typeof options === "boolean" ? options : Boolean(options?.largeText);
  const threshold = largeText ? 3 : 4.5;
  return contrastRatio(foreground, background) >= threshold;
}

/**
 * Check whether two colors meet WCAG 2.2 non-text UI component contrast (`>= 3.0:1`, SC 1.4.11).
 */
export function meetsWcagUi(
  foreground: string | RgbColor,
  background: string | RgbColor,
): boolean {
  return contrastRatio(foreground, background) >= 3;
}

/**
 * Move an item to `toIndex` without mutating the source array.
 * Returns a shallow copy if indices are invalid or result in no change.
 */
export function moveItemToIndex<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  const copy = items.slice();
  if (
    copy.length <= 1 ||
    !Number.isInteger(fromIndex) ||
    fromIndex < 0 ||
    fromIndex >= copy.length ||
    !Number.isInteger(toIndex)
  ) {
    return copy;
  }
  const clampedTo = Math.min(copy.length - 1, Math.max(0, toIndex));
  if (clampedTo === fromIndex) {
    return copy;
  }
  const [item] = copy.splice(fromIndex, 1);
  copy.splice(clampedTo, 0, item);
  return copy;
}

/**
 * Move an item one position earlier (toward index 0) without mutation.
 */
export function moveItemUp<T>(items: readonly T[], index: number): T[] {
  if (!Number.isInteger(index) || index <= 0 || index >= items.length) {
    return items.slice();
  }
  return moveItemToIndex(items, index, index - 1);
}

/**
 * Move an item one position later (toward the end) without mutation.
 */
export function moveItemDown<T>(items: readonly T[], index: number): T[] {
  if (!Number.isInteger(index) || index < 0 || index >= items.length - 1) {
    return items.slice();
  }
  return moveItemToIndex(items, index, index + 1);
}

/**
 * Colour-independent status metadata providing visible label, icon token,
 * and screen-reader `aria-label` for every supported status.
 */
export const STATUS_A11Y_META: Readonly<Record<StatusKey, StatusA11yMeta>> = {
  ok: {
    label: "OK",
    icon: "check-circle",
    ariaLabel: "Status: OK",
  },
  warning: {
    label: "Warning",
    icon: "alert-triangle",
    ariaLabel: "Status: Warning",
  },
  error: {
    label: "Error",
    icon: "x-circle",
    ariaLabel: "Status: Error",
  },
  paused: {
    label: "Paused",
    icon: "pause-circle",
    ariaLabel: "Status: Paused",
  },
  queued: {
    label: "Queued",
    icon: "clock",
    ariaLabel: "Status: Queued",
  },
  posted: {
    label: "Posted",
    icon: "send",
    ariaLabel: "Status: Posted",
  },
} as const;

/**
 * Compute keyboard nudge deltas for arrow keys.
 * Holding Shift multiplies the step by 10.
 */
export function computeNudgeDelta(
  key: string,
  shiftKey = false,
  step = 1,
): NudgeDelta {
  if (!Number.isFinite(step) || step <= 0) {
    return { dx: 0, dy: 0 };
  }
  const amount = shiftKey ? step * 10 : step;
  switch (key) {
    case "ArrowLeft":
      return { dx: -amount, dy: 0 };
    case "ArrowRight":
      return { dx: amount, dy: 0 };
    case "ArrowUp":
      return { dx: 0, dy: -amount };
    case "ArrowDown":
      return { dx: 0, dy: amount };
    default:
      return { dx: 0, dy: 0 };
  }
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncateText(value: string, maxLength: number): string {
  if (!Number.isFinite(maxLength) || maxLength <= 0 || value.length <= maxLength) {
    return value;
  }
  if (maxLength === 1) {
    return "…";
  }
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Validate explicit alt text and generate a meaningful accessible fallback
 * from template name and caption text when alt text is missing or generic.
 */
export function resolveAccessibleAltText(input: AccessibleAltTextInput): string {
  const maxLength = input.maxLength ?? DEFAULT_ALT_MAX_LENGTH;
  const rawAlt = typeof input.alt === "string" ? normalizeWhitespace(input.alt) : "";

  if (rawAlt.length > 0 && !PLACEHOLDER_ALT_VALUES.has(rawAlt.toLowerCase())) {
    return truncateText(rawAlt, maxLength);
  }

  const templateName =
    typeof input.templateName === "string" ? normalizeWhitespace(input.templateName) : "";
  const captions = (input.captions ?? [])
    .filter((entry): entry is string => typeof entry === "string")
    .map(normalizeWhitespace)
    .filter((entry) => entry.length > 0);
  const captionsText = captions.join(" / ");

  let generated: string;
  if (templateName && captionsText) {
    generated = `${templateName} meme: ${captionsText}`;
  } else if (captionsText) {
    generated = `Meme with text: ${captionsText}`;
  } else if (templateName) {
    generated = `${templateName} meme`;
  } else if (typeof input.fallback === "string" && normalizeWhitespace(input.fallback).length > 0) {
    generated = normalizeWhitespace(input.fallback);
  } else {
    generated = "Meme image";
  }

  return truncateText(generated, maxLength);
}
