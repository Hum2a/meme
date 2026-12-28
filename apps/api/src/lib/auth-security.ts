/**
 * Auth, Session, CSRF, IDOR & Upload Content-Validation security primitives
 * for @meme/api:
 * - PRJ-4988: CSRF verification for state-changing requests (Origin/Referer + optional double-submit token)
 * - PRJ-4989: Object-level IDOR authorization guard
 * - PRJ-4990: Hardened session cookie attributes & idle/absolute expiry evaluation
 * - PRJ-4992: Login throttling & credential-stuffing exponential backoff tracker
 * - PRJ-4995: Magic-byte raster image MIME detection (ignores spoofed extension/header)
 * - PRJ-4997: EXIF/GPS metadata marker detection for JPEG and PNG
 *
 * Pure, edge-safe helpers with zero Node-only dependencies.
 */

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const DEFAULT_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_ABSOLUTE_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
const DEFAULT_BASE_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_THROTTLE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const UNSAFE_COOKIE_ATTR_RE = /[;\r\n]/;

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * Constant-time string comparison to reduce timing side-channels on token checks.
 */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* CSRF Protection (PRJ-4988)                                                 */
/* -------------------------------------------------------------------------- */

export interface CsrfVerifyInput {
  method: string;
  origin?: string | null;
  referer?: string | null;
  allowedOrigins: readonly string[];
  /** Token from the double-submit cookie (optional). */
  csrfCookieToken?: string | null;
  /** Token from the request header or form field (optional). */
  csrfHeaderToken?: string | null;
  /** When true, both double-submit tokens must be present and match. */
  requireDoubleSubmit?: boolean;
}

export type CsrfVerifyResult =
  | {
      ok: true;
      reason: "safe_method" | "origin_verified" | "origin_and_token_verified";
      origin?: string;
    }
  | {
      ok: false;
      reason:
        | "missing_origin"
        | "invalid_origin"
        | "origin_mismatch"
        | "missing_csrf_token"
        | "csrf_token_mismatch";
      origin?: string;
    };

/**
 * Verifies CSRF protection for state-changing HTTP requests.
 * Checks `Origin` (falling back to `Referer`) against `allowedOrigins`, and
 * optionally validates a double-submit CSRF token in constant time.
 */
export function verifyCsrfRequest(input: CsrfVerifyInput): CsrfVerifyResult {
  const method = input.method.trim().toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) {
    return { ok: true, reason: "safe_method" };
  }

  const rawOrigin = input.origin?.trim() || "";
  const rawReferer = input.referer?.trim() || "";

  if (!rawOrigin && !rawReferer) {
    return { ok: false, reason: "missing_origin" };
  }

  const candidateOrigin = rawOrigin
    ? normalizeOrigin(rawOrigin)
    : normalizeOrigin(rawReferer);

  if (!candidateOrigin) {
    return { ok: false, reason: "invalid_origin" };
  }

  const allowedSet = new Set<string>();
  for (const allowed of input.allowedOrigins) {
    const normalized = normalizeOrigin(allowed.trim());
    if (normalized) {
      allowedSet.add(normalized);
    }
  }

  if (!allowedSet.has(candidateOrigin)) {
    return { ok: false, reason: "origin_mismatch", origin: candidateOrigin };
  }

  const cookieToken = input.csrfCookieToken?.trim() ?? "";
  const headerToken = input.csrfHeaderToken?.trim() ?? "";
  const shouldCheckToken =
    input.requireDoubleSubmit === true ||
    cookieToken.length > 0 ||
    headerToken.length > 0;

  if (shouldCheckToken) {
    if (!cookieToken || !headerToken) {
      return {
        ok: false,
        reason: "missing_csrf_token",
        origin: candidateOrigin,
      };
    }
    if (!constantTimeEqual(cookieToken, headerToken)) {
      return {
        ok: false,
        reason: "csrf_token_mismatch",
        origin: candidateOrigin,
      };
    }
    return {
      ok: true,
      reason: "origin_and_token_verified",
      origin: candidateOrigin,
    };
  }

  return { ok: true, reason: "origin_verified", origin: candidateOrigin };
}

/* -------------------------------------------------------------------------- */
/* Object-Level IDOR Authorization Guard (PRJ-4989)                           */
/* -------------------------------------------------------------------------- */

export type ObjectAccessAction = "read" | "write" | "delete" | "admin";

export interface ObjectAccessActor {
  id: string;
  role?: string | null;
}

export interface ObjectAccessResource {
  ownerId: string;
  collaboratorIds?: readonly string[];
  visibility?: "public" | "private" | "unlisted" | "followers" | "draft" | string;
}

export interface ObjectAccessInput {
  actor?: ObjectAccessActor | null;
  resource: ObjectAccessResource;
  action: ObjectAccessAction;
}

export type ObjectAccessResult =
  | { allowed: true; reason: "admin" | "owner" | "collaborator" | "public" }
  | {
      allowed: false;
      reason: "unauthenticated" | "insufficient_role" | "forbidden";
    };

/**
 * Enforces object-level authorization checks across owner, collaborator, admin,
 * and public-visibility rules to prevent IDOR access.
 */
export function checkObjectAccess(input: ObjectAccessInput): ObjectAccessResult {
  const { actor, resource, action } = input;
  const actorId = actor?.id?.trim() ?? "";
  const isAuthenticated = actorId.length > 0;

  if (isAuthenticated && actor?.role === "admin") {
    return { allowed: true, reason: "admin" };
  }

  if (isAuthenticated && actorId === resource.ownerId) {
    return { allowed: true, reason: "owner" };
  }

  const isCollaborator =
    isAuthenticated &&
    Array.isArray(resource.collaboratorIds) &&
    resource.collaboratorIds.includes(actorId);

  if (isCollaborator) {
    if (action === "read" || action === "write") {
      return { allowed: true, reason: "collaborator" };
    }
    return { allowed: false, reason: "insufficient_role" };
  }

  if (action === "read" && resource.visibility === "public") {
    return { allowed: true, reason: "public" };
  }

  if (!isAuthenticated) {
    return { allowed: false, reason: "unauthenticated" };
  }

  return { allowed: false, reason: "forbidden" };
}

/* -------------------------------------------------------------------------- */
/* Hardened Session Cookies & Expiry Evaluator (PRJ-4990)                     */
/* -------------------------------------------------------------------------- */

export type CookieSameSite = "Strict" | "Lax" | "None";

export interface HardenedCookieOptions {
  /** Defaults to `true`. */
  secure?: boolean;
  /** Defaults to `true`. */
  httpOnly?: boolean;
  /** Defaults to `"Lax"`. `"None"` requires `secure: true`. */
  sameSite?: CookieSameSite;
  /** Defaults to `"/"`. */
  path?: string;
  /** Optional `Max-Age` in seconds (non-negative). */
  maxAgeSeconds?: number;
  /** Optional cookie `Domain` attribute. */
  domain?: string;
  /** Optional `Partitioned` attribute (CHIPS). */
  partitioned?: boolean;
}

/**
 * Builds hardened `Set-Cookie` attribute string (excluding `name=value`).
 * Rejects header-injection characters and disallows `SameSite=None` without `Secure`.
 */
export function buildHardenedCookieAttributes(
  options: HardenedCookieOptions = {}
): string {
  const {
    secure = true,
    httpOnly = true,
    sameSite = "Lax",
    path = "/",
    maxAgeSeconds,
    domain,
    partitioned = false,
  } = options;

  if (sameSite === "None" && !secure) {
    throw new Error("SameSite=None requires Secure=true");
  }

  if (UNSAFE_COOKIE_ATTR_RE.test(path)) {
    throw new Error("Invalid cookie Path attribute");
  }

  const attrs: string[] = [`Path=${path}`];

  if (domain !== undefined) {
    const trimmedDomain = domain.trim();
    if (trimmedDomain.length === 0 || UNSAFE_COOKIE_ATTR_RE.test(trimmedDomain)) {
      throw new Error("Invalid cookie Domain attribute");
    }
    attrs.push(`Domain=${trimmedDomain}`);
  }

  if (maxAgeSeconds !== undefined) {
    if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds < 0) {
      throw new Error("maxAgeSeconds must be a non-negative finite number");
    }
    attrs.push(`Max-Age=${Math.floor(maxAgeSeconds)}`);
  }

  if (httpOnly) {
    attrs.push("HttpOnly");
  }

  if (secure) {
    attrs.push("Secure");
  }

  attrs.push(`SameSite=${sameSite}`);

  if (partitioned) {
    attrs.push("Partitioned");
  }

  return attrs.join("; ");
}

export interface SessionTimestamps {
  createdAtMs: number;
  lastSeenAtMs: number;
  revoked?: boolean;
}

export interface SessionExpiryOptions {
  nowMs?: number;
  idleTimeoutMs?: number;
  absoluteTimeoutMs?: number;
}

export type SessionValidityResult =
  | {
      valid: true;
      reason: "active";
      idleRemainingMs: number;
      absoluteRemainingMs: number;
    }
  | {
      valid: false;
      reason: "revoked" | "invalid_timestamp" | "idle_expired" | "absolute_expired";
      idleRemainingMs: number;
      absoluteRemainingMs: number;
    };

/**
 * Evaluates session validity against revocation, idle timeout, and absolute timeout.
 */
export function evaluateSessionValidity(
  session: SessionTimestamps,
  options: SessionExpiryOptions = {}
): SessionValidityResult {
  if (session.revoked) {
    return {
      valid: false,
      reason: "revoked",
      idleRemainingMs: 0,
      absoluteRemainingMs: 0,
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const absoluteTimeoutMs = options.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_TIMEOUT_MS;

  if (
    !Number.isFinite(session.createdAtMs) ||
    !Number.isFinite(session.lastSeenAtMs) ||
    !Number.isFinite(nowMs) ||
    session.createdAtMs < 0 ||
    session.lastSeenAtMs < 0 ||
    nowMs < 0
  ) {
    return {
      valid: false,
      reason: "invalid_timestamp",
      idleRemainingMs: 0,
      absoluteRemainingMs: 0,
    };
  }

  const ageMs = nowMs - session.createdAtMs;
  const idleMs = nowMs - session.lastSeenAtMs;
  const absoluteRemainingMs = Math.max(0, absoluteTimeoutMs - ageMs);
  const idleRemainingMs = Math.max(0, idleTimeoutMs - idleMs);

  if (ageMs >= absoluteTimeoutMs) {
    return {
      valid: false,
      reason: "absolute_expired",
      idleRemainingMs,
      absoluteRemainingMs: 0,
    };
  }

  if (idleMs >= idleTimeoutMs) {
    return {
      valid: false,
      reason: "idle_expired",
      idleRemainingMs: 0,
      absoluteRemainingMs,
    };
  }

  return {
    valid: true,
    reason: "active",
    idleRemainingMs,
    absoluteRemainingMs,
  };
}

/* -------------------------------------------------------------------------- */
/* Login Throttling & Exponential Backoff (PRJ-4992)                          */
/* -------------------------------------------------------------------------- */

export interface LoginThrottleOptions {
  /** Number of failed attempts before exponential backoff begins. Defaults to 5. */
  maxAttempts?: number;
  /** Base backoff duration in ms once `maxAttempts` is reached. Defaults to 1000. */
  baseBackoffMs?: number;
  /** Maximum backoff cap in ms. Defaults to 15 minutes. */
  maxBackoffMs?: number;
  /** Failure tracking window in ms; entries reset after this idle span. Defaults to 15 minutes. */
  windowMs?: number;
}

export interface LoginThrottleStatus {
  allowed: boolean;
  attempts: number;
  retryAfterMs: number;
  lockedUntilMs: number;
}

interface ThrottleEntry {
  attempts: number;
  firstFailureMs: number;
  lastFailureMs: number;
  lockedUntilMs: number;
}

/**
 * In-memory login throttle with exponential backoff to slow credential-stuffing
 * and brute-force attempts against an account/IP key.
 */
export class InMemoryLoginThrottle {
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly windowMs: number;
  private readonly entries = new Map<string, ThrottleEntry>();

  constructor(options: LoginThrottleOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_LOGIN_ATTEMPTS;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.windowMs = options.windowMs ?? DEFAULT_THROTTLE_WINDOW_MS;

    if (!Number.isInteger(this.maxAttempts) || this.maxAttempts < 1) {
      throw new Error("maxAttempts must be a positive integer");
    }
    if (!Number.isFinite(this.baseBackoffMs) || this.baseBackoffMs < 0) {
      throw new Error("baseBackoffMs must be a non-negative finite number");
    }
    if (
      !Number.isFinite(this.maxBackoffMs) ||
      this.maxBackoffMs < this.baseBackoffMs
    ) {
      throw new Error("maxBackoffMs must be >= baseBackoffMs");
    }
    if (!Number.isFinite(this.windowMs) || this.windowMs <= 0) {
      throw new Error("windowMs must be a positive finite number");
    }
  }

  private normalizeKey(key: string): string {
    return key.trim().toLowerCase();
  }

  private getActiveEntry(normalizedKey: string, nowMs: number): ThrottleEntry | undefined {
    const entry = this.entries.get(normalizedKey);
    if (!entry) return undefined;

    if (nowMs - entry.lastFailureMs >= this.windowMs && nowMs >= entry.lockedUntilMs) {
      this.entries.delete(normalizedKey);
      return undefined;
    }

    return entry;
  }

  check(key: string, nowMs: number = Date.now()): LoginThrottleStatus {
    const entry = this.getActiveEntry(this.normalizeKey(key), nowMs);
    if (!entry) {
      return { allowed: true, attempts: 0, retryAfterMs: 0, lockedUntilMs: 0 };
    }

    if (nowMs < entry.lockedUntilMs) {
      return {
        allowed: false,
        attempts: entry.attempts,
        retryAfterMs: entry.lockedUntilMs - nowMs,
        lockedUntilMs: entry.lockedUntilMs,
      };
    }

    return {
      allowed: true,
      attempts: entry.attempts,
      retryAfterMs: 0,
      lockedUntilMs: entry.lockedUntilMs,
    };
  }

  recordFailure(key: string, nowMs: number = Date.now()): LoginThrottleStatus {
    const normalized = this.normalizeKey(key);
    const existing = this.getActiveEntry(normalized, nowMs);

    const attempts = existing ? existing.attempts + 1 : 1;
    let lockedUntilMs = existing?.lockedUntilMs ?? 0;

    if (attempts >= this.maxAttempts) {
      const exponent = attempts - this.maxAttempts;
      const backoffMs = Math.min(
        this.maxBackoffMs,
        this.baseBackoffMs * Math.pow(2, exponent)
      );
      lockedUntilMs = Math.max(lockedUntilMs, nowMs + backoffMs);
    }

    const updated: ThrottleEntry = {
      attempts,
      firstFailureMs: existing?.firstFailureMs ?? nowMs,
      lastFailureMs: nowMs,
      lockedUntilMs,
    };
    this.entries.set(normalized, updated);

    const retryAfterMs = Math.max(0, lockedUntilMs - nowMs);
    return {
      allowed: retryAfterMs === 0,
      attempts,
      retryAfterMs,
      lockedUntilMs,
    };
  }

  recordSuccess(key: string): void {
    this.entries.delete(this.normalizeKey(key));
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.entries.clear();
      return;
    }
    this.entries.delete(this.normalizeKey(key));
  }
}

/* -------------------------------------------------------------------------- */
/* Magic-Byte Raster MIME Detection (PRJ-4995)                                */
/* -------------------------------------------------------------------------- */

export type DetectedRasterMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_SIG = [0xff, 0xd8, 0xff] as const;
const GIF87A_SIG = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;
const GIF89A_SIG = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;
const RIFF_SIG = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_SIG = [0x57, 0x45, 0x42, 0x50] as const;
const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] as const; // "Exif\0\0"
const PNG_EXIF_CHUNK = [0x65, 0x58, 0x49, 0x66] as const; // "eXIf"
const PNG_IEND_CHUNK = [0x49, 0x45, 0x4e, 0x44] as const; // "IEND"

function matchesBytesAt(
  bytes: Uint8Array,
  offset: number,
  pattern: readonly number[]
): boolean {
  if (offset < 0 || offset + pattern.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < pattern.length; i++) {
    if (bytes[offset + i] !== pattern[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Detects an allowlisted raster image MIME type solely from magic bytes,
 * ignoring spoofed filenames or HTTP `Content-Type` headers.
 */
export function detectRasterMimeFromBytes(
  input: Uint8Array | ArrayBuffer
): DetectedRasterMime | null {
  const bytes = toUint8Array(input);

  if (matchesBytesAt(bytes, 0, PNG_SIG)) {
    return "image/png";
  }

  if (matchesBytesAt(bytes, 0, JPEG_SIG)) {
    return "image/jpeg";
  }

  if (
    matchesBytesAt(bytes, 0, GIF87A_SIG) ||
    matchesBytesAt(bytes, 0, GIF89A_SIG)
  ) {
    return "image/gif";
  }

  if (matchesBytesAt(bytes, 0, RIFF_SIG) && matchesBytesAt(bytes, 8, WEBP_SIG)) {
    return "image/webp";
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* EXIF / GPS Metadata Marker Detection (PRJ-4997)                            */
/* -------------------------------------------------------------------------- */

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) >>> 0) +
    ((bytes[offset + 2] << 8) >>> 0) +
    bytes[offset + 3]
  );
}

function hasJpegExifMarker(bytes: Uint8Array): boolean {
  let offset = 2;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return false;
    }

    // Skip any 0xFF fill bytes before the marker code.
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) {
      return false;
    }

    const marker = bytes[offset++];

    // Stop at Start of Scan (0xDA) or End of Image (0xD9).
    if (marker === 0xda || marker === 0xd9) {
      return false;
    }

    // Standalone markers without a length field (RST0-RST7, TEM, stuffed 0x00).
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) {
      return false;
    }

    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2) {
      return false;
    }

    const payloadStart = offset + 2;
    const segmentEnd = offset + segmentLength;

    if (marker === 0xe1 && matchesBytesAt(bytes, payloadStart, EXIF_HEADER)) {
      return true;
    }

    if (segmentEnd > bytes.length) {
      return false;
    }

    offset = segmentEnd;
  }

  return false;
}

function hasPngExifChunk(bytes: Uint8Array): boolean {
  let offset = 8;

  while (offset + 8 <= bytes.length) {
    const chunkLength = readUint32BE(bytes, offset);
    const typeOffset = offset + 4;

    if (matchesBytesAt(bytes, typeOffset, PNG_EXIF_CHUNK)) {
      return true;
    }

    if (matchesBytesAt(bytes, typeOffset, PNG_IEND_CHUNK)) {
      return false;
    }

    const nextOffset = offset + 12 + chunkLength;
    if (nextOffset <= offset || nextOffset > bytes.length) {
      return false;
    }

    offset = nextOffset;
  }

  return false;
}

/**
 * Detects embedded EXIF/GPS metadata markers in JPEG (`APP1`/`Exif\0\0`) and
 * PNG (`eXIf` chunk) byte buffers without parsing untrusted image pixel data.
 */
export function hasExifOrGpsMarker(input: Uint8Array | ArrayBuffer): boolean {
  const bytes = toUint8Array(input);

  if (matchesBytesAt(bytes, 0, JPEG_SIG)) {
    return hasJpegExifMarker(bytes);
  }

  if (matchesBytesAt(bytes, 0, PNG_SIG)) {
    return hasPngExifChunk(bytes);
  }

  return false;
}
