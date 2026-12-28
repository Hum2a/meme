import { describe, expect, it } from "vitest";
import {
  REMOTE_IMPORT_ENABLED_DEFAULT,
  REMOTE_IMPORT_LIMITS,
  validateRemoteImportRequest,
  validateRemoteImportResponse,
} from "./lib/remote-import-guard";

describe("remote-import-guard", () => {
  describe("defaults and limits", () => {
    it("defaults remote import to OFF and enforces configured limits", () => {
      expect(REMOTE_IMPORT_ENABLED_DEFAULT).toBe(false);
      expect(REMOTE_IMPORT_LIMITS).toEqual({
        timeoutMs: 5000,
        maxBytes: 8 * 1024 * 1024,
        maxRedirects: 2,
        allowedContentTypes: ["image/png", "image/jpeg", "image/webp"],
      });
    });
  });

  describe("validateRemoteImportRequest", () => {
    it("blocks requests by default when featureEnabled is omitted or false", () => {
      const omitted = validateRemoteImportRequest({
        url: "https://cdn.example.com/meme.png",
      });
      expect(omitted.ok).toBe(false);
      if (!omitted.ok) {
        expect(omitted.error).toBe("remote_import_disabled");
      }

      const explicitFalse = validateRemoteImportRequest({
        url: "https://cdn.example.com/meme.png",
        featureEnabled: false,
      });
      expect(explicitFalse.ok).toBe(false);
      if (!explicitFalse.ok) {
        expect(explicitFalse.error).toBe("remote_import_disabled");
      }
    });

    it("allows valid public HTTPS URLs when featureEnabled is true", () => {
      const result = validateRemoteImportRequest({
        url: "https://cdn.example.com/templates/doge.png",
        featureEnabled: true,
      });
      expect(result).toEqual({
        ok: true,
        url: "https://cdn.example.com/templates/doge.png",
      });
    });

    it("blocks localhost, loopback, metadata, and RFC1918 private IPs (SSRF)", () => {
      const blockedUrls = [
        "https://localhost/image.png",
        "https://sub.localhost/image.png",
        "https://127.0.0.1/image.png",
        "https://[::1]/image.png",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.5/internal.png",
        "https://172.16.0.1/internal.png",
        "https://172.31.255.254/internal.png",
        "https://192.168.1.10/internal.png",
      ];

      for (const url of blockedUrls) {
        const result = validateRemoteImportRequest({ url, featureEnabled: true });
        expect(result.ok, `expected ${url} to be blocked`).toBe(false);
        if (!result.ok) {
          expect(result.error, `expected ssrf_blocked for ${url}`).toBe("ssrf_blocked");
        }
      }
    });

    it("blocks non-HTTPS protocols and embedded credentials", () => {
      const httpResult = validateRemoteImportRequest({
        url: "http://cdn.example.com/image.png",
        featureEnabled: true,
      });
      expect(httpResult.ok).toBe(false);
      if (!httpResult.ok) {
        expect(httpResult.error).toBe("insecure_protocol");
      }

      const credsResult = validateRemoteImportRequest({
        url: "https://user:pass@cdn.example.com/image.png",
        featureEnabled: true,
      });
      expect(credsResult.ok).toBe(false);
      if (!credsResult.ok) {
        expect(credsResult.error).toBe("credentials_not_allowed");
      }
    });
  });

  describe("validateRemoteImportResponse", () => {
    it("allows valid raster image responses within size and redirect limits", () => {
      expect(
        validateRemoteImportResponse({
          status: 200,
          contentType: "image/png",
          contentLength: 1024,
          redirectCount: 0,
        })
      ).toEqual({
        ok: true,
        contentType: "image/png",
        contentLength: 1024,
      });

      expect(
        validateRemoteImportResponse({
          status: 200,
          contentType: "IMAGE/JPEG; charset=binary",
          contentLength: REMOTE_IMPORT_LIMITS.maxBytes,
          redirectCount: REMOTE_IMPORT_LIMITS.maxRedirects,
        })
      ).toEqual({
        ok: true,
        contentType: "image/jpeg",
        contentLength: REMOTE_IMPORT_LIMITS.maxBytes,
      });

      expect(
        validateRemoteImportResponse({
          status: 200,
          contentType: "image/webp",
          contentLength: null,
        })
      ).toEqual({
        ok: true,
        contentType: "image/webp",
        contentLength: null,
      });
    });

    it("blocks oversized responses", () => {
      const result = validateRemoteImportResponse({
        status: 200,
        contentType: "image/png",
        contentLength: REMOTE_IMPORT_LIMITS.maxBytes + 1,
        redirectCount: 0,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("payload_too_large");
      }
    });

    it("blocks disallowed content-types including text/html and image/svg+xml", () => {
      for (const contentType of ["text/html", "text/html; charset=utf-8", "image/svg+xml", "application/json", ""]) {
        const result = validateRemoteImportResponse({
          status: 200,
          contentType,
          contentLength: 512,
          redirectCount: 0,
        });
        expect(result.ok, `expected ${contentType} to be blocked`).toBe(false);
        if (!result.ok) {
          expect(result.error).toBe("disallowed_content_type");
        }
      }
    });

    it("blocks excessive redirects", () => {
      const result = validateRemoteImportResponse({
        status: 200,
        contentType: "image/png",
        contentLength: 512,
        redirectCount: REMOTE_IMPORT_LIMITS.maxRedirects + 1,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("too_many_redirects");
      }
    });

    it("blocks non-2xx HTTP statuses", () => {
      const result = validateRemoteImportResponse({
        status: 404,
        contentType: "image/png",
        contentLength: 512,
        redirectCount: 0,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("invalid_status");
      }
    });
  });
});
