/**
 * Posting queue, safety guardrails, best-time slot analysis, and viral outlier
 * detection for @meme/api (PRJ-5370, PRJ-5371, PRJ-5364, PRJ-5365).
 */

import { checkCaptionSafety } from "@meme/shared";

export type QueueItemStatus = "scheduled" | "paused" | "posted" | "cancelled";

export interface QueueItem {
  id: string;
  slug: string;
  account: string;
  caption: string;
  scheduledAt: string;
  status: QueueItemStatus;
  createdBy: string;
  createdAt: string;
}

export interface QueueAddInput {
  slug: string;
  account: string;
  caption: string;
  scheduledAt: string;
  createdBy: string;
}

export type QueueAddResult =
  | { ok: true; item: QueueItem }
  | { ok: false; error: "caption_safety_failed"; issues: string[] }
  | { ok: false; error: "invalid_scheduled_at"; message: string };

export interface ListQueueOptions {
  status?: string;
  account?: string;
}

export interface ListQueueResult {
  items: QueueItem[];
  paused: boolean;
}

export type RescheduleResult =
  | { ok: true; item: QueueItem }
  | { ok: false; error: "not_found"; message: string }
  | { ok: false; error: "invalid_scheduled_at"; message: string };

export type PauseQueueResult =
  | { ok: true; paused: boolean }
  | { ok: false; error: "confirmation_required"; message: string };

export interface PostHistoryEntry {
  postedAt: string;
  engagementScore: number;
}

export interface BestTimeSlot {
  weekday: number;
  hourUtc: number;
  avgEngagement: number;
  samples: number;
}

export interface ViralCandidate {
  slug: string;
  engagementScore: number;
  format?: string;
}

export interface ViralOutlier {
  slug: string;
  engagementScore: number;
  multiple: number;
  postMortemPrompt: string;
}

export interface ViralOutlierReport {
  median: number;
  outliers: ViralOutlier[];
}

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function parseValidIsoTimestamp(value: string): number | null {
  if (typeof value !== "string" || !ISO_TIMESTAMP_REGEX.test(value.trim())) {
    return null;
  }
  const ms = Date.parse(value.trim());
  return Number.isFinite(ms) ? ms : null;
}

export class InMemoryPostingQueueStore {
  private readonly items = new Map<string, QueueItem>();
  private paused = false;
  private seq = 0;

  queueAdd(input: QueueAddInput): QueueAddResult {
    const safety = checkCaptionSafety(input.caption, input.account);
    if (!safety.ok) {
      const issues =
        safety.warnings.length > 0
          ? [...safety.warnings]
          : [`Caption failed safety checks for ${input.account}.`];
      return {
        ok: false,
        error: "caption_safety_failed",
        issues,
      };
    }

    const scheduledMs = parseValidIsoTimestamp(input.scheduledAt);
    if (scheduledMs === null) {
      return {
        ok: false,
        error: "invalid_scheduled_at",
        message: "scheduledAt must be a valid ISO-8601 timestamp with timezone.",
      };
    }

    this.seq += 1;
    const item: QueueItem = {
      id: `q_${this.seq}`,
      slug: input.slug,
      account: input.account,
      caption: input.caption,
      scheduledAt: new Date(scheduledMs).toISOString(),
      status: this.paused ? "paused" : "scheduled",
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
    };

    this.items.set(item.id, item);
    return { ok: true, item: { ...item } };
  }

  listQueue(options: ListQueueOptions = {}): ListQueueResult {
    const accountFilter = options.account?.trim().toLowerCase();
    const statusFilter = options.status?.trim().toLowerCase();

    const filtered = Array.from(this.items.values())
      .filter((item) => {
        if (statusFilter && item.status.toLowerCase() !== statusFilter) {
          return false;
        }
        if (accountFilter && item.account.toLowerCase() !== accountFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
      .map((item) => ({ ...item }));

    return {
      items: filtered,
      paused: this.paused,
    };
  }

  reschedule(
    id: string,
    newScheduledAt: string,
    nowMs = Date.now()
  ): RescheduleResult {
    const existing = this.items.get(id);
    if (!existing) {
      return {
        ok: false,
        error: "not_found",
        message: `Queue item "${id}" was not found.`,
      };
    }

    const scheduledMs = parseValidIsoTimestamp(newScheduledAt);
    if (scheduledMs === null) {
      return {
        ok: false,
        error: "invalid_scheduled_at",
        message: "newScheduledAt must be a valid ISO-8601 timestamp with timezone.",
      };
    }

    if (scheduledMs <= nowMs) {
      return {
        ok: false,
        error: "invalid_scheduled_at",
        message: "newScheduledAt must be a future timestamp.",
      };
    }

    const updated: QueueItem = {
      ...existing,
      scheduledAt: new Date(scheduledMs).toISOString(),
    };
    this.items.set(id, updated);
    return { ok: true, item: { ...updated } };
  }

  pauseQueue(paused: boolean, confirm: boolean): PauseQueueResult {
    if (!confirm) {
      return {
        ok: false,
        error: "confirmation_required",
        message: "Explicit confirm: true is required to pause or resume the posting queue.",
      };
    }

    this.paused = paused;
    return { ok: true, paused: this.paused };
  }
}

export function analyzeBestTimes(history: PostHistoryEntry[]): BestTimeSlot[] {
  const buckets = new Map<
    string,
    { weekday: number; hourUtc: number; total: number; samples: number }
  >();

  for (const entry of history) {
    if (!Number.isFinite(entry.engagementScore)) continue;
    const ms = Date.parse(entry.postedAt);
    if (!Number.isFinite(ms)) continue;

    const date = new Date(ms);
    const weekday = date.getUTCDay();
    const hourUtc = date.getUTCHours();
    const key = `${weekday}:${hourUtc}`;

    const existing = buckets.get(key);
    if (existing) {
      existing.total += entry.engagementScore;
      existing.samples += 1;
    } else {
      buckets.set(key, {
        weekday,
        hourUtc,
        total: entry.engagementScore,
        samples: 1,
      });
    }
  }

  return Array.from(buckets.values())
    .map((bucket) => ({
      weekday: bucket.weekday,
      hourUtc: bucket.hourUtc,
      avgEngagement: Number((bucket.total / bucket.samples).toFixed(2)),
      samples: bucket.samples,
    }))
    .sort((a, b) => {
      if (b.avgEngagement !== a.avgEngagement) return b.avgEngagement - a.avgEngagement;
      if (b.samples !== a.samples) return b.samples - a.samples;
      if (a.weekday !== b.weekday) return a.weekday - b.weekday;
      return a.hourUtc - b.hourUtc;
    });
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function detectViralOutliers(
  posts: ViralCandidate[],
  multiplier = 2.5
): ViralOutlierReport {
  const validPosts = posts.filter((post) => Number.isFinite(post.engagementScore));
  const median = computeMedian(validPosts.map((post) => post.engagementScore));

  if (median <= 0) {
    return { median, outliers: [] };
  }

  const threshold = median * multiplier;
  const outliers = validPosts
    .filter((post) => post.engagementScore >= threshold)
    .map((post) => {
      const multiple = Number((post.engagementScore / median).toFixed(2));
      const formatNote = post.format ? ` (format: ${post.format})` : "";
      const postMortemPrompt = [
        `Post-mortem for "${post.slug}"${formatNote}: scored ${post.engagementScore} (${multiple}x median ${median}).`,
        "Analyze: (1) What hook or visual contrast drove early saves/shares?",
        "(2) Which audience tension or lore reference triggered comments?",
        "(3) How can we template this pattern for the next 3 scheduled slots?",
      ].join(" ");

      return {
        slug: post.slug,
        engagementScore: post.engagementScore,
        multiple,
        postMortemPrompt,
      };
    })
    .sort((a, b) => b.engagementScore - a.engagementScore);

  return {
    median,
    outliers,
  };
}
