import { describe, expect, it } from "vitest";
import {
  STATUS_A11Y_META,
  computeNudgeDelta,
  contrastRatio,
  hexToRgb,
  meetsWcagAa,
  meetsWcagUi,
  moveItemDown,
  moveItemToIndex,
  moveItemUp,
  relativeLuminance,
  resolveAccessibleAltText,
  type StatusKey,
} from "./a11y";

describe("hexToRgb", () => {
  it("parses 6-digit hex with and without #", () => {
    expect(hexToRgb("#ff8800")).toEqual({ r: 255, g: 136, b: 0 });
    expect(hexToRgb("00AAFF")).toEqual({ r: 0, g: 170, b: 255 });
  });

  it("parses 3-digit shorthand hex", () => {
    expect(hexToRgb("#f0a")).toEqual({ r: 255, g: 0, b: 170 });
    expect(hexToRgb(" 0f8 ")).toEqual({ r: 0, g: 255, b: 136 });
  });

  it("returns null for invalid hex strings", () => {
    expect(hexToRgb("")).toBeNull();
    expect(hexToRgb("#12")).toBeNull();
    expect(hexToRgb("#12345")).toBeNull();
    expect(hexToRgb("#gggggg")).toBeNull();
  });
});

describe("WCAG 2.2 luminance and contrast", () => {
  it("computes black as 0 and white as 1", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });

  it("computes 21:1 contrast for black on white and 1:1 for identical colors", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 4);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 4);
    expect(contrastRatio("#336699", "#336699")).toBeCloseTo(1, 4);
  });

  it("throws on invalid hex string", () => {
    expect(() => relativeLuminance("not-a-hex")).toThrow(RangeError);
    expect(() => contrastRatio("#xyz", "#ffffff")).toThrow(RangeError);
  });

  it("evaluates meetsWcagAa for normal and large text", () => {
    expect(meetsWcagAa("#000000", "#ffffff")).toBe(true);
    expect(meetsWcagAa("#777777", "#ffffff")).toBe(false);
    // #767676 on #ffffff is ~4.54:1
    expect(meetsWcagAa("#767676", "#ffffff")).toBe(true);
    // #949494 on #ffffff is ~3.03:1 (passes large text, fails normal text)
    expect(meetsWcagAa("#949494", "#ffffff")).toBe(false);
    expect(meetsWcagAa("#949494", "#ffffff", { largeText: true })).toBe(true);
    expect(meetsWcagAa("#949494", "#ffffff", true)).toBe(true);
  });

  it("evaluates meetsWcagUi against 3:1 threshold", () => {
    expect(meetsWcagUi("#949494", "#ffffff")).toBe(true);
    expect(meetsWcagUi("#cccccc", "#ffffff")).toBe(false);
  });
});

describe("accessible reorder helpers", () => {
  it("moves items without mutating the source array", () => {
    const source = ["a", "b", "c", "d"];
    const moved = moveItemToIndex(source, 1, 3);
    expect(moved).toEqual(["a", "c", "d", "b"]);
    expect(source).toEqual(["a", "b", "c", "d"]);
    expect(moved).not.toBe(source);
  });

  it("clamps target index and handles out-of-range source safely", () => {
    expect(moveItemToIndex(["a", "b", "c"], 0, 99)).toEqual(["b", "c", "a"]);
    expect(moveItemToIndex(["a", "b", "c"], 2, -5)).toEqual(["c", "a", "b"]);
    expect(moveItemToIndex(["a", "b", "c"], -1, 1)).toEqual(["a", "b", "c"]);
    expect(moveItemToIndex(["a", "b", "c"], 5, 1)).toEqual(["a", "b", "c"]);
    expect(moveItemToIndex(["a", "b", "c"], 1.5, 0)).toEqual(["a", "b", "c"]);
  });

  it("moves items up and down with boundary safety", () => {
    const items = [1, 2, 3];
    expect(moveItemUp(items, 0)).toEqual([1, 2, 3]);
    expect(moveItemUp(items, 1)).toEqual([2, 1, 3]);
    expect(moveItemDown(items, 2)).toEqual([1, 2, 3]);
    expect(moveItemDown(items, 1)).toEqual([1, 3, 2]);
    expect(items).toEqual([1, 2, 3]);
  });
});

describe("STATUS_A11Y_META", () => {
  it("defines label, icon, and ariaLabel for every required status", () => {
    const expectedKeys: StatusKey[] = [
      "ok",
      "warning",
      "error",
      "paused",
      "queued",
      "posted",
    ];
    expect(Object.keys(STATUS_A11Y_META).sort()).toEqual(expectedKeys.slice().sort());
    for (const key of expectedKeys) {
      const meta = STATUS_A11Y_META[key];
      expect(meta.label.trim().length).toBeGreaterThan(0);
      expect(meta.icon.trim().length).toBeGreaterThan(0);
      expect(meta.ariaLabel.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("computeNudgeDelta", () => {
  it("returns 1px deltas by default for arrow keys", () => {
    expect(computeNudgeDelta("ArrowLeft")).toEqual({ dx: -1, dy: 0 });
    expect(computeNudgeDelta("ArrowRight")).toEqual({ dx: 1, dy: 0 });
    expect(computeNudgeDelta("ArrowUp")).toEqual({ dx: 0, dy: -1 });
    expect(computeNudgeDelta("ArrowDown")).toEqual({ dx: 0, dy: 1 });
  });

  it("multiplies by 10 when shiftKey is true and respects custom step", () => {
    expect(computeNudgeDelta("ArrowRight", true, 2)).toEqual({ dx: 20, dy: 0 });
    expect(computeNudgeDelta("ArrowUp", false, 5)).toEqual({ dx: 0, dy: -5 });
  });

  it("returns zero delta for non-arrow keys or invalid step", () => {
    expect(computeNudgeDelta("Enter", true, 5)).toEqual({ dx: 0, dy: 0 });
    expect(computeNudgeDelta("ArrowDown", false, 0)).toEqual({ dx: 0, dy: 0 });
    expect(computeNudgeDelta("ArrowDown", false, -3)).toEqual({ dx: 0, dy: 0 });
    expect(computeNudgeDelta("ArrowDown", false, Number.NaN)).toEqual({ dx: 0, dy: 0 });
  });
});

describe("resolveAccessibleAltText", () => {
  it("keeps meaningful explicit alt text", () => {
    expect(
      resolveAccessibleAltText({
        alt: "  Cat staring   at laptop  ",
        templateName: "Ignored",
      }),
    ).toBe("Cat staring at laptop");
  });

  it("replaces empty or generic placeholder alt text with generated fallback", () => {
    expect(
      resolveAccessibleAltText({
        alt: "image",
        templateName: "Distracted Boyfriend",
        captions: ["Me", "New framework", "Current stack"],
      }),
    ).toBe("Distracted Boyfriend meme: Me / New framework / Current stack");

    expect(
      resolveAccessibleAltText({
        alt: "   ",
        captions: ["Top text", null, "Bottom text"],
      }),
    ).toBe("Meme with text: Top text / Bottom text");

    expect(
      resolveAccessibleAltText({
        templateName: "Doge",
      }),
    ).toBe("Doge meme");

    expect(resolveAccessibleAltText({})).toBe("Meme image");
    expect(resolveAccessibleAltText({ fallback: "Custom fallback" })).toBe("Custom fallback");
  });

  it("truncates long alt text cleanly with ellipsis", () => {
    const result = resolveAccessibleAltText({
      alt: "A very long description that exceeds the maximum allowed length",
      maxLength: 20,
    });
    expect(result.length).toBeLessThanOrEqual(20);
    expect(result.endsWith("…")).toBe(true);
  });
});
