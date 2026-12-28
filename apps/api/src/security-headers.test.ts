import { describe, expect, it } from "vitest";
import {
  buildCspDirectiveString,
  buildSecurityHeaders,
} from "./lib/security-headers";

describe("buildCspDirectiveString", () => {
  it("builds a strict default CSP with required directives", () => {
    const csp = buildCspDirectiveString();

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("img-src 'self' data: blob: https:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("'nonce-");
  });

  it("includes a valid nonce in script-src", () => {
    const csp = buildCspDirectiveString({ nonce: "rAnd0m_N0nce+123=" });

    expect(csp).toContain("script-src 'self' 'nonce-rAnd0m_N0nce+123='");
  });

  it("omits nonce when blank or whitespace-only", () => {
    const csp = buildCspDirectiveString({ nonce: "   " });

    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'nonce-");
  });

  it("throws on unsafe nonce characters", () => {
    expect(() =>
      buildCspDirectiveString({ nonce: "abc; script-src 'unsafe-inline'" })
    ).toThrow(/Invalid CSP nonce/);
  });

  it("appends deduplicated connect-src origins", () => {
    const csp = buildCspDirectiveString({
      connectSources: [
        "'self'",
        "https://api.example.com",
        "https://api.example.com",
        "https://cdn.example.com",
        "   ",
      ],
    });

    expect(csp).toContain(
      "connect-src 'self' https://api.example.com https://cdn.example.com"
    );
  });

  it("throws on unsafe connect-src characters", () => {
    expect(() =>
      buildCspDirectiveString({
        connectSources: ["https://api.example.com; object-src *"],
      })
    ).toThrow(/Invalid CSP connect-src entry/);
  });
});

describe("buildSecurityHeaders", () => {
  it("defaults to report-only CSP with HSTS and baseline security headers", () => {
    const headers = buildSecurityHeaders();

    expect(headers["Strict-Transport-Security"]).toBe(
      "max-age=31536000; includeSubDomains"
    );
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toBeTruthy();
    expect(headers["X-Frame-Options"]).toBe("SAMEORIGIN");

    expect(headers["Content-Security-Policy-Report-Only"]).toBeDefined();
    expect(headers["Content-Security-Policy"]).toBeUndefined();
    expect(headers["Content-Security-Policy-Report-Only"]).toContain(
      "frame-ancestors 'self'"
    );
    expect(headers["Content-Security-Policy-Report-Only"]).toContain(
      "object-src 'none'"
    );
  });

  it("uses enforcing Content-Security-Policy header when reportOnly is false", () => {
    const headers = buildSecurityHeaders({
      reportOnly: false,
      nonce: "enforceNonce42",
    });

    expect(headers["Content-Security-Policy"]).toBeDefined();
    expect(headers["Content-Security-Policy-Report-Only"]).toBeUndefined();
    expect(headers["Content-Security-Policy"]).toContain(
      "script-src 'self' 'nonce-enforceNonce42'"
    );
    expect(headers["Content-Security-Policy"]).toContain(
      "frame-ancestors 'self'"
    );
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
  });

  it("omits Strict-Transport-Security when enableHsts is false", () => {
    const headers = buildSecurityHeaders({ enableHsts: false });

    expect(headers["Strict-Transport-Security"]).toBeUndefined();
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("SAMEORIGIN");
  });

  it("forwards connectSources into the generated CSP header", () => {
    const headers = buildSecurityHeaders({
      reportOnly: true,
      connectSources: ["https://telemetry.example.com"],
    });

    expect(headers["Content-Security-Policy-Report-Only"]).toContain(
      "connect-src 'self' https://telemetry.example.com"
    );
  });
});
