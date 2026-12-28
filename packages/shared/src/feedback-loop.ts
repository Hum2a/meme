const MS_PER_DAY = 86_400_000;
const DEFAULT_MAX_DELTA = 0.35;
const DEFAULT_HALF_LIFE_DAYS = 14;

export interface FeedbackRankingEvent {
  templateId: string;
  delta: number;
  occurredAtIso: string;
}

export interface DecayingFeedbackOptions {
  maxDelta?: number;
  halfLifeDays?: number;
  nowMs?: number;
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Applies bounded, exponentially decaying feedback adjustments to base template ranking scores.
 * Total delta per template is clamped to [-maxDelta, +maxDelta] so a single outlier cannot hijack ranking.
 */
export function applyDecayingFeedbackToRanking(
  baseScores: Readonly<Record<string, number>>,
  feedbackEvents: readonly FeedbackRankingEvent[],
  options: DecayingFeedbackOptions = {}
): Record<string, number> {
  const maxDelta = Math.max(0, options.maxDelta ?? DEFAULT_MAX_DELTA);
  const halfLifeDays = options.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
  const nowMs = options.nowMs ?? Date.now();

  const accumulatedDeltas = new Map<string, number>();

  for (const event of feedbackEvents) {
    if (!(event.templateId in baseScores)) continue;
    if (!Number.isFinite(event.delta)) continue;

    const eventMs = Date.parse(event.occurredAtIso);
    const ageDays = Number.isFinite(eventMs)
      ? Math.max(0, (nowMs - eventMs) / MS_PER_DAY)
      : 0;
    const decayWeight =
      halfLifeDays > 0 ? Math.pow(0.5, ageDays / halfLifeDays) : 1;

    const prev = accumulatedDeltas.get(event.templateId) ?? 0;
    accumulatedDeltas.set(event.templateId, prev + event.delta * decayWeight);
  }

  const adjusted: Record<string, number> = {};
  for (const [templateId, baseScore] of Object.entries(baseScores)) {
    const rawDelta = accumulatedDeltas.get(templateId) ?? 0;
    const clampedDelta = Math.max(-maxDelta, Math.min(maxDelta, rawDelta));
    adjusted[templateId] = roundTo(baseScore + clampedDelta, 6);
  }

  return adjusted;
}

export type CaptionLengthBand = "short" | "medium" | "long";

export interface CaptionWinnerExample {
  tone: string;
  mode: string;
  lengthChars: number;
  engagementScore: number;
}

export interface CaptionWinnerWeights {
  byTone: Record<string, number>;
  byMode: Record<string, number>;
  byLengthBand: Partial<Record<CaptionLengthBand, number>>;
  idealLengthBand: CaptionLengthBand | null;
  sampleCount: number;
}

function classifyLengthBand(lengthChars: number): CaptionLengthBand {
  if (lengthChars < 120) return "short";
  if (lengthChars <= 280) return "medium";
  return "long";
}

function normalizeGroupAverages(
  groups: Map<string, { sum: number; count: number }>
): Record<string, number> {
  if (groups.size === 0) return {};

  const averages = new Map<string, number>();
  let totalAvg = 0;

  for (const [key, { sum, count }] of groups.entries()) {
    const avg = count > 0 ? Math.max(0, sum / count) : 0;
    averages.set(key, avg);
    totalAvg += avg;
  }

  const weights: Record<string, number> = {};
  for (const [key, avg] of averages.entries()) {
    weights[key] = totalAvg > 0 ? roundTo(avg / totalAvg, 6) : 0;
  }

  return weights;
}

/**
 * Computes normalized average engagement weights per tone, per mode, and per caption length band,
 * along with the highest-performing ideal length band.
 */
export function buildCaptionWinnerWeights(
  examples: readonly CaptionWinnerExample[]
): CaptionWinnerWeights {
  const toneGroups = new Map<string, { sum: number; count: number }>();
  const modeGroups = new Map<string, { sum: number; count: number }>();
  const lengthGroups = new Map<string, { sum: number; count: number }>();

  let sampleCount = 0;

  const addSample = (
    map: Map<string, { sum: number; count: number }>,
    key: string,
    score: number
  ) => {
    const entry = map.get(key);
    if (entry) {
      entry.sum += score;
      entry.count += 1;
    } else {
      map.set(key, { sum: score, count: 1 });
    }
  };

  for (const example of examples) {
    if (!Number.isFinite(example.engagementScore)) continue;
    const tone = example.tone.trim();
    const mode = example.mode.trim();
    if (!tone || !mode) continue;

    const band = classifyLengthBand(example.lengthChars);
    addSample(toneGroups, tone, example.engagementScore);
    addSample(modeGroups, mode, example.engagementScore);
    addSample(lengthGroups, band, example.engagementScore);
    sampleCount += 1;
  }

  const byTone = normalizeGroupAverages(toneGroups);
  const byMode = normalizeGroupAverages(modeGroups);
  const byLengthBand = normalizeGroupAverages(lengthGroups) as Partial<
    Record<CaptionLengthBand, number>
  >;

  let idealLengthBand: CaptionLengthBand | null = null;
  let bestBandWeight = 0;
  for (const band of ["short", "medium", "long"] as const) {
    const weight = byLengthBand[band] ?? 0;
    if (weight > bestBandWeight) {
      bestBandWeight = weight;
      idealLengthBand = band;
    }
  }

  return {
    byTone,
    byMode,
    byLengthBand,
    idealLengthBand,
    sampleCount,
  };
}

export interface AudienceSnapshotInput {
  date: string;
  followers: number;
  ageBandCounts?: Record<string, number>;
  topRegions?: readonly string[];
}

export interface AudienceSnapshotSummary {
  snapshotCount: number;
  startDate: string | null;
  endDate: string | null;
  startFollowers: number;
  endFollowers: number;
  netFollowerDelta: number;
  growthRatePct: number;
  ageBandShares: Record<string, number>;
  topRegions: string[];
}

/**
 * Summarizes audience snapshots using aggregate-only counts and shares.
 * Explicitly picks only aggregate fields so any stray PII properties are never retained or returned.
 */
export function summarizeAudienceSnapshot(
  snapshots: readonly AudienceSnapshotInput[]
): AudienceSnapshotSummary {
  if (snapshots.length === 0) {
    return {
      snapshotCount: 0,
      startDate: null,
      endDate: null,
      startFollowers: 0,
      endFollowers: 0,
      netFollowerDelta: 0,
      growthRatePct: 0,
      ageBandShares: {},
      topRegions: [],
    };
  }

  const sanitized = snapshots
    .map((s) => ({
      date: s.date,
      followers: Number.isFinite(s.followers) ? Math.max(0, s.followers) : 0,
      ageBandCounts: s.ageBandCounts,
      topRegions: s.topRegions,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const first = sanitized[0];
  const last = sanitized[sanitized.length - 1];
  const netFollowerDelta = last.followers - first.followers;
  const growthRatePct =
    first.followers > 0
      ? roundTo((netFollowerDelta / first.followers) * 100, 2)
      : 0;

  let ageBandShares: Record<string, number> = {};
  for (let i = sanitized.length - 1; i >= 0; i -= 1) {
    const counts = sanitized[i].ageBandCounts;
    if (!counts) continue;
    const entries = Object.entries(counts).filter(
      ([band, value]) => band.trim().length > 0 && Number.isFinite(value) && value >= 0
    );
    const total = entries.reduce((sum, [, value]) => sum + value, 0);
    if (total > 0) {
      ageBandShares = {};
      for (const [band, value] of entries) {
        ageBandShares[band] = roundTo(value / total, 4);
      }
      break;
    }
  }

  let topRegions: string[] = [];
  for (let i = sanitized.length - 1; i >= 0; i -= 1) {
    const regions = sanitized[i].topRegions;
    if (!regions || regions.length === 0) continue;
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const region of regions) {
      const cleaned = region.trim();
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      deduped.push(cleaned);
    }
    if (deduped.length > 0) {
      topRegions = deduped;
      break;
    }
  }

  return {
    snapshotCount: sanitized.length,
    startDate: first.date,
    endDate: last.date,
    startFollowers: first.followers,
    endFollowers: last.followers,
    netFollowerDelta,
    growthRatePct,
    ageBandShares,
    topRegions,
  };
}

export interface WeeklyDigestTopPost {
  title: string;
  templateId?: string;
  engagementScore?: number;
  views?: number;
  saves?: number;
  shares?: number;
}

export interface BuildWeeklyGrowthDigestInput {
  periodLabel: string;
  topPosts: readonly WeeklyDigestTopPost[];
  queuedCount: number;
  suggestedExperiment: string;
}

export interface WeeklyGrowthDigest {
  periodLabel: string;
  summary: string;
  topPosts: WeeklyDigestTopPost[];
  queuedCount: number;
  suggestedExperiment: string;
  markdown: string;
}

/**
 * Builds a structured and markdown-formatted weekly growth report digest.
 */
export function buildWeeklyGrowthDigest(
  input: BuildWeeklyGrowthDigestInput
): WeeklyGrowthDigest {
  const periodLabel = input.periodLabel.trim();
  const queuedCount = Math.max(0, Math.floor(input.queuedCount));
  const suggestedExperiment = input.suggestedExperiment.trim();
  const topPosts = input.topPosts.map((post) => ({ ...post }));

  const summary =
    topPosts.length > 0
      ? `${periodLabel}: ${topPosts.length} top post(s) highlighted, ${queuedCount} post(s) queued, next experiment: ${suggestedExperiment}.`
      : `${periodLabel}: No top posts recorded yet, ${queuedCount} post(s) queued, next experiment: ${suggestedExperiment}.`;

  const topPostsLines =
    topPosts.length > 0
      ? topPosts.map((post, idx) => {
          const parts = [`${idx + 1}. **${post.title}**`];
          if (post.templateId) parts.push(`template: \`${post.templateId}\``);
          if (post.engagementScore !== undefined) {
            parts.push(`score: ${roundTo(post.engagementScore, 4)}`);
          }
          if (post.views !== undefined) parts.push(`views: ${post.views}`);
          if (post.saves !== undefined) parts.push(`saves: ${post.saves}`);
          if (post.shares !== undefined) parts.push(`shares: ${post.shares}`);
          return parts.join(" — ");
        })
      : ["- No posts recorded for this period."];

  const markdown = [
    `# Weekly Growth Digest — ${periodLabel}`,
    "",
    summary,
    "",
    "## Top Posts",
    ...topPostsLines,
    "",
    "## Queue Status",
    `${queuedCount} post(s) queued for upcoming slots.`,
    "",
    "## Suggested Experiment",
    suggestedExperiment,
  ].join("\n");

  return {
    periodLabel,
    summary,
    topPosts,
    queuedCount,
    suggestedExperiment,
    markdown,
  };
}
