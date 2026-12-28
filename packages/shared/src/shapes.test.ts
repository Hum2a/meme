import { describe, expect, it } from "vitest";
import {
  buildPolygonPoints,
  buildShapeSvg,
  buildVignetteOverlaySvg,
  type ShapeKind,
} from "./shapes";
import { isSvgContentSafe } from "./text-security";

const ALL_SHAPES: ShapeKind[] = [
  "rect",
  "rounded-rect",
  "circle",
  "triangle",
  "polygon",
  "star",
];

function countPoints(points: string): number {
  return points
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

describe("buildPolygonPoints (PRJ-4574)", () => {
  it("returns one vertex per side for regular polygons", () => {
    for (const sides of [3, 4, 5, 6, 8]) {
      const points = buildPolygonPoints({
        sides,
        cx: 50,
        cy: 50,
        outerRadius: 40,
      });
      expect(countPoints(points)).toBe(sides);
    }
  });

  it("returns 2 * sides alternating vertices for stars when innerRadius is provided", () => {
    const points = buildPolygonPoints({
      sides: 5,
      cx: 100,
      cy: 100,
      outerRadius: 80,
      innerRadius: 35,
    });
    const pairs = points
      .trim()
      .split(/\s+/)
      .map((pair) => {
        const [x, y] = pair.split(",").map(Number);
        return Math.hypot((x ?? 0) - 100, (y ?? 0) - 100);
      });

    expect(pairs).toHaveLength(10);
    for (let i = 0; i < pairs.length; i++) {
      const expected = i % 2 === 0 ? 80 : 35;
      expect(pairs[i]).toBeCloseTo(expected, 1);
    }
  });

  it("clamps invalid sides below 3 to a triangle", () => {
    const points = buildPolygonPoints({
      sides: 1,
      cx: 50,
      cy: 50,
      outerRadius: 30,
    });
    expect(countPoints(points)).toBe(3);
  });
});

describe("buildShapeSvg (PRJ-4574 / PRJ-4575)", () => {
  it("generates safe inline SVG markup for all 6 shape kinds", () => {
    for (const kind of ALL_SHAPES) {
      const svg = buildShapeSvg({
        kind,
        width: 120,
        height: 120,
      });

      expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('viewBox="0 0 120 120"');
      expect(svg).toContain(`data-shape="${kind}"`);
      expect(svg).toMatch(/<\/svg>$/);

      expect(isSvgContentSafe(svg)).toEqual({ safe: true, reasons: [] });
      expect(svg).not.toMatch(/<script\b/i);
      expect(svg).not.toMatch(/\bon[a-z]+\s*=/i);
      expect(svg).not.toMatch(/\b(?:xlink:)?href\s*=/i);
      expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(
        /https?:\/\//i
      );
    }
  });

  it("emits the expected SVG primitive for each shape kind", () => {
    expect(
      buildShapeSvg({ kind: "rect", width: 100, height: 60 })
    ).toContain("<rect ");
    expect(
      buildShapeSvg({ kind: "rounded-rect", width: 100, height: 60 })
    ).toContain("rx=");
    expect(
      buildShapeSvg({ kind: "circle", width: 100, height: 100 })
    ).toContain("<circle ");
    expect(
      buildShapeSvg({ kind: "triangle", width: 100, height: 100 })
    ).toContain("<polygon ");
    expect(
      buildShapeSvg({ kind: "polygon", width: 100, height: 100 })
    ).toContain("<polygon ");
    expect(
      buildShapeSvg({ kind: "star", width: 100, height: 100 })
    ).toContain("<polygon ");
  });

  it("applies valid custom colors and sanitizes unsafe color injection", () => {
    const custom = buildShapeSvg({
      kind: "rect",
      width: 100,
      height: 80,
      fill: "#22c55e",
      stroke: "rgba(15, 23, 42, 0.9)",
      strokeWidth: 4,
    });
    expect(custom).toContain('fill="#22c55e"');
    expect(custom).toContain('stroke="rgba(15, 23, 42, 0.9)"');
    expect(custom).toContain('stroke-width="4"');

    const injected = buildShapeSvg({
      kind: "circle",
      width: 100,
      height: 100,
      fill: '" onload="alert(1)',
      stroke: "javascript:alert(2)",
    });
    expect(injected).toContain('fill="#3b82f6"');
    expect(injected).toContain('stroke="#111827"');
    expect(isSvgContentSafe(injected)).toEqual({ safe: true, reasons: [] });
  });
});

describe("buildVignetteOverlaySvg (PRJ-4577)", () => {
  it("uses default intensity of 0.65 and passes SVG safety check", () => {
    const svg = buildVignetteOverlaySvg({ width: 1080, height: 1080 });
    expect(svg).toContain('viewBox="0 0 1080 1080"');
    expect(svg).toContain("<radialGradient ");
    expect(svg).toContain('data-intensity="0.65"');
    expect(svg).toContain('stop-opacity="0.65"');
    expect(isSvgContentSafe(svg)).toEqual({ safe: true, reasons: [] });
  });

  it("clamps intensity to [0, 1] and handles non-finite values", () => {
    const tooHigh = buildVignetteOverlaySvg({
      width: 640,
      height: 360,
      intensity: 1.8,
    });
    const tooLow = buildVignetteOverlaySvg({
      width: 640,
      height: 360,
      intensity: -0.4,
    });
    const nanVal = buildVignetteOverlaySvg({
      width: 640,
      height: 360,
      intensity: Number.NaN,
    });

    expect(tooHigh).toContain('stop-opacity="1"');
    expect(tooHigh).toContain('data-intensity="1"');
    expect(tooLow).toContain('stop-opacity="0"');
    expect(tooLow).toContain('data-intensity="0"');
    expect(nanVal).toContain('stop-opacity="0.65"');
    expect(isSvgContentSafe(tooHigh)).toEqual({ safe: true, reasons: [] });
    expect(isSvgContentSafe(tooLow)).toEqual({ safe: true, reasons: [] });
    expect(isSvgContentSafe(nanVal)).toEqual({ safe: true, reasons: [] });
  });
});
