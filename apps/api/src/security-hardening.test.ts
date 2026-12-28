import { describe, expect, it } from "vitest";
import { app } from "./index";

describe("P0 security hardening", () => {
  it("HTML-escapes slug inside /m/:slug Open Graph meta tags", async () => {
    const fakeAssets = {
      fetch: async () => new Response("<html><head></head><body>ok</body></html>"),
    } as unknown as Fetcher;

    const payload = `test"><script>alert(1)</script>`;
    const res = await app.request(
      `https://meme.humza.website/m/${encodeURIComponent(payload)}`,
      {},
      { ASSETS: fakeAssets, PUBLIC_ORIGIN: "https://meme.humza.website" }
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("rejects non-raster MIME types on PUT /api/v1/memes/:slug/image", async () => {
    const fakeMedia = {
      put: async () => undefined,
    } as unknown as R2Bucket;

    const res = await app.request(
      "/api/v1/memes/valid-slug/image",
      {
        method: "PUT",
        headers: { "Content-Type": "text/html" },
        body: "<script>alert(1)</script>",
      },
      { MEDIA: fakeMedia }
    );
    expect(res.status).toBe(415);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("unsupported_media_type");
  });

  it("does not echo arbitrary untrusted Origins in CORS headers", async () => {
    const res = await app.request("/api/v1/health", {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).not.toBe(
      "https://evil.example"
    );
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("blocks disposable email domains on POST /api/v1/auth/register", async () => {
    const fakeDb = {
      prepare: () => ({ bind: () => ({ first: async () => null }) }),
    } as unknown as D1Database;

    const res = await app.request(
      "/api/v1/auth/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "bot@mailinator.com",
          password: "super-strong-password-123",
        }),
      },
      { DB: fakeDb }
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("disposable_email_blocked");
  });
});
