import { describe, expect, it } from "vitest";
import {
  API_KEY_SCOPES,
  DEFAULT_ROTATION_GRACE_WINDOW_MS,
  generateScopedApiKey,
  isIpAllowedForKey,
  isKeyActive,
  rotateApiKey,
} from "./lib/api-key-lifecycle";
import { sha256Hex } from "./lib/auth";

describe("API_KEY_SCOPES", () => {
  it("contains the expected scoped permission set", () => {
    expect(API_KEY_SCOPES).toEqual([
      "templates:read",
      "memes:read",
      "memes:write",
      "growth:read",
      "queue:read",
      "queue:write",
      "render:write",
      "ai:estimate",
      "publish:write",
      "admin:read",
      "admin:write",
    ]);
  });
});

describe("generateScopedApiKey", () => {
  it("generates a live key with meme_live_ prefix, SHA-256 hash, and non-sandbox flag", async () => {
    const nowMs = 1_700_000_000_000;
    const key = await generateScopedApiKey({
      mode: "live",
      scopes: ["templates:read", "memes:write", "templates:read"],
      expiresInDays: 30,
      nowMs,
    });

    expect(key.rawKey.startsWith("meme_live_")).toBe(true);
    expect(key.prefix.startsWith("meme_live_")).toBe(true);
    expect(key.prefix.length).toBeLessThan(key.rawKey.length);
    expect(key.sandbox).toBe(false);
    expect(key.mode).toBe("live");
    expect(key.scopes).toEqual(["templates:read", "memes:write"]);
    expect(key.keyHash).not.toBe(key.rawKey);
    expect(key.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(key.keyHash).toBe(await sha256Hex(key.rawKey));
    expect(key.createdAtMs).toBe(nowMs);
    expect(key.expiresAtMs).toBe(nowMs + 30 * 24 * 60 * 60 * 1000);
  });

  it("generates a test/sandbox key with meme_test_ prefix and sandbox=true", async () => {
    const key = await generateScopedApiKey({
      mode: "test",
      scopes: ["memes:read", "ai:estimate"],
    });

    expect(key.rawKey.startsWith("meme_test_")).toBe(true);
    expect(key.prefix.startsWith("meme_test_")).toBe(true);
    expect(key.sandbox).toBe(true);
    expect(key.mode).toBe("test");
    expect(key.keyHash).not.toBe(key.rawKey);
    expect(key.keyHash).toBe(await sha256Hex(key.rawKey));
    expect(key.expiresAtMs).toBeNull();
  });

  it("rejects unknown scopes and non-positive expiresInDays", async () => {
    await expect(
      generateScopedApiKey({
        mode: "live",
        // @ts-expect-error testing invalid runtime scope
        scopes: ["unknown:scope"],
      })
    ).rejects.toThrow(/Invalid API key scope/);

    await expect(
      generateScopedApiKey({
        mode: "live",
        scopes: ["memes:read"],
        expiresInDays: 0,
      })
    ).rejects.toThrow(/expiresInDays/);
  });
});

describe("isKeyActive", () => {
  const nowMs = 1_700_000_000_000;

  it("returns true for an unrevoked, unexpired key with no grace limit", () => {
    expect(
      isKeyActive({
        revokedAt: null,
        expiresAtMs: null,
        graceUntilMs: null,
        nowMs,
      })
    ).toBe(true);
  });

  it("returns false when revoked even if expiry and grace window are in the future", () => {
    expect(
      isKeyActive({
        revokedAt: nowMs - 1000,
        expiresAtMs: nowMs + 60_000,
        graceUntilMs: nowMs + 60_000,
        nowMs,
      })
    ).toBe(false);
  });

  it("respects expiry timestamps at and after expiration", () => {
    expect(isKeyActive({ expiresAtMs: nowMs + 1, nowMs })).toBe(true);
    expect(isKeyActive({ expiresAtMs: nowMs, nowMs })).toBe(false);
    expect(isKeyActive({ expiresAtMs: nowMs - 1, nowMs })).toBe(false);
  });

  it("respects rotation grace window boundaries", () => {
    expect(isKeyActive({ graceUntilMs: nowMs + 1000, nowMs })).toBe(true);
    expect(isKeyActive({ graceUntilMs: nowMs, nowMs })).toBe(false);
    expect(isKeyActive({ graceUntilMs: nowMs - 1000, nowMs })).toBe(false);
  });
});

describe("rotateApiKey", () => {
  it("creates a new scoped key and returns the old key grace deadline", async () => {
    const nowMs = 1_700_000_000_000;
    const oldKey = await generateScopedApiKey({
      mode: "live",
      scopes: ["memes:read", "queue:write"],
      nowMs: nowMs - 5000,
    });

    const rotated = await rotateApiKey({
      oldKey,
      graceWindowMs: 60_000,
      nowMs,
    });

    expect(rotated.newKey.rawKey).not.toBe(oldKey.rawKey);
    expect(rotated.newKey.keyHash).not.toBe(oldKey.keyHash);
    expect(rotated.newKey.mode).toBe("live");
    expect(rotated.newKey.scopes).toEqual(["memes:read", "queue:write"]);
    expect(rotated.oldKeyGraceUntilMs).toBe(nowMs + 60_000);

    // Old key remains active inside grace window, inactive once elapsed
    expect(
      isKeyActive({ graceUntilMs: rotated.oldKeyGraceUntilMs, nowMs: nowMs + 30_000 })
    ).toBe(true);
    expect(
      isKeyActive({ graceUntilMs: rotated.oldKeyGraceUntilMs, nowMs: nowMs + 60_000 })
    ).toBe(false);
  });

  it("uses the default 24h grace window when omitted", async () => {
    const nowMs = 1_700_000_000_000;
    const rotated = await rotateApiKey({
      oldKey: { mode: "test", scopes: ["templates:read"] },
      nowMs,
    });

    expect(rotated.newKey.rawKey.startsWith("meme_test_")).toBe(true);
    expect(rotated.newKey.sandbox).toBe(true);
    expect(rotated.oldKeyGraceUntilMs).toBe(nowMs + DEFAULT_ROTATION_GRACE_WINDOW_MS);
  });
});

describe("isIpAllowedForKey", () => {
  it("allows all IPs when allowlist is omitted, null, or empty", () => {
    expect(isIpAllowedForKey("203.0.113.10")).toBe(true);
    expect(isIpAllowedForKey("203.0.113.10", null)).toBe(true);
    expect(isIpAllowedForKey("203.0.113.10", [])).toBe(true);
  });

  it("matches exact IPv4 and IPv6 addresses", () => {
    const allowlist = ["203.0.113.42", "2001:db8::1"];
    expect(isIpAllowedForKey("203.0.113.42", allowlist)).toBe(true);
    expect(isIpAllowedForKey("2001:db8::1", allowlist)).toBe(true);
    expect(isIpAllowedForKey("203.0.113.43", allowlist)).toBe(false);
    expect(isIpAllowedForKey("", allowlist)).toBe(false);
  });

  it("matches /24 IPv4 CIDR ranges and rejects addresses outside the subnet", () => {
    const allowlist = ["198.51.100.0/24"];
    expect(isIpAllowedForKey("198.51.100.1", allowlist)).toBe(true);
    expect(isIpAllowedForKey("198.51.100.254", allowlist)).toBe(true);
    expect(isIpAllowedForKey("198.51.101.1", allowlist)).toBe(false);
    expect(isIpAllowedForKey("not-an-ip", allowlist)).toBe(false);
  });
});
