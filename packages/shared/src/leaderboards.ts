export type LeaderboardWindow = "daily" | "weekly" | "monthly" | "all_time";

export interface MemeLeaderboardItem {
  id: string;
  creatorId?: string;
  title?: string;
  likes: number;
  shares: number;
  saves: number;
  createdAtIso?: string;
}

export interface TopMemesLeaderboardOptions {
  window: LeaderboardWindow;
  disqualifiedIds?: ReadonlySet<string> | readonly string[];
  limit?: number;
}

export interface RankedMemeEntry {
  rank: number;
  id: string;
  window: LeaderboardWindow;
  score: number;
  likes: number;
  shares: number;
  saves: number;
  creatorId?: string;
  title?: string;
  createdAtIso?: string;
}

export interface RisingCreatorCandidate {
  id: string;
  handle?: string;
  accountAgeDays: number;
  postCount: number;
  likes: number;
  shares: number;
  saves: number;
}

export interface RisingCreatorsOptions {
  maxAccountAgeDays?: number;
  limit?: number;
}

export interface RankedRisingCreatorEntry {
  rank: number;
  id: string;
  handle?: string;
  accountAgeDays: number;
  postCount: number;
  totalEngagement: number;
  engagementPerPost: number;
}

export interface LeaderboardSnapshot<T> {
  readonly snapshotId: string;
  readonly frozenAtIso: string;
  readonly entryCount: number;
  readonly entries: readonly T[];
}

function safeNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function computeWeightedScore(item: { likes: number; shares: number; saves: number }): number {
  return safeNonNegative(item.saves) * 3 + safeNonNegative(item.shares) * 2 + safeNonNegative(item.likes);
}

function normalizeLimit(limit: number | undefined, fallback = 10): number {
  if (limit === undefined) return fallback;
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.floor(limit);
}

function toIdSet(ids?: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  if (!ids) return new Set<string>();
  return ids instanceof Set ? ids : new Set<string>(ids);
}

function deepCloneAndFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return Object.freeze(new Date(value.getTime())) as unknown as T;
  }

  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const cloned = value.map((item) => deepCloneAndFreeze(item, seen));
    return Object.freeze(cloned) as unknown as T;
  }

  const cloned: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    cloned[key] = deepCloneAndFreeze((value as Record<string, unknown>)[key], seen);
  }
  return Object.freeze(cloned) as T;
}

/**
 * Ranks memes for a given leaderboard window using the weighted engagement signal:
 * `saves * 3 + shares * 2 + likes`, excluding disqualified IDs (PRJ-4929, PRJ-4931).
 */
export function computeTopMemesLeaderboard(
  items: readonly MemeLeaderboardItem[],
  options: TopMemesLeaderboardOptions,
): RankedMemeEntry[] {
  const limit = normalizeLimit(options.limit, 10);
  if (limit === 0) return [];

  const disqualified = toIdSet(options.disqualifiedIds);

  const scored = items
    .filter((item) => !disqualified.has(item.id))
    .map((item) => {
      const likes = safeNonNegative(item.likes);
      const shares = safeNonNegative(item.shares);
      const saves = safeNonNegative(item.saves);
      const score = computeWeightedScore({ likes, shares, saves });
      return { item, likes, shares, saves, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.saves !== a.saves) return b.saves - a.saves;
      if (b.shares !== a.shares) return b.shares - a.shares;
      if (b.likes !== a.likes) return b.likes - a.likes;
      return a.item.id.localeCompare(b.item.id);
    })
    .slice(0, limit);

  return scored.map((entry, index) => ({
    rank: index + 1,
    id: entry.item.id,
    window: options.window,
    score: entry.score,
    likes: entry.likes,
    shares: entry.shares,
    saves: entry.saves,
    ...(entry.item.creatorId !== undefined ? { creatorId: entry.item.creatorId } : {}),
    ...(entry.item.title !== undefined ? { title: entry.item.title } : {}),
    ...(entry.item.createdAtIso !== undefined ? { createdAtIso: entry.item.createdAtIso } : {}),
  }));
}

/**
 * Filters creators to newer accounts (`accountAgeDays <= maxAccountAgeDays`) and ranks
 * them by weighted engagement per post for fairness (PRJ-4930).
 */
export function computeRisingCreators(
  creators: readonly RisingCreatorCandidate[],
  options: RisingCreatorsOptions = {},
): RankedRisingCreatorEntry[] {
  const maxAccountAgeDays = options.maxAccountAgeDays ?? 90;
  const limit = normalizeLimit(options.limit, 10);
  if (limit === 0) return [];

  const eligible = creators
    .filter(
      (creator) =>
        Number.isFinite(creator.accountAgeDays) &&
        creator.accountAgeDays >= 0 &&
        creator.accountAgeDays <= maxAccountAgeDays &&
        Number.isFinite(creator.postCount) &&
        creator.postCount > 0,
    )
    .map((creator) => {
      const totalEngagement = computeWeightedScore(creator);
      const engagementPerPost = totalEngagement / creator.postCount;
      return { creator, totalEngagement, engagementPerPost };
    })
    .sort((a, b) => {
      if (b.engagementPerPost !== a.engagementPerPost) return b.engagementPerPost - a.engagementPerPost;
      if (b.totalEngagement !== a.totalEngagement) return b.totalEngagement - a.totalEngagement;
      if (b.creator.postCount !== a.creator.postCount) return b.creator.postCount - a.creator.postCount;
      return a.creator.id.localeCompare(b.creator.id);
    })
    .slice(0, limit);

  return eligible.map((entry, index) => ({
    rank: index + 1,
    id: entry.creator.id,
    ...(entry.creator.handle !== undefined ? { handle: entry.creator.handle } : {}),
    accountAgeDays: entry.creator.accountAgeDays,
    postCount: entry.creator.postCount,
    totalEngagement: entry.totalEngagement,
    engagementPerPost: entry.engagementPerPost,
  }));
}

/**
 * Creates a deeply cloned and deeply frozen immutable leaderboard snapshot (PRJ-4931).
 */
export function freezeLeaderboardSnapshot<T>(
  entries: readonly T[],
  snapshotId: string,
  nowIso: string,
): LeaderboardSnapshot<T> {
  if (!snapshotId.trim()) {
    throw new Error("snapshotId must be a non-empty string");
  }
  if (!nowIso.trim()) {
    throw new Error("nowIso must be a non-empty ISO timestamp string");
  }

  return deepCloneAndFreeze({
    snapshotId,
    frozenAtIso: nowIso,
    entryCount: entries.length,
    entries: [...entries],
  });
}
