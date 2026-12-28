import { describe, expect, it } from "vitest";
import {
  buildDiscoverFeed,
  buildFollowingFeed,
  filterFeedItems,
  type FeedItem,
} from "./feed";

const HOUR_MS = 60 * 60 * 1000;
const BASE_NOW_MS = Date.parse("2026-12-28T12:00:00.000Z");

const SAMPLE_ITEMS: FeedItem[] = [
  {
    id: "m1",
    creatorId: "alice",
    createdAtMs: BASE_NOW_MS - 1 * HOUR_MS,
    likes: 10,
    shares: 2,
    saves: 1, // score = 17
    category: "tech",
    templateId: "drake",
    format: "square",
    tags: ["coding", "dev"],
  },
  {
    id: "m2",
    creatorId: "bob",
    createdAtMs: BASE_NOW_MS - 3 * HOUR_MS,
    likes: 50,
    shares: 10,
    saves: 10, // score = 100
    category: "tech",
    templateId: "drake",
    format: "reel",
    tags: ["#AI", "Coding"],
  },
  {
    id: "m3",
    creatorId: "charlie",
    createdAtMs: BASE_NOW_MS - 2 * HOUR_MS,
    likes: 40,
    shares: 15,
    saves: 5, // score = 85
    category: "cats",
    templateId: "distracted",
    format: "square",
    tags: ["pets", "monday"],
  },
  {
    id: "m4",
    creatorId: "alice",
    createdAtMs: BASE_NOW_MS - 6 * HOUR_MS,
    likes: 100,
    shares: 20,
    saves: 20, // score = 200
    category: "tech",
    templateId: "two-buttons",
    format: "carousel",
    tags: ["dev", "ship"],
  },
  {
    id: "m5",
    creatorId: "bob",
    createdAtMs: BASE_NOW_MS - 30 * HOUR_MS,
    likes: 20,
    shares: 5,
    saves: 5, // score = 45
    category: "sports",
    templateId: "change-my-mind",
    format: "reel",
    tags: ["football"],
  },
];

describe("@meme/shared feed — buildFollowingFeed (PRJ-4889)", () => {
  it("filters to followed creators and sorts chronologically (newest first)", () => {
    const feed = buildFollowingFeed(SAMPLE_ITEMS, ["alice", "bob"], "chronological");
    expect(feed.map((item) => item.id)).toEqual(["m1", "m2", "m4", "m5"]);
  });

  it("filters to followed creators and sorts by engagement score desc in ranked mode", () => {
    const feed = buildFollowingFeed(SAMPLE_ITEMS, new Set(["alice", "bob"]), "ranked");
    // m4 (200) > m2 (100) > m5 (45) > m1 (17)
    expect(feed.map((item) => item.id)).toEqual(["m4", "m2", "m5", "m1"]);
  });

  it("returns empty array when followedIds is empty or matches nobody", () => {
    expect(buildFollowingFeed(SAMPLE_ITEMS, [], "chronological")).toEqual([]);
    expect(buildFollowingFeed(SAMPLE_ITEMS, ["nobody"], "ranked")).toEqual([]);
  });

  it("breaks ties deterministically by createdAtMs desc then id asc", () => {
    const tied: FeedItem[] = [
      { id: "b", creatorId: "u1", createdAtMs: BASE_NOW_MS - 2000, likes: 10, shares: 0, saves: 0 },
      { id: "a", creatorId: "u1", createdAtMs: BASE_NOW_MS - 2000, likes: 10, shares: 0, saves: 0 },
      { id: "c", creatorId: "u1", createdAtMs: BASE_NOW_MS - 1000, likes: 10, shares: 0, saves: 0 },
    ];
    expect(buildFollowingFeed(tied, ["u1"], "ranked").map((i) => i.id)).toEqual(["c", "a", "b"]);
  });
});

describe("@meme/shared feed — buildDiscoverFeed (PRJ-4890)", () => {
  it("returns pure engagement-ranked items when isColdStart is false", () => {
    const feed = buildDiscoverFeed(SAMPLE_ITEMS, { isColdStart: false, limit: 4 });
    // m4 (200), m2 (100), m3 (85), m5 (45)
    expect(feed.map((item) => item.id)).toEqual(["m4", "m2", "m3", "m5"]);
  });

  it("diversifies categories and templates when isColdStart is true", () => {
    const items: FeedItem[] = [
      { id: "t1", creatorId: "a", createdAtMs: BASE_NOW_MS, likes: 100, shares: 0, saves: 0, category: "tech", templateId: "tpl-a" },
      { id: "t2", creatorId: "a", createdAtMs: BASE_NOW_MS, likes: 95, shares: 0, saves: 0, category: "tech", templateId: "tpl-a" },
      { id: "t3", creatorId: "a", createdAtMs: BASE_NOW_MS, likes: 90, shares: 0, saves: 0, category: "tech", templateId: "tpl-b" },
      { id: "c1", creatorId: "b", createdAtMs: BASE_NOW_MS, likes: 80, shares: 0, saves: 0, category: "cats", templateId: "tpl-c" },
      { id: "s1", creatorId: "c", createdAtMs: BASE_NOW_MS, likes: 70, shares: 0, saves: 0, category: "sports", templateId: "tpl-d" },
    ];

    const feed = buildDiscoverFeed(items, { isColdStart: true, limit: 5 });
    // First 3 cover all 3 categories (tech, cats, sports); 4th picks unseen template tpl-b over duplicate tpl-a
    expect(feed.map((item) => item.id)).toEqual(["t1", "c1", "s1", "t3", "t2"]);
    expect(new Set(feed.slice(0, 3).map((item) => item.category))).toEqual(
      new Set(["tech", "cats", "sports"]),
    );
  });

  it("diversifies by templateId when all items share the same category", () => {
    const items: FeedItem[] = [
      { id: "a1", creatorId: "u", createdAtMs: BASE_NOW_MS, likes: 100, shares: 0, saves: 0, category: "memes", templateId: "drake" },
      { id: "a2", creatorId: "u", createdAtMs: BASE_NOW_MS, likes: 90, shares: 0, saves: 0, category: "memes", templateId: "drake" },
      { id: "b1", creatorId: "u", createdAtMs: BASE_NOW_MS, likes: 50, shares: 0, saves: 0, category: "memes", templateId: "wojak" },
    ];

    const feed = buildDiscoverFeed(items, { isColdStart: true, limit: 3 });
    expect(feed.map((item) => item.id)).toEqual(["a1", "b1", "a2"]);
  });

  it("respects limit including default (20) and 0", () => {
    expect(buildDiscoverFeed(SAMPLE_ITEMS, { isColdStart: true, limit: 0 })).toEqual([]);
    expect(buildDiscoverFeed(SAMPLE_ITEMS, { isColdStart: true })).toHaveLength(5);
  });
});

describe("@meme/shared feed — filterFeedItems (PRJ-4892)", () => {
  it("filters by format case-insensitively", () => {
    expect(filterFeedItems(SAMPLE_ITEMS, { format: "REEL" }).map((i) => i.id)).toEqual(["m2", "m5"]);
  });

  it("filters by templateId", () => {
    expect(filterFeedItems(SAMPLE_ITEMS, { templateId: "drake" }).map((i) => i.id)).toEqual([
      "m1",
      "m2",
    ]);
  });

  it("filters by tag ignoring case and optional leading #", () => {
    expect(filterFeedItems(SAMPLE_ITEMS, { tag: "#ai" }).map((i) => i.id)).toEqual(["m2"]);
    expect(filterFeedItems(SAMPLE_ITEMS, { tag: "Coding" }).map((i) => i.id)).toEqual(["m1", "m2"]);
  });

  it("filters by maxAgeHours relative to nowMs and excludes future items", () => {
    const withFuture: FeedItem[] = [
      ...SAMPLE_ITEMS,
      {
        id: "future",
        creatorId: "alice",
        createdAtMs: BASE_NOW_MS + HOUR_MS,
        likes: 99,
        shares: 0,
        saves: 0,
      },
    ];
    expect(
      filterFeedItems(withFuture, { maxAgeHours: 6, nowMs: BASE_NOW_MS }).map((i) => i.id),
    ).toEqual(["m1", "m2", "m3", "m4"]);
  });

  it("combines multiple facets together", () => {
    const result = filterFeedItems(SAMPLE_ITEMS, {
      format: "square",
      templateId: "drake",
      tag: "dev",
      maxAgeHours: 2,
      nowMs: BASE_NOW_MS,
    });
    expect(result.map((i) => i.id)).toEqual(["m1"]);
  });

  it("returns all items when no filters are provided", () => {
    expect(filterFeedItems(SAMPLE_ITEMS, {})).toHaveLength(SAMPLE_ITEMS.length);
  });
});
