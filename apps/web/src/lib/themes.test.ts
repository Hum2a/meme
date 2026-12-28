import { describe, expect, it } from "vitest";
import {
  computeContrastRatio,
  DARK_STUDIO_THEME,
  DENSITY_MODES,
  PAPER_LIGHT_THEME,
  themeToCssVars,
  validateCustomTheme,
  VERDIGRIS_CONTRAST_PAIRS,
  VERDIGRIS_SCALE,
  WCAG_AA_TEXT_RATIO,
  WCAG_AA_UI_RATIO,
  type ColorStep,
} from "./themes";

describe("themes & WCAG contrast", () => {
  describe("computeContrastRatio", () => {
    it("returns 21:1 for pure black and pure white", () => {
      expect(computeContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
      expect(computeContrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    });

    it("supports 3-digit shorthand hex strings", () => {
      expect(computeContrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
    });

    it("returns 1:1 for identical colors", () => {
      expect(computeContrastRatio("#10b981", "#10b981")).toBeCloseTo(1, 5);
    });

    it("is symmetric", () => {
      const a = computeContrastRatio(VERDIGRIS_SCALE[700], "#faf8f5");
      const b = computeContrastRatio("#faf8f5", VERDIGRIS_SCALE[700]);
      expect(a).toBeCloseTo(b, 10);
    });

    it("throws on invalid hex colors", () => {
      expect(() => computeContrastRatio("not-a-hex", "#ffffff")).toThrow();
      expect(() => computeContrastRatio("#12345", "#ffffff")).toThrow();
    });
  });

  describe("VERDIGRIS_SCALE", () => {
    it("defines every step from 50 to 950 as a valid hex color", () => {
      const steps: ColorStep[] = [
        50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950,
      ];
      for (const step of steps) {
        expect(VERDIGRIS_SCALE[step]).toMatch(/^#[0-9a-f]{6}$/i);
      }
    });

    it("ensures all declared contrast pairs meet their minimum ratio", () => {
      for (const pair of VERDIGRIS_CONTRAST_PAIRS) {
        const ratio = computeContrastRatio(pair.foreground, pair.background);
        expect(ratio, pair.name).toBeGreaterThanOrEqual(pair.minRatio);
      }
    });
  });

  describe("built-in themes", () => {
    it("PAPER_LIGHT_THEME passes WCAG AA", () => {
      const result = validateCustomTheme({
        background: PAPER_LIGHT_THEME.background,
        foreground: PAPER_LIGHT_THEME.foreground,
        accent: PAPER_LIGHT_THEME.accent,
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.ratios.foregroundOnBackground).toBeGreaterThanOrEqual(
        WCAG_AA_TEXT_RATIO
      );
      expect(result.ratios.accentOnBackground).toBeGreaterThanOrEqual(
        WCAG_AA_UI_RATIO
      );
      expect(
        computeContrastRatio(
          PAPER_LIGHT_THEME.mutedForeground,
          PAPER_LIGHT_THEME.background
        )
      ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_RATIO);
      expect(
        computeContrastRatio(
          PAPER_LIGHT_THEME.accentForeground,
          PAPER_LIGHT_THEME.accent
        )
      ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_RATIO);
    });

    it("DARK_STUDIO_THEME passes WCAG AA", () => {
      const result = validateCustomTheme({
        background: DARK_STUDIO_THEME.background,
        foreground: DARK_STUDIO_THEME.foreground,
        accent: DARK_STUDIO_THEME.accent,
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.ratios.foregroundOnBackground).toBeGreaterThanOrEqual(
        WCAG_AA_TEXT_RATIO
      );
      expect(result.ratios.accentOnBackground).toBeGreaterThanOrEqual(
        WCAG_AA_UI_RATIO
      );
      expect(
        computeContrastRatio(
          DARK_STUDIO_THEME.mutedForeground,
          DARK_STUDIO_THEME.background
        )
      ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_RATIO);
      expect(
        computeContrastRatio(
          DARK_STUDIO_THEME.accentForeground,
          DARK_STUDIO_THEME.accent
        )
      ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_RATIO);
    });
  });

  describe("validateCustomTheme", () => {
    it("accepts a high-contrast custom theme", () => {
      const result = validateCustomTheme({
        background: "#ffffff",
        foreground: "#111827",
        accent: "#047857",
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("rejects low-contrast foreground on background (< 4.5:1)", () => {
      const result = validateCustomTheme({
        background: "#888888",
        foreground: "#777777",
        accent: "#000000",
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("Foreground/background"))).toBe(
        true
      );
    });

    it("rejects low-contrast accent on background (< 3:1)", () => {
      const result = validateCustomTheme({
        background: "#ffffff",
        foreground: "#000000",
        accent: "#e5e7eb",
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("Accent/background"))).toBe(
        true
      );
    });

    it("rejects invalid hex values without throwing", () => {
      const result = validateCustomTheme({
        background: "white",
        foreground: "#000000",
        accent: "#047857",
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.ratios.foregroundOnBackground).toBe(0);
    });
  });

  describe("DENSITY_MODES & themeToCssVars", () => {
    it("defines comfortable and compact density modes with tighter compact sizing", () => {
      expect(DENSITY_MODES.compact.controlHeightPx).toBeLessThan(
        DENSITY_MODES.comfortable.controlHeightPx
      );
    });

    it("maps theme and density tokens to CSS custom properties", () => {
      const vars = themeToCssVars(PAPER_LIGHT_THEME, "compact");
      expect(vars["--surface-bg"]).toBe(PAPER_LIGHT_THEME.background);
      expect(vars["--text-primary"]).toBe(PAPER_LIGHT_THEME.foreground);
      expect(vars["--verdigris"]).toBe(PAPER_LIGHT_THEME.accent);
      expect(vars["--density-control-h"]).toBe(
        `${DENSITY_MODES.compact.controlHeightPx}px`
      );
    });
  });
});
