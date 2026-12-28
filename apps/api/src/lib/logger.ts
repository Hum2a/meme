/**
 * Edge-safe structured logging, request ID, sampling, and PII redaction helpers
 * for @meme/api (PRJ-5241, PRJ-5242, PRJ-5243, PRJ-5244, PRJ-5245).
 *
 * Uses only Web Crypto / standard JS APIs with zero Node-only dependencies.
 */

export const REDACTED_FIELDS = [
  "password",
  "passwordHash",
  "password_hash",
  "authorization",
  "cookie",
  "set-cookie",
  "token",
  "tokenHash",
  "apiKey",
  "key_hash",
  "secret",
  "email",
  "ip",
  "rawCaption",
] as const;

export type RedactedField = (typeof REDACTED_FIELDS)[number];
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface StructuredLogInput {
  level: LogLevel;
  event: string;
  requestId?: string;
  context?: Record<string, unknown>;
  timestamp?: string;
}

export interface StructuredLogRecord {
  timestamp: string;
  level: LogLevel;
  event: string;
  requestId: string;
  context?: Record<string, unknown>;
}

const REDACTED_MARKER = "[REDACTED]";
const REDACTED_FIELD_SET = new Set<string>(
  REDACTED_FIELDS.map((field) => field.toLowerCase())
);
const EMAIL_SUBSTRING_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function maskEmails(value: string): string {
  return value.replace(EMAIL_SUBSTRING_RE, REDACTED_MARKER);
}

function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === "string") {
    return maskEmails(value);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[Circular]";
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? value.toISOString() : value.toISOString();
  }

  if (value instanceof Error) {
    seen.add(value);
    const errorRecord: Record<string, unknown> = {
      name: value.name,
      message: maskEmails(value.message),
    };
    if (typeof value.stack === "string") {
      errorRecord.stack = maskEmails(value.stack);
    }
    return errorRecord;
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_FIELD_SET.has(key.toLowerCase())) {
      output[key] = REDACTED_MARKER;
    } else {
      output[key] = redactValue(entry, seen);
    }
  }
  return output;
}

/**
 * Recursively redacts sensitive keys (case-insensitive against REDACTED_FIELDS)
 * and email-like substrings without mutating the input value (PRJ-5242).
 */
export function redactLogPayload<T = unknown>(input: T): T {
  const seen = new WeakSet<object>();
  return redactValue(input, seen) as T;
}

/**
 * Reuses a valid, safe `x-request-id` header (alphanumeric, `-`, `_`, <= 64
 * chars) or generates a new `req_<random>` identifier (PRJ-5241).
 */
export function createRequestId(existingHeader?: string | null): string {
  if (typeof existingHeader === "string") {
    const candidate = existingHeader.trim();
    if (SAFE_REQUEST_ID_RE.test(candidate)) {
      return candidate;
    }
  }

  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `req_${crypto.randomUUID().replace(/-/g, "")}`;
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `req_${hex}`;
}

/**
 * Determines whether a log event should be emitted.
 * Always retains `error` and `warn` (100%); samples `info` and `debug`
 * according to `sampleRate` (default `0.25`) using `roll` (PRJ-5243).
 */
export function shouldSampleLog(
  level: LogLevel,
  sampleRate = 0.25,
  roll: number = Math.random()
): boolean {
  if (level === "error" || level === "warn") {
    return true;
  }
  if (sampleRate <= 0) {
    return false;
  }
  if (sampleRate >= 1) {
    return true;
  }
  return roll < sampleRate;
}

/**
 * Emits a compact single-line JSON log record with an ISO-8601 timestamp,
 * validated/generated requestId, and recursively redacted context (PRJ-5241).
 */
export function createStructuredLog({
  level,
  event,
  requestId,
  context,
  timestamp,
}: StructuredLogInput): string {
  const record: StructuredLogRecord = {
    timestamp: timestamp ?? new Date().toISOString(),
    level,
    event,
    requestId: createRequestId(requestId),
    ...(context !== undefined
      ? { context: redactLogPayload(context) }
      : {}),
  };

  return JSON.stringify(record);
}
