import { beforeEach, describe, expect, it } from "vitest";
import { app, featureFlags } from "./index";
import {
  clearAuditEvents,
  clearTelemetryEvents,
  listAuditEvents,
  listTelemetryEvents,
  recordAuditEvent,
  recordTelemetryEvent,
} from "./lib/admin";
import { SESSION_COOKIE_NAME, sha256Hex } from "./lib/auth";
import { InMemoryFeatureFlagStore } from "./lib/feature-flags";

interface MockUserRow {
  id: string;
  email: string | null;
  name: string | null;
  username: string | null;
  role: string;
}

interface MockApiKeyRow {
  user_id: string;
  key_id: string;
  key_hash: string;
  scopes_json: string;
}

function createMockDb(users: MockUserRow[], sessions: Record<string, string>, apiKeys: MockApiKeyRow[] = []): D1Database {
  const userById = new Map(users.map((u) => [u.id, u]));

  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) {
          bound = args;
          return statement;
        },
        async first<T>() {
          if (sql.includes("FROM api_keys k") && sql.includes("JOIN users u")) {
            const keyHash = String(bound[0]);
            const key = apiKeys.find((k) => k.key_hash === keyHash);
            if (!key) return null;
            const user = userById.get(key.user_id);
            if (!user) return null;
            return { ...user, key_id: key.key_id } as T;
          }
          if (sql.includes("SELECT scopes_json FROM api_keys")) {
            const keyHash = String(bound[0]);
            const userId = String(bound[1]);
            const key = apiKeys.find((k) => k.key_hash === keyHash && k.user_id === userId);
            return (key ? { scopes_json: key.scopes_json } : null) as T;
          }
          if (sql.includes("FROM sessions s") && sql.includes("JOIN users u")) {
            const token = String(bound[0]);
            const userId = sessions[token];
            if (!userId) return null;
            return (userById.get(userId) ?? null) as T;
          }
          return null;
        },
        async run() {
          return { success: true, meta: {} };
        },
        async all() {
          return { results: [], success: true, meta: {} };
        },
      };
      return statement;
    },
  } as unknown as D1Database;
}

describe("feature flags & admin observability API", () => {
  beforeEach(() => {
    clearAuditEvents();
    clearTelemetryEvents();
    featureFlags.setFlag("ai_generation_enabled", false, "test-reset");
    featureFlags.setFlag("instagram_auto_post_enabled", false, "test-reset");
    featureFlags.setFlag("anonymous_export_enabled", true, "test-reset");
    clearAuditEvents();
  });

  it("returns safe default flags from GET /api/v1/flags", async () => {
    const res = await app.request("/api/v1/flags");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      flags: Record<string, boolean>;
      definitions: Array<{ key: string; killSwitch: boolean }>;
    };
    expect(json.flags.ai_generation_enabled).toBe(false);
    expect(json.flags.instagram_auto_post_enabled).toBe(false);
    expect(json.flags.anonymous_export_enabled).toBe(true);
    expect(json.flags.public_gallery_enabled).toBe(true);
    expect(json.flags.byo_uploads_enabled).toBe(true);
    expect(json.flags.mcp_server_enabled).toBe(true);
    expect(json.definitions.length).toBe(6);
  });

  it("blocks anonymous and non-admin users with 403 on all admin routes", async () => {
    const db = createMockDb(
      [{ id: "usr_1", email: "regular@example.com", name: "Regular", username: null, role: "registered" }],
      { regular_token: "usr_1" }
    );
    const env = { DB: db, ADMIN_EMAILS: "admin@example.com" };

    // Anonymous requests
    expect((await app.request("/api/v1/admin/overview", {}, env)).status).toBe(403);
    expect((await app.request("/api/v1/admin/audit", {}, env)).status).toBe(403);
    expect(
      (
        await app.request(
          "/api/v1/admin/flags/ai_generation_enabled",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ enabled: true }),
          },
          env
        )
      ).status
    ).toBe(403);

    // Non-admin authenticated user
    const userHeaders = { Cookie: `${SESSION_COOKIE_NAME}=regular_token` };
    expect((await app.request("/api/v1/admin/overview", { headers: userHeaders }, env)).status).toBe(403);
    expect((await app.request("/api/v1/admin/audit", { headers: userHeaders }, env)).status).toBe(403);
    expect(
      (
        await app.request(
          "/api/v1/admin/flags/ai_generation_enabled",
          {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ enabled: true }),
          },
          env
        )
      ).status
    ).toBe(403);
  });

  it("allows admin via ADMIN_EMAILS to toggle flags, inspect overview, and records an audit event", async () => {
    const db = createMockDb(
      [{ id: "usr_admin", email: "ops@meme.humza.website", name: "Ops", username: null, role: "registered" }],
      { admin_token: "usr_admin" }
    );
    const env = { DB: db, ADMIN_EMAILS: "other@example.com, OPS@meme.humza.website", ENVIRONMENT: "test" };
    const headers = {
      Cookie: `${SESSION_COOKIE_NAME}=admin_token`,
      "Content-Type": "application/json",
    };

    const toggleRes = await app.request(
      "/api/v1/admin/flags/ai_generation_enabled",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ enabled: true }),
      },
      env
    );
    expect(toggleRes.status).toBe(200);
    const toggleJson = (await toggleRes.json()) as {
      ok: boolean;
      flag: { key: string; enabled: boolean };
    };
    expect(toggleJson.ok).toBe(true);
    expect(toggleJson.flag.enabled).toBe(true);

    // Public flags reflect toggle
    const flagsRes = await app.request("/api/v1/flags", {}, env);
    const flagsJson = (await flagsRes.json()) as { flags: Record<string, boolean> };
    expect(flagsJson.flags.ai_generation_enabled).toBe(true);

    // Audit endpoint contains the flag toggle event
    const auditRes = await app.request("/api/v1/admin/audit", { headers }, env);
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as {
      ok: boolean;
      events: Array<{ actor: string; action: string; target: string }>;
      total: number;
    };
    expect(auditJson.ok).toBe(true);
    expect(auditJson.total).toBe(1);
    expect(auditJson.events[0].actor).toBe("ops@meme.humza.website");
    expect(auditJson.events[0].action).toBe("flag.toggled");
    expect(auditJson.events[0].target).toBe("ai_generation_enabled");

    // Overview returns runtime summary
    const overviewRes = await app.request("/api/v1/admin/overview", { headers }, env);
    expect(overviewRes.status).toBe(200);
    const overviewJson = (await overviewRes.json()) as {
      ok: boolean;
      environment: string;
      auditCount: number;
      bindings: { d1: boolean; r2: boolean };
    };
    expect(overviewJson.ok).toBe(true);
    expect(overviewJson.environment).toBe("test");
    expect(overviewJson.auditCount).toBe(1);
    expect(overviewJson.bindings.d1).toBe(true);
    expect(overviewJson.bindings.r2).toBe(false);
  });

  it("enforces API key admin scopes (admin:read vs admin:write)", async () => {
    const readKey = "meme_read_key_123";
    const writeKey = "meme_write_key_456";
    const db = createMockDb(
      [{ id: "usr_agent", email: "agent@example.com", name: "Agent", username: null, role: "registered" }],
      {},
      [
        {
          user_id: "usr_agent",
          key_id: "key_read",
          key_hash: await sha256Hex(readKey),
          scopes_json: JSON.stringify(["admin:read"]),
        },
        {
          user_id: "usr_agent",
          key_id: "key_write",
          key_hash: await sha256Hex(writeKey),
          scopes_json: JSON.stringify(["admin:write"]),
        },
      ]
    );
    const env = { DB: db };

    // Read key can read overview and audit, but cannot mutate flags
    expect(
      (await app.request("/api/v1/admin/overview", { headers: { Authorization: `Bearer ${readKey}` } }, env)).status
    ).toBe(200);
    expect(
      (await app.request("/api/v1/admin/audit", { headers: { Authorization: `Bearer ${readKey}` } }, env)).status
    ).toBe(200);
    expect(
      (
        await app.request(
          "/api/v1/admin/flags/ai_generation_enabled",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${readKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ enabled: true }),
          },
          env
        )
      ).status
    ).toBe(403);

    // Write key can read and mutate flags
    expect(
      (
        await app.request(
          "/api/v1/admin/flags/ai_generation_enabled",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${writeKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ enabled: true }),
          },
          env
        )
      ).status
    ).toBe(200);
  });

  it("validates and ingests telemetry events on POST /api/v1/telemetry with 202 and strips sensitive headers", async () => {
    const badRes = await app.request("/api/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "unknown", name: "" }),
    });
    expect(badRes.status).toBe(400);

    const okRes = await app.request("/api/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "client_error",
        name: "canvas_export_failed",
        message: "Out of memory",
        route: "/editor",
        headers: {
          Authorization: "Bearer super-secret",
          Cookie: "meme_session=secret",
          "User-Agent": "vitest",
        },
        meta: {
          password: "nope",
          templateId: "lore-iceberg",
        },
      }),
    });
    expect(okRes.status).toBe(202);
    const json = (await okRes.json()) as { ok: boolean; id: string };
    expect(json.ok).toBe(true);
    expect(json.id).toMatch(/^tel_/);

    const recent = listTelemetryEvents(1);
    expect(recent).toHaveLength(1);
    expect(recent[0].headers?.Authorization).toBeUndefined();
    expect(recent[0].headers?.Cookie).toBeUndefined();
    expect(recent[0].headers?.["User-Agent"]).toBe("vitest");
    expect(recent[0].meta?.password).toBeUndefined();
    expect(recent[0].meta?.templateId).toBe("lore-iceberg");
  });

  it("supports InMemoryFeatureFlagStore unit operations and ring buffer caps", () => {
    const audits: Array<{ key: string; nextEnabled: boolean; actor: string }> = [];
    const store = new InMemoryFeatureFlagStore({
      onAudit: (entry) => audits.push({ key: entry.key, nextEnabled: entry.nextEnabled, actor: entry.actor }),
    });

    expect(store.isEnabled("ai_generation_enabled")).toBe(false);
    expect(store.isEnabled("anonymous_export_enabled")).toBe(true);
    store.setFlag("ai_generation_enabled", true, "tester");
    expect(store.isEnabled("ai_generation_enabled")).toBe(true);
    expect(audits).toEqual([{ key: "ai_generation_enabled", nextEnabled: true, actor: "tester" }]);
    expect(() => store.setFlag("does_not_exist", true, "tester")).toThrow(/Unknown feature flag/);

    for (let i = 0; i < 5; i++) {
      recordAuditEvent({ actor: "a", action: "test", target: `t${i}` }, 3);
      recordTelemetryEvent({ kind: "perf_mark", name: `m${i}` }, 3);
    }
    expect(listAuditEvents(10).map((e) => e.target)).toEqual(["t4", "t3", "t2"]);
    expect(listTelemetryEvents(10).map((e) => e.name)).toEqual(["m4", "m3", "m2"]);
  });
});
