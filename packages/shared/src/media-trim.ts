export const MAX_GIF_FRAMES = 120;
export const MAX_CLIP_DURATION_SEC = 15;

export interface TrimWindowInput {
  durationSec: number;
  startSec: number;
  endSec: number;
  maxDurationSec?: number;
}

export type TrimWindowValidationResult =
  | {
      ok: true;
      startSec: number;
      endSec: number;
      clipDurationSec: number;
    }
  | {
      ok: false;
      error: string;
    };

export interface FrameTimestampsInput {
  startSec: number;
  endSec: number;
  fps: number;
  maxFrames?: number;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Validates a video/GIF trim window against source duration and maximum
 * allowed clip duration (`0 <= startSec < endSec <= durationSec` and
 * `endSec - startSec <= maxDurationSec`). (PRJ-4559)
 */
export function validateTrimWindow({
  durationSec,
  startSec,
  endSec,
  maxDurationSec = MAX_CLIP_DURATION_SEC,
}: TrimWindowInput): TrimWindowValidationResult {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return {
      ok: false,
      error: "Source duration must be a finite positive number.",
    };
  }

  if (!Number.isFinite(maxDurationSec) || maxDurationSec <= 0) {
    return {
      ok: false,
      error: "Maximum clip duration must be a finite positive number.",
    };
  }

  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    return {
      ok: false,
      error: "Trim start and end times must be finite numbers.",
    };
  }

  if (startSec < 0) {
    return {
      ok: false,
      error: "Trim start time cannot be negative.",
    };
  }

  if (endSec <= startSec) {
    return {
      ok: false,
      error: "Trim end time must be greater than start time.",
    };
  }

  if (endSec > durationSec) {
    return {
      ok: false,
      error: "Trim end time cannot exceed source duration.",
    };
  }

  const clipDurationSec = round6(endSec - startSec);
  if (clipDurationSec > maxDurationSec) {
    return {
      ok: false,
      error: `Clip duration (${clipDurationSec}s) exceeds maximum allowed duration (${maxDurationSec}s).`,
    };
  }

  return {
    ok: true,
    startSec,
    endSec,
    clipDurationSec,
  };
}

/**
 * Generates evenly spaced frame timestamps across `[startSec, endSec]`
 * for the requested `fps`, clamped cleanly to `maxFrames`. (PRJ-4558)
 */
export function buildFrameTimestamps({
  startSec,
  endSec,
  fps,
  maxFrames = MAX_GIF_FRAMES,
}: FrameTimestampsInput): number[] {
  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec) ||
    !Number.isFinite(fps) ||
    !Number.isFinite(maxFrames)
  ) {
    return [];
  }

  if (startSec < 0 || endSec <= startSec || fps <= 0) {
    return [];
  }

  const frameCap = Math.floor(maxFrames);
  if (frameCap <= 0) {
    return [];
  }

  const durationSec = endSec - startSec;
  const requestedCount = Math.max(1, Math.round(durationSec * fps));
  const frameCount = Math.min(frameCap, requestedCount);

  if (frameCount === 1) {
    return [round6(startSec)];
  }

  const step = durationSec / (frameCount - 1);
  const timestamps: number[] = [];

  for (let i = 0; i < frameCount; i += 1) {
    const value = i === frameCount - 1 ? endSec : startSec + i * step;
    timestamps.push(round6(value));
  }

  return timestamps;
}
