export type TrendingSurface = "now" | "today" | "week";

export const DEFAULT_MAX_HASHTAGS = 10;
export const DEFAULT_HALF_LIFE_HOURS = 12;
export const DEFAULT_MAX_PER_SOURCE_WEIGHT = 50;

export const ENGAGEMENT_WEIGHTS = {
  like: 1,
  share: 2,
  save: 3,
} as const;

export const TRENDING_SURFACE_WINDOWS_HOURS: Record<TrendingSurface, number> = {
  now: 6,
  today: 24,
  week: 168,
};

const MS_PER_HOUR = 60 * 60 * 1000;
const HASHTAG_TOKEN_REGEX = /(?<![\p{L}\p{N}_/])#([\p{L}\p{N}_]+)/gu;

export interface ExtractHashtagsOptions {
  maxTags?: number;
}

export interface ExtractHashtagsResult {
  /** Normalized lowercase hashtag tokens (without leading `#`), deduplicated in order. */
  tags: string[];
  /** Number of unique normalized tags dropped due to the anti-spam cap. */
  droppedCount: number;
}

/**
 * Extracts `#tag` tokens containing Unicode letters, digits, or underscores,
 * normalizes them to lowercase, deduplicates preserving first-seen order, and
 * enforces an anti-spam cap (`maxTags`, default 10).
 */
export function extractHashtags(
  caption: string,
  options?: ExtractHashtagsOptions,
): ExtractHashtagsResult {
  const rawMax = options?.maxTags ?? DEFAULT_MAX_HASHTAGS;
  const maxTags = Number.isFinite(rawMax) ? Math.max(0, Math.floor(rawMax)) : DEFAULT_MAX_HASHTAGS;

  if (!caption) {
    return { tags: [], droppedCount: 0 };
  }

  const seen = new Set<string>();
  const unique: string[] = [];

  for (const match of caption.matchAll(HASHTAG_TOKEN_REGEX)) {
    const token = match[1].toLowerCase();
    if (!seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
  }

  const tags = unique.slice(0, maxTags);
  const droppedCount = Math.max(0, unique.length - tags.length);

  return { tags, droppedCount };
}

export interface EngagementCounts {
  likes?: number;
  shares?: number;
  saves?: number;
}

export interface TrendingSourceBreakdown {
  [sourceId: string]: EngagementCounts | number;
}

export interface TrendingItemInput {
  id?: string;
  likes: number;
  shares: number;
  saves: number;
  createdAtMs: number;
  /**
   * Optional per-source engagement attribution used to cap burst/ring
   * manipulation from any single source.
   */
  sources?: TrendingSourceBreakdown;
}

export interface TrendingScoreOptions {
  halfLifeHours?: number;
  maxPerSourceWeight?: number;
}

export interface TrendingScoreBreakdown {
  rawEngagement: number;
  cappedEngagement: number;
  decayFactor: number;
  ageHours: number;
  manipulatedCapped: boolean;
}

export interface TrendingScoreResult {
  score: number;
  breakdown: TrendingScoreBreakdown;
}

export interface RankedTrendingItem<T extends TrendingItemInput> extends TrendingScoreResult {
  item: T;
}

export interface RankTrendingOptions extends TrendingScoreOptions {
  nowMs?: number;
}

function nonNegativeFinite(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

function weightedEngagement(counts: EngagementCounts): number {
  return (
    nonNegativeFinite(counts.saves) * ENGAGEMENT_WEIGHTS.save +
    nonNegativeFinite(counts.shares) * ENGAGEMENT_WEIGHTS.share +
    nonNegativeFinite(counts.likes) * ENGAGEMENT_WEIGHTS.like
  );
}

/**
 * Computes a time-decayed trending score (`saves*3 + shares*2 + likes`) with
 * exponential decay and optional per-source burst capping to resist
 * coordinated rings and bot spikes.
 */
export function computeTrendingScore(
  item: TrendingItemInput,
  nowMs: number = Date.now(),
  options?: TrendingScoreOptions,
): TrendingScoreResult {
  const halfLifeRaw = options?.halfLifeHours ?? DEFAULT_HALF_LIFE_HOURS;
  const halfLifeHours =
    Number.isFinite(halfLifeRaw) && halfLifeRaw > 0 ? halfLifeRaw : DEFAULT_HALF_LIFE_HOURS;

  const capRaw = options?.maxPerSourceWeight ?? DEFAULT_MAX_PER_SOURCE_WEIGHT;
  const maxPerSourceWeight =
    Number.isFinite(capRaw) && capRaw >= 0 ? capRaw : DEFAULT_MAX_PER_SOURCE_WEIGHT;

  const rawEngagement = weightedEngagement(item);

  let cappedEngagement = rawEngagement;
  let manipulatedCapped = false;

  if (item.sources) {
    let rawSourceTotal = 0;
    let cappedSourceTotal = 0;

    for (const sourceValue of Object.values(item.sources)) {
      const sourceWeight =
        typeof sourceValue === "number"
          ? nonNegativeFinite(sourceValue)
          : weightedEngagement(sourceValue);

      rawSourceTotal += sourceWeight;
      if (sourceWeight > maxPerSourceWeight) {
        manipulatedCapped = true;
        cappedSourceTotal += maxPerSourceWeight;
      } else {
        cappedSourceTotal += sourceWeight;
      }
    }

    if (manipulatedCapped) {
      const reduction = rawSourceTotal - cappedSourceTotal;
      cappedEngagement = Math.max(0, rawEngagement - reduction);
    }
  }

  const ageHours = Math.max(0, (nowMs - item.createdAtMs) / MS_PER_HOUR);
  const decayFactor = Math.pow(0.5, ageHours / halfLifeHours);
  const score = cappedEngagement * decayFactor;

  return {
    score,
    breakdown: {
      rawEngagement,
      cappedEngagement,
      decayFactor,
      ageHours,
      manipulatedCapped,
    },
  };
}

/**
 * Filters items to the specified trending surface window (`now`: 6h,
 * `today`: 24h, `week`: 168h), scores each item, and returns them sorted
 * descending by score.
 */
export function rankTrendingBySurface<T extends TrendingItemInput>(
  items: readonly T[],
  surface: TrendingSurface,
  options?: RankTrendingOptions,
): RankedTrendingItem<T>[] {
  const nowMs = options?.nowMs ?? Date.now();
  const windowHours = TRENDING_SURFACE_WINDOWS_HOURS[surface];
  const windowMs = windowHours * MS_PER_HOUR;

  const scored: RankedTrendingItem<T>[] = [];

  for (const item of items) {
    const ageMs = nowMs - item.createdAtMs;
    if (ageMs < 0 || ageMs > windowMs) {
      continue;
    }
    const result = computeTrendingScore(item, nowMs, options);
    scored.push({
      item,
      score: result.score,
      breakdown: result.breakdown,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (b.item.createdAtMs !== a.item.createdAtMs) {
      return b.item.createdAtMs - a.item.createdAtMs;
    }
    if (a.item.id !== undefined && b.item.id !== undefined) {
      return a.item.id.localeCompare(b.item.id);
    }
    return 0;
  });

  return scored;
}
