import { describe, expect, it } from "vitest";
import {
  computeRisingCreators,
  computeTopMemesLeaderboard,
  freezeLeaderboardSnapshot,
} from "./leaderboards";

describe("@meme/shared leaderboards", () => {
  describe("computeTopMemesLeaderboard", () => {
    it("ranks memes by weighted signal (saves*3 + shares*2 + likes) with 1-based rank", () => {
      const ranked = computeTopMemesLeaderboard(
        [
          { id: "m-likes", likes: 10, shares: 0, saves: 0 }, // 10
          { id: "m-shares", likes: 0, shares: 6, saves: 0 }, // 12
          { id: "m-saves", likes: 0, shares: 0, saves: 5 }, // 15
        ],
        { window: "weekly" },
      );

      expect(ranked.map((e) => ({ id: e.id, rank: e.rank, score: e.score }))).toEqual([
        { id: "m-saves", rank: 1, score: 15 },
        { id: "m-shares", rank: 2, score: 12 },
        { id: "m-likes", rank: 3, score: 10 },
      ]);
      expect(ranked.every((e) => e.window === "weekly")).toBe(true);
    });

    it("excludes disqualified IDs provided as a Set or array", () => {
      const items = [
        { id: "m-1", likes: 100, shares: 50, saves: 40 },
        { id: "m-2", likes: 10, shares: 10, saves: 10 },
        { id: "m-3", likes: 5, shares: 5, saves: 5 },
      ];

      const fromSet = computeTopMemesLeaderboard(items, {
        window: "daily",
        disqualifiedIds: new Set(["m-1"]),
      });
      expect(fromSet.map((e) => e.id)).toEqual(["m-2", "m-3"]);
      expect(fromSet.map((e) => e.rank)).toEqual([1, 2]);

      const fromArray = computeTopMemesLeaderboard(items, {
        window: "daily",
        disqualifiedIds: ["m-1", "m-3"],
      });
      expect(fromArray.map((e) => e.id)).toEqual(["m-2"]);
      expect(fromArray[0]?.rank).toBe(1);
    });

    it("breaks score ties deterministically by saves, shares, likes, then id", () => {
      const ranked = computeTopMemesLeaderboard(
        [
          { id: "b-like-heavy", likes: 6, shares: 0, saves: 0 }, // 6
          { id: "a-share-heavy", likes: 0, shares: 3, saves: 0 }, // 6
          { id: "c-save-heavy", likes: 0, shares: 0, saves: 2 }, // 6
          { id: "a-save-heavy", likes: 0, shares: 0, saves: 2 }, // 6
        ],
        { window: "all_time" },
      );

      expect(ranked.map((e) => e.id)).toEqual([
        "a-save-heavy",
        "c-save-heavy",
        "a-share-heavy",
        "b-like-heavy",
      ]);
      expect(ranked.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    });

    it("respects limit and sanitizes negative/non-finite counts", () => {
      const ranked = computeTopMemesLeaderboard(
        [
          { id: "m-1", likes: 10, shares: 0, saves: 0 },
          { id: "m-2", likes: -50, shares: Number.NaN, saves: 2 }, // 6
          { id: "m-3", likes: 1, shares: 0, saves: 0 },
        ],
        { window: "monthly", limit: 2 },
      );

      expect(ranked).toHaveLength(2);
      expect(ranked[0]?.id).toBe("m-1");
      expect(ranked[1]?.id).toBe("m-2");
      expect(ranked[1]?.score).toBe(6);

      expect(computeTopMemesLeaderboard([{ id: "m-1", likes: 1, shares: 0, saves: 0 }], { window: "daily", limit: 0 })).toEqual([]);
    });
  });

  describe("computeRisingCreators", () => {
    it("filters out accounts older than maxAccountAgeDays and zero-post accounts", () => {
      const ranked = computeRisingCreators(
        [
          { id: "veteran", accountAgeDays: 91, postCount: 1, likes: 500, shares: 200, saves: 300 },
          { id: "boundary", accountAgeDays: 90, postCount: 2, likes: 10, shares: 5, saves: 5 }, // (15+10+10)/2 = 17.5
          { id: "zero-posts", accountAgeDays: 10, postCount: 0, likes: 100, shares: 100, saves: 100 },
          { id: "rising-star", accountAgeDays: 15, postCount: 2, likes: 10, shares: 10, saves: 10 }, // (30+20+10)/2 = 30
        ],
        { maxAccountAgeDays: 90, limit: 10 },
      );

      expect(ranked.map((c) => ({ id: c.id, rank: c.rank, engagementPerPost: c.engagementPerPost }))).toEqual([
        { id: "rising-star", rank: 1, engagementPerPost: 30 },
        { id: "boundary", rank: 2, engagementPerPost: 17.5 },
      ]);
    });

    it("supports custom maxAccountAgeDays and limit defaults", () => {
      const creators = Array.from({ length: 12 }, (_, idx) => ({
        id: `c-${String(idx).padStart(2, "0")}`,
        accountAgeDays: 10,
        postCount: 1,
        likes: idx,
        shares: 0,
        saves: 0,
      }));

      const defaultLimited = computeRisingCreators(creators);
      expect(defaultLimited).toHaveLength(10);
      expect(defaultLimited[0]?.id).toBe("c-11");
      expect(defaultLimited[0]?.rank).toBe(1);

      const strictAge = computeRisingCreators(
        [
          { id: "too-old", accountAgeDays: 31, postCount: 1, likes: 50, shares: 0, saves: 0 },
          { id: "fresh", accountAgeDays: 12, postCount: 1, likes: 5, shares: 0, saves: 0 },
        ],
        { maxAccountAgeDays: 30 },
      );
      expect(strictAge.map((c) => c.id)).toEqual(["fresh"]);
    });
  });

  describe("freezeLeaderboardSnapshot", () => {
    it("returns a deeply frozen snapshot isolated from caller mutations", () => {
      const entries = [
        {
          rank: 1,
          id: "m-1",
          score: 42,
          meta: { tags: ["classic", "viral"] },
        },
      ];

      const snapshot = freezeLeaderboardSnapshot(entries, "snap-2026-w52", "2026-12-28T17:50:00.000Z");

      expect(snapshot.snapshotId).toBe("snap-2026-w52");
      expect(snapshot.frozenAtIso).toBe("2026-12-28T17:50:00.000Z");
      expect(snapshot.entryCount).toBe(1);

      expect(Object.isFrozen(snapshot)).toBe(true);
      expect(Object.isFrozen(snapshot.entries)).toBe(true);
      expect(Object.isFrozen(snapshot.entries[0])).toBe(true);
      expect(Object.isFrozen(snapshot.entries[0].meta)).toBe(true);
      expect(Object.isFrozen(snapshot.entries[0].meta.tags)).toBe(true);

      // Mutating caller input must not affect frozen snapshot
      entries[0].score = 0;
      entries[0].meta.tags.push("tampered");
      entries.push({ rank: 2, id: "m-2", score: 1, meta: { tags: [] } });

      expect(snapshot.entryCount).toBe(1);
      expect(snapshot.entries[0].score).toBe(42);
      expect(snapshot.entries[0].meta.tags).toEqual(["classic", "viral"]);

      // Direct mutation attempts must throw in strict mode
      expect(() => {
        (snapshot as { entryCount: number }).entryCount = 999;
      }).toThrow(TypeError);
      expect(() => {
        (snapshot.entries as unknown[]).push({});
      }).toThrow(TypeError);
    });

    it("rejects empty snapshotId or nowIso", () => {
      expect(() => freezeLeaderboardSnapshot([], "   ", "2026-12-28T17:50:00.000Z")).toThrow();
      expect(() => freezeLeaderboardSnapshot([], "snap-1", "")).toThrow();
    });
  });
});
