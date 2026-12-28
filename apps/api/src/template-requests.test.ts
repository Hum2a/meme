import { describe, expect, it } from "vitest";
import {
  InMemoryTemplateRequestBoard,
  normalizeTemplateSlug,
  TEMPLATE_REQUEST_STATUSES,
  type TemplateRequestStatus,
} from "./lib/template-requests";

describe("normalizeTemplateSlug", () => {
  it("normalizes casing, diacritics, and punctuation", () => {
    expect(normalizeTemplateSlug("  Distracted Boyfriend (4K)!  ")).toBe(
      "distracted-boyfriend-4k"
    );
    expect(normalizeTemplateSlug("Café Meme — Reaction")).toBe(
      "cafe-meme-reaction"
    );
  });
});

describe("InMemoryTemplateRequestBoard submit & validation (PRJ-5184)", () => {
  it("rejects empty title, empty description, and non-alphanumeric titles", () => {
    const board = new InMemoryTemplateRequestBoard();

    expect(() =>
      board.submit({
        title: "   ",
        description: "Classic reaction format",
        category: "reaction",
        requestedBy: "user_1",
      })
    ).toThrow(/title/i);

    expect(() =>
      board.submit({
        title: "Drake Hotline",
        description: "   ",
        category: "reaction",
        requestedBy: "user_1",
      })
    ).toThrow(/description/i);

    expect(() =>
      board.submit({
        title: "!!! ---",
        description: "Only symbols",
        category: "reaction",
        requestedBy: "user_1",
      })
    ).toThrow(/alphanumeric/i);
  });

  it("normalizes slug, trims fields, and defaults status to open", () => {
    let clock = 1_000;
    const board = new InMemoryTemplateRequestBoard({ now: () => clock });

    const created = board.submit({
      title: "  Galaxy Brain (4-Panel)  ",
      description: "  Escalating realization meme  ",
      category: "  classic  ",
      requestedBy: "  user_42  ",
    });

    expect(created).toMatchObject({
      title: "Galaxy Brain (4-Panel)",
      slug: "galaxy-brain-4-panel",
      description: "Escalating realization meme",
      category: "classic",
      requestedBy: "user_42",
      status: "open",
      votes: 0,
      createdAt: 1_000,
      updatedAt: 1_000,
      possibleDuplicate: false,
      duplicateOfIds: [],
    });
  });

  it("flags possible duplicate titles when normalized slugs match", () => {
    const board = new InMemoryTemplateRequestBoard();

    const first = board.submit({
      title: "Two Buttons",
      description: "Sweating guy choosing between two options",
      category: "reaction",
      requestedBy: "user_a",
    });

    const dup = board.submit({
      title: "  two-buttons!! ",
      description: "Duplicate submission with punctuation",
      category: "reaction",
      requestedBy: "user_b",
    });

    expect(first.possibleDuplicate).toBe(false);
    expect(dup.slug).toBe(first.slug);
    expect(dup.possibleDuplicate).toBe(true);
    expect(dup.duplicateOfIds).toEqual([first.id]);
  });
});

describe("InMemoryTemplateRequestBoard toggleVote (PRJ-5184)", () => {
  it("toggles upvotes idempotently and tracks counts", () => {
    const board = new InMemoryTemplateRequestBoard();
    const req = board.submit({
      title: "This Is Fine",
      description: "Dog drinking coffee in a burning room",
      category: "classic",
      requestedBy: "user_a",
    });

    expect(board.toggleVote(req.id, "voter_1")).toEqual({
      voted: true,
      votes: 1,
    });
    expect(board.toggleVote(req.id, "voter_2")).toEqual({
      voted: true,
      votes: 2,
    });
    // Toggle voter_1 off
    expect(board.toggleVote(req.id, "voter_1")).toEqual({
      voted: false,
      votes: 1,
    });
    // Toggle voter_1 back on
    expect(board.toggleVote(req.id, "voter_1")).toEqual({
      voted: true,
      votes: 2,
    });
  });

  it("throws for unknown request IDs or empty voter IDs", () => {
    const board = new InMemoryTemplateRequestBoard();
    const req = board.submit({
      title: "Stonks",
      description: "Meme man standing in front of a rising chart",
      category: "finance",
      requestedBy: "user_a",
    });

    expect(() => board.toggleVote("missing_id", "voter_1")).toThrow(
      /not found/i
    );
    expect(() => board.toggleVote(req.id, "   ")).toThrow(/voter/i);
  });
});

describe("InMemoryTemplateRequestBoard listRanked & updateStatus (PRJ-5184)", () => {
  it("sorts descending by votes then newest and filters by category/status", () => {
    let clock = 100;
    const board = new InMemoryTemplateRequestBoard({ now: () => (clock += 10) });

    const r1 = board.submit({
      title: "Older Zero Votes",
      description: "First submission",
      category: "gaming",
      requestedBy: "u1",
    });
    const r2 = board.submit({
      title: "Newer Zero Votes",
      description: "Second submission",
      category: "gaming",
      requestedBy: "u2",
    });
    const r3 = board.submit({
      title: "Most Voted",
      description: "Third submission",
      category: "classic",
      requestedBy: "u3",
    });
    const r4 = board.submit({
      title: "Tied One Vote Older",
      description: "Fourth submission",
      category: "classic",
      requestedBy: "u4",
    });
    const r5 = board.submit({
      title: "Tied One Vote Newer",
      description: "Fifth submission",
      category: "gaming",
      requestedBy: "u5",
    });

    board.toggleVote(r3.id, "v1");
    board.toggleVote(r3.id, "v2");
    board.toggleVote(r4.id, "v1");
    board.toggleVote(r5.id, "v1");

    expect(board.listRanked().map((r) => r.id)).toEqual([
      r3.id,
      r5.id,
      r4.id,
      r2.id,
      r1.id,
    ]);

    expect(board.listRanked({ category: "GAMING" }).map((r) => r.id)).toEqual([
      r5.id,
      r2.id,
      r1.id,
    ]);

    board.updateStatus(r3.id, "planned");
    board.updateStatus(r5.id, "shipped");
    board.updateStatus(r1.id, "declined");

    expect(board.listRanked({ status: "planned" }).map((r) => r.id)).toEqual([
      r3.id,
    ]);
    expect(board.listRanked({ status: "shipped" }).map((r) => r.id)).toEqual([
      r5.id,
    ]);
    expect(
      board.listRanked({ category: "gaming", status: "declined" }).map((r) => r.id)
    ).toEqual([r1.id]);
    expect(
      board.listRanked({ category: "gaming", status: "open" }).map((r) => r.id)
    ).toEqual([r2.id]);
  });

  it("supports all allowed statuses and rejects invalid status or missing ID", () => {
    expect(TEMPLATE_REQUEST_STATUSES).toEqual([
      "open",
      "planned",
      "shipped",
      "declined",
    ]);

    const board = new InMemoryTemplateRequestBoard();
    const req = board.submit({
      title: "Woman Yelling at Cat",
      description: "Split panel dinner table meme",
      category: "reaction",
      requestedBy: "u1",
    });

    for (const status of TEMPLATE_REQUEST_STATUSES) {
      const updated = board.updateStatus(req.id, status);
      expect(updated.status).toBe(status);
    }

    expect(() =>
      board.updateStatus(req.id, "archived" as TemplateRequestStatus)
    ).toThrow(/Invalid status/i);
    expect(() => board.updateStatus("missing_id", "planned")).toThrow(
      /not found/i
    );
  });
});
