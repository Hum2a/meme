import { describe, expect, it } from "vitest";
import {
  BRUSH_DEFAULTS,
  buildArrowHeadPoints,
  simplifyStrokePoints,
  smoothStrokePoints,
  type BrushStyle,
  type StrokePoint,
} from "./drawing";

describe("BRUSH_DEFAULTS (PRJ-4568, PRJ-4569, PRJ-4570)", () => {
  it("defines defaults for all four brush styles", () => {
    const styles: BrushStyle[] = ["pen", "marker", "highlighter", "eraser"];
    for (const style of styles) {
      const cfg = BRUSH_DEFAULTS[style];
      expect(cfg.width).toBeGreaterThan(0);
      expect(cfg.opacity).toBeGreaterThan(0);
      expect(cfg.opacity).toBeLessThanOrEqual(1);
    }
  });

  it("gives highlighter lower default opacity and wider width than pen and marker", () => {
    expect(BRUSH_DEFAULTS.highlighter.opacity).toBeLessThan(BRUSH_DEFAULTS.pen.opacity);
    expect(BRUSH_DEFAULTS.highlighter.opacity).toBeLessThan(BRUSH_DEFAULTS.marker.opacity);
    expect(BRUSH_DEFAULTS.highlighter.width).toBeGreaterThan(BRUSH_DEFAULTS.pen.width);
    expect(BRUSH_DEFAULTS.highlighter.width).toBeGreaterThan(BRUSH_DEFAULTS.marker.width);
  });

  it("uses destination-out compositing for eraser", () => {
    expect(BRUSH_DEFAULTS.eraser.compositeOperation).toBe("destination-out");
    expect(BRUSH_DEFAULTS.pen.compositeOperation).toBe("source-over");
    expect(BRUSH_DEFAULTS.marker.compositeOperation).toBe("source-over");
    expect(BRUSH_DEFAULTS.highlighter.compositeOperation).toBe("source-over");
  });
});

describe("smoothStrokePoints (PRJ-4568)", () => {
  it("preserves exact first and last endpoints across multiple iterations", () => {
    const input: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 40 },
      { x: 20, y: 0 },
      { x: 30, y: 40 },
      { x: 40, y: 10 },
    ];

    const smoothed1 = smoothStrokePoints(input, 1);
    const smoothed3 = smoothStrokePoints(input, 3);

    expect(smoothed1).toHaveLength(input.length);
    expect(smoothed1[0]).toEqual(input[0]);
    expect(smoothed1[smoothed1.length - 1]).toEqual(input[input.length - 1]);

    expect(smoothed3).toHaveLength(input.length);
    expect(smoothed3[0]).toEqual(input[0]);
    expect(smoothed3[smoothed3.length - 1]).toEqual(input[input.length - 1]);
  });

  it("reduces sharp zig-zag deviation for interior points", () => {
    const input: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 20, y: 0 },
    ];

    const smoothed = smoothStrokePoints(input);
    expect(smoothed[1]!.y).toBeCloseTo(10, 6);
    expect(smoothed[1]!.x).toBeCloseTo(10, 6);
  });

  it("returns cloned points without mutating input for short paths or zero iterations", () => {
    const twoPoints: StrokePoint[] = [
      { x: 1, y: 2 },
      { x: 5, y: 6 },
    ];
    const cloned = smoothStrokePoints(twoPoints, 4);
    expect(cloned).toEqual(twoPoints);
    expect(cloned).not.toBe(twoPoints);
    expect(cloned[0]).not.toBe(twoPoints[0]);

    const zeroIter = smoothStrokePoints(
      [
        { x: 0, y: 0 },
        { x: 5, y: 10 },
        { x: 10, y: 0 },
      ],
      0
    );
    expect(zeroIter[1]).toEqual({ x: 5, y: 10 });
  });
});

describe("simplifyStrokePoints (PRJ-4573)", () => {
  it("removes collinear interior points while preserving endpoints", () => {
    const line: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 10 },
      { x: 15, y: 15 },
      { x: 20, y: 20 },
    ];

    const simplified = simplifyStrokePoints(line, 0.5);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 20 },
    ]);
  });

  it("retains significant corners that exceed epsilon", () => {
    const corner: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0.2 },
      { x: 10, y: 0 },
      { x: 10, y: 20 },
      { x: 10, y: 40 },
    ];

    const simplified = simplifyStrokePoints(corner, 1.5);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 40 },
    ]);
  });

  it("handles degenerate repeated points and epsilon = 0", () => {
    const repeated: StrokePoint[] = [
      { x: 10, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 10 },
    ];
    expect(simplifyStrokePoints(repeated, 1)).toEqual([
      { x: 10, y: 10 },
      { x: 10, y: 10 },
    ]);

    const pts: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 0 },
    ];
    expect(simplifyStrokePoints(pts, 0)).toEqual(pts);
  });
});

describe("buildArrowHeadPoints (PRJ-4571)", () => {
  it("computes symmetric wing points pointing backward from a horizontal arrow", () => {
    const [left, right] = buildArrowHeadPoints({
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 0,
      headLength: 20,
      spreadRad: Math.PI / 6,
    });

    expect(left.x).toBeLessThan(100);
    expect(right.x).toBeLessThan(100);
    expect(left.x).toBeCloseTo(right.x, 6);
    expect(left.y).toBeCloseTo(-right.y, 6);

    const distLeft = Math.hypot(left.x - 100, left.y - 0);
    const distRight = Math.hypot(right.x - 100, right.y - 0);
    expect(distLeft).toBeCloseTo(20, 6);
    expect(distRight).toBeCloseTo(20, 6);
  });

  it("uses default headLength of 14 and spreadRad of PI/6", () => {
    const [left, right] = buildArrowHeadPoints({
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 50,
    });

    expect(Math.hypot(left.x - 0, left.y - 50)).toBeCloseTo(14, 6);
    expect(Math.hypot(right.x - 0, right.y - 50)).toBeCloseTo(14, 6);
    expect(left.y).toBeLessThan(50);
    expect(right.y).toBeLessThan(50);
    expect(left.x).toBeCloseTo(-7, 6);
    expect(right.x).toBeCloseTo(7, 6);
  });
});
