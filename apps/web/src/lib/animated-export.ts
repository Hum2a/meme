// Pure TypeScript GIF/Video export pipeline config & worker export planner.
// Zero DOM dependencies. Covers PRJ-4631, PRJ-4632, PRJ-4655, PRJ-4656.

// ---------------------------------------------------------------------------
// 1. GIF Export Config & Byte-Budget Optimizer (PRJ-4631)
// ---------------------------------------------------------------------------

export type GifDitherMode = "none" | "floyd-steinberg" | "ordered";

export interface GifExportInput {
  width: number;
  height: number;
  durationMs: number;
  fps?: number;
  loopCount?: number;
  dither?: GifDitherMode;
  paletteSize?: number;
  maxBytes?: number;
}

export type GifDowngradeAction =
  | "reduce-palette"
  | "simplify-dither"
  | "reduce-fps"
  | "downscale";

export interface GifDowngradeStep {
  action: GifDowngradeAction;
  reason: string;
  before: string | number;
  after: string | number;
  estimatedBytes: number;
}

export interface GifExportPlan {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  frameCount: number;
  frameDelayMs: number;
  loopCount: number;
  dither: GifDitherMode;
  paletteSize: number;
  maxBytes: number;
  estimatedBytesPerFrame: number;
  estimatedTotalBytes: number;
  withinBudget: boolean;
  downgraded: boolean;
  downgradeSteps: GifDowngradeStep[];
}

export const DEFAULT_GIF_FPS = 12;
export const DEFAULT_GIF_LOOP_COUNT = 0; // 0 = loop forever
export const DEFAULT_GIF_DITHER: GifDitherMode = "floyd-steinberg";
export const DEFAULT_GIF_PALETTE_SIZE = 256;
export const DEFAULT_GIF_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB

const GIF_HEADER_BYTES = 800; // Logical screen descriptor + global color table + Netscape ext
const MIN_GIF_FPS = 4;
const MAX_GIF_FPS = 30;
const MIN_GIF_DIMENSION = 160;
const DOWNSCALE_FACTOR = 0.85;
const MAX_DOWNSCALE_PASSES = 12;

const PALETTE_LADDER = [256, 128, 64, 32] as const;
const FPS_LADDER = [30, 24, 20, 15, 12, 10, 8, 6, 5, 4] as const;
const DITHER_COMPLEXITY_FACTOR: Record<GifDitherMode, number> = {
  "floyd-steinberg": 1.25,
  ordered: 1.0,
  none: 0.78,
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizePaletteSize(raw: number | undefined): number {
  const value = raw ?? DEFAULT_GIF_PALETTE_SIZE;
  const clamped = clampNumber(Math.round(value), 2, 256);
  // Snap to nearest power of two <= clamped (minimum 2).
  let power = 2;
  while (power * 2 <= clamped) {
    power *= 2;
  }
  return power;
}

function roundToEven(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/**
 * Estimates total GIF byte size using frame dimensions, frame count,
 * palette bit depth, and dither compressibility factor.
 */
export function estimateGifBytes(params: {
  width: number;
  height: number;
  frameCount: number;
  paletteSize: number;
  dither: GifDitherMode;
}): { bytesPerFrame: number; totalBytes: number } {
  const width = Math.max(1, Math.round(params.width));
  const height = Math.max(1, Math.round(params.height));
  const frameCount = Math.max(1, Math.round(params.frameCount));
  const paletteSize = normalizePaletteSize(params.paletteSize);
  const bitDepth = Math.max(1, Math.ceil(Math.log2(paletteSize)));
  const ditherFactor = DITHER_COMPLEXITY_FACTOR[params.dither];

  // Typical LZW compression ratio for quantized meme/UI frames sits around 0.28–0.42
  // before accounting for dithering entropy.
  const baseBitsPerPixel = bitDepth * 0.34;
  const rawFrameBytes = (width * height * baseBitsPerPixel * ditherFactor) / 8;
  const frameOverheadBytes = 24 + paletteSize * 3; // Graphic control ext + local overhead
  const bytesPerFrame = Math.ceil(rawFrameBytes + frameOverheadBytes);
  const totalBytes = GIF_HEADER_BYTES + bytesPerFrame * frameCount;

  return { bytesPerFrame, totalBytes };
}

/**
 * Builds a deterministic GIF export plan and automatically applies downgrade
 * steps (palette -> dither -> fps -> resolution) to fit within `maxBytes`.
 */
export function buildGifExportPlan(input: GifExportInput): GifExportPlan {
  let width = Math.max(2, roundToEven(input.width));
  let height = Math.max(2, roundToEven(input.height));
  const durationMs = Math.max(100, Math.round(input.durationMs));
  let fps = clampNumber(
    Math.round(input.fps ?? DEFAULT_GIF_FPS),
    MIN_GIF_FPS,
    MAX_GIF_FPS,
  );
  const loopCount = Math.max(0, Math.floor(input.loopCount ?? DEFAULT_GIF_LOOP_COUNT));
  let dither: GifDitherMode = input.dither ?? DEFAULT_GIF_DITHER;
  let paletteSize = normalizePaletteSize(input.paletteSize);
  const maxBytes = Math.max(1024, Math.floor(input.maxBytes ?? DEFAULT_GIF_MAX_BYTES));

  const downgradeSteps: GifDowngradeStep[] = [];
  const computeFrameCount = (currentFps: number): number =>
    Math.max(1, Math.round((durationMs / 1000) * currentFps));

  let frameCount = computeFrameCount(fps);
  let estimate = estimateGifBytes({
    width,
    height,
    frameCount,
    paletteSize,
    dither,
  });

  // Step 1: Reduce palette size
  if (estimate.totalBytes > maxBytes) {
    for (const candidate of PALETTE_LADDER) {
      if (candidate >= paletteSize) continue;
      const before = paletteSize;
      paletteSize = candidate;
      estimate = estimateGifBytes({ width, height, frameCount, paletteSize, dither });
      downgradeSteps.push({
        action: "reduce-palette",
        reason: `Reduced palette from ${before} to ${paletteSize} colors to fit byte budget`,
        before,
        after: paletteSize,
        estimatedBytes: estimate.totalBytes,
      });
      if (estimate.totalBytes <= maxBytes) break;
    }
  }

  // Step 2: Simplify dithering for better LZW compression
  if (estimate.totalBytes > maxBytes) {
    const ditherOrder: GifDitherMode[] = ["floyd-steinberg", "ordered", "none"];
    let idx = ditherOrder.indexOf(dither);
    while (estimate.totalBytes > maxBytes && idx < ditherOrder.length - 1) {
      const before = dither;
      idx += 1;
      dither = ditherOrder[idx];
      estimate = estimateGifBytes({ width, height, frameCount, paletteSize, dither });
      downgradeSteps.push({
        action: "simplify-dither",
        reason: `Switched dither mode from ${before} to ${dither} to improve compression`,
        before,
        after: dither,
        estimatedBytes: estimate.totalBytes,
      });
    }
  }

  // Step 3: Reduce FPS
  if (estimate.totalBytes > maxBytes) {
    for (const candidateFps of FPS_LADDER) {
      if (candidateFps >= fps) continue;
      const before = fps;
      fps = candidateFps;
      frameCount = computeFrameCount(fps);
      estimate = estimateGifBytes({ width, height, frameCount, paletteSize, dither });
      downgradeSteps.push({
        action: "reduce-fps",
        reason: `Reduced frame rate from ${before} to ${fps} fps to fit byte budget`,
        before,
        after: fps,
        estimatedBytes: estimate.totalBytes,
      });
      if (estimate.totalBytes <= maxBytes) break;
    }
  }

  // Step 4: Downscale dimensions while preserving aspect ratio
  let passes = 0;
  while (
    estimate.totalBytes > maxBytes &&
    passes < MAX_DOWNSCALE_PASSES &&
    Math.min(width, height) > MIN_GIF_DIMENSION
  ) {
    passes += 1;
    const beforeDim = `${width}x${height}`;
    const scale = Math.max(DOWNSCALE_FACTOR, MIN_GIF_DIMENSION / Math.min(width, height));
    const nextWidth = roundToEven(width * scale);
    const nextHeight = roundToEven(height * scale);
    if (nextWidth === width && nextHeight === height) break;

    width = nextWidth;
    height = nextHeight;
    estimate = estimateGifBytes({ width, height, frameCount, paletteSize, dither });
    downgradeSteps.push({
      action: "downscale",
      reason: `Downscaled dimensions from ${beforeDim} to ${width}x${height} to fit byte budget`,
      before: beforeDim,
      after: `${width}x${height}`,
      estimatedBytes: estimate.totalBytes,
    });
  }

  return {
    width,
    height,
    fps,
    durationMs,
    frameCount,
    frameDelayMs: Math.max(10, Math.round(1000 / fps)),
    loopCount,
    dither,
    paletteSize,
    maxBytes,
    estimatedBytesPerFrame: estimate.bytesPerFrame,
    estimatedTotalBytes: estimate.totalBytes,
    withinBudget: estimate.totalBytes <= maxBytes,
    downgraded: downgradeSteps.length > 0,
    downgradeSteps,
  };
}

// ---------------------------------------------------------------------------
// 2. Video Export MP4/WebM MediaRecorder Config Selector (PRJ-4632)
// ---------------------------------------------------------------------------

export type VideoContainer = "mp4" | "webm";

export interface VideoCodecCandidate {
  container: VideoContainer;
  mimeType: string;
  codec: string;
  includesAudio: boolean;
  bitrateFactor: number;
}

export const VIDEO_CODEC_CANDIDATES: readonly VideoCodecCandidate[] = [
  {
    container: "mp4",
    mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    codec: "avc1.42E01E,mp4a.40.2",
    includesAudio: true,
    bitrateFactor: 1.0,
  },
  {
    container: "mp4",
    mimeType: "video/mp4;codecs=avc1.42E01E",
    codec: "avc1.42E01E",
    includesAudio: false,
    bitrateFactor: 1.0,
  },
  {
    container: "mp4",
    mimeType: "video/mp4;codecs=h264",
    codec: "h264",
    includesAudio: false,
    bitrateFactor: 1.0,
  },
  {
    container: "mp4",
    mimeType: "video/mp4",
    codec: "mp4-default",
    includesAudio: false,
    bitrateFactor: 1.0,
  },
  {
    container: "webm",
    mimeType: "video/webm;codecs=vp9,opus",
    codec: "vp9,opus",
    includesAudio: true,
    bitrateFactor: 0.85,
  },
  {
    container: "webm",
    mimeType: "video/webm;codecs=vp9",
    codec: "vp9",
    includesAudio: false,
    bitrateFactor: 0.85,
  },
  {
    container: "webm",
    mimeType: "video/webm;codecs=vp8,opus",
    codec: "vp8,opus",
    includesAudio: true,
    bitrateFactor: 1.15,
  },
  {
    container: "webm",
    mimeType: "video/webm;codecs=vp8",
    codec: "vp8",
    includesAudio: false,
    bitrateFactor: 1.15,
  },
  {
    container: "webm",
    mimeType: "video/webm",
    codec: "webm-default",
    includesAudio: false,
    bitrateFactor: 1.0,
  },
] as const;

export interface VideoRecorderConfigInput {
  width: number;
  height: number;
  fps: number;
  preferredContainer?: VideoContainer;
  hasAudio?: boolean;
  isTypeSupported?: (mimeType: string) => boolean;
}

export interface VideoRecorderConfig {
  supported: boolean;
  mimeType: string | null;
  container: VideoContainer | null;
  codec: string | null;
  width: number;
  height: number;
  fps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  usedFallbackContainer: boolean;
  attemptedMimeTypes: string[];
  reason?: string;
}

const MIN_VIDEO_BITRATE_BPS = 250_000;
const MAX_VIDEO_BITRATE_BPS = 16_000_000;
const DEFAULT_AUDIO_BITRATE_BPS = 128_000;

/**
 * Estimates target video bitrate in bits per second based on resolution,
 * frame rate, and codec efficiency factor.
 */
export function estimateVideoBitrateBps(
  width: number,
  height: number,
  fps: number,
  bitrateFactor = 1.0,
): number {
  const safeWidth = Math.max(16, Math.round(width));
  const safeHeight = Math.max(16, Math.round(height));
  const safeFps = clampNumber(fps, 1, 120);
  // 0.1 bits per pixel per frame gives crisp social-video quality for canvas graphics.
  const raw = safeWidth * safeHeight * safeFps * 0.1 * bitrateFactor;
  const rounded = Math.round(raw / 1000) * 1000;
  return clampNumber(rounded, MIN_VIDEO_BITRATE_BPS, MAX_VIDEO_BITRATE_BPS);
}

/**
 * Selects the best supported MediaRecorder MIME type, container, and bitrate
 * configuration using an injected `isTypeSupported` predicate (zero DOM globals).
 */
export function selectVideoRecorderConfig(
  input: VideoRecorderConfigInput,
): VideoRecorderConfig {
  const width = Math.max(16, Math.round(input.width));
  const height = Math.max(16, Math.round(input.height));
  const fps = clampNumber(Math.round(input.fps), 1, 120);
  const preferredContainer: VideoContainer = input.preferredContainer ?? "mp4";
  const fallbackContainer: VideoContainer = preferredContainer === "mp4" ? "webm" : "mp4";
  const hasAudio = input.hasAudio ?? false;
  const isTypeSupported = input.isTypeSupported ?? (() => false);

  const orderedContainers: VideoContainer[] = [preferredContainer, fallbackContainer];
  const attemptedMimeTypes: string[] = [];

  for (const container of orderedContainers) {
    const containerCandidates = VIDEO_CODEC_CANDIDATES.filter(
      (c) => c.container === container,
    );
    // Prefer audio-capable codecs first when audio is requested; otherwise non-audio first.
    const sorted = [...containerCandidates].sort((a, b) => {
      if (hasAudio) {
        return Number(b.includesAudio) - Number(a.includesAudio);
      }
      return Number(a.includesAudio) - Number(b.includesAudio);
    });

    for (const candidate of sorted) {
      attemptedMimeTypes.push(candidate.mimeType);
      if (isTypeSupported(candidate.mimeType)) {
        return {
          supported: true,
          mimeType: candidate.mimeType,
          container: candidate.container,
          codec: candidate.codec,
          width,
          height,
          fps,
          videoBitsPerSecond: estimateVideoBitrateBps(
            width,
            height,
            fps,
            candidate.bitrateFactor,
          ),
          audioBitsPerSecond: hasAudio ? DEFAULT_AUDIO_BITRATE_BPS : 0,
          usedFallbackContainer: container !== preferredContainer,
          attemptedMimeTypes,
        };
      }
    }
  }

  return {
    supported: false,
    mimeType: null,
    container: null,
    codec: null,
    width,
    height,
    fps,
    videoBitsPerSecond: estimateVideoBitrateBps(width, height, fps, 1.0),
    audioBitsPerSecond: hasAudio ? DEFAULT_AUDIO_BITRATE_BPS : 0,
    usedFallbackContainer: false,
    attemptedMimeTypes,
    reason: "No supported MP4 or WebM MediaRecorder MIME type was detected.",
  };
}

// ---------------------------------------------------------------------------
// 3. Heavy-Tool Lazy Loader Registry (PRJ-4655)
// ---------------------------------------------------------------------------

export type HeavyToolId = "bg-remove" | "gif-encoder" | "webfont-extra";

export type ToolCacheStrategy =
  | "cache-first"
  | "stale-while-revalidate"
  | "network-first";

export interface HeavyToolManifestEntry {
  id: HeavyToolId;
  label: string;
  description: string;
  estimatedKb: number;
  cacheStrategy: ToolCacheStrategy;
  cacheTtlMs: number;
  maxAssetSizeKb: number;
  preloadEligible: boolean;
  requiresWasm: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const HEAVY_TOOL_MANIFEST: Readonly<Record<HeavyToolId, HeavyToolManifestEntry>> = {
  "bg-remove": {
    id: "bg-remove",
    label: "Background Removal",
    description: "On-device ML segmentation bundle for subject cutout.",
    estimatedKb: 12_400,
    cacheStrategy: "cache-first",
    cacheTtlMs: 30 * DAY_MS,
    maxAssetSizeKb: 20_000,
    preloadEligible: false,
    requiresWasm: true,
  },
  "gif-encoder": {
    id: "gif-encoder",
    label: "GIF Encoder",
    description: "Quantization and LZW encoding worker bundle for animated GIF export.",
    estimatedKb: 420,
    cacheStrategy: "cache-first",
    cacheTtlMs: 14 * DAY_MS,
    maxAssetSizeKb: 1_500,
    preloadEligible: true,
    requiresWasm: true,
  },
  "webfont-extra": {
    id: "webfont-extra",
    label: "Extra Webfonts",
    description: "Extended meme display font pack loaded on demand.",
    estimatedKb: 180,
    cacheStrategy: "stale-while-revalidate",
    cacheTtlMs: 7 * DAY_MS,
    maxAssetSizeKb: 800,
    preloadEligible: true,
    requiresWasm: false,
  },
};

export type EffectiveConnectionType = "slow-2g" | "2g" | "3g" | "4g";

export interface PreloadContext {
  saveData?: boolean;
  effectiveConnectionType?: EffectiveConnectionType;
  deviceMemoryGb?: number;
  alreadyCached?: boolean;
  isOffline?: boolean;
  userIntentLikely?: boolean;
}

/**
 * Determines whether a heavy lazy-loaded tool should be preloaded given
 * network, memory, offline, and cache conditions.
 */
export function shouldPreloadTool(
  toolId: HeavyToolId,
  context: PreloadContext = {},
): boolean {
  const entry = HEAVY_TOOL_MANIFEST[toolId];
  if (!entry) return false;
  if (context.alreadyCached) return false;
  if (context.isOffline) return false;
  if (context.saveData) return false;

  const conn = context.effectiveConnectionType;
  if (conn === "slow-2g" || conn === "2g") return false;

  // Guard very large assets (>= 1 MB) against low-memory devices.
  if (
    context.deviceMemoryGb !== undefined &&
    context.deviceMemoryGb < 2 &&
    entry.estimatedKb >= 300
  ) {
    return false;
  }

  // Non-preload-eligible tools (e.g., bg-remove) only preload when user intent is strong on 4g.
  if (!entry.preloadEligible) {
    return Boolean(
      context.userIntentLikely &&
        (conn === undefined || conn === "4g") &&
        (context.deviceMemoryGb === undefined || context.deviceMemoryGb >= 4),
    );
  }

  // Medium WASM bundles require 4g (or unspecified) unless user intent is likely.
  if (entry.requiresWasm && conn === "3g" && !context.userIntentLikely) {
    return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// 4. Worker-Based Export Job Message Protocol & Fallback Planner (PRJ-4656)
// ---------------------------------------------------------------------------

export type ExportJobKind = "png" | "jpeg" | "webp" | "gif" | "video" | "batch";

export type ExportExecutionMode = "offscreen-worker" | "worker" | "main-thread";

export interface ExportWorkerCapabilities {
  hasWorker: boolean;
  hasOffscreenCanvas: boolean;
  preferMainThread?: boolean;
}

/**
 * Selects the safest export execution strategy based on runtime worker and
 * OffscreenCanvas capabilities, falling back cleanly to the main thread.
 */
export function selectExportExecutionMode(
  capabilities: ExportWorkerCapabilities,
): ExportExecutionMode {
  if (capabilities.preferMainThread || !capabilities.hasWorker) {
    return "main-thread";
  }
  if (capabilities.hasOffscreenCanvas) {
    return "offscreen-worker";
  }
  return "worker";
}

export const EXPORT_PROTOCOL_VERSION = 1 as const;

const DEFAULT_TIMEOUT_BY_KIND_MS: Record<ExportJobKind, number> = {
  png: 15_000,
  jpeg: 15_000,
  webp: 15_000,
  gif: 60_000,
  video: 120_000,
  batch: 180_000,
};

export interface CreateExportWorkerRequestInput<TPayload = unknown> {
  jobId: string;
  kind: ExportJobKind;
  executionMode: ExportExecutionMode;
  payload: TPayload;
  transferableCount?: number;
  timeoutMs?: number;
  now?: number;
}

export interface ExportWorkerRequest<TPayload = unknown> {
  protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
  type: "export:start";
  jobId: string;
  kind: ExportJobKind;
  executionMode: ExportExecutionMode;
  payload: TPayload;
  transferableCount: number;
  timeoutMs: number;
  createdAt: number;
}

export interface ExportWorkerCancelRequest {
  protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
  type: "export:cancel";
  jobId: string;
  reason?: string;
}

export type ExportWorkerResponse =
  | {
      protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
      type: "export:progress";
      jobId: string;
      progress: number;
      stage: string;
      currentFrame?: number;
      totalFrames?: number;
    }
  | {
      protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
      type: "export:complete";
      jobId: string;
      byteLength: number;
      mimeType: string;
      durationMs: number;
    }
  | {
      protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
      type: "export:error";
      jobId: string;
      code: string;
      message: string;
      recoverable: boolean;
    }
  | {
      protocolVersion: typeof EXPORT_PROTOCOL_VERSION;
      type: "export:cancelled";
      jobId: string;
    };

/**
 * Constructs a versioned, validated export job request message for worker or
 * fallback execution.
 */
export function createExportWorkerRequest<TPayload>(
  input: CreateExportWorkerRequestInput<TPayload>,
): ExportWorkerRequest<TPayload> {
  const jobId = input.jobId.trim();
  if (!jobId) {
    throw new Error("Export worker request requires a non-empty jobId.");
  }

  const transferableCount = Math.max(0, Math.floor(input.transferableCount ?? 0));
  const defaultTimeout = DEFAULT_TIMEOUT_BY_KIND_MS[input.kind];
  const timeoutMs = Math.max(1_000, Math.round(input.timeoutMs ?? defaultTimeout));

  return {
    protocolVersion: EXPORT_PROTOCOL_VERSION,
    type: "export:start",
    jobId,
    kind: input.kind,
    executionMode: input.executionMode,
    payload: input.payload,
    transferableCount,
    timeoutMs,
    createdAt: input.now ?? Date.now(),
  };
}
