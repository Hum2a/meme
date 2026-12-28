import { describe, expect, it } from "vitest";
import { computeFunnelMetrics, FUNNEL_STAGES } from "./funnel";

describe("FUNNEL_STAGES", () => {
  it("defines the ordered launch funnel stages", () => {
    expect(FUNNEL_STAGES).toEqual([
      "visit",
      "template_selected",
      "text_edited",
      "exported",
      "shared_or_saved",
    ]);
  });
});

describe("computeFunnelMetrics", () => {
  it("computes per-stage conversion, overall conversion, and drop-offs for a healthy funnel", () => {
    const result = computeFunnelMetrics({
      visit: 1000,
      template_selected: 600,
      text_edited: 450,
      exported: 270,
      shared_or_saved: 135,
    });

    expect(result.totalVisits).toBe(1000);
    expect(result.totalCompleted).toBe(135);
    expect(result.overallConversionPct).toBeCloseTo(13.5);
    expect(result.biggestDropOffStage).toBe("template_selected");

    expect(result.stages).toHaveLength(FUNNEL_STAGES.length);
    expect(result.stages[0]).toEqual({
      stage: "visit",
      count: 1000,
      stepConversionPct: 100,
      overallConversionPct: 100,
      dropOffCount: 0,
      dropOffPct: 0,
    });
    expect(result.stages[1]).toEqual({
      stage: "template_selected",
      count: 600,
      stepConversionPct: 60,
      overallConversionPct: 60,
      dropOffCount: 400,
      dropOffPct: 40,
    });
    expect(result.stages[2]).toEqual({
      stage: "text_edited",
      count: 450,
      stepConversionPct: 75,
      overallConversionPct: 45,
      dropOffCount: 150,
      dropOffPct: 25,
    });
    expect(result.stages[3]).toEqual({
      stage: "exported",
      count: 270,
      stepConversionPct: 60,
      overallConversionPct: 27,
      dropOffCount: 180,
      dropOffPct: 40,
    });
    expect(result.stages[4]).toEqual({
      stage: "shared_or_saved",
      count: 135,
      stepConversionPct: 50,
      overallConversionPct: 13.5,
      dropOffCount: 135,
      dropOffPct: 50,
    });
  });

  it("guards zero-visit and empty funnels without NaN or Infinity", () => {
    const zeroResult = computeFunnelMetrics({
      visit: 0,
      template_selected: 0,
      text_edited: 0,
      exported: 0,
      shared_or_saved: 0,
    });

    expect(zeroResult.totalVisits).toBe(0);
    expect(zeroResult.totalCompleted).toBe(0);
    expect(zeroResult.overallConversionPct).toBe(0);
    expect(zeroResult.biggestDropOffStage).toBeNull();

    for (const stage of zeroResult.stages) {
      expect(stage.count).toBe(0);
      expect(stage.stepConversionPct).toBe(0);
      expect(stage.overallConversionPct).toBe(0);
      expect(stage.dropOffCount).toBe(0);
      expect(stage.dropOffPct).toBe(0);
      expect(Number.isFinite(stage.stepConversionPct)).toBe(true);
      expect(Number.isFinite(stage.overallConversionPct)).toBe(true);
    }

    const emptyResult = computeFunnelMetrics({});
    expect(emptyResult.overallConversionPct).toBe(0);
    expect(emptyResult.biggestDropOffStage).toBeNull();
  });

  it("detects the biggest drop-off stage when it occurs late in the funnel", () => {
    const result = computeFunnelMetrics({
      visit: 500,
      template_selected: 480,
      text_edited: 460,
      exported: 120,
      shared_or_saved: 100,
    });

    expect(result.biggestDropOffStage).toBe("exported");
    expect(result.stages[3].dropOffCount).toBe(340);
    expect(result.stages[3].stepConversionPct).toBeCloseTo((120 / 460) * 100);
    expect(result.overallConversionPct).toBeCloseTo(20);
  });

  it("handles zero intermediate stages cleanly and returns null when there is no drop-off", () => {
    const midZero = computeFunnelMetrics({
      visit: 100,
      template_selected: 0,
      text_edited: 0,
      exported: 0,
      shared_or_saved: 0,
    });
    expect(midZero.biggestDropOffStage).toBe("template_selected");
    expect(midZero.stages[2].stepConversionPct).toBe(0);
    expect(midZero.stages[2].dropOffPct).toBe(0);

    const flatFunnel = computeFunnelMetrics({
      visit: 100,
      template_selected: 100,
      text_edited: 100,
      exported: 100,
      shared_or_saved: 100,
    });
    expect(flatFunnel.biggestDropOffStage).toBeNull();
    expect(flatFunnel.overallConversionPct).toBe(100);
  });
});
