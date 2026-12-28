import { describe, expect, it } from "vitest";
import {
  PANEL_BORDER_STYLES,
  computePanelRects,
  type PanelLayoutId,
  type PanelRect,
} from "./panel-layouts";

const ALL_LAYOUTS: Array<{ id: PanelLayoutId; expectedCount: number }> = [
  { id: "two-panel-vertical", expectedCount: 2 },
  { id: "two-panel-horizontal", expectedCount: 2 },
  { id: "three-strip", expectedCount: 3 },
  { id: "four-grid", expectedCount: 4 },
  { id: "six-grid", expectedCount: 6 },
];

function rectsOverlap(a: PanelRect, b: PanelRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe("panel-layouts", () => {
  describe("PANEL_BORDER_STYLES", () => {
    it("exposes all required border styles", () => {
      expect(PANEL_BORDER_STYLES).toEqual(["none", "solid", "rounded", "torn"]);
    });
  });

  describe("computePanelRects", () => {
    for (const { id, expectedCount } of ALL_LAYOUTS) {
      it(`computes ${expectedCount} valid, contained, non-overlapping panels for "${id}"`, () => {
        const width = 1000;
        const height = 800;
        const gapPx = 12;

        const rects = computePanelRects(id, width, height, gapPx);

        expect(rects).toHaveLength(expectedCount);

        rects.forEach((rect, idx) => {
          expect(rect.index).toBe(idx);
          expect(rect.width).toBeGreaterThan(0);
          expect(rect.height).toBeGreaterThan(0);
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.width).toBeLessThanOrEqual(width);
          expect(rect.y + rect.height).toBeLessThanOrEqual(height);
        });

        for (let i = 0; i < rects.length; i += 1) {
          for (let j = i + 1; j < rects.length; j += 1) {
            expect(rectsOverlap(rects[i], rects[j])).toBe(false);
          }
        }
      });
    }

    it("supports zero gap and fills the entire canvas with no overlap", () => {
      const width = 900;
      const height = 600;
      const rects = computePanelRects("six-grid", width, height, 0);

      expect(rects).toHaveLength(6);
      const totalArea = rects.reduce((sum, r) => sum + r.width * r.height, 0);
      expect(totalArea).toBeCloseTo(width * height, 6);

      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          expect(rectsOverlap(rects[i], rects[j])).toBe(false);
        }
      }
    });

    it("uses 12px as the default gap", () => {
      const rects = computePanelRects("two-panel-horizontal", 1012, 500);
      expect(rects[0].width).toBe(500);
      expect(rects[1].x).toBe(512);
      expect(rects[1].width).toBe(500);
      expect(rects[1].x - (rects[0].x + rects[0].width)).toBe(12);
    });

    it("handles non-divisible dimensions cleanly without exceeding bounds", () => {
      const width = 1001;
      const height = 777;
      const rects = computePanelRects("three-strip", width, height, 10);

      expect(rects).toHaveLength(3);
      const last = rects[rects.length - 1];
      expect(last.x + last.width).toBe(width);
      expect(last.y + last.height).toBe(height);
    });

    it("throws RangeError for invalid dimensions or excessive gaps", () => {
      expect(() => computePanelRects("four-grid", 0, 500)).toThrow(RangeError);
      expect(() => computePanelRects("four-grid", 500, -10)).toThrow(RangeError);
      expect(() => computePanelRects("four-grid", 500, 500, -1)).toThrow(RangeError);
      expect(() => computePanelRects("three-strip", 20, 500, 10)).toThrow(RangeError);
      expect(() => computePanelRects("two-panel-vertical", 500, 10, 10)).toThrow(RangeError);
    });
  });
});
