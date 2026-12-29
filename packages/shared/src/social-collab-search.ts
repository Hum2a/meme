/**
 * Social template gallery ranking, creator credits/stats/follower events,
 * tag canonicalization & synonym expansion, typo-tolerant Levenshtein search
 * with safety filtering, visibility-change invalidation propagation planning,
 * TTL-backed cloud drafts store with guest-claim transfer, and real-time
 * co-editing presence + deterministic LWW layer CRDT merge resolver.
 *
 * Edge-safe: zero Node-only dependencies.
 *
 * Covers:
 * - PRJ-4957: Real-time co-editing presence & deterministic LWW layer merge
 * - PRJ-4959: Cloud drafts store (autosave timestamps, guest-claim, TTL)
 * - PRJ-4961: Visibility-change invalidation propagation planner
 * - PRJ-4963: Typo-tolerant Levenshtein search index pipeline & safety filter
 * - PRJ-4973: Template gallery category/search/trending ranker
 * - PRJ-4974: Tag canonicalization, synonym map, & follow state helpers
 * - PRJ-4976: Creator credit, stats aggregation, & follower event payloads
 */

// ---------------------------------------------------------------------------
// Shared internal helpers (edge-safe, locale-independent)
// ---------------------------------------------------------------------------

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function nonNegativeFinite(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

function assertNonEmptyString(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return trimmed;
}

function normalizeQueryText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function tokenizeText(value: string): string[] {
  const normalized = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const matches = normalized.match(/[\p{L}\p{N}]+/gu);
  return matches ? matches : [];
}

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableSerialize(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort(compareCodeUnits);
  const parts = keys.map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`);
  return `{${parts.join(",")}}`;
}

// ---------------------------------------------------------------------------
// Tag canonicalization, synonym map, & follow state helper (PRJ-4974)
// ---------------------------------------------------------------------------

export const DEFAULT_TAG_SYNONYMS: Readonly<Record<string, string>> = Object.freeze({
  js: "javascript",
  ts: "typescript",
  reactjs: "react",
  "react-js": "react",
  nextjs: "nextjs",
  "next-js": "nextjs",
  py: "python",
  python3: "python",
  dev: "programming",
  devs: "programming",
  developer: "programming",
  developers: "programming",
  coding: "programming",
  coder: "programming",
  cats: "cat",
  kitty: "cat",
  kitten: "cat",
  kittens: "cat",
  dogs: "dog",
  doggo: "dog",
  doggos: "dog",
  pupper: "dog",
  puppy: "dog",
  puppies: "dog",
  memes: "meme",
  dankmemes: "dank",
  "dank-memes": "dank",
  funny: "humor",
  hilarious: "humor",
  comedy: "humor",
  ai: "artificial-intelligence",
  ml: "machine-learning",
  llm: "large-language-model",
  llms: "large-language-model",
  wfh: "remote-work",
  "work-from-home": "remote-work",
  irl: "in-real-life",
  tfw: "that-feeling-when",
  pov: "point-of-view",
});

export interface CanonicalizeTagOptions {
  /** Custom synonym map. Pass `null` to disable synonym mapping. */
  synonyms?: Readonly<Record<string, string>> | null;
  /** Maximum character length of a canonical tag (default 40). */
  maxLength?: number;
}

/**
 * Canonicalizes a raw tag: strips leading `#`, lowercases, strips accents,
 * replaces whitespace/underscores with hyphens, removes unsafe punctuation,
 * applies the synonym map, and enforces `maxLength`.
 */
export function canonicalizeTag(
  raw: string,
  options: CanonicalizeTagOptions = {},
): string {
  const maxLength =
    typeof options.maxLength === "number" && Number.isFinite(options.maxLength) && options.maxLength > 0
      ? Math.floor(options.maxLength)
      : 40;

  let cleaned = raw
    .trim()
    .replace(/^#+/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!cleaned) {
    return "";
  }

  const synonyms =
    options.synonyms === undefined ? DEFAULT_TAG_SYNONYMS : options.synonyms;
  if (synonyms) {
    const visited = new Set<string>();
    while (Object.prototype.hasOwnProperty.call(synonyms, cleaned) && !visited.has(cleaned)) {
      visited.add(cleaned);
      const mapped = synonyms[cleaned]?.trim().toLowerCase();
      if (!mapped || mapped === cleaned) {
        break;
      }
      cleaned = mapped;
    }
  }

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).replace(/-+$/g, "");
  }

  return cleaned;
}

export interface CanonicalizeTagsOptions extends CanonicalizeTagOptions {
  maxTags?: number;
}

/**
 * Canonicalizes, drops empties, deduplicates preserving first-seen order,
 * and optionally caps the resulting tag list.
 */
export function canonicalizeTags(
  tags: readonly string[],
  options: CanonicalizeTagsOptions = {},
): string[] {
  const limit =
    typeof options.maxTags === "number" && Number.isFinite(options.maxTags)
      ? Math.max(0, Math.floor(options.maxTags))
      : Number.POSITIVE_INFINITY;

  if (limit === 0) {
    return [];
  }

  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of tags) {
    const canonical = canonicalizeTag(raw, options);
    if (!canonical || seen.has(canonical)) {
      continue;
    }
    seen.add(canonical);
    out.push(canonical);
    if (out.length >= limit) {
      break;
    }
  }

  return out;
}

/**
 * Returns the canonical tag along with all aliases in `synonymMap` that resolve to it.
 */
export function expandTagSynonyms(
  tag: string,
  synonymMap: Readonly<Record<string, string>> = DEFAULT_TAG_SYNONYMS,
): string[] {
  const canonical = canonicalizeTag(tag, { synonyms: synonymMap });
  if (!canonical) {
    return [];
  }

  const expanded = new Set<string>([canonical]);
  for (const alias of Object.keys(synonymMap)) {
    const resolved = canonicalizeTag(alias, { synonyms: synonymMap });
    if (resolved === canonical) {
      const normalizedAlias = canonicalizeTag(alias, { synonyms: null });
      if (normalizedAlias) {
        expanded.add(normalizedAlias);
      }
    }
  }

  return Array.from(expanded).sort(compareCodeUnits);
}

// ---------------------------------------------------------------------------
// Creator credits, stats aggregation, & follower events (PRJ-4976)
// ---------------------------------------------------------------------------

export type FollowerEventType = "follow" | "unfollow";

export interface FollowerEventPayload {
  eventId: string;
  type: FollowerEventType;
  actorId: string;
  targetId: string;
  delta: 1 | -1;
  occurredAtMs: number;
  source?: string;
}

export interface BuildFollowerEventInput {
  eventId?: string;
  type: FollowerEventType;
  actorId: string;
  targetId: string;
  occurredAtMs: number;
  source?: string;
}

/**
 * Builds a validated immutable follower event payload (`follow` = +1, `unfollow` = -1).
 * Rejects self-follows and empty actor/target IDs.
 */
export function buildFollowerEventPayload(
  input: BuildFollowerEventInput,
): FollowerEventPayload {
  const actorId = assertNonEmptyString(input.actorId, "actorId");
  const targetId = assertNonEmptyString(input.targetId, "targetId");
  if (actorId === targetId) {
    throw new Error("A user cannot follow or unfollow themselves.");
  }
  if (!Number.isFinite(input.occurredAtMs)) {
    throw new RangeError("occurredAtMs must be a finite number.");
  }

  const occurredAtMs = Math.floor(input.occurredAtMs);
  const delta: 1 | -1 = input.type === "follow" ? 1 : -1;
  const eventId =
    input.eventId?.trim() || `${input.type}:${actorId}:${targetId}:${occurredAtMs}`;
  const source = input.source?.trim();

  const payload: FollowerEventPayload = {
    eventId,
    type: input.type,
    actorId,
    targetId,
    delta,
    occurredAtMs,
    ...(source ? { source } : {}),
  };

  return Object.freeze(payload);
}

export interface FollowState {
  actorId: string;
  followingIds: readonly string[];
  updatedAtMs: number;
}

export interface FollowTransitionResult {
  state: FollowState;
  changed: boolean;
  delta: -1 | 0 | 1;
  event: FollowerEventPayload | null;
}

/**
 * Creates a normalized immutable follow state for `actorId`.
 */
export function createFollowState(
  actorId: string,
  initialFollowingIds: readonly string[] = [],
  updatedAtMs = 0,
): FollowState {
  const owner = assertNonEmptyString(actorId, "actorId");
  const seen = new Set<string>();
  for (const rawId of initialFollowingIds) {
    const id = rawId.trim();
    if (id && id !== owner) {
      seen.add(id);
    }
  }
  return Object.freeze({
    actorId: owner,
    followingIds: Object.freeze(Array.from(seen).sort(compareCodeUnits)),
    updatedAtMs,
  });
}

/**
 * Returns whether `state.actorId` currently follows `targetId`.
 */
export function isFollowing(state: FollowState, targetId: string): boolean {
  const normalized = targetId.trim();
  if (!normalized) return false;
  return state.followingIds.includes(normalized);
}

/**
 * Applies an explicit `follow` or `unfollow` action immutably and emits
 * a follower event payload when the state actually changes.
 */
export function applyFollowAction(
  state: FollowState,
  targetId: string,
  action: FollowerEventType,
  nowMs: number,
  source?: string,
): FollowTransitionResult {
  const target = assertNonEmptyString(targetId, "targetId");
  if (target === state.actorId) {
    throw new Error("A user cannot follow or unfollow themselves.");
  }

  const currentlyFollowing = state.followingIds.includes(target);
  if (action === "follow" && currentlyFollowing) {
    return { state, changed: false, delta: 0, event: null };
  }
  if (action === "unfollow" && !currentlyFollowing) {
    return { state, changed: false, delta: 0, event: null };
  }

  const nextSet = new Set(state.followingIds);
  if (action === "follow") {
    nextSet.add(target);
  } else {
    nextSet.delete(target);
  }

  const nextState: FollowState = Object.freeze({
    actorId: state.actorId,
    followingIds: Object.freeze(Array.from(nextSet).sort(compareCodeUnits)),
    updatedAtMs: Math.max(state.updatedAtMs, Math.floor(nowMs)),
  });

  const event = buildFollowerEventPayload({
    type: action,
    actorId: state.actorId,
    targetId: target,
    occurredAtMs: nowMs,
    source,
  });

  return {
    state: nextState,
    changed: true,
    delta: event.delta,
    event,
  };
}

/**
 * Toggles follow state immutably for `targetId`.
 */
export function toggleFollowState(
  state: FollowState,
  targetId: string,
  nowMs: number,
  source?: string,
): FollowTransitionResult {
  const action: FollowerEventType = isFollowing(state, targetId) ? "unfollow" : "follow";
  return applyFollowAction(state, targetId, action, nowMs, source);
}

export interface CreatorCreditInput {
  creatorId: string;
  handle: string;
  displayName: string;
  verified?: boolean;
  rights?: "original" | "cc0" | "licensed" | "byo";
  coAuthorHandles?: readonly string[];
}

export interface CreatorCreditPayload {
  creatorId: string;
  handle: string;
  displayName: string;
  profileUrl: string;
  attributionText: string;
  verified: boolean;
  rights?: "original" | "cc0" | "licensed" | "byo";
  coAuthorHandles: readonly string[];
}

/**
 * Builds a normalized creator credit attribution payload for templates and memes.
 */
export function buildCreatorCreditPayload(
  input: CreatorCreditInput,
): CreatorCreditPayload {
  const creatorId = assertNonEmptyString(input.creatorId, "creatorId");
  const handle = assertNonEmptyString(input.handle, "handle")
    .replace(/^@+/, "")
    .toLowerCase();
  const displayName = assertNonEmptyString(input.displayName, "displayName");

  const coSeen = new Set<string>();
  const coAuthorHandles: string[] = [];
  for (const raw of input.coAuthorHandles ?? []) {
    const normalized = raw.trim().replace(/^@+/, "").toLowerCase();
    if (normalized && normalized !== handle && !coSeen.has(normalized)) {
      coSeen.add(normalized);
      coAuthorHandles.push(normalized);
    }
  }
  coAuthorHandles.sort(compareCodeUnits);

  const attributionText =
    coAuthorHandles.length > 0
      ? `By @${handle} with ${coAuthorHandles.map((h) => `@${h}`).join(", ")}`
      : `By @${handle}`;

  return Object.freeze({
    creatorId,
    handle,
    displayName,
    profileUrl: `/@${handle}`,
    attributionText,
    verified: Boolean(input.verified),
    ...(input.rights !== undefined ? { rights: input.rights } : {}),
    coAuthorHandles: Object.freeze(coAuthorHandles),
  });
}

export interface CreatorStatsInput {
  templatesPublished?: number;
  memesCreated?: number;
  totalViews?: number;
  totalLikes?: number;
  totalShares?: number;
  totalSaves?: number;
  totalRemixes?: number;
  followerCount?: number;
  followingCount?: number;
}

export interface CreatorStats {
  templatesPublished: number;
  memesCreated: number;
  totalViews: number;
  totalLikes: number;
  totalShares: number;
  totalSaves: number;
  totalRemixes: number;
  followerCount: number;
  followingCount: number;
  weightedEngagement: number;
  engagementRate: number;
}

/**
 * Computes sanitized creator statistics with weighted engagement and safe
 * divide-by-zero handling for `engagementRate`.
 */
export function computeCreatorStats(input: CreatorStatsInput): CreatorStats {
  const templatesPublished = Math.floor(nonNegativeFinite(input.templatesPublished));
  const memesCreated = Math.floor(nonNegativeFinite(input.memesCreated));
  const totalViews = Math.floor(nonNegativeFinite(input.totalViews));
  const totalLikes = Math.floor(nonNegativeFinite(input.totalLikes));
  const totalShares = Math.floor(nonNegativeFinite(input.totalShares));
  const totalSaves = Math.floor(nonNegativeFinite(input.totalSaves));
  const totalRemixes = Math.floor(nonNegativeFinite(input.totalRemixes));
  const followerCount = Math.floor(nonNegativeFinite(input.followerCount));
  const followingCount = Math.floor(nonNegativeFinite(input.followingCount));

  const weightedEngagement =
    totalLikes + totalShares * 2 + totalSaves * 3 + totalRemixes * 4;
  const rawInteractions = totalLikes + totalShares + totalSaves + totalRemixes;
  const engagementRate =
    totalViews > 0 ? Math.min(1, Number((rawInteractions / totalViews).toFixed(6))) : 0;

  return Object.freeze({
    templatesPublished,
    memesCreated,
    totalViews,
    totalLikes,
    totalShares,
    totalSaves,
    totalRemixes,
    followerCount,
    followingCount,
    weightedEngagement,
    engagementRate,
  });
}

// ---------------------------------------------------------------------------
// Typo-tolerant Levenshtein search index & safety filtering (PRJ-4963)
// ---------------------------------------------------------------------------

export type SearchSafetyStatus = "safe" | "sensitive" | "nsfw" | "blocked" | "removed";
export type SearchVisibility = "public" | "unlisted" | "private";

export const DEFAULT_ALLOWED_SAFETY_STATUSES: readonly SearchSafetyStatus[] = Object.freeze([
  "safe",
]);

/**
 * Computes the Levenshtein edit distance between two strings using
 * `O(min(a.length, b.length))` space. When `maxDistance` is supplied,
 * exits early and returns `maxDistance + 1` once the distance exceeds it.
 */
export function levenshteinDistance(
  a: string,
  b: string,
  maxDistance?: number,
): number {
  if (a === b) return 0;

  const limit =
    typeof maxDistance === "number" && Number.isFinite(maxDistance) && maxDistance >= 0
      ? Math.floor(maxDistance)
      : Number.POSITIVE_INFINITY;

  let shorter = a;
  let longer = b;
  if (shorter.length > longer.length) {
    shorter = b;
    longer = a;
  }

  const sLen = shorter.length;
  const lLen = longer.length;
  if (lLen - sLen > limit) {
    return limit + 1;
  }
  if (sLen === 0) {
    return lLen;
  }

  let prev = new Array<number>(sLen + 1);
  let curr = new Array<number>(sLen + 1);
  for (let j = 0; j <= sLen; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= lLen; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const chL = longer.charCodeAt(i - 1);

    for (let j = 1; j <= sLen; j += 1) {
      const cost = chL === shorter.charCodeAt(j - 1) ? 0 : 1;
      const deletion = prev[j] + 1;
      const insertion = curr[j - 1] + 1;
      const substitution = prev[j - 1] + cost;
      const cell = Math.min(deletion, insertion, substitution);
      curr[j] = cell;
      if (cell < rowMin) {
        rowMin = cell;
      }
    }

    if (rowMin > limit) {
      return limit + 1;
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[sLen];
}

/**
 * Adaptive edit-distance budget based on query token length to tolerate real
 * typos without matching unrelated short words.
 */
export function maxTypoDistanceForToken(token: string): number {
  const len = token.length;
  if (len <= 2) return 0;
  if (len <= 5) return 1;
  return 2;
}

export interface SearchIndexDocument {
  id: string;
  title: string;
  description?: string;
  category?: string;
  tags?: readonly string[];
  authorId?: string;
  authorHandle?: string;
  popularity?: number;
  createdAtMs?: number;
  safetyStatus?: SearchSafetyStatus;
  visibility?: SearchVisibility;
}

interface IndexedDocEntry<T extends SearchIndexDocument> {
  doc: T;
  canonicalTags: string[];
  titleTokens: string[];
  bodyTokens: string[];
  tagTokens: string[];
  categoryLower: string;
  authorLower: string;
  safetyStatus: SearchSafetyStatus;
  visibility: SearchVisibility;
  popularity: number;
  fieldTokenSet: Set<string>;
}

export interface SearchIndexOptions {
  synonyms?: Readonly<Record<string, string>> | null;
}

export interface TypoTolerantSearchIndex<
  T extends SearchIndexDocument = SearchIndexDocument,
> {
  readonly entries: readonly IndexedDocEntry<T>[];
  readonly vocabulary: readonly string[];
  readonly tokenToDocIndices: ReadonlyMap<string, readonly number[]>;
  readonly synonyms: Readonly<Record<string, string>> | null;
}

export interface SearchPipelineQuery {
  query: string;
  category?: string;
  tags?: readonly string[];
  authorHandle?: string;
  allowedSafetyStatuses?: readonly SearchSafetyStatus[];
  includeSensitive?: boolean;
  includeUnlisted?: boolean;
  includePrivate?: boolean;
  maxEditDistance?: number;
  limit?: number;
  offset?: number;
}

export interface SearchPipelineHit<
  T extends SearchIndexDocument = SearchIndexDocument,
> {
  doc: T;
  score: number;
  exactMatches: string[];
  fuzzyMatches: Array<{ queryToken: string; matchedToken: string; distance: number }>;
  safetyStatus: SearchSafetyStatus;
}

export interface SearchPipelineResult<
  T extends SearchIndexDocument = SearchIndexDocument,
> {
  hits: SearchPipelineHit<T>[];
  total: number;
  filteredBySafetyCount: number;
  filteredByVisibilityCount: number;
  queryTokens: string[];
  correctedTokens: Record<string, string>;
  suggestions: string[];
}

/**
 * Builds an immutable in-memory, edge-safe typo-tolerant search index with
 * canonicalized tags, synonym expansion, and precomputed token lookup tables.
 */
export function createTypoTolerantSearchIndex<T extends SearchIndexDocument>(
  documents: readonly T[],
  options: SearchIndexOptions = {},
): TypoTolerantSearchIndex<T> {
  const synonyms =
    options.synonyms === undefined ? DEFAULT_TAG_SYNONYMS : options.synonyms;

  const entries: IndexedDocEntry<T>[] = [];
  const tokenMap = new Map<string, number[]>();

  const registerToken = (token: string, docIdx: number) => {
    const bucket = tokenMap.get(token);
    if (bucket) {
      if (bucket[bucket.length - 1] !== docIdx) {
        bucket.push(docIdx);
      }
    } else {
      tokenMap.set(token, [docIdx]);
    }
  };

  for (let i = 0; i < documents.length; i += 1) {
    const doc = documents[i];
    const canonicalTags = canonicalizeTags(doc.tags ?? [], { synonyms });
    const titleTokens = tokenizeText(doc.title);
    const bodyTokens = tokenizeText(doc.description ?? "");
    const tagTokens = new Set<string>();

    for (const rawTag of doc.tags ?? []) {
      for (const tok of tokenizeText(rawTag)) {
        tagTokens.add(tok);
      }
      const canon = canonicalizeTag(rawTag, { synonyms });
      if (canon) {
        tagTokens.add(canon);
        for (const tok of tokenizeText(canon)) {
          tagTokens.add(tok);
        }
      }
    }

    const categoryLower = (doc.category ?? "").trim().toLowerCase();
    const authorLower = (doc.authorHandle ?? "").trim().replace(/^@+/, "").toLowerCase();
    const fieldTokenSet = new Set<string>([
      ...titleTokens,
      ...bodyTokens,
      ...tagTokens,
      ...tokenizeText(categoryLower),
      ...(authorLower ? tokenizeText(authorLower) : []),
    ]);

    for (const tok of fieldTokenSet) {
      registerToken(tok, i);
    }

    entries.push({
      doc,
      canonicalTags,
      titleTokens,
      bodyTokens,
      tagTokens: Array.from(tagTokens),
      categoryLower,
      authorLower,
      safetyStatus: doc.safetyStatus ?? "safe",
      visibility: doc.visibility ?? "public",
      popularity: nonNegativeFinite(doc.popularity),
      fieldTokenSet,
    });
  }

  const vocabulary = Object.freeze(Array.from(tokenMap.keys()).sort(compareCodeUnits));
  return {
    entries: Object.freeze(entries),
    vocabulary,
    tokenToDocIndices: tokenMap,
    synonyms,
  };
}

function buildSafetySet(query: SearchPipelineQuery): Set<SearchSafetyStatus> {
  if (query.allowedSafetyStatuses && query.allowedSafetyStatuses.length > 0) {
    return new Set<SearchSafetyStatus>(query.allowedSafetyStatuses);
  }
  const set = new Set<SearchSafetyStatus>(DEFAULT_ALLOWED_SAFETY_STATUSES);
  if (query.includeSensitive) {
    set.add("sensitive");
  }
  return set;
}

/**
 * Executes a typo-tolerant search pipeline with safety and visibility filtering,
 * synonym awareness, deterministic scoring, and spell-correction suggestions.
 */
export function searchWithTypoTolerance<T extends SearchIndexDocument>(
  index: TypoTolerantSearchIndex<T>,
  query: SearchPipelineQuery,
): SearchPipelineResult<T> {
  const allowedSafety = buildSafetySet(query);
  const categoryFilter = query.category?.trim().toLowerCase();
  const normalizedCategoryFilter =
    categoryFilter && categoryFilter !== "all" ? categoryFilter : undefined;
  const authorFilter = query.authorHandle?.trim().replace(/^@+/, "").toLowerCase() || undefined;
  const requiredTags = canonicalizeTags(query.tags ?? [], { synonyms: index.synonyms });

  const normalizedQuery = normalizeQueryText(query.query);
  const rawQueryTokens = tokenizeText(normalizedQuery);
  const queryTokens = Array.from(new Set(rawQueryTokens));

  const correctedTokens: Record<string, string> = {};
  const suggestionSet = new Set<string>();

  // Pre-resolve candidate vocabulary tokens for each query token.
  interface TokenMatchSpec {
    queryToken: string;
    canonicalToken: string;
    matchedTokens: Array<{ token: string; distance: number; kind: "exact" | "prefix" | "synonym" | "fuzzy" }>;
  }

  const tokenSpecs: TokenMatchSpec[] = queryTokens.map((qTok) => {
    const canon = canonicalizeTag(qTok, { synonyms: index.synonyms }) || qTok;
    const matched = new Map<string, { token: string; distance: number; kind: "exact" | "prefix" | "synonym" | "fuzzy" }>();

    const record = (
      token: string,
      distance: number,
      kind: "exact" | "prefix" | "synonym" | "fuzzy",
    ) => {
      const existing = matched.get(token);
      if (!existing || distance < existing.distance) {
        matched.set(token, { token, distance, kind });
      }
    };

    if (index.tokenToDocIndices.has(qTok)) {
      record(qTok, 0, "exact");
    }
    if (canon !== qTok && index.tokenToDocIndices.has(canon)) {
      record(canon, 0, "synonym");
    }

    const maxDist =
      typeof query.maxEditDistance === "number" && Number.isFinite(query.maxEditDistance)
        ? Math.max(0, Math.floor(query.maxEditDistance))
        : maxTypoDistanceForToken(qTok);

    let bestCorrection: { token: string; distance: number; docFreq: number } | null = null;

    for (const vocabToken of index.vocabulary) {
      if (vocabToken === qTok) {
        continue;
      }
      if (qTok.length >= 2 && vocabToken.startsWith(qTok)) {
        record(vocabToken, 0, "prefix");
        suggestionSet.add(vocabToken);
        continue;
      }
      if (maxDist > 0) {
        const dist = levenshteinDistance(qTok, vocabToken, maxDist);
        if (dist <= maxDist) {
          record(vocabToken, dist, "fuzzy");
          const docFreq = index.tokenToDocIndices.get(vocabToken)?.length ?? 0;
          if (
            !bestCorrection ||
            dist < bestCorrection.distance ||
            (dist === bestCorrection.distance && docFreq > bestCorrection.docFreq) ||
            (dist === bestCorrection.distance &&
              docFreq === bestCorrection.docFreq &&
              compareCodeUnits(vocabToken, bestCorrection.token) < 0)
          ) {
            bestCorrection = { token: vocabToken, distance: dist, docFreq };
          }
        }
      }
    }

    if (!index.tokenToDocIndices.has(qTok) && bestCorrection) {
      correctedTokens[qTok] = bestCorrection.token;
      suggestionSet.add(bestCorrection.token);
    }

    return {
      queryToken: qTok,
      canonicalToken: canon,
      matchedTokens: Array.from(matched.values()),
    };
  });

  let filteredBySafetyCount = 0;
  let filteredByVisibilityCount = 0;
  const hits: SearchPipelineHit<T>[] = [];

  for (const entry of index.entries) {
    // Structural filters first.
    if (normalizedCategoryFilter && entry.categoryLower !== normalizedCategoryFilter) {
      continue;
    }
    if (authorFilter && entry.authorLower !== authorFilter) {
      continue;
    }
    if (
      requiredTags.length > 0 &&
      !requiredTags.every((tag) => entry.canonicalTags.includes(tag))
    ) {
      continue;
    }

    // Visibility filter.
    if (
      (entry.visibility === "unlisted" && !query.includeUnlisted) ||
      (entry.visibility === "private" && !query.includePrivate)
    ) {
      filteredByVisibilityCount += 1;
      continue;
    }

    // Safety filter.
    if (!allowedSafety.has(entry.safetyStatus)) {
      filteredBySafetyCount += 1;
      continue;
    }

    // Empty query returns matching filtered items ordered by popularity.
    if (tokenSpecs.length === 0) {
      hits.push({
        doc: entry.doc,
        score: entry.popularity,
        exactMatches: [],
        fuzzyMatches: [],
        safetyStatus: entry.safetyStatus,
      });
      continue;
    }

    let matchedAll = true;
    let score = 0;
    const exactMatches: string[] = [];
    const fuzzyMatches: Array<{ queryToken: string; matchedToken: string; distance: number }> = [];

    for (const spec of tokenSpecs) {
      let bestTokenScore = -1;
      let bestMatch: { token: string; distance: number; kind: "exact" | "prefix" | "synonym" | "fuzzy" } | null =
        null;

      for (const candidate of spec.matchedTokens) {
        if (!entry.fieldTokenSet.has(candidate.token)) {
          continue;
        }
        const inTitle = entry.titleTokens.includes(candidate.token);
        const inTags = entry.tagTokens.includes(candidate.token);
        const inBody = entry.bodyTokens.includes(candidate.token);

        let baseScore = 0;
        if (inTitle) baseScore += 10;
        else if (inTags) baseScore += 7;
        else if (inBody) baseScore += 3;
        else baseScore += 2;

        if (candidate.kind === "exact") baseScore += 4;
        else if (candidate.kind === "synonym") baseScore += 3;
        else if (candidate.kind === "prefix") baseScore += 2;
        else baseScore -= candidate.distance * 2;

        if (baseScore > bestTokenScore) {
          bestTokenScore = baseScore;
          bestMatch = candidate;
        }
      }

      if (!bestMatch) {
        matchedAll = false;
        break;
      }

      score += Math.max(1, bestTokenScore);
      if (bestMatch.kind === "fuzzy") {
        fuzzyMatches.push({
          queryToken: spec.queryToken,
          matchedToken: bestMatch.token,
          distance: bestMatch.distance,
        });
      } else {
        exactMatches.push(bestMatch.token);
      }
    }

    if (!matchedAll) {
      continue;
    }

    // Mild popularity tie-breaker boost (logarithmic so relevance stays dominant).
    score += Math.log10(entry.popularity + 1);

    hits.push({
      doc: entry.doc,
      score,
      exactMatches,
      fuzzyMatches,
      safetyStatus: entry.safetyStatus,
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const popDiff = nonNegativeFinite(b.doc.popularity) - nonNegativeFinite(a.doc.popularity);
    if (popDiff !== 0) return popDiff;
    const timeDiff = (b.doc.createdAtMs ?? 0) - (a.doc.createdAtMs ?? 0);
    if (timeDiff !== 0) return timeDiff;
    return compareCodeUnits(a.doc.id, b.doc.id);
  });

  const total = hits.length;
  const offset =
    typeof query.offset === "number" && Number.isFinite(query.offset)
      ? Math.max(0, Math.floor(query.offset))
      : 0;
  const limit =
    typeof query.limit === "number" && Number.isFinite(query.limit)
      ? Math.max(0, Math.floor(query.limit))
      : total;
  const sliced = hits.slice(offset, offset + limit);

  return {
    hits: sliced,
    total,
    filteredBySafetyCount,
    filteredByVisibilityCount,
    queryTokens,
    correctedTokens,
    suggestions: Array.from(suggestionSet).sort(compareCodeUnits).slice(0, 6),
  };
}

// ---------------------------------------------------------------------------
// Template gallery category/search/trending ranker (PRJ-4973)
// ---------------------------------------------------------------------------

export type TemplateGallerySort = "trending" | "newest" | "popular" | "remixes";

export interface TemplateGalleryItem {
  id: string;
  slug: string;
  title: string;
  description?: string;
  category: string;
  tags: readonly string[];
  authorId: string;
  authorHandle: string;
  likes: number;
  shares: number;
  saves: number;
  remixes: number;
  createdAtMs: number;
  safetyStatus?: SearchSafetyStatus;
  visibility?: SearchVisibility;
  disabled?: boolean;
}

export interface TemplateTrendingOptions {
  halfLifeHours?: number;
}

/**
 * Computes a time-decayed trending score for a gallery template:
 * `(remixes*4 + saves*3 + shares*2 + likes*1) * 0.5^(ageHours / halfLifeHours)`.
 */
export function computeTemplateTrendingScore(
  item: Pick<TemplateGalleryItem, "likes" | "shares" | "saves" | "remixes" | "createdAtMs">,
  nowMs: number = Date.now(),
  options: TemplateTrendingOptions = {},
): number {
  const halfLife =
    typeof options.halfLifeHours === "number" &&
    Number.isFinite(options.halfLifeHours) &&
    options.halfLifeHours > 0
      ? options.halfLifeHours
      : 24;

  const weighted =
    nonNegativeFinite(item.remixes) * 4 +
    nonNegativeFinite(item.saves) * 3 +
    nonNegativeFinite(item.shares) * 2 +
    nonNegativeFinite(item.likes);

  const ageHours = Math.max(0, (nowMs - item.createdAtMs) / MS_PER_HOUR);
  return weighted * Math.pow(0.5, ageHours / halfLife);
}

export interface TemplateGalleryQuery {
  query?: string;
  category?: string;
  tags?: readonly string[];
  authorHandle?: string;
  sort?: TemplateGallerySort;
  nowMs?: number;
  halfLifeHours?: number;
  includeSensitive?: boolean;
  includeUnlisted?: boolean;
  includeDisabled?: boolean;
  limit?: number;
  offset?: number;
  synonyms?: Readonly<Record<string, string>> | null;
}

export interface RankedTemplateGalleryItem {
  template: TemplateGalleryItem;
  trendingScore: number;
  relevanceScore: number;
  canonicalTags: string[];
}

export interface TemplateGalleryFacets {
  categories: Record<string, number>;
  tags: Record<string, number>;
}

export interface TemplateGalleryResult {
  items: RankedTemplateGalleryItem[];
  total: number;
  facets: TemplateGalleryFacets;
  correctedTokens: Record<string, string>;
}

/**
 * Filters, searches (typo-tolerant + safety-aware), computes category/tag facets,
 * and ranks templates for gallery surfaces (`trending`, `newest`, `popular`, `remixes`).
 */
export function rankTemplateGallery(
  templates: readonly TemplateGalleryItem[],
  query: TemplateGalleryQuery = {},
): TemplateGalleryResult {
  const nowMs = query.nowMs ?? Date.now();
  const sort: TemplateGallerySort = query.sort ?? "trending";
  const synonyms =
    query.synonyms === undefined ? DEFAULT_TAG_SYNONYMS : query.synonyms;

  const eligibleTemplates = templates.filter(
    (tpl) => query.includeDisabled || !tpl.disabled,
  );

  const searchDocs = eligibleTemplates.map((tpl) => ({
    id: tpl.id,
    title: tpl.title,
    description: tpl.description,
    category: tpl.category,
    tags: tpl.tags,
    authorId: tpl.authorId,
    authorHandle: tpl.authorHandle,
    popularity: nonNegativeFinite(tpl.likes) + nonNegativeFinite(tpl.remixes) * 4,
    createdAtMs: tpl.createdAtMs,
    safetyStatus: tpl.safetyStatus ?? "safe",
    visibility: tpl.visibility ?? "public",
    templateRef: tpl,
  }));

  const index = createTypoTolerantSearchIndex(searchDocs, { synonyms });
  const searchResult = searchWithTypoTolerance(index, {
    query: query.query ?? "",
    category: query.category,
    tags: query.tags,
    authorHandle: query.authorHandle,
    includeSensitive: query.includeSensitive,
    includeUnlisted: query.includeUnlisted,
    includePrivate: false,
  });

  const ranked: RankedTemplateGalleryItem[] = searchResult.hits.map((hit) => {
    const tpl = hit.doc.templateRef;
    const trendingScore = computeTemplateTrendingScore(tpl, nowMs, {
      halfLifeHours: query.halfLifeHours,
    });
    return {
      template: tpl,
      trendingScore,
      relevanceScore: hit.score,
      canonicalTags: canonicalizeTags(tpl.tags, { synonyms }),
    };
  });

  const hasTextQuery = Boolean(query.query && normalizeQueryText(query.query).length > 0);

  ranked.sort((a, b) => {
    if (hasTextQuery && Math.abs(b.relevanceScore - a.relevanceScore) > 1e-9) {
      return b.relevanceScore - a.relevanceScore;
    }

    if (sort === "newest") {
      const diff = b.template.createdAtMs - a.template.createdAtMs;
      if (diff !== 0) return diff;
    } else if (sort === "remixes") {
      const diff =
        nonNegativeFinite(b.template.remixes) - nonNegativeFinite(a.template.remixes);
      if (diff !== 0) return diff;
    } else if (sort === "popular") {
      const popA =
        nonNegativeFinite(a.template.likes) +
        nonNegativeFinite(a.template.shares) * 2 +
        nonNegativeFinite(a.template.saves) * 3 +
        nonNegativeFinite(a.template.remixes) * 4;
      const popB =
        nonNegativeFinite(b.template.likes) +
        nonNegativeFinite(b.template.shares) * 2 +
        nonNegativeFinite(b.template.saves) * 3 +
        nonNegativeFinite(b.template.remixes) * 4;
      if (popB !== popA) return popB - popA;
    } else {
      if (b.trendingScore !== a.trendingScore) {
        return b.trendingScore - a.trendingScore;
      }
    }

    const createdDiff = b.template.createdAtMs - a.template.createdAtMs;
    if (createdDiff !== 0) return createdDiff;
    return compareCodeUnits(a.template.id, b.template.id);
  });

  const categoryCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  for (const item of ranked) {
    const cat = item.template.category.trim().toLowerCase() || "uncategorized";
    categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    for (const tag of item.canonicalTags) {
      tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
    }
  }

  const total = ranked.length;
  const offset =
    typeof query.offset === "number" && Number.isFinite(query.offset)
      ? Math.max(0, Math.floor(query.offset))
      : 0;
  const limit =
    typeof query.limit === "number" && Number.isFinite(query.limit)
      ? Math.max(0, Math.floor(query.limit))
      : total;

  return {
    items: ranked.slice(offset, offset + limit),
    total,
    facets: {
      categories: categoryCounts,
      tags: tagCounts,
    },
    correctedTokens: searchResult.correctedTokens,
  };
}

// ---------------------------------------------------------------------------
// Visibility-change invalidation propagation planner (PRJ-4961)
// ---------------------------------------------------------------------------

export type ResourceVisibility = "public" | "unlisted" | "private" | "deleted";
export type PropagationResourceType = "meme" | "template" | "profile";
export type PropagationChannel = "caches" | "search" | "embeds" | "sitemap";
export type PropagationOperation =
  | "purge"
  | "index"
  | "deindex"
  | "update"
  | "add"
  | "remove"
  | "tombstone"
  | "noop";
export type PropagationPriority = "immediate" | "high" | "normal";

export interface VisibilityChangeInput {
  resourceType: PropagationResourceType;
  resourceId: string;
  slug?: string;
  authorHandle?: string;
  tags?: readonly string[];
  category?: string;
  previousVisibility: ResourceVisibility;
  nextVisibility: ResourceVisibility;
  changedAtMs: number;
  reason?: string;
}

export interface PropagationAction {
  readonly channel: PropagationChannel;
  readonly operation: PropagationOperation;
  readonly target: string;
  readonly keys: readonly string[];
  readonly priority: PropagationPriority;
  readonly reason: string;
}

export interface VisibilityPropagationPlan {
  readonly resourceType: PropagationResourceType;
  readonly resourceId: string;
  readonly previousVisibility: ResourceVisibility;
  readonly nextVisibility: ResourceVisibility;
  readonly changed: boolean;
  readonly changedAtMs: number;
  readonly reason?: string;
  readonly actions: Readonly<Record<PropagationChannel, PropagationAction>>;
  readonly operations: readonly PropagationAction[];
  readonly affectedChannels: readonly PropagationChannel[];
}

function buildCanonicalPath(input: VisibilityChangeInput): string {
  const slugOrId = input.slug?.trim() || input.resourceId.trim();
  switch (input.resourceType) {
    case "meme":
      return `/m/${slugOrId}`;
    case "template":
      return `/templates/${slugOrId}`;
    case "profile":
      return `/@${slugOrId.replace(/^@+/, "").toLowerCase()}`;
  }
}

function buildCacheKeys(input: VisibilityChangeInput, canonicalPath: string): string[] {
  const keys = new Set<string>([
    `${input.resourceType}:${input.resourceId}`,
    `page:${canonicalPath}`,
    `api:${input.resourceType}:${input.resourceId}`,
  ]);

  if (input.resourceType === "template") {
    keys.add("gallery:trending");
  } else if (input.resourceType === "meme") {
    keys.add("feed:discover");
  }

  if (input.category?.trim()) {
    keys.add(`category:${input.category.trim().toLowerCase()}`);
  }
  if (input.authorHandle?.trim()) {
    keys.add(`author:${input.authorHandle.trim().replace(/^@+/, "").toLowerCase()}`);
  }
  for (const tag of canonicalizeTags(input.tags ?? [])) {
    keys.add(`tag:${tag}`);
  }

  return Array.from(keys).sort(compareCodeUnits);
}

/**
 * Computes a deterministic propagation plan across `caches`, `search`, `embeds`,
 * and `sitemap` whenever a resource changes visibility.
 */
export function planVisibilityPropagation(
  input: VisibilityChangeInput,
): VisibilityPropagationPlan {
  const resourceId = assertNonEmptyString(input.resourceId, "resourceId");
  const { previousVisibility: prev, nextVisibility: next } = input;
  const canonicalPath = buildCanonicalPath({ ...input, resourceId });
  const cacheKeys = buildCacheKeys({ ...input, resourceId }, canonicalPath);
  const searchKey = `${input.resourceType}:${resourceId}`;
  const embedKeys = [`oembed:${canonicalPath}`, `og:${canonicalPath}`];
  const sitemapKeys = [`sitemap:${input.resourceType}`, canonicalPath];
  const reasonNote = input.reason?.trim() || `${prev} -> ${next}`;

  const makeAction = (
    channel: PropagationChannel,
    operation: PropagationOperation,
    keys: readonly string[],
    priority: PropagationPriority,
    reason: string,
  ): PropagationAction =>
    Object.freeze({
      channel,
      operation,
      target: canonicalPath,
      keys: Object.freeze(operation === "noop" ? [] : [...keys]),
      priority,
      reason,
    });

  if (prev === next) {
    const actions: Record<PropagationChannel, PropagationAction> = {
      caches: makeAction("caches", "noop", [], "normal", "Visibility unchanged."),
      search: makeAction("search", "noop", [], "normal", "Visibility unchanged."),
      embeds: makeAction("embeds", "noop", [], "normal", "Visibility unchanged."),
      sitemap: makeAction("sitemap", "noop", [], "normal", "Visibility unchanged."),
    };
    return Object.freeze({
      resourceType: input.resourceType,
      resourceId,
      previousVisibility: prev,
      nextVisibility: next,
      changed: false,
      changedAtMs: Math.floor(input.changedAtMs),
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      actions: Object.freeze(actions),
      operations: Object.freeze([
        actions.caches,
        actions.search,
        actions.embeds,
        actions.sitemap,
      ]),
      affectedChannels: Object.freeze([]),
    });
  }

  let cachesOp: PropagationOperation = "purge";
  let cachesPriority: PropagationPriority = "high";
  let searchOp: PropagationOperation = "noop";
  let searchPriority: PropagationPriority = "normal";
  let embedsOp: PropagationOperation = "noop";
  let embedsPriority: PropagationPriority = "normal";
  let sitemapOp: PropagationOperation = "noop";
  let sitemapPriority: PropagationPriority = "normal";

  if (next === "public") {
    cachesOp = "purge";
    cachesPriority = "high";
    searchOp = "index";
    searchPriority = "normal";
    embedsOp = "update";
    embedsPriority = "normal";
    sitemapOp = "add";
    sitemapPriority = "normal";
  } else if (next === "unlisted") {
    cachesOp = "purge";
    cachesPriority = prev === "public" ? "immediate" : "high";
    searchOp = prev === "public" ? "deindex" : "noop";
    searchPriority = prev === "public" ? "immediate" : "normal";
    embedsOp = "update";
    embedsPriority = "high";
    sitemapOp = prev === "public" ? "remove" : "noop";
    sitemapPriority = prev === "public" ? "high" : "normal";
  } else if (next === "private") {
    cachesOp = "purge";
    cachesPriority = "immediate";
    searchOp = prev === "public" ? "deindex" : "noop";
    searchPriority = prev === "public" ? "immediate" : "normal";
    embedsOp = prev === "deleted" ? "noop" : "tombstone";
    embedsPriority = "immediate";
    sitemapOp = prev === "public" ? "remove" : "noop";
    sitemapPriority = prev === "public" ? "immediate" : "normal";
  } else {
    // next === "deleted"
    cachesOp = "purge";
    cachesPriority = "immediate";
    searchOp = prev === "public" ? "deindex" : "noop";
    searchPriority = prev === "public" ? "immediate" : "normal";
    embedsOp = "tombstone";
    embedsPriority = "immediate";
    sitemapOp = prev === "public" ? "remove" : "noop";
    sitemapPriority = prev === "public" ? "immediate" : "normal";
  }

  const actions: Record<PropagationChannel, PropagationAction> = {
    caches: makeAction("caches", cachesOp, cacheKeys, cachesPriority, `Cache ${cachesOp}: ${reasonNote}`),
    search: makeAction("search", searchOp, [searchKey], searchPriority, `Search ${searchOp}: ${reasonNote}`),
    embeds: makeAction("embeds", embedsOp, embedKeys, embedsPriority, `Embeds ${embedsOp}: ${reasonNote}`),
    sitemap: makeAction("sitemap", sitemapOp, sitemapKeys, sitemapPriority, `Sitemap ${sitemapOp}: ${reasonNote}`),
  };

  const operations: PropagationAction[] = [
    actions.caches,
    actions.search,
    actions.embeds,
    actions.sitemap,
  ];
  const affectedChannels = operations
    .filter((op) => op.operation !== "noop")
    .map((op) => op.channel);

  return Object.freeze({
    resourceType: input.resourceType,
    resourceId,
    previousVisibility: prev,
    nextVisibility: next,
    changed: true,
    changedAtMs: Math.floor(input.changedAtMs),
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    actions: Object.freeze(actions),
    operations: Object.freeze(operations),
    affectedChannels: Object.freeze(affectedChannels),
  });
}

// ---------------------------------------------------------------------------
// Cloud drafts store: autosave, guest-claim transfer, TTL expiry (PRJ-4959)
// ---------------------------------------------------------------------------

export type DraftOwnerType = "guest" | "user";

export const DEFAULT_GUEST_DRAFT_TTL_MS = 7 * MS_PER_DAY;
export const DEFAULT_USER_DRAFT_TTL_MS = 90 * MS_PER_DAY;
export const DEFAULT_MAX_DRAFTS_PER_OWNER = 50;

export interface CloudDraftRecord<T = Record<string, unknown>> {
  id: string;
  ownerId: string;
  ownerType: DraftOwnerType;
  templateId?: string;
  title: string;
  payload: T;
  version: number;
  createdAtMs: number;
  updatedAtMs: number;
  autosavedAtMs: number;
  expiresAtMs: number;
  claimedFromGuestId?: string;
  claimedAtMs?: number;
}

export interface CloudDraftSaveInput<T = Record<string, unknown>> {
  id: string;
  ownerId: string;
  ownerType: DraftOwnerType;
  templateId?: string;
  title: string;
  payload: T;
  isAutosave?: boolean;
  ttlMs?: number;
}

export interface ClaimGuestDraftsResult<T = Record<string, unknown>> {
  transferred: CloudDraftRecord<T>[];
  claimedIds: string[];
  expiredSkipped: number;
  capSkipped: number;
}

export interface PurgeExpiredDraftsResult {
  purgedCount: number;
  purgedIds: string[];
}

export interface CloudDraftStoreStats {
  totalActive: number;
  guestCount: number;
  userCount: number;
  expiredPending: number;
}

export interface CloudDraftStoreOptions {
  guestTtlMs?: number;
  userTtlMs?: number;
  maxDraftsPerOwner?: number;
  now?: () => number;
}

export interface CloudDraftStore<T = Record<string, unknown>> {
  saveDraft(input: CloudDraftSaveInput<T>, nowMs?: number): CloudDraftRecord<T>;
  getDraft(id: string, ownerId: string, nowMs?: number): CloudDraftRecord<T> | null;
  listDrafts(ownerId: string, nowMs?: number): CloudDraftRecord<T>[];
  deleteDraft(id: string, ownerId: string): boolean;
  claimGuestDrafts(
    guestOwnerId: string,
    userOwnerId: string,
    nowMs?: number,
  ): ClaimGuestDraftsResult<T>;
  purgeExpired(nowMs?: number): PurgeExpiredDraftsResult;
  getStats(nowMs?: number): CloudDraftStoreStats;
}

/**
 * Creates an edge-safe in-memory cloud drafts store supporting autosave
 * timestamps, owner isolation, guest-to-user claim transfer, and TTL expiry.
 */
export function createCloudDraftStore<T = Record<string, unknown>>(
  options: CloudDraftStoreOptions = {},
): CloudDraftStore<T> {
  const guestTtlMs =
    typeof options.guestTtlMs === "number" && Number.isFinite(options.guestTtlMs) && options.guestTtlMs > 0
      ? Math.floor(options.guestTtlMs)
      : DEFAULT_GUEST_DRAFT_TTL_MS;
  const userTtlMs =
    typeof options.userTtlMs === "number" && Number.isFinite(options.userTtlMs) && options.userTtlMs > 0
      ? Math.floor(options.userTtlMs)
      : DEFAULT_USER_DRAFT_TTL_MS;
  const maxDraftsPerOwner =
    typeof options.maxDraftsPerOwner === "number" &&
    Number.isFinite(options.maxDraftsPerOwner) &&
    options.maxDraftsPerOwner > 0
      ? Math.floor(options.maxDraftsPerOwner)
      : DEFAULT_MAX_DRAFTS_PER_OWNER;
  const clock = options.now ?? (() => Date.now());

  const store = new Map<string, CloudDraftRecord<T>>();

  const isExpired = (draft: CloudDraftRecord<T>, nowMs: number): boolean =>
    draft.expiresAtMs <= nowMs;

  const countActiveForOwner = (ownerId: string, nowMs: number): number => {
    let count = 0;
    for (const draft of store.values()) {
      if (draft.ownerId === ownerId && !isExpired(draft, nowMs)) {
        count += 1;
      }
    }
    return count;
  };

  const resolveTtl = (ownerType: DraftOwnerType, override?: number): number => {
    if (typeof override === "number" && Number.isFinite(override) && override > 0) {
      return Math.floor(override);
    }
    return ownerType === "guest" ? guestTtlMs : userTtlMs;
  };

  const purgeExpired = (nowMs: number = clock()): PurgeExpiredDraftsResult => {
    const purgedIds: string[] = [];
    for (const [id, draft] of store.entries()) {
      if (isExpired(draft, nowMs)) {
        store.delete(id);
        purgedIds.push(id);
      }
    }
    purgedIds.sort(compareCodeUnits);
    return { purgedCount: purgedIds.length, purgedIds };
  };

  const saveDraft = (
    input: CloudDraftSaveInput<T>,
    nowMs: number = clock(),
  ): CloudDraftRecord<T> => {
    const id = assertNonEmptyString(input.id, "Draft id");
    const ownerId = assertNonEmptyString(input.ownerId, "Draft ownerId");
    const title = assertNonEmptyString(input.title, "Draft title");
    const ts = Math.floor(nowMs);
    const ttlMs = resolveTtl(input.ownerType, input.ttlMs);

    const existing = store.get(id);
    if (existing && !isExpired(existing, ts)) {
      if (existing.ownerId !== ownerId) {
        throw new Error(`Draft "${id}" is owned by another user.`);
      }
      const updated: CloudDraftRecord<T> = {
        ...existing,
        ownerType: input.ownerType,
        ...(input.templateId?.trim() ? { templateId: input.templateId.trim() } : {}),
        title,
        payload: cloneValue(input.payload),
        version: existing.version + 1,
        updatedAtMs: ts,
        autosavedAtMs: input.isAutosave === false ? existing.autosavedAtMs : ts,
        expiresAtMs: ts + ttlMs,
      };
      store.set(id, updated);
      return cloneValue(updated);
    }

    // Expired draft with the same ID can be overwritten cleanly after purging.
    if (existing && isExpired(existing, ts)) {
      store.delete(id);
    }

    purgeExpired(ts);
    if (countActiveForOwner(ownerId, ts) >= maxDraftsPerOwner) {
      throw new Error(
        `Owner "${ownerId}" has reached the maximum of ${maxDraftsPerOwner} active drafts.`,
      );
    }

    const created: CloudDraftRecord<T> = {
      id,
      ownerId,
      ownerType: input.ownerType,
      ...(input.templateId?.trim() ? { templateId: input.templateId.trim() } : {}),
      title,
      payload: cloneValue(input.payload),
      version: 1,
      createdAtMs: ts,
      updatedAtMs: ts,
      autosavedAtMs: ts,
      expiresAtMs: ts + ttlMs,
    };
    store.set(id, created);
    return cloneValue(created);
  };

  const getDraft = (
    id: string,
    ownerId: string,
    nowMs: number = clock(),
  ): CloudDraftRecord<T> | null => {
    const draft = store.get(id.trim());
    if (!draft) return null;
    if (isExpired(draft, Math.floor(nowMs))) {
      store.delete(draft.id);
      return null;
    }
    if (draft.ownerId !== ownerId.trim()) {
      return null;
    }
    return cloneValue(draft);
  };

  const listDrafts = (
    ownerId: string,
    nowMs: number = clock(),
  ): CloudDraftRecord<T>[] => {
    const owner = ownerId.trim();
    const ts = Math.floor(nowMs);
    const results: CloudDraftRecord<T>[] = [];
    for (const [id, draft] of store.entries()) {
      if (isExpired(draft, ts)) {
        store.delete(id);
        continue;
      }
      if (draft.ownerId === owner) {
        results.push(cloneValue(draft));
      }
    }
    results.sort(
      (a, b) =>
        b.autosavedAtMs - a.autosavedAtMs ||
        b.updatedAtMs - a.updatedAtMs ||
        compareCodeUnits(a.id, b.id),
    );
    return results;
  };

  const deleteDraft = (id: string, ownerId: string): boolean => {
    const draft = store.get(id.trim());
    if (!draft || draft.ownerId !== ownerId.trim()) {
      return false;
    }
    return store.delete(draft.id);
  };

  const claimGuestDrafts = (
    guestOwnerId: string,
    userOwnerId: string,
    nowMs: number = clock(),
  ): ClaimGuestDraftsResult<T> => {
    const guestId = assertNonEmptyString(guestOwnerId, "guestOwnerId");
    const userId = assertNonEmptyString(userOwnerId, "userOwnerId");
    if (guestId === userId) {
      throw new Error("guestOwnerId and userOwnerId must be different.");
    }

    const ts = Math.floor(nowMs);
    let expiredSkipped = 0;
    const candidates: CloudDraftRecord<T>[] = [];

    for (const [id, draft] of store.entries()) {
      if (draft.ownerId !== guestId || draft.ownerType !== "guest") {
        continue;
      }
      if (isExpired(draft, ts)) {
        store.delete(id);
        expiredSkipped += 1;
        continue;
      }
      candidates.push(draft);
    }

    // Prioritize most recently autosaved drafts when user approaches cap.
    candidates.sort(
      (a, b) =>
        b.autosavedAtMs - a.autosavedAtMs ||
        b.updatedAtMs - a.updatedAtMs ||
        compareCodeUnits(a.id, b.id),
    );

    const existingUserCount = countActiveForOwner(userId, ts);
    let remainingSlots = Math.max(0, maxDraftsPerOwner - existingUserCount);
    const transferred: CloudDraftRecord<T>[] = [];
    const claimedIds: string[] = [];
    let capSkipped = 0;

    for (const draft of candidates) {
      if (remainingSlots <= 0) {
        capSkipped += 1;
        continue;
      }
      const claimed: CloudDraftRecord<T> = {
        ...draft,
        ownerId: userId,
        ownerType: "user",
        claimedFromGuestId: guestId,
        claimedAtMs: ts,
        updatedAtMs: ts,
        expiresAtMs: ts + userTtlMs,
      };
      store.set(draft.id, claimed);
      transferred.push(cloneValue(claimed));
      claimedIds.push(claimed.id);
      remainingSlots -= 1;
    }

    return { transferred, claimedIds, expiredSkipped, capSkipped };
  };

  const getStats = (nowMs: number = clock()): CloudDraftStoreStats => {
    const ts = Math.floor(nowMs);
    let totalActive = 0;
    let guestCount = 0;
    let userCount = 0;
    let expiredPending = 0;

    for (const draft of store.values()) {
      if (isExpired(draft, ts)) {
        expiredPending += 1;
        continue;
      }
      totalActive += 1;
      if (draft.ownerType === "guest") guestCount += 1;
      else userCount += 1;
    }

    return { totalActive, guestCount, userCount, expiredPending };
  };

  return {
    saveDraft,
    getDraft,
    listDrafts,
    deleteDraft,
    claimGuestDrafts,
    purgeExpired,
    getStats,
  };
}

// ---------------------------------------------------------------------------
// Real-time co-editing presence & deterministic LWW layer CRDT (PRJ-4957)
// ---------------------------------------------------------------------------

export type PresenceStatus = "active" | "idle" | "away";

export interface PresenceCursor {
  x: number;
  y: number;
}

export interface PresenceEntry {
  userId: string;
  displayName: string;
  color: string;
  status: PresenceStatus;
  sessionId: string;
  cursor?: PresenceCursor;
  selectedLayerId?: string | null;
  lastSeenAtMs: number;
}

export type PresenceMap = Readonly<Record<string, PresenceEntry>>;

export interface PresenceTrackerOptions {
  idleAfterMs?: number;
  staleAfterMs?: number;
}

export const DEFAULT_PRESENCE_IDLE_AFTER_MS = 10_000;
export const DEFAULT_PRESENCE_STALE_AFTER_MS = 30_000;

/**
 * Adds or updates a collaborator's presence entry immutably.
 */
export function upsertPresence(
  presenceMap: PresenceMap,
  entry: PresenceEntry,
): PresenceMap {
  const userId = assertNonEmptyString(entry.userId, "userId");
  const displayName = assertNonEmptyString(entry.displayName, "displayName");
  const sessionId = assertNonEmptyString(entry.sessionId, "sessionId");

  const normalized: PresenceEntry = Object.freeze({
    ...entry,
    userId,
    displayName,
    sessionId,
    color: entry.color.trim() || "#6366f1",
    lastSeenAtMs: Math.floor(entry.lastSeenAtMs),
    ...(entry.cursor ? { cursor: { x: entry.cursor.x, y: entry.cursor.y } } : {}),
  });

  return Object.freeze({
    ...presenceMap,
    [userId]: normalized,
  });
}

/**
 * Removes a collaborator's presence entry immutably.
 */
export function removePresence(presenceMap: PresenceMap, userId: string): PresenceMap {
  const key = userId.trim();
  if (!Object.prototype.hasOwnProperty.call(presenceMap, key)) {
    return presenceMap;
  }
  const next: Record<string, PresenceEntry> = { ...presenceMap };
  delete next[key];
  return Object.freeze(next);
}

/**
 * Prunes stale presence entries and auto-downgrades quiet users to `idle`.
 * Returns entries sorted deterministically by `lastSeenAtMs` desc, then `userId`.
 */
export function listActivePresence(
  presenceMap: PresenceMap,
  nowMs: number,
  options: PresenceTrackerOptions = {},
): PresenceEntry[] {
  const idleAfterMs =
    typeof options.idleAfterMs === "number" &&
    Number.isFinite(options.idleAfterMs) &&
    options.idleAfterMs >= 0
      ? options.idleAfterMs
      : DEFAULT_PRESENCE_IDLE_AFTER_MS;
  const staleAfterMs =
    typeof options.staleAfterMs === "number" &&
    Number.isFinite(options.staleAfterMs) &&
    options.staleAfterMs > 0
      ? options.staleAfterMs
      : DEFAULT_PRESENCE_STALE_AFTER_MS;

  const active: PresenceEntry[] = [];
  for (const entry of Object.values(presenceMap)) {
    const ageMs = nowMs - entry.lastSeenAtMs;
    if (ageMs > staleAfterMs) {
      continue;
    }
    const status: PresenceStatus =
      entry.status === "active" && ageMs > idleAfterMs ? "idle" : entry.status;
    active.push(status === entry.status ? entry : Object.freeze({ ...entry, status }));
  }

  active.sort(
    (a, b) =>
      b.lastSeenAtMs - a.lastSeenAtMs || compareCodeUnits(a.userId, b.userId),
  );
  return active;
}

export interface LwwStamp {
  timestampMs: number;
  lamport: number;
  actorId: string;
}

export interface LayerRecord {
  id: string;
  zIndex: number;
  deleted?: boolean;
  props: Record<string, unknown>;
  stamp: LwwStamp;
  fieldStamps?: Record<string, LwwStamp>;
}

export type LayerMergeConflictReason =
  | "timestamp"
  | "lamport"
  | "actor_tiebreak"
  | "value_tiebreak"
  | "tombstone";

export interface LayerMergeConflict {
  layerId: string;
  field: string;
  winner: "local" | "remote";
  winnerStamp: LwwStamp;
  loserStamp: LwwStamp;
  reason: LayerMergeConflictReason;
}

export interface LayerMergeStats {
  totalLayers: number;
  addedFromRemote: number;
  updatedFromRemote: number;
  keptLocal: number;
  tombstones: number;
  conflictCount: number;
}

export interface LayerMergeResult {
  merged: LayerRecord[];
  conflicts: LayerMergeConflict[];
  stats: LayerMergeStats;
}

/**
 * Total, deterministic comparison for LWW stamps.
 * Order: `timestampMs` -> `lamport` -> `actorId` (code-unit order).
 * Returns positive if `a` wins, negative if `b` wins, 0 if identical.
 */
export function compareLwwStamps(a: LwwStamp, b: LwwStamp): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  if (a.lamport !== b.lamport) {
    return a.lamport - b.lamport;
  }
  return compareCodeUnits(a.actorId, b.actorId);
}

function classifyStampWinner(a: LwwStamp, b: LwwStamp): LayerMergeConflictReason {
  if (a.timestampMs !== b.timestampMs) return "timestamp";
  if (a.lamport !== b.lamport) return "lamport";
  if (a.actorId !== b.actorId) return "actor_tiebreak";
  return "value_tiebreak";
}

function normalizeLayerInput(layer: LayerRecord): LayerRecord {
  return {
    id: assertNonEmptyString(layer.id, "Layer id"),
    zIndex: Number.isFinite(layer.zIndex) ? layer.zIndex : 0,
    deleted: Boolean(layer.deleted),
    props: cloneValue(layer.props),
    stamp: { ...layer.stamp },
    fieldStamps: layer.fieldStamps
      ? Object.fromEntries(
          Object.entries(layer.fieldStamps).map(([k, v]) => [k, { ...v }]),
        )
      : undefined,
  };
}

/**
 * Deterministically merges two snapshots of collaborative layers using
 * per-field Last-Writer-Wins (LWW) CRDT semantics with tombstones.
 *
 * Properties guaranteed across all inputs:
 * - Commutative: `merge(A, B).merged` equals `merge(B, A).merged`.
 * - Associative: `merge(merge(A, B), C).merged` equals `merge(A, merge(B, C)).merged`.
 * - Idempotent: `merge(A, A).merged` equals `A`.
 */
export function mergeLayerStatesLww(
  localLayers: readonly LayerRecord[],
  remoteLayers: readonly LayerRecord[],
): LayerMergeResult {
  const localMap = new Map<string, LayerRecord>();
  const remoteMap = new Map<string, LayerRecord>();

  for (const layer of localLayers) {
    const normalized = normalizeLayerInput(layer);
    localMap.set(normalized.id, normalized);
  }
  for (const layer of remoteLayers) {
    const normalized = normalizeLayerInput(layer);
    remoteMap.set(normalized.id, normalized);
  }

  const allIds = Array.from(new Set([...localMap.keys(), ...remoteMap.keys()])).sort(
    compareCodeUnits,
  );

  const merged: LayerRecord[] = [];
  const conflicts: LayerMergeConflict[] = [];
  let addedFromRemote = 0;
  let updatedFromRemote = 0;
  let keptLocal = 0;
  let tombstones = 0;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);

    if (local && !remote) {
      merged.push(local);
      keptLocal += 1;
      if (local.deleted) tombstones += 1;
      continue;
    }

    if (!local && remote) {
      merged.push(remote);
      addedFromRemote += 1;
      if (remote.deleted) tombstones += 1;
      continue;
    }

    // Both exist — merge deterministically per field.
    const a = local!;
    const b = remote!;
    let anyRemoteWin = false;

    const mergedStamp =
      compareLwwStamps(a.stamp, b.stamp) >= 0 ? { ...a.stamp } : { ...b.stamp };
    const mergedFieldStamps: Record<string, LwwStamp> = {};

    // 1. zIndex register
    const zStampA = a.fieldStamps?.zIndex ?? a.stamp;
    const zStampB = b.fieldStamps?.zIndex ?? b.stamp;
    const zCmp = compareLwwStamps(zStampA, zStampB);
    let mergedZIndex = a.zIndex;
    let mergedZStamp = { ...zStampA };
    if (zCmp < 0 || (zCmp === 0 && b.zIndex > a.zIndex)) {
      mergedZIndex = b.zIndex;
      mergedZStamp = { ...zStampB };
      if (a.zIndex !== b.zIndex) {
        anyRemoteWin = true;
        conflicts.push({
          layerId: id,
          field: "zIndex",
          winner: "remote",
          winnerStamp: { ...zStampB },
          loserStamp: { ...zStampA },
          reason: classifyStampWinner(zStampB, zStampA),
        });
      }
    } else if (a.zIndex !== b.zIndex) {
      conflicts.push({
        layerId: id,
        field: "zIndex",
        winner: "local",
        winnerStamp: { ...zStampA },
        loserStamp: { ...zStampB },
        reason: classifyStampWinner(zStampA, zStampB),
      });
    }
    mergedFieldStamps.zIndex = mergedZStamp;

    // 2. deleted tombstone register (remove-wins on exact tie)
    const delStampA = a.fieldStamps?.deleted ?? a.stamp;
    const delStampB = b.fieldStamps?.deleted ?? b.stamp;
    const delA = Boolean(a.deleted);
    const delB = Boolean(b.deleted);
    const delCmp = compareLwwStamps(delStampA, delStampB);
    let mergedDeleted = delA;
    let mergedDelStamp = { ...delStampA };

    if (delCmp < 0 || (delCmp === 0 && delB && !delA)) {
      mergedDeleted = delB;
      mergedDelStamp = { ...delStampB };
      if (delA !== delB) {
        anyRemoteWin = true;
        conflicts.push({
          layerId: id,
          field: "deleted",
          winner: "remote",
          winnerStamp: { ...delStampB },
          loserStamp: { ...delStampA },
          reason: "tombstone",
        });
      }
    } else if (delA !== delB) {
      conflicts.push({
        layerId: id,
        field: "deleted",
        winner: "local",
        winnerStamp: { ...delStampA },
        loserStamp: { ...delStampB },
        reason: "tombstone",
      });
    }
    mergedFieldStamps.deleted = mergedDelStamp;

    // 3. props registers (per key)
    const propKeys = Array.from(
      new Set([...Object.keys(a.props), ...Object.keys(b.props)]),
    ).sort(compareCodeUnits);
    const mergedProps: Record<string, unknown> = {};

    for (const key of propKeys) {
      const hasA = Object.prototype.hasOwnProperty.call(a.props, key);
      const hasB = Object.prototype.hasOwnProperty.call(b.props, key);
      const propFieldKey = `props.${key}`;

      if (hasA && !hasB) {
        const sA = a.fieldStamps?.[propFieldKey] ?? a.fieldStamps?.[key] ?? a.stamp;
        mergedProps[key] = cloneValue(a.props[key]);
        mergedFieldStamps[propFieldKey] = { ...sA };
        continue;
      }

      if (!hasA && hasB) {
        const sB = b.fieldStamps?.[propFieldKey] ?? b.fieldStamps?.[key] ?? b.stamp;
        mergedProps[key] = cloneValue(b.props[key]);
        mergedFieldStamps[propFieldKey] = { ...sB };
        anyRemoteWin = true;
        continue;
      }

      const sA = a.fieldStamps?.[propFieldKey] ?? a.fieldStamps?.[key] ?? a.stamp;
      const sB = b.fieldStamps?.[propFieldKey] ?? b.fieldStamps?.[key] ?? b.stamp;
      const cmp = compareLwwStamps(sA, sB);
      const serA = stableSerialize(a.props[key]);
      const serB = stableSerialize(b.props[key]);
      const valuesEqual = serA === serB;

      if (cmp < 0 || (cmp === 0 && compareCodeUnits(serB, serA) > 0)) {
        mergedProps[key] = cloneValue(b.props[key]);
        mergedFieldStamps[propFieldKey] = { ...sB };
        if (!valuesEqual) {
          anyRemoteWin = true;
          conflicts.push({
            layerId: id,
            field: propFieldKey,
            winner: "remote",
            winnerStamp: { ...sB },
            loserStamp: { ...sA },
            reason: classifyStampWinner(sB, sA),
          });
        }
      } else {
        mergedProps[key] = cloneValue(a.props[key]);
        mergedFieldStamps[propFieldKey] = { ...sA };
        if (!valuesEqual) {
          conflicts.push({
            layerId: id,
            field: propFieldKey,
            winner: "local",
            winnerStamp: { ...sA },
            loserStamp: { ...sB },
            reason: classifyStampWinner(sA, sB),
          });
        }
      }
    }

    if (anyRemoteWin) {
      updatedFromRemote += 1;
    } else {
      keptLocal += 1;
    }
    if (mergedDeleted) {
      tombstones += 1;
    }

    merged.push({
      id,
      zIndex: mergedZIndex,
      deleted: mergedDeleted,
      props: mergedProps,
      stamp: mergedStamp,
      fieldStamps: mergedFieldStamps,
    });
  }

  merged.sort((a, b) => a.zIndex - b.zIndex || compareCodeUnits(a.id, b.id));

  return {
    merged,
    conflicts,
    stats: {
      totalLayers: merged.length,
      addedFromRemote,
      updatedFromRemote,
      keptLocal,
      tombstones,
      conflictCount: conflicts.length,
    },
  };
}
