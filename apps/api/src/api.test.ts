import { describe, expect, it } from "vitest";
import { app } from "./index";

describe("@meme/api", () => {
  it("responds ok on /api/v1/health with single-worker metadata", async () => {
    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; version: string; architecture: string };
    expect(json.ok).toBe(true);
    expect(json.version).toBe("v1");
    expect(json.architecture).toBe("single-worker");
  });

  it("lists all original starter templates on /api/v1/templates", async () => {
    const res = await app.request("/api/v1/templates");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { templates: Array<{ id: string }>; total: number };
    expect(json.total).toBeGreaterThanOrEqual(8);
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

  it("blocks paid AI generation when unapproved ($0 default cap)", async () => {
    const res = await app.request("/api/v1/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "ai-image-draft", count: 1 }),
    });
    expect(res.status).toBe(402);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toBe("approval_required");
  });

  it("advertises signed-off auth providers including email/password", async () => {
    const res = await app.request("/api/v1/auth/config");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      anonymousCreation: boolean;
      methods: { emailPassword: boolean; magicLink: boolean; oauth: string[] };
    };
    expect(json.anonymousCreation).toBe(true);
    expect(json.methods.emailPassword).toBe(true);
    expect(json.methods.magicLink).toBe(true);
    expect(json.methods.oauth).toContain("github");
    expect(json.methods.oauth).toContain("google");
  });

  it("serves real JSON-RPC 2.0 MCP tools/list and tools/call", async () => {
    const listRes = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toContain("generate_caption");

    const callRes = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "estimate_ai_cost",
          arguments: { kind: "ai-image-hd", count: 1 },
        },
      }),
    });
    expect(callRes.status).toBe(200);
    const callJson = (await callRes.json()) as {
      result: { content: Array<{ text: string }> };
    };
    const payload = JSON.parse(callJson.result.content[0].text) as { requiresApproval: boolean };
    expect(payload.requiresApproval).toBe(true);
  });
});
