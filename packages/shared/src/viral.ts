/**
 * Viral, Embed, Referral & Share helpers:
 * - PRJ-5157: Safe HTML/attribute escaping & iframe embed code generator
 * - PRJ-5159: oEmbed 1.0 JSON response builder
 * - PRJ-5160: Referral `?ref=` parser/sanitizer & remix attribution links
 * - PRJ-5161: One-tap share destination builders (x, bluesky, reddit, whatsapp, email)
 * - PRJ-5164: Post-export share prompt timing evaluator
 * - PRJ-5165: Offline share bundle manifest builder
 *
 * Edge-safe: zero Node-only dependencies.
 */

export const MAX_REFERRAL_CODE_LENGTH = 32;
export const DEFAULT_EMBED_WIDTH = 640;
export const DEFAULT_EMBED_HEIGHT = 640;
export const MIN_EMBED_DIMENSION = 1;
export const MAX_EMBED_DIMENSION = 4096;
export const DEFAULT_OEMBED_CACHE_AGE = 3600;
export const DEFAULT_SHARE_PROMPT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const OFFLINE_MANIFEST_VERSION = "1.0" as const;

export const SHARE_DESTINATIONS = [
  "x",
  "bluesky",
  "reddit",
  "whatsapp",
  "email",
] as const;

export type ShareDestination = (typeof SHARE_DESTINATIONS)[number];

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const REFERRAL_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const HASHTAG_BODY_PATTERN = /^[a-zA-Z0-9_]+$/;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

/**
 * Escapes HTML text and quoted attribute values to prevent markup injection / XSS.
 */
export function escapeHtml(value: string): string {
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Validates and normalizes an http(s) URL string. Throws on invalid or unsafe schemes.
 */
function assertSafeHttpUrl(raw: string, fieldName = "url"): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid ${fieldName}: must be a valid absolute URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsafe ${fieldName} protocol "${parsed.protocol}": only http: and https: are allowed.`);
  }
  return parsed;
}

function clampDimension(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return Math.min(MAX_EMBED_DIMENSION, Math.max(MIN_EMBED_DIMENSION, rounded));
}

function normalizeHashtags(hashtags: readonly string[] | undefined): string[] {
  if (!hashtags || hashtags.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of hashtags) {
    const cleaned = raw.trim().replace(/^#+/, "");
    if (!cleaned || !HASHTAG_BODY_PATTERN.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

function formatHashtags(tags: readonly string[]): string {
  return tags.map((tag) => `#${tag}`).join(" ");
}

function fitWithinBounds(
  width: number,
  height: number,
  maxWidth?: number,
  maxHeight?: number,
): { width: number; height: number } {
  let scale = 1;
  if (maxWidth !== undefined && Number.isFinite(maxWidth) && maxWidth > 0 && width > maxWidth) {
    scale = Math.min(scale, maxWidth / width);
  }
  if (maxHeight !== undefined && Number.isFinite(maxHeight) && maxHeight > 0 && height > maxHeight) {
    scale = Math.min(scale, maxHeight / height);
  }
  return {
    width: Math.max(MIN_EMBED_DIMENSION, Math.round(width * scale)),
    height: Math.max(MIN_EMBED_DIMENSION, Math.round(height * scale)),
  };
}

export interface IframeEmbedOptions {
  embedUrl: string;
  title?: string;
  width?: number;
  height?: number;
  responsive?: boolean;
  allowFullscreen?: boolean;
  lazy?: boolean;
  sandbox?: string;
  referrerPolicy?: string;
}

/**
 * Generates safe, escaped HTML for a responsive (default) or fixed-size `<iframe>` embed.
 */
export function buildIframeEmbedCode(options: IframeEmbedOptions): string {
  const safeUrl = assertSafeHttpUrl(options.embedUrl, "embedUrl").toString();
  const title = (options.title ?? "Meme Embed").trim() || "Meme Embed";
  const width = clampDimension(options.width, DEFAULT_EMBED_WIDTH);
  const height = clampDimension(options.height, DEFAULT_EMBED_HEIGHT);
  const responsive = options.responsive ?? true;
  const allowFullscreen = options.allowFullscreen ?? false;
  const lazy = options.lazy ?? true;
  const sandbox =
    options.sandbox ?? "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";
  const referrerPolicy = options.referrerPolicy ?? "strict-origin-when-cross-origin";

  const attrs: string[] = [
    `src="${escapeHtml(safeUrl)}"`,
    `title="${escapeHtml(title)}"`,
  ];

  if (responsive) {
    attrs.push('style="position:absolute;inset:0;width:100%;height:100%;border:0;"');
  } else {
    attrs.push(`width="${width}"`);
    attrs.push(`height="${height}"`);
    attrs.push('style="border:0;"');
  }

  if (lazy) {
    attrs.push('loading="lazy"');
  }
  if (sandbox.trim().length > 0) {
    attrs.push(`sandbox="${escapeHtml(sandbox.trim())}"`);
  }
  if (referrerPolicy.trim().length > 0) {
    attrs.push(`referrerpolicy="${escapeHtml(referrerPolicy.trim())}"`);
  }
  if (allowFullscreen) {
    attrs.push("allowfullscreen");
  }

  const iframe = `<iframe ${attrs.join(" ")}></iframe>`;

  if (!responsive) {
    return iframe;
  }

  return `<div style="position:relative;width:100%;max-width:${width}px;aspect-ratio:${width} / ${height};overflow:hidden;">${iframe}</div>`;
}

export interface OEmbedInput {
  embedUrl: string;
  title: string;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  authorName?: string;
  authorUrl?: string;
  providerName?: string;
  providerUrl?: string;
  thumbnailUrl?: string;
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  cacheAge?: number;
  responsive?: boolean;
}

export interface OEmbedResponse {
  version: "1.0";
  type: "rich";
  title: string;
  width: number;
  height: number;
  html: string;
  provider_name: string;
  provider_url?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
  thumbnail_width?: number;
  thumbnail_height?: number;
  cache_age: number;
}

/**
 * Builds an oEmbed 1.0 `rich` JSON response payload containing a safe iframe embed.
 */
export function buildOEmbedResponse(input: OEmbedInput): OEmbedResponse {
  const safeEmbedUrl = assertSafeHttpUrl(input.embedUrl, "embedUrl").toString();
  const baseWidth = clampDimension(input.width, DEFAULT_EMBED_WIDTH);
  const baseHeight = clampDimension(input.height, DEFAULT_EMBED_HEIGHT);
  const { width, height } = fitWithinBounds(baseWidth, baseHeight, input.maxWidth, input.maxHeight);
  const title = input.title.trim() || "Meme Embed";
  const providerName = (input.providerName ?? "Meme Studio").trim() || "Meme Studio";
  const cacheAge =
    input.cacheAge !== undefined && Number.isFinite(input.cacheAge) && input.cacheAge >= 0
      ? Math.round(input.cacheAge)
      : DEFAULT_OEMBED_CACHE_AGE;

  const html = buildIframeEmbedCode({
    embedUrl: safeEmbedUrl,
    title,
    width,
    height,
    responsive: input.responsive ?? true,
  });

  const response: OEmbedResponse = {
    version: "1.0",
    type: "rich",
    title,
    width,
    height,
    html,
    provider_name: providerName,
    cache_age: cacheAge,
  };

  if (input.providerUrl) {
    response.provider_url = assertSafeHttpUrl(input.providerUrl, "providerUrl").toString();
  }
  if (input.authorName && input.authorName.trim().length > 0) {
    response.author_name = input.authorName.trim();
  }
  if (input.authorUrl) {
    response.author_url = assertSafeHttpUrl(input.authorUrl, "authorUrl").toString();
  }
  if (input.thumbnailUrl) {
    response.thumbnail_url = assertSafeHttpUrl(input.thumbnailUrl, "thumbnailUrl").toString();
    if (input.thumbnailWidth !== undefined) {
      response.thumbnail_width = clampDimension(input.thumbnailWidth, width);
    }
    if (input.thumbnailHeight !== undefined) {
      response.thumbnail_height = clampDimension(input.thumbnailHeight, height);
    }
  }

  return response;
}

/**
 * Extracts and sanitizes a `?ref=` referral code from a URL, query string, URLSearchParams, or raw code.
 * Returns a lowercase `[a-z0-9][a-z0-9_-]{0,31}` string, or `null` if missing or invalid.
 */
export function parseReferralCode(
  input: string | URL | URLSearchParams | null | undefined,
): string | null {
  if (input == null) return null;

  let raw: string | null = null;

  if (input instanceof URL) {
    raw = input.searchParams.get("ref");
  } else if (input instanceof URLSearchParams) {
    raw = input.get("ref");
  } else {
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (trimmed.includes("://") || trimmed.startsWith("//") || trimmed.startsWith("/")) {
      const qIndex = trimmed.indexOf("?");
      if (qIndex === -1) return null;
      const hashIndex = trimmed.indexOf("#", qIndex);
      const query =
        hashIndex === -1 ? trimmed.slice(qIndex + 1) : trimmed.slice(qIndex + 1, hashIndex);
      raw = new URLSearchParams(query).get("ref");
    } else if (trimmed.startsWith("?") || trimmed.includes("&") || /^ref=/i.test(trimmed)) {
      const query = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
      raw = new URLSearchParams(query).get("ref");
    } else {
      raw = trimmed;
    }
  }

  if (raw == null) return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length > MAX_REFERRAL_CODE_LENGTH) return null;
  if (!REFERRAL_CODE_PATTERN.test(normalized)) return null;

  return normalized;
}

export interface BuildShareUrlWithRefOptions {
  remixOf?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
}

/**
 * Appends a sanitized `?ref=` referral parameter (and optional remix/UTM attribution) to an http(s) URL.
 */
export function buildShareUrlWithRef(
  baseUrl: string,
  refCode: string | null | undefined,
  options: BuildShareUrlWithRefOptions = {},
): string {
  const url = assertSafeHttpUrl(baseUrl, "baseUrl");

  const sanitizedRef = parseReferralCode(refCode);
  if (sanitizedRef) {
    url.searchParams.set("ref", sanitizedRef);
  } else {
    url.searchParams.delete("ref");
  }

  if (options.remixOf !== undefined) {
    const sanitizedRemix = parseReferralCode(options.remixOf);
    if (sanitizedRemix) {
      url.searchParams.set("remix_of", sanitizedRemix);
    }
  }

  const utmEntries: Array<[string, string | null | undefined]> = [
    ["utm_source", options.utmSource],
    ["utm_medium", options.utmMedium],
    ["utm_campaign", options.utmCampaign],
  ];
  for (const [key, value] of utmEntries) {
    const trimmed = value?.trim();
    if (trimmed) {
      url.searchParams.set(key, trimmed.slice(0, 64));
    }
  }

  return url.toString();
}

export interface ShareDestinationInput {
  url: string;
  caption: string;
  hashtags?: readonly string[];
  subject?: string;
  title?: string;
  refCode?: string | null;
}

export interface ShareDestinationLink {
  destination: ShareDestination;
  label: string;
  href: string;
  text: string;
}

/**
 * Builds one-tap share destination URLs for X, Bluesky, Reddit, WhatsApp, and Email
 * with prefilled caption, normalized hashtags, optional referral attribution, and strict URL encoding.
 */
export function buildShareDestinations(
  input: ShareDestinationInput,
): Record<ShareDestination, ShareDestinationLink> {
  const targetUrl =
    input.refCode !== undefined
      ? buildShareUrlWithRef(input.url, input.refCode)
      : assertSafeHttpUrl(input.url, "url").toString();

  const caption = input.caption.trim();
  const hashtags = normalizeHashtags(input.hashtags);
  const hashtagString = formatHashtags(hashtags);

  const captionWithTags = [caption, hashtagString].filter(Boolean).join(" ");
  const textWithUrl = [captionWithTags, targetUrl].filter(Boolean).join(" ");
  const subject = (input.subject?.trim() || caption || "Check out this meme").slice(0, 120);
  const redditTitle = (input.title?.trim() || caption || "Check out this meme").slice(0, 300);

  const xParams: string[] = [];
  if (caption) xParams.push(`text=${encodeURIComponent(caption)}`);
  xParams.push(`url=${encodeURIComponent(targetUrl)}`);
  if (hashtags.length > 0) {
    xParams.push(`hashtags=${encodeURIComponent(hashtags.join(","))}`);
  }

  const emailBody = [captionWithTags, "", targetUrl].filter((line, idx) => idx === 1 || line.length > 0).join("\n");

  return {
    x: {
      destination: "x",
      label: "Share on X",
      href: `https://x.com/intent/tweet?${xParams.join("&")}`,
      text: textWithUrl,
    },
    bluesky: {
      destination: "bluesky",
      label: "Share on Bluesky",
      href: `https://bsky.app/intent/compose?text=${encodeURIComponent(textWithUrl)}`,
      text: textWithUrl,
    },
    reddit: {
      destination: "reddit",
      label: "Share on Reddit",
      href: `https://www.reddit.com/submit?url=${encodeURIComponent(targetUrl)}&title=${encodeURIComponent(redditTitle)}`,
      text: redditTitle,
    },
    whatsapp: {
      destination: "whatsapp",
      label: "Share on WhatsApp",
      href: `https://wa.me/?text=${encodeURIComponent(textWithUrl)}`,
      text: textWithUrl,
    },
    email: {
      destination: "email",
      label: "Share via Email",
      href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`,
      text: emailBody,
    },
  };
}

export interface PostExportPromptContext {
  downloadCompleted: boolean;
  dismissed?: boolean;
  alreadyShared?: boolean;
  nowMs: number;
  lastShownAtMs?: number | null;
  cooldownMs?: number;
  exportCount?: number;
  minExports?: number;
  showCount?: number;
  maxShows?: number;
}

export type PostExportPromptReason =
  | "eligible"
  | "download_incomplete"
  | "dismissed"
  | "already_shared"
  | "cooldown_active"
  | "min_exports_not_met"
  | "max_shows_reached";

export interface PostExportPromptResult {
  show: boolean;
  reason: PostExportPromptReason;
  nextEligibleAtMs: number | null;
}

/**
 * Evaluates whether to display the post-export share prompt.
 * Never returns `show: true` before the download completes, while dismissed,
 * or during an active cooldown window.
 */
export function shouldShowPostExportPrompt(
  context: PostExportPromptContext,
): PostExportPromptResult {
  if (!context.downloadCompleted) {
    return { show: false, reason: "download_incomplete", nextEligibleAtMs: null };
  }
  if (context.dismissed) {
    return { show: false, reason: "dismissed", nextEligibleAtMs: null };
  }
  if (context.alreadyShared) {
    return { show: false, reason: "already_shared", nextEligibleAtMs: null };
  }

  const minExports = context.minExports ?? 1;
  const exportCount = context.exportCount ?? 1;
  if (exportCount < minExports) {
    return { show: false, reason: "min_exports_not_met", nextEligibleAtMs: null };
  }

  if (
    context.maxShows !== undefined &&
    (context.showCount ?? 0) >= context.maxShows
  ) {
    return { show: false, reason: "max_shows_reached", nextEligibleAtMs: null };
  }

  const cooldownMs =
    context.cooldownMs !== undefined && Number.isFinite(context.cooldownMs) && context.cooldownMs >= 0
      ? context.cooldownMs
      : DEFAULT_SHARE_PROMPT_COOLDOWN_MS;

  if (context.lastShownAtMs != null && Number.isFinite(context.lastShownAtMs)) {
    const nextEligibleAtMs = context.lastShownAtMs + cooldownMs;
    if (context.nowMs < nextEligibleAtMs) {
      return {
        show: false,
        reason: "cooldown_active",
        nextEligibleAtMs,
      };
    }
  }

  return { show: true, reason: "eligible", nextEligibleAtMs: null };
}

export type OfflineShareAssetRole = "image" | "video" | "caption" | "metadata" | "thumbnail";

export interface OfflineShareAsset {
  path: string;
  mimeType: string;
  bytes: number;
  role: OfflineShareAssetRole;
  sha256?: string;
}

export interface OfflineShareManifestInput {
  id: string;
  title: string;
  caption?: string;
  hashtags?: readonly string[];
  shareUrl?: string;
  refCode?: string | null;
  createdAt: string | number | Date;
  assets: readonly OfflineShareAsset[];
}

export interface OfflineShareManifest {
  manifestVersion: typeof OFFLINE_MANIFEST_VERSION;
  id: string;
  title: string;
  caption: string;
  hashtags: string[];
  shareUrl?: string;
  refCode?: string;
  createdAt: string;
  totalBytes: number;
  assetCount: number;
  assets: OfflineShareAsset[];
}

function assertSafeRelativePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) {
    throw new Error("Offline asset path must be non-empty.");
  }
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    trimmed.includes("\\") ||
    trimmed.includes("://") ||
    trimmed.split("/").some((segment) => segment === "..")
  ) {
    throw new Error(`Unsafe offline asset path "${path}".`);
  }
  return trimmed;
}

/**
 * Builds a validated, JSON-serializable manifest for an offline share bundle.
 */
export function buildOfflineShareManifest(
  input: OfflineShareManifestInput,
): OfflineShareManifest {
  const id = input.id.trim();
  if (!id) {
    throw new Error("Manifest id must be non-empty.");
  }
  const title = input.title.trim();
  if (!title) {
    throw new Error("Manifest title must be non-empty.");
  }
  if (!input.assets || input.assets.length === 0) {
    throw new Error("Manifest must contain at least one asset.");
  }

  const createdDate =
    input.createdAt instanceof Date ? input.createdAt : new Date(input.createdAt);
  if (Number.isNaN(createdDate.getTime())) {
    throw new Error("Manifest createdAt must be a valid date.");
  }

  let totalBytes = 0;
  const assets: OfflineShareAsset[] = input.assets.map((asset) => {
    const safePath = assertSafeRelativePath(asset.path);
    const mimeType = asset.mimeType.trim();
    if (!mimeType) {
      throw new Error(`Asset "${safePath}" must specify a mimeType.`);
    }
    if (!Number.isInteger(asset.bytes) || asset.bytes < 0) {
      throw new Error(`Asset "${safePath}" bytes must be a non-negative integer.`);
    }
    totalBytes += asset.bytes;

    const normalized: OfflineShareAsset = {
      path: safePath,
      mimeType,
      bytes: asset.bytes,
      role: asset.role,
    };

    if (asset.sha256 !== undefined) {
      const digest = asset.sha256.trim().toLowerCase();
      if (!SHA256_HEX_PATTERN.test(digest)) {
        throw new Error(`Asset "${safePath}" has invalid sha256 digest.`);
      }
      normalized.sha256 = digest;
    }

    return normalized;
  });

  const manifest: OfflineShareManifest = {
    manifestVersion: OFFLINE_MANIFEST_VERSION,
    id,
    title,
    caption: (input.caption ?? "").trim(),
    hashtags: normalizeHashtags(input.hashtags),
    createdAt: createdDate.toISOString(),
    totalBytes,
    assetCount: assets.length,
    assets,
  };

  const sanitizedRef = parseReferralCode(input.refCode);
  if (sanitizedRef) {
    manifest.refCode = sanitizedRef;
  }

  if (input.shareUrl) {
    manifest.shareUrl = sanitizedRef
      ? buildShareUrlWithRef(input.shareUrl, sanitizedRef)
      : assertSafeHttpUrl(input.shareUrl, "shareUrl").toString();
  }

  return manifest;
}
