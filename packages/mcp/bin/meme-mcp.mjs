#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP JSON-RPC 2.0 proxy for meme.humza.website.
 * Forwards newline-delimited JSON-RPC messages over stdin/stdout to
 * `${MEME_API_BASE_URL || "https://meme.humza.website"}/api/v1/mcp`.
 *
 * Security:
 * - Attaches `Authorization: Bearer ${MEME_API_KEY}` only when MEME_API_KEY is set.
 * - Never logs or emits API keys or Authorization headers.
 */

import readline from "node:readline";
import { pathToFileURL } from "node:url";

export const DEFAULT_API_BASE_URL = "https://meme.humza.website";
export const MCP_ENDPOINT_PATH = "/api/v1/mcp";

/**
 * Resolve the target MCP HTTP endpoint from env/config.
 * @param {string | undefined} baseUrl
 * @returns {string}
 */
export function resolveEndpoint(baseUrl) {
  const raw = (baseUrl ?? "").trim() || DEFAULT_API_BASE_URL;
  return `${raw.replace(/\/+$/, "")}${MCP_ENDPOINT_PATH}`;
}

/**
 * Redact known API key values and `meme_*` tokens from diagnostic strings.
 * @param {unknown} input
 * @param {string | undefined} apiKey
 * @returns {string}
 */
export function redactSecret(input, apiKey) {
  let text = input instanceof Error ? input.message : String(input ?? "");
  const trimmedKey = (apiKey ?? "").trim();
  if (trimmedKey) {
    text = text.split(trimmedKey).join("[REDACTED]");
  }
  return text.replace(/meme_[A-Za-z0-9_-]{6,}/g, "meme_[REDACTED]");
}

/**
 * Build HTTP headers for forwarding MCP requests.
 * Only attaches Authorization when a non-empty apiKey is supplied.
 * @param {string | undefined} apiKey
 * @returns {Record<string, string>}
 */
export function buildHeaders(apiKey) {
  /** @type {Record<string, string>} */
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const trimmedKey = (apiKey ?? "").trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }
  return headers;
}

/**
 * Build a JSON-RPC 2.0 error response envelope.
 * @param {string | number | null} id
 * @param {number} code
 * @param {string} message
 * @param {Record<string, unknown>} [data]
 */
export function formatJsonRpcError(id, code, message, data) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function isValidJsonRpcRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return value.jsonrpc === "2.0" && typeof value.method === "string" && value.method.length > 0;
}

function isNotification(message) {
  return !Object.prototype.hasOwnProperty.call(message, "id") || message.id === undefined;
}

/**
 * Forward a single parsed JSON-RPC 2.0 request to the upstream HTTP MCP server.
 * Returns null for notifications that should not produce a stdout response.
 *
 * @param {Record<string, unknown>} message
 * @param {{
 *   endpoint: string,
 *   apiKey?: string,
 *   fetchImpl?: typeof fetch,
 * }} options
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function forwardJsonRpcMessage(message, options) {
  const { endpoint, apiKey, fetchImpl = globalThis.fetch } = options;
  const notification = isNotification(message);
  const requestId = notification ? null : (message.id ?? null);

  if (typeof fetchImpl !== "function") {
    return notification
      ? null
      : formatJsonRpcError(requestId, -32603, "Global fetch is not available in this runtime");
  }

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(message),
    });
  } catch (err) {
    if (notification) {
      return null;
    }
    const safeDetail = redactSecret(err, apiKey);
    return formatJsonRpcError(
      requestId,
      -32000,
      `Upstream MCP request failed: ${safeDetail}`,
      { retryable: true }
    );
  }

  if (notification && response.ok) {
    return null;
  }

  const rawText = await response.text().catch(() => "");
  let parsed = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (notification) {
      return null;
    }
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      parsed.jsonrpc === "2.0" &&
      parsed.error &&
      typeof parsed.error === "object"
    ) {
      return {
        ...parsed,
        id: parsed.id ?? requestId,
        error: {
          ...parsed.error,
          message: redactSecret(parsed.error.message ?? `Upstream HTTP ${response.status}`, apiKey),
        },
      };
    }
    return formatJsonRpcError(
      requestId,
      -32000,
      `Upstream MCP returned HTTP ${response.status}`,
      {
        status: response.status,
        retryable: response.status === 429 || response.status >= 500,
      }
    );
  }

  if (response.status === 204 || rawText.trim().length === 0) {
    return notification
      ? null
      : formatJsonRpcError(requestId, -32603, "Upstream MCP returned an empty response");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return notification
      ? null
      : formatJsonRpcError(requestId, -32603, "Upstream MCP returned invalid JSON", {
          status: response.status,
        });
  }

  if (notification) {
    return null;
  }

  return parsed;
}

/**
 * Process a single newline-delimited stdio line and return a JSON-RPC response object or null.
 *
 * @param {string} line
 * @param {{
 *   endpoint: string,
 *   apiKey?: string,
 *   fetchImpl?: typeof fetch,
 * }} options
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function handleLine(line, options) {
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return formatJsonRpcError(null, -32700, "Parse error: invalid JSON");
  }

  if (!isValidJsonRpcRequest(parsed)) {
    const maybeId =
      parsed && typeof parsed === "object" && !Array.isArray(parsed) && "id" in parsed
        ? parsed.id
        : null;
    return formatJsonRpcError(maybeId ?? null, -32600, "Invalid Request: expected JSON-RPC 2.0");
  }

  return forwardJsonRpcMessage(parsed, options);
}

/**
 * Start the newline-delimited stdio JSON-RPC proxy loop.
 *
 * @param {{
 *   input?: NodeJS.ReadableStream,
 *   output?: NodeJS.WritableStream,
 *   errorOutput?: NodeJS.WritableStream,
 *   baseUrl?: string,
 *   apiKey?: string,
 *   fetchImpl?: typeof fetch,
 * }} [options]
 * @returns {Promise<void>}
 */
export async function startStdioProxy(options = {}) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const errorOutput = options.errorOutput ?? process.stderr;
  const baseUrl = options.baseUrl ?? process.env.MEME_API_BASE_URL;
  const apiKey = options.apiKey ?? process.env.MEME_API_KEY;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const endpoint = resolveEndpoint(baseUrl);

  const rl = readline.createInterface({
    input,
    crlfDelay: Infinity,
  });

  // Preserve sequential framing order on stdout while handling async upstream calls.
  let queue = Promise.resolve();

  rl.on("line", (line) => {
    queue = queue
      .then(async () => {
        const response = await handleLine(line, { endpoint, apiKey, fetchImpl });
        if (response !== null) {
          output.write(`${JSON.stringify(response)}\n`);
        }
      })
      .catch((err) => {
        errorOutput.write(`meme-mcp error: ${redactSecret(err, apiKey)}\n`);
      });
  });

  await new Promise((resolve) => {
    rl.once("close", resolve);
  });

  await queue;
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startStdioProxy().catch((err) => {
    process.stderr.write(`meme-mcp fatal: ${redactSecret(err, process.env.MEME_API_KEY)}\n`);
    process.exitCode = 1;
  });
}
