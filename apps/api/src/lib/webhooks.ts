/**
 * Edge-safe SSRF target URL validation and HMAC-SHA256 webhook signing/verification.
 * Uses Web Crypto API only (zero Node-only dependencies) for Cloudflare Workers.
 *
 * Covers:
 * - PRJ-4868: SSRF hardening for outbound webhook target URLs
 */

const DEFAULT_TOLERANCE_SEC = 300;
const encoder = new TextEncoder();

export type WebhookUrlValidationResult =
  | { ok: true; url: string }
  | { ok: false; error: string; message: string };

export interface VerifyWebhookSignatureInput {
  secret: string;
  header: string;
  body: string;
  toleranceSec?: number;
  nowSec?: number;
}

export type VerifyWebhookSignatureResult =
  | { ok: true; timestampSec: number }
  | {
      ok: false;
      error:
        | "invalid_secret"
        | "invalid_header"
        | "missing_signature"
        | "timestamp_out_of_range"
        | "invalid_signature";
      message: string;
    };

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isBlockedIpv4(octets: [number, number, number, number]): string | null {
  const [a, b] = octets;

  // 0.0.0.0/8 (unspecified / current network)
  if (a === 0) return "unspecified_ip";
  // 127.0.0.0/8 (loopback)
  if (a === 127) return "loopback_ip";
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return "metadata_or_link_local_ip";
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return "private_ip";
  // 172.16.0.0/12 (RFC1918: 172.16.* - 172.31.*)
  if (a === 172 && b >= 16 && b <= 31) return "private_ip";
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return "private_ip";

  return null;
}

function normalizeHostname(hostname: string): string {
  let normalized = hostname.trim().toLowerCase();
  if (normalized.startsWith("[") && normalized.endsWith("]")) {
    normalized = normalized.slice(1, -1);
  }
  while (normalized.endsWith(".")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function isBlockedIpv6(host: string): string | null {
  if (!host.includes(":")) return null;

  // Loopback / unspecified
  if (
    host === "::1" ||
    host === "0:0:0:0:0:0:0:1" ||
    host === "::" ||
    host === "0:0:0:0:0:0:0:0"
  ) {
    return "loopback_or_unspecified_ip";
  }

  // IPv4-mapped IPv6 (dotted or hex form produced by WHATWG URL parser)
  const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
  if (mappedDotted) {
    const octets = parseIpv4(mappedDotted[1]);
    if (octets) {
      return isBlockedIpv4(octets);
    }
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isBlockedIpv4([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
  }

  // Unique local fc00::/7 (fc.. or fd..)
  if (host.startsWith("fc") || host.startsWith("fd")) {
    return "private_ipv6";
  }
  // Link-local fe80::/10
  if (/^fe[89ab]/.test(host)) {
    return "link_local_ipv6";
  }

  return null;
}

/**
 * Validates an outbound webhook target URL against SSRF risks (PRJ-4868).
 * Requires `https:`, rejects embedded credentials, localhost, loopback,
 * cloud metadata IPs, link-local addresses, and RFC1918 private ranges.
 */
export function validateWebhookTargetUrl(rawUrl: string): WebhookUrlValidationResult {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "invalid_url",
      message: "Webhook target URL must be a non-empty string.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: "invalid_url",
      message: "Webhook target URL is not a valid URL.",
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "insecure_protocol",
      message: `Webhook target URL must use https: (got ${parsed.protocol}).`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: "credentials_not_allowed",
      message: "Webhook target URL must not include embedded credentials.",
    };
  }

  const host = normalizeHostname(parsed.hostname);
  if (!host) {
    return {
      ok: false,
      error: "invalid_host",
      message: "Webhook target URL must include a valid hostname.",
    };
  }

  if (host === "localhost" || host.endsWith(".localhost")) {
    return {
      ok: false,
      error: "ssrf_blocked",
      message: "Webhook target host localhost is not allowed.",
    };
  }

  const ipv4 = parseIpv4(host);
  if (ipv4) {
    const reason = isBlockedIpv4(ipv4);
    if (reason) {
      return {
        ok: false,
        error: "ssrf_blocked",
        message: `Webhook target IP ${host} is blocked (${reason}).`,
      };
    }
  }

  const ipv6Reason = isBlockedIpv6(host);
  if (ipv6Reason) {
    return {
      ok: false,
      error: "ssrf_blocked",
      message: `Webhook target IPv6 ${host} is blocked (${ipv6Reason}).`,
    };
  }

  return { ok: true, url: parsed.toString() };
}

async function computeHmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

/**
 * Computes an HMAC-SHA256 webhook signature header in the format `t=<ts>,v1=<hex>`.
 */
export async function signWebhookPayload(
  secret: string,
  timestampSec: number,
  body: string
): Promise<string> {
  if (!secret) {
    throw new Error("Webhook signing secret must be non-empty.");
  }
  if (!Number.isFinite(timestampSec) || !Number.isInteger(timestampSec)) {
    throw new Error("timestampSec must be a finite integer.");
  }

  const signedPayload = `${timestampSec}.${body}`;
  const mac = await computeHmacSha256Bytes(secret, signedPayload);
  return `t=${timestampSec},v1=${toHex(mac)}`;
}

/**
 * Verifies an HMAC-SHA256 webhook signature header (`t=<ts>,v1=<hex>`) using
 * constant-time comparison and enforces a replay-protection timestamp window.
 */
export async function verifyWebhookSignature(
  input: VerifyWebhookSignatureInput
): Promise<VerifyWebhookSignatureResult> {
  const { secret, header, body } = input;
  const toleranceSec = input.toleranceSec ?? DEFAULT_TOLERANCE_SEC;
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);

  if (!secret) {
    return {
      ok: false,
      error: "invalid_secret",
      message: "Webhook signing secret must be non-empty.",
    };
  }

  if (!header || typeof header !== "string") {
    return {
      ok: false,
      error: "invalid_header",
      message: "Webhook signature header is missing or invalid.",
    };
  }

  let timestampSec: number | null = null;
  const signatures: Uint8Array[] = [];

  for (const segment of header.split(",")) {
    const idx = segment.indexOf("=");
    if (idx === -1) continue;
    const key = segment.slice(0, idx).trim();
    const value = segment.slice(idx + 1).trim();

    if (key === "t") {
      if (!/^\d+$/.test(value)) {
        return {
          ok: false,
          error: "invalid_header",
          message: "Webhook signature timestamp is not a valid integer.",
        };
      }
      timestampSec = Number(value);
    } else if (key === "v1") {
      const parsed = fromHex(value);
      if (parsed) {
        signatures.push(parsed);
      }
    }
  }

  if (timestampSec === null || !Number.isSafeInteger(timestampSec)) {
    return {
      ok: false,
      error: "invalid_header",
      message: "Webhook signature header is missing a valid timestamp (t=).",
    };
  }

  if (signatures.length === 0) {
    return {
      ok: false,
      error: "missing_signature",
      message: "Webhook signature header is missing a valid v1 signature.",
    };
  }

  if (Math.abs(nowSec - timestampSec) > toleranceSec) {
    return {
      ok: false,
      error: "timestamp_out_of_range",
      message: `Webhook signature timestamp is outside the ${toleranceSec}s tolerance window.`,
    };
  }

  const expected = await computeHmacSha256Bytes(secret, `${timestampSec}.${body}`);
  const matched = signatures.some((candidate) => timingSafeEqual(candidate, expected));
  if (!matched) {
    return {
      ok: false,
      error: "invalid_signature",
      message: "Webhook signature verification failed.",
    };
  }

  return { ok: true, timestampSec };
}
