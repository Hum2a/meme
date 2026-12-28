/**
 * Abuse guardrails, bot verification, and API-key anomaly detection helpers.
 *
 * Covers:
 * - PRJ-4367: Disposable email check, IP signup velocity limiter, Turnstile verifier
 * - PRJ-4395: Agent API key abuse/anomaly detection
 *
 * All helpers are edge-safe (no Node-only APIs) and safe to run on free-tier
 * deployments without external secrets configured.
 */

export const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "mailinator.com",
  "10minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "dispostable.com",
  "fakeinbox.com",
  "maildrop.cc",
  "throwawaymail.com",
  "mintemail.com",
  "mailnesia.com",
  "mohmal.com",
  "emailondeck.com",
]);

/**
 * Checks whether an email address belongs to a known disposable mail domain.
 * Matches exact domains and subdomains (e.g., `foo.mailinator.com`).
 */
export function isDisposableEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === normalized.length - 1) {
    return false;
  }

  const domain = normalized.slice(atIndex + 1).replace(/\.+$/, "");
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return true;
  }

  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) {
      return true;
    }
  }

  return false;
}

export interface SignupVelocityOptions {
  /** Maximum allowed signup attempts per IP within the rolling window. Default: 5. */
  maxPerHour?: number;
  /** Sliding window size in milliseconds. Default: 3_600_000 (1 hour). */
  windowMs?: number;
}

export interface SignupVelocityResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

const DEFAULT_SIGNUP_MAX_PER_HOUR = 5;
const DEFAULT_SIGNUP_WINDOW_MS = 60 * 60 * 1000;
const signupAttemptsByIp = new Map<string, number[]>();

/**
 * Clears the in-memory signup velocity window state (intended for tests).
 */
export function resetSignupVelocity(): void {
  signupAttemptsByIp.clear();
}

/**
 * Pure-memory sliding-window signup velocity tracker keyed by IP address.
 */
export function checkSignupVelocity(
  ip: string,
  nowMs: number = Date.now(),
  options: SignupVelocityOptions = {}
): SignupVelocityResult {
  const key = ip.trim() || "unknown";
  const maxPerHour = Math.max(1, options.maxPerHour ?? DEFAULT_SIGNUP_MAX_PER_HOUR);
  const windowMs = Math.max(1, options.windowMs ?? DEFAULT_SIGNUP_WINDOW_MS);
  const cutoff = nowMs - windowMs;

  const existing = signupAttemptsByIp.get(key) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxPerHour) {
    signupAttemptsByIp.set(key, active);
    const oldest = active[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return {
      allowed: false,
      count: active.length,
      retryAfterSeconds,
    };
  }

  active.push(nowMs);
  signupAttemptsByIp.set(key, active);

  // Best-effort cleanup when map grows large in long-lived isolates.
  if (signupAttemptsByIp.size > 5_000) {
    for (const [trackedIp, timestamps] of signupAttemptsByIp) {
      const pruned = timestamps.filter((ts) => ts > cutoff);
      if (pruned.length === 0) {
        signupAttemptsByIp.delete(trackedIp);
      } else {
        signupAttemptsByIp.set(trackedIp, pruned);
      }
    }
  }

  return {
    allowed: true,
    count: active.length,
    retryAfterSeconds: 0,
  };
}

export interface TurnstileVerificationResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  errorCodes?: string[];
}

interface TurnstileSiteverifyResponse {
  success?: boolean;
  "error-codes"?: string[];
}

/**
 * Verifies a Cloudflare Turnstile token against Siteverify.
 *
 * - Free-tier / local-dev safe: returns `{ ok: true, skipped: true }` when `secretKey` is unset.
 * - Fails closed: returns `{ ok: false, error: "missing_token" }` when `secretKey` is set
 *   and `token` is missing or blank.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  secretKey: string | undefined,
  fetchImpl: typeof fetch = fetch
): Promise<TurnstileVerificationResult> {
  const trimmedSecret = secretKey?.trim();
  if (!trimmedSecret) {
    return { ok: true, skipped: true };
  }

  const trimmedToken = token?.trim();
  if (!trimmedToken) {
    return { ok: false, error: "missing_token" };
  }

  try {
    const body = new URLSearchParams({
      secret: trimmedSecret,
      response: trimmedToken,
    });

    const response = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      return { ok: false, error: `siteverify_http_${response.status}` };
    }

    const payload = (await response.json()) as TurnstileSiteverifyResponse;
    if (payload.success === true) {
      return { ok: true };
    }

    return {
      ok: false,
      error: "verification_failed",
      errorCodes: payload["error-codes"] ?? [],
    };
  } catch {
    return { ok: false, error: "siteverify_network_error" };
  }
}

export interface AgentKeyEvent {
  keyPrefix: string;
  status: number;
  ts: number;
}

export interface FlaggedAgentKey {
  keyPrefix: string;
  reason: string;
  total: number;
  errors: number;
}

export interface AgentKeyAnomalyOptions {
  /** Minimum events in window before evaluating error ratio. Default: 10. */
  minRequests?: number;
  /** Fraction of 401/403/429 responses required to flag a key. Default: 0.5. */
  errorRatioThreshold?: number;
  /** Total request burst count in window that flags a key regardless of status. Default: 100. */
  burstThreshold?: number;
}

export interface AgentKeyAnomalyReport {
  flagged: FlaggedAgentKey[];
}

const DEFAULT_ANOMALY_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MIN_REQUESTS = 10;
const DEFAULT_ERROR_RATIO_THRESHOLD = 0.5;
const DEFAULT_BURST_THRESHOLD = 100;

/**
 * Flags agent API keys exhibiting abnormal auth/rate-limit error ratios (401/403/429)
 * or excessive request bursts within a rolling time window.
 */
export function detectAgentKeyAnomaly(
  events: AgentKeyEvent[],
  windowMs: number = DEFAULT_ANOMALY_WINDOW_MS,
  options: AgentKeyAnomalyOptions = {}
): AgentKeyAnomalyReport {
  if (events.length === 0) {
    return { flagged: [] };
  }

  const minRequests = options.minRequests ?? DEFAULT_MIN_REQUESTS;
  const errorRatioThreshold = options.errorRatioThreshold ?? DEFAULT_ERROR_RATIO_THRESHOLD;
  const burstThreshold = options.burstThreshold ?? DEFAULT_BURST_THRESHOLD;

  let maxTs = events[0].ts;
  for (let i = 1; i < events.length; i++) {
    if (events[i].ts > maxTs) {
      maxTs = events[i].ts;
    }
  }
  const cutoff = maxTs - Math.max(1, windowMs);

  const stats = new Map<string, { total: number; errors: number }>();
  for (const event of events) {
    if (event.ts < cutoff) {
      continue;
    }
    const entry = stats.get(event.keyPrefix) ?? { total: 0, errors: 0 };
    entry.total += 1;
    if (event.status === 401 || event.status === 403 || event.status === 429) {
      entry.errors += 1;
    }
    stats.set(event.keyPrefix, entry);
  }

  const flagged: FlaggedAgentKey[] = [];
  for (const [keyPrefix, { total, errors }] of stats) {
    const errorRatio = total > 0 ? errors / total : 0;
    const isHighErrorRatio = total >= minRequests && errorRatio >= errorRatioThreshold;
    const isBurst = total >= burstThreshold;

    if (isHighErrorRatio && isBurst) {
      flagged.push({
        keyPrefix,
        reason: "high_error_ratio_and_burst",
        total,
        errors,
      });
    } else if (isHighErrorRatio) {
      flagged.push({
        keyPrefix,
        reason: "high_error_ratio",
        total,
        errors,
      });
    } else if (isBurst) {
      flagged.push({
        keyPrefix,
        reason: "burst_volume",
        total,
        errors,
      });
    }
  }

  return { flagged };
}
