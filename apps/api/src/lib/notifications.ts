/**
 * In-memory notification store with quiet hours, self-action suppression,
 * deduplication, and (type, targetId) grouping.
 *
 * Covers:
 * - PRJ-4932: Grouped notification listing with counts and unread flags
 * - PRJ-4935: Self-action suppression and dedupeKey deduplication
 * - PRJ-4937: Overnight wrap-around quiet hours evaluation
 */

export type NotificationSuppressionReason = "self_action" | "duplicate";

export interface EmitNotificationInput {
  recipientId: string;
  actorId: string;
  type: string;
  targetId: string;
  dedupeKey: string;
  createdAtMs?: number;
}

export interface EmitNotificationResult {
  delivered: boolean;
  reason?: NotificationSuppressionReason;
}

export interface NotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
  type: string;
  targetId: string;
  dedupeKey: string;
  createdAtMs: number;
  read: boolean;
}

export interface GroupedNotification {
  type: string;
  targetId: string;
  count: number;
  unreadCount: number;
  unread: boolean;
  latestAtMs: number;
  actorIds: string[];
}

function normalizeHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

/**
 * Returns whether `utcHour` falls within `[quietStartUtc, quietEndUtc)` in UTC,
 * handling overnight wrap-around ranges such as `22` → `7` (PRJ-4937).
 */
export function isInQuietHours(
  utcHour: number,
  quietStartUtc?: number,
  quietEndUtc?: number
): boolean {
  if (quietStartUtc === undefined || quietEndUtc === undefined) {
    return false;
  }
  if (
    !Number.isFinite(utcHour) ||
    !Number.isFinite(quietStartUtc) ||
    !Number.isFinite(quietEndUtc)
  ) {
    return false;
  }

  const hour = normalizeHour(utcHour);
  const start = normalizeHour(quietStartUtc);
  const end = normalizeHour(quietEndUtc);

  if (start === end) {
    return false;
  }

  if (start < end) {
    return hour >= start && hour < end;
  }

  // Overnight wrap-around window (e.g. 22 -> 7)
  return hour >= start || hour < end;
}

export class InMemoryNotificationStore {
  private readonly items: NotificationRecord[] = [];
  private readonly seenDedupeKeys = new Set<string>();
  private nextId = 1;

  emit(input: EmitNotificationInput): EmitNotificationResult {
    const { recipientId, actorId, type, targetId, dedupeKey } = input;
    const createdAtMs = input.createdAtMs ?? Date.now();

    if (actorId === recipientId) {
      return { delivered: false, reason: "self_action" };
    }

    const scopedKey = `${recipientId}\0${dedupeKey}`;
    if (this.seenDedupeKeys.has(scopedKey)) {
      return { delivered: false, reason: "duplicate" };
    }

    this.seenDedupeKeys.add(scopedKey);
    this.items.push({
      id: `notif_${this.nextId++}`,
      recipientId,
      actorId,
      type,
      targetId,
      dedupeKey,
      createdAtMs,
      read: false,
    });

    return { delivered: true };
  }

  listGrouped(recipientId: string): GroupedNotification[] {
    const groups = new Map<string, GroupedNotification>();

    for (const item of this.items) {
      if (item.recipientId !== recipientId) continue;

      const groupKey = `${item.type}\0${item.targetId}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.count += 1;
        if (!item.read) {
          existing.unreadCount += 1;
          existing.unread = true;
        }
        if (item.createdAtMs > existing.latestAtMs) {
          existing.latestAtMs = item.createdAtMs;
        }
        if (!existing.actorIds.includes(item.actorId)) {
          existing.actorIds.push(item.actorId);
        }
      } else {
        groups.set(groupKey, {
          type: item.type,
          targetId: item.targetId,
          count: 1,
          unreadCount: item.read ? 0 : 1,
          unread: !item.read,
          latestAtMs: item.createdAtMs,
          actorIds: [item.actorId],
        });
      }
    }

    return Array.from(groups.values()).sort((a, b) => b.latestAtMs - a.latestAtMs);
  }

  markAllRead(recipientId: string): number {
    let updated = 0;
    for (const item of this.items) {
      if (item.recipientId === recipientId && !item.read) {
        item.read = true;
        updated += 1;
      }
    }
    return updated;
  }
}
