import { describe, expect, it } from "vitest";
import {
  buildUserDataExport,
  planAccountDeletion,
  SENSITIVE_EXPORT_FIELDS,
} from "./lib/account-self-serve";

function collectKeys(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, found);
    }
    return found;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      found.add(key);
      collectKeys(entry, found);
    }
  }
  return found;
}

describe("buildUserDataExport", () => {
  it("recursively strips all sensitive password, token, key, and secret fields", () => {
    const exportedAt = "2026-12-28T13:30:00.000Z";
    const user = {
      id: "usr_123",
      email: "creator@example.com",
      displayName: "Meme Creator",
      password_hash: "argon2id$leak-1",
      passwordHash: "scrypt$leak-2",
      auth: {
        tokenHash: "sha256$leak-3",
        secret: "totp-secret-leak",
        mfaEnabled: true,
      },
      sessions: [
        { id: "sess_1", tokenHash: "tok-leak", createdAt: "2026-12-01T00:00:00Z" },
      ],
    };

    const bundle = buildUserDataExport({
      user,
      memes: [
        {
          id: "m_1",
          slug: "ship-it-friday",
          title: "Ship It Friday",
          secret: "internal-webhook-secret",
          meta: { key_hash: "nested-key-hash", template: "drake" },
        },
      ],
      apiKeys: [
        {
          id: "key_1",
          name: "CLI Key",
          prefix: "mm_live_",
          key_hash: "sha256$api-key-leak",
          tokenHash: "sha256$token-leak",
          lastUsedAt: "2026-12-27T10:00:00Z",
        },
      ],
      queueItems: [
        {
          id: "q_1",
          slug: "ship-it-friday",
          account: "@unsolicited.lore.drops",
          scheduledAt: "2026-12-29T18:00:00Z",
          secret: "queue-signing-secret",
        },
      ],
      exportedAt,
    });

    const keys = collectKeys(bundle);
    for (const forbidden of SENSITIVE_EXPORT_FIELDS) {
      expect(keys.has(forbidden)).toBe(false);
    }

    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain("leak-1");
    expect(serialized).not.toContain("leak-2");
    expect(serialized).not.toContain("leak-3");
    expect(serialized).not.toContain("totp-secret-leak");
    expect(serialized).not.toContain("api-key-leak");
    expect(serialized).not.toContain("nested-key-hash");
    expect(serialized).not.toContain("internal-webhook-secret");
    expect(serialized).not.toContain("queue-signing-secret");

    expect(bundle.exportedAt).toBe(exportedAt);
    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.user).toEqual({
      id: "usr_123",
      email: "creator@example.com",
      displayName: "Meme Creator",
      auth: { mfaEnabled: true },
      sessions: [{ id: "sess_1", createdAt: "2026-12-01T00:00:00Z" }],
    });
    expect(bundle.memes).toEqual([
      {
        id: "m_1",
        slug: "ship-it-friday",
        title: "Ship It Friday",
        meta: { template: "drake" },
      },
    ]);
    expect(bundle.apiKeys).toEqual([
      {
        id: "key_1",
        name: "CLI Key",
        prefix: "mm_live_",
        lastUsedAt: "2026-12-27T10:00:00Z",
      },
    ]);
    expect(bundle.queueItems).toEqual([
      {
        id: "q_1",
        slug: "ship-it-friday",
        account: "@unsolicited.lore.drops",
        scheduledAt: "2026-12-29T18:00:00Z",
      },
    ]);
    expect(bundle.counts).toEqual({
      memes: 1,
      apiKeys: 1,
      queueItems: 1,
    });

    // Original input object is not mutated
    expect(user.password_hash).toBe("argon2id$leak-1");
  });

  it("uses current ISO timestamp when exportedAt is omitted", () => {
    const bundle = buildUserDataExport({
      user: { id: "usr_456" },
      memes: [],
      apiKeys: [],
      queueItems: [],
    });

    expect(Number.isFinite(Date.parse(bundle.exportedAt))).toBe(true);
    expect(bundle.counts).toEqual({ memes: 0, apiKeys: 0, queueItems: 0 });
  });
});

describe("planAccountDeletion", () => {
  it("rejects empty or whitespace-only userId", () => {
    const empty = planAccountDeletion({
      userId: "",
      confirmText: "DELETE",
      memeSlugs: ["a"],
      sessionCount: 1,
      apiKeyCount: 1,
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toBe("invalid_user_id");
    }

    const whitespace = planAccountDeletion({
      userId: "   ",
      confirmText: "DELETE",
      memeSlugs: [],
      sessionCount: 0,
      apiKeyCount: 0,
    });
    expect(whitespace.ok).toBe(false);
    if (!whitespace.ok) {
      expect(whitespace.error).toBe("invalid_user_id");
    }
  });

  it("rejects missing or incorrect confirmation text", () => {
    for (const badConfirm of ["", "delete", "DELETE ", "YES", "confirm"]) {
      const res = planAccountDeletion({
        userId: "usr_123",
        confirmText: badConfirm,
        memeSlugs: ["first-meme"],
        sessionCount: 2,
        apiKeyCount: 1,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBe("confirmation_required");
      }
    }
  });

  it("returns an ordered D1 and R2 cascade deletion plan", () => {
    const res = planAccountDeletion({
      userId: "usr_123",
      confirmText: "DELETE",
      memeSlugs: ["canon-event-1", "canon-event-2", "canon-event-1", "  "],
      sessionCount: 3,
      apiKeyCount: 2,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.plan.userId).toBe("usr_123");
    expect(res.plan.d1Steps.map((s) => s.table)).toEqual([
      "sessions",
      "api_keys",
      "memes",
      "users",
    ]);
    expect(res.plan.d1Steps).toEqual([
      { order: 1, table: "sessions", keyColumn: "user_id", keyValue: "usr_123", estimatedRows: 3 },
      { order: 2, table: "api_keys", keyColumn: "user_id", keyValue: "usr_123", estimatedRows: 2 },
      { order: 3, table: "memes", keyColumn: "user_id", keyValue: "usr_123", estimatedRows: 2 },
      { order: 4, table: "users", keyColumn: "id", keyValue: "usr_123", estimatedRows: 1 },
    ]);
    expect(res.plan.r2Keys).toEqual([
      "memes/canon-event-1.png",
      "memes/canon-event-2.png",
    ]);
    expect(res.plan.totals).toEqual({
      d1Rows: 8,
      r2Objects: 2,
    });
  });
});
