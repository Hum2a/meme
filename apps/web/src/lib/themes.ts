export type ColorStep =
  | 50
  | 100
  | 200
  | 300
  | 400
  | 500
  | 600
  | 700
  | 800
  | 900
  | 950;

export const VERDIGRIS_SCALE: Record<ColorStep, string> = {
  50: "#ecfdf5",
  100: "#d1fae5",
  200: "#a7f3d0",
  300: "#6ee7b7",
  400: "#34d399",
  500: "#10b981",
  600: "#059669",
  700: "#047857",
  800: "#065f46",
  900: "#064e3b",
  950: "#022c22",
};

export interface ContrastPair {
  name: string;
  foreground: string;
  background: string;
  minRatio: number;
}

export const VERDIGRIS_CONTRAST_PAIRS: ContrastPair[] = [
  {
    name: "verdigris-on-light",
    foreground: VERDIGRIS_SCALE[700],
    background: VERDIGRIS_SCALE[50],
    minRatio: 4.5,
  },
  {
    name: "deep-verdigris-on-soft",
    foreground: VERDIGRIS_SCALE[900],
    background: VERDIGRIS_SCALE[100],
    minRatio: 4.5,
  },
  {
    name: "mint-on-deep",
    foreground: VERDIGRIS_SCALE[200],
    background: VERDIGRIS_SCALE[950],
    minRatio: 4.5,
  },
  {
    name: "bright-verdigris-on-studio",
    foreground: VERDIGRIS_SCALE[400],
    background: "#09090b",
    minRatio: 4.5,
  },
  {
    name: "white-on-verdigris-700",
    foreground: "#ffffff",
    background: VERDIGRIS_SCALE[700],
    minRatio: 4.5,
  },
  {
    name: "verdigris-950-on-400",
    foreground: VERDIGRIS_SCALE[950],
    background: VERDIGRIS_SCALE[400],
    minRatio: 4.5,
  },
];

export type ThemeId = "paper-light" | "dark-studio" | "custom";

export interface ThemeTokens {
  id: ThemeId;
  name: string;
  colorScheme: "light" | "dark";
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  foreground: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
}

export const PAPER_LIGHT_THEME: ThemeTokens = {
  id: "paper-light",
  name: "Paper Light",
  colorScheme: "light",
  background: "#faf8f5",
  surface: "#ffffff",
  surfaceMuted: "#f1ede6",
  border: "#d6cfc4",
  foreground: "#1c1917",
  mutedForeground: "#57534e",
  accent: VERDIGRIS_SCALE[700],
  accentForeground: "#ffffff",
};

export const DARK_STUDIO_THEME: ThemeTokens = {
  id: "dark-studio",
  name: "Dark Studio",
  colorScheme: "dark",
  background: "#09090b",
  surface: "#18181b",
  surfaceMuted: "#27272a",
  border: "#3f3f46",
  foreground: "#fafafa",
  mutedForeground: "#a1a1aa",
  accent: VERDIGRIS_SCALE[400],
  accentForeground: VERDIGRIS_SCALE[950],
};

export type DensityMode = "comfortable" | "compact";

export interface DensityTokens {
  id: DensityMode;
  label: string;
  controlHeightPx: number;
  paddingX: string;
  paddingY: string;
  gap: string;
  fontSize: string;
  radius: string;
}

export const DENSITY_MODES: Record<DensityMode, DensityTokens> = {
  comfortable: {
    id: "comfortable",
    label: "Comfortable",
    controlHeightPx: 40,
    paddingX: "0.875rem",
    paddingY: "0.625rem",
    gap: "0.75rem",
    fontSize: "0.875rem",
    radius: "0.75rem",
  },
  compact: {
    id: "compact",
    label: "Compact",
    controlHeightPx: 32,
    paddingX: "0.625rem",
    paddingY: "0.375rem",
    gap: "0.5rem",
    fontSize: "0.8125rem",
    radius: "0.5rem",
  },
};

const HEX_SHORT_RE = /^#?([0-9a-f]{3})$/i;
const HEX_FULL_RE = /^#?([0-9a-f]{6})$/i;

function parseHexToRgb(hex: string): [number, number, number] {
  const trimmed = hex.trim();
  const shortMatch = HEX_SHORT_RE.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split("").map((c) => parseInt(c + c, 16));
    return [r, g, b];
  }

  const fullMatch = HEX_FULL_RE.exec(trimmed);
  if (fullMatch) {
    const raw = fullMatch[1];
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }

  throw new Error(`Invalid hex color: "${hex}"`);
}

function isValidHex(hex: string): boolean {
  const trimmed = hex.trim();
  return HEX_SHORT_RE.test(trimmed) || HEX_FULL_RE.test(trimmed);
}

function channelToLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexToRgb(hex);
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

/**
 * Computes the WCAG 2.1 contrast ratio between two hex colors (range: 1 to 21).
 */
export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const lum1 = relativeLuminance(fgHex);
  const lum2 = relativeLuminance(bgHex);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

export const WCAG_AA_TEXT_RATIO = 4.5;
export const WCAG_AA_UI_RATIO = 3.0;

export interface CustomThemeInput {
  background: string;
  foreground: string;
  accent: string;
}

export interface CustomThemeValidationResult {
  valid: boolean;
  errors: string[];
  ratios: {
    foregroundOnBackground: number;
    accentOnBackground: number;
  };
}

/**
 * Validates a custom user theme against WCAG AA contrast guardrails (PRJ-4437):
 * - foreground / background >= 4.5:1
 * - accent / background >= 3.0:1
 */
export function validateCustomTheme(
  input: CustomThemeInput
): CustomThemeValidationResult {
  const errors: string[] = [];

  if (!isValidHex(input.background)) {
    errors.push(`Invalid background hex color: "${input.background}".`);
  }
  if (!isValidHex(input.foreground)) {
    errors.push(`Invalid foreground hex color: "${input.foreground}".`);
  }
  if (!isValidHex(input.accent)) {
    errors.push(`Invalid accent hex color: "${input.accent}".`);
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      ratios: {
        foregroundOnBackground: 0,
        accentOnBackground: 0,
      },
    };
  }

  const foregroundOnBackground = computeContrastRatio(
    input.foreground,
    input.background
  );
  const accentOnBackground = computeContrastRatio(
    input.accent,
    input.background
  );

  if (foregroundOnBackground < WCAG_AA_TEXT_RATIO) {
    errors.push(
      `Foreground/background contrast (${foregroundOnBackground.toFixed(2)}:1) must be at least ${WCAG_AA_TEXT_RATIO}:1 (WCAG AA).`
    );
  }

  if (accentOnBackground < WCAG_AA_UI_RATIO) {
    errors.push(
      `Accent/background contrast (${accentOnBackground.toFixed(2)}:1) must be at least ${WCAG_AA_UI_RATIO}:1 (WCAG AA UI).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    ratios: {
      foregroundOnBackground,
      accentOnBackground,
    },
  };
}

/**
 * Maps theme tokens and an optional density mode to CSS custom properties.
 */
export function themeToCssVars(
  theme: ThemeTokens,
  density: DensityMode = "comfortable"
): Record<string, string> {
  const d = DENSITY_MODES[density];
  return {
    "--surface-bg": theme.background,
    "--surface-panel": theme.surface,
    "--surface-muted": theme.surfaceMuted,
    "--surface-border": theme.border,
    "--text-primary": theme.foreground,
    "--text-muted": theme.mutedForeground,
    "--verdigris": theme.accent,
    "--verdigris-foreground": theme.accentForeground,
    "--density-control-h": `${d.controlHeightPx}px`,
    "--density-px": d.paddingX,
    "--density-py": d.paddingY,
    "--density-gap": d.gap,
    "--density-font-size": d.fontSize,
    "--density-radius": d.radius,
  };
}
