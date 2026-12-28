/**
 * Launch analytics funnel stages and conversion metric helpers.
 *
 * Covers:
 * - PRJ-5256: Core launch funnel metrics, step-over-step conversion,
 *   overall conversion, and biggest drop-off detection.
 */

export const FUNNEL_STAGES = [
  "visit",
  "template_selected",
  "text_edited",
  "exported",
  "shared_or_saved",
] as const;

export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export type FunnelCounts = Partial<Record<FunnelStage, number>>;

export interface FunnelStageMetrics {
  stage: FunnelStage;
  count: number;
  stepConversionPct: number;
  overallConversionPct: number;
  dropOffCount: number;
  dropOffPct: number;
}

export interface FunnelMetrics {
  stages: FunnelStageMetrics[];
  overallConversionPct: number;
  totalVisits: number;
  totalCompleted: number;
  biggestDropOffStage: FunnelStage | null;
}

function normalizeCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

/**
 * Compute per-stage counts, step-over-step conversion percentages, overall
 * conversion percentage, and the biggest drop-off stage for the launch funnel.
 *
 * Zero-count divisions are guarded cleanly and return `0` for percentages.
 * `biggestDropOffStage` is `null` when there are no positive drop-offs.
 */
export function computeFunnelMetrics(counts: FunnelCounts): FunnelMetrics {
  const normalizedCounts = FUNNEL_STAGES.map((stage) =>
    normalizeCount(counts[stage])
  );
  const totalVisits = normalizedCounts[0] ?? 0;
  const totalCompleted = normalizedCounts[FUNNEL_STAGES.length - 1] ?? 0;

  let biggestDropOffStage: FunnelStage | null = null;
  let biggestDropOffCount = 0;

  const stages: FunnelStageMetrics[] = FUNNEL_STAGES.map((stage, index) => {
    const count = normalizedCounts[index] ?? 0;
    const prevCount = index === 0 ? count : (normalizedCounts[index - 1] ?? 0);

    const stepConversionPct =
      index === 0
        ? count > 0
          ? 100
          : 0
        : prevCount > 0
          ? (count / prevCount) * 100
          : 0;

    const overallConversionPct =
      totalVisits > 0 ? (count / totalVisits) * 100 : 0;

    const dropOffCount = index === 0 ? 0 : Math.max(0, prevCount - count);
    const dropOffPct =
      index === 0
        ? 0
        : prevCount > 0
          ? (dropOffCount / prevCount) * 100
          : 0;

    if (index > 0 && dropOffCount > biggestDropOffCount) {
      biggestDropOffCount = dropOffCount;
      biggestDropOffStage = stage;
    }

    return {
      stage,
      count,
      stepConversionPct,
      overallConversionPct,
      dropOffCount,
      dropOffPct,
    };
  });

  const overallConversionPct =
    totalVisits > 0 ? (totalCompleted / totalVisits) * 100 : 0;

  return {
    stages,
    overallConversionPct,
    totalVisits,
    totalCompleted,
    biggestDropOffStage,
  };
}
