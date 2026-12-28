#!/usr/bin/env node
/**
 * Zero-dependency CLI tool for the Humza Meme API.
 * PRJ-4815 / PRJ-4816
 */

import { pathToFileURL } from "node:url";

export const DEFAULT_BASE_URL = "https://meme.humza.website";

export const USAGE = `Usage: meme-cli <command> [options]

Commands:
  help                                    Show this help message
  health                                  Check API health status
  templates [--q=...] [--category=...]    List meme templates
  check-caption <text>                    Check a caption against account rules
  estimate <kind> [count]                 Estimate AI generation cost (default count: 1)
  mcp-tools                               List available MCP tools

Global options:
  --base-url=<url>    Override API base URL (default: $MEME_BASE_URL or ${DEFAULT_BASE_URL})
  --api-key=<key>     Bearer API key (default: $MEME_API_KEY)
  -h, --help          Show this help message
`;

const VALUE_FLAGS = new Set(["q", "category", "account", "base-url", "api-key"]);

/**
 * Parse CLI argv into { command, args, flags }.
 * @param {string[]} argv
 * @returns {{ command: string, args: string[], flags: Record<string, string | boolean> }}
 */
export function parseArgs(argv = []) {
  const positionals = [];
  /** @type {Record<string, string | boolean>} */
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];

    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token === "-h" || token === "--help") {
      flags.help = true;
      continue;
    }

    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eqIndex = body.indexOf("=");
      if (eqIndex !== -1) {
        const key = body.slice(0, eqIndex);
        const value = body.slice(eqIndex + 1);
        flags[key] = value;
      } else if (VALUE_FLAGS.has(body) && i + 1 < argv.length) {
        flags[body] = argv[i + 1];
        i += 1;
      } else {
        flags[body] = true;
      }
      continue;
    }

    positionals.push(token);
  }

  if (flags.help || positionals.length === 0) {
    return { command: "help", args: [], flags };
  }

  const [command, ...args] = positionals;
  return { command, args, flags };
}

function createWriter(stdout) {
  if (typeof stdout === "function") {
    return stdout;
  }
  if (stdout && typeof stdout.write === "function") {
    return (text) => stdout.write(text);
  }
  return (text) => process.stdout.write(text);
}

async function parseResponseBody(res) {
  if (res && typeof res.json === "function") {
    const contentType = res.headers?.get?.("content-type") ?? "";
    if (!contentType || contentType.toLowerCase().includes("json")) {
      try {
        return await res.json();
      } catch {
        // Fall back to text parsing below if available.
      }
    }
  }
  if (res && typeof res.text === "function") {
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return null;
}

/**
 * Execute the CLI with injectable dependencies for testing.
 * @param {string[]} argv
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   baseUrl?: string,
 *   apiKey?: string,
 *   stdout?: ((text: string) => void) | { write: (text: string) => void }
 * }} [options]
 * @returns {Promise<number>} Exit code (0 on success, non-zero on failure)
 */
export async function runCli(argv = [], options = {}) {
  const { command, args, flags } = parseArgs(argv);
  const write = createWriter(options.stdout);

  if (command === "help") {
    write(USAGE);
    return 0;
  }

  const resolvedBaseUrl = String(
    options.baseUrl ??
      (typeof flags["base-url"] === "string" ? flags["base-url"] : undefined) ??
      process.env.MEME_BASE_URL ??
      DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

  const resolvedApiKey =
    options.apiKey ??
    (typeof flags["api-key"] === "string" ? flags["api-key"] : undefined) ??
    process.env.MEME_API_KEY;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    write(`${JSON.stringify({ ok: false, error: "No fetch implementation available." })}\n`);
    return 1;
  }

  async function apiRequest(path, init = {}) {
    /** @type {Record<string, string>} */
    const headers = {
      Accept: "application/json",
      ...(init.headers ?? {}),
    };
    if (resolvedApiKey) {
      headers.Authorization = `Bearer ${resolvedApiKey}`;
    }
    if (init.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetchImpl(`${resolvedBaseUrl}${path}`, {
      ...init,
      headers,
    });
    const body = await parseResponseBody(res);
    if (!res.ok) {
      write(
        `${JSON.stringify({ ok: false, status: res.status, error: body ?? `HTTP ${res.status}` }, null, 2)}\n`
      );
      return { ok: false, exitCode: 1 };
    }
    write(`${JSON.stringify(body, null, 2)}\n`);
    return { ok: true, exitCode: 0 };
  }

  switch (command) {
    case "health": {
      const result = await apiRequest("/api/v1/health", { method: "GET" });
      return result.exitCode;
    }

    case "templates": {
      const params = new URLSearchParams();
      if (typeof flags.q === "string" && flags.q.length > 0) {
        params.set("q", flags.q);
      }
      if (typeof flags.category === "string" && flags.category.length > 0) {
        params.set("category", flags.category);
      }
      const qs = params.toString();
      const result = await apiRequest(`/api/v1/templates${qs ? `?${qs}` : ""}`, {
        method: "GET",
      });
      return result.exitCode;
    }

    case "check-caption": {
      const caption = args.join(" ").trim();
      if (!caption) {
        write(`${JSON.stringify({ ok: false, error: "Usage: meme-cli check-caption <text>" })}\n`);
        return 1;
      }
      /** @type {Record<string, string>} */
      const payload = { caption };
      if (typeof flags.account === "string" && flags.account.length > 0) {
        payload.account = flags.account;
      }
      const result = await apiRequest("/api/v1/captions/check", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return result.exitCode;
    }

    case "estimate": {
      const kind = args[0];
      if (!kind) {
        write(`${JSON.stringify({ ok: false, error: "Usage: meme-cli estimate <kind> [count]" })}\n`);
        return 1;
      }
      let count = 1;
      if (args[1] !== undefined) {
        const parsed = Number(args[1]);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          write(`${JSON.stringify({ ok: false, error: `Invalid count: ${args[1]}` })}\n`);
          return 1;
        }
        count = parsed;
      }
      const result = await apiRequest("/api/v1/ai/estimate", {
        method: "POST",
        body: JSON.stringify({ kind, count }),
      });
      return result.exitCode;
    }

    case "mcp-tools": {
      const result = await apiRequest("/api/v1/mcp/tools", { method: "GET" });
      return result.exitCode;
    }

    default: {
      write(
        `${JSON.stringify({ ok: false, error: `Unknown command: ${command}` })}\n${USAGE}`
      );
      return 1;
    }
  }
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    }
  );
}
