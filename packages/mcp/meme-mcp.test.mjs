import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_API_BASE_URL,
  buildHeaders,
  handleLine,
  redactSecret,
  resolveEndpoint,
  startStdioProxy,
} from "./bin/meme-mcp.mjs";

function makeResponse(body, init = {}) {
  const status = init.status ?? 200;
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(init.headers ?? { "content-type": "application/json" }),
    text: async () => text,
  };
}

function collectStream(stream) {
  const chunks = [];
  stream.on("data", (chunk) => chunks.push(chunk.toString("utf8")));
  return () => chunks.join("");
}

describe("meme-mcp helpers", () => {
  it("resolves default and custom API base URLs to /api/v1/mcp", () => {
    expect(resolveEndpoint(undefined)).toBe(`${DEFAULT_API_BASE_URL}/api/v1/mcp`);
    expect(resolveEndpoint("  ")).toBe(`${DEFAULT_API_BASE_URL}/api/v1/mcp`);
    expect(resolveEndpoint("https://example.test///")).toBe("https://example.test/api/v1/mcp");
  });

  it("omits Authorization header when MEME_API_KEY is missing or blank", () => {
    expect(buildHeaders(undefined)).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    expect(buildHeaders("")).not.toHaveProperty("Authorization");
    expect(buildHeaders("   ")).not.toHaveProperty("Authorization");
  });

  it("attaches Bearer Authorization header when MEME_API_KEY is provided", () => {
    expect(buildHeaders("meme_test_secret_123")).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: "Bearer meme_test_secret_123",
    });
  });

  it("redacts API keys and meme_* tokens from error strings", () => {
    expect(redactSecret("Failed with key custom-token-xyz", "custom-token-xyz")).toBe(
      "Failed with key [REDACTED]"
    );
    expect(redactSecret("Bad token meme_abc123def456 in header", undefined)).toBe(
      "Bad token meme_[REDACTED] in header"
    );
  });
});

describe("meme-mcp handleLine & forwarding", () => {
  it("forwards valid JSON-RPC 2.0 requests with Bearer token", async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        jsonrpc: "2.0",
        id: 1,
        result: { tools: [{ name: "list_templates" }] },
      })
    );

    const request = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
    const response = await handleLine(JSON.stringify(request), {
      endpoint: "https://example.test/api/v1/mcp",
      apiKey: "meme_secret_key_99",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://example.test/api/v1/mcp");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer meme_secret_key_99");
    expect(JSON.parse(init.body)).toEqual(request);
    expect(response).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { tools: [{ name: "list_templates" }] },
    });
  });

  it("forwards requests without Authorization header when apiKey is missing", async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        jsonrpc: "2.0",
        id: "init-1",
        result: { protocolVersion: "2025-03-26" },
      })
    );

    const response = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: "init-1", method: "initialize" }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        fetchImpl,
      }
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers).not.toHaveProperty("Authorization");
    expect(response.id).toBe("init-1");
    expect(response.result.protocolVersion).toBe("2025-03-26");
  });

  it("returns null for blank lines and JSON-RPC notifications", async () => {
    const fetchImpl = vi.fn(async () => makeResponse("", { status: 202 }));

    expect(
      await handleLine("   ", {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        fetchImpl,
      })
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();

    const notifResponse = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        fetchImpl,
      }
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(notifResponse).toBeNull();
  });

  it("returns JSON-RPC parse error (-32700) on malformed JSON", async () => {
    const fetchImpl = vi.fn();
    const res = await handleLine("{not-json", {
      endpoint: "https://meme.humza.website/api/v1/mcp",
      fetchImpl,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: "Parse error: invalid JSON",
      },
    });
  });

  it("returns JSON-RPC invalid request (-32600) when jsonrpc/method are missing", async () => {
    const fetchImpl = vi.fn();
    const res = await handleLine(JSON.stringify({ id: 7, method: "tools/list" }), {
      endpoint: "https://meme.humza.website/api/v1/mcp",
      fetchImpl,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: {
        code: -32600,
        message: "Invalid Request: expected JSON-RPC 2.0",
      },
    });
  });

  it("formats network failures gracefully and never leaks secrets", async () => {
    const secret = "meme_super_secret_token_42";
    const fetchImpl = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED using ${secret}`);
    });

    const res = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        apiKey: secret,
        fetchImpl,
      }
    );

    expect(res.jsonrpc).toBe("2.0");
    expect(res.id).toBe(2);
    expect(res.error.code).toBe(-32000);
    expect(res.error.data).toEqual({ retryable: true });
    expect(JSON.stringify(res)).not.toContain(secret);
    expect(res.error.message).toContain("[REDACTED]");
  });

  it("preserves upstream JSON-RPC errors on non-2xx responses and redacts secrets", async () => {
    const secret = "meme_upstream_leak_test";
    const fetchImpl = vi.fn(async () =>
      makeResponse(
        {
          jsonrpc: "2.0",
          id: 9,
          error: { code: -32001, message: `Unauthorized key ${secret}` },
        },
        { status: 401 }
      )
    );

    const res = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "create_meme" } }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        apiKey: secret,
        fetchImpl,
      }
    );

    expect(res.id).toBe(9);
    expect(res.error.code).toBe(-32001);
    expect(res.error.message).not.toContain(secret);
    expect(res.error.message).toContain("[REDACTED]");
  });

  it("formats non-JSON non-2xx HTTP responses and 2xx invalid JSON cleanly", async () => {
    const rateLimited = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        fetchImpl: vi.fn(async () => makeResponse("Too many requests", { status: 429 })),
      }
    );
    expect(rateLimited).toEqual({
      jsonrpc: "2.0",
      id: 3,
      error: {
        code: -32000,
        message: "Upstream MCP returned HTTP 429",
        data: { status: 429, retryable: true },
      },
    });

    const badJson = await handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list" }),
      {
        endpoint: "https://meme.humza.website/api/v1/mcp",
        fetchImpl: vi.fn(async () => makeResponse("<html>oops</html>", { status: 200 })),
      }
    );
    expect(badJson).toEqual({
      jsonrpc: "2.0",
      id: 4,
      error: {
        code: -32603,
        message: "Upstream MCP returned invalid JSON",
        data: { status: 200 },
      },
    });
  });
});

describe("meme-mcp stdio proxy framing", () => {
  it("frames newline-delimited JSON-RPC messages in order and skips notifications", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const errorOutput = new PassThrough();
    const getOutput = collectStream(output);
    const getErrors = collectStream(errorOutput);

    const fetchImpl = vi.fn(async (_url, init) => {
      const payload = JSON.parse(init.body);
      if (payload.method === "initialize") {
        await new Promise((r) => setTimeout(r, 15));
        return makeResponse({
          jsonrpc: "2.0",
          id: payload.id,
          result: { protocolVersion: "2025-03-26" },
        });
      }
      if (payload.method === "notifications/initialized") {
        return makeResponse("", { status: 204 });
      }
      return makeResponse({
        jsonrpc: "2.0",
        id: payload.id,
        result: { tools: [] },
      });
    });

    const runPromise = startStdioProxy({
      input,
      output,
      errorOutput,
      baseUrl: "https://proxy.test",
      fetchImpl,
    });

    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" })}\n`);
    input.write("\n");
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
    input.write("{broken\n");
    input.end();

    await runPromise;

    const rawOut = getOutput();
    expect(rawOut.endsWith("\n")).toBe(true);
    const lines = rawOut.trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0])).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "2025-03-26" },
    });
    expect(JSON.parse(lines[1])).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: { tools: [] },
    });
    expect(JSON.parse(lines[2]).error.code).toBe(-32700);
    expect(getErrors()).toBe("");
  });
});
