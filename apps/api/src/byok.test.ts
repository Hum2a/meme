import { describe, expect, it } from "vitest";
import { sha256Hex } from "./lib/auth";
import {
  InMemoryByokStore,
  SUPPORTED_BYOK_PROVIDERS,
  maskApiKey,
  resolveBillingSource,
  validateByokKeyFormat,
} from "./lib/byok";

describe("SUPPORTED_BYOK_PROVIDERS", () => {
  it("lists gemini, openai, and replicate", () => {
    expect(SUPPORTED_BYOK_PROVIDERS).toEqual(["gemini", "openai", "replicate"]);
  });
});

describe("validateByokKeyFormat", () => {
  it("accepts valid provider-prefixed keys without calling external APIs", () => {
    expect(
      validateByokKeyFormat("gemini", "AIzaSyD1234567890abcdef1234567890")
    ).toEqual({ valid: true, provider: "gemini" });
    expect(
      validateByokKeyFormat("openai", "sk-proj-1234567890abcdefa1b2")
    ).toEqual({ valid: true, provider: "openai" });
    expect(
      validateByokKeyFormat("replicate", "r8_1234567890abcdef123456")
    ).toEqual({ valid: true, provider: "replicate" });
  });

  it("rejects empty, whitespace-containing, short, or wrong-prefix keys", () => {
    expect(validateByokKeyFormat("openai", "").valid).toBe(false);
    expect(validateByokKeyFormat("openai", "   ").valid).toBe(false);
    expect(validateByokKeyFormat("openai", "sk-short").valid).toBe(false);
    expect(validateByokKeyFormat("openai", "AIzaSyD1234567890abcdef").valid).toBe(false);
    expect(validateByokKeyFormat("gemini", "sk-1234567890abcdef123456").valid).toBe(false);
    expect(validateByokKeyFormat("replicate", "sk-1234567890abcdef123456").valid).toBe(false);
    expect(
      validateByokKeyFormat("openai", "sk-12345678 90abcdef123456").valid
    ).toBe(false);
  });

  it("rejects unsupported providers", () => {
    // @ts-expect-error testing invalid runtime provider
    const result = validateByokKeyFormat("anthropic", "sk-ant-1234567890abcdef");
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/Unsupported BYOK provider/);
  });
});

describe("maskApiKey", () => {
  it("returns a masked preview and never leaks the raw key", () => {
    const openaiKey = "sk-proj-9876543210secretkeya1b2";
    const masked = maskApiKey(openaiKey);

    expect(masked).toBe("sk-...a1b2");
    expect(masked).not.toBe(openaiKey);
    expect(masked).not.toContain("secretkey");
  });

  it("masks short keys completely and returns empty string for empty input", () => {
    expect(maskApiKey("")).toBe("");
    expect(maskApiKey("   ")).toBe("");
    expect(maskApiKey("secret12")).toBe("***");
    expect(maskApiKey("secret12")).not.toContain("secret12");
  });
});

describe("InMemoryByokStore", () => {
  it("stores only masked preview, SHA-256 fingerprint, and spend cap", async () => {
    const store = new InMemoryByokStore();
    const rawKey = "sk-proj-supersecretkey1234a1b2";
    const nowMs = 1_700_000_000_000;

    const saved = await store.saveKey({
      userId: "user-1",
      provider: "openai",
      rawKey,
      capUsd: 25,
      nowMs,
    });

    const fetched = store.getSafeRecord("user-1", "openai");
    expect(fetched).toEqual(saved);
    expect(fetched?.maskedKey).toBe("sk-...a1b2");
    expect(fetched?.keyFingerprint).toBe(await sha256Hex(rawKey));
    expect(fetched?.capUsd).toBe(25);
    expect(fetched?.updatedAtMs).toBe(nowMs);
    expect(JSON.stringify(fetched)).not.toContain(rawKey);
    expect("rawKey" in (fetched ?? {})).toBe(false);
  });

  it("rejects invalid keys and negative spend caps", async () => {
    const store = new InMemoryByokStore();

    await expect(
      store.saveKey({
        userId: "user-1",
        provider: "openai",
        rawKey: "invalid-key",
      })
    ).rejects.toThrow(/must start with "sk-"/);

    await expect(
      store.saveKey({
        userId: "user-1",
        provider: "gemini",
        rawKey: "AIzaSyD1234567890abcdef1234567890",
        capUsd: -5,
      })
    ).rejects.toThrow(/capUsd/);
  });

  it("deletes individual keys and purges all keys for a user on account deletion", async () => {
    const store = new InMemoryByokStore();

    await store.saveKey({
      userId: "user-1",
      provider: "openai",
      rawKey: "sk-proj-1111111111111111a1b2",
    });
    await store.saveKey({
      userId: "user-1",
      provider: "gemini",
      rawKey: "AIzaSyD2222222222222222c3d4",
    });
    await store.saveKey({
      userId: "user-2",
      provider: "replicate",
      rawKey: "r8_33333333333333333333e5f6",
    });

    expect(store.deleteKey("user-1", "nonexistent" as "openai")).toBe(false);
    expect(store.listSafeRecords("user-1")).toHaveLength(2);

    const purged = store.purgeAllForUser("user-1");
    expect(purged).toBe(2);
    expect(store.getSafeRecord("user-1", "openai")).toBeNull();
    expect(store.getSafeRecord("user-1", "gemini")).toBeNull();
    expect(store.listSafeRecords("user-1")).toHaveLength(0);

    // Other users' keys remain untouched
    expect(store.getSafeRecord("user-2", "replicate")).not.toBeNull();
  });
});

describe("resolveBillingSource", () => {
  it("uses platform credits when no BYOK key is configured", () => {
    expect(
      resolveBillingSource({
        hasByokKey: false,
        byokFailed: false,
        allowPlatformFallback: false,
        userApprovedPlatformSpend: false,
      })
    ).toMatchObject({ source: "platform", allowed: true });
  });

  it("uses BYOK when configured and healthy", () => {
    expect(
      resolveBillingSource({
        hasByokKey: true,
        byokFailed: false,
        allowPlatformFallback: false,
        userApprovedPlatformSpend: false,
      })
    ).toMatchObject({ source: "byok", allowed: true });
  });

  it("refuses silent platform credit billing when BYOK fails without both opt-in and approval", () => {
    expect(
      resolveBillingSource({
        hasByokKey: true,
        byokFailed: true,
        allowPlatformFallback: false,
        userApprovedPlatformSpend: false,
      })
    ).toMatchObject({ source: "blocked", allowed: false });

    expect(
      resolveBillingSource({
        hasByokKey: true,
        byokFailed: true,
        allowPlatformFallback: true,
        userApprovedPlatformSpend: false,
      })
    ).toMatchObject({ source: "blocked", allowed: false });

    expect(
      resolveBillingSource({
        hasByokKey: true,
        byokFailed: true,
        allowPlatformFallback: false,
        userApprovedPlatformSpend: true,
      })
    ).toMatchObject({ source: "blocked", allowed: false });
  });

  it("allows platform credit fallback only with explicit opt-in and user approval", () => {
    expect(
      resolveBillingSource({
        hasByokKey: true,
        byokFailed: true,
        allowPlatformFallback: true,
        userApprovedPlatformSpend: true,
      })
    ).toMatchObject({ source: "platform", allowed: true });
  });
});
