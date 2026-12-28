import { describe, expect, it } from "vitest";
import {
  UPLOAD_RESOURCE_LIMITS,
  buildSafeStorageKey,
  isHashBlocked,
  validateRedirectTarget,
  validateUploadDimensions,
} from "./lib/upload-security";

describe("upload-security", () => {
  describe("UPLOAD_RESOURCE_LIMITS", () => {
    it("exports the expected default limits", () => {
      expect(UPLOAD_RESOURCE_LIMITS).toEqual({
        maxBytes: 8 * 1024 * 1024,
        maxWidth: 4096,
        maxHeight: 4096,
        maxPixels: 16_777_216,
        maxFrames: 120,
      });
    });
  });

  describe("validateUploadDimensions", () => {
    it("accepts valid static and animated uploads at or within limits", () => {
      expect(
        validateUploadDimensions({
          bytes: 1_024 * 1024,
          width: 1080,
          height: 1080,
        })
      ).toEqual({ ok: true });

      expect(
        validateUploadDimensions({
          bytes: UPLOAD_RESOURCE_LIMITS.maxBytes,
          width: UPLOAD_RESOURCE_LIMITS.maxWidth,
          height: UPLOAD_RESOURCE_LIMITS.maxHeight,
          frames: UPLOAD_RESOURCE_LIMITS.maxFrames,
        })
      ).toEqual({ ok: true });
    });

    it("rejects decompression bombs and oversized payloads", () => {
      expect(
        validateUploadDimensions({
          bytes: UPLOAD_RESOURCE_LIMITS.maxBytes + 1,
          width: 512,
          height: 512,
        })
      ).toEqual({ ok: false, reason: "bytes_exceeded" });

      expect(
        validateUploadDimensions({
          bytes: 10_000,
          width: 5000,
          height: 500,
        })
      ).toEqual({ ok: false, reason: "width_exceeded" });

      expect(
        validateUploadDimensions({
          bytes: 10_000,
          width: 500,
          height: 5000,
        })
      ).toEqual({ ok: false, reason: "height_exceeded" });

      expect(
        validateUploadDimensions(
          {
            bytes: 10_000,
            width: 3000,
            height: 3000,
          },
          { ...UPLOAD_RESOURCE_LIMITS, maxPixels: 4_000_000 }
        )
      ).toEqual({ ok: false, reason: "pixels_exceeded" });

      expect(
        validateUploadDimensions({
          bytes: 10_000,
          width: 500,
          height: 500,
          frames: 121,
        })
      ).toEqual({ ok: false, reason: "frames_exceeded" });
    });

    it("rejects zero, negative, or non-finite values", () => {
      expect(
        validateUploadDimensions({ bytes: -1, width: 100, height: 100 })
      ).toEqual({ ok: false, reason: "invalid_bytes" });
      expect(
        validateUploadDimensions({ bytes: 100, width: 0, height: 100 })
      ).toEqual({ ok: false, reason: "invalid_dimensions" });
      expect(
        validateUploadDimensions({
          bytes: 100,
          width: 100,
          height: 100,
          frames: 0,
        })
      ).toEqual({ ok: false, reason: "invalid_frames" });
    });
  });

  describe("buildSafeStorageKey", () => {
    it("generates server-owned keys with normalized extensions", () => {
      const key = buildSafeStorageKey("memes", "PNG");
      expect(key).toMatch(
        /^memes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/
      );

      const nested = buildSafeStorageKey("memes/2026/", ".webp");
      expect(nested).toMatch(
        /^memes\/2026\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/
      );
    });

    it("rejects traversal, leading slash, backslash, and null-byte prefixes", () => {
      expect(() => buildSafeStorageKey("../secrets", "png")).toThrow();
      expect(() => buildSafeStorageKey("memes/../admin", "png")).toThrow();
      expect(() => buildSafeStorageKey("/memes", "png")).toThrow();
      expect(() => buildSafeStorageKey("memes\\evil", "png")).toThrow();
      expect(() => buildSafeStorageKey("memes\0evil", "png")).toThrow();
      expect(() => buildSafeStorageKey("", "png")).toThrow();
      expect(() => buildSafeStorageKey("memes//sub", "png")).toThrow();
    });

    it("rejects unsafe extensions", () => {
      expect(() => buildSafeStorageKey("memes", "../png")).toThrow();
      expect(() => buildSafeStorageKey("memes", "png/exe")).toThrow();
      expect(() => buildSafeStorageKey("memes", "png\0")).toThrow();
      expect(() => buildSafeStorageKey("memes", "")).toThrow();
    });
  });

  describe("isHashBlocked", () => {
    const sampleHash =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const otherHash =
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    it("matches case-insensitively with whitespace normalization", () => {
      const blocklist = new Set([sampleHash.toUpperCase()]);
      expect(isHashBlocked(sampleHash, blocklist)).toBe(true);
      expect(isHashBlocked(`  ${sampleHash.toUpperCase()}  `, blocklist)).toBe(true);
      expect(isHashBlocked(otherHash, blocklist)).toBe(false);
    });

    it("returns false for empty or malformed hashes", () => {
      const blocklist = [sampleHash];
      expect(isHashBlocked("", blocklist)).toBe(false);
      expect(isHashBlocked("not-a-sha256", blocklist)).toBe(false);
    });
  });

  describe("validateRedirectTarget", () => {
    const allowedOrigin = "https://meme.example.com";

    it("allows single-slash relative paths and exact allowedOrigin URLs", () => {
      expect(validateRedirectTarget("/gallery?sort=new#top", allowedOrigin)).toEqual({
        ok: true,
        target: "/gallery?sort=new#top",
      });

      expect(
        validateRedirectTarget("https://meme.example.com/settings", allowedOrigin)
      ).toEqual({
        ok: true,
        target: "https://meme.example.com/settings",
      });
    });

    it("blocks protocol-relative, external origin, and javascript redirects", () => {
      expect(validateRedirectTarget("//evil.com", allowedOrigin)).toEqual({
        ok: false,
        reason: "protocol_relative",
      });
      expect(validateRedirectTarget("/\\evil.com", allowedOrigin)).toEqual({
        ok: false,
        reason: "protocol_relative",
      });
      expect(validateRedirectTarget("https://evil.com/phish", allowedOrigin)).toEqual({
        ok: false,
        reason: "disallowed_origin",
      });
      expect(validateRedirectTarget("javascript:alert(1)", allowedOrigin)).toEqual({
        ok: false,
        reason: "disallowed_protocol",
      });
      expect(validateRedirectTarget("data:text/html,<script>", allowedOrigin)).toEqual({
        ok: false,
        reason: "disallowed_protocol",
      });
    });
  });
});
