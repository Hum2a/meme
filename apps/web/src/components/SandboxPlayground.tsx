import { useId, useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  DEFAULT_AI_SPEND_CAP_USD,
  DEFAULT_LORE_DROPS_ACCOUNT,
  MCP_TOOL_ANNOTATIONS,
  SCHEMA_VERSION,
  STARTER_TEMPLATES,
  checkCaptionSafety,
  estimateAiCost,
  type AiGenerationKind,
} from "@meme/shared";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

/* -------------------------------------------------------------------------- */
/* Sandbox Endpoint Catalog & Pure Helpers (PRJ-4863)                         */
/* -------------------------------------------------------------------------- */

export type SandboxProtocol = "rest" | "mcp";

export type SandboxEndpointId =
  | "rest-health"
  | "rest-templates"
  | "rest-generate-lore"
  | "rest-check-caption"
  | "rest-estimate-ai"
  | "mcp-tools-list"
  | "mcp-generate-caption"
  | "mcp-check-caption-safety"
  | "mcp-estimate-ai-cost"
  | "mcp-validate-meme-document";

export interface SandboxEndpointSpec {
  id: SandboxEndpointId;
  protocol: SandboxProtocol;
  label: string;
  method: "GET" | "POST";
  path: string;
  mcpTool?: keyof typeof MCP_TOOL_ANNOTATIONS | "tools/list";
  description: string;
  costUsd: 0;
  supportsTemplate: boolean;
  supportsLines: boolean;
  supportsCaption: boolean;
  supportsAiKind: boolean;
  supportsAuthPreview: boolean;
}

export const SANDBOX_BASE_URL = "https://meme.humza.website" as const;
export const SANDBOX_AUTH_PLACEHOLDER = "<YOUR_API_KEY>" as const;

export const SANDBOX_ENDPOINTS: readonly SandboxEndpointSpec[] = [
  {
    id: "rest-health",
    protocol: "rest",
    label: "GET /api/v1/health",
    method: "GET",
    path: "/api/v1/health",
    description: "Check Worker health and D1/R2/Assets binding status ($0).",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: false,
    supportsAiKind: false,
    supportsAuthPreview: false,
  },
  {
    id: "rest-templates",
    protocol: "rest",
    label: "GET /api/v1/templates",
    method: "GET",
    path: "/api/v1/templates",
    description: "List original/CC0 meme templates and normalized layer slots ($0).",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: false,
    supportsAiKind: false,
    supportsAuthPreview: false,
  },
  {
    id: "rest-generate-lore",
    protocol: "rest",
    label: "POST /api/v1/captions/generate-lore",
    method: "POST",
    path: "/api/v1/captions/generate-lore",
    description: "Preview deterministic long-description lore-drop captioning ($0).",
    costUsd: 0,
    supportsTemplate: true,
    supportsLines: true,
    supportsCaption: false,
    supportsAiKind: false,
    supportsAuthPreview: true,
  },
  {
    id: "rest-check-caption",
    protocol: "rest",
    label: "POST /api/v1/captions/check",
    method: "POST",
    path: "/api/v1/captions/check",
    description: "Validate captions against the @unsolicited.lore.drops policy ($0).",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: true,
    supportsAiKind: false,
    supportsAuthPreview: true,
  },
  {
    id: "rest-estimate-ai",
    protocol: "rest",
    label: "POST /api/v1/ai/estimate",
    method: "POST",
    path: "/api/v1/ai/estimate",
    description: "Estimate AI cost before any paid spend ($0 call, $0 default cap).",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: false,
    supportsAiKind: true,
    supportsAuthPreview: true,
  },
  {
    id: "mcp-tools-list",
    protocol: "mcp",
    label: "MCP tools/list",
    method: "POST",
    path: "/api/v1/mcp",
    mcpTool: "tools/list",
    description: "Discover MCP tools and safety annotations via JSON-RPC 2.0 ($0).",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: false,
    supportsAiKind: false,
    supportsAuthPreview: false,
  },
  {
    id: "mcp-generate-caption",
    protocol: "mcp",
    label: "MCP generate_caption",
    method: "POST",
    path: "/api/v1/mcp",
    mcpTool: "generate_caption",
    description: "Preview JSON-RPC call to deterministic $0 caption generation.",
    costUsd: 0,
    supportsTemplate: true,
    supportsLines: true,
    supportsCaption: false,
    supportsAiKind: false,
    supportsAuthPreview: true,
  },
  {
    id: "mcp-check-caption-safety",
    protocol: "mcp",
    label: "MCP check_caption_safety",
    method: "POST",
    path: "/api/v1/mcp",
    mcpTool: "check_caption_safety",
    description: "Preview JSON-RPC call checking length limits and no-personal-names.",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: true,
    supportsAiKind: false,
    supportsAuthPreview: true,
  },
  {
    id: "mcp-estimate-ai-cost",
    protocol: "mcp",
    label: "MCP estimate_ai_cost",
    method: "POST",
    path: "/api/v1/mcp",
    mcpTool: "estimate_ai_cost",
    description: "Preview JSON-RPC spend check against the $0 default cap.",
    costUsd: 0,
    supportsTemplate: false,
    supportsLines: false,
    supportsCaption: false,
    supportsAiKind: true,
    supportsAuthPreview: true,
  },
  {
    id: "mcp-validate-meme-document",
    protocol: "mcp",
    label: "MCP validate_meme_document",
    method: "POST",
    path: "/api/v1/mcp",
    mcpTool: "validate_meme_document",
    description: "Preview JSON-RPC validation of a versioned MemeDocument payload ($0).",
    costUsd: 0,
    supportsTemplate: true,
    supportsLines: true,
    supportsCaption: true,
    supportsAiKind: false,
    supportsAuthPreview: true,
  },
] as const;

export interface SandboxInputState {
  templateId: string;
  linesText: string;
  caption: string;
  account: string;
  aiKind: AiGenerationKind;
  includeAuthPlaceholder: boolean;
}

export const DEFAULT_SANDBOX_INPUT: SandboxInputState = {
  templateId: "classic-macro",
  linesText: "When the deploy passes\nOn the very first try",
  caption:
    "Filed in the internet archive: the Friday deploy went green without a single rollback. Save this for the group chat.",
  account: DEFAULT_LORE_DROPS_ACCOUNT,
  aiKind: "deterministic-caption",
  includeAuthPlaceholder: false,
};

export interface SandboxRequestPreview {
  endpointId: SandboxEndpointId;
  protocol: SandboxProtocol;
  method: "GET" | "POST";
  url: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
  curlPreview: string;
  sandboxCostUsd: 0;
}

export interface SandboxResponsePreview {
  status: number;
  sandbox: true;
  costUsd: 0;
  body: Record<string, unknown>;
}

export function getSandboxEndpoint(
  endpointId: SandboxEndpointId
): SandboxEndpointSpec {
  return (
    SANDBOX_ENDPOINTS.find((ep) => ep.id === endpointId) ?? SANDBOX_ENDPOINTS[0]
  );
}

export function listSandboxEndpointsByProtocol(
  protocol: SandboxProtocol
): SandboxEndpointSpec[] {
  return SANDBOX_ENDPOINTS.filter((ep) => ep.protocol === protocol);
}

function parseLines(linesText: string): string[] {
  return linesText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 6);
}

function escapeSingleQuotedShell(value: string): string {
  return value.replace(/'/g, "'\\''");
}

function buildSampleMemeDocument(input: SandboxInputState): Record<string, unknown> {
  const lines = parseLines(input.linesText);
  const template =
    STARTER_TEMPLATES.find((t) => t.id === input.templateId) ??
    STARTER_TEMPLATES[0];

  const layers = template.defaultLayers.map((layer, index) => ({
    ...layer,
    text: lines[index] ?? layer.text,
  }));

  return {
    schemaVersion: SCHEMA_VERSION,
    templateId: template.id,
    width: template.width,
    height: template.height,
    layers,
    captionMode: "long-lore-drop",
    captionText: input.caption.trim(),
    createdBy: "agent",
  };
}

export function validateSandboxInput(
  endpointId: SandboxEndpointId,
  input: SandboxInputState
): string[] {
  const spec = getSandboxEndpoint(endpointId);
  const errors: string[] = [];

  if (spec.supportsTemplate && !input.templateId.trim()) {
    errors.push("Select a meme template.");
  }

  if (spec.supportsLines && parseLines(input.linesText).length === 0) {
    errors.push("Enter at least one text line.");
  }

  if (spec.supportsCaption && !input.caption.trim()) {
    errors.push("Enter a caption to validate.");
  }

  if (spec.supportsCaption && !input.account.trim()) {
    errors.push("Account handle is required.");
  }

  return errors;
}

export function buildSandboxRequest(
  endpointId: SandboxEndpointId,
  input: SandboxInputState,
  baseUrl: string = SANDBOX_BASE_URL
): SandboxRequestPreview {
  const spec = getSandboxEndpoint(endpointId);
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const url = `${cleanBase}${spec.path}`;
  const lines = parseLines(input.linesText);
  const account = input.account.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const caption = input.caption.trim();

  const headers: Record<string, string> = {};
  if (spec.method === "POST") {
    headers["Content-Type"] = "application/json";
  }
  if (spec.supportsAuthPreview && input.includeAuthPlaceholder) {
    headers.Authorization = `Bearer ${SANDBOX_AUTH_PLACEHOLDER}`;
  }

  let body: Record<string, unknown> | null = null;

  switch (spec.id) {
    case "rest-health":
    case "rest-templates":
      body = null;
      break;
    case "rest-generate-lore":
      body = {
        templateId: input.templateId,
        lines,
        mode: "long-lore-drop",
      };
      break;
    case "rest-check-caption":
      body = {
        caption,
        account,
        mode: "long-lore-drop",
      };
      break;
    case "rest-estimate-ai":
      body = {
        kind: input.aiKind,
        count: 1,
      };
      break;
    case "mcp-tools-list":
      body = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      };
      break;
    case "mcp-generate-caption":
      body = {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "generate_caption",
          arguments: {
            templateId: input.templateId,
            lines,
            tone: "archival",
            mode: "long-lore-drop",
          },
        },
      };
      break;
    case "mcp-check-caption-safety":
      body = {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "check_caption_safety",
          arguments: {
            caption,
            account,
            mode: "long-lore-drop",
          },
        },
      };
      break;
    case "mcp-estimate-ai-cost":
      body = {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "estimate_ai_cost",
          arguments: {
            kind: input.aiKind,
            count: 1,
          },
        },
      };
      break;
    case "mcp-validate-meme-document":
      body = {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "validate_meme_document",
          arguments: {
            document: buildSampleMemeDocument(input),
          },
        },
      };
      break;
  }

  const curlParts: string[] = [
    spec.method === "POST" ? `curl -sS -X POST "${url}"` : `curl -sS "${url}"`,
  ];
  for (const [key, value] of Object.entries(headers)) {
    curlParts.push(`  -H "${key}: ${value}"`);
  }
  if (body !== null) {
    curlParts.push(
      `  -d '${escapeSingleQuotedShell(JSON.stringify(body, null, 2))}'`
    );
  }

  return {
    endpointId: spec.id,
    protocol: spec.protocol,
    method: spec.method,
    url,
    path: spec.path,
    headers,
    body,
    curlPreview: curlParts.join(" \\\n"),
    sandboxCostUsd: 0,
  };
}

export function buildSampleSandboxResponse(
  endpointId: SandboxEndpointId,
  input: SandboxInputState
): SandboxResponsePreview {
  const spec = getSandboxEndpoint(endpointId);
  const lines = parseLines(input.linesText);
  const account = input.account.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const caption = input.caption.trim();

  const wrapMcp = (
    id: number,
    payload: Record<string, unknown>
  ): Record<string, unknown> => ({
    jsonrpc: "2.0",
    id,
    result: {
      isError: false,
      content: [{ type: "text", text: JSON.stringify(payload) }],
    },
  });

  switch (spec.id) {
    case "rest-health":
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          ok: true,
          service: "meme.humza.website",
          sandboxPreview: true,
          aiSpendCapUsd: DEFAULT_AI_SPEND_CAP_USD,
          bindings: { d1: "ok", r2: "ok", assets: "ok" },
        },
      };
    case "rest-templates":
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          total: STARTER_TEMPLATES.length,
          sandboxPreview: true,
          templates: STARTER_TEMPLATES.slice(0, 3).map((t) => ({
            id: t.id,
            slug: t.slug,
            name: t.name,
            width: t.width,
            height: t.height,
            license: t.license,
          })),
        },
      };
    case "rest-generate-lore": {
      const sampleCaption = `Archive note (${input.templateId}): ${lines.join(" / ") || "blank draft"}. Deterministic $0 lore-drop preview.`;
      const safety = checkCaptionSafety(sampleCaption, account, "long-lore-drop");
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          sandboxPreview: true,
          mode: "long-lore-drop",
          costUsd: 0,
          caption: sampleCaption,
          safety,
        },
      };
    }
    case "rest-check-caption": {
      const safety = checkCaptionSafety(caption, account, "long-lore-drop");
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          sandboxPreview: true,
          costUsd: 0,
          ...safety,
        },
      };
    }
    case "rest-estimate-ai": {
      const estimate = estimateAiCost(input.aiKind, 1, DEFAULT_AI_SPEND_CAP_USD);
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          sandboxPreview: true,
          ...estimate,
        },
      };
    }
    case "mcp-tools-list":
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: {
          jsonrpc: "2.0",
          id: 1,
          result: {
            tools: Object.entries(MCP_TOOL_ANNOTATIONS)
              .slice(0, 5)
              .map(([name, annotations]) => ({
                name,
                annotations,
              })),
            totalTools: Object.keys(MCP_TOOL_ANNOTATIONS).length,
            sandboxPreview: true,
            costUsd: 0,
          },
        },
      };
    case "mcp-generate-caption": {
      const sampleCaption = `Filed under ${input.templateId}: ${lines.join(" — ") || "no lines supplied"}. Deterministic $0 preview.`;
      const safety = checkCaptionSafety(sampleCaption, account, "long-lore-drop");
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: wrapMcp(2, {
          sandboxPreview: true,
          costUsd: 0,
          caption: sampleCaption,
          safety,
        }),
      };
    }
    case "mcp-check-caption-safety": {
      const safety = checkCaptionSafety(caption, account, "long-lore-drop");
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: wrapMcp(3, {
          sandboxPreview: true,
          costUsd: 0,
          ...safety,
        }),
      };
    }
    case "mcp-estimate-ai-cost": {
      const estimate = estimateAiCost(input.aiKind, 1, DEFAULT_AI_SPEND_CAP_USD);
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: wrapMcp(4, {
          sandboxPreview: true,
          ...estimate,
        }),
      };
    }
    case "mcp-validate-meme-document":
      return {
        status: 200,
        sandbox: true,
        costUsd: 0,
        body: wrapMcp(5, {
          sandboxPreview: true,
          costUsd: 0,
          valid: lines.length > 0,
          schemaVersion: SCHEMA_VERSION,
          templateId: input.templateId,
          layerCount: lines.length,
        }),
      };
  }
}

/* -------------------------------------------------------------------------- */
/* SandboxPlayground React Component                                          */
/* -------------------------------------------------------------------------- */

export interface SandboxPlaygroundProps {
  initialProtocol?: SandboxProtocol;
  initialEndpointId?: SandboxEndpointId;
  baseUrl?: string;
  className?: string;
}

const AI_KIND_OPTIONS: readonly { value: AiGenerationKind; label: string }[] = [
  { value: "deterministic-caption", label: "deterministic-caption ($0.00)" },
  { value: "ai-caption", label: "ai-caption (estimate only — approval required)" },
  { value: "ai-image-draft", label: "ai-image-draft (estimate only — approval required)" },
  { value: "ai-image-hd", label: "ai-image-hd (estimate only — approval required)" },
];

export function SandboxPlayground({
  initialProtocol = "rest",
  initialEndpointId,
  baseUrl = SANDBOX_BASE_URL,
  className,
}: SandboxPlaygroundProps) {
  const idPrefix = useId();
  const [protocol, setProtocol] = useState<SandboxProtocol>(initialProtocol);
  const [endpointId, setEndpointId] = useState<SandboxEndpointId>(() => {
    if (initialEndpointId) return initialEndpointId;
    return initialProtocol === "mcp" ? "mcp-generate-caption" : "rest-generate-lore";
  });
  const [input, setInput] = useState<SandboxInputState>(DEFAULT_SANDBOX_INPUT);
  const [copiedTarget, setCopiedTarget] = useState<"curl" | "response" | null>(null);
  const [lastPreviewAt, setLastPreviewAt] = useState<string>("Sample ready");

  const protocolEndpoints = useMemo(
    () => listSandboxEndpointsByProtocol(protocol),
    [protocol]
  );

  const activeSpec = useMemo(
    () => getSandboxEndpoint(endpointId),
    [endpointId]
  );

  const validationErrors = useMemo(
    () => validateSandboxInput(activeSpec.id, input),
    [activeSpec.id, input]
  );

  const requestPreview = useMemo(
    () => buildSandboxRequest(activeSpec.id, input, baseUrl),
    [activeSpec.id, input, baseUrl]
  );

  const responsePreview = useMemo(
    () => buildSampleSandboxResponse(activeSpec.id, input),
    [activeSpec.id, input]
  );

  const handleProtocolChange = (next: SandboxProtocol) => {
    setProtocol(next);
    const first = listSandboxEndpointsByProtocol(next)[0];
    if (first) {
      setEndpointId(first.id);
    }
    setLastPreviewAt(`Switched to ${next.toUpperCase()} preview`);
  };

  const handleReset = () => {
    setInput(DEFAULT_SANDBOX_INPUT);
    setCopiedTarget(null);
    setLastPreviewAt("Reset to default $0 sample");
  };

  const handleCopy = async (target: "curl" | "response", text: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedTarget(target);
      setLastPreviewAt(
        target === "curl"
          ? "Copied cURL command (no API key embedded)"
          : "Copied sample $0 JSON response"
      );
    } catch {
      setLastPreviewAt("Clipboard unavailable in this browser context");
    }
  };

  const endpointSelectId = `${idPrefix}-endpoint`;
  const templateSelectId = `${idPrefix}-template`;
  const linesTextareaId = `${idPrefix}-lines`;
  const captionTextareaId = `${idPrefix}-caption`;
  const accountInputId = `${idPrefix}-account`;
  const aiKindSelectId = `${idPrefix}-ai-kind`;
  const authCheckboxId = `${idPrefix}-auth-placeholder`;
  const authHintId = `${idPrefix}-auth-hint`;

  return (
    <section
      aria-label="API and MCP Sandbox Playground"
      data-testid="sandbox-playground"
      className={cn(
        "rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              API &amp; MCP Sandbox Playground
            </h2>
            <span
              data-testid="sandbox-zero-cost-badge"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-400/30"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              $0 Sandbox Preview · No Keys Stored
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Preview REST and MCP JSON-RPC 2.0 payloads and deterministic sample
            responses locally before sending live requests.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleReset}
          className="gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </Button>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        {/* Left: Accessible Form Controls */}
        <form
          className="space-y-4 lg:col-span-5"
          onSubmit={(event) => {
            event.preventDefault();
            setLastPreviewAt(`Preview refreshed for ${activeSpec.label} ($0)`);
          }}
        >
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Protocol
            </legend>
            <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Protocol">
              {(["rest", "mcp"] as const).map((mode) => {
                const active = protocol === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleProtocolChange(mode)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    )}
                  >
                    {mode === "rest" ? "REST API v1" : "MCP JSON-RPC 2.0"}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor={endpointSelectId}
              className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
            >
              Endpoint / Tool
            </label>
            <select
              id={endpointSelectId}
              value={activeSpec.id}
              onChange={(event) =>
                setEndpointId(event.target.value as SandboxEndpointId)
              }
              className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {protocolEndpoints.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {activeSpec.description}
            </p>
          </div>

          {activeSpec.supportsTemplate && (
            <div>
              <label
                htmlFor={templateSelectId}
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Template
              </label>
              <select
                id={templateSelectId}
                value={input.templateId}
                onChange={(event) =>
                  setInput((prev) => ({ ...prev, templateId: event.target.value }))
                }
                className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {STARTER_TEMPLATES.slice(0, 12).map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.id})
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeSpec.supportsLines && (
            <div>
              <label
                htmlFor={linesTextareaId}
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Meme text lines (one per line)
              </label>
              <textarea
                id={linesTextareaId}
                rows={3}
                value={input.linesText}
                onChange={(event) =>
                  setInput((prev) => ({ ...prev, linesText: event.target.value }))
                }
                className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
          )}

          {activeSpec.supportsCaption && (
            <>
              <div>
                <label
                  htmlFor={captionTextareaId}
                  className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
                >
                  Caption text
                </label>
                <textarea
                  id={captionTextareaId}
                  rows={3}
                  value={input.caption}
                  onChange={(event) =>
                    setInput((prev) => ({ ...prev, caption: event.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor={accountInputId}
                  className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
                >
                  Target account
                </label>
                <input
                  id={accountInputId}
                  type="text"
                  value={input.account}
                  onChange={(event) =>
                    setInput((prev) => ({ ...prev, account: event.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </>
          )}

          {activeSpec.supportsAiKind && (
            <div>
              <label
                htmlFor={aiKindSelectId}
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Generation kind
              </label>
              <select
                id={aiKindSelectId}
                value={input.aiKind}
                onChange={(event) =>
                  setInput((prev) => ({
                    ...prev,
                    aiKind: event.target.value as AiGenerationKind,
                  }))
                }
                className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {AI_KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeSpec.supportsAuthPreview && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex items-start gap-2.5">
                <input
                  id={authCheckboxId}
                  type="checkbox"
                  checked={input.includeAuthPlaceholder}
                  aria-describedby={authHintId}
                  onChange={(event) =>
                    setInput((prev) => ({
                      ...prev,
                      includeAuthPlaceholder: event.target.checked,
                    }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="text-xs">
                  <label
                    htmlFor={authCheckboxId}
                    className="font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    Include placeholder Authorization header
                  </label>
                  <p id={authHintId} className="mt-0.5 text-zinc-500 dark:text-zinc-400">
                    Uses <code>{SANDBOX_AUTH_PLACEHOLDER}</code> only — never paste
                    real API keys into the browser sandbox.
                  </p>
                </div>
              </div>
            </div>
          )}

          {validationErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <ul className="list-disc space-y-1 pl-4">
                {validationErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button type="submit" className="gap-1.5">
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh $0 Preview
            </Button>
            <span
              role="status"
              aria-live="polite"
              className="text-xs text-zinc-500 dark:text-zinc-400"
            >
              {lastPreviewAt}
            </span>
          </div>
        </form>

        {/* Right: Request & Sample $0 Response Previews */}
        <div className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 text-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Terminal className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                <span>
                  Request Preview ({requestPreview.method} {requestPreview.path})
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleCopy("curl", requestPreview.curlPreview)}
                aria-label="Copy cURL command"
                className="h-7 gap-1 px-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                {copiedTarget === "curl" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedTarget === "curl" ? "Copied" : "Copy cURL"}
              </Button>
            </div>
            <pre
              data-testid="sandbox-request-preview"
              className="max-h-64 overflow-auto p-3.5 text-xs leading-relaxed text-zinc-100"
            >
              <code>{requestPreview.curlPreview}</code>
            </pre>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 text-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Code2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>
                  Sample $0 Response (HTTP {responsePreview.status} · Sandbox)
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  handleCopy(
                    "response",
                    JSON.stringify(responsePreview.body, null, 2)
                  )
                }
                aria-label="Copy sample JSON response"
                className="h-7 gap-1 px-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                {copiedTarget === "response" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedTarget === "response" ? "Copied" : "Copy JSON"}
              </Button>
            </div>
            <pre
              data-testid="sandbox-response-preview"
              className="max-h-72 overflow-auto p-3.5 text-xs leading-relaxed text-emerald-200"
            >
              <code>{JSON.stringify(responsePreview.body, null, 2)}</code>
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
