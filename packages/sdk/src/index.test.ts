import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, MemeApiError, MemeClient, type MemeDocument } from "./index";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("MemeClient", () => {
  it("defaults baseUrl to https://meme.humza.website and omits auth header when no apiKey is set", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        ok: true,
        service: "meme",
        version: "v1",
        architecture: "single-worker",
        environment: "prod",
        bindings: { d1: true, r2: true, assets: true },
        timestamp: "2026-12-28T00:00:00.000Z",
      })
    );

    const client = new MemeClient({ fetchImpl: fetchMock });
    expect(client.baseUrl).toBe(DEFAULT_BASE_URL);

    const res = await client.health();
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://meme.humza.website/api/v1/health");
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBeNull();
  });

  it("attaches Authorization: Bearer <apiKey> when configured and strips trailing slash from baseUrl", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        ok: true,
        service: "meme",
        version: "v1",
        architecture: "single-worker",
        environment: "test",
        bindings: { d1: true, r2: false, assets: true },
        timestamp: "2026-12-28T00:00:00.000Z",
      })
    );

    const client = new MemeClient({
      baseUrl: "https://example.test///",
      apiKey: "meme_secret_key",
      fetchImpl: fetchMock,
    });

    await client.health();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.test/api/v1/health");
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer meme_secret_key");
  });

  it("encodes query params for listTemplates and listMemes", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ templates: [], total: 0 }))
      .mockResolvedValueOnce(jsonResponse({ memes: [], total: 0 }))
      .mockResolvedValueOnce(jsonResponse({ templates: [], total: 0 }));

    const client = new MemeClient({
      baseUrl: "https://example.test",
      fetchImpl: fetchMock,
    });

    await client.listTemplates({ category: "reaction", q: "lore drop" });
    await client.listMemes(15);
    await client.listTemplates();

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://example.test/api/v1/templates?category=reaction&q=lore+drop"
    );
    expect(fetchMock.mock.calls[1][0]).toBe("https://example.test/api/v1/memes?limit=15");
    expect(fetchMock.mock.calls[2][0]).toBe("https://example.test/api/v1/templates");
  });

  it("handles getMeme, createMeme, checkCaption, estimateAiCost, and listMcpTools", async () => {
    const doc: MemeDocument = {
      schemaVersion: 1,
      templateId: "tpl_two_panel",
      width: 1080,
      height: 1080,
      layers: [{ id: "top", text: "Top line", x: 0.5, y: 0.1 }],
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: "mem_1", slug: "my slug", templateId: "tpl_two_panel", document: doc, imageCdnUrl: null }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            ok: true,
            id: "mem_2",
            slug: "new-slug",
            url: "https://example.test/m/new-slug",
            apiUrl: "https://example.test/api/v1/memes/new-slug",
            imageUploadUrl: "https://example.test/api/v1/memes/new-slug/image",
            imageCdnUrl: "https://example.test/cdn/memes/new-slug.png",
            document: doc,
          },
          201
        )
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true, violations: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          kind: "ai-image-draft",
          count: 2,
          unitCostUsd: 0.02,
          estimatedTotalUsd: 0.04,
          spendCapUsd: 0,
          requiresApproval: true,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          server: "meme.humza.website",
          protocol: "2025-03-26",
          tools: [{ name: "list_templates", description: "List templates" }],
        })
      );

    const client = new MemeClient({
      baseUrl: "https://example.test",
      apiKey: "meme_key",
      fetchImpl: fetchMock,
    });

    const meme = await client.getMeme("my slug");
    expect(meme.slug).toBe("my slug");
    expect(fetchMock.mock.calls[0][0]).toBe("https://example.test/api/v1/memes/my%20slug");

    const created = await client.createMeme(doc);
    expect(created.slug).toBe("new-slug");
    expect(fetchMock.mock.calls[1][1]?.method).toBe("POST");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual(doc);

    const caption = await client.checkCaption("No names here", "@unsolicited.lore.drops");
    expect(caption.ok).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      caption: "No names here",
      account: "@unsolicited.lore.drops",
    });

    const estimate = await client.estimateAiCost("ai-image-draft", 2);
    expect(estimate.requiresApproval).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body))).toEqual({
      kind: "ai-image-draft",
      count: 2,
    });

    const tools = await client.listMcpTools();
    expect(tools.tools).toHaveLength(1);
    expect(fetchMock.mock.calls[4][0]).toBe("https://example.test/api/v1/mcp/tools");
  });

  it("frames MCP requests with JSON-RPC 2.0 envelopes and incrementing ids", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26" } }))
      .mockResolvedValueOnce(
        jsonResponse({
          jsonrpc: "2.0",
          id: 2,
          result: { content: [{ type: "text", text: "{\"ok\":true}" }] },
        })
      );

    const client = new MemeClient({
      baseUrl: "https://example.test",
      apiKey: "meme_agent",
      fetchImpl: fetchMock,
    });

    const initRes = await client.mcpCall("initialize");
    expect(initRes.id).toBe(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
    });

    const callRes = await client.mcpCall("tools/call", {
      name: "list_templates",
      arguments: { category: "reaction" },
    });
    expect(callRes.id).toBe(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://example.test/api/v1/mcp");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "list_templates",
        arguments: { category: "reaction" },
      },
    });
    const headers = new Headers(fetchMock.mock.calls[1][1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer meme_agent");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("throws typed MemeApiError with status and body on 402 and 429 responses", async () => {
    const body402 = { ok: false, error: "approval_required", estimate: { requiresApproval: true } };
    const body429 = { error: "signup_velocity_exceeded", retryAfterSeconds: 60 };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(body402, 402))
      .mockResolvedValueOnce(jsonResponse(body429, 429));

    const client = new MemeClient({
      baseUrl: "https://example.test",
      fetchImpl: fetchMock,
    });

    try {
      await client.estimateAiCost("ai-image-hd", 1);
      expect.unreachable("Expected MemeApiError for 402");
    } catch (err) {
      expect(err).toBeInstanceOf(MemeApiError);
      const apiErr = err as MemeApiError;
      expect(apiErr.status).toBe(402);
      expect(apiErr.body).toEqual(body402);
      expect(apiErr.message).toContain("402");
      expect(apiErr.message).toContain("approval_required");
    }

    try {
      await client.listMemes(5);
      expect.unreachable("Expected MemeApiError for 429");
    } catch (err) {
      expect(err).toBeInstanceOf(MemeApiError);
      const apiErr = err as MemeApiError;
      expect(apiErr.status).toBe(429);
      expect(apiErr.body).toEqual(body429);
      expect(apiErr.message).toContain("429");
      expect(apiErr.message).toContain("signup_velocity_exceeded");
    }
  });
});
