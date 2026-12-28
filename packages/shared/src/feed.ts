import { ENGAGEMENT_WEIGHTS, computeTrendingScore } from "./discovery";

const MS_PER_HOUR = 60 * 60 * 1000;
const DEFAULT_DISCOVER_LIMIT = 20;

export type FollowingFeedMode = "chronological" | "ranked";

export interface FeedItem {
  id: string;
  creatorId: string;
  createdAtMs: number;
  likes: number;
  shares: number;
  saves: number;
  category?: string;
  templateId?: string;
  format?: string;
  tags?: string[];
}

export interface DiscoverFeedOptions {
  isColdStart: boolean;
  limit?: number;
  nowMs?: number;
}

export interface FeedFilterOptions {
  format?: string;
  templateId?: string;
  tag?: string;
  maxAgeHours?: number;
  nowMs?: number;
}

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function computeEngagementScore(item: Pick<FeedItem, "likes" | "shares" | "saves">): number {
  return (
    nonNegativeFinite(item.saves) * ENGAGEMENT_WEIGHTS.save +
    nonNegativeFinite(item.shares) * ENGAGEMENT_WEIGHTS.share +
    nonNegativeFinite(item.likes) * ENGAGEMENT_WEIGHTS.like
  );
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").toLowerCase();
}

function normalizeKey(value: string | undefined): string {
  return value?.trim().toLowerCase() || "__none__";
}

function compareByScoreDesc<T extends FeedItem>(
  a: T,
  b: T,
  scoreMap: Map<T, number>,
): number {
  const scoreDiff = (scoreMap.get(b) ?? 0) - (scoreMap.get(a) ?? 0);
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  if (b.createdAtMs !== a.createdAtMs) {
    return b.createdAtMs - a.createdAtMs;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Builds the Following feed (`PRJ-4889`): filters items to creators in
 * `followedIds` and sorts either chronologically (`createdAtMs` desc) or by
 * engagement score desc (`saves*3 + shares*2 + likes`).
 */
export function buildFollowingFeed<T extends FeedItem>(
  items: readonly T[],
  followedIds: readonly string[] | ReadonlySet<string>,
  mode: FollowingFeedMode,
): T[] {
  const followedSet = followedIds instanceof Set ? followedIds : new Set(followedIds);
  const filtered = items.filter((item) => followedSet.has(item.creatorId));

  if (mode === "chronological") {
    return filtered.sort((a, b) => {
      if (b.createdAtMs !== a.createdAtMs) {
        return b.createdAtMs - a.createdAtMs;
      }
      return a.id.localeCompare(b.id);
    });
  }

  const scoreMap = new Map<T, number>();
  for (const item of filtered) {
    scoreMap.set(item, computeEngagementScore(item));
  }

  return filtered.sort((a, b) => compareByScoreDesc(a, b, scoreMap));
}

/**
 * Builds the Discover feed (`PRJ-4890`). When `isColdStart` is true, diversifies
 * selections across categories and templates (minimizing category count first,
 * then template count, breaking ties by score) so new users see breadth
 * immediately.
 */
export function buildDiscoverFeed<T extends FeedItem>(
  items: readonly T[],
  options: DiscoverFeedOptions,
): T[] {
  const rawLimit = options.limit ?? DEFAULT_DISCOVER_LIMIT;
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : DEFAULT_DISCOVER_LIMIT;

  if (limit === 0 || items.length === 0) {
    return [];
  }

  const scoreMap = new Map<T, number>();
  for (const item of items) {
    const score =
      options.nowMs !== undefined
        ? computeTrendingScore(item, options.nowMs).score
        : computeEngagementScore(item);
    scoreMap.set(item, score);
  }

  const ranked = [...items].sort((a, b) => compareByScoreDesc(a, b, scoreMap));

  if (!options.isColdStart) {
    return ranked.slice(0, limit);
  }

  const result: T[] = [];
  const remaining = ranked;
  const categoryCounts = new Map<string, number>();
  const templateCounts = new Map<string, number>();

  while (result.length < limit && remaining.length > 0) {
    let bestIndex = 0;
    let bestCategoryCount = Number.POSITIVE_INFINITY;
    let bestTemplateCount = Number.POSITIVE_INFINITY;

    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i];
      const catKey = normalizeKey(candidate.category);
      const tplKey = normalizeKey(candidate.templateId);
      const catCount = categoryCounts.get(catKey) ?? 0;
      const tplCount = templateCounts.get(tplKey) ?? 0;

      if (
        catCount < bestCategoryCount ||
        (catCount === bestCategoryCount && tplCount < bestTemplateCount)
      ) {
        bestIndex = i;
        bestCategoryCount = catCount;
        bestTemplateCount = tplCount;
      }
    }

    const [chosen] = remaining.splice(bestIndex, 1);
    result.push(chosen);

    const catKey = normalizeKey(chosen.category);
    const tplKey = normalizeKey(chosen.templateId);
    categoryCounts.set(catKey, (categoryCounts.get(catKey) ?? 0) + 1);
    templateCounts.set(tplKey, (templateCounts.get(tplKey) ?? 0) + 1);
  }

  return result;
}

/**
 * Filters feed items cleanly across format, templateId, tag, and maxAgeHours
 * facets (`PRJ-4892`).
 */
export function filterFeedItems<T extends FeedItem>(
  items: readonly T[],
  options: FeedFilterOptions,
): T[] {
  const formatFilter = options.format?.trim().toLowerCase() || undefined;
  const templateFilter = options.templateId?.trim() || undefined;
  const tagFilter = options.tag ? normalizeTag(options.tag) || undefined : undefined;
  const maxAgeHours =
    typeof options.maxAgeHours === "number" &&
    Number.isFinite(options.maxAgeHours) &&
    options.maxAgeHours >= 0
      ? options.maxAgeHours
      : undefined;
  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = maxAgeHours !== undefined ? maxAgeHours * MS_PER_HOUR : undefined;

  return items.filter((item) => {
    if (formatFilter && item.format?.trim().toLowerCase() !== formatFilter) {
      return false;
    }

    if (templateFilter && item.templateId?.trim() !== templateFilter) {
      return false;
    }

    if (tagFilter) {
      const hasTag = item.tags?.some((tag) => normalizeTag(tag) === tagFilter) ?? false;
      if (!hasTag) {
        return false;
      }
    }

    if (maxAgeMs !== undefined) {
      const ageMs = nowMs - item.createdAtMs;
      if (ageMs < 0 || ageMs > maxAgeMs) {
        return false;
      }
    }

    return true;
  });
}
