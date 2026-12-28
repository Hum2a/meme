import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SOUND_ENABLED,
  DEFAULT_UNDO_LABEL,
  SOUND_CUES,
  TOAST_DEFAULT_DURATIONS_MS,
  TOAST_UNDO_DURATION_MS,
  createToastPayload,
  shouldPlaySound,
  type SoundCueName,
} from "./feedback-ux";

describe("UI sound preference & cues (PRJ-4498)", () => {
  it("defaults to muted for calm UX", () => {
    expect(DEFAULT_SOUND_ENABLED).toBe(false);
    expect(shouldPlaySound()).toBe(false);
    expect(shouldPlaySound({ enabled: DEFAULT_SOUND_ENABLED, reducedMotion: false })).toBe(false);
  });

  it("plays only when explicitly enabled and reduced-motion is off", () => {
    expect(shouldPlaySound({ enabled: true, reducedMotion: false })).toBe(true);
    expect(shouldPlaySound({ enabled: true, reducedMotion: true })).toBe(false);
    expect(shouldPlaySound({ enabled: false, reducedMotion: false })).toBe(false);
    expect(shouldPlaySound({ enabled: false, reducedMotion: true })).toBe(false);
  });

  it("defines valid frequency and duration descriptors for all required cues", () => {
    const expectedCues: SoundCueName[] = [
      "export_success",
      "layer_snap",
      "error",
      "undo",
    ];
    expect(Object.keys(SOUND_CUES).sort()).toEqual([...expectedCues].sort());

    for (const cueName of expectedCues) {
      const cue = SOUND_CUES[cueName];
      expect(cue.frequencyHz).toBeGreaterThan(0);
      expect(cue.durationMs).toBeGreaterThan(0);
      expect(cue.gain).toBeGreaterThan(0);
      expect(cue.gain).toBeLessThanOrEqual(1);
    }
  });
});

describe("toast taxonomy (PRJ-4509)", () => {
  it("uses concise duration for success and sticky alert for error", () => {
    const success = createToastPayload({ kind: "success", message: "Exported PNG" });
    expect(success.durationMs).toBe(TOAST_DEFAULT_DURATIONS_MS.success);
    expect(success.sticky).toBe(false);
    expect(success.role).toBe("status");
    expect(success.undo).toBeUndefined();

    const info = createToastPayload({ kind: "info", message: "Draft saved" });
    expect(info.durationMs).toBe(TOAST_DEFAULT_DURATIONS_MS.info);
    expect(info.sticky).toBe(false);
    expect(info.role).toBe("status");
    expect(info.durationMs!).toBeGreaterThan(success.durationMs!);

    const warning = createToastPayload({ kind: "warning", message: "Large image resized" });
    expect(warning.durationMs).toBe(TOAST_DEFAULT_DURATIONS_MS.warning);
    expect(warning.sticky).toBe(false);
    expect(warning.role).toBe("alert");
    expect(warning.durationMs!).toBeGreaterThan(info.durationMs!);

    const error = createToastPayload({ kind: "error", message: "Export failed" });
    expect(error.durationMs).toBeNull();
    expect(error.sticky).toBe(true);
    expect(error.role).toBe("alert");
  });

  it("extends duration and attaches undo metadata when onUndo is provided", () => {
    const onUndo = vi.fn();
    const toast = createToastPayload({
      kind: "success",
      message: "Layer deleted",
      undoLabel: "Restore",
      onUndo,
    });

    expect(toast.durationMs).toBe(TOAST_UNDO_DURATION_MS);
    expect(toast.durationMs!).toBeGreaterThan(TOAST_DEFAULT_DURATIONS_MS.success!);
    expect(toast.sticky).toBe(false);
    expect(toast.undo).toEqual({ label: "Restore", onUndo });

    toast.undo?.onUndo();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("falls back to default undo label when undoLabel is omitted or blank", () => {
    const onUndo = vi.fn();
    expect(
      createToastPayload({ kind: "info", message: "Cleared", onUndo }).undo?.label,
    ).toBe(DEFAULT_UNDO_LABEL);
    expect(
      createToastPayload({ kind: "info", message: "Cleared", undoLabel: "   ", onUndo }).undo
        ?.label,
    ).toBe(DEFAULT_UNDO_LABEL);
  });

  it("keeps error toasts sticky even when onUndo is provided", () => {
    const onUndo = vi.fn();
    const toast = createToastPayload({
      kind: "error",
      message: "Failed to apply filter",
      onUndo,
    });

    expect(toast.durationMs).toBeNull();
    expect(toast.sticky).toBe(true);
    expect(toast.undo).toEqual({ label: DEFAULT_UNDO_LABEL, onUndo });
  });
});
