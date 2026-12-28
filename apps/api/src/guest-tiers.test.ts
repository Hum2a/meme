import { describe, expect, it } from "vitest";
import {
  GUEST_TIER_LIMITS,
  MCP_TOOL_SCOPES,
  checkMcpToolScope,
  planGuestUpgradeMigration,
} from "./lib/guest-tiers";

describe("GUEST_TIER_LIMITS", () => {
  it("allows watermark-free meme creation and export for anonymous guests", () => {
    expect(GUEST_TIER_LIMITS.anon.canCreateMemes).toBe(true);
    expect(GUEST_TIER_LIMITS.anon.canExportWatermarkFree).toBe(true);
    expect(GUEST_TIER_LIMITS.anon.maxSavedMemes).toBe(0);
    expect(GUEST_TIER_LIMITS.anon.maxQueueProposalsPerDay).toBe(0);
  });

  it("enforces $0 default AI spend cap across all tiers", () => {
    expect(GUEST_TIER_LIMITS.anon.aiSpendCapUsd).toBe(0);
    expect(GUEST_TIER_LIMITS.free_user.aiSpendCapUsd).toBe(0);
    expect(GUEST_TIER_LIMITS.agent_api_key.aiSpendCapUsd).toBe(0);
  });

  it("scales saved memes, queue proposals, and rate limits across tiers", () => {
    expect(GUEST_TIER_LIMITS.free_user.maxSavedMemes).toBeGreaterThan(
      GUEST_TIER_LIMITS.anon.maxSavedMemes
    );
    expect(GUEST_TIER_LIMITS.agent_api_key.maxSavedMemes).toBeGreaterThan(
      GUEST_TIER_LIMITS.free_user.maxSavedMemes
    );
    expect(GUEST_TIER_LIMITS.free_user.rateLimitMultiplier).toBeGreaterThan(
      GUEST_TIER_LIMITS.anon.rateLimitMultiplier
    );
    expect(GUEST_TIER_LIMITS.agent_api_key.rateLimitMultiplier).toBeGreaterThan(
      GUEST_TIER_LIMITS.free_user.rateLimitMultiplier
    );
  });
});

describe("MCP_TOOL_SCOPES and checkMcpToolScope", () => {
  it("maps all 19 MCP tools to a scope", () => {
    expect(Object.keys(MCP_TOOL_SCOPES)).toHaveLength(19);
    expect(MCP_TOOL_SCOPES.list_templates).toBe("templates:read");
    expect(MCP_TOOL_SCOPES.create_meme).toBe("memes:write");
    expect(MCP_TOOL_SCOPES.schedule_meme).toBe("queue:write");
    expect(MCP_TOOL_SCOPES.list_queue).toBe("queue:read");
    expect(MCP_TOOL_SCOPES.analyze_best_times).toBe("growth:read");
    expect(MCP_TOOL_SCOPES.analytics_query).toBe("growth:read");
  });

  it("allows read-only tools for anon, session, and api_key", () => {
    for (const principal of ["anon", "session", "api_key"] as const) {
      expect(checkMcpToolScope("list_templates", principal, []).allowed).toBe(true);
      expect(checkMcpToolScope("get_meme", principal, []).allowed).toBe(true);
      expect(checkMcpToolScope("analyze_best_times", principal, []).allowed).toBe(true);
      expect(checkMcpToolScope("list_queue", principal, []).allowed).toBe(true);
    }
  });

  it("blocks mutations for anon and allows them for session", () => {
    const anonCreate = checkMcpToolScope("create_meme", "anon", []);
    expect(anonCreate.allowed).toBe(false);
    expect(anonCreate.reason).toBe("authentication_required");

    const anonSchedule = checkMcpToolScope("schedule_meme", "anon", []);
    expect(anonSchedule.allowed).toBe(false);
    expect(anonSchedule.requiredScope).toBe("queue:write");

    expect(checkMcpToolScope("create_meme", "session", []).allowed).toBe(true);
    expect(checkMcpToolScope("schedule_meme", "session", []).allowed).toBe(true);
  });

  it("requires explicit scope or wildcard for api_key mutations", () => {
    const blocked = checkMcpToolScope("schedule_meme", "api_key", []);
    expect(blocked.allowed).toBe(false);
    expect(blocked.requiredScope).toBe("queue:write");
    expect(blocked.reason).toBe("missing_scope");

    const wrongScope = checkMcpToolScope("schedule_meme", "api_key", ["memes:write"]);
    expect(wrongScope.allowed).toBe(false);

    const exact = checkMcpToolScope("schedule_meme", "api_key", ["queue:write"]);
    expect(exact.allowed).toBe(true);

    const wildcard = checkMcpToolScope("schedule_meme", "api_key", ["*"]);
    expect(wildcard.allowed).toBe(true);
  });

  it("denies unknown tool names", () => {
    const res = checkMcpToolScope("delete_everything", "api_key", ["*"]);
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("unknown_tool");
  });
});

describe("planGuestUpgradeMigration", () => {
  it("validates non-empty distinct guestId and targetUserId", () => {
    expect(
      planGuestUpgradeMigration({
        guestId: "   ",
        targetUserId: "user-1",
        drafts: [],
        memes: [],
        captions: [],
      })
    ).toEqual({ ok: false, error: "missing_guest_id" });

    expect(
      planGuestUpgradeMigration({
        guestId: "guest-1",
        targetUserId: "",
        drafts: [],
        memes: [],
        captions: [],
      })
    ).toEqual({ ok: false, error: "missing_target_user_id" });

    expect(
      planGuestUpgradeMigration({
        guestId: "same-id",
        targetUserId: "same-id",
        drafts: [],
        memes: [],
        captions: [],
      })
    ).toEqual({ ok: false, error: "guest_and_target_must_differ" });
  });

  it("deduplicates by id/slug and preserves all unique drafts, memes, and captions", () => {
    const plan = planGuestUpgradeMigration({
      guestId: "guest-abc",
      targetUserId: "user-xyz",
      drafts: [
        { id: "d1", slug: "draft-one", title: "Draft 1" },
        { id: "d1", slug: "draft-one-dup", title: "Duplicate by ID" },
        { id: "d2", slug: "draft-one", title: "Duplicate by slug" },
        { id: "d3", title: "Draft 3" },
      ],
      memes: [
        { id: "m1", slug: "lore-1", templateId: "drake" },
        { id: "m1", slug: "lore-1-other", templateId: "drake" },
        { id: "m2", slug: "lore-1", templateId: "drake" },
        { id: "m3", slug: "lore-2", templateId: "distracted" },
      ],
      captions: [
        { id: "c1", memeSlug: "lore-1", text: "First caption" },
        { id: "c1", memeSlug: "lore-1", text: "Duplicate caption" },
        { id: "c2", memeSlug: "lore-2", text: "Second caption" },
      ],
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    expect(plan.summary).toEqual({
      guestId: "guest-abc",
      targetUserId: "user-xyz",
      draftsToMigrate: 2,
      memesToMigrate: 2,
      captionsToMigrate: 2,
      duplicatesSkipped: 5,
      totalOperations: 6,
    });

    expect(plan.operations.map((op) => `${op.kind}:${op.id}`)).toEqual([
      "transfer_draft:d1",
      "transfer_draft:d3",
      "transfer_meme:m1",
      "transfer_meme:m3",
      "transfer_caption:c1",
      "transfer_caption:c2",
    ]);

    for (const op of plan.operations) {
      expect(op.fromOwnerId).toBe("guest-abc");
      expect(op.toOwnerId).toBe("user-xyz");
    }
  });
});
