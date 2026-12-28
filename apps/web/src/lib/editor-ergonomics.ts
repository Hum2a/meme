/**
 * Pure TypeScript helpers for editor ergonomics, touch gestures,
 * screen-reader announcements, working-copy downscaling, and render performance.
 *
 * Tickets: PRJ-4612, PRJ-4613, PRJ-4614, PRJ-4649, PRJ-4650, PRJ-4651, PRJ-4653, PRJ-4654.
 * Zero DOM dependencies.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function midpoint(a: Point2D, b: Point2D): Point2D {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncateText(value: string, maxLength: number): { text: string; truncated: boolean } {
  if (!Number.isFinite(maxLength) || maxLength <= 0 || value.length <= maxLength) {
    return { text: value, truncated: false };
  }
  if (maxLength === 1) {
    return { text: "…", truncated: true };
  }
  return {
    text: `${value.slice(0, maxLength - 1).trimEnd()}…`,
    truncated: true,
  };
}

/* -------------------------------------------------------------------------- */
/* 1. Two-finger pinch-zoom & pan gesture calculator                          */
/* -------------------------------------------------------------------------- */

export const DEFAULT_MIN_ZOOM = 0.25;
export const DEFAULT_MAX_ZOOM = 8;
const PINCH_EPSILON = 1e-6;

export interface PinchGestureInput {
  startPoints: readonly [Point2D, Point2D];
  currentPoints: readonly [Point2D, Point2D];
  startZoom: number;
  startPan: Point2D;
  minZoom?: number;
  maxZoom?: number;
  panBounds?: Bounds2D;
}

export interface PinchGestureResult {
  zoom: number;
  scaleFactor: number;
  pan: Point2D;
  panDelta: Point2D;
  startMidpoint: Point2D;
  currentMidpoint: Point2D;
  rotationDeltaDeg: number;
  isDegenerate: boolean;
}

function isFinitePoint(p: Point2D): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/**
 * Compute zoom, pan, midpoint delta, and rotation delta for a two-finger
 * pinch-zoom gesture while keeping zoom anchored at the gesture midpoint.
 */
export function computePinchGesture(input: PinchGestureInput): PinchGestureResult {
  const minZoom =
    Number.isFinite(input.minZoom) && (input.minZoom as number) > 0
      ? (input.minZoom as number)
      : DEFAULT_MIN_ZOOM;
  const maxZoom =
    Number.isFinite(input.maxZoom) && (input.maxZoom as number) >= minZoom
      ? (input.maxZoom as number)
      : Math.max(minZoom, DEFAULT_MAX_ZOOM);
  const safeStartZoom =
    Number.isFinite(input.startZoom) && input.startZoom > 0
      ? clamp(input.startZoom, minZoom, maxZoom)
      : 1;
  const safeStartPan: Point2D = isFinitePoint(input.startPan)
    ? { x: input.startPan.x, y: input.startPan.y }
    : { x: 0, y: 0 };

  const [s0, s1] = input.startPoints;
  const [c0, c1] = input.currentPoints;

  if (!isFinitePoint(s0) || !isFinitePoint(s1) || !isFinitePoint(c0) || !isFinitePoint(c1)) {
    return {
      zoom: safeStartZoom,
      scaleFactor: 1,
      pan: safeStartPan,
      panDelta: { x: 0, y: 0 },
      startMidpoint: { x: 0, y: 0 },
      currentMidpoint: { x: 0, y: 0 },
      rotationDeltaDeg: 0,
      isDegenerate: true,
    };
  }

  const startMid = midpoint(s0, s1);
  const currentMid = midpoint(c0, c1);
  const panDelta: Point2D = {
    x: currentMid.x - startMid.x,
    y: currentMid.y - startMid.y,
  };

  const startDistance = distance(s0, s1);
  const currentDistance = distance(c0, c1);

  if (startDistance <= PINCH_EPSILON) {
    const pan = applyPanBounds(
      { x: safeStartPan.x + panDelta.x, y: safeStartPan.y + panDelta.y },
      input.panBounds,
    );
    return {
      zoom: safeStartZoom,
      scaleFactor: 1,
      pan,
      panDelta,
      startMidpoint: startMid,
      currentMidpoint: currentMid,
      rotationDeltaDeg: 0,
      isDegenerate: true,
    };
  }

  const rawScale = currentDistance / startDistance;
  const zoom = clamp(safeStartZoom * rawScale, minZoom, maxZoom);
  const effectiveScale = zoom / safeStartZoom;

  // Keep the canvas coordinate under startMid anchored under currentMid.
  const rawPan: Point2D = {
    x: currentMid.x - (startMid.x - safeStartPan.x) * effectiveScale,
    y: currentMid.y - (startMid.y - safeStartPan.y) * effectiveScale,
  };
  const pan = applyPanBounds(rawPan, input.panBounds);

  const startAngle = Math.atan2(s1.y - s0.y, s1.x - s0.x);
  const currentAngle = Math.atan2(c1.y - c0.y, c1.x - c0.x);
  let rotationDeltaDeg = ((currentAngle - startAngle) * 180) / Math.PI;
  while (rotationDeltaDeg > 180) rotationDeltaDeg -= 360;
  while (rotationDeltaDeg < -180) rotationDeltaDeg += 360;

  return {
    zoom,
    scaleFactor: effectiveScale,
    pan,
    panDelta,
    startMidpoint: startMid,
    currentMidpoint: currentMid,
    rotationDeltaDeg,
    isDegenerate: currentDistance <= PINCH_EPSILON,
  };
}

function applyPanBounds(pan: Point2D, bounds?: Bounds2D): Point2D {
  if (!bounds) return pan;
  return {
    x: Number.isFinite(bounds.minX) && Number.isFinite(bounds.maxX)
      ? clamp(pan.x, bounds.minX, bounds.maxX)
      : pan.x,
    y: Number.isFinite(bounds.minY) && Number.isFinite(bounds.maxY)
      ? clamp(pan.y, bounds.minY, bounds.maxY)
      : pan.y,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Touch transform handle hit-area enlarger                                */
/* -------------------------------------------------------------------------- */

export const MIN_TOUCH_TARGET_PX = 44;

export interface TouchHitBoxOptions {
  /** Minimum accessible touch target size in screen pixels (clamped to >= 44). */
  minSizePx?: number;
  /** Current viewport zoom factor so logical handle rects map to screen px. */
  zoom?: number;
}

export interface TouchHitBoxResult extends Rect {
  padX: number;
  padY: number;
  enlarged: boolean;
  effectiveMinSizePx: number;
}

/**
 * Enlarge a visual transform handle rectangle so its interactive hit box
 * always meets at least a `44px` touch target centered on the handle.
 * When `zoom` is provided, the required logical padding accounts for scaling.
 */
export function computeTouchHitBox(
  rect: Rect,
  options: TouchHitBoxOptions = {},
): TouchHitBoxResult {
  const requestedMin =
    typeof options.minSizePx === "number" && Number.isFinite(options.minSizePx)
      ? options.minSizePx
      : MIN_TOUCH_TARGET_PX;
  const minScreenPx = Math.max(MIN_TOUCH_TARGET_PX, requestedMin);
  const zoom =
    typeof options.zoom === "number" && Number.isFinite(options.zoom) && options.zoom > 0
      ? options.zoom
      : 1;

  const effectiveMinSizePx = minScreenPx / zoom;
  const safeWidth = Number.isFinite(rect.width) ? Math.max(0, rect.width) : 0;
  const safeHeight = Number.isFinite(rect.height) ? Math.max(0, rect.height) : 0;
  const safeX = Number.isFinite(rect.x) ? rect.x : 0;
  const safeY = Number.isFinite(rect.y) ? rect.y : 0;

  const targetWidth = Math.max(safeWidth, effectiveMinSizePx);
  const targetHeight = Math.max(safeHeight, effectiveMinSizePx);
  const padX = (targetWidth - safeWidth) / 2;
  const padY = (targetHeight - safeHeight) / 2;

  return {
    x: safeX - padX,
    y: safeY - padY,
    width: targetWidth,
    height: targetHeight,
    padX,
    padY,
    enlarged: padX > 0 || padY > 0,
    effectiveMinSizePx,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Double-tap & long-press gesture state evaluator                         */
/* -------------------------------------------------------------------------- */

export const DEFAULT_DOUBLE_TAP_DELAY_MS = 300;
export const DEFAULT_DOUBLE_TAP_DISTANCE_PX = 24;
export const DEFAULT_LONG_PRESS_MS = 500;
export const DEFAULT_LONG_PRESS_MOVE_TOLERANCE_PX = 10;

export type TapGestureKind = "tap" | "double-tap" | "long-press" | "drag" | "cancel";

export interface TapRecord {
  point: Point2D;
  endTimeMs: number;
}

export interface TapGestureThresholds {
  doubleTapDelayMs?: number;
  doubleTapDistancePx?: number;
  longPressMs?: number;
  moveTolerancePx?: number;
}

export interface TapGestureInput {
  startPoint: Point2D;
  endPoint: Point2D;
  startTimeMs: number;
  endTimeMs: number;
  cancelled?: boolean;
  previousTap?: TapRecord | null;
  thresholds?: TapGestureThresholds;
}

export interface TapGestureResult {
  kind: TapGestureKind;
  durationMs: number;
  moveDistancePx: number;
  tapCount: number;
  /** Record to feed into the next evaluation's `previousTap` when eligible. */
  nextPreviousTap: TapRecord | null;
}

/**
 * Classify a pointer/touch interaction as `tap`, `double-tap`, `long-press`,
 * `drag`, or `cancel` based on elapsed duration, travel distance, and timing
 * relative to a previous single tap.
 */
export function classifyTapGesture(input: TapGestureInput): TapGestureResult {
  const doubleTapDelayMs = input.thresholds?.doubleTapDelayMs ?? DEFAULT_DOUBLE_TAP_DELAY_MS;
  const doubleTapDistancePx =
    input.thresholds?.doubleTapDistancePx ?? DEFAULT_DOUBLE_TAP_DISTANCE_PX;
  const longPressMs = input.thresholds?.longPressMs ?? DEFAULT_LONG_PRESS_MS;
  const moveTolerancePx =
    input.thresholds?.moveTolerancePx ?? DEFAULT_LONG_PRESS_MOVE_TOLERANCE_PX;

  const durationMs =
    Number.isFinite(input.startTimeMs) && Number.isFinite(input.endTimeMs)
      ? Math.max(0, input.endTimeMs - input.startTimeMs)
      : 0;
  const moveDistancePx =
    isFinitePoint(input.startPoint) && isFinitePoint(input.endPoint)
      ? distance(input.startPoint, input.endPoint)
      : 0;

  if (input.cancelled) {
    return {
      kind: "cancel",
      durationMs,
      moveDistancePx,
      tapCount: 0,
      nextPreviousTap: null,
    };
  }

  if (moveDistancePx > moveTolerancePx) {
    return {
      kind: "drag",
      durationMs,
      moveDistancePx,
      tapCount: 0,
      nextPreviousTap: null,
    };
  }

  if (durationMs >= longPressMs) {
    return {
      kind: "long-press",
      durationMs,
      moveDistancePx,
      tapCount: 1,
      nextPreviousTap: null,
    };
  }

  const prev = input.previousTap;
  if (prev && isFinitePoint(prev.point) && Number.isFinite(prev.endTimeMs)) {
    const gapMs = input.startTimeMs - prev.endTimeMs;
    const prevDist = distance(prev.point, input.startPoint);
    if (gapMs >= 0 && gapMs <= doubleTapDelayMs && prevDist <= doubleTapDistancePx) {
      return {
        kind: "double-tap",
        durationMs,
        moveDistancePx,
        tapCount: 2,
        nextPreviousTap: null,
      };
    }
  }

  return {
    kind: "tap",
    durationMs,
    moveDistancePx,
    tapCount: 1,
    nextPreviousTap: {
      point: { x: input.endPoint.x, y: input.endPoint.y },
      endTimeMs: input.endTimeMs,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Screen-reader announcement formatter & caption-transcript alt builder   */
/* -------------------------------------------------------------------------- */

export type LiveRegionPoliteness = "polite" | "assertive";

export type EditorAnnouncementAction =
  | "layer_added"
  | "layer_deleted"
  | "layer_selected"
  | "layer_moved"
  | "layer_resized"
  | "layer_rotated"
  | "layer_reordered"
  | "layer_visibility"
  | "undo"
  | "redo"
  | "zoom_changed"
  | "export_started"
  | "export_complete"
  | "error"
  | "custom";

export interface EditorAnnouncementInput {
  action: EditorAnnouncementAction;
  label?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotationDeg?: number;
  layerIndex?: number;
  layerCount?: number;
  visible?: boolean;
  zoom?: number;
  message?: string;
  politeness?: LiveRegionPoliteness;
}

export interface EditorAnnouncement {
  message: string;
  politeness: LiveRegionPoliteness;
  role: "status" | "alert";
}

function roundCoord(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
}

/**
 * Format a concise, screen-reader-friendly live-region announcement for
 * common canvas editor actions with appropriate ARIA politeness.
 */
export function formatEditorAnnouncement(
  input: EditorAnnouncementInput,
): EditorAnnouncement {
  const label = input.label ? normalizeWhitespace(input.label) : "Layer";
  let message: string;
  let defaultPoliteness: LiveRegionPoliteness = "polite";

  switch (input.action) {
    case "layer_added":
      message = `Added ${label}.`;
      break;
    case "layer_deleted":
      message = `Deleted ${label}.`;
      break;
    case "layer_selected":
      message =
        typeof input.layerIndex === "number" && typeof input.layerCount === "number"
          ? `Selected ${label}, ${input.layerIndex + 1} of ${input.layerCount}.`
          : `Selected ${label}.`;
      break;
    case "layer_moved":
      message = `Moved ${label} to ${roundCoord(input.x)}, ${roundCoord(input.y)}.`;
      break;
    case "layer_resized":
      message = `Resized ${label} to ${roundCoord(input.width)} by ${roundCoord(input.height)}.`;
      break;
    case "layer_rotated":
      message = `Rotated ${label} to ${roundCoord(input.rotationDeg)} degrees.`;
      break;
    case "layer_reordered":
      message =
        typeof input.layerIndex === "number" && typeof input.layerCount === "number"
          ? `Moved ${label} to position ${input.layerIndex + 1} of ${input.layerCount}.`
          : `Reordered ${label}.`;
      break;
    case "layer_visibility":
      message = input.visible === false ? `Hid ${label}.` : `Showed ${label}.`;
      break;
    case "undo":
      message = input.message ? `Undid: ${normalizeWhitespace(input.message)}.` : "Undid last change.";
      break;
    case "redo":
      message = input.message ? `Redid: ${normalizeWhitespace(input.message)}.` : "Redid change.";
      break;
    case "zoom_changed": {
      const percent =
        typeof input.zoom === "number" && Number.isFinite(input.zoom)
          ? Math.round(input.zoom * 100)
          : 100;
      message = `Zoom set to ${percent}%.`;
      break;
    }
    case "export_started":
      message = `Exporting ${label}…`;
      break;
    case "export_complete":
      message = `Exported ${label}.`;
      break;
    case "error":
      defaultPoliteness = "assertive";
      message = input.message ? normalizeWhitespace(input.message) : "An editor error occurred.";
      break;
    case "custom":
      message = input.message ? normalizeWhitespace(input.message) : label;
      break;
  }

  const politeness = input.politeness ?? defaultPoliteness;
  return {
    message,
    politeness,
    role: politeness === "assertive" ? "alert" : "status",
  };
}

export interface CaptionTranscriptItem {
  text: string;
  region?: string;
  order?: number;
  x?: number;
  y?: number;
}

export interface MemeAltTranscriptInput {
  templateName?: string | null;
  imageDescription?: string | null;
  captions: readonly CaptionTranscriptItem[];
  maxAltLength?: number;
}

export interface MemeAltTranscriptResult {
  altText: string;
  transcript: string;
  captionCount: number;
  truncated: boolean;
}

export const DEFAULT_ALT_TRANSCRIPT_MAX_LENGTH = 250;

function compareCaptions(a: CaptionTranscriptItem, b: CaptionTranscriptItem): number {
  const aHasOrder = typeof a.order === "number" && Number.isFinite(a.order);
  const bHasOrder = typeof b.order === "number" && Number.isFinite(b.order);
  if (aHasOrder && bHasOrder && a.order !== b.order) {
    return (a.order as number) - (b.order as number);
  }
  if (aHasOrder !== bHasOrder) {
    return aHasOrder ? -1 : 1;
  }
  const ay = typeof a.y === "number" && Number.isFinite(a.y) ? a.y : 0;
  const by = typeof b.y === "number" && Number.isFinite(b.y) ? b.y : 0;
  if (ay !== by) return ay - by;
  const ax = typeof a.x === "number" && Number.isFinite(a.x) ? a.x : 0;
  const bx = typeof b.x === "number" && Number.isFinite(b.x) ? b.x : 0;
  return ax - bx;
}

/**
 * Build both a concise `altText` and a complete ordered `transcript`
 * from a meme's template metadata and caption layers.
 */
export function buildMemeAltTranscript(
  input: MemeAltTranscriptInput,
): MemeAltTranscriptResult {
  const maxAltLength = input.maxAltLength ?? DEFAULT_ALT_TRANSCRIPT_MAX_LENGTH;
  const templateName =
    typeof input.templateName === "string" ? normalizeWhitespace(input.templateName) : "";
  const imageDescription =
    typeof input.imageDescription === "string"
      ? normalizeWhitespace(input.imageDescription)
      : "";

  const orderedCaptions = input.captions
    .map((item, idx) => ({ item, idx, cleanText: normalizeWhitespace(item.text ?? "") }))
    .filter((entry) => entry.cleanText.length > 0)
    .sort((a, b) => compareCaptions(a.item, b.item) || a.idx - b.idx);

  const headerParts: string[] = [];
  if (templateName) {
    headerParts.push(`${templateName} meme`);
  } else {
    headerParts.push("Meme image");
  }
  if (imageDescription) {
    headerParts.push(`(${imageDescription})`);
  }
  const header = headerParts.join(" ");

  const captionLines = orderedCaptions.map(({ item, cleanText }, index) => {
    const region =
      typeof item.region === "string" && normalizeWhitespace(item.region).length > 0
        ? normalizeWhitespace(item.region)
        : `Caption ${index + 1}`;
    return `${region}: "${cleanText}"`;
  });

  const transcript =
    captionLines.length > 0 ? `${header}. ${captionLines.join(" ")}` : `${header}.`;
  const { text: altText, truncated } = truncateText(transcript, maxAltLength);

  return {
    altText,
    transcript,
    captionCount: orderedCaptions.length,
    truncated,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Large image working-copy downscale planner                              */
/* -------------------------------------------------------------------------- */

export const DEFAULT_WORKING_COPY_MAX_EDGE = 2048;
export const DEFAULT_WORKING_COPY_MAX_PIXELS = 2048 * 2048;

export interface WorkingCopyPlanInput {
  width: number;
  height: number;
  maxEdge?: number;
  maxPixels?: number;
}

export interface WorkingCopyPlan {
  exportWidth: number;
  exportHeight: number;
  workingWidth: number;
  workingHeight: number;
  scale: number;
  shouldDownscale: boolean;
  pixelReductionRatio: number;
}

/**
 * Plan a downscaled interactive working-copy size that preserves aspect ratio
 * while leaving full-resolution export dimensions untouched.
 * Never upscales images that already fit within the budget.
 */
export function planWorkingCopySize(input: WorkingCopyPlanInput): WorkingCopyPlan {
  const exportWidth = Number.isFinite(input.width) ? Math.max(1, Math.round(input.width)) : 1;
  const exportHeight = Number.isFinite(input.height) ? Math.max(1, Math.round(input.height)) : 1;
  const maxEdge =
    typeof input.maxEdge === "number" && Number.isFinite(input.maxEdge) && input.maxEdge >= 1
      ? input.maxEdge
      : DEFAULT_WORKING_COPY_MAX_EDGE;
  const maxPixels =
    typeof input.maxPixels === "number" && Number.isFinite(input.maxPixels) && input.maxPixels >= 1
      ? input.maxPixels
      : DEFAULT_WORKING_COPY_MAX_PIXELS;

  const edgeScale = Math.min(1, maxEdge / Math.max(exportWidth, exportHeight));
  const totalPixels = exportWidth * exportHeight;
  const pixelScale = totalPixels > maxPixels ? Math.sqrt(maxPixels / totalPixels) : 1;
  const scale = Math.min(edgeScale, pixelScale);

  if (scale >= 1) {
    return {
      exportWidth,
      exportHeight,
      workingWidth: exportWidth,
      workingHeight: exportHeight,
      scale: 1,
      shouldDownscale: false,
      pixelReductionRatio: 0,
    };
  }

  const workingWidth = Math.max(1, Math.round(exportWidth * scale));
  const workingHeight = Math.max(1, Math.round(exportHeight * scale));
  const workingPixels = workingWidth * workingHeight;

  return {
    exportWidth,
    exportHeight,
    workingWidth,
    workingHeight,
    scale,
    shouldDownscale: true,
    pixelReductionRatio: clamp(1 - workingPixels / totalPixels, 0, 1),
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Render-perf frame budget tracker & layer cache key generator            */
/* -------------------------------------------------------------------------- */

export const DEFAULT_FRAME_BUDGET_MS = 16.67;
export const FRAME_BUDGET_WARN_RATIO = 0.85;

export type FrameBudgetStatus = "ok" | "warning" | "over-budget";

export interface FrameBudgetInput {
  frameTimesMs: readonly number[];
  budgetMs?: number;
  warnRatio?: number;
}

export interface FrameBudgetEvaluation {
  sampleCount: number;
  budgetMs: number;
  avgFrameMs: number;
  maxFrameMs: number;
  p95FrameMs: number;
  droppedFrames: number;
  utilizationRatio: number;
  estimatedFps: number;
  status: FrameBudgetStatus;
  shouldDegradeEffects: boolean;
}

/**
 * Evaluate recent render frame durations against a target frame budget
 * (defaults to `16.67ms` for 60 fps) and recommend whether to degrade
 * expensive visual effects.
 */
export function evaluateFrameBudget(input: FrameBudgetInput): FrameBudgetEvaluation {
  const budgetMs =
    typeof input.budgetMs === "number" && Number.isFinite(input.budgetMs) && input.budgetMs > 0
      ? input.budgetMs
      : DEFAULT_FRAME_BUDGET_MS;
  const warnRatio =
    typeof input.warnRatio === "number" &&
    Number.isFinite(input.warnRatio) &&
    input.warnRatio > 0 &&
    input.warnRatio <= 1
      ? input.warnRatio
      : FRAME_BUDGET_WARN_RATIO;

  const validSamples = input.frameTimesMs.filter(
    (ms): ms is number => typeof ms === "number" && Number.isFinite(ms) && ms >= 0,
  );

  if (validSamples.length === 0) {
    return {
      sampleCount: 0,
      budgetMs,
      avgFrameMs: 0,
      maxFrameMs: 0,
      p95FrameMs: 0,
      droppedFrames: 0,
      utilizationRatio: 0,
      estimatedFps: 0,
      status: "ok",
      shouldDegradeEffects: false,
    };
  }

  const sorted = [...validSamples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avgFrameMs = sum / sorted.length;
  const maxFrameMs = sorted[sorted.length - 1];
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  const p95FrameMs = sorted[p95Index];
  const droppedFrames = sorted.filter((ms) => ms > budgetMs).length;
  const utilizationRatio = avgFrameMs / budgetMs;
  const estimatedFps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;

  let status: FrameBudgetStatus = "ok";
  if (p95FrameMs > budgetMs || utilizationRatio > 1) {
    status = "over-budget";
  } else if (utilizationRatio >= warnRatio || p95FrameMs >= budgetMs * warnRatio) {
    status = "warning";
  }

  return {
    sampleCount: sorted.length,
    budgetMs,
    avgFrameMs,
    maxFrameMs,
    p95FrameMs,
    droppedFrames,
    utilizationRatio,
    estimatedFps,
    status,
    shouldDegradeEffects: status === "over-budget",
  };
}

export interface LayerCacheKeyInput {
  id: string;
  type: string;
  version?: number | string;
  width?: number;
  height?: number;
  dpr?: number;
  opacity?: number;
  rotationDeg?: number;
  visible?: boolean;
  blendMode?: string;
  content?: string;
  style?: Readonly<Record<string, string | number | boolean | null | undefined>>;
}

function stableSerializeValue(
  value: string | number | boolean | null | undefined,
): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NaN";
  return JSON.stringify(value);
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Create a deterministic, order-independent cache key for a rendered layer.
 * Any visual property change produces a different key; style object key order
 * does not affect the output.
 */
export function createLayerCacheKey(input: LayerCacheKeyInput): string {
  const styleEntries = input.style
    ? Object.keys(input.style)
        .sort()
        .map((key) => `${key}=${stableSerializeValue(input.style![key])}`)
        .join("&")
    : "";

  const canonical = [
    `id=${stableSerializeValue(input.id)}`,
    `type=${stableSerializeValue(input.type)}`,
    `v=${stableSerializeValue(input.version ?? 0)}`,
    `w=${stableSerializeValue(input.width ?? 0)}`,
    `h=${stableSerializeValue(input.height ?? 0)}`,
    `dpr=${stableSerializeValue(input.dpr ?? 1)}`,
    `op=${stableSerializeValue(input.opacity ?? 1)}`,
    `rot=${stableSerializeValue(input.rotationDeg ?? 0)}`,
    `vis=${stableSerializeValue(input.visible ?? true)}`,
    `blend=${stableSerializeValue(input.blendMode ?? "normal")}`,
    `content=${stableSerializeValue(input.content ?? "")}`,
    `style={${styleEntries}}`,
  ].join("|");

  return `layer:${input.type}:${input.id}:${fnv1aHex(canonical)}`;
}
