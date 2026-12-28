import { describe, expect, it } from "vitest";
import { InMemoryModerationQueue } from "./lib/moderation";

describe("InMemoryModerationQueue", () => {
  it("validates non-empty targetSlug and details on report submission", () => {
    const queue = new InMemoryModerationQueue();

    expect(() =>
      queue.submitReport({ targetSlug: "   ", category: "spam", details: "Duplicate spam post" })
    ).toThrow("targetSlug");

    expect(() =>
      queue.submitReport({ targetSlug: "meme-1", category: "spam", details: "  " })
    ).toThrow("details");
  });

  it("assigns priorities based on category including high priority for DMCA and explicit", () => {
    let clock = 1_700_000_000_000;
    const queue = new InMemoryModerationQueue({ now: () => clock++ });

    const dmca = queue.submitReport({
      targetSlug: "meme-dmca",
      category: "copyright_dmca",
      details: "Contains copyrighted artwork without license",
      reporterId: "usr_rights_holder",
    });
    const explicit = queue.submitReport({
      targetSlug: "meme-nsfw",
      category: "explicit",
      details: "Explicit imagery",
    });
    const harassment = queue.submitReport({
      targetSlug: "meme-harass",
      category: "harassment",
      details: "Targeted harassment",
    });
    const impersonation = queue.submitReport({
      targetSlug: "meme-imp",
      category: "impersonation",
      details: "Pretending to be another creator",
    });
    const spam = queue.submitReport({
      targetSlug: "meme-spam",
      category: "spam",
      details: "Repeated link spam",
    });
    const other = queue.submitReport({
      targetSlug: "meme-other",
      category: "other",
      details: "Miscellaneous concern",
    });

    expect(dmca.priority).toBe("high");
    expect(dmca.reporterId).toBe("usr_rights_holder");
    expect(dmca.status).toBe("open");
    expect(explicit.priority).toBe("high");
    expect(harassment.priority).toBe("medium");
    expect(impersonation.priority).toBe("medium");
    expect(spam.priority).toBe("normal");
    expect(other.priority).toBe("normal");
  });

  it("transitions reports on review and records reviewer metadata", () => {
    let clock = 1_700_000_000_000;
    const queue = new InMemoryModerationQueue({
      now: () => {
        clock += 1_000;
        return clock;
      },
    });

    const r1 = queue.submitReport({
      targetSlug: "meme-a",
      category: "spam",
      details: "Looks like spam",
    });
    const r2 = queue.submitReport({
      targetSlug: "meme-b",
      category: "copyright_dmca",
      details: "DMCA notice #42",
    });

    const dismissed = queue.reviewReport({
      reportId: r1.id,
      decision: "dismiss",
      reviewerId: "mod_1",
      note: "Not spam upon review",
    });
    expect(dismissed.status).toBe("dismissed");
    expect(dismissed.decision).toBe("dismiss");
    expect(dismissed.reviewerId).toBe("mod_1");
    expect(dismissed.reviewNote).toBe("Not spam upon review");
    expect(dismissed.reviewedAt).toBeTruthy();

    const takedown = queue.reviewReport({
      reportId: r2.id,
      decision: "takedown",
      reviewerId: "mod_2",
      note: "Valid DMCA claim",
    });
    expect(takedown.status).toBe("actioned");
    expect(takedown.decision).toBe("takedown");
    expect(takedown.reviewerId).toBe("mod_2");
    expect(takedown.reviewedAt).toBeTruthy();
  });

  it("allows appeals only on hide/takedown reports and rejects dismissed or open reports", () => {
    const queue = new InMemoryModerationQueue();

    const openReport = queue.submitReport({
      targetSlug: "meme-open",
      category: "other",
      details: "Still open",
    });
    const dismissedReport = queue.submitReport({
      targetSlug: "meme-dismissed",
      category: "spam",
      details: "False alarm",
    });
    queue.reviewReport({
      reportId: dismissedReport.id,
      decision: "dismiss",
      reviewerId: "mod_1",
      note: "No violation",
    });

    const hiddenReport = queue.submitReport({
      targetSlug: "meme-hidden",
      category: "harassment",
      details: "Reported harassment",
    });
    queue.reviewReport({
      reportId: hiddenReport.id,
      decision: "hide",
      reviewerId: "mod_1",
      note: "Hidden pending review",
    });

    expect(() =>
      queue.submitAppeal({
        reportId: openReport.id,
        appellantId: "usr_author",
        statement: "Please check again",
      })
    ).toThrow(/hide\/takedown/);

    expect(() =>
      queue.submitAppeal({
        reportId: dismissedReport.id,
        appellantId: "usr_author",
        statement: "Cannot appeal dismissed report",
      })
    ).toThrow(/hide\/takedown/);

    const appealed = queue.submitAppeal({
      reportId: hiddenReport.id,
      appellantId: "usr_author",
      statement: "This was satire with consent",
    });
    expect(appealed.status).toBe("appealed");
    expect(appealed.appeal).toMatchObject({
      appellantId: "usr_author",
      statement: "This was satire with consent",
    });
    expect(appealed.appeal?.submittedAt).toBeTruthy();
  });

  it("tracks accurate queue counts across lifecycle states", () => {
    const queue = new InMemoryModerationQueue();

    expect(queue.getCounts()).toEqual({
      open: 0,
      underReview: 0,
      actioned: 0,
      appealed: 0,
      dismissed: 0,
    });

    const openReport = queue.submitReport({
      targetSlug: "meme-1",
      category: "other",
      details: "Open item",
    });
    const dismissedReport = queue.submitReport({
      targetSlug: "meme-2",
      category: "spam",
      details: "Dismiss item",
    });
    const actionedReport = queue.submitReport({
      targetSlug: "meme-3",
      category: "copyright_dmca",
      details: "DMCA takedown",
    });
    const appealedReport = queue.submitReport({
      targetSlug: "meme-4",
      category: "explicit",
      details: "Hidden item",
    });

    queue.reviewReport({
      reportId: dismissedReport.id,
      decision: "dismiss",
      reviewerId: "mod_1",
      note: "OK",
    });
    queue.reviewReport({
      reportId: actionedReport.id,
      decision: "takedown",
      reviewerId: "mod_1",
      note: "Removed",
    });
    queue.reviewReport({
      reportId: appealedReport.id,
      decision: "hide",
      reviewerId: "mod_1",
      note: "Hidden",
    });
    queue.submitAppeal({
      reportId: appealedReport.id,
      appellantId: "usr_creator",
      statement: "False positive",
    });

    expect(openReport.status).toBe("open");
    expect(queue.getCounts()).toEqual({
      open: 1,
      underReview: 0,
      actioned: 1,
      appealed: 1,
      dismissed: 1,
    });
  });
});
