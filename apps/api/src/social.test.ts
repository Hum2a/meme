import { describe, expect, it } from "vitest";
import {
  ALLOWED_REACTIONS,
  InMemorySocialStore,
  type ReactionType,
} from "./lib/social";

describe("InMemorySocialStore likes (PRJ-4895)", () => {
  it("toggles likes idempotently and tracks per-target counts", () => {
    const store = new InMemorySocialStore();

    expect(store.toggleLike("user_a", "meme_1")).toEqual({
      liked: true,
      count: 1,
    });
    expect(store.toggleLike("user_b", "meme_1")).toEqual({
      liked: true,
      count: 2,
    });
    expect(store.toggleLike("user_a", "meme_2")).toEqual({
      liked: true,
      count: 1,
    });

    // Toggle off
    expect(store.toggleLike("user_a", "meme_1")).toEqual({
      liked: false,
      count: 1,
    });

    // Toggle back on
    expect(store.toggleLike("user_a", "meme_1")).toEqual({
      liked: true,
      count: 2,
    });

    // Other target unaffected
    expect(store.toggleLike("user_a", "meme_2")).toEqual({
      liked: false,
      count: 0,
    });
  });
});

describe("InMemorySocialStore reactions (PRJ-4896)", () => {
  it("exposes the exact allowed reaction set", () => {
    expect(ALLOWED_REACTIONS).toEqual([
      "like",
      "skull",
      "fire",
      "mindblown",
      "cry",
    ]);
  });

  it("validates reactions, switches user reaction, and clears on null", () => {
    const store = new InMemorySocialStore();

    expect(store.setReaction("user_a", "meme_1", "fire")).toEqual({
      like: 0,
      skull: 0,
      fire: 1,
      mindblown: 0,
      cry: 0,
    });

    // Switching reaction moves count from fire -> skull
    expect(store.setReaction("user_a", "meme_1", "skull")).toEqual({
      like: 0,
      skull: 1,
      fire: 0,
      mindblown: 0,
      cry: 0,
    });

    // Second user adds mindblown
    expect(store.setReaction("user_b", "meme_1", "mindblown")).toEqual({
      like: 0,
      skull: 1,
      fire: 0,
      mindblown: 1,
      cry: 0,
    });

    // Setting same reaction twice is idempotent
    expect(store.setReaction("user_b", "meme_1", "mindblown")).toEqual({
      like: 0,
      skull: 1,
      fire: 0,
      mindblown: 1,
      cry: 0,
    });

    // Clearing reaction with null removes only that user's reaction
    expect(store.setReaction("user_a", "meme_1", null)).toEqual({
      like: 0,
      skull: 0,
      fire: 0,
      mindblown: 1,
      cry: 0,
    });

    // Invalid reaction throws
    expect(() =>
      store.setReaction("user_a", "meme_1", "laugh" as ReactionType)
    ).toThrow(/Invalid reaction/i);
  });
});

describe("InMemorySocialStore follows (PRJ-4900)", () => {
  it("rejects self-follow", () => {
    const store = new InMemorySocialStore();
    expect(() => store.follow("user_a", "user_a")).toThrow(
      /follow themselves/i
    );
    expect(store.isFollowing("user_a", "user_a")).toBe(false);
    expect(store.getFollowCounts("user_a")).toEqual({
      followers: 0,
      following: 0,
    });
  });

  it("tracks follow, unfollow, isFollowing, and counts idempotently", () => {
    const store = new InMemorySocialStore();

    store.follow("user_a", "user_b");
    store.follow("user_a", "user_b"); // idempotent
    store.follow("user_c", "user_b");

    expect(store.isFollowing("user_a", "user_b")).toBe(true);
    expect(store.isFollowing("user_b", "user_a")).toBe(false);
    expect(store.getFollowCounts("user_a")).toEqual({
      followers: 0,
      following: 1,
    });
    expect(store.getFollowCounts("user_b")).toEqual({
      followers: 2,
      following: 0,
    });

    store.unfollow("user_a", "user_b");
    store.unfollow("user_a", "user_b"); // idempotent

    expect(store.isFollowing("user_a", "user_b")).toBe(false);
    expect(store.getFollowCounts("user_a")).toEqual({
      followers: 0,
      following: 0,
    });
    expect(store.getFollowCounts("user_b")).toEqual({
      followers: 1,
      following: 0,
    });
  });
});

describe("InMemorySocialStore blocks (PRJ-4941)", () => {
  it("enforces bidirectional invisibility and auto-unfollows both directions", () => {
    const store = new InMemorySocialStore();

    store.follow("user_a", "user_b");
    store.follow("user_b", "user_a");
    store.follow("user_c", "user_b");

    expect(store.isBlockedEitherWay("user_a", "user_b")).toBe(false);

    store.blockUser("user_a", "user_b");

    // Bidirectional visibility check
    expect(store.isBlockedEitherWay("user_a", "user_b")).toBe(true);
    expect(store.isBlockedEitherWay("user_b", "user_a")).toBe(true);
    expect(store.isBlockedEitherWay("user_a", "user_c")).toBe(false);

    // Auto-unfollowed both directions; unrelated follow preserved
    expect(store.isFollowing("user_a", "user_b")).toBe(false);
    expect(store.isFollowing("user_b", "user_a")).toBe(false);
    expect(store.isFollowing("user_c", "user_b")).toBe(true);

    expect(store.getFollowCounts("user_a")).toEqual({
      followers: 0,
      following: 0,
    });
    expect(store.getFollowCounts("user_b")).toEqual({
      followers: 1,
      following: 0,
    });

    // Neither side can re-follow while blocked
    expect(() => store.follow("user_a", "user_b")).toThrow(/block/i);
    expect(() => store.follow("user_b", "user_a")).toThrow(/block/i);
  });

  it("rejects self-block", () => {
    const store = new InMemorySocialStore();
    expect(() => store.blockUser("user_a", "user_a")).toThrow(
      /block themselves/i
    );
    expect(store.isBlockedEitherWay("user_a", "user_a")).toBe(false);
  });
});
