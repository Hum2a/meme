import { describe, expect, it } from "vitest";
import { app } from "./index";

function makeValidMemeDocument(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    templateId: "lore-iceberg",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "layer-top",
        text: "When the deploy works on the first try",
        x: 0.5,
        y: 0.14,
        maxWidth: 0.9,
        fontSize: 0.065,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
      {
        id: "layer-bottom",
        text: "Suspicious silence in the group chat",
        x: 0.5,
        y: 0.86,
        maxWidth: 0.9,
        fontSize: 0.065,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
    captionMode: "long-lore-drop",
    captionText: "Nobody touched prod after 4pm. Yet somehow the dashboard turned green.",
    altText: "Iceberg meme comparing calm surface deploy optimism with suspicious silence below.",
    createdBy: "human",
    ...overrides,
  };
}

describe("API contract tests (PRJ-5205) & smoke flow (PRJ-5195)", () => {
  it("1. exposes health, ready, and stats contract shapes", async () => {
    const healthRes = await app.request("/api/v1/health");
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      ok: boolean;
      service: string;
      version: string;
      architecture: string;
      environment: string;
      bindings: { d1: boolean; r2: boolean; assets: boolean };
      timestamp: string;
    };
    expect(health.ok).toBe(true);
    expect(health.service).toBe("meme");
    expect(health.version).toBe("v1");
    expect(health.architecture).toBe("single-worker");
    expect(typeof health.environment).toBe("string");
    expect(typeof health.bindings.d1).toBe("boolean");
    expect(typeof health.bindings.r2).toBe("boolean");
    expect(typeof health.bindings.assets).toBe("boolean");
    expect(Number.isNaN(Date.parse(health.timestamp))).toBe(false);

    const readyRes = await app.request("/api/v1/ready");
    expect(readyRes.status).toBe(200);
    const ready = (await readyRes.json()) as {
      ok: boolean;
      d1: boolean;
      r2: boolean;
      assets: boolean;
    };
    expect(ready.ok).toBe(true);
    expect(typeof ready.d1).toBe("boolean");
    expect(typeof ready.r2).toBe("boolean");
    expect(typeof ready.assets).toBe("boolean");

    const statsRes = await app.request("/api/v1/stats");
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as {
      templates: number;
      mcpTools: number;
      savedMemes: number;
      users: number;
      defaultAiSpendCapUsd: number;
    };
    expect(stats.templates).toBe(52);
    expect(stats.mcpTools).toBe(17);
    expect(typeof stats.savedMemes).toBe("number");
    expect(typeof stats.users).toBe("number");
    expect(stats.defaultAiSpendCapUsd).toBe(0);
  });

  it("2. serves templates with ?category= and ?q= filters plus OpenAPI 3.x spec", async () => {
    const allRes = await app.request("/api/v1/templates");
    expect(allRes.status).toBe(200);
    const all = (await allRes.json()) as {
      templates: Array<{
        id: string;
        slug: string;
        name: string;
        description: string;
        category: string;
        width: number;
        height: number;
        defaultLayers: unknown[];
      }>;
      total: number;
    };
    expect(all.total).toBe(52);
    expect(all.templates).toHaveLength(52);
    const sample = all.templates[0];
    expect(typeof sample.id).toBe("string");
    expect(typeof sample.slug).toBe("string");
    expect(typeof sample.name).toBe("string");
    expect(typeof sample.category).toBe("string");
    expect(sample.width).toBeGreaterThan(0);
    expect(sample.height).toBeGreaterThan(0);
    expect(Array.isArray(sample.defaultLayers)).toBe(true);

    const catRes = await app.request("/api/v1/templates?category=comparison");
    expect(catRes.status).toBe(200);
    const cat = (await catRes.json()) as {
      templates: Array<{ category: string }>;
      total: number;
    };
    expect(cat.total).toBeGreaterThan(0);
    expect(cat.total).toBe(cat.templates.length);
    expect(cat.templates.every((t) => t.category === "comparison")).toBe(true);

    const qRes = await app.request("/api/v1/templates?q=iceberg");
    expect(qRes.status).toBe(200);
    const q = (await qRes.json()) as {
      templates: Array<{ id: string }>;
      total: number;
    };
    expect(q.total).toBeGreaterThanOrEqual(1);
    expect(q.templates.some((t) => t.id === "lore-iceberg")).toBe(true);

    const oaRes = await app.request("/api/v1/openapi.json");
    expect(oaRes.status).toBe(200);
    const oa = (await oaRes.json()) as {
      openapi: string;
      info: { title: string; version: string };
      servers: Array<{ url: string }>;
      paths: Record<string, unknown>;
    };
    expect(oa.openapi).toMatch(/^3\.\d+\.\d+$/);
    expect(typeof oa.info.title).toBe("string");
    expect(Array.isArray(oa.servers)).toBe(true);
    expect(oa.paths["/api/v1/health"]).toBeDefined();
    expect(oa.paths["/api/v1/templates"]).toBeDefined();
    expect(oa.paths["/api/v1/captions/check"]).toBeDefined();
    expect(oa.paths["/api/v1/ai/estimate"]).toBeDefined();
    expect(oa.paths["/api/v1/ig/dry-run"]).toBeDefined();
    expect(oa.paths["/api/v1/mcp"]).toBeDefined();
  });

  it("3. returns safe default feature flags on /api/v1/flags", async () => {
    const res = await app.request("/api/v1/flags");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      flags: Record<string, boolean>;
      definitions: Array<{ key: string; enabled: boolean; killSwitch: boolean }>;
      updatedAt: string;
    };
    expect(json.flags.ai_generation_enabled).toBe(false);
    expect(json.flags.anonymous_export_enabled).toBe(true);
    expect(Array.isArray(json.definitions)).toBe(true);
    expect(json.definitions.length).toBeGreaterThanOrEqual(2);
    expect(Number.isNaN(Date.parse(json.updatedAt))).toBe(false);
  });

  it("4. checks captions on /api/v1/captions/check (safe passes, personal name flagged)", async () => {
    const safeRes = await app.request("/api/v1/captions/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        caption: "The printer remembered the Tuesday incident and chose violence.",
        account: "@unsolicited.lore.drops",
        mode: "long-lore-drop",
      }),
    });
    expect(safeRes.status).toBe(200);
    const safeJson = (await safeRes.json()) as {
      ok: boolean;
      account: string;
      characterCount: number;
      maxCharacters: number;
      warnings: string[];
      flaggedTerms: string[];
    };
    expect(safeJson.ok).toBe(true);
    expect(safeJson.account).toBe("@unsolicited.lore.drops");
    expect(safeJson.characterCount).toBeGreaterThan(0);
    expect(safeJson.maxCharacters).toBeGreaterThan(0);
    expect(safeJson.flaggedTerms).toEqual([]);
    expect(Array.isArray(safeJson.warnings)).toBe(true);

    const flaggedRes = await app.request("/api/v1/captions/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        caption: "Humza told the group chat this would definitely work.",
        account: "@unsolicited.lore.drops",
        mode: "long-lore-drop",
      }),
    });
    expect(flaggedRes.status).toBe(200);
    const flaggedJson = (await flaggedRes.json()) as {
      ok: boolean;
      flaggedTerms: string[];
      warnings: string[];
    };
    expect(flaggedJson.ok).toBe(false);
    expect(flaggedJson.flaggedTerms).toContain("humza");
    expect(flaggedJson.warnings.length).toBeGreaterThan(0);
  });

  it("5. enforces $0 deterministic cost and 402 approval_required on paid AI routes", async () => {
    const detRes = await app.request("/api/v1/ai/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "deterministic-caption", count: 1 }),
    });
    expect(detRes.status).toBe(200);
    const det = (await detRes.json()) as {
      kind: string;
      count: number;
      unitCostUsd: number;
      estimatedCostUsd: number;
      defaultCapUsd: number;
      requiresApproval: boolean;
      note: string;
    };
    expect(det.kind).toBe("deterministic-caption");
    expect(det.unitCostUsd).toBe(0);
    expect(det.estimatedCostUsd).toBe(0);
    expect(det.defaultCapUsd).toBe(0);
    expect(det.requiresApproval).toBe(false);
    expect(typeof det.note).toBe("string");

    const paidRes = await app.request("/api/v1/ai/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "ai-image-draft", count: 1 }),
    });
    expect(paidRes.status).toBe(200);
    const paid = (await paidRes.json()) as {
      kind: string;
      estimatedCostUsd: number;
      defaultCapUsd: number;
      requiresApproval: boolean;
    };
    expect(paid.kind).toBe("ai-image-draft");
    expect(paid.estimatedCostUsd).toBeGreaterThan(0);
    expect(paid.defaultCapUsd).toBe(0);
    expect(paid.requiresApproval).toBe(true);

    const genRes = await app.request("/api/v1/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "ai-image-draft", count: 1 }),
    });
    expect(genRes.status).toBe(402);
    const gen = (await genRes.json()) as {
      ok: boolean;
      error: string;
      estimate: { requiresApproval: boolean; estimatedCostUsd: number };
    };
    expect(gen.ok).toBe(false);
    expect(gen.error).toBe("approval_required");
    expect(gen.estimate.requiresApproval).toBe(true);
    expect(gen.estimate.estimatedCostUsd).toBeGreaterThan(0);
  });

  it("6. builds a valid Instagram dry-run package on /api/v1/ig/dry-run", async () => {
    const doc = makeValidMemeDocument();
    const res = await app.request("/api/v1/ig/dry-run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        document: doc,
        account: "@unsolicited.lore.drops",
        altText: doc.altText,
      }),
    });
    expect(res.status).toBe(200);
    const pkg = (await res.json()) as {
      ok: boolean;
      dryRun?: boolean;
      account?: string;
    };
    expect(pkg.ok).toBe(true);
    expect(pkg.account).toBe("@unsolicited.lore.drops");
  });

  it("7. serves MCP JSON-RPC 2.0 tools/list (17), resources/list, and prompts/list", async () => {
    const toolsRes = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(toolsRes.status).toBe(200);
    const toolsRpc = (await toolsRes.json()) as {
      jsonrpc: string;
      id: number;
      result: { tools: Array<{ name: string; description: string; inputSchema: unknown }> };
    };
    expect(toolsRpc.jsonrpc).toBe("2.0");
    expect(toolsRpc.id).toBe(1);
    expect(toolsRpc.result.tools).toHaveLength(17);

    const restToolsRes = await app.request("/api/v1/mcp/tools");
    expect(restToolsRes.status).toBe(200);
    const restTools = (await restToolsRes.json()) as {
      server: string;
      protocol: string;
      tools: Array<{ name: string }>;
    };
    expect(restTools.server).toBe("meme.humza.website");
    expect(restTools.tools).toHaveLength(17);
    expect(restTools.tools.map((t) => t.name)).toEqual(
      toolsRpc.result.tools.map((t) => t.name)
    );

    const resourcesRes = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "resources/list" }),
    });
    expect(resourcesRes.status).toBe(200);
    const resourcesRpc = (await resourcesRes.json()) as {
      jsonrpc: string;
      id: number;
      result: { resources: Array<{ uri: string; name: string }> };
    };
    expect(resourcesRpc.jsonrpc).toBe("2.0");
    expect(resourcesRpc.id).toBe(2);
    expect(Array.isArray(resourcesRpc.result.resources)).toBe(true);
    expect(resourcesRpc.result.resources.length).toBeGreaterThan(0);

    const promptsRes = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "prompts/list" }),
    });
    expect(promptsRes.status).toBe(200);
    const promptsRpc = (await promptsRes.json()) as {
      jsonrpc: string;
      id: number;
      result: { prompts: Array<{ name: string; description: string }> };
    };
    expect(promptsRpc.jsonrpc).toBe("2.0");
    expect(promptsRpc.id).toBe(3);
    expect(Array.isArray(promptsRpc.result.prompts)).toBe(true);
    expect(promptsRpc.result.prompts.length).toBeGreaterThan(0);
  });

  it("smoke flow: template -> validate -> caption -> export dry-run (PRJ-5195)", async () => {
    const tplRes = await app.request("/api/v1/templates?q=iceberg");
    expect(tplRes.status).toBe(200);
    const tplJson = (await tplRes.json()) as {
      templates: Array<{ id: string; width: number; height: number }>;
    };
    const tpl = tplJson.templates[0];
    expect(tpl).toBeDefined();

    const doc = makeValidMemeDocument({
      templateId: tpl.id,
      width: tpl.width,
      height: tpl.height,
    });

    const validateRes = await app.request("/api/v1/memes/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(doc),
    });
    expect(validateRes.status).toBe(200);
    const validated = (await validateRes.json()) as {
      ok: boolean;
      document: { templateId: string; schemaVersion: number };
    };
    expect(validated.ok).toBe(true);
    expect(validated.document.templateId).toBe(tpl.id);
    expect(validated.document.schemaVersion).toBe(1);

    const badValidateRes = await app.request("/api/v1/memes/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schemaVersion: 999 }),
    });
    expect(badValidateRes.status).toBe(400);
    const badValidated = (await badValidateRes.json()) as {
      ok: boolean;
      issues: unknown[];
    };
    expect(badValidated.ok).toBe(false);
    expect(Array.isArray(badValidated.issues)).toBe(true);

    const loreRes = await app.request("/api/v1/captions/generate-lore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateId: tpl.id,
        lines: ["Surface: clean build", "Deep: nobody checked the cache"],
      }),
    });
    expect(loreRes.status).toBe(200);
    const lore = (await loreRes.json()) as {
      caption: string;
      costUsd: number;
      provider: string;
      safety: { ok: boolean };
    };
    expect(lore.costUsd).toBe(0);
    expect(lore.provider).toBe("deterministic-template");
    expect(lore.safety.ok).toBe(true);

    const dryRunRes = await app.request("/api/v1/ig/dry-run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        document: { ...doc, captionText: lore.caption },
        account: "@unsolicited.lore.drops",
        altText: doc.altText,
      }),
    });
    expect(dryRunRes.status).toBe(200);
    const dryRun = (await dryRunRes.json()) as { ok: boolean };
    expect(dryRun.ok).toBe(true);
  });
});
