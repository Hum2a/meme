import { describe, expect, it } from "vitest";
import { getCacheControlForPath } from "./lib/cache-headers";

describe("getCacheControlForPath", () => {
  it("returns no-store for non-GET methods even on cacheable routes", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
      expect(getCacheControlForPath("/assets/app-abc123.js", method)).toBe(
        "no-store"
      );
      expect(getCacheControlForPath("/", method)).toBe("no-store");
      expect(getCacheControlForPath("/m/demo-id", method)).toBe("no-store");
      expect(getCacheControlForPath("/cdn/img/123.webp", method)).toBe(
        "no-store"
      );
      expect(getCacheControlForPath("/api/v1/templates", method)).toBe(
        "no-store"
      );
    }
  });

  it("returns no-store for auth and admin API routes", () => {
    expect(getCacheControlForPath("/api/v1/auth")).toBe("no-store");
    expect(getCacheControlForPath("/api/v1/auth/session")).toBe("no-store");
    expect(getCacheControlForPath("/api/v1/auth/login")).toBe("no-store");
    expect(getCacheControlForPath("/api/v1/admin")).toBe("no-store");
    expect(getCacheControlForPath("/api/v1/admin/users")).toBe("no-store");
  });

  it("returns immutable long-lived caching for hashed static assets", () => {
    expect(getCacheControlForPath("/assets/index-D1f2A3.js")).toBe(
      "public, max-age=31536000, immutable"
    );
    expect(getCacheControlForPath("/assets/styles/main.css?v=1")).toBe(
      "public, max-age=31536000, immutable"
    );
  });

  it("returns no-cache for SPA HTML entrypoints", () => {
    expect(getCacheControlForPath("/")).toBe("no-cache");
    expect(getCacheControlForPath("/index.html")).toBe("no-cache");
    expect(getCacheControlForPath("/index.html?ref=nav")).toBe("no-cache");
  });

  it("returns short SWR caching for share pages", () => {
    expect(getCacheControlForPath("/m/abc123")).toBe(
      "public, max-age=60, stale-while-revalidate=300"
    );
    expect(getCacheControlForPath("/m/abc123/og?variant=square")).toBe(
      "public, max-age=60, stale-while-revalidate=300"
    );
  });

  it("returns day-long SWR caching for CDN media", () => {
    expect(getCacheControlForPath("/cdn/memes/123.png")).toBe(
      "public, max-age=86400, stale-while-revalidate=604800"
    );
    expect(getCacheControlForPath("/cdn/thumbnails/456.webp")).toBe(
      "public, max-age=86400, stale-while-revalidate=604800"
    );
  });

  it("returns short SWR caching for public read API endpoints", () => {
    expect(getCacheControlForPath("/api/v1/templates")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );
    expect(getCacheControlForPath("/api/v1/templates/featured")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );
    expect(getCacheControlForPath("/api/v1/stats")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );
    expect(getCacheControlForPath("/api/v1/flags?env=prod")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );
  });

  it("defaults to GET when method is omitted", () => {
    expect(getCacheControlForPath("/api/v1/stats")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );
  });

  it("returns no-store for unmatched routes", () => {
    expect(getCacheControlForPath("/api/v1/projects")).toBe("no-store");
    expect(getCacheControlForPath("/api/v1/billing/invoices")).toBe("no-store");
    expect(getCacheControlForPath("/unknown/path")).toBe("no-store");
  });
});
