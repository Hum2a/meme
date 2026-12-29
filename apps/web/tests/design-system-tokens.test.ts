import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CANVAS_STAGE_PRESETS,
  CSS_CUSTOM_PROPERTY_MANIFEST,
  DEFAULT_CANVAS_STAGE_STATE,
  DEFAULT_STAGE_GUIDES,
  FONT_MANIFEST,
  MOTION_PRESETS,
  SHARED_COLOR_TOKENS,
  SPECIMEN_INVENTORY,
  ZOOM_STEP_PRESETS,
  applyCanvasStagePreset,
  buildMotionStyle,
  getCssTokenValue,
  normalizeCanvasStageState,
  prefersReducedMotionMedia,
  resolveMotionConfig,
  type CanvasStagePresetId,
  type MotionPresetName,
} from "../src/lib/design-system-tokens";
import { MAX_ZOOM, MIN_ZOOM } from "../src/lib/editor-viewport";
import { DARK_STUDIO_THEME, VERDIGRIS_SCALE } from "../src/lib/themes";
import {
  TYPOGRAPHY_SCALE,
  lintColorTokens,
  lintTypographyScale,
} from "../src/lib/token-lint";

const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX_CSS_PATH = resolve(HERE, "../src/index.css");

function extractBlock(css: string, selectorPattern: RegExp): string {
  const match = selectorPattern.exec(css);
  if (!match) {
    throw new Error(`Could not find CSS block matching ${selectorPattern}`);
  }
  const start = css.indexOf("{", match.index);
  if (start === -1) {
    throw new Error(`Missing opening brace for ${selectorPattern}`);
  }
  let depth = 0;
  for (let i = start; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        return css.slice(start + 1, i);
      }
    }
  }
  throw new Error(`Unclosed CSS block for ${selectorPattern}`);
}

function parseCustomProps(block: string): Record<string, string> {
  const props: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    props[match[1]] = match[2].trim();
  }
  return props;
}

describe("design-system-tokens (PRJ-4474 / PRJ-4478)", () => {
  const indexCss = readFileSync(INDEX_CSS_PATH, "utf8");
  const themeProps = parseCustomProps(extractBlock(indexCss, /@theme\s*\{/));
  const darkRootProps = parseCustomProps(extractBlock(indexCss, /:root\s*\{/));
  const lightRootProps = parseCustomProps(
    extractBlock(indexCss, /:root\[data-theme="light"\]\s*\{/),
  );

  it("matches every @theme, dark :root, and light :root token in apps/web/src/index.css", () => {
    expect(CSS_CUSTOM_PROPERTY_MANIFEST.theme).toEqual(themeProps);
    expect(CSS_CUSTOM_PROPERTY_MANIFEST.dark).toEqual(darkRootProps);
    expect(CSS_CUSTOM_PROPERTY_MANIFEST.light).toEqual(lightRootProps);
  });

  it("keeps FONT_MANIFEST synced with CSS font custom properties and licensing note", () => {
    expect(FONT_MANIFEST.sans.familyStack).toBe(themeProps["--font-sans"]);
    expect(FONT_MANIFEST.mono.familyStack).toBe(themeProps["--font-mono"]);
    expect(FONT_MANIFEST.caption.bundled).toBe(false);
    expect(FONT_MANIFEST.caption.familyStack).toContain("Impact");
    expect(FONT_MANIFEST.caption.licenseNote.toLowerCase()).toContain("not bundled");
  });

  it("resolves theme-scoped CSS tokens via getCssTokenValue", () => {
    expect(getCssTokenValue("--font-sans")).toBe(themeProps["--font-sans"]);
    expect(getCssTokenValue("--surface-bg", "dark")).toBe(darkRootProps["--surface-bg"]);
    expect(getCssTokenValue("--surface-bg", "light")).toBe(lightRootProps["--surface-bg"]);
    expect(getCssTokenValue("--verdigris", "light")).toBe(darkRootProps["--verdigris"]);
    expect(getCssTokenValue("--non-existent")).toBeUndefined();
  });

  it("passes color token lint and typography scale lint with zero errors", () => {
    const colorResult = lintColorTokens(SHARED_COLOR_TOKENS);
    expect(colorResult.valid).toBe(true);
    expect(colorResult.errors).toEqual([]);

    const typeResult = lintTypographyScale(TYPOGRAPHY_SCALE);
    expect(typeResult.valid).toBe(true);
    expect(typeResult.errors).toEqual([]);
  });

  it("keeps dark theme and verdigris token values aligned with themes.ts", () => {
    expect(darkRootProps["--surface-bg"]).toBe(DARK_STUDIO_THEME.background);
    expect(darkRootProps["--verdigris"]).toBe(VERDIGRIS_SCALE[500]);
  });

  it("exposes a complete specimen inventory", () => {
    expect(SPECIMEN_INVENTORY.themes.map((t) => t.id)).toEqual([
      "dark-studio",
      "paper-light",
    ]);
    expect(SPECIMEN_INVENTORY.fontKeys).toEqual(["sans", "mono", "caption"]);
    expect(SPECIMEN_INVENTORY.typographyStepCount).toBe(TYPOGRAPHY_SCALE.length);
    expect(SPECIMEN_INVENTORY.motionPresetKeys.length).toBeGreaterThanOrEqual(6);
    expect(SPECIMEN_INVENTORY.stagePresetKeys.length).toBeGreaterThanOrEqual(6);
  });

  it("verifies apps/web/src/index.css enforces prefers-reduced-motion", () => {
    const reducedBlock = extractBlock(
      indexCss,
      /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{/,
    );
    expect(reducedBlock).toContain("animation-duration: 0.01ms !important");
    expect(reducedBlock).toContain("animation-iteration-count: 1 !important");
    expect(reducedBlock).toContain("transition-duration: 0.01ms !important");
  });
});

describe("reduced-motion-safe motion helpers (PRJ-4476)", () => {
  const presetNames = Object.keys(MOTION_PRESETS) as MotionPresetName[];

  it("collapses every motion preset safely when prefersReducedMotion is true", () => {
    for (const preset of presetNames) {
      const cfg = resolveMotionConfig(preset, true);
      expect(cfg.reducedMotion).toBe(true);
      expect(cfg.disabled).toBe(true);
      expect(cfg.durationMs).toBe(0);
      expect(cfg.delayMs).toBe(0);
      expect(cfg.iterations).toBe(1);
      expect(cfg.spring).toBeNull();
      expect(cfg.cssTransition).toBe("none");
      expect(cfg.cssAnimationDuration).toBe("0.01ms");
    }
  });

  it("preserves durations, easing, and spring physics when motion is allowed", () => {
    const spring = resolveMotionConfig("spring", false);
    expect(spring.disabled).toBe(false);
    expect(spring.durationMs).toBe(360);
    expect(spring.spring).not.toBeNull();
    expect(spring.cssTransition).toContain("transform 360ms");

    const custom = resolveMotionConfig("enter", false, {
      durationMs: 220,
      delayMs: 40,
      properties: ["opacity"],
    });
    expect(custom.cssTransition).toBe("opacity 220ms cubic-bezier(0.22, 1, 0.36, 1) 40ms");
  });

  it("builds safe inline style objects for reduced and standard motion", () => {
    expect(buildMotionStyle("ambient", true)).toEqual({
      transition: "none",
      animationDuration: "0.01ms",
      animationIterationCount: 1,
    });
    expect(buildMotionStyle("ambient", false).animationIterationCount).toBe("infinite");
  });

  it("returns false in SSR environments without window.matchMedia", () => {
    expect(prefersReducedMotionMedia()).toBe(false);
  });
});

describe("canvas stage defaults & presets (PRJ-4491)", () => {
  it("provides valid default stage state and monotonic zoom steps", () => {
    expect(DEFAULT_CANVAS_STAGE_STATE.viewport.zoom).toBe(1);
    expect(DEFAULT_CANVAS_STAGE_STATE.guides).toEqual(DEFAULT_STAGE_GUIDES);
    for (let i = 0; i < ZOOM_STEP_PRESETS.length; i++) {
      expect(ZOOM_STEP_PRESETS[i]).toBeGreaterThanOrEqual(MIN_ZOOM);
      expect(ZOOM_STEP_PRESETS[i]).toBeLessThanOrEqual(MAX_ZOOM);
      if (i > 0) {
        expect(ZOOM_STEP_PRESETS[i]).toBeGreaterThan(ZOOM_STEP_PRESETS[i - 1]);
      }
    }
  });

  it("applies every stage preset while keeping zoom clamped and state valid", () => {
    const presetIds = Object.keys(CANVAS_STAGE_PRESETS) as CanvasStagePresetId[];
    for (const id of presetIds) {
      const next = applyCanvasStagePreset(DEFAULT_CANVAS_STAGE_STATE, id);
      expect(next.activePresetId).toBe(id);
      expect(next.viewport.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
      expect(next.viewport.zoom).toBeLessThanOrEqual(MAX_ZOOM);
      expect(Number.isFinite(next.viewport.panX)).toBe(true);
      expect(Number.isFinite(next.viewport.panY)).toBe(true);
    }

    const inspect = applyCanvasStagePreset(DEFAULT_CANVAS_STAGE_STATE, "inspect-200");
    expect(inspect.viewport.zoom).toBe(2);
    expect(inspect.guides.showGrid).toBe(true);
    expect(inspect.guides.showCrosshair).toBe(true);

    const tiktok = applyCanvasStagePreset(inspect, "tiktok-safe");
    expect(tiktok.guides.safeAreaPreset).toBe("tiktok");
    expect(tiktok.guides.showGrid).toBe(true);
  });

  it("normalizes out-of-range zoom, non-finite pan, and invalid guide intervals", () => {
    const normalized = normalizeCanvasStageState({
      viewport: { zoom: 999, panX: Number.NaN, panY: Number.POSITIVE_INFINITY },
      guides: { gridSpacing: -8, gridMajorEvery: 0, snapThreshold: -2 },
    });
    expect(normalized.viewport.zoom).toBe(MAX_ZOOM);
    expect(normalized.viewport.panX).toBe(0);
    expect(normalized.viewport.panY).toBe(0);
    expect(normalized.guides.gridSpacing).toBe(DEFAULT_STAGE_GUIDES.gridSpacing);
    expect(normalized.guides.gridMajorEvery).toBe(DEFAULT_STAGE_GUIDES.gridMajorEvery);
    expect(normalized.guides.snapThreshold).toBe(DEFAULT_STAGE_GUIDES.snapThreshold);
  });
});
