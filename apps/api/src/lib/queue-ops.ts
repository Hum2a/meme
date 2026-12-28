/**
 * Queue bulk operations, missed-slot recovery (anti-burst spacing),
 * role-gated approval transitions, daily digest summary, and IG reconciliation
 * for @meme/api (PRJ-5345, PRJ-5346, PRJ-5347, PRJ-5348, PRJ-5349).
 */

import type { QueueItemStatus } from "./posting-queue";

export interface QueueSchedulableItem {
  id: string;
  scheduledAt: string;
  status?: QueueItemStatus;
}

export interface MissedSlotReschedule {
  id: string;
  previousScheduledAt: string;
  newScheduledAt: string;
}

export interface MissedSlotRecoveryResult<T extends QueueSchedulableItem> {
  items: T[];
  recoveredIds: string[];
  rescheduled: MissedSlotReschedule[];
}

export type ApprovalState =
  | "draft"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "published";

export type ApprovalAction = "propose" | "approve" | "reject" | "publish";

export type ApprovalActorRole =
  | "viewer"
  | "editor"
  | "reviewer"
  | "admin"
  | "system";

export interface ApprovalTransitionInput {
  currentState: ApprovalState;
  action: ApprovalAction;
  actorRole: ApprovalActorRole;
  autoPostAllowed: boolean;
}

export type ApprovalTransitionResult =
  | {
      allowed: true;
      nextState: ApprovalState;
    }
  | {
      allowed: false;
      reason: "forbidden_role" | "invalid_transition" | "auto_post_disabled";
      message: string;
    };

export interface QueueReconcileItem {
  slug: string;
  status?: QueueItemStatus;
}

export interface QueueReconciliationResult {
  matched: string[];
  missingFromIg: string[];
  unexpectedOnIg: string[];
}

export interface DailyDigestItem {
  slug: string;
  scheduledAt: string;
  status: QueueItemStatus;
}

export interface DailyDigestSummary {
  date: string;
  total: number;
  byStatus: Record<QueueItemStatus, number>;
  overdueCount: number;
  slugs: string[];
}

const DEFAULT_MIN_SPACING_MS = 3_600_000;

function isActiveScheduled(status?: QueueItemStatus): boolean {
  return status === undefined || status === "scheduled";
}

function normalizeSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

/**
 * Immutably shifts scheduled timestamps by `deltaMs`.
 * Posted and cancelled items are left untouched.
 */
export function shiftQueueSchedule<T extends QueueSchedulableItem>(
  items: readonly T[],
  deltaMs: number
): T[] {
  if (!Number.isFinite(deltaMs)) {
    throw new RangeError("deltaMs must be a finite number.");
  }

  return items.map((item) => {
    if (item.status === "posted" || item.status === "cancelled") {
      return { ...item };
    }

    const ms = Date.parse(item.scheduledAt);
    if (!Number.isFinite(ms)) {
      return { ...item };
    }

    return {
      ...item,
      scheduledAt: new Date(ms + deltaMs).toISOString(),
    };
  });
}

/**
 * Immutably swaps `scheduledAt` slots between two queue items by ID.
 * Returns a shallow clone unchanged if either ID is missing or identical.
 */
export function swapQueueOrder<T extends QueueSchedulableItem>(
  items: readonly T[],
  idA: string,
  idB: string
): T[] {
  if (idA === idB) {
    return items.map((item) => ({ ...item }));
  }

  const indexA = items.findIndex((item) => item.id === idA);
  const indexB = items.findIndex((item) => item.id === idB);
  if (indexA === -1 || indexB === -1) {
    return items.map((item) => ({ ...item }));
  }

  const slotA = items[indexA].scheduledAt;
  const slotB = items[indexB].scheduledAt;

  return items.map((item, idx) => {
    if (idx === indexA) return { ...item, scheduledAt: slotB };
    if (idx === indexB) return { ...item, scheduledAt: slotA };
    return { ...item };
  });
}

/**
 * Detects overdue scheduled items (`scheduledAt < nowMs`) and reschedules them
 * spaced by at least `minSpacingMs` from each other and from existing future
 * scheduled slots so missed posts never burst simultaneously (PRJ-5347).
 */
export function recoverMissedSlots<T extends QueueSchedulableItem>(
  items: readonly T[],
  nowMs: number,
  minSpacingMs: number = DEFAULT_MIN_SPACING_MS
): MissedSlotRecoveryResult<T> {
  if (!Number.isFinite(nowMs)) {
    throw new RangeError("nowMs must be a finite timestamp.");
  }
  if (!Number.isFinite(minSpacingMs) || minSpacingMs <= 0) {
    throw new RangeError("minSpacingMs must be a positive finite number.");
  }

  const occupiedSlots: number[] = [];
  const overdueEntries: Array<{ index: number; ms: number; item: T }> = [];

  items.forEach((item, index) => {
    if (!isActiveScheduled(item.status)) return;
    const ms = Date.parse(item.scheduledAt);
    if (!Number.isFinite(ms)) return;

    if (ms < nowMs) {
      overdueEntries.push({ index, ms, item });
    } else {
      occupiedSlots.push(ms);
    }
  });

  // Preserve original intended order (oldest overdue first).
  overdueEntries.sort((a, b) => a.ms - b.ms || a.index - b.index);

  const updates = new Map<number, string>();
  const rescheduled: MissedSlotReschedule[] = [];
  const recoveredIds: string[] = [];

  let cursor = nowMs;

  for (const entry of overdueEntries) {
    // Advance cursor until it clears every occupied slot by minSpacingMs.
    let adjusted = true;
    while (adjusted) {
      adjusted = false;
      for (const slot of occupiedSlots) {
        if (Math.abs(cursor - slot) < minSpacingMs) {
          cursor = Math.max(cursor, slot + minSpacingMs);
          adjusted = true;
        }
      }
    }

    const newScheduledAt = new Date(cursor).toISOString();
    occupiedSlots.push(cursor);
    updates.set(entry.index, newScheduledAt);
    recoveredIds.push(entry.item.id);
    rescheduled.push({
      id: entry.item.id,
      previousScheduledAt: entry.item.scheduledAt,
      newScheduledAt,
    });

    cursor += minSpacingMs;
  }

  const nextItems = items.map((item, index) => {
    const updatedSlot = updates.get(index);
    if (updatedSlot === undefined) {
      return { ...item };
    }
    return { ...item, scheduledAt: updatedSlot };
  });

  return {
    items: nextItems,
    recoveredIds,
    rescheduled,
  };
}

/**
 * Enforces role-gated approval workflow transitions (PRJ-5345).
 */
export function evaluateApprovalTransition(
  input: ApprovalTransitionInput
): ApprovalTransitionResult {
  const { currentState, action, actorRole, autoPostAllowed } = input;

  switch (action) {
    case "propose": {
      if (actorRole === "viewer") {
        return {
          allowed: false,
          reason: "forbidden_role",
          message: "Viewers cannot propose items for approval.",
        };
      }
      if (currentState !== "draft" && currentState !== "rejected") {
        return {
          allowed: false,
          reason: "invalid_transition",
          message: `Cannot propose item from state "${currentState}".`,
        };
      }
      return { allowed: true, nextState: "pending_approval" };
    }

    case "approve": {
      if (actorRole !== "reviewer" && actorRole !== "admin") {
        return {
          allowed: false,
          reason: "forbidden_role",
          message: `Role "${actorRole}" is not allowed to approve items.`,
        };
      }
      if (currentState !== "pending_approval") {
        return {
          allowed: false,
          reason: "invalid_transition",
          message: `Cannot approve item from state "${currentState}".`,
        };
      }
      return { allowed: true, nextState: "approved" };
    }

    case "reject": {
      if (actorRole !== "reviewer" && actorRole !== "admin") {
        return {
          allowed: false,
          reason: "forbidden_role",
          message: `Role "${actorRole}" is not allowed to reject items.`,
        };
      }
      if (currentState !== "pending_approval") {
        return {
          allowed: false,
          reason: "invalid_transition",
          message: `Cannot reject item from state "${currentState}".`,
        };
      }
      return { allowed: true, nextState: "rejected" };
    }

    case "publish": {
      if (actorRole === "viewer" || actorRole === "editor") {
        return {
          allowed: false,
          reason: "forbidden_role",
          message: `Role "${actorRole}" is not allowed to publish items.`,
        };
      }
      if (currentState !== "approved") {
        return {
          allowed: false,
          reason: "invalid_transition",
          message: `Cannot publish item from state "${currentState}". Approval is required first.`,
        };
      }
      if (actorRole === "system" && !autoPostAllowed) {
        return {
          allowed: false,
          reason: "auto_post_disabled",
          message: "Automated publishing is blocked when autoPostAllowed is false.",
        };
      }
      return { allowed: true, nextState: "published" };
    }
  }
}

/**
 * Builds a concise UTC daily digest summary for queue items (PRJ-5348).
 */
export function buildDailyDigest(
  items: readonly DailyDigestItem[],
  dateIso: string,
  nowMs: number = Date.now()
): DailyDigestSummary {
  const targetDay = dateIso.slice(0, 10);
  const byStatus: Record<QueueItemStatus, number> = {
    scheduled: 0,
    paused: 0,
    posted: 0,
    cancelled: 0,
  };
  const slugs: string[] = [];
  let overdueCount = 0;

  for (const item of items) {
    const ms = Date.parse(item.scheduledAt);
    if (!Number.isFinite(ms)) continue;
    const itemDay = new Date(ms).toISOString().slice(0, 10);
    if (itemDay !== targetDay) continue;

    byStatus[item.status] += 1;
    slugs.push(item.slug);
    if (item.status === "scheduled" && ms < nowMs) {
      overdueCount += 1;
    }
  }

  return {
    date: targetDay,
    total: slugs.length,
    byStatus,
    overdueCount,
    slugs,
  };
}

/**
 * Reconciles queue records marked as posted against slugs actually published on
 * Instagram, identifying matched, missingFromIg, and unexpectedOnIg (PRJ-5349).
 */
export function reconcileQueueWithPublished(
  queueItems: readonly QueueReconcileItem[],
  publishedSlugs: readonly string[]
): QueueReconciliationResult {
  const expectedPosted = new Map<string, string>();
  for (const item of queueItems) {
    if (item.status !== undefined && item.status !== "posted") continue;
    const key = normalizeSlug(item.slug);
    if (!key || expectedPosted.has(key)) continue;
    expectedPosted.set(key, item.slug.trim());
  }

  const publishedMap = new Map<string, string>();
  for (const slug of publishedSlugs) {
    const key = normalizeSlug(slug);
    if (!key || publishedMap.has(key)) continue;
    publishedMap.set(key, slug.trim());
  }

  const matched: string[] = [];
  const missingFromIg: string[] = [];
  const unexpectedOnIg: string[] = [];

  for (const [key, displaySlug] of expectedPosted.entries()) {
    if (publishedMap.has(key)) {
      matched.push(displaySlug);
    } else {
      missingFromIg.push(displaySlug);
    }
  }

  for (const [key, displaySlug] of publishedMap.entries()) {
    if (!expectedPosted.has(key)) {
      unexpectedOnIg.push(displaySlug);
    }
  }

  return {
    matched,
    missingFromIg,
    unexpectedOnIg,
  };
}
