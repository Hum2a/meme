/**
 * Core Web Vitals (CWV) performance budgets and evaluation helpers.
 *
 * Covers:
 * - PRJ-5080: Per-route Core Web Vitals budgets for home, template, editor, and meme_page.
 */

export type CwvRoute = "home" | "template" | "editor" | "meme_page";

export type CwvMetric = "lcpMs" | "inpMs" | "cls" | "ttfbMs";

export type CwvStatus = "good" | "needs-improvement" | "poor";

export interface CwvRouteBudget {
  lcpMs: number;
  inpMs: number;
  cls: number;
  ttfbMs: number;
}

export interface CwvEvaluation {
  status: CwvStatus;
  budget: number;
  value: number;
  ratio: number;
}

/**
 * Multiplier above the target "good" budget at which a metric crosses
 * from "needs-improvement" into "poor".
 */
const NEEDS_IMPROVEMENT_MAX_RATIO = 1.6;

/**
 * Per-route "good" target budgets for Core Web Vitals.
 */
export const CWV_BUDGETS: Readonly<Record<CwvRoute, Readonly<CwvRouteBudget>>> = {
  home: {
    lcpMs: 2200,
    inpMs: 150,
    cls: 0.1,
    ttfbMs: 600,
  },
  template: {
    lcpMs: 2500,
    inpMs: 200,
    cls: 0.1,
    ttfbMs: 800,
  },
  editor: {
    lcpMs: 3000,
    inpMs: 200,
    cls: 0.1,
    ttfbMs: 1000,
  },
  meme_page: {
    lcpMs: 2000,
    inpMs: 150,
    cls: 0.05,
    ttfbMs: 600,
  },
} as const;

/**
 * Evaluate a measured Core Web Vitals value against the route's budget.
 *
 * Throws a `RangeError` if `value` is negative, `NaN`, or non-finite,
 * and a `TypeError` if `route` or `metric` is not recognized.
 */
export function evaluateCwvMetric(
  route: CwvRoute,
  metric: CwvMetric,
  value: number
): CwvEvaluation {
  const routeBudget = CWV_BUDGETS[route];
  if (!routeBudget) {
    throw new TypeError(`Unknown CWV route: ${String(route)}`);
  }

  if (!(metric in routeBudget)) {
    throw new TypeError(`Unknown CWV metric: ${String(metric)}`);
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `CWV metric value must be a finite non-negative number, received: ${String(value)}`
    );
  }

  const budget = routeBudget[metric];
  const ratio = value / budget;

  let status: CwvStatus;
  if (value <= budget) {
    status = "good";
  } else if (value <= budget * NEEDS_IMPROVEMENT_MAX_RATIO) {
    status = "needs-improvement";
  } else {
    status = "poor";
  }

  return {
    status,
    budget,
    value,
    ratio,
  };
}
