/**
 * Provider cost table, terms registry, retry backoff helper, and mock AI provider.
 *
 * Covers:
 * - PRJ-4717: Retry/backoff calculation with 429/quota handling and cap
 * - PRJ-4718: Versioned provider cost table (deterministic $0, mock $0, placeholders)
 * - PRJ-4719: Deterministic $0 sandbox mock AI provider for dev/CI tests
 * - PRJ-4720: Provider terms registry with trainsOnUserUploads: false policy
 */

import type { AiGenerationKind } from "./schemas";

export type ProviderId =
  | "deterministic"
  | "mock-sandbox"
  | "openai-placeholder"
  | "anthropic-placeholder"
  | "stability-placeholder";

export type ProviderStatus = "active" | "disabled-no-key" | "mock";

export const PROVIDER_COST_TABLE_VERSION = "2026-12-28.v1" as const;

export interface ProviderCostEntry {
  providerId: ProviderId;
  displayName: string;
  version: typeof PROVIDER_COST_TABLE_VERSION;
  currency: "USD";
  effectiveDate: string;
  requiresApiKey: boolean;
  kindCostsUsd: Readonly<Record<AiGenerationKind, number>>;
  notes: string;
}

/**
 * Versioned unit-cost table for deterministic, mock, and placeholder AI providers.
 * All placeholder values are non-binding estimates until API keys are approved.
 */
export const PROVIDER_COST_TABLE: Readonly<
  Record<ProviderId, ProviderCostEntry>
> = {
  deterministic: {
    providerId: "deterministic",
    displayName: "Deterministic Local Engine",
    version: PROVIDER_COST_TABLE_VERSION,
    currency: "USD",
    effectiveDate: "2026-12-28",
    requiresApiKey: false,
    kindCostsUsd: {
      "deterministic-caption": 0,
      "ai-caption": 0,
      "ai-image-draft": 0,
      "ai-image-hd": 0,
    },
    notes: "Local template and caption rules. Always $0.",
  },
  "mock-sandbox": {
    providerId: "mock-sandbox",
    displayName: "Mock Sandbox Provider",
    version: PROVIDER_COST_TABLE_VERSION,
    currency: "USD",
    effectiveDate: "2026-12-28",
    requiresApiKey: false,
    kindCostsUsd: {
      "deterministic-caption": 0,
      "ai-caption": 0,
      "ai-image-draft": 0,
      "ai-image-hd": 0,
    },
    notes: "Deterministic sandbox provider for dev and CI tests. Always $0.",
  },
  "openai-placeholder": {
    providerId: "openai-placeholder",
    displayName: "OpenAI (Placeholder)",
    version: PROVIDER_COST_TABLE_VERSION,
    currency: "USD",
    effectiveDate: "2026-12-28",
    requiresApiKey: true,
    kindCostsUsd: {
      "deterministic-caption": 0,
      "ai-caption": 0.002,
      "ai-image-draft": 0.02,
      "ai-image-hd": 0.06,
    },
    notes:
      "Placeholder cost schedule pending approved API key and spend-cap sign-off.",
  },
  "anthropic-placeholder": {
    providerId: "anthropic-placeholder",
    displayName: "Anthropic (Placeholder)",
    version: PROVIDER_COST_TABLE_VERSION,
    currency: "USD",
    effectiveDate: "2026-12-28",
    requiresApiKey: true,
    kindCostsUsd: {
      "deterministic-caption": 0,
      "ai-caption": 0.002,
      "ai-image-draft": 0.02,
      "ai-image-hd": 0.06,
    },
    notes:
      "Placeholder cost schedule pending approved API key and spend-cap sign-off.",
  },
  "stability-placeholder": {
    providerId: "stability-placeholder",
    displayName: "Stability AI (Placeholder)",
    version: PROVIDER_COST_TABLE_VERSION,
    currency: "USD",
    effectiveDate: "2026-12-28",
    requiresApiKey: true,
    kindCostsUsd: {
      "deterministic-caption": 0,
      "ai-caption": 0.002,
      "ai-image-draft": 0.02,
      "ai-image-hd": 0.06,
    },
    notes:
      "Placeholder cost schedule pending approved API key and spend-cap sign-off.",
  },
};

export interface ProviderTermsEntry {
  providerId: ProviderId;
  displayName: string;
  status: ProviderStatus;
  trainsOnUserUploads: false;
  dataRetentionNotes: string;
  termsUrl: string | null;
  lastReviewedDate: string;
}

/**
 * Registry of provider data-handling terms, retention expectations, and active status.
 * Policy requires `trainsOnUserUploads: false` across every registered provider.
 */
export const PROVIDER_TERMS_REGISTRY: Readonly<
  Record<ProviderId, ProviderTermsEntry>
> = {
  deterministic: {
    providerId: "deterministic",
    displayName: "Deterministic Local Engine",
    status: "active",
    trainsOnUserUploads: false,
    dataRetentionNotes:
      "Runs entirely in-process with zero external network calls or upload retention.",
    termsUrl: null,
    lastReviewedDate: "2026-12-28",
  },
  "mock-sandbox": {
    providerId: "mock-sandbox",
    displayName: "Mock Sandbox Provider",
    status: "mock",
    trainsOnUserUploads: false,
    dataRetentionNotes:
      "In-memory deterministic stub for dev/CI. No uploads leave the process or are stored.",
    termsUrl: null,
    lastReviewedDate: "2026-12-28",
  },
  "openai-placeholder": {
    providerId: "openai-placeholder",
    displayName: "OpenAI (Placeholder)",
    status: "disabled-no-key",
    trainsOnUserUploads: false,
    dataRetentionNotes:
      "Disabled until API key and zero-training / API data-usage terms are verified.",
    termsUrl: "https://openai.com/policies/api-data-usage-policies",
    lastReviewedDate: "2026-12-28",
  },
  "anthropic-placeholder": {
    providerId: "anthropic-placeholder",
    displayName: "Anthropic (Placeholder)",
    status: "disabled-no-key",
    trainsOnUserUploads: false,
    dataRetentionNotes:
      "Disabled until API key and commercial zero-training retention terms are verified.",
    termsUrl: "https://www.anthropic.com/legal/commercial-terms",
    lastReviewedDate: "2026-12-28",
  },
  "stability-placeholder": {
    providerId: "stability-placeholder",
    displayName: "Stability AI (Placeholder)",
    status: "disabled-no-key",
    trainsOnUserUploads: false,
    dataRetentionNotes:
      "Disabled until API key and non-training enterprise API retention terms are verified.",
    termsUrl: "https://stability.ai/terms-of-use",
    lastReviewedDate: "2026-12-28",
  },
};

export interface RetryBackoffOptions {
  baseMs?: number;
  maxMs?: number;
  status?: number;
}

const DEFAULT_BACKOFF_BASE_MS = 500;
const DEFAULT_BACKOFF_MAX_MS = 30_000;
const QUOTA_BACKOFF_MULTIPLIER = 2;

/**
 * Computes capped exponential retry backoff delay in milliseconds.
 * Applies a stricter quota multiplier when `status` is 429 (Too Many Requests).
 */
export function computeRetryBackoffMs(
  attempt: number,
  options: RetryBackoffOptions = {}
): number {
  const safeAttempt = Number.isFinite(attempt)
    ? Math.max(0, Math.floor(attempt))
    : 0;
  const rawBase = options.baseMs ?? DEFAULT_BACKOFF_BASE_MS;
  const rawMax = options.maxMs ?? DEFAULT_BACKOFF_MAX_MS;
  const safeBaseMs = Number.isFinite(rawBase)
    ? Math.max(0, rawBase)
    : DEFAULT_BACKOFF_BASE_MS;
  const safeMaxMs = Number.isFinite(rawMax)
    ? Math.max(0, rawMax)
    : DEFAULT_BACKOFF_MAX_MS;

  const multiplier = options.status === 429 ? QUOTA_BACKOFF_MULTIPLIER : 1;
  const rawDelay = safeBaseMs * multiplier * 2 ** safeAttempt;

  if (!Number.isFinite(rawDelay)) {
    return safeMaxMs;
  }

  return Math.min(safeMaxMs, rawDelay);
}

export interface MockAiGenerateInput {
  kind: AiGenerationKind;
  prompt: string;
  seed?: number;
}

export interface MockAiGenerateOutput {
  providerId: "mock-sandbox";
  status: "mock";
  kind: AiGenerationKind;
  requestId: string;
  outputText: string;
  costUsd: 0;
  isMock: true;
  trainsOnUserUploads: false;
}

export interface MockAiProvider {
  readonly id: "mock-sandbox";
  readonly status: "mock";
  readonly costUsd: 0;
  readonly trainsOnUserUploads: false;
  generate(input: MockAiGenerateInput): MockAiGenerateOutput;
}

function stableHashHex(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Creates a deterministic $0 sandbox AI provider that returns predictable fake
 * outputs for local development and CI tests.
 */
export function createMockAiProvider(): MockAiProvider {
  return {
    id: "mock-sandbox",
    status: "mock",
    costUsd: 0,
    trainsOnUserUploads: false,
    generate(input: MockAiGenerateInput): MockAiGenerateOutput {
      const normalizedPrompt = input.prompt.trim().replace(/\s+/g, " ");
      const seed = Number.isFinite(input.seed) ? Math.floor(input.seed ?? 0) : 0;
      const digest = stableHashHex(`${input.kind}|${seed}|${normalizedPrompt}`);
      const preview =
        normalizedPrompt.length > 0 ? normalizedPrompt : "(empty prompt)";

      const outputText =
        input.kind === "ai-image-draft" || input.kind === "ai-image-hd"
          ? `[mock:${input.kind}:${digest}] Placeholder render for "${preview}"`
          : `[mock:${input.kind}:${digest}] Predictable caption for "${preview}"`;

      return {
        providerId: "mock-sandbox",
        status: "mock",
        kind: input.kind,
        requestId: `mock-${digest}`,
        outputText,
        costUsd: 0,
        isMock: true,
        trainsOnUserUploads: false,
      };
    },
  };
}
