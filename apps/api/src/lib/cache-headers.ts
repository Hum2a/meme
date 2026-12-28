/**
 * HTTP Cache-Control policy helper for @meme/api (PRJ-5229).
 *
 * Pure, edge-safe helper with zero Node-only dependencies.
 */

export const CACHE_CONTROL_NO_STORE = "no-store";
export const CACHE_CONTROL_NO_CACHE = "no-cache";
export const CACHE_CONTROL_IMMUTABLE_ASSET =
  "public, max-age=31536000, immutable";
export const CACHE_CONTROL_SHARE_PAGE =
  "public, max-age=60, stale-while-revalidate=300";
export const CACHE_CONTROL_CDN_MEDIA =
  "public, max-age=86400, stale-while-revalidate=604800";
export const CACHE_CONTROL_PUBLIC_API =
  "public, max-age=30, stale-while-revalidate=120";

const PUBLIC_READ_API_PREFIXES = [
  "/api/v1/templates",
  "/api/v1/stats",
  "/api/v1/flags",
] as const;

function stripQueryAndHash(rawPath: string): string {
  const index = rawPath.search(/[?#]/);
  return index === -1 ? rawPath : rawPath.slice(0, index);
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * Returns the recommended `Cache-Control` header value for a given request
 * path and HTTP method (PRJ-5229).
 */
export function getCacheControlForPath(path: string, method = "GET"): string {
  if (method.toUpperCase() !== "GET") {
    return CACHE_CONTROL_NO_STORE;
  }

  const pathname = stripQueryAndHash(path);

  if (
    matchesPrefix(pathname, "/api/v1/auth") ||
    matchesPrefix(pathname, "/api/v1/admin")
  ) {
    return CACHE_CONTROL_NO_STORE;
  }

  if (pathname.startsWith("/assets/")) {
    return CACHE_CONTROL_IMMUTABLE_ASSET;
  }

  if (pathname === "/" || pathname === "/index.html") {
    return CACHE_CONTROL_NO_CACHE;
  }

  if (pathname.startsWith("/m/")) {
    return CACHE_CONTROL_SHARE_PAGE;
  }

  if (pathname.startsWith("/cdn/")) {
    return CACHE_CONTROL_CDN_MEDIA;
  }

  if (PUBLIC_READ_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) {
    return CACHE_CONTROL_PUBLIC_API;
  }

  return CACHE_CONTROL_NO_STORE;
}
