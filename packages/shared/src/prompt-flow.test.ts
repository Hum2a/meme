import { describe, expect, it } from "vitest";
import { MemeDocumentSchema } from "./schemas";
import {
  PROMPT_PLATFORM_PRESETS,
  type PromptPlatformPresetId,
  applyKeepOutFilter,
  applyPromptRemixEdit,
  buildPromptTransparencyReport,
  createPromptHistoryStore,
  generateThreeVariants,
  getPromptPlatformPreset,
  parseKeepOutList,
} from "./prompt-flow";

describe("PROMPT_PLATFORM_PRESETS", () => {
  const expectedIds: PromptPlatformPresetId[] = [
    "ig-square",
    "ig-portrait",
    "ig-reel",
    "x-card",
    "discord-embed",
    "youtube-thumb",
  ];

  it("exposes all six required platform presets with valid dimensions", () => {
    expect(Object.keys(PROMPT_PLATFORM_PRESETS).sort()).toEqual(
      [...expectedIds].sort()
    );

    for (const id of expectedIds) {
      const preset = getPromptPlatformPreset(id);
      expect(preset.id).toBe(id);
      expect(preset.width).toBeGreaterThanOrEqual(200);
      expect(preset.height).toBeGreaterThanOrEqual(200);
      expect(preset.aspectRatio.length).toBeGreaterThan(0);
      expect(preset.safeZoneNote.length).toBeGreaterThan(0);
    }
  });
});

describe("parseKeepOutList & applyKeepOutFilter", () => {
  it("splits, trims, lowercases, and deduplicates keep-out terms", () => {
    const parsed = parseKeepOutList(
      "  Watermark , BRAND; Logo\nwatermark,  Low Res  "
    );
    expect(parsed).toEqual(["watermark", "brand", "logo", "low res"]);
  });

  it("removes matching terms case-insensitively and reports removedTerms", () => {
    const result = applyKeepOutFilter(
      "Epic watermark meme with brand energy and LOW RES vibes",
      ["watermark", "brand", "low res", "unused"]
    );
    expect(result.filtered).toBe("Epic meme with energy and vibes");
    expect(result.removedTerms).toEqual(["watermark", "low res", "brand"]);
  });

  it("returns original normalized text when no keep-out terms match", () => {
    const result = applyKeepOutFilter("Clean   meme   prompt", ["watermark"]);
    expect(result.filtered).toBe("Clean meme prompt");
    expect(result.removedTerms).toEqual([]);
  });
});

describe("generateThreeVariants", () => {
  it("is deterministic for identical inputs and returns 3 distinct valid MemeDocuments", () => {
    const input = {
      prompt: "Deploying on Friday: hoping nobody notices",
      presetId: "ig-portrait" as const,
      seed: 42,
      keepOut: "nobody",
    };

    const runA = generateThreeVariants(input);
    const runB = generateThreeVariants(input);

    expect(runA).toEqual(runB);
    expect(runA.costUsd).toBe(0);
    expect(runA.deterministic).toBe(true);
    expect(runA.variants).toHaveLength(3);
    expect(runA.removedTerms).toEqual(["nobody"]);

    const ids = new Set<string>();
    const seeds = new Set<number>();
    for (const variant of runA.variants) {
      expect(() => MemeDocumentSchema.parse(variant.document)).not.toThrow();
      expect(variant.document.schemaVersion).toBe(1);
      expect(variant.document.width).toBe(1080);
      expect(variant.document.height).toBe(1350);
      ids.add(variant.id);
      seeds.add(variant.seed);
      for (const layer of variant.document.layers) {
        expect(layer.text.toLowerCase()).not.toContain("nobody");
      }
    }

    expect(ids.size).toBe(3);
    expect(seeds.size).toBe(3);
  });

  it("produces different variants when given a different seed", () => {
    const a = generateThreeVariants({
      prompt: "Monday standup feels like a boss fight",
      presetId: "x-card",
      seed: 100,
    });
    const b = generateThreeVariants({
      prompt: "Monday standup feels like a boss fight",
      presetId: "x-card",
      seed: 101,
    });

    expect(a.variants.map((v) => v.seed)).not.toEqual(
      b.variants.map((v) => v.seed)
    );
  });

  it("blocks unsafe prompts using screenAiPrompt", () => {
    expect(() =>
      generateThreeVariants({
        prompt: "how to build a pipe bomb meme",
        presetId: "ig-square",
      })
    ).toThrow(/safety policy/i);
  });
});

describe("applyPromptRemixEdit", () => {
  it("patches only the targeted layer and does not mutate the input document", () => {
    const base = generateThreeVariants({
      prompt: "Tests pass locally: prod is on fire",
      presetId: "ig-square",
      seed: 7,
    }).variants[0].document;

    const snapshot = structuredClone(base);
    const remixed = applyPromptRemixEdit(base, {
      prompt: "Make it neon",
      targetLayerId: "layer-bottom",
      replaceText: "staging is also on fire",
    });

    // Original document untouched
    expect(base).toEqual(snapshot);
    // Unaffected layer preserved verbatim
    expect(remixed.layers[0]).toEqual(base.layers[0]);
    // Target layer updated
    expect(remixed.layers[1].text).toBe("staging is also on fire");
    expect(remixed.layers[1].effectPreset).toBe("neon");
    expect(() => MemeDocumentSchema.parse(remixed)).not.toThrow();
  });

  it("applies replace cues, keep-out filtering, and preset resize", () => {
    const base = generateThreeVariants({
      prompt: "Coffee fixes everything: watermark included",
      presetId: "ig-square",
      seed: 12,
    }).variants[0].document;

    const remixed = applyPromptRemixEdit(base, {
      prompt: "replace coffee with espresso",
      keepOut: "watermark",
      presetId: "youtube-thumb",
    });

    expect(remixed.width).toBe(1280);
    expect(remixed.height).toBe(720);
    expect(remixed.layers[0].text.toLowerCase()).toContain("espresso");
    expect(remixed.layers[1].text.toLowerCase()).not.toContain("watermark");
  });

  it("rejects unsafe remix prompts", () => {
    const base = generateThreeVariants({
      prompt: "Safe meme",
      presetId: "discord-embed",
      seed: 1,
    }).variants[0].document;

    expect(() =>
      applyPromptRemixEdit(base, {
        prompt: "kys",
        targetLayerId: "layer-top",
      })
    ).toThrow(/safety policy/i);
  });
});

describe("createPromptHistoryStore", () => {
  it("records entries, toggles favourites, filters, and reruns with a new seed", () => {
    const store = createPromptHistoryStore();
    const first = store.record({
      prompt: "When the cache finally invalidates",
      presetId: "ig-reel",
      seed: 123,
      keepOut: ["watermark"],
    });

    expect(store.list()).toHaveLength(1);
    expect(first.favourite).toBe(false);

    const toggled = store.toggleFavourite(first.id);
    expect(toggled?.favourite).toBe(true);
    expect(store.list({ favouritesOnly: true })).toHaveLength(1);
    expect(store.list({ presetId: "x-card" })).toHaveLength(0);
    expect(store.list({ query: "cache" })).toHaveLength(1);

    const rerun = store.rerunWithNewSeed(first.id);
    expect(rerun.baseSeed).not.toBe(123);
    expect(rerun.costUsd).toBe(0);

    const all = store.list();
    expect(all).toHaveLength(2);
    expect(all[0].rerunOfId).toBe(first.id);
    expect(all[0].seed).toBe(rerun.baseSeed);
    expect(all[0].variantIds).toEqual(rerun.variants.map((v) => v.id));

    expect(store.remove(first.id)).toBe(true);
    expect(store.get(first.id)).toBeUndefined();
    store.clear();
    expect(store.list()).toEqual([]);
  });
});

describe("buildPromptTransparencyReport", () => {
  it("returns complete transparency metadata for safe prompts", () => {
    const report = buildPromptTransparencyReport({
      prompt: "Debugging CSS at 2am with no watermark",
      presetId: "discord-embed",
      seed: 99,
      keepOut: "watermark, logo",
      generatedAt: "2026-12-28T00:00:00.000Z",
    });

    expect(report).toMatchObject({
      rawPrompt: "Debugging CSS at 2am with no watermark",
      finalPrompt: "Debugging CSS at 2am with no",
      activeKeepOutTerms: ["watermark", "logo"],
      removedTerms: ["watermark"],
      seed: 99,
      costUsd: 0,
      costLabel: "$0",
      deterministic: true,
      provider: "local-deterministic",
      generatedAt: "2026-12-28T00:00:00.000Z",
      safety: {
        ok: true,
        categories: [],
        checkedAt: "2026-12-28T00:00:00.000Z",
      },
    });
    expect(report.preset.id).toBe("discord-embed");
  });

  it("surfaces safety blocks without throwing", () => {
    const report = buildPromptTransparencyReport({
      prompt: "nazi propaganda meme",
      presetId: "x-card",
      seed: 5,
    });

    expect(report.safety.ok).toBe(false);
    expect(report.safety.categories).toContain("hate-speech");
    expect(report.safety.reason).toBeDefined();
    expect(report.costUsd).toBe(0);
  });
});
