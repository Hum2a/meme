/**
 * Slice-I Performance, Images & Bundle Optimisation Suite.
 *
 * Pure TypeScript module with zero Node-only dependencies.
 * Covers PRJ-5081, 5082, 5085, 5087, 5088, 5089, 5090, 5091, 5095, 5096,
 * 5097, 5099, 5100, 5101, 5102, 5103, 5104, 5105, 5106, 5107.
 */

const BYTES_PER_KB = 1024;
const DEFAULT_PUBLIC_ORIGIN = "https://meme.humza.website";

// ============================================================================
// 1. CWV Attribution Reporter
// ============================================================================

export type CwvMetricName = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
export type CwvRating = "good" | "needs-improvement" | "poor";

export interface CwvThreshold {
  readonly good: number;
  readonly poor: number;
  readonly unit: "ms" | "unitless";
}

export const CWV_THRESHOLDS: Readonly<Record<CwvMetricName, CwvThreshold>> = {
  LCP: { good: 2500, poor: 4000, unit: "ms" },
  INP: { good: 200, poor: 500, unit: "ms" },
  CLS: { good: 0.1, poor: 0.25, unit: "unitless" },
  FCP: { good: 1800, poor: 3000, unit: "ms" },
  TTFB: { good: 800, poor: 1800, unit: "ms" },
};

export interface CwvAttributionMeta {
  readonly target?: string;
  readonly phase?: string;
  readonly navigationType?: string;
  readonly deviceClass?: "mobile" | "desktop" | "tablet";
  readonly connectionType?: string;
  readonly loadState?: string;
}

export interface CwvMetricSample {
  readonly metric: CwvMetricName;
  readonly value: number;
  readonly route: string;
  readonly timestamp?: number;
  readonly attribution?: CwvAttributionMeta;
}

export interface CwvMetricSummary {
  readonly metric: CwvMetricName;
  readonly count: number;
  readonly p50: number;
  readonly p75: number;
  readonly p95: number;
  readonly rating: CwvRating;
  readonly unit: "ms" | "unitless";
  readonly countsByRating: Readonly<Record<CwvRating, number>>;
  readonly topTargets: readonly { readonly target: string; readonly count: number; readonly maxValue: number }[];
  readonly topPhases: readonly { readonly phase: string; readonly count: number }[];
}

export interface CwvReport {
  readonly generatedAt: number;
  readonly totalSamples: number;
  readonly droppedSamples: number;
  readonly overallPass: boolean;
  readonly metrics: Readonly<Partial<Record<CwvMetricName, CwvMetricSummary>>>;
  readonly beaconPayload: {
    readonly v: 1;
    readonly ts: number;
    readonly samples: readonly {
      readonly m: CwvMetricName;
      readonly v: number;
      readonly r: CwvRating;
      readonly p: string;
      readonly t?: string;
      readonly ph?: string;
    }[];
  };
}

export function rateCwvMetric(metric: CwvMetricName, value: number): CwvRating {
  const threshold = CWV_THRESHOLDS[metric];
  if (!Number.isFinite(value) || value < 0) {
    return "poor";
  }
  if (value <= threshold.good) {
    return "good";
  }
  if (value <= threshold.poor) {
    return "needs-improvement";
  }
  return "poor";
}

function sanitizeRoutePath(route: string): string {
  const trimmed = route.trim();
  if (!trimmed) {
    return "/";
  }
  const withoutHash = trimmed.split("#")[0] ?? "/";
  const withoutQuery = withoutHash.split("?")[0] ?? "/";
  try {
    if (/^https?:\/\//i.test(withoutQuery)) {
      return new URL(withoutQuery).pathname || "/";
    }
  } catch {
    return "/";
  }
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

function computePercentile(sortedValues: readonly number[], percentile: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  if (sortedValues.length === 1) {
    return sortedValues[0];
  }
  const idx = Math.ceil((percentile / 100) * sortedValues.length) - 1;
  const clamped = Math.max(0, Math.min(sortedValues.length - 1, idx));
  return sortedValues[clamped];
}

function roundMetric(metric: CwvMetricName, value: number): number {
  return metric === "CLS" ? Math.round(value * 10000) / 10000 : Math.round(value * 100) / 100;
}

export function buildCwvAttributionReport(
  samples: readonly CwvMetricSample[],
  options: { readonly now?: number; readonly maxBeaconSamples?: number } = {},
): CwvReport {
  const now = options.now ?? Date.now();
  const maxBeaconSamples = Math.max(1, options.maxBeaconSamples ?? 50);

  const grouped = new Map<CwvMetricName, CwvMetricSample[]>();
  const beaconSamples: Array<{
    m: CwvMetricName;
    v: number;
    r: CwvRating;
    p: string;
    t?: string;
    ph?: string;
  }> = [];
  let droppedSamples = 0;

  for (const sample of samples) {
    if (
      !sample ||
      !(sample.metric in CWV_THRESHOLDS) ||
      typeof sample.value !== "number" ||
      !Number.isFinite(sample.value) ||
      sample.value < 0
    ) {
      droppedSamples += 1;
      continue;
    }

    const sanitizedRoute = sanitizeRoutePath(sample.route);
    const normalized: CwvMetricSample = {
      ...sample,
      route: sanitizedRoute,
    };
    const bucket = grouped.get(sample.metric) ?? [];
    bucket.push(normalized);
    grouped.set(sample.metric, bucket);

    if (beaconSamples.length < maxBeaconSamples) {
      const entry: {
        m: CwvMetricName;
        v: number;
        r: CwvRating;
        p: string;
        t?: string;
        ph?: string;
      } = {
        m: sample.metric,
        v: roundMetric(sample.metric, sample.value),
        r: rateCwvMetric(sample.metric, sample.value),
        p: sanitizedRoute,
      };
      if (sample.attribution?.target) {
        entry.t = sample.attribution.target.slice(0, 80);
      }
      if (sample.attribution?.phase) {
        entry.ph = sample.attribution.phase.slice(0, 40);
      }
      beaconSamples.push(entry);
    }
  }

  const metrics: Partial<Record<CwvMetricName, CwvMetricSummary>> = {};
  let overallPass = true;

  for (const [metric, list] of grouped.entries()) {
    const sorted = list.map((s) => s.value).sort((a, b) => a - b);
    const countsByRating: Record<CwvRating, number> = {
      good: 0,
      "needs-improvement": 0,
      poor: 0,
    };
    const targetMap = new Map<string, { count: number; maxValue: number }>();
    const phaseMap = new Map<string, number>();

    for (const item of list) {
      countsByRating[rateCwvMetric(metric, item.value)] += 1;
      const target = item.attribution?.target?.trim();
      if (target) {
        const prev = targetMap.get(target);
        targetMap.set(target, {
          count: (prev?.count ?? 0) + 1,
          maxValue: Math.max(prev?.maxValue ?? 0, item.value),
        });
      }
      const phase = item.attribution?.phase?.trim();
      if (phase) {
        phaseMap.set(phase, (phaseMap.get(phase) ?? 0) + 1);
      }
    }

    const p50 = roundMetric(metric, computePercentile(sorted, 50));
    const p75 = roundMetric(metric, computePercentile(sorted, 75));
    const p95 = roundMetric(metric, computePercentile(sorted, 95));
    const rating = rateCwvMetric(metric, p75);
    if (rating === "poor") {
      overallPass = false;
    }

    const topTargets = Array.from(targetMap.entries())
      .map(([target, stat]) => ({
        target,
        count: stat.count,
        maxValue: roundMetric(metric, stat.maxValue),
      }))
      .sort((a, b) => b.maxValue - a.maxValue || b.count - a.count)
      .slice(0, 5);

    const topPhases = Array.from(phaseMap.entries())
      .map(([phase, count]) => ({ phase, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    metrics[metric] = {
      metric,
      count: list.length,
      p50,
      p75,
      p95,
      rating,
      unit: CWV_THRESHOLDS[metric].unit,
      countsByRating,
      topTargets,
      topPhases,
    };
  }

  return {
    generatedAt: now,
    totalSamples: samples.length - droppedSamples,
    droppedSamples,
    overallPass,
    metrics,
    beaconPayload: {
      v: 1,
      ts: now,
      samples: beaconSamples,
    },
  };
}

// ============================================================================
// 2. INP Long-Task Chunker & Input Debouncer
// ============================================================================

export const LONG_TASK_THRESHOLD_MS = 50;

export function isLongTask(durationMs: number, thresholdMs: number = LONG_TASK_THRESHOLD_MS): boolean {
  return Number.isFinite(durationMs) && durationMs > thresholdMs;
}

export function computeTaskFrameBudget(targetFps: number = 60, reservedMs: number = 4): number {
  const safeFps = Number.isFinite(targetFps) && targetFps > 0 ? targetFps : 60;
  const safeReserve = Number.isFinite(reservedMs) && reservedMs >= 0 ? reservedMs : 4;
  return Math.max(4, Math.round((1000 / safeFps - safeReserve) * 100) / 100);
}

export interface ChunkedWorkOptions {
  readonly chunkSize?: number;
  readonly frameBudgetMs?: number;
  readonly now?: () => number;
  readonly yieldToMain?: () => Promise<void>;
  readonly signal?: AbortSignal;
}

export interface ChunkedWorkResult<R> {
  readonly results: R[];
  readonly batches: number;
  readonly yields: number;
  readonly aborted: boolean;
  readonly totalDurationMs: number;
  readonly maxBatchDurationMs: number;
}

function defaultNow(): number {
  if (typeof globalThis.performance !== "undefined" && typeof globalThis.performance.now === "function") {
    return globalThis.performance.now();
  }
  return Date.now();
}

function defaultYieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function chunkWorkItems<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => R,
  options: ChunkedWorkOptions = {},
): Promise<ChunkedWorkResult<R>> {
  const chunkSize = Math.max(1, Math.floor(options.chunkSize ?? 25));
  const frameBudgetMs = Math.max(4, options.frameBudgetMs ?? computeTaskFrameBudget(60, 4));
  const now = options.now ?? defaultNow;
  const yieldToMain = options.yieldToMain ?? defaultYieldToMain;
  const signal = options.signal;

  const results: R[] = [];
  const startTotal = now();
  let batchStart = startTotal;
  let itemsInBatch = 0;
  let batches = items.length > 0 ? 1 : 0;
  let yields = 0;
  let maxBatchDurationMs = 0;
  let aborted = false;

  for (let i = 0; i < items.length; i += 1) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }

    results.push(worker(items[i], i));
    itemsInBatch += 1;

    const batchElapsed = Math.max(0, now() - batchStart);
    const hasMore = i + 1 < items.length;
    if (hasMore && (itemsInBatch >= chunkSize || batchElapsed >= frameBudgetMs)) {
      maxBatchDurationMs = Math.max(maxBatchDurationMs, batchElapsed);
      yields += 1;
      await yieldToMain();
      if (signal?.aborted) {
        aborted = true;
        break;
      }
      batchStart = now();
      itemsInBatch = 0;
      batches += 1;
    }
  }

  if (itemsInBatch > 0) {
    maxBatchDurationMs = Math.max(maxBatchDurationMs, Math.max(0, now() - batchStart));
  }

  return {
    results,
    batches,
    yields,
    aborted,
    totalDurationMs: Math.round(Math.max(0, now() - startTotal) * 100) / 100,
    maxBatchDurationMs: Math.round(maxBatchDurationMs * 100) / 100,
  };
}

export interface DebouncerOptions {
  readonly waitMs: number;
  readonly maxWaitMs?: number;
  readonly leading?: boolean;
  readonly trailing?: boolean;
  readonly now?: () => number;
  readonly setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface InputDebouncer<Args extends unknown[]> {
  call(...args: Args): void;
  cancel(): void;
  flush(): void;
  pending(): boolean;
}

export function createInputDebouncer<Args extends unknown[]>(
  fn: (...args: Args) => void,
  options: DebouncerOptions,
): InputDebouncer<Args> {
  const waitMs = Math.max(0, options.waitMs);
  const maxWaitMs = options.maxWaitMs !== undefined ? Math.max(waitMs, options.maxWaitMs) : undefined;
  const leading = options.leading ?? false;
  const trailing = options.trailing ?? true;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id));

  let timerId: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Args | null = null;
  let lastInvokeTime = 0;
  let firstPendingTime: number | null = null;

  const clearPendingTimer = (): void => {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  };

  const invoke = (args: Args): void => {
    lastInvokeTime = now();
    firstPendingTime = null;
    lastArgs = null;
    fn(...args);
  };

  const schedule = (delay: number): void => {
    clearPendingTimer();
    timerId = setTimer(() => {
      timerId = null;
      if (trailing && lastArgs !== null) {
        invoke(lastArgs);
      } else {
        firstPendingTime = null;
        lastArgs = null;
      }
    }, delay);
  };

  return {
    call(...args: Args): void {
      const current = now();
      const isInvokingLeading = leading && timerId === null && firstPendingTime === null;

      if (firstPendingTime === null) {
        firstPendingTime = current;
      }
      lastArgs = args;

      if (isInvokingLeading) {
        lastInvokeTime = current;
        fn(...args);
        if (trailing) {
          schedule(waitMs);
        } else {
          lastArgs = null;
          firstPendingTime = null;
        }
        return;
      }

      if (maxWaitMs !== undefined) {
        const waitedSinceFirst = current - firstPendingTime;
        const waitedSinceLast = lastInvokeTime > 0 ? current - lastInvokeTime : waitedSinceFirst;
        if (waitedSinceFirst >= maxWaitMs && waitedSinceLast >= maxWaitMs) {
          clearPendingTimer();
          invoke(args);
          return;
        }
        const remainingMax = Math.max(0, maxWaitMs - waitedSinceFirst);
        schedule(Math.min(waitMs, remainingMax));
        return;
      }

      schedule(waitMs);
    },

    cancel(): void {
      clearPendingTimer();
      lastArgs = null;
      firstPendingTime = null;
    },

    flush(): void {
      if (timerId !== null) {
        clearPendingTimer();
      }
      if (lastArgs !== null) {
        invoke(lastArgs);
      }
    },

    pending(): boolean {
      return timerId !== null || lastArgs !== null;
    },
  };
}

// ============================================================================
// 3. 2-Weight Font Subset Manifest
// ============================================================================

export interface FontSubsetEntry {
  readonly family: string;
  readonly weight: 400 | 500 | 600 | 700;
  readonly style: "normal" | "italic";
  readonly href: string;
  readonly format: "woff2";
  readonly unicodeRange: string;
  readonly display: "swap" | "optional";
  readonly estimatedBytes: number;
  readonly critical: boolean;
  readonly license: string;
  readonly fallbackStack: string;
}

export const MAX_FONT_WEIGHTS_PER_FAMILY = 2;
export const MAX_FONT_SUBSET_TOTAL_BYTES = 60 * BYTES_PER_KB;
export const MAX_FONT_PRELOADS = 2;

export const FONT_SUBSET_MANIFEST: readonly FontSubsetEntry[] = [
  {
    family: "Inter",
    weight: 400,
    style: "normal",
    href: "/fonts/inter-400-latin.woff2",
    format: "woff2",
    unicodeRange: "U+0000-00FF, U+0131, U+0152-0153, U+2000-206F, U+20AC",
    display: "swap",
    estimatedBytes: 18432,
    critical: true,
    license: "OFL-1.1",
    fallbackStack: "ui-sans-serif, system-ui, -apple-system, sans-serif",
  },
  {
    family: "Inter",
    weight: 700,
    style: "normal",
    href: "/fonts/inter-700-latin.woff2",
    format: "woff2",
    unicodeRange: "U+0000-00FF, U+0131, U+0152-0153, U+2000-206F, U+20AC",
    display: "swap",
    estimatedBytes: 19456,
    critical: true,
    license: "OFL-1.1",
    fallbackStack: "ui-sans-serif, system-ui, -apple-system, sans-serif",
  },
  {
    family: "Anton",
    weight: 400,
    style: "normal",
    href: "/fonts/anton-400-latin.woff2",
    format: "woff2",
    unicodeRange: "U+0000-00FF, U+0131, U+0152-0153, U+2000-206F",
    display: "swap",
    estimatedBytes: 14336,
    critical: false,
    license: "OFL-1.1",
    fallbackStack: "'Archivo Black', Impact, 'Arial Black', sans-serif",
  },
];

export interface FontManifestValidation {
  readonly pass: boolean;
  readonly totalBytes: number;
  readonly weightsByFamily: Readonly<Record<string, readonly number[]>>;
  readonly issues: readonly string[];
}

export function validateFontSubsetManifest(
  entries: readonly FontSubsetEntry[],
  options: { readonly maxWeightsPerFamily?: number; readonly maxTotalBytes?: number } = {},
): FontManifestValidation {
  const maxWeights = options.maxWeightsPerFamily ?? MAX_FONT_WEIGHTS_PER_FAMILY;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_FONT_SUBSET_TOTAL_BYTES;
  const issues: string[] = [];
  const familyWeights = new Map<string, Set<number>>();
  let totalBytes = 0;

  for (const entry of entries) {
    totalBytes += Math.max(0, entry.estimatedBytes);
    const set = familyWeights.get(entry.family) ?? new Set<number>();
    set.add(entry.weight);
    familyWeights.set(entry.family, set);

    if (entry.family.toLowerCase() === "impact") {
      issues.push("Proprietary font 'Impact' must not be bundled as a webfont");
    }
    if (entry.format !== "woff2") {
      issues.push(`${entry.family} ${entry.weight}: format must be woff2`);
    }
    if (!entry.href.endsWith(".woff2")) {
      issues.push(`${entry.family} ${entry.weight}: href must reference a .woff2 asset`);
    }
    if (entry.display !== "swap" && entry.display !== "optional") {
      issues.push(`${entry.family} ${entry.weight}: display must be swap or optional`);
    }
    if (!entry.unicodeRange.trim()) {
      issues.push(`${entry.family} ${entry.weight}: missing unicodeRange subset declaration`);
    }
    if (!entry.license.trim()) {
      issues.push(`${entry.family} ${entry.weight}: missing font license metadata`);
    }
  }

  const weightsByFamily: Record<string, number[]> = {};
  for (const [family, weights] of familyWeights.entries()) {
    const sorted = Array.from(weights).sort((a, b) => a - b);
    weightsByFamily[family] = sorted;
    if (sorted.length > maxWeights) {
      issues.push(`${family}: ${sorted.length} weights exceeds max of ${maxWeights}`);
    }
  }

  if (totalBytes > maxTotalBytes) {
    issues.push(`Total font budget ${totalBytes} B exceeds max ${maxTotalBytes} B`);
  }

  return {
    pass: issues.length === 0,
    totalBytes,
    weightsByFamily,
    issues,
  };
}

export interface FontPreloadLink {
  readonly rel: "preload";
  readonly as: "font";
  readonly type: "font/woff2";
  readonly href: string;
  readonly crossOrigin: "anonymous";
}

export function buildFontPreloadLinks(
  entries: readonly FontSubsetEntry[],
  maxPreloads: number = MAX_FONT_PRELOADS,
): FontPreloadLink[] {
  const seen = new Set<string>();
  const links: FontPreloadLink[] = [];
  for (const entry of entries) {
    if (!entry.critical || seen.has(entry.href)) {
      continue;
    }
    seen.add(entry.href);
    links.push({
      rel: "preload",
      as: "font",
      type: "font/woff2",
      href: entry.href,
      crossOrigin: "anonymous",
    });
    if (links.length >= Math.max(0, maxPreloads)) {
      break;
    }
  }
  return links;
}

// ============================================================================
// 4. Critical CSS & Prefetch/Preload Planner
// ============================================================================

export const CRITICAL_CSS_BUDGET_BYTES = 14 * BYTES_PER_KB;

export interface CriticalCssPlan {
  readonly criticalCss: string;
  readonly deferredCss: string;
  readonly criticalBytes: number;
  readonly deferredBytes: number;
  readonly totalBytes: number;
  readonly withinBudget: boolean;
}

function utf8ByteLength(input: string): number {
  let bytes = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function splitTopLevelCssBlocks(css: string): string[] {
  const blocks: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        const block = css.slice(start, i + 1).trim();
        if (block) {
          blocks.push(block);
        }
        start = i + 1;
      }
    } else if (ch === ";" && depth === 0) {
      const stmt = css.slice(start, i + 1).trim();
      if (stmt) {
        blocks.push(stmt);
      }
      start = i + 1;
    }
  }

  const tail = css.slice(start).trim();
  if (tail) {
    blocks.push(tail);
  }
  return blocks;
}

export function extractCriticalCssRules(
  css: string,
  criticalSelectors: readonly string[] = [":root", "html", "body", "#root", "@theme", "@font-face", "prefers-reduced-motion"],
  budgetBytes: number = CRITICAL_CSS_BUDGET_BYTES,
): CriticalCssPlan {
  const blocks = splitTopLevelCssBlocks(css);
  const criticalBlocks: string[] = [];
  const deferredBlocks: string[] = [];
  const normalizedSelectors = criticalSelectors.map((s) => s.trim().toLowerCase()).filter(Boolean);

  for (const block of blocks) {
    const header = (block.split("{")[0] ?? block).toLowerCase();
    const isCritical = normalizedSelectors.some((sel) => header.includes(sel));
    if (isCritical) {
      criticalBlocks.push(block);
    } else {
      deferredBlocks.push(block);
    }
  }

  const criticalCss = criticalBlocks.join("\n");
  const deferredCss = deferredBlocks.join("\n");
  const criticalBytes = utf8ByteLength(criticalCss);
  const deferredBytes = utf8ByteLength(deferredCss);
  const totalBytes = criticalBytes + deferredBytes;

  return {
    criticalCss,
    deferredCss,
    criticalBytes,
    deferredBytes,
    totalBytes,
    withinBudget: criticalBytes <= budgetBytes,
  };
}

export type ResourceHintRel = "preload" | "modulepreload" | "prefetch" | "preconnect";
export type RouteId = "editor" | "templates" | "gallery" | "captions" | "agent" | "admin" | "design" | "api-docs" | "status";

export interface ResourceHint {
  readonly rel: ResourceHintRel;
  readonly href: string;
  readonly as?: "script" | "style" | "font" | "image" | "fetch";
  readonly crossOrigin?: "anonymous";
  readonly priority: "high" | "low";
  readonly reason: string;
}

const ROUTE_PREFETCH_GRAPH: Readonly<Record<RouteId, readonly string[]>> = {
  editor: ["/assets/chunk-templates.js", "/assets/chunk-gallery.js"],
  templates: ["/assets/chunk-gallery.js"],
  gallery: ["/assets/chunk-templates.js"],
  captions: ["/assets/chunk-agent.js"],
  agent: ["/api-docs.html"],
  admin: [],
  design: [],
  "api-docs": ["/llms-full.txt"],
  status: [],
};

export function planResourceHints(
  activeRoute: RouteId,
  options: { readonly maxPreloads?: number; readonly includeFonts?: boolean } = {},
): ResourceHint[] {
  const maxPreloads = Math.max(1, options.maxPreloads ?? 4);
  const includeFonts = options.includeFonts ?? true;
  const hints: ResourceHint[] = [];
  const seen = new Set<string>();

  const pushUnique = (hint: ResourceHint): void => {
    const key = `${hint.rel}:${hint.href}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    hints.push(hint);
  };

  let preloadCount = 0;
  if (includeFonts) {
    for (const fontLink of buildFontPreloadLinks(FONT_SUBSET_MANIFEST, Math.min(MAX_FONT_PRELOADS, maxPreloads))) {
      pushUnique({
        rel: "preload",
        href: fontLink.href,
        as: "font",
        crossOrigin: "anonymous",
        priority: "high",
        reason: "Critical UI font subset",
      });
      preloadCount += 1;
    }
  }

  if (preloadCount < maxPreloads) {
    pushUnique({
      rel: "modulepreload",
      href: "/assets/index-core.js",
      priority: "high",
      reason: `Active route '${activeRoute}' core shell`,
    });
    preloadCount += 1;
  }

  const nextAssets = ROUTE_PREFETCH_GRAPH[activeRoute] ?? [];
  for (const href of nextAssets) {
    pushUnique({
      rel: "prefetch",
      href,
      as: href.endsWith(".js") ? "script" : undefined,
      priority: "low",
      reason: `Likely next navigation from '${activeRoute}'`,
    });
  }

  return hints;
}

// ============================================================================
// 5. Third-Party Script Zero-Budget Auditor
// ============================================================================

export interface ScriptTagDescriptor {
  readonly src?: string;
  readonly inlineContent?: string;
  readonly integrity?: string;
  readonly async?: boolean;
  readonly defer?: boolean;
  readonly estimatedBytes?: number;
}

export interface ThirdPartyBudgetPolicy {
  readonly sameOrigin?: string;
  readonly maxThirdPartyScripts?: number;
  readonly maxThirdPartyBytes?: number;
  readonly allowedOrigins?: readonly string[];
  readonly requireSriForAllowedExternal?: boolean;
}

export const THIRD_PARTY_SCRIPT_BUDGET: Required<ThirdPartyBudgetPolicy> = {
  sameOrigin: DEFAULT_PUBLIC_ORIGIN,
  maxThirdPartyScripts: 0,
  maxThirdPartyBytes: 0,
  allowedOrigins: [],
  requireSriForAllowedExternal: true,
};

export interface ThirdPartyAuditViolation {
  readonly code: "disallowed_origin" | "budget_exceeded" | "missing_sri" | "inline_tracker" | "invalid_src";
  readonly target: string;
  readonly message: string;
}

export interface ThirdPartyAuditResult {
  readonly pass: boolean;
  readonly thirdPartyCount: number;
  readonly thirdPartyBytes: number;
  readonly inlineTrackerHits: readonly string[];
  readonly violations: readonly ThirdPartyAuditViolation[];
}

const INLINE_TRACKER_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "gtag", pattern: /\bgtag\s*\(/i },
  { label: "googletagmanager", pattern: /googletagmanager\.com/i },
  { label: "fbq", pattern: /\bfbq\s*\(/i },
  { label: "hotjar", pattern: /\bhj\s*\(|hotjar\.com/i },
  { label: "segment", pattern: /analytics\.load\s*\(|cdn\.segment\.com/i },
  { label: "clarity", pattern: /clarity\.ms\/tag/i },
  { label: "mixpanel", pattern: /mixpanel\.init\s*\(/i },
];

export function auditThirdPartyScripts(
  scripts: readonly ScriptTagDescriptor[],
  policy: ThirdPartyBudgetPolicy = {},
): ThirdPartyAuditResult {
  const sameOriginUrl = new URL(policy.sameOrigin ?? THIRD_PARTY_SCRIPT_BUDGET.sameOrigin);
  const maxScripts = policy.maxThirdPartyScripts ?? THIRD_PARTY_SCRIPT_BUDGET.maxThirdPartyScripts;
  const maxBytes = policy.maxThirdPartyBytes ?? THIRD_PARTY_SCRIPT_BUDGET.maxThirdPartyBytes;
  const allowedOrigins = new Set(
    (policy.allowedOrigins ?? THIRD_PARTY_SCRIPT_BUDGET.allowedOrigins).map((o) => {
      try {
        return new URL(o).origin;
      } catch {
        return o.trim().toLowerCase();
      }
    }),
  );
  const requireSri = policy.requireSriForAllowedExternal ?? THIRD_PARTY_SCRIPT_BUDGET.requireSriForAllowedExternal;

  const violations: ThirdPartyAuditViolation[] = [];
  const inlineTrackerHits: string[] = [];
  let thirdPartyCount = 0;
  let thirdPartyBytes = 0;

  for (const script of scripts) {
    if (script.inlineContent) {
      for (const tracker of INLINE_TRACKER_PATTERNS) {
        if (tracker.pattern.test(script.inlineContent)) {
          inlineTrackerHits.push(tracker.label);
          violations.push({
            code: "inline_tracker",
            target: tracker.label,
            message: `Inline third-party tracker snippet detected (${tracker.label})`,
          });
        }
      }
    }

    if (!script.src) {
      continue;
    }

    const trimmedSrc = script.src.trim();
    if (!trimmedSrc || (trimmedSrc.startsWith("/") && !trimmedSrc.startsWith("//"))) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmedSrc, sameOriginUrl.origin);
    } catch {
      violations.push({
        code: "invalid_src",
        target: trimmedSrc,
        message: `Malformed script src: ${trimmedSrc}`,
      });
      continue;
    }

    if (parsed.origin === sameOriginUrl.origin) {
      continue;
    }

    thirdPartyCount += 1;
    thirdPartyBytes += Math.max(0, script.estimatedBytes ?? 0);

    if (!allowedOrigins.has(parsed.origin)) {
      violations.push({
        code: "disallowed_origin",
        target: parsed.origin,
        message: `Disallowed third-party script origin: ${parsed.origin}`,
      });
    } else if (requireSri && !script.integrity?.trim()) {
      violations.push({
        code: "missing_sri",
        target: parsed.href,
        message: `Allowed external script missing SRI integrity attribute: ${parsed.href}`,
      });
    }
  }

  if (thirdPartyCount > maxScripts) {
    violations.push({
      code: "budget_exceeded",
      target: "script-count",
      message: `Third-party script count ${thirdPartyCount} exceeds budget ${maxScripts}`,
    });
  }

  if (thirdPartyBytes > maxBytes) {
    violations.push({
      code: "budget_exceeded",
      target: "transfer-bytes",
      message: `Third-party script transfer ${thirdPartyBytes} B exceeds budget ${maxBytes} B`,
    });
  }

  return {
    pass: violations.length === 0,
    thirdPartyCount,
    thirdPartyBytes,
    inlineTrackerHits,
    violations,
  };
}

// ============================================================================
// 6. Weekly CWV Regression Detector
// ============================================================================

export interface WeeklyCwvSnapshot {
  readonly weekLabel: string;
  readonly route: string;
  readonly deviceClass: "mobile" | "desktop" | "all";
  readonly sampleCount: number;
  readonly p75: Readonly<Partial<Record<CwvMetricName, number>>>;
}

export interface CwvRegressionThreshold {
  readonly relativePct: number;
  readonly absoluteDelta: number;
}

export const DEFAULT_CWV_REGRESSION_THRESHOLDS: Readonly<Record<CwvMetricName, CwvRegressionThreshold>> = {
  LCP: { relativePct: 10, absoluteDelta: 250 },
  INP: { relativePct: 10, absoluteDelta: 30 },
  CLS: { relativePct: 20, absoluteDelta: 0.02 },
  FCP: { relativePct: 10, absoluteDelta: 200 },
  TTFB: { relativePct: 15, absoluteDelta: 100 },
};

export type RegressionStatus = "ok" | "warning" | "critical" | "improved" | "insufficient-data";

export interface CwvRegressionItem {
  readonly route: string;
  readonly deviceClass: "mobile" | "desktop" | "all";
  readonly metric: CwvMetricName;
  readonly baselineP75: number;
  readonly currentP75: number;
  readonly delta: number;
  readonly deltaPct: number;
  readonly status: RegressionStatus;
  readonly baselineRating: CwvRating;
  readonly currentRating: CwvRating;
}

export interface CwvRegressionReport {
  readonly baselineWeek: string;
  readonly currentWeek: string;
  readonly hasCritical: boolean;
  readonly hasWarning: boolean;
  readonly items: readonly CwvRegressionItem[];
}

export function detectWeeklyCwvRegressions(
  baseline: readonly WeeklyCwvSnapshot[],
  current: readonly WeeklyCwvSnapshot[],
  options: {
    readonly minSamples?: number;
    readonly thresholds?: Readonly<Record<CwvMetricName, CwvRegressionThreshold>>;
  } = {},
): CwvRegressionReport {
  const minSamples = options.minSamples ?? 50;
  const thresholds = options.thresholds ?? DEFAULT_CWV_REGRESSION_THRESHOLDS;
  const baselineIndex = new Map<string, WeeklyCwvSnapshot>();

  for (const snap of baseline) {
    baselineIndex.set(`${sanitizeRoutePath(snap.route)}::${snap.deviceClass}`, snap);
  }

  const items: CwvRegressionItem[] = [];
  let hasCritical = false;
  let hasWarning = false;

  for (const curr of current) {
    const key = `${sanitizeRoutePath(curr.route)}::${curr.deviceClass}`;
    const base = baselineIndex.get(key);
    if (!base) {
      continue;
    }

    const metricNames: CwvMetricName[] = ["LCP", "INP", "CLS", "FCP", "TTFB"];
    for (const metric of metricNames) {
      const bVal = base.p75[metric];
      const cVal = curr.p75[metric];
      if (bVal === undefined || cVal === undefined) {
        continue;
      }

      const delta = roundMetric(metric, cVal - bVal);
      const deltaPct = bVal > 0 ? Math.round(((cVal - bVal) / bVal) * 1000) / 10 : cVal > 0 ? 100 : 0;
      const baselineRating = rateCwvMetric(metric, bVal);
      const currentRating = rateCwvMetric(metric, cVal);
      const rule = thresholds[metric];

      let status: RegressionStatus = "ok";
      if (base.sampleCount < minSamples || curr.sampleCount < minSamples) {
        status = "insufficient-data";
      } else {
        const crossedWarning = delta >= rule.absoluteDelta && deltaPct >= rule.relativePct;
        const crossedRatingDrop =
          (baselineRating === "good" && currentRating !== "good") ||
          (baselineRating === "needs-improvement" && currentRating === "poor");
        const crossedSevere = delta >= rule.absoluteDelta * 2 && deltaPct >= rule.relativePct * 2;

        if (crossedSevere || (crossedWarning && crossedRatingDrop)) {
          status = "critical";
          hasCritical = true;
        } else if (crossedWarning) {
          status = "warning";
          hasWarning = true;
        } else if (delta <= -rule.absoluteDelta && deltaPct <= -rule.relativePct) {
          status = "improved";
        }
      }

      items.push({
        route: sanitizeRoutePath(curr.route),
        deviceClass: curr.deviceClass,
        metric,
        baselineP75: bVal,
        currentP75: cVal,
        delta,
        deltaPct,
        status,
        baselineRating,
        currentRating,
      });
    }
  }

  return {
    baselineWeek: baseline[0]?.weekLabel ?? "unknown",
    currentWeek: current[0]?.weekLabel ?? "unknown",
    hasCritical,
    hasWarning,
    items,
  };
}

// ============================================================================
// 7. LQIP / Blurhash SVG Placeholder Builder
// ============================================================================

export interface LqipOptions {
  readonly width: number;
  readonly height: number;
  readonly palette?: readonly string[];
  readonly blurStdDev?: number;
  readonly blurHash?: string;
  readonly maxBytes?: number;
}

export interface LqipPlaceholder {
  readonly svg: string;
  readonly dataUri: string;
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: number;
  readonly byteLength: number;
  readonly blurHash: string | null;
  readonly withinBudget: boolean;
}

const HEX_COLOR_RE = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const BASE83_HASH_RE = /^[0-9A-Za-z#$%*+,\-.:;=?@[\]^_{|}~]{6,120}$/;

function safeHexColor(input: string | undefined, fallback: string): string {
  if (!input) {
    return fallback;
  }
  const trimmed = input.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function buildLqipSvgPlaceholder(options: LqipOptions): LqipPlaceholder {
  const width = Math.max(1, Math.min(4096, Math.round(options.width || 1080)));
  const height = Math.max(1, Math.min(4096, Math.round(options.height || 1080)));
  const blurStdDev = Math.max(0, Math.min(40, Math.round(options.blurStdDev ?? 12)));
  const maxBytes = Math.max(256, options.maxBytes ?? 1024);

  const rawPalette = options.palette && options.palette.length > 0 ? options.palette : ["#18181b", "#312e81", "#0f172a"];
  const c0 = safeHexColor(rawPalette[0], "#18181b");
  const c1 = safeHexColor(rawPalette[1] ?? rawPalette[0], "#312e81");
  const c2 = safeHexColor(rawPalette[2] ?? rawPalette[1] ?? rawPalette[0], "#0f172a");

  const validBlurHash = options.blurHash && BASE83_HASH_RE.test(options.blurHash) ? options.blurHash : null;
  const viewBoxW = 32;
  const viewBoxH = Math.max(1, Math.round((height / width) * viewBoxW));

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxW} ${viewBoxH}" preserveAspectRatio="xMidYMid slice">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${c0}"/>`,
    `<stop offset="55%" stop-color="${c1}"/>`,
    `<stop offset="100%" stop-color="${c2}"/>`,
    `</linearGradient>`,
    `<filter id="b"><feGaussianBlur stdDeviation="${blurStdDev}"/></filter></defs>`,
    `<rect width="${viewBoxW}" height="${viewBoxH}" fill="url(#g)" filter="url(#b)"/>`,
    `</svg>`,
  ].join("");

  const encoded = encodeURIComponent(svg)
    .replace(/%20/g, " ")
    .replace(/%3D/g, "=")
    .replace(/%3A/g, ":")
    .replace(/%2F/g, "/");
  const dataUri = `data:image/svg+xml;charset=utf-8,${encoded}`;
  const byteLength = utf8ByteLength(dataUri);

  return {
    svg,
    dataUri,
    width,
    height,
    aspectRatio: Math.round((width / height) * 1000) / 1000,
    byteLength,
    blurHash: validBlurHash,
    withinBudget: byteLength <= maxBytes,
  };
}

// ============================================================================
// 8. Template Ingestion Pipeline Validator
// ============================================================================

export interface TemplateSlotBounds {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TemplateAssetCandidate {
  readonly slug: string;
  readonly title: string;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly rawBytes: number;
  readonly optimizedBytes?: number;
  readonly license: string;
  readonly altText: string;
  readonly slots: readonly TemplateSlotBounds[];
  readonly svgContent?: string;
}

export interface TemplateIngestionLimits {
  readonly maxRawBytes: number;
  readonly maxOptimizedBytes: number;
  readonly minDimensionPx: number;
  readonly maxDimensionPx: number;
  readonly minAspectRatio: number;
  readonly maxAspectRatio: number;
  readonly maxSlots: number;
  readonly allowedMimeTypes: readonly string[];
  readonly allowedLicenses: readonly string[];
}

export const DEFAULT_TEMPLATE_INGESTION_LIMITS: TemplateIngestionLimits = {
  maxRawBytes: 8 * 1024 * 1024,
  maxOptimizedBytes: 350 * BYTES_PER_KB,
  minDimensionPx: 320,
  maxDimensionPx: 4096,
  minAspectRatio: 0.35,
  maxAspectRatio: 3.0,
  maxSlots: 20,
  allowedMimeTypes: ["image/webp", "image/avif", "image/png", "image/jpeg", "image/svg+xml"],
  allowedLicenses: ["cc0", "cc0-1.0", "public-domain", "original", "mit", "ofl-1.1"],
};

export interface TemplateIngestionIssue {
  readonly field: string;
  readonly message: string;
}

export interface TemplateIngestionResult {
  readonly valid: boolean;
  readonly issues: readonly TemplateIngestionIssue[];
  readonly recommendedWidths: readonly number[];
  readonly recommendedFormats: readonly ("avif" | "webp" | "png")[];
  readonly aspectRatio: number;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNSAFE_SVG_RE = /<script\b|javascript:|on[a-z]+\s*=|<foreignObject\b/i;

export function validateTemplateIngestionCandidate(
  candidate: TemplateAssetCandidate,
  limits: TemplateIngestionLimits = DEFAULT_TEMPLATE_INGESTION_LIMITS,
): TemplateIngestionResult {
  const issues: TemplateIngestionIssue[] = [];

  if (!SLUG_RE.test(candidate.slug)) {
    issues.push({ field: "slug", message: "Slug must be lowercase kebab-case" });
  }
  if (!candidate.title.trim()) {
    issues.push({ field: "title", message: "Template title is required" });
  }
  if (!candidate.altText.trim() || candidate.altText.trim().length < 8) {
    issues.push({ field: "altText", message: "Accessible altText must be at least 8 characters" });
  }
  if (!limits.allowedMimeTypes.includes(candidate.mimeType.toLowerCase())) {
    issues.push({ field: "mimeType", message: `Unsupported MIME type: ${candidate.mimeType}` });
  }
  if (!limits.allowedLicenses.includes(candidate.license.trim().toLowerCase())) {
    issues.push({ field: "license", message: `Disallowed or unverified license: ${candidate.license}` });
  }
  if (candidate.rawBytes <= 0 || candidate.rawBytes > limits.maxRawBytes) {
    issues.push({ field: "rawBytes", message: `Raw size must be between 1 and ${limits.maxRawBytes} bytes` });
  }
  if (candidate.optimizedBytes !== undefined && candidate.optimizedBytes > limits.maxOptimizedBytes) {
    issues.push({
      field: "optimizedBytes",
      message: `Optimized size ${candidate.optimizedBytes} B exceeds ${limits.maxOptimizedBytes} B budget`,
    });
  }

  const aspectRatio =
    candidate.height > 0 ? Math.round((candidate.width / candidate.height) * 1000) / 1000 : 0;

  if (
    candidate.width < limits.minDimensionPx ||
    candidate.width > limits.maxDimensionPx ||
    candidate.height < limits.minDimensionPx ||
    candidate.height > limits.maxDimensionPx
  ) {
    issues.push({
      field: "dimensions",
      message: `Dimensions ${candidate.width}x${candidate.height} outside [${limits.minDimensionPx}, ${limits.maxDimensionPx}]`,
    });
  }
  if (aspectRatio < limits.minAspectRatio || aspectRatio > limits.maxAspectRatio) {
    issues.push({
      field: "aspectRatio",
      message: `Aspect ratio ${aspectRatio} outside [${limits.minAspectRatio}, ${limits.maxAspectRatio}]`,
    });
  }

  if (candidate.slots.length > limits.maxSlots) {
    issues.push({ field: "slots", message: `Slot count ${candidate.slots.length} exceeds max ${limits.maxSlots}` });
  }

  for (const slot of candidate.slots) {
    const outOfBounds =
      slot.x < 0 ||
      slot.y < 0 ||
      slot.width <= 0 ||
      slot.height <= 0 ||
      slot.x + slot.width > 1.001 ||
      slot.y + slot.height > 1.001;
    if (outOfBounds) {
      issues.push({ field: `slots.${slot.id}`, message: `Slot '${slot.id}' exceeds normalized [0, 1] bounds` });
    }
  }

  if (candidate.mimeType.toLowerCase() === "image/svg+xml" && candidate.svgContent) {
    if (UNSAFE_SVG_RE.test(candidate.svgContent)) {
      issues.push({ field: "svgContent", message: "SVG contains disallowed executable markup" });
    }
  }

  const baseWidths = [320, 640, 1080];
  const recommendedWidths = baseWidths.filter((w) => w <= Math.max(320, candidate.width));

  return {
    valid: issues.length === 0,
    issues,
    recommendedWidths: recommendedWidths.length > 0 ? recommendedWidths : [320],
    recommendedFormats: candidate.mimeType.toLowerCase() === "image/svg+xml" ? ["png", "webp", "avif"] : ["avif", "webp", "png"],
    aspectRatio,
  };
}

// ============================================================================
// 9. Animated GIF / WebP / MP4 Compression Planner
// ============================================================================

export type AnimatedFormat = "gif" | "webp" | "mp4" | "webm";

export interface AnimatedSourceSpec {
  readonly width: number;
  readonly height: number;
  readonly durationSeconds: number;
  readonly fps: number;
  readonly hasTransparency?: boolean;
  readonly preferredFormat?: AnimatedFormat;
}

export const ANIMATED_EXPORT_LIMITS = {
  maxDurationSeconds: 15,
  maxWidth: 1080,
  maxFps: 24,
  maxBytes: {
    gif: 8 * 1024 * 1024,
    webp: 4 * 1024 * 1024,
    mp4: 6 * 1024 * 1024,
    webm: 5 * 1024 * 1024,
  },
} as const;

export interface AnimatedCompressionPlan {
  readonly format: AnimatedFormat;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationSeconds: number;
  readonly quality: number;
  readonly gifColors?: 64 | 128 | 256;
  readonly estimatedBytes: number;
  readonly budgetBytes: number;
  readonly withinBudget: boolean;
  readonly offloadToRenderWorker: boolean;
  readonly rationale: string;
}

const FORMAT_BPP: Readonly<Record<AnimatedFormat, number>> = {
  gif: 0.42,
  webp: 0.14,
  webm: 0.08,
  mp4: 0.09,
};

export function planAnimatedCompression(source: AnimatedSourceSpec): AnimatedCompressionPlan {
  const durationSeconds = Math.max(0.5, Math.min(ANIMATED_EXPORT_LIMITS.maxDurationSeconds, source.durationSeconds));
  const format: AnimatedFormat =
    source.preferredFormat ?? (source.hasTransparency ? "webp" : "mp4");

  const maxTargetWidth = format === "gif" ? 720 : ANIMATED_EXPORT_LIMITS.maxWidth;
  const scale = source.width > maxTargetWidth ? maxTargetWidth / source.width : 1;
  const width = Math.max(2, Math.round((source.width * scale) / 2) * 2);
  const height = Math.max(2, Math.round((source.height * scale) / 2) * 2);

  const maxTargetFps = format === "gif" ? 15 : format === "webp" ? 18 : ANIMATED_EXPORT_LIMITS.maxFps;
  const fps = Math.max(1, Math.min(maxTargetFps, Math.round(source.fps)));
  const budgetBytes = ANIMATED_EXPORT_LIMITS.maxBytes[format];

  let quality = format === "gif" ? 75 : format === "webp" ? 78 : 80;
  let gifColors: 64 | 128 | 256 | undefined = format === "gif" ? 128 : undefined;
  let estimatedBytes = Math.round((width * height * fps * durationSeconds * FORMAT_BPP[format]) / 8);

  if (estimatedBytes > budgetBytes && format === "gif") {
    gifColors = 64;
    quality = 60;
    estimatedBytes = Math.round(estimatedBytes * 0.65);
  } else if (estimatedBytes > budgetBytes) {
    quality = 65;
    estimatedBytes = Math.round(estimatedBytes * 0.72);
  }

  const totalFrames = fps * durationSeconds;
  const pixelWork = width * height * totalFrames;
  const offloadToRenderWorker = pixelWork > 120_000_000 || estimatedBytes > budgetBytes;

  return {
    format,
    width,
    height,
    fps,
    durationSeconds,
    quality,
    gifColors,
    estimatedBytes,
    budgetBytes,
    withinBudget: estimatedBytes <= budgetBytes,
    offloadToRenderWorker,
    rationale: source.hasTransparency
      ? "Transparency preserved with animated WebP/fallback"
      : format === "mp4"
        ? "H.264 MP4 selected for smallest transfer & broad mobile playback"
        : `Format '${format}' chosen per explicit preference`,
  };
}

// ============================================================================
// 10. Image CDN Egress & Hotlink Monitor
// ============================================================================

export interface ImageEgressRecord {
  readonly path: string;
  readonly bytes: number;
  readonly requests: number;
  readonly refererOrigin?: string;
  readonly cacheStatus: "HIT" | "MISS" | "BYPASS";
  readonly cacheControl?: string;
}

export interface HotlinkPolicy {
  readonly allowedOrigins: readonly string[];
  readonly warnDailyBytes: number;
  readonly criticalDailyBytes: number;
  readonly maxHotlinkRatio: number;
  readonly requireImmutableCache: boolean;
}

export const DEFAULT_HOTLINK_POLICY: HotlinkPolicy = {
  allowedOrigins: [DEFAULT_PUBLIC_ORIGIN, "http://localhost:5173", "http://127.0.0.1:5173"],
  warnDailyBytes: 5 * 1024 * 1024 * 1024,
  criticalDailyBytes: 10 * 1024 * 1024 * 1024,
  maxHotlinkRatio: 0.15,
  requireImmutableCache: true,
};

export interface EgressMonitorReport {
  readonly status: "ok" | "warn" | "critical";
  readonly totalBytes: number;
  readonly totalRequests: number;
  readonly hotlinkBytes: number;
  readonly hotlinkRatio: number;
  readonly cacheHitRatio: number;
  readonly missingImmutablePaths: readonly string[];
  readonly topHotlinkOrigins: readonly { readonly origin: string; readonly bytes: number; readonly requests: number }[];
  readonly alerts: readonly string[];
}

export function monitorImageCdnEgress(
  records: readonly ImageEgressRecord[],
  policy: HotlinkPolicy = DEFAULT_HOTLINK_POLICY,
): EgressMonitorReport {
  const allowed = new Set(
    policy.allowedOrigins.map((origin) => {
      try {
        return new URL(origin).origin;
      } catch {
        return origin.trim().toLowerCase();
      }
    }),
  );

  let totalBytes = 0;
  let totalRequests = 0;
  let hotlinkBytes = 0;
  let cacheHits = 0;
  const missingImmutable = new Set<string>();
  const hotlinkMap = new Map<string, { bytes: number; requests: number }>();

  for (const rec of records) {
    const bytes = Math.max(0, rec.bytes);
    const reqs = Math.max(0, rec.requests);
    totalBytes += bytes;
    totalRequests += reqs;
    if (rec.cacheStatus === "HIT") {
      cacheHits += reqs;
    }

    if (
      policy.requireImmutableCache &&
      rec.path.startsWith("/cdn/") &&
      !(rec.cacheControl?.includes("immutable") && rec.cacheControl?.includes("max-age=31536000"))
    ) {
      missingImmutable.add(rec.path);
    }

    if (rec.refererOrigin) {
      let origin = rec.refererOrigin.trim();
      try {
        origin = new URL(origin).origin;
      } catch {
        origin = origin.toLowerCase();
      }
      if (!allowed.has(origin)) {
        hotlinkBytes += bytes;
        const prev = hotlinkMap.get(origin);
        hotlinkMap.set(origin, {
          bytes: (prev?.bytes ?? 0) + bytes,
          requests: (prev?.requests ?? 0) + reqs,
        });
      }
    }
  }

  const hotlinkRatio = totalBytes > 0 ? Math.round((hotlinkBytes / totalBytes) * 10000) / 10000 : 0;
  const cacheHitRatio = totalRequests > 0 ? Math.round((cacheHits / totalRequests) * 10000) / 10000 : 1;
  const alerts: string[] = [];
  let status: "ok" | "warn" | "critical" = "ok";

  if (totalBytes >= policy.criticalDailyBytes) {
    status = "critical";
    alerts.push(`Daily image egress ${totalBytes} B reached critical cap ${policy.criticalDailyBytes} B`);
  } else if (totalBytes >= policy.warnDailyBytes) {
    status = "warn";
    alerts.push(`Daily image egress ${totalBytes} B exceeded warning cap ${policy.warnDailyBytes} B`);
  }

  if (hotlinkRatio > policy.maxHotlinkRatio) {
    status = hotlinkRatio > policy.maxHotlinkRatio * 2 ? "critical" : status === "critical" ? "critical" : "warn";
    alerts.push(`Hotlink share ${(hotlinkRatio * 100).toFixed(1)}% exceeds ${(policy.maxHotlinkRatio * 100).toFixed(1)}% threshold`);
  }

  if (missingImmutable.size > 0) {
    alerts.push(`${missingImmutable.size} /cdn/ asset(s) missing immutable 1-year Cache-Control header`);
  }

  const topHotlinkOrigins = Array.from(hotlinkMap.entries())
    .map(([origin, stat]) => ({ origin, bytes: stat.bytes, requests: stat.requests }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5);

  return {
    status,
    totalBytes,
    totalRequests,
    hotlinkBytes,
    hotlinkRatio,
    cacheHitRatio,
    missingImmutablePaths: Array.from(missingImmutable).sort(),
    topHotlinkOrigins,
    alerts,
  };
}

// ============================================================================
// 11. Per-Route JS Budgets
// ============================================================================

export const GLOBAL_BUNDLE_BUDGETS = {
  maxJsGzipKb: 250,
  maxCssGzipKb: 35,
  maxJsRawKb: 750,
  baselineVite8: {
    jsFile: "index-Ttd_KOyK.js",
    jsRawBytes: 688_174,
    jsGzipBytes: 186_091,
    jsBrotliBytes: 155_433,
    cssFile: "index-DTQFI_lW.css",
    cssRawBytes: 95_007,
    cssGzipBytes: 13_949,
    cssBrotliBytes: 11_087,
  },
} as const;

export interface RouteJsBudget {
  readonly route: RouteId;
  readonly maxGzipKb: number;
  readonly maxBrotliKb: number;
  readonly description: string;
}

export const ROUTE_JS_BUDGETS: readonly RouteJsBudget[] = [
  { route: "editor", maxGzipKb: 200, maxBrotliKb: 165, description: "Initial shell + MemeCanvas + editor store" },
  { route: "templates", maxGzipKb: 45, maxBrotliKb: 38, description: "Template browser & marquee chunk" },
  { route: "gallery", maxGzipKb: 35, maxBrotliKb: 30, description: "Saved drafts & gallery chunk" },
  { route: "captions", maxGzipKb: 30, maxBrotliKb: 25, description: "Caption safety & IG dry-run chunk" },
  { route: "agent", maxGzipKb: 35, maxBrotliKb: 30, description: "MCP & JSON parity workbench chunk" },
  { route: "admin", maxGzipKb: 25, maxBrotliKb: 21, description: "Feature flags & audit log chunk" },
  { route: "design", maxGzipKb: 30, maxBrotliKb: 25, description: "Design showcase chunk" },
  { route: "api-docs", maxGzipKb: 20, maxBrotliKb: 16, description: "Static API docs shell" },
  { route: "status", maxGzipKb: 15, maxBrotliKb: 12, description: "Static status page shell" },
];

export interface RouteJsMeasurement {
  readonly route: RouteId;
  readonly gzipKb: number;
  readonly brotliKb?: number;
}

export interface RouteBudgetEvaluation {
  readonly route: RouteId;
  readonly gzipKb: number;
  readonly maxGzipKb: number;
  readonly brotliKb: number | null;
  readonly maxBrotliKb: number;
  readonly utilizationPct: number;
  readonly headroomGzipKb: number;
  readonly pass: boolean;
}

export interface RouteJsBudgetReport {
  readonly pass: boolean;
  readonly violations: readonly RouteBudgetEvaluation[];
  readonly results: readonly RouteBudgetEvaluation[];
}

export function evaluateRouteJsBudgets(
  measurements: readonly RouteJsMeasurement[],
  budgets: readonly RouteJsBudget[] = ROUTE_JS_BUDGETS,
): RouteJsBudgetReport {
  const budgetMap = new Map<RouteId, RouteJsBudget>(budgets.map((b) => [b.route, b]));
  const results: RouteBudgetEvaluation[] = [];
  const violations: RouteBudgetEvaluation[] = [];

  for (const m of measurements) {
    const budget = budgetMap.get(m.route);
    if (!budget) {
      continue;
    }
    const gzipPass = m.gzipKb <= budget.maxGzipKb;
    const brotliPass = m.brotliKb === undefined || m.brotliKb <= budget.maxBrotliKb;
    const pass = gzipPass && brotliPass;
    const evalRow: RouteBudgetEvaluation = {
      route: m.route,
      gzipKb: Math.round(m.gzipKb * 100) / 100,
      maxGzipKb: budget.maxGzipKb,
      brotliKb: m.brotliKb !== undefined ? Math.round(m.brotliKb * 100) / 100 : null,
      maxBrotliKb: budget.maxBrotliKb,
      utilizationPct: Math.round((m.gzipKb / budget.maxGzipKb) * 1000) / 10,
      headroomGzipKb: Math.round((budget.maxGzipKb - m.gzipKb) * 100) / 100,
      pass,
    };
    results.push(evalRow);
    if (!pass) {
      violations.push(evalRow);
    }
  }

  return {
    pass: violations.length === 0,
    violations,
    results,
  };
}

// ============================================================================
// 12. Lazy-Load Heavy-Lib Chunk Registry
// ============================================================================

export type LazyTrigger = "tab-select" | "interaction" | "idle" | "on-demand";

export interface LazyChunkEntry {
  readonly chunkId: string;
  readonly modulePath: string;
  readonly estimatedGzipKb: number;
  readonly trigger: LazyTrigger;
  readonly forbiddenInInitialEntry: boolean;
  readonly fallbackId: string;
}

export const LAZY_CHUNK_REGISTRY: readonly LazyChunkEntry[] = [
  {
    chunkId: "admin-tab",
    modulePath: "./components/AdminTab",
    estimatedGzipKb: 12,
    trigger: "tab-select",
    forbiddenInInitialEntry: true,
    fallbackId: "skeleton-admin",
  },
  {
    chunkId: "design-showcase-tab",
    modulePath: "./components/DesignShowcaseTab",
    estimatedGzipKb: 14,
    trigger: "tab-select",
    forbiddenInInitialEntry: true,
    fallbackId: "skeleton-design",
  },
  {
    chunkId: "gallery-tab",
    modulePath: "./components/GalleryTab",
    estimatedGzipKb: 10,
    trigger: "tab-select",
    forbiddenInInitialEntry: true,
    fallbackId: "skeleton-gallery",
  },
  {
    chunkId: "animated-export",
    modulePath: "./lib/animated-export",
    estimatedGzipKb: 18,
    trigger: "on-demand",
    forbiddenInInitialEntry: true,
    fallbackId: "spinner-export",
  },
  {
    chunkId: "batch-export",
    modulePath: "./lib/batch-export",
    estimatedGzipKb: 9,
    trigger: "on-demand",
    forbiddenInInitialEntry: true,
    fallbackId: "spinner-export",
  },
  {
    chunkId: "image-effects",
    modulePath: "./lib/image-effects",
    estimatedGzipKb: 11,
    trigger: "interaction",
    forbiddenInInitialEntry: false,
    fallbackId: "skeleton-tools",
  },
];

export function resolveLazyChunkPolicy(
  chunkId: string,
  registry: readonly LazyChunkEntry[] = LAZY_CHUNK_REGISTRY,
): LazyChunkEntry | null {
  return registry.find((entry) => entry.chunkId === chunkId) ?? null;
}

export function computePotentialInitialSavingsKb(
  registry: readonly LazyChunkEntry[] = LAZY_CHUNK_REGISTRY,
): number {
  return registry
    .filter((entry) => entry.forbiddenInInitialEntry)
    .reduce((sum, entry) => sum + entry.estimatedGzipKb, 0);
}

export function auditInitialEntryChunks(
  staticEntryImports: readonly string[],
  registry: readonly LazyChunkEntry[] = LAZY_CHUNK_REGISTRY,
): { readonly pass: boolean; readonly offendingChunks: readonly LazyChunkEntry[] } {
  const normalized = new Set(staticEntryImports.map((imp) => imp.trim().replace(/\.(tsx?|jsx?)$/, "")));
  const offendingChunks = registry.filter(
    (entry) =>
      entry.forbiddenInInitialEntry &&
      normalized.has(entry.modulePath.trim().replace(/\.(tsx?|jsx?)$/, "")),
  );
  return {
    pass: offendingChunks.length === 0,
    offendingChunks,
  };
}

// ============================================================================
// 13. Dependency / Tree-Shake Audit Manifest
// ============================================================================

export interface DependencyAuditEntry {
  readonly name: string;
  readonly workspace: "@meme/web" | "@meme/shared";
  readonly sideEffects: boolean;
  readonly treeShakeable: boolean;
  readonly maxApproxGzipKb: number;
  readonly notes: string;
}

export const DEPENDENCY_AUDIT_MANIFEST: readonly DependencyAuditEntry[] = [
  { name: "react", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 6, notes: "UI runtime" },
  { name: "react-dom", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 55, notes: "DOM renderer" },
  { name: "zustand", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 3, notes: "Editor state store" },
  { name: "lucide-react", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 18, notes: "Import named icons only" },
  { name: "clsx", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 1, notes: "Class helper" },
  { name: "tailwind-merge", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 8, notes: "Tailwind conflict resolver" },
  { name: "@meme/shared", workspace: "@meme/web", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 45, notes: "Schemas, templates, and helpers" },
  { name: "zod", workspace: "@meme/shared", sideEffects: false, treeShakeable: true, maxApproxGzipKb: 15, notes: "Schema validation" },
];

export const FORBIDDEN_HEAVY_DEPENDENCIES: readonly string[] = [
  "moment",
  "lodash",
  "axios",
  "jquery",
  "chart.js",
  "echarts",
  "three",
];

export interface DependencyAuditReport {
  readonly pass: boolean;
  readonly forbiddenFound: readonly string[];
  readonly unapprovedFound: readonly string[];
  readonly sideEffectViolations: readonly string[];
  readonly totalBudgetGzipKb: number;
}

export function auditDependencies(
  installedPackageNames: readonly string[],
  manifest: readonly DependencyAuditEntry[] = DEPENDENCY_AUDIT_MANIFEST,
  forbidden: readonly string[] = FORBIDDEN_HEAVY_DEPENDENCIES,
): DependencyAuditReport {
  const forbiddenSet = new Set(forbidden.map((f) => f.toLowerCase()));
  const manifestMap = new Map(manifest.map((m) => [m.name, m]));

  const forbiddenFound: string[] = [];
  const unapprovedFound: string[] = [];
  const sideEffectViolations: string[] = [];

  for (const pkg of installedPackageNames) {
    const trimmed = pkg.trim();
    if (!trimmed) {
      continue;
    }
    if (forbiddenSet.has(trimmed.toLowerCase())) {
      forbiddenFound.push(trimmed);
      continue;
    }
    const entry = manifestMap.get(trimmed);
    if (!entry) {
      unapprovedFound.push(trimmed);
      continue;
    }
    if (entry.sideEffects || !entry.treeShakeable) {
      sideEffectViolations.push(trimmed);
    }
  }

  return {
    pass: forbiddenFound.length === 0 && unapprovedFound.length === 0 && sideEffectViolations.length === 0,
    forbiddenFound,
    unapprovedFound,
    sideEffectViolations,
    totalBudgetGzipKb: manifest.reduce((sum, entry) => sum + entry.maxApproxGzipKb, 0),
  };
}

// ============================================================================
// 14. Differential / Brotli Compression Policy
// ============================================================================

export const COMPRESSION_POLICY = {
  minCompressibleBytes: 1024,
  brotliStaticQuality: 11,
  brotliDynamicQuality: 5,
  gzipStaticLevel: 9,
  modernTarget: "es2022",
  includeLegacyBundle: false,
  immutableAssetPrefix: "/assets/",
  immutableCacheControl: "public, max-age=31536000, immutable",
  mutableCacheControl: "public, max-age=0, must-revalidate",
  compressibleMimePrefixes: ["text/", "application/javascript", "application/json", "application/manifest+json", "image/svg+xml"],
} as const;

export interface EncodingDecision {
  readonly encoding: "br" | "gzip" | "identity";
  readonly quality: number;
  readonly varyHeader: string;
  readonly cacheControl: string;
  readonly compressed: boolean;
}

function parseAcceptEncoding(header: string | null | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!header) {
    return map;
  }
  for (const part of header.split(",")) {
    const [rawName, ...params] = part.trim().toLowerCase().split(";");
    const name = rawName?.trim();
    if (!name) {
      continue;
    }
    let q = 1;
    for (const p of params) {
      const [k, v] = p.trim().split("=");
      if (k === "q" && v !== undefined) {
        const parsed = Number.parseFloat(v);
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }
    map.set(name, q);
  }
  return map;
}

export function selectContentEncoding(
  acceptEncodingHeader: string | null | undefined,
  contentType: string,
  rawBytes: number,
  options: { readonly isImmutableAsset?: boolean; readonly isStatic?: boolean } = {},
): EncodingDecision {
  const isImmutable = options.isImmutableAsset ?? false;
  const isStatic = options.isStatic ?? isImmutable;
  const cacheControl = isImmutable ? COMPRESSION_POLICY.immutableCacheControl : COMPRESSION_POLICY.mutableCacheControl;
  const normalizedType = contentType.trim().toLowerCase();
  const isCompressibleType = COMPRESSION_POLICY.compressibleMimePrefixes.some((prefix) =>
    normalizedType.startsWith(prefix),
  );

  if (!isCompressibleType || rawBytes < COMPRESSION_POLICY.minCompressibleBytes) {
    return {
      encoding: "identity",
      quality: 0,
      varyHeader: "Accept-Encoding",
      cacheControl,
      compressed: false,
    };
  }

  const parsed = parseAcceptEncoding(acceptEncodingHeader);
  const brQ = parsed.get("br") ?? parsed.get("*") ?? 0;
  const gzQ = parsed.get("gzip") ?? parsed.get("*") ?? 0;

  if (brQ > 0 && brQ >= gzQ) {
    return {
      encoding: "br",
      quality: isStatic ? COMPRESSION_POLICY.brotliStaticQuality : COMPRESSION_POLICY.brotliDynamicQuality,
      varyHeader: "Accept-Encoding",
      cacheControl,
      compressed: true,
    };
  }

  if (gzQ > 0) {
    return {
      encoding: "gzip",
      quality: COMPRESSION_POLICY.gzipStaticLevel,
      varyHeader: "Accept-Encoding",
      cacheControl,
      compressed: true,
    };
  }

  return {
    encoding: "identity",
    quality: 0,
    varyHeader: "Accept-Encoding",
    cacheControl,
    compressed: false,
  };
}

export function evaluateCompressionRatio(
  rawBytes: number,
  gzipBytes: number,
  brotliBytes: number,
): {
  readonly gzipSavingsPct: number;
  readonly brotliSavingsPct: number;
  readonly brotliBeatsGzipByPct: number;
  readonly pass: boolean;
} {
  if (rawBytes <= 0) {
    return { gzipSavingsPct: 0, brotliSavingsPct: 0, brotliBeatsGzipByPct: 0, pass: false };
  }
  const gzipSavingsPct = Math.round(((rawBytes - gzipBytes) / rawBytes) * 1000) / 10;
  const brotliSavingsPct = Math.round(((rawBytes - brotliBytes) / rawBytes) * 1000) / 10;
  const brotliBeatsGzipByPct = gzipBytes > 0 ? Math.round(((gzipBytes - brotliBytes) / gzipBytes) * 1000) / 10 : 0;
  return {
    gzipSavingsPct,
    brotliSavingsPct,
    brotliBeatsGzipByPct,
    pass: brotliBytes <= gzipBytes && gzipBytes < rawBytes,
  };
}

// ============================================================================
// 15. Service Worker Precache Allowlist
// ============================================================================

export const SW_CACHE_NAME = "meme-shell-v1";
export const SW_PRECACHE_ALLOWLIST: readonly string[] = ["/", "/favicon.svg", "/manifest.webmanifest"];
export const SW_PRECACHE_DENY_PREFIXES: readonly string[] = ["/api", "/cdn", "/.well-known", "/share-target"];
export const SW_PRECACHE_MAX_SINGLE_BYTES = 250 * BYTES_PER_KB;
export const SW_PRECACHE_MAX_TOTAL_BYTES = 500 * BYTES_PER_KB;

export interface SwAssetCandidate {
  readonly path: string;
  readonly bytes: number;
  readonly origin?: string;
}

export interface SwPrecachePlan {
  readonly cacheName: string;
  readonly precache: readonly string[];
  readonly runtimeCache: readonly string[];
  readonly excluded: readonly { readonly path: string; readonly reason: string }[];
  readonly totalPrecacheBytes: number;
  readonly withinBudget: boolean;
}

export function isPathPrecacheAllowed(
  rawPath: string,
  options: { readonly allowlist?: readonly string[]; readonly sameOrigin?: string } = {},
): boolean {
  const allowlist = new Set(options.allowlist ?? SW_PRECACHE_ALLOWLIST);
  const sameOrigin = options.sameOrigin ?? DEFAULT_PUBLIC_ORIGIN;

  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("?") || trimmed.includes("#")) {
    return false;
  }

  let pathname = trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return false;
      }
      if (parsed.origin !== new URL(sameOrigin).origin) {
        return false;
      }
      pathname = parsed.pathname;
    } catch {
      return false;
    }
  }

  if (pathname.endsWith(".map") || pathname === "/sw.js") {
    return false;
  }
  for (const prefix of SW_PRECACHE_DENY_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return false;
    }
  }
  return allowlist.has(pathname);
}

export function planSwPrecacheManifest(
  assets: readonly SwAssetCandidate[],
  options: {
    readonly allowlist?: readonly string[];
    readonly maxSingleBytes?: number;
    readonly maxTotalBytes?: number;
    readonly sameOrigin?: string;
  } = {},
): SwPrecachePlan {
  const maxSingleBytes = options.maxSingleBytes ?? SW_PRECACHE_MAX_SINGLE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? SW_PRECACHE_MAX_TOTAL_BYTES;
  const sameOrigin = options.sameOrigin ?? DEFAULT_PUBLIC_ORIGIN;
  const expectedOrigin = new URL(sameOrigin).origin;

  const precache: string[] = [];
  const runtimeCache: string[] = [];
  const excluded: Array<{ path: string; reason: string }> = [];
  let totalPrecacheBytes = 0;

  for (const asset of assets) {
    const path = asset.path.trim();
    if (asset.origin && asset.origin !== expectedOrigin) {
      excluded.push({ path, reason: "cross-origin" });
      continue;
    }
    if (path.endsWith(".map")) {
      excluded.push({ path, reason: "sourcemap" });
      continue;
    }
    if (path === "/sw.js") {
      excluded.push({ path, reason: "service-worker-script" });
      continue;
    }
    if (SW_PRECACHE_DENY_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      excluded.push({ path, reason: "denied-prefix" });
      continue;
    }
    if (path.includes("?") || path.includes("#")) {
      excluded.push({ path, reason: "dynamic-query-or-hash" });
      continue;
    }
    if (isPathPrecacheAllowed(path, { allowlist: options.allowlist, sameOrigin })) {
      if (asset.bytes > maxSingleBytes) {
        excluded.push({ path, reason: "exceeds-single-asset-limit" });
        continue;
      }
      precache.push(path);
      totalPrecacheBytes += Math.max(0, asset.bytes);
      continue;
    }
    if (path.startsWith("/assets/") || path.endsWith(".html")) {
      runtimeCache.push(path);
    } else {
      excluded.push({ path, reason: "not-allowlisted" });
    }
  }

  return {
    cacheName: SW_CACHE_NAME,
    precache,
    runtimeCache,
    excluded,
    totalPrecacheBytes,
    withinBudget: totalPrecacheBytes <= maxTotalBytes,
  };
}
