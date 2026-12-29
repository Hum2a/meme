/**
 * Media source library utilities (PRJ-4560, PRJ-4563).
 *
 * Pure TypeScript, zero Node-only dependencies, and safe `$0` defaults:
 * - PRJ-4560: Recent uploads ring-buffer store (dedupe by hash, max cap,
 *   metadata/dataUri/dimensions/license) + provider-agnostic stock image
 *   search adapter defaulting to a built-in original/CC0 catalog with strict
 *   license & verification filtering.
 * - PRJ-4563: Provider-agnostic GIF sticker search adapter (Tenor/Giphy
 *   pluggable via env keys without hardcoded secrets) with strict rating
 *   (`g | pg | pg-13`, default `pg`) and safe-mode enforcement, plus a
 *   deterministic local fallback catalog for `$0` anonymous use.
 */

export const ALLOWED_IMAGE_LICENSES = [
  "original",
  "cc0",
  "public-domain",
  "licensed",
] as const;

export type ImageLicense = (typeof ALLOWED_IMAGE_LICENSES)[number];

export const ALLOWED_GIF_RATINGS = ["g", "pg", "pg-13"] as const;

export type GifRating = (typeof ALLOWED_GIF_RATINGS)[number];

export const DEFAULT_GIF_RATING: GifRating = "pg";

export const DEFAULT_RECENT_UPLOADS_MAX = 20;

export const UNSPLASH_ENV_KEY = "UNSPLASH_ACCESS_KEY";
export const PEXELS_ENV_KEY = "PEXELS_API_KEY";
export const TENOR_ENV_KEY = "TENOR_API_KEY";
export const GIPHY_ENV_KEY = "GIPHY_API_KEY";

export interface MediaDimensions {
  width: number;
  height: number;
}

export type StockProviderId =
  | "local"
  | "unsplash"
  | "pexels"
  | "tenor"
  | (string & {});

export type GifProviderId = "local" | "tenor" | "giphy" | (string & {});

export interface RecentUploadItem {
  id: string;
  name: string;
  mimeType: string;
  dataUri: string;
  dimensions: MediaDimensions;
  byteSize: number;
  hash: string;
  license: ImageLicense;
  source: string;
  attribution?: string;
  createdAtMs: number;
  lastUsedAtMs: number;
}

export interface RecentUploadInput {
  id?: string;
  name: string;
  mimeType?: string;
  dataUri: string;
  dimensions: MediaDimensions;
  byteSize?: number;
  hash?: string;
  license?: ImageLicense;
  source?: string;
  attribution?: string;
  createdAtMs?: number;
}

export interface RecentUploadsStoreOptions {
  /** Maximum number of distinct uploads retained in the ring buffer. */
  maxItems?: number;
  /** Optional clock override for deterministic tests. */
  now?: () => number;
  /** Optional ID generator override for deterministic tests. */
  idGenerator?: () => string;
  /** Optional initial entries ingested through validation, dedupe, and cap. */
  initialItems?: readonly RecentUploadInput[];
}

export interface RecentUploadsStore {
  readonly maxItems: number;
  readonly size: number;
  add(input: RecentUploadInput): RecentUploadItem;
  list(): RecentUploadItem[];
  getById(id: string): RecentUploadItem | null;
  getByHash(hash: string): RecentUploadItem | null;
  remove(id: string): boolean;
  clear(): void;
}

export interface StockImageItem {
  id: string;
  title: string;
  url: string;
  thumbnailUrl: string;
  dimensions: MediaDimensions;
  provider: StockProviderId;
  license: ImageLicense;
  verified: boolean;
  tags: readonly string[];
  author?: string;
  attribution?: string;
}

export interface StockSearchQuery {
  query?: string;
  limit?: number;
  licenses?: readonly ImageLicense[];
  /** Rejects items with `verified !== true`. Defaults to `true`. */
  requireVerified?: boolean;
  minWidth?: number;
  minHeight?: number;
}

export interface StockSearchResult {
  provider: StockProviderId;
  items: StockImageItem[];
  totalMatched: number;
  rejectedCount: number;
  usedFallback: boolean;
  estimatedCostUsd: number;
}

export interface StockSearchAdapter {
  readonly id: StockProviderId;
  readonly name: string;
  readonly requiresApiKey: boolean;
  readonly envKey?: string;
  isConfigured(env?: Readonly<Record<string, string | undefined>>): boolean;
  search(query: StockSearchQuery): Promise<StockSearchResult>;
}

export interface RemoteAdapterConfig {
  /** Optional explicit API key override (never hardcoded). */
  apiKey?: string;
  /** Optional env map override for browser/test dependency injection. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Optional fetch implementation override for tests. */
  fetcher?: typeof fetch;
  /** Optional base URL override. */
  baseUrl?: string;
}

export interface StockSearchOptions extends StockSearchQuery {
  adapter?: StockSearchAdapter;
  provider?: StockProviderId;
  adapters?: readonly StockSearchAdapter[];
  env?: Readonly<Record<string, string | undefined>>;
  /** Fall back to built-in `$0` catalog when unconfigured or remote fails. Defaults to `true`. */
  allowFallback?: boolean;
  fetcher?: typeof fetch;
}

export interface GifStickerItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  dimensions: MediaDimensions;
  provider: GifProviderId;
  rating: GifRating;
  tags: readonly string[];
  isSticker: boolean;
  license: ImageLicense;
  attribution?: string;
}

export interface GifSearchQuery {
  query?: string;
  limit?: number;
  /** Maximum allowed content rating. Defaults to `"pg"`. */
  rating?: GifRating;
  /** Strict safe-mode filtering. Defaults to `true`. */
  safeMode?: boolean;
  /** Restrict results to transparent/sticker assets. Defaults to `true`. */
  stickersOnly?: boolean;
}

export interface GifSearchResult {
  provider: GifProviderId;
  rating: GifRating;
  safeMode: boolean;
  items: GifStickerItem[];
  totalMatched: number;
  blockedCount: number;
  usedFallback: boolean;
  estimatedCostUsd: number;
}

export interface GifStickerSearchAdapter {
  readonly id: GifProviderId;
  readonly name: string;
  readonly requiresApiKey: boolean;
  readonly envKey?: string;
  isConfigured(env?: Readonly<Record<string, string | undefined>>): boolean;
  search(query: GifSearchQuery): Promise<GifSearchResult>;
}

export interface GifSearchOptions extends GifSearchQuery {
  adapter?: GifStickerSearchAdapter;
  provider?: GifProviderId;
  adapters?: readonly GifStickerSearchAdapter[];
  env?: Readonly<Record<string, string | undefined>>;
  /** Fall back to built-in `$0` local sticker catalog when unconfigured or remote fails. Defaults to `true`. */
  allowFallback?: boolean;
  fetcher?: typeof fetch;
}

const LICENSE_SET: ReadonlySet<string> = new Set(ALLOWED_IMAGE_LICENSES);
const GIF_RATING_RANK: Readonly<Record<GifRating, number>> = {
  g: 0,
  pg: 1,
  "pg-13": 2,
};

const SAFE_DATA_IMAGE_URI =
  /^data:image\/(?:png|jpe?g|webp|gif|svg\+xml|avif|bmp)(?:;[a-z0-9=+-]+)*,/i;

const UNSAFE_SAFE_MODE_TERMS = [
  "nsfw",
  "explicit",
  "porn",
  "xxx",
  "nudity",
  "nude",
  "gore",
  "hentai",
  "erotic",
] as const;

const UNSAFE_SVG_MARKUP =
  /<script\b|<foreignObject\b|\son[a-z]+\s*=|javascript:/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidDimensions(value: unknown): value is MediaDimensions {
  if (!isRecord(value)) {
    return false;
  }
  const { width, height } = value;
  return (
    typeof width === "number" &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === "number" &&
    Number.isFinite(height) &&
    height > 0
  );
}

function cloneDimensions(dimensions: MediaDimensions): MediaDimensions {
  return { width: dimensions.width, height: dimensions.height };
}

function cloneUploadItem(item: RecentUploadItem): RecentUploadItem {
  return {
    ...item,
    dimensions: cloneDimensions(item.dimensions),
  };
}

function cloneStockItem(item: StockImageItem): StockImageItem {
  return {
    ...item,
    dimensions: cloneDimensions(item.dimensions),
    tags: [...item.tags],
  };
}

function cloneGifItem(item: GifStickerItem): GifStickerItem {
  return {
    ...item,
    dimensions: cloneDimensions(item.dimensions),
    tags: [...item.tags],
  };
}

function createDefaultIdGenerator(prefix: string): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

function normalizeLimit(limit: number | undefined, fallback = 20): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(0, Math.min(100, Math.floor(limit)));
}

function tokenizeQuery(query: string | undefined): string[] {
  const normalized = query?.trim().toLowerCase() ?? "";
  if (normalized.length === 0) {
    return [];
  }
  return normalized.split(/\s+/).filter(Boolean);
}

function matchesTokens(tokens: readonly string[], haystackParts: readonly (string | undefined)[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  const haystack = haystackParts.filter(Boolean).join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Type guard verifying a license is one of the allowed values:
 * `original | cc0 | public-domain | licensed`.
 */
export function isAllowedImageLicense(value: unknown): value is ImageLicense {
  return typeof value === "string" && LICENSE_SET.has(value);
}

/**
 * Type guard verifying a GIF rating is strictly within `g | pg | pg-13`.
 */
export function isAllowedGifRating(value: unknown): value is GifRating {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(GIF_RATING_RANK, value)
  );
}

/**
 * Validates and normalizes a GIF rating filter.
 * Defaults to `"pg"`. Rejects any rating outside `g | pg | pg-13`.
 */
export function normalizeGifRating(rating?: string): GifRating {
  if (rating === undefined || rating.trim().length === 0) {
    return DEFAULT_GIF_RATING;
  }
  const normalized = rating.trim().toLowerCase();
  if (!isAllowedGifRating(normalized)) {
    throw new Error(
      `Unsupported GIF rating "${rating}". Allowed ratings: ${ALLOWED_GIF_RATINGS.join(", ")}.`,
    );
  }
  return normalized;
}

/**
 * Checks whether a media URL or image data URI is safe to store/render.
 * Rejects `javascript:`, `vbscript:`, HTML data URIs, and inline scriptable SVGs.
 */
export function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== "string") {
    return false;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("data:")) {
    if (!SAFE_DATA_IMAGE_URI.test(trimmed)) {
      return false;
    }
    if (lower.startsWith("data:image/svg+xml")) {
      const commaIdx = trimmed.indexOf(",");
      if (commaIdx === -1) {
        return false;
      }
      const payload = trimmed.slice(commaIdx + 1);
      try {
        const decoded = lower.includes(";base64,")
          ? ""
          : decodeURIComponent(payload);
        if (decoded && UNSAFE_SVG_MARKUP.test(decoded)) {
          return false;
        }
      } catch {
        if (UNSAFE_SVG_MARKUP.test(payload)) {
          return false;
        }
      }
    }
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Deterministic, pure TypeScript content hash (dual-lane 32-bit FNV-1a).
 * Zero Node-only dependencies; suitable for client-side deduplication.
 */
export function computeContentHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;

  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `fnv64-${part1}${part2}`;
}

function inferMimeTypeFromDataUri(uri: string): string {
  const match = /^data:([^;,]+)[;,]/i.exec(uri.trim());
  return match ? match[1].toLowerCase() : "image/unknown";
}

function estimateDataUriBytes(uri: string): number {
  const commaIdx = uri.indexOf(",");
  if (commaIdx !== -1 && uri.slice(0, commaIdx).toLowerCase().includes(";base64")) {
    const base64 = uri.slice(commaIdx + 1).replace(/\s+/g, "");
    const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
  }
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(uri).byteLength;
  }
  return uri.length;
}

function readEnvValue(
  key: string,
  env?: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const direct = env?.[key];
  if (typeof direct === "string" && direct.trim().length > 0) {
    return direct.trim();
  }

  // Safely check Vite import.meta.env without assuming it exists in every runtime.
  const metaEnv = (import.meta as { env?: Record<string, unknown> } | undefined)?.env;
  const vitePrefixed = metaEnv?.[`VITE_${key}`];
  if (typeof vitePrefixed === "string" && vitePrefixed.trim().length > 0) {
    return vitePrefixed.trim();
  }
  const metaVal = metaEnv?.[key];
  if (typeof metaVal === "string" && metaVal.trim().length > 0) {
    return metaVal.trim();
  }

  // Safely check globalThis.process.env without referencing Node typings.
  const procEnv = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const procVal = procEnv?.[key];
  if (typeof procVal === "string" && procVal.trim().length > 0) {
    return procVal.trim();
  }

  return undefined;
}

function resolveApiKey(
  envKey: string,
  config: RemoteAdapterConfig | undefined,
  envOverride?: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if (typeof config?.apiKey === "string" && config.apiKey.trim().length > 0) {
    return config.apiKey.trim();
  }
  return readEnvValue(envKey, envOverride ?? config?.env);
}

function buildSvgDataUri(svgBody: string, label: string, width = 800, height = 600): string {
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
    `role="img" aria-label="${label}">${svgBody}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/**
 * Creates a bounded ring-buffer manager for recent image uploads (PRJ-4560).
 * Deduplicates by content hash (promoting existing items to the front) and
 * evicts the oldest entries when `maxItems` is exceeded.
 */
export function createRecentUploadsStore(
  options: RecentUploadsStoreOptions = {},
): RecentUploadsStore {
  const rawMax = options.maxItems ?? DEFAULT_RECENT_UPLOADS_MAX;
  const maxItems = Number.isFinite(rawMax)
    ? Math.max(0, Math.floor(rawMax))
    : DEFAULT_RECENT_UPLOADS_MAX;
  const now = options.now ?? (() => Date.now());
  const generateId = options.idGenerator ?? createDefaultIdGenerator("upload");

  // Stored most-recently-used first (index 0 is newest).
  let entries: RecentUploadItem[] = [];

  function add(input: RecentUploadInput): RecentUploadItem {
    if (!isSafeMediaUrl(input.dataUri)) {
      throw new Error("Invalid or unsafe upload dataUri.");
    }
    if (!isValidDimensions(input.dimensions)) {
      throw new Error("Upload dimensions must have positive finite width and height.");
    }
    const license = input.license ?? "original";
    if (!isAllowedImageLicense(license)) {
      throw new Error(
        `Invalid upload license "${String(license)}". Allowed licenses: ${ALLOWED_IMAGE_LICENSES.join(", ")}.`,
      );
    }

    const name = input.name.trim() || "Untitled Upload";
    const hash = input.hash?.trim() || computeContentHash(input.dataUri);
    const mimeType =
      input.mimeType?.trim().toLowerCase() || inferMimeTypeFromDataUri(input.dataUri);
    const byteSize =
      typeof input.byteSize === "number" && Number.isFinite(input.byteSize) && input.byteSize >= 0
        ? Math.floor(input.byteSize)
        : estimateDataUriBytes(input.dataUri);
    const timestamp = now();
    const source = input.source?.trim() || "user-upload";
    const attribution = input.attribution?.trim() || undefined;

    const existingIndex = entries.findIndex((entry) => entry.hash === hash);
    if (existingIndex !== -1) {
      const existing = entries[existingIndex];
      const updated: RecentUploadItem = {
        ...existing,
        name: input.name.trim() || existing.name,
        mimeType: input.mimeType?.trim().toLowerCase() || existing.mimeType,
        dimensions: cloneDimensions(input.dimensions),
        byteSize,
        license,
        source,
        attribution: attribution ?? existing.attribution,
        lastUsedAtMs: timestamp,
      };
      entries.splice(existingIndex, 1);
      if (maxItems > 0) {
        entries.unshift(updated);
      }
      return cloneUploadItem(updated);
    }

    const created: RecentUploadItem = {
      id: input.id?.trim() || generateId(),
      name,
      mimeType,
      dataUri: input.dataUri,
      dimensions: cloneDimensions(input.dimensions),
      byteSize,
      hash,
      license,
      source,
      attribution,
      createdAtMs:
        typeof input.createdAtMs === "number" && Number.isFinite(input.createdAtMs)
          ? input.createdAtMs
          : timestamp,
      lastUsedAtMs: timestamp,
    };

    if (maxItems > 0) {
      entries.unshift(created);
      if (entries.length > maxItems) {
        entries = entries.slice(0, maxItems);
      }
    }

    return cloneUploadItem(created);
  }

  if (options.initialItems) {
    for (const item of options.initialItems) {
      add(item);
    }
  }

  return {
    get maxItems(): number {
      return maxItems;
    },
    get size(): number {
      return entries.length;
    },
    add,
    list(): RecentUploadItem[] {
      return entries.map(cloneUploadItem);
    },
    getById(id: string): RecentUploadItem | null {
      const match = entries.find((entry) => entry.id === id);
      return match ? cloneUploadItem(match) : null;
    },
    getByHash(hash: string): RecentUploadItem | null {
      const normalized = hash.trim();
      const match = entries.find((entry) => entry.hash === normalized);
      return match ? cloneUploadItem(match) : null;
    },
    remove(id: string): boolean {
      const idx = entries.findIndex((entry) => entry.id === id);
      if (idx === -1) {
        return false;
      }
      entries.splice(idx, 1);
      return true;
    },
    clear(): void {
      entries = [];
    },
  };
}

/**
 * Built-in `$0` original and CC0 stock backdrop catalog (PRJ-4560).
 * Self-contained inline SVGs so search works deterministically offline.
 */
export const BUILTIN_STOCK_IMAGE_CATALOG: readonly StockImageItem[] = [
  {
    id: "stock-comic-burst",
    title: "Comic Action Burst",
    url: buildSvgDataUri(
      `<rect width="800" height="600" fill="#facc15"/><polygon points="400,20 460,210 660,110 540,265 780,300 540,340 660,500 460,395 400,580 340,395 140,500 260,340 20,300 260,265 140,110 340,210" fill="#ef4444" stroke="#18181b" stroke-width="10"/>`,
      "Comic action burst backdrop",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#facc15"/><polygon points="160,10 184,84 264,44 216,106 312,120 216,136 264,200 184,158 160,232 136,158 56,200 104,136 8,120 104,106 56,44 136,84" fill="#ef4444" stroke="#18181b" stroke-width="4"/>`,
      "Comic action burst thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "original",
    verified: true,
    tags: ["comic", "burst", "yellow", "red", "action", "backdrop"],
    author: "meme.humza.website",
    attribution: "Original built-in artwork",
  },
  {
    id: "stock-retro-grid",
    title: "Synthwave Sunset Grid",
    url: buildSvgDataUri(
      `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset="1" stop-color="#be185d"/></linearGradient></defs><rect width="800" height="360" fill="url(#sky)"/><circle cx="400" cy="280" r="110" fill="#fb923c"/><rect y="360" width="800" height="240" fill="#09090b"/><path d="M0 400 H800 M0 450 H800 M0 515 H800 M400 360 L0 600 M400 360 L200 600 M400 360 L400 600 M400 360 L600 600 M400 360 L800 600" stroke="#e879f9" stroke-width="3"/>`,
      "Synthwave sunset grid backdrop",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="144" fill="#312e81"/><circle cx="160" cy="112" r="44" fill="#fb923c"/><rect y="144" width="320" height="96" fill="#09090b"/><path d="M0 165 H320 M0 195 H320 M160 144 L0 240 M160 144 L160 240 M160 144 L320 240" stroke="#e879f9" stroke-width="2"/>`,
      "Synthwave sunset grid thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "original",
    verified: true,
    tags: ["retro", "synthwave", "grid", "neon", "vaporwave", "sunset"],
    author: "meme.humza.website",
    attribution: "Original built-in artwork",
  },
  {
    id: "stock-breaking-news",
    title: "Breaking News Lower Third",
    url: buildSvgDataUri(
      `<rect width="800" height="600" fill="#0f172a"/><rect x="0" y="420" width="800" height="110" fill="#dc2626"/><rect x="0" y="530" width="800" height="70" fill="#f8fafc"/><rect x="36" y="388" width="230" height="44" fill="#facc15"/><text x="52" y="418" font-family="sans-serif" font-size="24" font-weight="900" fill="#18181b">BREAKING</text>`,
      "Breaking news broadcast layout",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#0f172a"/><rect x="0" y="168" width="320" height="44" fill="#dc2626"/><rect x="0" y="212" width="320" height="28" fill="#f8fafc"/><rect x="14" y="155" width="92" height="18" fill="#facc15"/>`,
      "Breaking news thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "cc0",
    verified: true,
    tags: ["news", "breaking", "broadcast", "banner", "template", "tv"],
    author: "Public Meme Commons",
    attribution: "CC0 1.0 Universal",
  },
  {
    id: "stock-whiteboard",
    title: "Lecture Whiteboard Frame",
    url: buildSvgDataUri(
      `<rect width="800" height="600" fill="#cbd5e1"/><rect x="44" y="44" width="712" height="480" rx="14" fill="#f8fafc" stroke="#64748b" stroke-width="14"/><rect x="260" y="524" width="280" height="20" rx="4" fill="#475569"/>`,
      "Clean lecture whiteboard frame",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#cbd5e1"/><rect x="18" y="18" width="284" height="192" rx="6" fill="#f8fafc" stroke="#64748b" stroke-width="6"/>`,
      "Lecture whiteboard thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "cc0",
    verified: true,
    tags: ["whiteboard", "presentation", "sign", "explain", "clean", "minimal"],
    author: "Public Meme Commons",
    attribution: "CC0 1.0 Universal",
  },
  {
    id: "stock-graph-paper",
    title: "Blueprint Graph Paper",
    url: buildSvgDataUri(
      `<defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#93c5fd" stroke-width="1.5" opacity="0.45"/></pattern></defs><rect width="800" height="600" fill="#1d4ed8"/><rect width="800" height="600" fill="url(#grid)"/>`,
      "Blueprint graph paper background",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#1d4ed8"/><path d="M0 60 H320 M0 120 H320 M0 180 H320 M80 0 V240 M160 0 V240 M240 0 V240" stroke="#93c5fd" stroke-width="1.5" opacity="0.5"/>`,
      "Blueprint graph paper thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "public-domain",
    verified: true,
    tags: ["blueprint", "grid", "graph", "chart", "engineering", "blue"],
    author: "Public Domain",
    attribution: "Public Domain Dedication",
  },
  {
    id: "stock-gradient-sky",
    title: "Pastel Sky Gradient",
    url: buildSvgDataUri(
      `<defs><linearGradient id="pastel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bae6fd"/><stop offset="0.5" stop-color="#fbcfe8"/><stop offset="1" stop-color="#fde68a"/></linearGradient></defs><rect width="800" height="600" fill="url(#pastel)"/>`,
      "Soft pastel sky gradient",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<defs><linearGradient id="pastelT" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bae6fd"/><stop offset="1" stop-color="#fde68a"/></linearGradient></defs><rect width="320" height="240" fill="url(#pastelT)"/>`,
      "Pastel sky gradient thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "cc0",
    verified: true,
    tags: ["gradient", "pastel", "sky", "quote", "aesthetic", "background"],
    author: "Public Meme Commons",
    attribution: "CC0 1.0 Universal",
  },
  {
    id: "stock-halftone-dark",
    title: "Dark Studio Spotlight",
    url: buildSvgDataUri(
      `<defs><radialGradient id="spot" cx="50%" cy="35%" r="60%"><stop offset="0" stop-color="#3f3f46"/><stop offset="1" stop-color="#09090b"/></radialGradient></defs><rect width="800" height="600" fill="url(#spot)"/>`,
      "Dark studio spotlight backdrop",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#18181b"/><circle cx="160" cy="84" r="90" fill="#3f3f46" opacity="0.55"/>`,
      "Dark studio spotlight thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "original",
    verified: true,
    tags: ["dark", "spotlight", "studio", "dramatic", "caption", "minimal"],
    author: "meme.humza.website",
    attribution: "Original built-in artwork",
  },
  {
    id: "stock-corkboard",
    title: "Conspiracy Corkboard",
    url: buildSvgDataUri(
      `<rect width="800" height="600" fill="#b45309"/><rect x="28" y="28" width="744" height="544" fill="#d97706" stroke="#78350f" stroke-width="18"/><line x1="180" y1="150" x2="430" y2="290" stroke="#dc2626" stroke-width="5"/><line x1="430" y1="290" x2="620" y2="170" stroke="#dc2626" stroke-width="5"/><line x1="430" y1="290" x2="260" y2="430" stroke="#dc2626" stroke-width="5"/><rect x="120" y="95" width="120" height="100" fill="#fef3c7"/><rect x="370" y="230" width="120" height="100" fill="#fef3c7"/><rect x="560" y="120" width="120" height="100" fill="#fef3c7"/><rect x="200" y="375" width="120" height="100" fill="#fef3c7"/>`,
      "Red string conspiracy corkboard",
    ),
    thumbnailUrl: buildSvgDataUri(
      `<rect width="320" height="240" fill="#b45309"/><rect x="12" y="12" width="296" height="216" fill="#d97706" stroke="#78350f" stroke-width="8"/><line x1="72" y1="60" x2="172" y2="116" stroke="#dc2626" stroke-width="3"/><line x1="172" y1="116" x2="248" y2="68" stroke="#dc2626" stroke-width="3"/>`,
      "Corkboard thumbnail",
      320,
      240,
    ),
    dimensions: { width: 800, height: 600 },
    provider: "local",
    license: "public-domain",
    verified: true,
    tags: ["corkboard", "conspiracy", "theory", "notes", "board", "red-string"],
    author: "Public Domain",
    attribution: "Public Domain Dedication",
  },
];

/**
 * Strictly filters stock image candidates to verified entries carrying an
 * allowed license (`original | cc0 | public-domain | licensed`), safe URLs,
 * and valid dimensions. Unverified or unlicensed sources are always rejected.
 */
export function filterVerifiedLicensedStockImages(
  candidates: readonly StockImageItem[],
  query: StockSearchQuery = {},
): { items: StockImageItem[]; rejectedCount: number } {
  const requireVerified = query.requireVerified ?? true;
  const minWidth =
    typeof query.minWidth === "number" && Number.isFinite(query.minWidth)
      ? query.minWidth
      : 0;
  const minHeight =
    typeof query.minHeight === "number" && Number.isFinite(query.minHeight)
      ? query.minHeight
      : 0;

  const allowedSubset =
    query.licenses && query.licenses.length > 0
      ? new Set(query.licenses.filter((license) => isAllowedImageLicense(license)))
      : LICENSE_SET;

  const items: StockImageItem[] = [];
  let rejectedCount = 0;

  for (const candidate of candidates) {
    const validLicense =
      isAllowedImageLicense(candidate.license) && allowedSubset.has(candidate.license);
    const validVerification = !requireVerified || candidate.verified === true;
    const validUrls =
      isSafeMediaUrl(candidate.url) && isSafeMediaUrl(candidate.thumbnailUrl);
    const validDims =
      isValidDimensions(candidate.dimensions) &&
      candidate.dimensions.width >= minWidth &&
      candidate.dimensions.height >= minHeight;

    if (!validLicense || !validVerification || !validUrls || !validDims) {
      rejectedCount += 1;
      continue;
    }

    items.push(cloneStockItem(candidate));
  }

  return { items, rejectedCount };
}

/**
 * Creates a `$0` local stock search adapter backed by the built-in catalog.
 */
export function createLocalStockSearchAdapter(
  catalog: readonly StockImageItem[] = BUILTIN_STOCK_IMAGE_CATALOG,
): StockSearchAdapter {
  return {
    id: "local",
    name: "Built-in Original & CC0 Catalog",
    requiresApiKey: false,
    isConfigured: () => true,
    async search(query: StockSearchQuery): Promise<StockSearchResult> {
      const tokens = tokenizeQuery(query.query);
      const limit = normalizeLimit(query.limit, 20);
      const filtered = filterVerifiedLicensedStockImages(catalog, query);
      const matched = filtered.items.filter((item) =>
        matchesTokens(tokens, [item.title, item.author, item.provider, ...item.tags]),
      );

      return {
        provider: "local",
        items: matched.slice(0, limit),
        totalMatched: matched.length,
        rejectedCount: filtered.rejectedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

/**
 * Creates a pluggable Unsplash stock search adapter (reads `UNSPLASH_ACCESS_KEY`).
 * Contains zero hardcoded secrets.
 */
export function createUnsplashStockAdapter(
  config: RemoteAdapterConfig = {},
): StockSearchAdapter {
  const baseUrl = (config.baseUrl ?? "https://api.unsplash.com").replace(/\/+$/, "");

  return {
    id: "unsplash",
    name: "Unsplash",
    requiresApiKey: true,
    envKey: UNSPLASH_ENV_KEY,
    isConfigured: (env) => Boolean(resolveApiKey(UNSPLASH_ENV_KEY, config, env)),
    async search(query: StockSearchQuery): Promise<StockSearchResult> {
      const apiKey = resolveApiKey(UNSPLASH_ENV_KEY, config);
      if (!apiKey) {
        throw new Error(`Unsplash adapter is not configured (missing ${UNSPLASH_ENV_KEY}).`);
      }
      const fetcher = config.fetcher ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable for Unsplash stock search.");
      }

      const limit = normalizeLimit(query.limit, 20);
      const searchUrl = new URL(`${baseUrl}/search/photos`);
      searchUrl.searchParams.set("query", query.query?.trim() || "meme background");
      searchUrl.searchParams.set("per_page", String(Math.max(1, Math.min(30, limit))));
      searchUrl.searchParams.set("content_filter", "high");

      const response = await fetcher(searchUrl.toString(), {
        headers: {
          Authorization: `Client-ID ${apiKey}`,
          Accept: "application/json",
        },
      });
      if (!response.ok) {
        throw new Error(`Unsplash search failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as unknown;
      const rawResults =
        isRecord(payload) && Array.isArray(payload.results) ? payload.results : [];

      const candidates: StockImageItem[] = rawResults.map((entry, idx) => {
        const record = isRecord(entry) ? entry : {};
        const urls = isRecord(record.urls) ? record.urls : {};
        const user = isRecord(record.user) ? record.user : {};
        const author = typeof user.name === "string" ? user.name.trim() : "";
        const id = typeof record.id === "string" ? record.id : `unsplash-${idx}`;
        const url = typeof urls.regular === "string" ? urls.regular : "";
        const thumb = typeof urls.small === "string" ? urls.small : url;
        const verified = Boolean(record.id && url && author);

        return {
          id,
          title:
            (typeof record.alt_description === "string" && record.alt_description.trim()) ||
            (typeof record.description === "string" && record.description.trim()) ||
            "Unsplash Photo",
          url,
          thumbnailUrl: thumb,
          dimensions: {
            width: typeof record.width === "number" ? record.width : 0,
            height: typeof record.height === "number" ? record.height : 0,
          },
          provider: "unsplash",
          license: "licensed",
          verified,
          tags: Array.isArray(record.tags)
            ? record.tags
                .map((tag) =>
                  isRecord(tag) && typeof tag.title === "string" ? tag.title : "",
                )
                .filter(Boolean)
            : [],
          author: author || undefined,
          attribution: author ? `Photo by ${author} on Unsplash` : "Unsplash License",
        };
      });

      const filtered = filterVerifiedLicensedStockImages(candidates, query);
      return {
        provider: "unsplash",
        items: filtered.items.slice(0, limit),
        totalMatched: filtered.items.length,
        rejectedCount: filtered.rejectedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

/**
 * Creates a pluggable Pexels stock search adapter (reads `PEXELS_API_KEY`).
 * Contains zero hardcoded secrets.
 */
export function createPexelsStockAdapter(
  config: RemoteAdapterConfig = {},
): StockSearchAdapter {
  const baseUrl = (config.baseUrl ?? "https://api.pexels.com").replace(/\/+$/, "");

  return {
    id: "pexels",
    name: "Pexels",
    requiresApiKey: true,
    envKey: PEXELS_ENV_KEY,
    isConfigured: (env) => Boolean(resolveApiKey(PEXELS_ENV_KEY, config, env)),
    async search(query: StockSearchQuery): Promise<StockSearchResult> {
      const apiKey = resolveApiKey(PEXELS_ENV_KEY, config);
      if (!apiKey) {
        throw new Error(`Pexels adapter is not configured (missing ${PEXELS_ENV_KEY}).`);
      }
      const fetcher = config.fetcher ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable for Pexels stock search.");
      }

      const limit = normalizeLimit(query.limit, 20);
      const searchUrl = new URL(`${baseUrl}/v1/search`);
      searchUrl.searchParams.set("query", query.query?.trim() || "background");
      searchUrl.searchParams.set("per_page", String(Math.max(1, Math.min(80, limit))));

      const response = await fetcher(searchUrl.toString(), {
        headers: {
          Authorization: apiKey,
          Accept: "application/json",
        },
      });
      if (!response.ok) {
        throw new Error(`Pexels search failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as unknown;
      const rawPhotos =
        isRecord(payload) && Array.isArray(payload.photos) ? payload.photos : [];

      const candidates: StockImageItem[] = rawPhotos.map((entry, idx) => {
        const record = isRecord(entry) ? entry : {};
        const src = isRecord(record.src) ? record.src : {};
        const url = typeof src.large === "string" ? src.large : typeof src.original === "string" ? src.original : "";
        const thumb = typeof src.medium === "string" ? src.medium : url;
        const author =
          typeof record.photographer === "string" ? record.photographer.trim() : "";
        const verified = Boolean(record.id && url && author);

        return {
          id: record.id !== undefined ? String(record.id) : `pexels-${idx}`,
          title:
            (typeof record.alt === "string" && record.alt.trim()) || "Pexels Photo",
          url,
          thumbnailUrl: thumb,
          dimensions: {
            width: typeof record.width === "number" ? record.width : 0,
            height: typeof record.height === "number" ? record.height : 0,
          },
          provider: "pexels",
          license: "licensed",
          verified,
          tags: [],
          author: author || undefined,
          attribution: author ? `Photo by ${author} on Pexels` : "Pexels License",
        };
      });

      const filtered = filterVerifiedLicensedStockImages(candidates, query);
      return {
        provider: "pexels",
        items: filtered.items.slice(0, limit),
        totalMatched: filtered.items.length,
        rejectedCount: filtered.rejectedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

/**
 * Creates a pluggable Tenor stock image search adapter (reads `TENOR_API_KEY`).
 * Contains zero hardcoded secrets.
 */
export function createTenorStockAdapter(
  config: RemoteAdapterConfig = {},
): StockSearchAdapter {
  const baseUrl = (config.baseUrl ?? "https://tenor.googleapis.com/v2").replace(/\/+$/, "");

  return {
    id: "tenor",
    name: "Tenor",
    requiresApiKey: true,
    envKey: TENOR_ENV_KEY,
    isConfigured: (env) => Boolean(resolveApiKey(TENOR_ENV_KEY, config, env)),
    async search(query: StockSearchQuery): Promise<StockSearchResult> {
      const apiKey = resolveApiKey(TENOR_ENV_KEY, config);
      if (!apiKey) {
        throw new Error(`Tenor adapter is not configured (missing ${TENOR_ENV_KEY}).`);
      }
      const fetcher = config.fetcher ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable for Tenor stock search.");
      }

      const limit = normalizeLimit(query.limit, 20);
      const searchUrl = new URL(`${baseUrl}/search`);
      searchUrl.searchParams.set("q", query.query?.trim() || "reaction");
      searchUrl.searchParams.set("key", apiKey);
      searchUrl.searchParams.set("limit", String(Math.max(1, Math.min(50, limit))));
      searchUrl.searchParams.set("contentfilter", "medium");
      searchUrl.searchParams.set("media_filter", "gif,tinygif");

      const response = await fetcher(searchUrl.toString(), {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Tenor search failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as unknown;
      const rawResults =
        isRecord(payload) && Array.isArray(payload.results) ? payload.results : [];

      const candidates: StockImageItem[] = rawResults.map((entry, idx) => {
        const record = isRecord(entry) ? entry : {};
        const formats = isRecord(record.media_formats) ? record.media_formats : {};
        const gif = isRecord(formats.gif) ? formats.gif : {};
        const tiny = isRecord(formats.tinygif) ? formats.tinygif : gif;
        const url = typeof gif.url === "string" ? gif.url : "";
        const thumb = typeof tiny.url === "string" ? tiny.url : url;
        const dims = Array.isArray(gif.dims) ? gif.dims : [];

        return {
          id: typeof record.id === "string" ? record.id : `tenor-${idx}`,
          title:
            (typeof record.content_description === "string" &&
              record.content_description.trim()) ||
            (typeof record.title === "string" && record.title.trim()) ||
            "Tenor Media",
          url,
          thumbnailUrl: thumb,
          dimensions: {
            width: typeof dims[0] === "number" ? dims[0] : 0,
            height: typeof dims[1] === "number" ? dims[1] : 0,
          },
          provider: "tenor",
          license: "licensed",
          verified: Boolean(record.id && url),
          tags: Array.isArray(record.tags)
            ? record.tags.filter((tag): tag is string => typeof tag === "string")
            : [],
          attribution: "Powered by Tenor",
        };
      });

      const filtered = filterVerifiedLicensedStockImages(candidates, query);
      return {
        provider: "tenor",
        items: filtered.items.slice(0, limit),
        totalMatched: filtered.items.length,
        rejectedCount: filtered.rejectedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

function resolveStockAdapter(options: StockSearchOptions): StockSearchAdapter {
  if (options.adapter) {
    return options.adapter;
  }

  const remoteConfig: RemoteAdapterConfig = {
    env: options.env,
    fetcher: options.fetcher,
  };
  const available: readonly StockSearchAdapter[] = options.adapters ?? [
    createLocalStockSearchAdapter(),
    createUnsplashStockAdapter(remoteConfig),
    createPexelsStockAdapter(remoteConfig),
    createTenorStockAdapter(remoteConfig),
  ];

  if (options.provider) {
    const requested = available.find((adapter) => adapter.id === options.provider);
    if (requested) {
      return requested;
    }
    throw new Error(`Unknown stock image provider "${options.provider}".`);
  }

  const localAdapter = available.find((adapter) => adapter.id === "local");
  return localAdapter ?? createLocalStockSearchAdapter();
}

/**
 * Searches stock images through a provider-agnostic adapter (PRJ-4560).
 * Defaults to the built-in `$0` original/CC0 catalog and strictly enforces
 * license (`original | cc0 | public-domain | licensed`) and verification checks.
 */
export async function searchStockImages(
  options: StockSearchOptions = {},
): Promise<StockSearchResult> {
  const allowFallback = options.allowFallback ?? true;
  const limit = normalizeLimit(options.limit, 20);
  const query: StockSearchQuery = {
    query: options.query,
    limit,
    licenses: options.licenses,
    requireVerified: options.requireVerified ?? true,
    minWidth: options.minWidth,
    minHeight: options.minHeight,
  };

  const adapter = resolveStockAdapter(options);
  const localFallback = createLocalStockSearchAdapter();

  async function runFallback(): Promise<StockSearchResult> {
    const fallbackResult = await localFallback.search(query);
    return {
      ...fallbackResult,
      usedFallback: true,
      estimatedCostUsd: 0,
    };
  }

  if (adapter.requiresApiKey && !adapter.isConfigured(options.env)) {
    if (allowFallback) {
      return runFallback();
    }
    throw new Error(
      `Stock provider "${adapter.id}" is not configured${adapter.envKey ? ` (missing ${adapter.envKey})` : ""}.`,
    );
  }

  try {
    const rawResult = await adapter.search(query);
    const filtered = filterVerifiedLicensedStockImages(rawResult.items, query);
    const totalMatched = Math.max(
      filtered.items.length,
      rawResult.totalMatched - filtered.rejectedCount,
    );
    return {
      provider: rawResult.provider,
      items: filtered.items.slice(0, limit),
      totalMatched,
      rejectedCount: rawResult.rejectedCount + filtered.rejectedCount,
      usedFallback: rawResult.usedFallback,
      estimatedCostUsd: rawResult.estimatedCostUsd ?? 0,
    };
  } catch (error) {
    if (allowFallback && adapter.id !== "local") {
      return runFallback();
    }
    throw error;
  }
}

/**
 * Deterministic local `$0` GIF sticker fallback catalog (PRJ-4563).
 * Original inline vector stickers spanning `g`, `pg`, and `pg-13` ratings.
 */
export const BUILTIN_GIF_STICKER_CATALOG: readonly GifStickerItem[] = [
  {
    id: "gif-sparkles-g",
    title: "Sparkles Pop",
    url: buildSvgDataUri(
      `<circle cx="64" cy="64" r="50" fill="#fef08a" stroke="#18181b" stroke-width="5"/><path d="M64 18 L73 52 L106 64 L73 76 L64 110 L55 76 L22 64 L55 52 Z" fill="#f59e0b"/>`,
      "Sparkles pop sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="64" cy="64" r="46" fill="#fef08a"/><path d="M64 20 L72 52 L104 64 L72 76 L64 108 L56 76 L24 64 L56 52 Z" fill="#f59e0b"/>`,
      "Sparkles pop preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "g",
    tags: ["sparkle", "magic", "cute", "celebrate", "happy", "win"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-thumbs-up-g",
    title: "Thumbs Up Approved",
    url: buildSvgDataUri(
      `<circle cx="64" cy="64" r="52" fill="#22c55e" stroke="#18181b" stroke-width="5"/><rect x="34" y="60" width="20" height="32" rx="4" fill="#ffffff"/><path d="M54 62 L68 34 C72 28 80 32 78 40 L74 56 H92 C98 56 101 62 98 68 L90 88 C88 92 84 94 78 94 H54 Z" fill="#ffffff"/>`,
      "Thumbs up sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="64" cy="64" r="48" fill="#22c55e"/><rect x="36" y="60" width="18" height="30" rx="4" fill="#ffffff"/>`,
      "Thumbs up preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "g",
    tags: ["thumbs up", "approve", "good", "yes", "nice", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-confetti-g",
    title: "Party Confetti Burst",
    url: buildSvgDataUri(
      `<polygon points="64,14 84,54 114,54 88,78 98,112 64,92 30,112 40,78 14,54 44,54" fill="#38bdf8" stroke="#18181b" stroke-width="5"/><circle cx="30" cy="30" r="8" fill="#f43f5e"/><circle cx="100" cy="32" r="8" fill="#facc15"/><circle cx="98" cy="100" r="7" fill="#a855f7"/>`,
      "Party confetti burst sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="32" cy="32" r="10" fill="#f43f5e"/><circle cx="96" cy="36" r="10" fill="#facc15"/><circle cx="64" cy="64" r="24" fill="#38bdf8"/>`,
      "Party confetti preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "g",
    tags: ["party", "confetti", "celebrate", "congrats", "hype"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-loading-pg",
    title: "Brain Loading Spinner",
    url: buildSvgDataUri(
      `<circle cx="64" cy="64" r="46" fill="none" stroke="#e4e4e7" stroke-width="14"/><path d="M64 18 A46 46 0 0 1 110 64" fill="none" stroke="#6366f1" stroke-width="14" stroke-linecap="round"/>`,
      "Brain loading spinner sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="64" cy="64" r="42" fill="none" stroke="#6366f1" stroke-width="12"/>`,
      "Loading spinner preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg",
    tags: ["loading", "buffering", "thinking", "brain", "wait", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-side-eye-pg",
    title: "Suspicious Side Eye",
    url: buildSvgDataUri(
      `<circle cx="64" cy="64" r="52" fill="#facc15" stroke="#18181b" stroke-width="6"/><ellipse cx="44" cy="54" rx="12" ry="9" fill="#fff" stroke="#18181b" stroke-width="4"/><ellipse cx="84" cy="54" rx="12" ry="9" fill="#fff" stroke="#18181b" stroke-width="4"/><circle cx="50" cy="54" r="5" fill="#18181b"/><circle cx="90" cy="54" r="5" fill="#18181b"/><line x1="44" y1="84" x2="84" y2="80" stroke="#18181b" stroke-width="5" stroke-linecap="round"/>`,
      "Suspicious side eye sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="64" cy="64" r="48" fill="#facc15"/><circle cx="50" cy="54" r="6" fill="#18181b"/><circle cx="90" cy="54" r="6" fill="#18181b"/>`,
      "Side eye preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg",
    tags: ["side eye", "sus", "suspicious", "shade", "doubt", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-facepalm-pg",
    title: "Certified Facepalm",
    url: buildSvgDataUri(
      `<circle cx="64" cy="64" r="52" fill="#fb923c" stroke="#18181b" stroke-width="6"/><rect x="26" y="42" width="46" height="44" rx="14" fill="#fed7aa" stroke="#18181b" stroke-width="5"/><line x1="80" y1="54" x2="96" y2="54" stroke="#18181b" stroke-width="5" stroke-linecap="round"/>`,
      "Certified facepalm sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<circle cx="64" cy="64" r="48" fill="#fb923c"/><rect x="28" y="44" width="42" height="40" rx="12" fill="#fed7aa"/>`,
      "Facepalm preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg",
    tags: ["facepalm", "sigh", "oops", "fail", "bruh", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-this-is-fine-pg",
    title: "Tiny Fire Vibe",
    url: buildSvgDataUri(
      `<path d="M64 14 C86 40 104 58 98 86 C94 106 80 116 64 116 C48 116 34 106 30 86 C24 58 42 40 64 14 Z" fill="#f97316" stroke="#18181b" stroke-width="5"/><path d="M64 46 C76 62 84 74 80 90 C78 100 72 106 64 106 C56 106 50 100 48 90 C44 74 52 62 64 46 Z" fill="#fde047"/>`,
      "Fire vibe sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<path d="M64 20 C84 44 98 62 94 86 C90 104 78 114 64 114 C50 114 38 104 34 86 C30 62 44 44 64 20 Z" fill="#f97316"/>`,
      "Fire vibe preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg",
    tags: ["fire", "lit", "chaos", "hot take", "meme", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-hot-mess-pg13",
    title: "Dumpster Chaos Badge",
    url: buildSvgDataUri(
      `<rect x="18" y="54" width="92" height="58" rx="8" fill="#15803d" stroke="#18181b" stroke-width="5"/><path d="M36 54 C42 28 56 26 60 54 C68 20 82 26 88 54" fill="#f97316" stroke="#18181b" stroke-width="4"/><text x="64" y="92" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#fef08a">YIKES</text>`,
      "Dumpster chaos badge sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<rect x="20" y="56" width="88" height="54" rx="8" fill="#15803d"/><text x="64" y="90" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#fef08a">YIKES</text>`,
      "Chaos badge preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg-13",
    tags: ["yikes", "chaos", "roast", "sarcasm", "edgy", "reaction"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
  {
    id: "gif-red-flag-pg13",
    title: "Giant Red Flag",
    url: buildSvgDataUri(
      `<line x1="30" y1="18" x2="30" y2="112" stroke="#18181b" stroke-width="8" stroke-linecap="round"/><polygon points="34,22 108,42 34,68" fill="#dc2626" stroke="#18181b" stroke-width="5"/>`,
      "Giant red flag sticker",
      128,
      128,
    ),
    previewUrl: buildSvgDataUri(
      `<line x1="30" y1="20" x2="30" y2="110" stroke="#18181b" stroke-width="7"/><polygon points="34,24 104,42 34,64" fill="#dc2626"/>`,
      "Red flag preview",
      128,
      128,
    ),
    dimensions: { width: 128, height: 128 },
    provider: "local",
    rating: "pg-13",
    tags: ["red flag", "warning", "dating", "drama", "shade", "meme"],
    isSticker: true,
    license: "original",
    attribution: "Original built-in sticker",
  },
];

function containsUnsafeSafeModeTerm(item: GifStickerItem): boolean {
  const haystack = [item.title, ...item.tags].join(" ").toLowerCase();
  return UNSAFE_SAFE_MODE_TERMS.some((term) => {
    const pattern = new RegExp(`\\b${term}\\b`, "i");
    return pattern.test(haystack);
  });
}

/**
 * Strictly filters GIF stickers by rating ceiling (`g | pg | pg-13`),
 * safe-mode term enforcement, URL safety, sticker flag, and valid dimensions.
 */
export function filterSafeGifStickers(
  candidates: readonly GifStickerItem[],
  query: GifSearchQuery = {},
): { items: GifStickerItem[]; blockedCount: number; rating: GifRating; safeMode: boolean } {
  const maxRating = normalizeGifRating(query.rating);
  const safeMode = query.safeMode ?? true;
  const stickersOnly = query.stickersOnly ?? true;
  const maxRank = GIF_RATING_RANK[maxRating];

  const items: GifStickerItem[] = [];
  let blockedCount = 0;

  for (const candidate of candidates) {
    const rawRating =
      typeof candidate.rating === "string"
        ? candidate.rating.trim().toLowerCase()
        : "";
    if (!isAllowedGifRating(rawRating)) {
      blockedCount += 1;
      continue;
    }
    if (GIF_RATING_RANK[rawRating] > maxRank) {
      blockedCount += 1;
      continue;
    }
    if (safeMode && containsUnsafeSafeModeTerm(candidate)) {
      blockedCount += 1;
      continue;
    }
    if (stickersOnly && !candidate.isSticker) {
      blockedCount += 1;
      continue;
    }
    if (!isSafeMediaUrl(candidate.url) || !isSafeMediaUrl(candidate.previewUrl)) {
      blockedCount += 1;
      continue;
    }
    if (!isValidDimensions(candidate.dimensions)) {
      blockedCount += 1;
      continue;
    }
    if (!isAllowedImageLicense(candidate.license)) {
      blockedCount += 1;
      continue;
    }

    items.push({
      ...cloneGifItem(candidate),
      rating: rawRating,
    });
  }

  return { items, blockedCount, rating: maxRating, safeMode };
}

/**
 * Creates a deterministic `$0` local GIF sticker adapter (PRJ-4563).
 */
export function createLocalGifStickerAdapter(
  catalog: readonly GifStickerItem[] = BUILTIN_GIF_STICKER_CATALOG,
): GifStickerSearchAdapter {
  return {
    id: "local",
    name: "Built-in Safe Sticker Catalog",
    requiresApiKey: false,
    isConfigured: () => true,
    async search(query: GifSearchQuery): Promise<GifSearchResult> {
      const tokens = tokenizeQuery(query.query);
      const limit = normalizeLimit(query.limit, 20);
      const filtered = filterSafeGifStickers(catalog, query);
      const matched = filtered.items.filter((item) =>
        matchesTokens(tokens, [item.title, item.provider, ...item.tags]),
      );

      return {
        provider: "local",
        rating: filtered.rating,
        safeMode: filtered.safeMode,
        items: matched.slice(0, limit),
        totalMatched: matched.length,
        blockedCount: filtered.blockedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

function mapRatingToTenorContentFilter(rating: GifRating, safeMode: boolean): string {
  if (rating === "g") {
    return "high";
  }
  if (safeMode || rating === "pg") {
    return "medium";
  }
  return "low";
}

function mapTenorContentFilterToRating(
  value: unknown,
  fallback: GifRating,
): GifRating {
  if (typeof value !== "string") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (isAllowedGifRating(normalized)) {
    return normalized;
  }
  if (normalized === "high") {
    return "g";
  }
  if (normalized === "medium") {
    return "pg";
  }
  if (normalized === "low") {
    return "pg-13";
  }
  // Unrecognized/off content rating fails closed by returning it as-is so filter blocks it.
  return normalized as GifRating;
}

/**
 * Creates a pluggable Tenor GIF sticker adapter (reads `TENOR_API_KEY`).
 * Contains zero hardcoded secrets.
 */
export function createTenorGifStickerAdapter(
  config: RemoteAdapterConfig = {},
): GifStickerSearchAdapter {
  const baseUrl = (config.baseUrl ?? "https://tenor.googleapis.com/v2").replace(/\/+$/, "");

  return {
    id: "tenor",
    name: "Tenor Stickers",
    requiresApiKey: true,
    envKey: TENOR_ENV_KEY,
    isConfigured: (env) => Boolean(resolveApiKey(TENOR_ENV_KEY, config, env)),
    async search(query: GifSearchQuery): Promise<GifSearchResult> {
      const rating = normalizeGifRating(query.rating);
      const safeMode = query.safeMode ?? true;
      const stickersOnly = query.stickersOnly ?? true;
      const apiKey = resolveApiKey(TENOR_ENV_KEY, config);
      if (!apiKey) {
        throw new Error(`Tenor GIF adapter is not configured (missing ${TENOR_ENV_KEY}).`);
      }
      const fetcher = config.fetcher ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable for Tenor GIF search.");
      }

      const limit = normalizeLimit(query.limit, 20);
      const searchUrl = new URL(`${baseUrl}/search`);
      searchUrl.searchParams.set("q", query.query?.trim() || "reaction");
      searchUrl.searchParams.set("key", apiKey);
      searchUrl.searchParams.set("limit", String(Math.max(1, Math.min(50, limit))));
      searchUrl.searchParams.set(
        "contentfilter",
        mapRatingToTenorContentFilter(rating, safeMode),
      );
      searchUrl.searchParams.set("media_filter", "gif,tinygif");
      if (stickersOnly) {
        searchUrl.searchParams.set("searchfilter", "sticker");
      }

      const response = await fetcher(searchUrl.toString(), {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Tenor GIF search failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as unknown;
      const rawResults =
        isRecord(payload) && Array.isArray(payload.results) ? payload.results : [];

      const candidates: GifStickerItem[] = rawResults.map((entry, idx) => {
        const record = isRecord(entry) ? entry : {};
        const formats = isRecord(record.media_formats) ? record.media_formats : {};
        const gif = isRecord(formats.gif) ? formats.gif : {};
        const tiny = isRecord(formats.tinygif) ? formats.tinygif : gif;
        const dims = Array.isArray(gif.dims) ? gif.dims : [];
        const url = typeof gif.url === "string" ? gif.url : "";
        const previewUrl = typeof tiny.url === "string" ? tiny.url : url;

        return {
          id: typeof record.id === "string" ? record.id : `tenor-gif-${idx}`,
          title:
            (typeof record.content_description === "string" &&
              record.content_description.trim()) ||
            (typeof record.title === "string" && record.title.trim()) ||
            "Tenor Sticker",
          url,
          previewUrl,
          dimensions: {
            width: typeof dims[0] === "number" ? dims[0] : 0,
            height: typeof dims[1] === "number" ? dims[1] : 0,
          },
          provider: "tenor",
          rating: mapTenorContentFilterToRating(
            record.rating ?? record.content_rating,
            rating,
          ),
          tags: Array.isArray(record.tags)
            ? record.tags.filter((tag): tag is string => typeof tag === "string")
            : [],
          isSticker:
            typeof record.hasaudio === "boolean" ? !record.hasaudio : stickersOnly,
          license: "licensed",
          attribution: "Powered by Tenor",
        };
      });

      const filtered = filterSafeGifStickers(candidates, {
        ...query,
        rating,
        safeMode,
        stickersOnly,
      });

      return {
        provider: "tenor",
        rating: filtered.rating,
        safeMode: filtered.safeMode,
        items: filtered.items.slice(0, limit),
        totalMatched: filtered.items.length,
        blockedCount: filtered.blockedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

/**
 * Creates a pluggable Giphy GIF sticker adapter (reads `GIPHY_API_KEY`).
 * Contains zero hardcoded secrets.
 */
export function createGiphyGifStickerAdapter(
  config: RemoteAdapterConfig = {},
): GifStickerSearchAdapter {
  const baseUrl = (config.baseUrl ?? "https://api.giphy.com/v1").replace(/\/+$/, "");

  return {
    id: "giphy",
    name: "Giphy Stickers",
    requiresApiKey: true,
    envKey: GIPHY_ENV_KEY,
    isConfigured: (env) => Boolean(resolveApiKey(GIPHY_ENV_KEY, config, env)),
    async search(query: GifSearchQuery): Promise<GifSearchResult> {
      const rating = normalizeGifRating(query.rating);
      const safeMode = query.safeMode ?? true;
      const stickersOnly = query.stickersOnly ?? true;
      const apiKey = resolveApiKey(GIPHY_ENV_KEY, config);
      if (!apiKey) {
        throw new Error(`Giphy GIF adapter is not configured (missing ${GIPHY_ENV_KEY}).`);
      }
      const fetcher = config.fetcher ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable for Giphy GIF search.");
      }

      const limit = normalizeLimit(query.limit, 20);
      const endpoint = stickersOnly ? "stickers" : "gifs";
      const searchUrl = new URL(`${baseUrl}/${endpoint}/search`);
      searchUrl.searchParams.set("api_key", apiKey);
      searchUrl.searchParams.set("q", query.query?.trim() || "reaction");
      searchUrl.searchParams.set("limit", String(Math.max(1, Math.min(50, limit))));
      searchUrl.searchParams.set("rating", rating);

      const response = await fetcher(searchUrl.toString(), {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Giphy GIF search failed with HTTP ${response.status}.`);
      }

      const payload = (await response.json()) as unknown;
      const rawData =
        isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];

      const candidates: GifStickerItem[] = rawData.map((entry, idx) => {
        const record = isRecord(entry) ? entry : {};
        const images = isRecord(record.images) ? record.images : {};
        const original = isRecord(images.original) ? images.original : {};
        const fixedWidth = isRecord(images.fixed_width) ? images.fixed_width : original;
        const url = typeof original.url === "string" ? original.url : "";
        const previewUrl =
          typeof fixedWidth.url === "string" ? fixedWidth.url : url;
        const width = Number(original.width ?? fixedWidth.width ?? 0);
        const height = Number(original.height ?? fixedWidth.height ?? 0);
        const rawRating =
          typeof record.rating === "string"
            ? record.rating.trim().toLowerCase()
            : rating;

        return {
          id: typeof record.id === "string" ? record.id : `giphy-${idx}`,
          title:
            (typeof record.title === "string" && record.title.trim()) ||
            "Giphy Sticker",
          url,
          previewUrl,
          dimensions: { width, height },
          provider: "giphy",
          rating: rawRating as GifRating,
          tags: Array.isArray(record.tags)
            ? record.tags.filter((tag): tag is string => typeof tag === "string")
            : [],
          isSticker: record.is_sticker === 1 || record.is_sticker === true || stickersOnly,
          license: "licensed",
          attribution: "Powered by GIPHY",
        };
      });

      const filtered = filterSafeGifStickers(candidates, {
        ...query,
        rating,
        safeMode,
        stickersOnly,
      });

      return {
        provider: "giphy",
        rating: filtered.rating,
        safeMode: filtered.safeMode,
        items: filtered.items.slice(0, limit),
        totalMatched: filtered.items.length,
        blockedCount: filtered.blockedCount,
        usedFallback: false,
        estimatedCostUsd: 0,
      };
    },
  };
}

function resolveGifAdapter(options: GifSearchOptions): GifStickerSearchAdapter {
  if (options.adapter) {
    return options.adapter;
  }

  const remoteConfig: RemoteAdapterConfig = {
    env: options.env,
    fetcher: options.fetcher,
  };
  const available: readonly GifStickerSearchAdapter[] = options.adapters ?? [
    createLocalGifStickerAdapter(),
    createTenorGifStickerAdapter(remoteConfig),
    createGiphyGifStickerAdapter(remoteConfig),
  ];

  if (options.provider) {
    const requested = available.find((adapter) => adapter.id === options.provider);
    if (requested) {
      return requested;
    }
    throw new Error(`Unknown GIF sticker provider "${options.provider}".`);
  }

  const localAdapter = available.find((adapter) => adapter.id === "local");
  return localAdapter ?? createLocalGifStickerAdapter();
}

/**
 * Searches GIF stickers through a provider-agnostic adapter (PRJ-4563).
 * Enforces `rating` (`g | pg | pg-13`, defaulting to `pg`) and strict safe-mode.
 * Falls back deterministically to the local `$0` catalog when unconfigured or offline.
 */
export async function searchGifStickers(
  options: GifSearchOptions = {},
): Promise<GifSearchResult> {
  const rating = normalizeGifRating(options.rating);
  const safeMode = options.safeMode ?? true;
  const stickersOnly = options.stickersOnly ?? true;
  const allowFallback = options.allowFallback ?? true;
  const limit = normalizeLimit(options.limit, 20);

  const query: GifSearchQuery = {
    query: options.query,
    limit,
    rating,
    safeMode,
    stickersOnly,
  };

  const adapter = resolveGifAdapter(options);
  const localFallback = createLocalGifStickerAdapter();

  async function runFallback(): Promise<GifSearchResult> {
    const fallbackResult = await localFallback.search(query);
    return {
      ...fallbackResult,
      usedFallback: true,
      estimatedCostUsd: 0,
    };
  }

  if (adapter.requiresApiKey && !adapter.isConfigured(options.env)) {
    if (allowFallback) {
      return runFallback();
    }
    throw new Error(
      `GIF sticker provider "${adapter.id}" is not configured${adapter.envKey ? ` (missing ${adapter.envKey})` : ""}.`,
    );
  }

  try {
    const rawResult = await adapter.search(query);
    const filtered = filterSafeGifStickers(rawResult.items, query);
    const totalMatched = Math.max(
      filtered.items.length,
      rawResult.totalMatched - filtered.blockedCount,
    );
    return {
      provider: rawResult.provider,
      rating: filtered.rating,
      safeMode: filtered.safeMode,
      items: filtered.items.slice(0, limit),
      totalMatched,
      blockedCount: rawResult.blockedCount + filtered.blockedCount,
      usedFallback: rawResult.usedFallback,
      estimatedCostUsd: rawResult.estimatedCostUsd ?? 0,
    };
  } catch (error) {
    if (allowFallback && adapter.id !== "local") {
      return runFallback();
    }
    throw error;
  }
}
