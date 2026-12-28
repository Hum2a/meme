export const INSTALL_DISMISS_STORAGE_KEY = "meme-pwa-install-dismissed-at-v1";
export const DEFAULT_INSTALL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export interface PwaStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface InstallPromptEligibilityOptions {
  storage?: PwaStorageLike | null;
  isStandalone?: boolean;
  hasDeferredPrompt?: boolean;
  now?: number;
  cooldownMs?: number;
}

export interface IosSafariEnv {
  userAgent?: string;
  maxTouchPoints?: number;
  isStandalone?: boolean;
}

export interface ShareTargetPayload {
  title: string | null;
  text: string | null;
  url: string | null;
}

/**
 * Determine whether the deferred PWA install prompt should be shown.
 * Respects standalone mode, prompt availability, and dismissal cooldown.
 */
export function shouldShowInstallPrompt(
  options: InstallPromptEligibilityOptions = {},
): boolean {
  const {
    storage,
    isStandalone = false,
    hasDeferredPrompt = true,
    now = Date.now(),
    cooldownMs = DEFAULT_INSTALL_COOLDOWN_MS,
  } = options;

  if (isStandalone || !hasDeferredPrompt) {
    return false;
  }

  if (!storage || !Number.isFinite(now) || !Number.isFinite(cooldownMs) || cooldownMs <= 0) {
    return true;
  }

  try {
    const raw = storage.getItem(INSTALL_DISMISS_STORAGE_KEY);
    if (!raw) {
      return true;
    }
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt) || dismissedAt < 0) {
      return true;
    }
    return now - dismissedAt >= cooldownMs;
  } catch {
    return true;
  }
}

/**
 * Record the timestamp of a PWA install prompt dismissal.
 * Returns `false` if storage is unavailable or throws.
 */
export function recordInstallDismissal(
  storage: PwaStorageLike | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!storage || !Number.isFinite(now) || now < 0) {
    return false;
  }
  try {
    storage.setItem(INSTALL_DISMISS_STORAGE_KEY, String(Math.floor(now)));
    return true;
  } catch {
    return false;
  }
}

const NON_SAFARI_IOS_BROWSER_RE = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|YaBrowser|GSA/i;

/**
 * Detect whether the current environment is iOS/iPadOS Safari (not standalone),
 * where manual "Share -> Add to Home Screen" instructions are needed.
 */
export function isIosSafari(env?: IosSafariEnv): boolean {
  const nav =
    typeof globalThis !== "undefined" && "navigator" in globalThis
      ? (globalThis.navigator as { userAgent?: string; maxTouchPoints?: number })
      : undefined;

  const isStandalone = env?.isStandalone ?? false;
  if (isStandalone) {
    return false;
  }

  const userAgent = env?.userAgent ?? nav?.userAgent ?? "";
  const maxTouchPoints = env?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;

  if (!userAgent) {
    return false;
  }

  const isIosDevice =
    /iP(hone|ad|od)/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);

  if (!isIosDevice) {
    return false;
  }

  if (NON_SAFARI_IOS_BROWSER_RE.test(userAgent)) {
    return false;
  }

  return /AppleWebKit/i.test(userAgent) && /Safari/i.test(userAgent);
}

function normalizeOptionalString(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseSafeHttpUrl(value: string | null): string | null {
  const trimmed = normalizeOptionalString(value);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function toSearchParams(input: string | URLSearchParams | null | undefined): URLSearchParams {
  if (!input) {
    return new URLSearchParams();
  }
  if (input instanceof URLSearchParams) {
    return input;
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return new URLSearchParams();
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).searchParams;
    } catch {
      return new URLSearchParams();
    }
  }
  return new URLSearchParams(trimmed.startsWith("?") ? trimmed.slice(1) : trimmed);
}

/**
 * Parse Web Share Target query parameters (`title`, `text`, `url`).
 * Sanitizes URLs to `http:`/`https:` only and normalizes empty strings to `null`.
 */
export function parseShareTargetParams(
  input: string | URLSearchParams | null | undefined,
): ShareTargetPayload {
  const params = toSearchParams(input);
  return {
    title: normalizeOptionalString(params.get("title")),
    text: normalizeOptionalString(params.get("text")),
    url: parseSafeHttpUrl(params.get("url")),
  };
}
