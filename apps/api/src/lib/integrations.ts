/**
 * API versioning & deprecation headers, cross-post adapter payloads,
 * and shared bot command parsing for @meme/api.
 *
 * Covers:
 * - PRJ-4853: API versioning policy & RFC 8594/7231 deprecation headers
 * - PRJ-4858: Cross-post payload builders with caption safety enforcement
 * - PRJ-4865 / PRJ-4866: Shared bot command parser for Discord/Telegram/Slack/WhatsApp
 */

import { checkCaptionSafety } from "@meme/shared";

export const API_VERSIONING_POLICY = Object.freeze({
  current: "v1" as const,
  additiveChangesAllowed: true as const,
  breakingRequiresNewMajor: true as const,
});

export interface DeprecationHeaderInput {
  sunsetIso: string;
  replacementPath: string;
  docUrl?: string;
}

export interface DeprecationHeaders {
  Deprecation: "true";
  Sunset: string;
  Link: string;
}

/**
 * Builds standard API deprecation response headers:
 * - `Deprecation: "true"`
 * - `Sunset`: RFC 7231 HTTP-date string
 * - `Link`: successor-version replacement path (and optional deprecation doc URL)
 */
export function buildDeprecationHeaders(
  input: DeprecationHeaderInput
): DeprecationHeaders {
  const sunsetMs = Date.parse(input.sunsetIso?.trim() ?? "");
  if (!Number.isFinite(sunsetMs)) {
    throw new Error(`Invalid sunsetIso timestamp: "${input.sunsetIso}".`);
  }

  const replacementPath = input.replacementPath?.trim() ?? "";
  if (replacementPath.length === 0) {
    throw new Error("replacementPath must be a non-empty string.");
  }

  const linkParts = [`<${replacementPath}>; rel="successor-version"`];
  const docUrl = input.docUrl?.trim();
  if (docUrl) {
    linkParts.push(`<${docUrl}>; rel="deprecation"`);
  }

  return {
    Deprecation: "true",
    Sunset: new Date(sunsetMs).toUTCString(),
    Link: linkParts.join(", "),
  };
}

export const CROSS_POST_TARGETS = [
  "buffer",
  "moonpost",
  "bounce",
  "instagram",
] as const;

export type CrossPostTarget = (typeof CROSS_POST_TARGETS)[number];

export interface CrossPostInput {
  slug: string;
  imageCdnUrl: string;
  caption: string;
  account: string;
  scheduledAt?: string;
  target: string;
}

export interface CrossPostPayload {
  target: CrossPostTarget;
  slug: string;
  imageCdnUrl: string;
  caption: string;
  account: string;
  scheduledAt?: string;
  status: "scheduled" | "ready";
  body: Record<string, unknown>;
}

export type CrossPostResult =
  | { ok: true; payload: CrossPostPayload }
  | {
      ok: false;
      error:
        | "invalid_target"
        | "caption_safety_failed"
        | "invalid_input"
        | "invalid_scheduled_at";
      message: string;
      issues?: string[];
      flaggedTerms?: string[];
    };

function isCrossPostTarget(value: string): value is CrossPostTarget {
  return (CROSS_POST_TARGETS as readonly string[]).includes(value);
}

function buildTargetBody(
  target: CrossPostTarget,
  data: {
    slug: string;
    imageCdnUrl: string;
    caption: string;
    account: string;
    scheduledAt?: string;
  }
): Record<string, unknown> {
  switch (target) {
    case "buffer":
      return {
        text: data.caption,
        media: { photo: data.imageCdnUrl },
        profile_handle: data.account,
        ...(data.scheduledAt ? { scheduled_at: data.scheduledAt } : { now: true }),
        metadata: { slug: data.slug },
      };
    case "moonpost":
      return {
        account: data.account,
        caption: data.caption,
        image_url: data.imageCdnUrl,
        ...(data.scheduledAt ? { publish_at: data.scheduledAt } : {}),
        external_id: data.slug,
      };
    case "bounce":
      return {
        handle: data.account,
        message: data.caption,
        asset_url: data.imageCdnUrl,
        ...(data.scheduledAt ? { scheduled_for: data.scheduledAt } : {}),
        reference: data.slug,
      };
    case "instagram":
      return {
        image_url: data.imageCdnUrl,
        caption: data.caption,
        account_handle: data.account,
        media_type: "IMAGE",
        ...(data.scheduledAt ? { scheduled_publish_time: data.scheduledAt } : {}),
        client_ref: data.slug,
      };
  }
}

/**
 * Validates target and caption safety before returning a normalized,
 * ready-to-upload cross-post payload for supported social adapters.
 */
export function buildCrossPostPayload(input: CrossPostInput): CrossPostResult {
  const normalizedTarget = input.target?.trim().toLowerCase() ?? "";
  if (!isCrossPostTarget(normalizedTarget)) {
    return {
      ok: false,
      error: "invalid_target",
      message: `Unsupported cross-post target "${input.target}". Expected one of: ${CROSS_POST_TARGETS.join(", ")}.`,
    };
  }

  const slug = input.slug?.trim() ?? "";
  const imageCdnUrl = input.imageCdnUrl?.trim() ?? "";
  const account = input.account?.trim() ?? "";

  if (!slug || !imageCdnUrl || !account) {
    return {
      ok: false,
      error: "invalid_input",
      message: "slug, imageCdnUrl, and account must all be non-empty strings.",
    };
  }

  const safety = checkCaptionSafety(input.caption, account);
  if (!safety.ok) {
    const issues =
      safety.warnings.length > 0
        ? [...safety.warnings]
        : [`Caption failed safety checks for ${account}.`];
    return {
      ok: false,
      error: "caption_safety_failed",
      message: issues.join(" "),
      issues,
      flaggedTerms: [...safety.flaggedTerms],
    };
  }

  let normalizedScheduledAt: string | undefined;
  if (input.scheduledAt !== undefined && input.scheduledAt.trim() !== "") {
    const ms = Date.parse(input.scheduledAt.trim());
    if (!Number.isFinite(ms)) {
      return {
        ok: false,
        error: "invalid_scheduled_at",
        message: `Invalid scheduledAt timestamp: "${input.scheduledAt}".`,
      };
    }
    normalizedScheduledAt = new Date(ms).toISOString();
  }

  const baseData = {
    slug,
    imageCdnUrl,
    caption: input.caption,
    account,
    ...(normalizedScheduledAt !== undefined
      ? { scheduledAt: normalizedScheduledAt }
      : {}),
  };

  return {
    ok: true,
    payload: {
      target: normalizedTarget,
      ...baseData,
      status: normalizedScheduledAt ? "scheduled" : "ready",
      body: buildTargetBody(normalizedTarget, baseData),
    },
  };
}

export type BotMemeCommandResult =
  | { ok: true; templateHint?: string; lines: string[] }
  | { ok: false; error: string };

const KV_PAIR_REGEX =
  /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\S+))/g;

const QUOTED_SEGMENT_REGEX = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g;

function unescapeQuoted(value: string): string {
  return value.replace(/\\(["'\\])/g, "$1").trim();
}

/**
 * Parses a shared `/meme` bot command for Discord, Telegram, Slack, and WhatsApp adapters.
 *
 * Supported formats:
 * - Key/value: `/meme template="drake" top="line 1" bottom="line 2"`
 * - Positional quotes: `/meme "line 1" "line 2"`
 */
export function parseBotMemeCommand(raw: string): BotMemeCommandResult {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Command is empty. Provide text lines or key/value options after /meme.",
    };
  }

  const withoutPrefix = trimmed.replace(/^\/meme(?:\s+|$)/i, "").trim();
  if (!withoutPrefix) {
    return {
      ok: false,
      error: "No meme arguments provided. Example: /meme template=\"drake\" top=\"a\" bottom=\"b\".",
    };
  }

  // Check for key=value style arguments first.
  const kvMatches = Array.from(withoutPrefix.matchAll(KV_PAIR_REGEX));
  if (kvMatches.length > 0) {
    let templateHint: string | undefined;
    let topLine: string | undefined;
    let bottomLine: string | undefined;
    const extraLines: string[] = [];

    for (const match of kvMatches) {
      const key = match[1].toLowerCase();
      const rawVal = match[2] ?? match[3] ?? match[4] ?? "";
      const value = unescapeQuoted(rawVal);

      if (!value) continue;

      if (key === "template") {
        templateHint = value;
      } else if (key === "top") {
        topLine = value;
      } else if (key === "bottom") {
        bottomLine = value;
      } else if (key === "caption" || key === "text" || /^line\d+$/.test(key)) {
        extraLines.push(value);
      }
    }

    const lines: string[] = [];
    if (topLine) lines.push(topLine);
    if (bottomLine) lines.push(bottomLine);
    lines.push(...extraLines);

    if (lines.length === 0) {
      return {
        ok: false,
        error: "At least one text line (e.g. top=\"...\" or bottom=\"...\") is required.",
      };
    }

    return templateHint !== undefined
      ? { ok: true, templateHint, lines }
      : { ok: true, lines };
  }

  // Fallback: positional quoted strings.
  const quotedMatches = Array.from(withoutPrefix.matchAll(QUOTED_SEGMENT_REGEX));
  if (quotedMatches.length > 0) {
    const lines = quotedMatches
      .map((match) => unescapeQuoted(match[1] ?? match[2] ?? ""))
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      return {
        ok: false,
        error: "Quoted meme text lines cannot be empty.",
      };
    }

    return { ok: true, lines };
  }

  return {
    ok: false,
    error:
      "Unrecognized /meme syntax. Use key/value pairs (template=\"slug\" top=\"...\" bottom=\"...\") or quoted lines (\"line 1\" \"line 2\").",
  };
}
