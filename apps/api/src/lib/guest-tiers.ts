/**
 * Guest tier limits, MCP tool authorization scopes, and guest-to-account
 * upgrade migration planning.
 *
 * Covers:
 * - PRJ-5376: MCP auth scopes for growth tools
 * - PRJ-5378: Anonymous guest tier limits matrix
 * - PRJ-5379: Guest-to-account upgrade migration plan
 *
 * Pure, edge-safe helpers with zero paid-AI defaults ($0 spend cap).
 */

export type GuestTier = "anon" | "free_user" | "agent_api_key";

export interface TierLimits {
  canCreateMemes: boolean;
  canExportWatermarkFree: boolean;
  maxSavedMemes: number;
  maxQueueProposalsPerDay: number;
  aiSpendCapUsd: number;
  rateLimitMultiplier: number;
}

export const GUEST_TIER_LIMITS: Readonly<Record<GuestTier, TierLimits>> = {
  anon: {
    canCreateMemes: true,
    canExportWatermarkFree: true,
    maxSavedMemes: 0,
    maxQueueProposalsPerDay: 0,
    aiSpendCapUsd: 0,
    rateLimitMultiplier: 1,
  },
  free_user: {
    canCreateMemes: true,
    canExportWatermarkFree: true,
    maxSavedMemes: 500,
    maxQueueProposalsPerDay: 10,
    aiSpendCapUsd: 0,
    rateLimitMultiplier: 2,
  },
  agent_api_key: {
    canCreateMemes: true,
    canExportWatermarkFree: true,
    maxSavedMemes: 2000,
    maxQueueProposalsPerDay: 50,
    aiSpendCapUsd: 0,
    rateLimitMultiplier: 5,
  },
};

export type McpPrincipal = "anon" | "session" | "api_key";

export const MCP_TOOL_SCOPES: Readonly<Record<string, string>> = {
  list_templates: "templates:read",
  create_meme: "memes:write",
  create_post: "memes:write",
  render_meme: "memes:write",
  get_meme: "memes:read",
  list_memes: "memes:read",
  validate_meme_document: "memes:read",
  generate_caption: "memes:read",
  check_caption_safety: "growth:read",
  estimate_ai_cost: "growth:read",
  rank_templates_by_ig_performance: "growth:read",
  suggest_next_posts: "growth:read",
  schedule_meme: "queue:write",
  list_queue: "queue:read",
  reschedule_post: "queue:write",
  pause_queue: "queue:write",
  analyze_best_times: "growth:read",
  detect_viral_outliers: "growth:read",
  analytics_query: "growth:read",
};

export interface McpScopeCheckResult {
  allowed: boolean;
  requiredScope?: string;
  reason?: string;
}

/**
 * Checks whether a caller principal with the given scopes may invoke an MCP tool.
 *
 * - Read-only (`:read`) tools are allowed for `anon`, `session`, and `api_key`.
 * - Mutating (`:write`) tools require authentication (`anon` is denied).
 * - `api_key` mutations require the exact required scope or wildcard `"*"`.
 */
export function checkMcpToolScope(
  toolName: string,
  principal: McpPrincipal,
  scopes: string[] = []
): McpScopeCheckResult {
  const requiredScope = MCP_TOOL_SCOPES[toolName];
  if (!requiredScope) {
    return {
      allowed: false,
      reason: "unknown_tool",
    };
  }

  const isReadOnly = requiredScope.endsWith(":read");
  if (isReadOnly) {
    return { allowed: true, requiredScope };
  }

  if (principal === "anon") {
    return {
      allowed: false,
      requiredScope,
      reason: "authentication_required",
    };
  }

  if (principal === "session") {
    return { allowed: true, requiredScope };
  }

  // api_key mutation: require explicit scope or wildcard "*"
  if (scopes.includes("*") || scopes.includes(requiredScope)) {
    return { allowed: true, requiredScope };
  }

  return {
    allowed: false,
    requiredScope,
    reason: "missing_scope",
  };
}

export interface GuestDraftRecord {
  id: string;
  slug?: string;
  title?: string;
  [key: string]: unknown;
}

export interface GuestMemeRecord {
  id: string;
  slug: string;
  templateId?: string;
  [key: string]: unknown;
}

export interface GuestCaptionRecord {
  id: string;
  memeId?: string;
  memeSlug?: string;
  text: string;
  [key: string]: unknown;
}

export interface GuestUpgradeInput {
  guestId: string;
  targetUserId: string;
  drafts: GuestDraftRecord[];
  memes: GuestMemeRecord[];
  captions: GuestCaptionRecord[];
}

export interface GuestMigrationOperation {
  kind: "transfer_draft" | "transfer_meme" | "transfer_caption";
  id: string;
  slug?: string;
  fromOwnerId: string;
  toOwnerId: string;
  payload: GuestDraftRecord | GuestMemeRecord | GuestCaptionRecord;
}

export interface GuestUpgradeSummary {
  guestId: string;
  targetUserId: string;
  draftsToMigrate: number;
  memesToMigrate: number;
  captionsToMigrate: number;
  duplicatesSkipped: number;
  totalOperations: number;
}

export type GuestUpgradePlanResult =
  | {
      ok: true;
      summary: GuestUpgradeSummary;
      operations: GuestMigrationOperation[];
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Builds a deterministic, deduplicated migration plan to promote a guest's
 * drafts, saved memes, and captions into a registered user account.
 */
export function planGuestUpgradeMigration(
  input: GuestUpgradeInput
): GuestUpgradePlanResult {
  const guestId = input.guestId?.trim() ?? "";
  const targetUserId = input.targetUserId?.trim() ?? "";

  if (!guestId) {
    return { ok: false, error: "missing_guest_id" };
  }
  if (!targetUserId) {
    return { ok: false, error: "missing_target_user_id" };
  }
  if (guestId === targetUserId) {
    return { ok: false, error: "guest_and_target_must_differ" };
  }

  const operations: GuestMigrationOperation[] = [];
  let duplicatesSkipped = 0;

  const seenDraftIds = new Set<string>();
  const seenDraftSlugs = new Set<string>();
  let draftsToMigrate = 0;

  for (const draft of input.drafts) {
    const id = draft.id?.trim() ?? "";
    const slug = draft.slug?.trim();
    if (!id) {
      duplicatesSkipped += 1;
      continue;
    }
    if (seenDraftIds.has(id) || (slug && seenDraftSlugs.has(slug))) {
      duplicatesSkipped += 1;
      continue;
    }
    seenDraftIds.add(id);
    if (slug) seenDraftSlugs.add(slug);
    draftsToMigrate += 1;
    operations.push({
      kind: "transfer_draft",
      id,
      ...(slug ? { slug } : {}),
      fromOwnerId: guestId,
      toOwnerId: targetUserId,
      payload: { ...draft },
    });
  }

  const seenMemeIds = new Set<string>();
  const seenMemeSlugs = new Set<string>();
  let memesToMigrate = 0;

  for (const meme of input.memes) {
    const id = meme.id?.trim() ?? "";
    const slug = meme.slug?.trim() ?? "";
    if (!id && !slug) {
      duplicatesSkipped += 1;
      continue;
    }
    if ((id && seenMemeIds.has(id)) || (slug && seenMemeSlugs.has(slug))) {
      duplicatesSkipped += 1;
      continue;
    }
    if (id) seenMemeIds.add(id);
    if (slug) seenMemeSlugs.add(slug);
    memesToMigrate += 1;
    operations.push({
      kind: "transfer_meme",
      id: id || slug,
      ...(slug ? { slug } : {}),
      fromOwnerId: guestId,
      toOwnerId: targetUserId,
      payload: { ...meme },
    });
  }

  const seenCaptionIds = new Set<string>();
  let captionsToMigrate = 0;

  for (const caption of input.captions) {
    const id = caption.id?.trim() ?? "";
    if (!id) {
      duplicatesSkipped += 1;
      continue;
    }
    if (seenCaptionIds.has(id)) {
      duplicatesSkipped += 1;
      continue;
    }
    seenCaptionIds.add(id);
    captionsToMigrate += 1;
    operations.push({
      kind: "transfer_caption",
      id,
      ...(caption.memeSlug ? { slug: caption.memeSlug } : {}),
      fromOwnerId: guestId,
      toOwnerId: targetUserId,
      payload: { ...caption },
    });
  }

  return {
    ok: true,
    summary: {
      guestId,
      targetUserId,
      draftsToMigrate,
      memesToMigrate,
      captionsToMigrate,
      duplicatesSkipped,
      totalOperations: operations.length,
    },
    operations,
  };
}
