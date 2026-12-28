/**
 * Ops golden signals, solo on-call alert routing, and weekly ops digest helpers
 * for @meme/api (PRJ-5236, PRJ-5237, PRJ-5240).
 */

export type OpsHealthStatus = "healthy" | "degraded" | "critical";

export type AlertSeverity = "none" | "digest" | "email" | "page";

export interface GoldenSignalsResult {
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRatePct: number;
  status: OpsHealthStatus;
  totalRequests: number;
  errorCount: number;
}

export interface AlertRoutingInput {
  errorRatePct: number;
  p95Ms: number;
  quotaHitRatePct: number;
}

export interface TopErrorEvent {
  event: string;
  count: number;
}

export interface WeeklyOpsDigestInput {
  periodLabel: string;
  signals: GoldenSignalsResult;
  aiSpendUsd: number;
  quotaHits: number;
  topErrorEvents: readonly TopErrorEvent[];
}

export interface WeeklyOpsDigestJson {
  periodLabel: string;
  status: OpsHealthStatus;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRatePct: number;
  totalRequests: number;
  errorCount: number;
  aiSpendUsd: number;
  quotaHits: number;
  topErrorEvents: TopErrorEvent[];
}

export interface WeeklyOpsDigestResult {
  json: WeeklyOpsDigestJson;
  markdown: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentileNearestRank(sorted: readonly number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1)
  );
  return round2(sorted[idx]);
}

/**
 * Computes golden signals (p50/p95/p99 latency, error rate %, health status)
 * for a request window (PRJ-5236).
 */
export function computeGoldenSignals(
  latenciesMs: readonly number[],
  totalRequests: number,
  errorCount: number
): GoldenSignalsResult {
  const safeTotal = Number.isFinite(totalRequests) && totalRequests > 0 ? totalRequests : 0;
  const safeErrors =
    Number.isFinite(errorCount) && errorCount > 0
      ? Math.min(errorCount, safeTotal > 0 ? safeTotal : errorCount)
      : 0;

  if (safeTotal === 0) {
    return {
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      errorRatePct: 0,
      status: "healthy",
      totalRequests: 0,
      errorCount: 0,
    };
  }

  const sorted = latenciesMs
    .filter((ms) => Number.isFinite(ms) && ms >= 0)
    .slice()
    .sort((a, b) => a - b);

  const p50Ms = percentileNearestRank(sorted, 50);
  const p95Ms = percentileNearestRank(sorted, 95);
  const p99Ms = percentileNearestRank(sorted, 99);
  const errorRatePct = round2((safeErrors / safeTotal) * 100);

  let status: OpsHealthStatus = "healthy";
  if (errorRatePct >= 5 || p95Ms >= 2000 || p99Ms >= 5000) {
    status = "critical";
  } else if (errorRatePct >= 1 || p95Ms >= 800 || p99Ms >= 2000) {
    status = "degraded";
  }

  return {
    p50Ms,
    p95Ms,
    p99Ms,
    errorRatePct,
    status,
    totalRequests: safeTotal,
    errorCount: safeErrors,
  };
}

/**
 * Routes ops metrics to an alert severity tailored for solo on-call noise
 * control so transient or low-impact spikes stay in the weekly digest (PRJ-5237).
 */
export function routeAlertSeverity(input: AlertRoutingInput): AlertSeverity {
  const errorRatePct = Number.isFinite(input.errorRatePct) ? input.errorRatePct : 0;
  const p95Ms = Number.isFinite(input.p95Ms) ? input.p95Ms : 0;
  const quotaHitRatePct = Number.isFinite(input.quotaHitRatePct) ? input.quotaHitRatePct : 0;

  if (errorRatePct >= 5 || p95Ms >= 2500) {
    return "page";
  }
  if (errorRatePct >= 2 || p95Ms >= 1200 || quotaHitRatePct >= 80) {
    return "email";
  }
  if (errorRatePct >= 0.5 || p95Ms >= 600 || quotaHitRatePct >= 25) {
    return "digest";
  }
  return "none";
}

/**
 * Produces a concise JSON + markdown weekly ops digest (PRJ-5240).
 */
export function buildWeeklyOpsDigest(input: WeeklyOpsDigestInput): WeeklyOpsDigestResult {
  const periodLabel = input.periodLabel.trim() || "Current period";
  const aiSpendUsd = round2(Number.isFinite(input.aiSpendUsd) && input.aiSpendUsd > 0 ? input.aiSpendUsd : 0);
  const quotaHits =
    Number.isFinite(input.quotaHits) && input.quotaHits > 0 ? Math.floor(input.quotaHits) : 0;
  const topErrorEvents = input.topErrorEvents
    .filter((entry) => entry.event.trim().length > 0 && Number.isFinite(entry.count) && entry.count > 0)
    .map((entry) => ({ event: entry.event.trim(), count: Math.floor(entry.count) }))
    .sort((a, b) => b.count - a.count);

  const json: WeeklyOpsDigestJson = {
    periodLabel,
    status: input.signals.status,
    p50Ms: input.signals.p50Ms,
    p95Ms: input.signals.p95Ms,
    p99Ms: input.signals.p99Ms,
    errorRatePct: input.signals.errorRatePct,
    totalRequests: input.signals.totalRequests,
    errorCount: input.signals.errorCount,
    aiSpendUsd,
    quotaHits,
    topErrorEvents,
  };

  const errorLines =
    topErrorEvents.length > 0
      ? topErrorEvents.map((e) => `- \`${e.event}\`: ${e.count}`).join("\n")
      : "- None";

  const markdown = [
    `# Weekly Ops Digest — ${periodLabel}`,
    "",
    `**Status:** ${json.status.toUpperCase()}`,
    "",
    "## Golden Signals",
    `- Requests: ${json.totalRequests} (${json.errorCount} errors, ${json.errorRatePct}%)`,
    `- Latency: p50 ${json.p50Ms}ms | p95 ${json.p95Ms}ms | p99 ${json.p99Ms}ms`,
    "",
    "## Cost & Quotas",
    `- AI Spend: $${json.aiSpendUsd.toFixed(2)}`,
    `- Quota Hits: ${json.quotaHits}`,
    "",
    "## Top Error Events",
    errorLines,
  ].join("\n");

  return { json, markdown };
}
