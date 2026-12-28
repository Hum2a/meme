/**
 * Edge-safe privacy helpers for @meme/api:
 * - PRJ-5054: PECR consent default-off evaluation
 * - PRJ-5055: IPv4 /24 and IPv6 /64 truncation for cookieless privacy
 * - PRJ-5056: Data portability export manifest with SHA-256 integrity hash
 *
 * Uses Web Crypto via `./auth` with zero Node-only dependencies.
 */

import { sha256Hex } from "./auth";

export interface ConsentInput {
  analytics?: boolean;
  ads?: boolean;
  updatedAt?: string;
}

export interface ConsentState {
  essential: true;
  analytics: boolean;
  ads: boolean;
  updatedAt: string;
}

export interface PortabilityManifest {
  schemaVersion: 1;
  exportedAt: string;
  byteLength: number;
  sha256: string;
  keys: string[];
}

const IPV4_OCTET_RE = /^(0|[1-9]\d{0,2})$/;
const IPV6_GROUP_RE = /^[0-9a-fA-F]{1,4}$/;

function parseIpv4Octets(ip: string): string[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  for (const part of parts) {
    if (!IPV4_OCTET_RE.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
  }
  return parts;
}

function expandIpv6(ip: string): string[] | null {
  if (!ip.includes(":")) return null;
  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return null;

  const leftRaw = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const rightRaw =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  for (const group of [...leftRaw, ...rightRaw]) {
    if (!IPV6_GROUP_RE.test(group)) return null;
  }

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const missing = 8 - (leftRaw.length + rightRaw.length);
    if (missing < 1) return null;
    groups = [...leftRaw, ...Array<string>(missing).fill("0"), ...rightRaw];
  } else {
    if (leftRaw.length !== 8) return null;
    groups = leftRaw;
  }

  return groups.map((g) => parseInt(g, 16).toString(16));
}

/**
 * Truncates an IP address to preserve coarse network locality without storing
 * full client identifiers:
 * - IPv4: masks the final octet (`/24`), e.g. `"203.0.113.42"` -> `"203.0.113.0"`
 * - IPv6: masks the 64-bit host interface identifier (`/64`), e.g.
 *   `"2001:db8:85a3:1:2:3:4:5"` -> `"2001:db8:85a3:1::"`
 * - Empty or invalid values return `"unknown"`.
 */
export function truncateIpAddress(ip: string): string {
  if (typeof ip !== "string") return "unknown";
  const trimmed = ip.trim();
  if (!trimmed) return "unknown";

  const ipv4 = parseIpv4Octets(trimmed);
  if (ipv4) {
    return `${ipv4[0]}.${ipv4[1]}.${ipv4[2]}.0`;
  }

  const ipv6 = expandIpv6(trimmed);
  if (ipv6) {
    const prefix = ipv6.slice(0, 4);
    while (prefix.length > 0 && prefix[prefix.length - 1] === "0") {
      prefix.pop();
    }
    return prefix.length === 0 ? "::" : `${prefix.join(":")}::`;
  }

  return "unknown";
}

/**
 * Evaluates PECR-compliant consent state:
 * - `essential` is always `true`.
 * - `analytics` and `ads` are strictly `false` unless explicitly set to `true`.
 */
export function evaluateConsentState(input?: ConsentInput): ConsentState {
  return {
    essential: true,
    analytics: input?.analytics === true,
    ads: input?.ads === true,
    updatedAt: input?.updatedAt ?? new Date().toISOString(),
  };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Date) {
      return value.toISOString();
    }
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Builds a deterministic portability manifest for a user data export bundle so
 * recipients can verify payload integrity via byte length and SHA-256 digest.
 */
export async function buildPortabilityManifest(
  exportBundle: Record<string, unknown>,
  exportedAt?: string
): Promise<PortabilityManifest> {
  const canonicalJson = JSON.stringify(canonicalizeValue(exportBundle));
  const byteLength = new TextEncoder().encode(canonicalJson).byteLength;
  const sha256 = await sha256Hex(canonicalJson);
  const keys = Object.keys(exportBundle).sort();

  return {
    schemaVersion: 1,
    exportedAt: exportedAt ?? new Date().toISOString(),
    byteLength,
    sha256,
    keys,
  };
}
