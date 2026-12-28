/**
 * Runtime config validation, deterministic percentage rollouts, and
 * auto-rollback evaluation helpers for @meme/api
 * (PRJ-5246, PRJ-5247, PRJ-5248, PRJ-5249, PRJ-5250).
 */

import { z } from "zod";

const DEFAULT_PUBLIC_ORIGIN = "http://localhost:8787";
const DEFAULT_CORS_ORIGIN = "*";

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const HttpOriginSchema = z
  .string()
  .trim()
  .min(1)
  .refine(isValidHttpUrl, {
    message: "Expected a valid http:// or https:// origin URL",
  });

const CorsOriginSchema = z
  .string()
  .trim()
  .min(1)
  .default(DEFAULT_CORS_ORIGIN)
  .refine(
    (value) => {
      if (value === "*") return true;
      const origins = value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);
      return origins.length > 0 && origins.every(isValidHttpUrl);
    },
    {
      message:
        'CORS_ORIGIN must be "*" or a comma-separated list of valid http:// or https:// URLs',
    }
  );

const EmailSchema = z.string().email();

const AdminEmailsSchema = z
  .preprocess((value) => {
    if (value === undefined || value === null || value === "") {
      return [];
    }
    if (Array.isArray(value)) {
      return value
        .map((item) => (typeof item === "string" ? item.trim().toLowerCase() : item))
        .filter((item) => item !== "");
    }
    if (typeof value === "string") {
      return value
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry.length > 0);
    }
    return value;
  }, z.array(EmailSchema))
  .default([]);

const SpendCapSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === "") {
    return 0;
  }
  if (typeof value === "string") {
    return Number(value.trim());
  }
  return value;
}, z.number().finite().min(0, "DEFAULT_AI_SPEND_CAP_USD must be >= 0"));

export const RuntimeConfigSchema = z.object({
  ENVIRONMENT: z
    .enum(["development", "staging", "production"])
    .default("development"),
  PUBLIC_ORIGIN: HttpOriginSchema.default(DEFAULT_PUBLIC_ORIGIN),
  DEFAULT_AI_SPEND_CAP_USD: SpendCapSchema,
  CORS_ORIGIN: CorsOriginSchema,
  ADMIN_EMAILS: AdminEmailsSchema,
});

export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;

/**
 * Validate runtime environment configuration with safe defaults (PRJ-5249).
 *
 * `DEFAULT_AI_SPEND_CAP_USD` strictly defaults to `0` ($0 cap).
 * Rejects negative spend caps and invalid origin URLs.
 */
export function validateRuntimeConfig(
  env: Record<string, unknown> = {}
): RuntimeConfig {
  return RuntimeConfigSchema.parse(env);
}

const FNV_OFFSET_BASIS_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;

/**
 * Compute a deterministic FNV-1a 32-bit hash bucket in `0..99`.
 */
export function getRolloutBucket(flagKey: string, subjectId: string): number {
  const input = `${flagKey}:${subjectId}`;
  let hash = FNV_OFFSET_BASIS_32;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME_32) >>> 0;
  }
  return (hash >>> 0) % 100;
}

export interface PercentageRolloutInput {
  flagKey: string;
  subjectId: string;
  percentage: number;
  cohort?: string;
}

/**
 * Deterministic percentage rollout evaluation with beta cohort override (PRJ-5247).
 *
 * - Always returns `true` when `cohort === "beta"`.
 * - Returns `false` when `percentage <= 0` (0% = off).
 * - Returns `true` when `percentage >= 100` (100% = all).
 * - Otherwise returns `bucket < percentage` using FNV-1a bucketing in `0..99`.
 */
export function isInPercentageRollout(input: PercentageRolloutInput): boolean {
  if (input.cohort === "beta") {
    return true;
  }
  if (!Number.isFinite(input.percentage) || input.percentage <= 0) {
    return false;
  }
  if (input.percentage >= 100) {
    return true;
  }
  const bucket = getRolloutBucket(input.flagKey, input.subjectId);
  return bucket < input.percentage;
}

export interface AutoRollbackInput {
  errorRatePct: number;
  p95LatencyMs: number;
  maxErrorRatePct?: number;
  maxP95LatencyMs?: number;
}

export interface AutoRollbackResult {
  rollback: boolean;
  reasons: string[];
}

/**
 * Evaluate rollout health metrics against thresholds to decide whether
 * automatic rollback should be triggered (PRJ-5248).
 */
export function shouldTriggerAutoRollback(
  input: AutoRollbackInput
): AutoRollbackResult {
  const maxErrorRatePct = input.maxErrorRatePct ?? 5;
  const maxP95LatencyMs = input.maxP95LatencyMs ?? 2000;
  const reasons: string[] = [];

  if (input.errorRatePct > maxErrorRatePct) {
    reasons.push(
      `error_rate_exceeded: ${input.errorRatePct}% > ${maxErrorRatePct}%`
    );
  }

  if (input.p95LatencyMs > maxP95LatencyMs) {
    reasons.push(
      `p95_latency_exceeded: ${input.p95LatencyMs}ms > ${maxP95LatencyMs}ms`
    );
  }

  return {
    rollback: reasons.length > 0,
    reasons,
  };
}
