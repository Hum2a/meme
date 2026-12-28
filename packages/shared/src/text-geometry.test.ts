import { describe, expect, it } from "vitest";
import { GRADIENT_PRESETS, TextLayerSchema } from "./schemas";

const baseLayer = {
  id: "layer-1",
  text: "CURVED GRADIENT TEXT",
  x: 0.5,
  y: 0.2,
};

describe("TextLayerSchema arc & gradient geometry (PRJ-4540 / PRJ-4541)", () => {
  it("defaults new fields cleanly for backwards compatibility", () => {
    const parsed = TextLayerSchema.parse(baseLayer);
    expect(parsed.arcBend).toBe(0);
    expect(parsed.arcFlip).toBe(false);
    expect(parsed.gradientEnabled).toBe(false);
    expect(parsed.gradientAngle).toBe(90);
    expect(parsed.gradientStops).toEqual(["#6366f1", "#ec4899"]);
  });

  it("rejects arcBend outside -100..100", () => {
    expect(TextLayerSchema.safeParse({ ...baseLayer, arcBend: -100 }).success).toBe(true);
    expect(TextLayerSchema.safeParse({ ...baseLayer, arcBend: 100 }).success).toBe(true);
    expect(TextLayerSchema.safeParse({ ...baseLayer, arcBend: -101 }).success).toBe(false);
    expect(TextLayerSchema.safeParse({ ...baseLayer, arcBend: 101 }).success).toBe(false);
  });

  it("rejects gradientAngle outside 0..360", () => {
    expect(TextLayerSchema.safeParse({ ...baseLayer, gradientAngle: 0 }).success).toBe(true);
    expect(TextLayerSchema.safeParse({ ...baseLayer, gradientAngle: 360 }).success).toBe(true);
    expect(TextLayerSchema.safeParse({ ...baseLayer, gradientAngle: -1 }).success).toBe(false);
    expect(TextLayerSchema.safeParse({ ...baseLayer, gradientAngle: 361 }).success).toBe(false);
  });

  it("rejects invalid gradientStops count or non-hex colors", () => {
    expect(TextLayerSchema.safeParse({ ...baseLayer, gradientStops: ["#ffffff"] }).success).toBe(false);
    expect(
      TextLayerSchema.safeParse({
        ...baseLayer,
        gradientStops: ["#111111", "#222222", "#333333", "#444444", "#555555"],
      }).success
    ).toBe(false);
    expect(
      TextLayerSchema.safeParse({
        ...baseLayer,
        gradientStops: ["red", "#00ff00"],
      }).success
    ).toBe(false);
    expect(
      TextLayerSchema.safeParse({
        ...baseLayer,
        gradientStops: ["#fff", "#000000ff"],
      }).success
    ).toBe(true);
  });

  it("validates all GRADIENT_PRESETS against TextLayerSchema", () => {
    const ids = new Set(GRADIENT_PRESETS.map((p) => p.id));
    expect(ids.has("rainbow")).toBe(true);
    expect(ids.has("fire")).toBe(true);
    expect(ids.has("ice")).toBe(true);
    expect(ids.has("vaporwave")).toBe(true);

    for (const preset of GRADIENT_PRESETS) {
      const result = TextLayerSchema.safeParse({
        ...baseLayer,
        gradientEnabled: true,
        gradientAngle: preset.angle,
        gradientStops: [...preset.stops],
      });
      expect(result.success).toBe(true);
    }
  });
});
