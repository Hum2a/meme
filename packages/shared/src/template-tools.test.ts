import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type MemeDocument } from "./schemas";
import {
  exportDocAsTemplate,
  importTemplateJson,
  smartResizeDocument,
  substituteTemplateVariables,
  swapLayerSlots,
} from "./template-tools";

function makeDoc(overrides: Partial<MemeDocument> = {}): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "doc-1",
    templateId: "tpl-two-panel",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "top",
        text: "FIRST SLOT",
        x: 0.5,
        y: 0.12,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom",
        text: "SECOND SLOT",
        x: 0.5,
        y: 0.88,
        maxWidth: 0.6,
        fontSize: 0.06,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#22d3ee",
        stroke: "#09090b",
        strokeWidth: 3,
        uppercase: false,
        align: "left",
        rotation: 5,
      },
    ],
    captionMode: "short",
    createdBy: "human",
    ...overrides,
  };
}

describe("@meme/shared template-tools — substituteTemplateVariables", () => {
  it("replaces known tokens and preserves unknown, null, and undefined tokens", () => {
    const result = substituteTemplateVariables(
      "Hello {name}, score={score}, active={active}, missing={unknown}, empty={empty}, undef={undef}",
      {
        name: "Lore Bot",
        score: 42,
        active: true,
        empty: null,
        undef: undefined,
      },
    );

    expect(result).toBe(
      "Hello Lore Bot, score=42, active=true, missing={unknown}, empty={empty}, undef={undef}",
    );
  });

  it("ignores prototype properties for safe lookup", () => {
    const result = substituteTemplateVariables(
      "{toString} / {constructor} / {ok}",
      { ok: "safe" },
    );

    expect(result).toBe("{toString} / {constructor} / safe");
  });

  it("handles repeated tokens and leaves empty/malformed braces untouched", () => {
    expect(
      substituteTemplateVariables("{a}-{a} {} {not valid}", { a: "X" }),
    ).toBe("X-X {} {not valid}");
  });
});

describe("@meme/shared template-tools — smartResizeDocument", () => {
  it("scales fontSize and maxWidth proportionally when changing aspect ratio without mutating source", () => {
    const source = makeDoc();
    const vertical = smartResizeDocument(source, 1080, 1920);

    expect(vertical.width).toBe(1080);
    expect(vertical.height).toBe(1920);
    expect(vertical.layers[0].fontSize).toBeCloseTo(0.045, 3);
    expect(vertical.layers[0].maxWidth).toBe(0.9);
    // Source remains untouched
    expect(source.height).toBe(1080);
    expect(source.layers[0].fontSize).toBe(0.08);
  });

  it("clamps fontSize, maxWidth, and coordinates into safe areas", () => {
    const source = makeDoc({
      layers: [
        {
          id: "edge-layer",
          text: "EDGE",
          x: 0.01,
          y: 0.01,
          maxWidth: 1,
          fontSize: 0.01,
          fontFamily: "Impact, 'Arial Black', sans-serif",
          fill: "#FFFFFF",
          stroke: "#000000",
          strokeWidth: 4,
          uppercase: true,
          align: "center",
        },
        {
          id: "bottom-edge",
          text: "BOTTOM",
          x: 0.99,
          y: 0.99,
          maxWidth: 0.4,
          fontSize: 0.25,
          fontFamily: "Impact, 'Arial Black', sans-serif",
          fill: "#FFFFFF",
          stroke: "#000000",
          strokeWidth: 4,
          uppercase: true,
          align: "center",
        },
      ],
    });

    const resized = smartResizeDocument(source, 1080, 4096);

    const edge = resized.layers[0];
    expect(edge.fontSize).toBeGreaterThanOrEqual(0.02);
    expect(edge.fontSize).toBeLessThanOrEqual(0.25);
    expect(edge.maxWidth).toBeLessThanOrEqual(0.9);
    expect(edge.x).toBeGreaterThanOrEqual(edge.maxWidth / 2);
    expect(edge.y).toBeGreaterThanOrEqual(0.05);

    const bottomEdge = resized.layers[1];
    expect(bottomEdge.x).toBeLessThanOrEqual(1 - bottomEdge.maxWidth / 2);
    expect(bottomEdge.y).toBeLessThanOrEqual(1 - 0.05);
  });

  it("rejects non-positive or non-finite target dimensions", () => {
    const source = makeDoc();
    expect(() => smartResizeDocument(source, 0, 1080)).toThrow(RangeError);
    expect(() => smartResizeDocument(source, 1080, -10)).toThrow(RangeError);
    expect(() => smartResizeDocument(source, Number.NaN, 1080)).toThrow(
      RangeError,
    );
  });
});

describe("@meme/shared template-tools — swapLayerSlots", () => {
  it("swaps text content between two slots while preserving positions and styles", () => {
    const source = makeDoc();
    const swapped = swapLayerSlots(source, 0, 1);

    expect(swapped.layers[0].text).toBe("SECOND SLOT");
    expect(swapped.layers[1].text).toBe("FIRST SLOT");

    // Positions and styles stay with their original slots
    expect(swapped.layers[0].id).toBe("top");
    expect(swapped.layers[0].y).toBe(0.12);
    expect(swapped.layers[0].fill).toBe("#FFFFFF");
    expect(swapped.layers[0].maxWidth).toBe(0.9);

    expect(swapped.layers[1].id).toBe("bottom");
    expect(swapped.layers[1].y).toBe(0.88);
    expect(swapped.layers[1].fill).toBe("#22d3ee");
    expect(swapped.layers[1].rotation).toBe(5);
    expect(swapped.layers[1].align).toBe("left");

    // Source is not mutated
    expect(source.layers[0].text).toBe("FIRST SLOT");
    expect(source.layers[1].text).toBe("SECOND SLOT");
  });

  it("throws on out-of-bounds indices and handles self-swap safely", () => {
    const source = makeDoc();
    expect(() => swapLayerSlots(source, -1, 0)).toThrow(RangeError);
    expect(() => swapLayerSlots(source, 0, 5)).toThrow(RangeError);

    const same = swapLayerSlots(source, 0, 0);
    expect(same).toEqual(source);
    expect(same).not.toBe(source);
  });
});

describe("@meme/shared template-tools — exportDocAsTemplate & importTemplateJson", () => {
  it("round-trips a valid template through JSON with enforced license", () => {
    const source = makeDoc();
    const exported = exportDocAsTemplate(source, {
      id: "tpl-custom-1",
      name: "My Custom Lore Drop!",
      license: "cc0",
      description: "Reusable two-slot layout",
      category: "comparison",
      source: "studio",
      tags: ["lore", "two-slot"],
    });

    expect(exported.slug).toBe("my-custom-lore-drop");
    expect(exported.license).toBe("cc0");
    expect(exported.defaultLayers).toHaveLength(2);

    const raw = JSON.stringify(exported);
    const imported = importTemplateJson(raw);

    expect(imported.id).toBe("tpl-custom-1");
    expect(imported.license).toBe("cc0");
    expect(imported.width).toBe(1080);
    expect(imported.height).toBe(1080);
    expect(imported.defaultLayers[0].text).toBe("FIRST SLOT");
    expect(imported.defaultLayers[1].text).toBe("SECOND SLOT");
  });

  it("supports all allowed license types", () => {
    const source = makeDoc();
    for (const license of ["original", "cc0", "licensed", "byo"] as const) {
      const tpl = exportDocAsTemplate(source, {
        id: `tpl-${license}`,
        name: `Template ${license}`,
        license,
      });
      expect(tpl.license).toBe(license);
      expect(importTemplateJson(JSON.stringify(tpl)).license).toBe(license);
    }
  });

  it("rejects invalid license values, malformed JSON, and missing required fields", () => {
    const source = makeDoc();
    const valid = exportDocAsTemplate(source, {
      id: "tpl-valid",
      name: "Valid",
      license: "original",
    });

    const badLicense = JSON.stringify({ ...valid, license: "public-domain" });
    expect(() => importTemplateJson(badLicense)).toThrow();

    const missingLicense = { ...valid } as Record<string, unknown>;
    delete missingLicense.license;
    expect(() => importTemplateJson(JSON.stringify(missingLicense))).toThrow();

    expect(() => importTemplateJson("{not json")).toThrow(
      /Invalid template JSON/,
    );
    expect(() => importTemplateJson(JSON.stringify({ id: "only-id" }))).toThrow();
  });
});
