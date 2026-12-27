import { describe, expect, it } from "vitest";
import { app } from "./index";

describe("@meme/api", () => {
  it("responds ok on /api/v1/health", async () => {
    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; version: string };
    expect(json.ok).toBe(true);
    expect(json.version).toBe("v1");
  });

  it("lists original starter templates on /api/v1/templates", async () => {
    const res = await app.request("/api/v1/templates");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { templates: Array<{ id: string }>; total: number };
    expect(json.total).toBeGreaterThanOrEqual(4);
  });

  it("flags personal names on /api/v1/captions/check for @unsolicited.lore.drops", async () => {
    const res = await app.request("/api/v1/captions/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        caption: "Made by Humza for the timeline",
        account: "@unsolicited.lore.drops",
        mode: "long-lore-drop",
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; flaggedTerms: string[] };
    expect(json.ok).toBe(false);
    expect(json.flaggedTerms).toContain("humza");
  });
});
