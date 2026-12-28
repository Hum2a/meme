import { describe, expect, it } from "vitest";
import {
  MCP_TOOL_ANNOTATIONS,
  buildMcpError,
  type McpToolName,
} from "./mcp-meta";

const ALL_TOOLS: McpToolName[] = [
  "list_templates",
  "create_meme",
  "create_post",
  "render_meme",
  "get_meme",
  "list_memes",
  "validate_meme_document",
  "generate_caption",
  "check_caption_safety",
  "estimate_ai_cost",
  "rank_templates_by_ig_performance",
  "suggest_next_posts",
  "schedule_meme",
  "list_queue",
  "reschedule_post",
  "pause_queue",
  "analyze_best_times",
  "detect_viral_outliers",
  "analytics_query",
];

const READ_ONLY_TOOLS: McpToolName[] = [
  "list_templates",
  "get_meme",
  "list_memes",
  "validate_meme_document",
  "check_caption_safety",
  "estimate_ai_cost",
  "rank_templates_by_ig_performance",
  "suggest_next_posts",
  "list_queue",
  "analyze_best_times",
  "detect_viral_outliers",
  "analytics_query",
];

describe("MCP_TOOL_ANNOTATIONS", () => {
  it("defines annotations for all 19 tools with required boolean flags", () => {
    expect(ALL_TOOLS).toHaveLength(19);
    expect(Object.keys(MCP_TOOL_ANNOTATIONS).sort()).toEqual(
      [...ALL_TOOLS].sort()
    );

    for (const tool of ALL_TOOLS) {
      const annotation = MCP_TOOL_ANNOTATIONS[tool];
      expect(typeof annotation.readOnlyHint).toBe("boolean");
      expect(typeof annotation.destructiveHint).toBe("boolean");
      expect(typeof annotation.idempotentHint).toBe("boolean");
      expect(typeof annotation.openWorldHint).toBe("boolean");
      if (annotation.requiresConfirmation !== undefined) {
        expect(typeof annotation.requiresConfirmation).toBe("boolean");
      }
    }
  });

  it("marks pause_queue as destructive and requiring confirmation", () => {
    expect(MCP_TOOL_ANNOTATIONS.pause_queue).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
      requiresConfirmation: true,
    });
  });

  it("marks all read-only tools with readOnlyHint: true and destructiveHint: false", () => {
    for (const tool of READ_ONLY_TOOLS) {
      const annotation = MCP_TOOL_ANNOTATIONS[tool];
      expect(annotation.readOnlyHint).toBe(true);
      expect(annotation.destructiveHint).toBe(false);
      expect(annotation.idempotentHint).toBe(true);
      expect(annotation.requiresConfirmation).toBeUndefined();
    }
  });

  it("marks mutating and external tools with readOnlyHint: false", () => {
    const nonReadOnlyTools: McpToolName[] = [
      "create_meme",
      "generate_caption",
      "schedule_meme",
      "reschedule_post",
      "pause_queue",
    ];
    for (const tool of nonReadOnlyTools) {
      expect(MCP_TOOL_ANNOTATIONS[tool].readOnlyHint).toBe(false);
    }
  });
});

describe("buildMcpError", () => {
  it("builds a retryable error payload with retryAfterSec guidance", () => {
    const payload = buildMcpError({
      code: "RATE_LIMITED",
      message: "Too many caption requests.",
      retryable: true,
      retryAfterSec: 30,
      remediation: "Reduce request rate or wait for the quota window to reset.",
    });

    expect(payload.isError).toBe(true);
    expect(payload.error.code).toBe("RATE_LIMITED");
    expect(payload.error.message).toBe("Too many caption requests.");
    expect(payload.error.retryable).toBe(true);
    expect(payload.error.retryAfterSec).toBe(30);
    expect(payload.error.remediation).toBe(
      "Reduce request rate or wait for the quota window to reset."
    );
    expect(payload.error.retryGuidance).toContain("Retryable");
    expect(payload.error.retryGuidance).toContain("30s");
    expect(payload.error.retryGuidance).toContain(payload.error.remediation);

    expect(payload.content).toHaveLength(1);
    expect(payload.content[0].type).toBe("text");
    expect(JSON.parse(payload.content[0].text)).toEqual(payload.error);
  });

  it("builds a retryable error payload without retryAfterSec", () => {
    const payload = buildMcpError({
      code: "UPSTREAM_TIMEOUT",
      message: "Upstream service timed out.",
      retryable: true,
      remediation: "Try the request again shortly.",
    });

    expect(payload.isError).toBe(true);
    expect(payload.error.retryable).toBe(true);
    expect("retryAfterSec" in payload.error).toBe(false);
    expect(payload.error.retryGuidance).toContain("Retryable");
    expect(payload.error.retryGuidance).toContain("safe to retry");
    expect(payload.error.retryGuidance).toContain(payload.error.remediation);
  });

  it("builds a non-retryable error payload with remediation guidance", () => {
    const payload = buildMcpError({
      code: "INVALID_DOCUMENT",
      message: "Meme document failed schema validation.",
      retryable: false,
      remediation: "Fix the highlighted fields and call validate_meme_document.",
    });

    expect(payload.isError).toBe(true);
    expect(payload.error.retryable).toBe(false);
    expect(payload.error.retryGuidance).toContain("Not retryable");
    expect(payload.error.retryGuidance).toContain(payload.error.remediation);
    expect(JSON.parse(payload.content[0].text)).toEqual(payload.error);
  });

  it("rejects invalid retryAfterSec values", () => {
    expect(() =>
      buildMcpError({
        code: "RATE_LIMITED",
        message: "Wait.",
        retryable: true,
        retryAfterSec: -5,
        remediation: "Wait and retry.",
      })
    ).toThrow(RangeError);

    expect(() =>
      buildMcpError({
        code: "RATE_LIMITED",
        message: "Wait.",
        retryable: true,
        retryAfterSec: Number.NaN,
        remediation: "Wait and retry.",
      })
    ).toThrow(RangeError);
  });
});
