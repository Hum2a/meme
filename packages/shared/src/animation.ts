export type EasingMode = "linear" | "ease-in" | "ease-out" | "ease-in-out";

export interface LayerKeyframe {
  timeMs: number;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  rotation?: number;
  easing?: EasingMode;
}

export interface InterpolatedTransform {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  rotation: number;
}

export type AnimationPresetId =
  | "none"
  | "fade-in"
  | "pop"
  | "slide-up"
  | "bounce";

export type TextEffectId = "none" | "wiggle" | "rainbow" | "blink";

export interface TextEffectFrame {
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  hueShiftDeg: number;
  opacity: number;
}

export const DEFAULT_TRANSFORM: Readonly<InterpolatedTransform> = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
  opacity: 1,
  rotation: 0,
});

export const DEFAULT_PRESET_DURATION_MS = 1000;

const TRANSFORM_KEYS = ["x", "y", "scale", "opacity", "rotation"] as const;
type TransformKey = (typeof TRANSFORM_KEYS)[number];

/**
 * Applies a normalized easing curve after clamping `t` to `[0, 1]`.
 */
export function applyEasing(t: number, easing: EasingMode = "linear"): number {
  if (Number.isNaN(t) || t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }

  switch (easing) {
    case "ease-in":
      return t * t;
    case "ease-out":
      return 1 - (1 - t) * (1 - t);
    case "ease-in-out":
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case "linear":
    default:
      return t;
  }
}

function interpolateProperty(
  sorted: readonly LayerKeyframe[],
  key: TransformKey,
  timeMs: number,
): number {
  const frames: Array<{ timeMs: number; value: number; easing?: EasingMode }> =
    [];

  for (const kf of sorted) {
    const value = kf[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      frames.push({ timeMs: kf.timeMs, value, easing: kf.easing });
    }
  }

  if (frames.length === 0) {
    return DEFAULT_TRANSFORM[key];
  }

  const first = frames[0]!;
  if (timeMs <= first.timeMs) {
    return first.value;
  }

  const last = frames[frames.length - 1]!;
  if (timeMs >= last.timeMs) {
    return last.value;
  }

  for (let i = 0; i < frames.length - 1; i += 1) {
    const prev = frames[i]!;
    const next = frames[i + 1]!;
    if (timeMs >= prev.timeMs && timeMs <= next.timeMs) {
      const span = next.timeMs - prev.timeMs;
      if (span <= 0) {
        return next.value;
      }
      const rawT = (timeMs - prev.timeMs) / span;
      const easing = next.easing ?? prev.easing ?? "linear";
      const easedT = applyEasing(rawT, easing);
      return prev.value + (next.value - prev.value) * easedT;
    }
  }

  return last.value;
}

/**
 * Interpolates layer transform properties at `timeMs` across `keyframes`.
 * Clamps to the first/last defined keyframe value outside the range and
 * falls back to `DEFAULT_TRANSFORM` for properties never specified.
 */
export function interpolateKeyframes(
  keyframes: readonly LayerKeyframe[],
  timeMs: number,
): InterpolatedTransform {
  if (keyframes.length === 0) {
    return { ...DEFAULT_TRANSFORM };
  }

  const sorted = [...keyframes].sort((a, b) => a.timeMs - b.timeMs);
  const safeTime = Number.isFinite(timeMs) ? timeMs : sorted[0]!.timeMs;

  return {
    x: interpolateProperty(sorted, "x", safeTime),
    y: interpolateProperty(sorted, "y", safeTime),
    scale: interpolateProperty(sorted, "scale", safeTime),
    opacity: interpolateProperty(sorted, "opacity", safeTime),
    rotation: interpolateProperty(sorted, "rotation", safeTime),
  };
}

function normalizeDuration(durationMs?: number): number {
  if (
    typeof durationMs === "number" &&
    Number.isFinite(durationMs) &&
    durationMs > 0
  ) {
    return durationMs;
  }
  return DEFAULT_PRESET_DURATION_MS;
}

function roundMs(value: number): number {
  return Math.round(value);
}

/**
 * Built-in animation presets that generate normalized keyframe arrays
 * spanning `[0, durationMs]` (defaulting to `1000` ms). (PRJ-4629)
 */
export const ANIMATION_PRESETS: Readonly<
  Record<AnimationPresetId, (durationMs?: number) => LayerKeyframe[]>
> = {
  none: () => [
    {
      timeMs: 0,
      x: 0,
      y: 0,
      scale: 1,
      opacity: 1,
      rotation: 0,
      easing: "linear",
    },
  ],
  "fade-in": (durationMs?: number) => {
    const d = normalizeDuration(durationMs);
    return [
      { timeMs: 0, opacity: 0, easing: "ease-out" },
      { timeMs: roundMs(d), opacity: 1, easing: "ease-out" },
    ];
  },
  pop: (durationMs?: number) => {
    const d = normalizeDuration(durationMs);
    return [
      { timeMs: 0, scale: 0.2, opacity: 0, easing: "ease-out" },
      { timeMs: roundMs(d * 0.65), scale: 1.15, opacity: 1, easing: "ease-out" },
      { timeMs: roundMs(d), scale: 1, opacity: 1, easing: "ease-in-out" },
    ];
  },
  "slide-up": (durationMs?: number) => {
    const d = normalizeDuration(durationMs);
    return [
      { timeMs: 0, y: 0.25, opacity: 0, easing: "ease-out" },
      { timeMs: roundMs(d), y: 0, opacity: 1, easing: "ease-out" },
    ];
  },
  bounce: (durationMs?: number) => {
    const d = normalizeDuration(durationMs);
    return [
      { timeMs: 0, y: 0, scale: 1, opacity: 1, easing: "ease-out" },
      { timeMs: roundMs(d * 0.25), y: -0.15, scale: 1.05, easing: "ease-out" },
      { timeMs: roundMs(d * 0.5), y: 0, scale: 0.96, easing: "ease-in" },
      { timeMs: roundMs(d * 0.75), y: -0.06, scale: 1.02, easing: "ease-out" },
      { timeMs: roundMs(d), y: 0, scale: 1, opacity: 1, easing: "ease-in" },
    ];
  },
};
Object.freeze(ANIMATION_PRESETS);

/**
 * Computes a deterministic frame transform for animated text effects. (PRJ-4630)
 */
export function computeTextEffectFrame(
  effect: TextEffectId,
  timeMs: number,
): TextEffectFrame {
  const t = Number.isFinite(timeMs) ? timeMs : 0;

  switch (effect) {
    case "wiggle": {
      const phase = (t / 1000) * Math.PI * 2 * 2.5;
      return {
        offsetX: Math.sin(phase) * 3,
        offsetY: Math.cos(phase * 1.3) * 1.5,
        rotationDeg: Math.sin(phase) * 4,
        hueShiftDeg: 0,
        opacity: 1,
      };
    }
    case "rainbow": {
      const rawHue = ((t / 2000) * 360) % 360;
      const hueShiftDeg = rawHue < 0 ? rawHue + 360 : rawHue;
      return {
        offsetX: 0,
        offsetY: 0,
        rotationDeg: 0,
        hueShiftDeg,
        opacity: 1,
      };
    }
    case "blink": {
      const cycle = ((t % 600) + 600) % 600;
      return {
        offsetX: 0,
        offsetY: 0,
        rotationDeg: 0,
        hueShiftDeg: 0,
        opacity: cycle < 300 ? 1 : 0.1,
      };
    }
    case "none":
    default:
      return {
        offsetX: 0,
        offsetY: 0,
        rotationDeg: 0,
        hueShiftDeg: 0,
        opacity: 1,
      };
  }
}
