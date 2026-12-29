/**
 * Edge-safe SEO, Structured Data, Sitemap, hreflang, Topic Hub & Quality-Gate engine.
 *
 * Covers:
 * - PRJ-5144: Unique template landing page SEO generator over all 58 templates
 * - PRJ-5145: Meme SSR meta, canonical, and noindex evaluation rules
 * - PRJ-5146: XML sitemap, image sitemap, locale sitemap, sitemap index & robots.txt
 * - PRJ-5147: JSON-LD builders (ImageObject, FAQPage, HowTo, BreadcrumbList, WebSite SearchAction)
 * - PRJ-5148: Complete OpenGraph & Twitter Card meta builder
 * - PRJ-5149: Category & topic hub SEO generators
 * - PRJ-5150: Internal linking graph, breadcrumbs & related template scoring
 * - PRJ-5151: Safe HTML/JSON-LD/XML serialization (reuses escapeHtmlText & escapeXml)
 * - PRJ-5152: URL canonical, trailing-slash, protocol & query-param normalizer
 * - PRJ-5153: Programmatic SEO quality-threshold gate preventing thin AI pages
 * - PRJ-5154: Multi-sitemap bundle orchestration for meme.humza.website
 * - PRJ-5155: hreflang + x-default alternate tag builder
 *
 * Edge-safe: zero Node-only dependencies.
 */

import { escapeXml } from "./media-perf";
import type { Template } from "./schemas";
import { ALL_TEMPLATES } from "./templates";
import { escapeHtmlText } from "./text-security";

// ---------------------------------------------------------------------------
// Constants & Shared Types
// ---------------------------------------------------------------------------

export const DEFAULT_SEO_ORIGIN = "https://meme.humza.website";
export const DEFAULT_SITE_NAME = "meme.humza.website";
export const DEFAULT_SEO_LOCALE = "en" as const;

export const SEO_SUPPORTED_LOCALES = [
  "en",
  "es",
  "pt-BR",
  "hi",
  "id",
  "ar",
  "ur",
] as const;

export type SeoLocale = (typeof SEO_SUPPORTED_LOCALES)[number];

export type RobotsDirective =
  | "index, follow"
  | "noindex, follow"
  | "noindex, nofollow";

export type SitemapChangeFreq =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

export const DEFAULT_TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "twclid",
  "ttclid",
  "yclid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "ref_url",
  "si",
  "spm",
]);

export interface SeoBaseOptions {
  origin?: string;
  siteName?: string;
  defaultLocale?: SeoLocale;
  locales?: readonly SeoLocale[];
  prefixDefaultLocale?: boolean;
  twitterSite?: string;
  licenseUrl?: string;
  lastModified?: string;
}

export interface MetaTagDescriptor {
  name?: string;
  property?: string;
  content: string;
}

export interface BreadcrumbItem {
  name: string;
  path: string;
  url: string;
  position: number;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface HowToStep {
  name: string;
  text: string;
  url?: string;
  image?: string;
}

export interface HowToInput {
  name: string;
  description: string;
  totalTime?: string;
  estimatedCost?: { currency: string; value: string };
  steps: readonly HowToStep[];
}

export interface HreflangAlternate {
  hreflang: string;
  href: string;
}

export interface OpenGraphInput {
  type?: "website" | "article" | "image";
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl?: string;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageType?: string;
  siteName?: string;
  locale?: string;
  alternateLocales?: readonly string[];
  twitterCard?: "summary" | "summary_large_image";
  twitterSite?: string;
  twitterCreator?: string;
}

export interface SocialMetaBundle {
  tags: MetaTagDescriptor[];
  html: string;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncateAtWord(text: string, maxLength: number): string {
  const cleaned = collapseWhitespace(text);
  if (cleaned.length <= maxLength) return cleaned;
  const slice = cleaned.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLength * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;.\-–—\s]+$/, "")}…`;
}

function toOgLocale(bcp47: string): string {
  const parts = bcp47.trim().replace(/_/g, "-").split("-");
  const lang = (parts[0] ?? "en").toLowerCase();
  const regionMap: Record<string, string> = {
    en: "US",
    es: "ES",
    hi: "IN",
    id: "ID",
    ar: "AR",
    ur: "PK",
  };
  const region = parts[1] ? parts[1].toUpperCase() : (regionMap[lang] ?? "US");
  return `${lang}_${region}`;
}

function computeAspectRatioLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return "1:1";
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(Math.round(width), Math.round(height));
  return `${Math.round(width) / divisor}:${Math.round(height) / divisor}`;
}

function slugifySegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function humanizeSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function resolveOrigin(origin?: string): string {
  const raw = (origin ?? DEFAULT_SEO_ORIGIN).trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsafe origin protocol "${parsed.protocol}": only http/https allowed.`);
  }
  return `${parsed.protocol}//${parsed.host}`.toLowerCase();
}

function resolveAbsoluteUrl(pathOrUrl: string, origin: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${origin}${normalizedPath}`;
}

function formatIsoDate(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString();
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || DEFAULT_TRACKING_PARAMS.has(lower);
}

// ---------------------------------------------------------------------------
// 1. URL Canonical / Trailing-Slash / Param Normalizer (PRJ-5152)
// ---------------------------------------------------------------------------

export interface NormalizeCanonicalUrlOptions {
  /** Force https: scheme (default true). */
  forceHttps?: boolean;
  /** Trailing slash policy (default "never", root "/" always preserved). */
  trailingSlash?: "never" | "always";
  /** Explicit allowlist of query parameter keys to keep (case-insensitive). */
  allowedParams?: readonly string[];
  /** Additional query parameter keys to strip (case-insensitive). */
  stripParams?: readonly string[];
  /** Strip all query parameters regardless of allowlist (default false). */
  stripAllParams?: boolean;
  /** Lowercase the pathname (default false to preserve case-sensitive IDs). */
  lowercasePath?: boolean;
}

/**
 * Normalizes a URL into a deterministic canonical form:
 * - validates http/https scheme
 * - lowercases host & strips default ports (:80, :443)
 * - upgrades http -> https by default
 * - collapses duplicate slashes and applies trailing-slash policy
 * - strips hash fragment
 * - removes tracking/noise params (utm_*, fbclid, gclid, ref, etc.)
 * - sorts remaining query params alphabetically
 */
export function normalizeCanonicalUrl(
  rawUrl: string,
  options: NormalizeCanonicalUrlOptions = {},
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL for canonical normalization: "${rawUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}": only http: and https: are allowed.`,
    );
  }

  const forceHttps = options.forceHttps ?? true;
  if (forceHttps && parsed.protocol === "http:") {
    parsed.protocol = "https:";
  }

  parsed.hostname = parsed.hostname.toLowerCase();
  if (
    (parsed.protocol === "https:" && parsed.port === "443") ||
    (parsed.protocol === "http:" && parsed.port === "80")
  ) {
    parsed.port = "";
  }

  let pathname = parsed.pathname.replace(/\/{2,}/g, "/");
  if (!pathname.startsWith("/")) {
    pathname = `/${pathname}`;
  }
  if (options.lowercasePath) {
    pathname = pathname.toLowerCase();
  }

  const trailingSlash = options.trailingSlash ?? "never";
  if (pathname !== "/") {
    if (trailingSlash === "never") {
      pathname = pathname.replace(/\/+$/, "") || "/";
    } else if (!pathname.endsWith("/")) {
      pathname = `${pathname}/`;
    }
  }
  parsed.pathname = pathname;
  parsed.hash = "";

  if (options.stripAllParams) {
    parsed.search = "";
  } else {
    const allowedSet = options.allowedParams
      ? new Set(options.allowedParams.map((k) => k.toLowerCase()))
      : null;
    const extraStripSet = options.stripParams
      ? new Set(options.stripParams.map((k) => k.toLowerCase()))
      : null;

    const keptEntries: Array<[string, string]> = [];
    for (const [key, value] of parsed.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (isTrackingParam(lowerKey)) continue;
      if (extraStripSet?.has(lowerKey)) continue;
      if (allowedSet && !allowedSet.has(lowerKey)) continue;
      if (value === "" && !allowedSet?.has(lowerKey)) continue;
      keptEntries.push([key, value]);
    }

    keptEntries.sort((a, b) => {
      if (a[0] !== b[0]) return a[0].localeCompare(b[0]);
      return a[1].localeCompare(b[1]);
    });

    const nextSearch = new URLSearchParams();
    for (const [key, value] of keptEntries) {
      nextSearch.append(key, value);
    }
    const qs = nextSearch.toString();
    parsed.search = qs ? `?${qs}` : "";
  }

  return parsed.toString();
}

/**
 * Checks whether a raw request URL normalizes cleanly to the target canonical URL.
 */
export function isCanonicalMatch(
  rawUrl: string,
  canonicalUrl: string,
  options: NormalizeCanonicalUrlOptions = {},
): boolean {
  try {
    return (
      normalizeCanonicalUrl(rawUrl, options) ===
      normalizeCanonicalUrl(canonicalUrl, options)
    );
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 2. OpenGraph & Twitter Card Builder (PRJ-5148)
// ---------------------------------------------------------------------------

/**
 * Escapes and renders `<meta>` tag descriptors into HTML markup.
 */
export function renderMetaTagsHtml(tags: readonly MetaTagDescriptor[]): string {
  return tags
    .map((tag) => {
      const content = escapeHtmlText(tag.content);
      if (tag.property) {
        return `<meta property="${escapeHtmlText(tag.property)}" content="${content}" />`;
      }
      if (tag.name) {
        return `<meta name="${escapeHtmlText(tag.name)}" content="${content}" />`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Builds complete OpenGraph and Twitter Card meta descriptors plus escaped HTML.
 */
export function buildOpenGraphAndTwitterTags(input: OpenGraphInput): SocialMetaBundle {
  const title = truncateAtWord(input.title, 95);
  const description = truncateAtWord(input.description, 200);
  const canonicalUrl = normalizeCanonicalUrl(input.canonicalUrl);
  const siteName = collapseWhitespace(input.siteName ?? DEFAULT_SITE_NAME);
  const ogType = input.type ?? "website";
  const ogLocale = toOgLocale(input.locale ?? DEFAULT_SEO_LOCALE);
  const imageUrl = input.imageUrl
    ? normalizeCanonicalUrl(input.imageUrl, { stripAllParams: false })
    : undefined;
  const imageAlt = input.imageAlt ? truncateAtWord(input.imageAlt, 200) : title;
  const twitterCard = input.twitterCard ?? (imageUrl ? "summary_large_image" : "summary");

  const tags: MetaTagDescriptor[] = [
    { property: "og:type", content: ogType },
    { property: "og:site_name", content: siteName },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonicalUrl },
    { property: "og:locale", content: ogLocale },
  ];

  if (input.alternateLocales) {
    const seen = new Set<string>([ogLocale]);
    for (const loc of input.alternateLocales) {
      const ogAlt = toOgLocale(loc);
      if (seen.has(ogAlt)) continue;
      seen.add(ogAlt);
      tags.push({ property: "og:locale:alternate", content: ogAlt });
    }
  }

  if (imageUrl) {
    tags.push({ property: "og:image", content: imageUrl });
    if (imageUrl.startsWith("https://")) {
      tags.push({ property: "og:image:secure_url", content: imageUrl });
    }
    tags.push({ property: "og:image:alt", content: imageAlt });
    if (input.imageType) {
      tags.push({ property: "og:image:type", content: input.imageType });
    }
    if (input.imageWidth && input.imageWidth > 0) {
      tags.push({
        property: "og:image:width",
        content: String(Math.round(input.imageWidth)),
      });
    }
    if (input.imageHeight && input.imageHeight > 0) {
      tags.push({
        property: "og:image:height",
        content: String(Math.round(input.imageHeight)),
      });
    }
  }

  tags.push(
    { name: "twitter:card", content: twitterCard },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
  );

  if (imageUrl) {
    tags.push(
      { name: "twitter:image", content: imageUrl },
      { name: "twitter:image:alt", content: imageAlt },
    );
  }
  if (input.twitterSite) {
    tags.push({ name: "twitter:site", content: collapseWhitespace(input.twitterSite) });
  }
  if (input.twitterCreator) {
    tags.push({ name: "twitter:creator", content: collapseWhitespace(input.twitterCreator) });
  }

  return {
    tags,
    html: renderMetaTagsHtml(tags),
  };
}

// ---------------------------------------------------------------------------
// 3. hreflang + x-default Tag Builder (PRJ-5155)
// ---------------------------------------------------------------------------

export interface HreflangOptions {
  /** Base site origin (default https://meme.humza.website). */
  origin?: string;
  /** Locale-neutral pathname, e.g. "/templates/classic-macro". */
  path: string;
  /** Supported locales to emit (default SEO_SUPPORTED_LOCALES). */
  locales?: readonly SeoLocale[];
  /** Default locale used for unprefixed URLs and x-default (default "en"). */
  defaultLocale?: SeoLocale;
  /** Whether to prefix the default locale path with /en (default false). */
  prefixDefaultLocale?: boolean;
}

function buildLocalizedPath(
  basePath: string,
  locale: SeoLocale,
  defaultLocale: SeoLocale,
  prefixDefaultLocale: boolean,
): string {
  const clean = basePath.startsWith("/") ? basePath : `/${basePath}`;
  const trimmed = clean === "/" ? "/" : clean.replace(/\/+$/, "");
  if (locale === defaultLocale && !prefixDefaultLocale) {
    return trimmed;
  }
  const localeSegment = locale.toLowerCase();
  return trimmed === "/" ? `/${localeSegment}` : `/${localeSegment}${trimmed}`;
}

/**
 * Generates `hreflang` alternates for all supported locales plus `x-default`.
 */
export function buildHreflangAlternates(options: HreflangOptions): HreflangAlternate[] {
  const origin = resolveOrigin(options.origin);
  const locales = options.locales ?? SEO_SUPPORTED_LOCALES;
  const defaultLocale = options.defaultLocale ?? DEFAULT_SEO_LOCALE;
  const prefixDefaultLocale = options.prefixDefaultLocale ?? false;

  const seen = new Set<string>();
  const alternates: HreflangAlternate[] = [];

  for (const locale of locales) {
    const key = locale.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const localizedPath = buildLocalizedPath(
      options.path,
      locale,
      defaultLocale,
      prefixDefaultLocale,
    );
    alternates.push({
      hreflang: locale,
      href: normalizeCanonicalUrl(`${origin}${localizedPath}`),
    });
  }

  const defaultPath = buildLocalizedPath(
    options.path,
    defaultLocale,
    defaultLocale,
    prefixDefaultLocale,
  );
  alternates.push({
    hreflang: "x-default",
    href: normalizeCanonicalUrl(`${origin}${defaultPath}`),
  });

  return alternates;
}

/**
 * Renders `<link rel="alternate" hreflang="..." href="..." />` tags safely escaped.
 */
export function renderHreflangLinksHtml(
  alternates: readonly HreflangAlternate[],
): string {
  return alternates
    .map(
      (alt) =>
        `<link rel="alternate" hreflang="${escapeHtmlText(alt.hreflang)}" href="${escapeHtmlText(alt.href)}" />`,
    )
    .join("\n");
}

// ---------------------------------------------------------------------------
// 4. JSON-LD Structured Data Builders (PRJ-5147)
// ---------------------------------------------------------------------------

export interface ImageObjectJsonLdInput {
  url: string;
  contentUrl?: string;
  name: string;
  description?: string;
  caption?: string;
  width?: number;
  height?: number;
  encodingFormat?: string;
  license?: string;
  creatorName?: string;
  datePublished?: string;
  representativeOfPage?: boolean;
}

export function buildImageObjectJsonLd(
  input: ImageObjectJsonLdInput,
): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "ImageObject",
    url: normalizeCanonicalUrl(input.url),
    contentUrl: normalizeCanonicalUrl(input.contentUrl ?? input.url),
    name: collapseWhitespace(input.name),
  };

  if (input.description) {
    obj.description = collapseWhitespace(input.description);
  }
  if (input.caption) {
    obj.caption = collapseWhitespace(input.caption);
  }
  if (input.width && input.width > 0) {
    obj.width = Math.round(input.width);
  }
  if (input.height && input.height > 0) {
    obj.height = Math.round(input.height);
  }
  if (input.encodingFormat) {
    obj.encodingFormat = input.encodingFormat;
  }
  if (input.license) {
    obj.license = input.license;
  }
  if (input.creatorName) {
    obj.creator = {
      "@type": "Organization",
      name: collapseWhitespace(input.creatorName),
    };
  }
  const isoDate = formatIsoDate(input.datePublished);
  if (isoDate) {
    obj.datePublished = isoDate;
  }
  if (input.representativeOfPage !== undefined) {
    obj.representativeOfPage = input.representativeOfPage;
  }

  return obj;
}

export function buildFaqPageJsonLd(
  faqs: readonly FaqEntry[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs
      .filter((item) => item.question.trim() && item.answer.trim())
      .map((item) => ({
        "@type": "Question",
        name: collapseWhitespace(item.question),
        acceptedAnswer: {
          "@type": "Answer",
          text: collapseWhitespace(item.answer),
        },
      })),
  };
}

export function buildHowToJsonLd(input: HowToInput): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: collapseWhitespace(input.name),
    description: collapseWhitespace(input.description),
    step: input.steps.map((step, index) => {
      const stepObj: Record<string, unknown> = {
        "@type": "HowToStep",
        position: index + 1,
        name: collapseWhitespace(step.name),
        text: collapseWhitespace(step.text),
      };
      if (step.url) {
        stepObj.url = normalizeCanonicalUrl(step.url);
      }
      if (step.image) {
        stepObj.image = normalizeCanonicalUrl(step.image);
      }
      return stepObj;
    }),
  };

  if (input.totalTime) {
    obj.totalTime = input.totalTime;
  }
  if (input.estimatedCost) {
    obj.estimatedCost = {
      "@type": "MonetaryAmount",
      currency: input.estimatedCost.currency,
      value: input.estimatedCost.value,
    };
  }

  return obj;
}

export function buildBreadcrumbListJsonLd(
  items: readonly BreadcrumbItem[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: collapseWhitespace(item.name),
      item: normalizeCanonicalUrl(item.url),
    })),
  };
}

export interface WebSiteSearchActionOptions {
  origin?: string;
  siteName?: string;
  description?: string;
  searchUrlTemplate?: string;
}

export function buildWebSiteSearchActionJsonLd(
  options: WebSiteSearchActionOptions = {},
): Record<string, unknown> {
  const origin = resolveOrigin(options.origin);
  const urlTemplate =
    options.searchUrlTemplate ?? `${origin}/templates?q={search_term_string}`;

  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: collapseWhitespace(options.siteName ?? DEFAULT_SITE_NAME),
    url: `${origin}/`,
    ...(options.description
      ? { description: collapseWhitespace(options.description) }
      : {}),
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/**
 * Safely serializes JSON-LD for inline `<script type="application/ld+json">` embedding.
 * Escapes `<`, `>`, `&`, U+2028, and U+2029 to prevent script breakout / XSS.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderJsonLdScriptTag(data: Record<string, unknown>): string {
  return `<script type="application/ld+json">${serializeJsonLd(data)}</script>`;
}

// ---------------------------------------------------------------------------
// 5. Category / Topic Metadata & Breadcrumbs (PRJ-5149, PRJ-5150)
// ---------------------------------------------------------------------------

export interface CategoryMeta {
  slug: string;
  title: string;
  shortLabel: string;
  description: string;
  intro: string;
}

export const CATEGORY_HUB_META: Readonly<Record<string, CategoryMeta>> = {
  classic: {
    slug: "classic",
    title: "Classic Meme Templates",
    shortLabel: "Classic",
    description:
      "Timeless top-bottom image macros, reaction frames, and versatile layouts built for fast captioning with zero watermarks.",
    intro:
      "Start with clean, original classic meme layouts inspired by internet staples — customize fonts, upload your own background, and export instantly in the browser.",
  },
  comparison: {
    slug: "comparison",
    title: "Comparison & Two-Panel Meme Templates",
    shortLabel: "Comparison",
    description:
      "Side-by-side and stacked contrast templates for hot takes, approval/rejection jokes, expectation vs. reality, and product comparisons.",
    intro:
      "Contrast two ideas clearly with balanced two-panel and split-frame meme templates engineered for crisp readability on feeds and mobile screens.",
  },
  choice: {
    slug: "choice",
    title: "Choice & Dilemma Meme Templates",
    shortLabel: "Choice",
    description:
      "Decision-overload formats, branching paths, and two-option dilemma layouts for relatable everyday trade-offs.",
    intro:
      "Turn impossible decisions into shareable visual punchlines using original choice and dilemma templates with pre-aligned text slots.",
  },
  escalation: {
    slug: "escalation",
    title: "Escalation & Multi-Panel Meme Templates",
    shortLabel: "Escalation",
    description:
      "Three-panel, four-panel, and tiered progression templates built to escalate jokes from simple takes to peak absurdity.",
    intro:
      "Build comedic pacing tier by tier with original escalation templates designed for stacked reading on Instagram, X, Reddit, and Discord.",
  },
  statement: {
    slug: "statement",
    title: "Statement & Headline Meme Templates",
    shortLabel: "Statement",
    description:
      "Bold editorial headlines, signboards, viral news cards, and YouTube thumbnail layouts optimized for high-contrast typography.",
    intro:
      "Deliver punchy announcements, hot takes, and viral-news graphics using bold statement templates ready for human editors and MCP agents.",
  },
} as const;

export function getCategoryMeta(category: string): CategoryMeta {
  const key = slugifySegment(category);
  const existing = CATEGORY_HUB_META[key];
  if (existing) return existing;
  const label = humanizeSlug(key || "general");
  return {
    slug: key || "general",
    title: `${label} Meme Templates`,
    shortLabel: label,
    description: `Browse original ${label.toLowerCase()} meme templates ready for free, watermark-free editing and instant export.`,
    intro: `Create ${label.toLowerCase()} memes in seconds using clean, original layouts with pre-aligned text layers.`,
  };
}

/**
 * Builds structured 1-indexed breadcrumb items with normalized absolute URLs.
 */
export function buildBreadcrumbs(
  items: readonly { name: string; path: string }[],
  origin?: string,
): BreadcrumbItem[] {
  const resolvedOrigin = resolveOrigin(origin);
  return items.map((item, idx) => ({
    name: collapseWhitespace(item.name),
    path: item.path.startsWith("/") ? item.path : `/${item.path}`,
    url: normalizeCanonicalUrl(resolveAbsoluteUrl(item.path, resolvedOrigin)),
    position: idx + 1,
  }));
}

// ---------------------------------------------------------------------------
// 6. Related Templates & Internal Link Graph (PRJ-5150)
// ---------------------------------------------------------------------------

/**
 * Returns deterministically scored related templates for internal linking.
 */
export function getRelatedTemplates(
  template: Template,
  allTemplates: readonly Template[] = ALL_TEMPLATES,
  limit = 6,
): Template[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const targetTags = new Set(template.tags.map((t) => t.toLowerCase()));
  const targetRatio = template.height > 0 ? template.width / template.height : 1;
  const targetLayers = template.defaultLayers.length;

  const scored: Array<{ tpl: Template; score: number }> = [];

  for (const candidate of allTemplates) {
    if (candidate.slug === template.slug || candidate.id === template.id) continue;

    let score = 0;
    if (candidate.category === template.category) score += 4;

    for (const tag of candidate.tags) {
      if (targetTags.has(tag.toLowerCase())) score += 2;
    }

    const candidateRatio =
      candidate.height > 0 ? candidate.width / candidate.height : 1;
    if (Math.abs(candidateRatio - targetRatio) < 0.08) score += 1;

    if (candidate.defaultLayers.length === targetLayers) score += 1;

    scored.push({ tpl: candidate, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.tpl.slug.localeCompare(b.tpl.slug);
  });

  return scored.slice(0, safeLimit).map((entry) => entry.tpl);
}

export interface InternalLinkGraph {
  nodeCount: number;
  edgeCount: number;
  outboundByUrl: Record<string, string[]>;
  inboundCountByUrl: Record<string, number>;
  orphanTemplateUrls: string[];
}

/**
 * Builds the site-wide internal link graph spanning Home -> Category Hubs -> Templates
 * and Template -> Related Templates, reporting any orphan template pages.
 */
export function buildInternalLinkGraph(
  templates: readonly Template[] = ALL_TEMPLATES,
  options: SeoBaseOptions = {},
): InternalLinkGraph {
  const origin = resolveOrigin(options.origin);
  const homeUrl = `${origin}/`;
  const templatesIndexUrl = `${origin}/templates`;
  const outboundByUrl: Record<string, string[]> = {};
  const inboundCountByUrl: Record<string, number> = {};

  const ensureNode = (url: string) => {
    if (!outboundByUrl[url]) outboundByUrl[url] = [];
    if (inboundCountByUrl[url] === undefined) inboundCountByUrl[url] = 0;
  };

  const addEdge = (from: string, to: string) => {
    if (from === to) return;
    ensureNode(from);
    ensureNode(to);
    if (!outboundByUrl[from].includes(to)) {
      outboundByUrl[from].push(to);
      inboundCountByUrl[to] += 1;
    }
  };

  ensureNode(homeUrl);
  ensureNode(templatesIndexUrl);
  addEdge(homeUrl, templatesIndexUrl);

  const categories = new Set(templates.map((t) => slugifySegment(t.category)));
  for (const cat of categories) {
    const hubUrl = `${origin}/templates/category/${cat}`;
    addEdge(homeUrl, hubUrl);
    addEdge(templatesIndexUrl, hubUrl);
    addEdge(hubUrl, templatesIndexUrl);
  }

  const templateUrls: string[] = [];
  for (const tpl of templates) {
    const tplUrl = `${origin}/templates/${tpl.slug}`;
    const hubUrl = `${origin}/templates/category/${slugifySegment(tpl.category)}`;
    templateUrls.push(tplUrl);
    ensureNode(tplUrl);
    addEdge(hubUrl, tplUrl);
    addEdge(tplUrl, hubUrl);
    addEdge(tplUrl, templatesIndexUrl);

    const related = getRelatedTemplates(tpl, templates, 4);
    for (const rel of related) {
      addEdge(tplUrl, `${origin}/templates/${rel.slug}`);
    }
  }

  const orphanTemplateUrls = templateUrls.filter(
    (url) => (inboundCountByUrl[url] ?? 0) === 0,
  );
  const edgeCount = Object.values(outboundByUrl).reduce(
    (sum, targets) => sum + targets.length,
    0,
  );

  return {
    nodeCount: Object.keys(outboundByUrl).length,
    edgeCount,
    outboundByUrl,
    inboundCountByUrl,
    orphanTemplateUrls,
  };
}

// ---------------------------------------------------------------------------
// 7. Template Landing Page SEO Generator (PRJ-5144)
// ---------------------------------------------------------------------------

export interface TemplateLandingSeo {
  templateId: string;
  slug: string;
  category: string;
  path: string;
  canonicalUrl: string;
  title: string;
  metaDescription: string;
  h1: string;
  intro: string;
  imageUrl: string;
  imageAlt: string;
  keywords: string[];
  robots: RobotsDirective;
  faqs: FaqEntry[];
  howTo: HowToInput;
  breadcrumbs: BreadcrumbItem[];
  relatedTemplateSlugs: string[];
  socialMeta: SocialMetaBundle;
  hreflang: HreflangAlternate[];
  jsonLd: {
    imageObject: Record<string, unknown>;
    faqPage: Record<string, unknown>;
    howTo: Record<string, unknown>;
    breadcrumbList: Record<string, unknown>;
  };
  headHtml: string;
}

/**
 * Generates unique, complete SEO metadata, structured data, FAQs, HowTo,
 * breadcrumbs, related links, hreflang, and escaped head HTML for a template page.
 */
export function buildTemplateLandingSeo(
  template: Template,
  options: SeoBaseOptions & { allTemplates?: readonly Template[] } = {},
): TemplateLandingSeo {
  const origin = resolveOrigin(options.origin);
  const siteName = options.siteName ?? DEFAULT_SITE_NAME;
  const categoryMeta = getCategoryMeta(template.category);
  const path = `/templates/${template.slug}`;
  const canonicalUrl = normalizeCanonicalUrl(`${origin}${path}`);
  const imageUrl = normalizeCanonicalUrl(`${origin}/cdn/templates/${template.slug}.png`);
  const ratio = computeAspectRatioLabel(template.width, template.height);
  const layerCount = template.defaultLayers.length;
  const layerLabel = layerCount === 1 ? "1 text slot" : `${layerCount} text slots`;
  const cleanName = collapseWhitespace(template.name);
  const cleanDesc = collapseWhitespace(template.description);
  const licenseLabel = template.license === "original" ? "original artwork" : `${template.license} licensed`;

  // Unique title per template, preserving the distinct template name
  const title = `${cleanName} Meme Generator | ${siteName}`;
  const metaDescription = truncateAtWord(
    `Create a ${cleanName} meme (${template.width}×${template.height}, ${ratio}) online. ${cleanDesc} Free, watermark-free export with ${layerLabel}.`,
    165,
  );
  const h1 = `${cleanName} Meme Template`;
  const intro = `${cleanDesc} Sized at ${template.width}×${template.height} (${ratio}) with ${layerLabel} in the ${categoryMeta.shortLabel.toLowerCase()} collection — edit in your browser and export watermark-free.`;
  const imageAlt = `${cleanName} blank ${categoryMeta.shortLabel.toLowerCase()} meme template (${template.width}×${template.height}, ${ratio})`;

  const keywords = Array.from(
    new Set([
      `${cleanName.toLowerCase()} meme`,
      `${cleanName.toLowerCase()} template`,
      `${categoryMeta.shortLabel.toLowerCase()} meme generator`,
      ...template.tags.map((t) => t.toLowerCase()),
      "free meme maker",
      "no watermark meme generator",
    ]),
  );

  const breadcrumbs = buildBreadcrumbs(
    [
      { name: "Home", path: "/" },
      { name: "Templates", path: "/templates" },
      { name: categoryMeta.shortLabel, path: `/templates/category/${categoryMeta.slug}` },
      { name: cleanName, path },
    ],
    origin,
  );

  const faqs: FaqEntry[] = [
    {
      question: `How do I make a ${cleanName} meme online?`,
      answer: `Open the ${cleanName} template on ${siteName}, customize its ${layerLabel}, optionally upload a background image, and export a clean PNG, JPEG, or WebP file directly from your browser with no signup.`,
    },
    {
      question: `What dimensions is the ${cleanName} meme template?`,
      answer: `The ${cleanName} canvas is ${template.width}×${template.height} pixels (${ratio} aspect ratio), ready for social feeds and high-DPI sharing.`,
    },
    {
      question: `Is the ${cleanName} template free and watermark-free?`,
      answer: `Yes. ${cleanName} is ${licenseLabel} provided for free browser-based editing with zero watermarks and no account required.`,
    },
    {
      question: `Can AI agents generate ${cleanName} memes via MCP?`,
      answer: `Yes. Agents can pass templateId "${template.slug}" to the create_meme MCP tool at ${origin}/api/v1/mcp with ${layerLabel} matching the template schema.`,
    },
  ];

  const howTo: HowToInput = {
    name: `How to create a ${cleanName} meme`,
    description: `Step-by-step guide to editing and exporting the ${cleanName} (${template.width}×${template.height}) template watermark-free.`,
    totalTime: "PT1M",
    estimatedCost: { currency: "USD", value: "0" },
    steps: [
      {
        name: `Open ${cleanName}`,
        text: `Launch the ${cleanName} template inside the editor (${layerLabel}, ${ratio} canvas).`,
        url: canonicalUrl,
        image: imageUrl,
      },
      {
        name: "Customize text layers",
        text: `Replace the default placeholders across the ${layerLabel}, adjusting font, color, or outline for readability.`,
      },
      {
        name: "Optional: add a background image",
        text: "Keep the built-in original artwork or upload your own local image directly in the browser.",
      },
      {
        name: "Export watermark-free",
        text: `Download your ${template.width}×${template.height} meme as PNG, JPEG, or WebP with zero watermarks.`,
      },
    ],
  };

  const related = getRelatedTemplates(
    template,
    options.allTemplates ?? ALL_TEMPLATES,
    6,
  );

  const locales = options.locales ?? SEO_SUPPORTED_LOCALES;
  const defaultLocale = options.defaultLocale ?? DEFAULT_SEO_LOCALE;
  const hreflang = buildHreflangAlternates({
    origin,
    path,
    locales,
    defaultLocale,
    prefixDefaultLocale: options.prefixDefaultLocale,
  });

  const socialMeta = buildOpenGraphAndTwitterTags({
    type: "website",
    title,
    description: metaDescription,
    canonicalUrl,
    imageUrl,
    imageAlt,
    imageWidth: template.width,
    imageHeight: template.height,
    imageType: "image/png",
    siteName,
    locale: defaultLocale,
    alternateLocales: locales.filter((l) => l !== defaultLocale),
    twitterCard: "summary_large_image",
    twitterSite: options.twitterSite,
  });

  const imageObject = buildImageObjectJsonLd({
    url: canonicalUrl,
    contentUrl: imageUrl,
    name: h1,
    description: cleanDesc,
    caption: imageAlt,
    width: template.width,
    height: template.height,
    encodingFormat: "image/png",
    license: options.licenseUrl ?? `${origin}/legal/licenses`,
    creatorName: siteName,
    representativeOfPage: true,
  });
  const faqPage = buildFaqPageJsonLd(faqs);
  const howToJsonLd = buildHowToJsonLd(howTo);
  const breadcrumbList = buildBreadcrumbListJsonLd(breadcrumbs);

  const robots: RobotsDirective = "index, follow";
  const headHtml = [
    `<title>${escapeHtmlText(title)}</title>`,
    `<meta name="description" content="${escapeHtmlText(metaDescription)}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${escapeHtmlText(canonicalUrl)}" />`,
    renderHreflangLinksHtml(hreflang),
    socialMeta.html,
    renderJsonLdScriptTag(imageObject),
    renderJsonLdScriptTag(faqPage),
    renderJsonLdScriptTag(howToJsonLd),
    renderJsonLdScriptTag(breadcrumbList),
  ].join("\n");

  return {
    templateId: template.id,
    slug: template.slug,
    category: template.category,
    path,
    canonicalUrl,
    title,
    metaDescription,
    h1,
    intro,
    imageUrl,
    imageAlt,
    keywords,
    robots,
    faqs,
    howTo,
    breadcrumbs,
    relatedTemplateSlugs: related.map((t) => t.slug),
    socialMeta,
    hreflang,
    jsonLd: {
      imageObject,
      faqPage,
      howTo: howToJsonLd,
      breadcrumbList,
    },
    headHtml,
  };
}

/**
 * Generates landing-page SEO bundles for all templates (defaults to all 58 in `ALL_TEMPLATES`).
 */
export function buildAllTemplateLandingSeo(
  templates: readonly Template[] = ALL_TEMPLATES,
  options: SeoBaseOptions = {},
): TemplateLandingSeo[] {
  return templates.map((template) =>
    buildTemplateLandingSeo(template, { ...options, allTemplates: templates }),
  );
}

// ---------------------------------------------------------------------------
// 8. Meme SSR Meta / Canonical / Noindex Rules (PRJ-5145)
// ---------------------------------------------------------------------------

export type MemeModerationState =
  | "approved"
  | "pending"
  | "flagged"
  | "removed"
  | "private";

export interface MemePageSeoInput {
  slug: string;
  title?: string;
  caption?: string;
  altText?: string;
  templateSlug?: string;
  templateName?: string;
  width?: number;
  height?: number;
  imageUrl?: string;
  createdAt?: string;
  creatorName?: string;
  moderationState?: MemeModerationState;
  isPublic?: boolean;
  isUnlisted?: boolean;
  isEmbed?: boolean;
  isEphemeral?: boolean;
  /** If this meme is a duplicate or alias, point canonical to the primary slug. */
  canonicalSlug?: string;
  /** Enforce minimum caption/alt-text length before indexing (default true). */
  requireQualityForIndex?: boolean;
}

export interface MemePageSeo {
  slug: string;
  canonicalUrl: string;
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  robots: RobotsDirective;
  indexable: boolean;
  noindexReasons: string[];
  breadcrumbs: BreadcrumbItem[];
  socialMeta: SocialMetaBundle;
  jsonLd: {
    imageObject: Record<string, unknown>;
    breadcrumbList: Record<string, unknown>;
  };
  headHtml: string;
}

/**
 * Evaluates canonical, robots/noindex rules, OG/Twitter tags, and JSON-LD for
 * server-rendered `/m/:slug` meme pages.
 */
export function buildMemePageSeo(
  meme: MemePageSeoInput,
  options: SeoBaseOptions = {},
): MemePageSeo {
  const origin = resolveOrigin(options.origin);
  const siteName = options.siteName ?? DEFAULT_SITE_NAME;
  const safeSlug = encodeURIComponent(meme.slug.trim());
  const targetSlug = meme.canonicalSlug?.trim()
    ? encodeURIComponent(meme.canonicalSlug.trim())
    : safeSlug;
  const canonicalUrl = normalizeCanonicalUrl(`${origin}/m/${targetSlug}`);
  const imageUrl = meme.imageUrl
    ? normalizeCanonicalUrl(meme.imageUrl)
    : normalizeCanonicalUrl(`${origin}/cdn/memes/${safeSlug}.png`);

  const moderationState = meme.moderationState ?? "approved";
  const isPublic = meme.isPublic ?? true;
  const requireQuality = meme.requireQualityForIndex ?? true;

  const noindexReasons: string[] = [];
  let hardNofollow = false;

  if (moderationState === "removed") {
    noindexReasons.push("removed_by_moderation");
    hardNofollow = true;
  } else if (moderationState === "flagged") {
    noindexReasons.push("flagged_by_moderation");
    hardNofollow = true;
  } else if (moderationState === "private" || !isPublic) {
    noindexReasons.push("private_meme");
    hardNofollow = true;
  } else if (moderationState === "pending") {
    noindexReasons.push("pending_moderation");
  }

  if (meme.isUnlisted) {
    noindexReasons.push("unlisted_meme");
    hardNofollow = true;
  }
  if (meme.isEmbed) {
    noindexReasons.push("embed_view");
  }
  if (meme.isEphemeral) {
    noindexReasons.push("ephemeral_meme");
  }
  if (meme.canonicalSlug && meme.canonicalSlug.trim() !== meme.slug.trim()) {
    noindexReasons.push("duplicate_canonical_override");
  }

  const cleanCaption = collapseWhitespace(meme.caption ?? "");
  const cleanAlt = collapseWhitespace(meme.altText ?? "");
  const descriptiveLength = Math.max(cleanCaption.length, cleanAlt.length);
  if (requireQuality && descriptiveLength < 12) {
    noindexReasons.push("thin_metadata");
  }

  const indexable = noindexReasons.length === 0;
  const robots: RobotsDirective = indexable
    ? "index, follow"
    : hardNofollow
      ? "noindex, nofollow"
      : "noindex, follow";

  const rawTitle =
    meme.title && collapseWhitespace(meme.title)
      ? collapseWhitespace(meme.title)
      : meme.templateName
        ? `${collapseWhitespace(meme.templateName)} Meme (${meme.slug})`
        : `Meme ${meme.slug}`;
  const title = truncateAtWord(`${rawTitle} — ${siteName}`, 95);
  const description = truncateAtWord(
    cleanCaption ||
      cleanAlt ||
      `Remix this meme in seconds on ${siteName} — zero login, zero watermark, MCP parity for agents.`,
    165,
  );
  const imageAlt = truncateAtWord(cleanAlt || cleanCaption || rawTitle, 200);

  const breadcrumbs = buildBreadcrumbs(
    [
      { name: "Home", path: "/" },
      ...(meme.templateSlug && meme.templateName
        ? [
            { name: "Templates", path: "/templates" },
            {
              name: meme.templateName,
              path: `/templates/${meme.templateSlug}`,
            },
          ]
        : [{ name: "Memes", path: "/gallery" }]),
      { name: rawTitle, path: `/m/${safeSlug}` },
    ],
    origin,
  );

  const socialMeta = buildOpenGraphAndTwitterTags({
    type: "article",
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    imageWidth: meme.width ?? 1080,
    imageHeight: meme.height ?? 1080,
    imageType: "image/png",
    siteName,
    locale: options.defaultLocale ?? DEFAULT_SEO_LOCALE,
    twitterCard: "summary_large_image",
    twitterSite: options.twitterSite,
  });

  const imageObject = buildImageObjectJsonLd({
    url: canonicalUrl,
    contentUrl: imageUrl,
    name: rawTitle,
    description,
    caption: imageAlt,
    width: meme.width ?? 1080,
    height: meme.height ?? 1080,
    encodingFormat: "image/png",
    creatorName: meme.creatorName ?? siteName,
    datePublished: meme.createdAt,
    representativeOfPage: true,
  });
  const breadcrumbList = buildBreadcrumbListJsonLd(breadcrumbs);

  const headHtml = [
    `<title>${escapeHtmlText(title)}</title>`,
    `<meta name="description" content="${escapeHtmlText(description)}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${escapeHtmlText(canonicalUrl)}" />`,
    socialMeta.html,
    renderJsonLdScriptTag(imageObject),
    renderJsonLdScriptTag(breadcrumbList),
  ].join("\n");

  return {
    slug: meme.slug,
    canonicalUrl,
    title,
    description,
    imageUrl,
    imageAlt,
    robots,
    indexable,
    noindexReasons,
    breadcrumbs,
    socialMeta,
    jsonLd: {
      imageObject,
      breadcrumbList,
    },
    headHtml,
  };
}

// ---------------------------------------------------------------------------
// 9. Programmatic SEO Quality-Threshold Gate (PRJ-5153)
// ---------------------------------------------------------------------------

export interface ProgrammaticPageCandidate {
  path: string;
  title: string;
  description: string;
  wordCount: number;
  /** Estimated ratio of unique copy vs boilerplate (0..1). */
  uniqueContentRatio: number;
  templateCount?: number;
  isAiGenerated?: boolean;
  hasStructuredData?: boolean;
  hasUniqueH1?: boolean;
  faqCount?: number;
  duplicateOfPath?: string;
}

export interface SeoQualityThresholds {
  minWordCount: number;
  minUniqueContentRatio: number;
  minTitleLength: number;
  maxTitleLength: number;
  minDescriptionLength: number;
  maxDescriptionLength: number;
  minTemplatesForHub: number;
  aiMinWordCount: number;
  aiMinUniqueContentRatio: number;
}

export const DEFAULT_SEO_QUALITY_THRESHOLDS: Readonly<SeoQualityThresholds> = {
  minWordCount: 150,
  minUniqueContentRatio: 0.6,
  minTitleLength: 20,
  maxTitleLength: 70,
  minDescriptionLength: 70,
  maxDescriptionLength: 165,
  minTemplatesForHub: 2,
  aiMinWordCount: 250,
  aiMinUniqueContentRatio: 0.75,
};

export interface SeoQualityGateResult {
  indexable: boolean;
  includeInSitemap: boolean;
  robots: "index, follow" | "noindex, follow";
  score: number;
  reasons: string[];
}

/**
 * Gates programmatic / AI-assisted landing pages to prevent thin, duplicate,
 * or low-value pages from entering search indexes or sitemaps.
 */
export function evaluateProgrammaticSeoQuality(
  candidate: ProgrammaticPageCandidate,
  thresholds: Partial<SeoQualityThresholds> = {},
): SeoQualityGateResult {
  const t: SeoQualityThresholds = {
    ...DEFAULT_SEO_QUALITY_THRESHOLDS,
    ...thresholds,
  };

  const reasons: string[] = [];
  const titleLen = collapseWhitespace(candidate.title).length;
  const descLen = collapseWhitespace(candidate.description).length;
  const minWords = candidate.isAiGenerated ? t.aiMinWordCount : t.minWordCount;
  const minUniqueRatio = candidate.isAiGenerated
    ? t.aiMinUniqueContentRatio
    : t.minUniqueContentRatio;

  if (candidate.duplicateOfPath && candidate.duplicateOfPath !== candidate.path) {
    reasons.push(`duplicate_of:${candidate.duplicateOfPath}`);
  }
  if (candidate.wordCount < minWords) {
    reasons.push(
      candidate.isAiGenerated
        ? `thin_ai_content:${candidate.wordCount}<${minWords}`
        : `thin_content:${candidate.wordCount}<${minWords}`,
    );
  }
  if (
    !Number.isFinite(candidate.uniqueContentRatio) ||
    candidate.uniqueContentRatio < minUniqueRatio
  ) {
    reasons.push(
      candidate.isAiGenerated
        ? `low_ai_uniqueness:${candidate.uniqueContentRatio.toFixed(2)}<${minUniqueRatio}`
        : `low_uniqueness:${candidate.uniqueContentRatio.toFixed(2)}<${minUniqueRatio}`,
    );
  }
  if (titleLen < t.minTitleLength) {
    reasons.push(`title_too_short:${titleLen}<${t.minTitleLength}`);
  } else if (titleLen > t.maxTitleLength) {
    reasons.push(`title_too_long:${titleLen}>${t.maxTitleLength}`);
  }
  if (descLen < t.minDescriptionLength) {
    reasons.push(`description_too_short:${descLen}<${t.minDescriptionLength}`);
  } else if (descLen > t.maxDescriptionLength) {
    reasons.push(`description_too_long:${descLen}>${t.maxDescriptionLength}`);
  }
  if (
    candidate.templateCount !== undefined &&
    candidate.templateCount < t.minTemplatesForHub
  ) {
    reasons.push(
      `insufficient_templates:${candidate.templateCount}<${t.minTemplatesForHub}`,
    );
  }
  if (candidate.hasUniqueH1 === false) {
    reasons.push("missing_unique_h1");
  }
  if (candidate.hasStructuredData === false) {
    reasons.push("missing_structured_data");
  }

  let score = 100;
  for (const reason of reasons) {
    if (reason.startsWith("duplicate_of:")) score -= 60;
    else if (reason.startsWith("thin_ai_content:")) score -= 40;
    else if (reason.startsWith("thin_content:")) score -= 35;
    else if (reason.startsWith("low_ai_uniqueness:")) score -= 35;
    else if (reason.startsWith("low_uniqueness:")) score -= 30;
    else if (reason.startsWith("insufficient_templates:")) score -= 30;
    else if (reason.startsWith("title_too_")) score -= 10;
    else if (reason.startsWith("description_too_")) score -= 10;
    else score -= 15;
  }
  if ((candidate.faqCount ?? 0) >= 2 && score < 100) {
    score = Math.min(100, score + 5);
  }
  score = Math.max(0, Math.min(100, score));

  const indexable = reasons.length === 0;
  return {
    indexable,
    includeInSitemap: indexable,
    robots: indexable ? "index, follow" : "noindex, follow",
    score,
    reasons,
  };
}

// ---------------------------------------------------------------------------
// 10. Category & Topic Hubs (PRJ-5149)
// ---------------------------------------------------------------------------

export interface CategoryHubSeo {
  category: string;
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  templateCount: number;
  templateSlugs: string[];
  topTags: string[];
  breadcrumbs: BreadcrumbItem[];
  faqs: FaqEntry[];
  hreflang: HreflangAlternate[];
  socialMeta: SocialMetaBundle;
  jsonLd: {
    breadcrumbList: Record<string, unknown>;
    faqPage: Record<string, unknown>;
  };
  qualityGate: SeoQualityGateResult;
}

/**
 * Builds a complete SEO hub bundle for a template category (e.g. `classic`, `comparison`).
 */
export function buildCategoryHub(
  category: string,
  templates: readonly Template[] = ALL_TEMPLATES,
  options: SeoBaseOptions = {},
): CategoryHubSeo {
  const origin = resolveOrigin(options.origin);
  const siteName = options.siteName ?? DEFAULT_SITE_NAME;
  const meta = getCategoryMeta(category);
  const matching = templates
    .filter((t) => slugifySegment(t.category) === meta.slug)
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const tagCounts = new Map<string, number>();
  for (const tpl of matching) {
    for (const tag of tpl.tags) {
      const normalized = tag.toLowerCase();
      tagCounts.set(normalized, (tagCounts.get(normalized) ?? 0) + 1);
    }
  }
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, 8)
    .map(([tag]) => tag);

  const path = `/templates/category/${meta.slug}`;
  const canonicalUrl = normalizeCanonicalUrl(`${origin}${path}`);
  const title = truncateAtWord(`${meta.title} (${matching.length}) | ${siteName}`, 70);
  const description = truncateAtWord(meta.description, 165);
  const breadcrumbs = buildBreadcrumbs(
    [
      { name: "Home", path: "/" },
      { name: "Templates", path: "/templates" },
      { name: meta.shortLabel, path },
    ],
    origin,
  );
  const faqs: FaqEntry[] = [
    {
      question: `How many ${meta.shortLabel.toLowerCase()} meme templates are available?`,
      answer: `There are currently ${matching.length} original ${meta.shortLabel.toLowerCase()} meme templates ready to edit and export watermark-free on ${siteName}.`,
    },
    {
      question: `Do I need an account to export ${meta.shortLabel.toLowerCase()} memes?`,
      answer: `No. Every template in the ${meta.shortLabel.toLowerCase()} hub supports anonymous editing and free browser-based PNG, JPEG, or WebP export.`,
    },
  ];

  const hreflang = buildHreflangAlternates({
    origin,
    path,
    locales: options.locales,
    defaultLocale: options.defaultLocale,
    prefixDefaultLocale: options.prefixDefaultLocale,
  });

  const leadImage = matching[0]
    ? `${origin}/cdn/templates/${matching[0].slug}.png`
    : undefined;

  const socialMeta = buildOpenGraphAndTwitterTags({
    type: "website",
    title,
    description,
    canonicalUrl,
    imageUrl: leadImage,
    imageAlt: `${meta.title} gallery preview`,
    siteName,
    locale: options.defaultLocale ?? DEFAULT_SEO_LOCALE,
    alternateLocales: (options.locales ?? SEO_SUPPORTED_LOCALES).filter(
      (l) => l !== (options.defaultLocale ?? DEFAULT_SEO_LOCALE),
    ),
    twitterCard: leadImage ? "summary_large_image" : "summary",
    twitterSite: options.twitterSite,
  });

  const wordEstimate = collapseWhitespace(
    [
      meta.intro,
      meta.description,
      ...matching.map((t) => `${t.name} ${t.description}`),
      ...faqs.map((f) => `${f.question} ${f.answer}`),
    ].join(" "),
  ).split(" ").length;

  const qualityGate = evaluateProgrammaticSeoQuality({
    path,
    title,
    description,
    wordCount: wordEstimate,
    uniqueContentRatio: 0.85,
    templateCount: matching.length,
    hasStructuredData: true,
    hasUniqueH1: true,
    faqCount: faqs.length,
  });

  return {
    category: meta.slug,
    path,
    canonicalUrl,
    title,
    description,
    h1: meta.title,
    intro: meta.intro,
    templateCount: matching.length,
    templateSlugs: matching.map((t) => t.slug),
    topTags,
    breadcrumbs,
    faqs,
    hreflang,
    socialMeta,
    jsonLd: {
      breadcrumbList: buildBreadcrumbListJsonLd(breadcrumbs),
      faqPage: buildFaqPageJsonLd(faqs),
    },
    qualityGate,
  };
}

/**
 * Generates SEO hub bundles for all categories represented in `templates`.
 */
export function buildAllCategoryHubs(
  templates: readonly Template[] = ALL_TEMPLATES,
  options: SeoBaseOptions = {},
): CategoryHubSeo[] {
  const categories = Array.from(
    new Set(templates.map((t) => slugifySegment(t.category))),
  ).sort();
  return categories.map((cat) => buildCategoryHub(cat, templates, options));
}

export interface TopicHubSeo {
  topic: string;
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  h1: string;
  templateCount: number;
  templateSlugs: string[];
  breadcrumbs: BreadcrumbItem[];
  qualityGate: SeoQualityGateResult;
}

/**
 * Generates a tag-based topic hub page (e.g. `/topics/two-panel`) gated by
 * the programmatic SEO quality thresholds so thin tags stay noindexed.
 */
export function buildTopicHub(
  topicSlug: string,
  templates: readonly Template[] = ALL_TEMPLATES,
  options: SeoBaseOptions = {},
): TopicHubSeo | null {
  const normalizedTopic = slugifySegment(topicSlug);
  if (!normalizedTopic) return null;

  const matching = templates
    .filter((t) => t.tags.some((tag) => slugifySegment(tag) === normalizedTopic))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (matching.length === 0) return null;

  const origin = resolveOrigin(options.origin);
  const siteName = options.siteName ?? DEFAULT_SITE_NAME;
  const label = humanizeSlug(normalizedTopic);
  const path = `/topics/${normalizedTopic}`;
  const canonicalUrl = normalizeCanonicalUrl(`${origin}${path}`);
  const title = truncateAtWord(`${label} Meme Templates | ${siteName}`, 70);
  const description = truncateAtWord(
    `Explore ${matching.length} original ${label.toLowerCase()} meme templates on ${siteName}. Free browser editing, custom uploads, and watermark-free export.`,
    165,
  );
  const wordCount = collapseWhitespace(
    [
      title,
      description,
      ...matching.map((t) => `${t.name} ${t.description}`),
    ].join(" "),
  ).split(" ").length;

  const qualityGate = evaluateProgrammaticSeoQuality({
    path,
    title,
    description,
    wordCount,
    uniqueContentRatio: matching.length >= 3 ? 0.75 : 0.65,
    templateCount: matching.length,
    hasStructuredData: true,
    hasUniqueH1: true,
  });

  return {
    topic: normalizedTopic,
    path,
    canonicalUrl,
    title,
    description,
    h1: `${label} Meme Templates`,
    templateCount: matching.length,
    templateSlugs: matching.map((t) => t.slug),
    breadcrumbs: buildBreadcrumbs(
      [
        { name: "Home", path: "/" },
        { name: "Topics", path: "/topics" },
        { name: label, path },
      ],
      origin,
    ),
    qualityGate,
  };
}

// ---------------------------------------------------------------------------
// 11. XML Sitemaps, Image Sitemap, Locale Sitemap & robots.txt (PRJ-5146, PRJ-5154)
// ---------------------------------------------------------------------------

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  changefreq?: SitemapChangeFreq;
  priority?: number;
  alternates?: readonly HreflangAlternate[];
}

/**
 * Generates a standard XML sitemap (with optional `xhtml:link` alternates).
 * All interpolated values are escaped via `escapeXml`.
 */
export function generateXmlSitemap(entries: readonly SitemapUrlEntry[]): string {
  const hasAlternates = entries.some(
    (entry) => entry.alternates && entry.alternates.length > 0,
  );
  const rootAttrs = hasAlternates
    ? `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"`
    : `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"`;

  const body = entries
    .map((entry) => {
      const lines = [`  <url>`, `    <loc>${escapeXml(entry.loc)}</loc>`];
      const lastmod = formatIsoDate(entry.lastmod);
      if (lastmod) {
        lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
      }
      if (entry.changefreq) {
        lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
      }
      if (entry.priority !== undefined && Number.isFinite(entry.priority)) {
        const clamped = Math.max(0, Math.min(1, entry.priority));
        lines.push(`    <priority>${clamped.toFixed(1)}</priority>`);
      }
      if (entry.alternates) {
        for (const alt of entry.alternates) {
          lines.push(
            `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`,
          );
        }
      }
      lines.push(`  </url>`);
      return lines.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${rootAttrs}>\n${body}\n</urlset>`;
}

export interface SitemapImageItem {
  loc: string;
  title?: string;
  caption?: string;
  license?: string;
}

export interface ImageSitemapEntry {
  loc: string;
  lastmod?: string;
  images: readonly SitemapImageItem[];
}

/**
 * Generates a Google-compatible XML image sitemap (`xmlns:image`).
 */
export function generateImageSitemapXml(
  entries: readonly ImageSitemapEntry[],
): string {
  const body = entries
    .filter((entry) => entry.images.length > 0)
    .map((entry) => {
      const lines = [`  <url>`, `    <loc>${escapeXml(entry.loc)}</loc>`];
      const lastmod = formatIsoDate(entry.lastmod);
      if (lastmod) {
        lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
      }
      for (const img of entry.images) {
        lines.push(`    <image:image>`);
        lines.push(`      <image:loc>${escapeXml(img.loc)}</image:loc>`);
        if (img.title) {
          lines.push(`      <image:title>${escapeXml(img.title)}</image:title>`);
        }
        if (img.caption) {
          lines.push(`      <image:caption>${escapeXml(img.caption)}</image:caption>`);
        }
        if (img.license) {
          lines.push(`      <image:license>${escapeXml(img.license)}</image:license>`);
        }
        lines.push(`    </image:image>`);
      }
      lines.push(`  </url>`);
      return lines.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>`;
}

export interface LocaleSitemapOptions {
  origin?: string;
  locales?: readonly SeoLocale[];
  defaultLocale?: SeoLocale;
  prefixDefaultLocale?: boolean;
  lastmod?: string;
  changefreq?: SitemapChangeFreq;
  priority?: number;
}

/**
 * Generates a localized XML sitemap listing every locale variant with reciprocal
 * `xhtml:link` `hreflang` and `x-default` annotations.
 */
export function generateLocaleSitemapXml(
  paths: readonly string[],
  options: LocaleSitemapOptions = {},
): string {
  const origin = resolveOrigin(options.origin);
  const locales = options.locales ?? SEO_SUPPORTED_LOCALES;
  const defaultLocale = options.defaultLocale ?? DEFAULT_SEO_LOCALE;
  const prefixDefaultLocale = options.prefixDefaultLocale ?? false;

  const entries: SitemapUrlEntry[] = [];
  for (const path of paths) {
    const alternates = buildHreflangAlternates({
      origin,
      path,
      locales,
      defaultLocale,
      prefixDefaultLocale,
    });
    for (const locale of locales) {
      const localizedPath = buildLocalizedPath(
        path,
        locale,
        defaultLocale,
        prefixDefaultLocale,
      );
      entries.push({
        loc: normalizeCanonicalUrl(`${origin}${localizedPath}`),
        lastmod: options.lastmod,
        changefreq: options.changefreq,
        priority: options.priority,
        alternates,
      });
    }
  }

  return generateXmlSitemap(entries);
}

export interface SitemapIndexEntry {
  loc: string;
  lastmod?: string;
}

/**
 * Generates an XML `<sitemapindex>` referencing child sitemaps.
 */
export function generateSitemapIndexXml(
  sitemaps: readonly SitemapIndexEntry[],
): string {
  const body = sitemaps
    .map((sm) => {
      const lines = [`  <sitemap>`, `    <loc>${escapeXml(sm.loc)}</loc>`];
      const lastmod = formatIsoDate(sm.lastmod);
      if (lastmod) {
        lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
      }
      lines.push(`  </sitemap>`);
      return lines.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>`;
}

export interface RobotsTxtOptions {
  origin?: string;
  sitemapUrls?: readonly string[];
  allowPaths?: readonly string[];
  disallowPaths?: readonly string[];
  crawlDelay?: number;
}

/**
 * Generates a production `robots.txt` protecting private/mutation routes while
 * exposing sitemaps and OpenAPI discovery.
 */
export function generateRobotsTxt(options: RobotsTxtOptions = {}): string {
  const origin = resolveOrigin(options.origin);
  const allowPaths = options.allowPaths ?? ["/", "/api/v1/openapi.json"];
  const disallowPaths = options.disallowPaths ?? [
    "/api/",
    "/admin/",
    "/auth/",
    "/account/",
    "/drafts/",
    "/settings/",
  ];
  const sitemapUrls = options.sitemapUrls ?? [
    `${origin}/sitemap.xml`,
    `${origin}/sitemap-pages.xml`,
    `${origin}/sitemap-images.xml`,
    `${origin}/sitemap-locales.xml`,
  ];

  const lines: string[] = ["User-agent: *"];
  for (const allow of allowPaths) {
    lines.push(`Allow: ${allow}`);
  }
  for (const disallow of disallowPaths) {
    lines.push(`Disallow: ${disallow}`);
  }
  if (
    options.crawlDelay !== undefined &&
    Number.isFinite(options.crawlDelay) &&
    options.crawlDelay > 0
  ) {
    lines.push(`Crawl-delay: ${Math.floor(options.crawlDelay)}`);
  }
  lines.push("");
  for (const smUrl of sitemapUrls) {
    lines.push(`Sitemap: ${normalizeCanonicalUrl(smUrl)}`);
  }

  return `${lines.join("\n")}\n`;
}

export interface DefaultSitemapBundle {
  sitemapIndexXml: string;
  pagesSitemapXml: string;
  imageSitemapXml: string;
  localeSitemapXml: string;
  robotsTxt: string;
  includedTemplateCount: number;
  includedHubCount: number;
}

/**
 * Generates the complete sitemap & robots bundle across core routes, all 58
 * templates, and quality-gated category hubs.
 */
export function buildDefaultSitemapBundle(
  options: SeoBaseOptions & { templates?: readonly Template[] } = {},
): DefaultSitemapBundle {
  const origin = resolveOrigin(options.origin);
  const templates = options.templates ?? ALL_TEMPLATES;
  const lastmod = formatIsoDate(options.lastModified);
  const licenseUrl = options.licenseUrl ?? `${origin}/legal/licenses`;

  const templateSeos = buildAllTemplateLandingSeo(templates, options);
  const categoryHubs = buildAllCategoryHubs(templates, options).filter(
    (hub) => hub.qualityGate.includeInSitemap,
  );

  const pageEntries: SitemapUrlEntry[] = [
    { loc: `${origin}/`, lastmod, changefreq: "daily", priority: 1.0 },
    { loc: `${origin}/templates`, lastmod, changefreq: "weekly", priority: 0.9 },
    { loc: `${origin}/llms.txt`, lastmod, changefreq: "weekly", priority: 0.6 },
    { loc: `${origin}/api/v1/openapi.json`, lastmod, changefreq: "weekly", priority: 0.5 },
    ...categoryHubs.map((hub) => ({
      loc: hub.canonicalUrl,
      lastmod,
      changefreq: "weekly" as const,
      priority: 0.8,
    })),
    ...templateSeos.map((tpl) => ({
      loc: tpl.canonicalUrl,
      lastmod,
      changefreq: "monthly" as const,
      priority: 0.7,
    })),
  ];

  const imageEntries: ImageSitemapEntry[] = templateSeos.map((tpl) => ({
    loc: tpl.canonicalUrl,
    lastmod,
    images: [
      {
        loc: tpl.imageUrl,
        title: tpl.h1,
        caption: tpl.imageAlt,
        license: licenseUrl,
      },
    ],
  }));

  const localizedPaths = [
    "/",
    "/templates",
    ...categoryHubs.map((hub) => hub.path),
    ...templateSeos.map((tpl) => tpl.path),
  ];

  const sitemapIndexXml = generateSitemapIndexXml([
    { loc: `${origin}/sitemap-pages.xml`, lastmod },
    { loc: `${origin}/sitemap-images.xml`, lastmod },
    { loc: `${origin}/sitemap-locales.xml`, lastmod },
  ]);

  return {
    sitemapIndexXml,
    pagesSitemapXml: generateXmlSitemap(pageEntries),
    imageSitemapXml: generateImageSitemapXml(imageEntries),
    localeSitemapXml: generateLocaleSitemapXml(localizedPaths, {
      origin,
      locales: options.locales,
      defaultLocale: options.defaultLocale,
      prefixDefaultLocale: options.prefixDefaultLocale,
      lastmod,
      changefreq: "weekly",
      priority: 0.7,
    }),
    robotsTxt: generateRobotsTxt({ origin }),
    includedTemplateCount: templateSeos.length,
    includedHubCount: categoryHubs.length,
  };
}
