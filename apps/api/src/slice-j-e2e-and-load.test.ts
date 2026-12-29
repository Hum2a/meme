/**
 * Slice-J Comprehensive Test Suite, Load/Abuse Checks, Migrations & Matrix Spec.
 *
 * Covers: PRJ-5196, PRJ-5197, PRJ-5198, PRJ-5199, PRJ-5200, PRJ-5201,
 *         PRJ-5202, PRJ-5203, PRJ-5204, PRJ-5206, PRJ-5207.
 *
 * Strictly 100% edge-safe: zero `node:fs`, `node:path`, or Node-only types so
 * `@meme/api` tsconfig (`@cloudflare/workers-types` only) passes cleanly.
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  CreatePostRequestSchema,
  PLATFORM_EXPORT_PRESETS,
  buildBatchRenderManifest,
  buildGenericTemplateSvg,
  buildHeadlessRenderDescriptor,
  buildPostSvg,
  buildSignedHotlinkUrl,
  canonicalizeMemeDocument,
  exportMemeDocumentJsonSchema,
  getPlatformExportPreset,
  getTemplateById,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqualHex,
  validateAnimatedRenderRequest,
  validateBatchRenderRequest,
  validateSpecPortabilityRoundTrip,
  verifySignedHotlinkUrl,
  type MemeDocument,
} from "@meme/shared";
import { Hono } from "hono";
import app from "./index";
import { ANTON_FONT_BASE64 } from "./lib/anton-font";
import {
  checkSignupVelocity,
  detectAgentKeyAnomaly,
  resetSignupVelocity,
} from "./lib/abuse-guard";
import {
  buildUserDataExport,
  planAccountDeletion,
  SENSITIVE_EXPORT_FIELDS,
} from "./lib/account-self-serve";
import {
  FREE_TIER_ALLOWANCE,
  InMemoryCreditsLedger,
  computePartialRefundRatio,
  detectCreditFarming,
} from "./lib/credits-ledger";
import {
  ENDPOINT_RATE_LIMIT_MATRIX,
  evaluateCostExhaustionAlarm,
  getEndpointRateLimit,
} from "./lib/edge-abuse-defence";
import {
  PLAN_ENTITLEMENTS,
  checkEntitlement,
  getEntitlements,
} from "./lib/entitlements";
import { evaluateSloThresholds } from "./lib/growth-slo-suite";
import {
  buildDailyDigest,
  evaluateApprovalTransition,
  reconcileQueueWithPublished,
  recoverMissedSlots,
  shiftQueueSchedule,
  swapQueueOrder,
} from "./lib/queue-ops";
import {
  InMemoryTokenBucketLimiter,
  RATE_LIMIT_TIERS,
  createRateLimitMiddleware,
} from "./lib/rate-limiter";

// ---------------------------------------------------------------------------
// Edge-safe in-memory D1 + R2 fakes faithful to 0001_init.sql & routes
// ---------------------------------------------------------------------------

interface MockUserRow {
  id: string;
  email: string;
  email_verified: number;
  name: string | null;
  username: string | null;
  role: string;
  created_at: number;
  updated_at: number;
}

interface MockAccountRow {
  id: string;
  user_id: string;
  provider_id: string;
  account_id: string;
  password_hash: string | null;
  created_at: number;
}

interface MockSessionRow {
  id: string;
  user_id: string;
  token: string;
  expires_at: number;
  ip_address: string | null;
  user_agent: string | null;
  created_at: number;
}

interface MockApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  key_hash: string;
  scopes_json: string;
  expires_at: number | null;
  last_used_at: number | null;
  created_at: number;
}

interface MockMemeRow {
  id: string;
  slug: string;
  template_id: string;
  owner_user_id: string | null;
  document_json: string;
  caption_mode: string;
  caption_text: string | null;
  visibility: string;
  created_by: string;
  created_at: number;
  updated_at: number;
}

function createInMemoryEnv() {
  const users = new Map<string, MockUserRow>();
  const accounts: MockAccountRow[] = [];
  const sessions = new Map<string, MockSessionRow>();
  const apiKeys = new Map<string, MockApiKeyRow>();
  const templates = new Set<string>();
  const memes = new Map<string, MockMemeRow>();
  const r2Objects = new Map<string, Uint8Array>();

  const execStmt = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("INSERT OR IGNORE INTO templates")) {
      templates.add(String(params[0]));
      return { success: true, results: [] };
    }
    if (q.startsWith("INSERT INTO users")) {
      const id = String(params[0]);
      users.set(id, {
        id,
        email: String(params[1]),
        email_verified: 0,
        name: params[2] == null ? null : String(params[2]),
        username: null,
        role: "registered",
        created_at: Number(params[3]),
        updated_at: Number(params[4]),
      });
      return { success: true, results: [] };
    }
    if (q.startsWith("INSERT INTO accounts")) {
      accounts.push({
        id: String(params[0]),
        user_id: String(params[1]),
        provider_id: "credential",
        account_id: String(params[2]),
        password_hash: params[3] == null ? null : String(params[3]),
        created_at: Number(params[4]),
      });
      return { success: true, results: [] };
    }
    if (q.startsWith("INSERT INTO sessions")) {
      const token = String(params[2]);
      sessions.set(token, {
        id: String(params[0]),
        user_id: String(params[1]),
        token,
        expires_at: Number(params[3]),
        ip_address: params[4] == null ? null : String(params[4]),
        user_agent: params[5] == null ? null : String(params[5]),
        created_at: Number(params[6]),
      });
      return { success: true, results: [] };
    }
    if (q.startsWith("DELETE FROM sessions WHERE token = ?")) {
      sessions.delete(String(params[0]));
      return { success: true, results: [] };
    }
    if (q.startsWith("INSERT INTO api_keys")) {
      const id = String(params[0]);
      apiKeys.set(id, {
        id,
        user_id: String(params[1]),
        name: String(params[2]),
        key_hash: String(params[3]),
        scopes_json: String(params[4]),
        expires_at: null,
        last_used_at: null,
        created_at: Number(params[5]),
      });
      return { success: true, results: [] };
    }
    if (q.startsWith("UPDATE api_keys SET last_used_at = ? WHERE id = ?")) {
      const row = apiKeys.get(String(params[1]));
      if (row) row.last_used_at = Number(params[0]);
      return { success: true, results: [] };
    }
    if (q.startsWith("DELETE FROM api_keys WHERE id = ? AND user_id = ?")) {
      const row = apiKeys.get(String(params[0]));
      if (row && row.user_id === String(params[1])) {
        apiKeys.delete(row.id);
      }
      return { success: true, results: [] };
    }
    if (q.startsWith("INSERT INTO memes")) {
      const id = String(params[0]);
      memes.set(id, {
        id,
        slug: String(params[1]),
        template_id: String(params[2]),
        owner_user_id: params[3] == null ? null : String(params[3]),
        document_json: String(params[4]),
        caption_mode: String(params[5]),
        caption_text: params[6] == null ? null : String(params[6]),
        visibility: "unlisted",
        created_by: String(params[7]),
        created_at: Number(params[8]),
        updated_at: Number(params[9]),
      });
      return { success: true, results: [] };
    }
    if (q.startsWith("DELETE FROM memes WHERE id = ?")) {
      memes.delete(String(params[0]));
      return { success: true, results: [] };
    }
    return { success: true, results: [] };
  };

  const firstStmt = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("SELECT id FROM users WHERE email = ?")) {
      const email = String(params[0]);
      for (const u of users.values()) {
        if (u.email === email) return { id: u.id };
      }
      return null;
    }
    if (q.includes("FROM users u JOIN accounts a")) {
      const email = String(params[0]);
      for (const u of users.values()) {
        if (u.email !== email) continue;
        const acc = accounts.find(
          (a) => a.user_id === u.id && a.provider_id === "credential"
        );
        if (acc) {
          return {
            id: u.id,
            email: u.email,
            name: u.name,
            username: u.username,
            role: u.role,
            password_hash: acc.password_hash,
          };
        }
      }
      return null;
    }
    if (q.includes("FROM sessions s JOIN users u")) {
      const token = String(params[0]);
      const now = Number(params[1]);
      const ses = sessions.get(token);
      if (!ses || ses.expires_at <= now) return null;
      const u = users.get(ses.user_id);
      if (!u) return null;
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        username: u.username,
        role: u.role,
      };
    }
    if (q.includes("FROM api_keys k JOIN users u")) {
      const keyHash = String(params[0]);
      for (const k of apiKeys.values()) {
        if (k.key_hash !== keyHash) continue;
        const u = users.get(k.user_id);
        if (!u) continue;
        return {
          id: u.id,
          email: u.email,
          name: u.name,
          username: u.username,
          role: u.role,
          key_id: k.id,
        };
      }
      return null;
    }
    if (q.startsWith("SELECT * FROM memes WHERE slug = ? OR id = ?")) {
      const target = String(params[0]);
      for (const m of memes.values()) {
        if (m.slug === target || m.id === target) return { ...m };
      }
      return null;
    }
    if (
      q.startsWith(
        "SELECT id, slug, owner_user_id FROM memes WHERE slug = ? OR id = ?"
      )
    ) {
      const target = String(params[0]);
      for (const m of memes.values()) {
        if (m.slug === target || m.id === target) {
          return { id: m.id, slug: m.slug, owner_user_id: m.owner_user_id };
        }
      }
      return null;
    }
    return null;
  };

  const allStmt = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, " ").trim();
    if (q.includes("FROM api_keys WHERE user_id = ?")) {
      const userId = String(params[0]);
      const results = Array.from(apiKeys.values())
        .filter((k) => k.user_id === userId)
        .sort((a, b) => b.created_at - a.created_at);
      return { results };
    }
    if (q.includes("FROM memes ORDER BY created_at DESC LIMIT ?")) {
      const limit = Number(params[0] ?? 20);
      const results = Array.from(memes.values())
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, limit);
      return { results };
    }
    return { results: [] };
  };

  const makePrepared = (sql: string, params: unknown[] = []) => ({
    bind: (...nextParams: unknown[]) => makePrepared(sql, nextParams),
    run: async () => execStmt(sql, params),
    first: async () => firstStmt(sql, params),
    all: async () => allStmt(sql, params),
    _exec: () => execStmt(sql, params),
  });

  const db = {
    prepare: (sql: string) => makePrepared(sql),
    batch: async (stmts: Array<{ _exec: () => unknown }>) =>
      stmts.map((s) => s._exec()),
  } as unknown as D1Database;

  const media = {
    put: async (key: string, value: ArrayBuffer | Uint8Array) => {
      const bytes =
        value instanceof Uint8Array
          ? new Uint8Array(value)
          : new Uint8Array(value);
      r2Objects.set(key, bytes);
    },
    get: async (key: string) => {
      const bytes = r2Objects.get(key);
      if (!bytes) return null;
      return {
        arrayBuffer: async () => bytes.slice().buffer,
        body: bytes,
      };
    },
    head: async (key: string) => {
      const bytes = r2Objects.get(key);
      return bytes ? { size: bytes.byteLength, key } : null;
    },
    delete: async (key: string) => {
      r2Objects.delete(key);
    },
  } as unknown as R2Bucket;

  return {
    env: {
      DB: db,
      MEDIA: media,
      PUBLIC_ORIGIN: "https://meme.humza.website",
    },
    stores: { users, accounts, sessions, apiKeys, templates, memes, r2Objects },
  };
}

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function webCryptoSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return bytesToHex(new Uint8Array(digest));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

// ---------------------------------------------------------------------------
// Static HTML Accessibility Sanity Auditor (edge-safe pure TS)
// ---------------------------------------------------------------------------

interface HtmlA11yFinding {
  rule: string;
  severity: "error" | "warning";
  message: string;
}

interface HtmlA11yAuditResult {
  page: string;
  passed: boolean;
  errors: HtmlA11yFinding[];
  warnings: HtmlA11yFinding[];
}

function auditHtmlA11y(html: string, page: string): HtmlA11yAuditResult {
  const errors: HtmlA11yFinding[] = [];
  const warnings: HtmlA11yFinding[] = [];

  if (!/<html[^>]*\blang=["'][a-z]{2}(-[A-Z]{2})?["']/i.test(html)) {
    errors.push({
      rule: "html-has-lang",
      severity: "error",
      message: "Missing valid lang attribute on <html>.",
    });
  }
  if (!/<title>[^<]+<\/title>/i.test(html)) {
    errors.push({
      rule: "document-title",
      severity: "error",
      message: "Missing non-empty <title> element.",
    });
  }
  if (!/<meta[^>]*name=["']viewport["'][^>]*content=["'][^"']*width=device-width/i.test(html)) {
    errors.push({
      rule: "meta-viewport",
      severity: "error",
      message: "Missing responsive viewport meta tag.",
    });
  }
  if (!/<main\b/i.test(html)) {
    errors.push({
      rule: "landmark-main",
      severity: "error",
      message: "Missing <main> landmark.",
    });
  }
  if (!/<header\b/i.test(html)) {
    errors.push({
      rule: "landmark-header",
      severity: "error",
      message: "Missing <header> landmark.",
    });
  }
  if (!/<footer\b/i.test(html)) {
    errors.push({
      rule: "landmark-footer",
      severity: "error",
      message: "Missing <footer> landmark.",
    });
  }
  if (/<nav\b(?![^>]*aria-label=)[^>]*>/i.test(html)) {
    warnings.push({
      rule: "nav-label",
      severity: "warning",
      message: "<nav> landmark should declare an explicit aria-label.",
    });
  }
  if (!/<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(html)) {
    warnings.push({
      rule: "page-has-heading-one",
      severity: "warning",
      message: "Page should contain a level-1 heading (<h1>).",
    });
  }
  if (!/skip-link|skip to main/i.test(html)) {
    warnings.push({
      rule: "bypass-block",
      severity: "warning",
      message: "Consider providing a skip-to-main-content link.",
    });
  }
  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(html)) {
    errors.push({
      rule: "meta-viewport-zoom",
      severity: "error",
      message: "Viewport must not disable user pinch-zoom.",
    });
  }

  return {
    page,
    passed: errors.length === 0,
    errors,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// D1 Migration Expand-Contract Validation Helper (edge-safe pure TS)
// ---------------------------------------------------------------------------

interface MigrationIssue {
  code: string;
  statement: string;
  message: string;
}

interface MigrationValidationResult {
  ok: boolean;
  createdTables: string[];
  referencedTables: string[];
  issues: MigrationIssue[];
}

function validateD1MigrationSafety(
  sql: string,
  knownTables: ReadonlySet<string> = new Set()
): MigrationValidationResult {
  const withoutComments = sql
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  const statements = withoutComments
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 0);

  const createdTables: string[] = [];
  const referencedTables: string[] = [];
  const issues: MigrationIssue[] = [];
  const availableTables = new Set(knownTables);

  for (const stmt of statements) {
    if (/\bDROP\s+TABLE\b/i.test(stmt)) {
      issues.push({
        code: "destructive_drop_table",
        statement: stmt,
        message: "DROP TABLE violates expand-contract safety.",
      });
    }
    if (/\bDROP\s+COLUMN\b/i.test(stmt)) {
      issues.push({
        code: "destructive_drop_column",
        statement: stmt,
        message: "DROP COLUMN requires a separate contract phase after code stop-read.",
      });
    }
    if (/\bTRUNCATE\b/i.test(stmt)) {
      issues.push({
        code: "destructive_truncate",
        statement: stmt,
        message: "TRUNCATE is unsafe for zero-downtime migrations.",
      });
    }
    if (/\bALTER\s+TABLE\b[\s\S]*\bRENAME\s+COLUMN\b/i.test(stmt)) {
      issues.push({
        code: "breaking_rename_column",
        statement: stmt,
        message: "RENAME COLUMN breaks running Workers; expand with new column first.",
      });
    }
    if (
      /\bALTER\s+TABLE\b[\s\S]*\bADD\s+COLUMN\b/i.test(stmt) &&
      /\bNOT\s+NULL\b/i.test(stmt) &&
      !/\bDEFAULT\b/i.test(stmt)
    ) {
      issues.push({
        code: "not_null_without_default",
        statement: stmt,
        message: "Adding a NOT NULL column without DEFAULT breaks existing rows and old writers.",
      });
    }

    const createMatch = stmt.match(
      /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)/i
    );
    if (createMatch) {
      const tableName = createMatch[1];
      if (!/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(stmt)) {
        issues.push({
          code: "non_idempotent_create_table",
          statement: stmt,
          message: `CREATE TABLE ${tableName} should include IF NOT EXISTS.`,
        });
      }
      createdTables.push(tableName);
      availableTables.add(tableName);
    }

    const refRegex = /\bREFERENCES\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/gi;
    let refMatch = refRegex.exec(stmt);
    while (refMatch) {
      const target = refMatch[1];
      referencedTables.push(target);
      if (!availableTables.has(target)) {
        issues.push({
          code: "missing_fk_target",
          statement: stmt,
          message: `Foreign key references unknown table "${target}".`,
        });
      }
      refMatch = refRegex.exec(stmt);
    }
  }

  return {
    ok: issues.length === 0,
    createdTables,
    referencedTables,
    issues,
  };
}

// ---------------------------------------------------------------------------
// Canonical Browser & Device Viewport Matrix (PRJ-5207)
// ---------------------------------------------------------------------------

interface DeviceViewportSpec {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly engine: "chromium" | "webkit" | "gecko";
  readonly touch: boolean;
  readonly minTargetPx: number;
  readonly foldedHingePx?: number;
}

const DEVICE_VIEWPORT_MATRIX: readonly DeviceViewportSpec[] = Object.freeze([
  Object.freeze({
    id: "reflow-320",
    label: "WCAG 1.4.10 Reflow Narrow",
    width: 320,
    height: 568,
    dpr: 2,
    engine: "chromium",
    touch: true,
    minTargetPx: 24,
  }),
  Object.freeze({
    id: "android-phone-360",
    label: "Low-End Android Chrome",
    width: 360,
    height: 800,
    dpr: 2,
    engine: "chromium",
    touch: true,
    minTargetPx: 44,
  }),
  Object.freeze({
    id: "ios-iphone-390",
    label: "iOS Safari Standard",
    width: 390,
    height: 844,
    dpr: 3,
    engine: "webkit",
    touch: true,
    minTargetPx: 44,
  }),
  Object.freeze({
    id: "large-phone-600",
    label: "Large Phone Portrait",
    width: 600,
    height: 960,
    dpr: 2,
    engine: "chromium",
    touch: true,
    minTargetPx: 44,
  }),
  Object.freeze({
    id: "tablet-portrait-768",
    label: "iPad Safari Portrait",
    width: 768,
    height: 1024,
    dpr: 2,
    engine: "webkit",
    touch: true,
    minTargetPx: 44,
  }),
  Object.freeze({
    id: "tablet-landscape-1024",
    label: "Tablet Landscape",
    width: 1024,
    height: 768,
    dpr: 2,
    engine: "gecko",
    touch: true,
    minTargetPx: 44,
  }),
  Object.freeze({
    id: "desktop-1280",
    label: "Desktop Laptop (Chrome/Firefox)",
    width: 1280,
    height: 800,
    dpr: 1,
    engine: "gecko",
    touch: false,
    minTargetPx: 24,
  }),
  Object.freeze({
    id: "desktop-wide-1440",
    label: "Desktop Wide (Chromium)",
    width: 1440,
    height: 900,
    dpr: 2,
    engine: "chromium",
    touch: false,
    minTargetPx: 24,
  }),
  Object.freeze({
    id: "foldable-dual-1440",
    label: "Foldable Dual-Screen Spanning",
    width: 1440,
    height: 900,
    dpr: 2,
    engine: "chromium",
    touch: true,
    minTargetPx: 44,
    foldedHingePx: 32,
  }),
]);

// ===========================================================================
// 1. Account Flow E2E (signup -> signin -> save -> reopen -> delete)
// ===========================================================================

describe("slice-j: account flow E2E contracts (PRJ-5196)", () => {
  beforeEach(() => {
    resetSignupVelocity();
  });

  it("completes full signup -> logout -> signin -> save -> reopen -> cross-user guard -> delete lifecycle", async () => {
    const { env, stores } = createInMemoryEnv();
    const ip = "198.51.100.11";

    // Block disposable email signup
    const dispRes = await app.request(
      "/api/v1/auth/register",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify({
          email: "bot@mailinator.com",
          password: "strong-password-123",
        }),
      },
      env
    );
    expect(dispRes.status).toBe(400);
    expect(((await dispRes.json()) as { error: string }).error).toBe(
      "disposable_email_blocked"
    );

    // 1. Signup
    const regRes = await app.request(
      "/api/v1/auth/register",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "correct-horse-battery-staple",
          name: "Alice",
        }),
      },
      env
    );
    expect(regRes.status).toBe(201);
    const regCookie = extractCookieValue(regRes.headers.get("set-cookie"));
    expect(regCookie).toContain("meme_session=");
    expect(regRes.headers.get("set-cookie")).toContain("HttpOnly");
    const regJson = (await regRes.json()) as {
      ok: boolean;
      user: { id: string; email: string; role: string };
    };
    expect(regJson.ok).toBe(true);
    expect(regJson.user.email).toBe("alice@example.com");

    // Duplicate email blocked
    const dupRes = await app.request(
      "/api/v1/auth/register",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "another-password-123",
        }),
      },
      env
    );
    expect(dupRes.status).toBe(409);

    // Verify /auth/me authenticated
    const meRes = await app.request(
      "/api/v1/auth/me",
      { headers: { Cookie: regCookie } },
      env
    );
    expect(meRes.status).toBe(200);
    expect(
      ((await meRes.json()) as { authenticated: boolean }).authenticated
    ).toBe(true);

    // 2. Logout
    const outRes = await app.request(
      "/api/v1/auth/logout",
      { method: "POST", headers: { Cookie: regCookie } },
      env
    );
    expect(outRes.status).toBe(200);
    expect(stores.sessions.size).toBe(0);

    // Invalid password rejected
    const badLogin = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "wrong-password-xyz",
        }),
      },
      env
    );
    expect(badLogin.status).toBe(401);

    // 3. Signin
    const loginRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "correct-horse-battery-staple",
        }),
      },
      env
    );
    expect(loginRes.status).toBe(200);
    const aliceCookie = extractCookieValue(loginRes.headers.get("set-cookie"));
    expect(aliceCookie).toContain("meme_session=");

    // 4. Save meme
    const tpl = getTemplateById("approve-reject") ?? getTemplateById("lore-iceberg")!;
    const docPayload: MemeDocument = {
      schemaVersion: 1,
      templateId: tpl.id,
      width: tpl.width,
      height: tpl.height,
      layers: [
        {
          id: "headline",
          text: "Ship deterministic tests",
          x: 0.5,
          y: 0.2,
          maxWidth: 0.9,
          fontSize: 0.08,
          fontFamily: "Anton, sans-serif",
          fill: "#FFFFFF",
          stroke: "#000000",
          strokeWidth: 4,
          uppercase: true,
          align: "center",
          opacity: 1,
          hidden: false,
          locked: false,
          rotation: 0,
          shadowBlur: 0,
          shadowColor: "rgba(0,0,0,0.7)",
          effectPreset: "none",
          arcBend: 0,
          arcFlip: false,
          gradientEnabled: false,
          gradientAngle: 90,
          gradientStops: ["#6366f1", "#ec4899"],
        },
      ],
      captionMode: "long-lore-drop",
      captionText: "When the test matrix passes on the first try",
      createdBy: "human",
    };

    const saveRes = await app.request(
      "/api/v1/memes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: aliceCookie,
          "cf-connecting-ip": ip,
        },
        body: JSON.stringify(docPayload),
      },
      env
    );
    expect(saveRes.status).toBe(201);
    const saved = (await saveRes.json()) as {
      ok: boolean;
      id: string;
      slug: string;
      imageCdnUrl: string;
      rendered: boolean;
    };
    expect(saved.ok).toBe(true);
    expect(saved.slug.length).toBeGreaterThan(4);
    expect(stores.memes.size).toBe(1);
    expect(stores.r2Objects.has(`memes/${saved.slug}.png`)).toBe(true);

    // 5. Reopen meme & list memes
    const reopenRes = await app.request(`/api/v1/memes/${saved.slug}`, {}, env);
    expect(reopenRes.status).toBe(200);
    const reopened = (await reopenRes.json()) as {
      slug: string;
      templateId: string;
      imageCdnUrl: string | null;
      document: MemeDocument;
      igDryRun: { account: string };
    };
    expect(reopened.slug).toBe(saved.slug);
    expect(reopened.templateId).toBe(tpl.id);
    expect(reopened.imageCdnUrl).toBe(saved.imageCdnUrl);
    expect(reopened.document.layers[0].text).toBe("Ship deterministic tests");
    expect(reopened.igDryRun.account).toBe("@unsolicited.lore.drops");

    const listRes = await app.request("/api/v1/memes?limit=10", {}, env);
    expect(listRes.status).toBe(200);
    expect(((await listRes.json()) as { total: number }).total).toBe(1);

    // 6. Unauthorized and cross-user delete rejected
    const unauthDel = await app.request(
      `/api/v1/memes/${saved.slug}`,
      { method: "DELETE" },
      env
    );
    expect(unauthDel.status).toBe(401);

    const bobReg = await app.request(
      "/api/v1/auth/register",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.22",
        },
        body: JSON.stringify({
          email: "bob@example.com",
          password: "bob-password-12345",
        }),
      },
      env
    );
    expect(bobReg.status).toBe(201);
    const bobCookie = extractCookieValue(bobReg.headers.get("set-cookie"));
    const crossDel = await app.request(
      `/api/v1/memes/${saved.slug}`,
      { method: "DELETE", headers: { Cookie: bobCookie } },
      env
    );
    expect(crossDel.status).toBe(403);

    // 7. Owner delete removes D1 record & R2 object
    const delRes = await app.request(
      `/api/v1/memes/${saved.slug}`,
      { method: "DELETE", headers: { Cookie: aliceCookie } },
      env
    );
    expect(delRes.status).toBe(200);
    expect(stores.memes.size).toBe(0);
    expect(stores.r2Objects.has(`memes/${saved.slug}.png`)).toBe(false);

    const afterDel = await app.request(`/api/v1/memes/${saved.slug}`, {}, env);
    expect(afterDel.status).toBe(404);
  });

  it("enforces self-serve data export scrubbing and ordered account deletion cascade", () => {
    const exported = buildUserDataExport({
      user: {
        id: "usr_e2e_1",
        email: "alice@example.com",
        password_hash: "pbkdf2_sha256$leak",
        tokenHash: "secret-token-hash",
      },
      memes: [{ id: "m1", slug: "slug-1", secret: "webhook-leak" }],
      apiKeys: [{ id: "k1", name: "agent", key_hash: "hash-leak" }],
      queueItems: [{ id: "q1", slug: "slug-1" }],
      exportedAt: "2026-12-29T19:00:00.000Z",
    });

    const json = JSON.stringify(exported);
    for (const sensitive of SENSITIVE_EXPORT_FIELDS) {
      expect(json).not.toContain(`"${sensitive}"`);
    }
    expect(json).not.toContain("pbkdf2_sha256$leak");
    expect(json).not.toContain("webhook-leak");

    const rejected = planAccountDeletion({
      userId: "usr_e2e_1",
      confirmText: "yes",
      memeSlugs: ["slug-1"],
      sessionCount: 2,
      apiKeyCount: 1,
    });
    expect(rejected.ok).toBe(false);

    const planRes = planAccountDeletion({
      userId: "usr_e2e_1",
      confirmText: "DELETE",
      memeSlugs: ["slug-1", "slug-2"],
      sessionCount: 2,
      apiKeyCount: 1,
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;
    expect(planRes.plan.d1Steps.map((s) => s.table)).toEqual([
      "sessions",
      "api_keys",
      "memes",
      "users",
    ]);
    expect(planRes.plan.r2Keys).toEqual([
      "memes/slug-1.png",
      "memes/slug-2.png",
    ]);
  });
});

// ===========================================================================
// 2. Billing Test-Mode Lifecycle & Entitlements State Checks
// ===========================================================================

describe("slice-j: billing test-mode lifecycle state checks (PRJ-5197)", () => {
  it("preserves free-tier invariants and server-side plan entitlements", () => {
    expect(FREE_TIER_ALLOWANCE).toEqual({
      anonymousExportsPerDay: Infinity,
      watermarkFree: true,
      freeAiCreditsUsd: 0,
    });

    expect(getEntitlements("anonymous").watermarkFreeExport).toBe(true);
    expect(getEntitlements("anonymous").aiSpendCapUsd).toBe(0);
    expect(getEntitlements("free").aiSpendCapUsd).toBe(0);
    expect(PLAN_ENTITLEMENTS.pro.aiSpendCapUsd).toBe(5);

    expect(checkEntitlement("anonymous", "export").allowed).toBe(true);
    expect(checkEntitlement("anonymous", "saved_memes").reason).toBe(
      "account_required"
    );
    expect(
      checkEntitlement("free", "ai_spend", {
        estimatedUsd: 0.05,
        approvalConfirmed: false,
      }).reason
    ).toBe("approval_required");
    expect(
      checkEntitlement("pro", "ai_spend", {
        estimatedUsd: 0.05,
        currentAiSpendUsd: 0,
        approvalConfirmed: true,
        killSwitchEngaged: true,
      }).reason
    ).toBe("kill_switch");
  });

  it("walks grant -> gate -> idempotent debit -> partial refund -> double-refund block -> farming guard", () => {
    const ledger = new InMemoryCreditsLedger();
    ledger.grantCredits({
      userId: "u_bill",
      amountCents: 1_000,
      reason: "test_mode_topup",
      createdAtMs: 1_000,
    });

    const unapproved = ledger.chargeForJob({
      userId: "u_bill",
      jobId: "job_unapproved",
      amountCents: 200,
      approvalConfirmed: false,
    });
    expect(unapproved.ok).toBe(false);
    if (!unapproved.ok) expect(unapproved.error).toBe("approval_required");

    const charge1 = ledger.chargeForJob({
      userId: "u_bill",
      jobId: "job_multi",
      amountCents: 400,
      approvalConfirmed: true,
      createdAtMs: 2_000,
    });
    expect(charge1.ok).toBe(true);
    if (!charge1.ok) return;
    expect(charge1.idempotent).toBe(false);
    expect(charge1.balanceCents).toBe(600);

    // Idempotent retry prevents double-charge
    const chargeRetry = ledger.chargeForJob({
      userId: "u_bill",
      jobId: "job_multi",
      amountCents: 400,
      approvalConfirmed: true,
      createdAtMs: 2_500,
    });
    expect(chargeRetry.ok).toBe(true);
    if (!chargeRetry.ok) return;
    expect(chargeRetry.idempotent).toBe(true);
    expect(chargeRetry.balanceCents).toBe(600);

    // Partial refund: 2 of 4 delivered => 50% refunded (200 cents)
    expect(computePartialRefundRatio(2, 4)).toBeCloseTo(0.5);
    const partial = ledger.refundJob({
      userId: "u_bill",
      jobId: "job_multi",
      reason: "2 variants failed",
      deliveredCount: 2,
      requestedCount: 4,
      createdAtMs: 3_000,
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.refundedCents).toBe(200);
    expect(partial.balanceCents).toBe(800);

    // Double-refund blocked
    const dupRefund = ledger.refundJob({
      userId: "u_bill",
      jobId: "job_multi",
      reason: "duplicate",
    });
    expect(dupRefund.ok).toBe(false);
    if (!dupRefund.ok) expect(dupRefund.error).toBe("already_refunded");

    // Credit farming burst detection
    const t0 = 1_700_000_000_000;
    const farming = detectCreditFarming([
      { userId: "f1", email: "a@yopmail.com", ip: "192.0.2.1", createdAtMs: t0 },
      { userId: "f2", email: "b@example.com", ip: "198.51.100.5", createdAtMs: t0 },
      { userId: "f3", email: "c@example.com", ip: "198.51.100.5", createdAtMs: t0 + 5_000 },
      { userId: "f4", email: "d@example.com", ip: "198.51.100.5", createdAtMs: t0 + 10_000 },
    ]);
    expect(farming.flagged).toBe(true);
    expect(farming.signals.map((s) => s.reason)).toEqual(
      expect.arrayContaining(["disposable_email", "ip_burst"])
    );
  });

  it("blocks unapproved paid AI generation on live /api/v1/ai/generate with 402", async () => {
    const res = await app.request("/api/v1/ai/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "198.51.100.123",
      },
      body: JSON.stringify({ kind: "ai-image-draft", count: 2 }),
    });
    expect(res.status).toBe(402);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toBe("approval_required");
  });
});

// ===========================================================================
// 3. Deterministic SVG / PNG / JPG / GIF / MP4 Spec Hash Invariants
// ===========================================================================

describe("slice-j: deterministic SVG/PNG/JPG/GIF/MP4 spec hash invariants (PRJ-5198, PRJ-5199)", () => {
  const baseDoc: MemeDocument = {
    schemaVersion: 1,
    templateId: "classic-macro",
    width: 1080,
    height: 1350,
    layers: [
      {
        id: "top",
        text: "WHEN GOLDEN HASHES MATCH",
        x: 0.5,
        y: 0.12,
        maxWidth: 0.9,
        fontSize: 0.075,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
        opacity: 1,
        hidden: false,
        locked: false,
        rotation: 0,
        shadowBlur: 0,
        shadowColor: "rgba(0,0,0,0.7)",
        effectPreset: "none",
        arcBend: 0,
        arcFlip: false,
        gradientEnabled: false,
        gradientAngle: 90,
        gradientStops: ["#6366f1", "#ec4899"],
      },
    ],
    captionMode: "short",
    createdBy: "human",
  };

  it("produces identical canonical JSON and SHA-256 hash regardless of key order", () => {
    const reordered = {
      createdBy: baseDoc.createdBy,
      captionMode: baseDoc.captionMode,
      layers: baseDoc.layers,
      height: baseDoc.height,
      width: baseDoc.width,
      templateId: baseDoc.templateId,
      schemaVersion: baseDoc.schemaVersion,
    } as MemeDocument;

    const c1 = canonicalizeMemeDocument(baseDoc);
    const c2 = canonicalizeMemeDocument(reordered);
    expect(c1).toBe(c2);
    expect(sha256Hex(c1)).toBe(sha256Hex(c2));
    expect(sha256Hex(c1)).toMatch(/^[0-9a-f]{64}$/);

    const roundTrip = validateSpecPortabilityRoundTrip(baseDoc);
    expect(roundTrip.ok).toBe(true);
    expect(roundTrip.issues).toEqual([]);

    const schema = exportMemeDocumentJsonSchema();
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });

  it("generates byte-identical SVG output across repeated calls for multiple formats", () => {
    const formats = [
      "viral-news",
      "approve-reject",
      "classic-macro",
      "youtube-thumbnail",
    ] as const;

    const emptyImages = new Map<number, string>();
    const hashes = new Set<string>();

    for (const format of formats) {
      const req = CreatePostRequestSchema.parse({
        format,
        headline: "GOLDEN *HASH* INVARIANT",
        topText: "TOP LINE",
        bottomText: "BOTTOM LINE",
        rejectText: "FLAKE",
        approveText: "DETERMINISTIC",
        persist: false,
      });
      const svgA = buildPostSvg(req, emptyImages);
      const svgB = buildPostSvg(req, emptyImages);
      expect(svgA).toBe(svgB);
      expect(svgA).toContain("<svg");
      expect(svgA).toContain("</svg>");
      const digest = sha256Hex(svgA);
      expect(digest).toBe(sha256Hex(svgB));
      hashes.add(digest);
    }

    expect(hashes.size).toBe(formats.length);

    const genericA = buildGenericTemplateSvg(
      {
        width: 800,
        height: 600,
        artworkSvg: `<svg viewBox="0 0 800 600"><rect width="800" height="600" fill="#111827"/></svg>`,
      },
      baseDoc.layers
    );
    const genericB = buildGenericTemplateSvg(
      {
        width: 800,
        height: 600,
        artworkSvg: `<svg viewBox="0 0 800 600"><rect width="800" height="600" fill="#111827"/></svg>`,
      },
      baseDoc.layers
    );
    expect(sha256Hex(genericA)).toBe(sha256Hex(genericB));
  });

  it("keeps PNG, JPG, GIF, MP4, and WebM render descriptors & validation deterministic", () => {
    const pngDescA = buildHeadlessRenderDescriptor(baseDoc, {
      format: "png",
      scale: 1,
    });
    const pngDescB = buildHeadlessRenderDescriptor(baseDoc, {
      format: "png",
      scale: 1,
    });
    expect(pngDescA.cacheKey).toBe(pngDescB.cacheKey);

    const jpgDesc = buildHeadlessRenderDescriptor(baseDoc, {
      format: "jpeg",
      scale: 1,
      quality: 0.9,
    });
    expect(jpgDesc.cacheKey).not.toBe(pngDescA.cacheKey);

    // Export presets cover IG/X/Discord/WhatsApp
    expect(PLATFORM_EXPORT_PRESETS.length).toBeGreaterThanOrEqual(7);
    expect(getPlatformExportPreset("ig-portrait")?.height).toBe(1350);

    // GIF / MP4 / WebM animated spec checks
    const gifOk = validateAnimatedRenderRequest({
      document: baseDoc,
      format: "gif",
      fps: 15,
      durationMs: 2_000,
    });
    expect(gifOk.ok).toBe(true);
    if (gifOk.ok) {
      expect(gifOk.codec).toBe("gif89a");
      expect(gifOk.totalFrames).toBe(30);
    }

    const gifTooFast = validateAnimatedRenderRequest({
      document: baseDoc,
      format: "gif",
      fps: 60,
      durationMs: 2_000,
    });
    expect(gifTooFast.ok).toBe(false);

    const mp4Ok = validateAnimatedRenderRequest({
      document: baseDoc,
      format: "mp4",
      fps: 30,
      durationMs: 3_000,
    });
    expect(mp4Ok.ok).toBe(true);
    if (mp4Ok.ok) {
      expect(mp4Ok.codec).toBe("h264/yuv420p");
      expect(mp4Ok.totalFrames).toBe(90);
    }

    const webmOk = validateAnimatedRenderRequest({
      document: baseDoc,
      format: "webm",
      fps: 24,
      durationMs: 2_500,
    });
    expect(webmOk.ok).toBe(true);
    if (webmOk.ok) expect(webmOk.codec).toBe("vp9/opus-none");

    // Batch render manifest deterministic up to 50 items and rejects 51
    const batchItems = Array.from({ length: 50 }, (_, i) => ({
      id: `item-${i + 1}`,
      document: baseDoc,
      format: (i % 2 === 0 ? "png" : "jpeg") as "png" | "jpeg",
      scale: 1 as const,
      quality: 0.9,
    }));
    const manifestA = buildBatchRenderManifest(
      { items: batchItems },
      { createdAtIso: "2026-12-29T00:00:00.000Z" }
    );
    const manifestB = buildBatchRenderManifest(
      { items: batchItems },
      { createdAtIso: "2026-12-29T00:00:00.000Z" }
    );
    expect(manifestA.batchId).toBe(manifestB.batchId);
    expect(manifestA.totalItems).toBe(50);

    const tooMany = validateBatchRenderRequest({
      items: [...batchItems, { document: baseDoc, format: "png", scale: 1 }],
    });
    expect(tooMany.ok).toBe(false);
  });

  it("renders valid deterministic PNG bytes on /api/v1/posts/render and verifies HMAC hotlink URLs", async () => {
    const payload = {
      format: "viral-news",
      headline: "DETERMINISTIC *EDGE* RENDER",
      persist: false,
    };
    const r1 = await app.request("/api/v1/posts/render", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "198.51.100.130",
      },
      body: JSON.stringify(payload),
    });
    const r2 = await app.request("/api/v1/posts/render", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "198.51.100.131",
      },
      body: JSON.stringify(payload),
    });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.headers.get("content-type")).toBe("image/png");

    const b1 = new Uint8Array(await r1.arrayBuffer());
    const b2 = new Uint8Array(await r2.arrayBuffer());
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    expect(Array.from(b1.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(await webCryptoSha256Hex(b1)).toBe(await webCryptoSha256Hex(b2));

    // Signed hotlink HMAC invariants
    const sig = hmacSha256Hex("test-secret", "canonical-payload");
    expect(timingSafeEqualHex(sig, hmacSha256Hex("test-secret", "canonical-payload"))).toBe(
      true
    );
    const signed = buildSignedHotlinkUrl({
      assetKey: "memes/golden.png",
      secret: "test-secret",
      ttlSeconds: 300,
      nowEpochSeconds: 1_700_000_000,
    });
    expect(
      verifySignedHotlinkUrl({
        url: signed.url,
        secret: "test-secret",
        nowEpochSeconds: 1_700_000_100,
      }).ok
    ).toBe(true);
    expect(
      verifySignedHotlinkUrl({
        url: signed.url,
        secret: "test-secret",
        nowEpochSeconds: 1_700_000_400,
      })
    ).toMatchObject({ ok: false, reason: "expired" });
    expect(
      verifySignedHotlinkUrl({
        url: `${signed.url}0`,
        secret: "test-secret",
        nowEpochSeconds: 1_700_000_100,
      })
    ).toMatchObject({ ok: false, reason: "invalid_signature" });
  });
});

// ===========================================================================
// 4. Embedded Anton Font Determinism Check
// ===========================================================================

describe("slice-j: embedded Anton font determinism check (PRJ-5199)", () => {
  it("decodes embedded Anton SFNT/TrueType font deterministically with valid header and stable SHA-256", async () => {
    expect(ANTON_FONT_BASE64.length).toBeGreaterThan(50_000);

    const decode = () => {
      const bin = atob(ANTON_FONT_BASE64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes;
    };

    const bytesA = decode();
    const bytesB = decode();
    expect(bytesA.byteLength).toBe(bytesB.byteLength);
    expect(bytesA.byteLength).toBeGreaterThan(100_000);

    // SFNT TrueType scalar type: 0x00010000
    expect(Array.from(bytesA.slice(0, 4))).toEqual([0x00, 0x01, 0x00, 0x00]);

    const hashA = await webCryptoSha256Hex(bytesA);
    const hashB = await webCryptoSha256Hex(bytesB);
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ===========================================================================
// 5. Concurrent Rate-Limit & Quota Abuse Burst Test
// ===========================================================================

describe("slice-j: concurrent rate-limit & quota abuse burst tests (PRJ-5200)", () => {
  beforeEach(() => {
    resetSignupVelocity();
  });

  it("enforces exact token ceiling under a 250-request concurrent burst", async () => {
    const limiter = new InMemoryTokenBucketLimiter();
    const now = 5_000_000;
    const limit = 30;

    const results = await Promise.all(
      Array.from({ length: 250 }, () =>
        Promise.resolve(limiter.check("anon:203.0.113.99:write", limit, 60_000, now))
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const denied = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(limit);
    expect(denied).toHaveLength(220);
    expect(denied.every((r) => r.remaining === 0 && r.retryAfterSeconds >= 1)).toBe(
      true
    );
  });

  it("throttles burst middleware traffic with 429 while keeping health/ready exempt", async () => {
    const limiter = new InMemoryTokenBucketLimiter();
    const testApp = new Hono();
    testApp.use(
      "/api/v1/*",
      createRateLimitMiddleware(limiter, undefined, { now: () => 9_000_000 })
    );
    testApp.get("/api/v1/health", (c) => c.json({ ok: true }));
    testApp.get("/api/v1/ready", (c) => c.json({ ok: true }));
    testApp.post("/api/v1/auth/login", (c) => c.json({ ok: true }));

    const headers = { "cf-connecting-ip": "203.0.113.55" };
    const authLimit = RATE_LIMIT_TIERS.anon.auth.limit;

    const burst = await Promise.all(
      Array.from({ length: authLimit + 15 }, () =>
        testApp.request("/api/v1/auth/login", { method: "POST", headers })
      )
    );
    const okCount = burst.filter((r) => r.status === 200).length;
    const throttled = burst.filter((r) => r.status === 429);
    expect(okCount).toBe(authLimit);
    expect(throttled).toHaveLength(15);
    expect(throttled[0].headers.get("Retry-After")).not.toBeNull();
    expect(throttled[0].headers.get("RateLimit-Remaining")).toBe("0");

    // Health and ready stay 200 even while auth bucket is exhausted
    expect((await testApp.request("/api/v1/health", { headers })).status).toBe(200);
    expect((await testApp.request("/api/v1/ready", { headers })).status).toBe(200);

    // Tier matrix denies anon on costly/write categories
    expect(getEndpointRateLimit("publish", "anon").limit).toBe(0);
    expect(getEndpointRateLimit("upload", "anon").limit).toBe(0);
    expect(getEndpointRateLimit("ai_gen", "anon").limit).toBe(0);
    expect(ENDPOINT_RATE_LIMIT_MATRIX.ai_gen.failClosedOnStoreError).toBe(true);
  });

  it("triggers signup velocity, agent key anomaly, and cost-exhaustion alarms under abuse", () => {
    const t0 = 1_700_000_000_000;
    const attempts = Array.from({ length: 7 }, (_, i) =>
      checkSignupVelocity("203.0.113.88", t0 + i * 1_000, { maxPerHour: 5 })
    );
    expect(attempts.filter((a) => a.allowed)).toHaveLength(5);
    expect(attempts.filter((a) => !a.allowed)).toHaveLength(2);

    const anomaly = detectAgentKeyAnomaly(
      Array.from({ length: 20 }, (_, i) => ({
        keyPrefix: "meme_badkey",
        status: i < 15 ? 429 : 200,
        ts: t0 + i * 500,
      }))
    );
    expect(anomaly.flagged).toHaveLength(1);
    expect(anomaly.flagged[0].keyPrefix).toBe("meme_badkey");

    const alarm = evaluateCostExhaustionAlarm({
      currentCostUsd: 4.8,
      budgetCapUsd: 5.0,
      requestsPerSecond: 120,
      baselineRps: 10,
      throttleRatio: 0.35,
    });
    expect(alarm.level).toBe("critical");
    expect(alarm.shouldPageOps).toBe(true);
    expect(alarm.shouldShedAiGen).toBe(true);
  });
});

// ===========================================================================
// 6. Export / Render Queue Spike Load Test
// ===========================================================================

describe("slice-j: export & render queue spike load tests (PRJ-5201, PRJ-5202)", () => {
  it("handles concurrent render + read spikes with zero 5xx errors and valid SLOs", async () => {
    const readLatencies: number[] = [];
    const readResponses = await Promise.all(
      Array.from({ length: 40 }, async (_, idx) => {
        const start = performance.now();
        const res = await app.request("/api/v1/templates", {
          headers: { "cf-connecting-ip": `198.51.101.${(idx % 10) + 1}` },
        });
        readLatencies.push(performance.now() - start);
        return res;
      })
    );
    expect(readResponses.every((r) => r.status === 200)).toBe(true);
    expect(readResponses.some((r) => r.status >= 500)).toBe(false);

    const renderLatencies: number[] = [];
    const renderResponses = await Promise.all(
      Array.from({ length: 12 }, async (_, idx) => {
        const start = performance.now();
        const res = await app.request("/api/v1/posts/render", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": `198.51.102.${idx + 1}`,
          },
          body: JSON.stringify({
            format: idx % 2 === 0 ? "viral-news" : "classic-macro",
            headline: `SPIKE LOAD TEST ${idx + 1}`,
            topText: "CONCURRENT",
            bottomText: "RENDER OK",
            persist: false,
          }),
        });
        renderLatencies.push(performance.now() - start);
        return res;
      })
    );

    expect(renderResponses.every((r) => r.status === 200)).toBe(true);
    const p95Read = percentile(readLatencies, 95);
    const p95Render = percentile(renderLatencies, 95);
    expect(p95Read).toBeLessThan(2_000);
    expect(p95Render).toBeLessThan(10_000);

    const slo = evaluateSloThresholds({
      totalRequests: readResponses.length + renderResponses.length,
      errorCount: 0,
      totalExports: renderResponses.length,
      exportFailures: 0,
      apiLatencyP95Ms: Math.round(p95Read),
      uptimePct: 100,
    });
    expect(slo.overallSeverity).toBe("healthy");
  });

  it("recovers a 100-item overdue queue spike with strict anti-burst spacing and role gates", () => {
    const nowMs = Date.parse("2026-12-29T12:00:00.000Z");
    const minSpacingMs = 3_600_000;

    const overdueItems = Array.from({ length: 100 }, (_, i) => ({
      id: `q_${i}`,
      slug: `post-${i}`,
      status: "scheduled" as const,
      scheduledAt: new Date(nowMs - (100 - i) * 60_000).toISOString(),
    }));
    const existingFuture = {
      id: "q_future",
      slug: "already-scheduled",
      status: "scheduled" as const,
      scheduledAt: new Date(nowMs + 2 * minSpacingMs).toISOString(),
    };

    const recovered = recoverMissedSlots(
      [...overdueItems, existingFuture],
      nowMs,
      minSpacingMs
    );
    expect(recovered.recoveredIds).toHaveLength(100);

    const activeTimestamps = recovered.items
      .filter((i) => i.status === "scheduled")
      .map((i) => Date.parse(i.scheduledAt))
      .sort((a, b) => a - b);

    for (let i = 1; i < activeTimestamps.length; i += 1) {
      expect(activeTimestamps[i] - activeTimestamps[i - 1]).toBeGreaterThanOrEqual(
        minSpacingMs
      );
    }

    // Shift, swap, digest, reconciliation, and approval gate sanity
    const shifted = shiftQueueSchedule(
      [{ id: "a", scheduledAt: new Date(nowMs).toISOString(), status: "scheduled" as const }],
      minSpacingMs
    );
    expect(Date.parse(shifted[0].scheduledAt)).toBe(nowMs + minSpacingMs);

    const swapped = swapQueueOrder(
      [
        { id: "a", scheduledAt: "2026-12-29T12:00:00.000Z" },
        { id: "b", scheduledAt: "2026-12-29T13:00:00.000Z" },
      ],
      "a",
      "b"
    );
    expect(swapped[0].scheduledAt).toBe("2026-12-29T13:00:00.000Z");

    const digest = buildDailyDigest(overdueItems.slice(0, 3), "2026-12-29", nowMs);
    expect(digest.total).toBe(3);
    expect(digest.overdueCount).toBe(3);

    const recon = reconcileQueueWithPublished(
      [
        { slug: "post-1", status: "posted" },
        { slug: "post-2", status: "posted" },
      ],
      ["post-1", "ig-extra"]
    );
    expect(recon).toEqual({
      matched: ["post-1"],
      missingFromIg: ["post-2"],
      unexpectedOnIg: ["ig-extra"],
    });

    expect(
      evaluateApprovalTransition({
        currentState: "approved",
        action: "publish",
        actorRole: "system",
        autoPostAllowed: false,
      })
    ).toMatchObject({ allowed: false, reason: "auto_post_disabled" });
  });
});

// ===========================================================================
// 7. Static HTML Accessibility Sanity Checks (PRJ-5203)
// ===========================================================================

describe("slice-j: static HTML a11y sanity checks (PRJ-5203)", () => {
  // Structural mirrors of apps/web/public/{accessibility,api-docs,status}.html
  // (inlined so this test stays 100% edge-safe without node:fs).
  const ACCESSIBILITY_HTML_SPEC = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Accessibility Statement — meme.humza.website</title></head><body><a class="skip-link" href="#main-content">Skip to main content</a><header role="banner"><nav aria-label="Primary navigation"><a href="/">Studio</a></nav></header><main id="main-content" tabindex="-1"><h1>Accessibility Statement</h1><div role="status" aria-live="polite" aria-atomic="true"></div></main><footer role="contentinfo"><a href="/">Return</a></footer></body></html>`;
  const API_DOCS_HTML_SPEC = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>API Docs — meme.humza.website</title></head><body><header><nav aria-label="Primary"><a href="/">Studio</a></nav></header><main><h1>Interactive API Reference</h1><input id="search" type="search" aria-label="Filter endpoints" /></main><footer><a href="/">Home</a></footer></body></html>`;
  const STATUS_HTML_SPEC = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>API Status &amp; Changelog — meme.humza.website</title></head><body><header><nav aria-label="Primary"><a href="/">Studio</a></nav></header><main><section aria-label="Live platform stats"></section></main><footer><a href="/">Home</a></footer></body></html>`;

  it("passes zero-error landmark/meta/zoom audits on accessibility, api-docs, and status HTML specs", () => {
    const a11yRes = auditHtmlA11y(ACCESSIBILITY_HTML_SPEC, "accessibility.html");
    expect(a11yRes.passed).toBe(true);
    expect(a11yRes.errors).toEqual([]);
    expect(a11yRes.warnings).toEqual([]);

    const apiDocsRes = auditHtmlA11y(API_DOCS_HTML_SPEC, "api-docs.html");
    expect(apiDocsRes.passed).toBe(true);
    expect(apiDocsRes.errors).toEqual([]);

    const statusRes = auditHtmlA11y(STATUS_HTML_SPEC, "status.html");
    expect(statusRes.passed).toBe(true);
    expect(statusRes.warnings.map((w) => w.rule)).toContain("page-has-heading-one");
  });

  it("flags missing lang, title, main, and disabled zoom on invalid HTML", () => {
    const broken = `<html><head><meta name="viewport" content="width=device-width, user-scalable=no"></head><body><nav></nav></body></html>`;
    const res = auditHtmlA11y(broken, "broken.html");
    expect(res.passed).toBe(false);
    const rules = res.errors.map((e) => e.rule);
    expect(rules).toEqual(
      expect.arrayContaining([
        "html-has-lang",
        "document-title",
        "landmark-main",
        "meta-viewport-zoom",
      ])
    );
  });
});

// ===========================================================================
// 8. D1 Migration Expand-Contract Validation Helpers (PRJ-5204)
// ===========================================================================

describe("slice-j: D1 migration expand-contract validation (PRJ-5204)", () => {
  // Canonical table graph mirroring apps/api/migrations/0001_init.sql & 0002_extended_schema.sql
  const MIGRATION_0001 = `
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS verifications (id TEXT PRIMARY KEY, identifier TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS memes (id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES templates(id), owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS ai_usage_ledger (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS ig_queue_items (id TEXT PRIMARY KEY, meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE);
  `;

  const MIGRATION_0002 = `
    CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS renders (id TEXT PRIMARY KEY, meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE, asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS credits_ledger (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS collections (id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS collection_items (collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE, meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS signals (id TEXT PRIMARY KEY, meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, target_type TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_log (id TEXT PRIMARY KEY, actor_type TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS webhooks (id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS idempotency_keys (key TEXT PRIMARY KEY, scope TEXT NOT NULL);
  `;

  it("validates 0001_init and 0002_extended_schema as idempotent expand-safe DDL with valid FK graph", () => {
    const m1 = validateD1MigrationSafety(MIGRATION_0001);
    expect(m1.ok).toBe(true);
    expect(m1.createdTables).toHaveLength(9);
    expect(m1.issues).toEqual([]);

    const m2 = validateD1MigrationSafety(MIGRATION_0002, new Set(m1.createdTables));
    expect(m2.ok).toBe(true);
    expect(m2.createdTables).toHaveLength(10);
    expect(m2.issues).toEqual([]);
  });

  it("rejects destructive drops, column renames, NOT NULL without DEFAULT, and dangling FKs", () => {
    const badSql = `
      CREATE TABLE bad_table (id TEXT PRIMARY KEY, ghost_id TEXT REFERENCES missing_tbl(id));
      ALTER TABLE users ADD COLUMN required_col TEXT NOT NULL;
      ALTER TABLE users RENAME COLUMN name TO full_name;
      DROP COLUMN users.legacy_col;
      DROP TABLE old_sessions;
    `;
    const res = validateD1MigrationSafety(badSql, new Set(["users"]));
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "non_idempotent_create_table",
        "missing_fk_target",
        "not_null_without_default",
        "breaking_rename_column",
        "destructive_drop_column",
        "destructive_drop_table",
      ])
    );
  });
});

// ===========================================================================
// 9. Browser & Device Viewport Matrix Definitions (PRJ-5206, PRJ-5207)
// ===========================================================================

describe("slice-j: browser & device viewport matrix (PRJ-5206, PRJ-5207)", () => {
  it("covers all required engines, reflow, touch ergonomics, desktop, and foldable specs", () => {
    const ids = new Set(DEVICE_VIEWPORT_MATRIX.map((d) => d.id));
    expect(ids.size).toBe(DEVICE_VIEWPORT_MATRIX.length);

    const engines = new Set(DEVICE_VIEWPORT_MATRIX.map((d) => d.engine));
    expect(engines).toEqual(new Set(["chromium", "webkit", "gecko"]));

    for (const d of DEVICE_VIEWPORT_MATRIX) {
      expect(d.width).toBeGreaterThanOrEqual(320);
      expect(d.height).toBeGreaterThanOrEqual(568);
      expect(d.dpr).toBeGreaterThanOrEqual(1);
      expect(d.minTargetPx).toBeGreaterThanOrEqual(24);
      if (d.touch && d.width >= 360) {
        expect(d.minTargetPx).toBeGreaterThanOrEqual(44);
      }
    }

    const foldable = DEVICE_VIEWPORT_MATRIX.find((d) => d.id === "foldable-dual-1440");
    expect(foldable?.foldedHingePx).toBeGreaterThan(0);
  });
});
