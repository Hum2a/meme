import type { TextLayer } from "@meme/shared";

export interface Point {
  x: number;
  y: number;
}

export interface NormalizedRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SnapGuide {
  axis: "x" | "y";
  pos: number;
  label: string;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

export type SelectableLayer = Pick<TextLayer, "id" | "x" | "y"> &
  Partial<Pick<TextLayer, "hidden" | "locked" | "maxWidth" | "fontSize">>;

const DEFAULT_HIT_THRESHOLD = 0.28;
const DEFAULT_SNAP_TOLERANCE = 0.025;

const CANVAS_SNAP_TARGETS: ReadonlyArray<{ pos: number; label: string }> = [
  { pos: 0.08, label: "Safe" },
  { pos: 0.5, label: "Center" },
  { pos: 0.92, label: "Safe" },
];

function isSelectable(layer: SelectableLayer): boolean {
  return !layer.hidden && !layer.locked;
}

/**
 * Returns the topmost unlocked, non-hidden layer ID whose center is within
 * `threshold` (in normalized 0..1 coordinates) of `pt`, or null if none match.
 * Iterates in reverse order so layers drawn last (topmost) win.
 */
export function hitTestLayers(
  layers: SelectableLayer[],
  pt: Point,
  threshold = DEFAULT_HIT_THRESHOLD,
): string | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!isSelectable(layer)) continue;
    const dist = Math.hypot(layer.x - pt.x, layer.y - pt.y);
    if (dist <= threshold) {
      return layer.id;
    }
  }
  return null;
}

/**
 * Computes the next selection list.
 * - `additive = false`: replaces selection with `[targetId]`.
 * - `additive = true` (Shift+click): toggles `targetId` in `currentIds`.
 */
export function toggleLayerSelection(
  currentIds: string[],
  targetId: string,
  additive: boolean,
): string[] {
  if (!additive) {
    return [targetId];
  }
  if (currentIds.includes(targetId)) {
    return currentIds.filter((id) => id !== targetId);
  }
  return [...currentIds, targetId];
}

/**
 * Returns IDs of all unlocked, non-hidden layers whose center falls within
 * the normalized rectangle `{ x1, y1, x2, y2 }` (order-independent corners).
 */
export function getLayersInMarquee(
  layers: SelectableLayer[],
  rect: NormalizedRect,
): string[] {
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);

  return layers
    .filter(
      (layer) =>
        isSelectable(layer) &&
        layer.x >= minX &&
        layer.x <= maxX &&
        layer.y >= minY &&
        layer.y <= maxY,
    )
    .map((layer) => layer.id);
}

interface SnapCandidate {
  pos: number;
  label: string;
}

function findClosestSnap(
  coord: number,
  candidates: SnapCandidate[],
  tolerance: number,
): SnapCandidate | null {
  let best: SnapCandidate | null = null;
  let bestDist = Infinity;

  for (const candidate of candidates) {
    const dist = Math.abs(coord - candidate.pos);
    if (dist <= tolerance && dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return best;
}

/**
 * Snaps a dragged layer's normalized `(x, y)` center to canvas center (`0.5`),
 * safe-area edges (`0.08`, `0.92`), and other unlocked, non-hidden layers' centers.
 */
export function computeSnapGuides(
  x: number,
  y: number,
  layers: SelectableLayer[],
  movingId: string,
  tolerance = DEFAULT_SNAP_TOLERANCE,
): SnapResult {
  const xCandidates: SnapCandidate[] = CANVAS_SNAP_TARGETS.map((t) => ({
    pos: t.pos,
    label: t.pos === 0.5 ? "Center" : t.pos < 0.5 ? "Safe Left" : "Safe Right",
  }));
  const yCandidates: SnapCandidate[] = CANVAS_SNAP_TARGETS.map((t) => ({
    pos: t.pos,
    label: t.pos === 0.5 ? "Center" : t.pos < 0.5 ? "Safe Top" : "Safe Bottom",
  }));

  for (const layer of layers) {
    if (layer.id === movingId || !isSelectable(layer)) continue;
    xCandidates.push({ pos: layer.x, label: "Align X" });
    yCandidates.push({ pos: layer.y, label: "Align Y" });
  }

  const guides: SnapGuide[] = [];
  let snappedX = x;
  let snappedY = y;

  const snapX = findClosestSnap(x, xCandidates, tolerance);
  if (snapX) {
    snappedX = snapX.pos;
    guides.push({ axis: "x", pos: snapX.pos, label: snapX.label });
  }

  const snapY = findClosestSnap(y, yCandidates, tolerance);
  if (snapY) {
    snappedY = snapY.pos;
    guides.push({ axis: "y", pos: snapY.pos, label: snapY.label });
  }

  return { x: snappedX, y: snappedY, guides };
}
