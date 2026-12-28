import { describe, expect, it } from "vitest";
import { app } from "./index";
import { hashPassword, verifyPassword } from "./lib/auth";

describe("@meme/api", () => {
  it("responds ok on /api/v1/health and /api/v1/ready", async () => {
    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; version: string; architecture: string };
    expect(json.ok).toBe(true);
    expect(json.version).toBe("v1");
    expect(json.architecture).toBe("single-worker");

    const ready = await app.request("/api/v1/ready");
    expect(ready.status).toBe(200);
  });

  it("lists all 52 original starter templates and supports ?q= search", async () => {
    const res = await app.request("/api/v1/templates");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { templates: Array<{ id: string }>; total: number };
    expect(json.total).toBe(52);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const qRes = await app.request("/api/v1/templates?q=iceberg");
    const qJson = (await qRes.json()) as { templates: Array<{ id: string }>; total: number };
    expect(qJson.total).toBeGreaterThanOrEqual(1);
    expect(qJson.templates.some((t) => t.id === "lore-iceberg")).toBe(true);
  });

  it("exposes live platform stats on /api/v1/stats", async () => {
    const res = await app.request("/api/v1/stats");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { templates: number; mcpTools: number; defaultAiSpendCapUsd: number };
    expect(json.templates).toBe(52);
    expect(json.mcpTools).toBe(17);
    expect(json.defaultAiSpendCapUsd).toBe(0);
  });

  it("serves robots.txt, sitemap.xml and MCP initialize", async () => {
    expect((await app.request("/robots.txt")).status).toBe(200);
    const sm = await app.request("/sitemap.xml");
    expect(sm.status).toBe(200);
    expect(await sm.text()).toContain("urlset");

    const init = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "initialize" }),
    });
    expect(init.status).toBe(200);
    const initJson = (await init.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe("meme.humza.website");
  });

  it("serves OpenAPI 3.1 spec and llms.txt discovery files", async () => {
    const oa = await app.request("/api/v1/openapi.json");
    expect(oa.status).toBe(200);
    const spec = (await oa.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/mcp"]).toBeDefined();

    const llms = await app.request("/llms.txt");
    expect(llms.status).toBe(200);
    expect(await llms.text()).toContain("/api/v1/mcp");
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

  it("reports auth config with anonymous free use", async () => {
    const res = await app.request("/api/v1/auth/config");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      anonymousCreation: boolean;
      anonymousExport: boolean;
    };
    expect(json.anonymousCreation).toBe(true);
    expect(json.anonymousExport).toBe(true);
  });

  it("hashes and verifies passwords with salted PBKDF2-SHA256", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash.startsWith("pbkdf2_sha256$")).toBe(true);
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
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
