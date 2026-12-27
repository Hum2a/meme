import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  CaptionCheckRequestSchema,
  MemeDocumentSchema,
  STARTER_TEMPLATES,
  buildAlgorithmLoreCaption,
  checkCaptionSafety,
  getTemplateById,
} from "@meme/shared";

type Bindings = {
  ENVIRONMENT?: string;
  CORS_ORIGIN?: string;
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
    inputSchema: { type: "object", properties: { category: { type: "string" } } },
  },
  {
    name: "validate_meme_document",
    description: "Validate a versioned MemeDocument JSON payload (human/agent parity).",
    inputSchema: { type: "object", required: ["schemaVersion", "templateId", "width", "height", "layers"] },
  },
  {
    name: "generate_caption",
    description: "Generate a deterministic long-description lore-drop caption with no-personal-names check for @unsolicited.lore.drops.",
    inputSchema: { type: "object", required: ["templateId", "lines"] },
  },
  {
    name: "estimate_ai_cost",
    description: "Estimate cost before any paid AI generation call (returns $0 for deterministic templates).",
    inputSchema: { type: "object", required: ["kind"] },
  },
];

app.get("/api/v1/health", (c) => {
  return c.json({
    ok: true,
    service: "meme-api",
    version: "v1",
    environment: c.env?.ENVIRONMENT ?? "local",
    timestamp: new Date().toISOString(),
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
  const result = checkCaptionSafety(
    parsed.data.caption,
    parsed.data.account,
    parsed.data.mode
  );
  return c.json(result);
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

app.get("/api/v1/mcp/tools", (c) => {
  return c.json({
    server: "meme.humza.website",
    protocol: "mcp-manifest-v0",
    tools: MCP_TOOLS,
  });
});

export default app;
