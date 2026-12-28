import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type MemeDocument } from "@meme/shared";
import {
  applyColorKeyBgRemoval,
  applySpotHeal,
  replaceImagePreservingTransforms,
} from "./image-edit";

function makeSampleDoc(): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    templateId: "tpl-1",
    width: 1080,
    height: 1350,
    captionMode: "short",
    createdBy: "human",
    customBackgroundDataUrl: "data:image/png;base64,OLD",
    imageCrop: { x: 0.1, y: 0.15, w: 0.8, h: 0.7 },
    imageMask: { shape: "circle", feather: 8 },
    imageAdjustments: {
      brightness: 110,
      contrast: 120,
      saturation: 90,
      hue: 15,
      blur: 2,
      sharpen: 10,
    },
    layers: [
      {
        id: "layer-1",
        text: "TOP TEXT",
        x: 0.5,
        y: 0.15,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
  };
}

describe("replaceImagePreservingTransforms", () => {
  it("replaces customBackgroundDataUrl while preserving crop, mask, adjustments, dimensions, and layers", () => {
    const doc = makeSampleDoc();
    const newUrl = "data:image/webp;base64,NEWDATA";
    const result = replaceImagePreservingTransforms(doc, newUrl);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.doc).not.toBe(doc);
    expect(result.doc.customBackgroundDataUrl).toBe(newUrl);
    expect(result.doc.imageCrop).toEqual(doc.imageCrop);
    expect(result.doc.imageMask).toEqual(doc.imageMask);
    expect(result.doc.imageAdjustments).toEqual(doc.imageAdjustments);
    expect(result.doc.width).toBe(doc.width);
    expect(result.doc.height).toBe(doc.height);
    expect(result.doc.layers).toEqual(doc.layers);
    // Original doc is not mutated
    expect(doc.customBackgroundDataUrl).toBe("data:image/png;base64,OLD");
  });

  it("allows https:// and /cdn/ URLs", () => {
    const doc = makeSampleDoc();
    const httpsResult = replaceImagePreservingTransforms(
      doc,
      "https://example.com/photo.png"
    );
    expect(httpsResult.ok).toBe(true);

    const cdnResult = replaceImagePreservingTransforms(
      doc,
      "/cdn/uploads/photo.webp"
    );
    expect(cdnResult.ok).toBe(true);
  });

  it("rejects empty and disallowed URLs such as javascript:alert(1)", () => {
    const doc = makeSampleDoc();

    const emptyRes = replaceImagePreservingTransforms(doc, "   ");
    expect(emptyRes.ok).toBe(false);

    const jsRes = replaceImagePreservingTransforms(doc, "javascript:alert(1)");
    expect(jsRes.ok).toBe(false);

    const httpRes = replaceImagePreservingTransforms(
      doc,
      "http://example.com/insecure.png"
    );
    expect(httpRes.ok).toBe(false);
  });
});

describe("applyColorKeyBgRemoval", () => {
  it("removes exact target color, preserves distant foreground, applies feather ramp, and does not mutate input", () => {
    // 3x1 image:
    // px 0: exact green screen (0, 255, 0, 255) -> dist 0 -> alpha 0
    // px 1: feathered edge (0, 215, 0, 255) -> dist 40 (tolerance 20, feather 40) -> ramp 0.5 -> alpha 128
    // px 2: distant foreground red (255, 0, 0, 255) -> alpha 255
    const input = new Uint8ClampedArray([
      0, 255, 0, 255,
      0, 215, 0, 255,
      255, 0, 0, 255,
    ]);
    const snapshot = new Uint8ClampedArray(input);

    const output = applyColorKeyBgRemoval(input, 3, 1, {
      targetRgb: [0, 255, 0],
      tolerance: 20,
      feather: 40,
    });

    expect(output[3]).toBe(0);
    expect(output[7]).toBeGreaterThan(0);
    expect(output[7]).toBeLessThan(255);
    expect(output[7]).toBe(128);
    expect(output[11]).toBe(255);

    // Original buffer untouched
    expect(input).toEqual(snapshot);
    expect(output).not.toBe(input);
  });
});

describe("applySpotHeal", () => {
  it("heals a bright red spot toward the surrounding dark region, leaves far pixels untouched, and does not mutate input", () => {
    const width = 12;
    const height = 12;
    const input = new Uint8ClampedArray(width * height * 4);

    // Fill uniform dark gray background (20, 20, 20, 255)
    for (let i = 0; i < input.length; i += 4) {
      input[i] = 20;
      input[i + 1] = 20;
      input[i + 2] = 20;
      input[i + 3] = 255;
    }

    // Place a bright red spot centered at (6, 6)
    const centerIdx = (6 * width + 6) * 4;
    input[centerIdx] = 255;
    input[centerIdx + 1] = 0;
    input[centerIdx + 2] = 0;

    // Place a distinct marker pixel far away at (0, 0)
    input[0] = 42;
    input[1] = 150;
    input[2] = 210;

    const snapshot = new Uint8ClampedArray(input);
    const output = applySpotHeal(input, width, height, {
      cx: 6,
      cy: 6,
      radius: 2,
    });

    // Center pixel healed to surrounding dark gray
    expect(output[centerIdx]).toBe(20);
    expect(output[centerIdx + 1]).toBe(20);
    expect(output[centerIdx + 2]).toBe(20);
    expect(output[centerIdx + 3]).toBe(255);

    // Far-away pixel untouched
    expect(output[0]).toBe(42);
    expect(output[1]).toBe(150);
    expect(output[2]).toBe(210);
    expect(output[3]).toBe(255);

    // Original buffer untouched
    expect(input).toEqual(snapshot);
    expect(output).not.toBe(input);
  });
});
