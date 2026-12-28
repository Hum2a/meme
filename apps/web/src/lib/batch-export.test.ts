import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type MemeDocument } from "@meme/shared";
import {
  DEFAULT_WATERMARK_CONFIG,
  buildAttributionLine,
  generateCaptionVariants,
  generateImageSwapVariants,
} from "./batch-export";

function makeSampleDoc(): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "doc-base",
    templateId: "tpl-split",
    width: 1080,
    height: 1350,
    captionMode: "short",
    createdBy: "human",
    customBackgroundDataUrl: "data:image/png;base64,BASE_IMAGE",
    imageCrop: { x: 0.1, y: 0.15, w: 0.8, h: 0.7 },
    imageMask: { shape: "rounded", feather: 4 },
    imageAdjustments: {
      brightness: 105,
      contrast: 112,
      saturation: 98,
      hue: -5,
      blur: 0,
      sharpen: 15,
    },
    layers: [
      {
        id: "top",
        text: "ORIGINAL TOP",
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
        gradientStops: ["#ffffff", "#facc15"],
      },
      {
        id: "bottom",
        text: "ORIGINAL BOTTOM",
        x: 0.5,
        y: 0.85,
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

describe("DEFAULT_WATERMARK_CONFIG (PRJ-4641)", () => {
  it("defaults watermark to disabled with expected metadata", () => {
    expect(DEFAULT_WATERMARK_CONFIG).toEqual({
      enabled: false,
      text: "meme.humza.website",
      position: "bottom-right",
      opacity: 0.55,
    });
    expect(DEFAULT_WATERMARK_CONFIG.enabled).toBe(false);
  });
});

describe("buildAttributionLine (PRJ-4642)", () => {
  it("formats template name, normalized license, and source concisely", () => {
    expect(
      buildAttributionLine({
        templateName: "Two-Panel Choice",
        license: "cc0",
        source: "Open Meme Archive",
      }),
    ).toBe("Template: Two-Panel Choice · CC0 · Source: Open Meme Archive");
  });

  it("normalizes known license keys and preserves custom labels", () => {
    expect(
      buildAttributionLine({
        templateName: "Lore Drop",
        license: "original",
      }),
    ).toBe("Template: Lore Drop · Original");

    expect(
      buildAttributionLine({
        license: "CC BY 4.0",
        source: "Wikimedia Commons",
      }),
    ).toBe("CC BY 4.0 · Source: Wikimedia Commons");
  });

  it("omits blank or missing fields cleanly", () => {
    expect(
      buildAttributionLine({
        templateName: "   ",
        license: "byo",
        source: "",
      }),
    ).toBe("BYO");

    expect(buildAttributionLine({})).toBe("");
  });
});

describe("generateCaptionVariants (PRJ-4643)", () => {
  it("clones baseDoc once per caption variant and replaces layer text without mutating baseDoc", () => {
    const baseDoc = makeSampleDoc();
    const variants = generateCaptionVariants(baseDoc, [
      ["VARIANT 1 TOP", "VARIANT 1 BOTTOM"],
      ["VARIANT 2 TOP"],
      ["VARIANT 3 TOP", "VARIANT 3 BOTTOM", "EXTRA IGNORED"],
    ]);

    expect(variants).toHaveLength(3);

    expect(variants[0].layers.map((l) => l.text)).toEqual([
      "VARIANT 1 TOP",
      "VARIANT 1 BOTTOM",
    ]);
    // Missing trailing text keeps original layer text
    expect(variants[1].layers.map((l) => l.text)).toEqual([
      "VARIANT 2 TOP",
      "ORIGINAL BOTTOM",
    ]);
    // Extra lines beyond base layers are ignored cleanly
    expect(variants[2].layers.map((l) => l.text)).toEqual([
      "VARIANT 3 TOP",
      "VARIANT 3 BOTTOM",
    ]);

    // Original document remains unchanged
    expect(baseDoc.layers.map((l) => l.text)).toEqual([
      "ORIGINAL TOP",
      "ORIGINAL BOTTOM",
    ]);

    // Clones do not share mutable nested references with baseDoc
    expect(variants[0]).not.toBe(baseDoc);
    expect(variants[0].layers).not.toBe(baseDoc.layers);
    expect(variants[0].layers[0]).not.toBe(baseDoc.layers[0]);
    expect(variants[0].imageCrop).not.toBe(baseDoc.imageCrop);
    expect(variants[0].imageMask).not.toBe(baseDoc.imageMask);
    expect(variants[0].imageAdjustments).not.toBe(baseDoc.imageAdjustments);
    expect(variants[0].layers[0].gradientStops).not.toBe(
      baseDoc.layers[0].gradientStops,
    );

    // Mutating a variant does not affect baseDoc or other variants
    variants[0].layers[0].text = "MUTATED";
    if (variants[0].imageCrop) {
      variants[0].imageCrop.w = 0.25;
    }
    expect(baseDoc.layers[0].text).toBe("ORIGINAL TOP");
    expect(baseDoc.imageCrop?.w).toBe(0.8);
    expect(variants[1].layers[0].text).toBe("VARIANT 2 TOP");
    expect(variants[1].imageCrop?.w).toBe(0.8);
  });

  it("returns an empty array when given no caption variants", () => {
    const baseDoc = makeSampleDoc();
    expect(generateCaptionVariants(baseDoc, [])).toEqual([]);
  });
});

describe("generateImageSwapVariants (PRJ-4644)", () => {
  it("clones baseDoc once per image while preserving layers, crop, mask, and adjustments", () => {
    const baseDoc = makeSampleDoc();
    const images = [
      "data:image/webp;base64,IMAGE_ONE",
      "data:image/png;base64,IMAGE_TWO",
      "   ",
      "https://example.com/image-three.jpg",
    ];

    const variants = generateImageSwapVariants(baseDoc, images);

    expect(variants).toHaveLength(3);
    expect(variants.map((v) => v.customBackgroundDataUrl)).toEqual([
      "data:image/webp;base64,IMAGE_ONE",
      "data:image/png;base64,IMAGE_TWO",
      "https://example.com/image-three.jpg",
    ]);

    for (const variant of variants) {
      expect(variant).not.toBe(baseDoc);
      expect(variant.layers).toEqual(baseDoc.layers);
      expect(variant.layers).not.toBe(baseDoc.layers);
      expect(variant.imageCrop).toEqual(baseDoc.imageCrop);
      expect(variant.imageCrop).not.toBe(baseDoc.imageCrop);
      expect(variant.imageMask).toEqual(baseDoc.imageMask);
      expect(variant.imageMask).not.toBe(baseDoc.imageMask);
      expect(variant.imageAdjustments).toEqual(baseDoc.imageAdjustments);
      expect(variant.imageAdjustments).not.toBe(baseDoc.imageAdjustments);
      expect(variant.width).toBe(baseDoc.width);
      expect(variant.height).toBe(baseDoc.height);
    }

    // Base document is never mutated
    expect(baseDoc.customBackgroundDataUrl).toBe(
      "data:image/png;base64,BASE_IMAGE",
    );
  });
});
