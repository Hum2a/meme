import { describe, expect, it } from "vitest";
import {
  buildSearchSuggestions,
  searchItems,
  trackZeroResultQueries,
  type SearchableItem,
} from "./search";

const SAMPLE_ITEMS: SearchableItem[] = [
  {
    id: "m1",
    title: "Drake Approves TypeScript",
    caption: "Strict mode keeps runtime bugs away",
    tags: ["typescript", "coding", "drake"],
    author: "alice",
    templateId: "tpl-drake",
    format: "png",
    likes: 120,
    createdAtIso: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "m2",
    title: "Distracted Dev",
    caption: "Looking at shiny Rust rewrite instead of fixing CSS",
    tags: ["rust", "css", "coding"],
    author: "bob",
    templateId: "tpl-distracted",
    format: "gif",
    likes: 45,
    createdAtIso: "2026-12-10T15:30:00.000Z",
  },
  {
    id: "m3",
    title: "Cat Coding Late",
    caption: "Debugging prod logs at 3am with coffee",
    tags: ["cat", "coding", "debug"],
    author: "Alice",
    templateId: "tpl-cat",
    format: "mp4",
    likes: 300,
    createdAtIso: "2026-12-20T03:00:00.000Z",
  },
  {
    id: "m4",
    title: "Cat Nap Release",
    caption: "Deploying on Friday and taking a nap",
    tags: ["cat", "catnap", "devops"],
    author: "carol",
    templateId: "tpl-cat",
    format: "png",
    likes: 12,
    createdAtIso: "2026-12-25T18:00:00.000Z",
  },
];

describe("@meme/shared search — searchItems", () => {
  it("matches case-insensitive substrings across title, caption, and tags", () => {
    expect(searchItems(SAMPLE_ITEMS, { query: "TYPESCRIPT" }).map((i) => i.id)).toEqual(["m1"]);
    expect(searchItems(SAMPLE_ITEMS, { query: "coffee" }).map((i) => i.id)).toEqual(["m3"]);
    expect(searchItems(SAMPLE_ITEMS, { query: "devops" }).map((i) => i.id)).toEqual(["m4"]);
  });

  it("matches multi-word token queries across fields", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "cat 3am debug" });
    expect(result.map((i) => i.id)).toEqual(["m3"]);

    const noMatch = searchItems(SAMPLE_ITEMS, { query: "cat rust" });
    expect(noMatch).toEqual([]);
  });

  it("ranks direct title/tag substring matches ahead of caption-only matches", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "cat" });
    expect(result.map((i) => i.id)).toEqual(["m3", "m4"]);
  });

  it("filters by author (case-insensitive)", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "", author: "alice" });
    expect(result.map((i) => i.id)).toEqual(["m1", "m3"]);
  });

  it("filters by templateId", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "", templateId: "tpl-cat" });
    expect(result.map((i) => i.id)).toEqual(["m3", "m4"]);
  });

  it("filters by format (case-insensitive)", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "", format: "PNG" });
    expect(result.map((i) => i.id)).toEqual(["m1", "m4"]);
  });

  it("filters by minLikes", () => {
    const result = searchItems(SAMPLE_ITEMS, { query: "", minLikes: 120 });
    expect(result.map((i) => i.id)).toEqual(["m1", "m3"]);
  });

  it("filters by afterIso and beforeIso date range inclusively", () => {
    const result = searchItems(SAMPLE_ITEMS, {
      query: "",
      afterIso: "2026-12-10T15:30:00.000Z",
      beforeIso: "2026-12-20T03:00:00.000Z",
    });
    expect(result.map((i) => i.id)).toEqual(["m2", "m3"]);
  });

  it("combines query with multiple filters", () => {
    const result = searchItems(SAMPLE_ITEMS, {
      query: "coding",
      author: "alice",
      format: "mp4",
      minLikes: 200,
      afterIso: "2026-12-15T00:00:00.000Z",
    });
    expect(result.map((i) => i.id)).toEqual(["m3"]);
  });
});

describe("@meme/shared search — buildSearchSuggestions", () => {
  it("returns ranked unique tag and title suggestions matching prefix", () => {
    const suggestions = buildSearchSuggestions(SAMPLE_ITEMS, "cat");
    expect(suggestions).toEqual(["cat", "catnap", "Cat Coding Late", "Cat Nap Release"]);
  });

  it("is case-insensitive and respects custom limit", () => {
    const suggestions = buildSearchSuggestions(SAMPLE_ITEMS, "  C ", 2);
    expect(suggestions).toEqual(["coding", "cat"]);
  });

  it("returns empty array for blank prefix or zero limit", () => {
    expect(buildSearchSuggestions(SAMPLE_ITEMS, "")).toEqual([]);
    expect(buildSearchSuggestions(SAMPLE_ITEMS, "   ")).toEqual([]);
    expect(buildSearchSuggestions(SAMPLE_ITEMS, "c", 0)).toEqual([]);
  });
});

describe("@meme/shared search — trackZeroResultQueries", () => {
  it("normalizes, aggregates, and sorts zero-result queries descending by frequency", () => {
    const result = trackZeroResultQueries([
      "Dogecoin   Meme",
      "dogecoin meme",
      "  ",
      "Anime Reaction",
      "Shiba Inu",
      "anime reaction",
      "DOGECOIN MEME",
      "",
    ]);

    expect(result).toEqual([
      { query: "dogecoin meme", count: 3 },
      { query: "anime reaction", count: 2 },
      { query: "shiba inu", count: 1 },
    ]);
  });

  it("returns empty array when no valid queries are provided", () => {
    expect(trackZeroResultQueries([])).toEqual([]);
    expect(trackZeroResultQueries(["", "   "])).toEqual([]);
  });
});
