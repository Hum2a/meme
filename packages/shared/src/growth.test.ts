import { describe, expect, it } from "vitest";
import { ALL_TEMPLATES } from "./templates";
import {
  HASHTAG_SETS,
  LORE_VOICE_GUIDE,
  MCP_PROMPTS,
  MCP_RESOURCES,
  generateEnhancedCaption,
  rankTemplatesByPerformance,
  suggestNextPosts,
} from "./growth";

describe("@meme/shared growth helpers", () => {
  it("defines @unsolicited.lore.drops voice guide, hashtag caps, and MCP metadata", () => {
    expect(LORE_VOICE_GUIDE.account).toBe("@unsolicited.lore.drops");
    expect(LORE_VOICE_GUIDE.allowPersonalNames).toBe(false);
    expect(LORE_VOICE_GUIDE.defaultMode).toBe("long-lore-drop");
    expect(LORE_VOICE_GUIDE.maxHashtags).toBe(10);

    for (const tags of Object.values(HASHTAG_SETS)) {
      expect(tags.length).toBeGreaterThan(0);
      expect(tags.length).toBeLessThanOrEqual(LORE_VOICE_GUIDE.maxHashtags);
    }

    expect(MCP_RESOURCES.length).toBeGreaterThanOrEqual(5);
    expect(MCP_PROMPTS.length).toBeGreaterThanOrEqual(3);
    for (const resource of MCP_RESOURCES) {
      expect(resource.uri).toMatch(/^meme:\/\//);
      expect(resource.mimeType).toBe("application/json");
    }
    const promptNames = MCP_PROMPTS.map((p) => p.name);
    expect(promptNames).toContain("generate_caption");
    expect(promptNames).toContain("suggest_next_posts");
    expect(promptNames).toContain("rank_templates_by_ig_performance");
  });

  it("enforces min-sample guard and exponential decay weighting in rankTemplatesByPerformance", () => {
    const [tplA, tplB, tplC] = ALL_TEMPLATES.slice(0, 3);
    const nowMs = Date.parse("2026-06-01T00:00:00.000Z");

    const ranked = rankTemplatesByPerformance(
      [tplA, tplB, tplC],
      [
        // tplA: only 2 samples (< minSamples 3), huge engagement should NOT deviate from prior
        {
          templateId: tplA.id,
          views: 100,
          likes: 50,
          shares: 25,
          saves: 25,
          postedAtIso: "2026-05-31T00:00:00.000Z",
        },
        {
          templateId: tplA.id,
          views: 100,
          likes: 50,
          shares: 25,
          saves: 25,
          postedAtIso: "2026-05-30T00:00:00.000Z",
        },
        // tplB: 3 recent strong samples
        {
          templateId: tplB.id,
          views: 1000,
          likes: 100,
          shares: 50,
          saves: 100,
          postedAtIso: "2026-05-31T00:00:00.000Z",
        },
        {
          templateId: tplB.id,
          views: 1000,
          likes: 80,
          shares: 40,
          saves: 90,
          postedAtIso: "2026-05-29T00:00:00.000Z",
        },
        {
          templateId: tplB.id,
          views: 1000,
          likes: 60,
          shares: 30,
          saves: 70,
          postedAtIso: "2026-05-25T00:00:00.000Z",
        },
        // tplC: 3 samples — old high engagement vs recent low engagement
        {
          templateId: tplC.id,
          views: 1000,
          likes: 200,
          shares: 100,
          saves: 150,
          postedAtIso: "2026-01-01T00:00:00.000Z",
        },
        {
          templateId: tplC.id,
          views: 1000,
          likes: 10,
          shares: 2,
          saves: 1,
          postedAtIso: "2026-05-31T00:00:00.000Z",
        },
        {
          templateId: tplC.id,
          views: 1000,
          likes: 10,
          shares: 2,
          saves: 1,
          postedAtIso: "2026-05-30T00:00:00.000Z",
        },
      ],
      { minSamples: 3, decayHalfLifeDays: 14, nowMs }
    );

    const byId = new Map(ranked.map((r) => [r.templateId, r]));
    expect(byId.get(tplA.id)?.deviatedFromPrior).toBe(false);
    expect(byId.get(tplA.id)?.samples).toBe(2);
    expect(byId.get(tplA.id)?.reason).toContain("neutral prior");

    expect(byId.get(tplB.id)?.deviatedFromPrior).toBe(true);
    expect(byId.get(tplC.id)?.deviatedFromPrior).toBe(true);

    // Decay pulls tplC down toward its recent low posts so tplB outranks tplC
    expect(byId.get(tplB.id)!.score).toBeGreaterThan(byId.get(tplC.id)!.score);
    expect(ranked[0].templateId).toBe(tplB.id);
    // Neutral prior is mean of eligible (tplB, tplC), strictly between them
    expect(byId.get(tplA.id)!.score).toBeLessThan(byId.get(tplB.id)!.score);
    expect(byId.get(tplA.id)!.score).toBeGreaterThan(byId.get(tplC.id)!.score);
  });

  it("suggests next posts balancing categories and avoiding recent repeats", () => {
    const recent = ALL_TEMPLATES.filter((t) => t.category === "classic").slice(0, 3);
    const suggestions = suggestNextPosts(
      ALL_TEMPLATES,
      recent.map((t) => ({ templateId: t.id, category: t.category })),
      5
    );

    expect(suggestions.length).toBe(5);
    const recentIds = new Set(recent.map((t) => t.id));
    for (const s of suggestions) {
      expect(recentIds.has(s.templateId)).toBe(false);
      expect(s.hashtags.length).toBeLessThanOrEqual(LORE_VOICE_GUIDE.maxHashtags);
    }

    // With 5 slots and 4 non-classic categories, every non-classic category should appear
    const categories = new Set(suggestions.map((s) => s.category));
    expect(categories.size).toBeGreaterThanOrEqual(4);
    expect(categories.has("classic")).toBe(false);
  });

  it("generates requested deterministic caption variants passing safety check", () => {
    const tpl = ALL_TEMPLATES[0];
    const result = generateEnhancedCaption({
      templateId: tpl.id,
      templateName: tpl.name,
      lines: ["PROD IS GREEN", "NOBODY BREATHE"],
      mode: "long-lore-drop",
      tone: "archival",
      series: "Archive #042",
      variants: 4,
      category: tpl.category,
    });

    expect(result.costUsd).toBe(0);
    expect(result.variants.length).toBe(4);
    const uniqueCaptions = new Set(result.variants.map((v) => v.caption));
    expect(uniqueCaptions.size).toBeGreaterThanOrEqual(3);

    for (const variant of result.variants) {
      expect(variant.tone).toBe("archival");
      expect(variant.mode).toBe("long-lore-drop");
      expect(variant.series).toBe("Archive #042");
      expect(variant.caption).toContain("[Archive #042]");
      expect(variant.safety.ok).toBe(true);
      expect(variant.safety.flaggedTerms).toEqual([]);
    }
  });

  it("flags restricted personal names in generateEnhancedCaption safety result", () => {
    const tpl = ALL_TEMPLATES[0];
    const result = generateEnhancedCaption({
      templateId: tpl.id,
      templateName: tpl.name,
      lines: ["SHOUTOUT TO HUMZA"],
      mode: "short",
      tone: "deadpan",
      variants: 1,
    });

    expect(result.variants.length).toBe(1);
    expect(result.variants[0].safety.ok).toBe(false);
    expect(result.variants[0].safety.flaggedTerms).toContain("humza");
  });
});
