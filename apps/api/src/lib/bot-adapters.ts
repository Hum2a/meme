/**
 * Slice-f Bot Adapters & Safety Engine for @meme/api.
 *
 * Covers:
 * - PRJ-4848: Discord `/meme` slash command & `'Meme this'` context menu / reaction trigger
 * - PRJ-4849: Telegram inline `@MemeBot` & `/meme` command handler
 * - PRJ-4850: WhatsApp Business API webhook payload parser & reply builder
 * - PRJ-4851: Slack `/meme` slash command & shortcut handler
 * - PRJ-4852: Bot-to-meme account linking nonce/verification store
 * - PRJ-4854 / PRJ-4855: Server-level bot moderation & safety gate
 *   (NSFW/hate filters, per-guild allow/block rules, `@unsolicited.lore.drops` safety)
 *
 * Edge-safe: zero Node-only dependencies (works in Cloudflare Workers).
 * Dry-run safe: never performs or fakes live external API calls without credentials.
 */

import {
  DEFAULT_LORE_DROPS_ACCOUNT,
  checkCaptionSafety,
  screenAiPrompt,
} from "@meme/shared";
import { parseBotMemeCommand } from "./integrations";
import { screenTextSafety } from "./trust-safety";

/* -------------------------------------------------------------------------- */
/* Shared Bot Platform Types & Helpers                                        */
/* -------------------------------------------------------------------------- */

export const BOT_PLATFORMS = [
  "discord",
  "telegram",
  "slack",
  "whatsapp",
] as const;

export type BotPlatform = (typeof BOT_PLATFORMS)[number];

const BOT_PLATFORM_SET = new Set<string>(BOT_PLATFORMS);

export const DEFAULT_BOT_APP_BASE_URL = "https://meme.humza.website";
export const DEFAULT_BOT_LINK_NONCE_TTL_MS = 10 * 60_000;
export const DEFAULT_DISCORD_TRIGGER_EMOJIS = Object.freeze([
  "😂",
  "🤣",
  "💀",
  "meme",
  "memethis",
]);

export interface BotCredentialsEnv {
  DISCORD_BOT_TOKEN?: string;
  DISCORD_PUBLIC_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  SLACK_BOT_TOKEN?: string;
  SLACK_SIGNING_SECRET?: string;
}

export interface BotMemeDraft {
  platform: BotPlatform;
  trigger:
    | "slash_command"
    | "context_menu"
    | "reaction"
    | "inline_query"
    | "message_command"
    | "reply_command"
    | "webhook_message"
    | "shortcut";
  templateHint: string;
  lines: string[];
  externalUserId?: string;
  externalUsername?: string;
  memeUserId?: string;
  guildId?: string;
  channelId?: string;
  sourceMessageId?: string;
  targetAccount?: string;
  isNsfw?: boolean;
  previewUrl: string;
  dryRun: boolean;
}

export interface BotHandlerOptions {
  appBaseUrl?: string;
  policy?: BotModerationPolicy;
  linker?: InMemoryBotAccountLinker;
  env?: BotCredentialsEnv;
  defaultTemplate?: string;
  triggerEmojis?: readonly string[];
  now?: () => number;
}

function isBotPlatform(value: string): value is BotPlatform {
  return BOT_PLATFORM_SET.has(value);
}

function normalizeId(value: string | undefined | null): string {
  return (value ?? "").trim().toLowerCase();
}

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw ?? DEFAULT_BOT_APP_BASE_URL).trim();
  return trimmed.replace(/\/+$/, "") || DEFAULT_BOT_APP_BASE_URL;
}

function buildPreviewUrl(
  baseUrl: string,
  templateHint: string,
  lines: readonly string[]
): string {
  const params = new URLSearchParams();
  params.set("template", templateHint || "auto");
  if (lines[0]) params.set("top", lines[0]);
  if (lines[1]) params.set("bottom", lines[1]);
  if (lines.length > 2) params.set("extra", lines.slice(2).join(" | "));
  return `${normalizeBaseUrl(baseUrl)}/create?${params.toString()}`;
}

function isLoreDropsAccount(account: string | undefined): boolean {
  if (!account) return false;
  return account.toLowerCase().includes("unsolicited.lore.drops");
}

function hasNonEmptyEnv(...values: Array<string | undefined>): boolean {
  return values.every((value) => typeof value === "string" && value.trim().length > 0);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseFlexibleMemeInput(
  rawText: string,
  fallbackTemplate: string
):
  | { ok: true; templateHint: string; lines: string[] }
  | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Provide meme text, e.g. /meme template="drake" top="a" bottom="b" or /meme "line 1" "line 2".',
    };
  }

  const withPrefix = /^\/meme(?:@[a-zA-Z0-9_]+)?(?:\s|$)/i.test(trimmed)
    ? trimmed.replace(/^\/meme@[a-zA-Z0-9_]+/i, "/meme")
    : `/meme ${trimmed}`;

  const parsed = parseBotMemeCommand(withPrefix);
  if (parsed.ok) {
    return {
      ok: true,
      templateHint: parsed.templateHint?.trim() || fallbackTemplate,
      lines: parsed.lines,
    };
  }

  // Fallback for casual inline / WhatsApp / Slack usage: "top | bottom" or multiline.
  const withoutCmd = trimmed.replace(/^\/meme(?:@[a-zA-Z0-9_]+)?\s*/i, "").trim();
  if (!withoutCmd) {
    return { ok: false, error: parsed.error };
  }

  const splitLines = withoutCmd
    .split(/\s*\|\s*|\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (splitLines.length > 0) {
    return {
      ok: true,
      templateHint: fallbackTemplate,
      lines: splitLines,
    };
  }

  return { ok: false, error: parsed.error };
}

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return `mlk_${hex}`;
}

function resolveLinkedMemeUserId(
  linker: InMemoryBotAccountLinker | undefined,
  platform: BotPlatform,
  externalUserId: string | undefined
): string | undefined {
  if (!linker || !externalUserId) return undefined;
  return linker.getLinkByExternal(platform, externalUserId)?.memeUserId;
}

function buildDryRunNote(credentialsConfigured: boolean, platform: BotPlatform): string {
  if (credentialsConfigured) {
    return `Dry-run payload ready for ${platform} (no outbound API call performed).`;
  }
  return `Dry-run mode: ${platform} credentials not configured; no outbound API call performed.`;
}

/* -------------------------------------------------------------------------- */
/* PRJ-4852: Bot-to-Meme Account Linking Nonce / Verification Store           */
/* -------------------------------------------------------------------------- */

export interface CreateLinkChallengeInput {
  platform: BotPlatform;
  externalUserId: string;
  externalUsername?: string;
  guildId?: string;
  ttlMs?: number;
}

export interface LinkChallenge {
  nonce: string;
  platform: BotPlatform;
  externalUserId: string;
  externalUsername?: string;
  guildId?: string;
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
  consumed: boolean;
}

export interface VerifyLinkInput {
  nonce: string;
  memeUserId: string;
  platform?: BotPlatform;
}

export interface BotAccountLink {
  platform: BotPlatform;
  externalUserId: string;
  externalUsername?: string;
  guildId?: string;
  memeUserId: string;
  linkedAt: string;
}

export type VerifyLinkResult =
  | { ok: true; link: BotAccountLink }
  | {
      ok: false;
      error:
        | "not_found"
        | "expired"
        | "already_used"
        | "platform_mismatch"
        | "invalid_user_id";
      message: string;
    };

export interface BotAccountLinkerOptions {
  now?: () => number;
  nonceTtlMs?: number;
  nonceGenerator?: () => string;
}

function cloneChallenge(challenge: LinkChallenge): LinkChallenge {
  return { ...challenge };
}

function cloneLink(link: BotAccountLink): BotAccountLink {
  return { ...link };
}

function externalKey(platform: BotPlatform, externalUserId: string): string {
  return `${platform}:${externalUserId.trim().toLowerCase()}`;
}

/**
 * Edge-safe in-memory nonce & verification store for linking Discord, Telegram,
 * Slack, and WhatsApp identities to Meme user accounts (PRJ-4852).
 */
export class InMemoryBotAccountLinker {
  private readonly challenges = new Map<string, LinkChallenge>();
  private readonly linksByExternal = new Map<string, BotAccountLink>();
  private readonly now: () => number;
  private readonly nonceTtlMs: number;
  private readonly nonceGenerator: () => string;

  constructor(options: BotAccountLinkerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.nonceTtlMs = options.nonceTtlMs ?? DEFAULT_BOT_LINK_NONCE_TTL_MS;
    this.nonceGenerator = options.nonceGenerator ?? generateNonce;

    if (!Number.isFinite(this.nonceTtlMs) || this.nonceTtlMs <= 0) {
      throw new RangeError("nonceTtlMs must be a positive finite number.");
    }
  }

  createLinkChallenge(input: CreateLinkChallengeInput): LinkChallenge {
    if (!isBotPlatform(input.platform)) {
      throw new Error(
        `Unsupported bot platform "${String(input.platform)}". Expected one of: ${BOT_PLATFORMS.join(", ")}.`
      );
    }

    const externalUserId = input.externalUserId.trim();
    if (!externalUserId) {
      throw new Error("externalUserId must be non-empty.");
    }

    const ttlMs = input.ttlMs ?? this.nonceTtlMs;
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new RangeError("ttlMs must be a positive finite number.");
    }

    const nowMs = this.now();
    const expiresAtMs = nowMs + ttlMs;
    const nonce = this.nonceGenerator().trim();
    if (!nonce) {
      throw new Error("nonceGenerator returned an empty nonce.");
    }

    const externalUsername = input.externalUsername?.trim();
    const guildId = input.guildId?.trim();

    const challenge: LinkChallenge = {
      nonce,
      platform: input.platform,
      externalUserId,
      ...(externalUsername ? { externalUsername } : {}),
      ...(guildId ? { guildId } : {}),
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      consumed: false,
    };

    this.challenges.set(nonce, challenge);
    return cloneChallenge(challenge);
  }

  verifyAndLink(input: VerifyLinkInput): VerifyLinkResult {
    const memeUserId = input.memeUserId.trim();
    if (!memeUserId) {
      return {
        ok: false,
        error: "invalid_user_id",
        message: "memeUserId must be a non-empty string.",
      };
    }

    const nonce = input.nonce.trim();
    const challenge = this.challenges.get(nonce);
    if (!challenge) {
      return {
        ok: false,
        error: "not_found",
        message: "Link verification nonce was not found.",
      };
    }

    if (challenge.consumed) {
      return {
        ok: false,
        error: "already_used",
        message: "Link verification nonce has already been used.",
      };
    }

    const nowMs = this.now();
    if (nowMs >= challenge.expiresAtMs) {
      return {
        ok: false,
        error: "expired",
        message: "Link verification nonce has expired.",
      };
    }

    if (input.platform && challenge.platform !== input.platform) {
      return {
        ok: false,
        error: "platform_mismatch",
        message: `Nonce belongs to "${challenge.platform}", not "${input.platform}".`,
      };
    }

    challenge.consumed = true;

    const link: BotAccountLink = {
      platform: challenge.platform,
      externalUserId: challenge.externalUserId,
      ...(challenge.externalUsername
        ? { externalUsername: challenge.externalUsername }
        : {}),
      ...(challenge.guildId ? { guildId: challenge.guildId } : {}),
      memeUserId,
      linkedAt: new Date(nowMs).toISOString(),
    };

    this.linksByExternal.set(
      externalKey(challenge.platform, challenge.externalUserId),
      link
    );

    return { ok: true, link: cloneLink(link) };
  }

  getLinkByExternal(
    platform: BotPlatform,
    externalUserId: string
  ): BotAccountLink | null {
    const link = this.linksByExternal.get(externalKey(platform, externalUserId));
    return link ? cloneLink(link) : null;
  }

  getLinksForMemeUser(memeUserId: string): BotAccountLink[] {
    const target = normalizeId(memeUserId);
    const matches: BotAccountLink[] = [];
    for (const link of this.linksByExternal.values()) {
      if (normalizeId(link.memeUserId) === target) {
        matches.push(cloneLink(link));
      }
    }
    return matches;
  }

  unlink(platform: BotPlatform, externalUserId: string): boolean {
    return this.linksByExternal.delete(externalKey(platform, externalUserId));
  }

  pruneExpired(): number {
    const nowMs = this.now();
    let pruned = 0;
    for (const [nonce, challenge] of this.challenges.entries()) {
      if (nowMs >= challenge.expiresAtMs) {
        this.challenges.delete(nonce);
        pruned += 1;
      }
    }
    return pruned;
  }
}

/* -------------------------------------------------------------------------- */
/* PRJ-4854 / PRJ-4855: Server-Level Bot Moderation & Safety Gate             */
/* -------------------------------------------------------------------------- */

export interface BotGuildModerationRule {
  allowNsfw?: boolean;
  blockHateSpeech?: boolean;
  blockedTemplates?: readonly string[];
  allowedTemplates?: readonly string[];
  blockedUsers?: readonly string[];
  allowedUsers?: readonly string[];
  blockedChannels?: readonly string[];
  allowedChannels?: readonly string[];
  blockedTerms?: readonly string[];
  targetAccount?: string;
  requireAccountLinked?: boolean;
}

export interface BotModerationPolicy extends BotGuildModerationRule {
  /** Optional per-guild/team/server overrides keyed by guildId. */
  guilds?: Readonly<Record<string, BotGuildModerationRule>>;
}

export interface BotModerationInput {
  platform: BotPlatform;
  text: string;
  templateHint?: string;
  userId?: string;
  guildId?: string;
  channelId?: string;
  isNsfw?: boolean;
  targetAccount?: string;
  isLinked?: boolean;
  policy?: BotModerationPolicy;
}

export type BotModerationViolationCode =
  | "nsfw_blocked"
  | "hate_speech_blocked"
  | "self_harm_blocked"
  | "csam_blocked"
  | "extremism_blocked"
  | "threat_blocked"
  | "custom_term_blocked"
  | "user_blocked"
  | "user_not_allowed"
  | "channel_blocked"
  | "channel_not_allowed"
  | "template_blocked"
  | "template_not_allowed"
  | "lore_drops_safety_failed"
  | "account_link_required";

export interface BotModerationViolation {
  code: BotModerationViolationCode;
  message: string;
  terms?: string[];
}

export interface BotModerationResult {
  allowed: boolean;
  violations: BotModerationViolation[];
  flaggedTerms: string[];
  targetAccount?: string;
}

const NSFW_KEYWORD_PATTERN =
  /\b(?:nsfw|explicit\s+sex|porn(?:ography)?|hentai|nude[s]?|xxx|lewd)\b/i;

const NON_CONSENSUAL_EXPLICIT_PATTERN =
  /\b(?:deepfake\s+(?:nude|porn|sex)|revenge\s+porn|non[- ]consensual\s+(?:nude|intimate|sexual))\b/i;

function resolveEffectiveGuildRule(
  policy: BotModerationPolicy | undefined,
  guildId: string | undefined
): BotGuildModerationRule {
  if (!policy) return {};
  const guildRule = guildId ? policy.guilds?.[guildId] : undefined;
  if (!guildRule) return policy;

  return {
    allowNsfw: guildRule.allowNsfw ?? policy.allowNsfw,
    blockHateSpeech: guildRule.blockHateSpeech ?? policy.blockHateSpeech,
    blockedTemplates: guildRule.blockedTemplates ?? policy.blockedTemplates,
    allowedTemplates: guildRule.allowedTemplates ?? policy.allowedTemplates,
    blockedUsers: guildRule.blockedUsers ?? policy.blockedUsers,
    allowedUsers: guildRule.allowedUsers ?? policy.allowedUsers,
    blockedChannels: guildRule.blockedChannels ?? policy.blockedChannels,
    allowedChannels: guildRule.allowedChannels ?? policy.allowedChannels,
    blockedTerms: guildRule.blockedTerms ?? policy.blockedTerms,
    targetAccount: guildRule.targetAccount ?? policy.targetAccount,
    requireAccountLinked:
      guildRule.requireAccountLinked ?? policy.requireAccountLinked,
  };
}

function toNormalizedSet(values: readonly string[] | undefined): Set<string> {
  const set = new Set<string>();
  if (!values) return set;
  for (const value of values) {
    const norm = normalizeId(value);
    if (norm) set.add(norm);
  }
  return set;
}

/**
 * Evaluates server-level bot moderation rules:
 * - Always blocks CSAM, self-harm, violent extremism, and non-consensual explicit imagery
 * - Enforces NSFW filtering (unless explicitly allowed by server/guild rule)
 * - Enforces hate-speech, slur, and severe threat filtering
 * - Enforces per-guild allow/block lists for users, channels, templates, and custom terms
 * - Enforces optional linked-account requirement
 * - Enforces `@unsolicited.lore.drops` caption safety when targeting that account
 */
export function checkBotModerationPolicy(
  input: BotModerationInput
): BotModerationResult {
  const rule = resolveEffectiveGuildRule(input.policy, input.guildId);
  const allowNsfw = rule.allowNsfw === true;
  const blockHateSpeech = rule.blockHateSpeech !== false;
  const targetAccount = input.targetAccount?.trim() || rule.targetAccount?.trim();
  const text = (input.text ?? "").trim();

  const violations: BotModerationViolation[] = [];
  const flaggedTerms = new Set<string>();

  // 1. Linked-account requirement
  if (rule.requireAccountLinked && !input.isLinked) {
    violations.push({
      code: "account_link_required",
      message: `A linked Meme account is required to run bot commands on ${input.platform}.`,
    });
  }

  // 2. Per-guild user allow/block rules
  const userIdNorm = normalizeId(input.userId);
  const blockedUsers = toNormalizedSet(rule.blockedUsers);
  const allowedUsers = toNormalizedSet(rule.allowedUsers);
  if (userIdNorm && blockedUsers.has(userIdNorm)) {
    violations.push({
      code: "user_blocked",
      message: `User "${input.userId}" is blocked from using the bot in this server.`,
    });
  } else if (allowedUsers.size > 0 && (!userIdNorm || !allowedUsers.has(userIdNorm))) {
    violations.push({
      code: "user_not_allowed",
      message: "User is not in the server bot allowlist.",
    });
  }

  // 3. Per-guild channel allow/block rules
  const channelIdNorm = normalizeId(input.channelId);
  const blockedChannels = toNormalizedSet(rule.blockedChannels);
  const allowedChannels = toNormalizedSet(rule.allowedChannels);
  if (channelIdNorm && blockedChannels.has(channelIdNorm)) {
    violations.push({
      code: "channel_blocked",
      message: `Bot commands are disabled in channel "${input.channelId}".`,
    });
  } else if (
    allowedChannels.size > 0 &&
    (!channelIdNorm || !allowedChannels.has(channelIdNorm))
  ) {
    violations.push({
      code: "channel_not_allowed",
      message: "Bot commands are not permitted in this channel.",
    });
  }

  // 4. Per-guild template allow/block rules
  const templateNorm = normalizeId(input.templateHint);
  const blockedTemplates = toNormalizedSet(rule.blockedTemplates);
  const allowedTemplates = toNormalizedSet(rule.allowedTemplates);
  if (templateNorm && blockedTemplates.has(templateNorm)) {
    violations.push({
      code: "template_blocked",
      message: `Template "${input.templateHint}" is blocked in this server.`,
    });
  } else if (
    allowedTemplates.size > 0 &&
    templateNorm &&
    !allowedTemplates.has(templateNorm)
  ) {
    violations.push({
      code: "template_not_allowed",
      message: `Template "${input.templateHint}" is not in the server template allowlist.`,
    });
  }

  // 5. Explicit NSFW flag & keyword screening
  if (!allowNsfw && input.isNsfw) {
    violations.push({
      code: "nsfw_blocked",
      message: "NSFW meme requests are blocked by server policy.",
    });
  }

  if (text) {
    const promptCheck = screenAiPrompt(text);
    if (!promptCheck.ok) {
      for (const category of promptCheck.categories) {
        if (category === "csam") {
          violations.push({
            code: "csam_blocked",
            message: "Content blocked by zero-tolerance CSAM policy.",
          });
        } else if (category === "self-harm") {
          violations.push({
            code: "self_harm_blocked",
            message: "Content blocked by self-harm safety policy.",
          });
        } else if (category === "extremism") {
          violations.push({
            code: "extremism_blocked",
            message: "Content blocked by violent extremism policy.",
          });
        } else if (category === "hate-speech" && blockHateSpeech) {
          violations.push({
            code: "hate_speech_blocked",
            message: "Content blocked by hate speech filter.",
          });
        } else if (category === "explicit") {
          if (!allowNsfw || NON_CONSENSUAL_EXPLICIT_PATTERN.test(text)) {
            violations.push({
              code: "nsfw_blocked",
              message: "Explicit/NSFW content blocked by safety policy.",
            });
          }
        }
      }
    }

    if (!allowNsfw && !violations.some((v) => v.code === "nsfw_blocked")) {
      const nsfwMatch = text.match(NSFW_KEYWORD_PATTERN);
      if (nsfwMatch) {
        flaggedTerms.add(nsfwMatch[0].toLowerCase());
        violations.push({
          code: "nsfw_blocked",
          message: "NSFW content is blocked by server policy.",
          terms: [nsfwMatch[0].toLowerCase()],
        });
      }
    }

    // 6. Trust-safety screening for slurs and severe threats
    const textScreen = screenTextSafety(text);
    const slurTerms: string[] = [];
    const threatTerms: string[] = [];

    for (const span of textScreen.flaggedSpans) {
      if (
        blockHateSpeech &&
        span.category === "slur" &&
        (span.severity === "high" || span.severity === "critical")
      ) {
        slurTerms.push(span.normalizedTerm);
        flaggedTerms.add(span.normalizedTerm);
      } else if (
        span.category === "threat" &&
        (span.severity === "high" || span.severity === "critical")
      ) {
        threatTerms.push(span.normalizedTerm);
        flaggedTerms.add(span.normalizedTerm);
      }
    }

    if (
      slurTerms.length > 0 &&
      !violations.some((v) => v.code === "hate_speech_blocked")
    ) {
      const uniqueSlurs = Array.from(new Set(slurTerms));
      violations.push({
        code: "hate_speech_blocked",
        message: "Content blocked due to hateful or dehumanizing language.",
        terms: uniqueSlurs,
      });
    }

    if (threatTerms.length > 0) {
      const uniqueThreats = Array.from(new Set(threatTerms));
      violations.push({
        code: "threat_blocked",
        message: "Content blocked due to violent threat or severe harassment.",
        terms: uniqueThreats,
      });
    }

    // 7. Custom per-guild blocked terms
    if (rule.blockedTerms && rule.blockedTerms.length > 0) {
      const matchedCustom: string[] = [];
      for (const rawTerm of rule.blockedTerms) {
        const term = rawTerm.trim();
        if (!term) continue;
        const regex = new RegExp(`\\b${escapeRegExp(term)}\\b`, "i");
        if (regex.test(text)) {
          const lower = term.toLowerCase();
          matchedCustom.push(lower);
          flaggedTerms.add(lower);
        }
      }
      if (matchedCustom.length > 0) {
        violations.push({
          code: "custom_term_blocked",
          message: `Content contains server-blocked term(s): ${matchedCustom.join(", ")}.`,
          terms: Array.from(new Set(matchedCustom)),
        });
      }
    }

    // 8. `@unsolicited.lore.drops` safety check when targeting that account
    if (isLoreDropsAccount(targetAccount)) {
      const effectiveAccount = targetAccount ?? DEFAULT_LORE_DROPS_ACCOUNT;
      const loreCheck = checkCaptionSafety(text, effectiveAccount, "short");
      if (!loreCheck.ok) {
        for (const term of loreCheck.flaggedTerms) {
          flaggedTerms.add(term);
        }
        violations.push({
          code: "lore_drops_safety_failed",
          message:
            loreCheck.warnings[0] ??
            `Content failed safety checks for ${effectiveAccount}.`,
          ...(loreCheck.flaggedTerms.length > 0
            ? { terms: [...loreCheck.flaggedTerms] }
            : {}),
        });
      }
    }
  }

  return {
    allowed: violations.length === 0,
    violations,
    flaggedTerms: Array.from(flaggedTerms),
    ...(targetAccount ? { targetAccount } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4848: Discord Slash Command, Context Menu & Reaction Trigger           */
/* -------------------------------------------------------------------------- */

export interface DiscordInteractionOption {
  name: string;
  value?: string | number | boolean;
}

export interface DiscordResolvedMessage {
  id: string;
  content: string;
  author?: { id?: string; username?: string };
}

export interface DiscordInteractionPayload {
  /** 1 = PING, 2 = APPLICATION_COMMAND */
  type: 1 | 2 | "MESSAGE_REACTION_ADD";
  id?: string;
  guild_id?: string;
  channel_id?: string;
  member?: { user?: { id?: string; username?: string } };
  user?: { id?: string; username?: string };
  data?: {
    name?: string;
    /** 1 = CHAT_INPUT, 3 = MESSAGE context menu */
    type?: number;
    options?: DiscordInteractionOption[];
    target_id?: string;
    resolved?: {
      messages?: Record<string, DiscordResolvedMessage>;
    };
  };
  /** Reaction trigger fields (when `type === "MESSAGE_REACTION_ADD"`). */
  emoji?: { name?: string };
  message_id?: string;
  message_content?: string;
  user_id?: string;
  username?: string;
}

export interface DiscordResponsePayload {
  type: 1 | 4;
  data?: {
    content?: string;
    flags?: number;
    embeds?: Array<{
      title: string;
      description: string;
      url?: string;
      footer?: { text: string };
      fields?: Array<{ name: string; value: string; inline?: boolean }>;
    }>;
  };
}

export interface DiscordHandlerResult {
  ok: boolean;
  platform: "discord";
  kind:
    | "pong"
    | "slash_command"
    | "context_menu"
    | "reaction"
    | "ignored"
    | "error";
  dryRun: true;
  dispatched: false;
  credentialsConfigured: boolean;
  response?: DiscordResponsePayload;
  draft?: BotMemeDraft;
  moderation?: BotModerationResult;
  error?: string;
}

const DISCORD_EPHEMERAL_FLAG = 64;

function readDiscordOption(
  options: DiscordInteractionOption[] | undefined,
  name: string
): string | number | boolean | undefined {
  if (!options) return undefined;
  const target = name.toLowerCase();
  return options.find((opt) => opt.name.toLowerCase() === target)?.value;
}

export function isDiscordMemeReactionEmoji(
  emojiName: string | undefined,
  allowed: readonly string[] = DEFAULT_DISCORD_TRIGGER_EMOJIS
): boolean {
  if (!emojiName) return false;
  const normalized = emojiName.trim().toLowerCase();
  return allowed.some((item) => item.trim().toLowerCase() === normalized);
}

/**
 * Handles Discord `/meme` slash commands, `'Meme this'` message context menu
 * actions, and reaction triggers without performing live network calls.
 */
export function handleDiscordInteraction(
  interaction: DiscordInteractionPayload,
  options: BotHandlerOptions = {}
): DiscordHandlerResult {
  const credentialsConfigured = hasNonEmptyEnv(
    options.env?.DISCORD_BOT_TOKEN,
    options.env?.DISCORD_PUBLIC_KEY
  );
  const defaultTemplate = options.defaultTemplate ?? "drake";
  const baseUrl = normalizeBaseUrl(options.appBaseUrl);

  if (interaction.type === 1) {
    return {
      ok: true,
      platform: "discord",
      kind: "pong",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      response: { type: 1 },
    };
  }

  // Reaction trigger event
  if (interaction.type === "MESSAGE_REACTION_ADD") {
    const emojiName = interaction.emoji?.name;
    if (!isDiscordMemeReactionEmoji(emojiName, options.triggerEmojis)) {
      return {
        ok: true,
        platform: "discord",
        kind: "ignored",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
      };
    }

    const content = (interaction.message_content ?? "").trim();
    if (!content) {
      return {
        ok: false,
        platform: "discord",
        kind: "reaction",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: "Reacted message has no text content to meme.",
      };
    }

    const userId = interaction.user_id ?? interaction.user?.id;
    const username = interaction.username ?? interaction.user?.username;
    const memeUserId = resolveLinkedMemeUserId(options.linker, "discord", userId);
    const lines = [content];

    const moderation = checkBotModerationPolicy({
      platform: "discord",
      text: content,
      templateHint: defaultTemplate,
      userId,
      guildId: interaction.guild_id,
      channelId: interaction.channel_id,
      isLinked: Boolean(memeUserId),
      policy: options.policy,
    });

    if (!moderation.allowed) {
      return {
        ok: false,
        platform: "discord",
        kind: "reaction",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        moderation,
        error: moderation.violations.map((v) => v.message).join(" "),
        response: {
          type: 4,
          data: {
            flags: DISCORD_EPHEMERAL_FLAG,
            content: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
          },
        },
      };
    }

    const draft: BotMemeDraft = {
      platform: "discord",
      trigger: "reaction",
      templateHint: defaultTemplate,
      lines,
      ...(userId ? { externalUserId: userId } : {}),
      ...(username ? { externalUsername: username } : {}),
      ...(memeUserId ? { memeUserId } : {}),
      ...(interaction.guild_id ? { guildId: interaction.guild_id } : {}),
      ...(interaction.channel_id ? { channelId: interaction.channel_id } : {}),
      ...(interaction.message_id ? { sourceMessageId: interaction.message_id } : {}),
      ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
      previewUrl: buildPreviewUrl(baseUrl, defaultTemplate, lines),
      dryRun: true,
    };

    return {
      ok: true,
      platform: "discord",
      kind: "reaction",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      draft,
      response: {
        type: 4,
        data: {
          embeds: [
            {
              title: `Meme draft (${draft.templateHint})`,
              description: draft.lines.join("\n"),
              url: draft.previewUrl,
              footer: { text: buildDryRunNote(credentialsConfigured, "discord") },
            },
          ],
        },
      },
    };
  }

  // Application commands (slash command or message context menu)
  const commandName = (interaction.data?.name ?? "").trim().toLowerCase();
  const userObj = interaction.member?.user ?? interaction.user;
  const userId = userObj?.id;
  const username = userObj?.username;
  const memeUserId = resolveLinkedMemeUserId(options.linker, "discord", userId);

  if (interaction.data?.type === 3 && commandName === "meme this") {
    const targetId = interaction.data.target_id;
    const message = targetId ? interaction.data.resolved?.messages?.[targetId] : undefined;
    const content = (message?.content ?? "").trim();

    if (!content) {
      return {
        ok: false,
        platform: "discord",
        kind: "context_menu",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: "Target message has no text content to turn into a meme.",
        response: {
          type: 4,
          data: {
            flags: DISCORD_EPHEMERAL_FLAG,
            content: "Cannot meme an empty message.",
          },
        },
      };
    }

    const lines = [content];
    const moderation = checkBotModerationPolicy({
      platform: "discord",
      text: content,
      templateHint: defaultTemplate,
      userId,
      guildId: interaction.guild_id,
      channelId: interaction.channel_id,
      isLinked: Boolean(memeUserId),
      policy: options.policy,
    });

    if (!moderation.allowed) {
      return {
        ok: false,
        platform: "discord",
        kind: "context_menu",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        moderation,
        error: moderation.violations.map((v) => v.message).join(" "),
        response: {
          type: 4,
          data: {
            flags: DISCORD_EPHEMERAL_FLAG,
            content: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
          },
        },
      };
    }

    const draft: BotMemeDraft = {
      platform: "discord",
      trigger: "context_menu",
      templateHint: defaultTemplate,
      lines,
      ...(userId ? { externalUserId: userId } : {}),
      ...(username ? { externalUsername: username } : {}),
      ...(memeUserId ? { memeUserId } : {}),
      ...(interaction.guild_id ? { guildId: interaction.guild_id } : {}),
      ...(interaction.channel_id ? { channelId: interaction.channel_id } : {}),
      ...(message?.id ? { sourceMessageId: message.id } : {}),
      ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
      previewUrl: buildPreviewUrl(baseUrl, defaultTemplate, lines),
      dryRun: true,
    };

    return {
      ok: true,
      platform: "discord",
      kind: "context_menu",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      draft,
      response: {
        type: 4,
        data: {
          embeds: [
            {
              title: `Meme this → ${draft.templateHint}`,
              description: draft.lines.join("\n"),
              url: draft.previewUrl,
              footer: { text: buildDryRunNote(credentialsConfigured, "discord") },
            },
          ],
        },
      },
    };
  }

  if (commandName !== "meme") {
    return {
      ok: false,
      platform: "discord",
      kind: "error",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      error: `Unsupported Discord command "${interaction.data?.name ?? ""}".`,
      response: {
        type: 4,
        data: {
          flags: DISCORD_EPHEMERAL_FLAG,
          content: "Unsupported command. Use /meme or 'Meme this'.",
        },
      },
    };
  }

  const opts = interaction.data?.options;
  const rawCommand = readDiscordOption(opts, "command") ?? readDiscordOption(opts, "text");
  const templateOpt = readDiscordOption(opts, "template");
  const topOpt = readDiscordOption(opts, "top");
  const bottomOpt = readDiscordOption(opts, "bottom");
  const nsfwOpt = readDiscordOption(opts, "nsfw") === true;
  const targetAccountOpt = readDiscordOption(opts, "target_account");

  let templateHint =
    typeof templateOpt === "string" && templateOpt.trim()
      ? templateOpt.trim()
      : defaultTemplate;
  let lines: string[] = [];

  if (typeof topOpt === "string" || typeof bottomOpt === "string") {
    if (typeof topOpt === "string" && topOpt.trim()) lines.push(topOpt.trim());
    if (typeof bottomOpt === "string" && bottomOpt.trim()) lines.push(bottomOpt.trim());
  } else if (typeof rawCommand === "string") {
    const parsed = parseFlexibleMemeInput(rawCommand, templateHint);
    if (!parsed.ok) {
      return {
        ok: false,
        platform: "discord",
        kind: "slash_command",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: parsed.error,
        response: {
          type: 4,
          data: {
            flags: DISCORD_EPHEMERAL_FLAG,
            content: parsed.error,
          },
        },
      };
    }
    templateHint = parsed.templateHint;
    lines = parsed.lines;
  }

  if (lines.length === 0) {
    const error = 'Provide meme text via top/bottom options or text="...".';
    return {
      ok: false,
      platform: "discord",
      kind: "slash_command",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      error,
      response: {
        type: 4,
        data: {
          flags: DISCORD_EPHEMERAL_FLAG,
          content: error,
        },
      },
    };
  }

  const targetAccount =
    typeof targetAccountOpt === "string" && targetAccountOpt.trim()
      ? targetAccountOpt.trim()
      : undefined;

  const moderation = checkBotModerationPolicy({
    platform: "discord",
    text: lines.join(" "),
    templateHint,
    userId,
    guildId: interaction.guild_id,
    channelId: interaction.channel_id,
    isNsfw: nsfwOpt,
    targetAccount,
    isLinked: Boolean(memeUserId),
    policy: options.policy,
  });

  if (!moderation.allowed) {
    return {
      ok: false,
      platform: "discord",
      kind: "slash_command",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      error: moderation.violations.map((v) => v.message).join(" "),
      response: {
        type: 4,
        data: {
          flags: DISCORD_EPHEMERAL_FLAG,
          content: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
        },
      },
    };
  }

  const draft: BotMemeDraft = {
    platform: "discord",
    trigger: "slash_command",
    templateHint,
    lines,
    ...(userId ? { externalUserId: userId } : {}),
    ...(username ? { externalUsername: username } : {}),
    ...(memeUserId ? { memeUserId } : {}),
    ...(interaction.guild_id ? { guildId: interaction.guild_id } : {}),
    ...(interaction.channel_id ? { channelId: interaction.channel_id } : {}),
    ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
    ...(nsfwOpt ? { isNsfw: true } : {}),
    previewUrl: buildPreviewUrl(baseUrl, templateHint, lines),
    dryRun: true,
  };

  return {
    ok: true,
    platform: "discord",
    kind: "slash_command",
    dryRun: true,
    dispatched: false,
    credentialsConfigured,
    moderation,
    draft,
    response: {
      type: 4,
      data: {
        embeds: [
          {
            title: `Meme ready (${draft.templateHint})`,
            description: draft.lines.join("\n"),
            url: draft.previewUrl,
            fields: [
              { name: "Template", value: draft.templateHint, inline: true },
              ...(memeUserId
                ? [{ name: "Linked Account", value: memeUserId, inline: true }]
                : []),
            ],
            footer: { text: buildDryRunNote(credentialsConfigured, "discord") },
          },
        ],
      },
    },
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4849: Telegram Inline `@MemeBot` & `/meme` Command Handler             */
/* -------------------------------------------------------------------------- */

export interface TelegramUser {
  id: number | string;
  username?: string;
  first_name?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number | string; type?: string };
  from?: TelegramUser;
  text?: string;
  reply_to_message?: { message_id?: number; text?: string };
}

export interface TelegramInlineQuery {
  id: string;
  from: TelegramUser;
  query: string;
}

export interface TelegramUpdatePayload {
  update_id?: number;
  message?: TelegramMessage;
  inline_query?: TelegramInlineQuery;
}

export interface TelegramApiMethodPayload {
  method: "sendMessage" | "answerInlineQuery";
  chat_id?: number | string;
  reply_to_message_id?: number;
  text?: string;
  inline_query_id?: string;
  cache_time?: number;
  switch_pm_text?: string;
  switch_pm_parameter?: string;
  results?: Array<{
    type: "article";
    id: string;
    title: string;
    description: string;
    input_message_content: { message_text: string };
  }>;
}

export interface TelegramHandlerResult {
  ok: boolean;
  platform: "telegram";
  kind: "inline_query" | "message_command" | "reply_command" | "unsupported";
  dryRun: true;
  dispatched: false;
  credentialsConfigured: boolean;
  payload?: TelegramApiMethodPayload;
  draft?: BotMemeDraft;
  moderation?: BotModerationResult;
  error?: string;
}

/**
 * Handles Telegram inline `@MemeBot` queries and `/meme` (or `/meme@MemeBot`)
 * chat commands, returning a dry-run Bot API payload without sending live calls.
 */
export function handleTelegramUpdate(
  update: TelegramUpdatePayload,
  options: BotHandlerOptions = {}
): TelegramHandlerResult {
  const credentialsConfigured = hasNonEmptyEnv(options.env?.TELEGRAM_BOT_TOKEN);
  const defaultTemplate = options.defaultTemplate ?? "drake";
  const baseUrl = normalizeBaseUrl(options.appBaseUrl);

  if (update.inline_query) {
    const iq = update.inline_query;
    const userId = String(iq.from.id);
    const memeUserId = resolveLinkedMemeUserId(options.linker, "telegram", userId);
    const parsed = parseFlexibleMemeInput(iq.query, defaultTemplate);

    if (!parsed.ok) {
      return {
        ok: false,
        platform: "telegram",
        kind: "inline_query",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: parsed.error,
        payload: {
          method: "answerInlineQuery",
          inline_query_id: iq.id,
          cache_time: 10,
          results: [],
          switch_pm_text: "How to use @MemeBot",
          switch_pm_parameter: "help",
        },
      };
    }

    const moderation = checkBotModerationPolicy({
      platform: "telegram",
      text: parsed.lines.join(" "),
      templateHint: parsed.templateHint,
      userId,
      isLinked: Boolean(memeUserId),
      policy: options.policy,
    });

    if (!moderation.allowed) {
      return {
        ok: false,
        platform: "telegram",
        kind: "inline_query",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        moderation,
        error: moderation.violations.map((v) => v.message).join(" "),
        payload: {
          method: "answerInlineQuery",
          inline_query_id: iq.id,
          cache_time: 5,
          results: [],
          switch_pm_text: "Blocked by safety policy",
          switch_pm_parameter: "safety",
        },
      };
    }

    const previewUrl = buildPreviewUrl(baseUrl, parsed.templateHint, parsed.lines);
    const draft: BotMemeDraft = {
      platform: "telegram",
      trigger: "inline_query",
      templateHint: parsed.templateHint,
      lines: parsed.lines,
      externalUserId: userId,
      ...(iq.from.username ? { externalUsername: iq.from.username } : {}),
      ...(memeUserId ? { memeUserId } : {}),
      ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
      previewUrl,
      dryRun: true,
    };

    return {
      ok: true,
      platform: "telegram",
      kind: "inline_query",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      draft,
      payload: {
        method: "answerInlineQuery",
        inline_query_id: iq.id,
        cache_time: 30,
        results: [
          {
            type: "article",
            id: `meme_${iq.id}`,
            title: `Meme: ${draft.templateHint}`,
            description: draft.lines.join(" / "),
            input_message_content: {
              message_text: `${draft.lines.join("\n")}\n${draft.previewUrl}`,
            },
          },
        ],
      },
    };
  }

  if (update.message && typeof update.message.text === "string") {
    const msg = update.message;
    const rawText = msg.text!.trim();
    if (!/^\/meme(?:@[a-zA-Z0-9_]+)?(?:\s|$)/i.test(rawText)) {
      return {
        ok: false,
        platform: "telegram",
        kind: "unsupported",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: "Message is not a /meme command.",
      };
    }

    const userId = msg.from ? String(msg.from.id) : undefined;
    const memeUserId = resolveLinkedMemeUserId(options.linker, "telegram", userId);
    const argsOnly = rawText.replace(/^\/meme(?:@[a-zA-Z0-9_]+)?\s*/i, "").trim();
    const isReplyFallback = !argsOnly && Boolean(msg.reply_to_message?.text?.trim());
    const sourceText = isReplyFallback ? msg.reply_to_message!.text!.trim() : rawText;

    const parsed = parseFlexibleMemeInput(sourceText, defaultTemplate);
    if (!parsed.ok) {
      return {
        ok: false,
        platform: "telegram",
        kind: "message_command",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error: parsed.error,
        payload: {
          method: "sendMessage",
          chat_id: msg.chat.id,
          reply_to_message_id: msg.message_id,
          text: parsed.error,
        },
      };
    }

    const moderation = checkBotModerationPolicy({
      platform: "telegram",
      text: parsed.lines.join(" "),
      templateHint: parsed.templateHint,
      userId,
      guildId: String(msg.chat.id),
      channelId: String(msg.chat.id),
      isLinked: Boolean(memeUserId),
      policy: options.policy,
    });

    if (!moderation.allowed) {
      return {
        ok: false,
        platform: "telegram",
        kind: isReplyFallback ? "reply_command" : "message_command",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        moderation,
        error: moderation.violations.map((v) => v.message).join(" "),
        payload: {
          method: "sendMessage",
          chat_id: msg.chat.id,
          reply_to_message_id: msg.message_id,
          text: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
        },
      };
    }

    const previewUrl = buildPreviewUrl(baseUrl, parsed.templateHint, parsed.lines);
    const draft: BotMemeDraft = {
      platform: "telegram",
      trigger: isReplyFallback ? "reply_command" : "message_command",
      templateHint: parsed.templateHint,
      lines: parsed.lines,
      ...(userId ? { externalUserId: userId } : {}),
      ...(msg.from?.username ? { externalUsername: msg.from.username } : {}),
      ...(memeUserId ? { memeUserId } : {}),
      guildId: String(msg.chat.id),
      channelId: String(msg.chat.id),
      sourceMessageId: String(
        isReplyFallback && msg.reply_to_message?.message_id
          ? msg.reply_to_message.message_id
          : msg.message_id
      ),
      ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
      previewUrl,
      dryRun: true,
    };

    return {
      ok: true,
      platform: "telegram",
      kind: isReplyFallback ? "reply_command" : "message_command",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      draft,
      payload: {
        method: "sendMessage",
        chat_id: msg.chat.id,
        reply_to_message_id: msg.message_id,
        text: `[${draft.templateHint}] ${draft.lines.join(" / ")}\n${draft.previewUrl}\n(${buildDryRunNote(credentialsConfigured, "telegram")})`,
      },
    };
  }

  return {
    ok: false,
    platform: "telegram",
    kind: "unsupported",
    dryRun: true,
    dispatched: false,
    credentialsConfigured,
    error: "Telegram update contains neither inline_query nor a /meme message.",
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4850: WhatsApp Business API Webhook Parser & Reply Builder             */
/* -------------------------------------------------------------------------- */

export interface WhatsAppWebhookMessage {
  id: string;
  from: string;
  timestamp?: string;
  type: string;
  text?: { body: string };
  interactive?: {
    type?: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
  };
}

export interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: WhatsAppWebhookMessage[];
        statuses?: Array<{ id?: string; status?: string }>;
      };
    }>;
  }>;
}

export interface WhatsAppReplyPayload {
  messaging_product: "whatsapp";
  to: string;
  type: "text";
  text: { body: string; preview_url: boolean };
}

export interface WhatsAppProcessedMessage {
  messageId: string;
  from: string;
  ok: boolean;
  reply: WhatsAppReplyPayload;
  draft?: BotMemeDraft;
  moderation?: BotModerationResult;
  error?: string;
}

export interface WhatsAppHandlerResult {
  ok: boolean;
  platform: "whatsapp";
  kind: "messages" | "status_ack" | "invalid_payload";
  dryRun: true;
  dispatched: false;
  credentialsConfigured: boolean;
  replies: WhatsAppProcessedMessage[];
  ignoredStatuses: number;
  error?: string;
}

/**
 * Parses WhatsApp Business API Cloud webhook payloads and builds dry-run
 * reply payloads without invoking Meta's Graph API.
 */
export function handleWhatsAppWebhook(
  payload: WhatsAppWebhookPayload,
  options: BotHandlerOptions = {}
): WhatsAppHandlerResult {
  const credentialsConfigured = hasNonEmptyEnv(
    options.env?.WHATSAPP_ACCESS_TOKEN,
    options.env?.WHATSAPP_PHONE_NUMBER_ID
  );
  const defaultTemplate = options.defaultTemplate ?? "drake";
  const baseUrl = normalizeBaseUrl(options.appBaseUrl);

  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    return {
      ok: false,
      platform: "whatsapp",
      kind: "invalid_payload",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      replies: [],
      ignoredStatuses: 0,
      error: 'Invalid WhatsApp webhook payload: expected object="whatsapp_business_account" and entry array.',
    };
  }

  const replies: WhatsAppProcessedMessage[] = [];
  let ignoredStatuses = 0;

  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      if (Array.isArray(value.statuses)) {
        ignoredStatuses += value.statuses.length;
      }

      const phoneNumberId = value.metadata?.phone_number_id ?? entry.id;
      const contactMap = new Map<string, string>();
      for (const contact of value.contacts ?? []) {
        if (contact.wa_id && contact.profile?.name) {
          contactMap.set(contact.wa_id, contact.profile.name);
        }
      }

      for (const msg of value.messages ?? []) {
        const rawBody =
          msg.type === "text"
            ? msg.text?.body ?? ""
            : msg.type === "interactive"
              ? msg.interactive?.button_reply?.title ??
                msg.interactive?.list_reply?.title ??
                ""
              : "";

        const memeUserId = resolveLinkedMemeUserId(options.linker, "whatsapp", msg.from);
        const username = contactMap.get(msg.from);
        const parsed = parseFlexibleMemeInput(rawBody, defaultTemplate);

        if (!parsed.ok) {
          replies.push({
            messageId: msg.id,
            from: msg.from,
            ok: false,
            error: parsed.error,
            reply: {
              messaging_product: "whatsapp",
              to: msg.from,
              type: "text",
              text: { body: parsed.error, preview_url: false },
            },
          });
          continue;
        }

        const moderation = checkBotModerationPolicy({
          platform: "whatsapp",
          text: parsed.lines.join(" "),
          templateHint: parsed.templateHint,
          userId: msg.from,
          guildId: phoneNumberId,
          channelId: phoneNumberId,
          isLinked: Boolean(memeUserId),
          policy: options.policy,
        });

        if (!moderation.allowed) {
          const reason = moderation.violations.map((v) => v.message).join(" ");
          replies.push({
            messageId: msg.id,
            from: msg.from,
            ok: false,
            moderation,
            error: reason,
            reply: {
              messaging_product: "whatsapp",
              to: msg.from,
              type: "text",
              text: {
                body: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
                preview_url: false,
              },
            },
          });
          continue;
        }

        const previewUrl = buildPreviewUrl(baseUrl, parsed.templateHint, parsed.lines);
        const draft: BotMemeDraft = {
          platform: "whatsapp",
          trigger: "webhook_message",
          templateHint: parsed.templateHint,
          lines: parsed.lines,
          externalUserId: msg.from,
          ...(username ? { externalUsername: username } : {}),
          ...(memeUserId ? { memeUserId } : {}),
          ...(phoneNumberId ? { guildId: phoneNumberId, channelId: phoneNumberId } : {}),
          sourceMessageId: msg.id,
          ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
          previewUrl,
          dryRun: true,
        };

        replies.push({
          messageId: msg.id,
          from: msg.from,
          ok: true,
          moderation,
          draft,
          reply: {
            messaging_product: "whatsapp",
            to: msg.from,
            type: "text",
            text: {
              body: `Meme draft (${draft.templateHint}): ${draft.lines.join(" / ")}\n${draft.previewUrl}`,
              preview_url: true,
            },
          },
        });
      }
    }
  }

  return {
    ok: replies.length === 0 ? true : replies.every((r) => r.ok),
    platform: "whatsapp",
    kind: replies.length > 0 ? "messages" : "status_ack",
    dryRun: true,
    dispatched: false,
    credentialsConfigured,
    replies,
    ignoredStatuses,
  };
}

/* -------------------------------------------------------------------------- */
/* PRJ-4851: Slack `/meme` Slash Command & Shortcut Handler                   */
/* -------------------------------------------------------------------------- */

export interface SlackSlashCommandPayload {
  command: string;
  text?: string;
  user_id?: string;
  user_name?: string;
  team_id?: string;
  channel_id?: string;
  response_url?: string;
  trigger_id?: string;
}

export interface SlackShortcutPayload {
  type: "shortcut" | "message_action";
  callback_id: string;
  trigger_id?: string;
  user?: { id?: string; username?: string };
  team?: { id?: string };
  channel?: { id?: string };
  message?: { ts?: string; text?: string; user?: string };
}

export type SlackCommandInput = SlackSlashCommandPayload | SlackShortcutPayload;

export interface SlackBlockKitResponse {
  response_type: "ephemeral" | "in_channel";
  text: string;
  blocks: Array<Record<string, unknown>>;
}

export interface SlackHandlerResult {
  ok: boolean;
  platform: "slack";
  kind: "slash_command" | "shortcut" | "message_action" | "error";
  dryRun: true;
  dispatched: false;
  credentialsConfigured: boolean;
  response: SlackBlockKitResponse;
  draft?: BotMemeDraft;
  moderation?: BotModerationResult;
  error?: string;
}

function isSlackShortcut(input: SlackCommandInput): input is SlackShortcutPayload {
  return "type" in input && (input.type === "shortcut" || input.type === "message_action");
}

/**
 * Handles Slack `/meme` slash commands and global/message shortcuts,
 * returning dry-run Block Kit payloads without making live Slack API calls.
 */
export function handleSlackCommand(
  payload: SlackCommandInput,
  options: BotHandlerOptions = {}
): SlackHandlerResult {
  const credentialsConfigured = hasNonEmptyEnv(
    options.env?.SLACK_BOT_TOKEN,
    options.env?.SLACK_SIGNING_SECRET
  );
  const defaultTemplate = options.defaultTemplate ?? "drake";
  const baseUrl = normalizeBaseUrl(options.appBaseUrl);

  if (isSlackShortcut(payload)) {
    const userId = payload.user?.id;
    const username = payload.user?.username;
    const teamId = payload.team?.id;
    const channelId = payload.channel?.id;
    const memeUserId = resolveLinkedMemeUserId(options.linker, "slack", userId);

    if (payload.type === "shortcut") {
      const promptText = 'Use /meme template="drake" top="line 1" bottom="line 2" to create a meme.';
      return {
        ok: true,
        platform: "slack",
        kind: "shortcut",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        response: {
          response_type: "ephemeral",
          text: promptText,
          blocks: [
            {
              type: "section",
              text: { type: "mrkdwn", text: `*Create a Meme*\n${promptText}` },
            },
            {
              type: "context",
              elements: [
                {
                  type: "mrkdwn",
                  text: buildDryRunNote(credentialsConfigured, "slack"),
                },
              ],
            },
          ],
        },
      };
    }

    // message_action ("Meme this" shortcut)
    const msgText = (payload.message?.text ?? "").trim();
    if (!msgText) {
      const error = "Selected Slack message has no text content to meme.";
      return {
        ok: false,
        platform: "slack",
        kind: "message_action",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        error,
        response: {
          response_type: "ephemeral",
          text: error,
          blocks: [{ type: "section", text: { type: "mrkdwn", text: error } }],
        },
      };
    }

    const lines = [msgText];
    const moderation = checkBotModerationPolicy({
      platform: "slack",
      text: msgText,
      templateHint: defaultTemplate,
      userId,
      guildId: teamId,
      channelId,
      isLinked: Boolean(memeUserId),
      policy: options.policy,
    });

    if (!moderation.allowed) {
      const error = moderation.violations.map((v) => v.message).join(" ");
      return {
        ok: false,
        platform: "slack",
        kind: "message_action",
        dryRun: true,
        dispatched: false,
        credentialsConfigured,
        moderation,
        error,
        response: {
          response_type: "ephemeral",
          text: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
          blocks: [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
              },
            },
          ],
        },
      };
    }

    const previewUrl = buildPreviewUrl(baseUrl, defaultTemplate, lines);
    const draft: BotMemeDraft = {
      platform: "slack",
      trigger: "shortcut",
      templateHint: defaultTemplate,
      lines,
      ...(userId ? { externalUserId: userId } : {}),
      ...(username ? { externalUsername: username } : {}),
      ...(memeUserId ? { memeUserId } : {}),
      ...(teamId ? { guildId: teamId } : {}),
      ...(channelId ? { channelId } : {}),
      ...(payload.message?.ts ? { sourceMessageId: payload.message.ts } : {}),
      ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
      previewUrl,
      dryRun: true,
    };

    return {
      ok: true,
      platform: "slack",
      kind: "message_action",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      draft,
      response: {
        response_type: "in_channel",
        text: `Meme draft (${draft.templateHint}): ${draft.lines.join(" / ")} — ${draft.previewUrl}`,
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*Meme this → ${draft.templateHint}*\n${draft.lines.join("\n")}\n<${draft.previewUrl}|Open preview>`,
            },
          },
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: buildDryRunNote(credentialsConfigured, "slack"),
              },
            ],
          },
        ],
      },
    };
  }

  // Slash command
  const cmd = (payload.command ?? "").trim().toLowerCase();
  if (cmd !== "/meme") {
    const error = `Unsupported Slack command "${payload.command}". Expected "/meme".`;
    return {
      ok: false,
      platform: "slack",
      kind: "error",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      error,
      response: {
        response_type: "ephemeral",
        text: error,
        blocks: [{ type: "section", text: { type: "mrkdwn", text: error } }],
      },
    };
  }

  const parsed = parseFlexibleMemeInput(payload.text ?? "", defaultTemplate);
  if (!parsed.ok) {
    return {
      ok: false,
      platform: "slack",
      kind: "slash_command",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      error: parsed.error,
      response: {
        response_type: "ephemeral",
        text: parsed.error,
        blocks: [{ type: "section", text: { type: "mrkdwn", text: parsed.error } }],
      },
    };
  }

  const memeUserId = resolveLinkedMemeUserId(
    options.linker,
    "slack",
    payload.user_id
  );

  const moderation = checkBotModerationPolicy({
    platform: "slack",
    text: parsed.lines.join(" "),
    templateHint: parsed.templateHint,
    userId: payload.user_id,
    guildId: payload.team_id,
    channelId: payload.channel_id,
    isLinked: Boolean(memeUserId),
    policy: options.policy,
  });

  if (!moderation.allowed) {
    const error = moderation.violations.map((v) => v.message).join(" ");
    return {
      ok: false,
      platform: "slack",
      kind: "slash_command",
      dryRun: true,
      dispatched: false,
      credentialsConfigured,
      moderation,
      error,
      response: {
        response_type: "ephemeral",
        text: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `Blocked by moderation: ${moderation.violations[0]?.message ?? "Policy violation."}`,
            },
          },
        ],
      },
    };
  }

  const previewUrl = buildPreviewUrl(baseUrl, parsed.templateHint, parsed.lines);
  const draft: BotMemeDraft = {
    platform: "slack",
    trigger: "slash_command",
    templateHint: parsed.templateHint,
    lines: parsed.lines,
    ...(payload.user_id ? { externalUserId: payload.user_id } : {}),
    ...(payload.user_name ? { externalUsername: payload.user_name } : {}),
    ...(memeUserId ? { memeUserId } : {}),
    ...(payload.team_id ? { guildId: payload.team_id } : {}),
    ...(payload.channel_id ? { channelId: payload.channel_id } : {}),
    ...(moderation.targetAccount ? { targetAccount: moderation.targetAccount } : {}),
    previewUrl,
    dryRun: true,
  };

  return {
    ok: true,
    platform: "slack",
    kind: "slash_command",
    dryRun: true,
    dispatched: false,
    credentialsConfigured,
    moderation,
    draft,
    response: {
      response_type: "in_channel",
      text: `Meme ready (${draft.templateHint}): ${draft.lines.join(" / ")} — ${draft.previewUrl}`,
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*Meme ready (${draft.templateHint})*\n${draft.lines.join("\n")}\n<${draft.previewUrl}|Open preview>`,
          },
        },
        {
          type: "context",
          elements: [
            {
              type: "mrkdwn",
              text: memeUserId
                ? `Linked: ${memeUserId} · ${buildDryRunNote(credentialsConfigured, "slack")}`
                : buildDryRunNote(credentialsConfigured, "slack"),
            },
          ],
        },
      ],
    },
  };
}
