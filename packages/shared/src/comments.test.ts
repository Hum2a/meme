import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMMENT_EDIT_WINDOW_MS,
  canEditOrDeleteComment,
  extractMentions,
  sortComments,
} from "./comments";

describe("@meme/shared comments helpers", () => {
  describe("extractMentions", () => {
    it("extracts normalized unique handles in order of first appearance", () => {
      expect(
        extractMentions("Hey @Alice, cc @bob_42 and @ALICE plus @meme-maker!")
      ).toEqual(["alice", "bob_42", "meme-maker"]);
    });

    it("handles mentions at string boundaries and inside punctuation", () => {
      expect(extractMentions("@first, (@second) and \"@third\".")).toEqual([
        "first",
        "second",
        "third",
      ]);
    });

    it("ignores email addresses", () => {
      expect(
        extractMentions(
          "Contact alice@example.com, first.last@domain.co.uk, or user+tag@test.org"
        )
      ).toEqual([]);
      expect(
        extractMentions("Ping @real_user, not fake@example.com or a_b@c.com")
      ).toEqual(["real_user"]);
    });

    it("returns an empty array for empty text or lone @ symbols", () => {
      expect(extractMentions("")).toEqual([]);
      expect(extractMentions("Meet @ 5pm @.")).toEqual([]);
    });
  });

  describe("canEditOrDeleteComment", () => {
    const baseTime = 1_700_000_000_000;

    it("allows the author to edit and delete within the default 15-minute window", () => {
      expect(
        canEditOrDeleteComment({
          authorId: "user-1",
          actorId: "user-1",
          isModerator: false,
          createdAtMs: baseTime,
          nowMs: baseTime + DEFAULT_COMMENT_EDIT_WINDOW_MS,
        })
      ).toEqual({ canEdit: true, canDelete: true });
    });

    it("denies author edit after the 15-minute window while still allowing delete", () => {
      expect(
        canEditOrDeleteComment({
          authorId: "user-1",
          actorId: "user-1",
          isModerator: false,
          createdAtMs: baseTime,
          nowMs: baseTime + DEFAULT_COMMENT_EDIT_WINDOW_MS + 1,
        })
      ).toEqual({ canEdit: false, canDelete: true });
    });

    it("respects a custom editWindowMs", () => {
      expect(
        canEditOrDeleteComment({
          authorId: "user-1",
          actorId: "user-1",
          isModerator: false,
          createdAtMs: baseTime,
          nowMs: baseTime + 60_000,
          editWindowMs: 30_000,
        })
      ).toEqual({ canEdit: false, canDelete: true });
    });

    it("allows moderators to delete another user's comment without granting edit", () => {
      expect(
        canEditOrDeleteComment({
          authorId: "user-1",
          actorId: "mod-1",
          isModerator: true,
          createdAtMs: baseTime,
          nowMs: baseTime + 1_000,
        })
      ).toEqual({ canEdit: false, canDelete: true });
    });

    it("denies non-author non-moderators from editing or deleting", () => {
      expect(
        canEditOrDeleteComment({
          authorId: "user-1",
          actorId: "user-2",
          isModerator: false,
          createdAtMs: baseTime,
          nowMs: baseTime + 1_000,
        })
      ).toEqual({ canEdit: false, canDelete: false });
    });
  });

  describe("sortComments", () => {
    const sample = [
      { id: "old-low", createdAtMs: 100, score: 1, isPinned: false },
      { id: "mid-high", createdAtMs: 200, score: 10, isPinned: false },
      { id: "new-mid", createdAtMs: 300, score: 5, isPinned: false },
      { id: "pinned-old", createdAtMs: 50, score: 0, isPinned: true },
      { id: "pinned-new", createdAtMs: 150, score: 3, isPinned: true },
    ];

    it("places pinned comments first when sorting by newest", () => {
      const ids = sortComments(sample, "newest").map((c) => c.id);
      expect(ids).toEqual([
        "pinned-new",
        "pinned-old",
        "new-mid",
        "mid-high",
        "old-low",
      ]);
    });

    it("places pinned comments first when sorting by oldest", () => {
      const ids = sortComments(sample, "oldest").map((c) => c.id);
      expect(ids).toEqual([
        "pinned-old",
        "pinned-new",
        "old-low",
        "mid-high",
        "new-mid",
      ]);
    });

    it("places pinned comments first when sorting by top with newest tie-breaker", () => {
      const withTie = [
        ...sample,
        { id: "tied-newer", createdAtMs: 400, score: 10, isPinned: false },
      ];
      const ids = sortComments(withTie, "top").map((c) => c.id);
      expect(ids).toEqual([
        "pinned-new",
        "pinned-old",
        "tied-newer",
        "mid-high",
        "new-mid",
        "old-low",
      ]);
    });

    it("does not mutate the input array", () => {
      const original = [...sample];
      sortComments(sample, "top");
      expect(sample).toEqual(original);
    });
  });
});
