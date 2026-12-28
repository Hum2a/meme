/**
 * Edge-safe Instagram Pipeline & Scheduling Queue Engine.
 *
 * Covers:
 * - PRJ-5310: Rights / licence gate for publishing
 * - PRJ-5313: Publish-to-Instagram eligibility evaluator
 * - PRJ-5314: Queue asset package manifest builder
 * - PRJ-5315: Dedupe manifest helpers (content hash, perceptual hash, caption Jaccard)
 * - PRJ-5316: Watermark & credit policy resolver
 * - PRJ-5317: Remix lineage & source attribution metadata builder
 * - PRJ-5318: Queue state machine with strict validated transitions
 * - PRJ-5338: Cadence rules validator (daily cap, spacing, pillar/series balance, bursts)
 * - PRJ-5340: Curated best-times slot engine
 * - PRJ-5341: Weighted best-times learning update from observed engagement
 * - PRJ-5344: 429 / rate-limit stop-and-shift rule
 */

import {
  DEFAULT_LORE_DROPS_ACCOUNT,
  INSTAGRAM_MAX_CAPTION_CHARS,
} from "./cross-post";
import {
  validateIgPostSpec,
  type IgFormat,
  type ValidateIgPostSpecInput,
} from "./ig-formats";
import { formatRemixCredit, type RemixLineage } from "./remix";
import {
  buildAiDisclosureMetadata,
  screenAiPrompt,
  type AiDisclosureInput,
  type AiDisclosureMetadataPayload,
} from "./safety";

/* -------------------------------------------------------------------------- */
/* PRJ-5310 / PRJ-5313: Rights Gate & Publish Eligibility                     */
/* -------------------------------------------------------------------------- */

export const ALLOWED_RIGHTS_SOURCES = ["original", "licensed", "byo"] as const;
export type AllowedRightsSource = (typeof ALLOWED_RIGHTS_SOURCES)[number];

export const BLOCKED_RIGHTS_SOURCES = ["ripped", "unverified", "unknown"] as const;
export type BlockedRightsSource = (typeof BLOCKED_RIGHTS_SOURCES)[number];

export const RIGHTS_SOURCES = [
  ...ALLOWED_RIGHTS_SOURCES,
  ...BLOCKED_RIGHTS_SOURCES,
] as const;
export type RightsSource = (typeof RIGHTS_SOURCES)[number];

const ALLOWED_RIGHTS_SET = new Set<string>(ALLOWED_RIGHTS_SOURCES);

export type EligibilityReasonCode =
  | "rights-blocked"
  | "rights-unverified"
  | "missing-license-ref"
  | "missing-media-url"
  | "missing-caption"
  | "caption-too-long"
  | "prompt-safety-blocked"
  | "ai-disclosure-missing"
  | "spec-invalid";

export interface EligibilityReason {
  code: EligibilityReasonCode;
  message: string;
  blocking: boolean;
}

export interface RightsGateInput {
  source: RightsSource;
  licenseRef?: string;
  requireLicenseRef?: boolean;
}

export interface RightsGateResult {
  allowed: boolean;
  source: RightsSource;
  reasons: EligibilityReason[];
}

export function evaluateRightsGate(input: RightsGateInput): RightsGateResult {
  const reasons: EligibilityReason[] = [];
  const { source, licenseRef, requireLicenseRef = false } = input;

  if (!ALLOWED_RIGHTS_SET.has(source)) {
    const code: EligibilityReasonCode =
      source === "unverified" || source === "unknown"
        ? "rights-unverified"
        : "rights-blocked";
    reasons.push({
      code,
      message: `Source "${source}" is not eligible for Instagram publishing. Allowed sources: ${ALLOWED_RIGHTS_SOURCES.join(", ")}.`,
      blocking: true,
    });
    return { allowed: false, source, reasons };
  }

  if (source === "licensed" && !licenseRef?.trim()) {
    reasons.push({
      code: "missing-license-ref",
      message: requireLicenseRef
        ? "Licensed assets require a non-empty license reference before publishing."
        : "Licensed asset is missing a license reference; recommended to record it for auditability.",
      blocking: requireLicenseRef,
    });
  }

  const allowed = reasons.every((r) => !r.blocking);
  return { allowed, source, reasons };
}

export interface IgPublishEligibilityInput {
  rights: RightsGateInput;
  mediaUrl: string;
  caption: string;
  altText?: string;
  isAiGenerated?: boolean;
  isAiEdited?: boolean;
  aiDisclosed?: boolean;
  promptText?: string;
  spec?: ValidateIgPostSpecInput;
}

export interface IgPublishEligibilityResult {
  eligible: boolean;
  reasons: EligibilityReason[];
  blockingReasons: EligibilityReason[];
  warnings: EligibilityReason[];
}

function isValidMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  );
}

export function evaluateIgPublishEligibility(
  input: IgPublishEligibilityInput
): IgPublishEligibilityResult {
  const reasons: EligibilityReason[] = [];

  const rightsResult = evaluateRightsGate(input.rights);
  reasons.push(...rightsResult.reasons);

  if (!isValidMediaUrl(input.mediaUrl)) {
    reasons.push({
      code: "missing-media-url",
      message: "A valid media URL (http://, https://, or relative /) is required.",
      blocking: true,
    });
  }

  const caption = input.caption.trim();
  if (caption.length === 0) {
    reasons.push({
      code: "missing-caption",
      message: "Caption cannot be empty for Instagram publishing.",
      blocking: true,
    });
  } else if (caption.length > INSTAGRAM_MAX_CAPTION_CHARS) {
    reasons.push({
      code: "caption-too-long",
      message: `Caption exceeds the ${INSTAGRAM_MAX_CAPTION_CHARS}-character Instagram limit (got ${caption.length}).`,
      blocking: true,
    });
  }

  if (input.promptText !== undefined && input.promptText.trim().length > 0) {
    const safety = screenAiPrompt(input.promptText);
    if (!safety.ok) {
      reasons.push({
        code: "prompt-safety-blocked",
        message: safety.reason,
        blocking: true,
      });
    }
  }

  if (
    (input.isAiGenerated || input.isAiEdited) &&
    input.aiDisclosed === false
  ) {
    reasons.push({
      code: "ai-disclosure-missing",
      message:
        "AI-generated or AI-edited assets must include disclosure metadata before publishing.",
      blocking: true,
    });
  }

  if (input.spec) {
    const specResult = validateIgPostSpec(input.spec);
    if (!specResult.ok) {
      for (const issue of specResult.issues) {
        reasons.push({
          code: "spec-invalid",
          message: issue.message,
          blocking: true,
        });
      }
    }
  }

  const blockingReasons = reasons.filter((r) => r.blocking);
  const warnings = reasons.filter((r) => !r.blocking);

  return {
    eligible: blockingReasons.length === 0,
    reasons,
    blockingReasons,
    warnings,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5316: Watermark & Credit Policy Resolver                               */
/* -------------------------------------------------------------------------- */

export type WatermarkMode = "subtle-handle" | "clean";
export type WatermarkPlacement = "bottom-right" | "bottom-left" | "none";

export interface WatermarkPolicyInput {
  source: RightsSource;
  account?: string;
  cleanExportRequested?: boolean;
  isPaidTier?: boolean;
  isRemix?: boolean;
  originalCreator?: string;
  placement?: Exclude<WatermarkPlacement, "none">;
}

export interface WatermarkPolicyResult {
  mode: WatermarkMode;
  applyWatermark: boolean;
  handle: string | null;
  placement: WatermarkPlacement;
  opacity: number;
  creditLine: string | null;
  reason: string;
}

export function resolveWatermarkPolicy(
  input: WatermarkPolicyInput
): WatermarkPolicyResult {
  const handle = input.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const creator = input.originalCreator?.trim();
  const hasNamedCreator =
    Boolean(creator) && creator!.toLowerCase() !== "anonymous";
  const creditLine =
    input.isRemix && hasNamedCreator
      ? `Remixed from ${creator}`
      : hasNamedCreator
        ? `Credit: ${creator}`
        : null;

  const canExportClean =
    Boolean(input.cleanExportRequested) &&
    (Boolean(input.isPaidTier) || input.source === "byo");

  if (canExportClean) {
    return {
      mode: "clean",
      applyWatermark: false,
      handle: null,
      placement: "none",
      opacity: 0,
      creditLine,
      reason:
        input.source === "byo"
          ? "Clean watermark-free export granted for BYO asset."
          : "Clean watermark-free export granted for paid tier.",
    };
  }

  return {
    mode: "subtle-handle",
    applyWatermark: true,
    handle,
    placement: input.placement ?? "bottom-right",
    opacity: 0.35,
    creditLine: creditLine ?? handle,
    reason: input.cleanExportRequested
      ? "Clean export requires a paid tier or BYO source; applying subtle handle watermark."
      : "Default subtle handle watermark applied.",
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5317: Remix Lineage & Source Attribution Metadata Builder              */
/* -------------------------------------------------------------------------- */

export interface BuildRemixAttributionInput {
  source: RightsSource;
  lineage?: RemixLineage;
  sourceUrl?: string;
  sourceLabel?: string;
  licenseRef?: string;
  originalCreator?: string;
  account?: string;
}

export interface RemixAttributionMetadata {
  source: RightsSource;
  isRemix: boolean;
  lineage: RemixLineage | null;
  creditLine: string | null;
  sourceUrl: string | null;
  sourceLabel: string | null;
  licenseRef: string | null;
  captionFooter: string;
  metadata: Record<string, string | number | boolean | null>;
}

export function buildRemixAttribution(
  input: BuildRemixAttributionInput
): RemixAttributionMetadata {
  const sourceUrl = input.sourceUrl?.trim() || null;
  const sourceLabel = input.sourceLabel?.trim() || null;
  const licenseRef = input.licenseRef?.trim() || null;
  const account = input.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const isRemix = Boolean(input.lineage);

  let creditLine: string | null = null;
  if (input.lineage) {
    creditLine = formatRemixCredit(input.lineage);
  } else if (
    input.originalCreator?.trim() &&
    input.originalCreator.trim().toLowerCase() !== "anonymous"
  ) {
    creditLine = `Source: ${input.originalCreator.trim()}`;
  } else if (sourceLabel) {
    creditLine = `Source: ${sourceLabel}`;
  }

  const footerParts: string[] = [];
  if (creditLine) footerParts.push(creditLine);
  if (licenseRef) footerParts.push(`License: ${licenseRef}`);
  if (sourceUrl) footerParts.push(sourceUrl);
  const captionFooter = footerParts.join(" | ");

  const metadata: Record<string, string | number | boolean | null> = {
    source: input.source,
    account,
    is_remix: isRemix,
    parent_slug: input.lineage?.parentSlug ?? null,
    root_slug: input.lineage?.rootSlug ?? null,
    remix_depth: input.lineage?.depth ?? 0,
    original_creator: input.lineage?.originalCreator ?? (input.originalCreator?.trim() || null),
    source_url: sourceUrl,
    source_label: sourceLabel,
    license_ref: licenseRef,
  };

  return {
    source: input.source,
    isRemix,
    lineage: input.lineage ?? null,
    creditLine,
    sourceUrl,
    sourceLabel,
    licenseRef,
    captionFooter,
    metadata,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5314: Queue Asset Package Manifest Builder                             */
/* -------------------------------------------------------------------------- */

export interface QueueAssetManifestInput {
  mediaUrl: string;
  caption: string;
  altText?: string;
  coverUrl?: string | null;
  source: RightsSource;
  contentHash: string;
  perceptualHash: string;
  account?: string;
  createdAt?: string;
  format?: IgFormat;
  pillar?: string;
  series?: string;
  lineage?: RemixLineage;
  attribution?: RemixAttributionMetadata;
  aiDisclosure?: AiDisclosureInput;
  watermark?: WatermarkPolicyResult;
}

export interface QueueAssetManifest {
  mediaUrl: string;
  caption: string;
  altText: string;
  coverUrl: string | null;
  source: RightsSource;
  contentHash: string;
  perceptualHash: string;
  account: string;
  createdAt: string;
  format: IgFormat;
  pillar?: string;
  series?: string;
  lineage?: RemixLineage;
  attribution?: RemixAttributionMetadata;
  aiDisclosure?: AiDisclosureMetadataPayload;
  watermark?: WatermarkPolicyResult;
}

export function buildQueueAssetManifest(
  input: QueueAssetManifestInput
): QueueAssetManifest {
  const mediaUrl = input.mediaUrl.trim();
  const contentHash = input.contentHash.trim().toLowerCase();
  const perceptualHash = input.perceptualHash.trim().toLowerCase();

  if (!mediaUrl) {
    throw new Error("mediaUrl is required to build a queue asset manifest.");
  }
  if (!contentHash) {
    throw new Error("contentHash is required to build a queue asset manifest.");
  }
  if (!perceptualHash) {
    throw new Error("perceptualHash is required to build a queue asset manifest.");
  }

  const manifest: QueueAssetManifest = {
    mediaUrl,
    caption: input.caption.trim(),
    altText: input.altText?.trim() ?? "",
    coverUrl: input.coverUrl?.trim() || null,
    source: input.source,
    contentHash,
    perceptualHash,
    account: input.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT,
    createdAt: input.createdAt?.trim() || new Date().toISOString(),
    format: input.format ?? "feed-post",
  };

  if (input.pillar?.trim()) manifest.pillar = input.pillar.trim();
  if (input.series?.trim()) manifest.series = input.series.trim();
  if (input.lineage) manifest.lineage = input.lineage;
  if (input.attribution) manifest.attribution = input.attribution;
  if (input.aiDisclosure) {
    manifest.aiDisclosure = buildAiDisclosureMetadata(input.aiDisclosure).metadata;
  }
  if (input.watermark) manifest.watermark = input.watermark;

  return manifest;
}

/* -------------------------------------------------------------------------- */
/* PRJ-5315: Dedupe Manifest Helpers                                          */
/* -------------------------------------------------------------------------- */

export const DEFAULT_PHASH_MAX_DISTANCE = 6;
export const DEFAULT_CAPTION_JACCARD_THRESHOLD = 0.8;

const HEX_NIBBLE_BITS: readonly number[] = [
  0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4,
];

export function isExactContentHashDuplicate(
  candidateHash: string,
  existingHashes: readonly string[]
): boolean {
  const target = candidateHash.trim().toLowerCase();
  if (!target) return false;
  return existingHashes.some((h) => h.trim().toLowerCase() === target);
}

/**
 * Computes bitwise Hamming distance between two equal-length hex or binary hashes.
 * Edge-safe and zero-dependency.
 */
export function computeHammingDistance(hashA: string, hashB: string): number {
  const a = hashA.trim().toLowerCase().replace(/^0x/, "");
  const b = hashB.trim().toLowerCase().replace(/^0x/, "");

  if (a.length === 0 || b.length === 0) {
    throw new RangeError("Hashes must be non-empty strings.");
  }
  if (a.length !== b.length) {
    throw new RangeError(
      `Hashes must have equal length (got ${a.length} and ${b.length}).`
    );
  }

  const isBinary = /^[01]+$/.test(a) && /^[01]+$/.test(b);
  if (isBinary) {
    let dist = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) dist += 1;
    }
    return dist;
  }

  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) {
    throw new RangeError("Hashes must be valid hexadecimal or binary strings.");
  }

  let dist = 0;
  for (let i = 0; i < a.length; i += 1) {
    const valA = Number.parseInt(a[i]!, 16);
    const valB = Number.parseInt(b[i]!, 16);
    dist += HEX_NIBBLE_BITS[valA ^ valB]!;
  }
  return dist;
}

export interface PerceptualHashDuplicateResult {
  duplicate: boolean;
  matchedHash: string | null;
  distance: number | null;
}

export function isPerceptualHashDuplicate(
  candidateHash: string,
  existingHashes: readonly string[],
  maxDistance = DEFAULT_PHASH_MAX_DISTANCE
): PerceptualHashDuplicateResult {
  let matchedHash: string | null = null;
  let minDistance: number | null = null;

  for (const existing of existingHashes) {
    const distance = computeHammingDistance(candidateHash, existing);
    if (minDistance === null || distance < minDistance) {
      minDistance = distance;
      matchedHash = existing;
    }
  }

  const duplicate = minDistance !== null && minDistance <= maxDistance;
  return {
    duplicate,
    matchedHash: duplicate ? matchedHash : null,
    distance: minDistance,
  };
}

export function tokenizeCaption(caption: string): Set<string> {
  const normalized = caption
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .trim();
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/).filter(Boolean));
}

export function computeCaptionJaccardSimilarity(
  captionA: string,
  captionB: string
): number {
  const setA = tokenizeCaption(captionA);
  const setB = tokenizeCaption(captionB);
  if (setA.size === 0 && setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface CaptionDuplicateResult {
  duplicate: boolean;
  matchedCaption: string | null;
  similarity: number;
}

export function isCaptionNearDuplicate(
  candidateCaption: string,
  existingCaptions: readonly string[],
  threshold = DEFAULT_CAPTION_JACCARD_THRESHOLD
): CaptionDuplicateResult {
  let matchedCaption: string | null = null;
  let maxSimilarity = 0;

  for (const existing of existingCaptions) {
    const similarity = computeCaptionJaccardSimilarity(candidateCaption, existing);
    if (similarity > maxSimilarity) {
      maxSimilarity = similarity;
      matchedCaption = existing;
    }
  }

  const duplicate = maxSimilarity >= threshold && maxSimilarity > 0;
  return {
    duplicate,
    matchedCaption: duplicate ? matchedCaption : null,
    similarity: maxSimilarity,
  };
}

export interface DedupeCandidate {
  contentHash: string;
  perceptualHash: string;
  caption: string;
}

export interface DedupeCheckOptions {
  maxPhashDistance?: number;
  captionJaccardThreshold?: number;
}

export type DedupeReason =
  | "exact-content-hash"
  | "perceptual-hash"
  | "caption-similarity";

export interface DedupeCheckResult {
  duplicate: boolean;
  reasons: DedupeReason[];
  matchedContentHash: string | null;
  matchedPerceptualHash: string | null;
  minPhashDistance: number | null;
  matchedCaption: string | null;
  maxCaptionSimilarity: number;
}

export function checkQueueDuplicate(
  candidate: DedupeCandidate,
  existing: readonly DedupeCandidate[],
  options: DedupeCheckOptions = {}
): DedupeCheckResult {
  const maxPhashDistance = options.maxPhashDistance ?? DEFAULT_PHASH_MAX_DISTANCE;
  const captionJaccardThreshold =
    options.captionJaccardThreshold ?? DEFAULT_CAPTION_JACCARD_THRESHOLD;

  const reasons: DedupeReason[] = [];

  const contentHit = isExactContentHashDuplicate(
    candidate.contentHash,
    existing.map((e) => e.contentHash)
  );
  if (contentHit) {
    reasons.push("exact-content-hash");
  }

  const phashResult = isPerceptualHashDuplicate(
    candidate.perceptualHash,
    existing.map((e) => e.perceptualHash),
    maxPhashDistance
  );
  if (phashResult.duplicate) {
    reasons.push("perceptual-hash");
  }

  const captionResult = isCaptionNearDuplicate(
    candidate.caption,
    existing.map((e) => e.caption),
    captionJaccardThreshold
  );
  if (captionResult.duplicate) {
    reasons.push("caption-similarity");
  }

  return {
    duplicate: reasons.length > 0,
    reasons,
    matchedContentHash: contentHit ? candidate.contentHash.trim().toLowerCase() : null,
    matchedPerceptualHash: phashResult.matchedHash,
    minPhashDistance: phashResult.distance,
    matchedCaption: captionResult.matchedCaption,
    maxCaptionSimilarity: captionResult.similarity,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5318: Queue State Machine                                              */
/* -------------------------------------------------------------------------- */

export const QUEUE_STATES = [
  "draft",
  "queued",
  "scheduled",
  "posting",
  "posted",
  "failed",
  "paused",
] as const;
export type QueueState = (typeof QUEUE_STATES)[number];

export const ALLOWED_QUEUE_TRANSITIONS: Readonly<
  Record<QueueState, readonly QueueState[]>
> = {
  draft: ["queued", "paused"],
  queued: ["scheduled", "posting", "paused", "draft", "failed"],
  scheduled: ["posting", "queued", "paused", "failed"],
  posting: ["posted", "failed", "paused"],
  posted: [],
  failed: ["queued", "draft", "paused"],
  paused: ["draft", "queued", "scheduled"],
};

export function canTransitionQueueState(
  from: QueueState,
  to: QueueState
): boolean {
  return ALLOWED_QUEUE_TRANSITIONS[from].includes(to);
}

export interface QueueTransitionHistoryEntry {
  from: QueueState;
  to: QueueState;
  at: string;
  reason?: string;
}

export interface QueueItem {
  id: string;
  state: QueueState;
  scheduledFor?: string | null;
  updatedAt: string;
  lastError?: string | null;
  retryCount?: number;
  pillar?: string;
  series?: string;
  account?: string;
  history?: readonly QueueTransitionHistoryEntry[];
}

export interface TransitionQueueItemOptions {
  at?: string;
  reason?: string;
  scheduledFor?: string | null;
  error?: string | null;
}

export type TransitionQueueItemResult<T extends QueueItem = QueueItem> =
  | { ok: true; item: T }
  | { ok: false; error: string; from: QueueState; to: QueueState };

export function transitionQueueItem<T extends QueueItem>(
  item: T,
  to: QueueState,
  options: TransitionQueueItemOptions = {}
): TransitionQueueItemResult<T> {
  if (!canTransitionQueueState(item.state, to)) {
    return {
      ok: false,
      from: item.state,
      to,
      error: `Invalid queue state transition: "${item.state}" -> "${to}".`,
    };
  }

  const at = options.at ?? new Date().toISOString();
  const entry: QueueTransitionHistoryEntry = {
    from: item.state,
    to,
    at,
    ...(options.reason ? { reason: options.reason } : {}),
  };

  const retryCount =
    item.state === "failed" && to === "queued"
      ? (item.retryCount ?? 0) + 1
      : (item.retryCount ?? 0);

  const lastError =
    to === "failed"
      ? (options.error ?? options.reason ?? item.lastError ?? "Unknown error")
      : to === "posted" || to === "queued" || to === "scheduled"
        ? null
        : (item.lastError ?? null);

  const nextItem: T = {
    ...item,
    state: to,
    updatedAt: at,
    retryCount,
    lastError,
    ...(options.scheduledFor !== undefined
      ? { scheduledFor: options.scheduledFor }
      : {}),
    history: [...(item.history ?? []), entry],
  };

  return { ok: true, item: nextItem };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5338: Cadence Rules Validator                                          */
/* -------------------------------------------------------------------------- */

export interface CadenceRulesConfig {
  dailyCap: number;
  minSpacingMinutes: number;
  maxConsecutiveSamePillar: number;
  maxConsecutiveSameSeries: number;
  burstWindowMinutes: number;
  maxPerBurstWindow: number;
}

export const DEFAULT_CADENCE_RULES: CadenceRulesConfig = {
  dailyCap: 4,
  minSpacingMinutes: 90,
  maxConsecutiveSamePillar: 2,
  maxConsecutiveSameSeries: 2,
  burstWindowMinutes: 60,
  maxPerBurstWindow: 1,
};

export interface CadenceItem {
  id: string;
  scheduledFor: string;
  pillar?: string;
  series?: string;
  state?: QueueState;
}

export type CadenceViolationCode =
  | "invalid-timestamp"
  | "daily-cap-exceeded"
  | "min-spacing-violated"
  | "pillar-balance-violated"
  | "series-balance-violated"
  | "burst-limit-exceeded";

export interface CadenceViolation {
  code: CadenceViolationCode;
  itemId: string;
  relatedItemId?: string;
  message: string;
}

export interface CadenceValidationResult {
  ok: boolean;
  violations: CadenceViolation[];
  dailyCounts: Record<string, number>;
}

const INACTIVE_CADENCE_STATES = new Set<QueueState>([
  "draft",
  "paused",
  "failed",
]);

export function validateCadenceRules(
  items: readonly CadenceItem[],
  rules: Partial<CadenceRulesConfig> = {}
): CadenceValidationResult {
  const cfg: CadenceRulesConfig = { ...DEFAULT_CADENCE_RULES, ...rules };
  const violations: CadenceViolation[] = [];
  const dailyCounts: Record<string, number> = {};

  const parsed: Array<{ item: CadenceItem; ms: number; dayKey: string }> = [];

  for (const item of items) {
    if (item.state && INACTIVE_CADENCE_STATES.has(item.state)) {
      continue;
    }
    const ms = Date.parse(item.scheduledFor);
    if (!Number.isFinite(ms)) {
      violations.push({
        code: "invalid-timestamp",
        itemId: item.id,
        message: `Item "${item.id}" has an invalid scheduledFor timestamp: "${item.scheduledFor}".`,
      });
      continue;
    }
    const dayKey = new Date(ms).toISOString().slice(0, 10);
    parsed.push({ item, ms, dayKey });
  }

  parsed.sort((a, b) => a.ms - b.ms);

  // Daily cap check
  for (const entry of parsed) {
    const nextCount = (dailyCounts[entry.dayKey] ?? 0) + 1;
    dailyCounts[entry.dayKey] = nextCount;
    if (nextCount > cfg.dailyCap) {
      violations.push({
        code: "daily-cap-exceeded",
        itemId: entry.item.id,
        message: `Day ${entry.dayKey} exceeds daily cap of ${cfg.dailyCap} posts (item "${entry.item.id}" is #${nextCount}).`,
      });
    }
  }

  // Minimum spacing check
  const minSpacingMs = cfg.minSpacingMinutes * 60_000;
  for (let i = 1; i < parsed.length; i += 1) {
    const prev = parsed[i - 1]!;
    const curr = parsed[i]!;
    const deltaMs = curr.ms - prev.ms;
    if (deltaMs < minSpacingMs) {
      const deltaMinutes = Math.round(deltaMs / 60_000);
      violations.push({
        code: "min-spacing-violated",
        itemId: curr.item.id,
        relatedItemId: prev.item.id,
        message: `Item "${curr.item.id}" is only ${deltaMinutes}m after "${prev.item.id}" (minimum spacing is ${cfg.minSpacingMinutes}m).`,
      });
    }
  }

  // Burst prevention check (sliding window)
  const burstWindowMs = cfg.burstWindowMinutes * 60_000;
  if (cfg.burstWindowMinutes > 0 && cfg.maxPerBurstWindow > 0) {
    let left = 0;
    for (let right = 0; right < parsed.length; right += 1) {
      while (parsed[right]!.ms - parsed[left]!.ms > burstWindowMs) {
        left += 1;
      }
      const windowCount = right - left + 1;
      if (windowCount > cfg.maxPerBurstWindow) {
        violations.push({
          code: "burst-limit-exceeded",
          itemId: parsed[right]!.item.id,
          relatedItemId: parsed[left]!.item.id,
          message: `Burst limit exceeded: ${windowCount} items scheduled within ${cfg.burstWindowMinutes}m (max ${cfg.maxPerBurstWindow}).`,
        });
      }
    }
  }

  // Pillar balance (max consecutive same pillar)
  let pillarRun = 0;
  let lastPillar: string | undefined;
  for (const entry of parsed) {
    const pillar = entry.item.pillar?.trim().toLowerCase();
    if (!pillar) {
      pillarRun = 0;
      lastPillar = undefined;
      continue;
    }
    if (pillar === lastPillar) {
      pillarRun += 1;
    } else {
      pillarRun = 1;
      lastPillar = pillar;
    }
    if (pillarRun > cfg.maxConsecutiveSamePillar) {
      violations.push({
        code: "pillar-balance-violated",
        itemId: entry.item.id,
        message: `Pillar "${entry.item.pillar}" appears ${pillarRun} times consecutively (max ${cfg.maxConsecutiveSamePillar}).`,
      });
    }
  }

  // Series balance (max consecutive same series)
  let seriesRun = 0;
  let lastSeries: string | undefined;
  for (const entry of parsed) {
    const series = entry.item.series?.trim().toLowerCase();
    if (!series) {
      seriesRun = 0;
      lastSeries = undefined;
      continue;
    }
    if (series === lastSeries) {
      seriesRun += 1;
    } else {
      seriesRun = 1;
      lastSeries = series;
    }
    if (seriesRun > cfg.maxConsecutiveSameSeries) {
      violations.push({
        code: "series-balance-violated",
        itemId: entry.item.id,
        message: `Series "${entry.item.series}" appears ${seriesRun} times consecutively (max ${cfg.maxConsecutiveSameSeries}).`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    dailyCounts,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5340 / PRJ-5341: Best-Times Slot Engine & Weighted Learning            */
/* -------------------------------------------------------------------------- */

export interface PostingTimeSlot {
  id: string;
  /** 0 = Sunday .. 6 = Saturday (UTC). */
  dayOfWeek: number;
  hourUtc: number;
  minuteUtc: number;
  weight: number;
  samples: number;
  label: string;
}

export const DEFAULT_BEST_TIME_SLOTS: readonly PostingTimeSlot[] = [
  { id: "mon-1400", dayOfWeek: 1, hourUtc: 14, minuteUtc: 0, weight: 0.72, samples: 0, label: "Mon 14:00 UTC" },
  { id: "mon-2200", dayOfWeek: 1, hourUtc: 22, minuteUtc: 0, weight: 0.68, samples: 0, label: "Mon 22:00 UTC" },
  { id: "tue-1500", dayOfWeek: 2, hourUtc: 15, minuteUtc: 0, weight: 0.78, samples: 0, label: "Tue 15:00 UTC" },
  { id: "tue-2300", dayOfWeek: 2, hourUtc: 23, minuteUtc: 0, weight: 0.71, samples: 0, label: "Tue 23:00 UTC" },
  { id: "wed-1500", dayOfWeek: 3, hourUtc: 15, minuteUtc: 0, weight: 0.84, samples: 0, label: "Wed 15:00 UTC" },
  { id: "wed-2230", dayOfWeek: 3, hourUtc: 22, minuteUtc: 30, weight: 0.76, samples: 0, label: "Wed 22:30 UTC" },
  { id: "thu-1430", dayOfWeek: 4, hourUtc: 14, minuteUtc: 30, weight: 0.81, samples: 0, label: "Thu 14:30 UTC" },
  { id: "thu-2300", dayOfWeek: 4, hourUtc: 23, minuteUtc: 0, weight: 0.74, samples: 0, label: "Thu 23:00 UTC" },
  { id: "fri-1600", dayOfWeek: 5, hourUtc: 16, minuteUtc: 0, weight: 0.79, samples: 0, label: "Fri 16:00 UTC" },
  { id: "sat-1700", dayOfWeek: 6, hourUtc: 17, minuteUtc: 0, weight: 0.75, samples: 0, label: "Sat 17:00 UTC" },
  { id: "sun-1800", dayOfWeek: 0, hourUtc: 18, minuteUtc: 0, weight: 0.73, samples: 0, label: "Sun 18:00 UTC" },
];

export interface ObservedEngagement {
  dayOfWeek: number;
  hourUtc: number;
  minuteUtc?: number;
  /** Normalized engagement score in [0, 1]. */
  score: number;
}

export interface UpdateSlotWeightsOptions {
  learningRate?: number;
  minWeight?: number;
  maxWeight?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function updateBestTimeSlotWeights(
  slots: readonly PostingTimeSlot[],
  observations: readonly ObservedEngagement[],
  options: UpdateSlotWeightsOptions = {}
): PostingTimeSlot[] {
  const learningRate = clamp(options.learningRate ?? 0.25, 0.01, 1);
  const minWeight = options.minWeight ?? 0.05;
  const maxWeight = options.maxWeight ?? 1;

  const updated = slots.map((slot) => ({ ...slot }));

  for (const obs of observations) {
    const score = clamp(obs.score, 0, 1);
    const obsMinutes = obs.hourUtc * 60 + (obs.minuteUtc ?? 0);

    let bestIndex = -1;
    let bestDiff = Number.POSITIVE_INFINITY;

    for (let i = 0; i < updated.length; i += 1) {
      const slot = updated[i]!;
      if (slot.dayOfWeek !== obs.dayOfWeek) continue;
      const slotMinutes = slot.hourUtc * 60 + slot.minuteUtc;
      const diff = Math.abs(slotMinutes - obsMinutes);
      if (diff <= 60 && diff < bestDiff) {
        bestDiff = diff;
        bestIndex = i;
      }
    }

    if (bestIndex >= 0) {
      const slot = updated[bestIndex]!;
      const nextWeight =
        slot.weight * (1 - learningRate) + score * learningRate;
      slot.weight = Number(clamp(nextWeight, minWeight, maxWeight).toFixed(4));
      slot.samples += 1;
    }
  }

  return updated;
}

export interface RankBestTimeSlotsOptions {
  dayOfWeek?: number;
  limit?: number;
}

export function rankBestTimeSlots(
  slots: readonly PostingTimeSlot[] = DEFAULT_BEST_TIME_SLOTS,
  options: RankBestTimeSlotsOptions = {}
): PostingTimeSlot[] {
  const filtered =
    options.dayOfWeek === undefined
      ? slots
      : slots.filter((s) => s.dayOfWeek === options.dayOfWeek);
  const sorted = [...filtered].sort((a, b) => b.weight - a.weight);
  if (options.limit !== undefined && options.limit >= 0) {
    return sorted.slice(0, options.limit);
  }
  return sorted;
}

function formatOffsetLabel(dateMs: number, offsetMinutes: number): string {
  const shifted = new Date(dateMs + offsetMinutes * 60_000);
  const iso = shifted.toISOString();
  const hhmm = iso.slice(11, 16);
  const day = iso.slice(0, 10);
  if (offsetMinutes === 0) return `${day} ${hhmm} UTC`;
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const oh = String(Math.floor(abs / 60)).padStart(2, "0");
  const om = String(abs % 60).padStart(2, "0");
  return `${day} ${hhmm} UTC${sign}${oh}:${om}`;
}

export function nextBestSlotAfter(
  afterIso: string,
  slots: readonly PostingTimeSlot[] = DEFAULT_BEST_TIME_SLOTS,
  options: { localOffsetMinutes?: number } = {}
): { slot: PostingTimeSlot; scheduledFor: string; localLabel: string } {
  if (slots.length === 0) {
    throw new Error("At least one posting time slot is required.");
  }

  const afterMs = Date.parse(afterIso);
  if (!Number.isFinite(afterMs)) {
    throw new RangeError(`Invalid afterIso timestamp: "${afterIso}".`);
  }

  const base = new Date(afterMs);
  let bestCandidate: { slot: PostingTimeSlot; ms: number } | null = null;

  for (const slot of slots) {
    const candidate = new Date(
      Date.UTC(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        slot.hourUtc,
        slot.minuteUtc,
        0,
        0
      )
    );
    const dayDelta = (slot.dayOfWeek - candidate.getUTCDay() + 7) % 7;
    candidate.setUTCDate(candidate.getUTCDate() + dayDelta);

    if (candidate.getTime() <= afterMs) {
      candidate.setUTCDate(candidate.getUTCDate() + 7);
    }

    const ms = candidate.getTime();
    if (
      bestCandidate === null ||
      ms < bestCandidate.ms ||
      (ms === bestCandidate.ms && slot.weight > bestCandidate.slot.weight)
    ) {
      bestCandidate = { slot, ms };
    }
  }

  const chosen = bestCandidate!;
  const offset = options.localOffsetMinutes ?? 0;

  return {
    slot: chosen.slot,
    scheduledFor: new Date(chosen.ms).toISOString(),
    localLabel: formatOffsetLabel(chosen.ms, offset),
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5344: 429 / Rate-Limit Stop-and-Shift Rule                             */
/* -------------------------------------------------------------------------- */

export const DEFAULT_RATE_LIMIT_COOLDOWN_MINUTES = 60;
export const DEFAULT_RATE_LIMIT_SHIFT_SPACING_MINUTES = 30;

export interface RateLimitShiftOptions {
  triggeredAtIso: string;
  cooldownMinutes?: number;
  spacingMinutes?: number;
  statusCode?: number;
  retryAfterSeconds?: number;
  reason?: string;
}

export interface RateLimitShiftResult<T extends QueueItem = QueueItem> {
  stopped: true;
  statusCode: number;
  cooldownUntil: string;
  pausedCount: number;
  shiftedCount: number;
  items: T[];
  reason: string;
}

/**
 * Hard-stops any active `posting` items on rate-limit (e.g. HTTP 429) and
 * shifts queued/scheduled items forward past the cooldown window.
 */
export function applyRateLimitShift<T extends QueueItem>(
  items: readonly T[],
  options: RateLimitShiftOptions
): RateLimitShiftResult<T> {
  const triggeredMs = Date.parse(options.triggeredAtIso);
  if (!Number.isFinite(triggeredMs)) {
    throw new RangeError(
      `Invalid triggeredAtIso timestamp: "${options.triggeredAtIso}".`
    );
  }

  const statusCode = options.statusCode ?? 429;
  const cooldownMinutes =
    options.cooldownMinutes ?? DEFAULT_RATE_LIMIT_COOLDOWN_MINUTES;
  const spacingMinutes =
    options.spacingMinutes ?? DEFAULT_RATE_LIMIT_SHIFT_SPACING_MINUTES;
  const retryAfterMs =
    options.retryAfterSeconds !== undefined && options.retryAfterSeconds > 0
      ? options.retryAfterSeconds * 1000
      : 0;
  const cooldownMs = Math.max(cooldownMinutes * 60_000, retryAfterMs);
  const cooldownUntilMs = triggeredMs + cooldownMs;
  const cooldownUntil = new Date(cooldownUntilMs).toISOString();
  const reason =
    options.reason?.trim() ||
    `Rate limit (${statusCode}) encountered; paused active dispatch and shifted queue past ${cooldownUntil}.`;

  let pausedCount = 0;
  let shiftedCount = 0;

  // Clone array preserving order, while tracking items that need shifting.
  const nextItems = items.map((item) => ({ ...item }));
  const shiftCandidates: Array<{ index: number; sortMs: number }> = [];

  for (let i = 0; i < nextItems.length; i += 1) {
    const item = nextItems[i]!;

    if (item.state === "posting") {
      const result = transitionQueueItem(item, "paused", {
        at: options.triggeredAtIso,
        reason,
      });
      if (result.ok) {
        nextItems[i] = result.item;
        pausedCount += 1;
      }
      continue;
    }

    if (item.state === "queued" || item.state === "scheduled") {
      const scheduledMs = item.scheduledFor ? Date.parse(item.scheduledFor) : Number.NaN;
      if (!Number.isFinite(scheduledMs) || scheduledMs <= cooldownUntilMs) {
        shiftCandidates.push({
          index: i,
          sortMs: Number.isFinite(scheduledMs) ? scheduledMs : Number.MAX_SAFE_INTEGER,
        });
      }
    }
  }

  shiftCandidates.sort((a, b) => a.sortMs - b.sortMs);

  let nextSlotMs = cooldownUntilMs;
  const spacingMs = spacingMinutes * 60_000;

  for (const candidate of shiftCandidates) {
    const item = nextItems[candidate.index]!;
    const shiftedIso = new Date(nextSlotMs).toISOString();
    const entry: QueueTransitionHistoryEntry = {
      from: item.state,
      to: item.state,
      at: options.triggeredAtIso,
      reason: `Shifted due to ${statusCode} cooldown`,
    };
    nextItems[candidate.index] = {
      ...item,
      scheduledFor: shiftedIso,
      updatedAt: options.triggeredAtIso,
      history: [...(item.history ?? []), entry],
    };
    shiftedCount += 1;
    nextSlotMs += spacingMs;
  }

  return {
    stopped: true,
    statusCode,
    cooldownUntil,
    pausedCount,
    shiftedCount,
    items: nextItems,
    reason,
  };
}
