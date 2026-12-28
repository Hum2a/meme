/**
 * Deterministic basic vector shapes and vignette overlay SVG builders
 * (PRJ-4574, PRJ-4575, PRJ-4577, PRJ-4578).
 *
 * All builders emit self-contained, sanitized inline SVG markup with zero
 * scripts, event handlers, or external URL references.
 */

export type ShapeKind =
  | "rect"
  | "rounded-rect"
  | "circle"
  | "triangle"
  | "polygon"
  | "star";

export interface PolygonPointsOptions {
  sides: number;
  cx: number;
  cy: number;
  outerRadius: number;
  innerRadius?: number;
}

export interface ShapeSvgOptions {
  kind: ShapeKind;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface VignetteOverlayOptions {
  width: number;
  height: number;
  intensity?: number;
}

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

function clampUnit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Computes regular polygon or star vertex coordinates formatted for an SVG
 * `points` attribute (PRJ-4574).
 *
 * When `innerRadius` is supplied (> 0), alternates between `outerRadius` and
 * `innerRadius` to emit `sides * 2` star vertices.
 */
export function buildPolygonPoints(options: PolygonPointsOptions): string {
  const sides = Math.max(
    3,
    Math.floor(Number.isFinite(options.sides) ? options.sides : 3)
  );
  const cx = Number.isFinite(options.cx) ? options.cx : 0;
  const cy = Number.isFinite(options.cy) ? options.cy : 0;
  const outerRadius = Math.max(
    1,
    Number.isFinite(options.outerRadius) ? options.outerRadius : 1
  );
  const hasInner =
    options.innerRadius !== undefined &&
    Number.isFinite(options.innerRadius) &&
    options.innerRadius > 0;
  const innerRadius = hasInner ? options.innerRadius! : outerRadius;

  const totalVertices = hasInner ? sides * 2 : sides;
  const vertices: string[] = [];

  for (let i = 0; i < totalVertices; i++) {
    const angle = (i / totalVertices) * Math.PI * 2 - Math.PI / 2;
    const radius = hasInner && i % 2 === 1 ? innerRadius : outerRadius;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    vertices.push(`${fmt(x)},${fmt(y)}`);
  }

  return vertices.join(" ");
}

/**
 * Generates clean, self-contained inline SVG markup for basic vector shapes
 * with color sanitization (PRJ-4574, PRJ-4575).
 */
export function buildShapeSvg(options: ShapeSvgOptions): string {
  const w = clampDimension(options.width, 1);
  const h = clampDimension(options.height, 1);
  const fill = sanitizeColor(options.fill, "#3b82f6");
  const stroke = sanitizeColor(options.stroke, "#111827");
  const rawStrokeWidth =
    options.strokeWidth !== undefined && Number.isFinite(options.strokeWidth)
      ? Math.max(0, options.strokeWidth)
      : 2;
  const strokeWidth = Math.min(rawStrokeWidth, Math.min(w, h) / 2);
  const pad = strokeWidth / 2;
  const innerW = Math.max(0, w - strokeWidth);
  const innerH = Math.max(0, h - strokeWidth);
  const cx = w / 2;
  const cy = h / 2;
  const outerRadius = Math.max(1, Math.min(innerW, innerH) / 2);

  let bodyMarkup: string;
  let ariaLabel: string;

  switch (options.kind) {
    case "rect":
      bodyMarkup = `<rect x="${fmt(pad)}" y="${fmt(pad)}" width="${fmt(innerW)}" height="${fmt(innerH)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" />`;
      ariaLabel = "Rectangle shape";
      break;
    case "rounded-rect": {
      const r = Math.min(16, innerW * 0.2, innerH * 0.2);
      bodyMarkup = `<rect x="${fmt(pad)}" y="${fmt(pad)}" width="${fmt(innerW)}" height="${fmt(innerH)}" rx="${fmt(r)}" ry="${fmt(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" />`;
      ariaLabel = "Rounded rectangle shape";
      break;
    }
    case "circle":
      bodyMarkup = `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(outerRadius)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" />`;
      ariaLabel = "Circle shape";
      break;
    case "triangle": {
      const points = buildPolygonPoints({
        sides: 3,
        cx,
        cy,
        outerRadius,
      });
      bodyMarkup = `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="round" />`;
      ariaLabel = "Triangle shape";
      break;
    }
    case "polygon": {
      const points = buildPolygonPoints({
        sides: 6,
        cx,
        cy,
        outerRadius,
      });
      bodyMarkup = `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="round" />`;
      ariaLabel = "Polygon shape";
      break;
    }
    case "star": {
      const points = buildPolygonPoints({
        sides: 5,
        cx,
        cy,
        outerRadius,
        innerRadius: outerRadius * 0.45,
      });
      bodyMarkup = `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(strokeWidth)}" stroke-linejoin="round" />`;
      ariaLabel = "Star shape";
      break;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(w)} ${fmt(h)}" width="${fmt(w)}" height="${fmt(h)}" data-shape="${options.kind}" role="img" aria-label="${ariaLabel}">${bodyMarkup}</svg>`;
}

/**
 * Generates a radial-gradient spotlight/vignette SVG overlay with intensity
 * clamped to `[0, 1]` (PRJ-4577).
 */
export function buildVignetteOverlaySvg(
  options: VignetteOverlayOptions
): string {
  const w = clampDimension(options.width, 1);
  const h = clampDimension(options.height, 1);
  const intensity = clampUnit(options.intensity, 0.65);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(w)} ${fmt(h)}" width="${fmt(w)}" height="${fmt(h)}" data-intensity="${fmt(intensity)}" role="img" aria-label="Vignette overlay"><defs><radialGradient id="vignette-gradient" cx="50%" cy="50%" r="70%"><stop offset="35%" stop-color="#000000" stop-opacity="0" /><stop offset="100%" stop-color="#000000" stop-opacity="${fmt(intensity)}" /></radialGradient></defs><rect x="0" y="0" width="${fmt(w)}" height="${fmt(h)}" fill="url(#vignette-gradient)" /></svg>`;
}
