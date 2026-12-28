import type { TextLayer } from "@meme/shared";

/**
 * TextLayer extended with an optional `groupId` for client-side grouping
 * (PRJ-4531) without changing the shared document schema.
 */
export type LayerWithGroup = TextLayer & {
  groupId?: string;
};

/**
 * Minimal layer shape required by pure layer operations so callers can pass
 * full `TextLayer` objects or lightweight test fixtures.
 */
export type LayerLike = Pick<TextLayer, "id" | "x" | "y"> &
  Partial<
    Pick<
      TextLayer,
      "hidden" | "locked" | "maxWidth" | "fontSize" | "text" | "rotation"
    >
  > & {
    groupId?: string;
  };

export type BulkLayerAction =
  | "hide"
  | "show"
  | "lock"
  | "unlock"
  | "delete"
  | "align-center-x"
  | "align-center-y";

/**
 * Normalized bounding box (0..1 canvas coordinates) for offscreen thumbnail
 * descriptors and context-menu previews (PRJ-4532).
 */
export interface LayerBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

export interface FlattenPlanSuccess<T extends LayerLike = LayerLike> {
  ok: true;
  flattenedCount: number;
  keptLayers: T[];
  mergedLayerIds: string[];
}

export interface FlattenPlanFailure {
  ok: false;
  reason: string;
  eligibleCount: number;
}

export type FlattenPlan<T extends LayerLike = LayerLike> =
  | FlattenPlanSuccess<T>
  | FlattenPlanFailure;

const DEFAULT_MAX_WIDTH = 0.9;
const DEFAULT_FONT_SIZE = 0.075;
const LINE_HEIGHT_MULTIPLIER = 1.25;
const MIN_BOUNDS_WIDTH = 0.05;
const MIN_BOUNDS_HEIGHT = 0.04;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isLayerEligibleForFlatten(layer: LayerLike): boolean {
  return !layer.hidden && !layer.locked;
}

/**
 * Assigns `groupId` to all layers matching `selectedIds` without mutating the
 * input array or layer objects (PRJ-4531).
 */
export function groupLayers<T extends LayerLike>(
  layers: readonly T[],
  selectedIds: readonly string[],
  groupId: string,
): Array<T & { groupId?: string }> {
  const normalizedGroupId = groupId.trim();
  const selectedSet = new Set(selectedIds);

  if (!normalizedGroupId || selectedSet.size === 0) {
    return layers.map((layer) => ({ ...layer }));
  }

  return layers.map((layer) =>
    selectedSet.has(layer.id)
      ? { ...layer, groupId: normalizedGroupId }
      : { ...layer },
  );
}

/**
 * Removes `groupId` from all layers belonging to that group without mutating
 * the input array or layer objects (PRJ-4531).
 */
export function ungroupLayers<T extends LayerLike>(
  layers: readonly T[],
  groupId: string,
): Array<T & { groupId?: string }> {
  const normalizedGroupId = groupId.trim();

  return layers.map((layer) => {
    if (normalizedGroupId && layer.groupId === normalizedGroupId) {
      const { groupId: _removed, ...rest } = layer;
      return rest as T;
    }
    return { ...layer };
  });
}

/**
 * Applies a bulk operation to the layers matching `selectedIds` without
 * mutating inputs (PRJ-4534).
 */
export function applyBulkLayerAction<T extends LayerLike>(
  layers: readonly T[],
  selectedIds: readonly string[],
  action: BulkLayerAction,
): T[] {
  const selectedSet = new Set(selectedIds);

  if (action === "delete") {
    return layers
      .filter((layer) => !selectedSet.has(layer.id))
      .map((layer) => ({ ...layer }));
  }

  return layers.map((layer) => {
    if (!selectedSet.has(layer.id)) {
      return { ...layer };
    }

    switch (action) {
      case "hide":
        return { ...layer, hidden: true };
      case "show":
        return { ...layer, hidden: false };
      case "lock":
        return { ...layer, locked: true };
      case "unlock":
        return { ...layer, locked: false };
      case "align-center-x":
        return { ...layer, x: 0.5 };
      case "align-center-y":
        return { ...layer, y: 0.5 };
    }
  });
}

/**
 * Computes a normalized (0..1) bounding box for a layer so offscreen thumbnail
 * descriptors and context-menu previews can crop or frame it without a DOM
 * canvas (PRJ-4532).
 */
export function computeLayerBounds(layer: LayerLike): LayerBounds {
  const rawWidth = clamp(
    layer.maxWidth ?? DEFAULT_MAX_WIDTH,
    MIN_BOUNDS_WIDTH,
    1,
  );
  const fontSize = clamp(layer.fontSize ?? DEFAULT_FONT_SIZE, 0.01, 0.25);

  const lines = layer.text ? layer.text.split(/\r?\n/) : [""];
  const lineCount = Math.max(1, lines.length);
  const rawHeight = clamp(
    lineCount * fontSize * LINE_HEIGHT_MULTIPLIER,
    MIN_BOUNDS_HEIGHT,
    1,
  );

  const left = clamp(layer.x - rawWidth / 2, 0, 1);
  const right = clamp(layer.x + rawWidth / 2, 0, 1);
  const top = clamp(layer.y - rawHeight / 2, 0, 1);
  const bottom = clamp(layer.y + rawHeight / 2, 0, 1);

  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);

  return {
    x: left,
    y: top,
    width,
    height,
    left,
    top,
    right,
    bottom,
    centerX: left + width / 2,
    centerY: top + height / 2,
  };
}

/**
 * Plans a flatten operation for the selected layers without performing canvas
 * rasterization (PRJ-4535). Requires at least 2 unlocked, non-hidden layers.
 */
export function planFlattenLayers<T extends LayerLike>(
  layers: readonly T[],
  selectedIds: readonly string[],
): FlattenPlan<T> {
  const selectedSet = new Set(selectedIds);
  const eligible = layers.filter(
    (layer) => selectedSet.has(layer.id) && isLayerEligibleForFlatten(layer),
  );

  if (eligible.length < 2) {
    return {
      ok: false,
      reason: "Select at least 2 unlocked, non-hidden layers to flatten.",
      eligibleCount: eligible.length,
    };
  }

  const mergedLayerIds = eligible.map((layer) => layer.id);
  const mergedSet = new Set(mergedLayerIds);
  const keptLayers = layers
    .filter((layer) => !mergedSet.has(layer.id))
    .map((layer) => ({ ...layer }));

  return {
    ok: true,
    flattenedCount: eligible.length,
    keptLayers,
    mergedLayerIds,
  };
}
