import { describe, expect, it } from "vitest";
import {
  ALL_TEMPLATES,
  MemeDocumentSchema,
  SCHEMA_VERSION,
  STARTER_TEMPLATES,
  TEXT_EFFECT_PRESETS,
  TextLayerSchema,
  buildAlgorithmLoreCaption,
  buildInstagramDryRunPackage,
  checkCaptionSafety,
  estimateAiCost,
} from "./index";

describe("@meme/shared", () => {
  it("ships only original/CC0/licensed templates (56 total) with valid unique schemas", () => {
    expect(ALL_TEMPLATES.length).toBe(56);
    const ids = new Set<string>();
    for (const tpl of ALL_TEMPLATES) {
      expect(ids.has(tpl.id)).toBe(false);
      ids.add(tpl.id);
      expect(["original", "cc0", "licensed"]).toContain(tpl.license);
      expect(tpl.defaultLayers.length).toBeGreaterThan(0);
      const doc = MemeDocumentSchema.parse({
        schemaVersion: SCHEMA_VERSION,
        templateId: tpl.id,
        width: tpl.width,
        height: tpl.height,
        layers: tpl.defaultLayers,
      });
      expect(doc.templateId).toBe(tpl.id);
    }
  });

  it("blocks personal names in @unsolicited.lore.drops captions", () => {
    const unsafe = checkCaptionSafety("Shoutout to Humza for building this!");
    expect(unsafe.ok).toBe(false);
    expect(unsafe.flaggedTerms).toContain("humza");

    const safe = checkCaptionSafety(
      buildAlgorithmLoreCaption(["WHEN PROD WORKS", "NO ONE TOUCHES IT"], "Classic Image Macro")
    );
    expect(safe.ok).toBe(true);
    expect(safe.flaggedTerms).toEqual([]);
  });

  it("enforces $0 default AI spend cap approval gate", () => {
    const free = estimateAiCost("deterministic-caption");
    expect(free.estimatedCostUsd).toBe(0);
    expect(free.requiresApproval).toBe(false);

    const paid = estimateAiCost("ai-image-draft", 2);
    expect(paid.estimatedCostUsd).toBeGreaterThan(0);
    expect(paid.requiresApproval).toBe(true);
  });

  it("validates Instagram dry-run packages and blocks unauthorised accounts", () => {
    const tpl = STARTER_TEMPLATES[0];
    const doc = MemeDocumentSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      templateId: tpl.id,
      width: 1080,
      height: 1350,
      layers: tpl.defaultLayers,
      captionMode: "long-lore-drop",
      captionText: buildAlgorithmLoreCaption(["SHIPPED IT", "ZERO DRAMA"], tpl.name),
    });

    const okPkg = buildInstagramDryRunPackage(doc, "@unsolicited.lore.drops", "Two lines of crisp meme text on a dark studio canvas.");
    expect(okPkg.ok).toBe(true);

    const badAccount = buildInstagramDryRunPackage(doc, "@some.other.account", "Valid alt text here.");
    expect(badAccount.ok).toBe(false);
  });

  it("supports layer opacity, rotation, hidden, lock, shadow and effect presets", () => {
    expect(TEXT_EFFECT_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of TEXT_EFFECT_PRESETS) {
      const layer = TextLayerSchema.parse({
        id: "fx",
        text: "TEST",
        x: 0.5,
        y: 0.5,
        opacity: 0.85,
        rotation: -10,
        hidden: false,
        locked: true,
        ...preset.patch,
      });
      expect(layer.effectPreset).toBe(preset.id);
      expect(layer.opacity).toBe(0.85);
      expect(layer.locked).toBe(true);
    }
  });
});
