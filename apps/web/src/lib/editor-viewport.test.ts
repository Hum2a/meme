import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHORTCUTS,
  MAX_ZOOM,
  MIN_ZOOM,
  TOOL_KEYS,
  alignBoxes,
  canvasToScreen,
  clampZoom,
  computeFitZoom,
  computeGridLines,
  computeRulerTicks,
  computeSafeAreaRect,
  detectShortcutConflicts,
  distributeBoxes,
  findEqualSpacingHints,
  findSnapGuides,
  groupShortcutsForCheatSheet,
  normalizeShortcutCombo,
  panViewport,
  resolveToolKey,
  screenToCanvas,
  zoomAroundPoint,
  type Box,
  type ShortcutBinding,
  type ViewportState,
} from "./editor-viewport";

describe("shortcuts & cheat sheet", () => {
  it("maps single-key tool keys V, T, B, E, R, O", () => {
    expect(TOOL_KEYS).toEqual({
      V: "select",
      T: "text",
      B: "brush",
      E: "eraser",
      R: "rect",
      O: "oval",
    });
    expect(resolveToolKey("v")).toBe("select");
    expect(resolveToolKey("T")).toBe("text");
    expect(resolveToolKey("q")).toBeNull();
  });

  it("has zero conflicts in DEFAULT_SHORTCUTS", () => {
    expect(DEFAULT_SHORTCUTS.length).toBeGreaterThanOrEqual(20);
    expect(detectShortcutConflicts(DEFAULT_SHORTCUTS)).toEqual([]);
  });

  it("normalizes modifier order and key casing", () => {
    expect(normalizeShortcutCombo({ key: "Z", modifiers: ["shift", "mod"] })).toBe("mod+shift+z");
    expect(normalizeShortcutCombo({ key: "z", modifiers: ["mod", "shift"] })).toBe("mod+shift+z");
  });

  it("detects duplicate shortcut conflicts in overlapping scopes", () => {
    const bindings: ShortcutBinding[] = [
      { id: "a", key: "k", modifiers: ["mod"], description: "First", category: "general", scope: "global" },
      { id: "b", key: "K", modifiers: ["mod"], description: "Second", category: "edit", scope: "canvas" },
      { id: "c", key: "x", description: "Canvas X", category: "tools", scope: "canvas" },
      { id: "d", key: "x", description: "Selection X", category: "edit", scope: "selection" },
    ];
    const conflicts = detectShortcutConflicts(bindings);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].combo).toBe("mod+k");
    expect(conflicts[0].bindings.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("groups shortcuts into cheat-sheet categories in display order", () => {
    const groups = groupShortcutsForCheatSheet(DEFAULT_SHORTCUTS);
    expect(groups.length).toBeGreaterThanOrEqual(5);
    expect(groups[0].category).toBe("tools");
    expect(groups[0].shortcuts.map((s) => s.key)).toEqual(["V", "T", "B", "E", "R", "O"]);
    const total = groups.reduce((sum, g) => sum + g.shortcuts.length, 0);
    expect(total).toBe(DEFAULT_SHORTCUTS.length);
  });

  it("omits empty categories when grouping a subset", () => {
    const subset: ShortcutBinding[] = [
      { id: "only", key: "?", description: "Help", category: "general" },
    ];
    const groups = groupShortcutsForCheatSheet(subset);
    expect(groups).toEqual([{ category: "general", label: "General", shortcuts: subset }]);
  });
});

describe("zoom & pan viewport math", () => {
  it("clamps zoom within bounds and handles NaN", () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(clampZoom(0.25, 0.5, 4)).toBe(0.5);
  });

  it("computes fit zoom with padding", () => {
    const fit = computeFitZoom({ width: 1000, height: 1000 }, { width: 564, height: 564 }, 32);
    expect(fit).toBeCloseTo(0.5, 5);
    expect(computeFitZoom({ width: 0, height: 100 }, { width: 500, height: 500 })).toBe(1);
    expect(computeFitZoom({ width: 500, height: 500 }, { width: 40, height: 40 }, 32)).toBe(1);
  });

  it("round-trips screenToCanvas and canvasToScreen", () => {
    const viewport: ViewportState = { zoom: 1.5, panX: 120, panY: -40 };
    const canvasPt = { x: 240, y: 180 };
    const screenPt = canvasToScreen(canvasPt, viewport);
    expect(screenPt).toEqual({ x: 480, y: 230 });
    expect(screenToCanvas(screenPt, viewport)).toEqual(canvasPt);
  });

  it("keeps the canvas point under cursor fixed during zoomAroundPoint", () => {
    const viewport: ViewportState = { zoom: 1, panX: 50, panY: 80 };
    const cursor = { x: 300, y: 220 };
    const before = screenToCanvas(cursor, viewport);
    const next = zoomAroundPoint(viewport, cursor, 2.5);
    const after = screenToCanvas(cursor, next);
    expect(next.zoom).toBe(2.5);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("pans viewport without altering zoom or mutating input", () => {
    const viewport: ViewportState = { zoom: 1.25, panX: 10, panY: -20 };
    const panned = panViewport(viewport, 35, 15);
    expect(panned).toEqual({ zoom: 1.25, panX: 45, panY: -5 });
    expect(viewport).toEqual({ zoom: 1.25, panX: 10, panY: -20 });
  });
});

describe("rulers, grid lines & safe area", () => {
  it("generates ordered ruler ticks with labels on major ticks", () => {
    const ticks = computeRulerTicks(500, 1, 0);
    expect(ticks.length).toBeGreaterThan(10);
    const majorTicks = ticks.filter((t) => t.major);
    expect(majorTicks.length).toBeGreaterThanOrEqual(5);
    for (const tick of majorTicks) {
      expect(tick.label).toBeDefined();
      expect(tick.screenPosition).toBeGreaterThanOrEqual(0);
      expect(tick.screenPosition).toBeLessThanOrEqual(500);
    }
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].position).toBeGreaterThan(ticks[i - 1].position);
    }
  });

  it("returns empty ticks for invalid axis or zoom", () => {
    expect(computeRulerTicks(0, 1, 0)).toEqual([]);
    expect(computeRulerTicks(500, 0, 0)).toEqual([]);
  });

  it("generates vertical and horizontal grid lines with major intervals", () => {
    const lines = computeGridLines({ width: 100, height: 50 }, 25, 2);
    const vertical = lines.filter((l) => l.orientation === "vertical");
    const horizontal = lines.filter((l) => l.orientation === "horizontal");
    expect(vertical.map((l) => l.position)).toEqual([0, 25, 50, 75, 100]);
    expect(vertical.map((l) => l.major)).toEqual([true, false, true, false, true]);
    expect(horizontal.map((l) => l.position)).toEqual([0, 25, 50]);
    expect(computeGridLines({ width: 100, height: 100 }, 0)).toEqual([]);
  });

  it("computes safe-area rectangles for social presets", () => {
    const canvas = { width: 1000, height: 1000 };
    expect(computeSafeAreaRect(canvas, "none")).toEqual({
      x: 0,
      y: 0,
      width: 1000,
      height: 1000,
    });
    expect(computeSafeAreaRect(canvas, "instagram-square")).toEqual({
      x: 80,
      y: 80,
      width: 840,
      height: 840,
    });
    const tiktok = computeSafeAreaRect({ width: 1080, height: 1920 }, "tiktok");
    expect(tiktok.x).toBeCloseTo(1080 * 0.06, 4);
    expect(tiktok.y).toBeCloseTo(1920 * 0.12, 4);
    expect(tiktok.width).toBeCloseTo(1080 * 0.78, 4);
    expect(tiktok.height).toBeCloseTo(1920 * 0.66, 4);
  });
});

describe("smart alignment guides, spacing hints & align/distribute", () => {
  const canvas = { width: 1000, height: 1000 };

  it("snaps moving box center to canvas center", () => {
    const moving: Box = { id: "m", x: 453, y: 447, width: 100, height: 100 };
    const result = findSnapGuides(moving, [], canvas, 6);
    expect(result.x).toBe(450);
    expect(result.y).toBe(450);
    expect(result.dx).toBe(-3);
    expect(result.dy).toBe(3);
    expect(result.guides.some((g) => g.axis === "x" && g.kind === "canvas-center" && g.position === 500)).toBe(true);
    expect(result.guides.some((g) => g.axis === "y" && g.kind === "canvas-center" && g.position === 500)).toBe(true);
  });

  it("snaps moving box edge to another box edge and ignores self", () => {
    const moving: Box = { id: "m", x: 204, y: 100, width: 80, height: 60 };
    const other: Box = { id: "a", x: 200, y: 300, width: 80, height: 60 };
    const result = findSnapGuides(moving, [moving, other], canvas, 6);
    expect(result.x).toBe(200);
    expect(result.guides.some((g) => g.axis === "x" && g.kind === "box-edge" && g.sourceId === "a")).toBe(true);
  });

  it("returns no snap when outside threshold", () => {
    const moving: Box = { id: "m", x: 120, y: 120, width: 100, height: 100 };
    const result = findSnapGuides(moving, [], canvas, 6);
    expect(result.dx).toBe(0);
    expect(result.dy).toBe(0);
    expect(result.guides).toEqual([]);
  });

  it("detects equal horizontal and vertical spacing hints", () => {
    const left: Box = { id: "l", x: 0, y: 100, width: 100, height: 80 };
    const mid: Box = { id: "m", x: 140, y: 100, width: 100, height: 80 };
    const right: Box = { id: "r", x: 282, y: 100, width: 100, height: 80 };
    const hHints = findEqualSpacingHints(mid, [left, right], 4);
    expect(hHints).toHaveLength(2);
    expect(hHints[0]).toEqual({ axis: "x", gap: 40, start: 100, end: 140, between: ["l", "m"] });
    expect(hHints[1]).toEqual({ axis: "x", gap: 42, start: 240, end: 282, between: ["m", "r"] });

    const top: Box = { id: "t", x: 50, y: 0, width: 100, height: 50 };
    const middle: Box = { id: "mv", x: 50, y: 80, width: 100, height: 50 };
    const bottom: Box = { id: "b", x: 50, y: 160, width: 100, height: 50 };
    const vHints = findEqualSpacingHints(middle, [top, bottom], 4);
    expect(vHints).toHaveLength(2);
    expect(vHints[0].axis).toBe("y");
    expect(vHints[0].gap).toBe(30);
    expect(vHints[1].gap).toBe(30);
  });

  it("aligns boxes to selection bounds and optional reference rect", () => {
    const boxes: Box[] = [
      { id: "a", x: 10, y: 20, width: 100, height: 40 },
      { id: "b", x: 60, y: 100, width: 60, height: 80 },
    ];
    expect(alignBoxes(boxes, "left").map((b) => b.x)).toEqual([10, 10]);
    expect(alignBoxes(boxes, "right").map((b) => b.x + b.width)).toEqual([120, 120]);
    expect(alignBoxes(boxes, "center-x").map((b) => b.x + b.width / 2)).toEqual([65, 65]);
    expect(alignBoxes(boxes, "top").map((b) => b.y)).toEqual([20, 20]);
    expect(alignBoxes(boxes, "bottom").map((b) => b.y + b.height)).toEqual([180, 180]);
    expect(alignBoxes(boxes, "center-y").map((b) => b.y + b.height / 2)).toEqual([100, 100]);

    const refAligned = alignBoxes([boxes[0]], "center-x", { x: 0, y: 0, width: 500, height: 500 });
    expect(refAligned[0].x).toBe(200);
    expect(alignBoxes([], "left")).toEqual([]);
  });

  it("distributes boxes evenly along horizontal and vertical axes", () => {
    const hBoxes: Box[] = [
      { id: "c", x: 300, y: 0, width: 50, height: 50 },
      { id: "a", x: 0, y: 0, width: 50, height: 50 },
      { id: "b", x: 40, y: 0, width: 50, height: 50 },
    ];
    const hDist = distributeBoxes(hBoxes, "horizontal");
    // Original order preserved: c, a, b
    expect(hDist[0].x).toBe(300);
    expect(hDist[1].x).toBe(0);
    expect(hDist[2].x).toBe(150);

    const vBoxes: Box[] = [
      { id: "1", x: 0, y: 0, width: 40, height: 20 },
      { id: "2", x: 0, y: 10, width: 40, height: 20 },
      { id: "3", x: 0, y: 100, width: 40, height: 20 },
    ];
    const vDist = distributeBoxes(vBoxes, "vertical");
    expect(vDist.map((b) => b.y)).toEqual([0, 50, 100]);

    const twoBoxes = vBoxes.slice(0, 2);
    expect(distributeBoxes(twoBoxes, "horizontal")).toEqual(twoBoxes);
  });
});
