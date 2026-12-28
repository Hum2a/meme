/**
 * MCP tool annotations and structured error builders.
 *
 * Covers:
 * - PRJ-4794: Tool annotations for all 19 MCP tools.
 * - PRJ-4795: Structured MCP error payloads with retry guidance.
 * - PRJ-4796: Confirmation metadata for destructive queue operations.
 */

export type McpToolName =
  | "list_templates"
  | "create_meme"
  | "create_post"
  | "render_meme"
  | "get_meme"
  | "list_memes"
  | "validate_meme_document"
  | "generate_caption"
  | "check_caption_safety"
  | "estimate_ai_cost"
  | "rank_templates_by_ig_performance"
  | "suggest_next_posts"
  | "schedule_meme"
  | "list_queue"
  | "reschedule_post"
  | "pause_queue"
  | "analyze_best_times"
  | "detect_viral_outliers"
  | "analytics_query";

export interface McpToolAnnotation {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
  requiresConfirmation?: boolean;
}

/**
 * Behavioral and safety annotations for all 19 MCP tools.
 */
export const MCP_TOOL_ANNOTATIONS: Readonly<
  Record<McpToolName, Readonly<McpToolAnnotation>>
> = {
  list_templates: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  create_meme: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  create_post: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  render_meme: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  get_meme: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  list_memes: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  validate_meme_document: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  generate_caption: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  check_caption_safety: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  estimate_ai_cost: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  rank_templates_by_ig_performance: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  suggest_next_posts: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  schedule_meme: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  list_queue: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  reschedule_post: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  pause_queue: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    requiresConfirmation: true,
  },
  analyze_best_times: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  detect_viral_outliers: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  analytics_query: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
} as const;

export interface McpErrorInput {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
  remediation: string;
}

export interface McpErrorDetail {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
  remediation: string;
  retryGuidance: string;
}

export interface McpErrorPayload {
  isError: true;
  error: McpErrorDetail;
  content: ReadonlyArray<{ type: "text"; text: string }>;
}

/**
 * Build a structured MCP error payload with explicit retry guidance.
 */
export function buildMcpError(input: McpErrorInput): McpErrorPayload {
  const { code, message, retryable, retryAfterSec, remediation } = input;

  if (
    retryAfterSec !== undefined &&
    (typeof retryAfterSec !== "number" ||
      !Number.isFinite(retryAfterSec) ||
      retryAfterSec < 0)
  ) {
    throw new RangeError(
      `retryAfterSec must be a finite non-negative number, received: ${String(retryAfterSec)}`
    );
  }

  let retryGuidance: string;
  if (retryable) {
    retryGuidance =
      retryAfterSec !== undefined
        ? `Retryable: wait ${retryAfterSec}s before retrying. ${remediation}`
        : `Retryable: safe to retry. ${remediation}`;
  } else {
    retryGuidance = `Not retryable without changes. ${remediation}`;
  }

  const error: McpErrorDetail = {
    code,
    message,
    retryable,
    ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
    remediation,
    retryGuidance,
  };

  return {
    isError: true,
    error,
    content: [
      {
        type: "text",
        text: JSON.stringify(error),
      },
    ],
  };
}
