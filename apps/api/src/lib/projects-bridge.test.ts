import { describe, expect, it } from "vitest";
import {
  DEFAULT_LORE_DROPS_ACCOUNT,
  MemeDocumentSchema,
  SCHEMA_VERSION,
} from "@meme/shared";
import {
  AgentSpendLedger,
  DEFAULT_PROJECTS_SSO_POLICY,
  DEFAULT_SWARM_RECIPE,
  ImmutableAuditLogStore,
  PROJECTS_CNT_SCHEMA_VERSION,
  SWARM_RECIPE_STAGES,
  buildMemeDocumentFromCntBrief,
  buildProjectsCntPayload,
  evaluateSsoBoundaryPolicy,
  guardTokenExchange,
  validateSwarmRecipe,
} from "./projects-bridge";

describe("PRJ-4856 buildProjectsCntPayload", () => {
  it("builds a validated Projects CNT content-asset payload with normalized tags", () => {
    const result = buildProjectsCntPayload({
      slug: "deploy-day-meme",
      title: "Deploy Day Win",
      imageCdnUrl: "https://meme.humza.website/cdn/deploy-day-meme.png",
      caption: "Shipped clean on the first pass. Archive note for the group chat.",
      altText: "Minimal meme celebrating a clean deployment.",
      templateId: "classic-macro",
      ticketId: "PRJ-4856",
      spaceKey: "cnt",
      tags: ["Launch", "launch", "  OPS  "],
      createdAtIso: "2026-12-29T18:00:00Z",
      metadata: {
        campaign: "api-launch",
        apiKey: "should-be-redacted",
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.schemaVersion).toBe(PROJECTS_CNT_SCHEMA_VERSION);
    expect(result.payload.target).toBe("projects-cnt");
    expect(result.payload.entityType).toBe("content_asset");
    expect(result.payload.spaceKey).toBe("CNT");
    expect(result.payload.ticketId).toBe("PRJ-4856");
    expect(result.payload.sourceUrl).toBe(
      "https://meme.humza.website/m/deploy-day-meme"
    );
    expect(result.payload.account).toBe(DEFAULT_LORE_DROPS_ACCOUNT);
    expect(result.payload.tags).toEqual(["launch", "ops"]);
    expect(result.payload.safety.checked).toBe(true);
    expect(result.payload.safety.ok).toBe(true);
    expect(result.payload.metadata.apiKey).toBe("[REDACTED]");
    expect(result.payload.metadata.campaign).toBe("api-launch");
  });

  it("rejects invalid URLs, empty inputs, secrets, and unsafe captions", () => {
    expect(
      buildProjectsCntPayload({
        slug: "",
        title: "Empty",
        imageCdnUrl: "https://meme.humza.website/cdn/a.png",
      }).ok
    ).toBe(false);

    const badUrl = buildProjectsCntPayload({
      slug: "bad-url",
      title: "Bad URL",
      imageCdnUrl: "javascript:alert(1)",
    });
    expect(badUrl.ok).toBe(false);
    if (!badUrl.ok) expect(badUrl.error).toBe("invalid_url");

    const secretPayload = buildProjectsCntPayload({
      slug: "leak-check",
      title: "Oops meme_live_1234567890abcdef",
      imageCdnUrl: "https://meme.humza.website/cdn/a.png",
    });
    expect(secretPayload.ok).toBe(false);
    if (!secretPayload.ok) expect(secretPayload.error).toBe("secret_detected");

    const unsafeCaption = buildProjectsCntPayload({
      slug: "personal-name",
      title: "Unsafe Caption",
      imageCdnUrl: "https://meme.humza.website/cdn/a.png",
      caption: "Big shoutout to Humza for shipping this today!",
      account: DEFAULT_LORE_DROPS_ACCOUNT,
    });
    expect(unsafeCaption.ok).toBe(false);
    if (!unsafeCaption.ok) expect(unsafeCaption.error).toBe("caption_safety_failed");
  });
});

describe("PRJ-4857 buildMemeDocumentFromCntBrief", () => {
  it("converts a CNT ticket brief into a schema-valid MemeDocument", () => {
    const result = buildMemeDocumentFromCntBrief({
      ticketId: "CNT-104",
      title: "When docs stay accurate",
      summary: "And tests pass on the first run",
      templateId: "classic-macro",
      aspectPreset: "4:5",
      captionMode: "long-lore-drop",
      captionText: "Archive log for a peaceful launch day.",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(0);
    expect(result.document.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.document.templateId).toBe("classic-macro");
    expect(result.document.width).toBe(1080);
    expect(result.document.height).toBe(1350);
    expect(result.document.createdBy).toBe("agent");
    expect(result.document.layers[0].text).toBe("When docs stay accurate");
    expect(result.document.layers[1].text).toBe("And tests pass on the first run");
    expect(MemeDocumentSchema.safeParse(result.document).success).toBe(true);
  });

  it("falls back to classic-macro with a warning when templateId is unknown", () => {
    const result = buildMemeDocumentFromCntBrief({
      ticketId: "CNT-202",
      title: "Fallback Test",
      templateId: "non-existent-template",
      lines: ["Line 1", "Line 2", "Line 3"],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.templateId).toBe("classic-macro");
    expect(result.warnings).toHaveLength(1);
    expect(result.document.layers).toHaveLength(3);
  });

  it("rejects missing ticketId/title and out-of-range dimensions", () => {
    const missing = buildMemeDocumentFromCntBrief({ ticketId: "", title: "" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe("invalid_input");

    const badSize = buildMemeDocumentFromCntBrief({
      ticketId: "CNT-300",
      title: "Tiny Canvas",
      width: 50,
      height: 50,
    });
    expect(badSize.ok).toBe(false);
    if (!badSize.ok) expect(badSize.error).toBe("invalid_document");
  });
});

describe("PRJ-4859 SSO boundary policy & token-exchange guard", () => {
  const validRequest = {
    issuer: "https://projects.humza.website",
    audience: "meme-api",
    subject: "usr_123",
    tenantId: "org_alpha",
    targetTenantId: "org_alpha",
    requestedScopes: ["memes:read", "memes:write", "projects:bridge"],
    ttlSeconds: 300,
    pkceVerified: true,
    tokenType: "urn:ietf:params:oauth:token-type:access_token",
    rawToken: "super-secret-token-never-echoed",
  };

  it("permits valid same-tenant exchange and attaches no-store headers", () => {
    const guard = guardTokenExchange(validRequest);
    expect(guard.ok).toBe(true);
    if (!guard.ok) return;
    expect(guard.status).toBe(200);
    expect(guard.decision.grantedScopes).toEqual([
      "memes:read",
      "memes:write",
      "projects:bridge",
    ]);
    expect(guard.exchangeHeaders["Cache-Control"]).toBe("no-store");
    expect(guard.exchangeHeaders["X-SSO-Boundary"]).toBe("projects-sso-to-meme");
    expect(JSON.stringify(guard)).not.toContain("super-secret-token-never-echoed");
  });

  it("denies untrusted issuer, cross-tenant, scope escalation, missing PKCE, and excessive TTL", () => {
    const issuerFail = guardTokenExchange({
      ...validRequest,
      issuer: "https://evil.example.com",
    });
    expect(issuerFail.ok).toBe(false);
    if (!issuerFail.ok) {
      expect(issuerFail.status).toBe(401);
      expect(issuerFail.error).toBe("untrusted_issuer");
    }

    const tenantFail = guardTokenExchange({
      ...validRequest,
      targetTenantId: "org_beta",
    });
    expect(tenantFail.ok).toBe(false);
    if (!tenantFail.ok) {
      expect(tenantFail.status).toBe(403);
      expect(tenantFail.error).toBe("cross_tenant_denied");
    }

    const scopeFail = evaluateSsoBoundaryPolicy(
      {
        ...validRequest,
        requestedScopes: ["memes:read", "admin:write"],
      },
      DEFAULT_PROJECTS_SSO_POLICY
    );
    expect(scopeFail.allowed).toBe(false);
    expect(scopeFail.reason).toBe("scope_escalation_denied");
    expect(scopeFail.deniedScopes).toEqual(["admin:write"]);

    const pkceFail = evaluateSsoBoundaryPolicy({
      ...validRequest,
      pkceVerified: false,
    });
    expect(pkceFail.allowed).toBe(false);
    expect(pkceFail.reason).toBe("pkce_required");

    const ttlFail = guardTokenExchange({
      ...validRequest,
      ttlSeconds: 3600,
    });
    expect(ttlFail.ok).toBe(false);
    if (!ttlFail.ok) {
      expect(ttlFail.status).toBe(400);
      expect(ttlFail.error).toBe("ttl_exceeded");
    }
  });
});

describe("PRJ-4860 validateSwarmRecipe", () => {
  it("accepts the default $0 ticket -> meme -> cnt -> report recipe", () => {
    const result = validateSwarmRecipe(DEFAULT_SWARM_RECIPE);
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.stageOrder).toEqual([...SWARM_RECIPE_STAGES]);
    expect(result.estimatedCostUsd).toBe(0);
    expect(result.requiresApproval).toBe(false);
  });

  it("flags out-of-order stages, missing stages, cycles, destructive tools, and spend cap violations", () => {
    const bad = validateSwarmRecipe({
      id: "bad-recipe",
      name: "Broken Recipe",
      version: "0.1.0",
      account: "@other.account",
      steps: [
        { id: "s1", stage: "cnt", tool: "projects_push_cnt", dependsOn: ["s2"] },
        { id: "s2", stage: "meme", tool: "pause_queue", maxCostUsd: 0.05 },
        { id: "s3", stage: "ticket", tool: "projects_get_ticket" },
      ],
    });

    expect(bad.ok).toBe(false);
    const codes = new Set(bad.errors.map((e) => e.code));
    expect(codes.has("unauthorized_account_scope")).toBe(true);
    expect(codes.has("invalid_stage_order")).toBe(true);
    expect(codes.has("missing_required_stage")).toBe(true);
    expect(codes.has("forward_or_cyclic_dependency")).toBe(true);
    expect(codes.has("destructive_tool_missing_approval")).toBe(true);
    expect(codes.has("spend_cap_exceeded")).toBe(true);
  });

  it("allows paid recipe with warning when approvalConfirmed is true", () => {
    const approved = validateSwarmRecipe({
      ...DEFAULT_SWARM_RECIPE,
      id: "paid-approved",
      approvalConfirmed: true,
      steps: [
        { id: "t", stage: "ticket", tool: "projects_get_ticket", maxCostUsd: 0 },
        { id: "m", stage: "meme", tool: "create_meme", dependsOn: ["t"], maxCostUsd: 0.02 },
        { id: "c", stage: "cnt", tool: "projects_push_cnt", dependsOn: ["m"], maxCostUsd: 0 },
        { id: "r", stage: "report", tool: "emit_report", dependsOn: ["c"], maxCostUsd: 0 },
      ],
    });

    expect(approved.ok).toBe(true);
    expect(approved.requiresApproval).toBe(true);
    expect(approved.warnings.some((w) => w.code === "spend_cap_approved_override")).toBe(true);
  });
});

describe("PRJ-4861 ImmutableAuditLogStore", () => {
  it("appends deeply frozen, secret-redacted entries and verifies the integrity chain", () => {
    const store = new ImmutableAuditLogStore();
    const first = store.append({
      channel: "api",
      action: "memes.create",
      actorId: "agent-alpha",
      outcome: "success",
      resourceId: "meme-1",
      summary: "Created meme-1 via REST",
      timestampIso: "2026-12-29T18:00:00Z",
      metadata: { authorization: "Bearer raw-secret", note: "ok" },
    });
    const second = store.append({
      channel: "mcp",
      action: "generate_caption",
      actorId: "agent-beta",
      outcome: "success",
      resourceId: "meme-1",
      summary: "Token meme_test_secretvalue123456 should be redacted",
      timestampIso: "2026-12-29T18:05:00Z",
    });
    store.append({
      channel: "bot",
      action: "command.meme",
      actorId: "discord-user-7",
      outcome: "denied",
      resourceId: "queue-1",
      summary: "Blocked personal name in caption",
      timestampIso: "2026-12-29T18:10:00Z",
    });

    expect(store.size).toBe(3);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.metadata)).toBe(true);
    expect(first.metadata.authorization).toBe("[REDACTED]");
    expect(second.prevHash).toBe(first.integrityHash);
    expect(second.summary).toBe("[REDACTED_SECRET]");
    expect(store.verifyChain()).toEqual({ valid: true, checked: 3 });

    const byChannel = store.search({ channel: "bot" });
    expect(byChannel.total).toBe(1);
    expect(byChannel.entries[0].outcome).toBe("denied");

    const byText = store.search({
      text: "meme-1",
      sinceIso: "2026-12-29T18:02:00Z",
    });
    expect(byText.total).toBe(1);
    expect(byText.entries[0].id).toBe(second.id);

    expect(store.getById(first.id)?.action).toBe("memes.create");
    expect(store.getById("missing")).toBeNull();
  });
});

describe("PRJ-4862 AgentSpendLedger", () => {
  it("tracks free calls at $0, blocks unapproved paid spend under $0 cap, and exports CSV", () => {
    const ledger = new AgentSpendLedger();

    const freeRec = ledger.record({
      agentId: "caption-bot",
      category: "deterministic-caption",
      costUsd: 0,
      ticketId: "PRJ-4862",
      recipeId: "recipe-1",
      note: "Local deterministic caption",
    });
    expect(freeRec.ok).toBe(true);

    const blockedPaid = ledger.record({
      agentId: "caption-bot",
      category: "ai-caption",
      costUsd: 0.002,
      ticketId: "PRJ-4862",
    });
    expect(blockedPaid.ok).toBe(false);
    if (!blockedPaid.ok) expect(blockedPaid.error).toBe("approval_required");

    const approvedPaid = ledger.record({
      agentId: "caption-bot",
      category: "ai-caption",
      costUsd: 0.002,
      approvedBy: "ops-lead",
      note: "Approved test, run",
      timestampIso: "2026-12-29T18:15:00Z",
    });
    expect(approvedPaid.ok).toBe(true);

    ledger.setAgentCap("render-bot", 0.05);
    expect(
      ledger.record({
        agentId: "render-bot",
        category: "render",
        costUsd: 0.02,
        timestampIso: "2026-12-29T18:20:00Z",
      }).ok
    ).toBe(true);

    const overCap = ledger.record({
      agentId: "render-bot",
      category: "render",
      costUsd: 0.04,
    });
    expect(overCap.ok).toBe(false);
    if (!overCap.ok) expect(overCap.error).toBe("cap_exceeded");

    const captionSummary = ledger.getAgentSummary("caption-bot");
    expect(captionSummary.freeCallCount).toBe(1);
    expect(captionSummary.paidCallCount).toBe(1);
    expect(captionSummary.aiUsd).toBe(0.002);
    expect(captionSummary.overCap).toBe(true);

    const report = ledger.getReport();
    expect(report.agentCount).toBe(2);
    expect(report.totalCalls).toBe(3);
    expect(report.paidCalls).toBe(2);
    expect(report.freeCalls).toBe(1);
    expect(report.totalUsd).toBe(0.022);

    const paidOnly = ledger.listEntries({ paidOnly: true });
    expect(paidOnly).toHaveLength(2);

    const csv = ledger.exportCsv();
    expect(csv).toContain("id,timestampIso,agentId,category,costUsd");
    expect(csv).toContain('"Approved test, run"');
  });
});
