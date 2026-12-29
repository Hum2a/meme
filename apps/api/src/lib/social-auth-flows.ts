/**
 * Social auth flows, OAuth PKCE adapters, multi-provider identity linking,
 * device session management, account export/disposition planning, and auth
 * abuse step-up evaluation for @meme/api.
 *
 * Covers: PRJ-4870, PRJ-4871, PRJ-4872, PRJ-4873, PRJ-4874, PRJ-4875,
 *         PRJ-4876, PRJ-4878, PRJ-4879
 *
 * Edge-safe (Web Crypto only, zero Node-only dependencies), fails closed when
 * OAuth secrets are absent, and never logs tokens or secrets.
 */

import {
  checkSignupVelocity,
  isDisposableEmail,
  type SignupVelocityOptions,
  type SignupVelocityResult,
} from "./abuse-guard";
import { stripSensitiveFields } from "./account-self-serve";
import { randomToken, sha256Hex } from "./auth";

/* -------------------------------------------------------------------------- */
/* Shared Helpers                                                             */
/* -------------------------------------------------------------------------- */

const DEFAULT_GUEST_CLAIM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_MAGIC_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAGIC_LINK_COOLDOWN_MS = 60 * 1000; // 60 seconds
const DEFAULT_OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const EXTRA_SENSITIVE_EXPORT_FIELDS = new Set([
  "token",
  "token_hash",
  "tokenHash",
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "idToken",
  "id_token",
  "codeVerifier",
  "code_verifier",
  "clientSecret",
  "client_secret",
  "oauthToken",
  "oauth_token",
  "apiKey",
  "api_key",
  "claimTokenHash",
  "password",
]);

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmailFormat(email: string): boolean {
  const normalized = normalizeEmail(email);
  const atIndex = normalized.indexOf("@");
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf("@")) return false;
  const domain = normalized.slice(atIndex + 1);
  return domain.length >= 3 && domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function computePkceChallengeS256(codeVerifier: string): Promise<string> {
  const data = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toBase64Url(new Uint8Array(digest));
}

function isAllowedRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function deepStripAuthSecrets<T>(value: T): T {
  const firstPass = stripSensitiveFields(value);
  if (Array.isArray(firstPass)) {
    return firstPass.map((item) => deepStripAuthSecrets(item)) as unknown as T;
  }
  if (firstPass !== null && typeof firstPass === "object") {
    if (firstPass instanceof Date) {
      return new Date(firstPass.getTime()) as unknown as T;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(firstPass as Record<string, unknown>)) {
      if (EXTRA_SENSITIVE_EXPORT_FIELDS.has(key)) continue;
      cleaned[key] = deepStripAuthSecrets(entry);
    }
    return cleaned as T;
  }
  return firstPass;
}

/* -------------------------------------------------------------------------- */
/* 1. Guest Meme Creation & Claim-on-Signup Handoff Store                     */
/* -------------------------------------------------------------------------- */

export interface GuestMemeDraft {
  id: string;
  guestId: string;
  slug: string;
  title: string;
  metadata?: Record<string, unknown>;
  createdAtMs: number;
  expiresAtMs: number;
  claimedByUserId: string | null;
  claimedAtMs: number | null;
}

export interface CreateGuestMemeInput {
  guestId: string;
  title: string;
  slug?: string;
  metadata?: Record<string, unknown>;
  nowMs?: number;
  ttlMs?: number;
}

export interface GuestClaimHandoff {
  guestId: string;
  claimToken: string;
  expiresAtMs: number;
  memeCount: number;
}

export type ClaimGuestMemesResult =
  | {
      ok: true;
      guestId: string;
      userId: string;
      claimedMemes: GuestMemeDraft[];
      claimedCount: number;
    }
  | {
      ok: false;
      error: "invalid_input" | "invalid_token" | "expired" | "already_claimed";
    };

interface StoredGuestClaimToken {
  guestId: string;
  tokenHash: string;
  createdAtMs: number;
  expiresAtMs: number;
  consumedAtMs: number | null;
  claimedByUserId: string | null;
}

export interface GuestClaimStoreOptions {
  defaultTtlMs?: number;
}

/**
 * In-memory store supporting guest meme drafts and single-use, expiring
 * claim-on-signup handoff tokens. Stores only SHA-256 token hashes.
 */
export class InMemoryGuestClaimStore {
  private readonly defaultTtlMs: number;
  private readonly draftsByGuest = new Map<string, GuestMemeDraft[]>();
  private readonly claimsByHash = new Map<string, StoredGuestClaimToken>();
  private sequence = 0;

  constructor(options: GuestClaimStoreOptions = {}) {
    this.defaultTtlMs = options.defaultTtlMs ?? DEFAULT_GUEST_CLAIM_TTL_MS;
  }

  createGuestMeme(input: CreateGuestMemeInput): GuestMemeDraft {
    const guestId = input.guestId.trim();
    if (!guestId) {
      throw new Error("guestId is required");
    }
    const title = input.title.trim();
    if (!title) {
      throw new Error("title is required");
    }
    const nowMs = input.nowMs ?? Date.now();
    const ttlMs = Math.max(1, input.ttlMs ?? this.defaultTtlMs);
    this.sequence += 1;

    const draft: GuestMemeDraft = {
      id: `gmeme_${this.sequence}_${randomToken(4)}`,
      guestId,
      slug: input.slug?.trim() || `guest-${randomToken(4)}`,
      title,
      ...(input.metadata ? { metadata: deepStripAuthSecrets(input.metadata) } : {}),
      createdAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      claimedByUserId: null,
      claimedAtMs: null,
    };

    const existing = this.draftsByGuest.get(guestId) ?? [];
    existing.push(draft);
    this.draftsByGuest.set(guestId, existing);
    return { ...draft };
  }

  listGuestMemes(guestId: string, nowMs: number = Date.now()): GuestMemeDraft[] {
    const list = this.draftsByGuest.get(guestId.trim()) ?? [];
    return list
      .filter((draft) => draft.claimedByUserId === null && draft.expiresAtMs > nowMs)
      .map((draft) => ({ ...draft }));
  }

  async createClaimToken(
    guestId: string,
    nowMs: number = Date.now(),
    ttlMs: number = this.defaultTtlMs
  ): Promise<GuestClaimHandoff> {
    const normalizedGuestId = guestId.trim();
    if (!normalizedGuestId) {
      throw new Error("guestId is required");
    }

    const activeMemes = this.listGuestMemes(normalizedGuestId, nowMs);
    const claimToken = randomBase64Url(32);
    const tokenHash = await sha256Hex(claimToken);
    const expiresAtMs = nowMs + Math.max(1, ttlMs);

    this.claimsByHash.set(tokenHash, {
      guestId: normalizedGuestId,
      tokenHash,
      createdAtMs: nowMs,
      expiresAtMs,
      consumedAtMs: null,
      claimedByUserId: null,
    });

    return {
      guestId: normalizedGuestId,
      claimToken,
      expiresAtMs,
      memeCount: activeMemes.length,
    };
  }

  async claimForUser(
    claimToken: string,
    userId: string,
    nowMs: number = Date.now()
  ): Promise<ClaimGuestMemesResult> {
    const trimmedToken = claimToken.trim();
    const trimmedUserId = userId.trim();
    if (!trimmedToken || !trimmedUserId) {
      return { ok: false, error: "invalid_input" };
    }

    const candidateHash = await sha256Hex(trimmedToken);
    let record: StoredGuestClaimToken | undefined;
    for (const [storedHash, stored] of this.claimsByHash) {
      if (constantTimeEqual(candidateHash, storedHash)) {
        record = stored;
        break;
      }
    }

    if (!record) {
      return { ok: false, error: "invalid_token" };
    }

    if (record.consumedAtMs !== null) {
      return { ok: false, error: "already_claimed" };
    }

    if (nowMs >= record.expiresAtMs) {
      return { ok: false, error: "expired" };
    }

    record.consumedAtMs = nowMs;
    record.claimedByUserId = trimmedUserId;

    const drafts = this.draftsByGuest.get(record.guestId) ?? [];
    const claimedMemes: GuestMemeDraft[] = [];
    for (const draft of drafts) {
      if (draft.claimedByUserId === null && draft.expiresAtMs > nowMs) {
        draft.claimedByUserId = trimmedUserId;
        draft.claimedAtMs = nowMs;
        claimedMemes.push({ ...draft });
      }
    }

    return {
      ok: true,
      guestId: record.guestId,
      userId: trimmedUserId,
      claimedMemes,
      claimedCount: claimedMemes.length,
    };
  }

  pruneExpired(nowMs: number = Date.now()): number {
    let removed = 0;
    for (const [guestId, drafts] of this.draftsByGuest) {
      const kept = drafts.filter((d) => d.claimedByUserId !== null || d.expiresAtMs > nowMs);
      removed += drafts.length - kept.length;
      if (kept.length === 0) {
        this.draftsByGuest.delete(guestId);
      } else {
        this.draftsByGuest.set(guestId, kept);
      }
    }
    for (const [hash, record] of this.claimsByHash) {
      if (nowMs >= record.expiresAtMs && record.consumedAtMs === null) {
        this.claimsByHash.delete(hash);
        removed += 1;
      }
    }
    return removed;
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Magic-Link Email Sign-In Store (Expiry & Resend Cooldown)               */
/* -------------------------------------------------------------------------- */

export interface MagicLinkStoreOptions {
  ttlMs?: number;
  resendCooldownMs?: number;
}

export interface IssueMagicLinkInput {
  email: string;
  redirectTo?: string;
  nowMs?: number;
  ttlMs?: number;
}

export type IssueMagicLinkResult =
  | {
      ok: true;
      email: string;
      token: string;
      expiresAtMs: number;
      nextResendAllowedAtMs: number;
    }
  | {
      ok: false;
      error: "invalid_email";
    }
  | {
      ok: false;
      error: "cooldown";
      retryAfterMs: number;
      nextResendAllowedAtMs: number;
    };

export type VerifyMagicLinkResult =
  | {
      ok: true;
      email: string;
      redirectTo?: string;
      issuedAtMs: number;
    }
  | {
      ok: false;
      error: "invalid_token" | "expired" | "already_used" | "superseded";
    };

interface StoredMagicLink {
  email: string;
  tokenHash: string;
  issuedAtMs: number;
  expiresAtMs: number;
  redirectTo?: string;
  consumedAtMs: number | null;
  superseded: boolean;
}

/**
 * In-memory magic-link email sign-in token store with per-email resend
 * cooldown, expiry, superseding of older links, and single-use verification.
 */
export class InMemoryMagicLinkStore {
  private readonly ttlMs: number;
  private readonly resendCooldownMs: number;
  private readonly byHash = new Map<string, StoredMagicLink>();
  private readonly latestByEmail = new Map<string, StoredMagicLink>();

  constructor(options: MagicLinkStoreOptions = {}) {
    this.ttlMs = Math.max(1, options.ttlMs ?? DEFAULT_MAGIC_LINK_TTL_MS);
    this.resendCooldownMs = Math.max(
      0,
      options.resendCooldownMs ?? DEFAULT_MAGIC_LINK_COOLDOWN_MS
    );
  }

  async issue(input: IssueMagicLinkInput): Promise<IssueMagicLinkResult> {
    const email = normalizeEmail(input.email);
    if (!isValidEmailFormat(email)) {
      return { ok: false, error: "invalid_email" };
    }

    const nowMs = input.nowMs ?? Date.now();
    const previous = this.latestByEmail.get(email);
    if (previous) {
      const nextResendAllowedAtMs = previous.issuedAtMs + this.resendCooldownMs;
      if (nowMs < nextResendAllowedAtMs) {
        return {
          ok: false,
          error: "cooldown",
          retryAfterMs: nextResendAllowedAtMs - nowMs,
          nextResendAllowedAtMs,
        };
      }
      previous.superseded = true;
    }

    const token = randomBase64Url(32);
    const tokenHash = await sha256Hex(token);
    const ttlMs = Math.max(1, input.ttlMs ?? this.ttlMs);
    const record: StoredMagicLink = {
      email,
      tokenHash,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      redirectTo: input.redirectTo?.trim() || undefined,
      consumedAtMs: null,
      superseded: false,
    };

    this.byHash.set(tokenHash, record);
    this.latestByEmail.set(email, record);

    return {
      ok: true,
      email,
      token,
      expiresAtMs: record.expiresAtMs,
      nextResendAllowedAtMs: nowMs + this.resendCooldownMs,
    };
  }

  async verify(rawToken: string, nowMs: number = Date.now()): Promise<VerifyMagicLinkResult> {
    const trimmed = rawToken.trim();
    if (!trimmed) {
      return { ok: false, error: "invalid_token" };
    }

    const candidateHash = await sha256Hex(trimmed);
    let record: StoredMagicLink | undefined;
    for (const [storedHash, stored] of this.byHash) {
      if (constantTimeEqual(candidateHash, storedHash)) {
        record = stored;
        break;
      }
    }

    if (!record) {
      return { ok: false, error: "invalid_token" };
    }
    if (record.superseded) {
      return { ok: false, error: "superseded" };
    }
    if (record.consumedAtMs !== null) {
      return { ok: false, error: "already_used" };
    }
    if (nowMs >= record.expiresAtMs) {
      return { ok: false, error: "expired" };
    }

    record.consumedAtMs = nowMs;
    return {
      ok: true,
      email: record.email,
      ...(record.redirectTo ? { redirectTo: record.redirectTo } : {}),
      issuedAtMs: record.issuedAtMs,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* 3. Env-Gated OAuth PKCE/State Adapters (google, discord, github)           */
/* -------------------------------------------------------------------------- */

export type SocialOAuthProvider = "google" | "discord" | "github";

export interface OAuthEnvConfig {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

interface OAuthProviderSpec {
  provider: SocialOAuthProvider;
  clientIdEnv: keyof OAuthEnvConfig;
  clientSecretEnv: keyof OAuthEnvConfig;
  authorizeUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  defaultScopes: readonly string[];
  includeScopeSeparator: string;
}

export const OAUTH_PROVIDER_SPECS: Record<SocialOAuthProvider, OAuthProviderSpec> = {
  google: {
    provider: "google",
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    defaultScopes: ["openid", "email", "profile"],
    includeScopeSeparator: " ",
  },
  discord: {
    provider: "discord",
    clientIdEnv: "DISCORD_CLIENT_ID",
    clientSecretEnv: "DISCORD_CLIENT_SECRET",
    authorizeUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/v10/oauth2/token",
    userInfoUrl: "https://discord.com/api/v10/users/@me",
    defaultScopes: ["identify", "email"],
    includeScopeSeparator: " ",
  },
  github: {
    provider: "github",
    clientIdEnv: "GITHUB_CLIENT_ID",
    clientSecretEnv: "GITHUB_CLIENT_SECRET",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    userInfoUrl: "https://api.github.com/user",
    defaultScopes: ["read:user", "user:email"],
    includeScopeSeparator: " ",
  },
};

export interface OAuthProviderCredentialsCheck {
  configured: boolean;
  provider: SocialOAuthProvider;
  clientId?: string;
  clientSecret?: string;
  missingEnv: string[];
}

export function checkOAuthProviderEnv(
  provider: SocialOAuthProvider,
  env: OAuthEnvConfig
): OAuthProviderCredentialsCheck {
  const spec = OAUTH_PROVIDER_SPECS[provider];
  const clientId = env[spec.clientIdEnv]?.trim() || "";
  const clientSecret = env[spec.clientSecretEnv]?.trim() || "";
  const missingEnv: string[] = [];

  if (!clientId) missingEnv.push(spec.clientIdEnv);
  if (!clientSecret) missingEnv.push(spec.clientSecretEnv);

  if (missingEnv.length > 0) {
    return { configured: false, provider, missingEnv };
  }

  return { configured: true, provider, clientId, clientSecret, missingEnv: [] };
}

export interface BuildOAuthAuthUrlInput {
  provider: SocialOAuthProvider;
  env: OAuthEnvConfig;
  redirectUri: string;
  scopes?: readonly string[];
  state?: string;
  codeVerifier?: string;
  nowMs?: number;
  stateTtlMs?: number;
}

export type BuildOAuthAuthUrlResult =
  | {
      ok: true;
      provider: SocialOAuthProvider;
      url: string;
      state: string;
      codeVerifier: string;
      codeChallenge: string;
      codeChallengeMethod: "S256";
      redirectUri: string;
      scopes: string[];
      expiresAtMs: number;
    }
  | {
      ok: false;
      provider: SocialOAuthProvider;
      error: "not_configured";
      missingEnv: string[];
    }
  | {
      ok: false;
      provider: SocialOAuthProvider;
      error: "invalid_redirect_uri";
    };

/**
 * Builds an env-gated OAuth 2.0 authorization URL with PKCE (S256) and CSRF state.
 * Fails closed with `not_configured` and `missingEnv` when provider credentials are absent.
 */
export async function buildOAuthAuthUrl(
  input: BuildOAuthAuthUrlInput
): Promise<BuildOAuthAuthUrlResult> {
  const creds = checkOAuthProviderEnv(input.provider, input.env);
  if (!creds.configured || !creds.clientId) {
    return {
      ok: false,
      provider: input.provider,
      error: "not_configured",
      missingEnv: creds.missingEnv,
    };
  }

  const redirectUri = input.redirectUri.trim();
  if (!isAllowedRedirectUri(redirectUri)) {
    return {
      ok: false,
      provider: input.provider,
      error: "invalid_redirect_uri",
    };
  }

  const spec = OAUTH_PROVIDER_SPECS[input.provider];
  const scopes = [...(input.scopes && input.scopes.length > 0 ? input.scopes : spec.defaultScopes)];
  const state = input.state?.trim() || randomBase64Url(24);
  const codeVerifier = input.codeVerifier?.trim() || randomBase64Url(32);
  const codeChallenge = await computePkceChallengeS256(codeVerifier);
  const nowMs = input.nowMs ?? Date.now();
  const stateTtlMs = Math.max(1, input.stateTtlMs ?? DEFAULT_OAUTH_STATE_TTL_MS);

  const authUrl = new URL(spec.authorizeUrl);
  authUrl.searchParams.set("client_id", creds.clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scopes.join(spec.includeScopeSeparator));
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  if (input.provider === "google") {
    authUrl.searchParams.set("access_type", "online");
    authUrl.searchParams.set("prompt", "select_account");
  }

  return {
    ok: true,
    provider: input.provider,
    url: authUrl.toString(),
    state,
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
    redirectUri,
    scopes,
    expiresAtMs: nowMs + stateTtlMs,
  };
}

export interface ExpectedOAuthState {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAtMs: number;
}

export interface OAuthCallbackProfile {
  provider: SocialOAuthProvider;
  providerAccountId: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  avatarUrl: string | null;
}

export interface VerifyOAuthCallbackInput {
  provider: SocialOAuthProvider;
  env: OAuthEnvConfig;
  code?: string | null;
  state?: string | null;
  providerError?: string | null;
  providerErrorDescription?: string | null;
  expected: ExpectedOAuthState;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}

export type VerifyOAuthCallbackResult =
  | {
      ok: true;
      provider: SocialOAuthProvider;
      profile: OAuthCallbackProfile;
    }
  | {
      ok: false;
      provider: SocialOAuthProvider;
      error: "not_configured";
      missingEnv: string[];
    }
  | {
      ok: false;
      provider: SocialOAuthProvider;
      error:
        | "provider_error"
        | "missing_params"
        | "state_expired"
        | "state_mismatch"
        | "invalid_redirect_uri"
        | "token_exchange_failed"
        | "userinfo_failed"
        | "network_error";
      message?: string;
    };

interface OAuthTokenPayload {
  access_token?: string;
  error?: string;
}

interface GitHubEmailRecord {
  email?: string;
  primary?: boolean;
  verified?: boolean;
}

function mapProviderProfile(
  provider: SocialOAuthProvider,
  raw: Record<string, unknown>,
  fallbackEmail?: { email: string; verified: boolean } | null
): OAuthCallbackProfile | null {
  if (provider === "google") {
    const sub = typeof raw.sub === "string" ? raw.sub.trim() : "";
    if (!sub) return null;
    return {
      provider,
      providerAccountId: sub,
      email: typeof raw.email === "string" ? normalizeEmail(raw.email) : null,
      emailVerified: raw.email_verified === true,
      name: typeof raw.name === "string" ? raw.name : null,
      avatarUrl: typeof raw.picture === "string" ? raw.picture : null,
    };
  }

  if (provider === "discord") {
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    const avatarHash = typeof raw.avatar === "string" ? raw.avatar : null;
    const name =
      typeof raw.global_name === "string"
        ? raw.global_name
        : typeof raw.username === "string"
          ? raw.username
          : null;
    return {
      provider,
      providerAccountId: id,
      email: typeof raw.email === "string" ? normalizeEmail(raw.email) : null,
      emailVerified: raw.verified === true,
      name,
      avatarUrl: avatarHash ? `https://cdn.discordapp.com/avatars/${id}/${avatarHash}.png` : null,
    };
  }

  // github
  const rawId = raw.id;
  const id =
    typeof rawId === "number" && Number.isFinite(rawId)
      ? String(rawId)
      : typeof rawId === "string"
        ? rawId.trim()
        : "";
  if (!id) return null;
  const directEmail =
    typeof raw.email === "string" && raw.email.trim() ? normalizeEmail(raw.email) : null;
  const resolvedEmail = directEmail ?? fallbackEmail?.email ?? null;
  const emailVerified = fallbackEmail?.verified === true || (directEmail !== null && raw.email_verified === true);
  return {
    provider,
    providerAccountId: id,
    email: resolvedEmail,
    emailVerified,
    name:
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name
        : typeof raw.login === "string"
          ? raw.login
          : null,
    avatarUrl: typeof raw.avatar_url === "string" ? raw.avatar_url : null,
  };
}

/**
 * Verifies an OAuth callback (env check, CSRF state, expiry, PKCE code exchange,
 * and normalized profile fetch). Fails closed without leaking tokens or secrets.
 */
export async function verifyOAuthCallback(
  input: VerifyOAuthCallbackInput
): Promise<VerifyOAuthCallbackResult> {
  const creds = checkOAuthProviderEnv(input.provider, input.env);
  if (!creds.configured || !creds.clientId || !creds.clientSecret) {
    return {
      ok: false,
      provider: input.provider,
      error: "not_configured",
      missingEnv: creds.missingEnv,
    };
  }

  if (input.providerError?.trim()) {
    return {
      ok: false,
      provider: input.provider,
      error: "provider_error",
      message: input.providerErrorDescription?.trim() || input.providerError.trim(),
    };
  }

  const code = input.code?.trim() ?? "";
  const state = input.state?.trim() ?? "";
  if (!code || !state) {
    return {
      ok: false,
      provider: input.provider,
      error: "missing_params",
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  if (!Number.isFinite(input.expected.expiresAtMs) || nowMs >= input.expected.expiresAtMs) {
    return {
      ok: false,
      provider: input.provider,
      error: "state_expired",
    };
  }

  if (!constantTimeEqual(state, input.expected.state)) {
    return {
      ok: false,
      provider: input.provider,
      error: "state_mismatch",
    };
  }

  if (!isAllowedRedirectUri(input.expected.redirectUri)) {
    return {
      ok: false,
      provider: input.provider,
      error: "invalid_redirect_uri",
    };
  }

  const spec = OAUTH_PROVIDER_SPECS[input.provider];
  const fetchImpl = input.fetchImpl ?? fetch;

  try {
    const tokenBody = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: input.expected.redirectUri,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code_verifier: input.expected.codeVerifier,
    });

    const tokenRes = await fetchImpl(spec.tokenUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: tokenBody.toString(),
    });

    if (!tokenRes.ok) {
      return {
        ok: false,
        provider: input.provider,
        error: "token_exchange_failed",
      };
    }

    const tokenPayload = (await tokenRes.json()) as OAuthTokenPayload;
    const accessToken =
      typeof tokenPayload.access_token === "string" ? tokenPayload.access_token.trim() : "";
    if (!accessToken) {
      return {
        ok: false,
        provider: input.provider,
        error: "token_exchange_failed",
      };
    }

    const profileRes = await fetchImpl(spec.userInfoUrl, {
      method: "GET",
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
        ...(input.provider === "github" ? { "user-agent": "meme-api-oauth" } : {}),
      },
    });

    if (!profileRes.ok) {
      return {
        ok: false,
        provider: input.provider,
        error: "userinfo_failed",
      };
    }

    const rawProfile = (await profileRes.json()) as Record<string, unknown>;
    let githubFallbackEmail: { email: string; verified: boolean } | null = null;

    if (
      input.provider === "github" &&
      (typeof rawProfile.email !== "string" || !rawProfile.email.trim())
    ) {
      const emailsRes = await fetchImpl("https://api.github.com/user/emails", {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
          "user-agent": "meme-api-oauth",
        },
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as GitHubEmailRecord[];
        if (Array.isArray(emails)) {
          const primaryVerified = emails.find((e) => e.primary && e.verified && e.email);
          const anyVerified = emails.find((e) => e.verified && e.email);
          const chosen = primaryVerified ?? anyVerified;
          if (chosen?.email) {
            githubFallbackEmail = {
              email: normalizeEmail(chosen.email),
              verified: chosen.verified === true,
            };
          }
        }
      }
    }

    const profile = mapProviderProfile(input.provider, rawProfile, githubFallbackEmail);
    if (!profile) {
      return {
        ok: false,
        provider: input.provider,
        error: "userinfo_failed",
      };
    }

    return {
      ok: true,
      provider: input.provider,
      profile,
    };
  } catch {
    return {
      ok: false,
      provider: input.provider,
      error: "network_error",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Multi-Provider Account Link/Unlink Manager                              */
/* -------------------------------------------------------------------------- */

export type AuthIdentityProvider = SocialOAuthProvider | "email_magic_link" | "password";

export interface LinkedIdentity {
  userId: string;
  provider: AuthIdentityProvider;
  providerAccountId: string;
  email: string | null;
  verified: boolean;
  linkedAtMs: number;
}

export interface LinkIdentityInput {
  userId: string;
  provider: AuthIdentityProvider;
  providerAccountId: string;
  email?: string | null;
  verified?: boolean;
  nowMs?: number;
}

export type LinkIdentityResult =
  | { ok: true; identity: LinkedIdentity }
  | {
      ok: false;
      error: "invalid_input" | "already_linked" | "already_linked_to_other_user";
    };

export type UnlinkIdentityResult =
  | { ok: true; removed: LinkedIdentity; remainingCount: number }
  | {
      ok: false;
      error: "not_found" | "cannot_unlink_last_method";
      remainingCount: number;
    };

/**
 * Manages linked authentication methods per user while preventing duplicate
 * ownership conflicts and blocking removal of a user's last sign-in method.
 */
export class AccountIdentityLinker {
  private readonly byUser = new Map<string, LinkedIdentity[]>();
  private readonly ownerByKey = new Map<string, string>();

  private identityKey(provider: AuthIdentityProvider, providerAccountId: string): string {
    return `${provider}:${providerAccountId.trim().toLowerCase()}`;
  }

  link(input: LinkIdentityInput): LinkIdentityResult {
    const userId = input.userId.trim();
    const providerAccountId = input.providerAccountId.trim();
    if (!userId || !providerAccountId) {
      return { ok: false, error: "invalid_input" };
    }

    const key = this.identityKey(input.provider, providerAccountId);
    const existingOwner = this.ownerByKey.get(key);
    if (existingOwner && existingOwner !== userId) {
      return { ok: false, error: "already_linked_to_other_user" };
    }

    const list = this.byUser.get(userId) ?? [];
    if (
      list.some(
        (m) =>
          m.provider === input.provider &&
          m.providerAccountId.toLowerCase() === providerAccountId.toLowerCase()
      )
    ) {
      return { ok: false, error: "already_linked" };
    }

    const identity: LinkedIdentity = {
      userId,
      provider: input.provider,
      providerAccountId,
      email: input.email ? normalizeEmail(input.email) : null,
      verified: input.verified ?? false,
      linkedAtMs: input.nowMs ?? Date.now(),
    };

    list.push(identity);
    this.byUser.set(userId, list);
    this.ownerByKey.set(key, userId);

    return { ok: true, identity: { ...identity } };
  }

  canUnlink(userId: string, provider: AuthIdentityProvider, providerAccountId?: string): boolean {
    const list = this.byUser.get(userId.trim()) ?? [];
    if (list.length <= 1) return false;
    return this.findIndex(list, provider, providerAccountId) !== -1;
  }

  unlink(
    userId: string,
    provider: AuthIdentityProvider,
    providerAccountId?: string
  ): UnlinkIdentityResult {
    const trimmedUserId = userId.trim();
    const list = this.byUser.get(trimmedUserId) ?? [];
    const idx = this.findIndex(list, provider, providerAccountId);

    if (idx === -1) {
      return { ok: false, error: "not_found", remainingCount: list.length };
    }

    if (list.length <= 1) {
      return {
        ok: false,
        error: "cannot_unlink_last_method",
        remainingCount: list.length,
      };
    }

    const [removed] = list.splice(idx, 1);
    this.ownerByKey.delete(this.identityKey(removed.provider, removed.providerAccountId));

    if (list.length === 0) {
      this.byUser.delete(trimmedUserId);
    } else {
      this.byUser.set(trimmedUserId, list);
    }

    return { ok: true, removed: { ...removed }, remainingCount: list.length };
  }

  listMethods(userId: string): LinkedIdentity[] {
    return (this.byUser.get(userId.trim()) ?? []).map((m) => ({ ...m }));
  }

  countMethods(userId: string): number {
    return (this.byUser.get(userId.trim()) ?? []).length;
  }

  findUserByMethod(provider: AuthIdentityProvider, providerAccountId: string): string | null {
    return this.ownerByKey.get(this.identityKey(provider, providerAccountId)) ?? null;
  }

  private findIndex(
    list: LinkedIdentity[],
    provider: AuthIdentityProvider,
    providerAccountId?: string
  ): number {
    if (providerAccountId !== undefined) {
      const target = providerAccountId.trim().toLowerCase();
      return list.findIndex(
        (m) => m.provider === provider && m.providerAccountId.toLowerCase() === target
      );
    }
    return list.findIndex((m) => m.provider === provider);
  }
}

/* -------------------------------------------------------------------------- */
/* 5. Device Session Manager (listSessions, revokeSession, logoutEverywhere)  */
/* -------------------------------------------------------------------------- */

export interface DeviceSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  deviceLabel: string;
  userAgent: string;
  ipMasked: string | null;
  createdAtMs: number;
  lastSeenAtMs: number;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

export interface DeviceSessionSummary {
  id: string;
  userId: string;
  deviceLabel: string;
  userAgent: string;
  ipMasked: string | null;
  createdAtMs: number;
  lastSeenAtMs: number;
  expiresAtMs: number;
  revokedAtMs: number | null;
  current: boolean;
}

export interface CreateDeviceSessionInput {
  userId: string;
  deviceLabel?: string;
  userAgent?: string;
  ip?: string | null;
  nowMs?: number;
  ttlMs?: number;
}

export interface CreatedDeviceSession {
  session: DeviceSessionSummary;
  sessionToken: string;
}

export interface ListSessionsOptions {
  currentSessionId?: string;
  includeRevoked?: boolean;
  nowMs?: number;
}

export interface LogoutEverywhereOptions {
  exceptSessionId?: string;
  nowMs?: number;
}

export type RevokeSessionResult =
  | { ok: true; sessionId: string; alreadyRevoked: boolean }
  | { ok: false; error: "not_found" | "forbidden" };

export interface LogoutEverywhereResult {
  revokedCount: number;
  keptSessionId: string | null;
}

function maskIp(ip: string | null | undefined): string | null {
  const trimmed = ip?.trim();
  if (!trimmed) return null;
  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
    }
  }
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    return `${parts.slice(0, 3).join(":")}::`;
  }
  return "masked";
}

function toSessionSummary(
  record: DeviceSessionRecord,
  currentSessionId?: string
): DeviceSessionSummary {
  return {
    id: record.id,
    userId: record.userId,
    deviceLabel: record.deviceLabel,
    userAgent: record.userAgent,
    ipMasked: record.ipMasked,
    createdAtMs: record.createdAtMs,
    lastSeenAtMs: record.lastSeenAtMs,
    expiresAtMs: record.expiresAtMs,
    revokedAtMs: record.revokedAtMs,
    current: Boolean(currentSessionId && record.id === currentSessionId),
  };
}

/**
 * In-memory device session store. Stores only SHA-256 hashes of session tokens
 * and never exposes hashes in session listings or summaries.
 */
export class InMemoryDeviceSessionStore {
  private readonly sessions = new Map<string, DeviceSessionRecord>();
  private sequence = 0;

  async createSession(input: CreateDeviceSessionInput): Promise<CreatedDeviceSession> {
    const userId = input.userId.trim();
    if (!userId) {
      throw new Error("userId is required");
    }
    const nowMs = input.nowMs ?? Date.now();
    const ttlMs = Math.max(1, input.ttlMs ?? DEFAULT_SESSION_TTL_MS);
    const sessionToken = randomBase64Url(32);
    const tokenHash = await sha256Hex(sessionToken);
    this.sequence += 1;

    const record: DeviceSessionRecord = {
      id: `sess_${this.sequence}_${randomToken(4)}`,
      userId,
      tokenHash,
      deviceLabel: input.deviceLabel?.trim() || "Unknown device",
      userAgent: input.userAgent?.trim() || "unknown",
      ipMasked: maskIp(input.ip),
      createdAtMs: nowMs,
      lastSeenAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      revokedAtMs: null,
    };

    this.sessions.set(record.id, record);
    return {
      session: toSessionSummary(record, record.id),
      sessionToken,
    };
  }

  getRecord(sessionId: string): DeviceSessionRecord | undefined {
    return this.sessions.get(sessionId);
  }

  allRecords(): DeviceSessionRecord[] {
    return Array.from(this.sessions.values());
  }

  async verifyToken(rawToken: string, nowMs: number = Date.now()): Promise<DeviceSessionSummary | null> {
    const trimmed = rawToken.trim();
    if (!trimmed) return null;
    const candidateHash = await sha256Hex(trimmed);
    for (const record of this.sessions.values()) {
      if (!constantTimeEqual(candidateHash, record.tokenHash)) continue;
      if (record.revokedAtMs !== null || nowMs >= record.expiresAtMs) return null;
      record.lastSeenAtMs = nowMs;
      return toSessionSummary(record, record.id);
    }
    return null;
  }

  listSessions(userId: string, options: ListSessionsOptions = {}): DeviceSessionSummary[] {
    return listSessions(this.allRecords(), userId, options);
  }

  revokeSession(userId: string, sessionId: string, nowMs: number = Date.now()): RevokeSessionResult {
    return revokeSession(this.allRecords(), userId, sessionId, nowMs);
  }

  logoutEverywhere(userId: string, options: LogoutEverywhereOptions = {}): LogoutEverywhereResult {
    return logoutEverywhere(this.allRecords(), userId, options);
  }
}

export function listSessions(
  sessions: readonly DeviceSessionRecord[],
  userId: string,
  options: ListSessionsOptions = {}
): DeviceSessionSummary[] {
  const targetUserId = userId.trim();
  const nowMs = options.nowMs ?? Date.now();
  const includeRevoked = options.includeRevoked ?? false;

  return sessions
    .filter((s) => s.userId === targetUserId)
    .filter((s) => (includeRevoked ? true : s.revokedAtMs === null && s.expiresAtMs > nowMs))
    .map((s) => toSessionSummary(s, options.currentSessionId))
    .sort((a, b) => b.lastSeenAtMs - a.lastSeenAtMs);
}

export function revokeSession(
  sessions: readonly DeviceSessionRecord[],
  userId: string,
  sessionId: string,
  nowMs: number = Date.now()
): RevokeSessionResult {
  const record = sessions.find((s) => s.id === sessionId);
  if (!record) {
    return { ok: false, error: "not_found" };
  }
  if (record.userId !== userId.trim()) {
    return { ok: false, error: "forbidden" };
  }
  if (record.revokedAtMs !== null) {
    return { ok: true, sessionId: record.id, alreadyRevoked: true };
  }
  record.revokedAtMs = nowMs;
  return { ok: true, sessionId: record.id, alreadyRevoked: false };
}

export function logoutEverywhere(
  sessions: readonly DeviceSessionRecord[],
  userId: string,
  options: LogoutEverywhereOptions = {}
): LogoutEverywhereResult {
  const targetUserId = userId.trim();
  const nowMs = options.nowMs ?? Date.now();
  const exceptSessionId = options.exceptSessionId?.trim() || null;
  let revokedCount = 0;

  for (const record of sessions) {
    if (record.userId !== targetUserId) continue;
    if (exceptSessionId && record.id === exceptSessionId) continue;
    if (record.revokedAtMs !== null) continue;
    record.revokedAtMs = nowMs;
    revokedCount += 1;
  }

  return {
    revokedCount,
    keptSessionId: exceptSessionId,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Account Data Export Bundle & Deletion Disposition Planner               */
/* -------------------------------------------------------------------------- */

export interface SocialAuthDataExportInput {
  user: Record<string, unknown>;
  identities: LinkedIdentity[];
  sessions: DeviceSessionSummary[];
  memes: Record<string, unknown>[];
  apiKeys?: Record<string, unknown>[];
  queueItems?: Record<string, unknown>[];
  socialActivity?: Record<string, unknown>[];
  exportedAt?: string;
}

export interface SocialAuthDataExportBundle {
  schemaVersion: 2;
  exportedAt: string;
  user: Record<string, unknown>;
  identities: Array<{
    provider: AuthIdentityProvider;
    providerAccountId: string;
    email: string | null;
    verified: boolean;
    linkedAtMs: number;
  }>;
  sessions: Array<{
    id: string;
    deviceLabel: string;
    userAgent: string;
    ipMasked: string | null;
    createdAtMs: number;
    lastSeenAtMs: number;
    expiresAtMs: number;
    revokedAtMs: number | null;
  }>;
  memes: Record<string, unknown>[];
  apiKeys: Record<string, unknown>[];
  queueItems: Record<string, unknown>[];
  socialActivity: Record<string, unknown>[];
  counts: {
    identities: number;
    sessions: number;
    memes: number;
    apiKeys: number;
    queueItems: number;
    socialActivity: number;
  };
}

export function buildSocialAuthDataExport(
  input: SocialAuthDataExportInput
): SocialAuthDataExportBundle {
  const user = deepStripAuthSecrets(input.user);
  const identities = input.identities.map((id) => ({
    provider: id.provider,
    providerAccountId: id.providerAccountId,
    email: id.email,
    verified: id.verified,
    linkedAtMs: id.linkedAtMs,
  }));
  const sessions = input.sessions.map((s) => ({
    id: s.id,
    deviceLabel: s.deviceLabel,
    userAgent: s.userAgent,
    ipMasked: s.ipMasked,
    createdAtMs: s.createdAtMs,
    lastSeenAtMs: s.lastSeenAtMs,
    expiresAtMs: s.expiresAtMs,
    revokedAtMs: s.revokedAtMs,
  }));
  const memes = input.memes.map((m) => deepStripAuthSecrets(m));
  const apiKeys = (input.apiKeys ?? []).map((k) => deepStripAuthSecrets(k));
  const queueItems = (input.queueItems ?? []).map((q) => deepStripAuthSecrets(q));
  const socialActivity = (input.socialActivity ?? []).map((a) => deepStripAuthSecrets(a));

  return {
    schemaVersion: 2,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    user,
    identities,
    sessions,
    memes,
    apiKeys,
    queueItems,
    socialActivity,
    counts: {
      identities: identities.length,
      sessions: sessions.length,
      memes: memes.length,
      apiKeys: apiKeys.length,
      queueItems: queueItems.length,
      socialActivity: socialActivity.length,
    },
  };
}

export type AccountDisposition = "delete" | "anonymize";

export type DispositionTable =
  | "sessions"
  | "oauth_identities"
  | "magic_links"
  | "guest_claims"
  | "api_keys"
  | "social_activity"
  | "memes"
  | "users";

export interface DispositionStep {
  order: number;
  table: DispositionTable;
  operation: "delete" | "anonymize";
  keyColumn: "user_id" | "id";
  keyValue: string;
  estimatedRows: number;
  fieldsToScrub?: string[];
}

export interface PlanAccountDispositionInput {
  userId: string;
  disposition: AccountDisposition;
  confirmText: string;
  memeSlugs: string[];
  hasAvatar?: boolean;
  sessionCount: number;
  identityCount: number;
  apiKeyCount: number;
  socialActivityCount?: number;
}

export interface AccountDispositionPlan {
  userId: string;
  disposition: AccountDisposition;
  anonymizedHandle?: string;
  steps: DispositionStep[];
  r2DeleteKeys: string[];
  r2RetainedKeys: string[];
  totals: {
    d1AffectedRows: number;
    r2DeletedObjects: number;
    r2RetainedObjects: number;
  };
}

export type PlanAccountDispositionResult =
  | { ok: true; plan: AccountDispositionPlan }
  | {
      ok: false;
      error: "invalid_user_id" | "confirmation_required";
      message: string;
    };

function nonNegInt(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function uniqueSlugs(rawSlugs: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawSlugs) {
    const slug = raw.trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
  }
  return out;
}

/**
 * Plans an ordered D1 + R2 account disposition (`delete` or `anonymize`) with
 * explicit confirmation enforcement.
 */
export async function planAccountDisposition(
  input: PlanAccountDispositionInput
): Promise<PlanAccountDispositionResult> {
  const userId = input.userId.trim();
  if (!userId) {
    return {
      ok: false,
      error: "invalid_user_id",
      message: "A non-empty userId is required to plan account disposition.",
    };
  }

  const requiredConfirm = input.disposition === "delete" ? "DELETE" : "ANONYMIZE";
  if (input.confirmText !== requiredConfirm) {
    return {
      ok: false,
      error: "confirmation_required",
      message: `Confirmation text must be exactly "${requiredConfirm}" for ${input.disposition}.`,
    };
  }

  const slugs = uniqueSlugs(input.memeSlugs);
  const memeKeys = slugs.map((slug) => `memes/${slug}.png`);
  const avatarKeys = input.hasAvatar ? [`avatars/${userId}.png`] : [];

  const sessionCount = nonNegInt(input.sessionCount);
  const identityCount = nonNegInt(input.identityCount);
  const apiKeyCount = nonNegInt(input.apiKeyCount);
  const socialActivityCount = nonNegInt(input.socialActivityCount);
  const memeCount = slugs.length;

  if (input.disposition === "delete") {
    const steps: DispositionStep[] = [
      { order: 1, table: "sessions", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: sessionCount },
      { order: 2, table: "oauth_identities", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: identityCount },
      { order: 3, table: "magic_links", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: 0 },
      { order: 4, table: "guest_claims", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: 0 },
      { order: 5, table: "api_keys", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: apiKeyCount },
      { order: 6, table: "social_activity", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: socialActivityCount },
      { order: 7, table: "memes", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: memeCount },
      { order: 8, table: "users", operation: "delete", keyColumn: "id", keyValue: userId, estimatedRows: 1 },
    ];
    const r2DeleteKeys = [...memeKeys, ...avatarKeys];

    return {
      ok: true,
      plan: {
        userId,
        disposition: "delete",
        steps,
        r2DeleteKeys,
        r2RetainedKeys: [],
        totals: {
          d1AffectedRows: sessionCount + identityCount + apiKeyCount + socialActivityCount + memeCount + 1,
          r2DeletedObjects: r2DeleteKeys.length,
          r2RetainedObjects: 0,
        },
      },
    };
  }

  // Anonymize: revoke all auth/PII credentials, retain public memes under anonymous handle.
  const digest = await sha256Hex(`anon:${userId}`);
  const anonymizedHandle = `deleted_${digest.slice(0, 12)}`;

  const steps: DispositionStep[] = [
    { order: 1, table: "sessions", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: sessionCount },
    { order: 2, table: "oauth_identities", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: identityCount },
    { order: 3, table: "magic_links", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: 0 },
    { order: 4, table: "api_keys", operation: "delete", keyColumn: "user_id", keyValue: userId, estimatedRows: apiKeyCount },
    {
      order: 5,
      table: "social_activity",
      operation: "anonymize",
      keyColumn: "user_id",
      keyValue: userId,
      estimatedRows: socialActivityCount,
      fieldsToScrub: ["author_name", "ip_address"],
    },
    {
      order: 6,
      table: "memes",
      operation: "anonymize",
      keyColumn: "user_id",
      keyValue: userId,
      estimatedRows: memeCount,
      fieldsToScrub: ["author_name", "author_email"],
    },
    {
      order: 7,
      table: "users",
      operation: "anonymize",
      keyColumn: "id",
      keyValue: userId,
      estimatedRows: 1,
      fieldsToScrub: ["email", "name", "username", "avatar_url", "bio", "password_hash"],
    },
  ];

  return {
    ok: true,
    plan: {
      userId,
      disposition: "anonymize",
      anonymizedHandle,
      steps,
      r2DeleteKeys: avatarKeys,
      r2RetainedKeys: memeKeys,
      totals: {
        d1AffectedRows: sessionCount + identityCount + apiKeyCount + socialActivityCount + memeCount + 1,
        r2DeletedObjects: avatarKeys.length,
        r2RetainedObjects: memeKeys.length,
      },
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 7. Auth Abuse Step-Up Evaluator (reuses abuse-guard.ts)                    */
/* -------------------------------------------------------------------------- */

export type AuthAbuseAction = "signup" | "magic_link" | "login" | "oauth_link";

export type AuthAbuseDecision = "allow" | "step_up_turnstile" | "block";

export interface AuthAbuseStepUpInput {
  action: AuthAbuseAction;
  ip: string;
  email?: string;
  nowMs?: number;
  velocityOptions?: SignupVelocityOptions;
  /** Set false when evaluating an action that should not increment signup velocity. */
  checkVelocity?: boolean;
  failedLoginAttempts?: number;
  isNewDevice?: boolean;
  countryChanged?: boolean;
}

export interface AuthAbuseStepUpResult {
  decision: AuthAbuseDecision;
  riskScore: number;
  reasons: string[];
  disposableEmail: boolean;
  requireTurnstile: boolean;
  requireEmailVerification: boolean;
  retryAfterSeconds: number;
  velocity: SignupVelocityResult | null;
}

/**
 * Evaluates auth risk and returns whether to allow, require Turnstile step-up,
 * or block the request. Reuses `isDisposableEmail` and `checkSignupVelocity`
 * from `./abuse-guard`.
 */
export function evaluateAuthAbuseStepUp(
  input: AuthAbuseStepUpInput
): AuthAbuseStepUpResult {
  const reasons: string[] = [];
  let riskScore = 0;

  const disposableEmail = input.email ? isDisposableEmail(input.email) : false;
  if (disposableEmail) {
    riskScore += 50;
    reasons.push("disposable_email");
  }

  const shouldCheckVelocity =
    input.checkVelocity ?? (input.action === "signup" || input.action === "magic_link");
  const velocity = shouldCheckVelocity
    ? checkSignupVelocity(input.ip, input.nowMs ?? Date.now(), input.velocityOptions)
    : null;

  if (velocity && !velocity.allowed) {
    riskScore += 100;
    reasons.push("signup_velocity_exceeded");
  }

  const failedAttempts = Math.max(0, Math.floor(input.failedLoginAttempts ?? 0));
  if (failedAttempts >= 5) {
    riskScore += 60;
    reasons.push("repeated_login_failures");
  } else if (failedAttempts >= 3) {
    riskScore += 30;
    reasons.push("elevated_login_failures");
  }

  if (input.isNewDevice) {
    riskScore += 15;
    reasons.push("new_device");
  }

  if (input.countryChanged) {
    riskScore += 25;
    reasons.push("country_changed");
  }

  let decision: AuthAbuseDecision = "allow";
  if ((velocity && !velocity.allowed) || riskScore >= 100) {
    decision = "block";
  } else if (disposableEmail || riskScore >= 30) {
    decision = "step_up_turnstile";
  }

  return {
    decision,
    riskScore,
    reasons,
    disposableEmail,
    requireTurnstile: decision !== "allow",
    requireEmailVerification: disposableEmail || input.action === "magic_link",
    retryAfterSeconds: velocity?.retryAfterSeconds ?? 0,
    velocity,
  };
}
