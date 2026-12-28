import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  AiEstimateRequestSchema,
  AiGenerationKindSchema,
  CaptionCheckRequestSchema,
  DEFAULT_AI_SPEND_CAP_USD,
  IgDryRunRequestSchema,
  MemeDocumentSchema,
  STARTER_TEMPLATES,
  buildAlgorithmLoreCaption,
  buildInstagramDryRunPackage,
  checkCaptionSafety,
  estimateAiCost,
  getTemplateById,
} from "@meme/shared";

type Bindings = {
  ENVIRONMENT?: string;
  CORS_ORIGIN?: string;
  PUBLIC_ORIGIN?: string;
  ASSETS?: Fetcher;
  DB?: D1Database;
  MEDIA?: R2Bucket;
};

export const app = new Hono<{ Bindings: Bindings }>();

app.use("*", async (c, next) => {
  const origin = c.env?.CORS_ORIGIN || "*";
  return cors({
    origin,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  })(c, next);
});

const MCP_TOOLS = [
  {
    name: "list_templates",
    description: "List original/CC0 meme templates with normalized text-layer slots.",
    inputSchema: {
      type: "object",
      properties: { category: { type: "string" } },
    },
  },
  {
    name: "validate_meme_document",
    description: "Validate a versioned MemeDocument JSON payload (human/agent parity).",
    inputSchema: {
      type: "object",
      required: ["schemaVersion", "templateId", "width", "height", "layers"],
    },
  },
  {
    name: "generate_caption",
    description: "Generate a deterministic long-description lore-drop caption ($0) with no-personal-names check for @unsolicited.lore.drops.",
    inputSchema: {
      type: "object",
      required: ["templateId", "lines"],
      properties: {
        templateId: { type: "string" },
        lines: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "check_caption_safety",
    description: "Validate a caption against length limits and the @unsolicited.lore.drops no-personal-names policy.",
    inputSchema: {
      type: "object",
      required: ["caption"],
      properties: {
        caption: { type: "string" },
        account: { type: "string" },
        mode: { type: "string", enum: ["short", "long-lore-drop"] },
      },
    },
  },
  {
    name: "estimate_ai_cost",
    description: "Estimate cost before any paid AI generation call ($0 default cap requires approval for paid spend).",
    inputSchema: {
      type: "object",
      required: ["kind"],
      properties: {
        kind: { type: "string", enum: ["deterministic-caption", "ai-caption", "ai-image-draft", "ai-image-hd"] },
        count: { type: "number" },
      },
    },
  },
];

app.get("/api/v1/health", (c) => {
  return c.json({
    ok: true,
    service: "meme",
    version: "v1",
    architecture: "single-worker",
    environment: c.env?.ENVIRONMENT ?? "local",
    bindings: {
      d1: Boolean(c.env?.DB),
      r2: Boolean(c.env?.MEDIA),
      assets: Boolean(c.env?.ASSETS),
    },
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/v1/auth/config", (c) => {
  return c.json({
    anonymousCreation: true,
    anonymousExport: true,
    methods: {
      emailPassword: true,
      magicLink: true,
      oauth: ["github", "google"],
      plannedOauth: ["discord"],
    },
    apiKeysForAgents: true,
    status: "schema_ready_awaiting_d1_and_secrets",
  });
});

app.get("/api/v1/templates", (c) => {
  const category = c.req.query("category");
  const items = category
    ? STARTER_TEMPLATES.filter((t) => t.category === category)
    : STARTER_TEMPLATES;
  return c.json({ templates: items, total: items.length });
});

app.get("/api/v1/templates/:id", (c) => {
  const tpl = getTemplateById(c.req.param("id"));
  if (!tpl) return c.json({ error: "template_not_found" }, 404);
  return c.json({ template: tpl });
});

app.post("/api/v1/memes/validate", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = MemeDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, issues: parsed.error.issues }, 400);
  }
  const tpl = getTemplateById(parsed.data.templateId);
  if (!tpl && !parsed.data.customBackgroundDataUrl) {
    return c.json(
      { ok: false, error: "unknown_template_id", templateId: parsed.data.templateId },
      400
    );
  }
  return c.json({ ok: true, document: parsed.data });
});

app.post("/api/v1/captions/check", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = CaptionCheckRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, issues: parsed.error.issues }, 400);
  }
  return c.json(
    checkCaptionSafety(parsed.data.caption, parsed.data.account, parsed.data.mode)
  );
});

app.post("/api/v1/captions/generate-lore", async (c) => {
  const raw = (await c.req.json().catch(() => ({}))) as {
    templateId?: string;
    lines?: string[];
  };
  const tpl = raw.templateId ? getTemplateById(raw.templateId) : undefined;
  const lines = Array.isArray(raw.lines) ? raw.lines.map(String) : [];
  const caption = buildAlgorithmLoreCaption(lines, tpl?.name ?? "Meme");
  const check = checkCaptionSafety(caption, "@unsolicited.lore.drops", "long-lore-drop");
  return c.json({
    caption,
    costUsd: 0,
    provider: "deterministic-template",
    safety: check,
  });
});

app.post("/api/v1/ai/estimate", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = AiEstimateRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, issues: parsed.error.issues }, 400);
  }
  return c.json(estimateAiCost(parsed.data.kind, parsed.data.count, DEFAULT_AI_SPEND_CAP_USD));
});

app.post("/api/v1/ai/generate", async (c) => {
  const raw = (await c.req.json().catch(() => null)) as {
    kind?: unknown;
    count?: number;
    approvalConfirmed?: boolean;
  } | null;
  const kindParsed = AiGenerationKindSchema.safeParse(raw?.kind);
  if (!kindParsed.success) {
    return c.json({ ok: false, error: "invalid_kind" }, 400);
  }
  const estimate = estimateAiCost(kindParsed.data, raw?.count ?? 1, DEFAULT_AI_SPEND_CAP_USD);
  if (estimate.requiresApproval && !raw?.approvalConfirmed) {
    return c.json(
      {
        ok: false,
        error: "approval_required",
        estimate,
      },
      402
    );
  }
  if (kindParsed.data === "deterministic-caption") {
    return c.json({
      ok: true,
      estimate,
      provider: "deterministic-template",
      message: "Use POST /api/v1/captions/generate-lore for deterministic captions ($0).",
    });
  }
  return c.json(
    {
      ok: false,
      error: "provider_not_configured",
      estimate,
      message: "Paid AI provider keys are not yet configured on this Worker.",
    },
    503
  );
});

app.post("/api/v1/ig/dry-run", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = IgDryRunRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, issues: parsed.error.issues }, 400);
  }
  const pkg = buildInstagramDryRunPackage(
    parsed.data.document,
    parsed.data.account,
    parsed.data.altText,
    parsed.data.scheduledForIso
  );
  return c.json(pkg, pkg.ok ? 200 : 400);
});

app.get("/api/v1/mcp/tools", (c) => {
  return c.json({
    server: "meme.humza.website",
    protocol: "2025-03-26",
    tools: MCP_TOOLS,
  });
});

// Minimal JSON-RPC 2.0 MCP server endpoint (PRJ-5370..PRJ-5377 foundation)
app.post("/api/v1/mcp", async (c) => {
  const rpc = (await c.req.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  } | null;

  if (!rpc || rpc.jsonrpc !== "2.0" || !rpc.method) {
    return c.json(
      { jsonrpc: "2.0", id: rpc?.id ?? null, error: { code: -32600, message: "Invalid Request" } },
      400
    );
  }

  const reply = (result: unknown) =>
    c.json({ jsonrpc: "2.0", id: rpc.id ?? null, result });

  if (rpc.method === "initialize") {
    return reply({
      protocolVersion: "2025-03-26",
      serverInfo: { name: "meme.humza.website", version: "0.1.0" },
      capabilities: { tools: {} },
    });
  }

  if (rpc.method === "tools/list") {
    return reply({ tools: MCP_TOOLS });
  }

  if (rpc.method === "tools/call") {
    const toolName = String(rpc.params?.name ?? "");
    const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;

    if (toolName === "list_templates") {
      const cat = typeof args.category === "string" ? args.category : undefined;
      const items = cat
        ? STARTER_TEMPLATES.filter((t) => t.category === cat)
        : STARTER_TEMPLATES;
      return reply({
        content: [{ type: "text", text: JSON.stringify({ templates: items, total: items.length }) }],
      });
    }

    if (toolName === "validate_meme_document") {
      const parsed = MemeDocumentSchema.safeParse(args);
      return reply({
        content: [
          {
            type: "text",
            text: JSON.stringify(
              parsed.success
                ? { ok: true, document: parsed.data }
                : { ok: false, issues: parsed.error.issues }
            ),
          },
        ],
      });
    }

    if (toolName === "generate_caption") {
      const tpl = typeof args.templateId === "string" ? getTemplateById(args.templateId) : undefined;
      const lines = Array.isArray(args.lines) ? args.lines.map(String) : [];
      const caption = buildAlgorithmLoreCaption(lines, tpl?.name ?? "Meme");
      const safety = checkCaptionSafety(caption, "@unsolicited.lore.drops", "long-lore-drop");
      return reply({
        content: [{ type: "text", text: JSON.stringify({ caption, costUsd: 0, safety }) }],
      });
    }

    if (toolName === "check_caption_safety") {
      const parsed = CaptionCheckRequestSchema.safeParse(args);
      if (!parsed.success) {
        return reply({
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }],
        });
      }
      const res = checkCaptionSafety(parsed.data.caption, parsed.data.account, parsed.data.mode);
      return reply({ content: [{ type: "text", text: JSON.stringify(res) }] });
    }

    if (toolName === "estimate_ai_cost") {
      const parsed = AiEstimateRequestSchema.safeParse(args);
      if (!parsed.success) {
        return reply({
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }],
        });
      }
      return reply({
        content: [{ type: "text", text: JSON.stringify(estimateAiCost(parsed.data.kind, parsed.data.count)) }],
      });
    }

    return c.json(
      { jsonrpc: "2.0", id: rpc.id ?? null, error: { code: -32601, message: `Unknown tool: ${toolName}` } },
      404
    );
  }

  return c.json(
    { jsonrpc: "2.0", id: rpc.id ?? null, error: { code: -32601, message: `Method not found: ${rpc.method}` } },
    404
  );
});

// Single-worker CDN route backed by R2 MEDIA binding
app.get("/cdn/*", async (c) => {
  if (!c.env?.MEDIA) {
    return c.json({ error: "cdn_binding_missing", path: c.req.path }, 503);
  }
  const key = c.req.path.replace(/^\/cdn\/+/, "");
  if (!key) {
    return c.json({ error: "missing_asset_key" }, 400);
  }
  const obj = await c.env.MEDIA.get(key);
  if (!obj) {
    return c.json({ error: "asset_not_found", key }, 404);
  }
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
});

// Single-worker SPA fallback for non-API/CDN routes
app.all("*", (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: "not_found" }, 404);
});

export default app;
