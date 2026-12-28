import { describe, expect, it } from "vitest";
import {
  buildPortabilityManifest,
  evaluateConsentState,
  truncateIpAddress,
} from "./lib/privacy";

describe("truncateIpAddress", () => {
  it("masks the final octet of valid IPv4 addresses", () => {
    expect(truncateIpAddress("203.0.113.42")).toBe("203.0.113.0");
    expect(truncateIpAddress(" 192.0.2.255 ")).toBe("192.0.2.0");
    expect(truncateIpAddress("10.0.0.1")).toBe("10.0.0.0");
  });

  it("masks the host bits (/64) of valid IPv6 addresses", () => {
    expect(truncateIpAddress("2001:db8:85a3:1:2:3:4:5")).toBe("2001:db8:85a3:1::");
    expect(truncateIpAddress("2001:0DB8:85A3:0001:0002:0003:0004:0005")).toBe(
      "2001:db8:85a3:1::"
    );
    expect(truncateIpAddress("2001:db8::1")).toBe("2001:db8::");
    expect(truncateIpAddress("::1")).toBe("::");
  });

  it("returns unknown for empty or invalid IP strings", () => {
    expect(truncateIpAddress("")).toBe("unknown");
    expect(truncateIpAddress("   ")).toBe("unknown");
    expect(truncateIpAddress("not-an-ip")).toBe("unknown");
    expect(truncateIpAddress("999.0.0.1")).toBe("unknown");
    expect(truncateIpAddress("203.0.113")).toBe("unknown");
    expect(truncateIpAddress("203.0.113.42.1")).toBe("unknown");
    expect(truncateIpAddress("2001:db8::1::2")).toBe("unknown");
    expect(truncateIpAddress("2001:db8:zzzz::1")).toBe("unknown");
  });
});

describe("evaluateConsentState", () => {
  it("defaults essential to true and analytics/ads strictly to false", () => {
    const state = evaluateConsentState();
    expect(state.essential).toBe(true);
    expect(state.analytics).toBe(false);
    expect(state.ads).toBe(false);
    expect(Number.isFinite(Date.parse(state.updatedAt))).toBe(true);
  });

  it("only enables analytics or ads when explicitly true", () => {
    const updatedAt = "2026-12-28T14:45:00.000Z";
    expect(
      evaluateConsentState({ analytics: true, ads: false, updatedAt })
    ).toEqual({
      essential: true,
      analytics: true,
      ads: false,
      updatedAt,
    });

    // Non-boolean truthy values must remain strictly false at runtime
    const coerced = evaluateConsentState({
      analytics: "true" as unknown as boolean,
      ads: 1 as unknown as boolean,
      updatedAt,
    });
    expect(coerced).toEqual({
      essential: true,
      analytics: false,
      ads: false,
      updatedAt,
    });
  });
});

describe("buildPortabilityManifest", () => {
  it("produces a deterministic SHA-256 manifest regardless of key insertion order", async () => {
    const exportedAt = "2026-12-28T14:45:00.000Z";
    const bundleA = {
      user: { name: "Alex", id: "usr_1" },
      memes: [{ slug: "ship-it", title: "Ship It" }],
    };
    const bundleB = {
      memes: [{ title: "Ship It", slug: "ship-it" }],
      user: { id: "usr_1", name: "Alex" },
    };

    const manifestA = await buildPortabilityManifest(bundleA, exportedAt);
    const manifestB = await buildPortabilityManifest(bundleB, exportedAt);

    expect(manifestA).toEqual(manifestB);
    expect(manifestA.schemaVersion).toBe(1);
    expect(manifestA.exportedAt).toBe(exportedAt);
    expect(manifestA.keys).toEqual(["memes", "user"]);
    expect(manifestA.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifestA.byteLength).toBeGreaterThan(0);
  });

  it("changes the SHA-256 digest when payload data changes and defaults exportedAt", async () => {
    const base = await buildPortabilityManifest({ user: { id: "usr_1" } });
    const modified = await buildPortabilityManifest({ user: { id: "usr_2" } });

    expect(Number.isFinite(Date.parse(base.exportedAt))).toBe(true);
    expect(base.sha256).not.toBe(modified.sha256);
  });
});
