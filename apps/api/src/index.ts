import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  AiEstimateRequestSchema,
  AiGenerationKindSchema,
  CaptionCheckRequestSchema,
  DEFAULT_AI_SPEND_CAP_USD,
  HASHTAG_SETS,
  IgDryRunRequestSchema,
  LORE_VOICE_GUIDE,
  MCP_PROMPTS,
  MCP_RESOURCES,
  ALL_TEMPLATES,
  MemeDocumentSchema,
  buildAlgorithmLoreCaption,
  buildInstagramDryRunPackage,
  buildOEmbedResponse,
  checkCaptionSafety,
  estimateAiCost,
  generateEnhancedCaption,
  getTemplateById,
  rankTemplatesByPerformance,
  suggestNextPosts,
  CreatePostRequestSchema,
  POST_FORMATS,
  buildPostSvg,
  buildPostCaption,
  collectImageLayers,
  resolveHeadline,
  buildGenericTemplateSvg,
  POST_FORMAT_IDS,
  type CreatePostRequest,
} from "@meme/shared";
import { renderSvgToPng, resolveImageLayers } from "./lib/server-render";
import {
  InMemoryPostingQueueStore,
  analyzeBestTimes,
  detectViralOutliers,
} from "./lib/posting-queue";
import { checkMcpToolScope, type McpPrincipal } from "./lib/guest-tiers";
import {
  queryAnalytics,
  type AnalyticsGroupBy,
  type AnalyticsRecord,
} from "./lib/analytics-and-auth-plan";
import {
  buildSessionCookie,
  clearSessionCookie,
  generateSlug,
  getSessionUser,
  hashPassword,
  parseCookie,
  randomToken,
  sessionExpiryUnix,
  sha256Hex,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "./lib/auth";
import {
  InMemoryTokenBucketLimiter,
  createRateLimitMiddleware,
} from "./lib/rate-limiter";
import {
  InMemoryFeatureFlagStore,
  buildPublicFlagsResponse,
} from "./lib/feature-flags";
import {
  TelemetryEventSchema,
  describeActor,
  getAuditEventCount,
  getTelemetrySummary,
  isAdminRequest,
  listAuditEvents,
  recordAuditEvent,
  recordTelemetryEvent,
  resolveRequestAuth,
} from "./lib/admin";
import {
  checkSignupVelocity,
  isDisposableEmail,
} from "./lib/abuse-guard";
import { buildSecurityHeaders } from "./lib/security-headers";
import { getCacheControlForPath } from "./lib/cache-headers";
import { InMemoryTemplateRequestBoard } from "./lib/template-requests";
import { TrustSafetyEngine } from "./lib/trust-safety";
import {
  sanitizeAnalyticsEvent,
  shouldRecordEvent,
} from "./lib/analytics-events";

const DEFAULT_SECURITY_HEADERS = buildSecurityHeaders({ reportOnly: true, enableHsts: true });
export const templateRequests = new InMemoryTemplateRequestBoard();
export const trustSafety = new TrustSafetyEngine();

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type Bindings = {
  ENVIRONMENT?: string;
  ADMIN_EMAILS?: string;
  CORS_ORIGIN?: string;
  PUBLIC_ORIGIN?: string;
  ASSETS?: Fetcher;
  DB?: D1Database;
  MEDIA?: R2Bucket;
};

export const app = new Hono<{ Bindings: Bindings }>();

const rateLimiter = new InMemoryTokenBucketLimiter();

export const featureFlags = new InMemoryFeatureFlagStore({
  onAudit: (entry) => {
    recordAuditEvent({
      actor: entry.actor,
      action: "flag.toggled",
      target: entry.key,
      detail: {
        previousEnabled: entry.previousEnabled,
        nextEnabled: entry.nextEnabled,
      },
      timestamp: entry.updatedAt,
    });
  },
});

export const postingQueue = new InMemoryPostingQueueStore();

const ToggleFlagSchema = z.object({
  enabled: z.boolean(),
});

app.use("*", async (c, next) => {
  const configuredOrigin = c.env?.CORS_ORIGIN || c.env?.PUBLIC_ORIGIN || "https://meme.humza.website";
  const reqOrigin = c.req.header("origin");
  const isLocalDev = Boolean(reqOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin));
  const origin = reqOrigin && (reqOrigin === configuredOrigin || isLocalDev) ? reqOrigin : configuredOrigin;
  const res = await cors({
    origin,
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  })(c, next);
  for (const [k, v] of Object.entries(DEFAULT_SECURITY_HEADERS)) {
    c.header(k, v);
  }
  if (!c.res.headers.has("cache-control")) {
    c.header("cache-control", getCacheControlForPath(c.req.path, c.req.method));
  }
  return res;
});

app.use("/api/v1/*", createRateLimitMiddleware(rateLimiter));

const RegisterSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(80).optional(),
});

const LoginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(80).default("Agent MCP Key"),
  scopes: z.array(z.string()).default(["templates:read", "memes:read", "memes:write", "mcp:call"]),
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
    name: "create_meme",
    description: "Validate, SERVER-RENDER (Anton, autofit) and persist a MemeDocument; imageCdnUrl is a real PNG for every template. Optional backgroundImageUrl/subjectImageUrl/insetImageUrl/imageLayers for real photo slots. For pretty portrait formats prefer create_post format=approve-reject|two-buttons|breaking-news|classic-macro|hot-take-banner|side-by-side.",
    inputSchema: {
      type: "object",
      required: ["schemaVersion", "templateId", "width", "height", "layers"],
    },
  },
  {
    name: "create_post",
    description: "ONE CALL: headline or BiasLens brief + image layers -> server-rendered exact PNG persisted to CDN + caption + alt. Formats: viral-news, approve-reject (rejectText/approveText), two-buttons (leftText/rightText), breaking-news, classic-macro (topText/bottomText), hot-take-banner, side-by-side (leftText/rightText) all 1080x1350; youtube-thumbnail 1280x720. *asterisks* = lime accent. Anton autofit, no overlap, no client rendering.",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["viral-news","youtube-thumbnail","approve-reject","two-buttons","breaking-news","classic-macro","hot-take-banner","side-by-side"] }, headline2: {type:"string"}, subheadline:{type:"string"}, topText:{type:"string"}, bottomText:{type:"string"}, leftText:{type:"string"}, rightText:{type:"string"}, rejectText:{type:"string"}, approveText:{type:"string"},
        headline: { type: "string", maxLength: 180 },
        brief: { type: "object", description: "BiasLens MemeBrief: headline/title, summary, source, imageUrl, suggestedHook" },
        tag: { type: "string" }, footer: { type: "string" }, accentColor: { type: "string" },
        backgroundImageUrl: { type: "string" }, subjectImageUrl: { type: "string" }, insetImageUrl: { type: "string" },
        imageLayers: { type: "array", items: { type: "object", required: ["url"], properties: { url: {type:"string"}, role: {type:"string", enum:["background","subject","inset","overlay"]}, x:{type:"number"}, y:{type:"number"}, width:{type:"number"}, height:{type:"number"}, shape:{type:"string",enum:["rect","circle","rounded"]}, fit:{type:"string",enum:["cover","contain"]}, opacity:{type:"number"} } } },
        caption: { type: "string" }, altText: { type: "string" }, persist: { type: "boolean" },
      },
    },
  },
  {
    name: "render_meme",
    description: "Server-render a create_post payload to PNG without persisting; returns base64 PNG + caption + alt text.",
    inputSchema: { type: "object", properties: { format: { type: "string" }, headline: { type: "string" }, brief: { type: "object" }, backgroundImageUrl: { type: "string" }, subjectImageUrl: { type: "string" }, insetImageUrl: { type: "string" }, imageLayers: { type: "array" } } },
  },
  {
    name: "get_meme",
    description: "Fetch a saved meme by slug including its MemeDocument JSON, CDN image URL, caption, and @unsolicited.lore.drops dry-run checklist for Buffer/Instagram upload.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } },
    },
  },
  {
    name: "list_memes",
    description: "List recent saved memes so posting agents can pick posts for Instagram upload.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number" } },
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
  {
    name: "rank_templates_by_ig_performance",
    description: "Rank meme templates by decaying Instagram engagement score with min-sample protection.",
    inputSchema: {
      type: "object",
      required: ["metrics"],
      properties: {
        metrics: { type: "array", items: { type: "object" } },
        minSamples: { type: "number" },
      },
    },
  },
  {
    name: "suggest_next_posts",
    description: "Suggest balanced next post ideas avoiding recently used templates and balancing pillars.",
    inputSchema: {
      type: "object",
      properties: {
        recentHistory: { type: "array", items: { type: "object" } },
        count: { type: "number" },
      },
    },
  },
  {
    name: "schedule_meme",
    description: "Add a meme to the Instagram posting queue after passing the no-personal-names caption guardrail.",
    inputSchema: {
      type: "object",
      required: ["slug", "caption", "scheduledAt"],
      properties: {
        slug: { type: "string" },
        account: { type: "string" },
        caption: { type: "string" },
        scheduledAt: { type: "string" },
      },
    },
  },
  {
    name: "list_queue",
    description: "List scheduled/paused items in the posting queue.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        account: { type: "string" },
      },
    },
  },
  {
    name: "reschedule_post",
    description: "Reschedule an existing queued meme post to a future ISO-8601 timestamp.",
    inputSchema: {
      type: "object",
      required: ["id", "scheduledAt"],
      properties: {
        id: { type: "string" },
        scheduledAt: { type: "string" },
      },
    },
  },
  {
    name: "pause_queue",
    description: "Pause or resume the posting queue (requires explicit confirm: true).",
    inputSchema: {
      type: "object",
      required: ["paused", "confirm"],
      properties: {
        paused: { type: "boolean" },
        confirm: { type: "boolean" },
      },
    },
  },
  {
    name: "analyze_best_times",
    description: "Analyze posting history by UTC weekday and hour slot.",
    inputSchema: {
      type: "object",
      required: ["history"],
      properties: {
        history: { type: "array", items: { type: "object" } },
      },
    },
  },
  {
    name: "detect_viral_outliers",
    description: "Detect viral outlier posts above a median engagement multiplier with post-mortem prompts.",
    inputSchema: {
      type: "object",
      required: ["posts"],
      properties: {
        posts: { type: "array", items: { type: "object" } },
        multiplier: { type: "number" },
      },
    },
  },
  {
    name: "analytics_query",
    description: "Aggregate read-only Instagram post analytics grouped by post, format, mode, or UTC weekday.",
    inputSchema: {
      type: "object",
      required: ["records"],
      properties: {
        records: { type: "array", items: { type: "object" } },
        groupBy: { type: "string", enum: ["post", "format", "mode", "weekday"] },
      },
    },
  },
];

async function ensureStarterTemplatesInDb(db: D1Database, templateId: string) {
  const tpl = getTemplateById(templateId);
  if (!tpl) return;
  const now = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      `INSERT OR IGNORE INTO templates (id, slug, name, description, category, width, height, license, source, asset_key, default_layers_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    )
    .bind(
      tpl.id,
      tpl.slug,
      tpl.name,
      tpl.description,
      tpl.category,
      tpl.width,
      tpl.height,
      tpl.license,
      tpl.source,
      JSON.stringify(tpl.defaultLayers),
      now
    )
    .run();
}

function isHttpsRequest(url: string): boolean {
  return url.startsWith("https://");
}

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

app.get("/api/v1/ready", async (c) => {
  let d1Ready = false;
  if (c.env?.DB) {
    try {
      const row = await c.env.DB.prepare("SELECT 1 as ok").first<{ ok: number }>();
      d1Ready = row?.ok === 1;
    } catch {
      d1Ready = false;
    }
  }
  const ok = !c.env?.DB || d1Ready;
  return c.json(
    { ok, d1: d1Ready, r2: Boolean(c.env?.MEDIA), assets: Boolean(c.env?.ASSETS) },
    ok ? 200 : 503
  );
});

app.get("/api/v1/stats", async (c) => {
  const db = c.env?.DB;
  let savedMemes = 0;
  let usersCount = 0;
  if (db) {
    const m = await db.prepare(`SELECT COUNT(*) as n FROM memes`).first<{ n: number }>();
    const u = await db.prepare(`SELECT COUNT(*) as n FROM users`).first<{ n: number }>();
    savedMemes = Number(m?.n ?? 0);
    usersCount = Number(u?.n ?? 0);
  }
  return c.json({
    templates: ALL_TEMPLATES.length,
    mcpTools: MCP_TOOLS.length,
    savedMemes,
    users: usersCount,
    defaultAiSpendCapUsd: DEFAULT_AI_SPEND_CAP_USD,
  });
});

app.get("/api/v1/openapi.json", (c) => {
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.json({
    openapi: "3.1.0",
    info: {
      title: "meme.humza.website API",
      version: "1.0.0",
      description: "Human/agent parity meme creation API & MCP server on a single Cloudflare Worker.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/v1/health": { get: { summary: "Service health & active bindings" } },
      "/api/v1/stats": { get: { summary: "Live platform counters" } },
      "/api/v1/templates": { get: { summary: "List original/CC0 starter templates" } },
      "/api/v1/memes": {
        get: { summary: "List saved memes" },
        post: { summary: "Validate and persist a MemeDocument v1 to D1" },
      },
      "/api/v1/memes/{slug}": {
        get: { summary: "Fetch a saved meme with CDN URL and IG dry-run package" },
        delete: { summary: "Delete an owned meme from D1 and R2" },
      },
      "/api/v1/memes/{slug}/image": { put: { summary: "Upload rendered PNG to R2 CDN" } },
      "/api/v1/captions/check": { post: { summary: "Validate caption & @unsolicited.lore.drops no-personal-names policy" } },
      "/api/v1/captions/generate-lore": { post: { summary: "Generate deterministic long-description lore-drop caption ($0)" } },
      "/api/v1/ai/estimate": { post: { summary: "Estimate AI cost against $0 default cap" } },
      "/api/v1/ig/dry-run": { post: { summary: "Build validated Instagram dry-run package" } },
      "/api/v1/mcp": { post: { summary: `JSON-RPC 2.0 MCP server (${MCP_TOOLS.length} tools incl. create_post)` } },
      "/api/v1/posts": { post: { summary: "One-call viral-news/thumbnail post: headline/brief + images -> server-rendered PNG on CDN + caption + alt" } },
      "/api/v1/posts/render": { post: { summary: "Server-render PNG (binary) without persisting" } },
      "/api/v1/auth/register": { post: { summary: "Register email/password account" } },
      "/api/v1/auth/login": { post: { summary: "Sign in with email/password" } },
      "/api/v1/auth/logout": { post: { summary: "Revoke session" } },
      "/api/v1/auth/me": { get: { summary: "Get authenticated user" } },
      "/api/v1/auth/api-keys": {
        get: { summary: "List scoped agent API keys" },
        post: { summary: "Mint a new scoped agent API key" },
      },
    },
  });
});

app.get("/llms.txt", (c) => {
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.text(
    [
      "# meme.humza.website",
      "> Create, remix, and publish original memes in under 30 seconds — equal power for humans and AI agents.",
      "",
      `- MCP Endpoint (JSON-RPC 2.0): ${origin}/api/v1/mcp`,
      `- OpenAPI 3.1 Spec: ${origin}/api/v1/openapi.json`,
      `- Templates API (${ALL_TEMPLATES.length} original SVG templates): ${origin}/api/v1/templates`,
      `- Live Stats: ${origin}/api/v1/stats`,
      `- Default AI Spend Cap: $0 (explicit approval required for paid generation)`,
      `- Instagram account policy: @unsolicited.lore.drops captions must contain no personal names`,
    ].join("\n")
  );
});

app.get("/robots.txt", (c) => {
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.text(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
});

app.get("/sitemap.xml", (c) => {
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  const urls = [`${origin}/`, `${origin}/llms.txt`, `${origin}/api/v1/openapi.json`];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u}</loc></url>`)
    .join("\n")}\n</urlset>`;
  return c.body(xml, 200, { "Content-Type": "application/xml; charset=utf-8" });
});

app.get("/api/v1/auth/config", (c) => {
  return c.json({
    anonymousCreation: true,
    anonymousExport: true,
    methods: {
      emailPassword: Boolean(c.env?.DB),
      magicLink: false,
      oauth: [],
      plannedOauth: ["github", "google", "discord"],
    },
    apiKeysForAgents: Boolean(c.env?.DB),
    status: c.env?.DB ? "email_password_and_api_keys_live" : "awaiting_d1_binding",
  });
});

// --- Auth Routes (Email/Password + HttpOnly D1 Sessions + Scoped Agent API Keys) ---

app.post("/api/v1/auth/register", async (c) => {
  const db = c.env?.DB;
  if (!db) return c.json({ error: "db_not_configured" }, 503);

  const raw = await c.req.json().catch(() => null);
  const parsed = RegisterSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (isDisposableEmail(email)) {
    return c.json({ error: "disposable_email_blocked" }, 400);
  }
  const clientIp =
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const velocity = checkSignupVelocity(clientIp);
  if (!velocity.allowed) {
    c.header("Retry-After", String(velocity.retryAfterSeconds));
    return c.json(
      { error: "signup_velocity_exceeded", retryAfterSeconds: velocity.retryAfterSeconds },
      429
    );
  }
  const existing = await db.prepare(`SELECT id FROM users WHERE email = ?`).bind(email).first();
  if (existing) {
    return c.json({ error: "email_already_registered" }, 409);
  }

  const now = Math.floor(Date.now() / 1000);
  const userId = `usr_${randomToken(12)}`;
  const accountId = `acc_${randomToken(12)}`;
  const sessionId = `ses_${randomToken(12)}`;
  const sessionToken = randomToken(32);
  const passwordHash = await hashPassword(parsed.data.password);
  const name = parsed.data.name?.trim() || email.split("@")[0];

  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, email, email_verified, name, username, role, created_at, updated_at)
         VALUES (?, ?, 0, ?, NULL, 'registered', ?, ?)`
      )
      .bind(userId, email, name, now, now),
    db
      .prepare(
        `INSERT INTO accounts (id, user_id, provider_id, account_id, password_hash, access_token_enc, refresh_token_enc, created_at)
         VALUES (?, ?, 'credential', ?, ?, NULL, NULL, ?)`
      )
      .bind(accountId, userId, email, passwordHash, now),
    db
      .prepare(
        `INSERT INTO sessions (id, user_id, token, expires_at, ip_address, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        sessionId,
        userId,
        sessionToken,
        sessionExpiryUnix(),
        c.req.header("cf-connecting-ip") ?? null,
        c.req.header("user-agent") ?? null,
        now
      ),
  ]);

  c.header("Set-Cookie", buildSessionCookie(sessionToken, isHttpsRequest(c.req.url)));
  return c.json(
    { ok: true, user: { id: userId, email, name, username: null, role: "registered" } },
    201
  );
});

app.post("/api/v1/auth/login", async (c) => {
  const db = c.env?.DB;
  if (!db) return c.json({ error: "db_not_configured" }, 503);

  const raw = await c.req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_input" }, 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.username, u.role, a.password_hash
       FROM users u
       JOIN accounts a ON a.user_id = u.id AND a.provider_id = 'credential'
       WHERE u.email = ?`
    )
    .bind(email)
    .first<{
      id: string;
      email: string;
      name: string | null;
      username: string | null;
      role: string;
      password_hash: string | null;
    }>();

  if (!row || !row.password_hash || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return c.json({ error: "invalid_credentials" }, 401);
  }

  const now = Math.floor(Date.now() / 1000);
  const sessionId = `ses_${randomToken(12)}`;
  const sessionToken = randomToken(32);

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, token, expires_at, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      sessionId,
      row.id,
      sessionToken,
      sessionExpiryUnix(),
      c.req.header("cf-connecting-ip") ?? null,
      c.req.header("user-agent") ?? null,
      now
    )
    .run();

  c.header("Set-Cookie", buildSessionCookie(sessionToken, isHttpsRequest(c.req.url)));
  return c.json({
    ok: true,
    user: { id: row.id, email: row.email, name: row.name, username: row.username, role: row.role },
  });
});

app.post("/api/v1/auth/logout", async (c) => {
  const db = c.env?.DB;
  const token = parseCookie(c.req.header("cookie"), SESSION_COOKIE_NAME);
  if (db && token) {
    await db.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run();
  }
  c.header("Set-Cookie", clearSessionCookie(isHttpsRequest(c.req.url)));
  return c.json({ ok: true });
});

app.get("/api/v1/auth/me", async (c) => {
  const user = await getSessionUser(c.env?.DB, c.req.header("cookie"), c.req.header("authorization"));
  return c.json({ authenticated: Boolean(user), user });
});

app.get("/api/v1/auth/api-keys", async (c) => {
  const db = c.env?.DB;
  const user = await getSessionUser(db, c.req.header("cookie"), c.req.header("authorization"));
  if (!db || !user) return c.json({ error: "unauthorized" }, 401);

  const { results } = await db
    .prepare(`SELECT id, name, scopes_json, last_used_at, created_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`)
    .bind(user.id)
    .all();

  return c.json({
    keys: (results ?? []).map((k) => ({
      id: k.id,
      name: k.name,
      scopes: JSON.parse(String(k.scopes_json || "[]")),
      lastUsedAt: k.last_used_at ?? null,
      createdAt: k.created_at,
    })),
  });
});

app.post("/api/v1/auth/api-keys", async (c) => {
  const db = c.env?.DB;
  const user = await getSessionUser(db, c.req.header("cookie"), c.req.header("authorization"));
  if (!db || !user) return c.json({ error: "unauthorized" }, 401);

  const raw = await c.req.json().catch(() => ({}));
  const parsed = CreateApiKeySchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: "invalid_input" }, 400);

  const id = `key_${randomToken(8)}`;
  const rawKey = `meme_${randomToken(24)}`;
  const keyHash = await sha256Hex(rawKey);
  const now = Math.floor(Date.now() / 1000);

  await db
    .prepare(
      `INSERT INTO api_keys (id, user_id, name, key_hash, scopes_json, expires_at, last_used_at, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`
    )
    .bind(id, user.id, parsed.data.name, keyHash, JSON.stringify(parsed.data.scopes), now)
    .run();

  // Raw key is returned ONCE at creation time and never stored in plaintext.
  return c.json(
    {
      ok: true,
      id,
      name: parsed.data.name,
      apiKey: rawKey,
      scopes: parsed.data.scopes,
      warning: "Copy this key now — it is hashed in D1 and cannot be shown again.",
    },
    201
  );
});

app.delete("/api/v1/auth/api-keys/:id", async (c) => {
  const db = c.env?.DB;
  const user = await getSessionUser(db, c.req.header("cookie"), c.req.header("authorization"));
  if (!db || !user) return c.json({ error: "unauthorized" }, 401);

  await db
    .prepare(`DELETE FROM api_keys WHERE id = ? AND user_id = ?`)
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// --- Templates ---

app.get("/api/v1/templates", (c) => {
  const category = c.req.query("category");
  const q = c.req.query("q")?.trim().toLowerCase();
  const items = ALL_TEMPLATES.filter((t) => {
    const catOk = !category || t.category === category;
    const qOk =
      !q ||
      t.name.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.tags.some((tag) => tag.toLowerCase().includes(q));
    return catOk && qOk;
  });
  return c.json({ templates: items, total: items.length });
});

app.get("/api/v1/templates/:id", (c) => {
  const tpl = getTemplateById(c.req.param("id"));
  if (!tpl) return c.json({ error: "template_not_found" }, 404);
  return c.json({ template: tpl });
});

// --- Memes (D1 persistence + R2 image CDN) ---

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

app.post("/api/v1/memes", async (c) => {
  const db = c.env?.DB;
  if (!db) return c.json({ error: "db_not_configured" }, 503);

  const raw = await c.req.json().catch(() => null);
  const parsed = MemeDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, issues: parsed.error.issues }, 400);
  }

  const user = await getSessionUser(db, c.req.header("cookie"), c.req.header("authorization"));
  await ensureStarterTemplatesInDb(db, parsed.data.templateId);

  const id = `mem_${randomToken(10)}`;
  const slug = generateSlug(parsed.data.templateId.slice(0, 12));
  const now = Math.floor(Date.now() / 1000);
  const cleanDoc = { ...parsed.data, customBackgroundDataUrl: undefined, id };

  await db
    .prepare(
      `INSERT INTO memes (id, slug, template_id, owner_user_id, document_json, caption_mode, caption_text, visibility, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'unlisted', ?, ?, ?)`
    )
    .bind(
      id,
      slug,
      parsed.data.templateId,
      user?.id ?? null,
      JSON.stringify(cleanDoc),
      parsed.data.captionMode,
      parsed.data.captionText ?? null,
      user?.role === "agent" ? "agent" : parsed.data.createdBy,
      now,
      now
    )
    .run();

  const render = await storeRenderedMeme(c.env, slug, parsed.data);
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.json(
    {
      ok: true,
      id,
      slug,
      ...render,
      url: `${origin}/m/${slug}`,
      apiUrl: `${origin}/api/v1/memes/${slug}`,
      imageUploadUrl: `${origin}/api/v1/memes/${slug}/image`,
      imageCdnUrl: `${origin}/cdn/memes/${slug}.png`,
      document: cleanDoc,
    },
    201
  );
});

app.get("/api/v1/memes", async (c) => {
  const db = c.env?.DB;
  if (!db) return c.json({ error: "db_not_configured" }, 503);
  const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") ?? 20)));
  const { results } = await db
    .prepare(
      `SELECT id, slug, template_id, caption_mode, caption_text, created_by, created_at
       FROM memes ORDER BY created_at DESC LIMIT ?`
    )
    .bind(limit)
    .all();

  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.json({
    memes: (results ?? []).map((m) => ({
      id: m.id,
      slug: m.slug,
      templateId: m.template_id,
      captionMode: m.caption_mode,
      captionText: m.caption_text,
      createdBy: m.created_by,
      createdAt: m.created_at,
      imageCdnUrl: `${origin}/cdn/memes/${m.slug}.png`,
    })),
    total: results?.length ?? 0,
  });
});

app.get("/api/v1/memes/:slug", async (c) => {
  const db = c.env?.DB;
  if (!db) return c.json({ error: "db_not_configured" }, 503);
  const slug = c.req.param("slug");
  const row = await db
    .prepare(`SELECT * FROM memes WHERE slug = ? OR id = ?`)
    .bind(slug, slug)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: "meme_not_found" }, 404);

  const doc = JSON.parse(String(row.document_json));
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  const imageCdnUrl = `${origin}/cdn/memes/${row.slug}.png`;
  const hasImage = c.env?.MEDIA ? Boolean(await c.env.MEDIA.head(`memes/${row.slug}.png`)) : false;

  return c.json({
    id: row.id,
    slug: row.slug,
    templateId: row.template_id,
    document: doc,
    captionMode: row.caption_mode,
    captionText: row.caption_text,
    imageCdnUrl: hasImage ? imageCdnUrl : null,
    igDryRun: buildInstagramDryRunPackage(doc, "@unsolicited.lore.drops", doc.altText ?? ""),
  });
});

app.put("/api/v1/memes/:slug/image", async (c) => {
  const media = c.env?.MEDIA;
  if (!media) return c.json({ error: "r2_not_configured" }, 503);
  const slug = c.req.param("slug").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!slug) return c.json({ error: "invalid_slug" }, 400);

  const rawContentType = (c.req.header("content-type") ?? "image/png").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(rawContentType)) {
    return c.json(
      { error: "unsupported_media_type", allowed: Array.from(ALLOWED_UPLOAD_MIME_TYPES) },
      415
    );
  }
  const contentType = rawContentType;
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > 8 * 1024 * 1024) {
    return c.json({ error: "invalid_image_size" }, 400);
  }

  const key = `memes/${slug}.png`;
  await media.put(key, body, { httpMetadata: { contentType } });
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  return c.json({ ok: true, key, imageCdnUrl: `${origin}/cdn/${key}`, bytes: body.byteLength });
});

app.delete("/api/v1/memes/:slug", async (c) => {
  const db = c.env?.DB;
  const user = await getSessionUser(db, c.req.header("cookie"), c.req.header("authorization"));
  if (!db || !user) return c.json({ error: "unauthorized" }, 401);
  const slug = c.req.param("slug");
  const existing = await db
    .prepare(`SELECT id, slug, owner_user_id FROM memes WHERE slug = ? OR id = ?`)
    .bind(slug, slug)
    .first<{ id: string; slug: string; owner_user_id: string | null }>();
  if (!existing) return c.json({ error: "meme_not_found" }, 404);
  if (existing.owner_user_id !== user.id && user.role !== "admin" && user.role !== "owner") {
    return c.json({ error: "forbidden" }, 403);
  }
  await db.prepare(`DELETE FROM memes WHERE id = ?`).bind(existing.id).run();
  if (c.env?.MEDIA) {
    await c.env.MEDIA.delete(`memes/${existing.slug}.png`);
  }
  return c.json({ ok: true, deleted: existing.slug });
});



// Server-render any MemeDocument (all templates) -> PNG in R2 so CDN URL never 404s.
async function renderMemeDocumentPng(doc:any):Promise<{png:Uint8Array;warnings:string[]}>{
  const tpl=getTemplateById(doc.templateId) ?? {width:doc.width,height:doc.height,artworkSvg:`<svg viewBox="0 0 ${doc.width} ${doc.height}"><rect width="${doc.width}" height="${doc.height}" fill="#0f172a"/></svg>`};
  const layers:any[]=[...(doc.imageLayers??[])];
  if(doc.backgroundImageUrl) layers.unshift({url:doc.backgroundImageUrl,role:"background",fit:"cover",opacity:1});
  if(doc.subjectImageUrl) layers.push({url:doc.subjectImageUrl,role:"subject",fit:"contain",opacity:1});
  if(doc.insetImageUrl) layers.push({url:doc.insetImageUrl,role:"inset",fit:"cover",opacity:1});
  const {resolved,warnings}=await resolveImageLayers(layers);
  const bgIdx=layers.findIndex((l:any)=>l.role==="background");
  const bg=doc.customBackgroundDataUrl ?? (bgIdx>=0?resolved.get(bgIdx):undefined);
  // pretty formats: route through create_post renderer using layer texts
  if((POST_FORMAT_IDS as readonly string[]).includes(doc.templateId) && doc.templateId!=="viral-news" && doc.templateId!=="youtube-thumbnail"){
    const byId=(id:string)=>doc.layers?.find((l:any)=>l.id===id)?.text;
    const req=CreatePostRequestSchema.parse({format:doc.templateId,headline:byId("headline")??doc.layers?.[0]?.text??"MEME",topText:byId("top"),bottomText:byId("bottom"),rejectText:byId("reject-text"),approveText:byId("approve-text"),leftText:byId("left-btn")??byId("left"),rightText:byId("right-btn")??byId("right"),subheadline:byId("bottom-label")??byId("top-tag"),imageLayers:layers,persist:false});
    const svg=buildPostSvg(req,resolved);
    return {png:await renderSvgToPng(svg,1080),warnings};
  }
  const svg=buildGenericTemplateSvg({width:doc.width,height:doc.height,artworkSvg:tpl.artworkSvg},doc.layers??[],bg);
  return {png:await renderSvgToPng(svg,doc.width),warnings};
}
async function storeRenderedMeme(env:any,slug:string,doc:any){
  if(!env?.MEDIA) return {rendered:false,warnings:["media_binding_missing"]};
  try{const {png,warnings}=await renderMemeDocumentPng(doc);await env.MEDIA.put(`memes/${slug}.png`,png,{httpMetadata:{contentType:"image/png"}});return {rendered:true,pngBytes:png.byteLength,warnings};}
  catch(e){return {rendered:false,warnings:[e instanceof Error?e.message:String(e)]};}
}

// --- One-call post pipeline (server render) ---
async function buildPost(req: CreatePostRequest) {
  const headline = resolveHeadline(req);
  if (!headline) throw new Error("headline_required: pass headline or brief.headline/suggestedHook");
  const layers = collectImageLayers(req);
  const { resolved, warnings } = await resolveImageLayers(layers);
  const svg = buildPostSvg(req, resolved);
  const fmt = POST_FORMATS[req.format];
  const png = await renderSvgToPng(svg, fmt.width);
  const { caption, altText } = buildPostCaption(req);
  return { headline, layers, warnings, svg, png, caption, altText, fmt };
}

async function persistPost(c: { env?: Bindings }, req: CreatePostRequest, built: Awaited<ReturnType<typeof buildPost>>, origin: string) {
  const db = c.env?.DB; const media = c.env?.MEDIA;
  if (!req.persist || !db || !media) return null;
  await ensureStarterTemplatesInDb(db, built.fmt.templateId);
  const id = `mem_${randomToken(10)}`;
  const slug = generateSlug(built.fmt.templateId.slice(0, 12));
  const now = Math.floor(Date.now() / 1000);
  const doc = {
    schemaVersion: 1, id, templateId: built.fmt.templateId, width: built.fmt.width, height: built.fmt.height,
    layers: [{ id: "headline", text: built.headline, x: 0.5, y: 0.78, maxWidth: 0.9, fontSize: 0.07, fontFamily: "Anton, sans-serif", fill: "#FFFFFF", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" }],
    altText: built.altText, captionMode: "long-lore-drop", captionText: built.caption, createdBy: "agent",
    post: { format: req.format, tag: req.tag, footer: req.footer, imageLayers: built.layers.map((l) => ({ ...l, url: l.url.startsWith("data:") ? "data:omitted" : l.url })) },
  };
  await db.prepare(
    `INSERT INTO memes (id, slug, template_id, owner_user_id, document_json, caption_mode, caption_text, visibility, created_by, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, 'long-lore-drop', ?, 'unlisted', 'agent', ?, ?)`
  ).bind(id, slug, built.fmt.templateId, JSON.stringify(doc), built.caption, now, now).run();
  await media.put(`memes/${slug}.png`, built.png, { httpMetadata: { contentType: "image/png" } });
  return { id, slug, url: `${origin}/m/${slug}`, imageCdnUrl: `${origin}/cdn/memes/${slug}.png` };
}

app.post("/api/v1/posts", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = CreatePostRequestSchema.safeParse(raw);
  if (!parsed.success) return c.json({ ok: false, issues: parsed.error.issues }, 400);
  try {
    const built = await buildPost(parsed.data);
    const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
    const saved = await persistPost(c, parsed.data, built, origin);
    const safety = checkCaptionSafety(built.caption, "@unsolicited.lore.drops", "long-lore-drop");
    return c.json({
      ok: true, format: parsed.data.format, width: built.fmt.width, height: built.fmt.height,
      headline: built.headline, caption: built.caption, altText: built.altText, safety,
      warnings: built.warnings, pngBytes: built.png.byteLength, costUsd: 0,
      ...(saved ?? { imageCdnUrl: null, note: "not persisted (persist=false or bindings missing); use /api/v1/posts/render for PNG bytes" }),
    }, 201);
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

app.post("/api/v1/posts/render", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = CreatePostRequestSchema.safeParse(raw);
  if (!parsed.success) return c.json({ ok: false, issues: parsed.error.issues }, 400);
  try {
    const built = await buildPost(parsed.data);
    return new Response(built.png as BodyInit, { headers: { "content-type": "image/png", "x-caption-length": String(built.caption.length) } });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

// --- Captions & AI Cost Gate ---

app.post("/api/v1/captions/check", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = CaptionCheckRequestSchema.safeParse(raw);
  if (!parsed.success) return c.json({ ok: false, issues: parsed.error.issues }, 400);
  return c.json(checkCaptionSafety(parsed.data.caption, parsed.data.account, parsed.data.mode));
});

app.post("/api/v1/captions/generate-lore", async (c) => {
  const raw = (await c.req.json().catch(() => ({}))) as { templateId?: string; lines?: string[] };
  const tpl = raw.templateId ? getTemplateById(raw.templateId) : undefined;
  const lines = Array.isArray(raw.lines) ? raw.lines.map(String) : [];
  const caption = buildAlgorithmLoreCaption(lines, tpl?.name ?? "Meme");
  const check = checkCaptionSafety(caption, "@unsolicited.lore.drops", "long-lore-drop");
  return c.json({ caption, costUsd: 0, provider: "deterministic-template", safety: check });
});

app.post("/api/v1/ai/estimate", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = AiEstimateRequestSchema.safeParse(raw);
  if (!parsed.success) return c.json({ ok: false, issues: parsed.error.issues }, 400);
  return c.json(estimateAiCost(parsed.data.kind, parsed.data.count, DEFAULT_AI_SPEND_CAP_USD));
});

app.post("/api/v1/ai/generate", async (c) => {
  const raw = (await c.req.json().catch(() => null)) as {
    kind?: unknown;
    count?: number;
    approvalConfirmed?: boolean;
  } | null;
  const kindParsed = AiGenerationKindSchema.safeParse(raw?.kind);
  if (!kindParsed.success) return c.json({ ok: false, error: "invalid_kind" }, 400);
  const estimate = estimateAiCost(kindParsed.data, raw?.count ?? 1, DEFAULT_AI_SPEND_CAP_USD);
  if (estimate.requiresApproval && !raw?.approvalConfirmed) {
    return c.json({ ok: false, error: "approval_required", estimate }, 402);
  }
  return c.json(
    {
      ok: false,
      error: "provider_not_configured",
      estimate,
      message: "Paid AI provider keys are intentionally disabled ($0 default cap).",
    },
    503
  );
});

app.post("/api/v1/ig/dry-run", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = IgDryRunRequestSchema.safeParse(raw);
  if (!parsed.success) return c.json({ ok: false, issues: parsed.error.issues }, 400);
  const pkg = buildInstagramDryRunPackage(
    parsed.data.document,
    parsed.data.account,
    parsed.data.altText,
    parsed.data.scheduledForIso
  );
  return c.json(pkg, pkg.ok ? 200 : 400);
});

// --- MCP Server (JSON-RPC 2.0) ---

app.get("/api/v1/mcp/tools", (c) => {
  return c.json({
    server: "meme.humza.website",
    protocol: "2025-03-26",
    tools: MCP_TOOLS,
  });
});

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

  const reply = (result: unknown) => c.json({ jsonrpc: "2.0", id: rpc.id ?? null, result });
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";

  if (rpc.method === "initialize") {
    return reply({
      protocolVersion: "2025-03-26",
      serverInfo: { name: "meme.humza.website", version: "0.2.0" },
      capabilities: { tools: {}, resources: {}, prompts: {} },
    });
  }

  if (rpc.method === "tools/list") {
    return reply({ tools: MCP_TOOLS });
  }

  if (rpc.method === "resources/list") {
    return reply({ resources: MCP_RESOURCES });
  }

  if (rpc.method === "resources/read") {
    const uri = String(rpc.params?.uri ?? "");
    const payload = uri.includes("hashtags")
      ? HASHTAG_SETS
      : uri.includes("voice") || uri.includes("lore")
      ? LORE_VOICE_GUIDE
      : { guide: LORE_VOICE_GUIDE, hashtags: HASHTAG_SETS };
    return reply({
      contents: [{ uri, mimeType: "application/json", text: JSON.stringify(payload) }],
    });
  }

  if (rpc.method === "prompts/list") {
    return reply({ prompts: MCP_PROMPTS });
  }

  if (rpc.method === "tools/call") {
    const toolName = String(rpc.params?.name ?? "");
    const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;

    const authHeader = c.req.header("authorization");
    const cookieHeader = c.req.header("cookie");
    let principal: McpPrincipal = "anon";
    let scopes: string[] = [];
    if (authHeader || cookieHeader) {
      const auth = await resolveRequestAuth(c.env?.DB, cookieHeader, authHeader);
      if (authHeader?.startsWith("Bearer meme_")) {
        principal = "api_key";
        scopes = auth.apiKeyScopes;
      } else if (auth.user) {
        principal = "session";
      }
    }

    // Enforce strict per-agent API-key scopes (PRJ-5376). Anonymous callers remain
    // allowed in v1 to preserve frictionless local/test flows; read-only tools are
    // permitted for all principals while api_key mutations require explicit scopes.
    if (principal === "api_key") {
      const scopeCheck = checkMcpToolScope(toolName, principal, scopes);
      if (!scopeCheck.allowed) {
        return reply({
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: "scope_denied",
                requiredScope: scopeCheck.requiredScope,
                reason: scopeCheck.reason,
              }),
            },
          ],
        });
      }
    }

    if (toolName === "list_templates") {
      const cat = typeof args.category === "string" ? args.category : undefined;
      const q = typeof args.q === "string" ? args.q.trim().toLowerCase() : "";
      const items = ALL_TEMPLATES.filter((t) => {
        const catOk = !cat || t.category === cat;
        const qOk =
          !q ||
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q));
        return catOk && qOk;
      });
      return reply({ content: [{ type: "text", text: JSON.stringify({ templates: items, total: items.length }) }] });
    }

    if (toolName === "create_meme") {
      const db = c.env?.DB;
      if (!db) {
        return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: "db_not_configured" }) }] });
      }
      const parsed = MemeDocumentSchema.safeParse(args);
      if (!parsed.success) {
        return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }] });
      }
      await ensureStarterTemplatesInDb(db, parsed.data.templateId);
      const id = `mem_${randomToken(10)}`;
      const slug = generateSlug(parsed.data.templateId.slice(0, 12));
      const now = Math.floor(Date.now() / 1000);
      const cleanDoc = { ...parsed.data, customBackgroundDataUrl: undefined, id, createdBy: "agent" as const };
      await db
        .prepare(
          `INSERT INTO memes (id, slug, template_id, owner_user_id, document_json, caption_mode, caption_text, visibility, created_by, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, 'unlisted', 'agent', ?, ?)`
        )
        .bind(id, slug, parsed.data.templateId, JSON.stringify(cleanDoc), cleanDoc.captionMode, cleanDoc.captionText ?? null, now, now)
        .run();
      const render = await storeRenderedMeme(c.env, slug, parsed.data);
      return reply({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              id,
              slug,
              ...render,
              imageCdnUrl: `${origin}/cdn/memes/${slug}.png`,
              igDryRun: buildInstagramDryRunPackage(cleanDoc, "@unsolicited.lore.drops", cleanDoc.altText ?? ""),
            }),
          },
        ],
      });
    }

    if (toolName === "create_post" || toolName === "render_meme") {
      const parsed = CreatePostRequestSchema.safeParse(args);
      if (!parsed.success) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }] });
      try {
        const built = await buildPost(parsed.data);
        const safety = checkCaptionSafety(built.caption, "@unsolicited.lore.drops", "long-lore-drop");
        if (toolName === "render_meme") {
          let bin = ""; const chunk = 0x8000;
          for (let i = 0; i < built.png.length; i += chunk) bin += String.fromCharCode(...built.png.subarray(i, i + chunk));
          return reply({ content: [
            { type: "text", text: JSON.stringify({ ok: true, format: parsed.data.format, width: built.fmt.width, height: built.fmt.height, headline: built.headline, caption: built.caption, altText: built.altText, safety, warnings: built.warnings, pngBytes: built.png.byteLength, costUsd: 0 }) },
            { type: "image", data: btoa(bin), mimeType: "image/png" },
          ] });
        }
        const saved = await persistPost(c, parsed.data, built, origin);
        return reply({ content: [{ type: "text", text: JSON.stringify({
          ok: true, format: parsed.data.format, width: built.fmt.width, height: built.fmt.height,
          headline: built.headline, caption: built.caption, altText: built.altText, safety,
          warnings: built.warnings, pngBytes: built.png.byteLength, costUsd: 0,
          ...(saved ?? { imageCdnUrl: null, note: "not persisted; use render_meme for PNG bytes" }),
        }) }] });
      } catch (e) {
        return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: e instanceof Error ? e.message : String(e) }) }] });
      }
    }

    if (toolName === "get_meme") {
      const db = c.env?.DB;
      if (!db) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: "db_not_configured" }) }] });
      const slug = String(args.slug ?? "");
      const row = await db.prepare(`SELECT * FROM memes WHERE slug = ? OR id = ?`).bind(slug, slug).first<Record<string, unknown>>();
      if (!row) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: "meme_not_found" }) }] });
      const doc = JSON.parse(String(row.document_json));
      return reply({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              id: row.id,
              slug: row.slug,
              imageCdnUrl: `${origin}/cdn/memes/${row.slug}.png`,
              document: doc,
              igDryRun: buildInstagramDryRunPackage(doc, "@unsolicited.lore.drops", doc.altText ?? ""),
            }),
          },
        ],
      });
    }

    if (toolName === "list_memes") {
      const db = c.env?.DB;
      if (!db) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: "db_not_configured" }) }] });
      const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20)));
      const { results } = await db
        .prepare(`SELECT id, slug, template_id, caption_mode, caption_text, created_by, created_at FROM memes ORDER BY created_at DESC LIMIT ?`)
        .bind(limit)
        .all();
      return reply({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              memes: (results ?? []).map((m) => ({
                id: m.id,
                slug: m.slug,
                templateId: m.template_id,
                captionMode: m.caption_mode,
                captionText: m.caption_text,
                imageCdnUrl: `${origin}/cdn/memes/${m.slug}.png`,
              })),
            }),
          },
        ],
      });
    }

    if (toolName === "validate_meme_document") {
      const parsed = MemeDocumentSchema.safeParse(args);
      return reply({
        content: [
          {
            type: "text",
            text: JSON.stringify(parsed.success ? { ok: true, document: parsed.data } : { ok: false, issues: parsed.error.issues }),
          },
        ],
      });
    }

    if (toolName === "generate_caption") {
      const tpl = typeof args.templateId === "string" ? getTemplateById(args.templateId) : undefined;
      const lines = Array.isArray(args.lines) ? args.lines.map(String) : [];
      if (args.tone || args.variants || args.series) {
        const res = generateEnhancedCaption({
          templateId: typeof args.templateId === "string" ? args.templateId : "custom",
          templateName: tpl?.name ?? "Meme",
          lines,
          mode: args.mode === "short" ? "short" : "long-lore-drop",
          tone:
            args.tone === "chaotic" || args.tone === "philosophical" || args.tone === "archival"
              ? args.tone
              : "deadpan",
          series: typeof args.series === "string" ? args.series : undefined,
          variants: typeof args.variants === "number" ? args.variants : 1,
          category: tpl?.category,
        });
        return reply({ content: [{ type: "text", text: JSON.stringify(res) }] });
      }
      const caption = buildAlgorithmLoreCaption(lines, tpl?.name ?? "Meme");
      const safety = checkCaptionSafety(caption, "@unsolicited.lore.drops", "long-lore-drop");
      return reply({ content: [{ type: "text", text: JSON.stringify({ caption, costUsd: 0, safety }) }] });
    }

    if (toolName === "rank_templates_by_ig_performance") {
      const metrics = Array.isArray(args.metrics) ? args.metrics : [];
      const minSamples = typeof args.minSamples === "number" ? args.minSamples : undefined;
      const ranked = rankTemplatesByPerformance(
        ALL_TEMPLATES,
        metrics as Parameters<typeof rankTemplatesByPerformance>[1],
        minSamples ? { minSamples } : undefined
      );
      return reply({ content: [{ type: "text", text: JSON.stringify({ ranked }) }] });
    }

    if (toolName === "suggest_next_posts") {
      const recentHistory = Array.isArray(args.recentHistory) ? args.recentHistory : [];
      const count = typeof args.count === "number" ? args.count : 5;
      const suggestions = suggestNextPosts(
        ALL_TEMPLATES,
        recentHistory as Parameters<typeof suggestNextPosts>[1],
        count
      );
      return reply({ content: [{ type: "text", text: JSON.stringify({ suggestions }) }] });
    }

    if (toolName === "schedule_meme") {
      const res = postingQueue.queueAdd({
        slug: String(args.slug ?? ""),
        account: typeof args.account === "string" ? args.account : "@unsolicited.lore.drops",
        caption: String(args.caption ?? ""),
        scheduledAt: String(args.scheduledAt ?? ""),
        createdBy: "agent",
      });
      return reply({
        isError: !res.ok,
        content: [{ type: "text", text: JSON.stringify(res) }],
      });
    }

    if (toolName === "list_queue") {
      const res = postingQueue.listQueue({
        status: typeof args.status === "string" ? args.status : undefined,
        account: typeof args.account === "string" ? args.account : undefined,
      });
      return reply({ content: [{ type: "text", text: JSON.stringify(res) }] });
    }

    if (toolName === "reschedule_post") {
      const res = postingQueue.reschedule(String(args.id ?? ""), String(args.scheduledAt ?? ""));
      return reply({
        isError: !res.ok,
        content: [{ type: "text", text: JSON.stringify(res) }],
      });
    }

    if (toolName === "pause_queue") {
      const res = postingQueue.pauseQueue(Boolean(args.paused), Boolean(args.confirm));
      return reply({
        isError: !res.ok,
        content: [{ type: "text", text: JSON.stringify(res) }],
      });
    }

    if (toolName === "analyze_best_times") {
      const history = Array.isArray(args.history) ? args.history : [];
      const slots = analyzeBestTimes(history as Parameters<typeof analyzeBestTimes>[0]);
      return reply({ content: [{ type: "text", text: JSON.stringify({ slots }) }] });
    }

    if (toolName === "detect_viral_outliers") {
      const posts = Array.isArray(args.posts) ? args.posts : [];
      const multiplier = typeof args.multiplier === "number" ? args.multiplier : undefined;
      const res = detectViralOutliers(posts as Parameters<typeof detectViralOutliers>[0], multiplier);
      return reply({ content: [{ type: "text", text: JSON.stringify(res) }] });
    }

    if (toolName === "analytics_query") {
      const groupByRaw = args.groupBy ?? "format";
      if (
        groupByRaw !== "post" &&
        groupByRaw !== "format" &&
        groupByRaw !== "mode" &&
        groupByRaw !== "weekday"
      ) {
        return reply({
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ error: "invalid_group_by" }) }],
        });
      }
      const records = Array.isArray(args.records) ? (args.records as AnalyticsRecord[]) : [];
      const aggregates = queryAnalytics(records, { groupBy: groupByRaw as AnalyticsGroupBy });
      return reply({
        content: [{ type: "text", text: JSON.stringify({ groupBy: groupByRaw, aggregates }) }],
      });
    }

    if (toolName === "check_caption_safety") {
      const parsed = CaptionCheckRequestSchema.safeParse(args);
      if (!parsed.success) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }] });
      const res = checkCaptionSafety(parsed.data.caption, parsed.data.account, parsed.data.mode);
      return reply({ content: [{ type: "text", text: JSON.stringify(res) }] });
    }

    if (toolName === "estimate_ai_cost") {
      const parsed = AiEstimateRequestSchema.safeParse(args);
      if (!parsed.success) return reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ issues: parsed.error.issues }) }] });
      return reply({ content: [{ type: "text", text: JSON.stringify(estimateAiCost(parsed.data.kind, parsed.data.count)) }] });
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

// --- Feature Flags, Telemetry & Admin Observability ---

app.get("/api/v1/flags", (c) => {
  return c.json(buildPublicFlagsResponse(featureFlags));
});

app.post("/api/v1/telemetry", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = TelemetryEventSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, error: "invalid_telemetry_event", issues: parsed.error.issues }, 400);
  }
  const stored = recordTelemetryEvent(parsed.data);
  return c.json({ ok: true, id: stored.id, acceptedAt: stored.receivedAt }, 202);
});

app.get("/api/v1/admin/overview", async (c) => {
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  if (!isAdminRequest(c, auth.user, auth.apiKeyScopes)) {
    return c.json({ error: "forbidden" }, 403);
  }

  const telemetry = getTelemetrySummary();
  return c.json({
    ok: true,
    environment: c.env?.ENVIRONMENT ?? "local",
    bindings: {
      d1: Boolean(c.env?.DB),
      r2: Boolean(c.env?.MEDIA),
      assets: Boolean(c.env?.ASSETS),
    },
    flags: buildPublicFlagsResponse(featureFlags),
    auditCount: getAuditEventCount(),
    telemetry: {
      total: telemetry.total,
      errorCount: telemetry.errorCount,
      webVitalCount: telemetry.webVitalCount,
      perfMarkCount: telemetry.perfMarkCount,
    },
    timestamp: new Date().toISOString(),
  });
});

app.post("/api/v1/admin/flags/:key", async (c) => {
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  if (!isAdminRequest(c, auth.user, auth.apiKeyScopes, { requireWrite: true })) {
    return c.json({ error: "forbidden" }, 403);
  }

  const key = c.req.param("key");
  if (!featureFlags.get(key)) {
    return c.json({ error: "flag_not_found", key }, 404);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = ToggleFlagSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  }

  const updated = featureFlags.setFlag(key, parsed.data.enabled, describeActor(auth));
  return c.json({ ok: true, flag: updated });
});

app.get("/api/v1/admin/audit", async (c) => {
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  if (!isAdminRequest(c, auth.user, auth.apiKeyScopes)) {
    return c.json({ error: "forbidden" }, 403);
  }

  const limitParam = Number(c.req.query("limit") ?? 50);
  const limit = Number.isFinite(limitParam) ? limitParam : 50;
  const events = listAuditEvents(limit);
  return c.json({ ok: true, events, total: getAuditEventCount() });
});

// Standard oEmbed 1.0 endpoint for /m/:slug share URLs
app.get("/api/v1/oembed", (c) => {
  const rawUrl = c.req.query("url");
  if (!rawUrl) return c.json({ error: "missing_url" }, 400);
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return c.json({ error: "invalid_url" }, 400);
  }
  const match = parsedUrl.pathname.match(/^\/m\/([a-zA-Z0-9_-]{1,80})$/);
  if (!match) return c.json({ error: "unsupported_url" }, 404);
  const slug = match[1];
  const maxWidth = Number(c.req.query("maxwidth") ?? 0) || undefined;
  const maxHeight = Number(c.req.query("maxheight") ?? 0) || undefined;
  const payload = buildOEmbedResponse({
    title: `Meme ${slug} — meme.humza.website`,
    embedUrl: `${origin}/m/${encodeURIComponent(slug)}?embed=1`,
    providerName: "meme.humza.website",
    providerUrl: origin,
    thumbnailUrl: `${origin}/cdn/memes/${encodeURIComponent(slug)}.png`,
    width: 1080,
    height: 1080,
    maxWidth,
    maxHeight,
  });
  return c.json(payload);
});

// Template Request & Vote Board
app.get("/api/v1/template-requests", (c) => {
  const category = c.req.query("category");
  const statusParam = c.req.query("status");
  const allowedStatuses = new Set(["open", "planned", "shipped", "declined"]);
  const status = statusParam && allowedStatuses.has(statusParam)
    ? (statusParam as "open" | "planned" | "shipped" | "declined")
    : undefined;
  const items = templateRequests.listRanked({ category, status });
  return c.json({ ok: true, items, total: items.length });
});

app.post("/api/v1/template-requests", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const schema = z.object({
    title: z.string().min(2).max(120),
    description: z.string().min(2).max(500),
    category: z.string().min(2).max(40),
    requestedBy: z.string().min(1).max(80).optional(),
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  }
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  const record = templateRequests.submit({
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    requestedBy: parsed.data.requestedBy ?? auth.user?.id ?? "anonymous",
  });
  return c.json({ ok: true, request: record }, 201);
});

app.post("/api/v1/template-requests/:id/vote", async (c) => {
  const id = c.req.param("id");
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  const voterId = auth.user?.id ?? c.req.header("cf-connecting-ip") ?? "anonymous";
  try {
    const result = templateRequests.toggleVote(id, voterId);
    return c.json({ ok: true, id, ...result });
  } catch {
    return c.json({ error: "request_not_found", id }, 404);
  }
});

// Trust & Safety Reports API
app.post("/api/v1/moderation/reports", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const schema = z.object({
    targetType: z.enum(["meme", "comment", "profile", "collection"]),
    targetId: z.string().min(1).max(120),
    reason: z.enum([
      "csam",
      "self_harm",
      "violence_threat",
      "doxxing",
      "hate_speech",
      "harassment",
      "copyright_dmca",
      "explicit_nsfw",
      "impersonation",
      "scam_phishing",
      "spam",
      "other",
    ]),
    details: z.string().min(1).max(1000).optional(),
    snapshotText: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  }
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  const report = trustSafety.submitReport({
    targetType: parsed.data.targetType,
    targetId: parsed.data.targetId,
    reporterId: auth.user?.id ?? "anonymous",
    reason: parsed.data.reason,
    details: parsed.data.details ?? parsed.data.reason,
    snapshot: {
      body: parsed.data.snapshotText,
    },
  });
  return c.json({ ok: true, report }, 201);
});

app.get("/api/v1/moderation/reports", async (c) => {
  const auth = await resolveRequestAuth(
    c.env?.DB,
    c.req.header("cookie"),
    c.req.header("authorization")
  );
  if (!isAdminRequest(c, auth.user, auth.apiKeyScopes)) {
    return c.json({ error: "forbidden" }, 403);
  }
  const reports = trustSafety.listOpenReports();
  return c.json({ ok: true, reports, total: reports.length });
});

// Privacy-friendly consent-gated analytics intake (zero PII)
app.post("/api/v1/analytics/events", async (c) => {
  const dntHeader = c.req.header("dnt");
  const gpcHeader = c.req.header("sec-gpc");
  const raw = await c.req.json().catch(() => null);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "invalid_input" }, 400);
  }
  const payload = raw as {
    consent?: {
      analyticsOptIn?: boolean;
      optOut?: boolean;
      doNotTrack?: string | boolean | null;
      globalPrivacyControl?: boolean;
    };
    type?: string;
    sessionId?: string;
    properties?: Record<string, unknown>;
    timestamp?: string | number;
  };
  const allowed = shouldRecordEvent({
    analyticsOptIn: payload.consent?.analyticsOptIn ?? false,
    optOut: payload.consent?.optOut ?? false,
    doNotTrack: payload.consent?.doNotTrack ?? dntHeader ?? null,
    globalPrivacyControl:
      payload.consent?.globalPrivacyControl ?? gpcHeader === "1",
  });
  if (!allowed) {
    return c.json({ ok: true, recorded: false, reason: "consent_denied" }, 202);
  }
  const sanitized = sanitizeAnalyticsEvent({
    type: payload.type ?? "",
    sessionId: payload.sessionId ?? "",
    properties: payload.properties,
    timestamp: payload.timestamp,
  });
  if (!sanitized) {
    return c.json({ error: "invalid_event" }, 400);
  }
  return c.json({ ok: true, recorded: true, event: sanitized }, 202);
});

// Single-worker CDN route backed by R2 MEDIA binding
app.get("/cdn/*", async (c) => {
  if (!c.env?.MEDIA) return c.json({ error: "cdn_binding_missing", path: c.req.path }, 503);
  const key = c.req.path.replace(/^\/cdn\/+/, "");
  if (!key) return c.json({ error: "missing_asset_key" }, 400);
  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.json({ error: "asset_not_found", key }, 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
});

// Rich OG preview injection for shareable /m/:slug meme links
app.get("/m/:slug", async (c) => {
  if (!c.env?.ASSETS) return c.json({ error: "assets_binding_missing" }, 404);
  const slug = c.req.param("slug");
  const origin = c.env?.PUBLIC_ORIGIN ?? "https://meme.humza.website";
  const indexRes = await c.env.ASSETS.fetch(new Request(`${origin}/index.html`));
  const html = await indexRes.text();

  const safeSlug = escapeHtml(slug);
  const ogImage = `${origin}/cdn/memes/${encodeURIComponent(slug)}.png`;
  const title = `Meme ${safeSlug} — meme.humza.website`;
  const metaTags = `
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="Remix this meme in under 30 seconds — zero login, zero watermark, MCP parity for agents." />
    <meta property="og:image" content="${ogImage}" />
    <meta property="og:url" content="${origin}/m/${encodeURIComponent(slug)}" />
    <meta name="twitter:card" content="summary_large_image" />
  `;
  const enriched = html.replace("</head>", `${metaTags}\n</head>`);
  return c.html(enriched);
});

// Single-worker SPA fallback
app.all("*", (c) => {
  if (c.env?.ASSETS) return c.env.ASSETS.fetch(c.req.raw);
  return c.json({ error: "not_found" }, 404);
});

export default app;
