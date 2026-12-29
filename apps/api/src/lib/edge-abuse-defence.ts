/**
 * Edge Abuse Defence Controls (`slice-h`).
 *
 * Covers:
 * - PRJ-5015: Separate sandbox origin policy helper for user-generated content
 * - PRJ-5016: DOM XSS audit sanitizer for URL params, postMessage origins, and links
 * - PRJ-5018: Email header CRLF injection stripper & HTML email body escaper
 * - PRJ-5019: Endpoint rate-limit tier matrix (publish, upload, ai_gen, report, search, auth)
 * - PRJ-5020: Cloudflare Turnstile siteverify adapter (fail-closed when secret is missing)
 * - PRJ-5021: New-account trust tiers & velocity limits
 * - PRJ-5022: Outbound link spam / rel="nofollow ugc noopener noreferrer" annotator
 * - PRJ-5023: Report submission schema with reporter identity protection
 * - PRJ-5024: Moderation bulk-triage SLA helper
 * - PRJ-5025: Privacy-bounded ban-evasion risk scorer
 * - PRJ-5026: DDoS / cost-exhaustion budget alarm evaluator
 *
 * Pure, edge-safe helpers with zero Node-only dependencies.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Shared internal helpers
// ---------------------------------------------------------------------------

const HEADER_INJECTION_RE = /[;\r\n\0]/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const HEADER_STRIP_CHAR_RE = /[\r\n\u0000\u0085\u2028\u2029]/g;
const OTHER_CTRL_RE = /[\u0001-\u001f\u007f]/g;
const MULTI_SPACE_RE = /\s+/g;

const ACTIVE_UGC_CONTENT_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/xml",
  "application/xml",
  "application/javascript",
  "text/javascript",
  "application/x-javascript",
  "text/css",
]);

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function parseExactOrigin(raw: string): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  if (raw.length === 0 || raw !== raw.trim()) {
    return null;
  }
  if (raw === "*" || raw.toLowerCase() === "null" || CONTROL_CHAR_RE.test(raw)) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.origin !== raw) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function sanitizeDispositionFilename(filename: string): string {
  const base = filename
    .replace(HEADER_STRIP_CHAR_RE, "")
    .replace(OTHER_CTRL_RE, "")
    .replace(/[\\/]/g, "_")
    .replace(/["<>:|?*]/g, "_")
    .trim();
  if (base.length === 0) {
    return "download";
  }
  return base.slice(0, 128);
}

// ---------------------------------------------------------------------------
// PRJ-5015: Separate sandbox origin policy helper for user-generated content
// ---------------------------------------------------------------------------

export interface SandboxUgcHeadersOptions {
  /** Expected origin for UGC delivery (e.g. `https://ugc.meme.humza.website`). */
  sandboxOrigin?: string;
  /** Primary application origin; must differ from `sandboxOrigin`. */
  appOrigin?: string;
  /** Origins allowed to frame this UGC response. Defaults to `[]` (`'none'`). */
  frameAncestors?: readonly string[];
  /** MIME type of the UGC payload; active types (HTML/SVG/JS) force `attachment`. */
  contentType?: string;
  /** Explicit Content-Disposition override (active types still force `attachment`). */
  disposition?: "inline" | "attachment";
  /** Optional download filename for Content-Disposition (sanitized against injection). */
  filename?: string;
  /** Cross-Origin-Resource-Policy value. Defaults to `"cross-origin"`. */
  resourcePolicy?: "cross-origin" | "same-site" | "same-origin";
  /** Optional CORS Access-Control-Allow-Origin (must be an explicit origin, never `*`). */
  allowOrigin?: string;
  /** Emit Report-Only header instead of enforcing CSP. Defaults to `false`. */
  reportOnly?: boolean;
}

export function isActiveUgcContentType(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ACTIVE_UGC_CONTENT_TYPES.has(mime);
}

/**
 * Builds strict isolation headers for serving user-generated content from a
 * dedicated sandbox origin (PRJ-5015).
 *
 * - Enforces `default-src 'none'; sandbox` with zero script/style/object/form execution.
 * - Rejects configurations where `sandboxOrigin` matches `appOrigin`.
 * - Forces `Content-Disposition: attachment` for active MIME types (HTML, SVG, XML, JS, CSS).
 */
export function buildSandboxUgcHeaders(
  options: SandboxUgcHeadersOptions = {}
): Record<string, string> {
  if (options.sandboxOrigin !== undefined || options.appOrigin !== undefined) {
    const sandbox = options.sandboxOrigin ? parseExactOrigin(options.sandboxOrigin) : null;
    const app = options.appOrigin ? parseExactOrigin(options.appOrigin) : null;

    if (options.sandboxOrigin !== undefined && !sandbox) {
      throw new Error("Invalid sandboxOrigin: must be an exact http(s) origin");
    }
    if (options.appOrigin !== undefined && !app) {
      throw new Error("Invalid appOrigin: must be an exact http(s) origin");
    }
    if (sandbox && app && sandbox.toLowerCase() === app.toLowerCase()) {
      throw new Error("UGC sandbox origin must be separate from app origin");
    }
  }

  const sanitizedAncestors: string[] = [];
  if (options.frameAncestors && options.frameAncestors.length > 0) {
    const seen = new Set<string>();
    for (const raw of options.frameAncestors) {
      const trimmed = raw.trim();
      if (!trimmed) {
        continue;
      }
      if (HEADER_INJECTION_RE.test(trimmed)) {
        throw new Error(`Invalid frame-ancestors entry: ${JSON.stringify(trimmed)}`);
      }
      if (trimmed !== "'self'" && trimmed !== "'none'") {
        const origin = parseExactOrigin(trimmed);
        if (!origin) {
          throw new Error(`Invalid frame-ancestors origin: ${JSON.stringify(trimmed)}`);
        }
        if (!seen.has(origin)) {
          seen.add(origin);
          sanitizedAncestors.push(origin);
        }
      } else if (!seen.has(trimmed)) {
        seen.add(trimmed);
        sanitizedAncestors.push(trimmed);
      }
    }
  }

  const frameAncestorsValue =
    sanitizedAncestors.length > 0 ? sanitizedAncestors.join(" ") : "'none'";

  const csp = [
    "default-src 'none'",
    "sandbox",
    "img-src 'self' data: blob:",
    "media-src 'self'",
    "script-src 'none'",
    "style-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${frameAncestorsValue}`,
  ].join("; ");

  const cspHeaderName = options.reportOnly
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";

  const headers: Record<string, string> = {
    [cspHeaderName]: csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": options.resourcePolicy ?? "cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Frame-Options": frameAncestorsValue === "'none'" ? "DENY" : "SAMEORIGIN",
  };

  if (options.allowOrigin !== undefined) {
    const allowed = parseExactOrigin(options.allowOrigin);
    if (!allowed) {
      throw new Error("Invalid allowOrigin: must be an explicit http(s) origin");
    }
    headers["Access-Control-Allow-Origin"] = allowed;
    headers["Vary"] = "Origin";
  }

  const mustDownload = isActiveUgcContentType(options.contentType);
  const disposition = mustDownload ? "attachment" : (options.disposition ?? "attachment");

  if (options.filename !== undefined) {
    const safeName = sanitizeDispositionFilename(options.filename);
    headers["Content-Disposition"] = `${disposition}; filename="${safeName}"`;
  } else {
    headers["Content-Disposition"] = disposition;
  }

  return headers;
}

// ---------------------------------------------------------------------------
// PRJ-5016: DOM XSS audit sanitizer for URLs & postMessage origins
// ---------------------------------------------------------------------------

export interface SanitizeSafeUrlOptions {
  /** Allowed absolute URL protocols. Defaults to `["https:", "http:", "mailto:"]`. */
  allowedProtocols?: readonly string[];
  /** Allow relative paths (`/foo`, `./foo`, `../foo`, `?q=1`, `#hash`). Defaults to `true`. */
  allowRelative?: boolean;
  /** Optional host allowlist for `http:` / `https:` URLs (exact match). */
  allowedHosts?: readonly string[];
  /** Allow embedded userinfo credentials in `http:`/`https:` URLs. Defaults to `false`. */
  allowCredentials?: boolean;
}

const DEFAULT_ALLOWED_PROTOCOLS: readonly string[] = ["https:", "http:", "mailto:"];

/**
 * Validates and normalizes a URL from query parameters, markdown, or captions
 * to prevent DOM XSS (`javascript:`, `vbscript:`, `data:`, protocol-relative,
 * and control-character bypasses) (PRJ-5016).
 */
export function sanitizeSafeUrl(
  rawUrl: string | null | undefined,
  options: SanitizeSafeUrlOptions = {}
): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  // Reject any ASCII control chars anywhere (blocks `java\tscript:` / `java\nscript:`).
  if (CONTROL_CHAR_RE.test(rawUrl)) {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Block protocol-relative URLs and backslash-confusion prefixes.
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\/") ||
    trimmed.startsWith("\\")
  ) {
    return null;
  }

  const allowRelative = options.allowRelative ?? true;
  const isRelative =
    trimmed.startsWith("/") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("?") ||
    trimmed.startsWith("#");

  if (isRelative) {
    if (!allowRelative) {
      return null;
    }
    // Reject backslashes before query/fragment to prevent browser path confusion.
    const pathPart = trimmed.split(/[?#]/, 1)[0] ?? "";
    if (pathPart.includes("\\")) {
      return null;
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const allowedProtocols = (options.allowedProtocols ?? DEFAULT_ALLOWED_PROTOCOLS).map(
    (p) => p.toLowerCase()
  );
  if (!allowedProtocols.includes(parsed.protocol.toLowerCase())) {
    return null;
  }

  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    if (!(options.allowCredentials ?? false) && (parsed.username || parsed.password)) {
      return null;
    }
    if (options.allowedHosts && options.allowedHosts.length > 0) {
      const normalizedAllowed = new Set(
        options.allowedHosts.map((h) => h.trim().toLowerCase())
      );
      if (!normalizedAllowed.has(parsed.hostname.toLowerCase())) {
        return null;
      }
    }
  }

  return parsed.toString();
}

/**
 * Sanitizes untrusted URL query parameter text for safe display or logging.
 */
export function sanitizeUrlSearchParam(
  value: string | null | undefined,
  maxLength = 200
): string {
  if (typeof value !== "string") {
    return "";
  }
  const safeMax = Math.max(0, Math.floor(maxLength));
  return value
    .replace(HEADER_STRIP_CHAR_RE, "")
    .replace(OTHER_CTRL_RE, "")
    .replace(/[<>"'`]/g, "")
    .trim()
    .slice(0, safeMax);
}

/**
 * Strictly validates a `MessageEvent.origin` against an explicit allowlist of
 * exact `http(s)` origins. Rejects `"*"`, `"null"`, paths, userinfo, and
 * lookalike suffix domains (PRJ-5016).
 */
export function isTrustedPostMessageOrigin(
  origin: string | null | undefined,
  trustedOrigins: readonly string[]
): boolean {
  if (typeof origin !== "string" || trustedOrigins.length === 0) {
    return false;
  }
  const normalizedOrigin = parseExactOrigin(origin);
  if (!normalizedOrigin) {
    return false;
  }

  for (const candidate of trustedOrigins) {
    const normalizedCandidate = parseExactOrigin(candidate);
    if (normalizedCandidate && normalizedCandidate === normalizedOrigin) {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// PRJ-5018: Email header CRLF injection stripper & HTML email body escaper
// ---------------------------------------------------------------------------

export interface SanitizeEmailHeaderOptions {
  /** Maximum RFC 5322 header value length. Defaults to `998`. */
  maxLength?: number;
}

/**
 * Strips CR, LF, NUL, Unicode line separators, and ASCII control characters
 * from email header values to prevent SMTP header injection (PRJ-5018).
 */
export function sanitizeEmailHeaderValue(
  value: string | null | undefined,
  options: SanitizeEmailHeaderOptions = {}
): string {
  if (typeof value !== "string") {
    return "";
  }
  const maxLength = Math.max(0, Math.floor(options.maxLength ?? 998));
  return value
    .replace(HEADER_STRIP_CHAR_RE, " ")
    .replace(OTHER_CTRL_RE, "")
    .replace(MULTI_SPACE_RE, " ")
    .trim()
    .slice(0, maxLength);
}

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

const HTML_ESCAPE_RE = /[&<>"'`]/g;

/**
 * Escapes untrusted text for safe insertion into HTML email bodies and quoted
 * attributes (PRJ-5018).
 */
export function escapeEmailHtml(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

// ---------------------------------------------------------------------------
// PRJ-5019: Endpoint rate-limit tier matrix
// ---------------------------------------------------------------------------

export type EndpointRateLimitCategory =
  | "publish"
  | "upload"
  | "ai_gen"
  | "report"
  | "search"
  | "auth";

export type RateLimitCallerPrincipal = "anon" | "session" | "api_key";

export interface EndpointRateLimitSpec {
  readonly limit: number;
  readonly windowMs: number;
}

export interface EndpointRateLimitEntry {
  readonly category: EndpointRateLimitCategory;
  readonly anon: EndpointRateLimitSpec;
  readonly session: EndpointRateLimitSpec;
  readonly api_key: EndpointRateLimitSpec;
  readonly costWeight: number;
  readonly failClosedOnStoreError: boolean;
  readonly turnstileRecommendedForAnon: boolean;
}

/**
 * Per-endpoint rate-limit tier matrix covering publish, upload, ai_gen,
 * report, search, and auth endpoints (PRJ-5019).
 *
 * `anon` is set to `0` on write/costly routes that require authentication.
 */
export const ENDPOINT_RATE_LIMIT_MATRIX: Readonly<
  Record<EndpointRateLimitCategory, EndpointRateLimitEntry>
> = Object.freeze({
  publish: Object.freeze({
    category: "publish",
    anon: Object.freeze({ limit: 0, windowMs: 60_000 }),
    session: Object.freeze({ limit: 10, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 30, windowMs: 60_000 }),
    costWeight: 3,
    failClosedOnStoreError: true,
    turnstileRecommendedForAnon: true,
  }),
  upload: Object.freeze({
    category: "upload",
    anon: Object.freeze({ limit: 0, windowMs: 60_000 }),
    session: Object.freeze({ limit: 15, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 40, windowMs: 60_000 }),
    costWeight: 4,
    failClosedOnStoreError: true,
    turnstileRecommendedForAnon: true,
  }),
  ai_gen: Object.freeze({
    category: "ai_gen",
    anon: Object.freeze({ limit: 0, windowMs: 60_000 }),
    session: Object.freeze({ limit: 5, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 15, windowMs: 60_000 }),
    costWeight: 10,
    failClosedOnStoreError: true,
    turnstileRecommendedForAnon: true,
  }),
  report: Object.freeze({
    category: "report",
    anon: Object.freeze({ limit: 5, windowMs: 60_000 }),
    session: Object.freeze({ limit: 10, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 20, windowMs: 60_000 }),
    costWeight: 2,
    failClosedOnStoreError: true,
    turnstileRecommendedForAnon: true,
  }),
  search: Object.freeze({
    category: "search",
    anon: Object.freeze({ limit: 60, windowMs: 60_000 }),
    session: Object.freeze({ limit: 120, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 300, windowMs: 60_000 }),
    costWeight: 1,
    failClosedOnStoreError: false,
    turnstileRecommendedForAnon: false,
  }),
  auth: Object.freeze({
    category: "auth",
    anon: Object.freeze({ limit: 10, windowMs: 60_000 }),
    session: Object.freeze({ limit: 20, windowMs: 60_000 }),
    api_key: Object.freeze({ limit: 30, windowMs: 60_000 }),
    costWeight: 2,
    failClosedOnStoreError: true,
    turnstileRecommendedForAnon: true,
  }),
});

export function getEndpointRateLimit(
  category: EndpointRateLimitCategory,
  principal: RateLimitCallerPrincipal
): EndpointRateLimitSpec {
  return ENDPOINT_RATE_LIMIT_MATRIX[category][principal];
}

// ---------------------------------------------------------------------------
// PRJ-5020: Cloudflare Turnstile siteverify adapter (fail-closed)
// ---------------------------------------------------------------------------

export const TURNSTILE_SITEVERIFY_ENDPOINT =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const TURNSTILE_MAX_TOKEN_LENGTH = 2048;

export interface TurnstileEnvBinding {
  TURNSTILE_SECRET_KEY?: string;
}

export interface TurnstileVerifyOptions {
  token: string | null | undefined;
  secretKey?: string | null | undefined;
  env?: TurnstileEnvBinding;
  remoteIp?: string | null;
  expectedAction?: string;
  expectedHostname?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type TurnstileVerifyErrorCode =
  | "missing_secret_key"
  | "missing_token"
  | "token_too_long"
  | "siteverify_http_error"
  | "siteverify_invalid_json"
  | "verification_failed"
  | "action_mismatch"
  | "hostname_mismatch"
  | "siteverify_timeout"
  | "siteverify_network_error";

export interface TurnstileVerifyResult {
  ok: boolean;
  error?: TurnstileVerifyErrorCode;
  status?: number;
  errorCodes?: readonly string[];
  hostname?: string;
  action?: string;
  challengeTs?: string;
}

interface TurnstileApiResponse {
  success?: unknown;
  "error-codes"?: unknown;
  hostname?: unknown;
  action?: unknown;
  challenge_ts?: unknown;
}

/**
 * Verifies a Cloudflare Turnstile token against Siteverify (PRJ-5020).
 *
 * Strictly **fails closed** when `TURNSTILE_SECRET_KEY` is missing or empty.
 */
export async function verifyTurnstileToken(
  options: TurnstileVerifyOptions
): Promise<TurnstileVerifyResult> {
  const secretRaw = options.secretKey ?? options.env?.TURNSTILE_SECRET_KEY;
  const secretKey = typeof secretRaw === "string" ? secretRaw.trim() : "";
  if (secretKey.length === 0) {
    return { ok: false, error: "missing_secret_key" };
  }

  const token = typeof options.token === "string" ? options.token.trim() : "";
  if (token.length === 0) {
    return { ok: false, error: "missing_token" };
  }
  if (token.length > TURNSTILE_MAX_TOKEN_LENGTH) {
    return { ok: false, error: "token_too_long" };
  }

  const form = new URLSearchParams({
    secret: secretKey,
    response: token,
  });

  if (options.remoteIp && options.remoteIp.trim().length > 0) {
    form.set("remoteip", options.remoteIp.trim());
  }
  if (options.idempotencyKey && options.idempotencyKey.trim().length > 0) {
    form.set("idempotency_key", options.idempotencyKey.trim());
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(100, Math.floor(options.timeoutMs ?? 5_000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(TURNSTILE_SITEVERIFY_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        error: "siteverify_http_error",
        status: response.status,
      };
    }

    let payload: TurnstileApiResponse;
    try {
      const parsed: unknown = await response.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "siteverify_invalid_json" };
      }
      payload = parsed as TurnstileApiResponse;
    } catch {
      return { ok: false, error: "siteverify_invalid_json" };
    }

    const errorCodes = Array.isArray(payload["error-codes"])
      ? payload["error-codes"].filter((c): c is string => typeof c === "string")
      : undefined;
    const hostname =
      typeof payload.hostname === "string" ? payload.hostname : undefined;
    const action = typeof payload.action === "string" ? payload.action : undefined;
    const challengeTs =
      typeof payload.challenge_ts === "string" ? payload.challenge_ts : undefined;

    if (payload.success !== true) {
      return {
        ok: false,
        error: "verification_failed",
        errorCodes: errorCodes ?? [],
        hostname,
        action,
        challengeTs,
      };
    }

    if (options.expectedAction && action !== options.expectedAction) {
      return {
        ok: false,
        error: "action_mismatch",
        hostname,
        action,
        challengeTs,
      };
    }

    if (
      options.expectedHostname &&
      hostname?.toLowerCase() !== options.expectedHostname.trim().toLowerCase()
    ) {
      return {
        ok: false,
        error: "hostname_mismatch",
        hostname,
        action,
        challengeTs,
      };
    }

    return {
      ok: true,
      hostname,
      action,
      challengeTs,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, error: "siteverify_timeout" };
    }
    return { ok: false, error: "siteverify_network_error" };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// PRJ-5021: New-account trust tiers & velocity limits
// ---------------------------------------------------------------------------

export type AccountTrustTier = "restricted" | "new" | "standard" | "trusted";

export interface AccountVelocityLimits {
  readonly publishesPerHour: number;
  readonly publishesPerDay: number;
  readonly uploadsPerHour: number;
  readonly aiGenerationsPerDay: number;
  readonly linksPerPost: number;
  readonly reportsPerDay: number;
  readonly requiresTurnstile: boolean;
  readonly canPostExternalLinks: boolean;
  readonly canPublishDirectly: boolean;
}

export const ACCOUNT_TRUST_TIER_LIMITS: Readonly<
  Record<AccountTrustTier, AccountVelocityLimits>
> = Object.freeze({
  restricted: Object.freeze({
    publishesPerHour: 0,
    publishesPerDay: 0,
    uploadsPerHour: 0,
    aiGenerationsPerDay: 0,
    linksPerPost: 0,
    reportsPerDay: 2,
    requiresTurnstile: true,
    canPostExternalLinks: false,
    canPublishDirectly: false,
  }),
  new: Object.freeze({
    publishesPerHour: 2,
    publishesPerDay: 5,
    uploadsPerHour: 5,
    aiGenerationsPerDay: 3,
    linksPerPost: 0,
    reportsPerDay: 5,
    requiresTurnstile: true,
    canPostExternalLinks: false,
    canPublishDirectly: true,
  }),
  standard: Object.freeze({
    publishesPerHour: 10,
    publishesPerDay: 50,
    uploadsPerHour: 20,
    aiGenerationsPerDay: 25,
    linksPerPost: 2,
    reportsPerDay: 20,
    requiresTurnstile: false,
    canPostExternalLinks: true,
    canPublishDirectly: true,
  }),
  trusted: Object.freeze({
    publishesPerHour: 30,
    publishesPerDay: 200,
    uploadsPerHour: 60,
    aiGenerationsPerDay: 100,
    linksPerPost: 5,
    reportsPerDay: 50,
    requiresTurnstile: false,
    canPostExternalLinks: true,
    canPublishDirectly: true,
  }),
});

export interface AccountTrustInput {
  accountAgeHours: number;
  emailVerified: boolean;
  approvedPostsCount?: number;
  priorStrikes?: number;
  isSuspended?: boolean;
  isBanned?: boolean;
  hasPhoneOrPasskeyVerified?: boolean;
}

export interface AccountTrustEvaluation {
  tier: AccountTrustTier;
  reasons: string[];
  limits: AccountVelocityLimits;
}

/**
 * Evaluates an account's trust tier and returns corresponding velocity limits
 * (PRJ-5021).
 */
export function evaluateAccountTrustTier(
  input: AccountTrustInput
): AccountTrustEvaluation {
  const ageHours = clamp(input.accountAgeHours, 0, Number.MAX_SAFE_INTEGER);
  const approvedPosts = Math.max(0, Math.floor(input.approvedPostsCount ?? 0));
  const strikes = Math.max(0, Math.floor(input.priorStrikes ?? 0));
  const reasons: string[] = [];

  if (input.isBanned) {
    reasons.push("account_banned");
    return {
      tier: "restricted",
      reasons,
      limits: {
        ...ACCOUNT_TRUST_TIER_LIMITS.restricted,
        reportsPerDay: 0,
      },
    };
  }

  if (input.isSuspended) {
    reasons.push("account_suspended");
  }
  if (!input.emailVerified) {
    reasons.push("email_unverified");
  }
  if (strikes >= 3) {
    reasons.push("excessive_strikes");
  }

  if (reasons.length > 0) {
    return {
      tier: "restricted",
      reasons,
      limits: ACCOUNT_TRUST_TIER_LIMITS.restricted,
    };
  }

  if (ageHours < 24) {
    reasons.push("account_under_24h");
    return {
      tier: "new",
      reasons,
      limits: ACCOUNT_TRUST_TIER_LIMITS.new,
    };
  }

  if (approvedPosts < 3) {
    reasons.push("insufficient_approved_posts");
    return {
      tier: "new",
      reasons,
      limits: ACCOUNT_TRUST_TIER_LIMITS.new,
    };
  }

  if (
    strikes === 0 &&
    ((ageHours >= 24 * 30 && approvedPosts >= 20) ||
      (ageHours >= 24 * 7 && input.hasPhoneOrPasskeyVerified && approvedPosts >= 10))
  ) {
    reasons.push(
      ageHours >= 24 * 30 ? "established_good_standing" : "verified_good_standing"
    );
    return {
      tier: "trusted",
      reasons,
      limits: ACCOUNT_TRUST_TIER_LIMITS.trusted,
    };
  }

  reasons.push(strikes > 0 ? "prior_strikes_cap_tier" : "standard_standing");
  return {
    tier: "standard",
    reasons,
    limits: ACCOUNT_TRUST_TIER_LIMITS.standard,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5022: Outbound link spam / rel="nofollow ugc noopener noreferrer"
// ---------------------------------------------------------------------------

export const OUTBOUND_UGC_REL = "nofollow ugc noopener noreferrer";

export interface AnnotateUserLinksOptions {
  /** Exact hostnames considered internal/first-party. */
  trustedHosts?: readonly string[];
  /** Known spam/phishing domains (exact or parent domain match). */
  blockedDomains?: readonly string[];
  /** Maximum outbound links allowed before flagging as spam. Defaults to `5`. */
  maxOutboundLinks?: number;
}

export interface AnnotatedUserLinksResult {
  html: string;
  totalLinks: number;
  outboundLinks: number;
  strippedUnsafeLinks: number;
  blockedDomainLinks: number;
  spamFlagged: boolean;
  spamReasons: string[];
}

interface ParsedAttr {
  name: string;
  lowerName: string;
  value: string;
  quote: '"' | "'" | "";
}

function findTagEnd(html: string, start: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function parseTagAttributes(rawAttrs: string): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  let i = 0;
  const len = rawAttrs.length;

  while (i < len) {
    while (i < len && /\s/.test(rawAttrs[i])) {
      i += 1;
    }
    if (i >= len || rawAttrs[i] === "/") {
      break;
    }

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(rawAttrs[i])) {
      i += 1;
    }
    const name = rawAttrs.slice(nameStart, i);
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && /\s/.test(rawAttrs[i])) {
      i += 1;
    }

    let value = "";
    let quote: '"' | "'" | "" = "";

    if (i < len && rawAttrs[i] === "=") {
      i += 1;
      while (i < len && /\s/.test(rawAttrs[i])) {
        i += 1;
      }
      if (i < len && (rawAttrs[i] === '"' || rawAttrs[i] === "'")) {
        quote = rawAttrs[i] as '"' | "'";
        i += 1;
        const valStart = i;
        while (i < len && rawAttrs[i] !== quote) {
          i += 1;
        }
        value = rawAttrs.slice(valStart, i);
        if (i < len) {
          i += 1;
        }
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(rawAttrs[i])) {
          i += 1;
        }
        value = rawAttrs.slice(valStart, i);
      }
    }

    attrs.push({
      name,
      lowerName: name.toLowerCase(),
      value,
      quote,
    });
  }

  return attrs;
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function serializeAttr(attr: ParsedAttr): string {
  const escaped = attr.value.replace(/"/g, "&quot;");
  return `${attr.lowerName}="${escaped}"`;
}

function isDomainBlocked(hostname: string, blockedDomains: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  for (const raw of blockedDomains) {
    const blocked = raw.trim().toLowerCase().replace(/\.+$/, "");
    if (!blocked) {
      continue;
    }
    if (host === blocked || host.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Annotates outbound user-authored anchor tags with
 * `rel="nofollow ugc noopener noreferrer"`, strips unsafe `href` schemes, and
 * detects outbound link spam signals (PRJ-5022).
 *
 * Uses a linear tag scanner to avoid regex backtracking (ReDoS).
 */
export function annotateUserLinks(
  html: string,
  options: AnnotateUserLinksOptions = {}
): AnnotatedUserLinksResult {
  const trustedHostSet = new Set(
    (options.trustedHosts ?? []).map((h) => h.trim().toLowerCase().replace(/\.+$/, ""))
  );
  const blockedDomains = options.blockedDomains ?? [];
  const maxOutboundLinks = Math.max(0, Math.floor(options.maxOutboundLinks ?? 5));

  let output = "";
  let cursor = 0;
  let totalLinks = 0;
  let outboundLinks = 0;
  let strippedUnsafeLinks = 0;
  let blockedDomainLinks = 0;
  const outboundUrlCounts = new Map<string, number>();

  while (cursor < html.length) {
    const lt = html.indexOf("<", cursor);
    if (lt === -1) {
      output += html.slice(cursor);
      break;
    }

    output += html.slice(cursor, lt);
    const nextChar = html[lt + 1];
    const afterNameChar = html[lt + 2];
    const isAnchorOpen =
      (nextChar === "a" || nextChar === "A") &&
      (afterNameChar === undefined || /[\s/>]/.test(afterNameChar));

    if (!isAnchorOpen) {
      output += "<";
      cursor = lt + 1;
      continue;
    }

    const gt = findTagEnd(html, lt + 2);
    if (gt === -1) {
      output += html.slice(lt);
      break;
    }

    totalLinks += 1;
    const rawAttrs = html.slice(lt + 2, gt);
    const selfClosing = rawAttrs.trimEnd().endsWith("/");
    const attrs = parseTagAttributes(rawAttrs);
    const hrefAttr = attrs.find((a) => a.lowerName === "href");
    const targetAttr = attrs.find((a) => a.lowerName === "target");

    let isExternal = false;

    if (hrefAttr) {
      const decodedHref = decodeBasicHtmlEntities(hrefAttr.value);
      const safeHref = sanitizeSafeUrl(decodedHref, { allowRelative: true });

      if (!safeHref) {
        strippedUnsafeLinks += 1;
        // Strip the unsafe href attribute completely.
        const idx = attrs.indexOf(hrefAttr);
        if (idx !== -1) {
          attrs.splice(idx, 1);
        }
      } else {
        hrefAttr.value = safeHref;
        if (/^https?:/i.test(safeHref)) {
          try {
            const parsed = new URL(safeHref);
            const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
            if (!trustedHostSet.has(host)) {
              isExternal = true;
              outboundLinks += 1;
              outboundUrlCounts.set(
                safeHref,
                (outboundUrlCounts.get(safeHref) ?? 0) + 1
              );
              if (blockedDomains.length > 0 && isDomainBlocked(host, blockedDomains)) {
                blockedDomainLinks += 1;
              }
            }
          } catch {
            // sanitizeSafeUrl already validated URL parsing.
          }
        }
      }
    }

    const relAttr = attrs.find((a) => a.lowerName === "rel");
    if (isExternal) {
      const requiredTokens = ["nofollow", "ugc", "noopener", "noreferrer"];
      if (relAttr) {
        relAttr.value = requiredTokens.join(" ");
      } else {
        attrs.push({
          name: "rel",
          lowerName: "rel",
          value: requiredTokens.join(" "),
          quote: '"',
        });
      }
    } else if (targetAttr && targetAttr.value.trim().toLowerCase() === "_blank") {
      const existing = new Set(
        (relAttr?.value ?? "")
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean)
      );
      existing.add("noopener");
      existing.add("noreferrer");
      const merged = Array.from(existing).join(" ");
      if (relAttr) {
        relAttr.value = merged;
      } else {
        attrs.push({
          name: "rel",
          lowerName: "rel",
          value: merged,
          quote: '"',
        });
      }
    }

    const serializedAttrs = attrs.map(serializeAttr).join(" ");
    output += serializedAttrs.length > 0
      ? `<a ${serializedAttrs}${selfClosing ? " /" : ""}>`
      : `<a${selfClosing ? " /" : ""}>`;
    cursor = gt + 1;
  }

  const spamReasons: string[] = [];
  if (outboundLinks > maxOutboundLinks) {
    spamReasons.push("too_many_outbound_links");
  }
  if (blockedDomainLinks > 0) {
    spamReasons.push("blocked_domain_detected");
  }
  if (strippedUnsafeLinks > 0) {
    spamReasons.push("unsafe_protocol_stripped");
  }
  for (const count of outboundUrlCounts.values()) {
    if (count >= 3) {
      spamReasons.push("repeated_outbound_url");
      break;
    }
  }

  return {
    html: output,
    totalLinks,
    outboundLinks,
    strippedUnsafeLinks,
    blockedDomainLinks,
    spamFlagged: spamReasons.length > 0,
    spamReasons,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5023: Report submission schema with reporter protection
// ---------------------------------------------------------------------------

export const REPORT_TARGET_TYPES = [
  "meme",
  "comment",
  "profile",
  "collection",
] as const;

export const REPORT_REASONS = [
  "csam",
  "self_harm",
  "violence_threat",
  "doxxing",
  "hate_speech",
  "harassment",
  "copyright_dmca",
  "explicit_nsfw",
  "impersonation",
  "scam_phishing",
  "spam",
  "misinformation",
  "ban_evasion",
  "low_quality",
  "off_topic",
  "duplicate",
  "other",
] as const;

export type ReportSchemaTargetType = (typeof REPORT_TARGET_TYPES)[number];
export type ReportSchemaReason = (typeof REPORT_REASONS)[number];

export const reportSubmissionSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().trim().min(1).max(128),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().min(5).max(2000),
  evidenceUrls: z
    .array(
      z
        .string()
        .trim()
        .refine(
          (url) =>
            sanitizeSafeUrl(url, {
              allowedProtocols: ["https:", "http:"],
              allowRelative: false,
            }) !== null,
          { message: "Evidence URL must be a valid http(s) URL" }
        )
    )
    .max(5)
    .optional()
    .default([]),
  anonymous: z.boolean().optional().default(false),
  reporterId: z.string().trim().min(1).max(128).optional(),
});

export type ReportSubmissionInput = z.infer<typeof reportSubmissionSchema>;

export interface ProtectedReportRecord {
  id: string;
  targetType: ReportSchemaTargetType;
  targetId: string;
  reason: ReportSchemaReason;
  details: string;
  evidenceUrls: readonly string[];
  anonymous: boolean;
  reporterId?: string;
  reporterIp?: string;
  reporterEmail?: string;
  reporterProtected: true;
  createdAt: string;
}

export type ReportAudience = "public" | "target_author" | "moderator" | "admin";

export interface RedactedReportView {
  id: string;
  targetType: ReportSchemaTargetType;
  targetId: string;
  reason: ReportSchemaReason;
  details?: string;
  evidenceUrls?: readonly string[];
  anonymous: boolean;
  reporterId?: string;
  reporterProtected: true;
  createdAt: string;
}

/**
 * Validates and constructs a protected report record (PRJ-5023).
 * Never stores `reporterId` on anonymous reports.
 */
export function buildProtectedReportRecord(
  input: unknown,
  meta: {
    id: string;
    createdAt?: string;
    reporterIp?: string;
    reporterEmail?: string;
  }
): ProtectedReportRecord {
  const parsed = reportSubmissionSchema.parse(input);
  const sanitizedEvidence = parsed.evidenceUrls.map((url) =>
    sanitizeSafeUrl(url, { allowedProtocols: ["https:", "http:"], allowRelative: false })
  ).filter((u): u is string => u !== null);

  return {
    id: meta.id,
    targetType: parsed.targetType,
    targetId: parsed.targetId,
    reason: parsed.reason,
    details: parsed.details,
    evidenceUrls: sanitizedEvidence,
    anonymous: parsed.anonymous,
    ...(!parsed.anonymous && parsed.reporterId ? { reporterId: parsed.reporterId } : {}),
    ...(meta.reporterIp ? { reporterIp: meta.reporterIp } : {}),
    ...(meta.reporterEmail ? { reporterEmail: meta.reporterEmail } : {}),
    reporterProtected: true,
    createdAt: meta.createdAt ?? new Date().toISOString(),
  };
}

/**
 * Redacts reporter PII according to audience so reporters cannot be identified
 * or retaliated against by the target author or public viewers (PRJ-5023).
 */
export function redactReportForAudience(
  report: ProtectedReportRecord,
  audience: ReportAudience
): RedactedReportView {
  if (audience === "public" || audience === "target_author") {
    return {
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      anonymous: true,
      reporterProtected: true,
      createdAt: report.createdAt,
    };
  }

  return {
    id: report.id,
    targetType: report.targetType,
    targetId: report.targetId,
    reason: report.reason,
    details: report.details,
    evidenceUrls: [...report.evidenceUrls],
    anonymous: report.anonymous,
    ...(!report.anonymous && report.reporterId ? { reporterId: report.reporterId } : {}),
    reporterProtected: true,
    createdAt: report.createdAt,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5024: Moderation bulk-triage SLA helper
// ---------------------------------------------------------------------------

export type BulkTriagePriority = "critical" | "high" | "normal" | "low";

export const BULK_TRIAGE_SLA_MINUTES: Readonly<Record<BulkTriagePriority, number>> =
  Object.freeze({
    critical: 15,
    high: 120,
    normal: 1440,
    low: 4320,
  });

const BULK_PRIORITY_RANK: Readonly<Record<BulkTriagePriority, number>> = {
  critical: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export interface BulkTriageInputItem {
  id: string;
  priority: BulkTriagePriority;
  createdAtMs: number;
  slaMinutes?: number;
}

export type BulkTriageQueue = "immediate" | "urgent" | "standard" | "deferred";

export interface BulkTriageEvaluatedItem {
  id: string;
  priority: BulkTriagePriority;
  slaMinutes: number;
  slaDueAtMs: number;
  remainingMinutes: number;
  breached: boolean;
  atRisk: boolean;
  recommendedQueue: BulkTriageQueue;
}

export interface BulkTriageOptions {
  nowMs?: number;
  /** Maximum items returned in `batchIds` (clamped 1..100). Defaults to `50`. */
  maxBatchSize?: number;
}

export interface BulkTriageResult {
  total: number;
  breachedCount: number;
  atRiskCount: number;
  onTrackCount: number;
  truncated: boolean;
  batchIds: string[];
  items: BulkTriageEvaluatedItem[];
}

/**
 * Evaluates and prioritizes a moderation queue batch by SLA deadline and
 * severity, bounding bulk triage batch size (PRJ-5024).
 */
export function evaluateModerationBulkTriage(
  items: readonly BulkTriageInputItem[],
  options: BulkTriageOptions = {}
): BulkTriageResult {
  const nowMs = options.nowMs ?? Date.now();
  const maxBatchSize = clamp(Math.floor(options.maxBatchSize ?? 50), 1, 100);

  let breachedCount = 0;
  let atRiskCount = 0;
  let onTrackCount = 0;

  const evaluated: BulkTriageEvaluatedItem[] = items.map((item) => {
    const slaMinutes =
      item.slaMinutes !== undefined && item.slaMinutes > 0
        ? item.slaMinutes
        : BULK_TRIAGE_SLA_MINUTES[item.priority];
    const slaDueAtMs = item.createdAtMs + slaMinutes * 60_000;
    const remainingMinutes = Math.round(((slaDueAtMs - nowMs) / 60_000) * 100) / 100;
    const breached = remainingMinutes <= 0;
    const atRiskThreshold = Math.max(slaMinutes * 0.25, item.priority === "low" ? 0 : 15);
    const atRisk = !breached && remainingMinutes <= atRiskThreshold;

    if (breached) {
      breachedCount += 1;
    } else if (atRisk) {
      atRiskCount += 1;
    } else {
      onTrackCount += 1;
    }

    let recommendedQueue: BulkTriageQueue;
    if (breached || item.priority === "critical") {
      recommendedQueue = "immediate";
    } else if (atRisk || item.priority === "high") {
      recommendedQueue = "urgent";
    } else if (item.priority === "normal") {
      recommendedQueue = "standard";
    } else {
      recommendedQueue = "deferred";
    }

    return {
      id: item.id,
      priority: item.priority,
      slaMinutes,
      slaDueAtMs,
      remainingMinutes,
      breached,
      atRisk,
      recommendedQueue,
    };
  });

  evaluated.sort((a, b) => {
    if (a.breached !== b.breached) {
      return a.breached ? -1 : 1;
    }
    if (a.priority !== b.priority) {
      return BULK_PRIORITY_RANK[a.priority] - BULK_PRIORITY_RANK[b.priority];
    }
    if (a.slaDueAtMs !== b.slaDueAtMs) {
      return a.slaDueAtMs - b.slaDueAtMs;
    }
    return a.id.localeCompare(b.id);
  });

  const truncated = evaluated.length > maxBatchSize;
  const batched = evaluated.slice(0, maxBatchSize);

  return {
    total: evaluated.length,
    breachedCount,
    atRiskCount,
    onTrackCount,
    truncated,
    batchIds: batched.map((entry) => entry.id),
    items: batched,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5025: Privacy-bounded ban-evasion risk scorer
// ---------------------------------------------------------------------------

export type BanEvasionRiskLevel = "none" | "low" | "medium" | "high";

export type BanEvasionAction =
  | "allow"
  | "monitor"
  | "step_up_verification"
  | "hold_for_review";

export interface BanEvasionRiskInput {
  /** Salted/rotating subnet hash match against an active ban signal. */
  subnetHashMatched: boolean;
  /** Privacy-preserving device token hash match against an active ban signal. */
  deviceTokenHashMatched: boolean;
  /** Canonicalized email hash match against an active ban signal. */
  emailCanonicalHashMatched: boolean;
  /** Behavioural similarity score in [0, 1]. */
  behaviourSimilarity?: number;
  /** Age of the matched signal in days; expired signals are ignored. */
  signalAgeDays: number;
  /** Max retention window in days (capped at 180). Defaults to `90`. */
  retentionDays?: number;
  /** Distinct banned accounts linked within retention window. */
  linkedBannedAccountCount?: number;
  /** Reduces IP/subnet weight on shared NAT / campus / VPN networks. */
  isSharedNetwork?: boolean;
}

export interface BanEvasionRiskResult {
  score: number;
  level: BanEvasionRiskLevel;
  recommendedAction: BanEvasionAction;
  signalExpired: boolean;
  retentionDays: number;
  signals: string[];
  /** Heuristics never authorize automatic bans without human review. */
  autoBanPermitted: false;
}

/**
 * Computes a privacy-bounded ban-evasion risk score from hashed/boolean match
 * signals only (no raw IPs, emails, or device IDs) with strict retention expiry
 * and shared-network discounting (PRJ-5025).
 */
export function scoreBanEvasionRisk(
  input: BanEvasionRiskInput
): BanEvasionRiskResult {
  const retentionDays = clamp(Math.floor(input.retentionDays ?? 90), 1, 180);
  const signalAgeDays = Math.max(0, input.signalAgeDays);

  if (signalAgeDays > retentionDays) {
    return {
      score: 0,
      level: "none",
      recommendedAction: "allow",
      signalExpired: true,
      retentionDays,
      signals: ["signal_retention_expired"],
      autoBanPermitted: false,
    };
  }

  let score = 0;
  const signals: string[] = [];

  if (input.emailCanonicalHashMatched) {
    score += 45;
    signals.push("email_canonical_hash_match");
  }

  if (input.deviceTokenHashMatched) {
    score += 35;
    signals.push("device_token_hash_match");
  }

  if (input.subnetHashMatched) {
    if (input.isSharedNetwork) {
      score += 5;
      signals.push("subnet_hash_match_shared_network");
    } else {
      score += 20;
      signals.push("subnet_hash_match");
    }
  }

  const similarity = clamp(input.behaviourSimilarity ?? 0, 0, 1);
  if (similarity >= 0.8) {
    score += 20;
    signals.push("high_behaviour_similarity");
  } else if (similarity >= 0.5) {
    score += 10;
    signals.push("moderate_behaviour_similarity");
  }

  const linkedCount = Math.max(0, Math.floor(input.linkedBannedAccountCount ?? 0));
  if (linkedCount >= 2 && score > 0) {
    score += 10;
    signals.push("multiple_linked_bans");
  }

  const boundedScore = clamp(Math.round(score), 0, 100);

  let level: BanEvasionRiskLevel;
  let recommendedAction: BanEvasionAction;
  if (boundedScore >= 75) {
    level = "high";
    recommendedAction = "hold_for_review";
  } else if (boundedScore >= 45) {
    level = "medium";
    recommendedAction = "step_up_verification";
  } else if (boundedScore >= 20) {
    level = "low";
    recommendedAction = "monitor";
  } else {
    level = "none";
    recommendedAction = "allow";
  }

  return {
    score: boundedScore,
    level,
    recommendedAction,
    signalExpired: false,
    retentionDays,
    signals,
    autoBanPermitted: false,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5026: DDoS / cost-exhaustion budget alarm evaluator
// ---------------------------------------------------------------------------

export interface CostExhaustionSnapshot {
  currentCostUsd: number;
  budgetCapUsd: number;
  requestsPerSecond: number;
  baselineRps: number;
  aiGenCallsInWindow?: number;
  aiGenCapInWindow?: number;
  throttleRatio?: number;
}

export interface CostExhaustionThresholds {
  warnBudgetRatio?: number;
  criticalBudgetRatio?: number;
  exhaustedBudgetRatio?: number;
  rpsSpikeMultiplier?: number;
  criticalRpsMultiplier?: number;
  warnThrottleRatio?: number;
}

export type CostAlarmLevel = "ok" | "warn" | "critical" | "emergency";

export type CostProtectionAction =
  | "none"
  | "notify_ops"
  | "enable_turnstile_challenge"
  | "shed_expensive_endpoints"
  | "freeze_paid_ai_and_rate_limit";

export interface CostExhaustionAlarmResult {
  level: CostAlarmLevel;
  budgetUtilization: number;
  rpsMultiplier: number;
  triggeredReasons: string[];
  actions: CostProtectionAction[];
  shouldPageOps: boolean;
  shouldShedAiGen: boolean;
}

const ALARM_ORDER: Readonly<Record<CostAlarmLevel, number>> = {
  ok: 0,
  warn: 1,
  critical: 2,
  emergency: 3,
};

function maxAlarmLevel(a: CostAlarmLevel, b: CostAlarmLevel): CostAlarmLevel {
  return ALARM_ORDER[a] >= ALARM_ORDER[b] ? a : b;
}

/**
 * Evaluates live traffic and spend snapshots against budget caps and baseline
 * RPS to trigger DDoS / cost-exhaustion alarms and shedding actions (PRJ-5026).
 */
export function evaluateCostExhaustionAlarm(
  snapshot: CostExhaustionSnapshot,
  thresholds: CostExhaustionThresholds = {}
): CostExhaustionAlarmResult {
  const warnBudget = thresholds.warnBudgetRatio ?? 0.7;
  const criticalBudget = thresholds.criticalBudgetRatio ?? 0.9;
  const exhaustedBudget = thresholds.exhaustedBudgetRatio ?? 1.0;
  const rpsSpikeMult = thresholds.rpsSpikeMultiplier ?? 5;
  const criticalRpsMult = thresholds.criticalRpsMultiplier ?? 10;
  const warnThrottle = thresholds.warnThrottleRatio ?? 0.2;

  const currentCost = Math.max(0, snapshot.currentCostUsd);
  const budgetCap = snapshot.budgetCapUsd;
  const budgetUtilization =
    budgetCap <= 0 ? (currentCost > 0 ? 1 : 0) : Math.round((currentCost / budgetCap) * 10000) / 10000;

  const rps = Math.max(0, snapshot.requestsPerSecond);
  const baselineRps = Math.max(1, snapshot.baselineRps);
  const rpsMultiplier = Math.round((rps / baselineRps) * 100) / 100;

  const throttleRatio = clamp(snapshot.throttleRatio ?? 0, 0, 1);

  let level: CostAlarmLevel = "ok";
  const triggeredReasons: string[] = [];
  const actionsSet = new Set<CostProtectionAction>();

  if (budgetUtilization >= exhaustedBudget) {
    level = maxAlarmLevel(level, "emergency");
    triggeredReasons.push("budget_exhausted");
    actionsSet.add("notify_ops");
    actionsSet.add("freeze_paid_ai_and_rate_limit");
    actionsSet.add("shed_expensive_endpoints");
  } else if (budgetUtilization >= criticalBudget) {
    level = maxAlarmLevel(level, "critical");
    triggeredReasons.push("budget_critical");
    actionsSet.add("notify_ops");
    actionsSet.add("shed_expensive_endpoints");
  } else if (budgetUtilization >= warnBudget) {
    level = maxAlarmLevel(level, "warn");
    triggeredReasons.push("budget_warning");
    actionsSet.add("notify_ops");
  }

  if (rpsMultiplier >= criticalRpsMult) {
    level = maxAlarmLevel(level, "critical");
    triggeredReasons.push("rps_critical_spike");
    actionsSet.add("notify_ops");
    actionsSet.add("enable_turnstile_challenge");
    actionsSet.add("shed_expensive_endpoints");
  } else if (rpsMultiplier >= rpsSpikeMult) {
    level = maxAlarmLevel(level, "warn");
    triggeredReasons.push("rps_spike");
    actionsSet.add("notify_ops");
    actionsSet.add("enable_turnstile_challenge");
  }

  if (
    snapshot.aiGenCapInWindow !== undefined &&
    snapshot.aiGenCallsInWindow !== undefined &&
    snapshot.aiGenCapInWindow > 0
  ) {
    const aiRatio = snapshot.aiGenCallsInWindow / snapshot.aiGenCapInWindow;
    if (aiRatio >= 1) {
      level = maxAlarmLevel(level, "critical");
      triggeredReasons.push("ai_gen_cap_reached");
      actionsSet.add("notify_ops");
      actionsSet.add("freeze_paid_ai_and_rate_limit");
    } else if (aiRatio >= 0.8) {
      level = maxAlarmLevel(level, "warn");
      triggeredReasons.push("ai_gen_cap_warning");
      actionsSet.add("notify_ops");
    }
  }

  if (throttleRatio >= warnThrottle) {
    level = maxAlarmLevel(level, "warn");
    triggeredReasons.push("elevated_throttle_ratio");
    actionsSet.add("notify_ops");
    actionsSet.add("enable_turnstile_challenge");
  }

  const actions =
    actionsSet.size > 0 ? Array.from(actionsSet) : (["none"] as CostProtectionAction[]);

  return {
    level,
    budgetUtilization,
    rpsMultiplier,
    triggeredReasons,
    actions,
    shouldPageOps: level === "critical" || level === "emergency",
    shouldShedAiGen:
      actionsSet.has("shed_expensive_endpoints") ||
      actionsSet.has("freeze_paid_ai_and_rate_limit"),
  };
}
