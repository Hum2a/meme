/**
 * Security headers and Content-Security-Policy (CSP) policy builder
 * for @meme/api (PRJ-5013, PRJ-5014).
 *
 * Pure, edge-safe helpers with zero Node-only dependencies.
 */

export interface CspPolicyOptions {
  /** Optional cryptographic nonce added to `script-src` as `'nonce-<value>'`. */
  nonce?: string;
  /** Additional origins allowed in `connect-src` alongside `'self'`. */
  connectSources?: readonly string[];
}

export interface SecurityHeadersOptions extends CspPolicyOptions {
  /**
   * Emit `Content-Security-Policy-Report-Only` instead of enforcing
   * `Content-Security-Policy`. Defaults to `true`.
   */
  reportOnly?: boolean;
  /**
   * Include `Strict-Transport-Security` header. Defaults to `true`.
   */
  enableHsts?: boolean;
}

const DEFAULT_HSTS_VALUE = "max-age=31536000; includeSubDomains";
const DEFAULT_PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

// Safe base64 / URL-safe token characters to prevent CSP header injection.
const SAFE_NONCE_RE = /^[A-Za-z0-9+/=_-]+$/;
const UNSAFE_DIRECTIVE_CHAR_RE = /[;\r\n]/;

function normalizeNonce(nonce?: string): string | undefined {
  if (typeof nonce !== "string") {
    return undefined;
  }
  const trimmed = nonce.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!SAFE_NONCE_RE.test(trimmed)) {
    throw new Error("Invalid CSP nonce: contains disallowed characters");
  }
  return trimmed;
}

function normalizeConnectSources(sources?: readonly string[]): string[] {
  if (!sources || sources.length === 0) {
    return [];
  }
  const seen = new Set<string>(["'self'"]);
  const result: string[] = [];

  for (const raw of sources) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (UNSAFE_DIRECTIVE_CHAR_RE.test(trimmed)) {
      throw new Error(
        `Invalid CSP connect-src entry: ${JSON.stringify(trimmed)}`
      );
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }

  return result;
}

/**
 * Builds a strict Content-Security-Policy directive string (PRJ-5013).
 *
 * Includes `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
 * `frame-ancestors 'self'`, `img-src 'self' data: blob: https:`,
 * `connect-src 'self' ...`, `form-action 'self'`, and `script-src`
 * with an optional `'nonce-<nonce>'`.
 */
export function buildCspDirectiveString(options: CspPolicyOptions = {}): string {
  const safeNonce = normalizeNonce(options.nonce);
  const extraConnectSources = normalizeConnectSources(options.connectSources);

  const scriptSrc = safeNonce
    ? `script-src 'self' 'nonce-${safeNonce}'`
    : "script-src 'self'";
  const connectSrc =
    extraConnectSources.length > 0
      ? `connect-src 'self' ${extraConnectSources.join(" ")}`
      : "connect-src 'self'";

  return [
    "default-src 'self'",
    scriptSrc,
    connectSrc,
    "img-src 'self' data: blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * Builds standard HTTP security headers including CSP (PRJ-5014).
 *
 * Defaults to `reportOnly: true` (`Content-Security-Policy-Report-Only`)
 * and `enableHsts: true` (`Strict-Transport-Security`).
 */
export function buildSecurityHeaders(
  options: SecurityHeadersOptions = {}
): Record<string, string> {
  const { nonce, connectSources, reportOnly = true, enableHsts = true } = options;

  const headers: Record<string, string> = {};

  if (enableHsts) {
    headers["Strict-Transport-Security"] = DEFAULT_HSTS_VALUE;
  }

  headers["X-Content-Type-Options"] = "nosniff";
  headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
  headers["Permissions-Policy"] = DEFAULT_PERMISSIONS_POLICY;
  headers["X-Frame-Options"] = "SAMEORIGIN";

  const cspHeaderName = reportOnly
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";
  headers[cspHeaderName] = buildCspDirectiveString({ nonce, connectSources });

  return headers;
}
