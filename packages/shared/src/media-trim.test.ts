import { describe, expect, it } from "vitest";
import {
  MAX_CLIP_DURATION_SEC,
  MAX_GIF_FRAMES,
  buildFrameTimestamps,
  validateTrimWindow,
} from "./media-trim";

describe("media-trim", () => {
  describe("constants", () => {
    it("exports expected GIF frame and clip duration caps", () => {
      expect(MAX_GIF_FRAMES).toBe(120);
      expect(MAX_CLIP_DURATION_SEC).toBe(15);
    });
  });

  describe("validateTrimWindow", () => {
    it("accepts a valid trim window within source duration and default cap", () => {
      expect(
        validateTrimWindow({
          durationSec: 30,
          startSec: 2,
          endSec: 12,
        }),
      ).toEqual({
        ok: true,
        startSec: 2,
        endSec: 12,
        clipDurationSec: 10,
      });
    });

    it("accepts a window starting at 0 and ending exactly at max duration", () => {
      expect(
        validateTrimWindow({
          durationSec: 15,
          startSec: 0,
          endSec: MAX_CLIP_DURATION_SEC,
        }),
      ).toEqual({
        ok: true,
        startSec: 0,
        endSec: 15,
        clipDurationSec: 15,
      });
    });

    it("rejects non-finite or non-positive source duration", () => {
      expect(
        validateTrimWindow({ durationSec: 0, startSec: 0, endSec: 1 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({ durationSec: -5, startSec: 0, endSec: 1 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({ durationSec: Number.NaN, startSec: 0, endSec: 1 })
          .ok,
      ).toBe(false);
      expect(
        validateTrimWindow({
          durationSec: Number.POSITIVE_INFINITY,
          startSec: 0,
          endSec: 1,
        }).ok,
      ).toBe(false);
    });

    it("rejects non-finite or negative start/end times and inverted ranges", () => {
      expect(
        validateTrimWindow({ durationSec: 20, startSec: -1, endSec: 5 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({ durationSec: 20, startSec: 5, endSec: 5 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({ durationSec: 20, startSec: 8, endSec: 4 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({ durationSec: 20, startSec: 0, endSec: 25 }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({
          durationSec: 20,
          startSec: Number.NaN,
          endSec: 5,
        }).ok,
      ).toBe(false);
      expect(
        validateTrimWindow({
          durationSec: 20,
          startSec: 0,
          endSec: Number.POSITIVE_INFINITY,
        }).ok,
      ).toBe(false);
    });

    it("enforces default and custom maxDurationSec caps", () => {
      const overDefault = validateTrimWindow({
        durationSec: 30,
        startSec: 0,
        endSec: 15.1,
      });
      expect(overDefault.ok).toBe(false);

      const overCustom = validateTrimWindow({
        durationSec: 30,
        startSec: 2,
        endSec: 8,
        maxDurationSec: 5,
      });
      expect(overCustom.ok).toBe(false);

      const withinCustom = validateTrimWindow({
        durationSec: 30,
        startSec: 2,
        endSec: 7,
        maxDurationSec: 5,
      });
      expect(withinCustom).toEqual({
        ok: true,
        startSec: 2,
        endSec: 7,
        clipDurationSec: 5,
      });

      const invalidCap = validateTrimWindow({
        durationSec: 30,
        startSec: 0,
        endSec: 5,
        maxDurationSec: 0,
      });
      expect(invalidCap.ok).toBe(false);
    });
  });

  describe("buildFrameTimestamps", () => {
    it("generates evenly spaced timestamps covering [startSec, endSec]", () => {
      const frames = buildFrameTimestamps({
        startSec: 1,
        endSec: 3,
        fps: 5,
      });

      expect(frames).toHaveLength(10);
      expect(frames[0]).toBe(1);
      expect(frames[frames.length - 1]).toBe(3);

      const expectedStep = 2 / 9;
      for (let i = 1; i < frames.length; i += 1) {
        expect(frames[i]! - frames[i - 1]!).toBeCloseTo(expectedStep, 5);
      }
    });

    it("clamps generated frame count cleanly to MAX_GIF_FRAMES (120)", () => {
      const frames = buildFrameTimestamps({
        startSec: 0,
        endSec: 15,
        fps: 30,
      });

      expect(frames).toHaveLength(MAX_GIF_FRAMES);
      expect(frames[0]).toBe(0);
      expect(frames[frames.length - 1]).toBe(15);

      const expectedStep = 15 / (MAX_GIF_FRAMES - 1);
      for (let i = 1; i < frames.length; i += 1) {
        expect(frames[i]! - frames[i - 1]!).toBeCloseTo(expectedStep, 5);
      }
    });

    it("supports custom maxFrames cap and single-frame edge case", () => {
      const capped = buildFrameTimestamps({
        startSec: 2,
        endSec: 10,
        fps: 10,
        maxFrames: 12,
      });
      expect(capped).toHaveLength(12);
      expect(capped[0]).toBe(2);
      expect(capped[capped.length - 1]).toBe(10);

      expect(
        buildFrameTimestamps({
          startSec: 4.5,
          endSec: 4.55,
          fps: 2,
        }),
      ).toEqual([4.5]);

      expect(
        buildFrameTimestamps({
          startSec: 4.5,
          endSec: 10,
          fps: 10,
          maxFrames: 1,
        }),
      ).toEqual([4.5]);
    });

    it("returns empty array for invalid inputs", () => {
      expect(
        buildFrameTimestamps({ startSec: -1, endSec: 5, fps: 10 }),
      ).toEqual([]);
      expect(buildFrameTimestamps({ startSec: 5, endSec: 5, fps: 10 })).toEqual(
        [],
      );
      expect(buildFrameTimestamps({ startSec: 6, endSec: 5, fps: 10 })).toEqual(
        [],
      );
      expect(buildFrameTimestamps({ startSec: 0, endSec: 5, fps: 0 })).toEqual(
        [],
      );
      expect(buildFrameTimestamps({ startSec: 0, endSec: 5, fps: -5 })).toEqual(
        [],
      );
      expect(
        buildFrameTimestamps({
          startSec: 0,
          endSec: 5,
          fps: 10,
          maxFrames: 0,
        }),
      ).toEqual([]);
      expect(
        buildFrameTimestamps({
          startSec: Number.NaN,
          endSec: 5,
          fps: 10,
        }),
      ).toEqual([]);
    });
  });
});
