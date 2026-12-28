export type SupportedLocale = "en" | "es" | "pt-BR" | "hi" | "id" | "ar" | "ur";

export type TextDirection = "ltr" | "rtl";

export interface LocaleMeta {
  code: SupportedLocale;
  label: string;
  dir: TextDirection;
}

export const SUPPORTED_LOCALES: readonly LocaleMeta[] = [
  { code: "en", label: "English", dir: "ltr" },
  { code: "es", label: "Español", dir: "ltr" },
  { code: "pt-BR", label: "Português (Brasil)", dir: "ltr" },
  { code: "hi", label: "हिन्दी", dir: "ltr" },
  { code: "id", label: "Bahasa Indonesia", dir: "ltr" },
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "ur", label: "اردو", dir: "rtl" },
] as const;

const RTL_LANGUAGE_CODES = new Set(["ar", "he", "ur", "fa"]);

const DEFAULT_LOCALE: SupportedLocale = "en";

function normalizeTag(locale: string): string {
  return locale.trim().replace(/_/g, "-").toLowerCase();
}

function getPrimarySubtag(locale: string): string {
  return normalizeTag(locale).split("-")[0] ?? "";
}

function matchSupportedLocale(candidate: string | null | undefined): SupportedLocale | null {
  if (typeof candidate !== "string") return null;
  const normalized = normalizeTag(candidate);
  if (!normalized) return null;

  // 1. Exact match (case-insensitive)
  for (const meta of SUPPORTED_LOCALES) {
    if (normalizeTag(meta.code) === normalized) {
      return meta.code;
    }
  }

  // 2. Primary subtag exact match (e.g. "es-MX" -> "es", "ar-EG" -> "ar")
  const primary = getPrimarySubtag(normalized);
  if (!primary) return null;

  for (const meta of SUPPORTED_LOCALES) {
    if (normalizeTag(meta.code) === primary) {
      return meta.code;
    }
  }

  // 3. Primary subtag prefix match (e.g. "pt" or "pt-PT" -> "pt-BR")
  for (const meta of SUPPORTED_LOCALES) {
    if (getPrimarySubtag(meta.code) === primary) {
      return meta.code;
    }
  }

  return null;
}

/**
 * Returns true if the locale uses a right-to-left writing system (ar, he, ur, fa).
 */
export function isRtlLocale(locale: string): boolean {
  return RTL_LANGUAGE_CODES.has(getPrimarySubtag(locale));
}

export interface DetectPreferredLocaleOptions {
  storedLocale?: string | null;
  browserLocales?: readonly string[] | null;
}

/**
 * Resolves the preferred supported locale without forcing any navigation or redirect.
 * Priority: explicit stored choice > exact/prefix browser match > "en".
 */
export function detectPreferredLocale({
  storedLocale,
  browserLocales,
}: DetectPreferredLocaleOptions = {}): SupportedLocale {
  const fromStorage = matchSupportedLocale(storedLocale);
  if (fromStorage) return fromStorage;

  if (Array.isArray(browserLocales)) {
    for (const browserLocale of browserLocales) {
      const matched = matchSupportedLocale(browserLocale);
      if (matched) return matched;
    }
  }

  return DEFAULT_LOCALE;
}

/**
 * Formats a number according to the given locale using Intl.NumberFormat.
 */
export function formatNumber(value: number, locale: string = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(locale).format(value);
}

const RELATIVE_TIME_UNITS: ReadonlyArray<{
  unit: Intl.RelativeTimeFormatUnit;
  maxAbsSeconds: number;
  divisor: number;
}> = [
  { unit: "second", maxAbsSeconds: 60, divisor: 1 },
  { unit: "minute", maxAbsSeconds: 3600, divisor: 60 },
  { unit: "hour", maxAbsSeconds: 86400, divisor: 3600 },
  { unit: "day", maxAbsSeconds: 2592000, divisor: 86400 },
  { unit: "month", maxAbsSeconds: 31536000, divisor: 2592000 },
  { unit: "year", maxAbsSeconds: Number.POSITIVE_INFINITY, divisor: 31536000 },
];

/**
 * Formats a relative time offset in seconds (negative = past, positive = future)
 * using Intl.RelativeTimeFormat.
 */
export function formatRelativeTime(deltaSeconds: number, locale: string = DEFAULT_LOCALE): string {
  const absSeconds = Math.abs(deltaSeconds);
  const entry =
    RELATIVE_TIME_UNITS.find((item) => absSeconds < item.maxAbsSeconds) ??
    RELATIVE_TIME_UNITS[RELATIVE_TIME_UNITS.length - 1];
  const value = Math.round(deltaSeconds / entry.divisor);
  const normalizedValue = Object.is(value, -0) ? 0 : value;
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    normalizedValue,
    entry.unit,
  );
}

export const MESSAGES = {
  en: {
    editor: "Editor",
    templates: "Templates",
    gallery: "Gallery",
    exportPng: "Export PNG",
    saveCdn: "Save to CDN",
    loreMode: "Lore Mode",
    agentMcp: "Agent / MCP",
    freeNoWatermark: "Free · No watermark",
  },
  es: {
    editor: "Editor",
    templates: "Plantillas",
    gallery: "Galería",
    exportPng: "Exportar PNG",
    saveCdn: "Guardar en CDN",
    loreMode: "Modo Lore",
    agentMcp: "Agente / MCP",
    freeNoWatermark: "Gratis · Sin marca de agua",
  },
  ar: {
    editor: "المحرر",
    templates: "القوالب",
    gallery: "المعرض",
    exportPng: "تصدير PNG",
    saveCdn: "حفظ في CDN",
    loreMode: "وضع القصة",
    agentMcp: "الوكيل / MCP",
    freeNoWatermark: "مجاني · بدون علامة مائية",
  },
} as const;

export type MessageKey = keyof typeof MESSAGES.en;

/**
 * Looks up a localized UI string, falling back cleanly to English and then the key itself.
 */
export function t(key: MessageKey | (string & {}), locale: string = DEFAULT_LOCALE): string {
  const matched = matchSupportedLocale(locale) ?? DEFAULT_LOCALE;
  const localizedDict = (MESSAGES as Record<string, Record<string, string>>)[matched];
  if (localizedDict && Object.prototype.hasOwnProperty.call(localizedDict, key)) {
    return localizedDict[key];
  }
  const englishDict = MESSAGES.en as Record<string, string>;
  if (Object.prototype.hasOwnProperty.call(englishDict, key)) {
    return englishDict[key];
  }
  return key;
}
