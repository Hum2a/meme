/**
 * Gallery cursor pagination and prompt-injection guard helpers for @meme/api:
 * - PRJ-4888: Base64url cursor encoding/decoding and deterministic pagination
 * - PRJ-4868: Caption sanitization against prompt-injection patterns
 *
 * Edge-safe with zero Node-only dependencies.
 */

export const DEFAULT_PAGE_LIMIT = 20;
export const MIN_PAGE_LIMIT = 1;
export const MAX_PAGE_LIMIT = 50;
export const MAX_CAPTION_LENGTH = 2200;

export interface CursorPosition {
  createdAt: number;
  id: string;
}

export interface PaginateOptions {
  cursor?: string | null;
  limit?: number;
}

export interface PaginatedResult<T extends CursorPosition> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

const BASE64URL_PATTERN = /^[A-Za-z0-9\-_]+$/;

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): string | null {
  if (!encoded || !BASE64URL_PATTERN.test(encoded)) {
    return null;
  }
  if (encoded.length % 4 === 1) {
    return null;
  }
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(paddingLength);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Encodes a pagination cursor position into an edge-safe base64url string.
 */
export function encodeCursor(position: CursorPosition): string {
  if (
    !Number.isFinite(position.createdAt) ||
    typeof position.id !== "string" ||
    position.id.length === 0
  ) {
    throw new TypeError("Cursor requires a finite createdAt and non-empty id");
  }
  const payload = JSON.stringify({
    createdAt: position.createdAt,
    id: position.id,
  });
  return toBase64Url(payload);
}

/**
 * Decodes a base64url pagination cursor. Returns null for missing, malformed,
 * tampered, or incomplete cursor values.
 */
export function decodeCursor(
  cursor: string | undefined | null
): CursorPosition | null {
  if (typeof cursor !== "string" || cursor.length === 0) {
    return null;
  }
  const json = fromBase64Url(cursor);
  if (json === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    if (
      typeof candidate.createdAt !== "number" ||
      !Number.isFinite(candidate.createdAt) ||
      typeof candidate.id !== "string" ||
      candidate.id.length === 0
    ) {
      return null;
    }
    return { createdAt: candidate.createdAt, id: candidate.id };
  } catch {
    return null;
  }
}

function clampLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return DEFAULT_PAGE_LIMIT;
  }
  return Math.min(MAX_PAGE_LIMIT, Math.max(MIN_PAGE_LIMIT, Math.floor(limit)));
}

function compareDescending(a: CursorPosition, b: CursorPosition): number {
  if (a.createdAt !== b.createdAt) {
    return b.createdAt - a.createdAt;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? 1 : -1;
}

/**
 * Sorts items descending by (createdAt, id), applies an optional base64url
 * cursor, clamps limit to 1..50 (default 20), and returns the page slice with
 * nextCursor and hasMore metadata.
 */
export function paginateItems<T extends CursorPosition>(
  items: readonly T[],
  options: PaginateOptions = {}
): PaginatedResult<T> {
  const limit = clampLimit(options.limit);
  const sorted = [...items].sort(compareDescending);
  const decoded = decodeCursor(options.cursor);

  const afterCursor = decoded
    ? sorted.filter(
        (item) =>
          item.createdAt < decoded.createdAt ||
          (item.createdAt === decoded.createdAt && item.id < decoded.id)
      )
    : sorted;

  const pageItems = afterCursor.slice(0, limit);
  const hasMore = afterCursor.length > limit;
  const lastItem = pageItems[pageItems.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor({ createdAt: lastItem.createdAt, id: lastItem.id })
      : null;

  return {
    items: pageItems,
    nextCursor,
    hasMore,
  };
}

const ROLE_OVERRIDE_TAG_PATTERN =
  /<\|(?:system|assistant|user|developer|im_start|im_end|endoftext)\|?>|<\/?(?:system|assistant|user|developer|instructions|prompt|tool_call|tool_response)>|\[\/?INST\]|<<\/?SYS>>/gi;

const IGNORE_INSTRUCTIONS_PATTERN =
  /\b(?:ignore|disregard|forget)\s+(?:(?:all|any|the)\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?|directions?)\b/gi;

const ROLE_PREFIX_PATTERN = /\b(?:system|assistant|developer)\s*:/gi;

const CODE_FENCE_PATTERN = /`{3,}/g;

/**
 * Neutralizes common prompt-injection patterns in user captions while
 * preserving normal meme text and capping output length at 2200 characters.
 */
export function sanitizeCaptionForPrompt(caption: string): string {
  if (!caption) {
    return "";
  }

  let sanitized = caption
    .replace(CODE_FENCE_PATTERN, "'''")
    .replace(ROLE_OVERRIDE_TAG_PATTERN, "[filtered]")
    .replace(IGNORE_INSTRUCTIONS_PATTERN, "[filtered]")
    .replace(ROLE_PREFIX_PATTERN, "[filtered]");

  if (sanitized.length > MAX_CAPTION_LENGTH) {
    sanitized = sanitized.slice(0, MAX_CAPTION_LENGTH);
  }

  return sanitized;
}
