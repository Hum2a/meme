/**
 * Edge-safe, zero-cost, deterministic AI caption memory, anti-cringe detector,
 * template metadata enrichment, and situation -> template suggester.
 *
 * Covers slice-e tickets (PRJ-4675..PRJ-4684):
 * - Running-gag / in-joke memory store (`createRunningGagMemory`)
 * - Caption A/B pick-rate quality signal tracker (`createCaptionAbTracker`)
 * - Anti-cringe cliche & dated-slang detector (`detectCringePhrases`)
 * - Template metadata enrichment over `ALL_TEMPLATES` (`enrichTemplateMetadata`, `ENRICHED_TEMPLATE_CATALOG`)
 * - Situation -> template suggester (`suggestTemplatesForSituation`) with panel/slot fit,
 *   exponential-decay trending/freshness boost, same-mechanic similar alternatives
 *   (`findSimilarTemplates`), low-confidence fallback generated-base proposal, and
 *   "not this vibe" negative feedback store (`createNegativeFeedbackStore`).
 *
 * Zero Node-only dependencies. All outputs carry provenance `"deterministic-local"` and `$0` cost.
 */

import type { PanelLayoutId } from "./panel-layouts";
import type { Template } from "./schemas";
import { ALL_TEMPLATES } from "./templates";

// ---------------------------------------------------------------------------
// Shared Constants & Helpers
// ---------------------------------------------------------------------------

export const AI_SUGGESTER_PROVENANCE = "deterministic-local" as const;
export const AI_SUGGESTER_COST_USD = 0 as const;

const MS_PER_DAY = 86_400_000;
const DEFAULT_HALF_LIFE_DAYS = 14;
const DEFAULT_MAX_TRENDING_BOOST = 0.35;
const DEFAULT_LOW_CONFIDENCE_THRESHOLD = 0.25;
const DEFAULT_SUPPRESSION_THRESHOLD = 0.65;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "been",
  "being",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "for",
  "from",
  "get",
  "got",
  "had",
  "has",
  "have",
  "he",
  "her",
  "here",
  "him",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "like",
  "make",
  "me",
  "meme",
  "my",
  "of",
  "on",
  "or",
  "our",
  "out",
  "she",
  "so",
  "some",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "they",
  "this",
  "to",
  "too",
  "up",
  "us",
  "very",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeKey(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stemToken(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 4 && token.endsWith("es") && /(ch|sh|ss|x|z)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

function tokenize(text: string, includeStopWords = false): string[] {
  const cleaned = normalizeKey(text).replace(/'/g, "");
  if (!cleaned) return [];
  const raw = cleaned.split(" ").filter((t) => t.length >= 2);
  if (includeStopWords) return raw;
  return raw.filter((t) => !STOP_WORDS.has(t));
}

function uniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function computeDecayWeight(
  occurredAtIso: string | undefined,
  nowMs: number,
  halfLifeDays: number
): number {
  if (!occurredAtIso || halfLifeDays <= 0) return 1;
  const parsed = Date.parse(occurredAtIso);
  if (!Number.isFinite(parsed)) return 1;
  const ageDays = Math.max(0, (nowMs - parsed) / MS_PER_DAY);
  return 0.5 ** (ageDays / halfLifeDays);
}

function deterministicHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeAspectRatio(width: number, height: number): string {
  const ratio = width / height;
  if (Math.abs(ratio - 1) < 0.05) return "1:1";
  if (Math.abs(ratio - 0.8) < 0.06) return "4:5";
  if (Math.abs(ratio - 9 / 16) < 0.06) return "9:16";
  if (Math.abs(ratio - 16 / 9) < 0.1) return "16:9";
  if (Math.abs(ratio - 4 / 3) < 0.08) return "4:3";
  return `${width}:${height}`;
}

// ---------------------------------------------------------------------------
// 1. Running-Gag / In-Joke Memory Store (PRJ-4675 / PRJ-4676)
// ---------------------------------------------------------------------------

export interface RunningGagEntry {
  readonly id: string;
  readonly phrase: string;
  readonly lore: string;
  readonly scope: string;
  readonly tags: readonly string[];
  readonly callbackTemplates: readonly string[];
  readonly useCount: number;
  readonly weight: number;
  readonly createdAtIso: string;
  readonly lastUsedAtIso: string;
}

export interface AddRunningGagInput {
  readonly id?: string;
  readonly phrase: string;
  readonly lore?: string;
  readonly scope?: string;
  readonly tags?: readonly string[];
  readonly callbackTemplates?: readonly string[];
  readonly weight?: number;
  readonly nowIso?: string;
}

export interface RunningGagListOptions {
  readonly scope?: string;
  readonly tag?: string;
  readonly query?: string;
  readonly limit?: number;
  readonly nowMs?: number;
  readonly halfLifeDays?: number;
}

export interface RunningGagMatch {
  readonly entry: RunningGagEntry;
  readonly score: number;
  readonly matchedTerms: readonly string[];
  readonly callbackLine: string;
}

export interface RunningGagMemoryState {
  readonly version: 1;
  readonly entries: readonly RunningGagEntry[];
}

export interface RunningGagMemoryStore {
  add(input: AddRunningGagInput): RunningGagEntry;
  record(input: AddRunningGagInput): RunningGagEntry;
  get(id: string): RunningGagEntry | undefined;
  list(options?: RunningGagListOptions): RunningGagEntry[];
  findRelevant(
    context: string,
    options?: {
      readonly scope?: string;
      readonly tags?: readonly string[];
      readonly limit?: number;
      readonly minScore?: number;
      readonly nowMs?: number;
      readonly halfLifeDays?: number;
    }
  ): RunningGagMatch[];
  markUsed(id: string, usedAtIso?: string): RunningGagEntry | undefined;
  remove(id: string): boolean;
  clear(): void;
  size(): number;
  exportState(): RunningGagMemoryState;
  importState(state: RunningGagMemoryState, options?: { readonly merge?: boolean }): number;
}

export function createRunningGagMemory(
  initialState?: RunningGagMemoryState
): RunningGagMemoryStore {
  const entries = new Map<string, RunningGagEntry>();
  const phraseIndex = new Map<string, string>();
  let sequence = 0;

  const makeScopeKey = (scope: string, phrase: string): string =>
    `${scope.trim().toLowerCase()}::${normalizeKey(phrase)}`;

  const cloneEntry = (entry: RunningGagEntry): RunningGagEntry => ({
    ...entry,
    tags: [...entry.tags],
    callbackTemplates: [...entry.callbackTemplates],
  });

  const buildCallbackLine = (entry: RunningGagEntry): string => {
    if (entry.callbackTemplates.length > 0) {
      const idx = entry.useCount % entry.callbackTemplates.length;
      return entry.callbackTemplates[idx]!.replace(/\{phrase\}/g, entry.phrase);
    }
    if (entry.lore.trim().length > 0) {
      return `(${entry.phrase} — ${entry.lore.trim()})`;
    }
    return `Classic "${entry.phrase}" energy.`;
  };

  const addOrUpdate = (input: AddRunningGagInput): RunningGagEntry => {
    const phrase = normalizeText(input.phrase);
    if (!phrase) {
      throw new Error("Running gag phrase must not be empty.");
    }
    const scope = (input.scope ?? "global").trim() || "global";
    const nowIso = input.nowIso ?? new Date().toISOString();
    const indexKey = makeScopeKey(scope, phrase);
    const existingId =
      (input.id && entries.has(input.id) ? input.id : undefined) ??
      phraseIndex.get(indexKey);

    const incomingTags = uniqueStrings(
      (input.tags ?? []).map((t) => t.toLowerCase())
    );
    const incomingCallbacks = uniqueStrings(input.callbackTemplates ?? []);
    const weight =
      typeof input.weight === "number" && Number.isFinite(input.weight)
        ? clamp(input.weight, 0.1, 5)
        : 1;

    if (existingId) {
      const existing = entries.get(existingId)!;
      const merged: RunningGagEntry = {
        ...existing,
        phrase,
        lore:
          input.lore !== undefined ? normalizeText(input.lore) : existing.lore,
        scope,
        tags: uniqueStrings([...existing.tags, ...incomingTags]),
        callbackTemplates: uniqueStrings([
          ...existing.callbackTemplates,
          ...incomingCallbacks,
        ]),
        useCount: existing.useCount + 1,
        weight: input.weight !== undefined ? weight : existing.weight,
        lastUsedAtIso: nowIso,
      };
      entries.set(existing.id, merged);
      phraseIndex.set(indexKey, existing.id);
      return cloneEntry(merged);
    }

    sequence += 1;
    const id =
      input.id?.trim() ||
      `gag_${deterministicHash(`${indexKey}:${sequence}`)}`;

    const created: RunningGagEntry = {
      id,
      phrase,
      lore: input.lore ? normalizeText(input.lore) : "",
      scope,
      tags: incomingTags,
      callbackTemplates: incomingCallbacks,
      useCount: 1,
      weight,
      createdAtIso: nowIso,
      lastUsedAtIso: nowIso,
    };
    entries.set(id, created);
    phraseIndex.set(indexKey, id);
    return cloneEntry(created);
  };

  const scoreEntryRecency = (
    entry: RunningGagEntry,
    nowMs: number,
    halfLifeDays: number
  ): number => {
    const decay = computeDecayWeight(entry.lastUsedAtIso, nowMs, halfLifeDays);
    const frequencyFactor = 1 + Math.log2(1 + entry.useCount) * 0.35;
    return entry.weight * frequencyFactor * decay;
  };

  const store: RunningGagMemoryStore = {
    add: addOrUpdate,
    record: addOrUpdate,
    get(id) {
      const entry = entries.get(id);
      return entry ? cloneEntry(entry) : undefined;
    },
    list(options = {}) {
      const scopeFilter = options.scope?.trim().toLowerCase();
      const tagFilter = options.tag?.trim().toLowerCase();
      const queryFilter = options.query ? normalizeKey(options.query) : "";
      const nowMs = options.nowMs ?? Date.now();
      const halfLifeDays = options.halfLifeDays ?? 30;
      const limit = options.limit;

      const filtered = [...entries.values()].filter((entry) => {
        if (scopeFilter && entry.scope.toLowerCase() !== scopeFilter && entry.scope.toLowerCase() !== "global") {
          return false;
        }
        if (tagFilter && !entry.tags.some((t) => t.toLowerCase() === tagFilter)) {
          return false;
        }
        if (queryFilter) {
          const haystack = normalizeKey(
            `${entry.phrase} ${entry.lore} ${entry.tags.join(" ")}`
          );
          if (!haystack.includes(queryFilter)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const diff =
          scoreEntryRecency(b, nowMs, halfLifeDays) -
          scoreEntryRecency(a, nowMs, halfLifeDays);
        if (Math.abs(diff) > 1e-6) return diff;
        if (b.useCount !== a.useCount) return b.useCount - a.useCount;
        return a.id.localeCompare(b.id);
      });

      const sliced =
        typeof limit === "number" && limit >= 0
          ? filtered.slice(0, limit)
          : filtered;
      return sliced.map(cloneEntry);
    },
    findRelevant(context, options = {}) {
      const ctxNorm = normalizeKey(context);
      const ctxTokens = new Set(tokenize(context));
      const requestedTags = new Set(
        (options.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
      );
      const scopeFilter = options.scope?.trim().toLowerCase();
      const nowMs = options.nowMs ?? Date.now();
      const halfLifeDays = options.halfLifeDays ?? 30;
      const minScore = options.minScore ?? 0.2;
      const limit = options.limit ?? 3;

      if (!ctxNorm && requestedTags.size === 0) return [];

      const matches: RunningGagMatch[] = [];

      for (const entry of entries.values()) {
        if (
          scopeFilter &&
          entry.scope.toLowerCase() !== scopeFilter &&
          entry.scope.toLowerCase() !== "global"
        ) {
          continue;
        }

        const matchedTerms: string[] = [];
        let relevance = 0;

        const phraseNorm = normalizeKey(entry.phrase);
        if (phraseNorm && ctxNorm.includes(phraseNorm)) {
          relevance += 0.75;
          matchedTerms.push(entry.phrase);
        }

        const phraseTokens = uniqueStrings(tokenize(entry.phrase));
        const loreTokens = uniqueStrings(
          tokenize(entry.lore).filter((t) => !phraseTokens.includes(t))
        );
        const ctxStemmed = new Set([...ctxTokens].map(stemToken));

        let phraseHits = 0;
        for (const tok of phraseTokens) {
          if (ctxTokens.has(tok) || ctxStemmed.has(stemToken(tok))) {
            phraseHits += 1;
            if (!matchedTerms.includes(tok)) matchedTerms.push(tok);
          }
        }
        if (phraseTokens.length > 0 && phraseHits > 0) {
          relevance += Math.min(0.65, (phraseHits / phraseTokens.length) * 0.65);
        }

        let loreHits = 0;
        for (const tok of loreTokens) {
          if (ctxTokens.has(tok) || ctxStemmed.has(stemToken(tok))) {
            loreHits += 1;
            if (!matchedTerms.includes(tok)) matchedTerms.push(tok);
          }
        }
        if (loreTokens.length > 0 && loreHits > 0) {
          relevance += Math.min(0.3, (loreHits / loreTokens.length) * 0.3);
        }

        for (const tag of entry.tags) {
          const tagLower = tag.toLowerCase();
          const tagStem = stemToken(tagLower);
          if (
            requestedTags.has(tagLower) ||
            ctxTokens.has(tagLower) ||
            ctxStemmed.has(tagStem)
          ) {
            relevance += 0.3;
            if (!matchedTerms.includes(tag)) matchedTerms.push(tag);
          }
        }

        if (relevance <= 0) continue;

        const decay = computeDecayWeight(entry.lastUsedAtIso, nowMs, halfLifeDays);
        const familiarityBoost = 1 + Math.min(0.35, Math.log2(1 + entry.useCount) * 0.12);
        const scopeBoost =
          scopeFilter && entry.scope.toLowerCase() === scopeFilter ? 1.15 : 1;

        const score = roundTo(
          relevance * entry.weight * familiarityBoost * scopeBoost * (0.4 + 0.6 * decay),
          4
        );

        if (score < minScore) continue;

        matches.push({
          entry: cloneEntry(entry),
          score,
          matchedTerms,
          callbackLine: buildCallbackLine(entry),
        });
      }

      matches.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.entry.id.localeCompare(b.entry.id);
      });

      return matches.slice(0, Math.max(0, limit));
    },
    markUsed(id, usedAtIso) {
      const existing = entries.get(id);
      if (!existing) return undefined;
      const updated: RunningGagEntry = {
        ...existing,
        useCount: existing.useCount + 1,
        lastUsedAtIso: usedAtIso ?? new Date().toISOString(),
      };
      entries.set(id, updated);
      return cloneEntry(updated);
    },
    remove(id) {
      const existing = entries.get(id);
      if (!existing) return false;
      entries.delete(id);
      phraseIndex.delete(makeScopeKey(existing.scope, existing.phrase));
      return true;
    },
    clear() {
      entries.clear();
      phraseIndex.clear();
    },
    size() {
      return entries.size;
    },
    exportState() {
      return {
        version: 1,
        entries: [...entries.values()].map(cloneEntry),
      };
    },
    importState(state, options = {}) {
      if (!options.merge) {
        entries.clear();
        phraseIndex.clear();
      }
      let imported = 0;
      for (const raw of state.entries) {
        if (!raw || typeof raw.phrase !== "string" || !raw.phrase.trim()) continue;
        const entry: RunningGagEntry = {
          id: raw.id,
          phrase: normalizeText(raw.phrase),
          lore: raw.lore ? normalizeText(raw.lore) : "",
          scope: (raw.scope ?? "global").trim() || "global",
          tags: uniqueStrings((raw.tags ?? []).map((t) => t.toLowerCase())),
          callbackTemplates: uniqueStrings(raw.callbackTemplates ?? []),
          useCount: Math.max(1, Math.floor(raw.useCount || 1)),
          weight: clamp(Number.isFinite(raw.weight) ? raw.weight : 1, 0.1, 5),
          createdAtIso: raw.createdAtIso,
          lastUsedAtIso: raw.lastUsedAtIso,
        };
        entries.set(entry.id, entry);
        phraseIndex.set(makeScopeKey(entry.scope, entry.phrase), entry.id);
        imported += 1;
      }
      return imported;
    },
  };

  if (initialState) {
    store.importState(initialState);
  }

  return store;
}

// ---------------------------------------------------------------------------
// 2. Caption A/B Pick-Rate Quality Signal Tracker (PRJ-4677)
// ---------------------------------------------------------------------------

export type AbDimension = "tone" | "angle" | "templateId" | "mechanic" | "lengthBand";

export interface AbVariantMeta {
  readonly tone?: string;
  readonly angle?: string;
  readonly templateId?: string;
  readonly mechanic?: string;
  readonly lengthBand?: string;
  readonly label?: string;
}

export interface AbVariantRecord {
  readonly variantId: string;
  readonly impressions: number;
  readonly picks: number;
  readonly skips: number;
  readonly meta: AbVariantMeta;
  readonly lastUpdatedAtIso: string;
}

export interface AbVariantStats extends AbVariantRecord {
  readonly pickRate: number;
  readonly smoothedPickRate: number;
  readonly wilsonLowerBound: number;
  readonly qualityMultiplier: number;
  readonly sampleSufficient: boolean;
}

export interface AbDimensionSignal {
  readonly key: string;
  readonly impressions: number;
  readonly picks: number;
  readonly pickRate: number;
  readonly smoothedPickRate: number;
  readonly qualityMultiplier: number;
}

export interface CaptionAbTrackerOptions {
  /** Prior pseudo-picks for Bayesian/Laplace smoothing (default 2). */
  readonly priorAlpha?: number;
  /** Prior pseudo-misses for Bayesian/Laplace smoothing (default 2). */
  readonly priorBeta?: number;
  /** Minimum impressions before `sampleSufficient` is true (default 5). */
  readonly minSampleSize?: number;
}

export interface CaptionAbTrackerState {
  readonly version: 1;
  readonly records: readonly AbVariantRecord[];
}

export interface CaptionAbTracker {
  recordImpression(
    variantId: string,
    meta?: AbVariantMeta,
    occurredAtIso?: string
  ): AbVariantStats;
  recordPick(
    variantId: string,
    options?: {
      readonly loserIds?: readonly string[];
      readonly meta?: AbVariantMeta;
      readonly occurredAtIso?: string;
      readonly autoRecordImpressions?: boolean;
    }
  ): AbVariantStats;
  recordSkip(
    variantId: string,
    meta?: AbVariantMeta,
    occurredAtIso?: string
  ): AbVariantStats;
  recordExposure(
    winnerId: string,
    loserIds: readonly string[],
    options?: {
      readonly winnerMeta?: AbVariantMeta;
      readonly loserMeta?: Readonly<Record<string, AbVariantMeta>>;
      readonly occurredAtIso?: string;
    }
  ): { readonly winner: AbVariantStats; readonly losers: AbVariantStats[] };
  getVariantStats(variantId: string): AbVariantStats | undefined;
  getDimensionSignals(dimension: AbDimension): Record<string, AbDimensionSignal>;
  getTemplateQualitySignal(templateId: string): number;
  rankVariants(variantIds: readonly string[]): AbVariantStats[];
  clear(): void;
  exportState(): CaptionAbTrackerState;
  importState(state: CaptionAbTrackerState, options?: { readonly merge?: boolean }): number;
}

function wilsonLowerBound(picks: number, impressions: number, z = 1.96): number {
  if (impressions <= 0) return 0;
  const p = clamp(picks / impressions, 0, 1);
  const z2 = z * z;
  const denom = 1 + z2 / impressions;
  const center = p + z2 / (2 * impressions);
  const margin =
    z * Math.sqrt((p * (1 - p) + z2 / (4 * impressions)) / impressions);
  return roundTo(clamp((center - margin) / denom, 0, 1), 4);
}

export function createCaptionAbTracker(
  options: CaptionAbTrackerOptions = {}
): CaptionAbTracker {
  const priorAlpha = Math.max(0.1, options.priorAlpha ?? 2);
  const priorBeta = Math.max(0.1, options.priorBeta ?? 2);
  const minSampleSize = Math.max(1, Math.floor(options.minSampleSize ?? 5));
  const priorMean = priorAlpha / (priorAlpha + priorBeta);

  const records = new Map<string, AbVariantRecord>();

  const toStats = (record: AbVariantRecord): AbVariantStats => {
    const pickRate =
      record.impressions > 0 ? roundTo(record.picks / record.impressions, 4) : 0;
    const smoothedPickRate = roundTo(
      (record.picks + priorAlpha) /
        (record.impressions + priorAlpha + priorBeta),
      4
    );
    const qualityMultiplier = roundTo(
      clamp(1 + (smoothedPickRate - priorMean) * 1.2, 0.65, 1.45),
      4
    );
    return {
      ...record,
      meta: { ...record.meta },
      pickRate,
      smoothedPickRate,
      wilsonLowerBound: wilsonLowerBound(record.picks, record.impressions),
      qualityMultiplier,
      sampleSufficient: record.impressions >= minSampleSize,
    };
  };

  const ensureRecord = (
    variantId: string,
    meta?: AbVariantMeta,
    occurredAtIso?: string
  ): AbVariantRecord => {
    const id = variantId.trim();
    if (!id) throw new Error("Variant ID must not be empty.");
    const existing = records.get(id);
    const nowIso = occurredAtIso ?? new Date().toISOString();
    if (existing) {
      const updated: AbVariantRecord = {
        ...existing,
        meta: meta ? { ...existing.meta, ...meta } : existing.meta,
        lastUpdatedAtIso: nowIso,
      };
      records.set(id, updated);
      return updated;
    }
    const created: AbVariantRecord = {
      variantId: id,
      impressions: 0,
      picks: 0,
      skips: 0,
      meta: meta ? { ...meta } : {},
      lastUpdatedAtIso: nowIso,
    };
    records.set(id, created);
    return created;
  };

  const getDimensionSignals = (
    dimension: AbDimension
  ): Record<string, AbDimensionSignal> => {
    const buckets = new Map<string, { impressions: number; picks: number }>();

    for (const record of records.values()) {
      const key = record.meta[dimension]?.trim();
      if (!key) continue;
      const bucket = buckets.get(key) ?? { impressions: 0, picks: 0 };
      bucket.impressions += record.impressions;
      bucket.picks += record.picks;
      buckets.set(key, bucket);
    }

    const out: Record<string, AbDimensionSignal> = {};
    for (const [key, { impressions, picks }] of buckets.entries()) {
      const pickRate = impressions > 0 ? roundTo(picks / impressions, 4) : 0;
      const smoothedPickRate = roundTo(
        (picks + priorAlpha) / (impressions + priorAlpha + priorBeta),
        4
      );
      const qualityMultiplier = roundTo(
        clamp(1 + (smoothedPickRate - priorMean) * 1.2, 0.65, 1.45),
        4
      );
      out[key] = {
        key,
        impressions,
        picks,
        pickRate,
        smoothedPickRate,
        qualityMultiplier,
      };
    }

    return out;
  };

  return {
    recordImpression(variantId, meta, occurredAtIso) {
      const rec = ensureRecord(variantId, meta, occurredAtIso);
      const updated: AbVariantRecord = {
        ...rec,
        impressions: rec.impressions + 1,
      };
      records.set(updated.variantId, updated);
      return toStats(updated);
    },
    recordPick(variantId, pickOptions = {}) {
      const autoImp = pickOptions.autoRecordImpressions ?? true;
      const nowIso = pickOptions.occurredAtIso ?? new Date().toISOString();
      const rec = ensureRecord(variantId, pickOptions.meta, nowIso);
      const impressions = autoImp
        ? Math.max(rec.impressions + 1, rec.picks + 1)
        : Math.max(rec.impressions, rec.picks + 1);
      const updated: AbVariantRecord = {
        ...rec,
        impressions,
        picks: rec.picks + 1,
        lastUpdatedAtIso: nowIso,
      };
      records.set(updated.variantId, updated);

      if (pickOptions.loserIds) {
        for (const loserId of pickOptions.loserIds) {
          if (loserId.trim() === updated.variantId) continue;
          const loserRec = ensureRecord(loserId, undefined, nowIso);
          records.set(loserRec.variantId, {
            ...loserRec,
            impressions: autoImp ? loserRec.impressions + 1 : loserRec.impressions,
            skips: loserRec.skips + 1,
            lastUpdatedAtIso: nowIso,
          });
        }
      }

      return toStats(updated);
    },
    recordSkip(variantId, meta, occurredAtIso) {
      const nowIso = occurredAtIso ?? new Date().toISOString();
      const rec = ensureRecord(variantId, meta, nowIso);
      const updated: AbVariantRecord = {
        ...rec,
        impressions: rec.impressions + 1,
        skips: rec.skips + 1,
        lastUpdatedAtIso: nowIso,
      };
      records.set(updated.variantId, updated);
      return toStats(updated);
    },
    recordExposure(winnerId, loserIds, exposureOptions = {}) {
      const nowIso = exposureOptions.occurredAtIso ?? new Date().toISOString();
      const winnerRec = ensureRecord(
        winnerId,
        exposureOptions.winnerMeta,
        nowIso
      );
      const updatedWinner: AbVariantRecord = {
        ...winnerRec,
        impressions: winnerRec.impressions + 1,
        picks: winnerRec.picks + 1,
        lastUpdatedAtIso: nowIso,
      };
      records.set(updatedWinner.variantId, updatedWinner);

      const losers: AbVariantStats[] = [];
      for (const loserId of loserIds) {
        if (loserId.trim() === updatedWinner.variantId) continue;
        const meta = exposureOptions.loserMeta?.[loserId];
        const loserRec = ensureRecord(loserId, meta, nowIso);
        const updatedLoser: AbVariantRecord = {
          ...loserRec,
          impressions: loserRec.impressions + 1,
          skips: loserRec.skips + 1,
          lastUpdatedAtIso: nowIso,
        };
        records.set(updatedLoser.variantId, updatedLoser);
        losers.push(toStats(updatedLoser));
      }

      return { winner: toStats(updatedWinner), losers };
    },
    getVariantStats(variantId) {
      const rec = records.get(variantId.trim());
      return rec ? toStats(rec) : undefined;
    },
    getDimensionSignals,
    getTemplateQualitySignal(templateId) {
      const signals = getDimensionSignals("templateId");
      return signals[templateId]?.qualityMultiplier ?? 1;
    },
    rankVariants(variantIds) {
      const statsList = variantIds.map((id) => {
        const existing = records.get(id.trim());
        return existing
          ? toStats(existing)
          : toStats({
              variantId: id.trim(),
              impressions: 0,
              picks: 0,
              skips: 0,
              meta: {},
              lastUpdatedAtIso: "",
            });
      });

      statsList.sort((a, b) => {
        if (b.smoothedPickRate !== a.smoothedPickRate) {
          return b.smoothedPickRate - a.smoothedPickRate;
        }
        if (b.wilsonLowerBound !== a.wilsonLowerBound) {
          return b.wilsonLowerBound - a.wilsonLowerBound;
        }
        if (b.picks !== a.picks) return b.picks - a.picks;
        return a.variantId.localeCompare(b.variantId);
      });

      return statsList;
    },
    clear() {
      records.clear();
    },
    exportState() {
      return {
        version: 1,
        records: [...records.values()].map((r) => ({
          ...r,
          meta: { ...r.meta },
        })),
      };
    },
    importState(state, importOptions = {}) {
      if (!importOptions.merge) {
        records.clear();
      }
      let count = 0;
      for (const raw of state.records) {
        if (!raw || typeof raw.variantId !== "string" || !raw.variantId.trim()) {
          continue;
        }
        const impressions = Math.max(0, Math.floor(raw.impressions || 0));
        const picks = Math.max(0, Math.floor(raw.picks || 0));
        const skips = Math.max(0, Math.floor(raw.skips || 0));
        records.set(raw.variantId.trim(), {
          variantId: raw.variantId.trim(),
          impressions: Math.max(impressions, picks),
          picks,
          skips,
          meta: raw.meta ? { ...raw.meta } : {},
          lastUpdatedAtIso: raw.lastUpdatedAtIso,
        });
        count += 1;
      }
      return count;
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Anti-Cringe Cliche & Dated-Slang Detector (PRJ-4678)
// ---------------------------------------------------------------------------

export type CringeCategory =
  | "cliche"
  | "dated-slang"
  | "engagement-bait"
  | "corporate-buzzword";

export type CringeSeverity = "none" | "low" | "medium" | "high";

export interface CringeRule {
  readonly phrase: string;
  readonly category: CringeCategory;
  readonly severity: Exclude<CringeSeverity, "none">;
  readonly weight: number;
  readonly suggestion: string;
  readonly replacement: string;
  readonly pattern: RegExp;
}

export interface CringePhraseHit {
  readonly phrase: string;
  readonly matchedText: string;
  readonly category: CringeCategory;
  readonly severity: Exclude<CringeSeverity, "none">;
  readonly weight: number;
  readonly index: number;
  readonly suggestion: string;
  readonly replacement: string;
}

export interface DetectCringeOptions {
  readonly threshold?: number;
  readonly allowList?: readonly string[];
  readonly extraBannedPhrases?: readonly string[];
}

export interface CringeDetectionResult {
  readonly ok: boolean;
  readonly flagged: boolean;
  readonly cringeScore: number;
  readonly severity: CringeSeverity;
  readonly hits: readonly CringePhraseHit[];
  readonly suggestedRewrite: string;
  readonly summary: string;
  readonly provenance: typeof AI_SUGGESTER_PROVENANCE;
  readonly estimatedCostUsd: typeof AI_SUGGESTER_COST_USD;
}

const RAW_CRINGE_RULES: readonly Omit<CringeRule, "pattern">[] = [
  // Clichés
  {
    phrase: "nobody: literally nobody",
    category: "cliche",
    severity: "high",
    weight: 28,
    suggestion: "Cut the 'Nobody:' opener and start straight on the concrete action.",
    replacement: "",
  },
  {
    phrase: "tell me you're",
    category: "cliche",
    severity: "medium",
    weight: 18,
    suggestion: "Show the giveaway behavior directly instead of framing it as a challenge.",
    replacement: "classic sign you're",
  },
  {
    phrase: "without telling me",
    category: "cliche",
    severity: "medium",
    weight: 18,
    suggestion: "Let the specific detail carry the joke without the overused tagline.",
    replacement: "in one move",
  },
  {
    phrase: "it hits different",
    category: "cliche",
    severity: "medium",
    weight: 16,
    suggestion: "Name the actual feeling or contrast instead of 'hits different'.",
    replacement: "feels weirdly specific",
  },
  {
    phrase: "living rent free",
    category: "cliche",
    severity: "medium",
    weight: 16,
    suggestion: "Swap for a fresher, more concrete phrasing.",
    replacement: "still stuck in my head",
  },
  {
    phrase: "say it louder for the people in the back",
    category: "cliche",
    severity: "high",
    weight: 24,
    suggestion: "Drop the megaphone cliché and let the point land deadpan.",
    replacement: "no notes",
  },
  {
    phrase: "that's it that's the tweet",
    category: "cliche",
    severity: "high",
    weight: 24,
    suggestion: "End on the punchline itself without announcing that it's over.",
    replacement: "",
  },
  {
    phrase: "main character energy",
    category: "cliche",
    severity: "medium",
    weight: 17,
    suggestion: "Describe the dramatic behavior itself rather than labeling the vibe.",
    replacement: "unearned plot armor",
  },
  {
    phrase: "understood the assignment",
    category: "cliche",
    severity: "medium",
    weight: 18,
    suggestion: "Call out what specifically worked instead of using the template praise.",
    replacement: "nailed the brief",
  },
  {
    phrase: "no thoughts just vibes",
    category: "cliche",
    severity: "medium",
    weight: 16,
    suggestion: "Make the emptiness specific to the scene.",
    replacement: "zero plan, pure momentum",
  },
  {
    phrase: "this aged like milk",
    category: "cliche",
    severity: "medium",
    weight: 16,
    suggestion: "Quote the timestamp or outcome directly for sharper irony.",
    replacement: "did not survive Tuesday",
  },
  {
    phrase: "not all heroes wear capes",
    category: "cliche",
    severity: "high",
    weight: 22,
    suggestion: "Replace with understated gratitude or deadpan awe.",
    replacement: "quietly saved everyone",
  },
  {
    phrase: "chef's kiss",
    category: "cliche",
    severity: "low",
    weight: 12,
    suggestion: "Use a dryer, sharper compliment.",
    replacement: "clean execution",
  },
  {
    phrase: "i'll wait",
    category: "cliche",
    severity: "low",
    weight: 10,
    suggestion: "Skip the smug closer and trust the joke.",
    replacement: "",
  },
  {
    phrase: "adulting",
    category: "cliche",
    severity: "medium",
    weight: 19,
    suggestion: "Name the mundane chore instead of saying 'adulting'.",
    replacement: "basic life admin",
  },
  {
    phrase: "live laugh love",
    category: "cliche",
    severity: "low",
    weight: 11,
    suggestion: "Use only if deliberately parodying wall art.",
    replacement: "mildly optimistic chaos",
  },
  {
    phrase: "i can't even",
    category: "cliche",
    severity: "medium",
    weight: 17,
    suggestion: "Finish the thought with the exact absurdity.",
    replacement: "genuinely speechless",
  },
  // Dated slang
  {
    phrase: "on fleek",
    category: "dated-slang",
    severity: "high",
    weight: 26,
    suggestion: "Replace dated 2014 slang with crisp modern phrasing.",
    replacement: "dialed in",
  },
  {
    phrase: "epic fail",
    category: "dated-slang",
    severity: "high",
    weight: 26,
    suggestion: "Dated 2010 phrasing — describe the disaster flatly.",
    replacement: "total wipeout",
  },
  {
    phrase: "squad goals",
    category: "dated-slang",
    severity: "high",
    weight: 24,
    suggestion: "Swap out dated hashtag slang for something specific.",
    replacement: "team energy",
  },
  {
    phrase: "yolo",
    category: "dated-slang",
    severity: "high",
    weight: 24,
    suggestion: "Show the reckless choice instead of labeling it 'YOLO'.",
    replacement: "zero hesitation",
  },
  {
    phrase: "yeet",
    category: "dated-slang",
    severity: "medium",
    weight: 18,
    suggestion: "Use a stronger physical verb.",
    replacement: "launch",
  },
  {
    phrase: "swag",
    category: "dated-slang",
    severity: "medium",
    weight: 20,
    suggestion: "Dated slang — pick a more concrete trait.",
    replacement: "confidence",
  },
  {
    phrase: "cheugy",
    category: "dated-slang",
    severity: "medium",
    weight: 19,
    suggestion: "Meta-slang dates fast — describe why it feels outdated.",
    replacement: "oddly dated",
  },
  {
    phrase: "bussin",
    category: "dated-slang",
    severity: "medium",
    weight: 16,
    suggestion: "Unless the joke requires voice parody, use plain descriptive praise.",
    replacement: "absurdly good",
  },
  {
    phrase: "no cap",
    category: "dated-slang",
    severity: "low",
    weight: 12,
    suggestion: "Trim filler slang when deadpan hits harder.",
    replacement: "genuinely",
  },
  {
    phrase: "fr fr",
    category: "dated-slang",
    severity: "low",
    weight: 12,
    suggestion: "Tighten repeated slang filler for stronger rhythm.",
    replacement: "actually",
  },
  {
    phrase: "sheesh",
    category: "dated-slang",
    severity: "low",
    weight: 11,
    suggestion: "Drop reaction filler unless part of a character voice.",
    replacement: "rough",
  },
  {
    phrase: "ok boomer",
    category: "dated-slang",
    severity: "medium",
    weight: 19,
    suggestion: "Reframe around the actual generational disconnect.",
    replacement: "bold take for 2004",
  },
  {
    phrase: "yas queen",
    category: "dated-slang",
    severity: "high",
    weight: 22,
    suggestion: "Replace dated hype catchphrase with specific praise.",
    replacement: "well played",
  },
  {
    phrase: "can i haz",
    category: "dated-slang",
    severity: "high",
    weight: 28,
    suggestion: "2008 lolcat phrasing — rewrite in plain deadpan.",
    replacement: "can I get",
  },
  {
    phrase: "pwned",
    category: "dated-slang",
    severity: "high",
    weight: 26,
    suggestion: "2006 gaming slang — modernize the punchline.",
    replacement: "cooked",
  },
  {
    phrase: "le sigh",
    category: "dated-slang",
    severity: "high",
    weight: 26,
    suggestion: "Drop rage-comic filler phrasing.",
    replacement: "deep sigh",
  },
  // Engagement bait
  {
    phrase: "tag a friend who",
    category: "engagement-bait",
    severity: "high",
    weight: 30,
    suggestion: "Avoid engagement bait; let people share naturally.",
    replacement: "",
  },
  {
    phrase: "like if you agree",
    category: "engagement-bait",
    severity: "high",
    weight: 28,
    suggestion: "Drop the like prompt so the post reads as confident comedy.",
    replacement: "",
  },
  {
    phrase: "only legends will",
    category: "engagement-bait",
    severity: "high",
    weight: 28,
    suggestion: "Remove artificial gatekeeping bait.",
    replacement: "",
  },
  {
    phrase: "wait for the end",
    category: "engagement-bait",
    severity: "medium",
    weight: 18,
    suggestion: "Open stronger instead of promising a payoff later.",
    replacement: "",
  },
  {
    phrase: "you won't believe",
    category: "engagement-bait",
    severity: "high",
    weight: 24,
    suggestion: "Lead with the actual twist instead of clickbait phrasing.",
    replacement: "nobody expected",
  },
  // Corporate buzzwords
  {
    phrase: "game-changer",
    category: "corporate-buzzword",
    severity: "medium",
    weight: 16,
    suggestion: "Explain what changed in plain English.",
    replacement: "actually useful",
  },
  {
    phrase: "thought leader",
    category: "corporate-buzzword",
    severity: "medium",
    weight: 18,
    suggestion: "Use only for intentional LinkedIn satire.",
    replacement: "loud poster",
  },
  {
    phrase: "move the needle",
    category: "corporate-buzzword",
    severity: "medium",
    weight: 16,
    suggestion: "State the concrete outcome instead of boardroom jargon.",
    replacement: "make a dent",
  },
  {
    phrase: "circle back",
    category: "corporate-buzzword",
    severity: "low",
    weight: 11,
    suggestion: "Fine for corporate satire, cringe when earnest.",
    replacement: "follow up",
  },
  {
    phrase: "low-hanging fruit",
    category: "corporate-buzzword",
    severity: "low",
    weight: 11,
    suggestion: "Name the easy win plainly.",
    replacement: "easy win",
  },
  {
    phrase: "rise and grind",
    category: "corporate-buzzword",
    severity: "high",
    weight: 22,
    suggestion: "Drop hustle-bro slogan unless satirizing it.",
    replacement: "clock in",
  },
];

function buildPhraseRegex(phrase: string): RegExp {
  const escaped = escapeRegExp(phrase)
    .replace(/\s+/g, "\\s+")
    .replace(/\\-/g, "[-\\s]")
    .replace(/'/g, "['\\u2019]?");
  const startsWithWord = /^[a-z0-9]/i.test(phrase);
  const endsWithWord = /[a-z0-9]$/i.test(phrase);
  const prefix = startsWithWord ? "\\b" : "";
  const suffix = endsWithWord ? "\\b" : "";
  return new RegExp(`${prefix}${escaped}${suffix}`, "gi");
}

export const CRINGE_PHRASE_RULES: readonly CringeRule[] = Object.freeze(
  RAW_CRINGE_RULES.map((rule) =>
    Object.freeze({
      ...rule,
      pattern: buildPhraseRegex(rule.phrase),
    })
  )
);

function classifyCringeSeverity(score: number): CringeSeverity {
  if (score <= 0) return "none";
  if (score < 20) return "low";
  if (score < 45) return "medium";
  return "high";
}

export function detectCringePhrases(
  text: string,
  options: DetectCringeOptions = {}
): CringeDetectionResult {
  const normalized = normalizeText(text);
  const threshold = options.threshold ?? 25;
  const allowSet = new Set(
    (options.allowList ?? []).map((p) => normalizeKey(p)).filter(Boolean)
  );

  if (!normalized) {
    return {
      ok: true,
      flagged: false,
      cringeScore: 0,
      severity: "none",
      hits: [],
      suggestedRewrite: "",
      summary: "No text provided.",
      provenance: AI_SUGGESTER_PROVENANCE,
      estimatedCostUsd: AI_SUGGESTER_COST_USD,
    };
  }

  const activeRules: CringeRule[] = [...CRINGE_PHRASE_RULES];
  for (const rawExtra of options.extraBannedPhrases ?? []) {
    const cleaned = normalizeText(rawExtra);
    if (!cleaned) continue;
    activeRules.push({
      phrase: cleaned.toLowerCase(),
      category: "cliche",
      severity: "medium",
      weight: 20,
      suggestion: `Avoid custom banned phrase "${cleaned}".`,
      replacement: "",
      pattern: buildPhraseRegex(cleaned),
    });
  }

  const hits: CringePhraseHit[] = [];
  const seenSpans = new Set<string>();

  for (const rule of activeRules) {
    if (allowSet.has(normalizeKey(rule.phrase))) continue;
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(normalized)) !== null) {
      const spanKey = `${match.index}:${match.index + match[0].length}`;
      if (seenSpans.has(spanKey)) continue;
      seenSpans.add(spanKey);
      hits.push({
        phrase: rule.phrase,
        matchedText: match[0],
        category: rule.category,
        severity: rule.severity,
        weight: rule.weight,
        index: match.index,
        suggestion: rule.suggestion,
        replacement: rule.replacement,
      });
    }
  }

  hits.sort((a, b) => a.index - b.index || b.weight - a.weight);

  const rawScore = hits.reduce((sum, hit) => sum + hit.weight, 0);
  const cringeScore = clamp(Math.round(rawScore), 0, 100);
  const severity = classifyCringeSeverity(cringeScore);

  let suggestedRewrite = normalized;
  for (const rule of activeRules) {
    if (allowSet.has(normalizeKey(rule.phrase))) continue;
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(suggestedRewrite)) {
      rule.pattern.lastIndex = 0;
      suggestedRewrite = suggestedRewrite.replace(rule.pattern, rule.replacement);
    }
  }
  suggestedRewrite = suggestedRewrite
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/^[,\s:;—-]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  const flagged = hits.length > 0;
  const ok = cringeScore < threshold;

  const summary = !flagged
    ? "Clean — no clichés, dated slang, or bait phrases detected."
    : `Found ${hits.length} cliché/dated phrase${hits.length === 1 ? "" : "s"} (score ${cringeScore}/100, ${severity}).`;

  return {
    ok,
    flagged,
    cringeScore,
    severity,
    hits,
    suggestedRewrite,
    summary,
    provenance: AI_SUGGESTER_PROVENANCE,
    estimatedCostUsd: AI_SUGGESTER_COST_USD,
  };
}

// ---------------------------------------------------------------------------
// 4. Template Metadata Enrichment over ALL_TEMPLATES (PRJ-4679 / PRJ-4680)
// ---------------------------------------------------------------------------

export type TemplateMechanic =
  | "top-bottom"
  | "reject-approve"
  | "expectation-reality"
  | "dilemma-choice"
  | "escalation-ladder"
  | "alignment-matrix"
  | "ranking-tier"
  | "diagram-overlap"
  | "statement-card"
  | "news-broadcast"
  | "chat-thread"
  | "checklist-flags"
  | "ui-parody"
  | "storyboard-comic"
  | "reaction-frame"
  | "collection-grid"
  | "emoji-sequence"
  | "verdict-rating"
  | "bracket-versus";

export type TemplateToneFit =
  | "deadpan"
  | "hype"
  | "wholesome"
  | "chaotic"
  | "sarcastic"
  | "corporate";

export interface EnrichedTemplateMetadata {
  readonly templateId: string;
  readonly slug: string;
  readonly name: string;
  readonly category: Template["category"];
  readonly mechanic: TemplateMechanic;
  readonly roles: readonly string[];
  readonly captionSlots: number;
  readonly panelCount: number;
  readonly aspectRatio: string;
  readonly bestFor: readonly string[];
  readonly keywords: readonly string[];
  readonly examples: readonly string[];
  readonly toneFit: readonly TemplateToneFit[];
  readonly difficulty: "quick" | "standard" | "multi-beat";
  readonly tags: readonly string[];
}

interface TemplateMetadataOverride {
  readonly mechanic: TemplateMechanic;
  readonly roles?: readonly string[];
  readonly panelCount?: number;
  readonly bestFor: readonly string[];
  readonly extraKeywords?: readonly string[];
  readonly examples: readonly string[];
  readonly toneFit?: readonly TemplateToneFit[];
}

const TEMPLATE_OVERRIDES: Readonly<Record<string, TemplateMetadataOverride>> = {
  "classic-macro": {
    mechanic: "top-bottom",
    roles: ["setup", "punchline"],
    panelCount: 1,
    bestFor: ["relatable moment", "quick one-liner", "setup and payoff", "byo photo"],
    extraKeywords: ["when", "me when", "pov", "macro", "two line", "reaction"],
    examples: ["WHEN THE DEPLOY PASSES / ON THE VERY FIRST TRY"],
    toneFit: ["deadpan", "sarcastic", "chaotic"],
  },
  "approve-reject": {
    mechanic: "reject-approve",
    roles: ["reject", "approve"],
    panelCount: 2,
    bestFor: ["preferring one thing over another", "yes vs no", "old way vs better way", "hot preference"],
    extraKeywords: ["nah", "yeah", "skip", "prefer", "instead", "drake", "upgrade", "better"],
    examples: ["Reject: Paying $20/mo / Approve: Free watermark-free export"],
    toneFit: ["deadpan", "sarcastic", "wholesome"],
  },
  "two-buttons": {
    mechanic: "dilemma-choice",
    roles: ["option-a", "option-b", "actor"],
    panelCount: 2,
    bestFor: ["impossible decision", "two conflicting options", "sweating over a choice", "either or"],
    extraKeywords: ["dilemma", "hard choice", "cant decide", "button", "panic", "conflicted"],
    examples: ["Option A: Sleep 8 hours / Option B: Refactor everything at 2am"],
    toneFit: ["chaotic", "deadpan", "sarcastic"],
  },
  "expanding-galaxy": {
    mechanic: "escalation-ladder",
    roles: ["level-1", "level-2", "level-3", "level-4"],
    panelCount: 4,
    bestFor: ["escalating absurdity", "4 levels of wisdom", "increasingly unhinged ideas", "brain expansion"],
    extraKeywords: ["escalate", "levels", "tiers", "steps", "galaxy", "ascending", "stage", "enlightened"],
    examples: ["Use a checklist -> Automate it -> Build a platform -> Forget why"],
    toneFit: ["chaotic", "sarcastic", "hype"],
  },
  "hot-take-banner": {
    mechanic: "statement-card",
    roles: ["hot-take", "prompt"],
    panelCount: 1,
    bestFor: ["unpopular opinion", "controversial take", "debate starter", "change my mind"],
    extraKeywords: ["opinion", "debate", "take", "controversial", "bold claim", "fact"],
    examples: ["90% of meetings should have been a 3-bullet doc."],
    toneFit: ["deadpan", "sarcastic", "corporate"],
  },
  "side-by-side": {
    mechanic: "expectation-reality",
    roles: ["expectation", "reality"],
    panelCount: 2,
    bestFor: ["expectation vs reality", "before vs after", "plan vs outcome", "hype vs actual"],
    extraKeywords: ["vs", "versus", "before", "after", "plan", "outcome", "reality", "expectation"],
    examples: ["Expectation: Quiet weekend / Reality: Fixing DNS for 6 hours"],
    toneFit: ["deadpan", "sarcastic", "wholesome"],
  },
  "breaking-news": {
    mechanic: "news-broadcast",
    roles: ["headline", "ticker"],
    panelCount: 1,
    bestFor: ["minor drama treated as huge news", "announcement", "breaking update", "friend group lore"],
    extraKeywords: ["breaking", "urgent", "news", "alert", "announcement", "update", "drama"],
    examples: ["BREAKING: Local friend finally replies after 11 business days"],
    toneFit: ["deadpan", "chaotic", "hype"],
  },
  "three-way-triangle": {
    mechanic: "dilemma-choice",
    roles: ["vertex-a", "vertex-b", "vertex-c"],
    panelCount: 1,
    bestFor: ["pick two tradeoff", "three competing goals", "classic project triangle"],
    extraKeywords: ["tradeoff", "triangle", "pick two", "fast cheap good", "balance"],
    examples: ["Fast / Cheap / Good — pick two"],
    toneFit: ["deadpan", "corporate", "sarcastic"],
  },
  "four-step-plan": {
    mechanic: "storyboard-comic",
    roles: ["step-1", "step-2", "step-3", "twist"],
    panelCount: 4,
    bestFor: ["plan going wrong", "double-take twist", "4-step backfire", "unexpected consequence"],
    extraKeywords: ["plan", "backfire", "twist", "gru", "steps", "4-panel", "realize"],
    examples: ["1. Start small / 2. Launch Friday / 3. Check logs / 4. Check logs again"],
    toneFit: ["chaotic", "deadpan", "sarcastic"],
  },
  "everything-is-fine": {
    mechanic: "reaction-frame",
    roles: ["situation", "reassurance"],
    panelCount: 2,
    bestFor: ["denial during disaster", "outage panic", "pretending things are calm", "burnout humor"],
    extraKeywords: ["chaos", "fire", "outage", "panic", "calm", "denial", "fine", "disaster", "burnout"],
    examples: ["Production is on fire / Me sipping iced coffee: Totally normal"],
    toneFit: ["deadpan", "chaotic", "sarcastic"],
  },
  "alignment-2x2": {
    mechanic: "alignment-matrix",
    roles: ["quadrant-1", "quadrant-2", "quadrant-3", "quadrant-4"],
    panelCount: 4,
    bestFor: ["categorizing 4 archetypes", "2x2 matrix", "axis comparison", "team personalities"],
    extraKeywords: ["matrix", "quadrant", "2x2", "axis", "grid", "chart", "archetype"],
    examples: ["Lawful Good vs Chaotic Evil for Slack replies"],
    toneFit: ["deadpan", "corporate", "sarcastic"],
  },
  "distracted-focus": {
    mechanic: "dilemma-choice",
    roles: ["distraction", "actor", "neglected"],
    panelCount: 1,
    bestFor: ["ignoring responsibility for shiny new thing", "procrastination", "shiny object syndrome"],
    extraKeywords: ["distracted", "shiny", "procrastinate", "ignoring", "focus", "side project", "new"],
    examples: ["New side project / Me / My actual deadline"],
    toneFit: ["chaotic", "sarcastic", "deadpan"],
  },
  "bell-curve": {
    mechanic: "escalation-ladder",
    roles: ["beginner", "midwit", "master"],
    panelCount: 3,
    bestFor: ["simple vs overthinking vs simple again", "beginner vs mid vs expert", "curve wisdom"],
    extraKeywords: ["bell curve", "iq", "beginner", "expert", "overthinking", "distribution", "simple"],
    examples: ["Beginner: Just ship it / Mid: 14 abstractions / Expert: Just ship it"],
    toneFit: ["deadpan", "sarcastic", "corporate"],
  },
  "starter-pack": {
    mechanic: "collection-grid",
    roles: ["title", "item-1", "item-2", "item-3", "item-4"],
    panelCount: 4,
    bestFor: ["roasting a stereotype", "4 traits of a niche person", "classic aesthetic pack"],
    extraKeywords: ["starter pack", "stereotype", "traits", "bundle", "checklist", "aesthetic"],
    examples: ["First-time founder starter pack"],
    toneFit: ["sarcastic", "deadpan", "wholesome"],
  },
  "boardroom-pitch": {
    mechanic: "expectation-reality",
    roles: ["prompt", "bad-idea-1", "bad-idea-2", "sensible-idea"],
    panelCount: 4,
    bestFor: ["corporate meeting satire", "sensible suggestion rejected", "bad ideas praised"],
    extraKeywords: ["meeting", "boss", "boardroom", "corporate", "pitch", "office", "coworker", "window"],
    examples: ["How do we keep users? / Actually fix the bug"],
    toneFit: ["corporate", "sarcastic", "deadpan"],
  },
  "wait-all-orbit": {
    mechanic: "statement-card",
    roles: ["reveal", "confirmation"],
    panelCount: 2,
    bestFor: ["sudden realization", "always has been twist", "conspiracy reveal"],
    extraKeywords: ["always has been", "realize", "twist", "plot twist", "actually", "all along"],
    examples: ["Wait, it's all spreadsheets? / Always has been."],
    toneFit: ["deadpan", "chaotic", "sarcastic"],
  },
  "lore-iceberg": {
    mechanic: "escalation-ladder",
    roles: ["surface", "mid-depth", "deep", "abyss"],
    panelCount: 4,
    bestFor: ["surface knowledge vs deep lore", "4 depth layers", "niche fandom trivia"],
    extraKeywords: ["iceberg", "deep lore", "layers", "obscure", "surface", "rabbit hole"],
    examples: ["Surface: Good coffee / Abyss: Water chemistry spreadsheets"],
    toneFit: ["chaotic", "deadpan", "hype"],
  },
  "tier-list": {
    mechanic: "ranking-tier",
    roles: ["tier-s", "tier-a", "tier-b", "tier-c"],
    panelCount: 4,
    bestFor: ["ranking favorites", "S to C tier opinions", "hot ranking debate"],
    extraKeywords: ["rank", "ranking", "tier", "best", "worst", "top", "rating", "list"],
    examples: ["Snacks ranked S through C tier"],
    toneFit: ["hype", "sarcastic", "deadpan"],
  },
  "chat-exchange": {
    mechanic: "chat-thread",
    roles: ["sender", "reply", "follow-up"],
    panelCount: 2,
    bestFor: ["funny text exchange", "group chat moment", "dm banter", "relatable reply"],
    extraKeywords: ["text", "message", "group chat", "dm", "reply", "conversation", "chat"],
    examples: ["'Are you awake?' / 'Depends who's asking'"],
    toneFit: ["deadpan", "wholesome", "chaotic"],
  },
  "venn-overlap": {
    mechanic: "diagram-overlap",
    roles: ["left-group", "right-group", "overlap"],
    panelCount: 3,
    bestFor: ["unexpected similarity", "two groups sharing one habit", "overlap joke"],
    extraKeywords: ["venn", "overlap", "both", "same energy", "similarity", "diagram", "intersect"],
    examples: ["Software engineers / Toddlers / Asking 'why?' 10 times"],
    toneFit: ["deadpan", "wholesome", "sarcastic"],
  },
  "reaction-mascot": {
    mechanic: "reaction-frame",
    roles: ["caption", "mood"],
    panelCount: 1,
    bestFor: ["deadpan reaction", "staring blankly", "silent judgment", "single mood frame"],
    extraKeywords: ["reaction", "deadpan", "stare", "expression", "mood", "vibe"],
    examples: ["Me after reading 'quick 5-minute sync'"],
    toneFit: ["deadpan", "sarcastic", "wholesome"],
  },
  "four-panel-comic": {
    mechanic: "storyboard-comic",
    roles: ["panel-1", "panel-2", "panel-3", "panel-4"],
    panelCount: 4,
    bestFor: ["short story arc", "4-beat comic", "mini skit", "slice of life"],
    extraKeywords: ["comic", "story", "arc", "strip", "panels", "sequence", "skit"],
    examples: ["Panel 1: Simple idea -> Panel 4: Ship it anyway"],
    toneFit: ["wholesome", "deadpan", "chaotic"],
  },
  "viral-news": {
    mechanic: "news-broadcast",
    roles: ["tag", "headline", "footer"],
    panelCount: 1,
    bestFor: ["editorial headline card", "instagram feed news", "viral story graphic"],
    extraKeywords: ["viral", "news", "headline", "story", "instagram", "4:5", "cover"],
    examples: ["HUGE *HEADLINE* HERE"],
    toneFit: ["hype", "deadpan", "corporate"],
  },
  "youtube-thumbnail": {
    mechanic: "news-broadcast",
    roles: ["headline", "footer"],
    panelCount: 1,
    bestFor: ["wide thumbnail", "video cover", "bold 3-word hook", "16:9 banner"],
    extraKeywords: ["youtube", "thumbnail", "video", "16:9", "wide", "hook", "click"],
    examples: ["I TRIED *THIS*"],
    toneFit: ["hype", "deadpan"],
  },
  "wanted-poster": {
    mechanic: "ui-parody",
    roles: ["subject", "crime", "bounty"],
    panelCount: 1,
    bestFor: ["calling out a funny habit", "petty crime roast", "bounty joke"],
    extraKeywords: ["wanted", "guilty", "crime", "bounty", "roast", "suspect"],
    examples: ["WANTED: Whoever leaves 1% milk in the carton"],
    toneFit: ["chaotic", "sarcastic", "wholesome"],
  },
  "trading-card": {
    mechanic: "ui-parody",
    roles: ["title", "stat-block", "flavor-text"],
    panelCount: 1,
    bestFor: ["character stats roast", "friend archetype card", "collectible lore"],
    extraKeywords: ["stats", "rpg", "character", "card", "collectible", "attributes"],
    examples: ["Sleepy Developer — ATK 12 / Coffee Dependency 99"],
    toneFit: ["hype", "wholesome", "chaotic"],
  },
  "bingo-card": {
    mechanic: "collection-grid",
    roles: ["title", "grid-cells"],
    panelCount: 9,
    bestFor: ["community tropes", "predictable events checklist", "meeting bingo", "holiday bingo"],
    extraKeywords: ["bingo", "3x3", "checklist", "predictions", "tropes", "square"],
    examples: ["Standup Call Bingo"],
    toneFit: ["sarcastic", "corporate", "wholesome"],
  },
  "pov-card": {
    mechanic: "statement-card",
    roles: ["pov-setup", "punchline"],
    panelCount: 1,
    bestFor: ["first-person scenario", "reels hook", "vertical story moment"],
    extraKeywords: ["pov", "vertical", "9:16", "reels", "story", "first person"],
    examples: ["POV: You said 'I'll check it in the morning' and it's 11:58pm"],
    toneFit: ["deadpan", "chaotic", "wholesome"],
  },
  "copypasta-card": {
    mechanic: "statement-card",
    roles: ["title", "body"],
    panelCount: 1,
    bestFor: ["long rant", "notes-app confession", "absurd manifesto", "lore dump"],
    extraKeywords: ["rant", "notes app", "wall of text", "manifesto", "lore", "text only"],
    examples: ["Unpopular essay on why printers sense fear"],
    toneFit: ["chaotic", "deadpan", "sarcastic"],
  },
  "rating-card": {
    mechanic: "verdict-rating",
    roles: ["subject", "score", "verdict"],
    panelCount: 1,
    bestFor: ["reviewing anything absurd", "giving a 10/10 or 2/10 verdict", "rating roast"],
    extraKeywords: ["review", "score", "rating", "verdict", "stars", "out of 10"],
    examples: ["Iced coffee at 4pm: 9/10 taste, 1/10 sleep"],
    toneFit: ["deadpan", "sarcastic", "hype"],
  },
  "flowchart-meme": {
    mechanic: "dilemma-choice",
    roles: ["question", "yes-path", "no-path", "outcome"],
    panelCount: 3,
    bestFor: ["overcomplicated logic", "yes/no decision tree", "always leads to same answer"],
    extraKeywords: ["flowchart", "logic", "decision", "yes", "no", "diagram", "tree"],
    examples: ["Did you try turning it off? -> Still no."],
    toneFit: ["deadpan", "corporate", "sarcastic"],
  },
  "receipt-meme": {
    mechanic: "ui-parody",
    roles: ["header", "line-items", "total"],
    panelCount: 1,
    bestFor: ["itemizing petty costs", "life breakdown invoice", "keeping receipts"],
    extraKeywords: ["receipt", "invoice", "cost", "total", "price", "bill", "breakdown"],
    examples: ["1x Quick errand ($4), 1x Unrelated snack ($22)"],
    toneFit: ["deadpan", "sarcastic", "wholesome"],
  },
  "patch-notes": {
    mechanic: "ui-parody",
    roles: ["version", "buffs-nerfs", "bugfixes"],
    panelCount: 1,
    bestFor: ["life update as changelog", "personality nerf/buff", "dev humor"],
    extraKeywords: ["patch", "changelog", "release", "update", "version", "bugfix", "nerf", "buff", "dev"],
    examples: ["v2.6 Patch Notes: Nerfed sleep, buffed tab hoarding"],
    toneFit: ["deadpan", "sarcastic", "hype"],
  },
  "achievement-unlocked": {
    mechanic: "ui-parody",
    roles: ["title", "subtitle"],
    panelCount: 1,
    bestFor: ["tiny victory celebration", "milestone toast", "gaming parody"],
    extraKeywords: ["achievement", "unlocked", "trophy", "win", "milestone", "gaming", "toast"],
    examples: ["Achievement Unlocked: Replied to the email same week"],
    toneFit: ["wholesome", "hype", "deadpan"],
  },
  "seven-lines-loss": {
    mechanic: "storyboard-comic",
    roles: ["panel-1", "panel-2", "panel-3", "panel-4"],
    panelCount: 4,
    bestFor: ["abstract visual pun", "minimalist inside joke", "4-panel recognition gag"],
    extraKeywords: ["minimal", "abstract", "loss", "inside joke", "lines", "4-panel"],
    examples: ["Minimal 4-beat recognition joke"],
    toneFit: ["deadpan", "chaotic"],
  },
  "split-dialogue": {
    mechanic: "expectation-reality",
    roles: ["loud-side", "calm-side"],
    panelCount: 2,
    bestFor: ["overreacting vs unbothered", "two contrasting voices", "argument parody"],
    extraKeywords: ["argument", "calm", "loud", "screaming", "dialogue", "contrast", "debate"],
    examples: ["Paragraph explanation / 'Okay cool'"],
    toneFit: ["deadpan", "sarcastic", "chaotic"],
  },
  "boss-health-bar": {
    mechanic: "ui-parody",
    roles: ["boss-name", "phase-note"],
    panelCount: 1,
    bestFor: ["dreading a mundane task", "final boss energy", "gaming UI parody"],
    extraKeywords: ["boss", "hp", "health bar", "rpg", "dread", "final boss", "gaming", "hard"],
    examples: ["TAX SEASON — Phase 2 of 2"],
    toneFit: ["chaotic", "hype", "deadpan"],
  },
  "red-green-flags": {
    mechanic: "checklist-flags",
    roles: ["green-flags", "red-flags"],
    panelCount: 2,
    bestFor: ["green vs red flags", "pros vs cons", "dating or job checklist"],
    extraKeywords: ["red flag", "green flag", "flags", "dating", "pros", "cons", "checklist", "warning"],
    examples: ["Green flag: Sends agenda / Red flag: 'Got a quick sec?'"],
    toneFit: ["sarcastic", "deadpan", "wholesome"],
  },
  "corporate-humblebrag": {
    mechanic: "statement-card",
    roles: ["author", "humblebrag", "moral"],
    panelCount: 1,
    bestFor: ["linkedin satire", "corporate cringe parody", "overdramatic lesson learned"],
    extraKeywords: ["linkedin", "corporate", "humblebrag", "work", "job", "office", "synergy", "career"],
    examples: ["I missed my alarm. Here's what it taught me about B2B sales."],
    toneFit: ["corporate", "sarcastic", "deadpan"],
  },
  "weather-forecast": {
    mechanic: "ui-parody",
    roles: ["headline", "forecast-slots"],
    panelCount: 1,
    bestFor: ["mood forecast", "chaotic week ahead", "emotional weather report"],
    extraKeywords: ["weather", "forecast", "mood", "outlook", "week", "storm"],
    examples: ["Monday: 80% chance of winging it"],
    toneFit: ["deadpan", "wholesome", "chaotic"],
  },
  "calendar-schedule": {
    mechanic: "ui-parody",
    roles: ["day-title", "time-blocks"],
    panelCount: 1,
    bestFor: ["overbooked day joke", "unhinged schedule", "time blocking reality"],
    extraKeywords: ["calendar", "schedule", "meeting", "agenda", "busy", "work", "time"],
    examples: ["9am-5pm: Back-to-back calls about focus time"],
    toneFit: ["corporate", "deadpan", "sarcastic"],
  },
  "collage-moodboard": {
    mechanic: "collection-grid",
    roles: ["title", "tile-1", "tile-2", "tile-3", "tile-4"],
    panelCount: 4,
    bestFor: ["aesthetic moodboard", "personality vibe collage", "seasonal energy"],
    extraKeywords: ["collage", "moodboard", "aesthetic", "vibe", "grid", "collection"],
    examples: ["Autumn coding weekend moodboard"],
    toneFit: ["wholesome", "hype", "deadpan"],
  },
  "reaction-caption": {
    mechanic: "reaction-frame",
    roles: ["caption-bar"],
    panelCount: 1,
    bestFor: ["white-bar caption over photo", "byo reaction screenshot", "classic social post"],
    extraKeywords: ["reaction", "caption bar", "white bar", "photo", "byo", "screenshot"],
    examples: ["Me watching the build turn green on Friday at 4:59"],
    toneFit: ["deadpan", "chaotic", "wholesome"],
  },
  "reverse-draw-cards": {
    mechanic: "dilemma-choice",
    roles: ["condition", "choice-label"],
    panelCount: 1,
    bestFor: ["refusing an obvious healthy choice", "stubbornness joke", "draw 25"],
    extraKeywords: ["draw 25", "stubborn", "refuse", "cards", "or", "never"],
    examples: ["Read the docs OR draw 25"],
    toneFit: ["chaotic", "sarcastic", "deadpan"],
  },
  "chad-comparison": {
    mechanic: "expectation-reality",
    roles: ["dramatic-side", "unbothered-side"],
    panelCount: 2,
    bestFor: ["overthinking vs chill", "virgin vs chad style contrast", "dramatic vs calm"],
    extraKeywords: ["dramatic", "unbothered", "chill", "chad", "contrast", "compare", "stoic"],
    examples: ["Dramatic: 40-tab research / Unbothered: Picks the first link"],
    toneFit: ["sarcastic", "deadpan", "hype"],
  },
  "crowd-reaction": {
    mechanic: "reaction-frame",
    roles: ["headline", "reaction-note"],
    panelCount: 1,
    bestFor: ["everyone celebrating or gasping", "group reaction", "viral hype moment"],
    extraKeywords: ["crowd", "everyone", "hype", "cheering", "group", "applause"],
    examples: ["When the teacher says the quiz is cancelled"],
    toneFit: ["hype", "wholesome", "chaotic"],
  },
  "chat-screenshot-ui": {
    mechanic: "chat-thread",
    roles: ["header", "msg-1", "msg-2", "msg-3"],
    panelCount: 2,
    bestFor: ["fictional DM thread", "texting screenshot parody", "group chat drama"],
    extraKeywords: ["dm", "screenshot", "messages", "chat", "texting", "imessage", "thread"],
    examples: ["'Quick favor' -> 'How quick?'"],
    toneFit: ["deadpan", "chaotic", "sarcastic"],
  },
  "social-post-mock": {
    mechanic: "statement-card",
    roles: ["handle", "post-body", "metrics"],
    panelCount: 1,
    bestFor: ["quote tweet parody", "one-line viral observation", "social feed post"],
    extraKeywords: ["tweet", "social", "post", "quote", "thread", "x", "feed"],
    examples: ["Unpopular opinion: iced drinks are year-round infrastructure."],
    toneFit: ["deadpan", "sarcastic", "wholesome"],
  },
  "tournament-bracket": {
    mechanic: "bracket-versus",
    roles: ["seed-1", "seed-2", "seed-3", "seed-4", "champion"],
    panelCount: 4,
    bestFor: ["head-to-head debate", "4-seed showdown", "community voting bracket"],
    extraKeywords: ["bracket", "tournament", "versus", "showdown", "vote", "champion", "matchup"],
    examples: ["Best Late-Night Snack Bracket"],
    toneFit: ["hype", "wholesome", "sarcastic"],
  },
  "caption-contest": {
    mechanic: "reaction-frame",
    roles: ["prompt", "photo-caption"],
    panelCount: 1,
    bestFor: ["community caption prompt", "interactive comment bait without cringe", "byo photo contest"],
    extraKeywords: ["contest", "prompt", "caption this", "community", "comments"],
    examples: ["Caption this in 5 words or fewer"],
    toneFit: ["wholesome", "hype", "deadpan"],
  },
  "gif-loop-card": {
    mechanic: "escalation-ladder",
    roles: ["frame-1", "frame-2", "loop-note"],
    panelCount: 3,
    bestFor: ["repetitive loop joke", "infinite cycle", "same mistake again"],
    extraKeywords: ["loop", "repeat", "cycle", "gif", "again", "infinite"],
    examples: ["Me opening the same fridge expecting new food"],
    toneFit: ["chaotic", "deadpan", "wholesome"],
  },
  "vertical-video-card": {
    mechanic: "statement-card",
    roles: ["hook", "subtitle"],
    panelCount: 1,
    bestFor: ["9:16 story frame", "reels cover", "shorts title card"],
    extraKeywords: ["9:16", "reels", "shorts", "vertical", "video", "story"],
    examples: ["Wait until you hear the excuse"],
    toneFit: ["hype", "deadpan", "chaotic"],
  },
  "audio-soundboard-card": {
    mechanic: "ui-parody",
    roles: ["title", "pad-labels"],
    panelCount: 4,
    bestFor: ["iconic catchphrases", "sound bite references", "coworker phrase board"],
    extraKeywords: ["audio", "soundboard", "sound", "catchphrase", "clip", "pads"],
    examples: ["Things my manager says on Monday"],
    toneFit: ["sarcastic", "chaotic", "wholesome"],
  },
  "sticker-pack-grid": {
    mechanic: "collection-grid",
    roles: ["title", "sticker-1", "sticker-2", "sticker-3", "sticker-4"],
    panelCount: 4,
    bestFor: ["4 expressions or moods", "sticker sheet", "reaction set"],
    extraKeywords: ["sticker", "pack", "sheet", "moods", "set", "grid"],
    examples: ["My 4 moods before noon"],
    toneFit: ["wholesome", "chaotic", "deadpan"],
  },
  "emoji-story-strip": {
    mechanic: "emoji-sequence",
    roles: ["beat-1", "beat-2", "beat-3", "beat-4"],
    panelCount: 4,
    bestFor: ["wordless emoji story", "minimal sequence", "visual recap"],
    extraKeywords: ["emoji", "story", "sequence", "strip", "wordless", "recap"],
    examples: ["Coffee -> Confidence -> Bug -> Panic"],
    toneFit: ["wholesome", "chaotic", "deadpan"],
  },
  "emoticon-escalation": {
    mechanic: "emoji-sequence",
    roles: ["stage-1", "stage-2", "stage-3", "stage-4"],
    panelCount: 4,
    bestFor: ["escalating mood with kaomoji", "slow descent into chaos", "text-face progression"],
    extraKeywords: ["emoticon", "kaomoji", "emoji", "escalation", "mood", "progression"],
    examples: ["Calm -> Concerned -> Unhinged -> Ascended"],
    toneFit: ["chaotic", "wholesome", "deadpan"],
  },
  "emoji-tier-row": {
    mechanic: "emoji-sequence",
    roles: ["top-tier", "mid-tier", "low-tier"],
    panelCount: 3,
    bestFor: ["quick emoji rating", "vibe ranking row", "lightweight comparison"],
    extraKeywords: ["emoji", "tier", "row", "rank", "rating", "vibe"],
    examples: ["Weekend plans rated by emoji"],
    toneFit: ["wholesome", "deadpan", "hype"],
  },
  "status-emoji-card": {
    mechanic: "emoji-sequence",
    roles: ["status", "caption"],
    panelCount: 1,
    bestFor: ["daily status check-in", "single emoji mood badge", "bio energy"],
    extraKeywords: ["emoji", "status", "mood", "badge", "check-in", "today"],
    examples: ["Status: Running on snacks and optimism"],
    toneFit: ["wholesome", "deadpan", "chaotic"],
  },
};

function inferMechanic(template: Template): TemplateMechanic {
  const tags = template.tags.map((t) => t.toLowerCase());
  if (tags.includes("emoji") || tags.includes("emoticon")) return "emoji-sequence";
  if (tags.includes("chat") || tags.includes("dm")) return "chat-thread";
  if (tags.includes("bracket") || tags.includes("tournament")) return "bracket-versus";
  if (tags.includes("flags")) return "checklist-flags";
  if (tags.includes("tier") || tags.includes("ranking")) return "ranking-tier";
  if (tags.includes("rating") || tags.includes("review")) return "verdict-rating";
  if (tags.includes("venn")) return "diagram-overlap";
  if (tags.includes("matrix") || tags.includes("quadrant")) return "alignment-matrix";
  if (tags.includes("comic") || tags.includes("strip")) return "storyboard-comic";
  if (tags.includes("grid") || tags.includes("starter-pack") || tags.includes("bingo")) {
    return "collection-grid";
  }
  if (tags.includes("news") || tags.includes("thumbnail") || tags.includes("viral-news")) {
    return "news-broadcast";
  }

  switch (template.category) {
    case "comparison":
      return "expectation-reality";
    case "choice":
      return "dilemma-choice";
    case "escalation":
      return "escalation-ladder";
    case "statement":
      return "statement-card";
    case "classic":
    default:
      return "top-bottom";
  }
}

function inferPanelCount(template: Template): number {
  const tags = template.tags.map((t) => t.toLowerCase());
  if (tags.includes("3x3") || tags.includes("bingo")) return 9;
  if (tags.includes("4-panel") || tags.includes("2x2") || tags.includes("quadrant")) return 4;
  if (tags.includes("two-panel") || tags.includes("split")) return 2;
  if (tags.includes("3-slot")) return 3;
  if (template.defaultLayers.length >= 2 && template.defaultLayers.length <= 4) {
    return template.category === "escalation" || template.category === "comparison"
      ? template.defaultLayers.length
      : 1;
  }
  return 1;
}

function defaultRolesForTemplate(template: Template, mechanic: TemplateMechanic): string[] {
  if (template.defaultLayers.length > 0) {
    return template.defaultLayers.map((layer, index) => layer.id || `slot-${index + 1}`);
  }
  switch (mechanic) {
    case "reject-approve":
      return ["reject", "approve"];
    case "expectation-reality":
      return ["expectation", "reality"];
    case "escalation-ladder":
      return ["level-1", "level-2", "level-3", "level-4"];
    case "dilemma-choice":
      return ["option-a", "option-b"];
    default:
      return ["headline"];
  }
}

export function enrichTemplateMetadata(template: Template): EnrichedTemplateMetadata {
  const override = TEMPLATE_OVERRIDES[template.id] ?? TEMPLATE_OVERRIDES[template.slug];
  const mechanic = override?.mechanic ?? inferMechanic(template);
  const roles = override?.roles ?? defaultRolesForTemplate(template, mechanic);
  const captionSlots = Math.max(1, template.defaultLayers.length);
  const panelCount = override?.panelCount ?? inferPanelCount(template);
  const aspectRatio = computeAspectRatio(template.width, template.height);
  const bestFor = override?.bestFor ?? [template.description];
  const toneFit: readonly TemplateToneFit[] = override?.toneFit ?? ["deadpan", "sarcastic"];

  const difficulty: EnrichedTemplateMetadata["difficulty"] =
    captionSlots >= 4 || panelCount >= 4
      ? "multi-beat"
      : captionSlots >= 2 || panelCount >= 2
      ? "standard"
      : "quick";

  const keywordPool = [
    template.id.replace(/-/g, " "),
    template.name,
    template.category,
    mechanic.replace(/-/g, " "),
    ...template.tags,
    ...(override?.extraKeywords ?? []),
    ...bestFor,
  ];
  const keywords = uniqueStrings(
    keywordPool.flatMap((entry) => {
      const normalized = normalizeKey(entry);
      return normalized ? [normalized, ...tokenize(entry)] : [];
    })
  );

  const examples = override?.examples ?? [
    template.defaultLayers
      .map((l) => l.text)
      .filter(Boolean)
      .join(" / ") || template.name,
  ];

  return {
    templateId: template.id,
    slug: template.slug,
    name: template.name,
    category: template.category,
    mechanic,
    roles,
    captionSlots,
    panelCount,
    aspectRatio,
    bestFor,
    keywords,
    examples,
    toneFit,
    difficulty,
    tags: [...template.tags],
  };
}

export const ENRICHED_TEMPLATE_CATALOG: readonly EnrichedTemplateMetadata[] = Object.freeze(
  ALL_TEMPLATES.map((template) => Object.freeze(enrichTemplateMetadata(template)))
);

const ENRICHED_BY_ID = new Map<string, EnrichedTemplateMetadata>();
for (const entry of ENRICHED_TEMPLATE_CATALOG) {
  ENRICHED_BY_ID.set(entry.templateId, entry);
  ENRICHED_BY_ID.set(entry.slug, entry);
}

export function getEnrichedTemplateMetadata(
  templateId: string
): EnrichedTemplateMetadata | undefined {
  return ENRICHED_BY_ID.get(templateId);
}

export function listEnrichedTemplates(filter: {
  readonly mechanic?: TemplateMechanic;
  readonly category?: Template["category"];
  readonly panelCount?: number;
  readonly minSlots?: number;
  readonly maxSlots?: number;
} = {}): EnrichedTemplateMetadata[] {
  return ENRICHED_TEMPLATE_CATALOG.filter((entry) => {
    if (filter.mechanic && entry.mechanic !== filter.mechanic) return false;
    if (filter.category && entry.category !== filter.category) return false;
    if (filter.panelCount !== undefined && entry.panelCount !== filter.panelCount) {
      return false;
    }
    if (filter.minSlots !== undefined && entry.captionSlots < filter.minSlots) {
      return false;
    }
    if (filter.maxSlots !== undefined && entry.captionSlots > filter.maxSlots) {
      return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// 5. "Not This Vibe" Negative Feedback Store (PRJ-4684)
// ---------------------------------------------------------------------------

export type NegativeFeedbackReason =
  | "not-this-vibe"
  | "too-generic"
  | "wrong-tone"
  | "wrong-format"
  | "overused"
  | (string & {});

export interface NegativeFeedbackRecord {
  readonly id: string;
  readonly templateId?: string;
  readonly mechanic?: TemplateMechanic;
  readonly category?: Template["category"];
  readonly tags: readonly string[];
  readonly situationTokens: readonly string[];
  readonly reason: NegativeFeedbackReason;
  readonly strength: number;
  readonly occurredAtIso: string;
}

export interface DismissTemplateInput {
  readonly templateId?: string;
  readonly mechanic?: TemplateMechanic;
  readonly category?: Template["category"];
  readonly tags?: readonly string[];
  readonly situation?: string;
  readonly reason?: NegativeFeedbackReason;
  readonly strength?: number;
  readonly occurredAtIso?: string;
}

export interface NegativePenaltyResult {
  readonly total: number;
  readonly templatePenalty: number;
  readonly mechanicPenalty: number;
  readonly tagPenalty: number;
  readonly matchCount: number;
  readonly reasons: readonly string[];
}

export interface NegativeFeedbackStoreState {
  readonly version: 1;
  readonly records: readonly NegativeFeedbackRecord[];
}

export interface NegativeFeedbackStore {
  dismiss(input: DismissTemplateInput): NegativeFeedbackRecord;
  getPenalty(
    candidate: Pick<
      EnrichedTemplateMetadata,
      "templateId" | "mechanic" | "category" | "tags"
    >,
    context?: {
      readonly situation?: string;
      readonly nowMs?: number;
      readonly halfLifeDays?: number;
    }
  ): NegativePenaltyResult;
  isSuppressed(
    templateId: string,
    context?: {
      readonly situation?: string;
      readonly nowMs?: number;
      readonly halfLifeDays?: number;
      readonly threshold?: number;
    }
  ): boolean;
  list(): NegativeFeedbackRecord[];
  remove(id: string): boolean;
  undo(id: string): boolean;
  clear(): void;
  exportState(): NegativeFeedbackStoreState;
  importState(
    state: NegativeFeedbackStoreState,
    options?: { readonly merge?: boolean }
  ): number;
}

export function createNegativeFeedbackStore(
  initialState?: NegativeFeedbackStoreState
): NegativeFeedbackStore {
  const records = new Map<string, NegativeFeedbackRecord>();
  let sequence = 0;

  const cloneRecord = (record: NegativeFeedbackRecord): NegativeFeedbackRecord => ({
    ...record,
    tags: [...record.tags],
    situationTokens: [...record.situationTokens],
  });

  const removeById = (id: string): boolean => records.delete(id);

  const getPenalty: NegativeFeedbackStore["getPenalty"] = (
    candidate,
    context = {}
  ) => {
    const nowMs = context.nowMs ?? Date.now();
    const halfLifeDays = context.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
    const ctxTokens = new Set(context.situation ? tokenize(context.situation) : []);
    const candidateTags = new Set(candidate.tags.map((t) => t.toLowerCase()));

    let templatePenalty = 0;
    let mechanicPenalty = 0;
    let tagPenalty = 0;
    let matchCount = 0;
    const reasons: string[] = [];

    for (const record of records.values()) {
      const decay = computeDecayWeight(record.occurredAtIso, nowMs, halfLifeDays);
      if (decay < 0.01) continue;

      let situationMultiplier = 1;
      if (record.situationTokens.length > 0 && ctxTokens.size > 0) {
        let overlap = 0;
        for (const tok of record.situationTokens) {
          if (ctxTokens.has(tok)) overlap += 1;
        }
        const jaccard =
          overlap /
          (record.situationTokens.length + ctxTokens.size - overlap);
        situationMultiplier = overlap > 0 ? 1 + Math.min(0.6, jaccard * 0.9) : 0.45;
      }

      let matched = false;
      if (record.templateId && record.templateId === candidate.templateId) {
        templatePenalty += 0.42 * record.strength * decay * situationMultiplier;
        matched = true;
        reasons.push(`dismissed template (${record.reason})`);
      }

      if (record.mechanic && record.mechanic === candidate.mechanic) {
        mechanicPenalty += 0.18 * record.strength * decay * situationMultiplier;
        matched = true;
        reasons.push(`dismissed mechanic "${record.mechanic}" (${record.reason})`);
      }

      if (record.category && record.category === candidate.category && !record.mechanic) {
        mechanicPenalty += 0.1 * record.strength * decay * situationMultiplier;
        matched = true;
        reasons.push(`dismissed category "${record.category}"`);
      }

      if (record.tags.length > 0) {
        let tagHits = 0;
        for (const tag of record.tags) {
          if (candidateTags.has(tag.toLowerCase())) tagHits += 1;
        }
        if (tagHits > 0) {
          tagPenalty +=
            Math.min(0.22, (tagHits / record.tags.length) * 0.22) *
            record.strength *
            decay *
            situationMultiplier;
          matched = true;
        }
      }

      if (matched) matchCount += 1;
    }

    const boundedTemplate = Math.min(0.75, templatePenalty);
    const boundedMechanic = Math.min(0.35, mechanicPenalty);
    const boundedTag = Math.min(0.25, tagPenalty);
    const total = roundTo(
      clamp(boundedTemplate + boundedMechanic + boundedTag, 0, 1),
      4
    );

    return {
      total,
      templatePenalty: roundTo(boundedTemplate, 4),
      mechanicPenalty: roundTo(boundedMechanic, 4),
      tagPenalty: roundTo(boundedTag, 4),
      matchCount,
      reasons: uniqueStrings(reasons),
    };
  };

  const store: NegativeFeedbackStore = {
    dismiss(input) {
      sequence += 1;
      const occurredAtIso = input.occurredAtIso ?? new Date().toISOString();
      const id = `nfb_${deterministicHash(
        `${input.templateId ?? ""}:${input.mechanic ?? ""}:${occurredAtIso}:${sequence}`
      )}`;
      const record: NegativeFeedbackRecord = {
        id,
        templateId: input.templateId?.trim() || undefined,
        mechanic: input.mechanic,
        category: input.category,
        tags: uniqueStrings((input.tags ?? []).map((t) => t.toLowerCase())),
        situationTokens: input.situation ? uniqueStrings(tokenize(input.situation)) : [],
        reason: input.reason ?? "not-this-vibe",
        strength: clamp(
          typeof input.strength === "number" && Number.isFinite(input.strength)
            ? input.strength
            : 1,
          0.1,
          2
        ),
        occurredAtIso,
      };
      records.set(id, record);
      return cloneRecord(record);
    },
    getPenalty,
    isSuppressed(templateId, context = {}) {
      const meta = getEnrichedTemplateMetadata(templateId);
      const threshold = context.threshold ?? DEFAULT_SUPPRESSION_THRESHOLD;
      if (!meta) return false;
      const penalty = getPenalty(meta, context);
      return penalty.total >= threshold;
    },
    list() {
      return [...records.values()].map(cloneRecord);
    },
    remove: removeById,
    undo: removeById,
    clear() {
      records.clear();
    },
    exportState() {
      return {
        version: 1,
        records: [...records.values()].map(cloneRecord),
      };
    },
    importState(state, options = {}) {
      if (!options.merge) {
        records.clear();
      }
      let imported = 0;
      for (const raw of state.records) {
        if (!raw || typeof raw.id !== "string" || !raw.id.trim()) continue;
        records.set(raw.id, {
          ...raw,
          tags: uniqueStrings((raw.tags ?? []).map((t) => t.toLowerCase())),
          situationTokens: uniqueStrings(raw.situationTokens ?? []),
          strength: clamp(Number.isFinite(raw.strength) ? raw.strength : 1, 0.1, 2),
        });
        imported += 1;
      }
      return imported;
    },
  };

  if (initialState) {
    store.importState(initialState);
  }

  return store;
}

// ---------------------------------------------------------------------------
// 6. Similar Templates (Same-Mechanic Alternatives) (PRJ-4682)
// ---------------------------------------------------------------------------

export interface SimilarTemplateMatch {
  readonly templateId: string;
  readonly name: string;
  readonly mechanic: TemplateMechanic;
  readonly category: Template["category"];
  readonly panelCount: number;
  readonly captionSlots: number;
  readonly sameMechanic: boolean;
  readonly similarityScore: number;
  readonly reasons: readonly string[];
}

export interface FindSimilarTemplatesOptions {
  readonly limit?: number;
  readonly includeSameCategoryFallback?: boolean;
  readonly templates?: readonly Template[];
}

export function findSimilarTemplates(
  templateIdOrTemplate: string | Template,
  options: FindSimilarTemplatesOptions = {}
): SimilarTemplateMatch[] {
  const catalog = options.templates
    ? options.templates.map(enrichTemplateMetadata)
    : ENRICHED_TEMPLATE_CATALOG;

  const targetId =
    typeof templateIdOrTemplate === "string"
      ? templateIdOrTemplate
      : templateIdOrTemplate.id;
  const target =
    typeof templateIdOrTemplate === "string"
      ? catalog.find((t) => t.templateId === targetId || t.slug === targetId) ??
        getEnrichedTemplateMetadata(targetId)
      : enrichTemplateMetadata(templateIdOrTemplate);

  if (!target) return [];

  const limit = Math.max(0, options.limit ?? 4);
  if (limit === 0) return [];

  const targetTags = new Set(target.tags.map((t) => t.toLowerCase()));
  const targetKeywords = new Set(target.keywords);

  const scored: SimilarTemplateMatch[] = [];

  for (const candidate of catalog) {
    if (candidate.templateId === target.templateId) continue;

    const sameMechanic = candidate.mechanic === target.mechanic;
    const sameCategory = candidate.category === target.category;

    if (!sameMechanic && !(options.includeSameCategoryFallback && sameCategory)) {
      continue;
    }

    const reasons: string[] = [];
    let score = sameMechanic ? 0.55 : 0.25;
    if (sameMechanic) {
      reasons.push(`same mechanic (${candidate.mechanic})`);
    } else {
      reasons.push(`same category (${candidate.category})`);
    }

    if (candidate.panelCount === target.panelCount) {
      score += 0.15;
      reasons.push(`same panel count (${candidate.panelCount})`);
    } else {
      const panelDiff = Math.abs(candidate.panelCount - target.panelCount);
      score += Math.max(0, 0.1 - panelDiff * 0.03);
    }

    if (candidate.captionSlots === target.captionSlots) {
      score += 0.12;
      reasons.push(`same caption slots (${candidate.captionSlots})`);
    }

    if (sameCategory) {
      score += 0.08;
    }

    let tagOverlap = 0;
    for (const tag of candidate.tags) {
      if (targetTags.has(tag.toLowerCase())) tagOverlap += 1;
    }
    if (tagOverlap > 0) {
      score += Math.min(0.1, tagOverlap * 0.04);
    }

    let kwOverlap = 0;
    for (const kw of candidate.keywords) {
      if (targetKeywords.has(kw)) kwOverlap += 1;
    }
    if (kwOverlap > 0) {
      score += Math.min(0.08, kwOverlap * 0.01);
    }

    scored.push({
      templateId: candidate.templateId,
      name: candidate.name,
      mechanic: candidate.mechanic,
      category: candidate.category,
      panelCount: candidate.panelCount,
      captionSlots: candidate.captionSlots,
      sameMechanic,
      similarityScore: roundTo(clamp(score, 0, 1), 4),
      reasons,
    });
  }

  scored.sort((a, b) => {
    if (a.sameMechanic !== b.sameMechanic) return a.sameMechanic ? -1 : 1;
    if (b.similarityScore !== a.similarityScore) {
      return b.similarityScore - a.similarityScore;
    }
    return a.templateId.localeCompare(b.templateId);
  });

  return scored.slice(0, limit);
}

// ---------------------------------------------------------------------------
// 7. Situation -> Template Suggester & Fallback Base Proposal (PRJ-4681..4683)
// ---------------------------------------------------------------------------

export interface TemplateTrendingSignal {
  readonly templateId: string;
  /** Raw boost weight (e.g. 0..1). Bounded after decay by `maxTrendingBoost`. */
  readonly score: number;
  readonly occurredAtIso: string;
  readonly label?: string;
}

export interface SuggestTemplatesInput {
  readonly situation: string;
  readonly panelCount?: number;
  readonly captionSlots?: number;
  readonly minCaptionSlots?: number;
  readonly maxCaptionSlots?: number;
  readonly strictSlotMatch?: boolean;
  readonly preferredCategory?: Template["category"];
  readonly preferredMechanic?: TemplateMechanic;
  readonly limit?: number;
  readonly similarLimit?: number;
  readonly nowMs?: number;
  readonly halfLifeDays?: number;
  readonly maxTrendingBoost?: number;
  readonly lowConfidenceThreshold?: number;
  readonly trendingSignals?: readonly TemplateTrendingSignal[];
  readonly negativeFeedback?: NegativeFeedbackStore;
  readonly abTracker?: CaptionAbTracker;
  readonly runningGagMemory?: RunningGagMemoryStore;
  readonly runningGagScope?: string;
  readonly excludeTemplateIds?: readonly string[];
  readonly templates?: readonly Template[];
}

export interface TemplateSuggestionScoreBreakdown {
  readonly lexicalScore: number;
  readonly intentScore: number;
  readonly panelFitScore: number;
  readonly trendingBoost: number;
  readonly abQualityBoost: number;
  readonly negativePenalty: number;
  readonly totalScore: number;
}

export interface TemplateSlotHint {
  readonly index: number;
  readonly layerId: string;
  readonly role: string;
  readonly hint: string;
}

export interface TemplateSuggestion {
  readonly templateId: string;
  readonly name: string;
  readonly category: Template["category"];
  readonly mechanic: TemplateMechanic;
  readonly panelCount: number;
  readonly captionSlots: number;
  readonly confidence: number;
  readonly score: TemplateSuggestionScoreBreakdown;
  readonly reasons: readonly string[];
  readonly metadata: EnrichedTemplateMetadata;
  readonly slotHints: readonly TemplateSlotHint[];
  readonly similarTemplates: readonly SimilarTemplateMatch[];
}

export interface GeneratedBaseProposal {
  readonly title: string;
  readonly recommendedLayout: PanelLayoutId;
  readonly suggestedMechanic: TemplateMechanic;
  readonly suggestedCategory: Template["category"];
  readonly width: number;
  readonly height: number;
  readonly panelCount: number;
  readonly captionSlots: readonly {
    readonly index: number;
    readonly role: string;
    readonly placeholder: string;
  }[];
  readonly visualPrompt: string;
  readonly reason: string;
  readonly provenance: typeof AI_SUGGESTER_PROVENANCE;
  readonly estimatedCostUsd: typeof AI_SUGGESTER_COST_USD;
}

export interface SuggestTemplatesResult {
  readonly situation: string;
  readonly suggestions: readonly TemplateSuggestion[];
  readonly topConfidence: number;
  readonly lowConfidence: boolean;
  readonly fallbackProposal: GeneratedBaseProposal | null;
  readonly relevantGags: readonly RunningGagMatch[];
  readonly suppressedTemplateIds: readonly string[];
  readonly provenance: typeof AI_SUGGESTER_PROVENANCE;
  readonly estimatedCostUsd: typeof AI_SUGGESTER_COST_USD;
}

interface IntentPatternRule {
  readonly pattern: RegExp;
  readonly mechanic?: TemplateMechanic;
  readonly category?: Template["category"];
  readonly boost: number;
  readonly label: string;
}

const INTENT_RULES: readonly IntentPatternRule[] = [
  {
    pattern: /\b(instead of|prefer|skip|reject|approve|nah|yeah|better than|upgrade from|over)\b/i,
    mechanic: "reject-approve",
    category: "comparison",
    boost: 0.34,
    label: "rejection/approval contrast",
  },
  {
    pattern: /\b(expectation|reality|vs\.?|versus|before.+after|plan.+outcome|promise.+actual)\b/i,
    mechanic: "expectation-reality",
    category: "comparison",
    boost: 0.34,
    label: "expectation vs reality contrast",
  },
  {
    pattern: /\b(dilemma|can'?t decide|two options|hard choice|either.+or|tradeoff|buttons?|torn between|procrastinat|distract)\b/i,
    mechanic: "dilemma-choice",
    category: "choice",
    boost: 0.34,
    label: "dilemma / choice framing",
  },
  {
    pattern: /\b(escalat\w*|level\s*\d|stage\s*\d|step\s*\d|galaxy|increasingly|tier\s*\d|iceberg|rabbit hole|curve|loop|repeat|again and again)\b/i,
    mechanic: "escalation-ladder",
    category: "escalation",
    boost: 0.34,
    label: "escalating progression",
  },
  {
    pattern: /\b(hot take|unpopular opinion|controversial|change my mind|bold claim|always has been|pov:?)\b/i,
    mechanic: "statement-card",
    category: "statement",
    boost: 0.32,
    label: "statement / POV hook",
  },
  {
    pattern: /\b(breaking|news|alert|announcement|urgent|press release|thumbnail|headline)\b/i,
    mechanic: "news-broadcast",
    category: "statement",
    boost: 0.34,
    label: "broadcast / news framing",
  },
  {
    pattern: /\b(group chat|texted|text message|dm|imessage|left on read|reply|screenshot)\b/i,
    mechanic: "chat-thread",
    boost: 0.38,
    label: "chat / DM thread format",
  },
  {
    pattern: /\b(red flag|green flag|dating|pros and cons|warning signs|checklist)\b/i,
    mechanic: "checklist-flags",
    category: "comparison",
    boost: 0.38,
    label: "green/red flag comparison",
  },
  {
    pattern: /\b(tier list|rank|ranking|s[- ]?tier|best to worst|top \d)\b/i,
    mechanic: "ranking-tier",
    category: "comparison",
    boost: 0.38,
    label: "ranking / tier structure",
  },
  {
    pattern: /\b(venn|overlap|both.+share|same energy|intersect)\b/i,
    mechanic: "diagram-overlap",
    category: "comparison",
    boost: 0.38,
    label: "diagram overlap joke",
  },
  {
    pattern: /\b(matrix|quadrant|2x2|alignment|lawful|chaotic|axes|axis)\b/i,
    mechanic: "alignment-matrix",
    category: "comparison",
    boost: 0.38,
    label: "2x2 alignment matrix",
  },
  {
    pattern: /\b(rating|review|out of 10|\/10|stars|verdict|score)\b/i,
    mechanic: "verdict-rating",
    category: "comparison",
    boost: 0.36,
    label: "review / verdict rating",
  },
  {
    pattern: /\b(bracket|tournament|showdown|head[- ]to[- ]head|matchup|champion|vote)\b/i,
    mechanic: "bracket-versus",
    category: "choice",
    boost: 0.38,
    label: "tournament bracket matchup",
  },
  {
    pattern: /\b(comic|storyboard|4[- ]panel|four[- ]panel|panel \d|skit|mini story)\b/i,
    mechanic: "storyboard-comic",
    category: "escalation",
    boost: 0.36,
    label: "multi-panel comic story",
  },
  {
    pattern: /\b(starter pack|moodboard|collage|bingo|sticker pack)\b/i,
    mechanic: "collection-grid",
    category: "classic",
    boost: 0.36,
    label: "collection / grid format",
  },
  {
    pattern: /\b(boss|hp|health bar|achievement|unlocked|patch notes|changelog|receipt|invoice|calendar|weather|wanted|bounty|stats|soundboard)\b/i,
    mechanic: "ui-parody",
    boost: 0.36,
    label: "UI parody layout",
  },
  {
    pattern: /\b(emoji|kaomoji|emoticon|wordless)\b/i,
    mechanic: "emoji-sequence",
    boost: 0.4,
    label: "emoji sequence format",
  },
  {
    pattern: /\b(panic|fire|outage|everything is fine|denial|stare|deadpan|reaction|crowd)\b/i,
    mechanic: "reaction-frame",
    category: "classic",
    boost: 0.28,
    label: "reaction frame mood",
  },
];

function choosePanelLayoutForCount(panelCount: number): PanelLayoutId {
  if (panelCount >= 6) return "six-grid";
  if (panelCount >= 4) return "four-grid";
  if (panelCount === 3) return "three-strip";
  if (panelCount === 2) return "two-panel-vertical";
  return "two-panel-horizontal";
}

function buildFallbackProposal(
  situation: string,
  panelCountHint: number | undefined,
  captionSlotsHint: number | undefined,
  topConfidence: number,
  reasonNote: string
): GeneratedBaseProposal {
  const cleaned = normalizeText(situation);
  const tokens = tokenize(cleaned);
  const inferredPanels =
    panelCountHint ??
    (captionSlotsHint && captionSlotsHint >= 4
      ? 4
      : captionSlotsHint === 3
      ? 3
      : 2);
  const safePanels = clamp(Math.round(inferredPanels), 2, 6);
  const recommendedLayout = choosePanelLayoutForCount(safePanels);

  const isEscalation = /\b(escalat|step|stage|level|story|arc|progress)\b/i.test(
    cleaned
  );
  const isChoice = /\b(choose|choice|either|or|dilemma|pick)\b/i.test(cleaned);
  const suggestedMechanic: TemplateMechanic = isEscalation
    ? "escalation-ladder"
    : isChoice
    ? "dilemma-choice"
    : safePanels >= 4
    ? "storyboard-comic"
    : "expectation-reality";
  const suggestedCategory: Template["category"] =
    suggestedMechanic === "escalation-ladder" ||
    suggestedMechanic === "storyboard-comic"
      ? "escalation"
      : suggestedMechanic === "dilemma-choice"
      ? "choice"
      : "comparison";

  const roleNames =
    suggestedMechanic === "expectation-reality"
      ? ["expectation", "reality"]
      : suggestedMechanic === "dilemma-choice"
      ? ["option-a", "option-b", "reaction"]
      : Array.from({ length: safePanels }, (_, i) => `beat-${i + 1}`);

  const slotCount = clamp(captionSlotsHint ?? roleNames.length, 1, 6);
  const captionSlots = Array.from({ length: slotCount }, (_, i) => {
    const role = roleNames[i] ?? `slot-${i + 1}`;
    return {
      index: i,
      role,
      placeholder: `[${role.toUpperCase()}] ${
        i === 0 ? "Set up the situation" : i === slotCount - 1 ? "Land the twist" : "Escalate the beat"
      }`,
    };
  });

  const subjectHint =
    tokens.slice(0, 6).join(" ") || "everyday relatable scenario";
  const width = recommendedLayout === "three-strip" || recommendedLayout === "six-grid" ? 1280 : 1080;
  const height = recommendedLayout === "two-panel-vertical" ? 1350 : recommendedLayout === "three-strip" || recommendedLayout === "six-grid" ? 720 : 1080;

  return {
    title: cleaned
      ? `Custom Base: ${cleaned.slice(0, 48)}${cleaned.length > 48 ? "…" : ""}`
      : "Custom Multi-Panel Base",
    recommendedLayout,
    suggestedMechanic,
    suggestedCategory,
    width,
    height,
    panelCount: safePanels,
    captionSlots,
    visualPrompt: `Original minimalist vector illustration (${recommendedLayout}, zero copyrighted characters) depicting: ${subjectHint}. Clean bold outlines, high-contrast neutral background panels ready for meme caption overlays.`,
    reason: `${reasonNote} (top confidence ${roundTo(topConfidence, 2)}).`,
    provenance: AI_SUGGESTER_PROVENANCE,
    estimatedCostUsd: AI_SUGGESTER_COST_USD,
  };
}

export function suggestTemplatesForSituation(
  input: SuggestTemplatesInput
): SuggestTemplatesResult {
  const situation = normalizeText(input.situation);
  const situationLower = situation.toLowerCase();
  const situationTokens = uniqueStrings(tokenize(situation));
  const limit = Math.max(0, input.limit ?? 5);
  const similarLimit = Math.max(0, input.similarLimit ?? 3);
  const nowMs = input.nowMs ?? Date.now();
  const halfLifeDays = input.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
  const maxTrendingBoost = Math.max(
    0,
    input.maxTrendingBoost ?? DEFAULT_MAX_TRENDING_BOOST
  );
  const lowConfidenceThreshold = clamp(
    input.lowConfidenceThreshold ?? DEFAULT_LOW_CONFIDENCE_THRESHOLD,
    0,
    1
  );
  const excludedIds = new Set(input.excludeTemplateIds ?? []);

  const templates = input.templates ?? ALL_TEMPLATES;
  const templateMap = new Map<string, Template>();
  for (const tpl of templates) {
    templateMap.set(tpl.id, tpl);
  }

  // Build bounded exponential-decay trending map
  const trendingBoostByTemplate = new Map<string, { boost: number; label?: string }>();
  for (const signal of input.trendingSignals ?? []) {
    if (!Number.isFinite(signal.score) || signal.score <= 0) continue;
    const decay = computeDecayWeight(signal.occurredAtIso, nowMs, halfLifeDays);
    const contribution = signal.score * decay;
    const prev = trendingBoostByTemplate.get(signal.templateId);
    trendingBoostByTemplate.set(signal.templateId, {
      boost: (prev?.boost ?? 0) + contribution,
      label: signal.label ?? prev?.label,
    });
  }

  // Detect linguistic intents in the situation description
  const activeIntents = INTENT_RULES.filter((rule) =>
    rule.pattern.test(situation)
  );

  // Check relevant running gags when memory store is provided
  const relevantGags = input.runningGagMemory
    ? input.runningGagMemory.findRelevant(situation, {
        scope: input.runningGagScope,
        limit: 3,
        nowMs,
      })
    : [];

  const suppressedTemplateIds: string[] = [];
  const ranked: Array<{
    meta: EnrichedTemplateMetadata;
    score: TemplateSuggestionScoreBreakdown;
    reasons: string[];
    confidence: number;
  }> = [];

  for (const tpl of templates) {
    if (excludedIds.has(tpl.id) || excludedIds.has(tpl.slug)) continue;

    const meta = enrichTemplateMetadata(tpl);

    // Optional strict panel / slot filtering
    if (input.strictSlotMatch) {
      if (
        input.panelCount !== undefined &&
        meta.panelCount !== input.panelCount
      ) {
        continue;
      }
      if (
        input.captionSlots !== undefined &&
        meta.captionSlots !== input.captionSlots
      ) {
        continue;
      }
    }
    if (
      input.minCaptionSlots !== undefined &&
      meta.captionSlots < input.minCaptionSlots
    ) {
      continue;
    }
    if (
      input.maxCaptionSlots !== undefined &&
      meta.captionSlots > input.maxCaptionSlots
    ) {
      continue;
    }

    // Check negative feedback ("not this vibe")
    const negPenalty = input.negativeFeedback
      ? input.negativeFeedback.getPenalty(meta, {
          situation,
          nowMs,
          halfLifeDays,
        })
      : {
          total: 0,
          templatePenalty: 0,
          mechanicPenalty: 0,
          tagPenalty: 0,
          matchCount: 0,
          reasons: [],
        };

    if (negPenalty.total >= DEFAULT_SUPPRESSION_THRESHOLD) {
      suppressedTemplateIds.push(meta.templateId);
      continue;
    }

    const reasons: string[] = [];

    // 1. Lexical match against enriched metadata (template-specific signals weighted higher than generic mechanic name)
    const matchedKeywords: string[] = [];
    const primaryTokens = new Set(
      uniqueStrings([
        ...tokenize(meta.name),
        ...meta.tags.flatMap((t) => tokenize(t)),
        ...meta.bestFor.flatMap((b) => tokenize(b)),
      ]).flatMap((t) => [t, stemToken(t)])
    );
    const secondaryTokens = new Set(
      meta.keywords.flatMap((k) => [k, stemToken(k)])
    );
    const primaryBlob = normalizeKey(
      `${meta.name} ${meta.bestFor.join(" ")} ${meta.tags.join(" ")} ${meta.examples.join(" ")}`
    );
    const secondaryBlob = normalizeKey(tpl.description);

    let lexicalPoints = 0;
    for (const token of situationTokens) {
      const stem = stemToken(token);
      if (primaryTokens.has(token) || primaryTokens.has(stem)) {
        lexicalPoints += 1.25;
        if (matchedKeywords.length < 4) matchedKeywords.push(token);
      } else if (secondaryTokens.has(token) || secondaryTokens.has(stem)) {
        lexicalPoints += 0.6;
        if (matchedKeywords.length < 4) matchedKeywords.push(token);
      } else if (secondaryBlob.includes(token)) {
        lexicalPoints += 0.35;
        if (matchedKeywords.length < 4) matchedKeywords.push(token);
      }
    }

    let lexicalScore =
      situationTokens.length > 0
        ? (lexicalPoints / Math.sqrt(situationTokens.length + 1)) * 0.35
        : 0;

    // Bonus for exact phrase match against name / bestFor / examples
    if (situationLower && primaryBlob.includes(situationLower)) {
      lexicalScore += 0.25;
    } else if (meta.name && situationLower.includes(normalizeKey(meta.name))) {
      lexicalScore += 0.2;
    }
    lexicalScore = clamp(lexicalScore, 0, 0.55);
    if (matchedKeywords.length > 0) {
      reasons.push(`matches keywords: ${matchedKeywords.join(", ")}`);
    }

    // 2. Intent / mechanic match
    let intentScore = 0;
    for (const intent of activeIntents) {
      if (intent.mechanic && meta.mechanic === intent.mechanic) {
        intentScore = Math.max(intentScore, intent.boost);
        reasons.push(`fits ${intent.label}`);
      } else if (intent.category && meta.category === intent.category) {
        intentScore = Math.max(intentScore, intent.boost * 0.55);
      }
    }
    if (input.preferredMechanic && meta.mechanic === input.preferredMechanic) {
      intentScore = Math.max(intentScore, 0.4);
      reasons.push(`matches preferred mechanic (${input.preferredMechanic})`);
    }
    if (input.preferredCategory && meta.category === input.preferredCategory) {
      intentScore += 0.14;
      reasons.push(`matches preferred category (${input.preferredCategory})`);
    }
    intentScore = clamp(intentScore, 0, 0.55);

    // 3. Panel count & caption slot fit
    let panelFitScore = 0;
    if (input.panelCount !== undefined) {
      const diff = Math.abs(meta.panelCount - input.panelCount);
      if (diff === 0) {
        panelFitScore += 0.22;
        reasons.push(`exact ${meta.panelCount}-panel layout`);
      } else if (diff === 1) {
        panelFitScore += 0.06;
      } else {
        panelFitScore -= Math.min(0.28, diff * 0.09);
      }
    }
    if (input.captionSlots !== undefined) {
      const diff = Math.abs(meta.captionSlots - input.captionSlots);
      if (diff === 0) {
        panelFitScore += 0.2;
        reasons.push(`exact ${meta.captionSlots} caption slots`);
      } else if (diff === 1) {
        panelFitScore += 0.05;
      } else {
        panelFitScore -= Math.min(0.25, diff * 0.08);
      }
    }
    panelFitScore = clamp(panelFitScore, -0.35, 0.4);

    // 4. Bounded exponential-decay trending / freshness boost
    const trendingEntry = trendingBoostByTemplate.get(meta.templateId);
    const trendingBoost = trendingEntry
      ? clamp(trendingEntry.boost, 0, maxTrendingBoost)
      : 0;
    if (trendingBoost > 0.02) {
      reasons.push(
        trendingEntry?.label
          ? `trending: ${trendingEntry.label}`
          : "recent trending boost"
      );
    }

    // 5. Optional A/B pick-rate quality boost
    let abQualityBoost = 0;
    if (input.abTracker) {
      const multiplier = input.abTracker.getTemplateQualitySignal(meta.templateId);
      abQualityBoost = clamp((multiplier - 1) * 0.3, -0.1, 0.14);
      if (abQualityBoost > 0.02) {
        reasons.push("strong A/B pick-rate");
      }
    }

    // 6. Negative feedback deduction
    if (negPenalty.total > 0 && negPenalty.reasons.length > 0) {
      reasons.push(`downranked: ${negPenalty.reasons[0]}`);
    }

    const rawTotal =
      lexicalScore +
      intentScore +
      panelFitScore +
      trendingBoost +
      abQualityBoost -
      negPenalty.total;
    const totalScore = roundTo(clamp(rawTotal, -1, 1.5), 4);

    // Confidence reflects genuine semantic/structural fit (capped 0..1).
    // Panel/slot fit alone cannot trigger high confidence when there is zero semantic signal.
    const semanticSignal = lexicalScore + intentScore;
    const structuralContribution =
      semanticSignal > 0.05
        ? Math.max(0, panelFitScore)
        : Math.max(0, panelFitScore) * 0.35;
    const confidence = roundTo(
      clamp((semanticSignal + structuralContribution) * 1.15 - negPenalty.total * 0.5, 0, 1),
      4
    );

    ranked.push({
      meta,
      score: {
        lexicalScore: roundTo(lexicalScore, 4),
        intentScore: roundTo(intentScore, 4),
        panelFitScore: roundTo(panelFitScore, 4),
        trendingBoost: roundTo(trendingBoost, 4),
        abQualityBoost: roundTo(abQualityBoost, 4),
        negativePenalty: roundTo(negPenalty.total, 4),
        totalScore,
      },
      reasons: uniqueStrings(reasons),
      confidence,
    });
  }

  ranked.sort((a, b) => {
    if (b.score.totalScore !== a.score.totalScore) {
      return b.score.totalScore - a.score.totalScore;
    }
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.meta.templateId.localeCompare(b.meta.templateId);
  });

  const selected = ranked.slice(0, limit).map((item) => {
    const tpl = templateMap.get(item.meta.templateId);
    const slotHints: TemplateSlotHint[] = (tpl?.defaultLayers ?? []).map(
      (layer, index) => ({
        index,
        layerId: layer.id,
        role: item.meta.roles[index] ?? layer.id ?? `slot-${index + 1}`,
        hint: layer.text || item.meta.bestFor[0] || "Enter caption",
      })
    );

    return {
      templateId: item.meta.templateId,
      name: item.meta.name,
      category: item.meta.category,
      mechanic: item.meta.mechanic,
      panelCount: item.meta.panelCount,
      captionSlots: item.meta.captionSlots,
      confidence: item.confidence,
      score: item.score,
      reasons: item.reasons,
      metadata: item.meta,
      slotHints,
      similarTemplates: findSimilarTemplates(item.meta.templateId, {
        limit: similarLimit,
        templates,
      }),
    };
  });

  const topConfidence = selected.length > 0 ? selected[0]!.confidence : 0;
  const lowConfidence =
    selected.length === 0 || topConfidence < lowConfidenceThreshold;

  const fallbackProposal = lowConfidence
    ? buildFallbackProposal(
        situation,
        input.panelCount,
        input.captionSlots,
        topConfidence,
        selected.length === 0
          ? "No templates matched the requested constraints"
          : "No catalog template matched this situation with high confidence"
      )
    : null;

  return {
    situation,
    suggestions: selected,
    topConfidence,
    lowConfidence,
    fallbackProposal,
    relevantGags,
    suppressedTemplateIds,
    provenance: AI_SUGGESTER_PROVENANCE,
    estimatedCostUsd: AI_SUGGESTER_COST_USD,
  };
}
