import { describe, expect, it } from "vitest";
import {
  MemeDocumentSchema,
  SCHEMA_VERSION,
  TemplateSchema,
} from "./schemas";
import { ALL_TEMPLATES, getTemplateById, svgToDataUri } from "./templates";
import { isSvgContentSafe } from "./text-security";

const VALID_CATEGORIES = new Set([
  "classic",
  "comparison",
  "escalation",
  "choice",
  "statement",
]);

describe("template schema & versioning (PRJ-5191)", () => {
  it("contains exactly 58 templates in ALL_TEMPLATES with unique IDs and slugs", () => {
    expect(ALL_TEMPLATES).toHaveLength(58);

    const ids = new Set<string>();
    const slugs = new Set<string>();
    for (const template of ALL_TEMPLATES) {
      expect(ids.has(template.id), `duplicate template id: ${template.id}`).toBe(false);
      expect(slugs.has(template.slug), `duplicate template slug: ${template.slug}`).toBe(false);
      ids.add(template.id);
      slugs.add(template.slug);
    }
  });

  it("validates every template against TemplateSchema with non-empty metadata and valid categories", () => {
    for (const template of ALL_TEMPLATES) {
      const parsed = TemplateSchema.safeParse(template);
      expect(parsed.success, `TemplateSchema failed for ${template.id}`).toBe(true);
      expect(template.id.trim().length).toBeGreaterThan(0);
      expect(template.slug.trim().length).toBeGreaterThan(0);
      expect(template.name.trim().length).toBeGreaterThan(0);
      expect(VALID_CATEGORIES.has(template.category), `invalid category on ${template.id}`).toBe(true);
      expect(template.width).toBeGreaterThan(0);
      expect(template.height).toBeGreaterThan(0);
      expect(template.defaultLayers.length).toBeGreaterThan(0);
    }
  });

  it("keeps all defaultLayer slots within normalized [0, 1] box bounds with unique IDs", () => {
    for (const template of ALL_TEMPLATES) {
      const layerIds = new Set<string>();
      for (const layer of template.defaultLayers) {
        expect(layer.id.trim().length, `empty layer id on ${template.id}`).toBeGreaterThan(0);
        expect(
          layerIds.has(layer.id),
          `duplicate layer id "${layer.id}" on ${template.id}`
        ).toBe(false);
        layerIds.add(layer.id);

        expect(layer.text.trim().length, `empty slot text on ${template.id}/${layer.id}`).toBeGreaterThan(0);
        expect(layer.x, `${template.id}/${layer.id}.x`).toBeGreaterThanOrEqual(0);
        expect(layer.x, `${template.id}/${layer.id}.x`).toBeLessThanOrEqual(1);
        expect(layer.y, `${template.id}/${layer.id}.y`).toBeGreaterThanOrEqual(0);
        expect(layer.y, `${template.id}/${layer.id}.y`).toBeLessThanOrEqual(1);
        expect(layer.maxWidth, `${template.id}/${layer.id}.maxWidth`).toBeGreaterThanOrEqual(0.1);
        expect(layer.maxWidth, `${template.id}/${layer.id}.maxWidth`).toBeLessThanOrEqual(1);
        expect(layer.fontSize, `${template.id}/${layer.id}.fontSize`).toBeGreaterThanOrEqual(0.01);
        expect(layer.fontSize, `${template.id}/${layer.id}.fontSize`).toBeLessThanOrEqual(0.25);
        expect(layer.strokeWidth, `${template.id}/${layer.id}.strokeWidth`).toBeGreaterThanOrEqual(0);
        expect(layer.strokeWidth, `${template.id}/${layer.id}.strokeWidth`).toBeLessThanOrEqual(16);
      }
    }
  });

  it("has safe, well-formed SVG markup for all 58 templates without scripts or inline handlers", () => {
    for (const template of ALL_TEMPLATES) {
      const svg = template.artworkSvg.trim();
      expect(svg.startsWith("<svg"), `${template.id} svg must start with <svg`).toBe(true);
      expect(svg.endsWith("</svg>"), `${template.id} svg must end with </svg>`).toBe(true);

      const safety = isSvgContentSafe(svg);
      expect(
        safety.safe,
        `Unsafe SVG in ${template.id}: ${safety.reasons.join("; ")}`
      ).toBe(true);

      expect(svg).not.toMatch(/<script\b/i);
      expect(svg).not.toMatch(/\bon[a-z]+\s*=/i);
    }
  });

  it("resolves every template via getTemplateById and safely encodes SVGs with svgToDataUri", () => {
    for (const template of ALL_TEMPLATES) {
      expect(getTemplateById(template.id)?.id).toBe(template.id);
      expect(getTemplateById(template.slug)?.id).toBe(template.id);
    }
    expect(getTemplateById("does-not-exist")).toBeUndefined();

    const uri = svgToDataUri('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(uri.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(uri).not.toContain("<");
    expect(uri).not.toContain(">");
  });

  describe("MemeDocumentSchema schemaVersion checks", () => {
    const sampleTemplate = ALL_TEMPLATES[0];
    const baseDoc = {
      schemaVersion: SCHEMA_VERSION,
      templateId: sampleTemplate.id,
      width: sampleTemplate.width,
      height: sampleTemplate.height,
      layers: sampleTemplate.defaultLayers,
    };

    it("pins SCHEMA_VERSION to 1 and applies expected defaults", () => {
      expect(SCHEMA_VERSION).toBe(1);
      const parsed = MemeDocumentSchema.parse(baseDoc);
      expect(parsed.schemaVersion).toBe(1);
      expect(parsed.captionMode).toBe("short");
      expect(parsed.createdBy).toBe("human");
    });

    it("rejects missing, mismatched, or wrong-typed schemaVersion values", () => {
      const { schemaVersion: _omitted, ...withoutVersion } = baseDoc;
      expect(MemeDocumentSchema.safeParse(withoutVersion).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, schemaVersion: 0 }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, schemaVersion: 2 }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, schemaVersion: "1" }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, schemaVersion: null }).success).toBe(false);
    });

    it("accepts valid MemeDocuments constructed from every template in ALL_TEMPLATES", () => {
      for (const template of ALL_TEMPLATES) {
        const result = MemeDocumentSchema.safeParse({
          schemaVersion: SCHEMA_VERSION,
          templateId: template.id,
          width: template.width,
          height: template.height,
          layers: template.defaultLayers,
        });
        expect(result.success, `MemeDocumentSchema failed for ${template.id}`).toBe(true);
      }
    });

    it("enforces canvas dimension and layer count bounds", () => {
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, width: 199 }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, width: 4097 }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, height: 199 }).success).toBe(false);
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, height: 4097 }).success).toBe(false);

      const twentyOneLayers = Array.from({ length: 21 }, (_, idx) => ({
        id: `layer-${idx}`,
        text: "slot",
        x: 0.5,
        y: 0.5,
      }));
      expect(MemeDocumentSchema.safeParse({ ...baseDoc, layers: twentyOneLayers }).success).toBe(false);
    });
  });
});
