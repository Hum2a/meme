/**
 * Instagram insights CSV fallback parser, engagement rate computation,
 * performance breakdowns, and growth KPI summary for @meme/api
 * (PRJ-5358, PRJ-5359, PRJ-5360, PRJ-5361, PRJ-5362, PRJ-5363).
 */

export interface PostMetricsInput {
  views: number;
  likes: number;
  saves: number;
  shares: number;
  follows: number;
}

export interface PostRates {
  saveRate: number;
  shareRate: number;
  likeRate: number;
  followConversionRate: number;
}

export interface InsightRow extends PostMetricsInput {
  slug: string;
  format: string;
  templateId: string;
  captionMode: string;
}

export interface ParseInsightsCsvResult {
  rows: InsightRow[];
  skippedCount: number;
}

export type BreakdownKey = "format" | "templateId" | "captionMode";

export interface PerformanceBreakdownEntry {
  key: string;
  count: number;
  totalViews: number;
  totalLikes: number;
  totalSaves: number;
  totalShares: number;
  totalFollows: number;
  totalEngagement: number;
  avgSaveRate: number;
  avgShareRate: number;
  avgLikeRate: number;
  avgFollowConversionRate: number;
}

export type QueueHealth = "healthy" | "low" | "empty";

export interface GrowthKpiInput {
  rows: InsightRow[];
  plannedPerWeek: number;
  postedThisWeek: number;
  queueDepth: number;
}

export interface GrowthKpiSummary {
  cadenceAdherencePct: number;
  avgSaveRate: number;
  avgShareRate: number;
  topFormat: string | null;
  queueHealth: QueueHealth;
}

function safeNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Compute per-post engagement rates guarded cleanly against zero/invalid views (PRJ-5359).
 */
export function computePostRates(metrics: PostMetricsInput): PostRates {
  const views = safeNonNegative(metrics.views);
  if (views === 0) {
    return {
      saveRate: 0,
      shareRate: 0,
      likeRate: 0,
      followConversionRate: 0,
    };
  }

  return {
    saveRate: safeNonNegative(metrics.saves) / views,
    shareRate: safeNonNegative(metrics.shares) / views,
    likeRate: safeNonNegative(metrics.likes) / views,
    followConversionRate: safeNonNegative(metrics.follows) / views,
  };
}

function splitCsvLine(line: string): string[] | null {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (current.length > 0) return null;
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  if (inQuotes) return null;
  fields.push(current.trim());
  return fields;
}

function parseNonNegativeNumber(raw: string): number | null {
  if (raw.length === 0) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function isHeaderRow(fields: string[]): boolean {
  return (
    fields.length === 9 &&
    fields[0].toLowerCase() === "slug" &&
    fields[4].toLowerCase() === "views"
  );
}

/**
 * Parse manual Instagram insights CSV rows:
 * `slug,format,templateId,captionMode,views,likes,saves,shares,follows`
 * Malformed rows are skipped and counted (PRJ-5358).
 */
export function parseInsightsCsv(csvText: string): ParseInsightsCsvResult {
  if (typeof csvText !== "string" || csvText.trim().length === 0) {
    return { rows: [], skippedCount: 0 };
  }

  const lines = csvText.split(/\r?\n/);
  const rows: InsightRow[] = [];
  let skippedCount = 0;
  let checkedHeader = false;

  for (const rawLine of lines) {
    if (rawLine.trim().length === 0) continue;

    const fields = splitCsvLine(rawLine);
    if (!fields) {
      skippedCount += 1;
      continue;
    }

    if (!checkedHeader) {
      checkedHeader = true;
      if (isHeaderRow(fields)) {
        continue;
      }
    }

    if (fields.length !== 9) {
      skippedCount += 1;
      continue;
    }

    const [slug, format, templateId, captionMode] = fields;
    if (!slug || !format || !templateId || !captionMode) {
      skippedCount += 1;
      continue;
    }

    const views = parseNonNegativeNumber(fields[4]);
    const likes = parseNonNegativeNumber(fields[5]);
    const saves = parseNonNegativeNumber(fields[6]);
    const shares = parseNonNegativeNumber(fields[7]);
    const follows = parseNonNegativeNumber(fields[8]);

    if (
      views === null ||
      likes === null ||
      saves === null ||
      shares === null ||
      follows === null
    ) {
      skippedCount += 1;
      continue;
    }

    rows.push({
      slug,
      format,
      templateId,
      captionMode,
      views,
      likes,
      saves,
      shares,
      follows,
    });
  }

  return { rows, skippedCount };
}

/**
 * Aggregate views, engagement, and average rates grouped by format, templateId,
 * or captionMode, sorted descending by avgSaveRate (PRJ-5361, PRJ-5362, PRJ-5363).
 */
export function breakdownPerformance(
  rows: InsightRow[],
  key: BreakdownKey
): PerformanceBreakdownEntry[] {
  const groups = new Map<
    string,
    {
      count: number;
      totalViews: number;
      totalLikes: number;
      totalSaves: number;
      totalShares: number;
      totalFollows: number;
      saveRateSum: number;
      shareRateSum: number;
      likeRateSum: number;
      followRateSum: number;
    }
  >();

  for (const row of rows) {
    const groupKey = row[key];
    const rates = computePostRates(row);
    const views = safeNonNegative(row.views);
    const likes = safeNonNegative(row.likes);
    const saves = safeNonNegative(row.saves);
    const shares = safeNonNegative(row.shares);
    const follows = safeNonNegative(row.follows);

    const existing = groups.get(groupKey);
    if (existing) {
      existing.count += 1;
      existing.totalViews += views;
      existing.totalLikes += likes;
      existing.totalSaves += saves;
      existing.totalShares += shares;
      existing.totalFollows += follows;
      existing.saveRateSum += rates.saveRate;
      existing.shareRateSum += rates.shareRate;
      existing.likeRateSum += rates.likeRate;
      existing.followRateSum += rates.followConversionRate;
    } else {
      groups.set(groupKey, {
        count: 1,
        totalViews: views,
        totalLikes: likes,
        totalSaves: saves,
        totalShares: shares,
        totalFollows: follows,
        saveRateSum: rates.saveRate,
        shareRateSum: rates.shareRate,
        likeRateSum: rates.likeRate,
        followRateSum: rates.followConversionRate,
      });
    }
  }

  return Array.from(groups.entries())
    .map(([groupKey, acc]) => ({
      key: groupKey,
      count: acc.count,
      totalViews: acc.totalViews,
      totalLikes: acc.totalLikes,
      totalSaves: acc.totalSaves,
      totalShares: acc.totalShares,
      totalFollows: acc.totalFollows,
      totalEngagement:
        acc.totalLikes + acc.totalSaves + acc.totalShares + acc.totalFollows,
      avgSaveRate: acc.saveRateSum / acc.count,
      avgShareRate: acc.shareRateSum / acc.count,
      avgLikeRate: acc.likeRateSum / acc.count,
      avgFollowConversionRate: acc.followRateSum / acc.count,
    }))
    .sort((a, b) => {
      if (b.avgSaveRate !== a.avgSaveRate) return b.avgSaveRate - a.avgSaveRate;
      if (b.totalEngagement !== a.totalEngagement) {
        return b.totalEngagement - a.totalEngagement;
      }
      if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
      return a.key.localeCompare(b.key);
    });
}

/**
 * Build the growth KPI dashboard summary (PRJ-5360).
 */
export function buildGrowthKpiSummary(input: GrowthKpiInput): GrowthKpiSummary {
  const { rows, plannedPerWeek, postedThisWeek, queueDepth } = input;

  const safePlanned = safeNonNegative(plannedPerWeek);
  const safePosted = safeNonNegative(postedThisWeek);
  const cadenceAdherencePct =
    safePlanned === 0
      ? 0
      : Number(((safePosted / safePlanned) * 100).toFixed(2));

  let avgSaveRate = 0;
  let avgShareRate = 0;
  if (rows.length > 0) {
    let saveSum = 0;
    let shareSum = 0;
    for (const row of rows) {
      const rates = computePostRates(row);
      saveSum += rates.saveRate;
      shareSum += rates.shareRate;
    }
    avgSaveRate = saveSum / rows.length;
    avgShareRate = shareSum / rows.length;
  }

  const formatBreakdown = breakdownPerformance(rows, "format");
  const topFormat = formatBreakdown[0]?.key ?? null;

  const safeDepth = Number.isFinite(queueDepth) ? Math.floor(queueDepth) : 0;
  const healthyThreshold = safePlanned > 0 ? safePlanned : 3;
  let queueHealth: QueueHealth;
  if (safeDepth <= 0) {
    queueHealth = "empty";
  } else if (safeDepth < healthyThreshold) {
    queueHealth = "low";
  } else {
    queueHealth = "healthy";
  }

  return {
    cadenceAdherencePct,
    avgSaveRate,
    avgShareRate,
    topFormat,
    queueHealth,
  };
}
