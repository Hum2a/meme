import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  TURNSTILE_SITEVERIFY_URL,
  checkSignupVelocity,
  detectAgentKeyAnomaly,
  isDisposableEmail,
  resetSignupVelocity,
  verifyTurnstileToken,
} from "./lib/abuse-guard";

describe("abuse-guard", () => {
  beforeEach(() => {
    resetSignupVelocity();
  });

  describe("isDisposableEmail", () => {
    it("blocks known disposable domains including subdomains and mixed case", () => {
      expect(isDisposableEmail("bot@mailinator.com")).toBe(true);
      expect(isDisposableEmail("USER@10MinuteMail.com")).toBe(true);
      expect(isDisposableEmail("anon@sub.tempmail.com")).toBe(true);
      expect(isDisposableEmail("throw@guerrillamail.com")).toBe(true);
      expect(isDisposableEmail("spam@yopmail.com")).toBe(true);
      expect(isDisposableEmail("temp@trashmail.com")).toBe(true);
    });

    it("allows normal email domains and handles malformed strings safely", () => {
      expect(isDisposableEmail("alice@gmail.com")).toBe(false);
      expect(isDisposableEmail("bob@acme.io")).toBe(false);
      expect(isDisposableEmail("not-an-email")).toBe(false);
      expect(isDisposableEmail("@mailinator.com")).toBe(false);
      expect(isDisposableEmail("alice@")).toBe(false);
    });
  });

  describe("checkSignupVelocity", () => {
    it("trips at the configured cap and resets after the sliding window expires", () => {
      const ip = "203.0.113.42";
      const t0 = 1_700_000_000_000;
      const options = { maxPerHour: 3 };

      expect(checkSignupVelocity(ip, t0, options)).toEqual({
        allowed: true,
        count: 1,
        retryAfterSeconds: 0,
      });
      expect(checkSignupVelocity(ip, t0 + 1_000, options)).toEqual({
        allowed: true,
        count: 2,
        retryAfterSeconds: 0,
      });
      expect(checkSignupVelocity(ip, t0 + 2_000, options)).toEqual({
        allowed: true,
        count: 3,
        retryAfterSeconds: 0,
      });

      const blocked = checkSignupVelocity(ip, t0 + 3_000, options);
      expect(blocked.allowed).toBe(false);
      expect(blocked.count).toBe(3);
      expect(blocked.retryAfterSeconds).toBe(3_597);

      // Separate IP is unaffected.
      expect(checkSignupVelocity("198.51.100.7", t0 + 3_000, options).allowed).toBe(true);

      // After 1 hour from the earliest attempt, the slot opens up again.
      const afterWindow = checkSignupVelocity(ip, t0 + 3_600_000, options);
      expect(afterWindow.allowed).toBe(true);
      expect(afterWindow.count).toBe(3);
      expect(afterWindow.retryAfterSeconds).toBe(0);
    });
  });

  describe("verifyTurnstileToken", () => {
    it("skips verification when secretKey is unset (free-tier / local dev)", async () => {
      const fetchMock = vi.fn();
      const result = await verifyTurnstileToken(undefined, undefined, fetchMock);
      expect(result).toEqual({ ok: true, skipped: true });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails closed when secretKey is set and token is missing", async () => {
      const fetchMock = vi.fn();
      const result = await verifyTurnstileToken("", "secret-key-123", fetchMock);
      expect(result).toEqual({ ok: false, error: "missing_token" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("verifies token against Cloudflare Siteverify when both are present", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      );

      const okResult = await verifyTurnstileToken("tok_valid", "sec_live", fetchMock);
      expect(okResult).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledWith(
        TURNSTILE_SITEVERIFY_URL,
        expect.objectContaining({
          method: "POST",
          body: "secret=sec_live&response=tok_valid",
        })
      );

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

      const failResult = await verifyTurnstileToken("tok_bad", "sec_live", fetchMock);
      expect(failResult).toEqual({
        ok: false,
        error: "verification_failed",
        errorCodes: ["invalid-input-response"],
      });
    });

    it("fails closed when Siteverify throws or returns non-2xx", async () => {
      const networkErrorFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline"));
      expect(await verifyTurnstileToken("tok", "sec", networkErrorFetch)).toEqual({
        ok: false,
        error: "siteverify_network_error",
      });

      const httpErrorFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("error", { status: 503 }));
      expect(await verifyTurnstileToken("tok", "sec", httpErrorFetch)).toEqual({
        ok: false,
        error: "siteverify_http_503",
      });
    });
  });

  describe("detectAgentKeyAnomaly", () => {
    it("flags keys with high 401/403/429 ratios or bursts while ignoring normal traffic", () => {
      const now = 1_700_000_000_000;
      const events = [
        // Normal key: 12 requests, 1 error (8.3%)
        ...Array.from({ length: 11 }, (_, i) => ({
          keyPrefix: "meme_ok",
          status: 200,
          ts: now - i * 1_000,
        })),
        { keyPrefix: "meme_ok", status: 429, ts: now - 12_000 },

        // Abusive error-ratio key: 10 requests, 7 errors (70%)
        ...Array.from({ length: 7 }, (_, i) => ({
          keyPrefix: "meme_bad",
          status: i % 3 === 0 ? 401 : i % 3 === 1 ? 403 : 429,
          ts: now - i * 1_000,
        })),
        ...Array.from({ length: 3 }, (_, i) => ({
          keyPrefix: "meme_bad",
          status: 200,
          ts: now - (i + 10) * 1_000,
        })),

        // Burst key: 105 successful requests within window
        ...Array.from({ length: 105 }, (_, i) => ({
          keyPrefix: "meme_burst",
          status: 200,
          ts: now - i * 100,
        })),

        // Old errors outside the 5-minute window should be ignored
        ...Array.from({ length: 12 }, (_, i) => ({
          keyPrefix: "meme_old",
          status: 401,
          ts: now - 400_000 - i * 1_000,
        })),
      ];

      const report = detectAgentKeyAnomaly(events, 300_000);
      expect(report.flagged).toEqual([
        {
          keyPrefix: "meme_bad",
          reason: "high_error_ratio",
          total: 10,
          errors: 7,
        },
        {
          keyPrefix: "meme_burst",
          reason: "burst_volume",
          total: 105,
          errors: 0,
        },
      ]);
    });

    it("returns an empty flagged list when given no events", () => {
      expect(detectAgentKeyAnomaly([])).toEqual({ flagged: [] });
    });
  });
});
