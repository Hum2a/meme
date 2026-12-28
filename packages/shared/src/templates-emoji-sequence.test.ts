import { describe, expect, it } from "vitest";
import { TemplateSchema } from "./schemas";
import { EMOJI_SEQUENCE_TEMPLATES } from "./templates-emoji-sequence";

const EXPECTED_IDS = [
  "emoji-story-strip",
  "emoticon-escalation",
  "emoji-tier-row",
  "status-emoji-card",
];

describe("EMOJI_SEQUENCE_TEMPLATES (PRJ-4213)", () => {
  it("contains all 4 emoji/emoticon sequence templates", () => {
    expect(EMOJI_SEQUENCE_TEMPLATES).toHaveLength(4);
    expect(EMOJI_SEQUENCE_TEMPLATES.map((t) => t.id)).toEqual(EXPECTED_IDS);
  });

  it("validates every template against TemplateSchema", () => {
    for (const template of EMOJI_SEQUENCE_TEMPLATES) {
      const parsed = TemplateSchema.safeParse(template);
      expect(
        parsed.success,
        `Template ${template.id} failed validation: ${JSON.stringify(parsed)}`
      ).toBe(true);
    }
  });

  it("has unique IDs, unique slugs, and original licensing", () => {
    const ids = new Set(EMOJI_SEQUENCE_TEMPLATES.map((t) => t.id));
    const slugs = new Set(EMOJI_SEQUENCE_TEMPLATES.map((t) => t.slug));
    expect(ids.size).toBe(EMOJI_SEQUENCE_TEMPLATES.length);
    expect(slugs.size).toBe(EMOJI_SEQUENCE_TEMPLATES.length);

    for (const template of EMOJI_SEQUENCE_TEMPLATES) {
      expect(template.license).toBe("original");
      expect(template.tags).toContain("prj-4213");
    }
  });

  it("uses safe inline SVG without scripts, event handlers, or external URLs", () => {
    for (const template of EMOJI_SEQUENCE_TEMPLATES) {
      const svg = template.artworkSvg;
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
      expect(svg.toLowerCase()).not.toContain("<script");
      expect(svg.toLowerCase()).not.toContain("javascript:");
      expect(svg).not.toMatch(/\son[a-z]+\s*=/i);

      const withoutXmlns = svg.replace(
        /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g,
        ""
      );
      expect(
        withoutXmlns,
        `Template ${template.id} contains an external http(s) URL`
      ).not.toMatch(/https?:\/\//i);
    }
  });

  it("defines normalized text layer slots with unique IDs per template", () => {
    for (const template of EMOJI_SEQUENCE_TEMPLATES) {
      expect(template.defaultLayers.length).toBeGreaterThanOrEqual(2);
      const layerIds = new Set<string>();
      for (const layer of template.defaultLayers) {
        expect(layerIds.has(layer.id)).toBe(false);
        layerIds.add(layer.id);
        expect(layer.x).toBeGreaterThanOrEqual(0);
        expect(layer.x).toBeLessThanOrEqual(1);
        expect(layer.y).toBeGreaterThanOrEqual(0);
        expect(layer.y).toBeLessThanOrEqual(1);
        expect(layer.maxWidth).toBeGreaterThanOrEqual(0.1);
        expect(layer.maxWidth).toBeLessThanOrEqual(1);
        expect(layer.fontSize).toBeGreaterThanOrEqual(0.01);
        expect(layer.fontSize).toBeLessThanOrEqual(0.25);
      }
    }
  });
});
