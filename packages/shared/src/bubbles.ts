/**
 * Deterministic speech, thought, shout bubble and caption bar SVG builders
 * (PRJ-4579, PRJ-4580, PRJ-4581, PRJ-4582).
 *
 * All builders emit self-contained, sanitized inline SVG markup with zero
 * scripts, event handlers, or external URL references.
 */

export type BubbleVariant = "speech" | "thought" | "shout";
export type BubbleTailDirection = "bottom-left" | "bottom-right" | "bottom-center";
export type CaptionBarPosition = "top" | "bottom";

export interface BubbleSize {
  width: number;
  height: number;
}

export interface SpeechBubbleOptions {
  variant: BubbleVariant;
  width: number;
  height: number;
  tailDirection: BubbleTailDirection;
  fill?: string;
  stroke?: string;
}

export interface CaptionBarOptions {
  width: number;
  height: number;
  background?: string;
  position?: CaptionBarPosition;
}

const CHAR_WIDTH_FACTOR = 0.58;
const LINE_HEIGHT_FACTOR = 1.3;

const SAFE_HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_FUNC_COLOR_RE = /^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s/+-]+\s*\)$/i;
const SAFE_NAMED_COLOR_RE = /^[a-zA-Z]{3,24}$/;

function sanitizeColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (
    SAFE_HEX_RE.test(trimmed) ||
    SAFE_FUNC_COLOR_RE.test(trimmed) ||
    SAFE_NAMED_COLOR_RE.test(trimmed)
  ) {
    return trimmed;
  }
  return fallback;
}

function clampDimension(value: number, min: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.round(value * 100) / 100);
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Computes a deterministic width/height estimate for bubble text,
 * accounting for multiline breaks, font size, and symmetric padding (PRJ-4581).
 */
export function measureBubbleSize(
  text: string,
  fontSizePx: number,
  paddingPx = 20
): BubbleSize {
  const safeFontSize =
    Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx : 16;
  const safePadding =
    Number.isFinite(paddingPx) && paddingPx >= 0 ? paddingPx : 20;

  const lines = text.split(/\r\n|\r|\n/);
  const maxLineChars = lines.reduce(
    (max, line) => Math.max(max, line.length),
    0
  );

  const minWidth = Math.ceil(safePadding * 2 + safeFontSize * 2);
  const contentWidth = maxLineChars * safeFontSize * CHAR_WIDTH_FACTOR;
  const width = Math.max(minWidth, Math.ceil(contentWidth + safePadding * 2));

  const lineCount = Math.max(1, lines.length);
  const contentHeight = lineCount * safeFontSize * LINE_HEIGHT_FACTOR;
  const height = Math.ceil(contentHeight + safePadding * 2);

  return { width, height };
}

function buildSpeechPath(
  w: number,
  h: number,
  tailDirection: BubbleTailDirection,
  strokeWidth: number
): string {
  const pad = strokeWidth / 2;
  const tailHeight = Math.min(Math.max(12, h * 0.2), h * 0.35);
  const bodyBottom = h - tailHeight - pad;
  const bodyTop = pad;
  const bodyLeft = pad;
  const bodyRight = w - pad;
  const bodyW = bodyRight - bodyLeft;
  const bodyH = bodyBottom - bodyTop;
  const r = Math.min(18, bodyW * 0.2, bodyH * 0.35);

  const tailWidth = Math.min(Math.max(14, bodyW * 0.14), bodyW * 0.3);
  let tailBaseStart: number;
  let tailBaseEnd: number;
  let tailTipX: number;

  if (tailDirection === "bottom-left") {
    tailBaseStart = bodyLeft + Math.max(r, bodyW * 0.14);
    tailBaseEnd = Math.min(bodyRight - r, tailBaseStart + tailWidth);
    tailTipX = bodyLeft + Math.max(pad + 2, bodyW * 0.1);
  } else if (tailDirection === "bottom-right") {
    tailBaseEnd = bodyRight - Math.max(r, bodyW * 0.14);
    tailBaseStart = Math.max(bodyLeft + r, tailBaseEnd - tailWidth);
    tailTipX = bodyRight - Math.max(pad + 2, bodyW * 0.1);
  } else {
    const cx = w / 2;
    tailBaseStart = Math.max(bodyLeft + r, cx - tailWidth / 2);
    tailBaseEnd = Math.min(bodyRight - r, cx + tailWidth / 2);
    tailTipX = cx;
  }

  const tailTipY = h - pad;

  return [
    `M ${fmt(bodyLeft + r)} ${fmt(bodyTop)}`,
    `H ${fmt(bodyRight - r)}`,
    `Q ${fmt(bodyRight)} ${fmt(bodyTop)} ${fmt(bodyRight)} ${fmt(bodyTop + r)}`,
    `V ${fmt(bodyBottom - r)}`,
    `Q ${fmt(bodyRight)} ${fmt(bodyBottom)} ${fmt(bodyRight - r)} ${fmt(bodyBottom)}`,
    `H ${fmt(tailBaseEnd)}`,
    `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
    `L ${fmt(tailBaseStart)} ${fmt(bodyBottom)}`,
    `H ${fmt(bodyLeft + r)}`,
    `Q ${fmt(bodyLeft)} ${fmt(bodyBottom)} ${fmt(bodyLeft)} ${fmt(bodyBottom - r)}`,
    `V ${fmt(bodyTop + r)}`,
    `Q ${fmt(bodyLeft)} ${fmt(bodyTop)} ${fmt(bodyLeft + r)} ${fmt(bodyTop)}`,
    "Z",
  ].join(" ");
}

function buildThoughtMarkup(
  w: number,
  h: number,
  tailDirection: BubbleTailDirection,
  fill: string,
  stroke: string,
  strokeWidth: number
): string {
  const pad = strokeWidth + 2;
  const tailArea = Math.min(Math.max(18, h * 0.24), h * 0.36);
  const rx = Math.max(16, (w - pad * 2) / 2);
  const ry = Math.max(12, (h - tailArea - pad) / 2);
  const cx = w / 2;
  const cy = pad + ry;

  // Build scalloped cloud outline using smooth quadratic curves around an ellipse
  const lobes = 10;
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < lobes; i++) {
    const angle = (i / lobes) * Math.PI * 2;
    points.push({
      x: cx + Math.cos(angle) * rx * 0.9,
      y: cy + Math.sin(angle) * ry * 0.86,
    });
  }

  const segments: string[] = [`M ${fmt(points[0]!.x)} ${fmt(points[0]!.y)}`];
  for (let i = 0; i < lobes; i++) {
    const curr = points[i]!;
    const next = points[(i + 1) % lobes]!;
    const midAngle = ((i + 0.5) / lobes) * Math.PI * 2;
    const ctrlX = cx + Math.cos(midAngle) * rx * 1.12;
    const ctrlY = cy + Math.sin(midAngle) * ry * 1.12;
    segments.push(
      `Q ${fmt(ctrlX)} ${fmt(ctrlY)} ${fmt(next.x)} ${fmt(next.y)}`
    );
    void curr;
  }
  segments.push("Z");

  const dotLargeR = Math.max(4, Math.min(9, tailArea * 0.24));
  const dotSmallR = Math.max(2.5, dotLargeR * 0.62);
  const baseDotX =
    tailDirection === "bottom-left"
      ? w * 0.28
      : tailDirection === "bottom-right"
        ? w * 0.72
        : cx;
  const shiftX =
    tailDirection === "bottom-left"
      ? -dotLargeR * 1.3
      : tailDirection === "bottom-right"
        ? dotLargeR * 1.3
        : 0;

  const dot1X = Math.min(w - dotLargeR - pad, Math.max(dotLargeR + pad, baseDotX));
  const dot1Y = Math.min(h - dotLargeR - pad, cy + ry + dotLargeR * 0.75);
  const dot2X = Math.min(
    w - dotSmallR - pad,
    Math.max(dotSmallR + pad, dot1X + shiftX)
  );
  const dot2Y = Math.min(h - dotSmallR - pad, h - dotSmallR - pad * 0.5);

  return [
    `<path d="${segments.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="round" />`,
    `<circle cx="${fmt(dot1X)}" cy="${fmt(dot1Y)}" r="${fmt(dotLargeR)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" />`,
    `<circle cx="${fmt(dot2X)}" cy="${fmt(dot2Y)}" r="${fmt(dotSmallR)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" />`,
  ].join("");
}

function buildShoutPolygon(
  w: number,
  h: number,
  tailDirection: BubbleTailDirection,
  fill: string,
  stroke: string,
  strokeWidth: number
): string {
  const pad = strokeWidth + 2;
  const cx = w / 2;
  const cy = h / 2;
  const outerRx = Math.max(18, cx - pad);
  const outerRy = Math.max(18, cy - pad);
  const innerRx = outerRx * 0.72;
  const innerRy = outerRy * 0.68;

  const spikes = 12;
  const tailAngle =
    tailDirection === "bottom-left"
      ? Math.PI * 0.75
      : tailDirection === "bottom-right"
        ? Math.PI * 0.25
        : Math.PI * 0.5;

  const vertices: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const isOuter = i % 2 === 0;
    let rx = isOuter ? outerRx : innerRx;
    let ry = isOuter ? outerRy : innerRy;

    if (isOuter) {
      const diff = Math.abs(Math.atan2(Math.sin(angle - tailAngle), Math.cos(angle - tailAngle)));
      if (diff < Math.PI / spikes) {
        rx = Math.min(cx - strokeWidth / 2, outerRx * 1.06);
        ry = Math.min(cy - strokeWidth / 2, outerRy * 1.06);
      }
    }

    const x = cx + Math.cos(angle) * rx;
    const y = cy + Math.sin(angle) * ry;
    vertices.push(`${fmt(x)},${fmt(y)}`);
  }

  return `<polygon points="${vertices.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="miter" />`;
}

/**
 * Generates clean, self-contained inline SVG markup for a speech, thought,
 * or shout bubble with directional tail placement (PRJ-4579, PRJ-4580).
 */
export function buildSpeechBubbleSvg(options: SpeechBubbleOptions): string {
  const w = clampDimension(options.width, 40);
  const h = clampDimension(options.height, 40);
  const fill = sanitizeColor(options.fill, "#ffffff");
  const stroke = sanitizeColor(options.stroke, "#111827");
  const strokeWidth = 2;

  let bodyMarkup: string;
  let ariaLabel: string;

  switch (options.variant) {
    case "thought":
      bodyMarkup = buildThoughtMarkup(
        w,
        h,
        options.tailDirection,
        fill,
        stroke,
        strokeWidth
      );
      ariaLabel = `Thought bubble pointing ${options.tailDirection}`;
      break;
    case "shout":
      bodyMarkup = buildShoutPolygon(
        w,
        h,
        options.tailDirection,
        fill,
        stroke,
        strokeWidth
      );
      ariaLabel = `Shout bubble pointing ${options.tailDirection}`;
      break;
    case "speech":
    default: {
      const d = buildSpeechPath(w, h, options.tailDirection, strokeWidth);
      bodyMarkup = `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="round" />`;
      ariaLabel = `Speech bubble pointing ${options.tailDirection}`;
      break;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(w)} ${fmt(h)}" width="${fmt(w)}" height="${fmt(h)}" data-variant="${options.variant}" data-tail="${options.tailDirection}" role="img" aria-label="${ariaLabel}">${bodyMarkup}</svg>`;
}

/**
 * Generates clean, self-contained inline SVG markup for a lower-third
 * or header caption bar (PRJ-4582).
 */
export function buildCaptionBarSvg(options: CaptionBarOptions): string {
  const w = clampDimension(options.width, 40);
  const h = clampDimension(options.height, 20);
  const background = sanitizeColor(options.background, "#111827");
  const position: CaptionBarPosition =
    options.position === "top" ? "top" : "bottom";
  const accentH = Math.min(4, Math.max(2, h * 0.08));
  const accentY = position === "top" ? h - accentH : 0;
  const ariaLabel = position === "top" ? "Header caption bar" : "Lower-third caption bar";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(w)} ${fmt(h)}" width="${fmt(w)}" height="${fmt(h)}" data-position="${position}" role="img" aria-label="${ariaLabel}"><rect x="0" y="0" width="${fmt(w)}" height="${fmt(h)}" fill="${background}" /><rect x="0" y="${fmt(accentY)}" width="${fmt(w)}" height="${fmt(accentH)}" fill="rgba(255,255,255,0.22)" /></svg>`;
}
