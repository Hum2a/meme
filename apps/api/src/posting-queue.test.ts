import { describe, expect, it } from "vitest";
import {
  InMemoryPostingQueueStore,
  analyzeBestTimes,
  detectViralOutliers,
} from "./lib/posting-queue";

const SAFE_CAPTION =
  "Nobody asked for this lore drop, yet the timeline demanded receipts. We are unpacking the exact chain of events that turned a quiet Tuesday into pure group-chat chaos. Save this for the next debate and drop your verdict below. #memes #loredrop #relatable #groupchat";

describe("InMemoryPostingQueueStore", () => {
  it("schedules a valid meme with a safe caption", () => {
    const store = new InMemoryPostingQueueStore();
    const res = store.queueAdd({
      slug: "canon-event-001",
      account: "@unsolicited.lore.drops",
      caption: SAFE_CAPTION,
      scheduledAt: "2027-06-15T18:00:00Z",
      createdBy: "ops@example.com",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.item.id).toMatch(/^q_/);
    expect(res.item.slug).toBe("canon-event-001");
    expect(res.item.status).toBe("scheduled");
    expect(res.item.scheduledAt).toBe("2027-06-15T18:00:00.000Z");
    expect(res.item.createdBy).toBe("ops@example.com");
  });

  it("rejects captions that fail safety guardrails", () => {
    const store = new InMemoryPostingQueueStore();
    const res = store.queueAdd({
      slug: "unsafe-001",
      account: "@unsolicited.lore.drops",
      caption:
        "Shoutout to humza for this chaotic lore drop that accidentally reveals personal info in the caption before anyone could review it properly in the queue workflow.",
      scheduledAt: "2027-06-15T18:00:00Z",
      createdBy: "ops@example.com",
    });

    expect(res.ok).toBe(false);
    if (res.ok || res.error !== "caption_safety_failed") {
      throw new Error(`Expected caption_safety_failed, got ${JSON.stringify(res)}`);
    }
    expect(res.issues.length).toBeGreaterThan(0);
    expect(res.issues.join(" ").toLowerCase()).toContain("humza");
    expect(store.listQueue().items).toHaveLength(0);
  });

  it("rejects invalid ISO timestamps on queueAdd", () => {
    const store = new InMemoryPostingQueueStore();
    const badFormat = store.queueAdd({
      slug: "bad-date-1",
      account: "@unsolicited.lore.drops",
      caption: SAFE_CAPTION,
      scheduledAt: "not-a-date",
      createdBy: "ops@example.com",
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.error).toBe("invalid_scheduled_at");
    }

    const noTimezone = store.queueAdd({
      slug: "bad-date-2",
      account: "@unsolicited.lore.drops",
      caption: SAFE_CAPTION,
      scheduledAt: "2027-06-15 18:00:00",
      createdBy: "ops@example.com",
    });
    expect(noTimezone.ok).toBe(false);
    if (!noTimezone.ok) {
      expect(noTimezone.error).toBe("invalid_scheduled_at");
    }
  });

  it("sorts and filters queue items by status and account", () => {
    const store = new InMemoryPostingQueueStore();
    const late = store.queueAdd({
      slug: "late-post",
      account: "@unsolicited.lore.drops",
      caption: SAFE_CAPTION,
      scheduledAt: "2027-06-20T18:00:00Z",
      createdBy: "ops@example.com",
    });
    const early = store.queueAdd({
      slug: "early-post",
      account: "@other.account",
      caption: SAFE_CAPTION,
      scheduledAt: "2027-06-10T12:00:00Z",
      createdBy: "ops@example.com",
    });
    expect(late.ok && early.ok).toBe(true);

    const all = store.listQueue();
    expect(all.paused).toBe(false);
    expect(all.items.map((i) => i.slug)).toEqual(["early-post", "late-post"]);

    const byAccount = store.listQueue({ account: "@UNSOLICITED.LORE.DROPS" });
    expect(byAccount.items.map((i) => i.slug)).toEqual(["late-post"]);

    const byStatus = store.listQueue({ status: "posted" });
    expect(byStatus.items).toHaveLength(0);
  });

  it("reschedules an existing item and rejects unknown IDs or past/invalid dates", () => {
    const store = new InMemoryPostingQueueStore();
    const added = store.queueAdd({
      slug: "move-me",
      account: "@unsolicited.lore.drops",
      caption: SAFE_CAPTION,
      scheduledAt: "2027-06-15T18:00:00Z",
      createdBy: "ops@example.com",
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const nowMs = Date.parse("2027-06-01T00:00:00Z");

    const missing = store.reschedule("q_999", "2027-06-16T18:00:00Z", nowMs);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe("not_found");

    const past = store.reschedule(added.item.id, "2027-05-01T18:00:00Z", nowMs);
    expect(past.ok).toBe(false);
    if (!past.ok) expect(past.error).toBe("invalid_scheduled_at");

    const invalid = store.reschedule(added.item.id, "tomorrow", nowMs);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toBe("invalid_scheduled_at");

    const moved = store.reschedule(added.item.id, "2027-06-22T20:30:00Z", nowMs);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.item.scheduledAt).toBe("2027-06-22T20:30:00.000Z");
    expect(store.listQueue().items[0].scheduledAt).toBe("2027-06-22T20:30:00.000Z");
  });

  it("requires explicit confirmation to pause or resume the queue", () => {
    const store = new InMemoryPostingQueueStore();

    const denied = store.pauseQueue(true, false);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error).toBe("confirmation_required");
    expect(store.listQueue().paused).toBe(false);

    const paused = store.pauseQueue(true, true);
    expect(paused).toEqual({ ok: true, paused: true });
    expect(store.listQueue().paused).toBe(true);

    const deniedResume = store.pauseQueue(false, false);
    expect(deniedResume.ok).toBe(false);
    expect(store.listQueue().paused).toBe(true);

    const resumed = store.pauseQueue(false, true);
    expect(resumed).toEqual({ ok: true, paused: false });
    expect(store.listQueue().paused).toBe(false);
  });
});

describe("analyzeBestTimes", () => {
  it("buckets posts by UTC weekday and hour and ranks by average engagement", () => {
    // 2026-01-05 is Monday (weekday 1), 2026-01-12 is Monday (weekday 1)
    // 2026-01-07 is Wednesday (weekday 3)
    const slots = analyzeBestTimes([
      { postedAt: "2026-01-05T18:10:00Z", engagementScore: 80 },
      { postedAt: "2026-01-12T18:45:00Z", engagementScore: 100 },
      { postedAt: "2026-01-07T14:00:00Z", engagementScore: 150 },
      { postedAt: "2026-01-08T09:00:00Z", engagementScore: 40 },
    ]);

    expect(slots).toHaveLength(3);
    expect(slots[0]).toEqual({
      weekday: 3,
      hourUtc: 14,
      avgEngagement: 150,
      samples: 1,
    });
    expect(slots[1]).toEqual({
      weekday: 1,
      hourUtc: 18,
      avgEngagement: 90,
      samples: 2,
    });
    expect(slots[2]).toEqual({
      weekday: 4,
      hourUtc: 9,
      avgEngagement: 40,
      samples: 1,
    });
  });
});

describe("detectViralOutliers", () => {
  it("computes median and flags posts meeting or exceeding the multiplier threshold", () => {
    // Sorted scores: [10, 20, 20, 30, 100] -> median = 20, threshold (2.5x) = 50
    const report = detectViralOutliers([
      { slug: "normal-a", engagementScore: 10 },
      { slug: "normal-b", engagementScore: 20 },
      { slug: "normal-c", engagementScore: 20 },
      { slug: "normal-d", engagementScore: 30 },
      { slug: "mega-hit", engagementScore: 100, format: "iceberg" },
    ]);

    expect(report.median).toBe(20);
    expect(report.outliers).toHaveLength(1);
    expect(report.outliers[0].slug).toBe("mega-hit");
    expect(report.outliers[0].engagementScore).toBe(100);
    expect(report.outliers[0].multiple).toBe(5);
    expect(report.outliers[0].postMortemPrompt).toContain("mega-hit");
    expect(report.outliers[0].postMortemPrompt).toContain("iceberg");
  });

  it("handles even sample counts and custom multipliers", () => {
    // Sorted scores: [10, 20, 40, 100] -> median = 30, threshold (2.0x) = 60
    const report = detectViralOutliers(
      [
        { slug: "a", engagementScore: 10 },
        { slug: "b", engagementScore: 20 },
        { slug: "c", engagementScore: 40 },
        { slug: "d", engagementScore: 100 },
      ],
      2
    );

    expect(report.median).toBe(30);
    expect(report.outliers).toHaveLength(1);
    expect(report.outliers[0].slug).toBe("d");
    expect(report.outliers[0].multiple).toBe(3.33);
  });

  it("returns empty outliers for empty input or zero median", () => {
    expect(detectViralOutliers([])).toEqual({ median: 0, outliers: [] });
    expect(
      detectViralOutliers([
        { slug: "a", engagementScore: 0 },
        { slug: "b", engagementScore: 0 },
      ])
    ).toEqual({ median: 0, outliers: [] });
  });
});
