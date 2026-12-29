import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_BASE_URL,
  DEFAULT_LATENCY_BUDGETS_MS,
  DEFAULT_OEMBED_SLUG,
  DEFAULT_TIMEOUT_MS,
  buildChecks,
  formatReport,
  main,
  parseArgs,
  runSyntheticChecks,
} from "../../scripts/synthetic-check.mjs";

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function makeTextResponse(text, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "text/plain; charset=utf-8" }),
    json: async () => {
      throw new Error("not json");
    },
    text: async () => text,
  };
}

function createClock(elapsedByCall = []) {
  let current = 0;
  let callIndex = 0;
  // Each check calls now() twice: start and end.
  return () => {
    const isEnd = callIndex % 2 === 1;
    if (isEnd) {
      const checkIdx = Math.floor(callIndex / 2);
      const delta = elapsedByCall[checkIdx] ?? 25;
      current += delta;
    }
    callIndex += 1;
    return current;
  };
}

function createHealthyFetch(overrides = {}) {
  return vi.fn(async (url, init = {}) => {
    const parsed = new URL(String(url));
    const routeKey = `${init.method ?? "GET"} ${parsed.pathname}`;
    if (routeKey in overrides) {
      const handler = overrides[routeKey];
      return typeof handler === "function" ? handler(url, init) : handler;
    }

    switch (routeKey) {
      case "GET /":
        return makeTextResponse("<!doctype html><html><body>meme</body></html>", 200);
      case "GET /api/v1/health":
        return makeJsonResponse({
          ok: true,
          service: "meme",
          bindings: { d1: true, r2: true, assets: true },
        });
      case "GET /api/v1/stats":
        return makeJsonResponse({
          templates: 24,
          mcpTools: 17,
          savedMemes: 12,
          users: 3,
          defaultAiSpendCapUsd: 0,
        });
      case "GET /api/v1/openapi.json":
        return makeJsonResponse({
          openapi: "3.1.0",
          info: { title: "meme.humza.website API" },
        });
      case "GET /llms.txt":
        return makeTextResponse(
          "# meme.humza.website\n- MCP Endpoint: https://meme.humza.website/api/v1/mcp\n",
          200
        );
      case "GET /api/v1/oembed":
        return makeJsonResponse({
          version: "1.0",
          type: "rich",
          title: "Meme synthetic-probe — meme.humza.website",
          provider_name: "meme.humza.website",
          provider_url: "https://meme.humza.website",
          width: 1080,
          height: 1080,
          html: '<iframe src="https://meme.humza.website/m/synthetic-probe?embed=1" width="1080" height="1080"></iframe>',
        });
      case "POST /api/v1/mcp":
        return makeJsonResponse({
          jsonrpc: "2.0",
          id: 1,
          result: {
            tools: [
              { name: "list_templates" },
              { name: "create_meme" },
              { name: "get_meme" },
              { name: "validate_meme_document" },
              { name: "check_caption_safety" },
            ],
          },
        });
      default:
        return makeJsonResponse({ error: "unexpected_route", routeKey }, 404);
    }
  });
}

describe("scripts/synthetic-check.mjs", () => {
  it("parses default and custom CLI arguments", () => {
    expect(parseArgs([])).toEqual({
      help: false,
      baseUrl: DEFAULT_BASE_URL,
      json: false,
      oembedSlug: DEFAULT_OEMBED_SLUG,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      latencyBudgets: {},
    });

    expect(
      parseArgs([
        "https://staging.meme.humza.website/",
        "--json",
        "--oembed-slug=smoke-1",
        "--timeout-ms=2500",
        "--budget-health=200",
        "--budget-mcp",
        "750",
        '--budgets={"stats":300}',
      ])
    ).toEqual({
      help: false,
      baseUrl: "https://staging.meme.humza.website",
      json: true,
      oembedSlug: "smoke-1",
      timeoutMs: 2500,
      latencyBudgets: {
        health: 200,
        mcp: 750,
        stats: 300,
      },
    });
  });

  it("rejects invalid CLI flags and budget values", () => {
    expect(() => parseArgs(["--unknown"])).toThrow(/Unknown flag/);
    expect(() => parseArgs(["--budget-nope=100"])).toThrow(/Unknown budget flag/);
    expect(() => parseArgs(["--budget-health=0"])).toThrow(/positive number/);
    expect(() => parseArgs(["--timeout-ms=-1"])).toThrow(/positive number/);
    expect(() => parseArgs(['--budgets={"unknown":10}'])).toThrow(/Unknown check key/);
    expect(() => parseArgs(["ftp://meme.humza.website"])).toThrow(/http or https/);
  });

  it("passes all 7 synthetic checks when responses and latencies meet budgets", async () => {
    const fetchImpl = createHealthyFetch();
    const report = await runSyntheticChecks({
      baseUrl: "https://meme.humza.website/",
      fetchImpl,
      now: createClock([80, 40, 60, 70, 50, 65, 110]),
    });

    expect(report.ok).toBe(true);
    expect(report.total).toBe(7);
    expect(report.passed).toBe(7);
    expect(report.failed).toBe(0);
    expect(report.totalLatencyMs).toBe(475);
    expect(report.results.map((r) => r.key)).toEqual([
      "root",
      "health",
      "stats",
      "openapi",
      "llms",
      "oembed",
      "mcp",
    ]);

    expect(fetchImpl).toHaveBeenCalledTimes(7);

    const oembedCall = fetchImpl.mock.calls.find(([url]) =>
      String(url).includes("/api/v1/oembed")
    );
    expect(oembedCall?.[0]).toBe(
      `https://meme.humza.website/api/v1/oembed?url=${encodeURIComponent(
        `https://meme.humza.website/m/${DEFAULT_OEMBED_SLUG}`
      )}`
    );

    const mcpCall = fetchImpl.mock.calls.find(([url]) =>
      String(url).endsWith("/api/v1/mcp")
    );
    expect(mcpCall?.[1]?.method).toBe("POST");
    expect(JSON.parse(mcpCall?.[1]?.body)).toEqual({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });

    const formatted = formatReport(report);
    expect(formatted).toContain("Summary: 7/7 passed, 0 failed");
    expect(formatted).toContain("GET /api/v1/oembed");
  });

  it("fails when any endpoint returns a non-200 status or invalid payload", async () => {
    const cases = [
      {
        key: "root",
        override: { "GET /": makeTextResponse("error", 503) },
        pattern: /HTTP 503/,
      },
      {
        key: "health",
        override: {
          "GET /api/v1/health": makeJsonResponse({
            ok: true,
            bindings: { d1: true, r2: false, assets: true },
          }),
        },
        pattern: /unexpected payload/,
      },
      {
        key: "stats",
        override: {
          "GET /api/v1/stats": makeJsonResponse({
            templates: 0,
            mcpTools: 17,
            defaultAiSpendCapUsd: 0,
          }),
        },
        pattern: /unexpected payload/,
      },
      {
        key: "openapi",
        override: {
          "GET /api/v1/openapi.json": makeJsonResponse({ openapi: "2.0" }),
        },
        pattern: /missing openapi 3\.x/,
      },
      {
        key: "llms",
        override: {
          "GET /llms.txt": makeTextResponse("# meme.humza.website\nno mcp here", 200),
        },
        pattern: /missing MCP URL/,
      },
      {
        key: "oembed",
        override: {
          "GET /api/v1/oembed": makeJsonResponse({
            version: "1.0",
            type: "rich",
            provider_name: "meme.humza.website",
            html: "<div>not iframe</div>",
          }),
        },
        pattern: /unexpected oembed payload/,
      },
      {
        key: "mcp",
        override: {
          "POST /api/v1/mcp": makeJsonResponse({
            jsonrpc: "2.0",
            id: 1,
            result: { tools: [{ name: "only_one" }] },
          }),
        },
        pattern: /only 1 tools/,
      },
    ];

    for (const tc of cases) {
      const report = await runSyntheticChecks({
        fetchImpl: createHealthyFetch(tc.override),
        now: createClock(),
      });
      expect(report.ok).toBe(false);
      expect(report.failed).toBe(1);
      const target = report.results.find((r) => r.key === tc.key);
      expect(target?.ok).toBe(false);
      expect(target?.error).toMatch(tc.pattern);
    }
  });

  it("enforces exact per-check latency budgets and supports overrides", async () => {
    // Exactly at default health budget passes
    const atBudget = await runSyntheticChecks({
      fetchImpl: createHealthyFetch(),
      now: createClock([
        DEFAULT_LATENCY_BUDGETS_MS.root,
        DEFAULT_LATENCY_BUDGETS_MS.health,
        10,
        10,
        10,
        10,
        10,
      ]),
    });
    expect(atBudget.ok).toBe(true);

    // 1ms over default health budget fails
    const overDefault = await runSyntheticChecks({
      fetchImpl: createHealthyFetch(),
      now: createClock([10, DEFAULT_LATENCY_BUDGETS_MS.health + 1, 10, 10, 10, 10, 10]),
    });
    expect(overDefault.ok).toBe(false);
    expect(overDefault.failed).toBe(1);
    const health = overDefault.results.find((r) => r.key === "health");
    expect(health?.error).toMatch(/exceeded budget 500ms/);

    // Custom tight override fails mcp only
    const overOverride = await runSyntheticChecks({
      fetchImpl: createHealthyFetch(),
      latencyBudgets: { mcp: 100 },
      now: createClock([10, 10, 10, 10, 10, 10, 150]),
    });
    expect(overOverride.ok).toBe(false);
    const mcp = overOverride.results.find((r) => r.key === "mcp");
    expect(mcp?.budgetMs).toBe(100);
    expect(mcp?.error).toMatch(/latency 150ms exceeded budget 100ms/);
  });

  it("handles network errors gracefully and returns exit code 1", async () => {
    const fetchImpl = createHealthyFetch({
      "GET /api/v1/stats": async () => {
        throw new Error("ECONNRESET");
      },
    });
    const out = [];
    const err = [];
    const code = await main(["https://meme.humza.website"], {
      fetchImpl,
      now: createClock(),
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    });

    expect(code).toBe(1);
    expect(out).toHaveLength(0);
    expect(err.join("\n")).toContain("FAIL  GET /api/v1/stats");
    expect(err.join("\n")).toContain("ECONNRESET");
  });

  it("supports --json mode in main() returning exit code 0 on healthy checks", async () => {
    const out = [];
    const err = [];
    const code = await main(["https://meme.humza.website", "--json", "--oembed-slug=ci-1"], {
      fetchImpl: createHealthyFetch(),
      now: createClock([20, 15, 25, 20, 10, 18, 30]),
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    });

    expect(code).toBe(0);
    expect(err).toHaveLength(0);
    const parsed = JSON.parse(out.join("\n"));
    expect(parsed.ok).toBe(true);
    expect(parsed.passed).toBe(7);
    expect(parsed.results.find((r) => r.key === "oembed").path).toContain("ci-1");
  });

  it("exposes sanitized oEmbed URLs from buildChecks()", () => {
    const checks = buildChecks("https://meme.humza.website/", {
      oembedSlug: "my-slug_1",
      latencyBudgets: { oembed: 350 },
    });
    const oembed = checks.find((c) => c.key === "oembed");
    expect(oembed?.budgetMs).toBe(350);
    expect(oembed?.path).toBe(
      `/api/v1/oembed?url=${encodeURIComponent("https://meme.humza.website/m/my-slug_1")}`
    );
  });
});
