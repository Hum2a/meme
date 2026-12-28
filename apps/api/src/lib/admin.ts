/**
 * Admin authorization, audit ring buffer, and frontend telemetry ingestion
 * utilities for @meme/api (PRJ-4394, PRJ-4396).
 */

import type { Context } from "hono";
import { z } from "zod";
import { getSessionUser, sha256Hex, type AuthUser } from "./auth";

export interface AdminEnvBindings {
  ENVIRONMENT?: string;
  ADMIN_EMAILS?: string;
  DB?: D1Database;
  MEDIA?: R2Bucket;
  ASSETS?: Fetcher;
}

export interface ResolvedAuth {
  user: AuthUser | null;
  apiKeyScopes: string[];
}

const DEFAULT_MAX_AUDIT_EVENTS = 500;
const DEFAULT_MAX_TELEMETRY_EVENTS = 500;

const SENSITIVE_KEY_NAMES = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "apikey",
  "proxy-authorization",
  "password",
  "token",
  "secret",
]);

function parseAdminEmails(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Checks whether the current request is authorized for admin observability
 * or control endpoints.
 *
 * Authorized when ANY of the following holds:
 * 1. Authenticated user has role `"admin"` (or `"owner"`).
 * 2. Authenticated user's email matches an entry in `ADMIN_EMAILS` (comma-separated).
 * 3. API key has `"admin:read"` or `"admin:write"` scope (or `"admin:write"` when `requireWrite` is true).
 */
export function isAdminRequest(
  c: Context<{ Bindings: AdminEnvBindings }>,
  user: AuthUser | null,
  apiKeyScopes: ReadonlyArray<string> = [],
  options: { requireWrite?: boolean } = {}
): boolean {
  if (user) {
    if (user.role === "admin" || user.role === "owner") {
      return true;
    }
    if (user.email) {
      const allowedEmails = parseAdminEmails(c.env?.ADMIN_EMAILS);
      if (allowedEmails.has(user.email.trim().toLowerCase())) {
        return true;
      }
    }
  }

  if (options.requireWrite) {
    return apiKeyScopes.includes("admin:write");
  }
  return apiKeyScopes.includes("admin:read") || apiKeyScopes.includes("admin:write");
}

/**
 * Resolves both the authenticated user and any API key scopes without modifying
 * `apps/api/src/lib/auth.ts`.
 */
export async function resolveRequestAuth(
  db: D1Database | undefined,
  cookieHeader: string | undefined,
  authHeader: string | undefined
): Promise<ResolvedAuth> {
  const user = await getSessionUser(db, cookieHeader, authHeader);
  if (!db || !user || !authHeader?.startsWith("Bearer meme_")) {
    return { user, apiKeyScopes: [] };
  }

  const rawKey = authHeader.slice(7).trim();
  if (!rawKey) return { user, apiKeyScopes: [] };

  const keyHash = await sha256Hex(rawKey);
  const row = await db
    .prepare(`SELECT scopes_json FROM api_keys WHERE key_hash = ? AND user_id = ?`)
    .bind(keyHash, user.id)
    .first<{ scopes_json: string | null }>();

  if (!row?.scopes_json) return { user, apiKeyScopes: [] };

  try {
    const parsed = JSON.parse(row.scopes_json);
    const scopes = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
    return { user, apiKeyScopes: scopes };
  } catch {
    return { user, apiKeyScopes: [] };
  }
}

export function describeActor(auth: ResolvedAuth): string {
  if (auth.user?.email) return auth.user.email;
  if (auth.user?.id) return auth.user.id;
  if (auth.apiKeyScopes.length > 0) return "api_key";
  return "anonymous";
}

// --- Audit Ring Buffer ---

export interface AuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  detail?: Record<string, unknown>;
}

export type AuditEventInput = Omit<AuditEvent, "id" | "timestamp"> & {
  timestamp?: string;
};

let auditSeq = 0;
const auditBuffer: AuditEvent[] = [];

export function recordAuditEvent(
  event: AuditEventInput,
  maxSize = DEFAULT_MAX_AUDIT_EVENTS
): AuditEvent {
  auditSeq += 1;
  const entry: AuditEvent = {
    id: `aud_${auditSeq}`,
    timestamp: event.timestamp ?? new Date().toISOString(),
    actor: event.actor,
    action: event.action,
    target: event.target,
    ...(event.detail ? { detail: sanitizeRecord(event.detail) } : {}),
  };

  auditBuffer.push(entry);
  while (auditBuffer.length > maxSize) {
    auditBuffer.shift();
  }
  return entry;
}

export function listAuditEvents(limit = 50): AuditEvent[] {
  const safeLimit = Math.min(DEFAULT_MAX_AUDIT_EVENTS, Math.max(1, Math.floor(limit)));
  return auditBuffer.slice(-safeLimit).reverse();
}

export function getAuditEventCount(): number {
  return auditBuffer.length;
}

export function clearAuditEvents(): void {
  auditBuffer.length = 0;
}

// --- Telemetry Schema & Ring Buffer ---

export const TelemetryEventKindSchema = z.enum([
  "web_vital",
  "perf_mark",
  "client_error",
]);

export const TelemetryEventSchema = z.object({
  kind: TelemetryEventKindSchema,
  name: z.string().min(1).max(120),
  value: z.number().finite().optional(),
  unit: z.string().min(1).max(24).optional(),
  route: z.string().max(200).optional(),
  message: z.string().max(1000).optional(),
  stack: z.string().max(4000).optional(),
  rating: z.enum(["good", "needs-improvement", "poor"]).optional(),
  timestamp: z.string().max(64).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export type TelemetryEventInput = z.infer<typeof TelemetryEventSchema>;

export interface StoredTelemetryEvent {
  id: string;
  receivedAt: string;
  kind: z.infer<typeof TelemetryEventKindSchema>;
  name: string;
  value?: number;
  unit?: string;
  route?: string;
  message?: string;
  stack?: string;
  rating?: "good" | "needs-improvement" | "poor";
  timestamp?: string;
  headers?: Record<string, string>;
  meta?: Record<string, unknown>;
}

function stripSensitiveHeaders(
  headers: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_KEY_NAMES.has(key.trim().toLowerCase())) {
      clean[key] = value.slice(0, 200);
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function sanitizeRecord(
  record: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!record) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!SENSITIVE_KEY_NAMES.has(key.trim().toLowerCase())) {
      clean[key] = value;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

let telemetrySeq = 0;
const telemetryBuffer: StoredTelemetryEvent[] = [];

export function recordTelemetryEvent(
  event: TelemetryEventInput,
  maxSize = DEFAULT_MAX_TELEMETRY_EVENTS
): StoredTelemetryEvent {
  telemetrySeq += 1;
  const headers = stripSensitiveHeaders(event.headers);
  const meta = sanitizeRecord(event.meta);

  const stored: StoredTelemetryEvent = {
    id: `tel_${telemetrySeq}`,
    receivedAt: new Date().toISOString(),
    kind: event.kind,
    name: event.name,
    ...(event.value !== undefined ? { value: event.value } : {}),
    ...(event.unit !== undefined ? { unit: event.unit } : {}),
    ...(event.route !== undefined ? { route: event.route } : {}),
    ...(event.message !== undefined ? { message: event.message } : {}),
    ...(event.stack !== undefined ? { stack: event.stack } : {}),
    ...(event.rating !== undefined ? { rating: event.rating } : {}),
    ...(event.timestamp !== undefined ? { timestamp: event.timestamp } : {}),
    ...(headers ? { headers } : {}),
    ...(meta ? { meta } : {}),
  };

  telemetryBuffer.push(stored);
  while (telemetryBuffer.length > maxSize) {
    telemetryBuffer.shift();
  }
  return stored;
}

export function listTelemetryEvents(limit = 50): StoredTelemetryEvent[] {
  const safeLimit = Math.min(DEFAULT_MAX_TELEMETRY_EVENTS, Math.max(1, Math.floor(limit)));
  return telemetryBuffer.slice(-safeLimit).reverse();
}

export function getTelemetrySummary(): {
  total: number;
  errorCount: number;
  webVitalCount: number;
  perfMarkCount: number;
} {
  let errorCount = 0;
  let webVitalCount = 0;
  let perfMarkCount = 0;
  for (const event of telemetryBuffer) {
    if (event.kind === "client_error") errorCount += 1;
    else if (event.kind === "web_vital") webVitalCount += 1;
    else if (event.kind === "perf_mark") perfMarkCount += 1;
  }
  return {
    total: telemetryBuffer.length,
    errorCount,
    webVitalCount,
    perfMarkCount,
  };
}

export function clearTelemetryEvents(): void {
  telemetryBuffer.length = 0;
}
