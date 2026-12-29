/**
 * REST API v1 contract specification, envelope builders, async job store,
 * daily quota tracker, auth diagnostics, bulk operation validator,
 * observability snapshot builder, and endpoint catalog for @meme/api.
 *
 * Covers: PRJ-4770..4784, PRJ-4805, PRJ-4807, PRJ-4827..4832.
 * Edge-safe with zero Node-only dependencies.
 */

import {
  computeGoldenSignals,
  routeAlertSeverity,
  type AlertSeverity,
  type GoldenSignalsResult,
} from "./ops-signals";
import type { RateLimitBucket } from "./rate-limiter";

/* -------------------------------------------------------------------------- */
/*  JSON Envelope & Error Shape Builders (PRJ-4770, PRJ-4827, PRJ-4828)       */
/* -------------------------------------------------------------------------- */

export interface EnvelopeMeta {
  requestId?: string;
  timestamp: string;
  apiVersion: "v1";
  [key: string]: unknown;
}

export interface OkEnvelope<T> {
  ok: true;
  data: T;
  meta: EnvelopeMeta;
}

export interface RestErrorDetail {
  code: string;
  message: string;
  status: number;
  retryable: boolean;
  hint?: string;
  details?: unknown;
  docsUrl?: string;
}

export interface ErrorEnvelope {
  ok: false;
  error: RestErrorDetail;
  meta: EnvelopeMeta;
}

export interface EnvelopeMetaInput {
  requestId?: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface ErrorEnvelopeOptions {
  status?: number;
  retryable?: boolean;
  hint?: string;
  details?: unknown;
  docsUrl?: string;
  requestId?: string;
  timestamp?: string;
}

export interface RateLimitHeaderInput {
  limit: number;
  remaining: number;
  resetSeconds: number;
  retryAfterSeconds?: number;
}

export interface RateLimit429Input {
  bucket: RateLimitBucket | string;
  limit: number;
  resetSeconds: number;
  retryAfterSeconds: number;
  requestId?: string;
  timestamp?: string;
}

export interface RateLimit429Payload extends ErrorEnvelope {
  bucket: string;
  limit: number;
  resetSeconds: number;
  retryAfterSeconds: number;
}

function nowIso(override?: string): string {
  return override ?? new Date().toISOString();
}

function buildMeta(input: EnvelopeMetaInput = {}): EnvelopeMeta {
  const { requestId, timestamp, ...rest } = input;
  const meta: EnvelopeMeta = {
    ...rest,
    apiVersion: "v1",
    timestamp: nowIso(timestamp),
  };
  if (requestId !== undefined) {
    meta.requestId = requestId;
  }
  return meta;
}

/**
 * Wraps a successful REST v1 payload in the canonical `{ ok: true, data, meta }` envelope.
 */
export function okEnvelope<T>(data: T, meta?: EnvelopeMetaInput): OkEnvelope<T> {
  return {
    ok: true,
    data,
    meta: buildMeta(meta),
  };
}

/**
 * Builds a canonical REST v1 error envelope `{ ok: false, error, meta }`.
 */
export function errorEnvelope(
  code: string,
  message: string,
  options: ErrorEnvelopeOptions = {}
): ErrorEnvelope {
  const status = options.status ?? 400;
  const retryable =
    options.retryable ?? (status === 429 || status === 502 || status === 503 || status === 504);

  const error: RestErrorDetail = {
    code,
    message,
    status,
    retryable,
  };
  if (options.hint !== undefined) error.hint = options.hint;
  if (options.details !== undefined) error.details = options.details;
  if (options.docsUrl !== undefined) error.docsUrl = options.docsUrl;

  return {
    ok: false,
    error,
    meta: buildMeta({
      requestId: options.requestId,
      timestamp: options.timestamp,
    }),
  };
}

/**
 * Formats standard `RateLimit-*` headers (and `Retry-After` when throttled),
 * matching the header contract in `rate-limiter.ts`.
 */
export function rateLimitHeaders(input: RateLimitHeaderInput): Record<string, string> {
  const limit = Math.max(0, Math.floor(input.limit));
  const remaining = Math.max(0, Math.floor(input.remaining));
  const resetSeconds = Math.max(0, Math.ceil(input.resetSeconds));

  const headers: Record<string, string> = {
    "RateLimit-Limit": String(limit),
    "RateLimit-Remaining": String(remaining),
    "RateLimit-Reset": String(resetSeconds),
  };

  if (input.retryAfterSeconds !== undefined && input.retryAfterSeconds > 0) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil(input.retryAfterSeconds)));
  }

  return headers;
}

/**
 * Builds a canonical HTTP 429 rate-limit payload with retry guidance.
 */
export function rateLimit429Payload(input: RateLimit429Input): RateLimit429Payload {
  const retryAfterSeconds = Math.max(1, Math.ceil(input.retryAfterSeconds));
  const limit = Math.max(1, Math.floor(input.limit));
  const resetSeconds = Math.max(0, Math.ceil(input.resetSeconds));

  const base = errorEnvelope(
    "rate_limit_exceeded",
    `Rate limit exceeded for the "${input.bucket}" bucket. Retry after ${retryAfterSeconds}s.`,
    {
      status: 429,
      retryable: true,
      hint: "Honor the Retry-After header with exponential backoff and jitter, or authenticate with a scoped Bearer meme_* API key for higher limits.",
      docsUrl: "/docs/developers/API_AND_ERROR_CATALOGUE.md#rate-limits",
      requestId: input.requestId,
      timestamp: input.timestamp,
    }
  );

  return {
    ...base,
    bucket: input.bucket,
    limit,
    resetSeconds,
    retryAfterSeconds,
  };
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return String(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const pairs = keys
      .filter((key) => obj[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`);
    return `{${pairs.join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function fnv1a32Hex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Generates a deterministic, edge-safe weak ETag (`W/"<16-hex>"`) from a string,
 * byte array, or JSON-serializable object (object keys are canonicalized).
 */
export function buildWeakEtag(payload: unknown): string {
  let serialized: string;
  if (typeof payload === "string") {
    serialized = payload;
  } else if (payload instanceof Uint8Array) {
    let out = "";
    for (let i = 0; i < payload.length; i += 1) {
      out += String.fromCharCode(payload[i]);
    }
    serialized = out;
  } else {
    serialized = stableStringify(payload);
  }

  const h1 = fnv1a32Hex(serialized, 0x811c9dc5);
  const h2 = fnv1a32Hex(serialized, 0x9e3779b1);
  return `W/"${h1}${h2}"`;
}

/* -------------------------------------------------------------------------- */
/*  Async Job Store (PRJ-4830)                                                */
/* -------------------------------------------------------------------------- */

export type AsyncJobKind = "render" | "batch" | "export" | "ai_caption";

export type AsyncJobPriority = "high" | "normal" | "low";

export type AsyncJobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export const ASYNC_JOB_PRIORITY_RANK: Record<AsyncJobPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

const TERMINAL_JOB_STATUSES = new Set<AsyncJobStatus>([
  "succeeded",
  "failed",
  "cancelled",
]);

export interface AsyncJobRecord<TPayload = unknown, TResult = unknown> {
  id: string;
  seq: number;
  kind: AsyncJobKind;
  priority: AsyncJobPriority;
  status: AsyncJobStatus;
  ownerId: string | null;
  payload: TPayload;
  result: TResult | null;
  error: string | null;
  cancelReason: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EnqueueAsyncJobInput<TPayload = unknown> {
  kind: AsyncJobKind;
  payload: TPayload;
  priority?: AsyncJobPriority;
  ownerId?: string | null;
  idempotencyKey?: string | null;
  now?: number;
}

export interface CancelAsyncJobResult<TPayload = unknown, TResult = unknown> {
  ok: boolean;
  reason?: "not_found" | "already_terminal";
  job?: AsyncJobRecord<TPayload, TResult>;
}

/**
 * In-memory priority-ordered async job store for render/batch jobs (PRJ-4830).
 * Supports enqueue, idempotency lookup, priority dequeue (`high > normal > low`,
 * FIFO tie-breaking), status inspection, and cancellation.
 */
export class InMemoryAsyncJobStore<TPayload = unknown, TResult = unknown> {
  private readonly jobs = new Map<string, AsyncJobRecord<TPayload, TResult>>();
  private readonly byIdempotencyKey = new Map<string, string>();
  private seq = 0;

  enqueue(input: EnqueueAsyncJobInput<TPayload>): AsyncJobRecord<TPayload, TResult> {
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    if (idempotencyKey) {
      const existingId = this.byIdempotencyKey.get(idempotencyKey);
      if (existingId) {
        const existing = this.jobs.get(existingId);
        if (existing) {
          return { ...existing };
        }
      }
    }

    this.seq += 1;
    const ts = new Date(input.now ?? Date.now()).toISOString();
    const record: AsyncJobRecord<TPayload, TResult> = {
      id: `job_${this.seq}`,
      seq: this.seq,
      kind: input.kind,
      priority: input.priority ?? "normal",
      status: "queued",
      ownerId: input.ownerId ?? null,
      payload: input.payload,
      result: null,
      error: null,
      cancelReason: null,
      idempotencyKey,
      createdAt: ts,
      updatedAt: ts,
      startedAt: null,
      finishedAt: null,
    };

    this.jobs.set(record.id, record);
    if (idempotencyKey) {
      this.byIdempotencyKey.set(idempotencyKey, record.id);
    }

    return { ...record };
  }

  getStatus(id: string): AsyncJobRecord<TPayload, TResult> | null {
    const record = this.jobs.get(id);
    return record ? { ...record } : null;
  }

  /**
   * Lists jobs sorted by priority (`high > normal > low`), then FIFO enqueue order.
   */
  list(filter?: {
    status?: AsyncJobStatus;
    kind?: AsyncJobKind;
    ownerId?: string;
  }): AsyncJobRecord<TPayload, TResult>[] {
    const matches: AsyncJobRecord<TPayload, TResult>[] = [];
    for (const job of this.jobs.values()) {
      if (filter?.status !== undefined && job.status !== filter.status) continue;
      if (filter?.kind !== undefined && job.kind !== filter.kind) continue;
      if (filter?.ownerId !== undefined && job.ownerId !== filter.ownerId) continue;
      matches.push({ ...job });
    }

    matches.sort((a, b) => {
      const rankDiff =
        ASYNC_JOB_PRIORITY_RANK[a.priority] - ASYNC_JOB_PRIORITY_RANK[b.priority];
      if (rankDiff !== 0) return rankDiff;
      return a.seq - b.seq;
    });

    return matches;
  }

  /**
   * Transitions the highest-priority queued job to `running` and returns it.
   */
  dequeueNext(now = Date.now()): AsyncJobRecord<TPayload, TResult> | null {
    let best: AsyncJobRecord<TPayload, TResult> | null = null;
    for (const job of this.jobs.values()) {
      if (job.status !== "queued") continue;
      if (!best) {
        best = job;
        continue;
      }
      const rankDiff =
        ASYNC_JOB_PRIORITY_RANK[job.priority] - ASYNC_JOB_PRIORITY_RANK[best.priority];
      if (rankDiff < 0 || (rankDiff === 0 && job.seq < best.seq)) {
        best = job;
      }
    }

    if (!best) return null;
    const ts = new Date(now).toISOString();
    best.status = "running";
    best.startedAt = ts;
    best.updatedAt = ts;
    return { ...best };
  }

  complete(
    id: string,
    result: TResult,
    now = Date.now()
  ): AsyncJobRecord<TPayload, TResult> | null {
    const job = this.jobs.get(id);
    if (!job || TERMINAL_JOB_STATUSES.has(job.status)) return null;
    const ts = new Date(now).toISOString();
    job.status = "succeeded";
    job.result = result;
    job.updatedAt = ts;
    job.finishedAt = ts;
    return { ...job };
  }

  fail(
    id: string,
    errorMessage: string,
    now = Date.now()
  ): AsyncJobRecord<TPayload, TResult> | null {
    const job = this.jobs.get(id);
    if (!job || TERMINAL_JOB_STATUSES.has(job.status)) return null;
    const ts = new Date(now).toISOString();
    job.status = "failed";
    job.error = errorMessage;
    job.updatedAt = ts;
    job.finishedAt = ts;
    return { ...job };
  }

  cancel(
    id: string,
    reason = "cancelled_by_caller",
    now = Date.now()
  ): CancelAsyncJobResult<TPayload, TResult> {
    const job = this.jobs.get(id);
    if (!job) {
      return { ok: false, reason: "not_found" };
    }
    if (TERMINAL_JOB_STATUSES.has(job.status)) {
      return { ok: false, reason: "already_terminal", job: { ...job } };
    }
    const ts = new Date(now).toISOString();
    job.status = "cancelled";
    job.cancelReason = reason;
    job.updatedAt = ts;
    job.finishedAt = ts;
    return { ok: true, job: { ...job } };
  }

  get size(): number {
    return this.jobs.size;
  }
}

/* -------------------------------------------------------------------------- */
/*  Daily Quota Tracker (PRJ-4829)                                            */
/* -------------------------------------------------------------------------- */

export type QuotaResource = "renders" | "aiCalls";

export interface DailyQuotaLimits {
  renders: number;
  aiCalls: number;
}

export interface DailyQuotaResourceUsage {
  used: number;
  limit: number;
  remaining: number;
}

export interface DailyQuotaConsumeResult {
  allowed: boolean;
  apiKeyId: string;
  resource: QuotaResource;
  day: string;
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  retryAfterSeconds: number;
}

export interface DailyQuotaSnapshot {
  apiKeyId: string;
  day: string;
  resetAt: string;
  renders: DailyQuotaResourceUsage;
  aiCalls: DailyQuotaResourceUsage;
}

export const DEFAULT_DAILY_QUOTA_LIMITS: DailyQuotaLimits = {
  renders: 250,
  aiCalls: 50,
};

function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function nextUtcMidnightMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

/**
 * Tracks per-API-key daily `renders` and `aiCalls` quotas with UTC day rollover
 * and usage snapshots (PRJ-4829).
 */
export class DailyQuotaTracker {
  private readonly defaultLimits: DailyQuotaLimits;
  private readonly overrides = new Map<string, Partial<DailyQuotaLimits>>();
  private readonly counters = new Map<string, { renders: number; aiCalls: number }>();

  constructor(defaultLimits: Partial<DailyQuotaLimits> = {}) {
    this.defaultLimits = {
      renders: Math.max(0, Math.floor(defaultLimits.renders ?? DEFAULT_DAILY_QUOTA_LIMITS.renders)),
      aiCalls: Math.max(0, Math.floor(defaultLimits.aiCalls ?? DEFAULT_DAILY_QUOTA_LIMITS.aiCalls)),
    };
  }

  private bucketKey(apiKeyId: string, day: string): string {
    return `${apiKeyId}::${day}`;
  }

  private resolveLimits(apiKeyId: string): DailyQuotaLimits {
    const custom = this.overrides.get(apiKeyId);
    return {
      renders: custom?.renders ?? this.defaultLimits.renders,
      aiCalls: custom?.aiCalls ?? this.defaultLimits.aiCalls,
    };
  }

  setLimits(apiKeyId: string, limits: Partial<DailyQuotaLimits>): void {
    const existing = this.overrides.get(apiKeyId) ?? {};
    const next: Partial<DailyQuotaLimits> = { ...existing };
    if (limits.renders !== undefined) {
      next.renders = Math.max(0, Math.floor(limits.renders));
    }
    if (limits.aiCalls !== undefined) {
      next.aiCalls = Math.max(0, Math.floor(limits.aiCalls));
    }
    this.overrides.set(apiKeyId, next);
  }

  consume(
    apiKeyId: string,
    resource: QuotaResource,
    amount = 1,
    now = Date.now()
  ): DailyQuotaConsumeResult {
    const day = utcDayKey(now);
    const resetMs = nextUtcMidnightMs(now);
    const resetAt = new Date(resetMs).toISOString();
    const key = this.bucketKey(apiKeyId, day);
    const limits = this.resolveLimits(apiKeyId);
    const limit = limits[resource];
    const safeAmount = Math.max(0, Math.floor(amount));

    let entry = this.counters.get(key);
    if (!entry) {
      entry = { renders: 0, aiCalls: 0 };
      this.counters.set(key, entry);
    }

    const current = entry[resource];
    if (current + safeAmount > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));
      return {
        allowed: false,
        apiKeyId,
        resource,
        day,
        used: current,
        limit,
        remaining: Math.max(0, limit - current),
        resetAt,
        retryAfterSeconds,
      };
    }

    entry[resource] = current + safeAmount;
    const used = entry[resource];
    return {
      allowed: true,
      apiKeyId,
      resource,
      day,
      used,
      limit,
      remaining: Math.max(0, limit - used),
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  getUsage(apiKeyId: string, now = Date.now()): DailyQuotaSnapshot {
    const day = utcDayKey(now);
    const resetMs = nextUtcMidnightMs(now);
    const limits = this.resolveLimits(apiKeyId);
    const entry = this.counters.get(this.bucketKey(apiKeyId, day)) ?? {
      renders: 0,
      aiCalls: 0,
    };

    return {
      apiKeyId,
      day,
      resetAt: new Date(resetMs).toISOString(),
      renders: {
        used: entry.renders,
        limit: limits.renders,
        remaining: Math.max(0, limits.renders - entry.renders),
      },
      aiCalls: {
        used: entry.aiCalls,
        limit: limits.aiCalls,
        remaining: Math.max(0, limits.aiCalls - entry.aiCalls),
      },
    };
  }

  reset(apiKeyId: string, day?: string): void {
    if (day) {
      this.counters.delete(this.bucketKey(apiKeyId, day));
      return;
    }
    const prefix = `${apiKeyId}::`;
    for (const key of this.counters.keys()) {
      if (key.startsWith(prefix)) {
        this.counters.delete(key);
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Auth Diagnostics for GET /me (PRJ-4805)                                   */
/* -------------------------------------------------------------------------- */

export type AuthDiagnosticReason =
  | "missing_credentials"
  | "malformed_header"
  | "invalid_token"
  | "expired_key"
  | "revoked_key"
  | "missing_scope"
  | "account_suspended"
  | "forbidden";

export interface AuthDiagnosticsInput {
  status: 401 | 403;
  reason: AuthDiagnosticReason;
  endpoint?: string;
  requiredScopes?: readonly string[];
  providedScopes?: readonly string[];
  keyPrefix?: string | null;
  expiresAt?: string | null;
  requestId?: string;
  timestamp?: string;
}

export interface AuthDiagnosticsPayload {
  ok: false;
  authenticated: false;
  status: 401 | 403;
  code: AuthDiagnosticReason;
  endpoint: string;
  message: string;
  fix: string;
  missingScopes: string[];
  providedScopes: string[];
  keyPrefix: string | null;
  expiresAt: string | null;
  headersHint: string;
  docsUrl: string;
  meta: EnvelopeMeta;
}

const AUTH_DIAGNOSTIC_COPY: Record<
  AuthDiagnosticReason,
  { message: string; fix: string }
> = {
  missing_credentials: {
    message: "No session cookie or Authorization Bearer meme_* API key was supplied.",
    fix: "Sign in via POST /api/v1/auth/login or pass header Authorization: Bearer meme_<key>.",
  },
  malformed_header: {
    message: "Authorization header does not match the expected Bearer scheme.",
    fix: "Format the header strictly as 'Authorization: Bearer meme_<token>' with no extra quotes or whitespace.",
  },
  invalid_token: {
    message: "The supplied session cookie or API key was not recognized.",
    fix: "Mint a fresh key via POST /api/v1/auth/api-keys or re-authenticate via POST /api/v1/auth/login.",
  },
  expired_key: {
    message: "The API key has passed its expiration timestamp.",
    fix: "Create a new API key via POST /api/v1/auth/api-keys and update your client secret.",
  },
  revoked_key: {
    message: "The API key has been revoked and can no longer authenticate requests.",
    fix: "Provision a replacement API key via POST /api/v1/auth/api-keys.",
  },
  missing_scope: {
    message: "The authenticated API key lacks one or more required scopes.",
    fix: "Mint or rotate an API key that includes every scope listed in missingScopes.",
  },
  account_suspended: {
    message: "The account associated with these credentials is suspended.",
    fix: "Contact support or review moderation status before retrying.",
  },
  forbidden: {
    message: "Caller does not have permission to access this resource.",
    fix: "Verify resource ownership or use an authorized admin session/API key.",
  },
};

/**
 * Masks any accidentally supplied raw key value down to a safe prefix (`meme_xxxx...`).
 */
function sanitizeKeyPrefix(prefix?: string | null): string | null {
  if (!prefix) return null;
  const trimmed = prefix.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > 12 ? `${trimmed.slice(0, 12)}...` : trimmed;
}

/**
 * Produces a safe, actionable 401/403 diagnostic payload for `GET /me` (PRJ-4805).
 * Never exposes raw tokens, cookies, or key hashes.
 */
export function buildAuthDiagnostics(input: AuthDiagnosticsInput): AuthDiagnosticsPayload {
  const required = [...new Set(input.requiredScopes ?? [])];
  const provided = [...new Set(input.providedScopes ?? [])];
  const hasWildcard = provided.includes("*");
  const missingScopes = hasWildcard
    ? []
    : required.filter((scope) => !provided.includes(scope));

  const copy = AUTH_DIAGNOSTIC_COPY[input.reason];
  const fix =
    input.reason === "missing_scope" && missingScopes.length > 0
      ? `Mint or rotate an API key with required scopes: ${missingScopes.join(", ")}.`
      : copy.fix;

  return {
    ok: false,
    authenticated: false,
    status: input.status,
    code: input.reason,
    endpoint: input.endpoint ?? "/api/v1/auth/me",
    message: copy.message,
    fix,
    missingScopes,
    providedScopes: provided,
    keyPrefix: sanitizeKeyPrefix(input.keyPrefix),
    expiresAt: input.expiresAt ?? null,
    headersHint: "Authorization: Bearer meme_<key> OR HttpOnly session cookie",
    docsUrl: "/docs/developers/API_AND_ERROR_CATALOGUE.md#minting-a-scoped-agent-api-key",
    meta: buildMeta({
      requestId: input.requestId,
      timestamp: input.timestamp,
    }),
  };
}

/* -------------------------------------------------------------------------- */
/*  Bulk Operation Validator (PRJ-4784)                                       */
/* -------------------------------------------------------------------------- */

export const MAX_BULK_ITEMS = 50;

export type BulkOperationType = "multi_get" | "delete" | "tag" | "visibility";

export type MemeVisibility = "public" | "unlisted" | "private";

const VALID_BULK_OPERATIONS = new Set<BulkOperationType>([
  "multi_get",
  "delete",
  "tag",
  "visibility",
]);

const VALID_VISIBILITIES = new Set<MemeVisibility>([
  "public",
  "unlisted",
  "private",
]);

export interface BulkOperationInput {
  operation: string;
  ids: unknown;
  tags?: unknown;
  visibility?: unknown;
  maxItems?: number;
}

export interface BulkValidationIssue {
  field: string;
  message: string;
}

export interface BulkValidationSuccess {
  ok: true;
  operation: BulkOperationType;
  normalizedIds: string[];
  count: number;
  duplicateCount: number;
  maxItems: number;
  tags?: string[];
  visibility?: MemeVisibility;
}

export interface BulkValidationFailure {
  ok: false;
  code:
    | "invalid_operation"
    | "invalid_ids"
    | "empty_batch"
    | "batch_limit_exceeded"
    | "invalid_params";
  error: string;
  maxItems: number;
  receivedCount: number;
  issues: BulkValidationIssue[];
}

export type BulkValidationResult = BulkValidationSuccess | BulkValidationFailure;

const BULK_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

/**
 * Validates bounded bulk operations (`multi_get`, `delete`, `tag`, `visibility`)
 * capped at `MAX_BULK_ITEMS` (50) items (PRJ-4784).
 */
export function validateBulkOperation(input: BulkOperationInput): BulkValidationResult {
  const maxItems = Math.min(
    MAX_BULK_ITEMS,
    Math.max(1, Math.floor(input.maxItems ?? MAX_BULK_ITEMS))
  );
  const issues: BulkValidationIssue[] = [];

  if (!VALID_BULK_OPERATIONS.has(input.operation as BulkOperationType)) {
    return {
      ok: false,
      code: "invalid_operation",
      error: `Unsupported bulk operation "${input.operation}". Allowed: multi_get, delete, tag, visibility.`,
      maxItems,
      receivedCount: Array.isArray(input.ids) ? input.ids.length : 0,
      issues: [{ field: "operation", message: "Must be one of multi_get, delete, tag, visibility." }],
    };
  }

  const operation = input.operation as BulkOperationType;

  if (!Array.isArray(input.ids)) {
    return {
      ok: false,
      code: "invalid_ids",
      error: "Field 'ids' must be an array of string identifiers.",
      maxItems,
      receivedCount: 0,
      issues: [{ field: "ids", message: "Expected an array of IDs/slugs." }],
    };
  }

  const receivedCount = input.ids.length;
  if (receivedCount === 0) {
    return {
      ok: false,
      code: "empty_batch",
      error: "Bulk operation requires at least 1 item.",
      maxItems,
      receivedCount: 0,
      issues: [{ field: "ids", message: "Array must contain at least 1 item." }],
    };
  }

  if (receivedCount > maxItems) {
    return {
      ok: false,
      code: "batch_limit_exceeded",
      error: `Bulk operation exceeded the maximum of ${maxItems} items (received ${receivedCount}).`,
      maxItems,
      receivedCount,
      issues: [
        {
          field: "ids",
          message: `Maximum ${maxItems} items allowed per request; split into smaller batches.`,
        },
      ],
    };
  }

  const seen = new Set<string>();
  const normalizedIds: string[] = [];
  let duplicateCount = 0;

  input.ids.forEach((rawId, idx) => {
    if (typeof rawId !== "string") {
      issues.push({ field: `ids[${idx}]`, message: "ID must be a string." });
      return;
    }
    const trimmed = rawId.trim();
    if (!BULK_ID_PATTERN.test(trimmed)) {
      issues.push({
        field: `ids[${idx}]`,
        message: `Invalid identifier "${trimmed}". Use alphanumeric characters, '.', '_', ':', or '-' (max 128 chars).`,
      });
      return;
    }
    if (seen.has(trimmed)) {
      duplicateCount += 1;
      return;
    }
    seen.add(trimmed);
    normalizedIds.push(trimmed);
  });

  if (issues.length > 0) {
    return {
      ok: false,
      code: "invalid_ids",
      error: "One or more bulk item identifiers are invalid.",
      maxItems,
      receivedCount,
      issues,
    };
  }

  let normalizedTags: string[] | undefined;
  if (operation === "tag") {
    if (!Array.isArray(input.tags) || input.tags.length === 0) {
      issues.push({
        field: "tags",
        message: "Bulk tag operation requires a non-empty 'tags' array.",
      });
    } else if (input.tags.length > 20) {
      issues.push({
        field: "tags",
        message: "Bulk tag operation supports at most 20 tags.",
      });
    } else {
      const tagSet = new Set<string>();
      input.tags.forEach((tag, idx) => {
        if (typeof tag !== "string" || tag.trim().length === 0 || tag.trim().length > 40) {
          issues.push({
            field: `tags[${idx}]`,
            message: "Each tag must be a non-empty string up to 40 characters.",
          });
          return;
        }
        tagSet.add(tag.trim().toLowerCase());
      });
      normalizedTags = [...tagSet];
    }
  }

  let normalizedVisibility: MemeVisibility | undefined;
  if (operation === "visibility") {
    if (
      typeof input.visibility !== "string" ||
      !VALID_VISIBILITIES.has(input.visibility as MemeVisibility)
    ) {
      issues.push({
        field: "visibility",
        message: "Must be one of 'public', 'unlisted', or 'private'.",
      });
    } else {
      normalizedVisibility = input.visibility as MemeVisibility;
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      code: "invalid_params",
      error: `Invalid parameters for bulk operation "${operation}".`,
      maxItems,
      receivedCount,
      issues,
    };
  }

  const success: BulkValidationSuccess = {
    ok: true,
    operation,
    normalizedIds,
    count: normalizedIds.length,
    duplicateCount,
    maxItems,
  };
  if (normalizedTags !== undefined) success.tags = normalizedTags;
  if (normalizedVisibility !== undefined) success.visibility = normalizedVisibility;
  return success;
}

/* -------------------------------------------------------------------------- */
/*  Observability Snapshot Builder (PRJ-4832)                                 */
/* -------------------------------------------------------------------------- */

export interface ObservabilitySample {
  latencyMs: number;
  status: number;
  route?: string;
}

export interface ObservabilitySnapshotInput {
  samples: readonly ObservabilitySample[];
  windowLabel?: string;
  quotaHitRatePct?: number;
  generatedAt?: string;
}

export interface ObservabilityAlert {
  metric: "error_rate" | "p95_latency" | "p99_latency" | "quota_hit_rate";
  severity: "warning" | "critical";
  value: number;
  threshold: number;
  message: string;
}

export interface ObservabilitySnapshot {
  windowLabel: string;
  generatedAt: string;
  requestCount: number;
  errorCount: number;
  errorRate: number;
  errorRatePct: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  alertStatus: "ok" | "warning" | "critical";
  alertSeverity: AlertSeverity;
  alerts: ObservabilityAlert[];
  statusBreakdown: Record<string, number>;
  signals: GoldenSignalsResult;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Computes request count, p50/p95/p99 latency, error rate, status breakdown,
 * and alert status for REST v1 observability (PRJ-4832).
 */
export function buildObservabilitySnapshot(
  input: ObservabilitySnapshotInput
): ObservabilitySnapshot {
  const windowLabel = input.windowLabel?.trim() || "last_5m";
  const generatedAt = nowIso(input.generatedAt);
  const latencies: number[] = [];
  const statusBreakdown: Record<string, number> = {};
  let errorCount = 0;
  let latencySum = 0;

  for (const sample of input.samples) {
    const latency = Number.isFinite(sample.latencyMs) && sample.latencyMs >= 0 ? sample.latencyMs : 0;
    latencies.push(latency);
    latencySum += latency;

    const statusClass = `${Math.floor(sample.status / 100)}xx`;
    statusBreakdown[statusClass] = (statusBreakdown[statusClass] ?? 0) + 1;

    if (sample.status >= 500) {
      errorCount += 1;
    }
  }

  const requestCount = input.samples.length;
  const signals = computeGoldenSignals(latencies, requestCount, errorCount);
  const avgMs = requestCount > 0 ? round2(latencySum / requestCount) : 0;
  const errorRate = requestCount > 0 ? round4(errorCount / requestCount) : 0;
  const quotaHitRatePct =
    Number.isFinite(input.quotaHitRatePct) && (input.quotaHitRatePct ?? 0) > 0
      ? (input.quotaHitRatePct as number)
      : 0;

  const alerts: ObservabilityAlert[] = [];
  if (signals.errorRatePct >= 5) {
    alerts.push({
      metric: "error_rate",
      severity: "critical",
      value: signals.errorRatePct,
      threshold: 5,
      message: `5xx error rate ${signals.errorRatePct}% exceeded critical threshold (5%).`,
    });
  } else if (signals.errorRatePct >= 1) {
    alerts.push({
      metric: "error_rate",
      severity: "warning",
      value: signals.errorRatePct,
      threshold: 1,
      message: `5xx error rate ${signals.errorRatePct}% exceeded warning threshold (1%).`,
    });
  }

  if (signals.p95Ms >= 2000) {
    alerts.push({
      metric: "p95_latency",
      severity: "critical",
      value: signals.p95Ms,
      threshold: 2000,
      message: `p95 latency ${signals.p95Ms}ms exceeded critical threshold (2000ms).`,
    });
  } else if (signals.p95Ms >= 800) {
    alerts.push({
      metric: "p95_latency",
      severity: "warning",
      value: signals.p95Ms,
      threshold: 800,
      message: `p95 latency ${signals.p95Ms}ms exceeded warning threshold (800ms).`,
    });
  }

  if (signals.p99Ms >= 5000) {
    alerts.push({
      metric: "p99_latency",
      severity: "critical",
      value: signals.p99Ms,
      threshold: 5000,
      message: `p99 latency ${signals.p99Ms}ms exceeded critical threshold (5000ms).`,
    });
  } else if (signals.p99Ms >= 2000) {
    alerts.push({
      metric: "p99_latency",
      severity: "warning",
      value: signals.p99Ms,
      threshold: 2000,
      message: `p99 latency ${signals.p99Ms}ms exceeded warning threshold (2000ms).`,
    });
  }

  if (quotaHitRatePct >= 80) {
    alerts.push({
      metric: "quota_hit_rate",
      severity: "warning",
      value: round2(quotaHitRatePct),
      threshold: 80,
      message: `Quota hit rate ${round2(quotaHitRatePct)}% exceeded warning threshold (80%).`,
    });
  }

  const alertStatus: "ok" | "warning" | "critical" =
    signals.status === "critical"
      ? "critical"
      : signals.status === "degraded" || alerts.some((a) => a.severity === "warning")
        ? "warning"
        : "ok";

  const alertSeverity = routeAlertSeverity({
    errorRatePct: signals.errorRatePct,
    p95Ms: signals.p95Ms,
    quotaHitRatePct,
  });

  return {
    windowLabel,
    generatedAt,
    requestCount,
    errorCount,
    errorRate,
    errorRatePct: signals.errorRatePct,
    avgMs,
    p50Ms: signals.p50Ms,
    p95Ms: signals.p95Ms,
    p99Ms: signals.p99Ms,
    alertStatus,
    alertSeverity,
    alerts,
    statusBreakdown,
    signals,
  };
}

/* -------------------------------------------------------------------------- */
/*  REST Endpoint Catalog (PRJ-4770..4784, PRJ-4805, 4807, 4827..4832)        */
/* -------------------------------------------------------------------------- */

export type RestEndpointDomain =
  | "templates"
  | "create"
  | "render"
  | "one_shot_render"
  | "crud"
  | "uploads"
  | "custom_templates"
  | "ai_captions"
  | "gallery"
  | "social"
  | "collections"
  | "share"
  | "bulk"
  | "async_jobs"
  | "auth"
  | "observability";

export type RestEndpointStatus = "live" | "contract_helper";

export type RestAuthMode =
  | "public"
  | "optional"
  | "session_or_key"
  | "admin";

export interface RestEndpointSpec {
  id: string;
  domain: RestEndpointDomain;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  status: RestEndpointStatus;
  auth: RestAuthMode;
  scopes: readonly string[];
  rateLimitBucket: RateLimitBucket;
  idempotent: boolean;
  supportsEtag: boolean;
  tickets: readonly string[];
}

export const REST_ENDPOINT_CATALOG: readonly RestEndpointSpec[] = [
  // Templates (PRJ-4770, PRJ-4771)
  {
    id: "templates.list",
    domain: "templates",
    method: "GET",
    path: "/api/v1/templates",
    summary: "List and search starter meme templates by category or keyword.",
    status: "live",
    auth: "public",
    scopes: ["templates:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4770", "PRJ-4771"],
  },
  {
    id: "templates.get",
    domain: "templates",
    method: "GET",
    path: "/api/v1/templates/:id",
    summary: "Retrieve a single template definition with slot metadata.",
    status: "live",
    auth: "public",
    scopes: ["templates:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4771"],
  },

  // Create & Validate (PRJ-4772)
  {
    id: "memes.validate",
    domain: "create",
    method: "POST",
    path: "/api/v1/memes/validate",
    summary: "Validate a MemeDocument v1 payload before persisting or rendering.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4772"],
  },
  {
    id: "memes.create",
    domain: "create",
    method: "POST",
    path: "/api/v1/memes",
    summary: "Create and persist a meme document in D1.",
    status: "live",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4772"],
  },
  {
    id: "posts.create",
    domain: "create",
    method: "POST",
    path: "/api/v1/posts",
    summary: "Create a structured social post meme package.",
    status: "live",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4772"],
  },

  // Render (PRJ-4773)
  {
    id: "posts.render",
    domain: "render",
    method: "POST",
    path: "/api/v1/posts/render",
    summary: "Render a post format specification to SVG/PNG server-side.",
    status: "live",
    auth: "public",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4773"],
  },
  {
    id: "memes.render",
    domain: "render",
    method: "POST",
    path: "/api/v1/memes/:slug/render",
    summary: "Re-render an existing meme document to PNG/WebP and refresh CDN media.",
    status: "contract_helper",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4773", "PRJ-4830"],
  },

  // One-shot Render (PRJ-4774)
  {
    id: "render.one_shot",
    domain: "one_shot_render",
    method: "POST",
    path: "/api/v1/render",
    summary: "Stateless one-shot render from templateId and text lines to image bytes or URL.",
    status: "contract_helper",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4774"],
  },

  // CRUD (PRJ-4775)
  {
    id: "memes.list",
    domain: "crud",
    method: "GET",
    path: "/api/v1/memes",
    summary: "List persisted memes with pagination.",
    status: "live",
    auth: "public",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4775", "PRJ-4780"],
  },
  {
    id: "memes.get",
    domain: "crud",
    method: "GET",
    path: "/api/v1/memes/:slug",
    summary: "Fetch a single meme document and metadata by slug.",
    status: "live",
    auth: "public",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4775"],
  },
  {
    id: "memes.update",
    domain: "crud",
    method: "PATCH",
    path: "/api/v1/memes/:slug",
    summary: "Update mutable fields (caption, tags, visibility) on an owned meme.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4775"],
  },
  {
    id: "memes.delete",
    domain: "crud",
    method: "DELETE",
    path: "/api/v1/memes/:slug",
    summary: "Delete an owned meme and associated metadata.",
    status: "live",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4775"],
  },

  // Uploads (PRJ-4776)
  {
    id: "memes.upload_image",
    domain: "uploads",
    method: "PUT",
    path: "/api/v1/memes/:slug/image",
    summary: "Upload rendered PNG/JPEG/WebP image bytes (max 8 MB) to R2.",
    status: "live",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4776"],
  },
  {
    id: "uploads.create",
    domain: "uploads",
    method: "POST",
    path: "/api/v1/uploads",
    summary: "Validate and store standalone user image uploads for custom templates.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4776"],
  },
  {
    id: "cdn.get",
    domain: "uploads",
    method: "GET",
    path: "/cdn/*",
    summary: "Serve cached meme image assets from R2.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4776", "PRJ-4828"],
  },

  // Custom Templates & Requests (PRJ-4777)
  {
    id: "template_requests.list",
    domain: "custom_templates",
    method: "GET",
    path: "/api/v1/template-requests",
    summary: "List community template requests ranked by votes.",
    status: "live",
    auth: "public",
    scopes: ["templates:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4777"],
  },
  {
    id: "template_requests.create",
    domain: "custom_templates",
    method: "POST",
    path: "/api/v1/template-requests",
    summary: "Submit a new community template request.",
    status: "live",
    auth: "optional",
    scopes: ["templates:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4777"],
  },
  {
    id: "template_requests.vote",
    domain: "custom_templates",
    method: "POST",
    path: "/api/v1/template-requests/:id/vote",
    summary: "Upvote an existing template request.",
    status: "live",
    auth: "optional",
    scopes: ["templates:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4777"],
  },
  {
    id: "custom_templates.create",
    domain: "custom_templates",
    method: "POST",
    path: "/api/v1/templates/custom",
    summary: "Register a user-owned custom template with text box coordinates.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["templates:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4777"],
  },
  {
    id: "custom_templates.delete",
    domain: "custom_templates",
    method: "DELETE",
    path: "/api/v1/templates/custom/:id",
    summary: "Remove an owned custom template.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["templates:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4777"],
  },

  // AI Captions & Rewrite (PRJ-4778, PRJ-4779)
  {
    id: "captions.check",
    domain: "ai_captions",
    method: "POST",
    path: "/api/v1/captions/check",
    summary: "Validate captions against safety and no-personal-names guardrails.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4778"],
  },
  {
    id: "captions.generate_lore",
    domain: "ai_captions",
    method: "POST",
    path: "/api/v1/captions/generate-lore",
    summary: "Generate a deterministic $0 long-form lore caption.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "render",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4778"],
  },
  {
    id: "ai.estimate",
    domain: "ai_captions",
    method: "POST",
    path: "/api/v1/ai/estimate",
    summary: "Estimate token/USD cost for an AI generation request before execution.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4779"],
  },
  {
    id: "ai.generate",
    domain: "ai_captions",
    method: "POST",
    path: "/api/v1/ai/generate",
    summary: "Run AI generation gated by the $0 default spend cap and approvalConfirmed.",
    status: "live",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4779", "PRJ-4829"],
  },
  {
    id: "ai.rewrite",
    domain: "ai_captions",
    method: "POST",
    path: "/api/v1/ai/rewrite",
    summary: "Rewrite meme caption lines by tone/length under daily quota and cap controls.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4779", "PRJ-4829"],
  },

  // Gallery (PRJ-4780)
  {
    id: "gallery.list",
    domain: "gallery",
    method: "GET",
    path: "/api/v1/gallery",
    summary: "Cursor-paginated public meme gallery with template and sort filters.",
    status: "contract_helper",
    auth: "public",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4780"],
  },

  // Social & Moderation (PRJ-4781)
  {
    id: "social.reactions",
    domain: "social",
    method: "POST",
    path: "/api/v1/memes/:slug/reactions",
    summary: "Toggle like/upvote/bookmark reactions on a public meme.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4781"],
  },
  {
    id: "social.remix",
    domain: "social",
    method: "POST",
    path: "/api/v1/memes/:slug/remix",
    summary: "Fork an existing public meme into a new attributed remix document.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4781"],
  },
  {
    id: "moderation.report_create",
    domain: "social",
    method: "POST",
    path: "/api/v1/moderation/reports",
    summary: "Submit a content safety or abuse report.",
    status: "live",
    auth: "optional",
    scopes: [],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4781"],
  },
  {
    id: "moderation.report_list",
    domain: "social",
    method: "GET",
    path: "/api/v1/moderation/reports",
    summary: "List moderation reports (admin only).",
    status: "live",
    auth: "admin",
    scopes: ["admin:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4781"],
  },

  // Collections (PRJ-4782)
  {
    id: "collections.list",
    domain: "collections",
    method: "GET",
    path: "/api/v1/collections",
    summary: "List meme collections owned by the caller or shared publicly.",
    status: "contract_helper",
    auth: "optional",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4782"],
  },
  {
    id: "collections.create",
    domain: "collections",
    method: "POST",
    path: "/api/v1/collections",
    summary: "Create a named collection of meme IDs.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4782"],
  },
  {
    id: "collections.update_items",
    domain: "collections",
    method: "PATCH",
    path: "/api/v1/collections/:id/items",
    summary: "Add or remove meme references within a collection.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4782"],
  },

  // Share & Embeds (PRJ-4783)
  {
    id: "share.page",
    domain: "share",
    method: "GET",
    path: "/m/:slug",
    summary: "Public HTML share page with OpenGraph and Twitter card metadata.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4783"],
  },
  {
    id: "share.oembed",
    domain: "share",
    method: "GET",
    path: "/api/v1/oembed",
    summary: "Return oEmbed JSON metadata for a meme share URL.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4783"],
  },
  {
    id: "share.link_create",
    domain: "share",
    method: "POST",
    path: "/api/v1/memes/:slug/share",
    summary: "Generate a share payload with canonical URL, oEmbed link, and visibility.",
    status: "contract_helper",
    auth: "optional",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4783"],
  },

  // Bulk (PRJ-4784)
  {
    id: "memes.bulk",
    domain: "bulk",
    method: "POST",
    path: "/api/v1/memes/bulk",
    summary: "Bounded bulk multi_get, delete, tag, or visibility mutation (max 50 items).",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:read", "memes:write"],
    rateLimitBucket: "write",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4784"],
  },

  // Async Jobs (PRJ-4830)
  {
    id: "jobs.create",
    domain: "async_jobs",
    method: "POST",
    path: "/api/v1/jobs",
    summary: "Enqueue a prioritized async render, batch, export, or AI caption job.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "render",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4830"],
  },
  {
    id: "jobs.get",
    domain: "async_jobs",
    method: "GET",
    path: "/api/v1/jobs/:id",
    summary: "Inspect async job status, timestamps, result, or failure detail.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4830"],
  },
  {
    id: "jobs.cancel",
    domain: "async_jobs",
    method: "DELETE",
    path: "/api/v1/jobs/:id",
    summary: "Cancel a queued or running async job.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:write"],
    rateLimitBucket: "write",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4830"],
  },

  // Auth, Identity & Quotas (PRJ-4805, PRJ-4807, PRJ-4829)
  {
    id: "auth.me",
    domain: "auth",
    method: "GET",
    path: "/api/v1/auth/me",
    summary: "Return authenticated user context (contract includes 401/403 diagnostics).",
    status: "live",
    auth: "optional",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4805", "PRJ-4807"],
  },
  {
    id: "auth.api_keys_list",
    domain: "auth",
    method: "GET",
    path: "/api/v1/auth/api-keys",
    summary: "List API key metadata (never raw key material) for the signed-in account.",
    status: "live",
    auth: "session_or_key",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4805", "PRJ-4807"],
  },
  {
    id: "auth.api_keys_create",
    domain: "auth",
    method: "POST",
    path: "/api/v1/auth/api-keys",
    summary: "Mint a scoped meme_* API key (raw secret returned once).",
    status: "live",
    auth: "session_or_key",
    scopes: [],
    rateLimitBucket: "auth",
    idempotent: false,
    supportsEtag: false,
    tickets: ["PRJ-4807"],
  },
  {
    id: "auth.api_keys_delete",
    domain: "auth",
    method: "DELETE",
    path: "/api/v1/auth/api-keys/:id",
    summary: "Revoke an owned API key.",
    status: "live",
    auth: "session_or_key",
    scopes: [],
    rateLimitBucket: "auth",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4807"],
  },
  {
    id: "usage.get",
    domain: "auth",
    method: "GET",
    path: "/api/v1/usage",
    summary: "Return per-key daily renders and AI calls quota snapshot.",
    status: "contract_helper",
    auth: "session_or_key",
    scopes: ["memes:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4829"],
  },

  // Health, Discovery & Observability (PRJ-4827, PRJ-4828, PRJ-4831, PRJ-4832)
  {
    id: "ops.health",
    domain: "observability",
    method: "GET",
    path: "/api/v1/health",
    summary: "Liveness check reporting Worker status and bindings.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4831", "PRJ-4832"],
  },
  {
    id: "ops.ready",
    domain: "observability",
    method: "GET",
    path: "/api/v1/ready",
    summary: "Readiness probe verifying D1 and R2 dependencies.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4831", "PRJ-4832"],
  },
  {
    id: "ops.stats",
    domain: "observability",
    method: "GET",
    path: "/api/v1/stats",
    summary: "Public aggregate usage counters.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4832"],
  },
  {
    id: "ops.openapi",
    domain: "observability",
    method: "GET",
    path: "/api/v1/openapi.json",
    summary: "OpenAPI specification JSON for REST v1.",
    status: "live",
    auth: "public",
    scopes: [],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: true,
    tickets: ["PRJ-4770", "PRJ-4831"],
  },
  {
    id: "ops.observability_snapshot",
    domain: "observability",
    method: "GET",
    path: "/api/v1/admin/overview",
    summary: "Admin overview combining counts, telemetry, and golden signals snapshot.",
    status: "live",
    auth: "admin",
    scopes: ["admin:read"],
    rateLimitBucket: "read",
    idempotent: true,
    supportsEtag: false,
    tickets: ["PRJ-4832"],
  },
] as const;

export function getEndpointsByDomain(domain: RestEndpointDomain): RestEndpointSpec[] {
  return REST_ENDPOINT_CATALOG.filter((entry) => entry.domain === domain);
}

export function getCatalogSummary(): {
  total: number;
  live: number;
  contractHelper: number;
  domains: Record<RestEndpointDomain, number>;
} {
  const domains = {} as Record<RestEndpointDomain, number>;
  let live = 0;
  let contractHelper = 0;

  for (const entry of REST_ENDPOINT_CATALOG) {
    domains[entry.domain] = (domains[entry.domain] ?? 0) + 1;
    if (entry.status === "live") live += 1;
    else contractHelper += 1;
  }

  return {
    total: REST_ENDPOINT_CATALOG.length,
    live,
    contractHelper,
    domains,
  };
}
