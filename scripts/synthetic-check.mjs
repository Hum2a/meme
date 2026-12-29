#!/usr/bin/env node
// Zero-dependency synthetic monitoring probe for meme.humza.website.
// Verifies core human + agent paths and enforces per-check latency budgets.
//
// Usage:
//   node scripts/synthetic-check.mjs
//   node scripts/synthetic-check.mjs https://meme.humza.website
//   node scripts/synthetic-check.mjs https://meme.humza.website --json --oembed-slug=demo
//   node scripts/synthetic-check.mjs --budget-health=400 --timeout-ms=3000
//
// Exits with code 0 when all checks pass within their latency budgets, else 1.

import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_BASE_URL = "https://meme.humza.website";
export const DEFAULT_OEMBED_SLUG = "synthetic-probe";
export const DEFAULT_TIMEOUT_MS = 5000;

export const DEFAULT_LATENCY_BUDGETS_MS = Object.freeze({
  root: 1500,
  health: 500,
  stats: 800,
  openapi: 800,
  llms: 800,
  oembed: 800,
  mcp: 1000,
});

function normalizeBaseUrl(raw) {
  const value = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid base URL: ${raw}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Base URL must use http or https: ${raw}`);
  }
  return value;
}

function parsePositiveNumber(raw, label) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid ${label}: ${raw} (expected positive number)`);
  }
  return n;
}

/**
 * Parse CLI arguments without reading secrets or mutating global state.
 * @param {string[]} argv
 */
export function parseArgs(argv = []) {
  let baseUrl = DEFAULT_BASE_URL;
  let baseUrlSet = false;
  let json = false;
  let oembedSlug = DEFAULT_OEMBED_SLUG;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  /** @type {Record<string, number>} */
  const latencyBudgets = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--help" || arg === "-h") {
      return {
        help: true,
        baseUrl,
        json,
        oembedSlug,
        timeoutMs,
        latencyBudgets,
      };
    } else if (arg.startsWith("--oembed-slug=")) {
      oembedSlug = arg.slice("--oembed-slug=".length).trim() || DEFAULT_OEMBED_SLUG;
    } else if (arg === "--oembed-slug") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--oembed-slug requires a value");
      }
      oembedSlug = next.trim();
      i += 1;
    } else if (arg.startsWith("--timeout-ms=")) {
      timeoutMs = parsePositiveNumber(arg.slice("--timeout-ms=".length), "--timeout-ms");
    } else if (arg === "--timeout-ms") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--timeout-ms requires a value");
      }
      timeoutMs = parsePositiveNumber(next, "--timeout-ms");
      i += 1;
    } else if (arg.startsWith("--budgets=")) {
      const rawJson = arg.slice("--budgets=".length);
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        throw new Error("--budgets must be valid JSON object");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("--budgets must be a JSON object mapping check keys to ms");
      }
      for (const [k, v] of Object.entries(parsed)) {
        if (!(k in DEFAULT_LATENCY_BUDGETS_MS)) {
          throw new Error(`Unknown check key in --budgets: ${k}`);
        }
        latencyBudgets[k] = parsePositiveNumber(v, `--budgets.${k}`);
      }
    } else if (arg.startsWith("--budget-")) {
      const eq = arg.indexOf("=");
      if (eq === -1) {
        const key = arg.slice("--budget-".length);
        const next = argv[i + 1];
        if (!next || next.startsWith("--")) {
          throw new Error(`${arg} requires a numeric ms value`);
        }
        if (!(key in DEFAULT_LATENCY_BUDGETS_MS)) {
          throw new Error(`Unknown budget flag: ${arg}`);
        }
        latencyBudgets[key] = parsePositiveNumber(next, arg);
        i += 1;
      } else {
        const key = arg.slice("--budget-".length, eq);
        const val = arg.slice(eq + 1);
        if (!(key in DEFAULT_LATENCY_BUDGETS_MS)) {
          throw new Error(`Unknown budget flag: --budget-${key}`);
        }
        latencyBudgets[key] = parsePositiveNumber(val, `--budget-${key}`);
      }
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (!baseUrlSet) {
      baseUrl = arg;
      baseUrlSet = true;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  return {
    help: false,
    baseUrl: normalizeBaseUrl(baseUrl),
    json,
    oembedSlug,
    timeoutMs,
    latencyBudgets,
  };
}

/**
 * Build the 7 synthetic check definitions for a normalized base URL.
 * @param {string} baseUrl
 * @param {{ oembedSlug?: string, latencyBudgets?: Record<string, number> }} [options]
 */
export function buildChecks(baseUrl, options = {}) {
  const origin = normalizeBaseUrl(baseUrl);
  const slug = (options.oembedSlug || DEFAULT_OEMBED_SLUG).replace(/[^a-zA-Z0-9_-]/g, "") || DEFAULT_OEMBED_SLUG;
  const budgets = {
    ...DEFAULT_LATENCY_BUDGETS_MS,
    ...(options.latencyBudgets ?? {}),
  };
  const oembedTarget = `${origin}/m/${encodeURIComponent(slug)}`;
  const oembedPath = `/api/v1/oembed?url=${encodeURIComponent(oembedTarget)}`;

  return [
    {
      key: "root",
      name: "GET /",
      method: "GET",
      path: "/",
      budgetMs: budgets.root,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        return `HTTP ${res.status}`;
      },
    },
    {
      key: "health",
      name: "GET /api/v1/health",
      method: "GET",
      path: "/api/v1/health",
      budgetMs: budgets.health,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const j = await res.json();
        if (!j?.ok || !j?.bindings?.d1 || !j?.bindings?.r2 || !j?.bindings?.assets) {
          throw new Error(`unexpected payload: ${JSON.stringify(j)}`);
        }
        return `d1=${j.bindings.d1} r2=${j.bindings.r2} assets=${j.bindings.assets}`;
      },
    },
    {
      key: "stats",
      name: "GET /api/v1/stats",
      method: "GET",
      path: "/api/v1/stats",
      budgetMs: budgets.stats,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const j = await res.json();
        if (
          typeof j?.templates !== "number" ||
          j.templates < 1 ||
          typeof j?.mcpTools !== "number" ||
          j.mcpTools < 1 ||
          typeof j?.defaultAiSpendCapUsd !== "number" ||
          !Number.isFinite(j.defaultAiSpendCapUsd)
        ) {
          throw new Error(`unexpected payload: ${JSON.stringify(j)}`);
        }
        return `templates=${j.templates} mcpTools=${j.mcpTools} cap=$${j.defaultAiSpendCapUsd}`;
      },
    },
    {
      key: "openapi",
      name: "GET /api/v1/openapi.json",
      method: "GET",
      path: "/api/v1/openapi.json",
      budgetMs: budgets.openapi,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const j = await res.json();
        if (typeof j?.openapi !== "string" || !j.openapi.startsWith("3.")) {
          throw new Error("missing openapi 3.x");
        }
        return `openapi=${j.openapi}`;
      },
    },
    {
      key: "llms",
      name: "GET /llms.txt",
      method: "GET",
      path: "/llms.txt",
      budgetMs: budgets.llms,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        if (!text.includes("/api/v1/mcp")) {
          throw new Error("missing MCP URL");
        }
        return "contains /api/v1/mcp";
      },
    },
    {
      key: "oembed",
      name: "GET /api/v1/oembed",
      method: "GET",
      path: oembedPath,
      budgetMs: budgets.oembed,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const j = await res.json();
        if (
          j?.version !== "1.0" ||
          typeof j?.type !== "string" ||
          !j?.provider_name ||
          typeof j?.html !== "string" ||
          !j.html.includes("<iframe")
        ) {
          throw new Error(`unexpected oembed payload: ${JSON.stringify(j)}`);
        }
        return `v${j.version} ${j.type} ${j.width}x${j.height}`;
      },
    },
    {
      key: "mcp",
      name: "POST /api/v1/mcp (tools/list)",
      method: "POST",
      path: "/api/v1/mcp",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      budgetMs: budgets.mcp,
      validate: async (res) => {
        if (res.status !== 200) {
          throw new Error(`HTTP ${res.status}`);
        }
        const j = await res.json();
        const count = Array.isArray(j?.result?.tools) ? j.result.tools.length : 0;
        if (count < 5) {
          throw new Error(`only ${count} tools`);
        }
        return `${count} tools`;
      },
    },
  ];
}

function roundMs(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Execute all synthetic checks against `baseUrl` and return a structured report.
 * @param {{
 *   baseUrl?: string,
 *   oembedSlug?: string,
 *   timeoutMs?: number,
 *   latencyBudgets?: Record<string, number>,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 * }} [options]
 */
export async function runSyntheticChecks(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());

  if (typeof fetchImpl !== "function") {
    throw new Error("fetch implementation is not available");
  }

  const checks = buildChecks(baseUrl, {
    oembedSlug: options.oembedSlug,
    latencyBudgets: options.latencyBudgets,
  });

  const results = [];
  let totalLatencyMs = 0;

  for (const check of checks) {
    const start = now();
    const url = `${baseUrl}${check.path}`;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let status = null;
    let detail = "";
    let error = null;

    try {
      /** @type {RequestInit} */
      const init = { method: check.method };
      if (check.headers) init.headers = check.headers;
      if (check.body !== undefined) init.body = check.body;
      if (controller) init.signal = controller.signal;

      const res = await fetchImpl(url, init);
      status = res.status;
      detail = await check.validate(res);
    } catch (err) {
      if (err && typeof err === "object" && err.name === "AbortError") {
        error = `timeout after ${timeoutMs}ms`;
      } else {
        error = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (timer !== null) clearTimeout(timer);
    }

    const latencyMs = roundMs(Math.max(0, now() - start));
    totalLatencyMs += latencyMs;

    if (!error && latencyMs > check.budgetMs) {
      error = `latency ${latencyMs}ms exceeded budget ${check.budgetMs}ms`;
    }

    results.push({
      key: check.key,
      name: check.name,
      method: check.method,
      path: check.path,
      ok: error === null,
      status,
      latencyMs,
      budgetMs: check.budgetMs,
      detail: error === null ? detail : "",
      error,
    });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;

  return {
    baseUrl,
    timestamp: new Date().toISOString(),
    ok: failed === 0,
    total: results.length,
    passed,
    failed,
    totalLatencyMs: roundMs(totalLatencyMs),
    results,
  };
}

/**
 * Format a synthetic check report as readable text lines.
 * @param {Awaited<ReturnType<typeof runSyntheticChecks>>} report
 */
export function formatReport(report) {
  const lines = [];
  for (const r of report.results) {
    const tag = r.ok ? "PASS" : "FAIL";
    const timing = `${r.latencyMs}ms / ${r.budgetMs}ms`;
    const suffix = r.ok ? (r.detail ? ` — ${r.detail}` : "") : ` — ${r.error}`;
    lines.push(`${tag}  ${r.name} (${timing})${suffix}`);
  }
  lines.push(
    `Summary: ${report.passed}/${report.total} passed, ${report.failed} failed (${report.totalLatencyMs}ms total) [${report.baseUrl}]`
  );
  return lines.join("\n");
}

function usageText() {
  return [
    "Usage: node scripts/synthetic-check.mjs [baseUrl] [options]",
    "",
    "Options:",
    "  --json                   Output structured JSON report",
    "  --oembed-slug=<slug>     Slug used for /api/v1/oembed check (default: synthetic-probe)",
    "  --timeout-ms=<ms>        Per-request abort timeout in ms (default: 5000)",
    "  --budget-<key>=<ms>      Override latency budget for one check",
    "                           Keys: root, health, stats, openapi, llms, oembed, mcp",
    "  --budgets=<json>         JSON object overriding multiple per-check budgets",
    "  -h, --help               Show this help text",
  ].join("\n");
}

/**
 * CLI entry point returning process exit code (0 on pass, 1 on failure).
 * @param {string[]} [argv]
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   stdout?: (text: string) => void,
 *   stderr?: (text: string) => void,
 * }} [io]
 */
export async function main(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout ?? ((line) => console.log(line));
  const stderr = io.stderr ?? ((line) => console.error(line));

  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    stderr(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    stderr(usageText());
    return 1;
  }

  if (parsed.help) {
    stdout(usageText());
    return 0;
  }

  const report = await runSyntheticChecks({
    baseUrl: parsed.baseUrl,
    oembedSlug: parsed.oembedSlug,
    timeoutMs: parsed.timeoutMs,
    latencyBudgets: parsed.latencyBudgets,
    fetchImpl: io.fetchImpl,
    now: io.now,
  });

  if (parsed.json) {
    stdout(JSON.stringify(report, null, 2));
  } else {
    const out = formatReport(report);
    if (report.ok) {
      stdout(out);
    } else {
      stderr(out);
    }
  }

  return report.ok ? 0 : 1;
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectRun) {
  const code = await main();
  process.exit(code);
}
