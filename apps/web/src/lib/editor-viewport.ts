// Pure TypeScript editor shortcuts, viewport zoom/pan, rulers/grid/safe-area,
// and smart alignment / distribution helpers. Zero DOM dependencies.

export type ShortcutCategory =
  | "tools"
  | "edit"
  | "view"
  | "layers"
  | "export"
  | "general";

export type ShortcutScope = "global" | "canvas" | "selection";

export type ShortcutModifier = "mod" | "shift" | "alt";

export type EditorTool = "select" | "text" | "brush" | "eraser" | "rect" | "oval";

export interface ShortcutBinding {
  id: string;
  key: string;
  modifiers?: ReadonlyArray<ShortcutModifier>;
  description: string;
  category: ShortcutCategory;
  scope?: ShortcutScope;
}

export interface ShortcutConflict {
  combo: string;
  bindings: [ShortcutBinding, ShortcutBinding];
  reason: string;
}

export interface ShortcutCheatSheetGroup {
  category: ShortcutCategory;
  label: string;
  shortcuts: ShortcutBinding[];
}

export const TOOL_KEYS: Readonly<Record<string, EditorTool>> = {
  V: "select",
  T: "text",
  B: "brush",
  E: "eraser",
  R: "rect",
  O: "oval",
};

const MODIFIER_ORDER: ReadonlyArray<ShortcutModifier> = ["mod", "alt", "shift"];

const CATEGORY_ORDER: ReadonlyArray<{ category: ShortcutCategory; label: string }> = [
  { category: "tools", label: "Tools" },
  { category: "edit", label: "Edit" },
  { category: "view", label: "View & Navigation" },
  { category: "layers", label: "Layers" },
  { category: "export", label: "Export" },
  { category: "general", label: "General" },
];

export const DEFAULT_SHORTCUTS: ReadonlyArray<ShortcutBinding> = [
  // Tools
  { id: "tool.select", key: "V", description: "Select / Move tool", category: "tools", scope: "canvas" },
  { id: "tool.text", key: "T", description: "Text tool", category: "tools", scope: "canvas" },
  { id: "tool.brush", key: "B", description: "Brush tool", category: "tools", scope: "canvas" },
  { id: "tool.eraser", key: "E", description: "Eraser tool", category: "tools", scope: "canvas" },
  { id: "tool.rect", key: "R", description: "Rectangle tool", category: "tools", scope: "canvas" },
  { id: "tool.oval", key: "O", description: "Oval tool", category: "tools", scope: "canvas" },

  // Edit
  { id: "edit.undo", key: "z", modifiers: ["mod"], description: "Undo", category: "edit", scope: "global" },
  { id: "edit.redo", key: "z", modifiers: ["mod", "shift"], description: "Redo", category: "edit", scope: "global" },
  { id: "edit.copy", key: "c", modifiers: ["mod"], description: "Copy selection", category: "edit", scope: "selection" },
  { id: "edit.paste", key: "v", modifiers: ["mod"], description: "Paste", category: "edit", scope: "global" },
  { id: "edit.duplicate", key: "d", modifiers: ["mod"], description: "Duplicate selection", category: "edit", scope: "selection" },
  { id: "edit.selectAll", key: "a", modifiers: ["mod"], description: "Select all layers", category: "edit", scope: "canvas" },
  { id: "edit.delete", key: "Delete", description: "Delete selection", category: "edit", scope: "selection" },
  { id: "edit.nudgeUp", key: "ArrowUp", description: "Nudge selection up", category: "edit", scope: "selection" },
  { id: "edit.nudgeDown", key: "ArrowDown", description: "Nudge selection down", category: "edit", scope: "selection" },
  { id: "edit.nudgeLeft", key: "ArrowLeft", description: "Nudge selection left", category: "edit", scope: "selection" },
  { id: "edit.nudgeRight", key: "ArrowRight", description: "Nudge selection right", category: "edit", scope: "selection" },

  // View
  { id: "view.zoomIn", key: "=", modifiers: ["mod"], description: "Zoom in", category: "view", scope: "global" },
  { id: "view.zoomOut", key: "-", modifiers: ["mod"], description: "Zoom out", category: "view", scope: "global" },
  { id: "view.zoomFit", key: "0", modifiers: ["mod"], description: "Zoom to fit canvas", category: "view", scope: "global" },
  { id: "view.zoomActual", key: "1", modifiers: ["mod"], description: "Zoom to 100%", category: "view", scope: "global" },
  { id: "view.toggleGrid", key: "'", modifiers: ["mod"], description: "Toggle grid overlay", category: "view", scope: "canvas" },
  { id: "view.toggleRulers", key: "r", modifiers: ["mod"], description: "Toggle rulers", category: "view", scope: "canvas" },
  { id: "view.toggleSafeArea", key: "s", modifiers: ["mod", "shift"], description: "Toggle safe-area overlay", category: "view", scope: "canvas" },

  // Layers
  { id: "layers.bringForward", key: "]", description: "Bring layer forward", category: "layers", scope: "selection" },
  { id: "layers.sendBackward", key: "[", description: "Send layer backward", category: "layers", scope: "selection" },
  { id: "layers.bringToFront", key: "]", modifiers: ["mod"], description: "Bring layer to front", category: "layers", scope: "selection" },
  { id: "layers.sendToBack", key: "[", modifiers: ["mod"], description: "Send layer to back", category: "layers", scope: "selection" },
  { id: "layers.toggleLock", key: "l", modifiers: ["mod"], description: "Lock / unlock layer", category: "layers", scope: "selection" },
  { id: "layers.toggleVisible", key: "h", modifiers: ["mod"], description: "Show / hide layer", category: "layers", scope: "selection" },

  // Export
  { id: "export.image", key: "e", modifiers: ["mod"], description: "Export image", category: "export", scope: "global" },

  // General
  { id: "general.cheatSheet", key: "?", description: "Show keyboard shortcuts", category: "general", scope: "global" },
];

export function resolveToolKey(key: string): EditorTool | null {
  const upper = key.toUpperCase();
  return Object.prototype.hasOwnProperty.call(TOOL_KEYS, upper) ? TOOL_KEYS[upper] : null;
}

export function normalizeShortcutCombo(
  binding: Pick<ShortcutBinding, "key" | "modifiers">,
): string {
  const modSet = new Set(binding.modifiers ?? []);
  const orderedMods = MODIFIER_ORDER.filter((m) => modSet.has(m));
  const normalizedKey = binding.key.length === 1 ? binding.key.toLowerCase() : binding.key.toLowerCase();
  return [...orderedMods, normalizedKey].join("+");
}

function scopesOverlap(a: ShortcutScope = "global", b: ShortcutScope = "global"): boolean {
  return a === "global" || b === "global" || a === b;
}

export function detectShortcutConflicts(
  bindings: ReadonlyArray<ShortcutBinding>,
): ShortcutConflict[] {
  const conflicts: ShortcutConflict[] = [];
  const seen = new Map<string, ShortcutBinding[]>();

  for (const binding of bindings) {
    const combo = normalizeShortcutCombo(binding);
    const existing = seen.get(combo);
    if (!existing) {
      seen.set(combo, [binding]);
      continue;
    }

    for (const prev of existing) {
      if (scopesOverlap(prev.scope, binding.scope)) {
        const scopeA = prev.scope ?? "global";
        const scopeB = binding.scope ?? "global";
        conflicts.push({
          combo,
          bindings: [prev, binding],
          reason: `Duplicate shortcut "${combo}" shared by "${prev.id}" (${scopeA}) and "${binding.id}" (${scopeB})`,
        });
      }
    }
    existing.push(binding);
  }

  return conflicts;
}

export function groupShortcutsForCheatSheet(
  bindings: ReadonlyArray<ShortcutBinding> = DEFAULT_SHORTCUTS,
): ShortcutCheatSheetGroup[] {
  const buckets = new Map<ShortcutCategory, ShortcutBinding[]>();
  for (const binding of bindings) {
    const list = buckets.get(binding.category);
    if (list) {
      list.push(binding);
    } else {
      buckets.set(binding.category, [binding]);
    }
  }

  const groups: ShortcutCheatSheetGroup[] = [];
  for (const { category, label } of CATEGORY_ORDER) {
    const shortcuts = buckets.get(category);
    if (shortcuts && shortcuts.length > 0) {
      groups.push({ category, label, shortcuts });
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Zoom & Pan Viewport Math
// ---------------------------------------------------------------------------

export interface ViewportState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Size2D {
  width: number;
  height: number;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export function clampZoom(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  if (Number.isNaN(zoom)) return 1;
  if (zoom < min) return min;
  if (zoom > max) return max;
  return zoom;
}

export function computeFitZoom(
  canvasSize: Size2D,
  viewportSize: Size2D,
  padding = 32,
): number {
  const availableW = viewportSize.width - padding * 2;
  const availableH = viewportSize.height - padding * 2;
  if (
    canvasSize.width <= 0 ||
    canvasSize.height <= 0 ||
    availableW <= 0 ||
    availableH <= 0
  ) {
    return 1;
  }
  const scale = Math.min(availableW / canvasSize.width, availableH / canvasSize.height);
  return clampZoom(scale);
}

export function screenToCanvas(screenPoint: Point2D, viewport: ViewportState): Point2D {
  const zoom = viewport.zoom || 1;
  return {
    x: (screenPoint.x - viewport.panX) / zoom,
    y: (screenPoint.y - viewport.panY) / zoom,
  };
}

export function canvasToScreen(canvasPoint: Point2D, viewport: ViewportState): Point2D {
  return {
    x: canvasPoint.x * viewport.zoom + viewport.panX,
    y: canvasPoint.y * viewport.zoom + viewport.panY,
  };
}

export function zoomAroundPoint(
  viewport: ViewportState,
  screenPoint: Point2D,
  nextZoom: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
): ViewportState {
  const targetZoom = clampZoom(nextZoom, min, max);
  const anchorCanvas = screenToCanvas(screenPoint, viewport);
  return {
    zoom: targetZoom,
    panX: screenPoint.x - anchorCanvas.x * targetZoom,
    panY: screenPoint.y - anchorCanvas.y * targetZoom,
  };
}

export function panViewport(viewport: ViewportState, dx: number, dy: number): ViewportState {
  return {
    zoom: viewport.zoom,
    panX: viewport.panX + dx,
    panY: viewport.panY + dy,
  };
}

// ---------------------------------------------------------------------------
// Ruler Ticks, Grid Lines & Safe-Area Calculator
// ---------------------------------------------------------------------------

export interface RulerTick {
  position: number;
  screenPosition: number;
  major: boolean;
  label?: string;
}

export interface GridLine {
  orientation: "vertical" | "horizontal";
  position: number;
  major: boolean;
}

export type SocialSafeAreaPreset =
  | "none"
  | "instagram-square"
  | "instagram-story"
  | "tiktok"
  | "youtube-thumb";

const NICE_MAJOR_STEPS = [
  1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000,
];

function chooseMajorStep(zoom: number, minMajorSpacingPx: number): number {
  const targetCanvasStep = minMajorSpacingPx / zoom;
  for (const step of NICE_MAJOR_STEPS) {
    if (step >= targetCanvasStep) return step;
  }
  const pow = Math.pow(10, Math.ceil(Math.log10(targetCanvasStep)));
  return pow;
}

function chooseMinorSubdivisions(majorStep: number, zoom: number, minMinorSpacingPx: number): number {
  const candidates = [10, 5, 4, 2, 1];
  for (const divs of candidates) {
    if ((majorStep / divs) * zoom >= minMinorSpacingPx) {
      return divs;
    }
  }
  return 1;
}

export function computeRulerTicks(
  axisLengthPx: number,
  zoom: number,
  panOffset: number,
  minMinorSpacingPx = 10,
): RulerTick[] {
  if (axisLengthPx <= 0 || zoom <= 0) return [];

  const majorStep = chooseMajorStep(zoom, Math.max(minMinorSpacingPx * 5, 50));
  const subdivisions = chooseMinorSubdivisions(majorStep, zoom, minMinorSpacingPx);
  const minorStep = majorStep / subdivisions;

  const startCanvas = -panOffset / zoom;
  const endCanvas = (axisLengthPx - panOffset) / zoom;

  const firstIndex = Math.floor(startCanvas / minorStep);
  const lastIndex = Math.ceil(endCanvas / minorStep);

  const ticks: RulerTick[] = [];
  for (let i = firstIndex; i <= lastIndex; i++) {
    const position = Math.round(i * minorStep * 1000) / 1000;
    const screenPosition = position * zoom + panOffset;
    if (screenPosition < -0.001 || screenPosition > axisLengthPx + 0.001) {
      continue;
    }
    const major = ((i % subdivisions) + subdivisions) % subdivisions === 0;
    ticks.push({
      position,
      screenPosition,
      major,
      ...(major ? { label: String(Math.round(position * 100) / 100) } : {}),
    });
  }

  return ticks;
}

export function computeGridLines(
  canvasSize: Size2D,
  spacing: number,
  majorEvery = 4,
): GridLine[] {
  if (spacing <= 0 || canvasSize.width <= 0 || canvasSize.height <= 0) {
    return [];
  }
  const safeMajorEvery = majorEvery > 0 ? majorEvery : 1;
  const lines: GridLine[] = [];

  for (let i = 0; i * spacing <= canvasSize.width; i++) {
    lines.push({
      orientation: "vertical",
      position: i * spacing,
      major: i % safeMajorEvery === 0,
    });
  }

  for (let i = 0; i * spacing <= canvasSize.height; i++) {
    lines.push({
      orientation: "horizontal",
      position: i * spacing,
      major: i % safeMajorEvery === 0,
    });
  }

  return lines;
}

const SAFE_AREA_INSETS: Readonly<
  Record<SocialSafeAreaPreset, { top: number; right: number; bottom: number; left: number }>
> = {
  none: { top: 0, right: 0, bottom: 0, left: 0 },
  "instagram-square": { top: 0.08, right: 0.08, bottom: 0.08, left: 0.08 },
  "instagram-story": { top: 0.14, right: 0.06, bottom: 0.2, left: 0.06 },
  tiktok: { top: 0.12, right: 0.16, bottom: 0.22, left: 0.06 },
  "youtube-thumb": { top: 0.08, right: 0.06, bottom: 0.14, left: 0.06 },
};

export function computeSafeAreaRect(
  canvasSize: Size2D,
  preset: SocialSafeAreaPreset,
): Rect2D {
  const inset = SAFE_AREA_INSETS[preset];
  const x = canvasSize.width * inset.left;
  const y = canvasSize.height * inset.top;
  const right = canvasSize.width * inset.right;
  const bottom = canvasSize.height * inset.bottom;
  const width = Math.max(0, canvasSize.width - x - right);
  const height = Math.max(0, canvasSize.height - y - bottom);
  return { x, y, width, height };
}

// ---------------------------------------------------------------------------
// Smart Alignment Guides, Equal-Spacing Hints & Align / Distribute Commands
// ---------------------------------------------------------------------------

export interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SnapGuideKind =
  | "canvas-edge"
  | "canvas-center"
  | "box-edge"
  | "box-center";

export interface SnapGuideLine {
  axis: "x" | "y";
  position: number;
  kind: SnapGuideKind;
  sourceId?: string;
}

export interface SnapGuidesResult {
  x: number;
  y: number;
  dx: number;
  dy: number;
  guides: SnapGuideLine[];
}

export interface EqualSpacingHint {
  axis: "x" | "y";
  gap: number;
  start: number;
  end: number;
  between: [string, string];
}

export type AlignMode =
  | "left"
  | "center-x"
  | "right"
  | "top"
  | "center-y"
  | "bottom";

export type DistributeAxis = "horizontal" | "vertical";

interface AxisTarget {
  position: number;
  kind: SnapGuideKind;
  sourceId?: string;
}

export function findSnapGuides(
  movingBox: Box,
  otherBoxes: ReadonlyArray<Box>,
  canvasSize: Size2D,
  threshold = 6,
): SnapGuidesResult {
  const xTargets: AxisTarget[] = [
    { position: 0, kind: "canvas-edge" },
    { position: canvasSize.width / 2, kind: "canvas-center" },
    { position: canvasSize.width, kind: "canvas-edge" },
  ];
  const yTargets: AxisTarget[] = [
    { position: 0, kind: "canvas-edge" },
    { position: canvasSize.height / 2, kind: "canvas-center" },
    { position: canvasSize.height, kind: "canvas-edge" },
  ];

  for (const box of otherBoxes) {
    if (box.id === movingBox.id) continue;
    xTargets.push(
      { position: box.x, kind: "box-edge", sourceId: box.id },
      { position: box.x + box.width / 2, kind: "box-center", sourceId: box.id },
      { position: box.x + box.width, kind: "box-edge", sourceId: box.id },
    );
    yTargets.push(
      { position: box.y, kind: "box-edge", sourceId: box.id },
      { position: box.y + box.height / 2, kind: "box-center", sourceId: box.id },
      { position: box.y + box.height, kind: "box-edge", sourceId: box.id },
    );
  }

  const movingXAnchors = [0, movingBox.width / 2, movingBox.width];
  const movingYAnchors = [0, movingBox.height / 2, movingBox.height];

  let bestDx = 0;
  let bestXDist = Infinity;
  let bestXPos: number | null = null;
  for (const anchor of movingXAnchors) {
    const current = movingBox.x + anchor;
    for (const target of xTargets) {
      const delta = target.position - current;
      const dist = Math.abs(delta);
      if (dist <= threshold && dist < bestXDist) {
        bestXDist = dist;
        bestDx = delta;
        bestXPos = target.position;
      }
    }
  }

  let bestDy = 0;
  let bestYDist = Infinity;
  let bestYPos: number | null = null;
  for (const anchor of movingYAnchors) {
    const current = movingBox.y + anchor;
    for (const target of yTargets) {
      const delta = target.position - current;
      const dist = Math.abs(delta);
      if (dist <= threshold && dist < bestYDist) {
        bestYDist = dist;
        bestDy = delta;
        bestYPos = target.position;
      }
    }
  }

  const guides: SnapGuideLine[] = [];
  if (bestXPos !== null) {
    const seen = new Set<string>();
    for (const target of xTargets) {
      if (Math.abs(target.position - bestXPos) <= 0.001) {
        const key = `${target.kind}:${target.sourceId ?? ""}`;
        if (!seen.has(key)) {
          seen.add(key);
          guides.push({
            axis: "x",
            position: target.position,
            kind: target.kind,
            ...(target.sourceId !== undefined ? { sourceId: target.sourceId } : {}),
          });
        }
      }
    }
  }

  if (bestYPos !== null) {
    const seen = new Set<string>();
    for (const target of yTargets) {
      if (Math.abs(target.position - bestYPos) <= 0.001) {
        const key = `${target.kind}:${target.sourceId ?? ""}`;
        if (!seen.has(key)) {
          seen.add(key);
          guides.push({
            axis: "y",
            position: target.position,
            kind: target.kind,
            ...(target.sourceId !== undefined ? { sourceId: target.sourceId } : {}),
          });
        }
      }
    }
  }

  return {
    x: movingBox.x + bestDx,
    y: movingBox.y + bestDy,
    dx: bestDx,
    dy: bestDy,
    guides,
  };
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function findEqualSpacingHints(
  movingBox: Box,
  otherBoxes: ReadonlyArray<Box>,
  tolerance = 4,
): EqualSpacingHint[] {
  const hints: EqualSpacingHint[] = [];

  // Horizontal equal spacing (boxes that vertically overlap the moving box)
  const hBoxes = [
    movingBox,
    ...otherBoxes.filter(
      (b) =>
        b.id !== movingBox.id &&
        rangesOverlap(movingBox.y, movingBox.y + movingBox.height, b.y, b.y + b.height),
    ),
  ].sort((a, b) => a.x - b.x);

  const hGaps: EqualSpacingHint[] = [];
  for (let i = 0; i < hBoxes.length - 1; i++) {
    const left = hBoxes[i];
    const right = hBoxes[i + 1];
    const start = left.x + left.width;
    const end = right.x;
    const gap = end - start;
    if (gap > 0) {
      hGaps.push({ axis: "x", gap, start, end, between: [left.id, right.id] });
    }
  }

  for (let i = 0; i < hGaps.length - 1; i++) {
    const a = hGaps[i];
    const b = hGaps[i + 1];
    if (
      Math.abs(a.gap - b.gap) <= tolerance &&
      (a.between.includes(movingBox.id) || b.between.includes(movingBox.id))
    ) {
      if (!hints.some((h) => h.axis === "x" && h.between[0] === a.between[0] && h.between[1] === a.between[1])) {
        hints.push(a);
      }
      if (!hints.some((h) => h.axis === "x" && h.between[0] === b.between[0] && h.between[1] === b.between[1])) {
        hints.push(b);
      }
    }
  }

  // Vertical equal spacing (boxes that horizontally overlap the moving box)
  const vBoxes = [
    movingBox,
    ...otherBoxes.filter(
      (b) =>
        b.id !== movingBox.id &&
        rangesOverlap(movingBox.x, movingBox.x + movingBox.width, b.x, b.x + b.width),
    ),
  ].sort((a, b) => a.y - b.y);

  const vGaps: EqualSpacingHint[] = [];
  for (let i = 0; i < vBoxes.length - 1; i++) {
    const top = vBoxes[i];
    const bottom = vBoxes[i + 1];
    const start = top.y + top.height;
    const end = bottom.y;
    const gap = end - start;
    if (gap > 0) {
      vGaps.push({ axis: "y", gap, start, end, between: [top.id, bottom.id] });
    }
  }

  for (let i = 0; i < vGaps.length - 1; i++) {
    const a = vGaps[i];
    const b = vGaps[i + 1];
    if (
      Math.abs(a.gap - b.gap) <= tolerance &&
      (a.between.includes(movingBox.id) || b.between.includes(movingBox.id))
    ) {
      if (!hints.some((h) => h.axis === "y" && h.between[0] === a.between[0] && h.between[1] === a.between[1])) {
        hints.push(a);
      }
      if (!hints.some((h) => h.axis === "y" && h.between[0] === b.between[0] && h.between[1] === b.between[1])) {
        hints.push(b);
      }
    }
  }

  return hints;
}

export function alignBoxes(
  boxes: ReadonlyArray<Box>,
  mode: AlignMode,
  referenceRect?: Rect2D,
): Box[] {
  if (boxes.length === 0) return [];
  if (boxes.length === 1 && !referenceRect) return [{ ...boxes[0] }];

  const bounds: Rect2D = referenceRect
    ? referenceRect
    : (() => {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const b of boxes) {
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          maxX = Math.max(maxX, b.x + b.width);
          maxY = Math.max(maxY, b.y + b.height);
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
      })();

  return boxes.map((box) => {
    switch (mode) {
      case "left":
        return { ...box, x: bounds.x };
      case "center-x":
        return { ...box, x: bounds.x + (bounds.width - box.width) / 2 };
      case "right":
        return { ...box, x: bounds.x + bounds.width - box.width };
      case "top":
        return { ...box, y: bounds.y };
      case "center-y":
        return { ...box, y: bounds.y + (bounds.height - box.height) / 2 };
      case "bottom":
        return { ...box, y: bounds.y + bounds.height - box.height };
    }
  });
}

export function distributeBoxes(
  boxes: ReadonlyArray<Box>,
  axis: DistributeAxis,
): Box[] {
  if (boxes.length <= 2) {
    return boxes.map((b) => ({ ...b }));
  }

  const indexed = boxes.map((box, index) => ({ box, index }));
  if (axis === "horizontal") {
    indexed.sort((a, b) => a.box.x - b.box.x);
    const first = indexed[0].box;
    const last = indexed[indexed.length - 1].box;
    const totalSpan = last.x + last.width - first.x;
    const totalBoxSize = indexed.reduce((sum, item) => sum + item.box.width, 0);
    const gap = (totalSpan - totalBoxSize) / (indexed.length - 1);

    const result = new Array<Box>(boxes.length);
    let cursor = first.x;
    for (const item of indexed) {
      result[item.index] = { ...item.box, x: cursor };
      cursor += item.box.width + gap;
    }
    return result;
  }

  indexed.sort((a, b) => a.box.y - b.box.y);
  const first = indexed[0].box;
  const last = indexed[indexed.length - 1].box;
  const totalSpan = last.y + last.height - first.y;
  const totalBoxSize = indexed.reduce((sum, item) => sum + item.box.height, 0);
  const gap = (totalSpan - totalBoxSize) / (indexed.length - 1);

  const result = new Array<Box>(boxes.length);
  let cursor = first.y;
  for (const item of indexed) {
    result[item.index] = { ...item.box, y: cursor };
    cursor += item.box.height + gap;
  }
  return result;
}
