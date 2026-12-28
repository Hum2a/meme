import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, parseArgs, runCli } from "./meme-cli.mjs";

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function captureStdout() {
  const chunks = [];
  return {
    chunks,
    write: (text) => chunks.push(text),
    text: () => chunks.join(""),
    json: () => JSON.parse(chunks.join("")),
  };
}

describe("parseArgs", () => {
  it("defaults to help when argv is empty", () => {
    expect(parseArgs([])).toEqual({ command: "help", args: [], flags: {} });
  });

  it("handles -h and --help flags", () => {
    expect(parseArgs(["health", "--help"]).command).toBe("help");
    expect(parseArgs(["-h"]).command).toBe("help");
  });

  it("parses --key=value and --key value flags with positional args", () => {
    expect(parseArgs(["templates", "--q=drake", "--category", "classic"])).toEqual({
      command: "templates",
      args: [],
      flags: { q: "drake", category: "classic" },
    });
  });

  it("parses boolean flags and command arguments", () => {
    expect(parseArgs(["estimate", "ai-caption", "3", "--raw"])).toEqual({
      command: "estimate",
      args: ["ai-caption", "3"],
      flags: { raw: true },
    });
  });
});

describe("runCli", () => {
  it("prints usage for help command without calling fetch", async () => {
    const fetchImpl = vi.fn();
    const out = captureStdout();

    const code = await runCli(["help"], { fetchImpl, stdout: out.write });

    expect(code).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(out.text()).toContain("Usage: meme-cli <command>");
    expect(out.text()).toContain("check-caption");
    expect(out.text()).toContain("mcp-tools");
  });

  it("calls GET /api/v1/health with optional Authorization header", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ ok: true, service: "meme-api", version: "0.1.0" })
    );
    const out = captureStdout();

    const code = await runCli(["health"], {
      fetchImpl,
      baseUrl: "https://example.test/",
      apiKey: "secret-key",
      stdout: out.write,
    });

    expect(code).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://example.test/api/v1/health");
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer secret-key");
    expect(out.json()).toEqual({ ok: true, service: "meme-api", version: "0.1.0" });
  });

  it("passes q and category query params to GET /api/v1/templates", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ templates: [{ id: "drake" }], total: 1 })
    );
    const out = captureStdout();

    const code = await runCli(["templates", "--q=distracted", "--category=reaction"], {
      fetchImpl,
      stdout: out.write,
    });

    expect(code).toBe(0);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${DEFAULT_BASE_URL}/api/v1/templates?q=distracted&category=reaction`);
    expect(init.method).toBe("GET");
    expect(out.json()).toEqual({ templates: [{ id: "drake" }], total: 1 });
  });

  it("calls POST /api/v1/captions/check for check-caption", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ ok: true, characterCount: 18, issues: [] })
    );
    const out = captureStdout();

    const code = await runCli(["check-caption", "Ship it on Friday!"], {
      fetchImpl,
      baseUrl: "https://meme.humza.website",
      stdout: out.write,
    });

    expect(code).toBe(0);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://meme.humza.website/api/v1/captions/check");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ caption: "Ship it on Friday!" });
    expect(out.json()).toEqual({ ok: true, characterCount: 18, issues: [] });
  });

  it("calls POST /api/v1/ai/estimate with default and explicit count", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ kind: "ai-image-draft", count: 4, estimatedCostUsd: 0.08 })
    );
    const out = captureStdout();

    const code = await runCli(["estimate", "ai-image-draft", "4"], {
      fetchImpl,
      stdout: out.write,
    });

    expect(code).toBe(0);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${DEFAULT_BASE_URL}/api/v1/ai/estimate`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ kind: "ai-image-draft", count: 4 });
    expect(out.json()).toEqual({ kind: "ai-image-draft", count: 4, estimatedCostUsd: 0.08 });
  });

  it("calls GET /api/v1/mcp/tools for mcp-tools", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ server: "meme-api", tools: [{ name: "create_meme" }] })
    );
    const out = captureStdout();

    const code = await runCli(["mcp-tools"], { fetchImpl, stdout: out.write });

    expect(code).toBe(0);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${DEFAULT_BASE_URL}/api/v1/mcp/tools`);
    expect(init.method).toBe("GET");
    expect(out.json().tools).toHaveLength(1);
  });

  it("returns exit code 1 on non-2xx API responses", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse({ error: "Unauthorized" }, 401)
    );
    const out = captureStdout();

    const code = await runCli(["health"], { fetchImpl, stdout: out.write });

    expect(code).toBe(1);
    expect(out.json()).toEqual({
      ok: false,
      status: 401,
      error: { error: "Unauthorized" },
    });
  });
});
