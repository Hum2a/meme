/**
 * Freehand drawing brush presets, stroke smoothing, Ramer–Douglas–Peucker
 * path simplification, and annotation arrow geometry
 * (PRJ-4568, PRJ-4569, PRJ-4570, PRJ-4571, PRJ-4573).
 */

export type BrushStyle = "pen" | "marker" | "highlighter" | "eraser";

export interface BrushDefaults {
  width: number;
  opacity: number;
  lineCap: "round" | "butt" | "square";
  lineJoin: "round" | "bevel" | "miter";
  compositeOperation: "source-over" | "destination-out";
}

export interface StrokePoint {
  x: number;
  y: number;
}

export interface ArrowHeadOptions {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  headLength?: number;
  spreadRad?: number;
}

/**
 * Default rendering parameters for each supported drawing brush style
 * (PRJ-4568, PRJ-4569, PRJ-4570).
 */
export const BRUSH_DEFAULTS: Record<BrushStyle, BrushDefaults> = {
  pen: {
    width: 3,
    opacity: 1,
    lineCap: "round",
    lineJoin: "round",
    compositeOperation: "source-over",
  },
  marker: {
    width: 8,
    opacity: 0.9,
    lineCap: "round",
    lineJoin: "round",
    compositeOperation: "source-over",
  },
  highlighter: {
    width: 20,
    opacity: 0.35,
    lineCap: "butt",
    lineJoin: "round",
    compositeOperation: "source-over",
  },
  eraser: {
    width: 16,
    opacity: 1,
    lineCap: "round",
    lineJoin: "round",
    compositeOperation: "destination-out",
  },
};

/**
 * Smooths a polyline using iterative midpoint averaging while preserving
 * the exact first and last endpoints (PRJ-4568).
 */
export function smoothStrokePoints(
  points: readonly StrokePoint[],
  iterations = 1
): StrokePoint[] {
  const safeIterations = Number.isFinite(iterations)
    ? Math.max(0, Math.floor(iterations))
    : 0;

  if (points.length <= 2 || safeIterations === 0) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  let current = points.map((p) => ({ x: p.x, y: p.y }));

  for (let iter = 0; iter < safeIterations; iter++) {
    const next: StrokePoint[] = [{ ...current[0]! }];

    for (let i = 1; i < current.length - 1; i++) {
      const prev = current[i - 1]!;
      const curr = current[i]!;
      const after = current[i + 1]!;

      const midLeftX = (prev.x + curr.x) / 2;
      const midLeftY = (prev.y + curr.y) / 2;
      const midRightX = (curr.x + after.x) / 2;
      const midRightY = (curr.y + after.y) / 2;

      next.push({
        x: (midLeftX + midRightX) / 2,
        y: (midLeftY + midRightY) / 2,
      });
    }

    next.push({ ...current[current.length - 1]! });
    current = next;
  }

  return current;
}

function perpendicularDistance(
  point: StrokePoint,
  lineStart: StrokePoint,
  lineEnd: StrokePoint
): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) {
    return Math.hypot(point.x - lineStart.x, point.y - lineStart.y);
  }

  const area = Math.abs(
    dy * point.x - dx * point.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x
  );
  return area / Math.sqrt(lengthSq);
}

/**
 * Simplifies a polyline using the Ramer–Douglas–Peucker algorithm,
 * reducing point count while preserving overall shape within `epsilon`
 * (PRJ-4573).
 */
export function simplifyStrokePoints(
  points: readonly StrokePoint[],
  epsilon = 1.5
): StrokePoint[] {
  const safeEpsilon = Number.isFinite(epsilon) ? Math.max(0, epsilon) : 0;

  if (points.length <= 2 || safeEpsilon === 0) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [startIdx, endIdx] = stack.pop()!;
    if (endIdx - startIdx <= 1) continue;

    let maxDist = -1;
    let maxIdx = startIdx;

    const startPt = points[startIdx]!;
    const endPt = points[endIdx]!;

    for (let i = startIdx + 1; i < endIdx; i++) {
      const dist = perpendicularDistance(points[i]!, startPt, endPt);
      if (dist > maxDist) {
        maxDist = dist;
        maxIdx = i;
      }
    }

    if (maxDist > safeEpsilon) {
      keep[maxIdx] = 1;
      stack.push([startIdx, maxIdx], [maxIdx, endIdx]);
    }
  }

  const result: StrokePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i] === 1) {
      result.push({ x: points[i]!.x, y: points[i]!.y });
    }
  }

  return result;
}

/**
 * Computes the two wing points for an annotation arrow head ending at
 * `(x2, y2)` directed from `(x1, y1)` (PRJ-4571).
 */
export function buildArrowHeadPoints({
  x1,
  y1,
  x2,
  y2,
  headLength = 14,
  spreadRad = Math.PI / 6,
}: ArrowHeadOptions): [StrokePoint, StrokePoint] {
  const safeLength = Number.isFinite(headLength) ? Math.max(0, headLength) : 14;
  const safeSpread = Number.isFinite(spreadRad) ? spreadRad : Math.PI / 6;
  const angle = Math.atan2(y2 - y1, x2 - x1);

  const left: StrokePoint = {
    x: x2 - safeLength * Math.cos(angle - safeSpread),
    y: y2 - safeLength * Math.sin(angle - safeSpread),
  };
  const right: StrokePoint = {
    x: x2 - safeLength * Math.cos(angle + safeSpread),
    y: y2 - safeLength * Math.sin(angle + safeSpread),
  };

  return [left, right];
}
