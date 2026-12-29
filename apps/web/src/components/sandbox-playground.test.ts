import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SANDBOX_INPUT,
  SANDBOX_AUTH_PLACEHOLDER,
  SANDBOX_ENDPOINTS,
  SandboxPlayground,
  buildSampleSandboxResponse,
  buildSandboxRequest,
  listSandboxEndpointsByProtocol,
  validateSandboxInput,
} from "./SandboxPlayground";

describe("PRJ-4863 SandboxPlayground helpers", () => {
  it("exposes REST and MCP endpoints with $0 sandbox cost", () => {
    const rest = listSandboxEndpointsByProtocol("rest");
    const mcp = listSandboxEndpointsByProtocol("mcp");
    expect(rest.length).toBeGreaterThanOrEqual(4);
    expect(mcp.length).toBeGreaterThanOrEqual(4);
    for (const ep of SANDBOX_ENDPOINTS) {
      expect(ep.costUsd).toBe(0);
    }
  });

  it("builds REST and MCP JSON-RPC request previews without hardcoded API keys", () => {
    const restReq = buildSandboxRequest("rest-generate-lore", {
      ...DEFAULT_SANDBOX_INPUT,
      includeAuthPlaceholder: false,
    });
    expect(restReq.method).toBe("POST");
    expect(restReq.path).toBe("/api/v1/captions/generate-lore");
    expect(restReq.headers.Authorization).toBeUndefined();
    expect(restReq.sandboxCostUsd).toBe(0);
    expect(restReq.curlPreview).not.toMatch(/meme_(live|test)_/);

    const mcpReq = buildSandboxRequest("mcp-check-caption-safety", {
      ...DEFAULT_SANDBOX_INPUT,
      includeAuthPlaceholder: true,
    });
    expect(mcpReq.protocol).toBe("mcp");
    expect(mcpReq.headers.Authorization).toBe(`Bearer ${SANDBOX_AUTH_PLACEHOLDER}`);
    expect(mcpReq.body?.jsonrpc).toBe("2.0");
    expect(mcpReq.body?.method).toBe("tools/call");
    expect(mcpReq.curlPreview).toContain(SANDBOX_AUTH_PLACEHOLDER);
    expect(mcpReq.curlPreview).not.toMatch(/meme_(live|test)_/);
  });

  it("produces deterministic $0 sample responses and flags personal names", () => {
    const aiResp = buildSampleSandboxResponse("rest-estimate-ai", {
      ...DEFAULT_SANDBOX_INPUT,
      aiKind: "ai-image-hd",
    });
    expect(aiResp.status).toBe(200);
    expect(aiResp.sandbox).toBe(true);
    expect(aiResp.costUsd).toBe(0);
    expect(aiResp.body.requiresApproval).toBe(true);

    const mcpResp = buildSampleSandboxResponse("mcp-check-caption-safety", {
      ...DEFAULT_SANDBOX_INPUT,
      caption: "Shoutout to Humza for this release",
    });
    expect(mcpResp.costUsd).toBe(0);
    const result = mcpResp.body.result as { content: Array<{ text: string }> };
    const parsed = JSON.parse(result.content[0].text) as { ok: boolean };
    expect(parsed.ok).toBe(false);
  });

  it("validates required inputs for caption/line endpoints", () => {
    expect(
      validateSandboxInput("rest-generate-lore", {
        ...DEFAULT_SANDBOX_INPUT,
        linesText: "   \n  ",
      })
    ).toHaveLength(1);

    expect(
      validateSandboxInput("rest-check-caption", {
        ...DEFAULT_SANDBOX_INPUT,
        caption: "",
        account: "",
      })
    ).toHaveLength(2);
  });
});

describe("PRJ-4863 SandboxPlayground SSR", () => {
  it("renders accessible form labels, $0 badge, and previews with zero hardcoded keys", () => {
    const restHtml = renderToStaticMarkup(
      createElement(SandboxPlayground, { initialProtocol: "rest" })
    );
    expect(restHtml).toContain('data-testid="sandbox-playground"');
    expect(restHtml).toContain('data-testid="sandbox-zero-cost-badge"');
    expect(restHtml).toContain("$0 Sandbox Preview");
    expect(restHtml).toContain("<label");
    expect(restHtml).toContain("for=");
    expect(restHtml).toContain("Endpoint / Tool");
    expect(restHtml).toContain("Meme text lines");
    expect(restHtml).toContain('data-testid="sandbox-request-preview"');
    expect(restHtml).toContain('data-testid="sandbox-response-preview"');
    expect(restHtml).toContain("Copy cURL");
    expect(restHtml).toContain("Copy JSON");
    expect(restHtml).not.toMatch(/meme_(live|test)_/);

    const mcpHtml = renderToStaticMarkup(
      createElement(SandboxPlayground, {
        initialProtocol: "mcp",
        initialEndpointId: "mcp-estimate-ai-cost",
      })
    );
    expect(mcpHtml).toContain("MCP JSON-RPC 2.0");
    expect(mcpHtml).toContain("Generation kind");
    expect(mcpHtml).toContain("estimate_ai_cost");
    expect(mcpHtml).not.toMatch(/meme_(live|test)_/);
  });
});
