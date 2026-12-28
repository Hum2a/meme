import { describe, expect, it } from "vitest";
import {
  DEFAULT_GIF_DITHER,
  DEFAULT_GIF_FPS,
  DEFAULT_GIF_LOOP_COUNT,
  DEFAULT_GIF_MAX_BYTES,
  DEFAULT_GIF_PALETTE_SIZE,
  EXPORT_PROTOCOL_VERSION,
  HEAVY_TOOL_MANIFEST,
  VIDEO_CODEC_CANDIDATES,
  buildGifExportPlan,
  createExportWorkerRequest,
  estimateGifBytes,
  estimateVideoBitrateBps,
  selectExportExecutionMode,
  selectVideoRecorderConfig,
  shouldPreloadTool,
} from "./animated-export";

describe("estimateGifBytes & buildGifExportPlan (PRJ-4631)", () => {
  it("uses sensible defaults when optional config is omitted", () => {
    const plan = buildGifExportPlan({
      width: 480,
      height: 480,
      durationMs: 2000,
    });

    expect(plan.fps).toBe(DEFAULT_GIF_FPS);
    expect(plan.loopCount).toBe(DEFAULT_GIF_LOOP_COUNT);
    expect(plan.dither).toBe(DEFAULT_GIF_DITHER);
    expect(plan.paletteSize).toBe(DEFAULT_GIF_PALETTE_SIZE);
    expect(plan.maxBytes).toBe(DEFAULT_GIF_MAX_BYTES);
    expect(plan.frameCount).toBe(24);
    expect(plan.frameDelayMs).toBe(Math.round(1000 / DEFAULT_GIF_FPS));
    expect(plan.withinBudget).toBe(true);
    expect(plan.downgraded).toBe(false);
    expect(plan.downgradeSteps).toEqual([]);
  });

  it("estimates larger byte counts for more complex dither modes and larger palettes", () => {
    const base = { width: 400, height: 400, frameCount: 12 };
    const none = estimateGifBytes({ ...base, paletteSize: 128, dither: "none" });
    const ordered = estimateGifBytes({ ...base, paletteSize: 128, dither: "ordered" });
    const fs = estimateGifBytes({ ...base, paletteSize: 128, dither: "floyd-steinberg" });
    const largerPalette = estimateGifBytes({
      ...base,
      paletteSize: 256,
      dither: "floyd-steinberg",
    });

    expect(none.totalBytes).toBeLessThan(ordered.totalBytes);
    expect(ordered.totalBytes).toBeLessThan(fs.totalBytes);
    expect(fs.totalBytes).toBeLessThan(largerPalette.totalBytes);
  });

  it("clamps fps, normalizes palette size to power of two, and keeps even dimensions", () => {
    const plan = buildGifExportPlan({
      width: 321,
      height: 243,
      durationMs: 1000,
      fps: 99,
      paletteSize: 200,
      loopCount: -3,
    });

    expect(plan.width % 2).toBe(0);
    expect(plan.height % 2).toBe(0);
    expect(plan.fps).toBe(30);
    expect(plan.paletteSize).toBe(128);
    expect(plan.loopCount).toBe(0);
  });

  it("applies downgrade steps in order (palette -> dither -> fps -> downscale) to fit tight budget", () => {
    const plan = buildGifExportPlan({
      width: 800,
      height: 800,
      durationMs: 4000,
      fps: 20,
      dither: "floyd-steinberg",
      paletteSize: 256,
      maxBytes: 250_000,
    });

    expect(plan.downgraded).toBe(true);
    expect(plan.downgradeSteps.length).toBeGreaterThan(0);

    const actions = plan.downgradeSteps.map((s) => s.action);
    expect(actions).toContain("reduce-palette");
    expect(actions).toContain("simplify-dither");
    expect(actions).toContain("reduce-fps");
    expect(actions).toContain("downscale");

    // Verify monotonic phase ordering
    const order = ["reduce-palette", "simplify-dither", "reduce-fps", "downscale"];
    let lastRank = 0;
    for (const action of actions) {
      const rank = order.indexOf(action);
      expect(rank).toBeGreaterThanOrEqual(lastRank);
      lastRank = rank;
    }

    expect(plan.withinBudget).toBe(true);
    expect(plan.estimatedTotalBytes).toBeLessThanOrEqual(plan.maxBytes);
    expect(plan.paletteSize).toBeLessThanOrEqual(256);
    expect(plan.width).toBeLessThan(800);
    expect(plan.height).toBeLessThan(800);
  });

  it("reports withinBudget=false honestly when budget is impossibly small", () => {
    const plan = buildGifExportPlan({
      width: 640,
      height: 640,
      durationMs: 5000,
      fps: 15,
      maxBytes: 2_000,
    });

    expect(plan.downgraded).toBe(true);
    expect(plan.withinBudget).toBe(false);
    expect(plan.estimatedTotalBytes).toBeGreaterThan(plan.maxBytes);
  });
});

describe("estimateVideoBitrateBps & selectVideoRecorderConfig (PRJ-4632)", () => {
  it("scales bitrate by resolution, fps, and codec factor and clamps to safe bounds", () => {
    const low = estimateVideoBitrateBps(320, 240, 15);
    const hd = estimateVideoBitrateBps(1280, 720, 30);
    const vp9 = estimateVideoBitrateBps(1280, 720, 30, 0.85);
    const tiny = estimateVideoBitrateBps(16, 16, 1);
    const huge = estimateVideoBitrateBps(7680, 4320, 60);

    expect(low).toBeLessThan(hd);
    expect(vp9).toBeLessThan(hd);
    expect(tiny).toBe(250_000);
    expect(huge).toBe(16_000_000);
  });

  it("prefers supported codec within preferred container (mp4) and handles audio preference", () => {
    expect(VIDEO_CODEC_CANDIDATES.length).toBeGreaterThan(0);

    const silent = selectVideoRecorderConfig({
      width: 1080,
      height: 1080,
      fps: 30,
      preferredContainer: "mp4",
      hasAudio: false,
      isTypeSupported: (mime) =>
        mime === "video/mp4;codecs=avc1.42E01E,mp4a.40.2" ||
        mime === "video/mp4;codecs=avc1.42E01E",
    });

    expect(silent.supported).toBe(true);
    expect(silent.container).toBe("mp4");
    expect(silent.mimeType).toBe("video/mp4;codecs=avc1.42E01E");
    expect(silent.audioBitsPerSecond).toBe(0);
    expect(silent.usedFallbackContainer).toBe(false);

    const withAudio = selectVideoRecorderConfig({
      width: 1080,
      height: 1080,
      fps: 30,
      preferredContainer: "mp4",
      hasAudio: true,
      isTypeSupported: (mime) =>
        mime === "video/mp4;codecs=avc1.42E01E,mp4a.40.2" ||
        mime === "video/mp4;codecs=avc1.42E01E",
    });

    expect(withAudio.supported).toBe(true);
    expect(withAudio.mimeType).toBe("video/mp4;codecs=avc1.42E01E,mp4a.40.2");
    expect(withAudio.audioBitsPerSecond).toBe(128_000);
  });

  it("falls back to webm when mp4 is unsupported", () => {
    const config = selectVideoRecorderConfig({
      width: 720,
      height: 1280,
      fps: 30,
      preferredContainer: "mp4",
      isTypeSupported: (mime) => mime === "video/webm;codecs=vp9",
    });

    expect(config.supported).toBe(true);
    expect(config.container).toBe("webm");
    expect(config.codec).toBe("vp9");
    expect(config.mimeType).toBe("video/webm;codecs=vp9");
    expect(config.usedFallbackContainer).toBe(true);
    expect(config.attemptedMimeTypes.some((m) => m.startsWith("video/mp4"))).toBe(true);
  });

  it("returns unsupported result cleanly when no codec is available", () => {
    const config = selectVideoRecorderConfig({
      width: 720,
      height: 720,
      fps: 24,
      isTypeSupported: () => false,
    });

    expect(config.supported).toBe(false);
    expect(config.mimeType).toBeNull();
    expect(config.container).toBeNull();
    expect(config.codec).toBeNull();
    expect(config.reason).toBeTruthy();
    expect(config.attemptedMimeTypes.length).toBe(VIDEO_CODEC_CANDIDATES.length);
  });
});

describe("HEAVY_TOOL_MANIFEST & shouldPreloadTool (PRJ-4655)", () => {
  it("defines manifest entries for bg-remove, gif-encoder, and webfont-extra", () => {
    expect(Object.keys(HEAVY_TOOL_MANIFEST).sort()).toEqual([
      "bg-remove",
      "gif-encoder",
      "webfont-extra",
    ]);

    for (const id of ["bg-remove", "gif-encoder", "webfont-extra"] as const) {
      const entry = HEAVY_TOOL_MANIFEST[id];
      expect(entry.id).toBe(id);
      expect(entry.estimatedKb).toBeGreaterThan(0);
      expect(entry.cacheTtlMs).toBeGreaterThan(0);
      expect(entry.maxAssetSizeKb).toBeGreaterThanOrEqual(entry.estimatedKb);
    }

    expect(HEAVY_TOOL_MANIFEST["bg-remove"].preloadEligible).toBe(false);
    expect(HEAVY_TOOL_MANIFEST["gif-encoder"].requiresWasm).toBe(true);
    expect(HEAVY_TOOL_MANIFEST["webfont-extra"].requiresWasm).toBe(false);
  });

  it("blocks preload when offline, cached, saveData, or on 2g/slow-2g", () => {
    expect(shouldPreloadTool("webfont-extra", { isOffline: true })).toBe(false);
    expect(shouldPreloadTool("gif-encoder", { alreadyCached: true })).toBe(false);
    expect(shouldPreloadTool("webfont-extra", { saveData: true })).toBe(false);
    expect(shouldPreloadTool("gif-encoder", { effectiveConnectionType: "2g" })).toBe(
      false,
    );
    expect(
      shouldPreloadTool("webfont-extra", { effectiveConnectionType: "slow-2g" }),
    ).toBe(false);
  });

  it("applies memory, connection, and intent policies accurately", () => {
    // Low memory blocks gif-encoder (420 KB) but allows lightweight webfont-extra (180 KB)
    expect(shouldPreloadTool("gif-encoder", { deviceMemoryGb: 1 })).toBe(false);
    expect(shouldPreloadTool("webfont-extra", { deviceMemoryGb: 1 })).toBe(true);

    // 3g blocks WASM gif-encoder unless user intent is likely
    expect(
      shouldPreloadTool("gif-encoder", { effectiveConnectionType: "3g" }),
    ).toBe(false);
    expect(
      shouldPreloadTool("gif-encoder", {
        effectiveConnectionType: "3g",
        userIntentLikely: true,
        deviceMemoryGb: 4,
      }),
    ).toBe(true);

    // bg-remove only preloads with likely intent on 4g and >=4 GB RAM
    expect(shouldPreloadTool("bg-remove", { effectiveConnectionType: "4g" })).toBe(
      false,
    );
    expect(
      shouldPreloadTool("bg-remove", {
        effectiveConnectionType: "4g",
        deviceMemoryGb: 8,
        userIntentLikely: true,
      }),
    ).toBe(true);
    expect(
      shouldPreloadTool("bg-remove", {
        effectiveConnectionType: "4g",
        deviceMemoryGb: 2,
        userIntentLikely: true,
      }),
    ).toBe(false);
  });
});

describe("selectExportExecutionMode & createExportWorkerRequest (PRJ-4656)", () => {
  it("selects offscreen-worker, worker, or main-thread fallback appropriately", () => {
    expect(
      selectExportExecutionMode({ hasWorker: true, hasOffscreenCanvas: true }),
    ).toBe("offscreen-worker");
    expect(
      selectExportExecutionMode({ hasWorker: true, hasOffscreenCanvas: false }),
    ).toBe("worker");
    expect(
      selectExportExecutionMode({ hasWorker: false, hasOffscreenCanvas: true }),
    ).toBe("main-thread");
    expect(
      selectExportExecutionMode({
        hasWorker: true,
        hasOffscreenCanvas: true,
        preferMainThread: true,
      }),
    ).toBe("main-thread");
  });

  it("creates validated, versioned export worker requests with kind-specific timeouts", () => {
    const req = createExportWorkerRequest({
      jobId: "  job-123  ",
      kind: "gif",
      executionMode: "offscreen-worker",
      payload: { width: 480, height: 480, fps: 12 },
      transferableCount: 2,
      now: 1_700_000_000_000,
    });

    expect(req).toEqual({
      protocolVersion: EXPORT_PROTOCOL_VERSION,
      type: "export:start",
      jobId: "job-123",
      kind: "gif",
      executionMode: "offscreen-worker",
      payload: { width: 480, height: 480, fps: 12 },
      transferableCount: 2,
      timeoutMs: 60_000,
      createdAt: 1_700_000_000_000,
    });
  });

  it("clamps timeoutMs and rejects blank jobId", () => {
    const custom = createExportWorkerRequest({
      jobId: "job-fast",
      kind: "png",
      executionMode: "main-thread",
      payload: {},
      timeoutMs: 10,
      transferableCount: -5,
    });

    expect(custom.timeoutMs).toBe(1_000);
    expect(custom.transferableCount).toBe(0);

    expect(() =>
      createExportWorkerRequest({
        jobId: "   ",
        kind: "video",
        executionMode: "worker",
        payload: {},
      }),
    ).toThrow(/jobId/);
  });
});
