/**
 * Remote URL image import guard — default OFF at launch.
 * Reuses SSRF target URL validation from `./webhooks`.
 *
 * Covers:
 * - PRJ-5005: SSRF protection for remote URL imports
 * - PRJ-5006: Response size cap, raster content-type allowlist, and redirect cap
 * - PRJ-5007: Default-off feature flag gate
 */

import { validateWebhookTargetUrl } from "./webhooks";

export const REMOTE_IMPORT_ENABLED_DEFAULT = false;

export const REMOTE_IMPORT_LIMITS = {
  timeoutMs: 5000,
  maxBytes: 8 * 1024 * 1024,
  maxRedirects: 2,
  allowedContentTypes: ["image/png", "image/jpeg", "image/webp"] as const,
} as const;

export type AllowedRemoteImportContentType =
  (typeof REMOTE_IMPORT_LIMITS.allowedContentTypes)[number];

const ALLOWED_CONTENT_TYPES = new Set<string>(REMOTE_IMPORT_LIMITS.allowedContentTypes);

export interface ValidateRemoteImportRequestInput {
  url: string;
  featureEnabled?: boolean;
}

export type RemoteImportRequestValidationResult =
  | { ok: true; url: string }
  | { ok: false; error: string; message: string };

export interface ValidateRemoteImportResponseInput {
  status: number;
  contentType?: string | null;
  contentLength?: number | null;
  redirectCount?: number;
}

export type RemoteImportResponseValidationResult =
  | {
      ok: true;
      contentType: AllowedRemoteImportContentType;
      contentLength: number | null;
    }
  | {
      ok: false;
      error:
        | "too_many_redirects"
        | "invalid_status"
        | "disallowed_content_type"
        | "invalid_content_length"
        | "payload_too_large";
      message: string;
    };

function normalizeContentType(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  return raw.split(";")[0].trim().toLowerCase();
}

/**
 * Validates a remote image import request against the feature gate (PRJ-5007)
 * and SSRF rules (PRJ-5005) by delegating URL checks to `validateWebhookTargetUrl`.
 */
export function validateRemoteImportRequest(
  input: ValidateRemoteImportRequestInput
): RemoteImportRequestValidationResult {
  const featureEnabled = input.featureEnabled ?? REMOTE_IMPORT_ENABLED_DEFAULT;

  if (!featureEnabled) {
    return {
      ok: false,
      error: "remote_import_disabled",
      message: "Remote URL import is disabled.",
    };
  }

  return validateWebhookTargetUrl(input.url);
}

/**
 * Validates a remote image import HTTP response against redirect count,
 * HTTP status, raster content-type allowlist, and byte size cap (PRJ-5006).
 */
export function validateRemoteImportResponse(
  input: ValidateRemoteImportResponseInput
): RemoteImportResponseValidationResult {
  const redirectCount = input.redirectCount ?? 0;
  if (!Number.isFinite(redirectCount) || redirectCount < 0 || redirectCount > REMOTE_IMPORT_LIMITS.maxRedirects) {
    return {
      ok: false,
      error: "too_many_redirects",
      message: `Remote import exceeded maximum redirect limit (${REMOTE_IMPORT_LIMITS.maxRedirects}).`,
    };
  }

  if (!Number.isFinite(input.status) || input.status < 200 || input.status >= 300) {
    return {
      ok: false,
      error: "invalid_status",
      message: `Remote import returned unexpected HTTP status (${input.status}).`,
    };
  }

  const normalizedType = normalizeContentType(input.contentType);
  if (!ALLOWED_CONTENT_TYPES.has(normalizedType)) {
    return {
      ok: false,
      error: "disallowed_content_type",
      message: `Remote import content-type "${normalizedType || "missing"}" is not allowed.`,
    };
  }

  const contentLength = input.contentLength ?? null;
  if (contentLength !== null) {
    if (!Number.isFinite(contentLength) || contentLength < 0) {
      return {
        ok: false,
        error: "invalid_content_length",
        message: `Remote import content-length (${contentLength}) is invalid.`,
      };
    }
    if (contentLength > REMOTE_IMPORT_LIMITS.maxBytes) {
      return {
        ok: false,
        error: "payload_too_large",
        message: `Remote import exceeded maximum size limit (${REMOTE_IMPORT_LIMITS.maxBytes} bytes).`,
      };
    }
  }

  return {
    ok: true,
    contentType: normalizedType as AllowedRemoteImportContentType,
    contentLength,
  };
}
