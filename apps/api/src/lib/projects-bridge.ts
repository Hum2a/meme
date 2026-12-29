/**
 * Projects CNT bridge, SSO boundary guard, swarm recipe validator,
 * immutable audit log store, and per-agent spend transparency ledger.
 *
 * Covers:
 * - PRJ-4856: Push meme -> Projects CNT payload builder
 * - PRJ-4857: CNT brief/ticket -> MemeDocument builder
 * - PRJ-4859: SSO boundary policy decision & token-exchange guard
 * - PRJ-4860: Swarm recipe validator (ticket -> meme -> CNT -> report)
 * - PRJ-4861: Searchable immutable API/MCP/bot audit log store
 * - PRJ-4862: Per-agent AI/render spend transparency ledger
 *
 * Pure, edge-safe helpers with zero Node-only dependencies.
 */

import {
  ASPECT_PRESETS,
  DEFAULT_AI_SPEND_CAP_USD,
  DEFAULT_LORE_DROPS_ACCOUNT,
  MCP_TOOL_ANNOTATIONS,
  MemeDocumentSchema,
  SCHEMA_VERSION,
  STARTER_TEMPLATES,
  checkCaptionSafety,
  type McpToolName,
  type MemeDocument,
  type Template,
  type TextLayer,
} from "@meme/shared";

const DEFAULT_PUBLIC_BASE_URL = "https://meme.humza.website";
const SECRET_PATTERN =
  /\b(?:meme_(?:live|test)_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,})\b/i;
const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|apikey|api_key|authorization|cookie|credential|private_?key)/i;

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeOriginOrUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

function containsSecretPattern(text: string): boolean {
  return SECRET_PATTERN.test(text);
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return Object.freeze(value);
}

function sanitizeMetadata(
  value: unknown,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return containsSecretPattern(value) ? "[REDACTED_SECRET]" : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "object") {
    return String(value);
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadata(item, seen));
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[REDACTED]";
    } else {
      output[key] = sanitizeMetadata(entry, seen);
    }
  }
  return output;
}

/**
 * Pure synchronous FNV-1a 64-bit-inspired hex chain digest (two 32-bit lanes)
 * for tamper-evident audit log chaining across Workers and Node without async crypto.
 */
function computeChainDigest(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`)
    .join(",")}}`;
}

/* -------------------------------------------------------------------------- */
/* PRJ-4856: Push Meme -> Projects CNT Payload Builder                        */
/* -------------------------------------------------------------------------- */

export const PROJECTS_CNT_SCHEMA_VERSION = "1.0" as const;

export interface ProjectsCntAttachmentInput {
  slug: string;
  title: string;
  imageCdnUrl: string;
  caption?: string;
  altText?: string;
  templateId?: string;
  ticketId?: string;
  spaceKey?: string;
  account?: string;
  createdBy?: "human" | "agent";
  tags?: readonly string[];
  baseUrl?: string;
  createdAtIso?: string;
  metadata?: Record<string, unknown>;
}

export interface ProjectsCntPayload {
  schemaVersion: typeof PROJECTS_CNT_SCHEMA_VERSION;
  target: "projects-cnt";
  entityType: "content_asset";
  spaceKey: string;
  ticketId: string | null;
  slug: string;
  title: string;
  caption: string;
  altText: string;
  assetUrl: string;
  sourceUrl: string;
  templateId: string | null;
  account: string;
  createdBy: "human" | "agent";
  tags: string[];
  safety: {
    checked: boolean;
    ok: boolean;
    warnings: string[];
  };
  createdAtIso: string;
  metadata: Record<string, unknown>;
}

export type ProjectsCntBuildResult =
  | { ok: true; payload: ProjectsCntPayload }
  | {
      ok: false;
      error:
        | "invalid_input"
        | "invalid_url"
        | "caption_safety_failed"
        | "secret_detected";
      message: string;
      issues?: string[];
      flaggedTerms?: string[];
    };

/**
 * Builds a validated, safety-checked Projects CNT content-asset payload from a meme.
 */
export function buildProjectsCntPayload(
  input: ProjectsCntAttachmentInput
): ProjectsCntBuildResult {
  const slug = input.slug?.trim() ?? "";
  const title = input.title?.trim() ?? "";
  const imageCdnUrl = input.imageCdnUrl?.trim() ?? "";
  const caption = (input.caption ?? "").trim();
  const altText = (input.altText ?? "").trim();
  const spaceKey = (input.spaceKey ?? "CONTENT").trim().toUpperCase();
  const ticketId = input.ticketId?.trim() || null;
  const templateId = input.templateId?.trim() || null;
  const account = (input.account ?? DEFAULT_LORE_DROPS_ACCOUNT).trim();
  const createdBy = input.createdBy ?? "agent";
  const baseUrl = (input.baseUrl ?? DEFAULT_PUBLIC_BASE_URL)
    .trim()
    .replace(/\/+$/, "");

  if (!slug || !title || !imageCdnUrl) {
    return {
      ok: false,
      error: "invalid_input",
      message: "slug, title, and imageCdnUrl must be non-empty strings.",
    };
  }

  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(slug)) {
    return {
      ok: false,
      error: "invalid_input",
      message: `Invalid meme slug "${slug}". Use alphanumeric characters, hyphens, dots, or underscores.`,
    };
  }

  if (!isValidHttpUrl(imageCdnUrl)) {
    return {
      ok: false,
      error: "invalid_url",
      message: `imageCdnUrl must be a valid http(s) URL, received "${imageCdnUrl}".`,
    };
  }

  if (!isValidHttpUrl(baseUrl)) {
    return {
      ok: false,
      error: "invalid_url",
      message: `baseUrl must be a valid http(s) URL, received "${baseUrl}".`,
    };
  }

  if (
    containsSecretPattern(title) ||
    containsSecretPattern(caption) ||
    containsSecretPattern(altText)
  ) {
    return {
      ok: false,
      error: "secret_detected",
      message:
        "Refusing to push payload containing what appears to be an API key or secret token.",
    };
  }

  let safety: ProjectsCntPayload["safety"] = {
    checked: false,
    ok: true,
    warnings: [],
  };

  if (caption.length > 0) {
    const check = checkCaptionSafety(caption, account);
    if (!check.ok) {
      const issues =
        check.warnings.length > 0
          ? [...check.warnings]
          : [`Caption failed safety checks for ${account}.`];
      return {
        ok: false,
        error: "caption_safety_failed",
        message: issues.join(" "),
        issues,
        flaggedTerms: [...check.flaggedTerms],
      };
    }
    safety = {
      checked: true,
      ok: true,
      warnings: [...check.warnings],
    };
  }

  let createdAtIso: string;
  if (input.createdAtIso !== undefined) {
    const parsedMs = Date.parse(input.createdAtIso);
    if (!Number.isFinite(parsedMs)) {
      return {
        ok: false,
        error: "invalid_input",
        message: `Invalid createdAtIso timestamp: "${input.createdAtIso}".`,
      };
    }
    createdAtIso = new Date(parsedMs).toISOString();
  } else {
    createdAtIso = new Date().toISOString();
  }

  const normalizedTags: string[] = [];
  const seenTags = new Set<string>();
  for (const rawTag of input.tags ?? []) {
    const tag = rawTag.trim().toLowerCase();
    if (tag && !seenTags.has(tag)) {
      seenTags.add(tag);
      normalizedTags.push(tag);
    }
  }

  const sanitizedMeta = (sanitizeMetadata(input.metadata ?? {}) ?? {}) as Record<
    string,
    unknown
  >;

  return {
    ok: true,
    payload: {
      schemaVersion: PROJECTS_CNT_SCHEMA_VERSION,
      target: "projects-cnt",
      entityType: "content_asset",
      spaceKey,
      ticketId,
      slug,
      title,
      caption,
      altText,
      assetUrl: imageCdnUrl,
      sourceUrl: `${baseUrl}/m/${encodeURIComponent(slug)}`,
      templateId,
      account,
      createdBy,
      tags: normalizedTags,
      safety,
      createdAtIso,
      metadata: sanitizedMeta,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4857: CNT Brief/Ticket -> MemeDocument Builder                         */
/* -------------------------------------------------------------------------- */

export type AspectPresetId = (typeof ASPECT_PRESETS)[number]["id"];

export interface CntBriefInput {
  ticketId: string;
  title: string;
  summary?: string;
  templateId?: string;
  lines?: readonly string[];
  topText?: string;
  bottomText?: string;
  aspectPreset?: AspectPresetId;
  width?: number;
  height?: number;
  captionMode?: "short" | "long-lore-drop";
  captionText?: string;
  altText?: string;
  backgroundImageUrl?: string;
  createdBy?: "human" | "agent";
}

export type CntToMemeResult =
  | {
      ok: true;
      document: MemeDocument;
      ticketId: string;
      templateId: string;
      warnings: string[];
    }
  | {
      ok: false;
      error: "invalid_input" | "invalid_document";
      message: string;
      issues?: string[];
    };

function resolveTemplate(requestedId?: string): {
  template: Template;
  warning?: string;
} {
  const fallback =
    STARTER_TEMPLATES.find((t) => t.id === "classic-macro") ??
    STARTER_TEMPLATES[0];

  const trimmed = requestedId?.trim();
  if (!trimmed) {
    return { template: fallback };
  }

  const found = STARTER_TEMPLATES.find(
    (t) => t.id === trimmed || t.slug === trimmed
  );
  if (found) {
    return { template: found };
  }

  return {
    template: fallback,
    warning: `Unknown templateId "${trimmed}"; fell back to "${fallback.id}".`,
  };
}

function clampLayerText(value: string): string {
  return value.trim().slice(0, 400);
}

/**
 * Converts a Projects CNT brief or ticket into a schema-validated `MemeDocument`.
 */
export function buildMemeDocumentFromCntBrief(
  input: CntBriefInput
): CntToMemeResult {
  const ticketId = input.ticketId?.trim() ?? "";
  const title = input.title?.trim() ?? "";
  const summary = input.summary?.trim() ?? "";

  if (!ticketId || !title) {
    return {
      ok: false,
      error: "invalid_input",
      message: "ticketId and title must be non-empty strings.",
    };
  }

  const warnings: string[] = [];
  const { template, warning } = resolveTemplate(input.templateId);
  if (warning) {
    warnings.push(warning);
  }

  let width = template.width;
  let height = template.height;

  if (input.aspectPreset) {
    const preset = ASPECT_PRESETS.find((p) => p.id === input.aspectPreset);
    if (preset) {
      width = preset.width;
      height = preset.height;
    } else {
      warnings.push(
        `Unknown aspectPreset "${String(input.aspectPreset)}"; kept template dimensions ${width}x${height}.`
      );
    }
  }

  if (input.width !== undefined) width = input.width;
  if (input.height !== undefined) height = input.height;

  const explicitLines: string[] = [];
  if (Array.isArray(input.lines) && input.lines.length > 0) {
    for (const line of input.lines) {
      const cleaned = clampLayerText(line);
      if (cleaned) explicitLines.push(cleaned);
    }
  } else {
    if (input.topText?.trim()) explicitLines.push(clampLayerText(input.topText));
    if (input.bottomText?.trim()) {
      explicitLines.push(clampLayerText(input.bottomText));
    }
  }

  if (explicitLines.length === 0) {
    explicitLines.push(clampLayerText(title));
    if (summary) {
      explicitLines.push(clampLayerText(summary));
    }
  }

  const baseLayers = template.defaultLayers;
  const layers: TextLayer[] = baseLayers.map((layer, index) => ({
    ...layer,
    text:
      explicitLines[index] !== undefined
        ? explicitLines[index]
        : index < explicitLines.length
          ? explicitLines[index]
          : "",
  }));

  if (explicitLines.length > baseLayers.length) {
    for (let i = baseLayers.length; i < explicitLines.length && i < 20; i++) {
      layers.push({
        id: `cnt-line-${i + 1}`,
        text: explicitLines[i],
        x: 0.5,
        y: Math.min(0.92, 0.15 + i * 0.16),
        maxWidth: 0.9,
        fontSize: 0.06,
        fontFamily: "Anton, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      });
    }
  }

  const docCandidate: Record<string, unknown> = {
    schemaVersion: SCHEMA_VERSION,
    id: `cnt-${ticketId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}`,
    templateId: template.id,
    width,
    height,
    layers,
    captionMode: input.captionMode ?? "long-lore-drop",
    createdBy: input.createdBy ?? "agent",
  };

  if (input.captionText !== undefined) {
    docCandidate.captionText = input.captionText.slice(0, 2200);
  }
  if (input.altText !== undefined) {
    docCandidate.altText = input.altText.slice(0, 1000);
  } else {
    docCandidate.altText = `${title} (from ${ticketId})`.slice(0, 1000);
  }
  if (input.backgroundImageUrl !== undefined) {
    docCandidate.backgroundImageUrl = input.backgroundImageUrl;
  }

  const parsed = MemeDocumentSchema.safeParse(docCandidate);
  if (!parsed.success) {
    return {
      ok: false,
      error: "invalid_document",
      message: "Generated MemeDocument failed schema validation.",
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "root"}: ${issue.message}`
      ),
    };
  }

  return {
    ok: true,
    document: parsed.data as MemeDocument,
    ticketId,
    templateId: template.id,
    warnings,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4859: SSO Boundary Policy Decision & Token-Exchange Guard              */
/* -------------------------------------------------------------------------- */

export const SUPPORTED_EXCHANGE_TOKEN_TYPES = [
  "urn:ietf:params:oauth:token-type:access_token",
  "urn:ietf:params:oauth:token-type:jwt",
] as const;

export interface SsoBoundaryPolicy {
  allowedIssuers: readonly string[];
  allowedAudiences: readonly string[];
  allowedScopes: readonly string[];
  maxTokenTtlSeconds: number;
  requirePkce: boolean;
  allowCrossTenantExchange: boolean;
  requireNonce?: boolean;
}

export const DEFAULT_PROJECTS_SSO_POLICY: Readonly<SsoBoundaryPolicy> =
  Object.freeze({
    allowedIssuers: Object.freeze(["https://projects.humza.website"]),
    allowedAudiences: Object.freeze(["meme-api", "https://meme.humza.website"]),
    allowedScopes: Object.freeze([
      "templates:read",
      "memes:read",
      "memes:write",
      "growth:read",
      "queue:read",
      "projects:bridge",
    ]),
    maxTokenTtlSeconds: 900,
    requirePkce: true,
    allowCrossTenantExchange: false,
    requireNonce: false,
  });

export interface SsoTokenExchangeRequest {
  issuer: string;
  audience: string;
  subject: string;
  tenantId: string;
  targetTenantId: string;
  requestedScopes: readonly string[];
  ttlSeconds: number;
  pkceVerified?: boolean;
  nonce?: string;
  tokenType?: string;
  /** Optional raw token solely for leak checking; never echoed in decisions. */
  rawToken?: string;
}

export type SsoBoundaryReason =
  | "allowed"
  | "untrusted_issuer"
  | "invalid_audience"
  | "invalid_subject"
  | "cross_tenant_denied"
  | "scope_escalation_denied"
  | "ttl_exceeded"
  | "pkce_required"
  | "missing_nonce"
  | "unsupported_token_type"
  | "invalid_tenant";

export interface SsoBoundaryDecision {
  allowed: boolean;
  reason: SsoBoundaryReason;
  boundary: "projects-sso-to-meme";
  grantedScopes: string[];
  deniedScopes: string[];
  message: string;
  auditMeta: {
    issuer: string;
    audience: string;
    subject: string;
    tenantId: string;
    targetTenantId: string;
  };
}

/**
 * Evaluates a cross-app SSO token-exchange request against strict boundary rules.
 * Never echoes raw tokens in the returned decision.
 */
export function evaluateSsoBoundaryPolicy(
  request: SsoTokenExchangeRequest,
  policy: SsoBoundaryPolicy = DEFAULT_PROJECTS_SSO_POLICY
): SsoBoundaryDecision {
  const issuerRaw = request.issuer?.trim() ?? "";
  const audience = request.audience?.trim() ?? "";
  const subject = request.subject?.trim() ?? "";
  const tenantId = request.tenantId?.trim() ?? "";
  const targetTenantId = request.targetTenantId?.trim() ?? "";

  const auditMeta = {
    issuer: issuerRaw,
    audience,
    subject,
    tenantId,
    targetTenantId,
  };

  const fail = (
    reason: Exclude<SsoBoundaryReason, "allowed">,
    message: string,
    deniedScopes: string[] = []
  ): SsoBoundaryDecision => ({
    allowed: false,
    reason,
    boundary: "projects-sso-to-meme",
    grantedScopes: [],
    deniedScopes,
    message,
    auditMeta,
  });

  const normalizedIssuer = normalizeOriginOrUrl(issuerRaw);
  const allowedIssuers = new Set(
    policy.allowedIssuers
      .map((item) => normalizeOriginOrUrl(item))
      .filter((item): item is string => item !== null)
  );
  if (!normalizedIssuer || !allowedIssuers.has(normalizedIssuer)) {
    return fail(
      "untrusted_issuer",
      `Issuer "${issuerRaw}" is not in the SSO boundary allowlist.`
    );
  }

  const allowedAudiences = new Set(
    policy.allowedAudiences.map((item) => item.trim())
  );
  if (!audience || !allowedAudiences.has(audience)) {
    return fail(
      "invalid_audience",
      `Audience "${audience}" is not authorized for this service boundary.`
    );
  }

  if (!subject) {
    return fail("invalid_subject", "SSO token subject must be non-empty.");
  }

  if (!tenantId || !targetTenantId) {
    return fail(
      "invalid_tenant",
      "Both tenantId and targetTenantId must be non-empty."
    );
  }

  if (!policy.allowCrossTenantExchange && tenantId !== targetTenantId) {
    return fail(
      "cross_tenant_denied",
      `Cross-tenant token exchange from "${tenantId}" to "${targetTenantId}" is denied.`
    );
  }

  if (
    request.tokenType !== undefined &&
    !(SUPPORTED_EXCHANGE_TOKEN_TYPES as readonly string[]).includes(
      request.tokenType
    )
  ) {
    return fail(
      "unsupported_token_type",
      `Unsupported subject_token_type "${request.tokenType}".`
    );
  }

  if (policy.requirePkce && request.pkceVerified !== true) {
    return fail(
      "pkce_required",
      "PKCE verification is required before exchanging an SSO token."
    );
  }

  if (policy.requireNonce && !request.nonce?.trim()) {
    return fail("missing_nonce", "SSO nonce is required by boundary policy.");
  }

  if (
    !Number.isFinite(request.ttlSeconds) ||
    request.ttlSeconds <= 0 ||
    request.ttlSeconds > policy.maxTokenTtlSeconds
  ) {
    return fail(
      "ttl_exceeded",
      `Requested TTL ${request.ttlSeconds}s must be between 1s and ${policy.maxTokenTtlSeconds}s.`
    );
  }

  const allowedScopes = new Set(policy.allowedScopes);
  const grantedScopes: string[] = [];
  const deniedScopes: string[] = [];
  const seenScopes = new Set<string>();

  for (const rawScope of request.requestedScopes ?? []) {
    const scope = rawScope.trim();
    if (!scope || seenScopes.has(scope)) continue;
    seenScopes.add(scope);
    if (allowedScopes.has(scope)) {
      grantedScopes.push(scope);
    } else {
      deniedScopes.push(scope);
    }
  }

  if (deniedScopes.length > 0) {
    return fail(
      "scope_escalation_denied",
      `Requested scopes exceed SSO boundary allowlist: ${deniedScopes.join(", ")}.`,
      deniedScopes
    );
  }

  return {
    allowed: true,
    reason: "allowed",
    boundary: "projects-sso-to-meme",
    grantedScopes,
    deniedScopes: [],
    message: "SSO token exchange permitted within boundary policy.",
    auditMeta,
  };
}

export type TokenExchangeGuardResult =
  | {
      ok: true;
      status: 200;
      decision: SsoBoundaryDecision;
      exchangeHeaders: {
        "Cache-Control": "no-store";
        Pragma: "no-cache";
        "X-SSO-Boundary": "projects-sso-to-meme";
      };
    }
  | {
      ok: false;
      status: 400 | 401 | 403;
      error: SsoBoundaryReason;
      decision: SsoBoundaryDecision;
    };

/**
 * Route-level guard wrapping `evaluateSsoBoundaryPolicy` with HTTP status mapping
 * and no-store cache headers for token-exchange responses.
 */
export function guardTokenExchange(
  request: SsoTokenExchangeRequest,
  policy: SsoBoundaryPolicy = DEFAULT_PROJECTS_SSO_POLICY
): TokenExchangeGuardResult {
  const decision = evaluateSsoBoundaryPolicy(request, policy);
  if (!decision.allowed) {
    let status: 400 | 401 | 403 = 403;
    if (
      decision.reason === "untrusted_issuer" ||
      decision.reason === "invalid_subject"
    ) {
      status = 401;
    } else if (
      decision.reason === "ttl_exceeded" ||
      decision.reason === "unsupported_token_type" ||
      decision.reason === "invalid_tenant" ||
      decision.reason === "missing_nonce"
    ) {
      status = 400;
    }
    return {
      ok: false,
      status,
      error: decision.reason,
      decision,
    };
  }

  return {
    ok: true,
    status: 200,
    decision,
    exchangeHeaders: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-SSO-Boundary": "projects-sso-to-meme",
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4860: Swarm Recipe Validator (ticket -> meme -> CNT -> report)         */
/* -------------------------------------------------------------------------- */

export const SWARM_RECIPE_STAGES = [
  "ticket",
  "meme",
  "cnt",
  "report",
] as const;

export type SwarmRecipeStage = (typeof SWARM_RECIPE_STAGES)[number];

export interface SwarmRecipeStep {
  id: string;
  stage: SwarmRecipeStage;
  tool: string;
  dependsOn?: readonly string[];
  maxCostUsd?: number;
  requiresApproval?: boolean;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
}

export interface SwarmRecipe {
  id: string;
  name: string;
  version: string;
  spendCapUsd?: number;
  account?: string;
  approvalConfirmed?: boolean;
  steps: readonly SwarmRecipeStep[];
}

export interface SwarmRecipeIssue {
  code: string;
  stepId?: string;
  stage?: SwarmRecipeStage;
  message: string;
}

export interface SwarmRecipeValidationResult {
  ok: boolean;
  errors: SwarmRecipeIssue[];
  warnings: SwarmRecipeIssue[];
  stageOrder: SwarmRecipeStage[];
  estimatedCostUsd: number;
  spendCapUsd: number;
  requiresApproval: boolean;
}

const STAGE_RANK: Record<SwarmRecipeStage, number> = {
  ticket: 0,
  meme: 1,
  cnt: 2,
  report: 3,
};

export const DEFAULT_SWARM_RECIPE: Readonly<SwarmRecipe> = deepFreeze({
  id: "ticket-to-meme-cnt-report",
  name: "Ticket -> Meme -> CNT -> Report ($0 Default)",
  version: "1.0.0",
  spendCapUsd: DEFAULT_AI_SPEND_CAP_USD,
  account: DEFAULT_LORE_DROPS_ACCOUNT,
  approvalConfirmed: false,
  steps: [
    {
      id: "fetch-ticket",
      stage: "ticket",
      tool: "projects_get_ticket",
      maxCostUsd: 0,
    },
    {
      id: "build-meme",
      stage: "meme",
      tool: "create_meme",
      dependsOn: ["fetch-ticket"],
      maxCostUsd: 0,
    },
    {
      id: "push-cnt",
      stage: "cnt",
      tool: "projects_push_cnt",
      dependsOn: ["build-meme"],
      maxCostUsd: 0,
    },
    {
      id: "publish-report",
      stage: "report",
      tool: "emit_spend_and_audit_report",
      dependsOn: ["push-cnt"],
      maxCostUsd: 0,
    },
  ],
});

/**
 * Validates a swarm recipe implementing the canonical `ticket -> meme -> CNT -> report`
 * pipeline, enforcing dependency DAG integrity, destructive-tool approvals, account
 * scope, and the `$0` default AI spend cap.
 */
export function validateSwarmRecipe(
  recipe: SwarmRecipe
): SwarmRecipeValidationResult {
  const errors: SwarmRecipeIssue[] = [];
  const warnings: SwarmRecipeIssue[] = [];
  const spendCapUsd = recipe.spendCapUsd ?? DEFAULT_AI_SPEND_CAP_USD;

  if (!recipe.id?.trim() || !recipe.name?.trim() || !recipe.version?.trim()) {
    errors.push({
      code: "invalid_recipe_metadata",
      message: "Recipe id, name, and version must be non-empty strings.",
    });
  }

  if (!Number.isFinite(spendCapUsd) || spendCapUsd < 0) {
    errors.push({
      code: "invalid_spend_cap",
      message: "spendCapUsd must be a non-negative finite number.",
    });
  }

  if (
    recipe.account !== undefined &&
    recipe.account.trim().toLowerCase() !==
      DEFAULT_LORE_DROPS_ACCOUNT.toLowerCase()
  ) {
    errors.push({
      code: "unauthorized_account_scope",
      message: `Account "${recipe.account}" is outside the authorized scope (${DEFAULT_LORE_DROPS_ACCOUNT}).`,
    });
  }

  const steps = recipe.steps ?? [];
  if (steps.length === 0) {
    errors.push({
      code: "empty_steps",
      message: "Recipe must contain at least four stages: ticket -> meme -> cnt -> report.",
    });
    return {
      ok: false,
      errors,
      warnings,
      stageOrder: [],
      estimatedCostUsd: 0,
      spendCapUsd: Number.isFinite(spendCapUsd) ? spendCapUsd : 0,
      requiresApproval: false,
    };
  }

  const seenStepIds = new Set<string>();
  const stepById = new Map<string, SwarmRecipeStep>();
  const stageOrder: SwarmRecipeStage[] = [];
  const presentStages = new Set<SwarmRecipeStage>();
  let maxStageRankSeen = -1;
  let estimatedCostUsd = 0;

  for (const step of steps) {
    const id = step.id?.trim() ?? "";
    if (!id) {
      errors.push({
        code: "missing_step_id",
        stage: step.stage,
        message: "Every recipe step must have a non-empty id.",
      });
      continue;
    }

    if (seenStepIds.has(id)) {
      errors.push({
        code: "duplicate_step_id",
        stepId: id,
        message: `Duplicate step id "${id}".`,
      });
    } else {
      seenStepIds.add(id);
      stepById.set(id, step);
    }

    if (!step.tool?.trim()) {
      errors.push({
        code: "missing_tool",
        stepId: id,
        stage: step.stage,
        message: `Step "${id}" must specify a tool name.`,
      });
    }

    const rank = STAGE_RANK[step.stage];
    if (rank === undefined) {
      errors.push({
        code: "invalid_stage",
        stepId: id,
        message: `Step "${id}" has unsupported stage "${String(step.stage)}".`,
      });
    } else {
      if (rank < maxStageRankSeen) {
        errors.push({
          code: "invalid_stage_order",
          stepId: id,
          stage: step.stage,
          message: `Stage "${step.stage}" in step "${id}" appears out of order. Expected ticket -> meme -> cnt -> report.`,
        });
      }
      maxStageRankSeen = Math.max(maxStageRankSeen, rank);
      if (stageOrder[stageOrder.length - 1] !== step.stage) {
        stageOrder.push(step.stage);
      }
      presentStages.add(step.stage);
    }

    const stepCost = step.maxCostUsd ?? 0;
    if (!Number.isFinite(stepCost) || stepCost < 0) {
      errors.push({
        code: "invalid_step_cost",
        stepId: id,
        message: `Step "${id}" maxCostUsd must be a non-negative finite number.`,
      });
    } else {
      estimatedCostUsd = roundUsd(estimatedCostUsd + stepCost);
    }

    const annotation =
      MCP_TOOL_ANNOTATIONS[step.tool as McpToolName] ?? undefined;
    if (
      annotation?.requiresConfirmation === true &&
      step.requiresApproval !== true
    ) {
      errors.push({
        code: "destructive_tool_missing_approval",
        stepId: id,
        stage: step.stage,
        message: `Destructive MCP tool "${step.tool}" requires requiresApproval: true.`,
      });
    }
  }

  for (const requiredStage of SWARM_RECIPE_STAGES) {
    if (!presentStages.has(requiredStage)) {
      errors.push({
        code: "missing_required_stage",
        stage: requiredStage,
        message: `Recipe is missing required stage "${requiredStage}".`,
      });
    }
  }

  // Validate dependency references and detect cycles.
  const indexById = new Map<string, number>();
  steps.forEach((step, idx) => {
    if (step.id?.trim()) indexById.set(step.id.trim(), idx);
  });

  for (const step of steps) {
    const id = step.id?.trim();
    if (!id) continue;
    const stepIndex = indexById.get(id) ?? -1;
    for (const depRaw of step.dependsOn ?? []) {
      const depId = depRaw.trim();
      if (!stepById.has(depId)) {
        errors.push({
          code: "unknown_dependency",
          stepId: id,
          message: `Step "${id}" depends on unknown step "${depId}".`,
        });
        continue;
      }
      if (depId === id) {
        errors.push({
          code: "self_dependency",
          stepId: id,
          message: `Step "${id}" cannot depend on itself.`,
        });
        continue;
      }
      const depIndex = indexById.get(depId) ?? -1;
      if (depIndex >= stepIndex) {
        errors.push({
          code: "forward_or_cyclic_dependency",
          stepId: id,
          message: `Step "${id}" depends on "${depId}", which must appear earlier in the recipe.`,
        });
      }
    }
  }

  const requiresApproval = estimatedCostUsd > spendCapUsd;
  if (requiresApproval && recipe.approvalConfirmed !== true) {
    errors.push({
      code: "spend_cap_exceeded",
      message: `Estimated recipe cost $${estimatedCostUsd.toFixed(4)} exceeds cap $${spendCapUsd.toFixed(2)} without approvalConfirmed: true.`,
    });
  } else if (requiresApproval && recipe.approvalConfirmed === true) {
    warnings.push({
      code: "spend_cap_approved_override",
      message: `Estimated recipe cost $${estimatedCostUsd.toFixed(4)} exceeds $${spendCapUsd.toFixed(2)} cap (explicitly approved).`,
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stageOrder,
    estimatedCostUsd,
    spendCapUsd: Number.isFinite(spendCapUsd) ? spendCapUsd : 0,
    requiresApproval,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4861: Searchable Immutable API/MCP/Bot Audit Log Store                 */
/* -------------------------------------------------------------------------- */

export type AuditChannel = "api" | "mcp" | "bot";
export type AuditOutcome = "success" | "denied" | "error";

export interface AuditLogEntryInput {
  channel: AuditChannel;
  action: string;
  actorId: string;
  actorType?: "human" | "agent" | "system" | "bot";
  outcome: AuditOutcome;
  resourceId?: string;
  resourceType?: string;
  requestId?: string;
  summary?: string;
  metadata?: Record<string, unknown>;
  timestampIso?: string;
}

export interface AuditLogEntry {
  id: string;
  seq: number;
  timestampIso: string;
  channel: AuditChannel;
  action: string;
  actorId: string;
  actorType: "human" | "agent" | "system" | "bot";
  outcome: AuditOutcome;
  resourceId: string | null;
  resourceType: string | null;
  requestId: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  prevHash: string;
  integrityHash: string;
}

export interface AuditLogQuery {
  channel?: AuditChannel;
  outcome?: AuditOutcome;
  actorId?: string;
  action?: string;
  resourceId?: string;
  text?: string;
  sinceIso?: string;
  untilIso?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogSearchResult {
  entries: ReadonlyArray<Readonly<AuditLogEntry>>;
  total: number;
  offset: number;
  limit: number;
}

const GENESIS_HASH = "0000000000000000";

function computeAuditEntryHash(
  entry: Omit<AuditLogEntry, "integrityHash">
): string {
  return computeChainDigest(
    `${entry.prevHash}|${entry.seq}|${entry.id}|${entry.timestampIso}|${entry.channel}|${entry.action}|${entry.actorId}|${entry.outcome}|${entry.resourceId ?? ""}|${entry.summary}|${stableStringify(entry.metadata)}`
  );
}

/**
 * Append-only, tamper-evident, searchable audit log store for API, MCP, and bot events.
 * Entries are sanitized for secret leakage and deeply frozen upon insertion.
 */
export class ImmutableAuditLogStore {
  private readonly entries: Readonly<AuditLogEntry>[] = [];

  get size(): number {
    return this.entries.length;
  }

  append(input: AuditLogEntryInput): Readonly<AuditLogEntry> {
    const action = input.action?.trim() ?? "";
    const actorId = input.actorId?.trim() ?? "";
    if (!action || !actorId) {
      throw new Error("Audit log entry requires non-empty action and actorId.");
    }

    let timestampIso: string;
    if (input.timestampIso !== undefined) {
      const ms = Date.parse(input.timestampIso);
      if (!Number.isFinite(ms)) {
        throw new Error(`Invalid audit timestampIso: "${input.timestampIso}".`);
      }
      timestampIso = new Date(ms).toISOString();
    } else {
      timestampIso = new Date().toISOString();
    }

    const seq = this.entries.length + 1;
    const prevHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].integrityHash
        : GENESIS_HASH;

    const rawSummary = (input.summary ?? `${input.channel}:${action}`).trim();
    const summary = containsSecretPattern(rawSummary)
      ? "[REDACTED_SECRET]"
      : rawSummary;

    const metadata = (sanitizeMetadata(input.metadata ?? {}) ?? {}) as Record<
      string,
      unknown
    >;

    const base: Omit<AuditLogEntry, "integrityHash"> = {
      id: `audit_${String(seq).padStart(6, "0")}`,
      seq,
      timestampIso,
      channel: input.channel,
      action,
      actorId,
      actorType: input.actorType ?? (input.channel === "bot" ? "bot" : "agent"),
      outcome: input.outcome,
      resourceId: input.resourceId?.trim() || null,
      resourceType: input.resourceType?.trim() || null,
      requestId: input.requestId?.trim() || null,
      summary,
      metadata,
      prevHash,
    };

    const entry: AuditLogEntry = {
      ...base,
      integrityHash: computeAuditEntryHash(base),
    };

    const frozen = deepFreeze(entry);
    this.entries.push(frozen);
    return frozen;
  }

  getById(id: string): Readonly<AuditLogEntry> | null {
    return this.entries.find((entry) => entry.id === id) ?? null;
  }

  listAll(): ReadonlyArray<Readonly<AuditLogEntry>> {
    return Object.freeze([...this.entries]);
  }

  search(query: AuditLogQuery = {}): AuditLogSearchResult {
    const sinceMs = query.sinceIso ? Date.parse(query.sinceIso) : NaN;
    const untilMs = query.untilIso ? Date.parse(query.untilIso) : NaN;
    const needle = query.text?.trim().toLowerCase() ?? "";
    const actorFilter = query.actorId?.trim().toLowerCase() ?? "";
    const actionFilter = query.action?.trim().toLowerCase() ?? "";
    const resourceFilter = query.resourceId?.trim().toLowerCase() ?? "";

    const matched = this.entries.filter((entry) => {
      if (query.channel && entry.channel !== query.channel) return false;
      if (query.outcome && entry.outcome !== query.outcome) return false;
      if (actorFilter && entry.actorId.toLowerCase() !== actorFilter) {
        return false;
      }
      if (actionFilter && !entry.action.toLowerCase().includes(actionFilter)) {
        return false;
      }
      if (
        resourceFilter &&
        (entry.resourceId ?? "").toLowerCase() !== resourceFilter
      ) {
        return false;
      }
      const ts = Date.parse(entry.timestampIso);
      if (Number.isFinite(sinceMs) && ts < sinceMs) return false;
      if (Number.isFinite(untilMs) && ts > untilMs) return false;

      if (needle) {
        const haystack = [
          entry.id,
          entry.channel,
          entry.action,
          entry.actorId,
          entry.resourceId ?? "",
          entry.resourceType ?? "",
          entry.summary,
          entry.requestId ?? "",
          stableStringify(entry.metadata),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }

      return true;
    });

    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const limit = Math.max(1, Math.min(500, Math.floor(query.limit ?? 50)));
    const page = matched.slice(offset, offset + limit);

    return {
      entries: Object.freeze(page),
      total: matched.length,
      offset,
      limit,
    };
  }

  verifyChain(): { valid: boolean; checked: number; brokenAtSeq?: number } {
    let expectedPrevHash = GENESIS_HASH;
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (entry.prevHash !== expectedPrevHash) {
        return { valid: false, checked: i, brokenAtSeq: entry.seq };
      }
      const { integrityHash, ...base } = entry;
      const recomputed = computeAuditEntryHash(base);
      if (integrityHash !== recomputed) {
        return { valid: false, checked: i, brokenAtSeq: entry.seq };
      }
      expectedPrevHash = integrityHash;
    }
    return { valid: true, checked: this.entries.length };
  }
}

/* -------------------------------------------------------------------------- */
/* PRJ-4862: Per-Agent AI/Render Spend Transparency Ledger                    */
/* -------------------------------------------------------------------------- */

export const SPEND_CATEGORIES = [
  "deterministic-caption",
  "ai-caption",
  "ai-image-draft",
  "ai-image-hd",
  "render",
  "storage",
] as const;

export type SpendCategory = (typeof SPEND_CATEGORIES)[number];

export interface AgentSpendRecordInput {
  agentId: string;
  category: SpendCategory;
  costUsd: number;
  units?: number;
  requestId?: string;
  ticketId?: string;
  recipeId?: string;
  approvedBy?: string;
  note?: string;
  timestampIso?: string;
}

export interface AgentSpendEntry {
  id: string;
  agentId: string;
  category: SpendCategory;
  costUsd: number;
  units: number;
  isFree: boolean;
  requestId: string | null;
  ticketId: string | null;
  recipeId: string | null;
  approvedBy: string | null;
  note: string;
  timestampIso: string;
}

export interface AgentSpendSummary {
  agentId: string;
  totalUsd: number;
  aiUsd: number;
  renderUsd: number;
  storageUsd: number;
  freeCallCount: number;
  paidCallCount: number;
  callCount: number;
  byCategory: Record<SpendCategory, number>;
  capUsd: number;
  remainingCapUsd: number;
  overCap: boolean;
}

export interface OrgSpendReport {
  totalUsd: number;
  capUsd: number;
  defaultCapUsd: number;
  totalCalls: number;
  paidCalls: number;
  freeCalls: number;
  agentCount: number;
  agents: AgentSpendSummary[];
  byCategory: Record<SpendCategory, number>;
}

export type RecordSpendResult =
  | {
      ok: true;
      entry: Readonly<AgentSpendEntry>;
      agentSummary: AgentSpendSummary;
    }
  | {
      ok: false;
      error: "invalid_input" | "approval_required" | "cap_exceeded";
      message: string;
      estimatedTotalUsd: number;
      capUsd: number;
    };

function emptyCategoryTotals(): Record<SpendCategory, number> {
  return {
    "deterministic-caption": 0,
    "ai-caption": 0,
    "ai-image-draft": 0,
    "ai-image-hd": 0,
    render: 0,
    storage: 0,
  };
}

function isAiCategory(category: SpendCategory): boolean {
  return (
    category === "ai-caption" ||
    category === "ai-image-draft" ||
    category === "ai-image-hd"
  );
}

function csvEscape(value: string | number | boolean | null): string {
  const str = value === null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Append-only per-agent AI/render/storage spend transparency ledger.
 * Enforces the `$0` default spend cap unless explicitly overridden or approved.
 */
export class AgentSpendLedger {
  private readonly defaultCapUsd: number;
  private readonly agentCaps = new Map<string, number>();
  private readonly entries: Readonly<AgentSpendEntry>[] = [];

  constructor(options: {
    defaultCapUsd?: number;
    agentCaps?: Record<string, number>;
  } = {}) {
    const cap = options.defaultCapUsd ?? DEFAULT_AI_SPEND_CAP_USD;
    if (!Number.isFinite(cap) || cap < 0) {
      throw new Error("defaultCapUsd must be a non-negative finite number.");
    }
    this.defaultCapUsd = roundUsd(cap);

    if (options.agentCaps) {
      for (const [agentId, agentCap] of Object.entries(options.agentCaps)) {
        this.setAgentCap(agentId, agentCap);
      }
    }
  }

  setAgentCap(agentId: string, capUsd: number): void {
    const id = agentId?.trim() ?? "";
    if (!id) {
      throw new Error("agentId must be a non-empty string.");
    }
    if (!Number.isFinite(capUsd) || capUsd < 0) {
      throw new Error("capUsd must be a non-negative finite number.");
    }
    this.agentCaps.set(id, roundUsd(capUsd));
  }

  getAgentCap(agentId: string): number {
    return this.agentCaps.get(agentId.trim()) ?? this.defaultCapUsd;
  }

  record(input: AgentSpendRecordInput): RecordSpendResult {
    const agentId = input.agentId?.trim() ?? "";
    if (!agentId) {
      return {
        ok: false,
        error: "invalid_input",
        message: "agentId must be a non-empty string.",
        estimatedTotalUsd: 0,
        capUsd: this.defaultCapUsd,
      };
    }

    if (!(SPEND_CATEGORIES as readonly string[]).includes(input.category)) {
      return {
        ok: false,
        error: "invalid_input",
        message: `Unsupported spend category "${String(input.category)}".`,
        estimatedTotalUsd: 0,
        capUsd: this.getAgentCap(agentId),
      };
    }

    if (!Number.isFinite(input.costUsd) || input.costUsd < 0) {
      return {
        ok: false,
        error: "invalid_input",
        message: "costUsd must be a non-negative finite number.",
        estimatedTotalUsd: this.getAgentSummary(agentId).totalUsd,
        capUsd: this.getAgentCap(agentId),
      };
    }

    const units = input.units ?? 1;
    if (!Number.isFinite(units) || units <= 0) {
      return {
        ok: false,
        error: "invalid_input",
        message: "units must be a positive finite number.",
        estimatedTotalUsd: this.getAgentSummary(agentId).totalUsd,
        capUsd: this.getAgentCap(agentId),
      };
    }

    let timestampIso: string;
    if (input.timestampIso !== undefined) {
      const ms = Date.parse(input.timestampIso);
      if (!Number.isFinite(ms)) {
        return {
          ok: false,
          error: "invalid_input",
          message: `Invalid timestampIso "${input.timestampIso}".`,
          estimatedTotalUsd: this.getAgentSummary(agentId).totalUsd,
          capUsd: this.getAgentCap(agentId),
        };
      }
      timestampIso = new Date(ms).toISOString();
    } else {
      timestampIso = new Date().toISOString();
    }

    const costUsd = roundUsd(input.costUsd);
    const capUsd = this.getAgentCap(agentId);
    const current = this.getAgentSummary(agentId);
    const estimatedTotalUsd = roundUsd(current.totalUsd + costUsd);
    const approvedBy = input.approvedBy?.trim() || null;

    if (costUsd > 0 && estimatedTotalUsd > capUsd) {
      if (capUsd === 0 && !approvedBy) {
        return {
          ok: false,
          error: "approval_required",
          message: `Paid spend $${costUsd.toFixed(4)} blocked by $${capUsd.toFixed(2)} default cap for agent "${agentId}". Provide approvedBy or raise cap.`,
          estimatedTotalUsd,
          capUsd,
        };
      }
      if (!approvedBy) {
        return {
          ok: false,
          error: "cap_exceeded",
          message: `Spend $${estimatedTotalUsd.toFixed(4)} exceeds $${capUsd.toFixed(2)} cap for agent "${agentId}".`,
          estimatedTotalUsd,
          capUsd,
        };
      }
    }

    const entry: Readonly<AgentSpendEntry> = deepFreeze({
      id: `spend_${String(this.entries.length + 1).padStart(6, "0")}`,
      agentId,
      category: input.category,
      costUsd,
      units,
      isFree: costUsd === 0,
      requestId: input.requestId?.trim() || null,
      ticketId: input.ticketId?.trim() || null,
      recipeId: input.recipeId?.trim() || null,
      approvedBy,
      note: (input.note ?? "").trim(),
      timestampIso,
    });

    this.entries.push(entry);

    return {
      ok: true,
      entry,
      agentSummary: this.getAgentSummary(agentId),
    };
  }

  getAgentSummary(agentId: string): AgentSpendSummary {
    const id = agentId.trim();
    const byCategory = emptyCategoryTotals();
    let totalUsd = 0;
    let aiUsd = 0;
    let renderUsd = 0;
    let storageUsd = 0;
    let freeCallCount = 0;
    let paidCallCount = 0;

    for (const entry of this.entries) {
      if (entry.agentId !== id) continue;
      totalUsd = roundUsd(totalUsd + entry.costUsd);
      byCategory[entry.category] = roundUsd(
        byCategory[entry.category] + entry.costUsd
      );
      if (isAiCategory(entry.category)) {
        aiUsd = roundUsd(aiUsd + entry.costUsd);
      } else if (entry.category === "render") {
        renderUsd = roundUsd(renderUsd + entry.costUsd);
      } else if (entry.category === "storage") {
        storageUsd = roundUsd(storageUsd + entry.costUsd);
      }
      if (entry.isFree) {
        freeCallCount += 1;
      } else {
        paidCallCount += 1;
      }
    }

    const capUsd = this.getAgentCap(id);
    const remainingCapUsd = roundUsd(Math.max(0, capUsd - totalUsd));

    return {
      agentId: id,
      totalUsd,
      aiUsd,
      renderUsd,
      storageUsd,
      freeCallCount,
      paidCallCount,
      callCount: freeCallCount + paidCallCount,
      byCategory,
      capUsd,
      remainingCapUsd,
      overCap: totalUsd > capUsd,
    };
  }

  getReport(): OrgSpendReport {
    const agentIds = new Set<string>();
    const byCategory = emptyCategoryTotals();
    let totalUsd = 0;
    let paidCalls = 0;
    let freeCalls = 0;

    for (const entry of this.entries) {
      agentIds.add(entry.agentId);
      totalUsd = roundUsd(totalUsd + entry.costUsd);
      byCategory[entry.category] = roundUsd(
        byCategory[entry.category] + entry.costUsd
      );
      if (entry.isFree) freeCalls += 1;
      else paidCalls += 1;
    }

    const agents = Array.from(agentIds)
      .sort()
      .map((id) => this.getAgentSummary(id));

    return {
      totalUsd,
      capUsd: this.defaultCapUsd,
      defaultCapUsd: this.defaultCapUsd,
      totalCalls: paidCalls + freeCalls,
      paidCalls,
      freeCalls,
      agentCount: agents.length,
      agents,
      byCategory,
    };
  }

  listEntries(filter: {
    agentId?: string;
    category?: SpendCategory;
    ticketId?: string;
    recipeId?: string;
    paidOnly?: boolean;
  } = {}): ReadonlyArray<Readonly<AgentSpendEntry>> {
    return Object.freeze(
      this.entries.filter((entry) => {
        if (filter.agentId && entry.agentId !== filter.agentId.trim()) {
          return false;
        }
        if (filter.category && entry.category !== filter.category) return false;
        if (filter.ticketId && entry.ticketId !== filter.ticketId.trim()) {
          return false;
        }
        if (filter.recipeId && entry.recipeId !== filter.recipeId.trim()) {
          return false;
        }
        if (filter.paidOnly && entry.isFree) return false;
        return true;
      })
    );
  }

  exportCsv(): string {
    const header = [
      "id",
      "timestampIso",
      "agentId",
      "category",
      "costUsd",
      "units",
      "isFree",
      "requestId",
      "ticketId",
      "recipeId",
      "approvedBy",
      "note",
    ].join(",");

    const rows = this.entries.map((entry) =>
      [
        entry.id,
        entry.timestampIso,
        entry.agentId,
        entry.category,
        entry.costUsd.toFixed(6),
        entry.units,
        entry.isFree,
        entry.requestId,
        entry.ticketId,
        entry.recipeId,
        entry.approvedBy,
        entry.note,
      ]
        .map(csvEscape)
        .join(",")
    );

    return [header, ...rows].join("\n");
  }
}
