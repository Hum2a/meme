/**
 * Upload resource limits, safe storage-key generation, abuse-hash blocklisting,
 * and open-redirect validation helpers.
 *
 * Covers:
 * - PRJ-4996: Decompression-bomb / upload resource limit checks
 * - PRJ-5001: Server-owned storage key generation with path-traversal rejection
 * - PRJ-5003: Case-insensitive SHA-256 abuse blocklist lookup
 * - PRJ-5009: Same-origin / single-slash relative redirect validation
 *
 * Edge-safe (Web Crypto only, no Node-only APIs).
 */

export const UPLOAD_RESOURCE_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxWidth: 4096,
  maxHeight: 4096,
  maxPixels: 16_777_216,
  maxFrames: 120,
} as const;

export interface UploadResourceLimits {
  maxBytes: number;
  maxWidth: number;
  maxHeight: number;
  maxPixels: number;
  maxFrames: number;
}

export interface UploadDimensionInput {
  bytes: number;
  width: number;
  height: number;
  frames?: number;
}

export type UploadDimensionValidationResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "invalid_bytes"
        | "invalid_dimensions"
        | "invalid_frames"
        | "bytes_exceeded"
        | "width_exceeded"
        | "height_exceeded"
        | "pixels_exceeded"
        | "frames_exceeded";
    };

/**
 * Validates uploaded media byte size, dimensions, total pixel count, and frame
 * count to block decompression bombs and oversized payloads (PRJ-4996).
 */
export function validateUploadDimensions(
  input: UploadDimensionInput,
  limits: UploadResourceLimits = UPLOAD_RESOURCE_LIMITS
): UploadDimensionValidationResult {
  const { bytes, width, height, frames } = input;

  if (!Number.isFinite(bytes) || bytes < 0) {
    return { ok: false, reason: "invalid_bytes" };
  }
  if (bytes > limits.maxBytes) {
    return { ok: false, reason: "bytes_exceeded" };
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { ok: false, reason: "invalid_dimensions" };
  }
  if (width > limits.maxWidth) {
    return { ok: false, reason: "width_exceeded" };
  }
  if (height > limits.maxHeight) {
    return { ok: false, reason: "height_exceeded" };
  }
  if (width * height > limits.maxPixels) {
    return { ok: false, reason: "pixels_exceeded" };
  }

  if (frames !== undefined) {
    if (!Number.isFinite(frames) || !Number.isInteger(frames) || frames < 1) {
      return { ok: false, reason: "invalid_frames" };
    }
    if (frames > limits.maxFrames) {
      return { ok: false, reason: "frames_exceeded" };
    }
  }

  return { ok: true };
}

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXT_PATTERN = /^[a-z0-9]{1,10}$/;

/**
 * Generates a server-owned object storage key (`<prefix>/<uuid>.<ext>`),
 * completely ignoring any user-supplied filename and rejecting traversal
 * prefixes (`..`, leading `/`, `\`, null bytes, empty/unsafe segments) (PRJ-5001).
 */
export function buildSafeStorageKey(prefix: string, ext: string): string {
  if (
    typeof prefix !== "string" ||
    prefix.length === 0 ||
    prefix.includes("\0") ||
    prefix.includes("\\") ||
    prefix.startsWith("/") ||
    prefix.includes("..")
  ) {
    throw new Error("Invalid storage key prefix");
  }

  const trimmedPrefix = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  if (trimmedPrefix.length === 0) {
    throw new Error("Invalid storage key prefix");
  }

  const segments = trimmedPrefix.split("/");
  for (const segment of segments) {
    if (!SAFE_SEGMENT_PATTERN.test(segment)) {
      throw new Error("Invalid storage key prefix");
    }
  }

  if (
    typeof ext !== "string" ||
    ext.includes("\0") ||
    ext.includes("\\") ||
    ext.includes("/") ||
    ext.includes("..")
  ) {
    throw new Error("Invalid storage key extension");
  }

  const normalizedExt = ext.trim().replace(/^\./, "").toLowerCase();
  if (!SAFE_EXT_PATTERN.test(normalizedExt)) {
    throw new Error("Invalid storage key extension");
  }

  return `${segments.join("/")}/${crypto.randomUUID()}.${normalizedExt}`;
}

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Case-insensitive normalized SHA-256 abuse blocklist lookup (PRJ-5003).
 */
export function isHashBlocked(
  sha256Hex: string,
  blocklist: Iterable<string>
): boolean {
  if (typeof sha256Hex !== "string") {
    return false;
  }

  const normalized = sha256Hex.trim().toLowerCase();
  if (!SHA256_HEX_PATTERN.test(normalized)) {
    return false;
  }

  for (const entry of blocklist) {
    if (typeof entry === "string" && entry.trim().toLowerCase() === normalized) {
      return true;
    }
  }

  return false;
}

export type RedirectValidationResult =
  | { ok: true; target: string }
  | {
      ok: false;
      reason:
        | "invalid_target"
        | "protocol_relative"
        | "disallowed_protocol"
        | "disallowed_origin";
    };

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

/**
 * Validates a redirect target against an allowed origin (PRJ-5009).
 *
 * - Allows relative single-slash paths (e.g. `/dashboard?tab=1`).
 * - Blocks protocol-relative URLs (`//evil.com`) and backslash bypasses (`/\evil.com`).
 * - Allows absolute URLs only when protocol is `http:`/`https:` and origin
 *   matches `allowedOrigin` exactly.
 * - Rejects `javascript:`, `data:`, and external origins.
 */
export function validateRedirectTarget(
  target: string,
  allowedOrigin: string
): RedirectValidationResult {
  if (typeof target !== "string") {
    return { ok: false, reason: "invalid_target" };
  }

  const trimmed = target.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_PATTERN.test(trimmed)) {
    return { ok: false, reason: "invalid_target" };
  }

  let allowed: URL;
  try {
    allowed = new URL(allowedOrigin);
  } catch {
    return { ok: false, reason: "disallowed_origin" };
  }

  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
      return { ok: false, reason: "protocol_relative" };
    }

    let resolved: URL;
    try {
      resolved = new URL(trimmed, allowed.origin);
    } catch {
      return { ok: false, reason: "invalid_target" };
    }

    if (resolved.origin !== allowed.origin) {
      return { ok: false, reason: "disallowed_origin" };
    }

    return { ok: true, target: `${resolved.pathname}${resolved.search}${resolved.hash}` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid_target" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "disallowed_protocol" };
  }

  if (parsed.origin !== allowed.origin) {
    return { ok: false, reason: "disallowed_origin" };
  }

  return { ok: true, target: parsed.toString() };
}
