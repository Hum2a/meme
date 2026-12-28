/**
 * A/B testing, privacy-safe UTM/referrer attribution, bot filtering,
 * and experiment governance registry (PRJ-5170, PRJ-5172, PRJ-5174, PRJ-5178).
 *
 * Pure, deterministic, zero-dependency utilities designed for both
 * browser and server runtimes.
 */

const FNV1A_32_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;
const UINT32_MODULO = 0x1_0000_0000;

/**
 * Computes an unsigned 32-bit FNV-1a hash of the input string.
 * Pure and deterministic across JS runtimes with zero dependencies.
 */
export function fnv1a32(input: string): number {
  let hash = FNV1A_32_OFFSET_BASIS;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV1A_32_PRIME);
  }
  return hash >>> 0;
}

/**
 * Assigns a subject to a sticky, deterministic experiment variant using FNV-1a bucketing.
 *
 * @param experimentId Unique experiment identifier (e.g. "onboarding_mode").
 * @param subjectId Stable subject identifier (e.g. anonymous session/install ID).
 * @param variants Non-empty list of variant labels.
 * @param weights Optional relative weights matching `variants.length`; defaults to equal weights.
 */
export function assignExperimentVariant<T extends string>(
  experimentId: string,
  subjectId: string,
  variants: readonly T[],
  weights?: readonly number[]
): T {
  if (variants.length === 0) {
    throw new Error("assignExperimentVariant requires at least one variant.");
  }

  let resolvedWeights: readonly number[];
  if (weights === undefined) {
    resolvedWeights = variants.map(() => 1);
  } else {
    if (weights.length !== variants.length) {
      throw new Error(
        `assignExperimentVariant weights length (${weights.length}) must match variants length (${variants.length}).`
      );
    }
    for (const w of weights) {
      if (!Number.isFinite(w) || w < 0) {
        throw new Error(
          `assignExperimentVariant weights must be finite non-negative numbers (got ${String(w)}).`
        );
      }
    }
    resolvedWeights = weights;
  }

  const totalWeight = resolvedWeights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) {
    throw new Error("assignExperimentVariant total weight must be greater than 0.");
  }

  const bucket = (fnv1a32(`${experimentId}:${subjectId}`) / UINT32_MODULO) * totalWeight;
  let cumulative = 0;
  let lastPositiveIndex = variants.length - 1;

  for (let i = 0; i < variants.length; i += 1) {
    const w = resolvedWeights[i];
    if (w > 0) {
      lastPositiveIndex = i;
      cumulative += w;
      if (bucket < cumulative) {
        return variants[i];
      }
    }
  }

  return variants[lastPositiveIndex];
}

export interface UtmAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  ref?: string;
  referrerHost?: string;
}

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
] as const;

const MAX_ATTRIBUTION_VALUE_LENGTH = 128;

function sanitizeParamValue(raw: string | null): string | undefined {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_ATTRIBUTION_VALUE_LENGTH);
}

function extractReferrerHost(referrer?: string): string | undefined {
  if (!referrer) return undefined;
  const trimmed = referrer.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return undefined;
    }
    const host = url.hostname.toLowerCase();
    return host || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extracts UTM/ref attribution parameters and a sanitized referrer hostname
 * without storing full referrer URLs, paths, query strings, or browser fingerprints.
 */
export function parseUtmAttribution(
  searchString: string,
  referrer?: string
): UtmAttribution {
  const normalizedSearch = searchString.startsWith("?")
    ? searchString.slice(1)
    : searchString;
  const params = new URLSearchParams(normalizedSearch);
  const attribution: UtmAttribution = {};

  for (const key of UTM_KEYS) {
    const value = sanitizeParamValue(params.get(key));
    if (value !== undefined) {
      attribution[key] = value;
    }
  }

  const referrerHost = extractReferrerHost(referrer);
  if (referrerHost !== undefined) {
    attribution.referrerHost = referrerHost;
  }

  return attribution;
}

const BOT_USER_AGENT_PATTERN =
  /bot|crawler|spider|slurp|headlesschrome|lighthouse|uptime|bingpreview|mediapartners-google|facebookexternalhit|twitterbot|slackbot|discordbot|whatsapp|httpclient|go-http-client|node-fetch|puppeteer|playwright|selenium|phantomjs|pingdom|statuscake|datadog|newrelic|python-requests|curl\/|wget\/|axios\//i;

/**
 * Heuristic check for common bots, crawlers, monitoring probes, and headless clients.
 * Returns `false` for missing/empty values and standard desktop/mobile browser UAs.
 */
export function isLikelyBotUserAgent(
  userAgent: string | undefined | null
): boolean {
  if (!userAgent) return false;
  const trimmed = userAgent.trim();
  if (!trimmed) return false;
  return BOT_USER_AGENT_PATTERN.test(trimmed);
}

export type ExperimentStatus = "draft" | "running" | "paused" | "shipped";

export interface ExperimentDefinition<T extends string = string> {
  readonly id: string;
  readonly ticket: string;
  readonly status: ExperimentStatus;
  readonly description: string;
  readonly variants: readonly T[];
  readonly defaultVariant: T;
  readonly weights: readonly number[];
  readonly primaryMetric: string;
  readonly guardrails: readonly string[];
  readonly notes?: string;
}

/**
 * Governance registry for all client/server experiments.
 * Every experiment MUST declare variants, weights, defaultVariant, primary metric, and guardrails.
 */
export const EXPERIMENT_REGISTRY: readonly ExperimentDefinition[] = [
  {
    id: "onboarding_mode",
    ticket: "PRJ-5178",
    status: "draft",
    description:
      "Compare first-visit blank-editor entry versus guided quick-pick template tray.",
    variants: ["control", "quick_pick_tray"] as const,
    defaultVariant: "control",
    weights: [50, 50] as const,
    primaryMetric: "first_export_rate",
    guardrails: ["bounce_rate", "time_to_first_edit_ms"],
  },
  {
    id: "remix_cta_copy",
    ticket: "PRJ-5178",
    status: "draft",
    description:
      "Test action-oriented copy variants on the template remix call-to-action button.",
    variants: ["remix_this", "caption_this", "make_yours"] as const,
    defaultVariant: "remix_this",
    weights: [34, 33, 33] as const,
    primaryMetric: "remix_start_rate",
    guardrails: ["export_completion_rate"],
  },
  {
    id: "watermark_default",
    ticket: "PRJ-5178",
    status: "paused",
    description:
      "Evaluate optional attribution watermark toggle defaulting to OFF under the free anonymous rule.",
    variants: ["off", "optional_on"] as const,
    defaultVariant: "off",
    weights: [100, 0] as const,
    primaryMetric: "share_to_visit_ratio",
    guardrails: ["export_completion_rate", "watermark_disable_rate"],
    notes:
      "Watermark stays OFF by default per Humza's signed-off free anonymous rule. No forced watermark.",
  },
] as const;
