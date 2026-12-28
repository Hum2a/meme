import { describe, expect, it } from "vitest";
import {
  lintColorTokens,
  lintTypographyScale,
  TYPOGRAPHY_SCALE,
  type TypographyStep,
} from "./token-lint";

describe("token-lint", () => {
  describe("lintColorTokens", () => {
    it("accepts a valid lowercase kebab-case token map with #RGB and #RRGGBB hex values", () => {
      const result = lintColorTokens({
        "surface-bg": "#faf8f5",
        "surface-panel": "#fff",
        "text-primary": "#1c1917",
        "verdigris-700": "#047857",
        "brand-accent-2": "#34D399",
      });

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.issues).toEqual([]);
      expect(result.duplicates).toEqual([]);
    });

    it("rejects non-kebab-case token names", () => {
      const result = lintColorTokens({
        surfaceBg: "#ffffff",
        "Surface-Bg": "#fafafa",
        surface_muted: "#f1ede6",
        "-leading": "#111111",
        "trailing-": "#222222",
        "double--dash": "#333333",
        "1-leading-digit": "#444444",
      });

      expect(result.valid).toBe(false);
      const nameIssues = result.issues.filter((i) => i.code === "invalid-name");
      expect(nameIssues).toHaveLength(7);
    });

    it("rejects invalid hex color values", () => {
      const result = lintColorTokens({
        "no-hash": "ffffff",
        "four-digits": "#1234",
        "five-digits": "#12345",
        "eight-digits": "#12345678",
        "bad-chars": "#gggggg",
        "named-color": "white",
        "empty-val": "",
      });

      expect(result.valid).toBe(false);
      const hexIssues = result.issues.filter((i) => i.code === "invalid-hex");
      expect(hexIssues).toHaveLength(7);
    });

    it("flags duplicate normalized hex values across tokens", () => {
      const result = lintColorTokens({
        "surface-white": "#fff",
        "text-on-accent": "#FFFFFF",
        "verdigris-primary": "#047857",
        "accent-alias": "#047857",
      });

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.duplicates).toEqual([
        { value: "#ffffff", tokens: ["surface-white", "text-on-accent"] },
        { value: "#047857", tokens: ["verdigris-primary", "accent-alias"] },
      ]);
      const dupIssues = result.issues.filter((i) => i.code === "duplicate-value");
      expect(dupIssues).toHaveLength(2);
      expect(dupIssues.every((i) => i.severity === "warning")).toBe(true);
    });
  });

  describe("TYPOGRAPHY_SCALE & lintTypographyScale", () => {
    it("defines ordered steps from xs to 4xl", () => {
      expect(TYPOGRAPHY_SCALE.map((s) => s.name)).toEqual([
        "xs",
        "sm",
        "base",
        "lg",
        "xl",
        "2xl",
        "3xl",
        "4xl",
      ]);
    });

    it("validates TYPOGRAPHY_SCALE cleanly", () => {
      const result = lintTypographyScale(TYPOGRAPHY_SCALE);
      expect(result.valid).toBe(true);
      expect(result.issues).toEqual([]);
      expect(result.errors).toEqual([]);
    });

    it("detects equal or decreasing sizePx (non-monotonic scale)", () => {
      const badScale: TypographyStep[] = [
        { name: "xs", sizePx: 12, lineHeight: 1.4, weight: 400 },
        { name: "sm", sizePx: 12, lineHeight: 1.4, weight: 400 },
        { name: "base", sizePx: 10, lineHeight: 1.5, weight: 400 },
      ];

      const result = lintTypographyScale(badScale);
      expect(result.valid).toBe(false);
      const nonMonotonic = result.issues.filter(
        (i) => i.code === "non-monotonic-size"
      );
      expect(nonMonotonic).toHaveLength(2);
      expect(nonMonotonic.map((i) => i.step)).toEqual(["sm", "base"]);
    });

    it("detects out-of-range lineHeight ratios (< 1.0 or > 2.0)", () => {
      const badScale: TypographyStep[] = [
        { name: "xs", sizePx: 12, lineHeight: 0.9, weight: 400 },
        { name: "sm", sizePx: 14, lineHeight: 2.1, weight: 400 },
        { name: "base", sizePx: 16, lineHeight: 1.5, weight: 400 },
      ];

      const result = lintTypographyScale(badScale);
      expect(result.valid).toBe(false);
      const lineHeightIssues = result.issues.filter(
        (i) => i.code === "invalid-line-height"
      );
      expect(lineHeightIssues).toHaveLength(2);
      expect(lineHeightIssues.map((i) => i.step)).toEqual(["xs", "sm"]);
    });

    it("rejects an empty typography scale", () => {
      const result = lintTypographyScale([]);
      expect(result.valid).toBe(false);
      expect(result.issues[0].code).toBe("empty-scale");
    });

    it("rejects non-positive sizePx and weight", () => {
      const badScale: TypographyStep[] = [
        { name: "xs", sizePx: 0, lineHeight: 1.5, weight: 0 },
      ];

      const result = lintTypographyScale(badScale);
      expect(result.valid).toBe(false);
      expect(result.issues.some((i) => i.code === "invalid-size")).toBe(true);
      expect(result.issues.some((i) => i.code === "invalid-weight")).toBe(true);
    });
  });
});
