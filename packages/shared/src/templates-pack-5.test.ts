import { describe, expect, it } from "vitest";
import { TemplateSchema } from "./schemas";
import { TEMPLATES_PACK_5 } from "./templates-pack-5";

const EXPECTED_IDS = [
  "chat-screenshot-ui",
  "social-post-mock",
  "tournament-bracket",
  "caption-contest",
  "gif-loop-card",
  "vertical-video-card",
  "audio-soundboard-card",
  "sticker-pack-grid",
];

describe("TEMPLATES_PACK_5 (Batch 46)", () => {
  it("contains all 8 format templates", () => {
    expect(TEMPLATES_PACK_5).toHaveLength(8);
    expect(TEMPLATES_PACK_5.map((t) => t.id)).toEqual(EXPECTED_IDS);
  });

  it("validates every template against TemplateSchema", () => {
    for (const template of TEMPLATES_PACK_5) {
      const parsed = TemplateSchema.safeParse(template);
      expect(parsed.success, `Template ${template.id} failed validation: ${JSON.stringify(parsed)}`).toBe(true);
    }
  });

  it("has unique IDs and slugs", () => {
    const ids = new Set(TEMPLATES_PACK_5.map((t) => t.id));
    const slugs = new Set(TEMPLATES_PACK_5.map((t) => t.slug));
    expect(ids.size).toBe(TEMPLATES_PACK_5.length);
    expect(slugs.size).toBe(TEMPLATES_PACK_5.length);
  });

  it("uses original license on every template", () => {
    for (const template of TEMPLATES_PACK_5) {
      expect(template.license).toBe("original");
    }
  });

  it("contains no <script> tags or external http(s) references in artworkSvg", () => {
    for (const template of TEMPLATES_PACK_5) {
      const svg = template.artworkSvg;
      expect(svg.toLowerCase()).not.toContain("<script");
      expect(svg.toLowerCase()).not.toContain("javascript:");
      // Strip the standard SVG XML namespace URI before checking for external URLs
      const withoutXmlns = svg.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "");
      expect(withoutXmlns, `Template ${template.id} contains an external http(s) URL`).not.toMatch(/https?:\/\//i);
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
    }
  });

  it("uses 9:16 vertical dimensions for vertical-video-card", () => {
    const vertical = TEMPLATES_PACK_5.find((t) => t.id === "vertical-video-card");
    expect(vertical).toBeDefined();
    expect(vertical!.width).toBe(1080);
    expect(vertical!.height).toBe(1920);
  });
});
