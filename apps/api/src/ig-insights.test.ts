import { describe, expect, it } from "vitest";
import {
  breakdownPerformance,
  buildGrowthKpiSummary,
  computePostRates,
  parseInsightsCsv,
  type InsightRow,
} from "./lib/ig-insights";

const SAMPLE_ROWS: InsightRow[] = [
  {
    slug: "iceberg-001",
    format: "iceberg",
    templateId: "tpl-iceberg-a",
    captionMode: "story",
    views: 1000,
    likes: 120,
    saves: 80,
    shares: 40,
    follows: 15,
  },
  {
    slug: "carousel-001",
    format: "carousel",
    templateId: "tpl-carousel-a",
    captionMode: "hook",
    views: 2000,
    likes: 200,
    saves: 60,
    shares: 20,
    follows: 10,
  },
  {
    slug: "iceberg-002",
    format: "iceberg",
    templateId: "tpl-iceberg-b",
    captionMode: "story",
    views: 500,
    likes: 50,
    saves: 50,
    shares: 25,
    follows: 5,
  },
  {
    slug: "single-001",
    format: "single",
    templateId: "tpl-single-a",
    captionMode: "deadpan",
    views: 800,
    likes: 64,
    saves: 8,
    shares: 4,
    follows: 2,
  },
];

describe("computePostRates", () => {
  it("computes save, share, like, and follow conversion rates accurately", () => {
    const rates = computePostRates({
      views: 1000,
      likes: 120,
      saves: 80,
      shares: 40,
      follows: 15,
    });

    expect(rates).toEqual({
      saveRate: 0.08,
      shareRate: 0.04,
      likeRate: 0.12,
      followConversionRate: 0.015,
    });
  });

  it("guards zero, negative, and non-finite views cleanly", () => {
    expect(
      computePostRates({ views: 0, likes: 10, saves: 5, shares: 2, follows: 1 })
    ).toEqual({
      saveRate: 0,
      shareRate: 0,
      likeRate: 0,
      followConversionRate: 0,
    });

    expect(
      computePostRates({ views: -50, likes: 10, saves: 5, shares: 2, follows: 1 })
    ).toEqual({
      saveRate: 0,
      shareRate: 0,
      likeRate: 0,
      followConversionRate: 0,
    });

    expect(
      computePostRates({
        views: Number.NaN,
        likes: 10,
        saves: 5,
        shares: 2,
        follows: 1,
      })
    ).toEqual({
      saveRate: 0,
      shareRate: 0,
      likeRate: 0,
      followConversionRate: 0,
    });
  });
});

describe("parseInsightsCsv", () => {
  it("parses valid CSV rows with header and skips malformed rows", () => {
    const csv = [
      "slug,format,templateId,captionMode,views,likes,saves,shares,follows",
      "post-1,iceberg,tpl-1,story,1000,100,50,20,5",
      "",
      "bad-too-short,carousel,tpl-2",
      "bad-number,single,tpl-3,hook,notanumber,10,5,2,1",
      "bad-negative,single,tpl-3,hook,100,-5,5,2,1",
      ",single,tpl-3,hook,100,10,5,2,1",
      '"post-2",carousel,tpl-2,"hook, punchy",2000,300,120,60,18',
      '"unterminated,carousel,tpl-2,hook,100,10,5,2,1',
    ].join("\r\n");

    const result = parseInsightsCsv(csv);

    expect(result.skippedCount).toBe(5);
    expect(result.rows).toEqual([
      {
        slug: "post-1",
        format: "iceberg",
        templateId: "tpl-1",
        captionMode: "story",
        views: 1000,
        likes: 100,
        saves: 50,
        shares: 20,
        follows: 5,
      },
      {
        slug: "post-2",
        format: "carousel",
        templateId: "tpl-2",
        captionMode: "hook, punchy",
        views: 2000,
        likes: 300,
        saves: 120,
        shares: 60,
        follows: 18,
      },
    ]);
  });

  it("handles CSV without header and empty input", () => {
    expect(parseInsightsCsv("")).toEqual({ rows: [], skippedCount: 0 });
    expect(parseInsightsCsv("   \n  ")).toEqual({ rows: [], skippedCount: 0 });

    const noHeader = parseInsightsCsv("solo-1,single,tpl-s,deadpan,500,40,10,5,2");
    expect(noHeader.skippedCount).toBe(0);
    expect(noHeader.rows).toHaveLength(1);
    expect(noHeader.rows[0].slug).toBe("solo-1");
  });
});

describe("breakdownPerformance", () => {
  it("aggregates and sorts descending by avgSaveRate for format", () => {
    const byFormat = breakdownPerformance(SAMPLE_ROWS, "format");

    expect(byFormat.map((entry) => entry.key)).toEqual([
      "iceberg",
      "carousel",
      "single",
    ]);

    expect(byFormat[0].count).toBe(2);
    expect(byFormat[0].totalViews).toBe(1500);
    expect(byFormat[0].totalEngagement).toBe(120 + 80 + 40 + 15 + 50 + 50 + 25 + 5);
    expect(byFormat[0].avgSaveRate).toBeCloseTo(0.09, 6);
    expect(byFormat[1].avgSaveRate).toBeCloseTo(0.03, 6);
    expect(byFormat[2].avgSaveRate).toBeCloseTo(0.01, 6);
  });

  it("breaks down by templateId and captionMode sorted descending", () => {
    const byTemplate = breakdownPerformance(SAMPLE_ROWS, "templateId");
    expect(byTemplate.map((entry) => entry.key)).toEqual([
      "tpl-iceberg-b",
      "tpl-iceberg-a",
      "tpl-carousel-a",
      "tpl-single-a",
    ]);

    const byCaptionMode = breakdownPerformance(SAMPLE_ROWS, "captionMode");
    expect(byCaptionMode.map((entry) => entry.key)).toEqual([
      "story",
      "hook",
      "deadpan",
    ]);
  });

  it("returns an empty array for empty input", () => {
    expect(breakdownPerformance([], "format")).toEqual([]);
  });
});

describe("buildGrowthKpiSummary", () => {
  it("computes KPI summary with healthy queue state", () => {
    const summary = buildGrowthKpiSummary({
      rows: SAMPLE_ROWS,
      plannedPerWeek: 5,
      postedThisWeek: 4,
      queueDepth: 7,
    });

    expect(summary.cadenceAdherencePct).toBe(80);
    expect(summary.avgSaveRate).toBeCloseTo((0.08 + 0.03 + 0.1 + 0.01) / 4, 6);
    expect(summary.avgShareRate).toBeCloseTo((0.04 + 0.01 + 0.05 + 0.005) / 4, 6);
    expect(summary.topFormat).toBe("iceberg");
    expect(summary.queueHealth).toBe("healthy");
  });

  it("reports low and empty queue health states", () => {
    const low = buildGrowthKpiSummary({
      rows: SAMPLE_ROWS,
      plannedPerWeek: 5,
      postedThisWeek: 5,
      queueDepth: 3,
    });
    expect(low.cadenceAdherencePct).toBe(100);
    expect(low.queueHealth).toBe("low");

    const empty = buildGrowthKpiSummary({
      rows: [],
      plannedPerWeek: 0,
      postedThisWeek: 2,
      queueDepth: 0,
    });
    expect(empty).toEqual({
      cadenceAdherencePct: 0,
      avgSaveRate: 0,
      avgShareRate: 0,
      topFormat: null,
      queueHealth: "empty",
    });
  });
});
