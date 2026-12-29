import { describe, expect, it } from "vitest";
import {
  ANIMATED_EXPORT_LIMITS,
  CWV_THRESHOLDS,
  DEPENDENCY_AUDIT_MANIFEST,
  FONT_SUBSET_MANIFEST,
  GLOBAL_BUNDLE_BUDGETS,
  LAZY_CHUNK_REGISTRY,
  ROUTE_JS_BUDGETS,
  SW_CACHE_NAME,
  SW_PRECACHE_ALLOWLIST,
  auditDependencies,
  auditInitialEntryChunks,
  auditThirdPartyScripts,
  buildCwvAttributionReport,
  buildFontPreloadLinks,
  buildLqipSvgPlaceholder,
  chunkWorkItems,
  computePotentialInitialSavingsKb,
  computeTaskFrameBudget,
  createInputDebouncer,
  detectWeeklyCwvRegressions,
  evaluateCompressionRatio,
  evaluateRouteJsBudgets,
  extractCriticalCssRules,
  isLongTask,
  isPathPrecacheAllowed,
  monitorImageCdnEgress,
  planAnimatedCompression,
  planResourceHints,
  planSwPrecacheManifest,
  rateCwvMetric,
  resolveLazyChunkPolicy,
  selectContentEncoding,
  validateFontSubsetManifest,
  validateTemplateIngestionCandidate,
} from "./perf-bundle-suite";

describe("CWV attribution reporter", () => {
  it("rates metrics using Web Vitals thresholds", () => {
    expect(CWV_THRESHOLDS.LCP.good).toBe(2500);
    expect(rateCwvMetric("LCP", 1800)).toBe("good");
    expect(rateCwvMetric("LCP", 3200)).toBe("needs-improvement");
    expect(rateCwvMetric("LCP", 4100)).toBe("poor");
    expect(rateCwvMetric("INP", 200)).toBe("good");
    expect(rateCwvMetric("CLS", 0.05)).toBe("good");
    expect(rateCwvMetric("CLS", 0.3)).toBe("poor");
    expect(rateCwvMetric("TTFB", -1)).toBe("poor");
  });

  it("aggregates percentiles, attribution breakdowns, and strips query/hash", () => {
    const report = buildCwvAttributionReport(
      [
        {
          metric: "LCP",
          value: 1400,
          route: "/editor?token=secret#top",
          attribution: { target: "canvas.hero", phase: "element-render-delay" },
        },
        {
          metric: "LCP",
          value: 2100,
          route: "https://meme.humza.website/editor?foo=bar",
          attribution: { target: "canvas.hero", phase: "resource-load-duration" },
        },
        {
          metric: "LCP",
          value: 2400,
          route: "/templates",
          attribution: { target: "img.card", phase: "resource-load-duration" },
        },
        {
          metric: "LCP",
          value: Number.NaN,
          route: "/bad",
        },
      ],
      { now: 1_700_000_000_000 },
    );

    expect(report.totalSamples).toBe(3);
    expect(report.droppedSamples).toBe(1);
    expect(report.overallPass).toBe(true);
    expect(report.metrics.LCP?.p50).toBe(2100);
    expect(report.metrics.LCP?.p75).toBe(2400);
    expect(report.metrics.LCP?.rating).toBe("good");
    expect(report.metrics.LCP?.topTargets[0]?.target).toBe("img.card");
    expect(report.beaconPayload.samples[0]?.p).toBe("/editor");
    expect(JSON.stringify(report.beaconPayload)).not.toContain("secret");
  });
});

describe("INP long-task chunker and debouncer", () => {
  it("computes frame budget and detects long tasks", () => {
    expect(computeTaskFrameBudget(60, 4)).toBeCloseTo(12.67, 1);
    expect(isLongTask(49)).toBe(false);
    expect(isLongTask(51)).toBe(true);
  });

  it("chunks work items across yields and supports cancellation", async () => {
    let clock = 0;
    const yields: number[] = [];
    const res = await chunkWorkItems(
      [1, 2, 3, 4, 5],
      (n) => {
        clock += 5;
        return n * 10;
      },
      {
        chunkSize: 2,
        frameBudgetMs: 100,
        now: () => clock,
        yieldToMain: async () => {
          yields.push(clock);
        },
      },
    );

    expect(res.results).toEqual([10, 20, 30, 40, 50]);
    expect(res.batches).toBe(3);
    expect(res.yields).toBe(2);
    expect(res.aborted).toBe(false);
    expect(yields).toEqual([10, 20]);

    const controller = new AbortController();
    const abortedRes = await chunkWorkItems(
      [1, 2, 3, 4],
      (n) => {
        if (n === 2) controller.abort();
        return n;
      },
      { chunkSize: 1, signal: controller.signal, yieldToMain: async () => {} },
    );
    expect(abortedRes.aborted).toBe(true);
    expect(abortedRes.results).toEqual([1, 2]);
  });

  it("debounces bursts with maxWait and flush/cancel controls", () => {
    let nowMs = 0;
    let nextId = 1;
    const timers = new Map<number, { fn: () => void; at: number }>();
    const calls: string[] = [];

    const debouncer = createInputDebouncer(
      (value: string) => calls.push(value),
      {
        waitMs: 50,
        maxWaitMs: 100,
        now: () => nowMs,
        setTimer: (fn, ms) => {
          const id = nextId++;
          timers.set(id, { fn, at: nowMs + ms });
          return id as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimer: (id) => {
          timers.delete(id as unknown as number);
        },
      },
    );

    const advance = (ms: number) => {
      nowMs += ms;
      for (const [id, t] of Array.from(timers.entries())) {
        if (t.at <= nowMs) {
          timers.delete(id);
          t.fn();
        }
      }
    };

    debouncer.call("a");
    advance(40);
    debouncer.call("ab");
    advance(40);
    debouncer.call("abc");
    expect(calls).toEqual([]);
    expect(debouncer.pending()).toBe(true);

    advance(25);
    expect(calls).toEqual(["abc"]);
    expect(debouncer.pending()).toBe(false);

    debouncer.call("x");
    debouncer.cancel();
    advance(100);
    expect(calls).toEqual(["abc"]);

    debouncer.call("y");
    debouncer.flush();
    expect(calls).toEqual(["abc", "y"]);
  });
});

describe("2-weight font subset manifest", () => {
  it("validates the repo font subset manifest and emits capped preloads", () => {
    const check = validateFontSubsetManifest(FONT_SUBSET_MANIFEST);
    expect(check.pass).toBe(true);
    expect(check.weightsByFamily.Inter).toEqual([400, 700]);
    expect(check.weightsByFamily.Anton).toEqual([400]);

    const preloads = buildFontPreloadLinks(FONT_SUBSET_MANIFEST);
    expect(preloads).toHaveLength(2);
    expect(preloads[0]).toMatchObject({
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  });

  it("rejects proprietary Impact and >2 weights per family", () => {
    const bad = validateFontSubsetManifest([
      ...FONT_SUBSET_MANIFEST,
      {
        family: "Inter",
        weight: 500,
        style: "normal",
        href: "/fonts/inter-500-latin.woff2",
        format: "woff2",
        unicodeRange: "U+0000-00FF",
        display: "swap",
        estimatedBytes: 12000,
        critical: false,
        license: "OFL-1.1",
        fallbackStack: "sans-serif",
      },
      {
        family: "Impact",
        weight: 400,
        style: "normal",
        href: "/fonts/impact.ttf",
        format: "woff2",
        unicodeRange: "",
        display: "swap",
        estimatedBytes: 50000,
        critical: false,
        license: "",
        fallbackStack: "sans-serif",
      },
    ]);
    expect(bad.pass).toBe(false);
    expect(bad.issues.some((i) => i.includes("3 weights"))).toBe(true);
    expect(bad.issues.some((i) => i.includes("Impact"))).toBe(true);
  });
});

describe("critical CSS and resource hints planner", () => {
  it("splits critical rules from deferred rules", () => {
    const css = `:root{--bg:#09090b}body{margin:0}.modal-heavy{padding:40px}@media (prefers-reduced-motion: reduce){*{animation:none}}`;
    const plan = extractCriticalCssRules(css);
    expect(plan.criticalCss).toContain(":root");
    expect(plan.criticalCss).toContain("prefers-reduced-motion");
    expect(plan.deferredCss).toContain(".modal-heavy");
    expect(plan.withinBudget).toBe(true);
  });

  it("plans capped preloads and route-specific prefetches", () => {
    const hints = planResourceHints("editor", { maxPreloads: 3 });
    expect(hints.some((h) => h.rel === "preload" && h.as === "font")).toBe(true);
    expect(hints.some((h) => h.rel === "modulepreload")).toBe(true);
    expect(hints.some((h) => h.rel === "prefetch" && h.href.includes("templates"))).toBe(true);
  });
});

describe("third-party script zero-budget auditor", () => {
  it("passes same-origin scripts and flags external/inline trackers", () => {
    const clean = auditThirdPartyScripts([
      { src: "/assets/index-Ttd_KOyK.js" },
      { src: "https://meme.humza.website/sw.js" },
    ]);
    expect(clean.pass).toBe(true);
    expect(clean.thirdPartyCount).toBe(0);

    const dirty = auditThirdPartyScripts([
      { src: "https://www.googletagmanager.com/gtag/js?id=G-123", estimatedBytes: 50_000 },
      { inlineContent: "gtag('config', 'G-123');" },
    ]);
    expect(dirty.pass).toBe(false);
    expect(dirty.thirdPartyCount).toBe(1);
    expect(dirty.inlineTrackerHits).toContain("gtag");
    expect(dirty.violations.some((v) => v.code === "disallowed_origin")).toBe(true);
    expect(dirty.violations.some((v) => v.code === "budget_exceeded")).toBe(true);
  });

  it("requires SRI on explicitly allowed external scripts", () => {
    const res = auditThirdPartyScripts(
      [{ src: "https://cdn.example.com/lib.js", estimatedBytes: 100 }],
      { maxThirdPartyScripts: 1, maxThirdPartyBytes: 1000, allowedOrigins: ["https://cdn.example.com"] },
    );
    expect(res.pass).toBe(false);
    expect(res.violations[0]?.code).toBe("missing_sri");
  });
});

describe("weekly CWV regression detector", () => {
  it("detects critical regressions, improvements, and insufficient samples", () => {
    const report = detectWeeklyCwvRegressions(
      [
        {
          weekLabel: "2026-W51",
          route: "/editor",
          deviceClass: "mobile",
          sampleCount: 200,
          p75: { LCP: 2200, INP: 180, CLS: 0.05 },
        },
        {
          weekLabel: "2026-W51",
          route: "/gallery",
          deviceClass: "desktop",
          sampleCount: 10,
          p75: { LCP: 1200 },
        },
      ],
      [
        {
          weekLabel: "2026-W52",
          route: "/editor",
          deviceClass: "mobile",
          sampleCount: 220,
          p75: { LCP: 2800, INP: 120, CLS: 0.05 },
        },
        {
          weekLabel: "2026-W52",
          route: "/gallery",
          deviceClass: "desktop",
          sampleCount: 12,
          p75: { LCP: 3500 },
        },
      ],
    );

    expect(report.hasCritical).toBe(true);
    expect(report.items.find((i) => i.route === "/editor" && i.metric === "LCP")?.status).toBe("critical");
    expect(report.items.find((i) => i.route === "/editor" && i.metric === "INP")?.status).toBe("improved");
    expect(report.items.find((i) => i.route === "/gallery" && i.metric === "LCP")?.status).toBe("insufficient-data");
  });
});

describe("LQIP SVG placeholder builder", () => {
  it("builds a compact safe data URI with validated palette and blurhash", () => {
    const out = buildLqipSvgPlaceholder({
      width: 1080,
      height: 1350,
      palette: ["#09090b", "javascript:alert(1)", "#6366f1"],
      blurHash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    });

    expect(out.dataUri.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(out.svg).not.toContain("javascript:");
    expect(out.aspectRatio).toBe(0.8);
    expect(out.blurHash).toBe("LEHV6nWB2yk8pyo0adR*.7kCMdnj");
    expect(out.withinBudget).toBe(true);
  });
});

describe("template ingestion pipeline validator", () => {
  it("accepts clean CC0 template and rejects unsafe SVG or bad bounds", () => {
    const valid = validateTemplateIngestionCandidate({
      slug: "cat-keyboard-v1",
      title: "Cat Keyboard",
      mimeType: "image/webp",
      width: 1080,
      height: 1080,
      rawBytes: 420_000,
      optimizedBytes: 180_000,
      license: "cc0-1.0",
      altText: "Cat staring at a mechanical keyboard in dark lighting",
      slots: [{ id: "top", x: 0.05, y: 0.05, width: 0.9, height: 0.2 }],
    });
    expect(valid.valid).toBe(true);
    expect(valid.recommendedWidths).toEqual([320, 640, 1080]);
    expect(valid.recommendedFormats[0]).toBe("avif");

    const invalid = validateTemplateIngestionCandidate({
      slug: "Bad Slug",
      title: "",
      mimeType: "image/svg+xml",
      width: 100,
      height: 100,
      rawBytes: 9_999_999,
      license: "unknown-meme-site",
      altText: "short",
      slots: [{ id: "oob", x: 0.8, y: 0.8, width: 0.5, height: 0.5 }],
      svgContent: "<svg><script>alert(1)</script></svg>",
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.length).toBeGreaterThanOrEqual(7);
  });
});

describe("animated export compression planner", () => {
  it("selects WebP for transparency, MP4 otherwise, and respects caps", () => {
    const transparent = planAnimatedCompression({
      width: 1920,
      height: 1080,
      durationSeconds: 4,
      fps: 30,
      hasTransparency: true,
    });
    expect(transparent.format).toBe("webp");
    expect(transparent.width).toBe(ANIMATED_EXPORT_LIMITS.maxWidth);
    expect(transparent.fps).toBeLessThanOrEqual(18);

    const gif = planAnimatedCompression({
      width: 1200,
      height: 1200,
      durationSeconds: 12,
      fps: 24,
      preferredFormat: "gif",
    });
    expect(gif.format).toBe("gif");
    expect(gif.width).toBe(720);
    expect(gif.fps).toBe(15);
    expect(gif.gifColors).toBeDefined();
  });
});

describe("image CDN egress and hotlink monitor", () => {
  it("flags hotlink spikes and missing immutable cache headers", () => {
    const report = monitorImageCdnEgress([
      {
        path: "/cdn/memes/a.png",
        bytes: 800,
        requests: 8,
        refererOrigin: "https://meme.humza.website",
        cacheStatus: "HIT",
        cacheControl: "public, max-age=31536000, immutable",
      },
      {
        path: "/cdn/memes/b.png",
        bytes: 600,
        requests: 6,
        refererOrigin: "https://scraper.evil",
        cacheStatus: "MISS",
        cacheControl: "public, max-age=60",
      },
    ]);

    expect(report.status).toBe("critical");
    expect(report.hotlinkBytes).toBe(600);
    expect(report.missingImmutablePaths).toEqual(["/cdn/memes/b.png"]);
    expect(report.topHotlinkOrigins[0]?.origin).toBe("https://scraper.evil");
  });
});

describe("route JS budgets, lazy chunks, and dependency audit", () => {
  it("evaluates baseline Vite 8 editor bundle inside budget and catches overages", () => {
    const baselineGzipKb = GLOBAL_BUNDLE_BUDGETS.baselineVite8.jsGzipBytes / 1024;
    const baselineBrotliKb = GLOBAL_BUNDLE_BUDGETS.baselineVite8.jsBrotliBytes / 1024;
    expect(baselineGzipKb).toBeLessThan(GLOBAL_BUNDLE_BUDGETS.maxJsGzipKb);

    const evalRes = evaluateRouteJsBudgets([
      { route: "editor", gzipKb: baselineGzipKb, brotliKb: baselineBrotliKb },
      { route: "admin", gzipKb: 40, brotliKb: 32 },
    ]);
    expect(evalRes.pass).toBe(false);
    expect(evalRes.violations).toHaveLength(1);
    expect(evalRes.violations[0]?.route).toBe("admin");
    expect(ROUTE_JS_BUDGETS.length).toBeGreaterThanOrEqual(7);
  });

  it("audits lazy-loaded heavy chunks and reports potential savings", () => {
    expect(resolveLazyChunkPolicy("animated-export")?.trigger).toBe("on-demand");
    expect(computePotentialInitialSavingsKb(LAZY_CHUNK_REGISTRY)).toBeGreaterThan(50);

    const bad = auditInitialEntryChunks(["./components/AdminTab.tsx", "./components/MemeCanvas.tsx"]);
    expect(bad.pass).toBe(false);
    expect(bad.offendingChunks[0]?.chunkId).toBe("admin-tab");
  });

  it("validates approved dependencies and rejects forbidden heavy libs", () => {
    const ok = auditDependencies(DEPENDENCY_AUDIT_MANIFEST.map((d) => d.name));
    expect(ok.pass).toBe(true);

    const bad = auditDependencies(["react", "moment", "mystery-pkg"]);
    expect(bad.pass).toBe(false);
    expect(bad.forbiddenFound).toEqual(["moment"]);
    expect(bad.unapprovedFound).toEqual(["mystery-pkg"]);
  });
});

describe("differential Brotli compression policy and SW precache allowlist", () => {
  it("selects Brotli/Gzip/identity properly and checks real ratio gains", () => {
    expect(selectContentEncoding("gzip, deflate, br", "application/javascript", 50_000, { isImmutableAsset: true })).toMatchObject({
      encoding: "br",
      quality: 11,
      compressed: true,
    });
    expect(selectContentEncoding("gzip;q=0.9, br;q=0.2", "text/css", 10_000)).toMatchObject({
      encoding: "gzip",
      compressed: true,
    });
    expect(selectContentEncoding("br, gzip", "image/webp", 50_000).encoding).toBe("identity");
    expect(selectContentEncoding("br, gzip", "application/json", 200).encoding).toBe("identity");

    const ratio = evaluateCompressionRatio(
      GLOBAL_BUNDLE_BUDGETS.baselineVite8.jsRawBytes,
      GLOBAL_BUNDLE_BUDGETS.baselineVite8.jsGzipBytes,
      GLOBAL_BUNDLE_BUDGETS.baselineVite8.jsBrotliBytes,
    );
    expect(ratio.pass).toBe(true);
    expect(ratio.brotliBeatsGzipByPct).toBeGreaterThan(15);
  });

  it("matches sw.js precache allowlist and denies /api/*, /cdn/*, and sourcemaps", () => {
    expect(SW_CACHE_NAME).toBe("meme-shell-v1");
    for (const shellPath of SW_PRECACHE_ALLOWLIST) {
      expect(isPathPrecacheAllowed(shellPath)).toBe(true);
    }
    expect(isPathPrecacheAllowed("/api/v1/templates")).toBe(false);
    expect(isPathPrecacheAllowed("/cdn/memes/x.png")).toBe(false);
    expect(isPathPrecacheAllowed("/assets/index-Ttd_KOyK.js.map")).toBe(false);
    expect(isPathPrecacheAllowed("https://evil.example/")).toBe(false);

    const plan = planSwPrecacheManifest([
      { path: "/", bytes: 800 },
      { path: "/favicon.svg", bytes: 420 },
      { path: "/manifest.webmanifest", bytes: 682 },
      { path: "/assets/index-Ttd_KOyK.js", bytes: 688_174 },
      { path: "/assets/index-Ttd_KOyK.js.map", bytes: 3_058_038 },
      { path: "/api/v1/health", bytes: 200 },
      { path: "/sw.js", bytes: 1962 },
    ]);

    expect(plan.precache).toEqual(["/", "/favicon.svg", "/manifest.webmanifest"]);
    expect(plan.runtimeCache).toEqual(["/assets/index-Ttd_KOyK.js"]);
    expect(plan.withinBudget).toBe(true);
    expect(plan.excluded.map((e) => e.reason)).toContain("sourcemap");
    expect(plan.excluded.map((e) => e.reason)).toContain("denied-prefix");
    expect(plan.excluded.map((e) => e.reason)).toContain("service-worker-script");
  });
});
