/**
 * Social Leaderboards, Notifications, Safety Escalation & Admin Operations Engine.
 *
 * Covers:
 * - PRJ-4928: Creator leaderboard aggregator (`weekly`, `monthly`, `all-time`)
 * - PRJ-4933: Email digest builder & one-click HMAC-signed unsubscribe tokens
 * - PRJ-4934: Respectful web-push permission timing gate
 * - PRJ-4936: SSE badge update stream formatter & polling fallback descriptor
 * - PRJ-4948: Illegal content escalation & fail-closed CSAM hash-matching provider interface
 * - PRJ-4949: Copyright takedown / counter-notice / 3-strike repeat-infringer state machine
 * - PRJ-4950: Admin dashboard overview builder
 * - PRJ-4951: Admin user management (search, roles, suspend, verify)
 * - PRJ-4952: Admin content management (search, feature, pin, bulk-hide)
 * - PRJ-4953: Trending weights & kill-switch config manager
 * - PRJ-4954: Retention, funnel & share-conversion cohort calculator
 *
 * Edge-safe: zero Node-only dependencies, zero hardcoded secrets.
 */

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

// ---------------------------------------------------------------------------
// Shared edge-safe helpers
// ---------------------------------------------------------------------------

function normalizeNonEmpty(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${fieldName} must be non-empty`);
  }
  return trimmed;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function safeRate(numerator: number, denominator: number): number {
  if (denominator <= 0 || !Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return 0;
  }
  return round4(numerator / denominator);
}

function toUtcDateKey(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

function startOfUtcDayMs(timestampMs: number): number {
  const d = new Date(timestampMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function utf8Bytes(input: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(input);
  const buf = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buf);
  view.set(encoded);
  return view;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  if (mod === 1) return null;
  const full = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  try {
    const binary = atob(full);
    const buf = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function assertValidSecret(secret: string): string {
  if (typeof secret !== "string") {
    throw new Error("HMAC secret must be a string");
  }
  const trimmed = secret.trim();
  if (trimmed.length < 16) {
    throw new Error("HMAC secret must be at least 16 characters long");
  }
  return secret;
}

// ---------------------------------------------------------------------------
// 1. Creator Leaderboard Aggregator (PRJ-4928)
// ---------------------------------------------------------------------------

export const LEADERBOARD_PERIODS = ["weekly", "monthly", "all-time"] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];

export interface LeaderboardWeights {
  memesCreated: number;
  likesReceived: number;
  remixesReceived: number;
  commentsReceived: number;
  sharesReceived: number;
  viewsReceived: number;
}

export const DEFAULT_LEADERBOARD_WEIGHTS: Readonly<LeaderboardWeights> = {
  memesCreated: 10,
  likesReceived: 2,
  remixesReceived: 5,
  commentsReceived: 1.5,
  sharesReceived: 4,
  viewsReceived: 0.05,
};

export interface CreatorActivityEvent {
  creatorId: string;
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  verified?: boolean;
  timestampMs: number;
  memesCreated?: number;
  likesReceived?: number;
  remixesReceived?: number;
  commentsReceived?: number;
  sharesReceived?: number;
  viewsReceived?: number;
}

export interface LeaderboardOptions {
  period: LeaderboardPeriod;
  nowMs?: number;
  limit?: number;
  minScore?: number;
  weights?: Partial<LeaderboardWeights>;
  excludeCreatorIds?: readonly string[];
}

export interface LeaderboardEntry {
  rank: number;
  creatorId: string;
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  verified: boolean;
  memesCreated: number;
  likesReceived: number;
  remixesReceived: number;
  commentsReceived: number;
  sharesReceived: number;
  viewsReceived: number;
  score: number;
}

export interface LeaderboardResult {
  period: LeaderboardPeriod;
  windowStartMs: number | null;
  windowEndMs: number;
  generatedAt: string;
  totalCreators: number;
  weights: LeaderboardWeights;
  entries: LeaderboardEntry[];
}

function getLeaderboardWindowStartMs(period: LeaderboardPeriod, nowMs: number): number | null {
  switch (period) {
    case "weekly":
      return nowMs - 7 * MS_PER_DAY;
    case "monthly":
      return nowMs - 30 * MS_PER_DAY;
    case "all-time":
      return null;
  }
}

function nonNegativeFinite(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

export function aggregateCreatorLeaderboard(
  events: readonly CreatorActivityEvent[],
  options: LeaderboardOptions
): LeaderboardResult {
  const nowMs = options.nowMs ?? Date.now();
  const limit = clamp(Math.floor(options.limit ?? 50), 1, 500);
  const minScore = options.minScore ?? 0;
  const windowStartMs = getLeaderboardWindowStartMs(options.period, nowMs);
  const excluded = new Set(options.excludeCreatorIds ?? []);

  const weights: LeaderboardWeights = {
    memesCreated: nonNegativeFinite(options.weights?.memesCreated ?? DEFAULT_LEADERBOARD_WEIGHTS.memesCreated),
    likesReceived: nonNegativeFinite(options.weights?.likesReceived ?? DEFAULT_LEADERBOARD_WEIGHTS.likesReceived),
    remixesReceived: nonNegativeFinite(options.weights?.remixesReceived ?? DEFAULT_LEADERBOARD_WEIGHTS.remixesReceived),
    commentsReceived: nonNegativeFinite(options.weights?.commentsReceived ?? DEFAULT_LEADERBOARD_WEIGHTS.commentsReceived),
    sharesReceived: nonNegativeFinite(options.weights?.sharesReceived ?? DEFAULT_LEADERBOARD_WEIGHTS.sharesReceived),
    viewsReceived: nonNegativeFinite(options.weights?.viewsReceived ?? DEFAULT_LEADERBOARD_WEIGHTS.viewsReceived),
  };

  interface MutableCreatorAgg {
    creatorId: string;
    displayName?: string;
    handle?: string;
    avatarUrl?: string;
    verified: boolean;
    lastMetaTs: number;
    memesCreated: number;
    likesReceived: number;
    remixesReceived: number;
    commentsReceived: number;
    sharesReceived: number;
    viewsReceived: number;
  }

  const byCreator = new Map<string, MutableCreatorAgg>();

  for (const event of events) {
    const creatorId = event.creatorId?.trim();
    if (!creatorId || excluded.has(creatorId)) continue;
    if (!Number.isFinite(event.timestampMs)) continue;
    if (event.timestampMs > nowMs) continue;
    if (windowStartMs !== null && event.timestampMs < windowStartMs) continue;

    let agg = byCreator.get(creatorId);
    if (!agg) {
      agg = {
        creatorId,
        displayName: event.displayName?.trim() || undefined,
        handle: event.handle?.trim() || undefined,
        avatarUrl: sanitizeHttpUrl(event.avatarUrl) ?? undefined,
        verified: Boolean(event.verified),
        lastMetaTs: event.timestampMs,
        memesCreated: 0,
        likesReceived: 0,
        remixesReceived: 0,
        commentsReceived: 0,
        sharesReceived: 0,
        viewsReceived: 0,
      };
      byCreator.set(creatorId, agg);
    } else if (event.timestampMs >= agg.lastMetaTs) {
      if (event.displayName?.trim()) agg.displayName = event.displayName.trim();
      if (event.handle?.trim()) agg.handle = event.handle.trim();
      const safeAvatar = sanitizeHttpUrl(event.avatarUrl);
      if (safeAvatar) agg.avatarUrl = safeAvatar;
      if (typeof event.verified === "boolean") agg.verified = event.verified;
      agg.lastMetaTs = event.timestampMs;
    }

    agg.memesCreated += nonNegativeFinite(event.memesCreated);
    agg.likesReceived += nonNegativeFinite(event.likesReceived);
    agg.remixesReceived += nonNegativeFinite(event.remixesReceived);
    agg.commentsReceived += nonNegativeFinite(event.commentsReceived);
    agg.sharesReceived += nonNegativeFinite(event.sharesReceived);
    agg.viewsReceived += nonNegativeFinite(event.viewsReceived);
  }

  const scored: Omit<LeaderboardEntry, "rank">[] = [];
  for (const agg of byCreator.values()) {
    const score =
      Math.round(
        (agg.memesCreated * weights.memesCreated +
          agg.likesReceived * weights.likesReceived +
          agg.remixesReceived * weights.remixesReceived +
          agg.commentsReceived * weights.commentsReceived +
          agg.sharesReceived * weights.sharesReceived +
          agg.viewsReceived * weights.viewsReceived) *
          100
      ) / 100;

    if (score < minScore) continue;

    scored.push({
      creatorId: agg.creatorId,
      ...(agg.displayName ? { displayName: agg.displayName } : {}),
      ...(agg.handle ? { handle: agg.handle } : {}),
      ...(agg.avatarUrl ? { avatarUrl: agg.avatarUrl } : {}),
      verified: agg.verified,
      memesCreated: agg.memesCreated,
      likesReceived: agg.likesReceived,
      remixesReceived: agg.remixesReceived,
      commentsReceived: agg.commentsReceived,
      sharesReceived: agg.sharesReceived,
      viewsReceived: agg.viewsReceived,
      score,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.likesReceived !== a.likesReceived) return b.likesReceived - a.likesReceived;
    if (b.remixesReceived !== a.remixesReceived) return b.remixesReceived - a.remixesReceived;
    if (b.memesCreated !== a.memesCreated) return b.memesCreated - a.memesCreated;
    return a.creatorId.localeCompare(b.creatorId);
  });

  const entries: LeaderboardEntry[] = scored.slice(0, limit).map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  return {
    period: options.period,
    windowStartMs,
    windowEndMs: nowMs,
    generatedAt: new Date(nowMs).toISOString(),
    totalCreators: scored.length,
    weights,
    entries,
  };
}

// ---------------------------------------------------------------------------
// 2. Email Digest Builder & HMAC One-Click Unsubscribe Tokens (PRJ-4933)
// ---------------------------------------------------------------------------

export const EMAIL_DIGEST_CATEGORIES = [
  "likes",
  "comments",
  "remixes",
  "follows",
  "mentions",
  "featured",
  "system",
] as const;

export type EmailDigestCategory = (typeof EMAIL_DIGEST_CATEGORIES)[number];

export type UnsubscribeScope = EmailDigestCategory | "digest" | "all";

export interface EmailDigestItem {
  id: string;
  category: EmailDigestCategory;
  title: string;
  summary: string;
  actorName?: string;
  targetUrl?: string;
  timestampMs: number;
}

export interface EmailDigestInput {
  recipientId: string;
  recipientEmail: string;
  recipientName?: string;
  frequency: "daily" | "weekly";
  items: readonly EmailDigestItem[];
  unsubscribedAll?: boolean;
  unsubscribedCategories?: readonly EmailDigestCategory[];
  unsubscribeUrl?: string;
  windowStartMs?: number;
  windowEndMs?: number;
  maxItemsPerCategory?: number;
  nowMs?: number;
}

export interface EmailDigestSection {
  category: EmailDigestCategory;
  count: number;
  items: EmailDigestItem[];
}

export interface BuiltEmailDigest {
  shouldSend: boolean;
  reason?: "unsubscribed" | "no_activity";
  recipientId: string;
  recipientEmail: string;
  frequency: "daily" | "weekly";
  totalItems: number;
  subject: string;
  textBody: string;
  htmlBody: string;
  sections: EmailDigestSection[];
  headers: Record<string, string>;
  generatedAt: string;
}

export interface UnsubscribeTokenPayload {
  v: 1;
  sub: string;
  scope: UnsubscribeScope;
  iat: number;
  exp: number;
}

export interface GenerateUnsubscribeTokenInput {
  userId: string;
  scope: UnsubscribeScope;
  secret: string;
  ttlSeconds?: number;
  nowMs?: number;
}

export type VerifyUnsubscribeTokenFailureReason =
  | "malformed"
  | "invalid_signature"
  | "expired"
  | "unsupported_version"
  | "scope_mismatch"
  | "user_mismatch";

export type VerifyUnsubscribeTokenResult =
  | { valid: true; payload: UnsubscribeTokenPayload }
  | { valid: false; reason: VerifyUnsubscribeTokenFailureReason };

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    utf8Bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Generates an HMAC-SHA256 signed one-click unsubscribe token.
 * Never uses a hardcoded secret; caller must supply a secret >= 16 characters.
 */
export async function generateUnsubscribeToken(
  input: GenerateUnsubscribeTokenInput
): Promise<string> {
  const secret = assertValidSecret(input.secret);
  const userId = normalizeNonEmpty(input.userId, "userId");
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const ttlSeconds = Math.floor(input.ttlSeconds ?? 90 * 24 * 60 * 60);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error("ttlSeconds must be a positive number");
  }

  const payload: UnsubscribeTokenPayload = {
    v: 1,
    sub: userId,
    scope: input.scope,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };

  const payloadEncoded = bytesToBase64Url(utf8Bytes(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const signatureBuf = await crypto.subtle.sign("HMAC", key, utf8Bytes(payloadEncoded));
  const sigEncoded = bytesToBase64Url(new Uint8Array(signatureBuf));

  return `${payloadEncoded}.${sigEncoded}`;
}

/**
 * Verifies an HMAC-SHA256 signed unsubscribe token using constant-time byte comparison.
 * Returns `{ valid: false, reason }` for tampered, malformed, or expired tokens.
 */
export async function verifyUnsubscribeToken(
  token: string,
  secret: string,
  options: {
    nowMs?: number;
    expectedUserId?: string;
    expectedScope?: UnsubscribeScope;
  } = {}
): Promise<VerifyUnsubscribeTokenResult> {
  const validSecret = assertValidSecret(secret);
  if (typeof token !== "string") {
    return { valid: false, reason: "malformed" };
  }

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".") || dotIdx === token.length - 1) {
    return { valid: false, reason: "malformed" };
  }

  const payloadEncoded = token.slice(0, dotIdx);
  const sigEncoded = token.slice(dotIdx + 1);
  const providedSig = base64UrlToBytes(sigEncoded);
  if (!providedSig) {
    return { valid: false, reason: "malformed" };
  }

  const key = await importHmacKey(validSecret);
  const expectedSigBuf = await crypto.subtle.sign("HMAC", key, utf8Bytes(payloadEncoded));
  const expectedSig = new Uint8Array(expectedSigBuf);

  if (!timingSafeEqualBytes(providedSig, expectedSig)) {
    return { valid: false, reason: "invalid_signature" };
  }

  const payloadBytes = base64UrlToBytes(payloadEncoded);
  if (!payloadBytes) {
    return { valid: false, reason: "malformed" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { valid: false, reason: "malformed" };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { valid: false, reason: "malformed" };
  }

  const candidate = parsed as Partial<UnsubscribeTokenPayload>;
  if (candidate.v !== 1) {
    return { valid: false, reason: "unsupported_version" };
  }
  if (
    typeof candidate.sub !== "string" ||
    !candidate.sub.trim() ||
    typeof candidate.scope !== "string" ||
    typeof candidate.iat !== "number" ||
    !Number.isFinite(candidate.iat) ||
    typeof candidate.exp !== "number" ||
    !Number.isFinite(candidate.exp)
  ) {
    return { valid: false, reason: "malformed" };
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (nowSec >= candidate.exp) {
    return { valid: false, reason: "expired" };
  }

  if (options.expectedUserId !== undefined && candidate.sub !== options.expectedUserId) {
    return { valid: false, reason: "user_mismatch" };
  }

  if (
    options.expectedScope !== undefined &&
    candidate.scope !== "all" &&
    candidate.scope !== options.expectedScope
  ) {
    return { valid: false, reason: "scope_mismatch" };
  }

  return {
    valid: true,
    payload: {
      v: 1,
      sub: candidate.sub,
      scope: candidate.scope as UnsubscribeScope,
      iat: candidate.iat,
      exp: candidate.exp,
    },
  };
}

/**
 * Builds RFC 8058 one-click unsubscribe headers.
 */
export function buildOneClickUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  const safeUrl = sanitizeHttpUrl(unsubscribeUrl);
  if (!safeUrl) {
    throw new Error("unsubscribeUrl must be a valid http(s) URL");
  }
  return {
    "List-Unsubscribe": `<${safeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

const DIGEST_CATEGORY_LABELS: Readonly<Record<EmailDigestCategory, string>> = {
  likes: "Likes",
  comments: "Comments",
  remixes: "Remixes",
  follows: "New Followers",
  mentions: "Mentions",
  featured: "Featured",
  system: "Updates",
};

export function buildEmailDigest(input: EmailDigestInput): BuiltEmailDigest {
  const nowMs = input.nowMs ?? Date.now();
  const recipientId = normalizeNonEmpty(input.recipientId, "recipientId");
  const recipientEmail = normalizeNonEmpty(input.recipientEmail, "recipientEmail");
  const maxItemsPerCategory = clamp(Math.floor(input.maxItemsPerCategory ?? 5), 1, 25);
  const generatedAt = new Date(nowMs).toISOString();

  const headers: Record<string, string> = {};
  const safeUnsubscribeUrl = sanitizeHttpUrl(input.unsubscribeUrl);
  if (safeUnsubscribeUrl) {
    Object.assign(headers, buildOneClickUnsubscribeHeaders(safeUnsubscribeUrl));
  }

  if (input.unsubscribedAll) {
    return {
      shouldSend: false,
      reason: "unsubscribed",
      recipientId,
      recipientEmail,
      frequency: input.frequency,
      totalItems: 0,
      subject: "",
      textBody: "",
      htmlBody: "",
      sections: [],
      headers,
      generatedAt,
    };
  }

  const muted = new Set<EmailDigestCategory>(input.unsubscribedCategories ?? []);
  const grouped = new Map<EmailDigestCategory, EmailDigestItem[]>();

  for (const item of input.items) {
    if (muted.has(item.category)) continue;
    if (input.windowStartMs !== undefined && item.timestampMs < input.windowStartMs) continue;
    if (input.windowEndMs !== undefined && item.timestampMs > input.windowEndMs) continue;

    let list = grouped.get(item.category);
    if (!list) {
      list = [];
      grouped.set(item.category, list);
    }
    list.push(item);
  }

  const sections: EmailDigestSection[] = [];
  let totalItems = 0;
  for (const category of EMAIL_DIGEST_CATEGORIES) {
    const list = grouped.get(category);
    if (!list || list.length === 0) continue;
    list.sort((a, b) => b.timestampMs - a.timestampMs);
    totalItems += list.length;
    sections.push({
      category,
      count: list.length,
      items: list.slice(0, maxItemsPerCategory),
    });
  }

  if (totalItems === 0) {
    return {
      shouldSend: false,
      reason: "no_activity",
      recipientId,
      recipientEmail,
      frequency: input.frequency,
      totalItems: 0,
      subject: "",
      textBody: "",
      htmlBody: "",
      sections: [],
      headers,
      generatedAt,
    };
  }

  const greetingName = input.recipientName?.trim() || "Creator";
  const periodLabel = input.frequency === "daily" ? "Daily" : "Weekly";
  const subject = `Your ${periodLabel} Digest: ${totalItems} new update${totalItems === 1 ? "" : "s"}`;

  const textLines: string[] = [
    `Hi ${greetingName},`,
    "",
    `Here is your ${input.frequency} activity summary (${totalItems} update${totalItems === 1 ? "" : "s"}):`,
    "",
  ];

  const htmlSections: string[] = [];

  for (const section of sections) {
    const label = DIGEST_CATEGORY_LABELS[section.category];
    textLines.push(`${label} (${section.count})`);
    const htmlItems: string[] = [];

    for (const item of section.items) {
      const safeTargetUrl = sanitizeHttpUrl(item.targetUrl);
      const actorPrefix = item.actorName?.trim() ? `${item.actorName.trim()}: ` : "";
      textLines.push(
        `- ${actorPrefix}${item.title} — ${item.summary}${safeTargetUrl ? ` (${safeTargetUrl})` : ""}`
      );
      const escapedTitle = escapeHtml(item.title);
      const escapedSummary = escapeHtml(item.summary);
      const escapedActor = item.actorName?.trim()
        ? `<strong>${escapeHtml(item.actorName.trim())}</strong>: `
        : "";
      const titleHtml = safeTargetUrl
        ? `<a href="${escapeHtml(safeTargetUrl)}">${escapedTitle}</a>`
        : escapedTitle;
      htmlItems.push(`<li>${escapedActor}${titleHtml} — ${escapedSummary}</li>`);
    }

    const remaining = section.count - section.items.length;
    if (remaining > 0) {
      textLines.push(`  ...and ${remaining} more`);
      htmlItems.push(`<li><em>...and ${remaining} more</em></li>`);
    }

    textLines.push("");
    htmlSections.push(
      `<section><h2>${escapeHtml(label)} (${section.count})</h2><ul>${htmlItems.join("")}</ul></section>`
    );
  }

  if (safeUnsubscribeUrl) {
    textLines.push(`Unsubscribe: ${safeUnsubscribeUrl}`);
  }

  const unsubHtml = safeUnsubscribeUrl
    ? `<footer><p><a href="${escapeHtml(safeUnsubscribeUrl)}">Unsubscribe in one click</a></p></footer>`
    : "";

  const htmlBody = [
    "<!doctype html><html><body>",
    `<p>Hi ${escapeHtml(greetingName)},</p>`,
    `<p>Here is your ${escapeHtml(input.frequency)} activity summary (${totalItems} update${totalItems === 1 ? "" : "s"}):</p>`,
    ...htmlSections,
    unsubHtml,
    "</body></html>",
  ].join("");

  return {
    shouldSend: true,
    recipientId,
    recipientEmail,
    frequency: input.frequency,
    totalItems,
    subject,
    textBody: textLines.join("\n").trim(),
    htmlBody,
    sections,
    headers,
    generatedAt,
  };
}

// ---------------------------------------------------------------------------
// 3. Respectful Web-Push Permission Timing Gate (PRJ-4934)
// ---------------------------------------------------------------------------

export type PushPermissionState = "default" | "granted" | "denied" | "unsupported";

export interface PushEngagementContext {
  permissionState: PushPermissionState;
  meaningfulActionsCompleted: number;
  sessionsCount: number;
  timeOnPageMs: number;
  dismissCount: number;
  lastPromptedAtMs?: number;
  lastDismissedAtMs?: number;
  permanentlyOptedOut?: boolean;
  inActiveComposer?: boolean;
  justCompletedExportOrPublish?: boolean;
  isFirstVisit?: boolean;
  nowMs?: number;
}

export interface PushPromptGateConfig {
  minSessions: number;
  minMeaningfulActions: number;
  minTimeOnPageMs: number;
  baseCooldownDays: number;
  maxDismissals: number;
  backoffMultiplier: number;
}

export const DEFAULT_PUSH_PROMPT_GATE_CONFIG: Readonly<PushPromptGateConfig> = {
  minSessions: 2,
  minMeaningfulActions: 2,
  minTimeOnPageMs: 20_000,
  baseCooldownDays: 14,
  maxDismissals: 3,
  backoffMultiplier: 2,
};

export type PushPromptBlockReason =
  | "eligible"
  | "unsupported"
  | "already_granted"
  | "browser_denied"
  | "permanently_opted_out"
  | "max_dismissals_reached"
  | "active_composer"
  | "first_visit_hold"
  | "cooldown_active"
  | "insufficient_sessions"
  | "insufficient_engagement"
  | "insufficient_time_on_page";

export interface PushPermissionGateResult {
  shouldPrompt: boolean;
  reason: PushPromptBlockReason;
  recommendedStrategy: "soft_ask" | "none";
  nextEligibleAtMs: number | null;
  cooldownMs: number;
}

export function evaluatePushPermissionGate(
  context: PushEngagementContext,
  configOverrides: Partial<PushPromptGateConfig> = {}
): PushPermissionGateResult {
  const cfg: PushPromptGateConfig = {
    minSessions: Math.max(1, Math.floor(configOverrides.minSessions ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.minSessions)),
    minMeaningfulActions: Math.max(
      1,
      Math.floor(configOverrides.minMeaningfulActions ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.minMeaningfulActions)
    ),
    minTimeOnPageMs: Math.max(0, configOverrides.minTimeOnPageMs ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.minTimeOnPageMs),
    baseCooldownDays: Math.max(1, configOverrides.baseCooldownDays ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.baseCooldownDays),
    maxDismissals: Math.max(1, Math.floor(configOverrides.maxDismissals ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.maxDismissals)),
    backoffMultiplier: Math.max(1, configOverrides.backoffMultiplier ?? DEFAULT_PUSH_PROMPT_GATE_CONFIG.backoffMultiplier),
  };

  const nowMs = context.nowMs ?? Date.now();
  const dismissCount = Math.max(0, Math.floor(context.dismissCount));
  const cooldownMs =
    cfg.baseCooldownDays *
    MS_PER_DAY *
    Math.pow(cfg.backoffMultiplier, Math.max(0, dismissCount - 1));

  const deny = (
    reason: PushPromptBlockReason,
    nextEligibleAtMs: number | null = null
  ): PushPermissionGateResult => ({
    shouldPrompt: false,
    reason,
    recommendedStrategy: "none",
    nextEligibleAtMs,
    cooldownMs,
  });

  if (context.permissionState === "unsupported") return deny("unsupported");
  if (context.permissionState === "granted") return deny("already_granted");
  if (context.permissionState === "denied") return deny("browser_denied");
  if (context.permanentlyOptedOut) return deny("permanently_opted_out");
  if (dismissCount >= cfg.maxDismissals) return deny("max_dismissals_reached");
  if (context.inActiveComposer) return deny("active_composer");

  const lastInteractionMs = Math.max(
    context.lastPromptedAtMs ?? -Infinity,
    context.lastDismissedAtMs ?? -Infinity
  );
  if (Number.isFinite(lastInteractionMs)) {
    const nextEligible = lastInteractionMs + cooldownMs;
    if (nowMs < nextEligible) {
      return deny("cooldown_active", nextEligible);
    }
  }

  if (context.isFirstVisit) return deny("first_visit_hold");

  if (context.sessionsCount < cfg.minSessions) {
    return deny("insufficient_sessions");
  }

  const meetsValueMoment =
    Boolean(context.justCompletedExportOrPublish) ||
    context.meaningfulActionsCompleted >= cfg.minMeaningfulActions;
  if (!meetsValueMoment) {
    return deny("insufficient_engagement");
  }

  if (!context.justCompletedExportOrPublish && context.timeOnPageMs < cfg.minTimeOnPageMs) {
    return deny("insufficient_time_on_page");
  }

  return {
    shouldPrompt: true,
    reason: "eligible",
    recommendedStrategy: "soft_ask",
    nextEligibleAtMs: nowMs,
    cooldownMs,
  };
}

// ---------------------------------------------------------------------------
// 4. SSE Badge Update Stream Formatter & Polling Fallback (PRJ-4936)
// ---------------------------------------------------------------------------

export interface BadgeUpdatePayload {
  unreadNotifications: number;
  unreadMessages?: number;
  pendingModeration?: number;
  updatedAt: string;
  version?: number;
}

export interface SseEventInput {
  event?: string;
  id?: string;
  data: unknown;
  retryMs?: number;
}

export interface PollingFallbackOptions {
  endpoint: string;
  intervalMs?: number;
  maxIntervalMs?: number;
  backoffFactor?: number;
  jitterRatio?: number;
  timeoutMs?: number;
  recommendedWhen?: readonly string[];
}

export interface PollingFallbackDescriptor {
  mode: "polling";
  endpoint: string;
  method: "GET";
  intervalMs: number;
  maxIntervalMs: number;
  backoffFactor: number;
  jitterRatio: number;
  timeoutMs: number;
  eTagHeader: "ETag";
  ifNoneMatchHeader: "If-None-Match";
  retryAfterHeader: "Retry-After";
  recommendedWhen: string[];
}

function stripSseControlChars(value: string): string {
  return value.replace(/[\r\n\0]+/g, "");
}

export function createSseBadgeStreamHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  };
}

export function formatSseEvent(input: SseEventInput): string {
  const lines: string[] = [];

  if (input.id !== undefined) {
    const cleanId = stripSseControlChars(input.id);
    if (cleanId) lines.push(`id: ${cleanId}`);
  }

  if (input.event !== undefined) {
    const cleanEvent = stripSseControlChars(input.event);
    if (cleanEvent) lines.push(`event: ${cleanEvent}`);
  }

  if (input.retryMs !== undefined && Number.isFinite(input.retryMs) && input.retryMs >= 0) {
    lines.push(`retry: ${Math.floor(input.retryMs)}`);
  }

  const serialized =
    typeof input.data === "string" ? input.data : JSON.stringify(input.data);
  const dataLines = serialized.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  for (const line of dataLines) {
    lines.push(`data: ${line}`);
  }

  return `${lines.join("\n")}\n\n`;
}

export function formatSseComment(comment: string): string {
  const clean = stripSseControlChars(comment);
  return `: ${clean}\n\n`;
}

export function formatBadgeUpdateSseEvent(
  payload: BadgeUpdatePayload,
  options: { id?: string; retryMs?: number } = {}
): string {
  const normalized: BadgeUpdatePayload = {
    unreadNotifications: Math.max(0, Math.floor(payload.unreadNotifications)),
    ...(payload.unreadMessages !== undefined
      ? { unreadMessages: Math.max(0, Math.floor(payload.unreadMessages)) }
      : {}),
    ...(payload.pendingModeration !== undefined
      ? { pendingModeration: Math.max(0, Math.floor(payload.pendingModeration)) }
      : {}),
    updatedAt: payload.updatedAt,
    ...(payload.version !== undefined ? { version: Math.floor(payload.version) } : {}),
  };

  return formatSseEvent({
    id: options.id,
    event: "badge_update",
    data: normalized,
    retryMs: options.retryMs ?? 15_000,
  });
}

export function computeBadgeStreamRetryDelay(
  attempt: number,
  baseMs = 1_000,
  maxMs = 60_000
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const safeBase = Math.max(250, baseMs);
  const safeMax = Math.max(safeBase, maxMs);
  return Math.min(safeMax, Math.floor(safeBase * Math.pow(2, safeAttempt)));
}

export function buildPollingFallbackDescriptor(
  options: PollingFallbackOptions
): PollingFallbackDescriptor {
  const endpoint = normalizeNonEmpty(options.endpoint, "endpoint");
  if (
    !endpoint.startsWith("/") &&
    !endpoint.startsWith("https://") &&
    !endpoint.startsWith("http://")
  ) {
    throw new Error("endpoint must be a relative path or http(s) URL");
  }

  const intervalMs = clamp(Math.floor(options.intervalMs ?? 30_000), 5_000, 300_000);
  const maxIntervalMs = clamp(
    Math.floor(options.maxIntervalMs ?? 120_000),
    intervalMs,
    600_000
  );

  return {
    mode: "polling",
    endpoint,
    method: "GET",
    intervalMs,
    maxIntervalMs,
    backoffFactor: clamp(options.backoffFactor ?? 1.5, 1, 4),
    jitterRatio: clamp(options.jitterRatio ?? 0.2, 0, 0.5),
    timeoutMs: clamp(Math.floor(options.timeoutMs ?? 8_000), 1_000, 30_000),
    eTagHeader: "ETag",
    ifNoneMatchHeader: "If-None-Match",
    retryAfterHeader: "Retry-After",
    recommendedWhen: options.recommendedWhen
      ? [...options.recommendedWhen]
      : ["sse_unavailable", "proxy_buffering", "background_tab", "reconnect_exhausted"],
  };
}

// ---------------------------------------------------------------------------
// 5. Illegal Content Escalation & Fail-Closed CSAM Hash-Matching (PRJ-4948)
// ---------------------------------------------------------------------------

export type IllegalContentHashAlgorithm = "pdq" | "md5" | "sha256" | "photodna";

export interface ContentHashDigest {
  algorithm: IllegalContentHashAlgorithm;
  value: string;
}

export interface CsamHashCheckRequest {
  contentId: string;
  mediaUrl?: string;
  mimeType?: string;
  hashes: readonly ContentHashDigest[];
  submittedAt?: string;
}

export interface CsamHashMatchHit {
  algorithm: IllegalContentHashAlgorithm;
  matchedHash: string;
  feedName: string;
  severity: "critical";
  confidence: number;
  externalRefId?: string;
}

export interface CsamProviderCheckResponse {
  providerName: string;
  feedVersion: string;
  checkedAt: string;
  matches: CsamHashMatchHit[];
}

export interface CsamHashMatchingProvider {
  readonly name: string;
  readonly configured: boolean;
  checkHashes(request: CsamHashCheckRequest): Promise<CsamProviderCheckResponse>;
}

export type CsamCheckResult =
  | {
      status: "match_found";
      action: "quarantine_and_escalate";
      failClosed: false;
      providerName: string;
      feedVersion: string;
      checkedAt: string;
      matches: CsamHashMatchHit[];
    }
  | {
      status: "no_match";
      action: "allow_pending_standard_moderation";
      failClosed: false;
      providerName: string;
      feedVersion: string;
      checkedAt: string;
      matches: [];
    }
  | {
      status:
        | "provider_unconfigured"
        | "provider_error"
        | "timeout"
        | "invalid_input"
        | "empty_hashes";
      action: "quarantine_pending_verification";
      failClosed: true;
      reason: string;
      providerName?: string;
      checkedAt: string;
      error?: string;
    };

const VALID_HASH_ALGORITHMS = new Set<string>(["pdq", "md5", "sha256", "photodna"]);

function isValidHashDigest(digest: ContentHashDigest): boolean {
  if (!VALID_HASH_ALGORITHMS.has(digest.algorithm)) return false;
  const val = digest.value?.trim();
  if (!val) return false;
  if (digest.algorithm === "md5") return /^[a-fA-F0-9]{32}$/.test(val);
  if (digest.algorithm === "sha256") return /^[a-fA-F0-9]{64}$/.test(val);
  if (digest.algorithm === "pdq") return /^[a-fA-F0-9]{64}$/.test(val);
  return val.length >= 16 && val.length <= 512;
}

/**
 * Explicit unconfigured CSAM provider stub that ALWAYS fails closed.
 * Never pretends to have checked or cleared hashes against a feed.
 */
export function createUnconfiguredCsamProvider(
  name = "unconfigured_csam_provider"
): CsamHashMatchingProvider {
  return {
    name,
    configured: false,
    async checkHashes(): Promise<CsamProviderCheckResponse> {
      throw new Error(
        `CSAM hash-matching provider "${name}" is not configured; cannot perform verification`
      );
    },
  };
}

/**
 * Executes a CSAM hash check against a real configured provider.
 * Strictly fails closed (`quarantine_pending_verification`) when:
 * - No provider is passed or `provider.configured === false`
 * - Hashes are missing or malformed
 * - Provider throws, times out, or returns an incomplete response without `feedVersion`
 */
export async function evaluateCsamHashCheck(
  request: CsamHashCheckRequest,
  provider: CsamHashMatchingProvider | null | undefined,
  options: { timeoutMs?: number; nowMs?: number } = {}
): Promise<CsamCheckResult> {
  const checkedAt = new Date(options.nowMs ?? Date.now()).toISOString();

  if (!request?.contentId?.trim()) {
    return {
      status: "invalid_input",
      action: "quarantine_pending_verification",
      failClosed: true,
      reason: "contentId is required for hash verification",
      checkedAt,
    };
  }

  if (!Array.isArray(request.hashes) || request.hashes.length === 0) {
    return {
      status: "empty_hashes",
      action: "quarantine_pending_verification",
      failClosed: true,
      reason: "No content hashes supplied; refusing to treat unhashed media as clean",
      providerName: provider?.name,
      checkedAt,
    };
  }

  if (!request.hashes.every(isValidHashDigest)) {
    return {
      status: "invalid_input",
      action: "quarantine_pending_verification",
      failClosed: true,
      reason: "One or more supplied hash digests are malformed",
      providerName: provider?.name,
      checkedAt,
    };
  }

  if (!provider || !provider.configured) {
    return {
      status: "provider_unconfigured",
      action: "quarantine_pending_verification",
      failClosed: true,
      reason: "No configured CSAM hash-matching provider feed is available",
      providerName: provider?.name,
      checkedAt,
    };
  }

  const timeoutMs = clamp(Math.floor(options.timeoutMs ?? 5_000), 100, 30_000);
  let timerId: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      provider.checkHashes(request),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`CSAM provider timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);

    if (
      !response ||
      typeof response.providerName !== "string" ||
      !response.providerName.trim() ||
      typeof response.feedVersion !== "string" ||
      !response.feedVersion.trim() ||
      !Array.isArray(response.matches)
    ) {
      return {
        status: "provider_error",
        action: "quarantine_pending_verification",
        failClosed: true,
        reason: "Provider returned an incomplete or unverified response (missing feedVersion or matches)",
        providerName: provider.name,
        checkedAt,
      };
    }

    if (response.matches.length > 0) {
      return {
        status: "match_found",
        action: "quarantine_and_escalate",
        failClosed: false,
        providerName: response.providerName,
        feedVersion: response.feedVersion,
        checkedAt: response.checkedAt || checkedAt,
        matches: response.matches.map((hit) => ({ ...hit, severity: "critical" })),
      };
    }

    return {
      status: "no_match",
      action: "allow_pending_standard_moderation",
      failClosed: false,
      providerName: response.providerName,
      feedVersion: response.feedVersion,
      checkedAt: response.checkedAt || checkedAt,
      matches: [],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isTimeout = /timed out/i.test(message);
    return {
      status: isTimeout ? "timeout" : "provider_error",
      action: "quarantine_pending_verification",
      failClosed: true,
      reason: isTimeout
        ? "CSAM hash-matching provider timed out; quarantining fail-closed"
        : "CSAM hash-matching provider errored; quarantining fail-closed",
      providerName: provider.name,
      checkedAt,
      error: message,
    };
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

export type IllegalContentCategory =
  | "csam"
  | "ncmec_reportable"
  | "terrorism"
  | "imminent_violence"
  | "self_harm_imminent"
  | "other_illegal";

export type EscalationStatus =
  | "quarantined"
  | "under_legal_review"
  | "reported_to_authority"
  | "closed_confirmed"
  | "closed_unfounded";

const ESCALATION_TRANSITIONS: Readonly<Record<EscalationStatus, readonly EscalationStatus[]>> = {
  quarantined: ["under_legal_review", "reported_to_authority", "closed_unfounded"],
  under_legal_review: ["reported_to_authority", "closed_confirmed", "closed_unfounded"],
  reported_to_authority: ["closed_confirmed"],
  closed_confirmed: [],
  closed_unfounded: [],
};

export interface EscalationAuditEntry {
  at: string;
  actorId: string;
  fromStatus: EscalationStatus | null;
  toStatus: EscalationStatus;
  note: string;
  externalRefId?: string;
}

export interface IllegalContentEscalationCase {
  id: string;
  contentId: string;
  uploaderUserId?: string;
  category: IllegalContentCategory;
  status: EscalationStatus;
  slaMinutes: number;
  slaDueAt: string;
  contentPreserved: true;
  publicAccessDisabled: true;
  csamCheckResult?: CsamCheckResult;
  externalRefId?: string;
  createdAt: string;
  updatedAt: string;
  history: EscalationAuditEntry[];
}

export class IllegalContentEscalationStore {
  private readonly cases = new Map<string, IllegalContentEscalationCase>();
  private readonly now: () => number;
  private nextSeq = 1;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  private clone(record: IllegalContentEscalationCase): IllegalContentEscalationCase {
    return {
      ...record,
      history: record.history.map((h) => ({ ...h })),
    };
  }

  createCase(input: {
    contentId: string;
    uploaderUserId?: string;
    category: IllegalContentCategory;
    actorId: string;
    note: string;
    csamCheckResult?: CsamCheckResult;
  }): IllegalContentEscalationCase {
    const contentId = normalizeNonEmpty(input.contentId, "contentId");
    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const note = normalizeNonEmpty(input.note, "note");
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();

    const slaMinutes =
      input.category === "csam" ||
      input.category === "ncmec_reportable" ||
      input.category === "imminent_violence" ||
      input.category === "self_harm_imminent"
        ? 15
        : 60;

    const record: IllegalContentEscalationCase = {
      id: `esc_${this.nextSeq++}`,
      contentId,
      ...(input.uploaderUserId?.trim() ? { uploaderUserId: input.uploaderUserId.trim() } : {}),
      category: input.category,
      status: "quarantined",
      slaMinutes,
      slaDueAt: new Date(nowMs + slaMinutes * MS_PER_MINUTE).toISOString(),
      contentPreserved: true,
      publicAccessDisabled: true,
      ...(input.csamCheckResult ? { csamCheckResult: input.csamCheckResult } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      history: [
        {
          at: nowIso,
          actorId,
          fromStatus: null,
          toStatus: "quarantined",
          note,
        },
      ],
    };

    this.cases.set(record.id, record);
    return this.clone(record);
  }

  transitionCase(input: {
    caseId: string;
    toStatus: EscalationStatus;
    actorId: string;
    note: string;
    externalRefId?: string;
  }): IllegalContentEscalationCase {
    const record = this.cases.get(input.caseId);
    if (!record) {
      throw new Error(`Escalation case not found: ${input.caseId}`);
    }

    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const note = normalizeNonEmpty(input.note, "note");
    const allowed = ESCALATION_TRANSITIONS[record.status];
    if (!allowed.includes(input.toStatus)) {
      throw new Error(
        `Invalid escalation transition: ${record.status} -> ${input.toStatus}`
      );
    }

    let externalRefId: string | undefined;
    if (input.toStatus === "reported_to_authority") {
      externalRefId = normalizeNonEmpty(
        input.externalRefId ?? "",
        "externalRefId"
      );
      record.externalRefId = externalRefId;
    }

    const fromStatus = record.status;
    const nowIso = new Date(this.now()).toISOString();
    record.status = input.toStatus;
    record.updatedAt = nowIso;
    record.history.push({
      at: nowIso,
      actorId,
      fromStatus,
      toStatus: input.toStatus,
      note,
      ...(externalRefId ? { externalRefId } : {}),
    });

    return this.clone(record);
  }

  getCase(caseId: string): IllegalContentEscalationCase | null {
    const record = this.cases.get(caseId);
    return record ? this.clone(record) : null;
  }

  listCases(status?: EscalationStatus): IllegalContentEscalationCase[] {
    const all = Array.from(this.cases.values());
    const filtered = status ? all.filter((c) => c.status === status) : all;
    return filtered.map((c) => this.clone(c));
  }
}

// ---------------------------------------------------------------------------
// 6. Copyright Takedown / Counter-Notice / 3-Strike State Machine (PRJ-4949)
// ---------------------------------------------------------------------------

export const COPYRIGHT_STRIKE_LIMIT = 3;
export const DEFAULT_COUNTER_NOTICE_BUSINESS_DAYS = 10;

export type CopyrightCaseStatus =
  | "submitted"
  | "under_review"
  | "takedown_active"
  | "counter_notice_waiting_period"
  | "restored"
  | "permanently_removed"
  | "dismissed"
  | "withdrawn";

export type RepeatInfringerStanding =
  | "good_standing"
  | "warning"
  | "restricted"
  | "terminated";

export const COPYRIGHT_CASE_TRANSITIONS: Readonly<
  Record<CopyrightCaseStatus, readonly CopyrightCaseStatus[]>
> = {
  submitted: ["under_review", "takedown_active", "dismissed", "withdrawn"],
  under_review: ["takedown_active", "dismissed", "withdrawn"],
  takedown_active: ["counter_notice_waiting_period", "permanently_removed", "withdrawn"],
  counter_notice_waiting_period: ["restored", "permanently_removed", "withdrawn"],
  restored: [],
  permanently_removed: [],
  dismissed: [],
  withdrawn: [],
};

export interface SubmitCopyrightTakedownInput {
  targetContentId: string;
  uploaderUserId: string;
  claimantName: string;
  claimantEmail: string;
  workDescription: string;
  infringingUrl: string;
  goodFaithDeclaration: boolean;
  perjuryDeclaration: boolean;
  signature: string;
}

export interface SubmitCounterNoticeInput {
  caseId: string;
  respondentUserId: string;
  respondentName: string;
  statement: string;
  consentToJurisdiction: boolean;
  perjuryDeclaration: boolean;
  signature: string;
  waitingBusinessDays?: number;
}

export interface CounterNoticeRecord {
  respondentUserId: string;
  respondentName: string;
  statement: string;
  consentToJurisdiction: true;
  perjuryDeclaration: true;
  signature: string;
  submittedAt: string;
  restorationEligibleAtMs: number;
  restorationEligibleAt: string;
  lawsuitFiledAt?: string;
  lawsuitRef?: string;
}

export interface CopyrightStrikeRecord {
  id: string;
  caseId: string;
  userId: string;
  contentId: string;
  issuedAtMs: number;
  issuedAt: string;
  expiresAtMs: number | null;
  status: "active" | "retracted" | "expired";
  retractedReason?: string;
}

export interface CopyrightCaseAuditEntry {
  at: string;
  actorId: string;
  fromStatus: CopyrightCaseStatus | null;
  toStatus: CopyrightCaseStatus;
  note: string;
}

export interface CopyrightCaseRecord {
  id: string;
  targetContentId: string;
  uploaderUserId: string;
  claimantName: string;
  claimantEmail: string;
  workDescription: string;
  infringingUrl: string;
  signature: string;
  status: CopyrightCaseStatus;
  strikeId?: string;
  counterNotice?: CounterNoticeRecord;
  createdAt: string;
  updatedAt: string;
  history: CopyrightCaseAuditEntry[];
}

export interface UserStrikeSummary {
  userId: string;
  activeStrikes: number;
  strikeLimit: number;
  standing: RepeatInfringerStanding;
  terminationRequired: boolean;
  strikes: CopyrightStrikeRecord[];
}

export function addBusinessDaysMs(startMs: number, businessDays: number): number {
  const daysToAdd = Math.max(0, Math.floor(businessDays));
  const cursor = new Date(startMs);
  let added = 0;
  while (added < daysToAdd) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      added += 1;
    }
  }
  return cursor.getTime();
}

export function standingForStrikeCount(activeStrikes: number): RepeatInfringerStanding {
  if (activeStrikes >= COPYRIGHT_STRIKE_LIMIT) return "terminated";
  if (activeStrikes === 2) return "restricted";
  if (activeStrikes === 1) return "warning";
  return "good_standing";
}

export class CopyrightTakedownStore {
  private readonly cases = new Map<string, CopyrightCaseRecord>();
  private readonly strikes = new Map<string, CopyrightStrikeRecord>();
  private readonly now: () => number;
  private readonly strikeWindowMs: number | null;
  private nextCaseSeq = 1;
  private nextStrikeSeq = 1;

  constructor(options: { now?: () => number; strikeWindowDays?: number | null } = {}) {
    this.now = options.now ?? (() => Date.now());
    const days = options.strikeWindowDays === undefined ? 365 : options.strikeWindowDays;
    this.strikeWindowMs = days === null ? null : Math.max(1, days) * MS_PER_DAY;
  }

  private cloneCase(c: CopyrightCaseRecord): CopyrightCaseRecord {
    return {
      ...c,
      ...(c.counterNotice ? { counterNotice: { ...c.counterNotice } } : {}),
      history: c.history.map((h) => ({ ...h })),
    };
  }

  private transition(
    record: CopyrightCaseRecord,
    toStatus: CopyrightCaseStatus,
    actorId: string,
    note: string
  ): void {
    if (!COPYRIGHT_CASE_TRANSITIONS[record.status].includes(toStatus)) {
      throw new Error(
        `Invalid copyright case transition: ${record.status} -> ${toStatus}`
      );
    }
    const nowIso = new Date(this.now()).toISOString();
    const fromStatus = record.status;
    record.status = toStatus;
    record.updatedAt = nowIso;
    record.history.push({ at: nowIso, actorId, fromStatus, toStatus, note });
  }

  private retractCaseStrike(record: CopyrightCaseRecord, reason: string): void {
    if (!record.strikeId) return;
    const strike = this.strikes.get(record.strikeId);
    if (strike && strike.status === "active") {
      strike.status = "retracted";
      strike.retractedReason = reason;
    }
  }

  submitTakedown(input: SubmitCopyrightTakedownInput): CopyrightCaseRecord {
    if (!input.goodFaithDeclaration) {
      throw new Error("DMCA notice requires goodFaithDeclaration=true");
    }
    if (!input.perjuryDeclaration) {
      throw new Error("DMCA notice requires perjuryDeclaration=true");
    }

    const safeUrl = sanitizeHttpUrl(input.infringingUrl);
    if (!safeUrl) {
      throw new Error("infringingUrl must be a valid http(s) URL");
    }

    const nowIso = new Date(this.now()).toISOString();
    const record: CopyrightCaseRecord = {
      id: `dmca_${this.nextCaseSeq++}`,
      targetContentId: normalizeNonEmpty(input.targetContentId, "targetContentId"),
      uploaderUserId: normalizeNonEmpty(input.uploaderUserId, "uploaderUserId"),
      claimantName: normalizeNonEmpty(input.claimantName, "claimantName"),
      claimantEmail: normalizeNonEmpty(input.claimantEmail, "claimantEmail"),
      workDescription: normalizeNonEmpty(input.workDescription, "workDescription"),
      infringingUrl: safeUrl,
      signature: normalizeNonEmpty(input.signature, "signature"),
      status: "submitted",
      createdAt: nowIso,
      updatedAt: nowIso,
      history: [
        {
          at: nowIso,
          actorId: input.claimantEmail.trim(),
          fromStatus: null,
          toStatus: "submitted",
          note: "DMCA takedown notice submitted",
        },
      ],
    };

    this.cases.set(record.id, record);
    return this.cloneCase(record);
  }

  startReview(caseId: string, reviewerId: string, note = "Review started"): CopyrightCaseRecord {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    this.transition(record, "under_review", normalizeNonEmpty(reviewerId, "reviewerId"), note);
    return this.cloneCase(record);
  }

  executeTakedown(
    caseId: string,
    reviewerId: string,
    note = "Content removed per valid DMCA notice"
  ): { caseRecord: CopyrightCaseRecord; strike: CopyrightStrikeRecord; userStanding: UserStrikeSummary } {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    const actor = normalizeNonEmpty(reviewerId, "reviewerId");
    this.transition(record, "takedown_active", actor, note);

    const nowMs = this.now();
    const strike: CopyrightStrikeRecord = {
      id: `stk_${this.nextStrikeSeq++}`,
      caseId: record.id,
      userId: record.uploaderUserId,
      contentId: record.targetContentId,
      issuedAtMs: nowMs,
      issuedAt: new Date(nowMs).toISOString(),
      expiresAtMs: this.strikeWindowMs === null ? null : nowMs + this.strikeWindowMs,
      status: "active",
    };

    this.strikes.set(strike.id, strike);
    record.strikeId = strike.id;

    return {
      caseRecord: this.cloneCase(record),
      strike: { ...strike },
      userStanding: this.getUserStrikeSummary(record.uploaderUserId),
    };
  }

  dismissCase(caseId: string, reviewerId: string, note: string): CopyrightCaseRecord {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    this.transition(
      record,
      "dismissed",
      normalizeNonEmpty(reviewerId, "reviewerId"),
      normalizeNonEmpty(note, "note")
    );
    return this.cloneCase(record);
  }

  withdrawClaim(caseId: string, actorId: string, note = "Claim withdrawn"): CopyrightCaseRecord {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    this.transition(record, "withdrawn", normalizeNonEmpty(actorId, "actorId"), note);
    this.retractCaseStrike(record, "claim_withdrawn");
    return this.cloneCase(record);
  }

  submitCounterNotice(input: SubmitCounterNoticeInput): CopyrightCaseRecord {
    const record = this.cases.get(input.caseId);
    if (!record) throw new Error(`Copyright case not found: ${input.caseId}`);

    if (!input.consentToJurisdiction) {
      throw new Error("Counter-notice requires consentToJurisdiction=true");
    }
    if (!input.perjuryDeclaration) {
      throw new Error("Counter-notice requires perjuryDeclaration=true");
    }

    const respondentUserId = normalizeNonEmpty(input.respondentUserId, "respondentUserId");
    if (respondentUserId !== record.uploaderUserId) {
      throw new Error("Only the content uploader may submit a counter-notice");
    }

    const nowMs = this.now();
    const waitDays = input.waitingBusinessDays ?? DEFAULT_COUNTER_NOTICE_BUSINESS_DAYS;
    const eligibleAtMs = addBusinessDaysMs(nowMs, waitDays);

    this.transition(
      record,
      "counter_notice_waiting_period",
      respondentUserId,
      "Valid counter-notice received; waiting period started"
    );

    record.counterNotice = {
      respondentUserId,
      respondentName: normalizeNonEmpty(input.respondentName, "respondentName"),
      statement: normalizeNonEmpty(input.statement, "statement"),
      consentToJurisdiction: true,
      perjuryDeclaration: true,
      signature: normalizeNonEmpty(input.signature, "signature"),
      submittedAt: new Date(nowMs).toISOString(),
      restorationEligibleAtMs: eligibleAtMs,
      restorationEligibleAt: new Date(eligibleAtMs).toISOString(),
    };

    return this.cloneCase(record);
  }

  recordLawsuitFiled(
    caseId: string,
    actorId: string,
    lawsuitRef: string
  ): CopyrightCaseRecord {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    if (record.status !== "counter_notice_waiting_period" || !record.counterNotice) {
      throw new Error("Lawsuit notice can only be recorded during counter_notice_waiting_period");
    }

    const ref = normalizeNonEmpty(lawsuitRef, "lawsuitRef");
    record.counterNotice.lawsuitFiledAt = new Date(this.now()).toISOString();
    record.counterNotice.lawsuitRef = ref;
    this.transition(
      record,
      "permanently_removed",
      normalizeNonEmpty(actorId, "actorId"),
      `Court action filed (${ref}); content remains removed`
    );

    return this.cloneCase(record);
  }

  finalizeCounterNoticeRestoration(
    caseId: string,
    actorId = "system"
  ): CopyrightCaseRecord {
    const record = this.cases.get(caseId);
    if (!record) throw new Error(`Copyright case not found: ${caseId}`);
    if (record.status !== "counter_notice_waiting_period" || !record.counterNotice) {
      throw new Error(`Case ${caseId} is not in counter_notice_waiting_period`);
    }
    if (record.counterNotice.lawsuitFiledAt) {
      throw new Error("Cannot restore content after a lawsuit has been filed");
    }
    const nowMs = this.now();
    if (nowMs < record.counterNotice.restorationEligibleAtMs) {
      throw new Error(
        `Counter-notice waiting period has not elapsed (eligible at ${record.counterNotice.restorationEligibleAt})`
      );
    }

    this.transition(
      record,
      "restored",
      actorId,
      "Uncontested counter-notice waiting period elapsed; content restored"
    );
    this.retractCaseStrike(record, "counter_notice_restored");
    return this.cloneCase(record);
  }

  getUserStrikeSummary(userId: string): UserStrikeSummary {
    const nowMs = this.now();
    const userStrikes: CopyrightStrikeRecord[] = [];
    let activeStrikes = 0;

    for (const strike of this.strikes.values()) {
      if (strike.userId !== userId) continue;
      if (
        strike.status === "active" &&
        strike.expiresAtMs !== null &&
        nowMs >= strike.expiresAtMs
      ) {
        strike.status = "expired";
      }
      if (strike.status === "active") {
        activeStrikes += 1;
      }
      userStrikes.push({ ...strike });
    }

    const standing = standingForStrikeCount(activeStrikes);
    return {
      userId,
      activeStrikes,
      strikeLimit: COPYRIGHT_STRIKE_LIMIT,
      standing,
      terminationRequired: standing === "terminated",
      strikes: userStrikes,
    };
  }

  getCase(caseId: string): CopyrightCaseRecord | null {
    const record = this.cases.get(caseId);
    return record ? this.cloneCase(record) : null;
  }

  listCases(status?: CopyrightCaseStatus): CopyrightCaseRecord[] {
    const all = Array.from(this.cases.values());
    const filtered = status ? all.filter((c) => c.status === status) : all;
    return filtered.map((c) => this.cloneCase(c));
  }
}

// ---------------------------------------------------------------------------
// 7. Admin Dashboard Overview Builder (PRJ-4950)
// ---------------------------------------------------------------------------

export interface AdminDashboardAlert {
  severity: "critical" | "warning" | "info";
  code: string;
  message: string;
}

export interface AdminDashboardOverviewInput {
  nowMs?: number;
  users: {
    total: number;
    active: number;
    newInPeriod: number;
    suspended: number;
    verified: number;
    byRole?: Partial<Record<UserRole, number>>;
  };
  content: {
    total: number;
    published: number;
    hidden: number;
    featured: number;
    pinned: number;
    newInPeriod: number;
    pendingReview: number;
  };
  safety: {
    openReports: number;
    criticalReports: number;
    slaBreaches: number;
    pendingAppeals: number;
    activeCopyrightCases: number;
    quarantinedIllegalCases: number;
    csamProviderConfigured: boolean;
    csamFailClosedCount?: number;
  };
  system: {
    errorCount: number;
    webVitalPoorCount: number;
    queueDepth: number;
    activeKillSwitches: readonly string[];
  };
}

export interface AdminDashboardOverview {
  generatedAt: string;
  health: "healthy" | "degraded" | "critical";
  users: AdminDashboardOverviewInput["users"];
  content: AdminDashboardOverviewInput["content"];
  safety: AdminDashboardOverviewInput["safety"];
  system: AdminDashboardOverviewInput["system"];
  alerts: AdminDashboardAlert[];
}

export function buildAdminDashboardOverview(
  input: AdminDashboardOverviewInput
): AdminDashboardOverview {
  const generatedAt = new Date(input.nowMs ?? Date.now()).toISOString();
  const alerts: AdminDashboardAlert[] = [];

  if (!input.safety.csamProviderConfigured) {
    alerts.push({
      severity: "critical",
      code: "csam_provider_unconfigured",
      message: "CSAM hash-matching provider is unconfigured; uploads are failing closed to quarantine.",
    });
  }
  if (input.safety.quarantinedIllegalCases > 0) {
    alerts.push({
      severity: "critical",
      code: "illegal_content_quarantined",
      message: `${input.safety.quarantinedIllegalCases} illegal-content escalation case(s) awaiting review.`,
    });
  }
  if (input.safety.slaBreaches > 0) {
    alerts.push({
      severity: "critical",
      code: "moderation_sla_breach",
      message: `${input.safety.slaBreaches} moderation report(s) breached SLA.`,
    });
  }
  if (input.safety.criticalReports > 0) {
    alerts.push({
      severity: "warning",
      code: "critical_reports_open",
      message: `${input.safety.criticalReports} critical report(s) open in triage queue.`,
    });
  }
  if ((input.safety.csamFailClosedCount ?? 0) > 0) {
    alerts.push({
      severity: "warning",
      code: "csam_fail_closed_events",
      message: `${input.safety.csamFailClosedCount} media check(s) failed closed and require verification.`,
    });
  }
  if (input.system.activeKillSwitches.length > 0) {
    alerts.push({
      severity: "warning",
      code: "kill_switches_active",
      message: `Active kill switch(es): ${input.system.activeKillSwitches.join(", ")}.`,
    });
  }
  if (input.system.errorCount >= 10) {
    alerts.push({
      severity: "warning",
      code: "elevated_error_count",
      message: `${input.system.errorCount} client/server error(s) recorded in window.`,
    });
  }
  if (input.system.queueDepth >= 100) {
    alerts.push({
      severity: "info",
      code: "high_queue_depth",
      message: `Background queue depth is ${input.system.queueDepth}.`,
    });
  }

  const hasCritical = alerts.some((a) => a.severity === "critical");
  const hasWarning = alerts.some((a) => a.severity === "warning");
  const health: AdminDashboardOverview["health"] = hasCritical
    ? "critical"
    : hasWarning
      ? "degraded"
      : "healthy";

  return {
    generatedAt,
    health,
    users: { ...input.users, ...(input.users.byRole ? { byRole: { ...input.users.byRole } } : {}) },
    content: { ...input.content },
    safety: { ...input.safety },
    system: {
      ...input.system,
      activeKillSwitches: [...input.system.activeKillSwitches],
    },
    alerts,
  };
}

// ---------------------------------------------------------------------------
// 8. Admin User Management (PRJ-4951)
// ---------------------------------------------------------------------------

export const USER_ROLES = ["user", "creator", "moderator", "admin", "owner"] as const;
export type UserRole = (typeof USER_ROLES)[number];

const USER_ROLE_RANK: Readonly<Record<UserRole, number>> = {
  user: 0,
  creator: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

export interface AdminUserRecord {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  verified: boolean;
  verifiedAt?: string;
  suspended: boolean;
  suspendedAt?: string;
  suspensionReason?: string;
  suspensionExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
  contentCount: number;
  strikeCount: number;
}

export interface SearchAdminUsersInput {
  query?: string;
  role?: UserRole;
  suspended?: boolean;
  verified?: boolean;
  sortBy?: "createdAt" | "username" | "contentCount" | "strikeCount";
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface AdminMutationAuditEntry {
  id: string;
  at: string;
  actorId: string;
  action: string;
  targetId: string;
  detail: Record<string, unknown>;
}

export class AdminUserManager {
  private readonly users = new Map<string, AdminUserRecord>();
  private readonly audit: AdminMutationAuditEntry[] = [];
  private readonly now: () => number;
  private auditSeq = 1;

  constructor(
    initialUsers: readonly AdminUserRecord[] = [],
    options: { now?: () => number } = {}
  ) {
    this.now = options.now ?? (() => Date.now());
    for (const user of initialUsers) {
      this.users.set(user.id, { ...user });
    }
  }

  private clone(user: AdminUserRecord): AdminUserRecord {
    return { ...user };
  }

  private recordAudit(
    actorId: string,
    action: string,
    targetId: string,
    detail: Record<string, unknown>
  ): void {
    this.audit.push({
      id: `uaud_${this.auditSeq++}`,
      at: new Date(this.now()).toISOString(),
      actorId,
      action,
      targetId,
      detail,
    });
  }

  private assertCanActAsAdmin(actorRole: UserRole): void {
    if (actorRole !== "admin" && actorRole !== "owner") {
      throw new Error(`Role "${actorRole}" is not authorized for user management`);
    }
  }

  getUser(userId: string): AdminUserRecord | null {
    const user = this.users.get(userId);
    return user ? this.clone(user) : null;
  }

  searchUsers(input: SearchAdminUsersInput = {}): PaginatedResult<AdminUserRecord> {
    const q = input.query?.trim().toLowerCase() ?? "";
    const limit = clamp(Math.floor(input.limit ?? 25), 1, 200);
    const offset = Math.max(0, Math.floor(input.offset ?? 0));
    const sortBy = input.sortBy ?? "createdAt";
    const sortDir = input.sortDir ?? "desc";

    let items = Array.from(this.users.values()).filter((u) => {
      if (input.role && u.role !== input.role) return false;
      if (input.suspended !== undefined && u.suspended !== input.suspended) return false;
      if (input.verified !== undefined && u.verified !== input.verified) return false;
      if (q) {
        const haystack = `${u.id}\n${u.email}\n${u.username}\n${u.displayName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    items.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "createdAt") cmp = a.createdAt.localeCompare(b.createdAt);
      else if (sortBy === "username") cmp = a.username.localeCompare(b.username);
      else if (sortBy === "contentCount") cmp = a.contentCount - b.contentCount;
      else if (sortBy === "strikeCount") cmp = a.strikeCount - b.strikeCount;
      if (cmp === 0) cmp = a.id.localeCompare(b.id);
      return sortDir === "asc" ? cmp : -cmp;
    });

    const total = items.length;
    const page = items.slice(offset, offset + limit).map((u) => this.clone(u));
    return {
      items: page,
      total,
      limit,
      offset,
      hasMore: offset + page.length < total,
    };
  }

  setUserRole(input: {
    actorId: string;
    actorRole: UserRole;
    targetUserId: string;
    newRole: UserRole;
    reason?: string;
  }): AdminUserRecord {
    this.assertCanActAsAdmin(input.actorRole);
    const target = this.users.get(input.targetUserId);
    if (!target) throw new Error(`User not found: ${input.targetUserId}`);
    if (input.actorId === target.id) {
      throw new Error("Admins cannot modify their own role");
    }

    const involvesPrivilegedRole =
      target.role === "owner" ||
      target.role === "admin" ||
      input.newRole === "owner" ||
      input.newRole === "admin";
    if (involvesPrivilegedRole && input.actorRole !== "owner") {
      throw new Error("Only an owner can grant or revoke admin/owner roles");
    }

    if (target.role === "owner" && input.newRole !== "owner") {
      const ownerCount = Array.from(this.users.values()).filter((u) => u.role === "owner").length;
      if (ownerCount <= 1) {
        throw new Error("Cannot demote the last remaining owner");
      }
    }

    const previousRole = target.role;
    target.role = input.newRole;
    target.updatedAt = new Date(this.now()).toISOString();
    this.recordAudit(input.actorId, "user_role_changed", target.id, {
      previousRole,
      newRole: input.newRole,
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    });

    return this.clone(target);
  }

  suspendUser(input: {
    actorId: string;
    actorRole: UserRole;
    targetUserId: string;
    reason: string;
    durationHours?: number;
  }): AdminUserRecord {
    this.assertCanActAsAdmin(input.actorRole);
    const target = this.users.get(input.targetUserId);
    if (!target) throw new Error(`User not found: ${input.targetUserId}`);
    if (input.actorId === target.id) {
      throw new Error("Admins cannot suspend themselves");
    }
    if (USER_ROLE_RANK[target.role] >= USER_ROLE_RANK[input.actorRole] && input.actorRole !== "owner") {
      throw new Error(`Cannot suspend user with equal or higher role (${target.role})`);
    }
    if (target.role === "owner") {
      throw new Error("Owner accounts cannot be suspended via admin user manager");
    }

    const reason = normalizeNonEmpty(input.reason, "reason");
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();

    target.suspended = true;
    target.suspendedAt = nowIso;
    target.suspensionReason = reason;
    if (input.durationHours !== undefined) {
      if (!Number.isFinite(input.durationHours) || input.durationHours <= 0) {
        throw new Error("durationHours must be a positive number");
      }
      target.suspensionExpiresAt = new Date(nowMs + input.durationHours * MS_PER_HOUR).toISOString();
    } else {
      delete target.suspensionExpiresAt;
    }
    target.updatedAt = nowIso;

    this.recordAudit(input.actorId, "user_suspended", target.id, {
      reason,
      ...(input.durationHours !== undefined ? { durationHours: input.durationHours } : {}),
    });

    return this.clone(target);
  }

  unsuspendUser(input: {
    actorId: string;
    actorRole: UserRole;
    targetUserId: string;
    reason: string;
  }): AdminUserRecord {
    this.assertCanActAsAdmin(input.actorRole);
    const target = this.users.get(input.targetUserId);
    if (!target) throw new Error(`User not found: ${input.targetUserId}`);

    const reason = normalizeNonEmpty(input.reason, "reason");
    const nowIso = new Date(this.now()).toISOString();
    target.suspended = false;
    delete target.suspendedAt;
    delete target.suspensionReason;
    delete target.suspensionExpiresAt;
    target.updatedAt = nowIso;

    this.recordAudit(input.actorId, "user_unsuspended", target.id, { reason });
    return this.clone(target);
  }

  setUserVerified(input: {
    actorId: string;
    actorRole: UserRole;
    targetUserId: string;
    verified: boolean;
    reason?: string;
  }): AdminUserRecord {
    this.assertCanActAsAdmin(input.actorRole);
    const target = this.users.get(input.targetUserId);
    if (!target) throw new Error(`User not found: ${input.targetUserId}`);

    const nowIso = new Date(this.now()).toISOString();
    target.verified = input.verified;
    if (input.verified) {
      target.verifiedAt = nowIso;
    } else {
      delete target.verifiedAt;
    }
    target.updatedAt = nowIso;

    this.recordAudit(
      input.actorId,
      input.verified ? "user_verified" : "user_unverified",
      target.id,
      { ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}) }
    );

    return this.clone(target);
  }

  getAuditLog(limit = 100): AdminMutationAuditEntry[] {
    const safeLimit = clamp(Math.floor(limit), 1, 1000);
    return this.audit.slice(-safeLimit).reverse().map((e) => ({ ...e, detail: { ...e.detail } }));
  }
}

// ---------------------------------------------------------------------------
// 9. Admin Content Management (PRJ-4952)
// ---------------------------------------------------------------------------

export type AdminContentStatus = "published" | "hidden" | "removed" | "quarantined";

export interface AdminContentRecord {
  id: string;
  slug: string;
  title: string;
  creatorId: string;
  creatorHandle?: string;
  tags: string[];
  status: AdminContentStatus;
  featured: boolean;
  featuredAt?: string;
  pinned: boolean;
  pinnedOrder?: number;
  pinnedAt?: string;
  hiddenReason?: string;
  hiddenBy?: string;
  hiddenAt?: string;
  likesCount: number;
  viewsCount: number;
  remixesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SearchAdminContentInput {
  query?: string;
  creatorId?: string;
  tag?: string;
  status?: AdminContentStatus;
  featured?: boolean;
  pinned?: boolean;
  sortBy?: "createdAt" | "likesCount" | "viewsCount" | "pinnedOrder";
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface BulkHideResult {
  totalRequested: number;
  succeeded: string[];
  skipped: Array<{ contentId: string; reason: string }>;
  notFound: string[];
}

export class AdminContentManager {
  private readonly items = new Map<string, AdminContentRecord>();
  private readonly audit: AdminMutationAuditEntry[] = [];
  private readonly now: () => number;
  private auditSeq = 1;

  constructor(
    initialItems: readonly AdminContentRecord[] = [],
    options: { now?: () => number } = {}
  ) {
    this.now = options.now ?? (() => Date.now());
    for (const item of initialItems) {
      this.items.set(item.id, { ...item, tags: [...item.tags] });
    }
  }

  private clone(item: AdminContentRecord): AdminContentRecord {
    return { ...item, tags: [...item.tags] };
  }

  private recordAudit(
    actorId: string,
    action: string,
    targetId: string,
    detail: Record<string, unknown>
  ): void {
    this.audit.push({
      id: `caud_${this.auditSeq++}`,
      at: new Date(this.now()).toISOString(),
      actorId,
      action,
      targetId,
      detail,
    });
  }

  getContent(contentId: string): AdminContentRecord | null {
    const item = this.items.get(contentId);
    return item ? this.clone(item) : null;
  }

  searchContent(input: SearchAdminContentInput = {}): PaginatedResult<AdminContentRecord> {
    const q = input.query?.trim().toLowerCase() ?? "";
    const tagFilter = input.tag?.trim().toLowerCase() ?? "";
    const limit = clamp(Math.floor(input.limit ?? 25), 1, 200);
    const offset = Math.max(0, Math.floor(input.offset ?? 0));
    const sortBy = input.sortBy ?? "createdAt";
    const sortDir = input.sortDir ?? "desc";

    const filtered = Array.from(this.items.values()).filter((item) => {
      if (input.creatorId && item.creatorId !== input.creatorId) return false;
      if (input.status && item.status !== input.status) return false;
      if (input.featured !== undefined && item.featured !== input.featured) return false;
      if (input.pinned !== undefined && item.pinned !== input.pinned) return false;
      if (tagFilter && !item.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
      if (q) {
        const hay = `${item.id}\n${item.slug}\n${item.title}\n${item.creatorHandle ?? ""}\n${item.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "createdAt") cmp = a.createdAt.localeCompare(b.createdAt);
      else if (sortBy === "likesCount") cmp = a.likesCount - b.likesCount;
      else if (sortBy === "viewsCount") cmp = a.viewsCount - b.viewsCount;
      else if (sortBy === "pinnedOrder") {
        cmp = (a.pinnedOrder ?? Number.MAX_SAFE_INTEGER) - (b.pinnedOrder ?? Number.MAX_SAFE_INTEGER);
      }
      if (cmp === 0) cmp = a.id.localeCompare(b.id);
      return sortDir === "asc" ? cmp : -cmp;
    });

    const total = filtered.length;
    const page = filtered.slice(offset, offset + limit).map((i) => this.clone(i));
    return {
      items: page,
      total,
      limit,
      offset,
      hasMore: offset + page.length < total,
    };
  }

  setFeatured(input: {
    actorId: string;
    contentId: string;
    featured: boolean;
    reason?: string;
  }): AdminContentRecord {
    const item = this.items.get(input.contentId);
    if (!item) throw new Error(`Content not found: ${input.contentId}`);
    if (input.featured && item.status !== "published") {
      throw new Error(`Cannot feature content with status "${item.status}"`);
    }

    const nowIso = new Date(this.now()).toISOString();
    item.featured = input.featured;
    if (input.featured) item.featuredAt = nowIso;
    else delete item.featuredAt;
    item.updatedAt = nowIso;

    this.recordAudit(
      input.actorId,
      input.featured ? "content_featured" : "content_unfeatured",
      item.id,
      { ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}) }
    );
    return this.clone(item);
  }

  setPinned(input: {
    actorId: string;
    contentId: string;
    pinned: boolean;
    pinnedOrder?: number;
    reason?: string;
  }): AdminContentRecord {
    const item = this.items.get(input.contentId);
    if (!item) throw new Error(`Content not found: ${input.contentId}`);
    if (input.pinned && item.status !== "published") {
      throw new Error(`Cannot pin content with status "${item.status}"`);
    }

    const nowIso = new Date(this.now()).toISOString();
    item.pinned = input.pinned;
    if (input.pinned) {
      item.pinnedAt = nowIso;
      item.pinnedOrder =
        input.pinnedOrder !== undefined ? Math.max(0, Math.floor(input.pinnedOrder)) : 0;
    } else {
      delete item.pinnedAt;
      delete item.pinnedOrder;
    }
    item.updatedAt = nowIso;

    this.recordAudit(
      input.actorId,
      input.pinned ? "content_pinned" : "content_unpinned",
      item.id,
      {
        ...(input.pinned ? { pinnedOrder: item.pinnedOrder } : {}),
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      }
    );
    return this.clone(item);
  }

  bulkHide(input: {
    actorId: string;
    contentIds: readonly string[];
    reason: string;
  }): BulkHideResult {
    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const reason = normalizeNonEmpty(input.reason, "reason");
    const uniqueIds = Array.from(new Set(input.contentIds.map((id) => id.trim()).filter(Boolean)));
    const nowIso = new Date(this.now()).toISOString();

    const succeeded: string[] = [];
    const skipped: Array<{ contentId: string; reason: string }> = [];
    const notFound: string[] = [];

    for (const id of uniqueIds) {
      const item = this.items.get(id);
      if (!item) {
        notFound.push(id);
        continue;
      }
      if (item.status === "quarantined") {
        skipped.push({ contentId: id, reason: "legal_hold_quarantined" });
        continue;
      }
      if (item.status === "hidden") {
        skipped.push({ contentId: id, reason: "already_hidden" });
        continue;
      }
      if (item.status === "removed") {
        skipped.push({ contentId: id, reason: "already_removed" });
        continue;
      }

      item.status = "hidden";
      item.featured = false;
      delete item.featuredAt;
      item.pinned = false;
      delete item.pinnedAt;
      delete item.pinnedOrder;
      item.hiddenReason = reason;
      item.hiddenBy = actorId;
      item.hiddenAt = nowIso;
      item.updatedAt = nowIso;

      succeeded.push(id);
      this.recordAudit(actorId, "content_bulk_hidden", id, { reason });
    }

    return {
      totalRequested: uniqueIds.length,
      succeeded,
      skipped,
      notFound,
    };
  }

  restoreContent(input: {
    actorId: string;
    contentId: string;
    reason: string;
  }): AdminContentRecord {
    const item = this.items.get(input.contentId);
    if (!item) throw new Error(`Content not found: ${input.contentId}`);
    if (item.status === "quarantined") {
      throw new Error("Cannot restore quarantined legal-hold content via content manager");
    }

    const reason = normalizeNonEmpty(input.reason, "reason");
    const nowIso = new Date(this.now()).toISOString();
    item.status = "published";
    delete item.hiddenReason;
    delete item.hiddenBy;
    delete item.hiddenAt;
    item.updatedAt = nowIso;

    this.recordAudit(input.actorId, "content_restored", item.id, { reason });
    return this.clone(item);
  }

  getAuditLog(limit = 100): AdminMutationAuditEntry[] {
    const safeLimit = clamp(Math.floor(limit), 1, 1000);
    return this.audit.slice(-safeLimit).reverse().map((e) => ({ ...e, detail: { ...e.detail } }));
  }
}

// ---------------------------------------------------------------------------
// 10. Trending Weights & Kill-Switch Config Manager (PRJ-4953)
// ---------------------------------------------------------------------------

export interface TrendingWeights {
  likes: number;
  comments: number;
  remixes: number;
  shares: number;
  views: number;
  freshnessDecayHours: number;
  boostVerifiedCreator: number;
  penaltyReportRate: number;
}

export const DEFAULT_TRENDING_WEIGHTS: Readonly<TrendingWeights> = {
  likes: 3,
  comments: 4,
  remixes: 6,
  shares: 5,
  views: 0.05,
  freshnessDecayHours: 18,
  boostVerifiedCreator: 1.15,
  penaltyReportRate: 50,
};

export const KILL_SWITCH_NAMES = [
  "ai_generation",
  "uploads",
  "comments",
  "remixes",
  "public_feed",
  "email_digests",
  "web_push",
  "registration",
  "exports",
] as const;

export type KillSwitchName = (typeof KILL_SWITCH_NAMES)[number];

const KILL_SWITCH_SET = new Set<string>(KILL_SWITCH_NAMES);

export interface KillSwitchState {
  enabled: boolean;
  reason?: string;
  updatedBy: string;
  updatedAt: string;
  expiresAtMs?: number;
  expiresAt?: string;
}

export interface PlatformConfigSnapshot {
  version: number;
  updatedAt: string;
  updatedBy: string;
  reason: string;
  trendingWeights: TrendingWeights;
  killSwitches: Record<KillSwitchName, KillSwitchState>;
  activeKillSwitches: KillSwitchName[];
}

function validateTrendingWeights(weights: TrendingWeights): void {
  const numericFields: Array<[keyof TrendingWeights, number, number]> = [
    ["likes", 0, 100],
    ["comments", 0, 100],
    ["remixes", 0, 100],
    ["shares", 0, 100],
    ["views", 0, 10],
    ["freshnessDecayHours", 1, 720],
    ["boostVerifiedCreator", 1, 3],
    ["penaltyReportRate", 0, 1000],
  ];

  for (const [field, min, max] of numericFields) {
    const val = weights[field];
    if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
      throw new Error(`Trending weight "${field}" must be finite and within [${min}, ${max}]`);
    }
  }
}

export class AdminPlatformConfigManager {
  private readonly now: () => number;
  private version = 1;
  private trendingWeights: TrendingWeights;
  private killSwitches: Record<KillSwitchName, KillSwitchState>;
  private readonly history: PlatformConfigSnapshot[] = [];

  constructor(options: {
    now?: () => number;
    initialWeights?: Partial<TrendingWeights>;
  } = {}) {
    this.now = options.now ?? (() => Date.now());
    this.trendingWeights = {
      ...DEFAULT_TRENDING_WEIGHTS,
      ...(options.initialWeights ?? {}),
    };
    validateTrendingWeights(this.trendingWeights);

    const initIso = new Date(this.now()).toISOString();
    const switches = {} as Record<KillSwitchName, KillSwitchState>;
    for (const key of KILL_SWITCH_NAMES) {
      switches[key] = {
        enabled: false,
        updatedBy: "system",
        updatedAt: initIso,
      };
    }
    this.killSwitches = switches;
    this.history.push(this.captureSnapshot("system", "initial_config"));
  }

  private captureSnapshot(updatedBy: string, reason: string): PlatformConfigSnapshot {
    const nowMs = this.now();
    const killSwitchesCopy = {} as Record<KillSwitchName, KillSwitchState>;
    const activeKillSwitches: KillSwitchName[] = [];

    for (const key of KILL_SWITCH_NAMES) {
      const state = this.killSwitches[key];
      const expired = state.expiresAtMs !== undefined && nowMs >= state.expiresAtMs;
      const effectiveEnabled = state.enabled && !expired;
      killSwitchesCopy[key] = { ...state, enabled: effectiveEnabled };
      if (effectiveEnabled) activeKillSwitches.push(key);
    }

    return {
      version: this.version,
      updatedAt: new Date(nowMs).toISOString(),
      updatedBy,
      reason,
      trendingWeights: { ...this.trendingWeights },
      killSwitches: killSwitchesCopy,
      activeKillSwitches,
    };
  }

  getTrendingWeights(): TrendingWeights {
    return { ...this.trendingWeights };
  }

  updateTrendingWeights(input: {
    actorId: string;
    weights: Partial<TrendingWeights>;
    reason: string;
  }): PlatformConfigSnapshot {
    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const reason = normalizeNonEmpty(input.reason, "reason");
    const next: TrendingWeights = {
      ...this.trendingWeights,
      ...input.weights,
    };
    validateTrendingWeights(next);

    this.trendingWeights = next;
    this.version += 1;
    const snap = this.captureSnapshot(actorId, reason);
    this.history.push(snap);
    return snap;
  }

  computeTrendingScore(input: {
    likes: number;
    comments: number;
    remixes: number;
    shares: number;
    views: number;
    ageHours: number;
    verifiedCreator?: boolean;
    reportRate?: number;
  }): number {
    const w = this.trendingWeights;
    const engagement =
      nonNegativeFinite(input.likes) * w.likes +
      nonNegativeFinite(input.comments) * w.comments +
      nonNegativeFinite(input.remixes) * w.remixes +
      nonNegativeFinite(input.shares) * w.shares +
      nonNegativeFinite(input.views) * w.views;

    const boosted = input.verifiedCreator ? engagement * w.boostVerifiedCreator : engagement;
    const penalty = nonNegativeFinite(input.reportRate) * w.penaltyReportRate;
    const decayed = (boosted - penalty) * Math.pow(0.5, nonNegativeFinite(input.ageHours) / w.freshnessDecayHours);
    return Math.round(decayed * 100) / 100;
  }

  setKillSwitch(input: {
    actorId: string;
    key: KillSwitchName;
    enabled: boolean;
    reason: string;
    ttlMinutes?: number;
  }): PlatformConfigSnapshot {
    if (!KILL_SWITCH_SET.has(input.key)) {
      throw new Error(`Unknown kill switch: ${String(input.key)}`);
    }
    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const reason = normalizeNonEmpty(input.reason, "reason");
    const nowMs = this.now();

    let expiresAtMs: number | undefined;
    let expiresAt: string | undefined;
    if (input.enabled && input.ttlMinutes !== undefined) {
      if (!Number.isFinite(input.ttlMinutes) || input.ttlMinutes <= 0) {
        throw new Error("ttlMinutes must be a positive number");
      }
      expiresAtMs = nowMs + input.ttlMinutes * MS_PER_MINUTE;
      expiresAt = new Date(expiresAtMs).toISOString();
    }

    this.killSwitches[input.key] = {
      enabled: input.enabled,
      reason,
      updatedBy: actorId,
      updatedAt: new Date(nowMs).toISOString(),
      ...(expiresAtMs !== undefined ? { expiresAtMs, expiresAt } : {}),
    };
    this.version += 1;
    const snap = this.captureSnapshot(actorId, `kill_switch:${input.key}=${input.enabled} (${reason})`);
    this.history.push(snap);
    return snap;
  }

  isKillSwitchActive(key: KillSwitchName): boolean {
    const state = this.killSwitches[key];
    if (!state || !state.enabled) return false;
    if (state.expiresAtMs !== undefined && this.now() >= state.expiresAtMs) {
      state.enabled = false;
      return false;
    }
    return true;
  }

  getConfigSnapshot(): PlatformConfigSnapshot {
    const latest = this.history[this.history.length - 1];
    return this.captureSnapshot(latest.updatedBy, latest.reason);
  }

  getHistory(): PlatformConfigSnapshot[] {
    return this.history.map((snap) => ({
      ...snap,
      trendingWeights: { ...snap.trendingWeights },
      killSwitches: { ...snap.killSwitches },
      activeKillSwitches: [...snap.activeKillSwitches],
    }));
  }

  rollbackToVersion(input: {
    actorId: string;
    targetVersion: number;
    reason: string;
  }): PlatformConfigSnapshot {
    const actorId = normalizeNonEmpty(input.actorId, "actorId");
    const reason = normalizeNonEmpty(input.reason, "reason");
    const found = this.history.find((h) => h.version === input.targetVersion);
    if (!found) {
      throw new Error(`Config version not found: ${input.targetVersion}`);
    }

    this.trendingWeights = { ...found.trendingWeights };
    const switches = {} as Record<KillSwitchName, KillSwitchState>;
    for (const key of KILL_SWITCH_NAMES) {
      switches[key] = { ...found.killSwitches[key] };
    }
    this.killSwitches = switches;
    this.version += 1;
    const snap = this.captureSnapshot(
      actorId,
      `rollback_to_v${input.targetVersion}: ${reason}`
    );
    this.history.push(snap);
    return snap;
  }
}

// ---------------------------------------------------------------------------
// 11. Retention, Funnel & Share-Conversion Cohort Calculator (PRJ-4954)
// ---------------------------------------------------------------------------

export interface CohortUserSignup {
  userId: string;
  signupAtMs: number;
}

export interface CohortActivityEvent {
  userId: string;
  timestampMs: number;
}

export interface RetentionCohortInput {
  users: readonly CohortUserSignup[];
  activity: readonly CohortActivityEvent[];
  retentionDays?: readonly number[];
  nowMs?: number;
}

export interface RetentionDayMetric {
  day: number;
  mature: boolean;
  retainedUsers: number;
  retentionRate: number | null;
}

export interface RetentionCohortRow {
  cohortDate: string;
  cohortSize: number;
  days: RetentionDayMetric[];
}

export interface RetentionCohortReport {
  generatedAt: string;
  retentionDays: number[];
  cohorts: RetentionCohortRow[];
}

export function calculateRetentionCohorts(
  input: RetentionCohortInput
): RetentionCohortReport {
  const nowMs = input.nowMs ?? Date.now();
  const retentionDays = Array.from(
    new Set((input.retentionDays ?? [1, 7, 14, 30]).filter((d) => Number.isInteger(d) && d >= 0))
  ).sort((a, b) => a - b);

  // Deduplicate users by earliest signup timestamp
  const userSignups = new Map<string, number>();
  for (const u of input.users) {
    if (!u.userId?.trim() || !Number.isFinite(u.signupAtMs)) continue;
    const existing = userSignups.get(u.userId);
    if (existing === undefined || u.signupAtMs < existing) {
      userSignups.set(u.userId, u.signupAtMs);
    }
  }

  // Track active UTC day offsets per user
  const userActiveDayOffsets = new Map<string, Set<number>>();
  for (const ev of input.activity) {
    const signupMs = userSignups.get(ev.userId);
    if (signupMs === undefined || !Number.isFinite(ev.timestampMs)) continue;
    if (ev.timestampMs < signupMs || ev.timestampMs > nowMs) continue;

    const signupDayStart = startOfUtcDayMs(signupMs);
    const activeDayStart = startOfUtcDayMs(ev.timestampMs);
    const offsetDays = Math.floor((activeDayStart - signupDayStart) / MS_PER_DAY);
    if (offsetDays < 0) continue;

    let set = userActiveDayOffsets.get(ev.userId);
    if (!set) {
      set = new Set<number>();
      userActiveDayOffsets.set(ev.userId, set);
    }
    set.add(offsetDays);
  }

  // Group users into UTC signup date cohorts
  const cohortUsers = new Map<string, string[]>();
  for (const [userId, signupMs] of userSignups.entries()) {
    const dateKey = toUtcDateKey(signupMs);
    let list = cohortUsers.get(dateKey);
    if (!list) {
      list = [];
      cohortUsers.set(dateKey, list);
    }
    list.push(userId);
  }

  const cohorts: RetentionCohortRow[] = Array.from(cohortUsers.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cohortDate, userIds]) => {
      const cohortStartMs = Date.parse(`${cohortDate}T00:00:00.000Z`);
      const cohortSize = userIds.length;

      const days: RetentionDayMetric[] = retentionDays.map((day) => {
        const mature = nowMs >= cohortStartMs + (day + 1) * MS_PER_DAY;
        if (!mature) {
          return {
            day,
            mature: false,
            retainedUsers: 0,
            retentionRate: null,
          };
        }

        let retainedUsers = 0;
        for (const uid of userIds) {
          if (userActiveDayOffsets.get(uid)?.has(day)) {
            retainedUsers += 1;
          }
        }

        return {
          day,
          mature: true,
          retainedUsers,
          retentionRate: safeRate(retainedUsers, cohortSize),
        };
      });

      return { cohortDate, cohortSize, days };
    });

  return {
    generatedAt: new Date(nowMs).toISOString(),
    retentionDays,
    cohorts,
  };
}

export interface FunnelStepEvent {
  userId: string;
  step: string;
  timestampMs: number;
}

export interface FunnelConversionInput {
  steps: readonly string[];
  events: readonly FunnelStepEvent[];
  windowStartMs?: number;
  windowEndMs?: number;
  enforceOrder?: boolean;
}

export interface FunnelStepMetric {
  step: string;
  index: number;
  users: number;
  conversionFromPrevious: number;
  conversionFromStart: number;
  dropOffCount: number;
  dropOffRate: number;
}

export interface FunnelConversionReport {
  steps: FunnelStepMetric[];
  overallConversionRate: number;
  enforceOrder: boolean;
}

export function calculateFunnelConversions(
  input: FunnelConversionInput
): FunnelConversionReport {
  const steps = input.steps.map((s) => s.trim()).filter(Boolean);
  const enforceOrder = input.enforceOrder ?? true;

  if (steps.length === 0) {
    return { steps: [], overallConversionRate: 0, enforceOrder };
  }

  const eventsByUser = new Map<string, FunnelStepEvent[]>();
  for (const ev of input.events) {
    if (!ev.userId?.trim() || !ev.step?.trim() || !Number.isFinite(ev.timestampMs)) continue;
    if (input.windowStartMs !== undefined && ev.timestampMs < input.windowStartMs) continue;
    if (input.windowEndMs !== undefined && ev.timestampMs > input.windowEndMs) continue;

    let list = eventsByUser.get(ev.userId);
    if (!list) {
      list = [];
      eventsByUser.set(ev.userId, list);
    }
    list.push({ userId: ev.userId, step: ev.step.trim(), timestampMs: ev.timestampMs });
  }

  const counts = new Array<number>(steps.length).fill(0);

  for (const userEvents of eventsByUser.values()) {
    if (enforceOrder) {
      userEvents.sort((a, b) => a.timestampMs - b.timestampMs);
      let prevTime = -Infinity;
      for (let i = 0; i < steps.length; i += 1) {
        const match = userEvents.find(
          (ev) => ev.step === steps[i] && ev.timestampMs >= prevTime
        );
        if (!match) break;
        counts[i] += 1;
        prevTime = match.timestampMs;
      }
    } else {
      const seen = new Set(userEvents.map((e) => e.step));
      for (let i = 0; i < steps.length; i += 1) {
        if (seen.has(steps[i])) counts[i] += 1;
      }
    }
  }

  const startCount = counts[0];
  const stepMetrics: FunnelStepMetric[] = steps.map((step, idx) => {
    const users = counts[idx];
    const prevUsers = idx === 0 ? users : counts[idx - 1];
    const dropOffCount = Math.max(0, prevUsers - users);
    return {
      step,
      index: idx,
      users,
      conversionFromPrevious: idx === 0 ? (users > 0 ? 1 : 0) : safeRate(users, prevUsers),
      conversionFromStart: safeRate(users, startCount),
      dropOffCount,
      dropOffRate: idx === 0 ? 0 : safeRate(dropOffCount, prevUsers),
    };
  });

  return {
    steps: stepMetrics,
    overallConversionRate: safeRate(counts[counts.length - 1], startCount),
    enforceOrder,
  };
}

export interface ShareRecord {
  shareId: string;
  creatorId: string;
  channel: string;
  sharedAtMs: number;
}

export interface ShareVisitEvent {
  shareId: string;
  visitorId: string;
  visitedAtMs: number;
}

export interface ShareSignupEvent {
  shareId: string;
  userId: string;
  signedUpAtMs: number;
}

export interface ShareCreationEvent {
  shareId: string;
  userId: string;
  createdAtMs: number;
}

export interface ShareConversionInput {
  shares: readonly ShareRecord[];
  visits: readonly ShareVisitEvent[];
  signups?: readonly ShareSignupEvent[];
  creations?: readonly ShareCreationEvent[];
  attributionWindowDays?: number;
}

export interface ShareChannelMetrics {
  channel: string;
  shares: number;
  uniqueVisits: number;
  signups: number;
  creations: number;
  visitsPerShare: number;
  signupConversionRate: number;
  creationConversionRate: number;
  kFactorEstimate: number;
}

export interface ShareConversionReport {
  attributionWindowDays: number;
  totals: ShareChannelMetrics;
  byChannel: ShareChannelMetrics[];
}

export function calculateShareConversionCohorts(
  input: ShareConversionInput
): ShareConversionReport {
  const attributionWindowDays = Math.max(1, input.attributionWindowDays ?? 7);
  const windowMs = attributionWindowDays * MS_PER_DAY;

  const shareMap = new Map<string, ShareRecord>();
  const channelShares = new Map<string, number>();

  for (const share of input.shares) {
    const shareId = share.shareId?.trim();
    const channel = share.channel?.trim().toLowerCase() || "unknown";
    if (!shareId || !Number.isFinite(share.sharedAtMs)) continue;
    if (shareMap.has(shareId)) continue;
    shareMap.set(shareId, { ...share, shareId, channel });
    channelShares.set(channel, (channelShares.get(channel) ?? 0) + 1);
  }

  const visitsByChannel = new Map<string, Set<string>>();
  const signupsByChannel = new Map<string, Set<string>>();
  const creationsByChannel = new Map<string, Set<string>>();
  const allVisits = new Set<string>();
  const allSignups = new Set<string>();
  const allCreations = new Set<string>();

  const recordChannelUser = (
    map: Map<string, Set<string>>,
    all: Set<string>,
    channel: string,
    key: string
  ) => {
    let set = map.get(channel);
    if (!set) {
      set = new Set<string>();
      map.set(channel, set);
    }
    set.add(key);
    all.add(key);
  };

  for (const v of input.visits) {
    const share = shareMap.get(v.shareId?.trim());
    if (!share || !v.visitorId?.trim()) continue;
    if (v.visitedAtMs < share.sharedAtMs || v.visitedAtMs > share.sharedAtMs + windowMs) continue;
    recordChannelUser(visitsByChannel, allVisits, share.channel, `${share.shareId}:${v.visitorId}`);
  }

  for (const s of input.signups ?? []) {
    const share = shareMap.get(s.shareId?.trim());
    if (!share || !s.userId?.trim()) continue;
    if (s.signedUpAtMs < share.sharedAtMs || s.signedUpAtMs > share.sharedAtMs + windowMs) continue;
    recordChannelUser(signupsByChannel, allSignups, share.channel, s.userId);
  }

  for (const c of input.creations ?? []) {
    const share = shareMap.get(c.shareId?.trim());
    if (!share || !c.userId?.trim()) continue;
    if (c.createdAtMs < share.sharedAtMs || c.createdAtMs > share.sharedAtMs + windowMs) continue;
    recordChannelUser(creationsByChannel, allCreations, share.channel, c.userId);
  }

  const buildMetrics = (
    channel: string,
    shares: number,
    uniqueVisits: number,
    signups: number,
    creations: number
  ): ShareChannelMetrics => ({
    channel,
    shares,
    uniqueVisits,
    signups,
    creations,
    visitsPerShare: safeRate(uniqueVisits, shares),
    signupConversionRate: safeRate(signups, uniqueVisits),
    creationConversionRate: safeRate(creations, uniqueVisits),
    kFactorEstimate: safeRate(signups, shares),
  });

  const byChannel = Array.from(channelShares.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([channel, shares]) =>
      buildMetrics(
        channel,
        shares,
        visitsByChannel.get(channel)?.size ?? 0,
        signupsByChannel.get(channel)?.size ?? 0,
        creationsByChannel.get(channel)?.size ?? 0
      )
    );

  const totals = buildMetrics(
    "all",
    shareMap.size,
    allVisits.size,
    allSignups.size,
    allCreations.size
  );

  return {
    attributionWindowDays,
    totals,
    byChannel,
  };
}
