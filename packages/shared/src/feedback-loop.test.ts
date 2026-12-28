import { describe, expect, it } from "vitest";
import {
  applyDecayingFeedbackToRanking,
  buildCaptionWinnerWeights,
  buildWeeklyGrowthDigest,
  summarizeAudienceSnapshot,
  type AudienceSnapshotInput,
} from "./feedback-loop";

describe("@meme/shared feedback-loop helpers", () => {
  describe("applyDecayingFeedbackToRanking", () => {
    it("clamps outlier positive and negative feedback to [-maxDelta, +maxDelta]", () => {
      const nowMs = Date.parse("2026-06-15T00:00:00.000Z");
      const baseScores = {
        "tpl-a": 1.0,
        "tpl-b": 1.0,
        "tpl-c": 0.5,
      };

      const adjusted = applyDecayingFeedbackToRanking(
        baseScores,
        [
          { templateId: "tpl-a", delta: 5.0, occurredAtIso: "2026-06-15T00:00:00.000Z" },
          { templateId: "tpl-b", delta: -10.0, occurredAtIso: "2026-06-15T00:00:00.000Z" },
          { templateId: "unknown-tpl", delta: 2.0, occurredAtIso: "2026-06-15T00:00:00.000Z" },
        ],
        { maxDelta: 0.35, halfLifeDays: 14, nowMs }
      );

      expect(adjusted["tpl-a"]).toBeCloseTo(1.35, 6);
      expect(adjusted["tpl-b"]).toBeCloseTo(0.65, 6);
      expect(adjusted["tpl-c"]).toBeCloseTo(0.5, 6);
      expect("unknown-tpl" in adjusted).toBe(false);
    });

    it("applies exponential decay with halfLifeDays", () => {
      const nowMs = Date.parse("2026-06-15T00:00:00.000Z");
      const baseScores = {
        "tpl-recent": 1.0,
        "tpl-one-halflife": 1.0,
        "tpl-two-halflives": 1.0,
      };

      const adjusted = applyDecayingFeedbackToRanking(
        baseScores,
        [
          { templateId: "tpl-recent", delta: 0.2, occurredAtIso: "2026-06-15T00:00:00.000Z" },
          {
            templateId: "tpl-one-halflife",
            delta: 0.2,
            occurredAtIso: "2026-06-01T00:00:00.000Z", // 14 days ago
          },
          {
            templateId: "tpl-two-halflives",
            delta: 0.2,
            occurredAtIso: "2026-05-18T00:00:00.000Z", // 28 days ago
          },
        ],
        { halfLifeDays: 14, maxDelta: 0.35, nowMs }
      );

      expect(adjusted["tpl-recent"]).toBeCloseTo(1.2, 6);
      expect(adjusted["tpl-one-halflife"]).toBeCloseTo(1.1, 6);
      expect(adjusted["tpl-two-halflives"]).toBeCloseTo(1.05, 6);
    });

    it("respects custom maxDelta and ignores non-finite deltas", () => {
      const nowMs = Date.parse("2026-06-15T00:00:00.000Z");
      const adjusted = applyDecayingFeedbackToRanking(
        { "tpl-a": 1.0 },
        [
          { templateId: "tpl-a", delta: Number.NaN, occurredAtIso: "2026-06-15T00:00:00.000Z" },
          { templateId: "tpl-a", delta: 0.8, occurredAtIso: "2026-06-15T00:00:00.000Z" },
        ],
        { maxDelta: 0.15, nowMs }
      );

      expect(adjusted["tpl-a"]).toBeCloseTo(1.15, 6);
    });
  });

  describe("buildCaptionWinnerWeights", () => {
    it("normalizes average engagement weights per tone, mode, and length band", () => {
      const weights = buildCaptionWinnerWeights([
        { tone: "deadpan", mode: "long-lore-drop", lengthChars: 220, engagementScore: 0.6 },
        { tone: "deadpan", mode: "long-lore-drop", lengthChars: 260, engagementScore: 0.6 },
        { tone: "chaotic", mode: "short", lengthChars: 80, engagementScore: 0.2 },
        { tone: "archival", mode: "long-lore-drop", lengthChars: 340, engagementScore: 0.4 },
      ]);

      expect(weights.sampleCount).toBe(4);

      const toneSum = Object.values(weights.byTone).reduce((a, b) => a + b, 0);
      expect(toneSum).toBeCloseTo(1, 5);
      expect(weights.byTone.deadpan).toBeCloseTo(0.5, 5);
      expect(weights.byTone.archival).toBeCloseTo(1 / 3, 5);
      expect(weights.byTone.chaotic).toBeCloseTo(1 / 6, 5);

      const modeSum = Object.values(weights.byMode).reduce((a, b) => a + b, 0);
      expect(modeSum).toBeCloseTo(1, 5);
      expect(weights.byMode["long-lore-drop"]).toBeGreaterThan(weights.byMode.short);

      const bandSum = Object.values(weights.byLengthBand).reduce(
        (a, b) => a + (b ?? 0),
        0
      );
      expect(bandSum).toBeCloseTo(1, 5);
      expect(weights.idealLengthBand).toBe("medium");
    });

    it("handles empty examples cleanly", () => {
      const weights = buildCaptionWinnerWeights([]);
      expect(weights).toEqual({
        byTone: {},
        byMode: {},
        byLengthBand: {},
        idealLengthBand: null,
        sampleCount: 0,
      });
    });
  });

  describe("summarizeAudienceSnapshot", () => {
    it("computes net follower delta, growth rate %, and aggregate-only demographic shares", () => {
      const rawWithPii = [
        {
          date: "2026-06-08",
          followers: 1200,
          ageBandCounts: { "18-24": 300, "25-34": 600, "35-44": 300 },
          topRegions: ["US", "UK", "US", "CA"],
          email: "should-not-leak@example.com",
          username: "private_user",
        },
        {
          date: "2026-06-01",
          followers: 1000,
          ageBandCounts: { "18-24": 400, "25-34": 600 },
          topRegions: ["US"],
          followerIds: ["u1", "u2"],
        },
      ] as unknown as AudienceSnapshotInput[];

      const summary = summarizeAudienceSnapshot(rawWithPii);

      expect(summary.snapshotCount).toBe(2);
      expect(summary.startDate).toBe("2026-06-01");
      expect(summary.endDate).toBe("2026-06-08");
      expect(summary.startFollowers).toBe(1000);
      expect(summary.endFollowers).toBe(1200);
      expect(summary.netFollowerDelta).toBe(200);
      expect(summary.growthRatePct).toBeCloseTo(20, 2);
      expect(summary.ageBandShares).toEqual({
        "18-24": 0.25,
        "25-34": 0.5,
        "35-44": 0.25,
      });
      expect(summary.topRegions).toEqual(["US", "UK", "CA"]);

      // Verify no PII fields leaked into summary
      const serialized = JSON.stringify(summary);
      expect(serialized).not.toContain("should-not-leak");
      expect(serialized).not.toContain("private_user");
      expect(serialized).not.toContain("followerIds");
      expect(serialized).not.toContain("email");
    });

    it("returns safe defaults for empty snapshot arrays", () => {
      expect(summarizeAudienceSnapshot([])).toEqual({
        snapshotCount: 0,
        startDate: null,
        endDate: null,
        startFollowers: 0,
        endFollowers: 0,
        netFollowerDelta: 0,
        growthRatePct: 0,
        ageBandShares: {},
        topRegions: [],
      });
    });
  });

  describe("buildWeeklyGrowthDigest", () => {
    it("produces structured digest fields and formatted markdown", () => {
      const digest = buildWeeklyGrowthDigest({
        periodLabel: "2026-W24",
        topPosts: [
          {
            title: "Production Deploy Friday",
            templateId: "drake-hotline",
            engagementScore: 0.4125,
            views: 4200,
            saves: 190,
            shares: 85,
          },
          {
            title: "Archive Exhibit #19",
            templateId: "two-buttons",
          },
        ],
        queuedCount: 7,
        suggestedExperiment: "Test archival tone vs deadpan tone on evening slots",
      });

      expect(digest.periodLabel).toBe("2026-W24");
      expect(digest.queuedCount).toBe(7);
      expect(digest.topPosts).toHaveLength(2);
      expect(digest.suggestedExperiment).toContain("archival tone");
      expect(digest.summary).toContain("2026-W24");
      expect(digest.summary).toContain("7 post(s) queued");

      expect(digest.markdown).toContain("# Weekly Growth Digest — 2026-W24");
      expect(digest.markdown).toContain("## Top Posts");
      expect(digest.markdown).toContain("**Production Deploy Friday**");
      expect(digest.markdown).toContain("template: `drake-hotline`");
      expect(digest.markdown).toContain("score: 0.4125");
      expect(digest.markdown).toContain("views: 4200");
      expect(digest.markdown).toContain("saves: 190");
      expect(digest.markdown).toContain("shares: 85");
      expect(digest.markdown).toContain("## Queue Status");
      expect(digest.markdown).toContain("7 post(s) queued");
      expect(digest.markdown).toContain("## Suggested Experiment");
      expect(digest.markdown).toContain(
        "Test archival tone vs deadpan tone on evening slots"
      );
    });

    it("handles empty topPosts gracefully in markdown", () => {
      const digest = buildWeeklyGrowthDigest({
        periodLabel: "2026-W25",
        topPosts: [],
        queuedCount: 0,
        suggestedExperiment: "Publish 3 comparison memes to test save rate",
      });

      expect(digest.markdown).toContain("- No posts recorded for this period.");
      expect(digest.summary).toContain("No top posts recorded yet");
    });
  });
});
