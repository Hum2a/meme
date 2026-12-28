/**
 * API key lifecycle helpers for @meme/api:
 * - Scoped live/test (sandbox) key generation with SHA-256 hashing (PRJ-4797, PRJ-4799)
 * - Active/expiry/revocation/rotation grace-window evaluation (PRJ-4803)
 * - Optional IPv4 exact and /24 CIDR allowlist enforcement (PRJ-4804)
 */

import { randomToken, sha256Hex } from "./auth";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_ROTATION_GRACE_WINDOW_MS = MS_PER_DAY; // 24 hours

export const API_KEY_SCOPES = [
  "templates:read",
  "memes:read",
  "memes:write",
  "growth:read",
  "queue:read",
  "queue:write",
  "render:write",
  "ai:estimate",
  "publish:write",
  "admin:read",
  "admin:write",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];
export type ApiKeyMode = "live" | "test";

const VALID_SCOPE_SET = new Set<string>(API_KEY_SCOPES);

export interface GenerateScopedApiKeyInput {
  mode: ApiKeyMode;
  scopes: readonly ApiKeyScope[];
  expiresInDays?: number;
  nowMs?: number;
}

export interface GeneratedScopedApiKey {
  /** Raw token shown once at creation time — never persist this value. */
  rawKey: string;
  /** SHA-256 hex digest of rawKey suitable for D1 storage. */
  keyHash: string;
  /** Safe display prefix including mode marker (e.g. `meme_live_a1b2c3d4`). */
  prefix: string;
  mode: ApiKeyMode;
  sandbox: boolean;
  scopes: ApiKeyScope[];
  createdAtMs: number;
  expiresAtMs: number | null;
}

export interface KeyActiveStateInput {
  revokedAt?: number | string | null;
  expiresAtMs?: number | null;
  graceUntilMs?: number | null;
  nowMs?: number;
}

export interface RotateApiKeyInput {
  oldKey: {
    mode: ApiKeyMode;
    scopes: readonly ApiKeyScope[];
  };
  graceWindowMs?: number;
  expiresInDays?: number;
  nowMs?: number;
}

export interface RotatedApiKeyResult {
  newKey: GeneratedScopedApiKey;
  oldKeyGraceUntilMs: number;
}

function normalizeScopes(scopes: readonly ApiKeyScope[]): ApiKeyScope[] {
  const unique: ApiKeyScope[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    if (!VALID_SCOPE_SET.has(scope)) {
      throw new Error(`Invalid API key scope: "${String(scope)}"`);
    }
    if (!seen.has(scope)) {
      seen.add(scope);
      unique.push(scope);
    }
  }
  return unique;
}

export async function generateScopedApiKey(
  input: GenerateScopedApiKeyInput
): Promise<GeneratedScopedApiKey> {
  if (input.mode !== "live" && input.mode !== "test") {
    throw new Error(`Invalid API key mode: "${String(input.mode)}"`);
  }

  const scopes = normalizeScopes(input.scopes);
  const nowMs = input.nowMs ?? Date.now();

  let expiresAtMs: number | null = null;
  if (input.expiresInDays !== undefined) {
    if (!Number.isFinite(input.expiresInDays) || input.expiresInDays <= 0) {
      throw new Error("expiresInDays must be a positive finite number");
    }
    expiresAtMs = nowMs + Math.round(input.expiresInDays * MS_PER_DAY);
  }

  const modePrefix = input.mode === "test" ? "meme_test_" : "meme_live_";
  const rawKey = `${modePrefix}${randomToken(24)}`;
  const keyHash = await sha256Hex(rawKey);
  const prefix = rawKey.slice(0, modePrefix.length + 8);

  return {
    rawKey,
    keyHash,
    prefix,
    mode: input.mode,
    sandbox: input.mode === "test",
    scopes,
    createdAtMs: nowMs,
    expiresAtMs,
  };
}

export function isKeyActive(input: KeyActiveStateInput): boolean {
  const nowMs = input.nowMs ?? Date.now();

  if (input.revokedAt !== null && input.revokedAt !== undefined) {
    return false;
  }

  if (input.expiresAtMs !== null && input.expiresAtMs !== undefined && nowMs >= input.expiresAtMs) {
    return false;
  }

  if (input.graceUntilMs !== null && input.graceUntilMs !== undefined && nowMs >= input.graceUntilMs) {
    return false;
  }

  return true;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    octets.push(value);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

export function isIpAllowedForKey(
  clientIp: string,
  allowlist?: string[] | null
): boolean {
  if (!allowlist || allowlist.length === 0) {
    return true;
  }

  const normalizedClientIp = clientIp.trim();
  if (!normalizedClientIp) {
    return false;
  }

  const clientOctets = parseIpv4Octets(normalizedClientIp);

  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    if (entry === normalizedClientIp) {
      return true;
    }

    if (entry.endsWith("/24") && clientOctets) {
      const baseIp = entry.slice(0, -3);
      const baseOctets = parseIpv4Octets(baseIp);
      if (
        baseOctets &&
        baseOctets[0] === clientOctets[0] &&
        baseOctets[1] === clientOctets[1] &&
        baseOctets[2] === clientOctets[2]
      ) {
        return true;
      }
    }
  }

  return false;
}

export async function rotateApiKey(
  input: RotateApiKeyInput
): Promise<RotatedApiKeyResult> {
  const nowMs = input.nowMs ?? Date.now();
  const graceWindowMs = input.graceWindowMs ?? DEFAULT_ROTATION_GRACE_WINDOW_MS;

  if (!Number.isFinite(graceWindowMs) || graceWindowMs < 0) {
    throw new Error("graceWindowMs must be a non-negative finite number");
  }

  const newKey = await generateScopedApiKey({
    mode: input.oldKey.mode,
    scopes: input.oldKey.scopes,
    expiresInDays: input.expiresInDays,
    nowMs,
  });

  return {
    newKey,
    oldKeyGraceUntilMs: nowMs + graceWindowMs,
  };
}
