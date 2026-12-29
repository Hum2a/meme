/**
 * Edge-safe Transparency Report Generator.
 *
 * Covers:
 * - PRJ-5034: Aggregate, zero-PII transparency reporting over reports received,
 *   removals by category, appeals upheld/overturned, median/p95 response times,
 *   and CSAM hash-matching / fail-closed status.
 *
 * Zero Node-only dependencies (works in Cloudflare Workers).
 */

import type {
  AppealRecord,
  ModerationActionRecord,
  ModerationActionType,
  TriagePriority,
  TrustSafetyReason,
  TrustSafetyReport,
  TrustSafetyReportStatus,
  TrustSafetyTargetType,
} from "./trust-safety";
import type {
  CsamCheckResult,
  IllegalContentEscalationCase,
} from "./social-admin-ops";

export const TRANSPARENCY_REPORT_SCHEMA_VERSION = "1.0.0";

export interface TransparencyReportPeriod {
  start: string;
  end: string;
  label?: string;
}

export interface TransparencyCsamHashCheckRecord {
  checkedAt: string;
  contentId?: string;
  result: CsamCheckResult;
}

export interface TransparencyReportInput {
  period: TransparencyReportPeriod;
  generatedAt?: string;
  reports: readonly TrustSafetyReport[];
  actions: readonly ModerationActionRecord[];
  appeals: readonly AppealRecord[];
  csamChecks: readonly TransparencyCsamHashCheckRecord[];
  csamProviderConfigured: boolean;
  csamProviderName?: string;
  illegalEscalations?: readonly IllegalContentEscalationCase[];
}

export interface ResponseTimeStats {
  sampleCount: number;
  minMinutes: number | null;
  medianMinutes: number | null;
  p95Minutes: number | null;
  maxMinutes: number | null;
  slaComplianceRate: number | null;
  slaBreachCount: number;
}

export interface ReportsSummary {
  totalReceived: number;
  byReason: Partial<Record<TrustSafetyReason, number>>;
  byTargetType: Partial<Record<TrustSafetyTargetType, number>>;
  byPriority: Partial<Record<TriagePriority, number>>;
  byStatus: Partial<Record<TrustSafetyReportStatus, number>>;
  escalatedCount: number;
  pendingCount: number;
}

export interface RemovalsSummary {
  totalActions: number;
  totalRemovals: number;
  removalsByCategory: Record<string, number>;
  actionsByType: Partial<Record<ModerationActionType, number>>;
  overturnedRemovals: number;
}

export interface AppealsSummary {
  totalSubmitted: number;
  totalDecided: number;
  upheld: number;
  overturned: number;
  pending: number;
  overturnRate: number | null;
  medianDecisionMinutes: number | null;
  p95DecisionMinutes: number | null;
}

export type CsamOperationalStatus =
  | "active_configured"
  | "fail_closed_unconfigured"
  | "fail_closed_degraded";

export interface CsamFailClosedBreakdown {
  provider_unconfigured: number;
  provider_error: number;
  timeout: number;
  invalid_input: number;
  empty_hashes: number;
}

export interface CsamTransparencySummary {
  providerConfigured: boolean;
  providerName: string | null;
  operationalStatus: CsamOperationalStatus;
  failClosedActive: boolean;
  totalChecks: number;
  matchesFound: number;
  noMatches: number;
  failClosedCount: number;
  failClosedRate: number | null;
  failClosedByReason: CsamFailClosedBreakdown;
  quarantinedEscalations: number;
  reportedToAuthorities: number;
  disclosureNote: string;
}

export interface TransparencyReport {
  schemaVersion: string;
  generatedAt: string;
  period: {
    start: string;
    end: string;
    label: string;
  };
  reports: ReportsSummary;
  removals: RemovalsSummary;
  appeals: AppealsSummary;
  responseTime: ResponseTimeStats;
  csam: CsamTransparencySummary;
  notices: string[];
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundRate(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10_000) / 10_000;
}

function parseTimestampMs(value: string | undefined): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function inWindow(ms: number | null, startMs: number, endMs: number): boolean {
  return ms !== null && ms >= startMs && ms <= endMs;
}

function increment<K extends string>(
  counts: Partial<Record<K, number>>,
  key: K
): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/**
 * Computes a linear-interpolated percentile (0..100) over non-negative finite
 * numeric samples. Returns `null` when no valid samples exist.
 */
export function computePercentile(
  values: readonly number[],
  percentile: number
): number | null {
  if (!Number.isFinite(percentile) || percentile < 0 || percentile > 100) {
    throw new Error(`percentile must be between 0 and 100 (received ${percentile})`);
  }

  const sorted = values
    .filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  if (sorted.length === 0) return null;
  if (sorted.length === 1) return roundTo2(sorted[0]);

  const rank = (percentile / 100) * (sorted.length - 1);
  const lowerIdx = Math.floor(rank);
  const upperIdx = Math.ceil(rank);
  const weight = rank - lowerIdx;
  const interpolated =
    sorted[lowerIdx] + (sorted[upperIdx] - sorted[lowerIdx]) * weight;

  return roundTo2(interpolated);
}

/**
 * Generates a zero-PII aggregate transparency report for a bounded UTC period.
 */
export function generateTransparencyReport(
  input: TransparencyReportInput
): TransparencyReport {
  const startMs = parseTimestampMs(input.period?.start);
  const endMs = parseTimestampMs(input.period?.end);
  if (startMs === null || endMs === null) {
    throw new Error("period.start and period.end must be valid ISO date strings");
  }
  if (startMs > endMs) {
    throw new Error("period.start must be less than or equal to period.end");
  }

  const generatedAtMs =
    input.generatedAt !== undefined
      ? parseTimestampMs(input.generatedAt)
      : Date.now();
  if (generatedAtMs === null) {
    throw new Error("generatedAt must be a valid ISO date string when provided");
  }

  const periodStartIso = new Date(startMs).toISOString();
  const periodEndIso = new Date(endMs).toISOString();
  const periodLabel =
    input.period.label?.trim() ||
    `${periodStartIso.slice(0, 10)} to ${periodEndIso.slice(0, 10)}`;

  // Index earliest action timestamp per reportId across all supplied actions so
  // reports received just before period.end still capture their true response time.
  const earliestActionMsByReport = new Map<string, number>();
  for (const action of input.actions) {
    if (!action.reportId) continue;
    const actionMs = parseTimestampMs(action.createdAt);
    if (actionMs === null) continue;
    const prev = earliestActionMsByReport.get(action.reportId);
    if (prev === undefined || actionMs < prev) {
      earliestActionMsByReport.set(action.reportId, actionMs);
    }
  }

  // 1. Reports received & response time / SLA compliance
  const reportsByReason: Partial<Record<TrustSafetyReason, number>> = {};
  const reportsByTargetType: Partial<Record<TrustSafetyTargetType, number>> = {};
  const reportsByPriority: Partial<Record<TriagePriority, number>> = {};
  const reportsByStatus: Partial<Record<TrustSafetyReportStatus, number>> = {};
  let totalReceived = 0;
  let escalatedCount = 0;
  let pendingCount = 0;

  const responseMinutes: number[] = [];
  let slaCompliantCount = 0;
  let slaBreachCount = 0;

  for (const report of input.reports) {
    const createdMs = parseTimestampMs(report.createdAt);
    if (!inWindow(createdMs, startMs, endMs) || createdMs === null) continue;

    totalReceived += 1;
    increment(reportsByReason, report.reason);
    increment(reportsByTargetType, report.targetType);
    increment(reportsByPriority, report.priority);
    increment(reportsByStatus, report.status);

    if (report.escalated) escalatedCount += 1;
    if (report.status === "open" || report.status === "triaged") {
      pendingCount += 1;
    }

    const firstActionMs = earliestActionMsByReport.get(report.id);
    if (firstActionMs !== undefined && firstActionMs >= createdMs) {
      const deltaMinutes = (firstActionMs - createdMs) / 60_000;
      responseMinutes.push(deltaMinutes);
      if (deltaMinutes <= report.slaMinutes) {
        slaCompliantCount += 1;
      } else {
        slaBreachCount += 1;
      }
    }
  }

  const responseTime: ResponseTimeStats = {
    sampleCount: responseMinutes.length,
    minMinutes: computePercentile(responseMinutes, 0),
    medianMinutes: computePercentile(responseMinutes, 50),
    p95Minutes: computePercentile(responseMinutes, 95),
    maxMinutes: computePercentile(responseMinutes, 100),
    slaComplianceRate: roundRate(slaCompliantCount, responseMinutes.length),
    slaBreachCount,
  };

  // 2. Removals & moderation actions inside period
  const actionsByType: Partial<Record<ModerationActionType, number>> = {};
  const removalsByCategory: Record<string, number> = {};
  let totalActions = 0;
  let totalRemovals = 0;
  let overturnedRemovals = 0;

  for (const action of input.actions) {
    const createdMs = parseTimestampMs(action.createdAt);
    if (!inWindow(createdMs, startMs, endMs)) continue;

    totalActions += 1;
    increment(actionsByType, action.action);

    if (action.action === "remove") {
      totalRemovals += 1;
      const category = action.reason.trim().toLowerCase() || "unspecified";
      removalsByCategory[category] = (removalsByCategory[category] ?? 0) + 1;
      if (action.status === "overturned") {
        overturnedRemovals += 1;
      }
    }
  }

  // 3. Appeals (submitted and decided inside period)
  let appealsSubmitted = 0;
  let appealsPending = 0;
  let appealsUpheld = 0;
  let appealsOverturned = 0;
  const appealDecisionMinutes: number[] = [];

  for (const appeal of input.appeals) {
    const submittedMs = parseTimestampMs(appeal.submittedAt);
    if (inWindow(submittedMs, startMs, endMs)) {
      appealsSubmitted += 1;
      if (appeal.status === "submitted" || appeal.status === "under_review") {
        appealsPending += 1;
      }
    }

    if (appeal.status === "upheld" || appeal.status === "overturned") {
      const decidedMs = parseTimestampMs(appeal.decidedAt);
      if (inWindow(decidedMs, startMs, endMs) && decidedMs !== null) {
        if (appeal.status === "upheld") {
          appealsUpheld += 1;
        } else {
          appealsOverturned += 1;
        }
        if (submittedMs !== null && decidedMs >= submittedMs) {
          appealDecisionMinutes.push((decidedMs - submittedMs) / 60_000);
        }
      }
    }
  }

  const appealsDecided = appealsUpheld + appealsOverturned;
  const appeals: AppealsSummary = {
    totalSubmitted: appealsSubmitted,
    totalDecided: appealsDecided,
    upheld: appealsUpheld,
    overturned: appealsOverturned,
    pending: appealsPending,
    overturnRate: roundRate(appealsOverturned, appealsDecided),
    medianDecisionMinutes: computePercentile(appealDecisionMinutes, 50),
    p95DecisionMinutes: computePercentile(appealDecisionMinutes, 95),
  };

  // 4. CSAM hash checks & fail-closed status
  const failClosedByReason: CsamFailClosedBreakdown = {
    provider_unconfigured: 0,
    provider_error: 0,
    timeout: 0,
    invalid_input: 0,
    empty_hashes: 0,
  };
  let totalCsamChecks = 0;
  let matchesFound = 0;
  let noMatches = 0;
  let failClosedCount = 0;

  for (const entry of input.csamChecks) {
    const checkedMs = parseTimestampMs(entry.checkedAt);
    if (!inWindow(checkedMs, startMs, endMs)) continue;

    totalCsamChecks += 1;
    const res = entry.result;
    if (res.status === "match_found") {
      matchesFound += 1;
    } else if (res.status === "no_match") {
      noMatches += 1;
    } else {
      failClosedCount += 1;
      failClosedByReason[res.status] += 1;
    }
  }

  let quarantinedEscalations = 0;
  let reportedToAuthorities = 0;
  for (const esc of input.illegalEscalations ?? []) {
    const createdMs = parseTimestampMs(esc.createdAt);
    if (!inWindow(createdMs, startMs, endMs)) continue;
    if (esc.status === "quarantined") quarantinedEscalations += 1;
    if (esc.status === "reported_to_authority") reportedToAuthorities += 1;
  }

  const providerConfigured = Boolean(input.csamProviderConfigured);
  const providerName = input.csamProviderName?.trim() || null;

  let operationalStatus: CsamOperationalStatus;
  let failClosedActive: boolean;
  let disclosureNote: string;

  if (!providerConfigured) {
    operationalStatus = "fail_closed_unconfigured";
    failClosedActive = true;
    disclosureNote =
      "No licensed CSAM hash-matching provider is currently configured. Unverified media checks strictly fail closed to quarantine pending verification and are never treated as cleared.";
  } else if (failClosedCount > 0) {
    operationalStatus = "fail_closed_degraded";
    failClosedActive = true;
    disclosureNote = `${failClosedCount} CSAM hash check(s) failed closed to quarantine during this period due to provider errors, timeouts, or invalid inputs.`;
  } else {
    operationalStatus = "active_configured";
    failClosedActive = false;
    disclosureNote = providerName
      ? `CSAM hash-matching provider "${providerName}" operated without fail-closed events during this period.`
      : "Configured CSAM hash-matching provider operated without fail-closed events during this period.";
  }

  const csam: CsamTransparencySummary = {
    providerConfigured,
    providerName,
    operationalStatus,
    failClosedActive,
    totalChecks: totalCsamChecks,
    matchesFound,
    noMatches,
    failClosedCount,
    failClosedRate: roundRate(failClosedCount, totalCsamChecks),
    failClosedByReason,
    quarantinedEscalations,
    reportedToAuthorities,
    disclosureNote,
  };

  // 5. Factual operational notices
  const notices: string[] = [];
  if (!providerConfigured) {
    notices.push(
      "CSAM hash-matching provider is unconfigured; fail-closed quarantine mode is active."
    );
  }
  if (failClosedCount > 0) {
    notices.push(
      `${failClosedCount} media hash check(s) failed closed and were quarantined pending verification.`
    );
  }
  if (slaBreachCount > 0) {
    notices.push(
      `${slaBreachCount} responded report(s) exceeded their target triage SLA.`
    );
  }
  if (
    totalReceived === 0 &&
    totalActions === 0 &&
    appealsSubmitted === 0 &&
    appealsDecided === 0 &&
    totalCsamChecks === 0
  ) {
    notices.push("No moderation or CSAM hash-check events recorded in this period.");
  }

  return {
    schemaVersion: TRANSPARENCY_REPORT_SCHEMA_VERSION,
    generatedAt: new Date(generatedAtMs).toISOString(),
    period: {
      start: periodStartIso,
      end: periodEndIso,
      label: periodLabel,
    },
    reports: {
      totalReceived,
      byReason: reportsByReason,
      byTargetType: reportsByTargetType,
      byPriority: reportsByPriority,
      byStatus: reportsByStatus,
      escalatedCount,
      pendingCount,
    },
    removals: {
      totalActions,
      totalRemovals,
      removalsByCategory,
      actionsByType,
      overturnedRemovals,
    },
    appeals,
    responseTime,
    csam,
    notices,
  };
}

function formatMinutes(value: number | null): string {
  return value === null ? "N/A" : `${value} min`;
}

function formatPercent(rate: number | null): string {
  return rate === null ? "N/A" : `${roundTo2(rate * 100)}%`;
}

function renderKeyValueTable(
  counts: Readonly<Record<string, number | undefined>>,
  keyHeader: string,
  emptyMessage: string
): string[] {
  const entries = Object.entries(counts)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  if (entries.length === 0) {
    return [emptyMessage];
  }

  return [
    `| ${keyHeader} | Count |`,
    "| --- | ---: |",
    ...entries.map(([key, count]) => `| \`${key}\` | ${count} |`),
  ];
}

/**
 * Renders a `TransparencyReport` into publishable Markdown with zero PII.
 */
export function renderTransparencyReportMarkdown(
  report: TransparencyReport
): string {
  const lines: string[] = [
    `# Transparency Report — ${report.period.label}`,
    "",
    "- **Service:** meme.humza.website",
    `- **Schema Version:** ${report.schemaVersion}`,
    `- **Reporting Period (UTC):** ${report.period.start} to ${report.period.end}`,
    `- **Generated At (UTC):** ${report.generatedAt}`,
    "",
    "## 1. Reports Received",
    `- **Total received:** ${report.reports.totalReceived}`,
    `- **Escalated:** ${report.reports.escalatedCount}`,
    `- **Still pending:** ${report.reports.pendingCount}`,
    "",
    ...renderKeyValueTable(
      report.reports.byReason,
      "Reason",
      "_No reports received in this period._"
    ),
    "",
    "## 2. Removals & Moderation Actions",
    `- **Total actions:** ${report.removals.totalActions}`,
    `- **Total removals:** ${report.removals.totalRemovals}`,
    `- **Overturned removals:** ${report.removals.overturnedRemovals}`,
    "",
    ...renderKeyValueTable(
      report.removals.removalsByCategory,
      "Removal Category",
      "_No removals recorded in this period._"
    ),
    "",
    "## 3. Appeals",
    `- **Submitted in period:** ${report.appeals.totalSubmitted}`,
    `- **Decided in period:** ${report.appeals.totalDecided}`,
    `- **Upheld:** ${report.appeals.upheld}`,
    `- **Overturned:** ${report.appeals.overturned}`,
    `- **Pending:** ${report.appeals.pending}`,
    `- **Overturn rate:** ${formatPercent(report.appeals.overturnRate)}`,
    `- **Median decision time:** ${formatMinutes(report.appeals.medianDecisionMinutes)}`,
    `- **P95 decision time:** ${formatMinutes(report.appeals.p95DecisionMinutes)}`,
    "",
    "## 4. Response Time & SLA Performance",
    `- **Responded reports sampled:** ${report.responseTime.sampleCount}`,
    `- **Min / Median / P95 / Max:** ${formatMinutes(report.responseTime.minMinutes)} / ${formatMinutes(report.responseTime.medianMinutes)} / ${formatMinutes(report.responseTime.p95Minutes)} / ${formatMinutes(report.responseTime.maxMinutes)}`,
    `- **SLA compliance rate:** ${formatPercent(report.responseTime.slaComplianceRate)}`,
    `- **SLA breaches:** ${report.responseTime.slaBreachCount}`,
    "",
    "## 5. CSAM Hash-Matching & Fail-Closed Status",
    `- **Provider configured:** ${report.csam.providerConfigured ? `Yes${report.csam.providerName ? ` (${report.csam.providerName})` : ""}` : "No"}`,
    `- **Operational status:** \`${report.csam.operationalStatus}\``,
    `- **Fail-closed active:** ${report.csam.failClosedActive ? "Yes" : "No"}`,
    `- **Total checks:** ${report.csam.totalChecks}`,
    `- **Matches found:** ${report.csam.matchesFound}`,
    `- **No match (verified feed):** ${report.csam.noMatches}`,
    `- **Failed closed (quarantined pending verification):** ${report.csam.failClosedCount} (${formatPercent(report.csam.failClosedRate)})`,
    `- **Quarantined illegal escalations:** ${report.csam.quarantinedEscalations}`,
    `- **Reported to authorities:** ${report.csam.reportedToAuthorities}`,
    "",
    `> **Disclosure:** ${report.csam.disclosureNote}`,
    "",
    "## 6. Operational Notices",
    ...(report.notices.length > 0
      ? report.notices.map((n) => `- ${n}`)
      : ["- None."]),
  ];

  return lines.join("\n");
}
