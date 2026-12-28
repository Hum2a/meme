import { describe, expect, it } from "vitest";
import {
  ANIMATION_PRESETS,
  DEFAULT_PRESET_DURATION_MS,
  DEFAULT_TRANSFORM,
  type AnimationPresetId,
  type LayerKeyframe,
  applyEasing,
  computeTextEffectFrame,
  interpolateKeyframes,
} from "./animation";

describe("animation", () => {
  describe("applyEasing", () => {
    it("clamps inputs outside [0, 1] and handles NaN/Infinity", () => {
      for (const easing of [
        "linear",
        "ease-in",
        "ease-out",
        "ease-in-out",
      ] as const) {
        expect(applyEasing(-2, easing)).toBe(0);
        expect(applyEasing(0, easing)).toBe(0);
        expect(applyEasing(1, easing)).toBe(1);
        expect(applyEasing(5, easing)).toBe(1);
        expect(applyEasing(Number.NaN, easing)).toBe(0);
        expect(applyEasing(Number.NEGATIVE_INFINITY, easing)).toBe(0);
        expect(applyEasing(Number.POSITIVE_INFINITY, easing)).toBe(1);
      }
    });

    it("computes expected curve shapes at midpoint and quarter points", () => {
      expect(applyEasing(0.5, "linear")).toBe(0.5);
      expect(applyEasing(0.5, "ease-in")).toBeCloseTo(0.25, 6);
      expect(applyEasing(0.5, "ease-out")).toBeCloseTo(0.75, 6);
      expect(applyEasing(0.5, "ease-in-out")).toBeCloseTo(0.5, 6);
      expect(applyEasing(0.25, "ease-in-out")).toBeLessThan(0.25);
      expect(applyEasing(0.75, "ease-in-out")).toBeGreaterThan(0.75);
    });
  });

  describe("interpolateKeyframes", () => {
    it("returns DEFAULT_TRANSFORM when keyframes are empty", () => {
      expect(interpolateKeyframes([], 500)).toEqual(DEFAULT_TRANSFORM);
    });

    it("interpolates linearly at midpoint and clamps before/after range", () => {
      const keyframes: LayerKeyframe[] = [
        { timeMs: 100, x: 0, y: 10, scale: 1, opacity: 0, rotation: 0 },
        {
          timeMs: 300,
          x: 100,
          y: -10,
          scale: 2,
          opacity: 1,
          rotation: 90,
          easing: "linear",
        },
      ];

      expect(interpolateKeyframes(keyframes, 0)).toEqual({
        x: 0,
        y: 10,
        scale: 1,
        opacity: 0,
        rotation: 0,
      });

      expect(interpolateKeyframes(keyframes, 200)).toEqual({
        x: 50,
        y: 0,
        scale: 1.5,
        opacity: 0.5,
        rotation: 45,
      });

      expect(interpolateKeyframes(keyframes, 999)).toEqual({
        x: 100,
        y: -10,
        scale: 2,
        opacity: 1,
        rotation: 90,
      });
    });

    it("respects easing and handles unsorted keyframes & sparse properties", () => {
      const keyframes: LayerKeyframe[] = [
        { timeMs: 1000, opacity: 1, easing: "ease-in" },
        { timeMs: 0, opacity: 0 },
      ];

      const mid = interpolateKeyframes(keyframes, 500);
      expect(mid.opacity).toBeCloseTo(0.25, 6);
      expect(mid.x).toBe(0);
      expect(mid.y).toBe(0);
      expect(mid.scale).toBe(1);
      expect(mid.rotation).toBe(0);
    });
  });

  describe("ANIMATION_PRESETS", () => {
    const presetIds: AnimationPresetId[] = [
      "none",
      "fade-in",
      "pop",
      "slide-up",
      "bounce",
    ];

    it("generates normalized, ordered keyframe arrays for every preset", () => {
      for (const id of presetIds) {
        const frames = ANIMATION_PRESETS[id](800);
        expect(frames.length).toBeGreaterThanOrEqual(1);
        expect(frames[0]!.timeMs).toBe(0);
        for (let i = 1; i < frames.length; i += 1) {
          expect(frames[i]!.timeMs).toBeGreaterThanOrEqual(
            frames[i - 1]!.timeMs,
          );
          expect(frames[i]!.timeMs).toBeLessThanOrEqual(800);
        }
      }
    });

    it("falls back to DEFAULT_PRESET_DURATION_MS for invalid durations", () => {
      const frames = ANIMATION_PRESETS["fade-in"](-100);
      expect(frames[0]!.opacity).toBe(0);
      expect(frames[frames.length - 1]!.timeMs).toBe(DEFAULT_PRESET_DURATION_MS);
      expect(frames[frames.length - 1]!.opacity).toBe(1);
    });

    it("produces expected endpoints for fade-in, pop, slide-up, and bounce", () => {
      expect(interpolateKeyframes(ANIMATION_PRESETS["fade-in"](1000), 0).opacity).toBe(0);
      expect(interpolateKeyframes(ANIMATION_PRESETS["fade-in"](1000), 1000).opacity).toBe(1);

      const popFrames = ANIMATION_PRESETS.pop(1000);
      expect(interpolateKeyframes(popFrames, 650).scale).toBeGreaterThan(1);
      expect(interpolateKeyframes(popFrames, 1000).scale).toBe(1);

      const slideFrames = ANIMATION_PRESETS["slide-up"](1000);
      expect(interpolateKeyframes(slideFrames, 0).y).toBeGreaterThan(0);
      expect(interpolateKeyframes(slideFrames, 1000).y).toBe(0);

      const bounceFrames = ANIMATION_PRESETS.bounce(1000);
      expect(interpolateKeyframes(bounceFrames, 250).y).toBeLessThan(0);
      expect(interpolateKeyframes(bounceFrames, 1000).y).toBe(0);
    });
  });

  describe("computeTextEffectFrame", () => {
    it("is deterministic for identical effect and timeMs", () => {
      for (const effect of ["none", "wiggle", "rainbow", "blink"] as const) {
        expect(computeTextEffectFrame(effect, 420)).toEqual(
          computeTextEffectFrame(effect, 420),
        );
      }
    });

    it("returns neutral frame for none", () => {
      expect(computeTextEffectFrame("none", 1234)).toEqual({
        offsetX: 0,
        offsetY: 0,
        rotationDeg: 0,
        hueShiftDeg: 0,
        opacity: 1,
      });
    });

    it("varies motion for wiggle, hue for rainbow, and opacity for blink", () => {
      const wiggleA = computeTextEffectFrame("wiggle", 0);
      const wiggleB = computeTextEffectFrame("wiggle", 100);
      expect(wiggleB.offsetX).not.toBeCloseTo(wiggleA.offsetX, 4);
      expect(wiggleB.rotationDeg).not.toBeCloseTo(wiggleA.rotationDeg, 4);

      expect(computeTextEffectFrame("rainbow", 0).hueShiftDeg).toBe(0);
      expect(computeTextEffectFrame("rainbow", 500).hueShiftDeg).toBeCloseTo(90, 4);
      expect(computeTextEffectFrame("rainbow", 2500).hueShiftDeg).toBeCloseTo(90, 4);
      expect(computeTextEffectFrame("rainbow", -500).hueShiftDeg).toBeCloseTo(270, 4);

      expect(computeTextEffectFrame("blink", 100).opacity).toBe(1);
      expect(computeTextEffectFrame("blink", 450).opacity).toBe(0.1);
    });
  });
});
