import { describe, expect, it } from "vitest";
import { InMemoryNotificationStore, isInQuietHours } from "./lib/notifications";

describe("isInQuietHours (PRJ-4937)", () => {
  it("returns false when quiet hours are unset or empty", () => {
    expect(isInQuietHours(2)).toBe(false);
    expect(isInQuietHours(2, 22, undefined)).toBe(false);
    expect(isInQuietHours(2, undefined, 7)).toBe(false);
    expect(isInQuietHours(10, 10, 10)).toBe(false);
  });

  it("handles same-day quiet hour ranges [start, end)", () => {
    expect(isInQuietHours(8, 9, 17)).toBe(false);
    expect(isInQuietHours(9, 9, 17)).toBe(true);
    expect(isInQuietHours(12, 9, 17)).toBe(true);
    expect(isInQuietHours(16, 9, 17)).toBe(true);
    expect(isInQuietHours(17, 9, 17)).toBe(false);
  });

  it("handles overnight wrap-around ranges (e.g. 22 -> 7)", () => {
    expect(isInQuietHours(21, 22, 7)).toBe(false);
    expect(isInQuietHours(22, 22, 7)).toBe(true);
    expect(isInQuietHours(23, 22, 7)).toBe(true);
    expect(isInQuietHours(0, 22, 7)).toBe(true);
    expect(isInQuietHours(6, 22, 7)).toBe(true);
    expect(isInQuietHours(7, 22, 7)).toBe(false);
    expect(isInQuietHours(12, 22, 7)).toBe(false);
  });

  it("normalizes out-of-range hours and ignores non-finite inputs", () => {
    expect(isInQuietHours(24, 22, 7)).toBe(true);
    expect(isInQuietHours(-1, 22, 7)).toBe(true);
    expect(isInQuietHours(Number.NaN, 22, 7)).toBe(false);
  });
});

describe("InMemoryNotificationStore (PRJ-4932, PRJ-4935)", () => {
  it("suppresses self-actions", () => {
    const store = new InMemoryNotificationStore();
    const res = store.emit({
      recipientId: "user_1",
      actorId: "user_1",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_1",
      createdAtMs: 1000,
    });

    expect(res).toEqual({ delivered: false, reason: "self_action" });
    expect(store.listGrouped("user_1")).toEqual([]);
  });

  it("deduplicates repeated emits with the same dedupeKey per recipient", () => {
    const store = new InMemoryNotificationStore();
    const first = store.emit({
      recipientId: "user_1",
      actorId: "user_2",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_2",
      createdAtMs: 1000,
    });
    const duplicate = store.emit({
      recipientId: "user_1",
      actorId: "user_2",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_2",
      createdAtMs: 2000,
    });
    const otherRecipient = store.emit({
      recipientId: "user_3",
      actorId: "user_2",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_2",
      createdAtMs: 2500,
    });

    expect(first).toEqual({ delivered: true });
    expect(duplicate).toEqual({ delivered: false, reason: "duplicate" });
    expect(otherRecipient).toEqual({ delivered: true });
    expect(store.listGrouped("user_1")).toHaveLength(1);
    expect(store.listGrouped("user_1")[0].count).toBe(1);
    expect(store.listGrouped("user_3")).toHaveLength(1);
  });

  it("groups notifications by (type, targetId) with counts, unread flags, and latest ordering", () => {
    const store = new InMemoryNotificationStore();
    store.emit({
      recipientId: "user_1",
      actorId: "user_2",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_2",
      createdAtMs: 1000,
    });
    store.emit({
      recipientId: "user_1",
      actorId: "user_3",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_3",
      createdAtMs: 3000,
    });
    store.emit({
      recipientId: "user_1",
      actorId: "user_4",
      type: "comment",
      targetId: "meme_1",
      dedupeKey: "comment:meme_1:c1",
      createdAtMs: 2000,
    });
    store.emit({
      recipientId: "user_1",
      actorId: "user_5",
      type: "like",
      targetId: "meme_2",
      dedupeKey: "like:meme_2:user_5",
      createdAtMs: 1500,
    });

    const grouped = store.listGrouped("user_1");
    expect(grouped).toEqual([
      {
        type: "like",
        targetId: "meme_1",
        count: 2,
        unreadCount: 2,
        unread: true,
        latestAtMs: 3000,
        actorIds: ["user_2", "user_3"],
      },
      {
        type: "comment",
        targetId: "meme_1",
        count: 1,
        unreadCount: 1,
        unread: true,
        latestAtMs: 2000,
        actorIds: ["user_4"],
      },
      {
        type: "like",
        targetId: "meme_2",
        count: 1,
        unreadCount: 1,
        unread: true,
        latestAtMs: 1500,
        actorIds: ["user_5"],
      },
    ]);
  });

  it("marks all unread notifications read for a single recipient", () => {
    const store = new InMemoryNotificationStore();
    store.emit({
      recipientId: "user_1",
      actorId: "user_2",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_2",
      createdAtMs: 1000,
    });
    store.emit({
      recipientId: "user_1",
      actorId: "user_3",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_3",
      createdAtMs: 2000,
    });
    store.emit({
      recipientId: "user_2",
      actorId: "user_1",
      type: "comment",
      targetId: "meme_9",
      dedupeKey: "comment:meme_9:c1",
      createdAtMs: 3000,
    });

    expect(store.markAllRead("user_1")).toBe(2);
    expect(store.markAllRead("user_1")).toBe(0);

    const user1Groups = store.listGrouped("user_1");
    expect(user1Groups[0]).toMatchObject({
      type: "like",
      targetId: "meme_1",
      count: 2,
      unreadCount: 0,
      unread: false,
    });

    const user2Groups = store.listGrouped("user_2");
    expect(user2Groups[0]).toMatchObject({
      type: "comment",
      targetId: "meme_9",
      count: 1,
      unreadCount: 1,
      unread: true,
    });

    // New emit after markAllRead sets unread back to true on the group
    store.emit({
      recipientId: "user_1",
      actorId: "user_4",
      type: "like",
      targetId: "meme_1",
      dedupeKey: "like:meme_1:user_4",
      createdAtMs: 4000,
    });
    expect(store.listGrouped("user_1")[0]).toMatchObject({
      count: 3,
      unreadCount: 1,
      unread: true,
      latestAtMs: 4000,
    });
  });
});
