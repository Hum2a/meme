import { describe, expect, it } from "vitest";
import {
  TRENDING_SURFACE_WINDOWS_HOURS,
  computeTrendingScore,
  extractHashtags,
  rankTrendingBySurface,
  type TrendingItemInput,
} from "./discovery";

const HOUR_MS = 60 * 60 * 1000;
const BASE_NOW_MS = Date.parse("2026-12-28T12:00:00.000Z");

describe("@meme/shared discovery — extractHashtags", () => {
  it("extracts unicode tags, normalizes lowercase, and deduplicates preserving order", () => {
    const caption =
      "Check this #MemeDrop! Also #Café_2026 #memedrop #東京 #MEMEDROP #café_2026 and #lore_v2";
    const result = extractHashtags(caption);

    expect(result).toEqual({
      tags: ["memedrop", "café_2026", "東京", "lore_v2"],
      droppedCount: 0,
    });
  });

  it("ignores URL fragments and mid-word hashes", () => {
    const caption = "See https://example.com/page#anchor foo#bar #ValidTag #another1";
    const result = extractHashtags(caption);

    expect(result).toEqual({
      tags: ["validtag", "another1"],
      droppedCount: 0,
    });
  });

  it("enforces default anti-spam cap of 10 and reports droppedCount", () => {
    const tags = Array.from({ length: 14 }, (_, i) => `#tag${i + 1}`);
    const caption = `Spam burst ${tags.join(" ")} #TAG1 #tag2`;
    const result = extractHashtags(caption);

    expect(result.tags).toHaveLength(10);
    expect(result.tags).toEqual(Array.from({ length: 10 }, (_, i) => `tag${i + 1}`));
    expect(result.droppedCount).toBe(4);
  });

  it("supports custom maxTags including 0", () => {
    expect(extractHashtags("#a #b #c #d", { maxTags: 2 })).toEqual({
      tags: ["a", "b"],
      droppedCount: 2,
    });
    expect(extractHashtags("#a #b", { maxTags: 0 })).toEqual({
      tags: [],
      droppedCount: 2,
    });
    expect(extractHashtags("")).toEqual({
      tags: [],
      droppedCount: 0,
    });
  });
});

describe("@meme/shared discovery — computeTrendingScore", () => {
  it("weights saves*3 + shares*2 + likes and returns full breakdown explainability", () => {
    const item: TrendingItemInput = {
      id: "m1",
      likes: 10,
      shares: 5,
      saves: 4,
      createdAtMs: BASE_NOW_MS,
    };

    const result = computeTrendingScore(item, BASE_NOW_MS, { halfLifeHours: 12 });

    // 4*3 + 5*2 + 10*1 = 32
    expect(result.breakdown.rawEngagement).toBe(32);
    expect(result.breakdown.cappedEngagement).toBe(32);
    expect(result.breakdown.ageHours).toBe(0);
    expect(result.breakdown.decayFactor).toBe(1);
    expect(result.breakdown.manipulatedCapped).toBe(false);
    expect(result.score).toBe(32);
  });

  it("applies exponential time decay according to halfLifeHours", () => {
    const fresh: TrendingItemInput = {
      likes: 100,
      shares: 0,
      saves: 0,
      createdAtMs: BASE_NOW_MS,
    };
    const oneHalfLife: TrendingItemInput = {
      ...fresh,
      createdAtMs: BASE_NOW_MS - 12 * HOUR_MS,
    };
    const twoHalfLives: TrendingItemInput = {
      ...fresh,
      createdAtMs: BASE_NOW_MS - 24 * HOUR_MS,
    };

    const r0 = computeTrendingScore(fresh, BASE_NOW_MS, { halfLifeHours: 12 });
    const r1 = computeTrendingScore(oneHalfLife, BASE_NOW_MS, { halfLifeHours: 12 });
    const r2 = computeTrendingScore(twoHalfLives, BASE_NOW_MS, { halfLifeHours: 12 });

    expect(r0.breakdown.decayFactor).toBeCloseTo(1, 6);
    expect(r1.breakdown.decayFactor).toBeCloseTo(0.5, 6);
    expect(r1.breakdown.ageHours).toBeCloseTo(12, 6);
    expect(r1.score).toBeCloseTo(50, 6);

    expect(r2.breakdown.decayFactor).toBeCloseTo(0.25, 6);
    expect(r2.breakdown.ageHours).toBeCloseTo(24, 6);
    expect(r2.score).toBeCloseTo(25, 6);
  });

  it("caps single-source burst contributions to resist coordinated rings/bots", () => {
    const item: TrendingItemInput = {
      id: "ring-target",
      likes: 120,
      shares: 10,
      saves: 20, // raw = 60 + 20 + 120 = 200
      createdAtMs: BASE_NOW_MS,
      sources: {
        botRingA: { likes: 100, shares: 10, saves: 20 }, // weight = 180 -> capped at 40
        organicUser: 20, // weight = 20 -> untouched
      },
    };

    const result = computeTrendingScore(item, BASE_NOW_MS, {
      halfLifeHours: 12,
      maxPerSourceWeight: 40,
    });

    expect(result.breakdown.rawEngagement).toBe(200);
    expect(result.breakdown.cappedEngagement).toBe(60); // 40 (capped ring) + 20 (organic)
    expect(result.breakdown.manipulatedCapped).toBe(true);
    expect(result.score).toBe(60);
  });

  it("does not flag manipulation when all sources are within maxPerSourceWeight", () => {
    const item: TrendingItemInput = {
      likes: 60,
      shares: 0,
      saves: 0,
      createdAtMs: BASE_NOW_MS,
      sources: {
        src1: 20,
        src2: 20,
        src3: 20,
      },
    };

    const result = computeTrendingScore(item, BASE_NOW_MS, { maxPerSourceWeight: 25 });

    expect(result.breakdown.manipulatedCapped).toBe(false);
    expect(result.breakdown.cappedEngagement).toBe(60);
    expect(result.score).toBe(60);
  });
});

describe("@meme/shared discovery — rankTrendingBySurface", () => {
  const items: TrendingItemInput[] = [
    { id: "h2-strong", likes: 20, shares: 10, saves: 10, createdAtMs: BASE_NOW_MS - 2 * HOUR_MS }, // raw 70
    { id: "h5-light", likes: 15, shares: 0, saves: 0, createdAtMs: BASE_NOW_MS - 5 * HOUR_MS }, // raw 15
    { id: "h12-viral", likes: 100, shares: 50, saves: 50, createdAtMs: BASE_NOW_MS - 12 * HOUR_MS }, // raw 350
    { id: "h48-huge", likes: 1000, shares: 200, saves: 200, createdAtMs: BASE_NOW_MS - 48 * HOUR_MS }, // raw 2000
    { id: "h200-old", likes: 9999, shares: 9999, saves: 9999, createdAtMs: BASE_NOW_MS - 200 * HOUR_MS },
    { id: "future", likes: 500, shares: 500, saves: 500, createdAtMs: BASE_NOW_MS + 1 * HOUR_MS },
  ];

  it("defines expected surface windows (6h / 24h / 168h)", () => {
    expect(TRENDING_SURFACE_WINDOWS_HOURS).toEqual({
      now: 6,
      today: 24,
      week: 168,
    });
  });

  it("filters to 6h window and ranks descending for 'now'", () => {
    const ranked = rankTrendingBySurface(items, "now", { nowMs: BASE_NOW_MS, halfLifeHours: 12 });
    expect(ranked.map((r) => r.item.id)).toEqual(["h2-strong", "h5-light"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("filters to 24h window and ranks descending for 'today'", () => {
    const ranked = rankTrendingBySurface(items, "today", { nowMs: BASE_NOW_MS, halfLifeHours: 12 });
    expect(ranked.map((r) => r.item.id)).toEqual(["h12-viral", "h2-strong", "h5-light"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[1].score).toBeGreaterThan(ranked[2].score);
  });

  it("filters to 168h window and excludes items older than 7 days or in the future for 'week'", () => {
    const ranked = rankTrendingBySurface(items, "week", { nowMs: BASE_NOW_MS, halfLifeHours: 12 });
    const ids = ranked.map((r) => r.item.id);

    expect(ids).toContain("h48-huge");
    expect(ids).not.toContain("h200-old");
    expect(ids).not.toContain("future");
    expect(ids).toEqual(["h12-viral", "h48-huge", "h2-strong", "h5-light"]);

    for (let i = 1; i < ranked.length; i += 1) {
      expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
    }
  });
});
