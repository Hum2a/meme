/**
 * Read-only analytics queries, duplicate-free OAuth account linking, and
 * edge-safe magic-link token helpers for @meme/api
 * (PRJ-5373, PRJ-5380, PRJ-5381).
 */

import { randomToken, sha256Hex } from "./auth";

export const DEFAULT_MAGIC_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes

const UTC_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type AnalyticsGroupBy = "post" | "format" | "mode" | "weekday";

export interface AnalyticsRecord {
  slug: string;
  format: string;
  mode: string;
  postedAt: string;
  views: number;
  likes: number;
  saves: number;
  shares: number;
}

export interface QueryAnalyticsOptions {
  groupBy: AnalyticsGroupBy;
}

export interface AnalyticsAggregate {
  key: string;
  count: number;
  views: number;
  likes: number;
  saves: number;
  shares: number;
  engagementRate: number;
}

export type OAuthProvider = "google" | "github" | "discord";

export interface ExistingOAuthUser {
  id: string;
  email: string;
  linkedProviders: string[];
}

export interface IncomingOAuthAccount {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
}

export type OAuthLinkAction =
  | { action: "sign_in"; userId: string }
  | { action: "link_provider"; userId: string; provider: OAuthProvider }
  | { action: "create_user"; email: string; provider: OAuthProvider };

export interface MagicLinkToken {
  token: string;
  tokenHash: string;
  email: string;
  expiresAt: number;
}

export type VerifyMagicLinkResult =
  | { ok: true }
  | { ok: false; error: "expired" | "invalid_token" };

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function timingSafeEqualString(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function resolveGroupKey(
  record: AnalyticsRecord,
  groupBy: AnalyticsGroupBy
): string | null {
  switch (groupBy) {
    case "post":
      return record.slug;
    case "format":
      return record.format;
    case "mode":
      return record.mode;
    case "weekday": {
      const ms = Date.parse(record.postedAt);
      if (!Number.isFinite(ms)) return null;
      return UTC_WEEKDAYS[new Date(ms).getUTCDay()];
    }
  }
}

export function queryAnalytics(
  records: AnalyticsRecord[],
  options: QueryAnalyticsOptions
): AnalyticsAggregate[] {
  const buckets = new Map<
    string,
    {
      count: number;
      views: number;
      likes: number;
      saves: number;
      shares: number;
    }
  >();

  for (const record of records) {
    const key = resolveGroupKey(record, options.groupBy);
    if (key === null) continue;

    const views = Number.isFinite(record.views) && record.views > 0 ? record.views : 0;
    const likes = Number.isFinite(record.likes) && record.likes > 0 ? record.likes : 0;
    const saves = Number.isFinite(record.saves) && record.saves > 0 ? record.saves : 0;
    const shares = Number.isFinite(record.shares) && record.shares > 0 ? record.shares : 0;

    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.views += views;
      existing.likes += likes;
      existing.saves += saves;
      existing.shares += shares;
    } else {
      buckets.set(key, {
        count: 1,
        views,
        likes,
        saves,
        shares,
      });
    }
  }

  return Array.from(buckets.entries())
    .map(([key, agg]) => {
      const interactions = agg.likes + agg.saves + agg.shares;
      const engagementRate =
        agg.views > 0 ? Number((interactions / agg.views).toFixed(4)) : 0;

      return {
        key,
        count: agg.count,
        views: agg.views,
        likes: agg.likes,
        saves: agg.saves,
        shares: agg.shares,
        engagementRate,
      };
    })
    .sort((a, b) => {
      if (b.engagementRate !== a.engagementRate) {
        return b.engagementRate - a.engagementRate;
      }
      if (b.views !== a.views) return b.views - a.views;
      return a.key.localeCompare(b.key);
    });
}

export function resolveOAuthLinkAction(
  existingUsers: ExistingOAuthUser[],
  incoming: IncomingOAuthAccount
): OAuthLinkAction {
  const email = normalizeEmail(incoming.email);
  const matchingUser = existingUsers.find(
    (user) => normalizeEmail(user.email) === email
  );

  if (!matchingUser) {
    return {
      action: "create_user",
      email,
      provider: incoming.provider,
    };
  }

  const hasProvider = matchingUser.linkedProviders.some(
    (provider) => provider.trim().toLowerCase() === incoming.provider
  );

  if (hasProvider) {
    return {
      action: "sign_in",
      userId: matchingUser.id,
    };
  }

  return {
    action: "link_provider",
    userId: matchingUser.id,
    provider: incoming.provider,
  };
}

export async function createMagicLinkToken(
  email: string,
  nowMs = Date.now(),
  ttlMs = DEFAULT_MAGIC_LINK_TTL_MS
): Promise<MagicLinkToken> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  return {
    token,
    tokenHash,
    email: normalizeEmail(email),
    expiresAt: nowMs + ttlMs,
  };
}

export async function verifyMagicLinkToken(
  rawToken: string,
  storedHash: string,
  expiresAtMs: number,
  nowMs = Date.now()
): Promise<VerifyMagicLinkResult> {
  if (!rawToken || !storedHash || !Number.isFinite(expiresAtMs)) {
    return { ok: false, error: "invalid_token" };
  }

  if (nowMs >= expiresAtMs) {
    return { ok: false, error: "expired" };
  }

  const candidateHash = await sha256Hex(rawToken);
  if (!timingSafeEqualString(candidateHash, storedHash)) {
    return { ok: false, error: "invalid_token" };
  }

  return { ok: true };
}
