/**
 * Upload pipeline, verification anti-abuse, immutable admin audit, malware
 * scanning, quarantine state machine, private R2 signed URLs, transcoding
 * safety limits, upload consent validation, hotlink/bandwidth guards, and
 * webhook callback verification.
 *
 * Covers:
 * - PRJ-4991: Password reset / email verification anti-abuse guard
 * - PRJ-4994: Immutable searchable admin audit store with sensitive-action alerting
 * - PRJ-4998: Malware scan interface failing closed when scanner unconfigured
 * - PRJ-4999: Quarantine pipeline state machine
 * - PRJ-5000: Private R2 bucket policy & HMAC-SHA256 signed URL builder/verifier
 * - PRJ-5002: Animated GIF/WebP/video transcoding safety limits validator
 * - PRJ-5004: Upload rights/likeness/AI-disclosure consent validator
 * - PRJ-5008: Hotlink & bandwidth protection guard
 * - PRJ-5010: Webhook/callback SSRF + HMAC signature verifier (reuses ./webhooks)
 *
 * Edge-safe (Web Crypto API only, zero Node-only dependencies).
 */

import {
  signWebhookPayload,
  validateWebhookTargetUrl,
  verifyWebhookSignature,
  type VerifyWebhookSignatureResult,
  type WebhookUrlValidationResult,
} from "./webhooks";

export { signWebhookPayload, validateWebhookTargetUrl, verifyWebhookSignature };

const encoder = new TextEncoder();

const SENSITIVE_METADATA_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "apikey",
  "proxy-authorization",
  "password",
  "passwordhash",
  "password_hash",
  "token",
  "tokenhash",
  "token_hash",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
  "idtoken",
  "id_token",
  "secret",
  "clientsecret",
  "client_secret",
]);

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

function timingSafeEqualString(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256HexString(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return toHex(new Uint8Array(digest));
}

async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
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

function deepSanitizeAndFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    const copy = value.map((item) => deepSanitizeAndFreeze(item));
    return Object.freeze(copy) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Date) {
      return new Date(value.getTime()) as unknown as T;
    }
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_METADATA_KEYS.has(key.trim().toLowerCase())) {
        continue;
      }
      clean[key] = deepSanitizeAndFreeze(entry);
    }
    return Object.freeze(clean) as T;
  }
  return value;
}

function isValidEmailFormat(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.indexOf("@");
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf("@")) return false;
  const domain = normalized.slice(atIndex + 1);
  return (
    domain.length >= 3 &&
    domain.includes(".") &&
    !domain.startsWith(".") &&
    !domain.endsWith(".")
  );
}

const SAFE_OBJECT_KEY_CONTROL_RE = /[\u0000-\u001f\u007f]/;

function isValidObjectKey(key: string): boolean {
  if (typeof key !== "string" || key.length === 0) return false;
  if (SAFE_OBJECT_KEY_CONTROL_RE.test(key)) return false;
  if (key.startsWith("/") || key.includes("\\") || key.includes("..")) {
    return false;
  }
  const segments = key.split("/");
  return segments.every((seg) => seg.length > 0 && seg !== ".");
}

/* -------------------------------------------------------------------------- */
/* 1. Password Reset / Email Verification Anti-Abuse (PRJ-4991)               */
/* -------------------------------------------------------------------------- */

export type VerificationTokenKind = "password_reset" | "email_verify";

export const GENERIC_VERIFICATION_RESPONSE_MESSAGE =
  "If an account matches that email address, a verification message has been sent.";

export const DEFAULT_VERIFICATION_POLICY = {
  passwordResetTtlMs: 30 * 60 * 1000, // 30 minutes
  emailVerifyTtlMs: 24 * 60 * 60 * 1000, // 24 hours
  resendCooldownMs: 60 * 1000, // 60 seconds
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequestsPerEmailPerWindow: 3,
  maxRequestsPerIpPerWindow: 10,
  maxVerifyAttempts: 5,
} as const;

export interface VerificationAbuseGuardOptions {
  passwordResetTtlMs?: number;
  emailVerifyTtlMs?: number;
  resendCooldownMs?: number;
  windowMs?: number;
  maxRequestsPerEmailPerWindow?: number;
  maxRequestsPerIpPerWindow?: number;
  maxVerifyAttempts?: number;
}

export interface IssueVerificationTokenInput {
  kind: VerificationTokenKind;
  email: string;
  ip?: string | null;
  nowMs?: number;
}

export type IssueVerificationTokenResult =
  | {
      ok: true;
      kind: VerificationTokenKind;
      email: string;
      token: string;
      expiresAtMs: number;
      nextResendAllowedAtMs: number;
      publicMessage: string;
    }
  | {
      ok: false;
      error: "invalid_email" | "cooldown" | "email_rate_limited" | "ip_rate_limited";
      retryAfterMs: number;
      publicMessage: string;
    };

export interface VerifyVerificationTokenInput {
  kind: VerificationTokenKind;
  email: string;
  token: string;
  nowMs?: number;
}

export type VerifyVerificationTokenResult =
  | {
      ok: true;
      kind: VerificationTokenKind;
      email: string;
      issuedAtMs: number;
    }
  | {
      ok: false;
      error:
        | "invalid_input"
        | "invalid_token"
        | "expired"
        | "already_used"
        | "superseded"
        | "attempts_exceeded";
    };

interface StoredVerificationToken {
  kind: VerificationTokenKind;
  email: string;
  tokenHash: string;
  issuedAtMs: number;
  expiresAtMs: number;
  consumedAtMs: number | null;
  superseded: boolean;
  failedAttempts: number;
}

/**
 * In-memory anti-abuse guard for password reset and email verification flows.
 * Stores only SHA-256 token hashes, enforces resend cooldowns, per-email and
 * per-IP hourly quotas, single-use expiry, superseding, attempt lockouts, and
 * enumeration-safe public messages (PRJ-4991).
 */
export class InMemoryVerificationAbuseGuard {
  private readonly passwordResetTtlMs: number;
  private readonly emailVerifyTtlMs: number;
  private readonly resendCooldownMs: number;
  private readonly windowMs: number;
  private readonly maxRequestsPerEmailPerWindow: number;
  private readonly maxRequestsPerIpPerWindow: number;
  private readonly maxVerifyAttempts: number;

  private readonly byKey = new Map<string, StoredVerificationToken[]>();
  private readonly emailHistory = new Map<string, number[]>();
  private readonly ipHistory = new Map<string, number[]>();

  constructor(options: VerificationAbuseGuardOptions = {}) {
    this.passwordResetTtlMs =
      options.passwordResetTtlMs ?? DEFAULT_VERIFICATION_POLICY.passwordResetTtlMs;
    this.emailVerifyTtlMs =
      options.emailVerifyTtlMs ?? DEFAULT_VERIFICATION_POLICY.emailVerifyTtlMs;
    this.resendCooldownMs =
      options.resendCooldownMs ?? DEFAULT_VERIFICATION_POLICY.resendCooldownMs;
    this.windowMs = options.windowMs ?? DEFAULT_VERIFICATION_POLICY.windowMs;
    this.maxRequestsPerEmailPerWindow =
      options.maxRequestsPerEmailPerWindow ??
      DEFAULT_VERIFICATION_POLICY.maxRequestsPerEmailPerWindow;
    this.maxRequestsPerIpPerWindow =
      options.maxRequestsPerIpPerWindow ??
      DEFAULT_VERIFICATION_POLICY.maxRequestsPerIpPerWindow;
    this.maxVerifyAttempts =
      options.maxVerifyAttempts ?? DEFAULT_VERIFICATION_POLICY.maxVerifyAttempts;
  }

  private bucketKey(kind: VerificationTokenKind, email: string): string {
    return `${kind}:${email}`;
  }

  private pruneTimestamps(history: number[], nowMs: number): number[] {
    const cutoff = nowMs - this.windowMs;
    return history.filter((ts) => ts > cutoff);
  }

  checkCanRequest(
    input: IssueVerificationTokenInput
  ):
    | { ok: true }
    | {
        ok: false;
        error: "invalid_email" | "cooldown" | "email_rate_limited" | "ip_rate_limited";
        retryAfterMs: number;
      } {
    const email = input.email.trim().toLowerCase();
    if (!isValidEmailFormat(email)) {
      return { ok: false, error: "invalid_email", retryAfterMs: 0 };
    }

    const nowMs = input.nowMs ?? Date.now();
    const key = this.bucketKey(input.kind, email);

    const existingTokens = this.byKey.get(key) ?? [];
    const latest = existingTokens[existingTokens.length - 1];
    if (latest) {
      const nextAllowed = latest.issuedAtMs + this.resendCooldownMs;
      if (nowMs < nextAllowed) {
        return {
          ok: false,
          error: "cooldown",
          retryAfterMs: nextAllowed - nowMs,
        };
      }
    }

    const emailTs = this.pruneTimestamps(this.emailHistory.get(key) ?? [], nowMs);
    this.emailHistory.set(key, emailTs);
    if (emailTs.length >= this.maxRequestsPerEmailPerWindow) {
      const retryAfterMs = Math.max(1, emailTs[0] + this.windowMs - nowMs);
      return { ok: false, error: "email_rate_limited", retryAfterMs };
    }

    const normalizedIp = input.ip?.trim().toLowerCase();
    if (normalizedIp) {
      const ipTs = this.pruneTimestamps(this.ipHistory.get(normalizedIp) ?? [], nowMs);
      this.ipHistory.set(normalizedIp, ipTs);
      if (ipTs.length >= this.maxRequestsPerIpPerWindow) {
        const retryAfterMs = Math.max(1, ipTs[0] + this.windowMs - nowMs);
        return { ok: false, error: "ip_rate_limited", retryAfterMs };
      }
    }

    return { ok: true };
  }

  async issue(input: IssueVerificationTokenInput): Promise<IssueVerificationTokenResult> {
    const email = input.email.trim().toLowerCase();
    const nowMs = input.nowMs ?? Date.now();

    const gate = this.checkCanRequest({ ...input, email, nowMs });
    if (!gate.ok) {
      return {
        ok: false,
        error: gate.error,
        retryAfterMs: gate.retryAfterMs,
        publicMessage: GENERIC_VERIFICATION_RESPONSE_MESSAGE,
      };
    }

    const key = this.bucketKey(input.kind, email);
    const list = this.byKey.get(key) ?? [];
    for (const prev of list) {
      if (prev.consumedAtMs === null) {
        prev.superseded = true;
      }
    }

    const token = randomBase64Url(32);
    const tokenHash = await sha256HexString(token);
    const ttlMs =
      input.kind === "password_reset"
        ? this.passwordResetTtlMs
        : this.emailVerifyTtlMs;

    const record: StoredVerificationToken = {
      kind: input.kind,
      email,
      tokenHash,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      consumedAtMs: null,
      superseded: false,
      failedAttempts: 0,
    };
    list.push(record);
    this.byKey.set(key, list);

    const emailTs = this.pruneTimestamps(this.emailHistory.get(key) ?? [], nowMs);
    emailTs.push(nowMs);
    this.emailHistory.set(key, emailTs);

    const normalizedIp = input.ip?.trim().toLowerCase();
    if (normalizedIp) {
      const ipTs = this.pruneTimestamps(this.ipHistory.get(normalizedIp) ?? [], nowMs);
      ipTs.push(nowMs);
      this.ipHistory.set(normalizedIp, ipTs);
    }

    return {
      ok: true,
      kind: input.kind,
      email,
      token,
      expiresAtMs: record.expiresAtMs,
      nextResendAllowedAtMs: nowMs + this.resendCooldownMs,
      publicMessage: GENERIC_VERIFICATION_RESPONSE_MESSAGE,
    };
  }

  async verify(input: VerifyVerificationTokenInput): Promise<VerifyVerificationTokenResult> {
    const email = input.email.trim().toLowerCase();
    const rawToken = input.token.trim();
    const nowMs = input.nowMs ?? Date.now();

    if (!isValidEmailFormat(email) || !rawToken) {
      return { ok: false, error: "invalid_input" };
    }

    const key = this.bucketKey(input.kind, email);
    const list = this.byKey.get(key);
    if (!list || list.length === 0) {
      return { ok: false, error: "invalid_token" };
    }

    const candidateHash = await sha256HexString(rawToken);
    let matched: StoredVerificationToken | undefined;
    for (const entry of list) {
      if (timingSafeEqualString(candidateHash, entry.tokenHash)) {
        matched = entry;
        break;
      }
    }

    const latest = list[list.length - 1];
    if (!matched) {
      if (latest && latest.consumedAtMs === null && !latest.superseded) {
        latest.failedAttempts += 1;
        if (latest.failedAttempts >= this.maxVerifyAttempts) {
          return { ok: false, error: "attempts_exceeded" };
        }
      }
      return { ok: false, error: "invalid_token" };
    }

    if (matched.failedAttempts >= this.maxVerifyAttempts) {
      return { ok: false, error: "attempts_exceeded" };
    }
    if (matched.superseded) {
      return { ok: false, error: "superseded" };
    }
    if (matched.consumedAtMs !== null) {
      return { ok: false, error: "already_used" };
    }
    if (nowMs >= matched.expiresAtMs) {
      return { ok: false, error: "expired" };
    }

    matched.consumedAtMs = nowMs;
    return {
      ok: true,
      kind: matched.kind,
      email: matched.email,
      issuedAtMs: matched.issuedAtMs,
    };
  }

  pruneExpired(nowMs: number = Date.now()): number {
    let removed = 0;
    for (const [key, list] of this.byKey) {
      const kept = list.filter((item) => item.expiresAtMs > nowMs && item.consumedAtMs === null);
      removed += list.length - kept.length;
      if (kept.length === 0) {
        this.byKey.delete(key);
      } else {
        this.byKey.set(key, kept);
      }
    }
    for (const [key, timestamps] of this.emailHistory) {
      const kept = this.pruneTimestamps(timestamps, nowMs);
      if (kept.length === 0) this.emailHistory.delete(key);
      else this.emailHistory.set(key, kept);
    }
    for (const [ip, timestamps] of this.ipHistory) {
      const kept = this.pruneTimestamps(timestamps, nowMs);
      if (kept.length === 0) this.ipHistory.delete(ip);
      else this.ipHistory.set(ip, kept);
    }
    return removed;
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Immutable Searchable Admin Audit Store & Alerting (PRJ-4994)            */
/* -------------------------------------------------------------------------- */

export const SENSITIVE_ADMIN_ACTIONS = [
  "role.changed",
  "admin.added",
  "admin.removed",
  "mfa.disabled",
  "mfa.reset",
  "api_key.revoked_by_admin",
  "user.suspended",
  "user.deleted",
  "flag.toggled",
  "ai.spend_cap_changed",
  "quarantine.override_approved",
  "audit.export_requested",
  "webhook.secret_rotated",
  "moderation.takedown",
] as const;

const SENSITIVE_ACTION_SET = new Set<string>(SENSITIVE_ADMIN_ACTIONS);

export type AuditSeverity = "info" | "warning" | "critical";

export interface ImmutableAuditInput {
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  severity?: AuditSeverity;
  ipTruncated?: string | null;
  metadata?: Record<string, unknown>;
  timestamp?: string;
}

export interface ImmutableAuditRecord {
  readonly id: string;
  readonly sequence: number;
  readonly timestamp: string;
  readonly actorId: string;
  readonly actorRole: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly severity: AuditSeverity;
  readonly sensitive: boolean;
  readonly ipTruncated: string | null;
  readonly metadata: Readonly<Record<string, unknown>> | null;
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface AuditAlertEvent {
  readonly alertId: string;
  readonly auditId: string;
  readonly action: string;
  readonly actorId: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly severity: AuditSeverity;
  readonly timestamp: string;
  readonly summary: string;
}

export interface AuditSearchFilter {
  actorId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  severity?: AuditSeverity;
  sensitiveOnly?: boolean;
  fromMs?: number;
  toMs?: number;
  query?: string;
  limit?: number;
  offset?: number;
  order?: "desc" | "asc";
}

export interface AuditIntegrityResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSequence?: number;
  reason?: "sequence_mismatch" | "prev_hash_mismatch" | "entry_hash_mismatch";
}

export interface ImmutableAdminAuditStoreOptions {
  sensitiveActions?: Iterable<string>;
  onSensitiveAction?: (alert: AuditAlertEvent) => void;
}

const GENESIS_HASH = "0".repeat(64);

function canonicalAuditPayload(record: Omit<ImmutableAuditRecord, "entryHash">): string {
  return JSON.stringify({
    id: record.id,
    sequence: record.sequence,
    timestamp: record.timestamp,
    actorId: record.actorId,
    actorRole: record.actorRole,
    action: record.action,
    targetType: record.targetType,
    targetId: record.targetId,
    severity: record.severity,
    sensitive: record.sensitive,
    ipTruncated: record.ipTruncated,
    metadata: record.metadata,
    prevHash: record.prevHash,
  });
}

/**
 * Append-only, hash-chained, searchable admin audit store.
 * Provides no update or delete methods, strips sensitive metadata keys,
 * freezes returned records, and emits alerts on sensitive actions (PRJ-4994).
 */
export class ImmutableAdminAuditStore {
  private readonly records: ImmutableAuditRecord[] = [];
  private readonly alerts: AuditAlertEvent[] = [];
  private readonly sensitiveActions: Set<string>;
  private readonly onSensitiveAction?: (alert: AuditAlertEvent) => void;

  constructor(options: ImmutableAdminAuditStoreOptions = {}) {
    this.sensitiveActions = options.sensitiveActions
      ? new Set(Array.from(options.sensitiveActions, (a) => a.trim().toLowerCase()))
      : new Set(SENSITIVE_ACTION_SET);
    this.onSensitiveAction = options.onSensitiveAction;
  }

  async append(input: ImmutableAuditInput): Promise<ImmutableAuditRecord> {
    const actorId = input.actorId.trim();
    const actorRole = input.actorRole.trim();
    const action = input.action.trim();
    const targetType = input.targetType.trim();
    const targetId = input.targetId.trim();

    if (!actorId || !actorRole || !action || !targetType || !targetId) {
      throw new Error("Audit entry requires actorId, actorRole, action, targetType, and targetId.");
    }

    const sequence = this.records.length + 1;
    const id = `aud_${sequence}`;
    const timestamp = input.timestamp ?? new Date().toISOString();
    const sensitive = this.sensitiveActions.has(action.toLowerCase());
    const severity: AuditSeverity =
      input.severity ?? (sensitive ? "critical" : "info");
    const ipTruncated = input.ipTruncated?.trim() || null;
    const metadata = input.metadata
      ? (deepSanitizeAndFreeze(input.metadata) as Readonly<Record<string, unknown>>)
      : null;
    const prevHash =
      this.records.length === 0
        ? GENESIS_HASH
        : this.records[this.records.length - 1].entryHash;

    const unsigned: Omit<ImmutableAuditRecord, "entryHash"> = {
      id,
      sequence,
      timestamp,
      actorId,
      actorRole,
      action,
      targetType,
      targetId,
      severity,
      sensitive,
      ipTruncated,
      metadata,
      prevHash,
    };

    const entryHash = await sha256HexString(canonicalAuditPayload(unsigned));
    const frozenRecord: ImmutableAuditRecord = Object.freeze({
      ...unsigned,
      entryHash,
    });

    this.records.push(frozenRecord);

    if (sensitive || severity === "critical") {
      const alert: AuditAlertEvent = Object.freeze({
        alertId: `aud_alert_${this.alerts.length + 1}`,
        auditId: frozenRecord.id,
        action: frozenRecord.action,
        actorId: frozenRecord.actorId,
        targetType: frozenRecord.targetType,
        targetId: frozenRecord.targetId,
        severity: frozenRecord.severity,
        timestamp: frozenRecord.timestamp,
        summary: `Sensitive admin action "${frozenRecord.action}" by ${frozenRecord.actorId} on ${frozenRecord.targetType}:${frozenRecord.targetId}`,
      });
      this.alerts.push(alert);
      this.onSensitiveAction?.(alert);
    }

    return deepSanitizeAndFreeze(frozenRecord);
  }

  getById(id: string): ImmutableAuditRecord | undefined {
    const found = this.records.find((r) => r.id === id);
    return found ? deepSanitizeAndFreeze(found) : undefined;
  }

  search(filter: AuditSearchFilter = {}): ImmutableAuditRecord[] {
    const needle = filter.query?.trim().toLowerCase() ?? "";
    const filtered = this.records.filter((record) => {
      if (filter.actorId && record.actorId !== filter.actorId) return false;
      if (filter.action && record.action !== filter.action) return false;
      if (filter.targetType && record.targetType !== filter.targetType) return false;
      if (filter.targetId && record.targetId !== filter.targetId) return false;
      if (filter.severity && record.severity !== filter.severity) return false;
      if (filter.sensitiveOnly && !record.sensitive) return false;

      if (filter.fromMs !== undefined || filter.toMs !== undefined) {
        const ts = Date.parse(record.timestamp);
        if (!Number.isFinite(ts)) return false;
        if (filter.fromMs !== undefined && ts < filter.fromMs) return false;
        if (filter.toMs !== undefined && ts > filter.toMs) return false;
      }

      if (needle) {
        const haystack = [
          record.id,
          record.actorId,
          record.actorRole,
          record.action,
          record.targetType,
          record.targetId,
          record.metadata ? JSON.stringify(record.metadata) : "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }

      return true;
    });

    const ordered = filter.order === "asc" ? filtered : [...filtered].reverse();
    const offset = Math.max(0, Math.floor(filter.offset ?? 0));
    const limit =
      filter.limit === undefined ? 100 : Math.max(0, Math.floor(filter.limit));

    return ordered
      .slice(offset, offset + limit)
      .map((r) => deepSanitizeAndFreeze(r));
  }

  getAlerts(): AuditAlertEvent[] {
    return this.alerts.map((a) => Object.freeze({ ...a }));
  }

  size(): number {
    return this.records.length;
  }

  async verifyIntegrity(): Promise<AuditIntegrityResult> {
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i];
      if (record.sequence !== i + 1) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: record.sequence,
          reason: "sequence_mismatch",
        };
      }
      if (record.prevHash !== expectedPrev) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: record.sequence,
          reason: "prev_hash_mismatch",
        };
      }
      const { entryHash, ...unsigned } = record;
      const recomputed = await sha256HexString(canonicalAuditPayload(unsigned));
      if (!timingSafeEqualString(recomputed, entryHash)) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: record.sequence,
          reason: "entry_hash_mismatch",
        };
      }
      expectedPrev = entryHash;
    }

    return {
      valid: true,
      checkedCount: this.records.length,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* 3. Malware Scan Interface Failing Closed (PRJ-4998)                        */
/* -------------------------------------------------------------------------- */

export type MalwareScanVerdict =
  | "clean"
  | "infected"
  | "suspicious"
  | "error"
  | "scanner_unconfigured";

export interface MalwareScanInput {
  bytes: Uint8Array;
  sha256Hex: string;
  contentType: string;
  storageKey?: string;
}

export interface MalwareScanResult {
  ok: boolean;
  verdict: MalwareScanVerdict;
  scanner: string;
  scannedAtMs: number;
  failClosed: boolean;
  signature?: string;
  detail?: string;
}

export interface MalwareScanner {
  readonly name: string;
  scan(input: MalwareScanInput): Promise<MalwareScanResult>;
}

/**
 * Default scanner implementation that always fails closed until a real
 * antivirus/malware scanning adapter is configured (PRJ-4998).
 */
export class UnconfiguredMalwareScanner implements MalwareScanner {
  readonly name = "unconfigured";

  async scan(_input: MalwareScanInput): Promise<MalwareScanResult> {
    return {
      ok: false,
      verdict: "scanner_unconfigured",
      scanner: this.name,
      scannedAtMs: Date.now(),
      failClosed: true,
      detail: "Malware scanner is not configured; upload rejected fail-closed.",
    };
  }
}

/**
 * Runs malware scanning on an upload and guarantees fail-closed behavior:
 * missing scanner, thrown errors, or any non-"clean" verdict returns `ok: false`.
 */
export async function scanUploadFailClosed(
  input: MalwareScanInput,
  scanner?: MalwareScanner | null,
  nowMs: number = Date.now()
): Promise<MalwareScanResult> {
  if (!scanner) {
    return {
      ok: false,
      verdict: "scanner_unconfigured",
      scanner: "none",
      scannedAtMs: nowMs,
      failClosed: true,
      detail: "Malware scanner is not configured; upload rejected fail-closed.",
    };
  }

  if (
    !(input.bytes instanceof Uint8Array) ||
    input.bytes.byteLength === 0 ||
    !input.sha256Hex.trim() ||
    !input.contentType.trim()
  ) {
    return {
      ok: false,
      verdict: "error",
      scanner: scanner.name,
      scannedAtMs: nowMs,
      failClosed: true,
      detail: "Invalid scan input; failing closed.",
    };
  }

  try {
    const result = await scanner.scan(input);
    const isClean = result.ok === true && result.verdict === "clean";
    return {
      ok: isClean,
      verdict: isClean ? "clean" : result.verdict === "clean" ? "error" : result.verdict,
      scanner: result.scanner || scanner.name,
      scannedAtMs: result.scannedAtMs ?? nowMs,
      failClosed: !isClean,
      ...(result.signature ? { signature: result.signature } : {}),
      ...(result.detail ? { detail: result.detail } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      verdict: "error",
      scanner: scanner.name,
      scannedAtMs: nowMs,
      failClosed: true,
      detail: err instanceof Error ? err.message : "Malware scanner failed.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Quarantine Pipeline State Machine (PRJ-4999)                            */
/* -------------------------------------------------------------------------- */

export type QuarantineState =
  | "received"
  | "validated"
  | "scanning"
  | "clean"
  | "quarantined"
  | "rejected"
  | "published"
  | "deleted";

export const ALLOWED_QUARANTINE_TRANSITIONS: Readonly<
  Record<QuarantineState, readonly QuarantineState[]>
> = {
  received: ["validated", "rejected", "deleted"],
  validated: ["scanning", "quarantined", "rejected", "deleted"],
  scanning: ["clean", "quarantined", "rejected", "deleted"],
  clean: ["published", "quarantined", "deleted"],
  quarantined: ["scanning", "rejected", "deleted"],
  rejected: ["deleted"],
  published: ["quarantined", "deleted"],
  deleted: [],
};

export interface QuarantineTransitionHistoryEntry {
  readonly from: QuarantineState | null;
  readonly to: QuarantineState;
  readonly actor: string;
  readonly reason: string;
  readonly atMs: number;
}

export interface QuarantineItem {
  readonly id: string;
  readonly storageKey: string;
  readonly sha256Hex: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly state: QuarantineState;
  readonly publicEligible: boolean;
  readonly history: readonly QuarantineTransitionHistoryEntry[];
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CreateQuarantineItemInput {
  id: string;
  storageKey: string;
  sha256Hex: string;
  contentType: string;
  sizeBytes: number;
  actor: string;
  nowMs?: number;
}

export interface TransitionQuarantineInput {
  to: QuarantineState;
  actor: string;
  reason: string;
  scanClean?: boolean;
  nowMs?: number;
}

export type TransitionQuarantineResult =
  | { ok: true; item: QuarantineItem }
  | {
      ok: false;
      error: "invalid_input" | "invalid_transition" | "scan_not_clean";
      message: string;
    };

export function createQuarantineItem(input: CreateQuarantineItemInput): QuarantineItem {
  const nowMs = input.nowMs ?? Date.now();
  if (!input.id.trim() || !isValidObjectKey(input.storageKey)) {
    throw new Error("Invalid quarantine item id or storageKey.");
  }
  if (!input.sha256Hex.trim() || !input.contentType.trim()) {
    throw new Error("Quarantine item requires sha256Hex and contentType.");
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes < 0) {
    throw new Error("Quarantine item sizeBytes must be non-negative.");
  }
  if (!input.actor.trim()) {
    throw new Error("Quarantine item requires actor.");
  }

  const initial: QuarantineTransitionHistoryEntry = Object.freeze({
    from: null,
    to: "received",
    actor: input.actor.trim(),
    reason: "upload_received",
    atMs: nowMs,
  });

  return Object.freeze({
    id: input.id.trim(),
    storageKey: input.storageKey,
    sha256Hex: input.sha256Hex.trim().toLowerCase(),
    contentType: input.contentType.trim().toLowerCase(),
    sizeBytes: input.sizeBytes,
    state: "received",
    publicEligible: false,
    history: Object.freeze([initial]),
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  });
}

export function transitionQuarantineState(
  item: QuarantineItem,
  input: TransitionQuarantineInput
): TransitionQuarantineResult {
  const actor = input.actor.trim();
  const reason = input.reason.trim();
  const nowMs = input.nowMs ?? Date.now();

  if (!actor || !reason) {
    return {
      ok: false,
      error: "invalid_input",
      message: "Quarantine transition requires non-empty actor and reason.",
    };
  }

  const allowed = ALLOWED_QUARANTINE_TRANSITIONS[item.state];
  if (!allowed.includes(input.to)) {
    return {
      ok: false,
      error: "invalid_transition",
      message: `Cannot transition quarantine item from "${item.state}" to "${input.to}".`,
    };
  }

  if (input.to === "clean" && input.scanClean !== true) {
    return {
      ok: false,
      error: "scan_not_clean",
      message: "Transitioning to \"clean\" requires explicit scanClean=true.",
    };
  }

  if (input.to === "published" && item.state !== "clean") {
    return {
      ok: false,
      error: "invalid_transition",
      message: "Only \"clean\" uploads may transition to \"published\".",
    };
  }

  const entry: QuarantineTransitionHistoryEntry = Object.freeze({
    from: item.state,
    to: input.to,
    actor,
    reason,
    atMs: nowMs,
  });

  const next: QuarantineItem = Object.freeze({
    ...item,
    state: input.to,
    publicEligible: input.to === "published",
    history: Object.freeze([...item.history, entry]),
    updatedAtMs: nowMs,
  });

  return { ok: true, item: next };
}

export function canServeUploadPublicly(item: QuarantineItem): boolean {
  return item.state === "published" && item.publicEligible === true;
}

/* -------------------------------------------------------------------------- */
/* 5. Private R2 Bucket & HMAC Signed-URL Builder / Verifier (PRJ-5000)       */
/* -------------------------------------------------------------------------- */

export const PRIVATE_R2_POLICY = {
  publicAccessEnabled: false,
  requireSignedUrl: true,
  defaultTtlSeconds: 300,
  maxTtlSeconds: 3600,
} as const;

export interface PrivateR2BucketConfig {
  publicAccessEnabled?: boolean;
  customDomainPublic?: boolean;
}

export function assertPrivateR2BucketConfig(
  config: PrivateR2BucketConfig
): { ok: true } | { ok: false; error: "public_bucket_forbidden"; message: string } {
  if (config.publicAccessEnabled === true || config.customDomainPublic === true) {
    return {
      ok: false,
      error: "public_bucket_forbidden",
      message:
        "R2 upload buckets must remain private; public access and public custom domains are forbidden.",
    };
  }
  return { ok: true };
}

export interface SignedR2UrlBuildInput {
  baseUrl: string;
  bucketKey: string;
  secret: string;
  method?: "GET" | "HEAD";
  ttlSeconds?: number;
  maxTtlSeconds?: number;
  nowSec?: number;
  audience?: string;
  keyVersion?: string;
  allowInsecureLocalhost?: boolean;
}

export type SignedR2UrlBuildResult =
  | {
      ok: true;
      url: string;
      bucketKey: string;
      expiresAtSec: number;
      signature: string;
    }
  | {
      ok: false;
      error:
        | "invalid_secret"
        | "invalid_base_url"
        | "insecure_protocol"
        | "invalid_key"
        | "invalid_ttl";
      message: string;
    };

export interface SignedR2UrlVerifyInput {
  url: string;
  secret: string;
  method?: "GET" | "HEAD";
  nowSec?: number;
  expectedAudience?: string;
  expectedKeyVersion?: string;
  allowInsecureLocalhost?: boolean;
}

export type SignedR2UrlVerifyResult =
  | {
      ok: true;
      bucketKey: string;
      expiresAtSec: number;
      method: string;
    }
  | {
      ok: false;
      error:
        | "invalid_secret"
        | "invalid_url"
        | "insecure_protocol"
        | "invalid_key"
        | "missing_params"
        | "expired"
        | "method_mismatch"
        | "audience_mismatch"
        | "key_version_mismatch"
        | "invalid_signature";
      message: string;
    };

function isAllowedSignedUrlProtocol(parsed: URL, allowInsecureLocalhost: boolean): boolean {
  if (parsed.protocol === "https:") return true;
  if (
    allowInsecureLocalhost &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

function buildR2CanonicalString(params: {
  method: string;
  bucketKey: string;
  expiresAtSec: number;
  audience: string;
  keyVersion: string;
}): string {
  return [
    params.method.toUpperCase(),
    params.bucketKey,
    String(params.expiresAtSec),
    params.audience,
    params.keyVersion,
  ].join("\n");
}

function decodeBucketKeyFromPath(pathname: string): string | null {
  const trimmed = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  if (!trimmed) return null;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return null;
  }
}

export async function buildSignedR2Url(
  input: SignedR2UrlBuildInput
): Promise<SignedR2UrlBuildResult> {
  if (!input.secret) {
    return {
      ok: false,
      error: "invalid_secret",
      message: "Signed URL secret must be non-empty.",
    };
  }

  let base: URL;
  try {
    base = new URL(input.baseUrl);
  } catch {
    return {
      ok: false,
      error: "invalid_base_url",
      message: "Signed URL baseUrl is invalid.",
    };
  }

  if (!isAllowedSignedUrlProtocol(base, input.allowInsecureLocalhost === true)) {
    return {
      ok: false,
      error: "insecure_protocol",
      message: "Signed R2 URLs must use https:.",
    };
  }

  if (!isValidObjectKey(input.bucketKey)) {
    return {
      ok: false,
      error: "invalid_key",
      message: "R2 bucketKey is invalid or contains traversal characters.",
    };
  }

  const maxTtlSeconds = input.maxTtlSeconds ?? PRIVATE_R2_POLICY.maxTtlSeconds;
  const ttlSeconds = input.ttlSeconds ?? PRIVATE_R2_POLICY.defaultTtlSeconds;
  if (
    !Number.isFinite(ttlSeconds) ||
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds < 1 ||
    ttlSeconds > maxTtlSeconds
  ) {
    return {
      ok: false,
      error: "invalid_ttl",
      message: `ttlSeconds must be an integer between 1 and ${maxTtlSeconds}.`,
    };
  }

  const method = (input.method ?? "GET").toUpperCase();
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const expiresAtSec = nowSec + ttlSeconds;
  const audience = input.audience?.trim() ?? "";
  const keyVersion = input.keyVersion?.trim() ?? "v1";

  const canonical = buildR2CanonicalString({
    method,
    bucketKey: input.bucketKey,
    expiresAtSec,
    audience,
    keyVersion,
  });
  const signature = toHex(await hmacSha256Bytes(input.secret, canonical));

  const encodedPath = input.bucketKey.split("/").map(encodeURIComponent).join("/");
  const url = new URL(`${base.origin}/${encodedPath}`);
  url.searchParams.set("exp", String(expiresAtSec));
  url.searchParams.set("m", method);
  url.searchParams.set("kv", keyVersion);
  if (audience) {
    url.searchParams.set("aud", audience);
  }
  url.searchParams.set("sig", signature);

  return {
    ok: true,
    url: url.toString(),
    bucketKey: input.bucketKey,
    expiresAtSec,
    signature,
  };
}

export async function verifySignedR2Url(
  input: SignedR2UrlVerifyInput
): Promise<SignedR2UrlVerifyResult> {
  if (!input.secret) {
    return {
      ok: false,
      error: "invalid_secret",
      message: "Signed URL secret must be non-empty.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return {
      ok: false,
      error: "invalid_url",
      message: "Signed URL is invalid.",
    };
  }

  if (!isAllowedSignedUrlProtocol(parsed, input.allowInsecureLocalhost === true)) {
    return {
      ok: false,
      error: "insecure_protocol",
      message: "Signed R2 URL must use https:.",
    };
  }

  const bucketKey = decodeBucketKeyFromPath(parsed.pathname);
  if (!bucketKey || !isValidObjectKey(bucketKey)) {
    return {
      ok: false,
      error: "invalid_key",
      message: "Signed R2 URL object key is invalid.",
    };
  }

  const expParam = parsed.searchParams.get("exp");
  const methodParam = (parsed.searchParams.get("m") ?? "").toUpperCase();
  const keyVersionParam = parsed.searchParams.get("kv") ?? "";
  const audienceParam = parsed.searchParams.get("aud") ?? "";
  const sigParam = parsed.searchParams.get("sig") ?? "";

  if (!expParam || !/^\d+$/.test(expParam) || !methodParam || !keyVersionParam || !sigParam) {
    return {
      ok: false,
      error: "missing_params",
      message: "Signed R2 URL is missing required signature parameters.",
    };
  }

  const expiresAtSec = Number(expParam);
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAtSec) || nowSec >= expiresAtSec) {
    return {
      ok: false,
      error: "expired",
      message: "Signed R2 URL has expired.",
    };
  }

  const expectedMethod = (input.method ?? "GET").toUpperCase();
  if (methodParam !== expectedMethod) {
    return {
      ok: false,
      error: "method_mismatch",
      message: `Signed R2 URL method "${methodParam}" does not match "${expectedMethod}".`,
    };
  }

  if (
    input.expectedAudience !== undefined &&
    audienceParam !== input.expectedAudience.trim()
  ) {
    return {
      ok: false,
      error: "audience_mismatch",
      message: "Signed R2 URL audience mismatch.",
    };
  }

  if (
    input.expectedKeyVersion !== undefined &&
    keyVersionParam !== input.expectedKeyVersion.trim()
  ) {
    return {
      ok: false,
      error: "key_version_mismatch",
      message: "Signed R2 URL key version mismatch.",
    };
  }

  const providedSigBytes = fromHex(sigParam);
  if (!providedSigBytes) {
    return {
      ok: false,
      error: "invalid_signature",
      message: "Signed R2 URL signature is malformed.",
    };
  }

  const canonical = buildR2CanonicalString({
    method: methodParam,
    bucketKey,
    expiresAtSec,
    audience: audienceParam,
    keyVersion: keyVersionParam,
  });
  const expectedSigBytes = await hmacSha256Bytes(input.secret, canonical);

  if (!timingSafeEqualBytes(providedSigBytes, expectedSigBytes)) {
    return {
      ok: false,
      error: "invalid_signature",
      message: "Signed R2 URL signature verification failed.",
    };
  }

  return {
    ok: true,
    bucketKey,
    expiresAtSec,
    method: methodParam,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Animated GIF/WebP/Video Transcoding Safety Limits (PRJ-5002)            */
/* -------------------------------------------------------------------------- */

export const TRANSCODE_SAFETY_LIMITS = {
  allowedInputMimeTypes: [
    "image/gif",
    "image/webp",
    "video/mp4",
    "video/webm",
  ] as const,
  maxInputBytes: 25 * 1024 * 1024, // 25 MB
  maxOutputBytes: 15 * 1024 * 1024, // 15 MB
  maxWidth: 2048,
  maxHeight: 2048,
  maxFrames: 300,
  maxDurationMs: 15_000, // 15 s
  maxFps: 30,
  maxDecodedPixelBudget: 300 * 1280 * 720, // 276,480,000 total decoded pixels
  maxTranscodeCpuMs: 10_000, // 10 s CPU budget
  allowAudioStream: false,
} as const;

export interface TranscodeSafetyLimits {
  allowedInputMimeTypes: readonly string[];
  maxInputBytes: number;
  maxOutputBytes: number;
  maxWidth: number;
  maxHeight: number;
  maxFrames: number;
  maxDurationMs: number;
  maxFps: number;
  maxDecodedPixelBudget: number;
  maxTranscodeCpuMs: number;
  allowAudioStream: boolean;
}

export interface TranscodeMediaInput {
  mimeType: string;
  inputBytes: number;
  width: number;
  height: number;
  durationMs?: number;
  frameCount?: number;
  fps?: number;
  hasAudio?: boolean;
  estimatedCpuMs?: number;
  maxOutputBytes?: number;
}

export type TranscodeLimitError =
  | "disallowed_mime"
  | "invalid_bytes"
  | "input_bytes_exceeded"
  | "invalid_dimensions"
  | "width_exceeded"
  | "height_exceeded"
  | "invalid_duration"
  | "duration_exceeded"
  | "invalid_frames"
  | "frames_exceeded"
  | "invalid_fps"
  | "fps_exceeded"
  | "pixel_budget_exceeded"
  | "cpu_budget_exceeded"
  | "audio_not_allowed"
  | "output_bytes_exceeded";

export type TranscodeLimitValidationResult =
  | {
      ok: true;
      mimeType: string;
      estimatedFrames: number;
      decodedPixels: number;
    }
  | {
      ok: false;
      error: TranscodeLimitError;
      message: string;
    };

/**
 * Validates animated GIF, WebP, and video inputs against transcoding safety
 * caps (bytes, dimensions, frames, duration, fps, decoded pixel budget, CPU,
 * audio stripping) before invoking any decoder/transcoder (PRJ-5002).
 */
export function validateTranscodeLimits(
  input: TranscodeMediaInput,
  limits: TranscodeSafetyLimits = TRANSCODE_SAFETY_LIMITS
): TranscodeLimitValidationResult {
  const mimeType = (input.mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (!limits.allowedInputMimeTypes.includes(mimeType)) {
    return {
      ok: false,
      error: "disallowed_mime",
      message: `MIME type "${mimeType || "missing"}" is not allowed for transcoding.`,
    };
  }

  if (!Number.isFinite(input.inputBytes) || input.inputBytes <= 0) {
    return {
      ok: false,
      error: "invalid_bytes",
      message: "inputBytes must be a positive finite number.",
    };
  }
  if (input.inputBytes > limits.maxInputBytes) {
    return {
      ok: false,
      error: "input_bytes_exceeded",
      message: `inputBytes exceeds maximum limit (${limits.maxInputBytes}).`,
    };
  }

  if (
    !Number.isFinite(input.width) ||
    !Number.isFinite(input.height) ||
    input.width <= 0 ||
    input.height <= 0
  ) {
    return {
      ok: false,
      error: "invalid_dimensions",
      message: "Media width and height must be positive finite numbers.",
    };
  }
  if (input.width > limits.maxWidth) {
    return {
      ok: false,
      error: "width_exceeded",
      message: `Media width (${input.width}) exceeds maxWidth (${limits.maxWidth}).`,
    };
  }
  if (input.height > limits.maxHeight) {
    return {
      ok: false,
      error: "height_exceeded",
      message: `Media height (${input.height}) exceeds maxHeight (${limits.maxHeight}).`,
    };
  }

  if (input.durationMs !== undefined) {
    if (!Number.isFinite(input.durationMs) || input.durationMs < 0) {
      return {
        ok: false,
        error: "invalid_duration",
        message: "durationMs must be a non-negative finite number.",
      };
    }
    if (input.durationMs > limits.maxDurationMs) {
      return {
        ok: false,
        error: "duration_exceeded",
        message: `durationMs (${input.durationMs}) exceeds maxDurationMs (${limits.maxDurationMs}).`,
      };
    }
  }

  if (input.fps !== undefined) {
    if (!Number.isFinite(input.fps) || input.fps <= 0) {
      return {
        ok: false,
        error: "invalid_fps",
        message: "fps must be a positive finite number.",
      };
    }
    if (input.fps > limits.maxFps) {
      return {
        ok: false,
        error: "fps_exceeded",
        message: `fps (${input.fps}) exceeds maxFps (${limits.maxFps}).`,
      };
    }
  }

  if (input.frameCount !== undefined) {
    if (
      !Number.isFinite(input.frameCount) ||
      !Number.isInteger(input.frameCount) ||
      input.frameCount < 1
    ) {
      return {
        ok: false,
        error: "invalid_frames",
        message: "frameCount must be a positive integer.",
      };
    }
    if (input.frameCount > limits.maxFrames) {
      return {
        ok: false,
        error: "frames_exceeded",
        message: `frameCount (${input.frameCount}) exceeds maxFrames (${limits.maxFrames}).`,
      };
    }
  }

  const estimatedFrames =
    input.frameCount ??
    (input.durationMs !== undefined && input.fps !== undefined
      ? Math.max(1, Math.ceil((input.durationMs / 1000) * input.fps))
      : 1);

  if (estimatedFrames > limits.maxFrames) {
    return {
      ok: false,
      error: "frames_exceeded",
      message: `Estimated frames (${estimatedFrames}) exceeds maxFrames (${limits.maxFrames}).`,
    };
  }

  const decodedPixels = input.width * input.height * estimatedFrames;
  if (decodedPixels > limits.maxDecodedPixelBudget) {
    return {
      ok: false,
      error: "pixel_budget_exceeded",
      message: `Total decoded pixels (${decodedPixels}) exceeds maxDecodedPixelBudget (${limits.maxDecodedPixelBudget}).`,
    };
  }

  if (input.estimatedCpuMs !== undefined) {
    if (
      !Number.isFinite(input.estimatedCpuMs) ||
      input.estimatedCpuMs > limits.maxTranscodeCpuMs
    ) {
      return {
        ok: false,
        error: "cpu_budget_exceeded",
        message: `Estimated CPU time (${input.estimatedCpuMs}ms) exceeds maxTranscodeCpuMs (${limits.maxTranscodeCpuMs}ms).`,
      };
    }
  }

  if (input.hasAudio === true && !limits.allowAudioStream) {
    return {
      ok: false,
      error: "audio_not_allowed",
      message: "Audio streams are not allowed; strip audio prior to transcoding.",
    };
  }

  if (
    input.maxOutputBytes !== undefined &&
    (!Number.isFinite(input.maxOutputBytes) ||
      input.maxOutputBytes <= 0 ||
      input.maxOutputBytes > limits.maxOutputBytes)
  ) {
    return {
      ok: false,
      error: "output_bytes_exceeded",
      message: `Requested maxOutputBytes exceeds limit (${limits.maxOutputBytes}).`,
    };
  }

  return {
    ok: true,
    mimeType,
    estimatedFrames,
    decodedPixels,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. Upload Rights / Likeness / AI-Disclosure Consent Validator (PRJ-5004)   */
/* -------------------------------------------------------------------------- */

export type UploadSourceType =
  | "original"
  | "licensed"
  | "byo"
  | "ai_generated"
  | "ai_edited";

export type UploadConsentViolationCode =
  | "rights_not_confirmed"
  | "missing_license_reference"
  | "likeness_consent_required"
  | "minor_guardian_consent_required"
  | "ai_disclosure_required"
  | "missing_attestation_version";

export interface UploadConsentViolation {
  code: UploadConsentViolationCode;
  message: string;
}

export interface UploadConsentInput {
  sourceType: UploadSourceType;
  rightsConfirmed: boolean;
  licenseReference?: string | null;
  depictsIdentifiablePerson: boolean;
  likenessConsentConfirmed?: boolean;
  depictsMinor?: boolean;
  minorGuardianConsentConfirmed?: boolean;
  aiGeneratedOrEdited: boolean;
  aiDisclosureAccepted?: boolean;
  forPublicPublish?: boolean;
  attestationVersion?: string | null;
  acceptedAtMs?: number;
}

export interface UploadConsentAttestation {
  sourceType: UploadSourceType;
  rightsConfirmed: true;
  licenseReference: string | null;
  depictsIdentifiablePerson: boolean;
  likenessConsentConfirmed: boolean;
  depictsMinor: boolean;
  minorGuardianConsentConfirmed: boolean;
  disclosureRequired: boolean;
  disclosureBadge: "[AI-generated]" | "[AI-edited]" | null;
  attestationVersion: string | null;
  acceptedAtMs: number;
}

export type UploadConsentValidationResult =
  | {
      ok: true;
      attestation: UploadConsentAttestation;
    }
  | {
      ok: false;
      violations: UploadConsentViolation[];
    };

/**
 * Validates rights ownership, license reference, likeness/minor consent, and
 * AI-disclosure attestation prior to storing or publishing an upload (PRJ-5004).
 */
export function validateUploadConsent(
  input: UploadConsentInput
): UploadConsentValidationResult {
  const violations: UploadConsentViolation[] = [];

  if (input.rightsConfirmed !== true) {
    violations.push({
      code: "rights_not_confirmed",
      message: "Uploader must confirm they hold rights to upload and transform this media.",
    });
  }

  const licenseReference = input.licenseReference?.trim() || null;
  if (input.sourceType === "licensed" && !licenseReference) {
    violations.push({
      code: "missing_license_reference",
      message: "Licensed uploads require a non-empty licenseReference.",
    });
  }

  if (input.depictsIdentifiablePerson === true && input.likenessConsentConfirmed !== true) {
    violations.push({
      code: "likeness_consent_required",
      message: "Uploads depicting an identifiable person require likeness consent confirmation.",
    });
  }

  if (input.depictsMinor === true && input.minorGuardianConsentConfirmed !== true) {
    violations.push({
      code: "minor_guardian_consent_required",
      message: "Uploads depicting a minor require parent/guardian consent confirmation.",
    });
  }

  const isAi =
    input.aiGeneratedOrEdited === true ||
    input.sourceType === "ai_generated" ||
    input.sourceType === "ai_edited";

  if (isAi && input.aiDisclosureAccepted !== true) {
    violations.push({
      code: "ai_disclosure_required",
      message: "AI-generated or AI-edited uploads require accepting mandatory AI disclosure.",
    });
  }

  const attestationVersion = input.attestationVersion?.trim() || null;
  if (input.forPublicPublish === true && !attestationVersion) {
    violations.push({
      code: "missing_attestation_version",
      message: "Public publish requires an explicit consent attestationVersion.",
    });
  }

  if (violations.length > 0) {
    return { ok: false, violations };
  }

  const disclosureBadge: "[AI-generated]" | "[AI-edited]" | null = isAi
    ? input.sourceType === "ai_edited"
      ? "[AI-edited]"
      : "[AI-generated]"
    : null;

  return {
    ok: true,
    attestation: Object.freeze({
      sourceType: input.sourceType,
      rightsConfirmed: true,
      licenseReference,
      depictsIdentifiablePerson: input.depictsIdentifiablePerson,
      likenessConsentConfirmed: input.likenessConsentConfirmed === true,
      depictsMinor: input.depictsMinor === true,
      minorGuardianConsentConfirmed: input.minorGuardianConsentConfirmed === true,
      disclosureRequired: isAi,
      disclosureBadge,
      attestationVersion,
      acceptedAtMs: input.acceptedAtMs ?? Date.now(),
    }),
  };
}

/* -------------------------------------------------------------------------- */
/* 8. Hotlink & Bandwidth Protection Guard (PRJ-5008)                         */
/* -------------------------------------------------------------------------- */

export interface HotlinkCheckInput {
  referer?: string | null;
  origin?: string | null;
  allowedOrigins: readonly string[];
  allowEmptyReferer?: boolean;
  hasValidSignature?: boolean;
  isVerifiedCrawler?: boolean;
  allowVerifiedCrawlers?: boolean;
}

export type HotlinkCheckResult =
  | {
      allowed: true;
      reason:
        | "signed_url"
        | "verified_crawler"
        | "empty_referer_allowed"
        | "origin_allowed";
    }
  | {
      allowed: false;
      reason: "empty_referer_blocked" | "invalid_referer" | "hotlink_blocked";
      sourceOrigin?: string;
    };

function matchesAllowedOriginPattern(sourceUrl: URL, pattern: string): boolean {
  const trimmed = pattern.trim().toLowerCase();
  if (!trimmed) return false;

  // Support explicit wildcard subdomain pattern: https://*.example.com
  const wildcardMatch = /^(https?):\/\/\*\.([^/:]+)(?::(\d+))?$/.exec(trimmed);
  if (wildcardMatch) {
    const [, proto, baseDomain, port] = wildcardMatch;
    if (sourceUrl.protocol !== `${proto}:`) return false;
    if (port && sourceUrl.port !== port) return false;
    const host = sourceUrl.hostname.toLowerCase();
    return host.endsWith(`.${baseDomain}`) && host.length > baseDomain.length + 1;
  }

  try {
    const allowed = new URL(trimmed);
    return sourceUrl.origin.toLowerCase() === allowed.origin.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Evaluates whether a media request is permitted under hotlink rules (PRJ-5008).
 */
export function evaluateHotlinkRequest(input: HotlinkCheckInput): HotlinkCheckResult {
  if (input.hasValidSignature === true) {
    return { allowed: true, reason: "signed_url" };
  }

  if (input.allowVerifiedCrawlers !== false && input.isVerifiedCrawler === true) {
    return { allowed: true, reason: "verified_crawler" };
  }

  const rawSource = input.origin?.trim() || input.referer?.trim() || "";
  if (!rawSource) {
    return input.allowEmptyReferer !== false
      ? { allowed: true, reason: "empty_referer_allowed" }
      : { allowed: false, reason: "empty_referer_blocked" };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawSource);
  } catch {
    return { allowed: false, reason: "invalid_referer" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { allowed: false, reason: "invalid_referer" };
  }

  for (const allowed of input.allowedOrigins) {
    if (matchesAllowedOriginPattern(parsed, allowed)) {
      return { allowed: true, reason: "origin_allowed" };
    }
  }

  return {
    allowed: false,
    reason: "hotlink_blocked",
    sourceOrigin: parsed.origin,
  };
}

export interface BandwidthQuotaOptions {
  maxBytesPerWindow?: number;
  maxRequestsPerWindow?: number;
  windowMs?: number;
}

export type BandwidthConsumeResult =
  | {
      allowed: true;
      remainingBytes: number;
      remainingRequests: number;
      resetAtMs: number;
    }
  | {
      allowed: false;
      reason: "invalid_bytes" | "bandwidth_exceeded" | "request_limit_exceeded";
      retryAfterMs: number;
      resetAtMs: number;
    };

interface BandwidthBucket {
  windowStartMs: number;
  bytesUsed: number;
  requestsUsed: number;
}

/**
 * Per-key bandwidth and request quota guard to mitigate media egress abuse (PRJ-5008).
 */
export class InMemoryBandwidthQuotaGuard {
  private readonly maxBytesPerWindow: number;
  private readonly maxRequestsPerWindow: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, BandwidthBucket>();

  constructor(options: BandwidthQuotaOptions = {}) {
    this.maxBytesPerWindow = options.maxBytesPerWindow ?? 100 * 1024 * 1024; // 100 MB
    this.maxRequestsPerWindow = options.maxRequestsPerWindow ?? 200;
    this.windowMs = options.windowMs ?? 60_000;
  }

  consume(
    clientKey: string,
    bytes: number,
    nowMs: number = Date.now()
  ): BandwidthConsumeResult {
    if (!Number.isFinite(bytes) || bytes < 0) {
      return {
        allowed: false,
        reason: "invalid_bytes",
        retryAfterMs: 0,
        resetAtMs: nowMs,
      };
    }

    const key = clientKey.trim().toLowerCase();
    let bucket = this.buckets.get(key);
    if (!bucket || nowMs - bucket.windowStartMs >= this.windowMs) {
      bucket = { windowStartMs: nowMs, bytesUsed: 0, requestsUsed: 0 };
      this.buckets.set(key, bucket);
    }

    const resetAtMs = bucket.windowStartMs + this.windowMs;
    const retryAfterMs = Math.max(1, resetAtMs - nowMs);

    if (bucket.requestsUsed + 1 > this.maxRequestsPerWindow) {
      return {
        allowed: false,
        reason: "request_limit_exceeded",
        retryAfterMs,
        resetAtMs,
      };
    }

    if (bucket.bytesUsed + bytes > this.maxBytesPerWindow) {
      return {
        allowed: false,
        reason: "bandwidth_exceeded",
        retryAfterMs,
        resetAtMs,
      };
    }

    bucket.requestsUsed += 1;
    bucket.bytesUsed += bytes;

    return {
      allowed: true,
      remainingBytes: Math.max(0, this.maxBytesPerWindow - bucket.bytesUsed),
      remainingRequests: Math.max(0, this.maxRequestsPerWindow - bucket.requestsUsed),
      resetAtMs,
    };
  }

  pruneExpired(nowMs: number = Date.now()): number {
    let removed = 0;
    for (const [key, bucket] of this.buckets) {
      if (nowMs - bucket.windowStartMs >= this.windowMs) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

/* -------------------------------------------------------------------------- */
/* 9. Webhook / Callback SSRF + HMAC Signature Verifier (PRJ-5010)            */
/* -------------------------------------------------------------------------- */

function parseIpv4Strict(host: string): [number, number, number, number] | null {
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

function isExtraBlockedIpv4(octets: [number, number, number, number]): string | null {
  const [a, b] = octets;
  // 100.64.0.0/10 (Carrier-Grade NAT / Tailscale)
  if (a === 100 && b >= 64 && b <= 127) return "cgnat_ip";
  // 224.0.0.0/4 (Multicast)
  if (a >= 224 && a <= 239) return "multicast_ip";
  // 240.0.0.0/4 (Reserved) & 255.255.255.255 (Broadcast)
  if (a >= 240) return "reserved_or_broadcast_ip";
  return null;
}

function normalizeCallbackHost(hostname: string): string {
  let h = hostname.trim().toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) {
    h = h.slice(1, -1);
  }
  while (h.endsWith(".")) {
    h = h.slice(0, -1);
  }
  return h;
}

export interface CallbackUrlOptions {
  allowedHosts?: readonly string[];
}

/**
 * Extended SSRF validator for webhook/callback target URLs (PRJ-5010).
 * Delegates baseline checks to `validateWebhookTargetUrl` (`./webhooks`),
 * additionally blocks CGNAT/multicast/reserved/broadcast IPv4 (including
 * IPv4-mapped IPv6), and optionally enforces an exact hostname allowlist.
 */
export function validateCallbackTargetUrl(
  rawUrl: string,
  options: CallbackUrlOptions = {}
): WebhookUrlValidationResult {
  const base = validateWebhookTargetUrl(rawUrl);
  if (!base.ok) return base;

  const parsed = new URL(base.url);
  const host = normalizeCallbackHost(parsed.hostname);

  const ipv4 = parseIpv4Strict(host);
  if (ipv4) {
    const extraReason = isExtraBlockedIpv4(ipv4);
    if (extraReason) {
      return {
        ok: false,
        error: "ssrf_blocked",
        message: `Callback target IP ${host} is blocked (${extraReason}).`,
      };
    }
  }

  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const extraReason = isExtraBlockedIpv4([
      (hi >> 8) & 0xff,
      hi & 0xff,
      (lo >> 8) & 0xff,
      lo & 0xff,
    ]);
    if (extraReason) {
      return {
        ok: false,
        error: "ssrf_blocked",
        message: `Callback target IPv6-mapped IP ${host} is blocked (${extraReason}).`,
      };
    }
  }

  if (options.allowedHosts && options.allowedHosts.length > 0) {
    const allowedSet = new Set(
      options.allowedHosts.map((h) => normalizeCallbackHost(h)).filter(Boolean)
    );
    if (!allowedSet.has(host)) {
      return {
        ok: false,
        error: "host_not_allowlisted",
        message: `Callback target host "${host}" is not in the allowedHosts allowlist.`,
      };
    }
  }

  return base;
}

export interface VerifyWebhookCallbackInput {
  callbackUrl: string;
  secret: string;
  signatureHeader: string;
  body: string;
  deliveryId?: string | null;
  seenDeliveryIds?: Set<string>;
  allowedHosts?: readonly string[];
  toleranceSec?: number;
  nowSec?: number;
}

export type VerifyWebhookCallbackResult =
  | {
      ok: true;
      url: string;
      timestampSec: number;
      deliveryId: string | null;
    }
  | {
      ok: false;
      stage: "url" | "replay" | "signature";
      error: string;
      message: string;
    };

/**
 * Verifies an incoming/outbound webhook callback with SSRF URL validation,
 * optional delivery-ID replay protection, and constant-time HMAC-SHA256
 * signature + timestamp-window verification (PRJ-5010).
 */
export async function verifyWebhookCallbackRequest(
  input: VerifyWebhookCallbackInput
): Promise<VerifyWebhookCallbackResult> {
  const urlCheck = validateCallbackTargetUrl(input.callbackUrl, {
    allowedHosts: input.allowedHosts,
  });
  if (!urlCheck.ok) {
    return {
      ok: false,
      stage: "url",
      error: urlCheck.error,
      message: urlCheck.message,
    };
  }

  const deliveryId = input.deliveryId?.trim() || null;
  if (deliveryId && input.seenDeliveryIds?.has(deliveryId)) {
    return {
      ok: false,
      stage: "replay",
      error: "replay_detected",
      message: `Webhook delivery ID "${deliveryId}" has already been processed.`,
    };
  }

  const sigCheck: VerifyWebhookSignatureResult = await verifyWebhookSignature({
    secret: input.secret,
    header: input.signatureHeader,
    body: input.body,
    toleranceSec: input.toleranceSec,
    nowSec: input.nowSec,
  });

  if (!sigCheck.ok) {
    return {
      ok: false,
      stage: "signature",
      error: sigCheck.error,
      message: sigCheck.message,
    };
  }

  if (deliveryId && input.seenDeliveryIds) {
    input.seenDeliveryIds.add(deliveryId);
  }

  return {
    ok: true,
    url: urlCheck.url,
    timestampSec: sigCheck.timestampSec,
    deliveryId,
  };
}
