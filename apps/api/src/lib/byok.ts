/**
 * BYOK (Bring Your Own Key) vault helpers and billing fallback guard for @meme/api:
 * - Supported provider list (PRJ-4721)
 * - Safe key masking that never echoes the raw secret (PRJ-4722)
 * - Local provider-specific format validation without paid API calls (PRJ-4723)
 * - In-memory vault store holding only masked preview, SHA-256 fingerprint, and spend cap (PRJ-4724)
 * - Account-deletion purge helper (PRJ-4725)
 * - Billing source resolver that refuses silent platform credit fallback on BYOK failure (PRJ-4727)
 */

import { sha256Hex } from "./auth";

export const SUPPORTED_BYOK_PROVIDERS = ["gemini", "openai", "replicate"] as const;

export type ByokProvider = (typeof SUPPORTED_BYOK_PROVIDERS)[number];

const SUPPORTED_PROVIDER_SET = new Set<string>(SUPPORTED_BYOK_PROVIDERS);

interface ProviderKeyRule {
  prefix: string;
  minLength: number;
  label: string;
}

const PROVIDER_KEY_RULES: Record<ByokProvider, ProviderKeyRule> = {
  gemini: {
    prefix: "AIza",
    minLength: 20,
    label: "Gemini",
  },
  openai: {
    prefix: "sk-",
    minLength: 20,
    label: "OpenAI",
  },
  replicate: {
    prefix: "r8_",
    minLength: 20,
    label: "Replicate",
  },
};

export interface ByokFormatValidationResult {
  valid: boolean;
  provider: ByokProvider;
  reason?: string;
}

/**
 * Validates a BYOK key's provider-specific prefix and minimum length locally
 * without making any outbound or paid API call (PRJ-4723).
 */
export function validateByokKeyFormat(
  provider: ByokProvider,
  rawKey: string
): ByokFormatValidationResult {
  if (!SUPPORTED_PROVIDER_SET.has(provider)) {
    return {
      valid: false,
      provider,
      reason: `Unsupported BYOK provider: "${String(provider)}"`,
    };
  }

  const rule = PROVIDER_KEY_RULES[provider];
  const trimmed = typeof rawKey === "string" ? rawKey.trim() : "";

  if (!trimmed) {
    return {
      valid: false,
      provider,
      reason: `${rule.label} API key must not be empty`,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      provider,
      reason: `${rule.label} API key must not contain whitespace`,
    };
  }

  if (!trimmed.startsWith(rule.prefix)) {
    return {
      valid: false,
      provider,
      reason: `${rule.label} API key must start with "${rule.prefix}"`,
    };
  }

  if (trimmed.length < rule.minLength) {
    return {
      valid: false,
      provider,
      reason: `${rule.label} API key must be at least ${rule.minLength} characters long`,
    };
  }

  return {
    valid: true,
    provider,
  };
}

/**
 * Produces a safe masked preview of an API key (e.g. `sk-...a1b2`).
 * Never returns the raw secret (PRJ-4722).
 */
export function maskApiKey(rawKey: string): string {
  const trimmed = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!trimmed) {
    return "";
  }

  if (trimmed.length <= 8) {
    return "***";
  }

  const prefix = trimmed.slice(0, 3);
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}

export interface SaveByokKeyInput {
  userId: string;
  provider: ByokProvider;
  rawKey: string;
  capUsd?: number | null;
  nowMs?: number;
}

export interface ByokSafeRecord {
  userId: string;
  provider: ByokProvider;
  maskedKey: string;
  keyFingerprint: string;
  capUsd: number | null;
  updatedAtMs: number;
}

/**
 * In-memory BYOK vault that persists only the masked preview, SHA-256 fingerprint,
 * and optional user-configured spend cap. The raw secret is discarded immediately
 * after validation and hashing (PRJ-4724, PRJ-4725).
 */
export class InMemoryByokStore {
  private readonly records = new Map<string, ByokSafeRecord>();

  private makeKey(userId: string, provider: ByokProvider): string {
    return `${userId}:${provider}`;
  }

  async saveKey(input: SaveByokKeyInput): Promise<ByokSafeRecord> {
    const userId = input.userId.trim();
    if (!userId) {
      throw new Error("userId is required");
    }

    const validation = validateByokKeyFormat(input.provider, input.rawKey);
    if (!validation.valid) {
      throw new Error(validation.reason ?? "Invalid BYOK API key format");
    }

    let capUsd: number | null = null;
    if (input.capUsd !== undefined && input.capUsd !== null) {
      if (!Number.isFinite(input.capUsd) || input.capUsd < 0) {
        throw new Error("capUsd must be a non-negative finite number");
      }
      capUsd = input.capUsd;
    }

    const trimmedKey = input.rawKey.trim();
    const keyFingerprint = await sha256Hex(trimmedKey);
    const maskedKey = maskApiKey(trimmedKey);
    const updatedAtMs = input.nowMs ?? Date.now();

    const record: ByokSafeRecord = {
      userId,
      provider: input.provider,
      maskedKey,
      keyFingerprint,
      capUsd,
      updatedAtMs,
    };

    this.records.set(this.makeKey(userId, input.provider), record);
    return { ...record };
  }

  getSafeRecord(userId: string, provider: ByokProvider): ByokSafeRecord | null {
    const record = this.records.get(this.makeKey(userId.trim(), provider));
    return record ? { ...record } : null;
  }

  listSafeRecords(userId: string): ByokSafeRecord[] {
    const normalizedUserId = userId.trim();
    const results: ByokSafeRecord[] = [];
    for (const record of this.records.values()) {
      if (record.userId === normalizedUserId) {
        results.push({ ...record });
      }
    }
    return results;
  }

  deleteKey(userId: string, provider: ByokProvider): boolean {
    return this.records.delete(this.makeKey(userId.trim(), provider));
  }

  /**
   * Removes every stored BYOK record belonging to `userId` (PRJ-4725).
   * Returns the number of deleted records.
   */
  purgeAllForUser(userId: string): number {
    const normalizedUserId = userId.trim();
    let deleted = 0;
    for (const [key, record] of this.records.entries()) {
      if (record.userId === normalizedUserId) {
        this.records.delete(key);
        deleted += 1;
      }
    }
    return deleted;
  }
}

export interface ResolveBillingSourceInput {
  hasByokKey: boolean;
  byokFailed: boolean;
  allowPlatformFallback: boolean;
  userApprovedPlatformSpend: boolean;
}

export interface ResolveBillingSourceResult {
  source: "byok" | "platform" | "blocked";
  allowed: boolean;
  reason: string;
}

/**
 * Resolves which billing source to use for an AI operation.
 * Enforces that a failed BYOK key MUST NEVER silently fall back to platform credits
 * without both `allowPlatformFallback` and explicit `userApprovedPlatformSpend` (PRJ-4727).
 */
export function resolveBillingSource(
  input: ResolveBillingSourceInput
): ResolveBillingSourceResult {
  if (!input.hasByokKey) {
    return {
      source: "platform",
      allowed: true,
      reason: "No BYOK key configured; using platform credits",
    };
  }

  if (!input.byokFailed) {
    return {
      source: "byok",
      allowed: true,
      reason: "Using user-supplied BYOK key",
    };
  }

  if (input.allowPlatformFallback && input.userApprovedPlatformSpend) {
    return {
      source: "platform",
      allowed: true,
      reason: "BYOK key failed; user explicitly enabled and approved platform credit fallback",
    };
  }

  return {
    source: "blocked",
    allowed: false,
    reason:
      "BYOK key failed; refusing to silently bill platform credits without explicit fallback opt-in and user approval",
  };
}
