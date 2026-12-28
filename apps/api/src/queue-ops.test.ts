import { describe, expect, it } from "vitest";
import {
  buildDailyDigest,
  evaluateApprovalTransition,
  reconcileQueueWithPublished,
  recoverMissedSlots,
  shiftQueueSchedule,
  swapQueueOrder,
} from "./lib/queue-ops";

describe("shiftQueueSchedule", () => {
  it("immutably shifts active scheduled timestamps by deltaMs and skips posted/cancelled", () => {
    const original = [
      { id: "q_1", slug: "a", scheduledAt: "2027-01-10T10:00:00.000Z", status: "scheduled" as const },
      { id: "q_2", slug: "b", scheduledAt: "2027-01-10T12:00:00.000Z", status: "paused" as const },
      { id: "q_3", slug: "c", scheduledAt: "2027-01-09T10:00:00.000Z", status: "posted" as const },
      { id: "q_4", slug: "d", scheduledAt: "2027-01-09T12:00:00.000Z", status: "cancelled" as const },
    ];

    const shifted = shiftQueueSchedule(original, 2 * 3_600_000);

    expect(shifted[0].scheduledAt).toBe("2027-01-10T12:00:00.000Z");
    expect(shifted[1].scheduledAt).toBe("2027-01-10T14:00:00.000Z");
    expect(shifted[2].scheduledAt).toBe("2027-01-09T10:00:00.000Z");
    expect(shifted[3].scheduledAt).toBe("2027-01-09T12:00:00.000Z");

    // Original array and objects remain untouched.
    expect(original[0].scheduledAt).toBe("2027-01-10T10:00:00.000Z");
    expect(shifted).not.toBe(original);
    expect(shifted[0]).not.toBe(original[0]);
  });

  it("throws on non-finite deltaMs", () => {
    expect(() => shiftQueueSchedule([], Number.NaN)).toThrow(RangeError);
  });
});

describe("swapQueueOrder", () => {
  it("swaps scheduledAt slots between two items without mutating input", () => {
    const items = [
      { id: "q_1", slug: "first", scheduledAt: "2027-01-10T10:00:00.000Z" },
      { id: "q_2", slug: "second", scheduledAt: "2027-01-10T14:00:00.000Z" },
      { id: "q_3", slug: "third", scheduledAt: "2027-01-10T18:00:00.000Z" },
    ];

    const swapped = swapQueueOrder(items, "q_1", "q_3");

    expect(swapped.map((i) => ({ id: i.id, scheduledAt: i.scheduledAt }))).toEqual([
      { id: "q_1", scheduledAt: "2027-01-10T18:00:00.000Z" },
      { id: "q_2", scheduledAt: "2027-01-10T14:00:00.000Z" },
      { id: "q_3", scheduledAt: "2027-01-10T10:00:00.000Z" },
    ]);
    expect(items[0].scheduledAt).toBe("2027-01-10T10:00:00.000Z");
  });

  it("returns unchanged clones when an ID is missing or identical", () => {
    const items = [
      { id: "q_1", slug: "first", scheduledAt: "2027-01-10T10:00:00.000Z" },
      { id: "q_2", slug: "second", scheduledAt: "2027-01-10T14:00:00.000Z" },
    ];

    const missing = swapQueueOrder(items, "q_1", "q_999");
    expect(missing).toEqual(items);
    expect(missing[0]).not.toBe(items[0]);

    const same = swapQueueOrder(items, "q_1", "q_1");
    expect(same).toEqual(items);
  });
});

describe("recoverMissedSlots", () => {
  it("reschedules overdue posts spaced by at least minSpacingMs with no bursts", () => {
    const nowMs = Date.parse("2027-01-10T10:00:00.000Z");
    const items = [
      { id: "q_2", scheduledAt: "2027-01-10T08:00:00.000Z", status: "scheduled" as const },
      { id: "q_1", scheduledAt: "2027-01-10T07:00:00.000Z", status: "scheduled" as const },
      { id: "q_3", scheduledAt: "2027-01-10T09:00:00.000Z", status: "scheduled" as const },
      { id: "q_posted", scheduledAt: "2027-01-10T06:00:00.000Z", status: "posted" as const },
    ];

    const result = recoverMissedSlots(items, nowMs);

    expect(result.recoveredIds).toEqual(["q_1", "q_2", "q_3"]);
    expect(result.rescheduled).toEqual([
      {
        id: "q_1",
        previousScheduledAt: "2027-01-10T07:00:00.000Z",
        newScheduledAt: "2027-01-10T10:00:00.000Z",
      },
      {
        id: "q_2",
        previousScheduledAt: "2027-01-10T08:00:00.000Z",
        newScheduledAt: "2027-01-10T11:00:00.000Z",
      },
      {
        id: "q_3",
        previousScheduledAt: "2027-01-10T09:00:00.000Z",
        newScheduledAt: "2027-01-10T12:00:00.000Z",
      },
    ]);

    // Posted item is not touched.
    const posted = result.items.find((i) => i.id === "q_posted");
    expect(posted?.scheduledAt).toBe("2027-01-10T06:00:00.000Z");

    // Verify pairwise minimum spacing across all scheduled items.
    const scheduledMs = result.items
      .filter((i) => i.status === "scheduled")
      .map((i) => Date.parse(i.scheduledAt))
      .sort((a, b) => a - b);
    for (let i = 1; i < scheduledMs.length; i += 1) {
      expect(scheduledMs[i] - scheduledMs[i - 1]).toBeGreaterThanOrEqual(3_600_000);
    }
  });

  it("avoids bursting into existing future scheduled slots", () => {
    const nowMs = Date.parse("2027-01-10T10:00:00.000Z");
    const minSpacingMs = 3_600_000;
    const items = [
      { id: "q_missed", scheduledAt: "2027-01-10T08:00:00.000Z", status: "scheduled" as const },
      { id: "q_future", scheduledAt: "2027-01-10T10:30:00.000Z", status: "scheduled" as const },
    ];

    const result = recoverMissedSlots(items, nowMs, minSpacingMs);

    expect(result.recoveredIds).toEqual(["q_missed"]);
    expect(result.items[0].scheduledAt).toBe("2027-01-10T11:30:00.000Z");
    expect(result.items[1].scheduledAt).toBe("2027-01-10T10:30:00.000Z");
  });
});

describe("evaluateApprovalTransition", () => {
  it("allows propose from draft/rejected for editor+ and blocks viewer", () => {
    expect(
      evaluateApprovalTransition({
        currentState: "draft",
        action: "propose",
        actorRole: "editor",
        autoPostAllowed: false,
      })
    ).toEqual({ allowed: true, nextState: "pending_approval" });

    expect(
      evaluateApprovalTransition({
        currentState: "rejected",
        action: "propose",
        actorRole: "editor",
        autoPostAllowed: false,
      })
    ).toEqual({ allowed: true, nextState: "pending_approval" });

    const viewerBlocked = evaluateApprovalTransition({
      currentState: "draft",
      action: "propose",
      actorRole: "viewer",
      autoPostAllowed: false,
    });
    expect(viewerBlocked.allowed).toBe(false);
    if (!viewerBlocked.allowed) expect(viewerBlocked.reason).toBe("forbidden_role");
  });

  it("gates approve and reject strictly to reviewer/admin from pending_approval", () => {
    expect(
      evaluateApprovalTransition({
        currentState: "pending_approval",
        action: "approve",
        actorRole: "reviewer",
        autoPostAllowed: false,
      })
    ).toEqual({ allowed: true, nextState: "approved" });

    expect(
      evaluateApprovalTransition({
        currentState: "pending_approval",
        action: "reject",
        actorRole: "admin",
        autoPostAllowed: false,
      })
    ).toEqual({ allowed: true, nextState: "rejected" });

    const editorApprove = evaluateApprovalTransition({
      currentState: "pending_approval",
      action: "approve",
      actorRole: "editor",
      autoPostAllowed: true,
    });
    expect(editorApprove.allowed).toBe(false);
    if (!editorApprove.allowed) expect(editorApprove.reason).toBe("forbidden_role");

    const badState = evaluateApprovalTransition({
      currentState: "draft",
      action: "approve",
      actorRole: "admin",
      autoPostAllowed: true,
    });
    expect(badState.allowed).toBe(false);
    if (!badState.allowed) expect(badState.reason).toBe("invalid_transition");
  });

  it("gates publish on approval state, role, and autoPostAllowed for system actor", () => {
    const blockedAuto = evaluateApprovalTransition({
      currentState: "approved",
      action: "publish",
      actorRole: "system",
      autoPostAllowed: false,
    });
    expect(blockedAuto.allowed).toBe(false);
    if (!blockedAuto.allowed) expect(blockedAuto.reason).toBe("auto_post_disabled");

    expect(
      evaluateApprovalTransition({
        currentState: "approved",
        action: "publish",
        actorRole: "system",
        autoPostAllowed: true,
      })
    ).toEqual({ allowed: true, nextState: "published" });

    expect(
      evaluateApprovalTransition({
        currentState: "approved",
        action: "publish",
        actorRole: "admin",
        autoPostAllowed: false,
      })
    ).toEqual({ allowed: true, nextState: "published" });

    const unapproved = evaluateApprovalTransition({
      currentState: "pending_approval",
      action: "publish",
      actorRole: "admin",
      autoPostAllowed: true,
    });
    expect(unapproved.allowed).toBe(false);
    if (!unapproved.allowed) expect(unapproved.reason).toBe("invalid_transition");
  });
});

describe("buildDailyDigest", () => {
  it("summarizes queue statuses and overdue count for the requested UTC day", () => {
    const nowMs = Date.parse("2027-01-10T12:00:00.000Z");
    const digest = buildDailyDigest(
      [
        { slug: "s1", scheduledAt: "2027-01-10T09:00:00.000Z", status: "scheduled" },
        { slug: "s2", scheduledAt: "2027-01-10T15:00:00.000Z", status: "scheduled" },
        { slug: "p1", scheduledAt: "2027-01-10T08:00:00.000Z", status: "posted" },
        { slug: "other-day", scheduledAt: "2027-01-11T08:00:00.000Z", status: "scheduled" },
      ],
      "2027-01-10",
      nowMs
    );

    expect(digest).toEqual({
      date: "2027-01-10",
      total: 3,
      byStatus: {
        scheduled: 2,
        paused: 0,
        posted: 1,
        cancelled: 0,
      },
      overdueCount: 1,
      slugs: ["s1", "s2", "p1"],
    });
  });
});

describe("reconcileQueueWithPublished", () => {
  it("identifies matched, missingFromIg, and unexpectedOnIg slugs case-insensitively", () => {
    const report = reconcileQueueWithPublished(
      [
        { slug: "canon-event-01", status: "posted" },
        { slug: "lore-drop-02", status: "posted" },
        { slug: "still-queued-03", status: "scheduled" },
      ],
      ["CANON-EVENT-01", "rogue-post-99", "still-queued-03"]
    );

    expect(report).toEqual({
      matched: ["canon-event-01"],
      missingFromIg: ["lore-drop-02"],
      unexpectedOnIg: ["rogue-post-99", "still-queued-03"],
    });
  });
});
