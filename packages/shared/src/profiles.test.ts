import { describe, expect, it } from "vitest";
import {
  CURRENT_LEGAL_VERSIONS,
  RESERVED_USERNAMES,
  hasCurrentConsent,
  resolveProfileDisplay,
  validateProfileLinks,
  validateUsername,
} from "./profiles";

describe("@meme/shared profiles helpers", () => {
  describe("validateUsername", () => {
    it("accepts valid usernames and normalizes whitespace and casing", () => {
      expect(validateUsername("  Alice_42  ")).toEqual({
        ok: true,
        username: "alice_42",
      });
      expect(validateUsername("meme-maker99")).toEqual({
        ok: true,
        username: "meme-maker99",
      });
      expect(validateUsername("a1b")).toEqual({
        ok: true,
        username: "a1b",
      });
    });

    it("rejects usernames outside the 3..24 character range", () => {
      expect(validateUsername("ab").ok).toBe(false);
      expect(validateUsername("a".repeat(25)).ok).toBe(false);
    });

    it("rejects invalid characters, leading/trailing separators, and consecutive separators", () => {
      expect(validateUsername("_alice").ok).toBe(false);
      expect(validateUsername("alice-").ok).toBe(false);
      expect(validateUsername("alice.bob").ok).toBe(false);
      expect(validateUsername("alice bob").ok).toBe(false);
      expect(validateUsername("alice__bob").ok).toBe(false);
      expect(validateUsername("alice--bob").ok).toBe(false);
    });

    it("rejects reserved usernames", () => {
      for (const name of RESERVED_USERNAMES) {
        const result = validateUsername(name);
        expect(result.ok).toBe(false);
      }
      expect(validateUsername("  ADMIN ").ok).toBe(false);
    });

    it("rejects impersonation prefixes", () => {
      expect(validateUsername("official_support").ok).toBe(false);
      expect(validateUsername("staff_john").ok).toBe(false);
      expect(validateUsername("admin_bot").ok).toBe(false);
    });
  });

  describe("validateProfileLinks", () => {
    it("accepts valid http and https links", () => {
      const result = validateProfileLinks([
        { label: " Website ", url: " https://example.com/me " },
        { label: "Blog", url: "http://blog.example.com" },
      ]);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.links).toEqual([
          { label: "Website", url: "https://example.com/me" },
          { label: "Blog", url: "http://blog.example.com/" },
        ]);
      }
    });

    it("rejects malicious URL schemes and non-http protocols", () => {
      expect(
        validateProfileLinks([{ label: "Click", url: "javascript:alert(1)" }]).ok
      ).toBe(false);
      expect(
        validateProfileLinks([
          { label: "Payload", url: "data:text/html,<script>alert(1)</script>" },
        ]).ok
      ).toBe(false);
      expect(
        validateProfileLinks([{ label: "Old", url: "vbscript:msgbox(1)" }]).ok
      ).toBe(false);
      expect(
        validateProfileLinks([{ label: "FTP", url: "ftp://example.com/file" }]).ok
      ).toBe(false);
    });

    it("enforces max link count and label constraints", () => {
      const tooMany = Array.from({ length: 6 }, (_, i) => ({
        label: `Link ${i + 1}`,
        url: `https://example.com/${i}`,
      }));
      expect(validateProfileLinks(tooMany).ok).toBe(false);
      expect(validateProfileLinks(tooMany, 6).ok).toBe(true);

      expect(
        validateProfileLinks([{ label: "   ", url: "https://example.com" }]).ok
      ).toBe(false);
      expect(
        validateProfileLinks([
          { label: "a".repeat(41), url: "https://example.com" },
        ]).ok
      ).toBe(false);
    });
  });

  describe("hasCurrentConsent", () => {
    it("returns true when terms, privacy, and age requirements are satisfied", () => {
      expect(
        hasCurrentConsent({
          termsVersion: CURRENT_LEGAL_VERSIONS.terms,
          privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
          ageConfirmed: true,
        })
      ).toBe(true);

      expect(
        hasCurrentConsent({
          termsVersion: CURRENT_LEGAL_VERSIONS.terms,
          privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
          age: CURRENT_LEGAL_VERSIONS.minAge,
        })
      ).toBe(true);
    });

    it("returns false for missing, outdated, or underage consent records", () => {
      expect(hasCurrentConsent(null)).toBe(false);
      expect(hasCurrentConsent(undefined)).toBe(false);

      expect(
        hasCurrentConsent({
          termsVersion: "2025-01-01",
          privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
          ageConfirmed: true,
        })
      ).toBe(false);

      expect(
        hasCurrentConsent({
          termsVersion: CURRENT_LEGAL_VERSIONS.terms,
          privacyVersion: "2025-01-01",
          ageConfirmed: true,
        })
      ).toBe(false);

      expect(
        hasCurrentConsent({
          termsVersion: CURRENT_LEGAL_VERSIONS.terms,
          privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
          ageConfirmed: false,
        })
      ).toBe(false);

      expect(
        hasCurrentConsent({
          termsVersion: CURRENT_LEGAL_VERSIONS.terms,
          privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
          age: 12,
        })
      ).toBe(false);
    });
  });

  describe("resolveProfileDisplay", () => {
    it("handles active profiles", () => {
      expect(
        resolveProfileDisplay({ username: "alice", status: "active" })
      ).toEqual({ renderMode: "profile" });
    });

    it("handles renamed profiles with and without a redirect username", () => {
      expect(
        resolveProfileDisplay({
          username: "old_alice",
          status: "renamed",
          redirectUsername: "New_Alice",
        })
      ).toEqual({
        renderMode: "redirect",
        redirectTo: "/@new_alice",
        notice: "This profile has moved to @new_alice.",
      });

      expect(
        resolveProfileDisplay({ username: "old_alice", status: "renamed" })
      ).toEqual({
        renderMode: "notice",
        notice: "This profile has been renamed.",
      });
    });

    it("handles suspended profiles", () => {
      expect(
        resolveProfileDisplay({ username: "badactor", status: "suspended" })
      ).toEqual({
        renderMode: "notice",
        notice: "This account has been suspended.",
      });
    });

    it("handles deleted profiles", () => {
      expect(
        resolveProfileDisplay({ username: "gone", status: "deleted" })
      ).toEqual({
        renderMode: "gone",
        notice: "This profile is no longer available.",
      });
    });
  });
});
