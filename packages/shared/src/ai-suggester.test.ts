import { describe, expect, it } from "vitest";
import {
  AI_SUGGESTER_COST_USD,
  AI_SUGGESTER_PROVENANCE,
  CRINGE_PHRASE_RULES,
  ENRICHED_TEMPLATE_CATALOG,
  createCaptionAbTracker,
  createNegativeFeedbackStore,
  createRunningGagMemory,
  detectCringePhrases,
  enrichTemplateMetadata,
  findSimilarTemplates,
  getEnrichedTemplateMetadata,
  listEnrichedTemplates,
  suggestTemplatesForSituation,
} from "./ai-suggester";
import { ALL_TEMPLATES } from "./templates";

const NOW_ISO = "2026-12-29T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

function daysAgoIso(days: number): string {
  return new Date(NOW_MS - days * 86_400_000).toISOString();
}

describe("@meme/shared ai-suggester (slice-e)", () => {
  describe("provenance and cost", () => {
    it("exports deterministic-local provenance and zero cost", () => {
      expect(AI_SUGGESTER_PROVENANCE).toBe("deterministic-local");
      expect(AI_SUGGESTER_COST_USD).toBe(0);
    });
  });

  describe("createRunningGagMemory", () => {
    it("adds, deduplicates by scope+phrase, increments useCount, and supports export/import", () => {
      const memory = createRunningGagMemory();
      const first = memory.add({
        phrase: "Deploy on Friday",
        lore: "The group chat immediately opens status page",
        scope: "team-dev",
        tags: ["Dev", "Outage"],
        callbackTemplates: ["As foretold by {phrase}"],
        nowIso: daysAgoIso(5),
      });
      expect(first.useCount).toBe(1);
      expect(first.tags).toEqual(["dev", "outage"]);

      // Re-adding same normalized phrase in same scope merges and increments useCount
      const second = memory.add({
        phrase: "deploy on friday!",
        scope: "team-dev",
        tags: ["friday"],
        nowIso: NOW_ISO,
      });
      expect(second.id).toBe(first.id);
      expect(second.useCount).toBe(2);
      expect(second.tags).toEqual(["dev", "outage", "friday"]);
      expect(memory.size()).toBe(1);

      // Different scope stays separate
      const otherScope = memory.add({
        phrase: "Deploy on Friday",
        scope: "other-team",
        nowIso: NOW_ISO,
      });
      expect(otherScope.id).not.toBe(first.id);
      expect(memory.size()).toBe(2);

      // Export & import round-trip
      const snapshot = memory.exportState();
      const restored = createRunningGagMemory(snapshot);
      expect(restored.size()).toBe(2);
      expect(restored.get(first.id)?.useCount).toBe(2);
      expect(restored.markUsed(first.id, NOW_ISO)?.useCount).toBe(3);

      expect(restored.remove(otherScope.id)).toBe(true);
      expect(restored.remove("missing")).toBe(false);
      restored.clear();
      expect(restored.size()).toBe(0);
    });

    it("finds relevant gags with scope preference, tag matching, and recency decay", () => {
      const memory = createRunningGagMemory();
      memory.add({
        phrase: "coffee machine lore",
        lore: "office espresso breaks every Monday",
        scope: "office",
        tags: ["office", "monday"],
        callbackTemplates: ["Another chapter in {phrase}."],
        nowIso: daysAgoIso(1),
      });
      memory.add({
        phrase: "printer uprising",
        lore: "paper jam during board meeting",
        scope: "office",
        tags: ["office", "hardware"],
        nowIso: daysAgoIso(120),
      });
      memory.add({
        phrase: "global snack tax",
        lore: "everybody owes one pretzel",
        scope: "global",
        tags: ["snacks"],
        nowIso: daysAgoIso(2),
      });

      const matches = memory.findRelevant("Monday office coffee machine broke again", {
        scope: "office",
        nowMs: NOW_MS,
      });
      expect(matches.length).toBeGreaterThanOrEqual(1);
      expect(matches[0]!.entry.phrase).toBe("coffee machine lore");
      expect(matches[0]!.callbackLine).toBe("Another chapter in coffee machine lore.");
      expect(matches[0]!.matchedTerms.length).toBeGreaterThan(0);

      // Global gag still visible in office scope
      const snackMatches = memory.findRelevant("snack tax time", {
        scope: "office",
        nowMs: NOW_MS,
      });
      expect(snackMatches[0]!.entry.phrase).toBe("global snack tax");
    });

    it("rejects empty phrases", () => {
      const memory = createRunningGagMemory();
      expect(() => memory.add({ phrase: "   " })).toThrow();
    });
  });

  describe("createCaptionAbTracker", () => {
    it("computes raw pickRate, smoothed Bayesian pickRate, and Wilson lower bound", () => {
      const tracker = createCaptionAbTracker({
        priorAlpha: 2,
        priorBeta: 2,
        minSampleSize: 5,
      });

      // Lucky 1/1 variant
      tracker.recordExposure("lucky", ["other"], {
        winnerMeta: { tone: "chaotic", templateId: "classic-macro" },
        loserMeta: { other: { tone: "dry", templateId: "side-by-side" } },
        occurredAtIso: NOW_ISO,
      });

      // Proven 16/20 variant
      for (let i = 0; i < 16; i += 1) {
        tracker.recordExposure("proven", ["weak"], {
          winnerMeta: { tone: "deadpan", templateId: "approve-reject" },
          loserMeta: { weak: { tone: "hype", templateId: "classic-macro" } },
          occurredAtIso: NOW_ISO,
        });
      }
      for (let i = 0; i < 4; i += 1) {
        tracker.recordSkip("proven", { tone: "deadpan", templateId: "approve-reject" }, NOW_ISO);
      }

      const lucky = tracker.getVariantStats("lucky")!;
      const proven = tracker.getVariantStats("proven")!;

      expect(lucky.pickRate).toBe(1);
      expect(lucky.sampleSufficient).toBe(false);
      expect(proven.pickRate).toBe(0.8);
      expect(proven.sampleSufficient).toBe(true);

      // Proven 16/20 must outrank lucky 1/1 after smoothing
      const ranked = tracker.rankVariants(["lucky", "proven", "unseen"]);
      expect(ranked.map((r) => r.variantId)).toEqual(["proven", "lucky", "unseen"]);
      expect(proven.wilsonLowerBound).toBeGreaterThan(lucky.wilsonLowerBound);

      // Dimension aggregation works cleanly
      const templateSignals = tracker.getDimensionSignals("templateId");
      expect(templateSignals["approve-reject"]!.qualityMultiplier).toBeGreaterThan(1);
      expect(tracker.getTemplateQualitySignal("approve-reject")).toBeGreaterThan(1);
      expect(tracker.getTemplateQualitySignal("nonexistent")).toBe(1);

      // State round-trip
      const exported = tracker.exportState();
      const restored = createCaptionAbTracker({ priorAlpha: 2, priorBeta: 2, minSampleSize: 5 });
      restored.importState(exported);
      expect(restored.getVariantStats("proven")?.picks).toBe(16);
    });

    it("handles recordPick with loserIds and clear", () => {
      const tracker = createCaptionAbTracker();
      const winner = tracker.recordPick("a", {
        loserIds: ["b", "c"],
        meta: { angle: "deadpan-report" },
      });
      expect(winner.picks).toBe(1);
      expect(winner.impressions).toBe(1);
      expect(tracker.getVariantStats("b")?.skips).toBe(1);
      expect(tracker.getVariantStats("c")?.skips).toBe(1);
      tracker.clear();
      expect(tracker.getVariantStats("a")).toBeUndefined();
    });
  });

  describe("detectCringePhrases", () => {
    it("passes clean, original deadpan copy with zero hits", () => {
      expect(CRINGE_PHRASE_RULES.length).toBeGreaterThan(25);
      const res = detectCringePhrases(
        "I opened one spreadsheet at 9am and lost custody of my afternoon."
      );
      expect(res.ok).toBe(true);
      expect(res.flagged).toBe(false);
      expect(res.cringeScore).toBe(0);
      expect(res.severity).toBe("none");
      expect(res.hits).toEqual([]);
      expect(res.provenance).toBe("deterministic-local");
      expect(res.estimatedCostUsd).toBe(0);
    });

    it("flags clichés, dated slang, engagement bait, and corporate buzzwords", () => {
      const res = detectCringePhrases(
        "Nobody: literally nobody. Tell me you're on fleek without telling me — tag a friend who calls this a game-changer!"
      );
      expect(res.ok).toBe(false);
      expect(res.flagged).toBe(true);
      expect(res.severity).toBe("high");
      expect(res.cringeScore).toBeGreaterThanOrEqual(45);

      const categories = new Set(res.hits.map((h) => h.category));
      expect(categories.has("cliche")).toBe(true);
      expect(categories.has("dated-slang")).toBe(true);
      expect(categories.has("engagement-bait")).toBe(true);
      expect(categories.has("corporate-buzzword")).toBe(true);
      expect(res.suggestedRewrite).not.toMatch(/on fleek/i);
      expect(res.suggestedRewrite).not.toMatch(/tag a friend who/i);
    });

    it("respects allowList, extraBannedPhrases, threshold, and smart quotes", () => {
      const allowed = detectCringePhrases("That chef’s kiss finish was great", {
        allowList: ["chef's kiss"],
      });
      expect(allowed.flagged).toBe(false);
      expect(allowed.ok).toBe(true);

      const custom = detectCringePhrases("We entered goblin mode at noon", {
        extraBannedPhrases: ["goblin mode"],
        threshold: 15,
      });
      expect(custom.flagged).toBe(true);
      expect(custom.ok).toBe(false);
      expect(custom.hits[0]!.phrase).toBe("goblin mode");
    });

    it("handles empty string gracefully", () => {
      const res = detectCringePhrases("   ");
      expect(res.ok).toBe(true);
      expect(res.flagged).toBe(false);
      expect(res.cringeScore).toBe(0);
    });
  });

  describe("template metadata enrichment over ALL_TEMPLATES", () => {
    it("enriches every single template in ALL_TEMPLATES with mechanic, roles, slots, panels, and examples", () => {
      expect(ENRICHED_TEMPLATE_CATALOG.length).toBe(ALL_TEMPLATES.length);
      for (const meta of ENRICHED_TEMPLATE_CATALOG) {
        expect(meta.templateId.length).toBeGreaterThan(0);
        expect(meta.roles.length).toBeGreaterThan(0);
        expect(meta.captionSlots).toBeGreaterThan(0);
        expect(meta.panelCount).toBeGreaterThan(0);
        expect(meta.examples.length).toBeGreaterThan(0);
        expect(meta.bestFor.length).toBeGreaterThan(0);
        expect(meta.keywords.length).toBeGreaterThan(0);
      }

      const approveReject = getEnrichedTemplateMetadata("approve-reject");
      expect(approveReject?.mechanic).toBe("reject-approve");
      expect(approveReject?.panelCount).toBe(2);
      expect(approveReject?.roles).toEqual(["reject", "approve"]);

      const galaxy = getEnrichedTemplateMetadata("expanding-galaxy");
      expect(galaxy?.mechanic).toBe("escalation-ladder");
      expect(galaxy?.panelCount).toBe(4);
    });

    it("derives valid fallback metadata for a brand-new custom template", () => {
      const meta = enrichTemplateMetadata({
        id: "custom-new-meme",
        slug: "custom-new-meme",
        name: "Custom Tier Breakdown",
        description: "Rank snacks quickly",
        category: "comparison",
        width: 1080,
        height: 1350,
        license: "original",
        source: "unit-test",
        tags: ["tier", "custom"],
        artworkSvg: "<svg></svg>",
        defaultLayers: [
          {
            id: "top",
            text: "Top",
            x: 0.5,
            y: 0.2,
            fontFamily: "Anton",
            fill: "#fff",
            stroke: "#000",
            strokeWidth: 4,
            maxWidth: 0.9,
            fontSize: 0.06,
            uppercase: true,
            align: "center",
          },
          {
            id: "bottom",
            text: "Bottom",
            x: 0.5,
            y: 0.8,
            fontFamily: "Anton",
            fill: "#fff",
            stroke: "#000",
            strokeWidth: 4,
            maxWidth: 0.9,
            fontSize: 0.06,
            uppercase: true,
            align: "center",
          },
        ],
      });
      expect(meta.mechanic).toBe("ranking-tier");
      expect(meta.aspectRatio).toBe("4:5");
      expect(meta.captionSlots).toBe(2);
      expect(meta.roles).toEqual(["top", "bottom"]);
    });

    it("filters catalog via listEnrichedTemplates", () => {
      const escalations = listEnrichedTemplates({
        mechanic: "escalation-ladder",
        panelCount: 4,
      });
      expect(escalations.length).toBeGreaterThanOrEqual(1);
      expect(escalations.every((t) => t.mechanic === "escalation-ladder" && t.panelCount === 4)).toBe(true);
    });
  });

  describe("findSimilarTemplates", () => {
    it("returns same-mechanic alternatives excluding the target template", () => {
      const similar = findSimilarTemplates("side-by-side", { limit: 3 });
      expect(similar.length).toBeGreaterThan(0);
      expect(similar.every((s) => s.templateId !== "side-by-side")).toBe(true);
      expect(similar.every((s) => s.sameMechanic)).toBe(true);
      expect(similar.every((s) => s.mechanic === "expectation-reality")).toBe(true);
    });

    it("returns empty array for unknown template", () => {
      expect(findSimilarTemplates("does-not-exist-xyz")).toEqual([]);
    });

    it("supports same-category fallback when requested", () => {
      const similar = findSimilarTemplates("approve-reject", {
        limit: 4,
        includeSameCategoryFallback: true,
      });
      expect(similar.length).toBe(4);
      expect(similar.every((s) => s.category === "comparison")).toBe(true);
    });
  });

  describe("createNegativeFeedbackStore", () => {
    it("tracks 'not this vibe' dismissals, decays over time, supports undo and suppression", () => {
      const store = createNegativeFeedbackStore();
      const rec = store.dismiss({
        templateId: "approve-reject",
        mechanic: "reject-approve",
        situation: "preferring iced coffee over sleep",
        reason: "overused",
        occurredAtIso: NOW_ISO,
      });

      const meta = getEnrichedTemplateMetadata("approve-reject")!;
      const freshPenalty = store.getPenalty(meta, {
        situation: "preferring iced coffee over hot coffee",
        nowMs: NOW_MS,
        halfLifeDays: 14,
      });
      expect(freshPenalty.total).toBeGreaterThan(0.5);
      expect(freshPenalty.reasons.length).toBeGreaterThan(0);

      // Exponential decay reduces penalty after 28 days (2 half-lives -> ~25%)
      const oldPenalty = store.getPenalty(meta, {
        situation: "preferring iced coffee over hot coffee",
        nowMs: NOW_MS + 28 * 86_400_000,
        halfLifeDays: 14,
      });
      expect(oldPenalty.total).toBeLessThan(freshPenalty.total * 0.35);

      // Second strong dismissal pushes template over suppression threshold
      store.dismiss({
        templateId: "approve-reject",
        mechanic: "reject-approve",
        reason: "not-this-vibe",
        occurredAtIso: NOW_ISO,
      });
      expect(
        store.isSuppressed("approve-reject", {
          situation: "preferring iced coffee",
          nowMs: NOW_MS,
        })
      ).toBe(true);

      // Export / import round-trip
      const restored = createNegativeFeedbackStore(store.exportState());
      expect(restored.list().length).toBe(2);
      expect(restored.undo(rec.id)).toBe(true);
      expect(restored.list().length).toBe(1);
    });
  });

  describe("suggestTemplatesForSituation", () => {
    it("matches situation intent, includes slotHints and same-mechanic similarTemplates", () => {
      const res = suggestTemplatesForSituation({
        situation: "expectation vs reality of having a quiet weekend vs fixing DNS for six hours",
        panelCount: 2,
        limit: 5,
        nowMs: NOW_MS,
      });

      expect(res.provenance).toBe("deterministic-local");
      expect(res.estimatedCostUsd).toBe(0);
      expect(res.lowConfidence).toBe(false);
      expect(res.fallbackProposal).toBeNull();
      expect(res.suggestions.length).toBe(5);
      expect(res.suggestions[0]!.templateId).toBe("side-by-side");
      expect(res.suggestions[0]!.slotHints.length).toBeGreaterThan(0);
      expect(res.suggestions[0]!.similarTemplates.length).toBeGreaterThan(0);
    });

    it("respects strict panelCount and captionSlots constraints", () => {
      const res = suggestTemplatesForSituation({
        situation: "4 escalating stages of debugging a tiny typo in production",
        panelCount: 4,
        strictSlotMatch: true,
        limit: 4,
        nowMs: NOW_MS,
      });

      expect(res.suggestions.length).toBeGreaterThan(0);
      expect(res.suggestions.every((s) => s.panelCount === 4)).toBe(true);
      expect(res.suggestions[0]!.mechanic).toBe("escalation-ladder");
    });

    it("applies bounded exponential decay trending boost", () => {
      const base = suggestTemplatesForSituation({
        situation: "hot take about morning standup meetings",
        trendingSignals: [
          {
            templateId: "boardroom-pitch",
            score: 5, // intentionally huge; must be clamped to maxTrendingBoost
            occurredAtIso: daysAgoIso(0),
            label: "office meme wave",
          },
        ],
        maxTrendingBoost: 0.3,
        nowMs: NOW_MS,
      });

      const boardroomFresh = base.suggestions.find((s) => s.templateId === "boardroom-pitch");
      expect(boardroomFresh).toBeDefined();
      expect(boardroomFresh!.score.trendingBoost).toBe(0.3);

      const stale = suggestTemplatesForSituation({
        situation: "hot take about morning standup meetings",
        trendingSignals: [
          {
            templateId: "boardroom-pitch",
            score: 0.3,
            occurredAtIso: daysAgoIso(28), // 2 half-lives ago -> 0.075
          },
        ],
        halfLifeDays: 14,
        maxTrendingBoost: 0.3,
        limit: 20,
        nowMs: NOW_MS,
      });
      const boardroomStale = stale.suggestions.find((s) => s.templateId === "boardroom-pitch");
      expect(boardroomStale).toBeDefined();
      expect(boardroomStale!.score.trendingBoost).toBeCloseTo(0.075, 3);
      expect(boardroomFresh!.score.totalScore).toBeGreaterThan(boardroomStale!.score.totalScore);
    });

    it("downranks and suppresses templates dismissed via 'not this vibe' feedback", () => {
      const negativeFeedback = createNegativeFeedbackStore();
      negativeFeedback.dismiss({
        templateId: "side-by-side",
        mechanic: "expectation-reality",
        situation: "expectation vs reality quiet weekend",
        strength: 1.5,
        occurredAtIso: NOW_ISO,
      });
      negativeFeedback.dismiss({
        templateId: "side-by-side",
        mechanic: "expectation-reality",
        situation: "expectation vs reality quiet weekend",
        strength: 1.5,
        occurredAtIso: NOW_ISO,
      });

      const res = suggestTemplatesForSituation({
        situation: "expectation vs reality quiet weekend",
        panelCount: 2,
        negativeFeedback,
        nowMs: NOW_MS,
      });

      expect(res.suppressedTemplateIds).toContain("side-by-side");
      expect(res.suggestions.some((s) => s.templateId === "side-by-side")).toBe(false);
    });

    it("integrates running-gag memory and A/B pick-rate signals", () => {
      const memory = createRunningGagMemory();
      memory.add({
        phrase: "taxing the group chat",
        lore: "every screenshot costs one apology",
        scope: "friends",
        tags: ["group", "chat"],
        nowIso: NOW_ISO,
      });

      const abTracker = createCaptionAbTracker();
      for (let i = 0; i < 10; i += 1) {
        abTracker.recordExposure("v_chat", ["v_other"], {
          winnerMeta: { templateId: "chat-screenshot-ui" },
          loserMeta: { v_other: { templateId: "classic-macro" } },
          occurredAtIso: NOW_ISO,
        });
      }

      const res = suggestTemplatesForSituation({
        situation: "group chat DM screenshot taxing the group chat",
        runningGagMemory: memory,
        runningGagScope: "friends",
        abTracker,
        nowMs: NOW_MS,
      });

      expect(res.relevantGags.length).toBeGreaterThanOrEqual(1);
      expect(res.relevantGags[0]!.entry.phrase).toBe("taxing the group chat");
      const chatUi = res.suggestions.find((s) => s.templateId === "chat-screenshot-ui");
      expect(chatUi).toBeDefined();
      expect(chatUi!.score.abQualityBoost).toBeGreaterThan(0);
    });

    it("returns a fallback generated-base proposal when confidence is low", () => {
      const res = suggestTemplatesForSituation({
        situation: "zxqv bnmw qwrty plkj",
        panelCount: 3,
        lowConfidenceThreshold: 0.25,
        nowMs: NOW_MS,
      });

      expect(res.lowConfidence).toBe(true);
      expect(res.fallbackProposal).not.toBeNull();
      expect(res.fallbackProposal!.recommendedLayout).toBe("three-strip");
      expect(res.fallbackProposal!.panelCount).toBe(3);
      expect(res.fallbackProposal!.captionSlots.length).toBeGreaterThan(0);
      expect(res.fallbackProposal!.estimatedCostUsd).toBe(0);
      expect(res.fallbackProposal!.provenance).toBe("deterministic-local");
    });

    it("returns fallback proposal when strict constraints eliminate all templates", () => {
      const res = suggestTemplatesForSituation({
        situation: "tiny 17-panel epic",
        panelCount: 17,
        strictSlotMatch: true,
        nowMs: NOW_MS,
      });

      expect(res.suggestions).toEqual([]);
      expect(res.lowConfidence).toBe(true);
      expect(res.topConfidence).toBe(0);
      expect(res.fallbackProposal).not.toBeNull();
      expect(res.fallbackProposal!.recommendedLayout).toBe("six-grid");
    });
  });
});
