export const DEFAULT_PUBLIC_ORIGIN = "https://meme.humza.website";

export interface ShareNavigatorLike {
  canShare?: (data?: ShareData) => boolean;
  share?: (data?: ShareData) => Promise<void>;
}

export interface ShareMemeOptions {
  file: File;
  title?: string;
  text?: string;
  url?: string;
  navigatorLike?: ShareNavigatorLike | null;
  onFallbackDownload?: (file: File) => void | Promise<void>;
}

export type ShareMemeResult =
  | { method: "web-share" }
  | { method: "download-fallback" }
  | { method: "cancelled" };

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  return "name" in error && (error as { name?: unknown }).name === "AbortError";
}

function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (!trimmed) {
    throw new Error("Origin must be a non-empty URL");
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Origin must use http or https protocol");
  }
  return parsed.origin;
}

/**
 * Builds a clean, canonical deep link URL for a shared meme slug.
 */
export function buildDeepLinkUrl(
  slug: string,
  origin: string = DEFAULT_PUBLIC_ORIGIN,
): string {
  if (typeof slug !== "string") {
    throw new Error("Meme slug must be a string");
  }

  const normalizedSlug = slug.trim().replace(/^\/+|\/+$/g, "");
  if (!normalizedSlug) {
    throw new Error("Meme slug is required");
  }
  if (normalizedSlug === "." || normalizedSlug === "..") {
    throw new Error("Invalid meme slug");
  }

  const normalizedOrigin = normalizeOrigin(origin);
  return `${normalizedOrigin}/m/${encodeURIComponent(normalizedSlug)}`;
}

/**
 * Shares a generated meme file using the Web Share API when supported,
 * gracefully handling user cancellation (AbortError) and falling back
 * to download otherwise.
 */
export async function shareMemeFileOrFallback({
  file,
  title,
  text,
  url,
  navigatorLike,
  onFallbackDownload,
}: ShareMemeOptions): Promise<ShareMemeResult> {
  const nav: ShareNavigatorLike | null | undefined =
    navigatorLike === undefined
      ? typeof navigator !== "undefined"
        ? navigator
        : undefined
      : navigatorLike;

  const canUseWebShare =
    Boolean(nav) &&
    typeof nav?.share === "function" &&
    typeof nav?.canShare === "function" &&
    nav.canShare({ files: [file] });

  if (canUseWebShare && nav?.share) {
    const shareData: ShareData = {
      files: [file],
      ...(title !== undefined ? { title } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(url !== undefined ? { url } : {}),
    };

    try {
      await nav.share(shareData);
      return { method: "web-share" };
    } catch (error) {
      if (isAbortError(error)) {
        return { method: "cancelled" };
      }
    }
  }

  if (onFallbackDownload) {
    await onFallbackDownload(file);
  }
  return { method: "download-fallback" };
}
