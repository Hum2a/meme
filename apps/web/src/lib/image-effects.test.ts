import { describe, expect, it } from "vitest";
import {
  FILTER_PRESETS,
  applyDeepFried,
  applyFilterPreset,
  applyGrain,
  applyHalftone,
  applyLightLeak,
  applyPosterize,
  applyRgbSplit,
  applyThreshold,
  applyVignette,
  computeAspectFillGeometry,
  getFilterCssPreview,
} from "./image-effects";

function createSolid(
  width: number,
  height: number,
  rgba: [number, number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0];
    buf[i + 1] = rgba[1];
    buf[i + 2] = rgba[2];
    buf[i + 3] = rgba[3];
  }
  return buf;
}

function getPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number
): [number, number, number, number] {
  const i = (y * width + x) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
}

function setPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgba: [number, number, number, number]
): void {
  const i = (y * width + x) * 4;
  pixels[i] = rgba[0];
  pixels[i + 1] = rgba[1];
  pixels[i + 2] = rgba[2];
  pixels[i + 3] = rgba[3];
}

function assertAlphaPreserved(
  input: Uint8ClampedArray,
  output: Uint8ClampedArray
): void {
  for (let i = 3; i < input.length; i += 4) {
    expect(output[i]).toBe(input[i]);
  }
}

describe("FILTER_PRESETS and getFilterCssPreview", () => {
  it("exposes all expected presets", () => {
    expect(FILTER_PRESETS).toEqual([
      "none",
      "bw",
      "sepia",
      "vivid",
      "faded",
      "duotone",
      "invert",
    ]);
  });

  it("returns non-empty CSS preview strings for every preset", () => {
    expect(getFilterCssPreview("none")).toBe("none");
    for (const preset of FILTER_PRESETS) {
      const css = getFilterCssPreview(preset);
      expect(typeof css).toBe("string");
      expect(css.length).toBeGreaterThan(0);
    }
  });
});

describe("applyFilterPreset", () => {
  it("returns a new equal copy for 'none' without mutating input", () => {
    const input = createSolid(2, 2, [100, 150, 200, 123]);
    const snapshot = new Uint8ClampedArray(input);
    const output = applyFilterPreset(input, 2, 2, "none");

    expect(output).not.toBe(input);
    expect(output).toEqual(input);
    expect(input).toEqual(snapshot);
  });

  it("applies bw, sepia, vivid, faded, duotone, and invert while preserving alpha", () => {
    const input = new Uint8ClampedArray([
      200, 100, 50, 10,
      30, 180, 220, 128,
      0, 0, 0, 255,
      255, 255, 255, 0,
    ]);
    const snapshot = new Uint8ClampedArray(input);

    for (const preset of FILTER_PRESETS) {
      const out = applyFilterPreset(input, 2, 2, preset);
      expect(out).not.toBe(input);
      expect(input).toEqual(snapshot);
      assertAlphaPreserved(input, out);
    }

    const bw = applyFilterPreset(input, 2, 2, "bw");
    expect(bw[0]).toBe(bw[1]);
    expect(bw[1]).toBe(bw[2]);
    // 0.299*200 + 0.587*100 + 0.114*50 = 124.2 -> 124
    expect(bw[0]).toBe(124);

    const inv = applyFilterPreset(input, 2, 2, "invert");
    expect(getPixel(inv, 2, 0, 0)).toEqual([55, 155, 205, 10]);
    expect(getPixel(inv, 2, 0, 1)).toEqual([255, 255, 255, 255]);
    expect(getPixel(inv, 2, 1, 1)).toEqual([0, 0, 0, 0]);

    const sepia = applyFilterPreset(input, 2, 2, "sepia");
    expect(sepia[0]).toBeGreaterThan(sepia[2]);

    const duo = applyFilterPreset(input, 2, 2, "duotone", {
      duotoneShadow: [10, 20, 30],
      duotoneHighlight: [210, 220, 230],
    });
    expect(getPixel(duo, 2, 0, 1)).toEqual([10, 20, 30, 255]);
    expect(getPixel(duo, 2, 1, 1)).toEqual([210, 220, 230, 0]);
  });

  it("supports intensity blending between original and filtered pixels", () => {
    const input = createSolid(1, 1, [0, 0, 0, 200]);
    const half = applyFilterPreset(input, 1, 1, "invert", { intensity: 0.5 });
    expect(getPixel(half, 1, 0, 0)).toEqual([128, 128, 128, 200]);

    const zero = applyFilterPreset(input, 1, 1, "invert", { intensity: 0 });
    expect(zero).toEqual(input);
    expect(zero).not.toBe(input);
  });

  it("handles edge dimensions cleanly", () => {
    const empty = new Uint8ClampedArray(0);
    expect(applyFilterPreset(empty, 0, 0, "bw")).toEqual(empty);

    const single = createSolid(1, 1, [120, 60, 30, 77]);
    const out = applyFilterPreset(single, 1, 1, "invert");
    expect(getPixel(out, 1, 0, 0)).toEqual([135, 195, 225, 77]);
  });
});

describe("applyRgbSplit", () => {
  it("shifts red left and blue right while preserving green and alpha", () => {
    const w = 4;
    const h = 1;
    const input = new Uint8ClampedArray(w * h * 4);
    setPixel(input, w, 0, 0, [10, 100, 1, 50]);
    setPixel(input, w, 1, 0, [20, 110, 2, 100]);
    setPixel(input, w, 2, 0, [30, 120, 3, 150]);
    setPixel(input, w, 3, 0, [40, 130, 4, 200]);
    const snapshot = new Uint8ClampedArray(input);

    const out = applyRgbSplit(input, w, h, 1);
    expect(out).not.toBe(input);
    expect(input).toEqual(snapshot);
    assertAlphaPreserved(input, out);

    // At x=1: R from x=0 (10), G from x=1 (110), B from x=2 (3)
    expect(getPixel(out, w, 1, 0)).toEqual([10, 110, 3, 100]);
    // At x=0: R clamped to x=0 (10), G from x=0 (100), B from x=1 (2)
    expect(getPixel(out, w, 0, 0)).toEqual([10, 100, 2, 50]);
    // At x=3: R from x=2 (30), G from x=3 (130), B clamped to x=3 (4)
    expect(getPixel(out, w, 3, 0)).toEqual([30, 130, 4, 200]);
  });

  it("returns an equal copy for offset 0 or empty dimensions", () => {
    const input = createSolid(2, 2, [10, 20, 30, 255]);
    const out = applyRgbSplit(input, 2, 2, 0);
    expect(out).not.toBe(input);
    expect(out).toEqual(input);

    const empty = new Uint8ClampedArray(0);
    expect(applyRgbSplit(empty, 0, 0, 3)).toEqual(empty);
  });
});

describe("applyPosterize, applyThreshold, and applyHalftone", () => {
  it("posterizes RGB channels to discrete levels while preserving alpha", () => {
    const input = new Uint8ClampedArray([
      0, 64, 127, 40,
      190, 255, 10, 210,
    ]);
    const snapshot = new Uint8ClampedArray(input);

    // levels=2 -> values must be strictly 0 or 255
    const out2 = applyPosterize(input, 2, 1, 2);
    expect(out2).not.toBe(input);
    expect(input).toEqual(snapshot);
    assertAlphaPreserved(input, out2);
    expect(getPixel(out2, 2, 0, 0)).toEqual([0, 0, 0, 40]);
    expect(getPixel(out2, 2, 1, 0)).toEqual([255, 255, 0, 210]);

    // levels=3 -> step = 127.5, values strictly in {0, 128, 255}
    const out3 = applyPosterize(input, 2, 1, 3);
    expect(getPixel(out3, 2, 0, 0)).toEqual([0, 128, 128, 40]);
  });

  it("applies binary luminance threshold while preserving alpha", () => {
    const input = new Uint8ClampedArray([
      50, 50, 50, 12,
      128, 128, 128, 200,
      240, 240, 240, 255,
    ]);
    const out = applyThreshold(input, 3, 1, 128);
    expect(out).not.toBe(input);
    assertAlphaPreserved(input, out);

    expect(getPixel(out, 3, 0, 0)).toEqual([0, 0, 0, 12]);
    expect(getPixel(out, 3, 1, 0)).toEqual([255, 255, 255, 200]);
    expect(getPixel(out, 3, 2, 0)).toEqual([255, 255, 255, 255]);
  });

  it("generates monochrome halftone dots scaled by darkness and preserves alpha", () => {
    const black = createSolid(6, 6, [0, 0, 0, 180]);
    const white = createSolid(6, 6, [255, 255, 255, 90]);

    const outBlack = applyHalftone(black, 6, 6, 6);
    const outWhite = applyHalftone(white, 6, 6, 6);

    expect(outBlack).not.toBe(black);
    assertAlphaPreserved(black, outBlack);
    assertAlphaPreserved(white, outWhite);

    // Center of dark cell should be black ink
    expect(getPixel(outBlack, 6, 2, 2)).toEqual([0, 0, 0, 180]);
    // Corners outside inscribed circle should be white paper
    expect(getPixel(outBlack, 6, 0, 0)).toEqual([255, 255, 255, 180]);

    // Entire white cell should have zero ink
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        expect(getPixel(outWhite, 6, x, y)).toEqual([255, 255, 255, 90]);
      }
    }
  });
});

describe("applyDeepFried", () => {
  it("boosts contrast/saturation/warmth deterministically and preserves alpha", () => {
    const input = new Uint8ClampedArray([
      160, 100, 80, 150,
      90, 140, 180, 220,
      200, 190, 120, 80,
      40, 60, 80, 255,
    ]);
    const snapshot = new Uint8ClampedArray(input);

    const a = applyDeepFried(input, 2, 2, { seed: 99 });
    const b = applyDeepFried(input, 2, 2, { seed: 99 });
    const c = applyDeepFried(input, 2, 2, { seed: 100 });

    expect(a).not.toBe(input);
    expect(input).toEqual(snapshot);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    assertAlphaPreserved(input, a);
  });
});

describe("applyVignette, applyGrain, and applyLightLeak", () => {
  it("darkens corners relative to center in applyVignette", () => {
    const w = 5;
    const h = 5;
    const input = createSolid(w, h, [200, 200, 200, 175]);
    const out = applyVignette(input, w, h, 0.8, 0.4);

    expect(out).not.toBe(input);
    assertAlphaPreserved(input, out);

    // Center pixel remains unchanged
    expect(getPixel(out, w, 2, 2)).toEqual([200, 200, 200, 175]);
    // Corner pixel is significantly darkened
    expect(getPixel(out, w, 0, 0)[0]).toBeLessThan(100);
  });

  it("handles 1x1 image cleanly in applyVignette", () => {
    const input = createSolid(1, 1, [120, 130, 140, 255]);
    const out = applyVignette(input, 1, 1, 0.9, 0.2);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it("applies deterministic seeded film grain and preserves alpha", () => {
    const input = createSolid(4, 4, [128, 128, 128, 111]);
    const g1 = applyGrain(input, 4, 4, 25, 1337);
    const g2 = applyGrain(input, 4, 4, 25, 1337);
    const g3 = applyGrain(input, 4, 4, 25, 42);

    expect(g1).not.toBe(input);
    expect(g1).toEqual(g2);
    expect(g1).not.toEqual(g3);
    assertAlphaPreserved(input, g1);

    // Grain is monochrome per pixel
    expect(g1[0]).toBe(g1[1]);
    expect(g1[1]).toBe(g1[2]);
  });

  it("screen-blends radial light leak brightest near origin and preserves alpha", () => {
    const w = 5;
    const h = 5;
    const input = createSolid(w, h, [40, 40, 40, 160]);
    const out = applyLightLeak(input, w, h, {
      originX: 0,
      originY: 0,
      radius: 0.7,
      color: [255, 140, 60],
      intensity: 0.8,
    });

    expect(out).not.toBe(input);
    assertAlphaPreserved(input, out);

    // Origin corner is brighter and warmer than far corner
    const near = getPixel(out, w, 0, 0);
    const far = getPixel(out, w, 4, 4);
    expect(near[0]).toBeGreaterThan(far[0]);
    expect(near[0]).toBeGreaterThan(near[2]);
    // Beyond radius stays untouched
    expect(far).toEqual([40, 40, 40, 160]);
  });
});

describe("computeAspectFillGeometry", () => {
  it("computes cover background and contain foreground centered for landscape-to-square", () => {
    const geo = computeAspectFillGeometry(200, 100, 100, 100);
    // Background covers 100x100 -> 200x100 centered at (-50, 0)
    expect(geo.background).toEqual({ x: -50, y: 0, width: 200, height: 100 });
    // Foreground contained in 100x100 -> 100x50 centered at (0, 25)
    expect(geo.foreground).toEqual({ x: 0, y: 25, width: 100, height: 50 });
  });

  it("computes cover background and contain foreground centered for portrait-to-landscape", () => {
    const geo = computeAspectFillGeometry(100, 200, 400, 200);
    // Background covers 400x200 -> scale 4 -> 400x800 centered at (0, -300)
    expect(geo.background).toEqual({ x: 0, y: -300, width: 400, height: 800 });
    // Foreground contained in 400x200 -> scale 1 -> 100x200 centered at (150, 0)
    expect(geo.foreground).toEqual({ x: 150, y: 0, width: 100, height: 200 });
  });

  it("returns zeroed rects for invalid or non-positive dimensions", () => {
    const empty = { x: 0, y: 0, width: 0, height: 0 };
    expect(computeAspectFillGeometry(0, 100, 100, 100)).toEqual({
      background: empty,
      foreground: empty,
    });
    expect(computeAspectFillGeometry(100, 100, -10, 100)).toEqual({
      background: empty,
      foreground: empty,
    });
  });
});
