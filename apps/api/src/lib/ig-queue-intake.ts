/**
 * Slice-k Instagram backend, format conversion specs, retry/DLQ ladder, and
 * posting route adapters for @meme/api.
 *
 * Covers:
 * - PRJ-5320: Internal queue intake validation & idempotent enqueue store
 * - PRJ-5319: Export/render failure retry ladder, dead-letter queue, and operator alerts
 * - PRJ-5343: Posting route adapter interface (BufferAgentMcpDriver, env-gated MetaGraphContainerDriver)
 * - PRJ-5352: Static -> Reels 9:16 video spec builder & validator (motion preset + original-audio-only)
 * - PRJ-5353: Reel cover selection & profile grid-crop coordinates
 * - PRJ-5354: Stories pipeline (poll/question/link stickers + highlight routing)
 * - PRJ-5356: GIF/animated -> MP4 loop spec builder & validator (H.264/yuv420p/fps/duration)
 */

import {
  DEFAULT_LORE_DROPS_ACCOUNT,
  IG_FORMATS,
  IG_POST_SPECS,
  INSTAGRAM_MAX_CAPTION_CHARS,
  checkCaptionSafety,
  computeFeedGridCrop,
  evaluateRightsGate,
  validateIgPostSpec,
  type IgFormat,
  type RightsSource,
} from "@meme/shared";

const MB = 1024 * 1024;
const ISO_TIMESTAMP_WITH_TZ_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function isValidMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  );
}

function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function parseIsoWithTz(value: string): string | null {
  const trimmed = value.trim();
  if (!ISO_TIMESTAMP_WITH_TZ_REGEX.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function isAuthorizedLoreAccount(account: string): boolean {
  return account.trim().toLowerCase() === DEFAULT_LORE_DROPS_ACCOUNT;
}

/**
 * Redacts common secret/token shapes from operator-facing error messages so
 * credentials never leak into alerts or DLQ entries.
 */
export function redactSecretsFromMessage(message: string): string {
  return message
    .replace(/\bmeme_[A-Za-z0-9_-]{6,}\b/g, "meme_[REDACTED]")
    .replace(/\bEAAG[A-Za-z0-9_-]{8,}\b/g, "EAAG[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/((?:access_token|api_key|token|secret)=)[^&\s]+/gi, "$1[REDACTED]");
}

/* -------------------------------------------------------------------------- */
/* PRJ-5319: Retry Ladder, Dead-Letter Queue & Operator Alert Formatter       */
/* -------------------------------------------------------------------------- */

export const IG_FAILURE_STAGES = [
  "render",
  "export",
  "transcode",
  "upload",
  "publish",
] as const;

export type IgFailureStage = (typeof IG_FAILURE_STAGES)[number];

export interface RetryLadderConfig {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffFactor: number;
}

export const DEFAULT_IG_RETRY_LADDER: Readonly<RetryLadderConfig> = Object.freeze({
  maxAttempts: 4,
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
  backoffFactor: 2,
});

function resolveRetryConfig(
  overrides: Partial<RetryLadderConfig> = {}
): RetryLadderConfig {
  const cfg: RetryLadderConfig = {
    maxAttempts: overrides.maxAttempts ?? DEFAULT_IG_RETRY_LADDER.maxAttempts,
    baseDelayMs: overrides.baseDelayMs ?? DEFAULT_IG_RETRY_LADDER.baseDelayMs,
    maxDelayMs: overrides.maxDelayMs ?? DEFAULT_IG_RETRY_LADDER.maxDelayMs,
    backoffFactor: overrides.backoffFactor ?? DEFAULT_IG_RETRY_LADDER.backoffFactor,
  };

  if (!Number.isInteger(cfg.maxAttempts) || cfg.maxAttempts < 1) {
    throw new RangeError("maxAttempts must be an integer >= 1.");
  }
  if (!Number.isFinite(cfg.baseDelayMs) || cfg.baseDelayMs <= 0) {
    throw new RangeError("baseDelayMs must be a positive finite number.");
  }
  if (!Number.isFinite(cfg.maxDelayMs) || cfg.maxDelayMs < cfg.baseDelayMs) {
    throw new RangeError("maxDelayMs must be a finite number >= baseDelayMs.");
  }
  if (!Number.isFinite(cfg.backoffFactor) || cfg.backoffFactor < 1) {
    throw new RangeError("backoffFactor must be a finite number >= 1.");
  }

  return cfg;
}

/**
 * Computes capped exponential backoff delay in milliseconds for a 1-indexed
 * failed attempt number.
 */
export function computeRetryDelayMs(
  attempt: number,
  config: Partial<RetryLadderConfig> = {}
): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError("attempt must be an integer >= 1.");
  }
  const cfg = resolveRetryConfig(config);
  const rawDelay = cfg.baseDelayMs * cfg.backoffFactor ** (attempt - 1);
  return Math.min(cfg.maxDelayMs, Math.round(rawDelay));
}

/**
 * Returns the full delay ladder for retryable failures before dead-lettering.
 * Example for `maxAttempts: 4, baseDelayMs: 1000, backoffFactor: 2`: `[1000, 2000, 4000]`.
 */
export function buildRetryLadderSchedule(
  config: Partial<RetryLadderConfig> = {}
): number[] {
  const cfg = resolveRetryConfig(config);
  const delays: number[] = [];
  for (let attempt = 1; attempt < cfg.maxAttempts; attempt += 1) {
    delays.push(computeRetryDelayMs(attempt, cfg));
  }
  return delays;
}

export type IgRetryDecision =
  | {
      action: "retry";
      attempt: number;
      delayMs: number;
    }
  | {
      action: "dead_letter";
      attempt: number;
      reason: "max_attempts_exhausted" | "non_retryable";
    };

export function evaluateRetryDecision(
  attempts: number,
  options: { retryable?: boolean; config?: Partial<RetryLadderConfig> } = {}
): IgRetryDecision {
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new RangeError("attempts must be an integer >= 1.");
  }
  const cfg = resolveRetryConfig(options.config);
  const retryable = options.retryable ?? true;

  if (!retryable) {
    return {
      action: "dead_letter",
      attempt: attempts,
      reason: "non_retryable",
    };
  }

  if (attempts >= cfg.maxAttempts) {
    return {
      action: "dead_letter",
      attempt: attempts,
      reason: "max_attempts_exhausted",
    };
  }

  return {
    action: "retry",
    attempt: attempts,
    delayMs: computeRetryDelayMs(attempts, cfg),
  };
}

export interface OperatorAlertPayload {
  severity: "warning" | "critical";
  event:
    | "ig.export_render_dead_letter"
    | "ig.export_render_failure";
  summary: string;
  itemId: string;
  slug: string;
  account: string;
  format: IgFormat;
  source: IgIntakeSource;
  stage: IgFailureStage;
  attempts: number;
  maxAttempts: number;
  error: string;
  occurredAt: string;
  suggestedAction: string;
  context: Record<string, string | number | boolean | null>;
}

export function formatOperatorAlert(
  item: IgQueueIntakeItem,
  stage: IgFailureStage,
  errorMessage: string,
  options: { occurredAtMs?: number; severity?: "warning" | "critical" } = {}
): OperatorAlertPayload {
  const safeError = redactSecretsFromMessage(errorMessage.trim() || "Unknown failure");
  const isDeadLetter =
    item.status === "dead_letter" || item.attempts >= item.maxAttempts;
  const severity = options.severity ?? (isDeadLetter ? "critical" : "warning");
  const occurredAtMs = options.occurredAtMs ?? Date.now();
  const event = isDeadLetter
    ? "ig.export_render_dead_letter"
    : "ig.export_render_failure";

  const summary = isDeadLetter
    ? `[IG DLQ] ${stage} failed permanently for "${item.slug}" (${item.attempts}/${item.maxAttempts} attempts)`
    : `[IG Retry] ${stage} failed for "${item.slug}" (attempt ${item.attempts}/${item.maxAttempts})`;

  const suggestedAction = isDeadLetter
    ? `Inspect ${stage} logs for "${item.id}", fix the root cause, then call retryDeadLetter("${item.id}").`
    : `Wait for automatic exponential backoff retry; escalate if attempts reach ${item.maxAttempts}.`;

  return {
    severity,
    event,
    summary,
    itemId: item.id,
    slug: item.slug,
    account: item.account,
    format: item.format,
    source: item.source,
    stage,
    attempts: item.attempts,
    maxAttempts: item.maxAttempts,
    error: safeError,
    occurredAt: new Date(occurredAtMs).toISOString(),
    suggestedAction,
    context: {
      idempotencyKey: item.idempotencyKey,
      status: item.status,
      nextRetryAtMs: item.nextRetryAtMs,
      deadLetteredAtMs: item.deadLetteredAtMs,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5320: Internal Queue Intake Validation & Idempotent Enqueue Store      */
/* -------------------------------------------------------------------------- */

export const IG_INTAKE_SOURCES = ["site", "agent", "automation"] as const;
export type IgIntakeSource = (typeof IG_INTAKE_SOURCES)[number];

export type IgIntakeStatus =
  | "queued"
  | "retrying"
  | "dead_letter"
  | "handed_off"
  | "published";

export interface IgQueueIntakeInput {
  idempotencyKey: string;
  source: IgIntakeSource;
  account?: string;
  slug: string;
  format: IgFormat;
  mediaUrl: string;
  caption: string;
  altText?: string;
  rightsSource?: RightsSource;
  licenseRef?: string;
  scheduledFor?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  durationSec?: number;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface IgQueueIntakeItem {
  id: string;
  idempotencyKey: string;
  source: IgIntakeSource;
  account: string;
  slug: string;
  format: IgFormat;
  mediaUrl: string;
  caption: string;
  altText: string;
  rightsSource: RightsSource;
  licenseRef: string | null;
  scheduledFor: string | null;
  status: IgIntakeStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAtMs: number | null;
  lastError: string | null;
  lastStage: IgFailureStage | null;
  deadLetteredAtMs: number | null;
  createdAtMs: number;
  updatedAtMs: number;
  metadata: Record<string, string | number | boolean | null>;
}

export interface NormalizedIgQueueIntake {
  idempotencyKey: string;
  source: IgIntakeSource;
  account: string;
  slug: string;
  format: IgFormat;
  mediaUrl: string;
  caption: string;
  altText: string;
  rightsSource: RightsSource;
  licenseRef: string | null;
  scheduledFor: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export type IgQueueIntakeValidationError =
  | "validation_failed"
  | "account_not_authorized"
  | "caption_safety_failed"
  | "rights_blocked";

export type IgQueueIntakeValidationResult =
  | { ok: true; value: NormalizedIgQueueIntake }
  | {
      ok: false;
      error: IgQueueIntakeValidationError;
      issues: string[];
      flaggedTerms?: string[];
    };

export type IgQueueEnqueueResult =
  | { ok: true; deduplicated: boolean; item: IgQueueIntakeItem }
  | {
      ok: false;
      error: IgQueueIntakeValidationError;
      issues: string[];
      flaggedTerms?: string[];
    };

export interface IgFailureInput {
  stage: IgFailureStage;
  error: string;
  retryable?: boolean;
}

export type IgFailureResult =
  | {
      ok: true;
      status: "retrying";
      retryAfterMs: number;
      item: IgQueueIntakeItem;
      alert: OperatorAlertPayload;
    }
  | {
      ok: true;
      status: "dead_letter";
      item: IgQueueIntakeItem;
      alert: OperatorAlertPayload;
    }
  | {
      ok: false;
      error: "not_found" | "invalid_state";
      message: string;
    };

export type IgRetryDeadLetterResult =
  | { ok: true; item: IgQueueIntakeItem }
  | {
      ok: false;
      error: "not_found" | "not_dead_letter";
      message: string;
    };

export type IgStatusUpdateResult =
  | { ok: true; item: IgQueueIntakeItem }
  | {
      ok: false;
      error: "not_found" | "invalid_state";
      message: string;
    };

export interface IgQueueIntakeFilter {
  status?: IgIntakeStatus;
  source?: IgIntakeSource;
  slug?: string;
}

export interface IgQueueIntakeServiceOptions extends Partial<RetryLadderConfig> {
  now?: () => number;
}

const VALID_SOURCES_SET = new Set<string>(IG_INTAKE_SOURCES);
const VALID_FORMATS_SET = new Set<string>(IG_FORMATS);

function cloneIntakeItem(item: IgQueueIntakeItem): IgQueueIntakeItem {
  return {
    ...item,
    metadata: { ...item.metadata },
  };
}

/**
 * Validates internal queue intake payloads shared by the site, agents, and
 * automations (PRJ-5320).
 */
export function validateIgQueueIntakeInput(
  input: IgQueueIntakeInput
): IgQueueIntakeValidationResult {
  const issues: string[] = [];

  const idempotencyKey =
    typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (!idempotencyKey) {
    issues.push("idempotencyKey must be a non-empty string.");
  } else if (idempotencyKey.length > 128) {
    issues.push("idempotencyKey must be at most 128 characters.");
  }

  if (!VALID_SOURCES_SET.has(input.source)) {
    issues.push(
      `source must be one of: ${IG_INTAKE_SOURCES.join(", ")} (got "${String(input.source)}").`
    );
  }

  const slug = typeof input.slug === "string" ? input.slug.trim() : "";
  if (!slug) {
    issues.push("slug must be a non-empty string.");
  }

  if (!VALID_FORMATS_SET.has(input.format)) {
    issues.push(
      `format must be one of: ${IG_FORMATS.join(", ")} (got "${String(input.format)}").`
    );
  }

  const mediaUrl =
    typeof input.mediaUrl === "string" ? input.mediaUrl.trim() : "";
  if (!isValidMediaUrl(mediaUrl)) {
    issues.push(
      "mediaUrl must start with https://, http://, or a relative / path."
    );
  }

  const caption =
    typeof input.caption === "string" ? input.caption.trim() : "";
  if (!caption) {
    issues.push("caption must be a non-empty string.");
  }

  let normalizedScheduledFor: string | null = null;
  if (input.scheduledFor !== undefined && input.scheduledFor !== null) {
    const parsed = parseIsoWithTz(input.scheduledFor);
    if (!parsed) {
      issues.push("scheduledFor must be a valid ISO-8601 timestamp with timezone.");
    } else {
      normalizedScheduledFor = parsed;
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      error: "validation_failed",
      issues,
    };
  }

  const account = input.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  if (!isAuthorizedLoreAccount(account)) {
    return {
      ok: false,
      error: "account_not_authorized",
      issues: [
        `Account "${account}" is not authorised. Only ${DEFAULT_LORE_DROPS_ACCOUNT} is allowed.`,
      ],
    };
  }

  const safety = checkCaptionSafety(caption, account, "long-lore-drop");
  if (!safety.ok) {
    return {
      ok: false,
      error: "caption_safety_failed",
      issues:
        safety.warnings.length > 0
          ? [...safety.warnings]
          : [`Caption failed safety checks for ${account}.`],
      flaggedTerms: [...safety.flaggedTerms],
    };
  }

  const rightsSource: RightsSource = input.rightsSource ?? "original";
  const rightsResult = evaluateRightsGate({
    source: rightsSource,
    licenseRef: input.licenseRef,
    requireLicenseRef: rightsSource === "licensed",
  });
  if (!rightsResult.allowed) {
    return {
      ok: false,
      error: "rights_blocked",
      issues: rightsResult.reasons
        .filter((r) => r.blocking)
        .map((r) => r.message),
    };
  }

  if (
    input.width !== undefined ||
    input.height !== undefined ||
    input.sizeBytes !== undefined
  ) {
    if (
      input.width === undefined ||
      input.height === undefined ||
      input.sizeBytes === undefined
    ) {
      return {
        ok: false,
        error: "validation_failed",
        issues: [
          "Provide width, height, and sizeBytes together when supplying media spec validation.",
        ],
      };
    }
    const specResult = validateIgPostSpec({
      format: input.format,
      width: input.width,
      height: input.height,
      sizeBytes: input.sizeBytes,
      durationSec: input.durationSec,
      caption,
    });
    if (!specResult.ok) {
      return {
        ok: false,
        error: "validation_failed",
        issues: specResult.issues.map((i) => i.message),
      };
    }
  }

  return {
    ok: true,
    value: {
      idempotencyKey,
      source: input.source,
      account: DEFAULT_LORE_DROPS_ACCOUNT,
      slug,
      format: input.format,
      mediaUrl,
      caption,
      altText: input.altText?.trim() ?? "",
      rightsSource,
      licenseRef: input.licenseRef?.trim() || null,
      scheduledFor: normalizedScheduledFor,
      metadata: input.metadata ? { ...input.metadata } : {},
    },
  };
}

/**
 * In-memory idempotent IG queue intake store with integrated exponential
 * backoff retry ladder, dead-letter queue (DLQ), and operator alert formatting.
 */
export class IgQueueIntakeService {
  private readonly items = new Map<string, IgQueueIntakeItem>();
  private readonly idByKey = new Map<string, string>();
  private readonly retryConfig: RetryLadderConfig;
  private readonly now: () => number;
  private seq = 0;

  constructor(options: IgQueueIntakeServiceOptions = {}) {
    this.retryConfig = resolveRetryConfig(options);
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.items.size;
  }

  enqueue(
    input: IgQueueIntakeInput,
    nowMs: number = this.now()
  ): IgQueueEnqueueResult {
    const validated = validateIgQueueIntakeInput(input);
    if (!validated.ok) {
      return validated;
    }

    const existingId = this.idByKey.get(validated.value.idempotencyKey);
    if (existingId) {
      const existing = this.items.get(existingId);
      if (existing) {
        return {
          ok: true,
          deduplicated: true,
          item: cloneIntakeItem(existing),
        };
      }
    }

    this.seq += 1;
    const id = `igq_${this.seq}`;
    const item: IgQueueIntakeItem = {
      id,
      idempotencyKey: validated.value.idempotencyKey,
      source: validated.value.source,
      account: validated.value.account,
      slug: validated.value.slug,
      format: validated.value.format,
      mediaUrl: validated.value.mediaUrl,
      caption: validated.value.caption,
      altText: validated.value.altText,
      rightsSource: validated.value.rightsSource,
      licenseRef: validated.value.licenseRef,
      scheduledFor: validated.value.scheduledFor,
      status: "queued",
      attempts: 0,
      maxAttempts: this.retryConfig.maxAttempts,
      nextRetryAtMs: null,
      lastError: null,
      lastStage: null,
      deadLetteredAtMs: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      metadata: validated.value.metadata,
    };

    this.items.set(id, item);
    this.idByKey.set(item.idempotencyKey, id);

    return {
      ok: true,
      deduplicated: false,
      item: cloneIntakeItem(item),
    };
  }

  get(id: string): IgQueueIntakeItem | undefined {
    const item = this.items.get(id);
    return item ? cloneIntakeItem(item) : undefined;
  }

  getByIdempotencyKey(idempotencyKey: string): IgQueueIntakeItem | undefined {
    const id = this.idByKey.get(idempotencyKey.trim());
    if (!id) return undefined;
    return this.get(id);
  }

  list(filter: IgQueueIntakeFilter = {}): IgQueueIntakeItem[] {
    const slugFilter = filter.slug?.trim().toLowerCase();
    return Array.from(this.items.values())
      .filter((item) => {
        if (filter.status && item.status !== filter.status) return false;
        if (filter.source && item.source !== filter.source) return false;
        if (slugFilter && item.slug.toLowerCase() !== slugFilter) return false;
        return true;
      })
      .sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id))
      .map(cloneIntakeItem);
  }

  recordFailure(
    id: string,
    failure: IgFailureInput,
    nowMs: number = this.now()
  ): IgFailureResult {
    const item = this.items.get(id);
    if (!item) {
      return {
        ok: false,
        error: "not_found",
        message: `Queue intake item "${id}" was not found.`,
      };
    }

    if (item.status === "published" || item.status === "dead_letter") {
      return {
        ok: false,
        error: "invalid_state",
        message: `Cannot record failure for item "${id}" in status "${item.status}".`,
      };
    }

    const safeError = redactSecretsFromMessage(
      failure.error.trim() || "Unknown failure"
    );
    item.attempts += 1;
    item.lastError = safeError;
    item.lastStage = failure.stage;
    item.updatedAtMs = nowMs;

    const decision = evaluateRetryDecision(item.attempts, {
      retryable: failure.retryable,
      config: this.retryConfig,
    });

    if (decision.action === "dead_letter") {
      item.status = "dead_letter";
      item.nextRetryAtMs = null;
      item.deadLetteredAtMs = nowMs;
      const snapshot = cloneIntakeItem(item);
      const alert = formatOperatorAlert(snapshot, failure.stage, safeError, {
        occurredAtMs: nowMs,
      });
      return {
        ok: true,
        status: "dead_letter",
        item: snapshot,
        alert,
      };
    }

    item.status = "retrying";
    item.nextRetryAtMs = nowMs + decision.delayMs;
    const snapshot = cloneIntakeItem(item);
    const alert = formatOperatorAlert(snapshot, failure.stage, safeError, {
      occurredAtMs: nowMs,
    });
    return {
      ok: true,
      status: "retrying",
      retryAfterMs: decision.delayMs,
      item: snapshot,
      alert,
    };
  }

  listDeadLetters(): IgQueueIntakeItem[] {
    return Array.from(this.items.values())
      .filter((item) => item.status === "dead_letter")
      .sort(
        (a, b) =>
          (a.deadLetteredAtMs ?? 0) - (b.deadLetteredAtMs ?? 0) ||
          a.id.localeCompare(b.id)
      )
      .map(cloneIntakeItem);
  }

  retryDeadLetter(
    id: string,
    options: { nowMs?: number; resetAttempts?: boolean } = {}
  ): IgRetryDeadLetterResult {
    const item = this.items.get(id);
    if (!item) {
      return {
        ok: false,
        error: "not_found",
        message: `Queue intake item "${id}" was not found.`,
      };
    }

    if (item.status !== "dead_letter") {
      return {
        ok: false,
        error: "not_dead_letter",
        message: `Queue intake item "${id}" is in status "${item.status}", expected "dead_letter".`,
      };
    }

    const nowMs = options.nowMs ?? this.now();
    const resetAttempts = options.resetAttempts ?? true;

    item.status = "queued";
    item.attempts = resetAttempts ? 0 : item.attempts;
    item.nextRetryAtMs = nowMs;
    item.deadLetteredAtMs = null;
    item.lastError = null;
    item.lastStage = null;
    item.updatedAtMs = nowMs;

    return {
      ok: true,
      item: cloneIntakeItem(item),
    };
  }

  markHandedOff(
    id: string,
    nowMs: number = this.now()
  ): IgStatusUpdateResult {
    const item = this.items.get(id);
    if (!item) {
      return {
        ok: false,
        error: "not_found",
        message: `Queue intake item "${id}" was not found.`,
      };
    }
    if (item.status !== "queued" && item.status !== "retrying") {
      return {
        ok: false,
        error: "invalid_state",
        message: `Cannot mark item "${id}" as handed_off from status "${item.status}".`,
      };
    }
    item.status = "handed_off";
    item.nextRetryAtMs = null;
    item.updatedAtMs = nowMs;
    return { ok: true, item: cloneIntakeItem(item) };
  }

  markPublished(
    id: string,
    nowMs: number = this.now()
  ): IgStatusUpdateResult {
    const item = this.items.get(id);
    if (!item) {
      return {
        ok: false,
        error: "not_found",
        message: `Queue intake item "${id}" was not found.`,
      };
    }
    if (
      item.status !== "queued" &&
      item.status !== "retrying" &&
      item.status !== "handed_off"
    ) {
      return {
        ok: false,
        error: "invalid_state",
        message: `Cannot mark item "${id}" as published from status "${item.status}".`,
      };
    }
    item.status = "published";
    item.nextRetryAtMs = null;
    item.updatedAtMs = nowMs;
    return { ok: true, item: cloneIntakeItem(item) };
  }
}

/* -------------------------------------------------------------------------- */
/* PRJ-5343: Posting Route Adapter Interface & Drivers                        */
/* -------------------------------------------------------------------------- */

export const IG_POSTING_ROUTES = [
  "buffer-agent-mcp",
  "meta-graph-container",
] as const;

export type IgPostingRoute = (typeof IG_POSTING_ROUTES)[number];

export interface IgPostingRequest {
  queueItemId: string;
  idempotencyKey: string;
  slug: string;
  account: string;
  format: IgFormat;
  mediaUrl: string;
  caption: string;
  altText?: string;
  coverUrl?: string | null;
  scheduledFor?: string | null;
  stickers?: readonly StoryStickerSpec[];
  highlightAlbum?: string | null;
}

export interface BufferMcpHandoffManifest {
  manifestVersion: 1;
  route: "buffer-agent-mcp";
  queueItemId: string;
  idempotencyKey: string;
  mcpTool: "buffer_schedule_post";
  account: string;
  format: IgFormat;
  mediaUrl: string;
  coverUrl: string | null;
  caption: string;
  altText: string;
  scheduledFor: string | null;
  mode: "schedule" | "draft";
  checklist: string[];
  createdAt: string;
  body: Record<string, unknown>;
}

export interface MetaGraphContainerPlan {
  graphVersion: string;
  igUserId: string;
  createContainerEndpoint: string;
  publishContainerEndpoint: string;
  mediaType: "IMAGE" | "CAROUSEL" | "REELS" | "STORIES";
  dryRun: true;
  requestSummary: Record<string, unknown>;
}

export type IgPostingDriverResult =
  | {
      ok: true;
      status: "handoff_ready";
      route: "buffer-agent-mcp";
      manifest: BufferMcpHandoffManifest;
    }
  | {
      ok: true;
      status: "dry_run";
      route: "meta-graph-container";
      configured: true;
      containerPlan: MetaGraphContainerPlan;
    }
  | {
      ok: false;
      status: "not_configured";
      route: "meta-graph-container";
      missingEnv: string[];
      message: string;
    }
  | {
      ok: false;
      status: "rejected";
      route: IgPostingRoute;
      error:
        | "account_not_authorized"
        | "caption_safety_failed"
        | "invalid_media_url";
      issues: string[];
    };

export interface IgPostingDriver {
  readonly route: IgPostingRoute;
  isConfigured(): boolean;
  publish(
    request: IgPostingRequest,
    nowMs?: number
  ): Promise<IgPostingDriverResult>;
}

function validatePostingRequestGuardrails(
  route: IgPostingRoute,
  request: IgPostingRequest
):
  | Extract<IgPostingDriverResult, { status: "rejected" }>
  | null {
  if (!isAuthorizedLoreAccount(request.account)) {
    return {
      ok: false,
      status: "rejected",
      route,
      error: "account_not_authorized",
      issues: [
        `Account "${request.account}" is not authorised. Only ${DEFAULT_LORE_DROPS_ACCOUNT} is allowed.`,
      ],
    };
  }

  if (!isValidMediaUrl(request.mediaUrl)) {
    return {
      ok: false,
      status: "rejected",
      route,
      error: "invalid_media_url",
      issues: [
        "mediaUrl must start with https://, http://, or a relative / path.",
      ],
    };
  }

  const safety = checkCaptionSafety(
    request.caption,
    request.account,
    "long-lore-drop"
  );
  if (!safety.ok) {
    return {
      ok: false,
      status: "rejected",
      route,
      error: "caption_safety_failed",
      issues:
        safety.warnings.length > 0
          ? [...safety.warnings]
          : [`Caption failed safety checks for ${request.account}.`],
    };
  }

  return null;
}

/**
 * Primary posting driver (per ADR-002): emits a deterministic MCP pull/handoff
 * manifest for an agent connected to Buffer. Requires zero Meta credentials in
 * the Cloudflare Worker.
 */
export class BufferAgentMcpDriver implements IgPostingDriver {
  readonly route: "buffer-agent-mcp" = "buffer-agent-mcp";

  isConfigured(): boolean {
    return true;
  }

  async publish(
    request: IgPostingRequest,
    nowMs: number = Date.now()
  ): Promise<IgPostingDriverResult> {
    const rejection = validatePostingRequestGuardrails(this.route, request);
    if (rejection) return rejection;

    const scheduledFor = request.scheduledFor?.trim() || null;
    const altText = request.altText?.trim() ?? "";
    const coverUrl = request.coverUrl?.trim() || null;

    const manifest: BufferMcpHandoffManifest = {
      manifestVersion: 1,
      route: this.route,
      queueItemId: request.queueItemId,
      idempotencyKey: request.idempotencyKey,
      mcpTool: "buffer_schedule_post",
      account: DEFAULT_LORE_DROPS_ACCOUNT,
      format: request.format,
      mediaUrl: request.mediaUrl.trim(),
      coverUrl,
      caption: request.caption.trim(),
      altText,
      scheduledFor,
      mode: scheduledFor ? "schedule" : "draft",
      checklist: [
        `Confirm target account is ${DEFAULT_LORE_DROPS_ACCOUNT}.`,
        "Verify caption passed no-personal-names guardrail.",
        "Confirm media URL resolves cleanly before submitting to Buffer.",
      ],
      createdAt: new Date(nowMs).toISOString(),
      body: {
        profile_handle: DEFAULT_LORE_DROPS_ACCOUNT,
        format: request.format,
        text: request.caption.trim(),
        media: {
          asset_url: request.mediaUrl.trim(),
          ...(coverUrl ? { cover_url: coverUrl } : {}),
          ...(altText ? { alt_text: altText } : {}),
        },
        ...(scheduledFor ? { scheduled_at: scheduledFor } : { draft: true }),
        ...(request.stickers && request.stickers.length > 0
          ? { stickers: request.stickers }
          : {}),
        ...(request.highlightAlbum ? { highlight_album: request.highlightAlbum } : {}),
        metadata: {
          queue_item_id: request.queueItemId,
          idempotency_key: request.idempotencyKey,
          slug: request.slug,
        },
      },
    };

    return {
      ok: true,
      status: "handoff_ready",
      route: this.route,
      manifest,
    };
  }
}

export interface MetaGraphEnv {
  META_IG_ACCESS_TOKEN?: string;
  META_IG_USER_ID?: string;
  META_IG_GRAPH_VERSION?: string;
}

function mapFormatToMetaMediaType(
  format: IgFormat
): MetaGraphContainerPlan["mediaType"] {
  switch (format) {
    case "reel":
      return "REELS";
    case "story":
      return "STORIES";
    case "carousel":
      return "CAROUSEL";
    case "feed-post":
      return "IMAGE";
  }
}

/**
 * Optional future direct Meta Graph API container publish adapter (env-gated).
 * Never fakes live network success without credentials and always returns
 * `status: "not_configured"` when `META_IG_ACCESS_TOKEN` or `META_IG_USER_ID`
 * is missing. Never echoes `META_IG_ACCESS_TOKEN`.
 */
export class MetaGraphContainerDriver implements IgPostingDriver {
  readonly route: "meta-graph-container" = "meta-graph-container";
  private readonly env: MetaGraphEnv;

  constructor(env: MetaGraphEnv = {}) {
    this.env = env;
  }

  getMissingEnv(): string[] {
    const missing: string[] = [];
    if (!this.env.META_IG_ACCESS_TOKEN?.trim()) {
      missing.push("META_IG_ACCESS_TOKEN");
    }
    if (!this.env.META_IG_USER_ID?.trim()) {
      missing.push("META_IG_USER_ID");
    }
    return missing;
  }

  isConfigured(): boolean {
    return this.getMissingEnv().length === 0;
  }

  async publish(
    request: IgPostingRequest,
    _nowMs: number = Date.now()
  ): Promise<IgPostingDriverResult> {
    const missingEnv = this.getMissingEnv();
    if (missingEnv.length > 0) {
      return {
        ok: false,
        status: "not_configured",
        route: this.route,
        missingEnv,
        message: `Meta Graph container driver is not configured. Missing env var(s): ${missingEnv.join(", ")}.`,
      };
    }

    const rejection = validatePostingRequestGuardrails(this.route, request);
    if (rejection) return rejection;

    const igUserId = this.env.META_IG_USER_ID!.trim();
    const graphVersion = this.env.META_IG_GRAPH_VERSION?.trim() || "v22.0";
    const mediaType = mapFormatToMetaMediaType(request.format);
    const mediaField = mediaType === "REELS" ? "video_url" : "image_url";

    const containerPlan: MetaGraphContainerPlan = {
      graphVersion,
      igUserId,
      createContainerEndpoint: `https://graph.facebook.com/${graphVersion}/${igUserId}/media`,
      publishContainerEndpoint: `https://graph.facebook.com/${graphVersion}/${igUserId}/media_publish`,
      mediaType,
      dryRun: true,
      requestSummary: {
        media_type: mediaType,
        [mediaField]: request.mediaUrl.trim(),
        caption: request.caption.trim(),
        ...(request.coverUrl?.trim() ? { cover_url: request.coverUrl.trim() } : {}),
        ...(request.altText?.trim() ? { alt_text: request.altText.trim() } : {}),
        idempotency_key: request.idempotencyKey,
        queue_item_id: request.queueItemId,
      },
    };

    return {
      ok: true,
      status: "dry_run",
      route: this.route,
      configured: true,
      containerPlan,
    };
  }
}

export function createIgPostingDriver(
  route: IgPostingRoute = "buffer-agent-mcp",
  env: MetaGraphEnv = {}
): IgPostingDriver {
  if (route === "meta-graph-container") {
    return new MetaGraphContainerDriver(env);
  }
  return new BufferAgentMcpDriver();
}

/* -------------------------------------------------------------------------- */
/* PRJ-5352: Static -> Reels 9:16 Video Spec Builder & Validator              */
/* -------------------------------------------------------------------------- */

export const REEL_MOTION_PRESETS = [
  "ken-burns-in",
  "ken-burns-out",
  "slow-pan-left",
  "slow-pan-right",
  "static-hold",
] as const;

export type ReelMotionPreset = (typeof REEL_MOTION_PRESETS)[number];

export const REEL_AUDIO_SOURCES = ["silent", "original"] as const;
export type ReelAudioSource = (typeof REEL_AUDIO_SOURCES)[number];

export const REEL_OUTPUT_WIDTH = 1080;
export const REEL_OUTPUT_HEIGHT = 1920;
export const REEL_MIN_DURATION_SEC = 3;
export const REEL_MAX_DURATION_SEC = 90;
export const REEL_DEFAULT_DURATION_SEC = 7;
export const REEL_MIN_FPS = 24;
export const REEL_MAX_FPS = 60;
export const REEL_DEFAULT_FPS = 30;

const MOTION_PRESET_SET = new Set<string>(REEL_MOTION_PRESETS);
const AUDIO_SOURCE_SET = new Set<string>(REEL_AUDIO_SOURCES);

export interface StaticToReelSpecInput {
  sourceWidth: number;
  sourceHeight: number;
  motionPreset?: ReelMotionPreset;
  durationSec?: number;
  fps?: number;
  audioSource?: string;
  backgroundColor?: string;
  outputWidth?: number;
  outputHeight?: number;
}

export interface StaticToReelSpec {
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  aspectRatio: "9:16";
  motionPreset: ReelMotionPreset;
  durationSec: number;
  fps: number;
  codec: "h264";
  pixelFormat: "yuv420p";
  audioSource: ReelAudioSource;
  audioPolicy: "original-or-silent-only";
  backgroundColor: string;
  scaleMode: "contain-with-backdrop";
  ffmpegHint: string;
}

export function validateStaticToReelSpec(
  input: Partial<StaticToReelSpecInput>
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];

  if (
    typeof input.sourceWidth !== "number" ||
    !Number.isFinite(input.sourceWidth) ||
    input.sourceWidth <= 0
  ) {
    issues.push("sourceWidth must be a positive finite number.");
  }

  if (
    typeof input.sourceHeight !== "number" ||
    !Number.isFinite(input.sourceHeight) ||
    input.sourceHeight <= 0
  ) {
    issues.push("sourceHeight must be a positive finite number.");
  }

  const outW = input.outputWidth ?? REEL_OUTPUT_WIDTH;
  const outH = input.outputHeight ?? REEL_OUTPUT_HEIGHT;
  const reelSpec = IG_POST_SPECS.reel;

  if (!Number.isFinite(outW) || outW < reelSpec.minWidth || outW > reelSpec.maxWidth) {
    issues.push(
      `outputWidth must be between ${reelSpec.minWidth}px and ${reelSpec.maxWidth}px (got ${outW}px).`
    );
  }
  if (!Number.isFinite(outH) || outH <= 0) {
    issues.push("outputHeight must be a positive finite number.");
  } else if (Number.isFinite(outW) && outW > 0) {
    const ratio = outW / outH;
    const expectedRatio = 9 / 16;
    if (Math.abs(ratio - expectedRatio) > 0.01) {
      issues.push(
        `Reel output aspect ratio must be 9:16 (~0.5625, got ${ratio.toFixed(4)}).`
      );
    }
  }

  const motionPreset = input.motionPreset ?? "ken-burns-in";
  if (!MOTION_PRESET_SET.has(motionPreset)) {
    issues.push(
      `motionPreset must be one of: ${REEL_MOTION_PRESETS.join(", ")} (got "${String(motionPreset)}").`
    );
  }

  const durationSec = input.durationSec ?? REEL_DEFAULT_DURATION_SEC;
  if (
    !Number.isFinite(durationSec) ||
    durationSec < REEL_MIN_DURATION_SEC ||
    durationSec > REEL_MAX_DURATION_SEC
  ) {
    issues.push(
      `durationSec must be between ${REEL_MIN_DURATION_SEC}s and ${REEL_MAX_DURATION_SEC}s (got ${durationSec}s).`
    );
  }

  const fps = input.fps ?? REEL_DEFAULT_FPS;
  if (!Number.isFinite(fps) || fps < REEL_MIN_FPS || fps > REEL_MAX_FPS) {
    issues.push(
      `fps must be between ${REEL_MIN_FPS} and ${REEL_MAX_FPS} (got ${fps}).`
    );
  }

  const audioSource = (input.audioSource ?? "silent").trim().toLowerCase();
  if (!AUDIO_SOURCE_SET.has(audioSource)) {
    issues.push(
      `audioSource "${input.audioSource}" is blocked: only original or silent audio is permitted for automated Reels.`
    );
  }

  return { ok: issues.length === 0, issues };
}

export function buildStaticToReelSpec(
  input: StaticToReelSpecInput
):
  | { ok: true; spec: StaticToReelSpec }
  | { ok: false; issues: string[] } {
  const validation = validateStaticToReelSpec(input);
  if (!validation.ok) {
    return { ok: false, issues: validation.issues };
  }

  const outputWidth = Math.round(input.outputWidth ?? REEL_OUTPUT_WIDTH);
  const outputHeight = Math.round(input.outputHeight ?? REEL_OUTPUT_HEIGHT);
  const motionPreset: ReelMotionPreset = input.motionPreset ?? "ken-burns-in";
  const durationSec = input.durationSec ?? REEL_DEFAULT_DURATION_SEC;
  const fps = input.fps ?? REEL_DEFAULT_FPS;
  const audioSource = (input.audioSource ?? "silent")
    .trim()
    .toLowerCase() as ReelAudioSource;
  const backgroundColor = input.backgroundColor?.trim() || "#0b0d12";

  const audioFlag = audioSource === "silent" ? "-an" : "-c:a aac -b:a 128k";
  const ffmpegHint = [
    `scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=decrease`,
    `pad=${outputWidth}:${outputHeight}:(ow-iw)/2:(oh-ih)/2:color=${backgroundColor}`,
    `motion=${motionPreset}`,
    `-t ${durationSec} -r ${fps} -c:v libx264 -pix_fmt yuv420p ${audioFlag}`,
  ].join(" ");

  return {
    ok: true,
    spec: {
      sourceWidth: input.sourceWidth,
      sourceHeight: input.sourceHeight,
      outputWidth,
      outputHeight,
      aspectRatio: "9:16",
      motionPreset,
      durationSec,
      fps,
      codec: "h264",
      pixelFormat: "yuv420p",
      audioSource,
      audioPolicy: "original-or-silent-only",
      backgroundColor,
      scaleMode: "contain-with-backdrop",
      ffmpegHint,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5353: Reel Cover Selection & Grid-Crop Coordinates                     */
/* -------------------------------------------------------------------------- */

export type ProfileGridRatio = "1:1" | "4:5";

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ReelCoverSpecInput {
  reelWidth?: number;
  reelHeight?: number;
  durationSec: number;
  coverTimestampSec?: number;
  customCoverUrl?: string | null;
  gridFocalX?: number;
  gridFocalY?: number;
  profileGridRatio?: ProfileGridRatio;
}

export interface ReelCoverSpec {
  sourceType: "custom-image" | "video-frame";
  customCoverUrl: string | null;
  coverTimestampSec: number | null;
  coverDimensions: { width: number; height: number };
  profileGridRatio: ProfileGridRatio;
  squareGridCrop: CropBox;
  gridCrop: CropBox;
  focalX: number;
  focalY: number;
  safeZoneY: { top: number; bottom: number };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeFourByFiveCrop(
  srcWidth: number,
  srcHeight: number,
  focalX: number,
  focalY: number
): CropBox {
  const targetRatio = 4 / 5;
  const srcRatio = srcWidth / srcHeight;

  let width: number;
  let height: number;
  if (srcRatio > targetRatio) {
    height = srcHeight;
    width = Math.round(height * targetRatio);
  } else {
    width = srcWidth;
    height = Math.round(width / targetRatio);
  }

  width = Math.min(srcWidth, Math.max(1, width));
  height = Math.min(srcHeight, Math.max(1, height));

  const x = Math.round(clamp(focalX * srcWidth - width / 2, 0, srcWidth - width));
  const y = Math.round(clamp(focalY * srcHeight - height / 2, 0, srcHeight - height));

  return { x, y, width, height };
}

export function validateReelCoverSpec(
  input: ReelCoverSpecInput
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const reelWidth = input.reelWidth ?? REEL_OUTPUT_WIDTH;
  const reelHeight = input.reelHeight ?? REEL_OUTPUT_HEIGHT;

  if (!Number.isFinite(reelWidth) || reelWidth <= 0) {
    issues.push("reelWidth must be a positive finite number.");
  }
  if (!Number.isFinite(reelHeight) || reelHeight <= 0) {
    issues.push("reelHeight must be a positive finite number.");
  }
  if (!Number.isFinite(input.durationSec) || input.durationSec <= 0) {
    issues.push("durationSec must be a positive finite number.");
  }

  const customUrl = input.customCoverUrl?.trim();
  if (customUrl) {
    if (!isValidMediaUrl(customUrl)) {
      issues.push(
        "customCoverUrl must start with https://, http://, or a relative / path."
      );
    }
  } else {
    const ts = input.coverTimestampSec ?? 0;
    if (!Number.isFinite(ts) || ts < 0 || ts > input.durationSec) {
      issues.push(
        `coverTimestampSec must be between 0 and ${input.durationSec}s (got ${ts}s).`
      );
    }
  }

  const focalX = input.gridFocalX ?? 0.5;
  const focalY = input.gridFocalY ?? 0.5;
  if (!Number.isFinite(focalX) || focalX < 0 || focalX > 1) {
    issues.push(`gridFocalX must be between 0 and 1 (got ${focalX}).`);
  }
  if (!Number.isFinite(focalY) || focalY < 0 || focalY > 1) {
    issues.push(`gridFocalY must be between 0 and 1 (got ${focalY}).`);
  }

  const ratio = input.profileGridRatio ?? "1:1";
  if (ratio !== "1:1" && ratio !== "4:5") {
    issues.push(`profileGridRatio must be "1:1" or "4:5" (got "${String(ratio)}").`);
  }

  return { ok: issues.length === 0, issues };
}

export function buildReelCoverSpec(
  input: ReelCoverSpecInput
):
  | { ok: true; spec: ReelCoverSpec }
  | { ok: false; issues: string[] } {
  const validation = validateReelCoverSpec(input);
  if (!validation.ok) {
    return { ok: false, issues: validation.issues };
  }

  const reelWidth = Math.round(input.reelWidth ?? REEL_OUTPUT_WIDTH);
  const reelHeight = Math.round(input.reelHeight ?? REEL_OUTPUT_HEIGHT);
  const focalX = input.gridFocalX ?? 0.5;
  const focalY = input.gridFocalY ?? 0.5;
  const profileGridRatio: ProfileGridRatio = input.profileGridRatio ?? "1:1";
  const customCoverUrl = input.customCoverUrl?.trim() || null;

  const squareCropRaw = computeFeedGridCrop({
    srcWidth: reelWidth,
    srcHeight: reelHeight,
    focalX,
    focalY,
  });
  const squareGridCrop: CropBox = {
    x: squareCropRaw.x,
    y: squareCropRaw.y,
    width: squareCropRaw.width,
    height: squareCropRaw.height,
  };

  const gridCrop =
    profileGridRatio === "4:5"
      ? computeFourByFiveCrop(reelWidth, reelHeight, focalX, focalY)
      : { ...squareGridCrop };

  return {
    ok: true,
    spec: {
      sourceType: customCoverUrl ? "custom-image" : "video-frame",
      customCoverUrl,
      coverTimestampSec: customCoverUrl ? null : (input.coverTimestampSec ?? 0),
      coverDimensions: { width: reelWidth, height: reelHeight },
      profileGridRatio,
      squareGridCrop,
      gridCrop,
      focalX,
      focalY,
      safeZoneY: {
        top: gridCrop.y,
        bottom: gridCrop.y + gridCrop.height,
      },
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5354: Stories Pipeline (Stickers + Highlight Routing)                  */
/* -------------------------------------------------------------------------- */

export const STORY_STICKER_TYPES = ["poll", "question", "link"] as const;
export type StoryStickerType = (typeof STORY_STICKER_TYPES)[number];

export const STORY_SAFE_ZONE_Y_MIN = 0.14;
export const STORY_SAFE_ZONE_Y_MAX = 0.8;
export const STORY_MAX_STICKERS = 5;

export interface StoryStickerBase {
  id?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface PollStickerSpec extends StoryStickerBase {
  type: "poll";
  question: string;
  options: string[];
}

export interface QuestionStickerSpec extends StoryStickerBase {
  type: "question";
  prompt: string;
}

export interface LinkStickerSpec extends StoryStickerBase {
  type: "link";
  url: string;
  label?: string;
}

export type StoryStickerSpec =
  | PollStickerSpec
  | QuestionStickerSpec
  | LinkStickerSpec;

export const DEFAULT_STORY_HIGHLIGHT_MAP: Readonly<Record<string, string>> =
  Object.freeze({
    lore: "Lore Drops",
    "deep-lore": "Lore Drops",
    meta: "Meta Memes",
    community: "Community Polls",
    poll: "Community Polls",
    announcement: "Announcements",
    news: "Announcements",
    archive: "Archives",
  });

export function resolveStoryHighlightAlbum(
  pillar?: string,
  explicitAlbum?: string | null
): { album: string | null; reason: string } {
  const cleanedExplicit = explicitAlbum?.trim();
  if (cleanedExplicit) {
    return {
      album: cleanedExplicit,
      reason: `Explicit highlight album "${cleanedExplicit}" selected.`,
    };
  }

  const normalizedPillar = pillar?.trim().toLowerCase();
  if (normalizedPillar && DEFAULT_STORY_HIGHLIGHT_MAP[normalizedPillar]) {
    const album = DEFAULT_STORY_HIGHLIGHT_MAP[normalizedPillar];
    return {
      album,
      reason: `Auto-routed pillar "${pillar}" to highlight album "${album}".`,
    };
  }

  return {
    album: null,
    reason: "No matching highlight album; story remains ephemeral (24h).",
  };
}

export function validateStoryStickers(
  stickers: readonly StoryStickerSpec[]
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];

  if (stickers.length > STORY_MAX_STICKERS) {
    issues.push(
      `At most ${STORY_MAX_STICKERS} interactive stickers are allowed per Story (got ${stickers.length}).`
    );
  }

  stickers.forEach((sticker, idx) => {
    const label = `stickers[${idx}]`;

    if (!Number.isFinite(sticker.x) || sticker.x < 0 || sticker.x > 1) {
      issues.push(`${label}.x must be between 0 and 1 (got ${sticker.x}).`);
    }
    if (
      !Number.isFinite(sticker.y) ||
      sticker.y < STORY_SAFE_ZONE_Y_MIN ||
      sticker.y > STORY_SAFE_ZONE_Y_MAX
    ) {
      issues.push(
        `${label}.y must be inside the Story safe zone [${STORY_SAFE_ZONE_Y_MIN}, ${STORY_SAFE_ZONE_Y_MAX}] (got ${sticker.y}).`
      );
    }

    switch (sticker.type) {
      case "poll": {
        const question = sticker.question?.trim() ?? "";
        if (!question) {
          issues.push(`${label}.question must be non-empty.`);
        } else if (question.length > 100) {
          issues.push(`${label}.question must be at most 100 characters.`);
        }
        if (!Array.isArray(sticker.options) || sticker.options.length < 2 || sticker.options.length > 4) {
          issues.push(`${label}.options must contain between 2 and 4 choices.`);
        } else {
          sticker.options.forEach((opt, optIdx) => {
            const trimmed = typeof opt === "string" ? opt.trim() : "";
            if (!trimmed) {
              issues.push(`${label}.options[${optIdx}] must be non-empty.`);
            } else if (trimmed.length > 26) {
              issues.push(`${label}.options[${optIdx}] must be at most 26 characters.`);
            }
          });
        }
        break;
      }

      case "question": {
        const prompt = sticker.prompt?.trim() ?? "";
        if (!prompt) {
          issues.push(`${label}.prompt must be non-empty.`);
        } else if (prompt.length > 120) {
          issues.push(`${label}.prompt must be at most 120 characters.`);
        }
        break;
      }

      case "link": {
        if (!isValidHttpsUrl(sticker.url ?? "")) {
          issues.push(`${label}.url must be a valid https:// URL.`);
        }
        if (sticker.label !== undefined && sticker.label.trim().length > 40) {
          issues.push(`${label}.label must be at most 40 characters.`);
        }
        break;
      }

      default:
        issues.push(
          `${label}.type must be one of: ${STORY_STICKER_TYPES.join(", ")}.`
        );
    }
  });

  return { ok: issues.length === 0, issues };
}

export interface StoryPipelineSpecInput {
  width?: number;
  height?: number;
  durationSec?: number;
  stickers?: readonly StoryStickerSpec[];
  highlightAlbum?: string | null;
  pillar?: string;
  autoRouteHighlight?: boolean;
}

export interface StoryPipelineSpec {
  dimensions: { width: number; height: number };
  durationSec: number;
  stickers: StoryStickerSpec[];
  highlightAlbum: string | null;
  highlightRoutingReason: string;
  safeZone: { minY: number; maxY: number };
  expiresInHours: 24;
}

export function buildStoryPipelineSpec(
  input: StoryPipelineSpecInput = {}
):
  | { ok: true; spec: StoryPipelineSpec }
  | { ok: false; issues: string[] } {
  const issues: string[] = [];
  const width = input.width ?? REEL_OUTPUT_WIDTH;
  const height = input.height ?? REEL_OUTPUT_HEIGHT;
  const durationSec = input.durationSec ?? 15;
  const storySpec = IG_POST_SPECS.story;

  if (!Number.isFinite(width) || width < storySpec.minWidth || width > storySpec.maxWidth) {
    issues.push(
      `Story width must be between ${storySpec.minWidth}px and ${storySpec.maxWidth}px (got ${width}px).`
    );
  }
  if (!Number.isFinite(height) || height <= 0) {
    issues.push("Story height must be a positive finite number.");
  } else if (Number.isFinite(width) && width > 0) {
    const ratio = width / height;
    if (ratio < storySpec.minAspectRatio - 0.001 || ratio > storySpec.maxAspectRatio + 0.001) {
      issues.push(
        `Story aspect ratio must be between ${storySpec.minAspectRatio} and ${storySpec.maxAspectRatio} (got ${ratio.toFixed(2)}).`
      );
    }
  }

  if (
    !Number.isFinite(durationSec) ||
    durationSec < (storySpec.minDurationSec ?? 1) ||
    durationSec > (storySpec.maxDurationSec ?? 60)
  ) {
    issues.push(
      `Story durationSec must be between ${storySpec.minDurationSec ?? 1}s and ${storySpec.maxDurationSec ?? 60}s (got ${durationSec}s).`
    );
  }

  const stickers = input.stickers ?? [];
  const stickerValidation = validateStoryStickers(stickers);
  if (!stickerValidation.ok) {
    issues.push(...stickerValidation.issues);
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const autoRoute = input.autoRouteHighlight ?? true;
  const highlight = autoRoute
    ? resolveStoryHighlightAlbum(input.pillar, input.highlightAlbum)
    : {
        album: input.highlightAlbum?.trim() || null,
        reason: input.highlightAlbum?.trim()
          ? `Explicit highlight album "${input.highlightAlbum.trim()}" selected.`
          : "Auto-routing disabled; story remains ephemeral (24h).",
      };

  return {
    ok: true,
    spec: {
      dimensions: { width: Math.round(width), height: Math.round(height) },
      durationSec,
      stickers: stickers.map((s) => ({ ...s })),
      highlightAlbum: highlight.album,
      highlightRoutingReason: highlight.reason,
      safeZone: {
        minY: STORY_SAFE_ZONE_Y_MIN,
        maxY: STORY_SAFE_ZONE_Y_MAX,
      },
      expiresInHours: 24,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-5356: GIF / Animated -> MP4 Loop Spec Builder & Validator              */
/* -------------------------------------------------------------------------- */

export const ANIMATED_SOURCE_FORMATS = ["gif", "webp", "apng"] as const;
export type AnimatedSourceFormat = (typeof ANIMATED_SOURCE_FORMATS)[number];

export const MP4_LOOP_CONSTRAINTS = Object.freeze({
  container: "mp4" as const,
  requiredCodec: "h264" as const,
  requiredPixelFormat: "yuv420p" as const,
  minFps: 15,
  maxFps: 60,
  defaultFps: 30,
  minDurationSec: 3,
  maxDurationSec: 60,
  minWidth: 320,
  maxWidth: 1920,
  maxBytes: 100 * MB,
});

const ANIMATED_FORMAT_SET = new Set<string>(ANIMATED_SOURCE_FORMATS);

export interface AnimatedToMp4LoopSpecInput {
  sourceFormat: AnimatedSourceFormat;
  sourceWidth: number;
  sourceHeight: number;
  sourceDurationSec: number;
  container?: string;
  codec?: string;
  pixelFormat?: string;
  fps?: number;
  loopCount?: number;
  sizeBytes?: number;
  fastStart?: boolean;
  outputWidth?: number;
  outputHeight?: number;
}

export interface Mp4LoopSpec {
  sourceFormat: AnimatedSourceFormat;
  container: "mp4";
  codec: "h264";
  pixelFormat: "yuv420p";
  width: number;
  height: number;
  fps: number;
  sourceDurationSec: number;
  outputDurationSec: number;
  loopCount: number;
  fastStart: boolean;
  hasAudio: false;
  ffmpegArgs: string[];
}

function toEvenDimension(value: number): number {
  const rounded = Math.ceil(value);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

export function validateMp4LoopSpec(
  input: Partial<AnimatedToMp4LoopSpecInput> & { outputDurationSec?: number }
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];

  if (!input.sourceFormat || !ANIMATED_FORMAT_SET.has(input.sourceFormat)) {
    issues.push(
      `sourceFormat must be one of: ${ANIMATED_SOURCE_FORMATS.join(", ")} (got "${String(input.sourceFormat)}").`
    );
  }

  const container = (input.container ?? "mp4").trim().toLowerCase();
  if (container !== MP4_LOOP_CONSTRAINTS.container) {
    issues.push(
      `container must be "${MP4_LOOP_CONSTRAINTS.container}" (got "${input.container}").`
    );
  }

  const codec = (input.codec ?? "h264").trim().toLowerCase();
  if (codec !== MP4_LOOP_CONSTRAINTS.requiredCodec) {
    issues.push(
      `codec must be "${MP4_LOOP_CONSTRAINTS.requiredCodec}" for Instagram MP4 compatibility (got "${input.codec}").`
    );
  }

  const pixelFormat = (input.pixelFormat ?? "yuv420p").trim().toLowerCase();
  if (pixelFormat !== MP4_LOOP_CONSTRAINTS.requiredPixelFormat) {
    issues.push(
      `pixelFormat must be "${MP4_LOOP_CONSTRAINTS.requiredPixelFormat}" for broad player compatibility (got "${input.pixelFormat}").`
    );
  }

  const fps = input.fps ?? MP4_LOOP_CONSTRAINTS.defaultFps;
  if (
    !Number.isFinite(fps) ||
    fps < MP4_LOOP_CONSTRAINTS.minFps ||
    fps > MP4_LOOP_CONSTRAINTS.maxFps
  ) {
    issues.push(
      `fps must be between ${MP4_LOOP_CONSTRAINTS.minFps} and ${MP4_LOOP_CONSTRAINTS.maxFps} (got ${fps}).`
    );
  }

  const width = input.outputWidth ?? input.sourceWidth;
  const height = input.outputHeight ?? input.sourceHeight;
  if (
    typeof width !== "number" ||
    !Number.isFinite(width) ||
    width < MP4_LOOP_CONSTRAINTS.minWidth ||
    width > MP4_LOOP_CONSTRAINTS.maxWidth
  ) {
    issues.push(
      `width must be between ${MP4_LOOP_CONSTRAINTS.minWidth}px and ${MP4_LOOP_CONSTRAINTS.maxWidth}px (got ${width}px).`
    );
  } else if (!Number.isInteger(width) || width % 2 !== 0) {
    issues.push(`width must be an even integer for H.264/yuv420p (got ${width}).`);
  }

  if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) {
    issues.push("height must be a positive finite number.");
  } else if (!Number.isInteger(height) || height % 2 !== 0) {
    issues.push(`height must be an even integer for H.264/yuv420p (got ${height}).`);
  }

  const loopCount = input.loopCount ?? 1;
  if (!Number.isInteger(loopCount) || loopCount < 1) {
    issues.push(`loopCount must be an integer >= 1 (got ${loopCount}).`);
  }

  const sourceDuration = input.sourceDurationSec;
  if (
    typeof sourceDuration !== "number" ||
    !Number.isFinite(sourceDuration) ||
    sourceDuration <= 0
  ) {
    issues.push("sourceDurationSec must be a positive finite number.");
  } else {
    const outputDuration =
      input.outputDurationSec ?? Number((sourceDuration * loopCount).toFixed(3));
    if (
      !Number.isFinite(outputDuration) ||
      outputDuration < MP4_LOOP_CONSTRAINTS.minDurationSec ||
      outputDuration > MP4_LOOP_CONSTRAINTS.maxDurationSec
    ) {
      issues.push(
        `output duration must be between ${MP4_LOOP_CONSTRAINTS.minDurationSec}s and ${MP4_LOOP_CONSTRAINTS.maxDurationSec}s (got ${outputDuration}s).`
      );
    }
  }

  if (input.sizeBytes !== undefined) {
    if (
      !Number.isFinite(input.sizeBytes) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > MP4_LOOP_CONSTRAINTS.maxBytes
    ) {
      issues.push(
        `sizeBytes must be > 0 and <= ${MP4_LOOP_CONSTRAINTS.maxBytes} bytes (got ${input.sizeBytes}).`
      );
    }
  }

  if (input.fastStart === false) {
    issues.push("fastStart (+faststart moov atom) must be enabled for streaming playback.");
  }

  return { ok: issues.length === 0, issues };
}

export function buildAnimatedToMp4LoopSpec(
  input: AnimatedToMp4LoopSpecInput
):
  | { ok: true; spec: Mp4LoopSpec }
  | { ok: false; issues: string[] } {
  if (
    !Number.isFinite(input.sourceDurationSec) ||
    input.sourceDurationSec <= 0
  ) {
    return {
      ok: false,
      issues: ["sourceDurationSec must be a positive finite number."],
    };
  }
  if (!Number.isFinite(input.sourceWidth) || input.sourceWidth <= 0) {
    return {
      ok: false,
      issues: ["sourceWidth must be a positive finite number."],
    };
  }
  if (!Number.isFinite(input.sourceHeight) || input.sourceHeight <= 0) {
    return {
      ok: false,
      issues: ["sourceHeight must be a positive finite number."],
    };
  }

  const width = toEvenDimension(input.outputWidth ?? input.sourceWidth);
  const height = toEvenDimension(input.outputHeight ?? input.sourceHeight);
  const loopCount =
    input.loopCount ??
    Math.max(1, Math.ceil(MP4_LOOP_CONSTRAINTS.minDurationSec / input.sourceDurationSec));
  const outputDurationSec = Number(
    (input.sourceDurationSec * loopCount).toFixed(3)
  );
  const fps = input.fps ?? MP4_LOOP_CONSTRAINTS.defaultFps;
  const fastStart = input.fastStart ?? true;

  const validation = validateMp4LoopSpec({
    sourceFormat: input.sourceFormat,
    sourceWidth: input.sourceWidth,
    sourceHeight: input.sourceHeight,
    sourceDurationSec: input.sourceDurationSec,
    outputWidth: width,
    outputHeight: height,
    outputDurationSec,
    container: input.container ?? "mp4",
    codec: input.codec ?? "h264",
    pixelFormat: input.pixelFormat ?? "yuv420p",
    fps,
    loopCount,
    sizeBytes: input.sizeBytes,
    fastStart,
  });

  if (!validation.ok) {
    return { ok: false, issues: validation.issues };
  }

  const ffmpegArgs = [
    "-stream_loop",
    String(loopCount - 1),
    "-vf",
    `scale=${width}:${height},fps=${fps},format=yuv420p`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-an",
    "-t",
    String(outputDurationSec),
  ];

  return {
    ok: true,
    spec: {
      sourceFormat: input.sourceFormat,
      container: "mp4",
      codec: "h264",
      pixelFormat: "yuv420p",
      width,
      height,
      fps,
      sourceDurationSec: input.sourceDurationSec,
      outputDurationSec,
      loopCount,
      fastStart,
      hasAudio: false,
      ffmpegArgs,
    },
  };
}
