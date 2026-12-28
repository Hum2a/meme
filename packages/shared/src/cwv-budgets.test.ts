import { describe, expect, it } from "vitest";
import {
  CWV_BUDGETS,
  evaluateCwvMetric,
  type CwvMetric,
  type CwvRoute,
} from "./cwv-budgets";

const ALL_ROUTES: CwvRoute[] = ["home", "template", "editor", "meme_page"];
const ALL_METRICS: CwvMetric[] = ["lcpMs", "inpMs", "cls", "ttfbMs"];

describe("CWV_BUDGETS", () => {
  it("defines positive finite budgets for all 4 routes and metrics", () => {
    expect(Object.keys(CWV_BUDGETS).sort()).toEqual([...ALL_ROUTES].sort());

    for (const route of ALL_ROUTES) {
      for (const metric of ALL_METRICS) {
        const budget = CWV_BUDGETS[route][metric];
        expect(Number.isFinite(budget)).toBe(true);
        expect(budget).toBeGreaterThan(0);
      }
    }
  });
});

describe("evaluateCwvMetric", () => {
  it("classifies values at or below budget as good across all routes", () => {
    for (const route of ALL_ROUTES) {
      for (const metric of ALL_METRICS) {
        const budget = CWV_BUDGETS[route][metric];

        const zeroEval = evaluateCwvMetric(route, metric, 0);
        expect(zeroEval).toEqual({
          status: "good",
          budget,
          value: 0,
          ratio: 0,
        });

        const underEval = evaluateCwvMetric(route, metric, budget * 0.5);
        expect(underEval.status).toBe("good");
        expect(underEval.ratio).toBeCloseTo(0.5);

        const boundaryEval = evaluateCwvMetric(route, metric, budget);
        expect(boundaryEval).toEqual({
          status: "good",
          budget,
          value: budget,
          ratio: 1,
        });
      }
    }
  });

  it("classifies values above budget up to 1.6x as needs-improvement across all routes", () => {
    for (const route of ALL_ROUTES) {
      for (const metric of ALL_METRICS) {
        const budget = CWV_BUDGETS[route][metric];

        const midValue = budget * 1.25;
        const midEval = evaluateCwvMetric(route, metric, midValue);
        expect(midEval.status).toBe("needs-improvement");
        expect(midEval.budget).toBe(budget);
        expect(midEval.value).toBe(midValue);
        expect(midEval.ratio).toBeCloseTo(1.25);

        const upperBoundary = budget * 1.6;
        const upperEval = evaluateCwvMetric(route, metric, upperBoundary);
        expect(upperEval.status).toBe("needs-improvement");
        expect(upperEval.ratio).toBeCloseTo(1.6);
      }
    }
  });

  it("classifies values above 1.6x budget as poor across all routes", () => {
    for (const route of ALL_ROUTES) {
      for (const metric of ALL_METRICS) {
        const budget = CWV_BUDGETS[route][metric];
        const value = budget * 1.61;
        const result = evaluateCwvMetric(route, metric, value);

        expect(result.status).toBe("poor");
        expect(result.budget).toBe(budget);
        expect(result.value).toBe(value);
        expect(result.ratio).toBeCloseTo(1.61);
      }
    }
  });

  it("throws RangeError for negative, NaN, and non-finite values", () => {
    expect(() => evaluateCwvMetric("home", "lcpMs", -1)).toThrow(RangeError);
    expect(() => evaluateCwvMetric("template", "cls", -0.01)).toThrow(RangeError);
    expect(() => evaluateCwvMetric("editor", "inpMs", Number.NaN)).toThrow(RangeError);
    expect(() => evaluateCwvMetric("meme_page", "ttfbMs", Number.POSITIVE_INFINITY)).toThrow(
      RangeError
    );
    expect(() => evaluateCwvMetric("home", "ttfbMs", Number.NEGATIVE_INFINITY)).toThrow(
      RangeError
    );
  });

  it("throws TypeError for invalid route or metric", () => {
    expect(() =>
      evaluateCwvMetric("unknown" as CwvRoute, "lcpMs", 1000)
    ).toThrow(TypeError);
    expect(() =>
      evaluateCwvMetric("home", "fidMs" as CwvMetric, 100)
    ).toThrow(TypeError);
  });
});
