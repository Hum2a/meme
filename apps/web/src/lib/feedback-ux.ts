export const DEFAULT_SOUND_ENABLED = false;

export type SoundCueName = "export_success" | "layer_snap" | "error" | "undo";

export interface SoundCueDescriptor {
  readonly frequencyHz: number;
  readonly durationMs: number;
  readonly waveform: "sine" | "triangle" | "square" | "sawtooth";
  readonly gain: number;
}

/**
 * Subtle frequency/duration descriptors for optional UI feedback sounds (PRJ-4498).
 * Muted by default via `DEFAULT_SOUND_ENABLED`.
 */
export const SOUND_CUES: Readonly<Record<SoundCueName, SoundCueDescriptor>> = {
  export_success: {
    frequencyHz: 880,
    durationMs: 140,
    waveform: "sine",
    gain: 0.08,
  },
  layer_snap: {
    frequencyHz: 520,
    durationMs: 45,
    waveform: "triangle",
    gain: 0.05,
  },
  error: {
    frequencyHz: 220,
    durationMs: 180,
    waveform: "triangle",
    gain: 0.08,
  },
  undo: {
    frequencyHz: 392,
    durationMs: 90,
    waveform: "sine",
    gain: 0.06,
  },
};

export interface SoundPreferenceInput {
  enabled?: boolean;
  reducedMotion?: boolean;
}

/**
 * Determine whether a UI sound cue should play.
 * Plays only when explicitly enabled AND the user does not prefer reduced motion.
 */
export function shouldPlaySound({
  enabled = DEFAULT_SOUND_ENABLED,
  reducedMotion = false,
}: SoundPreferenceInput = {}): boolean {
  return enabled === true && reducedMotion !== true;
}

export type ToastKind = "info" | "success" | "warning" | "error";

/**
 * Default auto-dismiss durations by toast severity (PRJ-4509).
 * `null` indicates a sticky toast that stays open until dismissed.
 */
export const TOAST_DEFAULT_DURATIONS_MS: Readonly<Record<ToastKind, number | null>> = {
  success: 3000,
  info: 4000,
  warning: 5500,
  error: null,
};

/** Minimum auto-dismiss window for undoable non-error toasts. */
export const TOAST_UNDO_DURATION_MS = 7000;

export const DEFAULT_UNDO_LABEL = "Undo";

export interface ToastInput {
  kind: ToastKind;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

export interface ToastUndoAction {
  label: string;
  onUndo: () => void;
}

export interface ToastPayload {
  kind: ToastKind;
  message: string;
  durationMs: number | null;
  sticky: boolean;
  role: "status" | "alert";
  undo?: ToastUndoAction;
}

/**
 * Build a structured toast notification payload following the toast taxonomy (PRJ-4509):
 * - `success` is concise
 * - `error` is sticky (`durationMs: null`) with `role: "alert"`
 * - Undoable non-error toasts extend auto-dismiss to give users extra time to undo
 */
export function createToastPayload({
  kind,
  message,
  undoLabel,
  onUndo,
}: ToastInput): ToastPayload {
  const baseDuration = TOAST_DEFAULT_DURATIONS_MS[kind];
  const hasUndo = typeof onUndo === "function";

  let durationMs: number | null = baseDuration;
  if (hasUndo && baseDuration !== null) {
    durationMs = Math.max(baseDuration, TOAST_UNDO_DURATION_MS);
  }

  const payload: ToastPayload = {
    kind,
    message,
    durationMs,
    sticky: durationMs === null,
    role: kind === "error" || kind === "warning" ? "alert" : "status",
  };

  if (hasUndo) {
    const trimmedLabel = undoLabel?.trim();
    payload.undo = {
      label: trimmedLabel && trimmedLabel.length > 0 ? trimmedLabel : DEFAULT_UNDO_LABEL,
      onUndo,
    };
  }

  return payload;
}
