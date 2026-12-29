import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  type SocialSafeAreaPreset,
  type ViewportState,
} from "./editor-viewport";
import {
  DARK_STUDIO_THEME,
  PAPER_LIGHT_THEME,
  VERDIGRIS_SCALE,
  type ThemeTokens,
} from "./themes";
import { TYPOGRAPHY_SCALE } from "./token-lint";

/* -------------------------------------------------------------------------- */
/* PRJ-4474: Shared tokens & font manifest exported from repo CSS tokens      */
/* -------------------------------------------------------------------------- */

export type CssThemeMode = "dark" | "light";

/**
 * Mirror of every custom property declared in `apps/web/src/index.css`.
 * Parity is asserted directly against the CSS file by `design-system-tokens.test.ts`.
 */
export const CSS_CUSTOM_PROPERTY_MANIFEST = {
  theme: {
    "--font-sans": '"Inter", ui-sans-serif, system-ui, -apple-system, sans-serif',
    "--font-mono": "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  },
  dark: {
    "--surface-bg": "#09090b",
    "--surface-aurora-1": "rgba(99, 102, 241, 0.16)",
    "--surface-aurora-2": "rgba(168, 85, 247, 0.08)",
    "--verdigris": "#10b981",
  },
  light: {
    "--surface-bg": "#f8fafc",
    "--surface-aurora-1": "rgba(99, 102, 241, 0.08)",
    "--surface-aurora-2": "rgba(16, 185, 129, 0.06)",
  },
} as const;

export interface FontManifestEntry {
  id: "sans" | "mono" | "caption";
  cssVar: "--font-sans" | "--font-mono" | null;
  familyStack: string;
  bundled: boolean;
  licenseNote: string;
}

/**
 * Shared font manifest referencing `apps/web/src/index.css` stacks and the
 * Impact licensing audit recorded in `docs/design/DESIGN_SYSTEM_AND_TOKENS.md`.
 */
export const FONT_MANIFEST: Readonly<Record<FontManifestEntry["id"], FontManifestEntry>> = {
  sans: {
    id: "sans",
    cssVar: "--font-sans",
    familyStack: CSS_CUSTOM_PROPERTY_MANIFEST.theme["--font-sans"],
    bundled: false,
    licenseNote: "System/Inter stack declared in @theme --font-sans.",
  },
  mono: {
    id: "mono",
    cssVar: "--font-mono",
    familyStack: CSS_CUSTOM_PROPERTY_MANIFEST.theme["--font-mono"],
    bundled: false,
    licenseNote: "OS monospace stack declared in @theme --font-mono.",
  },
  caption: {
    id: "caption",
    cssVar: null,
    familyStack: "'Archivo Black', 'Anton', Impact, 'Arial Black', sans-serif",
    bundled: false,
    licenseNote:
      "Proprietary Impact is not bundled as a webfont; OS-safe fallbacks are used.",
  },
};

/**
 * Flat kebab-case hex color tokens validated by `lintColorTokens`.
 */
export const SHARED_COLOR_TOKENS: Record<string, string> = {
  "surface-bg-dark": CSS_CUSTOM_PROPERTY_MANIFEST.dark["--surface-bg"],
  "surface-bg-light": CSS_CUSTOM_PROPERTY_MANIFEST.light["--surface-bg"],
  "surface-panel-dark": DARK_STUDIO_THEME.surface,
  "surface-panel-light": PAPER_LIGHT_THEME.surface,
  "surface-border-dark": DARK_STUDIO_THEME.border,
  "surface-border-light": PAPER_LIGHT_THEME.border,
  "text-primary-dark": DARK_STUDIO_THEME.foreground,
  "text-primary-light": PAPER_LIGHT_THEME.foreground,
  "text-muted-dark": DARK_STUDIO_THEME.mutedForeground,
  "text-muted-light": PAPER_LIGHT_THEME.mutedForeground,
  "verdigris-50": VERDIGRIS_SCALE[50],
  "verdigris-100": VERDIGRIS_SCALE[100],
  "verdigris-200": VERDIGRIS_SCALE[200],
  "verdigris-300": VERDIGRIS_SCALE[300],
  "verdigris-400": VERDIGRIS_SCALE[400],
  "verdigris-500": CSS_CUSTOM_PROPERTY_MANIFEST.dark["--verdigris"],
  "verdigris-600": VERDIGRIS_SCALE[600],
  "verdigris-700": VERDIGRIS_SCALE[700],
  "verdigris-800": VERDIGRIS_SCALE[800],
  "verdigris-900": VERDIGRIS_SCALE[900],
  "verdigris-950": VERDIGRIS_SCALE[950],
  "aurora-indigo": "#6366f1",
  "aurora-violet": "#a855f7",
};

/**
 * Looks up the effective CSS custom property value from the manifest for a mode.
 */
export function getCssTokenValue(
  name: string,
  mode: CssThemeMode = "dark",
): string | undefined {
  if (name in CSS_CUSTOM_PROPERTY_MANIFEST.theme) {
    return CSS_CUSTOM_PROPERTY_MANIFEST.theme[
      name as keyof typeof CSS_CUSTOM_PROPERTY_MANIFEST.theme
    ];
  }
  if (
    mode === "light" &&
    name in CSS_CUSTOM_PROPERTY_MANIFEST.light
  ) {
    return CSS_CUSTOM_PROPERTY_MANIFEST.light[
      name as keyof typeof CSS_CUSTOM_PROPERTY_MANIFEST.light
    ];
  }
  if (name in CSS_CUSTOM_PROPERTY_MANIFEST.dark) {
    return CSS_CUSTOM_PROPERTY_MANIFEST.dark[
      name as keyof typeof CSS_CUSTOM_PROPERTY_MANIFEST.dark
    ];
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* PRJ-4476: Reduced-motion-safe Motion / animation wrapper config helpers    */
/* -------------------------------------------------------------------------- */

export type MotionPresetName =
  | "instant"
  | "micro"
  | "enter"
  | "exit"
  | "spring"
  | "ambient";

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface MotionPresetConfig {
  id: MotionPresetName;
  durationMs: number;
  delayMs: number;
  easing: string;
  iterations: number;
  properties: ReadonlyArray<string>;
  spring: SpringConfig | null;
}

export interface MotionOverrides {
  durationMs?: number;
  delayMs?: number;
  easing?: string;
  iterations?: number;
  properties?: ReadonlyArray<string>;
  disabled?: boolean;
}

export interface ResolvedMotionConfig {
  id: MotionPresetName;
  reducedMotion: boolean;
  disabled: boolean;
  durationMs: number;
  delayMs: number;
  easing: string;
  iterations: number;
  properties: ReadonlyArray<string>;
  spring: SpringConfig | null;
  cssTransition: string;
  cssAnimationDuration: string;
}

export const MOTION_EASINGS = {
  standard: "cubic-bezier(0.22, 1, 0.36, 1)",
  snappy: "cubic-bezier(0.2, 0, 0, 1)",
  exit: "cubic-bezier(0.4, 0, 1, 1)",
  linear: "linear",
} as const;

export const MOTION_PRESETS: Readonly<Record<MotionPresetName, MotionPresetConfig>> = {
  instant: {
    id: "instant",
    durationMs: 0,
    delayMs: 0,
    easing: MOTION_EASINGS.linear,
    iterations: 1,
    properties: ["opacity"],
    spring: null,
  },
  micro: {
    id: "micro",
    durationMs: 150,
    delayMs: 0,
    easing: MOTION_EASINGS.snappy,
    iterations: 1,
    properties: ["color", "background-color", "border-color", "opacity", "transform"],
    spring: null,
  },
  enter: {
    id: "enter",
    durationMs: 280,
    delayMs: 0,
    easing: MOTION_EASINGS.standard,
    iterations: 1,
    properties: ["opacity", "transform"],
    spring: null,
  },
  exit: {
    id: "exit",
    durationMs: 180,
    delayMs: 0,
    easing: MOTION_EASINGS.exit,
    iterations: 1,
    properties: ["opacity", "transform"],
    spring: null,
  },
  spring: {
    id: "spring",
    durationMs: 360,
    delayMs: 0,
    easing: MOTION_EASINGS.standard,
    iterations: 1,
    properties: ["transform", "opacity"],
    spring: { stiffness: 320, damping: 28, mass: 1 },
  },
  ambient: {
    id: "ambient",
    durationMs: 2800,
    delayMs: 0,
    easing: MOTION_EASINGS.linear,
    iterations: Infinity,
    properties: ["background-position", "opacity"],
    spring: null,
  },
};

function sanitizeNonNegativeMs(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

/**
 * SSR-safe reader for `prefers-reduced-motion: reduce`.
 */
export function prefersReducedMotionMedia(): boolean {
  if (
    typeof globalThis === "undefined" ||
    typeof globalThis.window === "undefined" ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return false;
  }
  return globalThis.window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Resolves a motion preset into a reduced-motion-safe config.
 * When `prefersReducedMotion` is true (or `overrides.disabled` is true), all
 * durations, delays, springs, and repeat counts collapse safely.
 */
export function resolveMotionConfig(
  preset: MotionPresetName,
  prefersReducedMotion: boolean,
  overrides: MotionOverrides = {},
): ResolvedMotionConfig {
  const base = MOTION_PRESETS[preset];
  const disabled = Boolean(overrides.disabled) || prefersReducedMotion || base.durationMs === 0;
  const properties = overrides.properties ?? base.properties;
  const easing = overrides.easing ?? base.easing;

  if (prefersReducedMotion || overrides.disabled) {
    return {
      id: base.id,
      reducedMotion: prefersReducedMotion,
      disabled: true,
      durationMs: 0,
      delayMs: 0,
      easing: MOTION_EASINGS.linear,
      iterations: 1,
      properties,
      spring: null,
      cssTransition: "none",
      cssAnimationDuration: "0.01ms",
    };
  }

  const durationMs = sanitizeNonNegativeMs(overrides.durationMs, base.durationMs);
  const delayMs = sanitizeNonNegativeMs(overrides.delayMs, base.delayMs);
  const iterations =
    overrides.iterations !== undefined &&
    overrides.iterations > 0 &&
    !Number.isNaN(overrides.iterations)
      ? overrides.iterations
      : base.iterations;

  const cssTransition =
    disabled || durationMs === 0 || properties.length === 0
      ? "none"
      : properties
          .map((prop) => `${prop} ${durationMs}ms ${easing} ${delayMs}ms`.trim())
          .join(", ");

  return {
    id: base.id,
    reducedMotion: false,
    disabled: durationMs === 0,
    durationMs,
    delayMs,
    easing,
    iterations,
    properties,
    spring: base.spring,
    cssTransition,
    cssAnimationDuration: durationMs === 0 ? "0.01ms" : `${durationMs}ms`,
  };
}

/**
 * Builds inline CSS transition/animation properties from a resolved motion config.
 */
export function buildMotionStyle(
  preset: MotionPresetName,
  prefersReducedMotion: boolean,
  overrides: MotionOverrides = {},
): {
  transition: string;
  animationDuration: string;
  animationIterationCount: number | "infinite";
} {
  const resolved = resolveMotionConfig(preset, prefersReducedMotion, overrides);
  return {
    transition: resolved.cssTransition,
    animationDuration: resolved.cssAnimationDuration,
    animationIterationCount:
      resolved.iterations === Infinity ? "infinite" : resolved.iterations,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4491: Canvas stage zoom / pan / guide state defaults & presets         */
/* -------------------------------------------------------------------------- */

export interface CanvasGuideSettings {
  showGrid: boolean;
  gridSpacing: number;
  gridMajorEvery: number;
  showRulers: boolean;
  showCrosshair: boolean;
  showSmartGuides: boolean;
  snapThreshold: number;
  safeAreaPreset: SocialSafeAreaPreset;
}

export type CanvasStagePresetId =
  | "fit"
  | "actual-100"
  | "inspect-200"
  | "social-story"
  | "tiktok-safe"
  | "youtube-thumb";

export interface CanvasStageState {
  viewport: ViewportState;
  guides: CanvasGuideSettings;
  activePresetId: CanvasStagePresetId;
}

export interface CanvasStagePreset {
  id: CanvasStagePresetId;
  label: string;
  description: string;
  viewport: ViewportState;
  guides: Partial<CanvasGuideSettings>;
}

export const ZOOM_STEP_PRESETS: ReadonlyArray<number> = [
  0.25, 0.5, 0.75, 1, 1.5, 2, 4,
];

export const DEFAULT_STAGE_VIEWPORT: Readonly<ViewportState> = {
  zoom: 1,
  panX: 0,
  panY: 0,
};

export const DEFAULT_STAGE_GUIDES: Readonly<CanvasGuideSettings> = {
  showGrid: false,
  gridSpacing: 24,
  gridMajorEvery: 4,
  showRulers: true,
  showCrosshair: false,
  showSmartGuides: true,
  snapThreshold: 6,
  safeAreaPreset: "none",
};

export const DEFAULT_CANVAS_STAGE_STATE: Readonly<CanvasStageState> = {
  viewport: { ...DEFAULT_STAGE_VIEWPORT },
  guides: { ...DEFAULT_STAGE_GUIDES },
  activePresetId: "fit",
};

export const CANVAS_STAGE_PRESETS: Readonly<Record<CanvasStagePresetId, CanvasStagePreset>> = {
  fit: {
    id: "fit",
    label: "Fit to Stage",
    description: "Centered view with smart guides and rulers enabled.",
    viewport: { zoom: 1, panX: 0, panY: 0 },
    guides: {
      showGrid: false,
      showRulers: true,
      showCrosshair: false,
      showSmartGuides: true,
      safeAreaPreset: "none",
    },
  },
  "actual-100": {
    id: "actual-100",
    label: "100% Actual",
    description: "1:1 pixel preview with smart guides enabled.",
    viewport: { zoom: 1, panX: 0, panY: 0 },
    guides: {
      showGrid: false,
      showRulers: true,
      showCrosshair: false,
      showSmartGuides: true,
    },
  },
  "inspect-200": {
    id: "inspect-200",
    label: "200% Detail",
    description: "High-precision view with pixel grid and crosshair.",
    viewport: { zoom: 2, panX: 0, panY: 0 },
    guides: {
      showGrid: true,
      gridSpacing: 16,
      gridMajorEvery: 4,
      showRulers: true,
      showCrosshair: true,
      showSmartGuides: true,
    },
  },
  "social-story": {
    id: "social-story",
    label: "IG Story Safe Area",
    description: "Overlays Instagram Story top/bottom chrome safe bounds.",
    viewport: { zoom: 1, panX: 0, panY: 0 },
    guides: {
      showRulers: true,
      showSmartGuides: true,
      safeAreaPreset: "instagram-story",
    },
  },
  "tiktok-safe": {
    id: "tiktok-safe",
    label: "TikTok Safe Area",
    description: "Overlays TikTok right-rail and bottom-caption safe bounds.",
    viewport: { zoom: 1, panX: 0, panY: 0 },
    guides: {
      showRulers: true,
      showSmartGuides: true,
      safeAreaPreset: "tiktok",
    },
  },
  "youtube-thumb": {
    id: "youtube-thumb",
    label: "YouTube Thumb",
    description: "Overlays YouTube timestamp corner safe bounds.",
    viewport: { zoom: 1, panX: 0, panY: 0 },
    guides: {
      showRulers: true,
      showSmartGuides: true,
      safeAreaPreset: "youtube-thumb",
    },
  },
};

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/**
 * Normalizes a partial canvas stage state by clamping zoom into `[MIN_ZOOM, MAX_ZOOM]`,
 * guarding pan against NaN/Infinity, and sanitizing guide intervals.
 */
export function normalizeCanvasStageState(
  partial: {
    viewport?: Partial<ViewportState>;
    guides?: Partial<CanvasGuideSettings>;
    activePresetId?: CanvasStagePresetId;
  } = {},
): CanvasStageState {
  const rawZoom = partial.viewport?.zoom ?? DEFAULT_STAGE_VIEWPORT.zoom;
  const zoom = Number.isFinite(rawZoom)
    ? clampZoom(rawZoom, MIN_ZOOM, MAX_ZOOM)
    : DEFAULT_STAGE_VIEWPORT.zoom;

  const rawGridSpacing = finiteOr(
    partial.guides?.gridSpacing,
    DEFAULT_STAGE_GUIDES.gridSpacing,
  );
  const rawMajorEvery = finiteOr(
    partial.guides?.gridMajorEvery,
    DEFAULT_STAGE_GUIDES.gridMajorEvery,
  );
  const rawSnapThreshold = finiteOr(
    partial.guides?.snapThreshold,
    DEFAULT_STAGE_GUIDES.snapThreshold,
  );

  return {
    viewport: {
      zoom,
      panX: finiteOr(partial.viewport?.panX, DEFAULT_STAGE_VIEWPORT.panX),
      panY: finiteOr(partial.viewport?.panY, DEFAULT_STAGE_VIEWPORT.panY),
    },
    guides: {
      showGrid: partial.guides?.showGrid ?? DEFAULT_STAGE_GUIDES.showGrid,
      gridSpacing: rawGridSpacing > 0 ? rawGridSpacing : DEFAULT_STAGE_GUIDES.gridSpacing,
      gridMajorEvery:
        rawMajorEvery >= 1 ? Math.round(rawMajorEvery) : DEFAULT_STAGE_GUIDES.gridMajorEvery,
      showRulers: partial.guides?.showRulers ?? DEFAULT_STAGE_GUIDES.showRulers,
      showCrosshair: partial.guides?.showCrosshair ?? DEFAULT_STAGE_GUIDES.showCrosshair,
      showSmartGuides:
        partial.guides?.showSmartGuides ?? DEFAULT_STAGE_GUIDES.showSmartGuides,
      snapThreshold:
        rawSnapThreshold >= 0 ? rawSnapThreshold : DEFAULT_STAGE_GUIDES.snapThreshold,
      safeAreaPreset:
        partial.guides?.safeAreaPreset ?? DEFAULT_STAGE_GUIDES.safeAreaPreset,
    },
    activePresetId: partial.activePresetId ?? DEFAULT_CANVAS_STAGE_STATE.activePresetId,
  };
}

/**
 * Pure helper that applies a named stage preset while preserving unspecified guide flags.
 */
export function applyCanvasStagePreset(
  state: CanvasStageState,
  presetId: CanvasStagePresetId,
): CanvasStageState {
  const preset = CANVAS_STAGE_PRESETS[presetId];
  return normalizeCanvasStageState({
    viewport: preset.viewport,
    guides: { ...state.guides, ...preset.guides },
    activePresetId: preset.id,
  });
}

/* -------------------------------------------------------------------------- */
/* Specimen inventory for parity checks (PRJ-4474 / PRJ-4478)                 */
/* -------------------------------------------------------------------------- */

export interface DesignSystemSpecimenInventory {
  themes: ReadonlyArray<ThemeTokens>;
  fontKeys: ReadonlyArray<FontManifestEntry["id"]>;
  typographyStepCount: number;
  motionPresetKeys: ReadonlyArray<MotionPresetName>;
  stagePresetKeys: ReadonlyArray<CanvasStagePresetId>;
}

export const SPECIMEN_INVENTORY: Readonly<DesignSystemSpecimenInventory> = {
  themes: [DARK_STUDIO_THEME, PAPER_LIGHT_THEME],
  fontKeys: ["sans", "mono", "caption"],
  typographyStepCount: TYPOGRAPHY_SCALE.length,
  motionPresetKeys: Object.keys(MOTION_PRESETS) as MotionPresetName[],
  stagePresetKeys: Object.keys(CANVAS_STAGE_PRESETS) as CanvasStagePresetId[],
};
