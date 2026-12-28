import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAGIC_LINK_TTL_MS,
  createMagicLinkToken,
  queryAnalytics,
  resolveOAuthLinkAction,
  verifyMagicLinkToken,
  type AnalyticsRecord,
} from "./lib/analytics-and-auth-plan";
import { sha256Hex } from "./lib/auth";

const SAMPLE_RECORDS: AnalyticsRecord[] = [
  {
    slug: "lore-drop-1",
    format: "iceberg",
    mode: "satire",
    postedAt: "2026-01-05T14:00:00Z", // Monday
    views: 1000,
    likes: 100,
    saves: 50,
    shares: 50,
  },
  {
    slug: "lore-drop-2",
    format: "iceberg",
    mode: "deadpan",
    postedAt: "2026-01-12T16:00:00Z", // Monday
    views: 500,
    likes: 25,
    saves: 15,
    shares: 10,
  },
  {
    slug: "tier-list-1",
    format: "tier-list",
    mode: "satire",
    postedAt: "2026-01-07T18:00:00Z", // Wednesday
    views: 400,
    likes: 80,
    saves: 40,
    shares: 40,
  },
  {
    slug: "zero-views",
    format: "chart",
    mode: "chaotic",
    postedAt: "2026-01-09T12:00:00Z", // Friday
    views: 0,
    likes: 0,
    saves: 0,
    shares: 0,
  },
];

describe("queryAnalytics", () => {
  it("groups by post and sorts descending by engagementRate", () => {
    const result = queryAnalytics(SAMPLE_RECORDS, { groupBy: "post" });

    expect(result.map((r) => r.key)).toEqual([
      "tier-list-1",
      "lore-drop-1",
      "lore-drop-2",
      "zero-views",
    ]);
    expect(result[0]).toEqual({
      key: "tier-list-1",
      count: 1,
      views: 400,
      likes: 80,
      saves: 40,
      shares: 40,
      engagementRate: 0.4,
    });
    expect(result[3].engagementRate).toBe(0);
  });

  it("groups by format and aggregates counts and totals", () => {
    const result = queryAnalytics(SAMPLE_RECORDS, { groupBy: "format" });

    expect(result.map((r) => r.key)).toEqual(["tier-list", "iceberg", "chart"]);
    expect(result[1]).toEqual({
      key: "iceberg",
      count: 2,
      views: 1500,
      likes: 125,
      saves: 65,
      shares: 60,
      engagementRate: Number((250 / 1500).toFixed(4)),
    });
  });

  it("groups by mode and sorts descending by engagementRate", () => {
    const result = queryAnalytics(SAMPLE_RECORDS, { groupBy: "mode" });

    expect(result.map((r) => r.key)).toEqual(["satire", "deadpan", "chaotic"]);
    expect(result[0]).toEqual({
      key: "satire",
      count: 2,
      views: 1400,
      likes: 180,
      saves: 90,
      shares: 90,
      engagementRate: Number((360 / 1400).toFixed(4)),
    });
  });

  it("groups by UTC weekday and skips invalid timestamps", () => {
    const result = queryAnalytics(
      [
        ...SAMPLE_RECORDS,
        {
          slug: "bad-date",
          format: "chart",
          mode: "satire",
          postedAt: "not-a-valid-date",
          views: 100,
          likes: 90,
          saves: 0,
          shares: 0,
        },
      ],
      { groupBy: "weekday" }
    );

    expect(result.map((r) => r.key)).toEqual(["Wednesday", "Monday", "Friday"]);
    expect(result[1]).toEqual({
      key: "Monday",
      count: 2,
      views: 1500,
      likes: 125,
      saves: 65,
      shares: 60,
      engagementRate: Number((250 / 1500).toFixed(4)),
    });
  });
});

describe("resolveOAuthLinkAction", () => {
  const existingUsers = [
    {
      id: "user_1",
      email: "Creator@Example.com",
      linkedProviders: ["google"],
    },
    {
      id: "user_2",
      email: "editor@example.com",
      linkedProviders: ["github", "discord"],
    },
  ];

  it("signs in when the email matches and provider is already linked", () => {
    const action = resolveOAuthLinkAction(existingUsers, {
      provider: "google",
      providerAccountId: "g-123",
      email: "  creator@example.com ",
    });

    expect(action).toEqual({ action: "sign_in", userId: "user_1" });
  });

  it("links the new provider without creating a duplicate account when email matches", () => {
    const action = resolveOAuthLinkAction(existingUsers, {
      provider: "github",
      providerAccountId: "gh-456",
      email: "CREATOR@EXAMPLE.COM",
    });

    expect(action).toEqual({
      action: "link_provider",
      userId: "user_1",
      provider: "github",
    });
  });

  it("creates a new user with normalized email when no account exists", () => {
    const action = resolveOAuthLinkAction(existingUsers, {
      provider: "discord",
      providerAccountId: "dc-789",
      email: "  NewUser@Example.COM ",
    });

    expect(action).toEqual({
      action: "create_user",
      email: "newuser@example.com",
      provider: "discord",
    });
  });
});

describe("magic-link token helpers", () => {
  it("creates a token with default 15-minute TTL and stores only its SHA-256 hash", async () => {
    const nowMs = Date.parse("2026-06-01T12:00:00Z");
    const created = await createMagicLinkToken("  Alice@Example.com ", nowMs);

    expect(created.email).toBe("alice@example.com");
    expect(created.token).toMatch(/^[0-9a-f]{64}$/);
    expect(created.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(created.tokenHash).not.toBe(created.token);
    expect(created.tokenHash).toBe(await sha256Hex(created.token));
    expect(created.expiresAt).toBe(nowMs + DEFAULT_MAGIC_LINK_TTL_MS);
  });

  it("verifies a valid unexpired token", async () => {
    const nowMs = Date.parse("2026-06-01T12:00:00Z");
    const created = await createMagicLinkToken("alice@example.com", nowMs, 60_000);

    const verified = await verifyMagicLinkToken(
      created.token,
      created.tokenHash,
      created.expiresAt,
      nowMs + 30_000
    );

    expect(verified).toEqual({ ok: true });
  });

  it("rejects expired tokens", async () => {
    const nowMs = Date.parse("2026-06-01T12:00:00Z");
    const created = await createMagicLinkToken("alice@example.com", nowMs, 60_000);

    const atExpiry = await verifyMagicLinkToken(
      created.token,
      created.tokenHash,
      created.expiresAt,
      created.expiresAt
    );
    expect(atExpiry).toEqual({ ok: false, error: "expired" });

    const afterExpiry = await verifyMagicLinkToken(
      created.token,
      created.tokenHash,
      created.expiresAt,
      created.expiresAt + 1
    );
    expect(afterExpiry).toEqual({ ok: false, error: "expired" });
  });

  it("rejects tampered tokens and invalid inputs", async () => {
    const nowMs = Date.parse("2026-06-01T12:00:00Z");
    const created = await createMagicLinkToken("alice@example.com", nowMs, 60_000);
    const tamperedToken =
      created.token.slice(0, -1) + (created.token.endsWith("0") ? "1" : "0");

    const tampered = await verifyMagicLinkToken(
      tamperedToken,
      created.tokenHash,
      created.expiresAt,
      nowMs + 1_000
    );
    expect(tampered).toEqual({ ok: false, error: "invalid_token" });

    const emptyToken = await verifyMagicLinkToken(
      "",
      created.tokenHash,
      created.expiresAt,
      nowMs + 1_000
    );
    expect(emptyToken).toEqual({ ok: false, error: "invalid_token" });
  });
});
