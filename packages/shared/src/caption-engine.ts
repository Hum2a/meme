/**
 * Edge-safe, zero-cost, deterministic Instagram Caption Generator Engine.
 *
 * Covers tickets:
 * - PRJ-5322..PRJ-5334, PRJ-5337
 *
 * All outputs carry provenance `"deterministic-local"` and `$0` estimated cost.
 * Reuses `checkCaptionSafety` and `buildAlgorithmLoreCaption` from `./caption`
 * and `screenAiPrompt` from `./safety`.
 */

import { buildAlgorithmLoreCaption, checkCaptionSafety } from "./caption";
import { screenAiPrompt } from "./safety";
import type { CaptionCheckResult } from "./schemas";

// ---------------------------------------------------------------------------
// Constants & Shared Types
// ---------------------------------------------------------------------------

export const CAPTION_ENGINE_PROVENANCE = "deterministic-local" as const;
export const CAPTION_ENGINE_COST_USD = 0 as const;
export const DEFAULT_IG_ACCOUNT = "@unsolicited.lore.drops" as const;
export const IG_MAX_CAPTION_CHARS = 2200 as const;
export const IG_MAX_HASHTAGS = 30 as const;
export const ALT_TEXT_MIN_RECOMMENDED = 125 as const;
export const ALT_TEXT_MAX_RECOMMENDED = 250 as const;

export type CaptionMode = "short" | "long-lore-drop" | "seo";
export type CaptionVoice = "deadpan" | "chaotic" | "philosophical" | "archival";
export type HashtagTier = "niche" | "mid" | "broad" | "branded";
export type CtaGoal = "save" | "share" | "comment" | "follow";
export type FirstCommentStrategy =
  | "hashtag-parking"
  | "lore-continuation"
  | "cta"
  | "combined";
export type HookKind = "first-line" | "on-image";

export interface CaptionModeSpec {
  readonly id: CaptionMode;
  readonly label: string;
  readonly description: string;
  readonly targetMinChars: number;
  readonly targetMaxChars: number;
  readonly recommendedHashtags: { readonly min: number; readonly max: number };
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly provenance: typeof CAPTION_ENGINE_PROVENANCE;
  readonly estimatedCostUsd: typeof CAPTION_ENGINE_COST_USD;
}

export interface VoicePreset {
  readonly id: CaptionVoice;
  readonly label: string;
  readonly description: string;
  readonly introPatterns: readonly string[];
  readonly bridgePatterns: readonly string[];
  readonly closingAccent: string;
  readonly punctuationStyle: "minimal" | "punchy" | "measured" | "formal";
  readonly bannedPhrases: readonly string[];
}

export interface HashtagEntry {
  readonly tag: string;
  readonly tier: HashtagTier;
  readonly topics: readonly string[];
}

export interface HashtagSelectionOptions {
  readonly topics?: readonly string[];
  readonly recentTags?: readonly string[];
  readonly tierTargets?: Partial<Record<HashtagTier, number>>;
  readonly seed?: string | number;
  readonly maxTags?: number;
  readonly customTags?: readonly string[];
}

export interface HashtagSelectionResult {
  readonly tags: readonly string[];
  readonly formatted: string;
  readonly byTier: Readonly<Record<HashtagTier, readonly string[]>>;
  readonly skippedBanned: readonly string[];
  readonly avoidedRepeats: readonly string[];
}

export interface BannedHashtagCheckResult {
  readonly ok: boolean;
  readonly cleanTags: readonly string[];
  readonly bannedTags: readonly string[];
}

export interface CtaEntry {
  readonly id: string;
  readonly goal: CtaGoal;
  readonly text: string;
  readonly toneHint: CaptionVoice | "any";
  readonly policySafe: true;
}

export interface CtaPickOptions {
  readonly goal: CtaGoal;
  readonly voice?: CaptionVoice;
  readonly recentIds?: readonly string[];
  readonly seed?: string | number;
}

export interface SeriesCallback {
  readonly number: number;
  readonly tag: string;
  readonly summary: string;
  readonly arc?: string;
}

export interface SeriesState {
  readonly seriesName: string;
  readonly prefix: string;
  readonly lastNumber: number;
  readonly arc?: string;
  readonly callbacks: readonly SeriesCallback[];
}

export interface SeriesAdvanceResult {
  readonly state: SeriesState;
  readonly episodeNumber: number;
  readonly seriesTag: string;
  readonly callbackLine: string | null;
}

export interface HookCandidate {
  readonly text: string;
  readonly kind: HookKind;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface ReadabilityMetrics {
  readonly wordCount: number;
  readonly sentenceCount: number;
  readonly lineCount: number;
  readonly avgWordsPerSentence: number;
  readonly avgLineLength: number;
  readonly maxLineLength: number;
  readonly fleschEase: number;
  readonly gradeLevel: number;
  readonly readabilityScore: number;
}

export interface CaptionSafetyAudit extends CaptionCheckResult {
  readonly bannedPhraseHits: readonly string[];
  readonly bannedHashtags: readonly string[];
  readonly promptPolicyOk: boolean;
  readonly promptPolicyReason?: string;
}

export interface CaptionInput {
  readonly lines: readonly string[];
  readonly templateName: string;
  readonly mode?: CaptionMode;
  readonly voice?: CaptionVoice;
  readonly account?: string;
  readonly keywords?: readonly string[];
  readonly topics?: readonly string[];
  readonly recentHashtags?: readonly string[];
  readonly recentCtaIds?: readonly string[];
  readonly ctaGoal?: CtaGoal;
  readonly firstCommentStrategy?: FirstCommentStrategy;
  readonly series?: SeriesState;
  readonly seriesSummary?: string;
  readonly parkHashtagsInFirstComment?: boolean;
  readonly customHashtags?: readonly string[];
  readonly seed?: string | number;
  readonly visualSubject?: string;
}

export interface GeneratedCaption {
  readonly mode: CaptionMode;
  readonly voice: CaptionVoice;
  readonly account: string;
  readonly caption: string;
  readonly hook: HookCandidate;
  readonly cta: CtaEntry;
  readonly hashtags: HashtagSelectionResult;
  readonly firstComment: string;
  readonly altText: AltTextResult;
  readonly seriesTag: string | null;
  readonly callbackLine: string | null;
  readonly readability: ReadabilityMetrics;
  readonly safety: CaptionSafetyAudit;
  readonly provenance: typeof CAPTION_ENGINE_PROVENANCE;
  readonly estimatedCostUsd: typeof CAPTION_ENGINE_COST_USD;
}

export interface AltTextInput {
  readonly templateName: string;
  readonly lines: readonly string[];
  readonly keywords?: readonly string[];
  readonly visualSubject?: string;
  readonly maxChars?: number;
}

export interface AltTextResult {
  readonly altText: string;
  readonly characterCount: number;
  readonly withinRecommendedRange: boolean;
  readonly keywordsUsed: readonly string[];
}

export interface CaptionVariantScore {
  readonly totalScore: number;
  readonly hookScore: number;
  readonly readabilityScore: number;
  readonly lengthScore: number;
  readonly keywordScore: number;
  readonly safetyScore: number;
  readonly ctaScore: number;
  readonly reasons: readonly string[];
}

export interface CaptionVariant extends GeneratedCaption {
  readonly variantId: string;
  readonly label: string;
  readonly score: CaptionVariantScore;
}

export interface CaptionTemplateRecord {
  readonly id: string;
  readonly version: string;
  readonly label: string;
  readonly mode: CaptionMode;
  readonly voice: CaptionVoice;
  readonly bodyTemplate: string;
  readonly performanceTags: readonly string[];
  readonly deprecated?: boolean;
}

export interface CaptionTemplateVars {
  readonly hook?: string;
  readonly body?: string;
  readonly cta?: string;
  readonly series?: string;
  readonly keywords?: string;
  readonly hashtags?: string;
}

// ---------------------------------------------------------------------------
// Deterministic Utilities (Edge-Safe)
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit hash for deterministic rotation and selection. */
function hashSeed(input: string | number | undefined): number {
  const str = String(input ?? "default-seed");
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function cleanLinesList(lines: readonly string[]): string[] {
  return lines.map((l) => cleanText(l)).filter(Boolean);
}

function normalizeTag(raw: string): string {
  const stripped = raw.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9_]/g, "");
  return stripped;
}

function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function pickRotated<T>(
  items: readonly T[],
  seed: string | number | undefined,
  offset = 0
): T {
  if (items.length === 0) {
    throw new Error("Cannot pick from an empty array.");
  }
  const idx = (hashSeed(seed) + offset) % items.length;
  return items[idx];
}

function estimateSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function ensureSentencePunctuation(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (/[.!?…]$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

// ---------------------------------------------------------------------------
// Mode Registry
// ---------------------------------------------------------------------------

export const CAPTION_MODES: readonly CaptionModeSpec[] = Object.freeze([
  {
    id: "short",
    label: "Short Punchline",
    description: "One-line punchline paired with minimal high-signal hashtags.",
    targetMinChars: 40,
    targetMaxChars: 220,
    recommendedHashtags: { min: 2, max: 5 },
    inputs: ["lines", "templateName", "voice", "topics", "recentHashtags"],
    outputs: ["caption", "hashtags", "hook", "altText", "firstComment", "safety"],
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  },
  {
    id: "long-lore-drop",
    label: "Long Lore Drop",
    description:
      "Full narrative lore breakdown with hook, context, continuity callback, CTA, and tiered hashtags.",
    targetMinChars: 180,
    targetMaxChars: 1400,
    recommendedHashtags: { min: 6, max: 12 },
    inputs: [
      "lines",
      "templateName",
      "voice",
      "series",
      "ctaGoal",
      "topics",
      "recentHashtags",
    ],
    outputs: [
      "caption",
      "hashtags",
      "hook",
      "cta",
      "seriesTag",
      "firstComment",
      "altText",
      "readability",
      "safety",
    ],
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  },
  {
    id: "seo",
    label: "SEO Keyword Mode",
    description:
      "Tasteful natural keyword weaving into caption body and alt text for Instagram search discovery.",
    targetMinChars: 160,
    targetMaxChars: 1200,
    recommendedHashtags: { min: 5, max: 10 },
    inputs: ["lines", "templateName", "keywords", "voice", "topics", "recentHashtags"],
    outputs: [
      "caption",
      "hashtags",
      "hook",
      "cta",
      "firstComment",
      "altText",
      "readability",
      "safety",
    ],
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  },
]);

export function getCaptionModeSpec(mode: CaptionMode): CaptionModeSpec {
  const found = CAPTION_MODES.find((m) => m.id === mode);
  if (!found) {
    throw new Error(`Unknown caption mode: "${mode}".`);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Voice / Tone Presets & Safety Guardrails
// ---------------------------------------------------------------------------

export const GLOBAL_BANNED_PHRASES: readonly string[] = Object.freeze([
  "follow for follow",
  "follow4follow",
  "like for like",
  "like4like",
  "tag 3 friends",
  "tag three friends",
  "comment yes",
  "share to win",
  "dm for promo",
  "check bio for link",
  "guaranteed viral",
  "algorithm hack",
]);

export const VOICE_PRESETS: Readonly<Record<CaptionVoice, VoicePreset>> = Object.freeze({
  deadpan: {
    id: "deadpan",
    label: "Deadpan",
    description: "Dry, understated delivery that treats absurd events like routine paperwork.",
    introPatterns: [
      "Filed without comment because the frame speaks for itself.",
      "Documented as submitted. No further questions will be taken at this time.",
      "A perfectly normal Tuesday unfolding in real time.",
    ],
    bridgePatterns: [
      "For context, this started as a minor observation and escalated on schedule.",
      "The relevant facts have been preserved below for the record.",
    ],
    closingAccent: "Proceed accordingly.",
    punctuationStyle: "minimal",
    bannedPhrases: ["omg", "literally dying", "bestie", "no cap", "screaming crying"],
  },
  chaotic: {
    id: "chaotic",
    label: "Chaotic",
    description: "High-energy group-chat cadence with controlled absurdity.",
    introPatterns: [
      "Nobody asked for this lore drop, yet here we all are.",
      "The timeline handed us this frame and refused to explain itself.",
      "Wake up, new plot twist just entered the group chat uninvited.",
    ],
    bridgePatterns: [
      "And somehow every single frame makes the backstory ten times worse.",
      "We tried to keep the lore contained, and the lore won.",
    ],
    closingAccent: "Zero notes, pure kinetic energy.",
    punctuationStyle: "punchy",
    bannedPhrases: ["per my last email", "herewith", "aforementioned"],
  },
  philosophical: {
    id: "philosophical",
    label: "Philosophical",
    description: "Wry existential reflection on tiny everyday absurdities.",
    introPatterns: [
      "Some moments do not resolve; they simply rearrange how we sit with them.",
      "In hindsight, every quiet choice leaves a footprint in the timeline.",
      "There is a strange symmetry between what we plan and what actually happens.",
    ],
    bridgePatterns: [
      "Look closely at the subtext and you can trace the entire arc of modern expectation.",
      "It reads like a joke until you recognize the mirror.",
    ],
    closingAccent: "Sit with that for a beat.",
    punctuationStyle: "measured",
    bannedPhrases: ["bro", "yeet", "bruh moment", "lit"],
  },
  archival: {
    id: "archival",
    label: "Archival",
    description: "Museum-curator tone cataloging internet culture like rare artifacts.",
    introPatterns: [
      "Catalog entry verified from the unsolicited lore repository.",
      "Preserved here as a primary source of contemporary timeline behavior.",
      "Recovered artifact requiring minimal restoration and moderate context.",
    ],
    bridgePatterns: [
      "Archival notes indicate this pattern recurs across multiple eras of the feed.",
      "Cross-referencing the caption text yields the following field note.",
    ],
    closingAccent: "End of record.",
    punctuationStyle: "formal",
    bannedPhrases: ["slay", "vibe check", "ratio", "bestie"],
  },
});

export function listVoicePresets(): readonly VoicePreset[] {
  return Object.values(VOICE_PRESETS);
}

export function findBannedPhrases(
  text: string,
  voice?: CaptionVoice
): readonly string[] {
  const lower = text.toLowerCase();
  const candidates = new Set<string>(GLOBAL_BANNED_PHRASES);
  if (voice) {
    for (const phrase of VOICE_PRESETS[voice].bannedPhrases) {
      candidates.add(phrase.toLowerCase());
    }
  }
  const hits: string[] = [];
  for (const phrase of candidates) {
    if (lower.includes(phrase)) {
      hits.push(phrase);
    }
  }
  return Object.freeze(hits);
}

/**
 * Combined safety audit reusing `checkCaptionSafety` (no-personal-names + length)
 * plus banned-phrase, banned-hashtag, and `screenAiPrompt` checks.
 */
export function applyVoiceSanityCheck(
  caption: string,
  options: {
    account?: string;
    mode?: CaptionMode;
    voice?: CaptionVoice;
    hashtags?: readonly string[];
  } = {}
): CaptionSafetyAudit {
  const account = options.account ?? DEFAULT_IG_ACCOUNT;
  const safetyMode: "short" | "long-lore-drop" =
    options.mode === "short" ? "short" : "long-lore-drop";
  const base = checkCaptionSafety(caption, account, safetyMode);
  const bannedPhraseHits = findBannedPhrases(caption, options.voice);

  const inlineTags =
    options.hashtags ??
    Array.from(caption.matchAll(/#([a-zA-Z0-9_]+)/g), (m) => m[1]);
  const tagCheck = checkBannedHashtags(inlineTags);
  const promptCheck = screenAiPrompt(caption);

  const warnings = [...base.warnings];
  if (bannedPhraseHits.length > 0) {
    warnings.push(
      `Banned or off-tone phrase(s) detected: ${bannedPhraseHits.join(", ")}.`
    );
  }
  if (!tagCheck.ok) {
    warnings.push(
      `Banned/risky hashtag(s) detected: ${tagCheck.bannedTags.map((t) => `#${t}`).join(", ")}.`
    );
  }
  if (!promptCheck.ok) {
    warnings.push(promptCheck.reason);
  }

  return {
    ...base,
    ok: base.ok && bannedPhraseHits.length === 0 && tagCheck.ok && promptCheck.ok,
    warnings,
    bannedPhraseHits,
    bannedHashtags: tagCheck.bannedTags,
    promptPolicyOk: promptCheck.ok,
    ...(promptCheck.ok ? {} : { promptPolicyReason: promptCheck.reason }),
  };
}

// ---------------------------------------------------------------------------
// Hashtag Set Library, Banned-Tag Check & Rotation/Anti-Repeat Engine
// ---------------------------------------------------------------------------

export const BANNED_HASHTAGS: ReadonlySet<string> = new Set([
  "follow4follow",
  "f4f",
  "followforfollow",
  "like4like",
  "l4l",
  "likeforlike",
  "sub4sub",
  "instafollow",
  "tagsforlikes",
  "gaintrick",
  "sdv",
  "rtb",
  "spam",
  "bot",
  "dmforpromo",
  "nsfw",
  "adult",
  "cursedcontent",
  "followback",
  "shoutout4shoutout",
  "s4s",
  "likesforlikes",
  "followme",
  "boostpost",
]);

export const HASHTAG_LIBRARY: readonly HashtagEntry[] = Object.freeze([
  // Branded
  { tag: "unsolicitedloredrops", tier: "branded", topics: ["lore", "brand", "memes"] },
  { tag: "unsolicitedlore", tier: "branded", topics: ["lore", "brand", "archive"] },
  { tag: "loredrop", tier: "branded", topics: ["lore", "story", "culture"] },
  { tag: "thelorearchive", tier: "branded", topics: ["lore", "archive", "culture"] },

  // Niche
  { tag: "groupchatreceipts", tier: "niche", topics: ["groupchat", "relatable", "social"] },
  { tag: "chronicallyonlinememes", tier: "niche", topics: ["internet", "culture", "memes"] },
  { tag: "memearchivist", tier: "niche", topics: ["archive", "lore", "memes"] },
  { tag: "canoneventhumor", tier: "niche", topics: ["lore", "relatable", "story"] },
  { tag: "nicheinternetlore", tier: "niche", topics: ["lore", "internet", "culture"] },
  { tag: "deadpanhumor", tier: "niche", topics: ["deadpan", "humor", "work"] },
  { tag: "workplaceabsurdity", tier: "niche", topics: ["work", "office", "relatable"] },
  { tag: "existentialmemes", tier: "niche", topics: ["philosophical", "humor", "life"] },
  { tag: "sidequesthumor", tier: "niche", topics: ["lore", "gaming", "life"] },
  { tag: "plotwistenergy", tier: "niche", topics: ["story", "chaotic", "lore"] },

  // Mid
  { tag: "internetculture", tier: "mid", topics: ["internet", "culture", "social"] },
  { tag: "chronicallyonline", tier: "mid", topics: ["internet", "relatable", "memes"] },
  { tag: "originalmemes", tier: "mid", topics: ["memes", "original", "creator"] },
  { tag: "memearchive", tier: "mid", topics: ["archive", "memes", "lore"] },
  { tag: "groupchat", tier: "mid", topics: ["groupchat", "friends", "relatable"] },
  { tag: "dailyhumor", tier: "mid", topics: ["humor", "daily", "memes"] },
  { tag: "relatablehumor", tier: "mid", topics: ["relatable", "humor", "life"] },
  { tag: "comedygold", tier: "mid", topics: ["humor", "funny", "memes"] },
  { tag: "corporatehumor", tier: "mid", topics: ["work", "office", "relatable"] },
  { tag: "dryhumor", tier: "mid", topics: ["deadpan", "humor", "memes"] },

  // Broad
  { tag: "memes", tier: "broad", topics: ["memes", "humor", "funny"] },
  { tag: "relatable", tier: "broad", topics: ["relatable", "life", "humor"] },
  { tag: "funny", tier: "broad", topics: ["funny", "humor", "memes"] },
  { tag: "humor", tier: "broad", topics: ["humor", "comedy", "memes"] },
  { tag: "meme", tier: "broad", topics: ["memes", "funny", "viral"] },
  { tag: "comedy", tier: "broad", topics: ["comedy", "humor", "funny"] },
]);

export function checkBannedHashtags(tags: readonly string[]): BannedHashtagCheckResult {
  const cleanTags: string[] = [];
  const bannedTags: string[] = [];
  const seenClean = new Set<string>();
  const seenBanned = new Set<string>();

  for (const raw of tags) {
    const normalized = normalizeTag(raw);
    if (!normalized) continue;
    if (BANNED_HASHTAGS.has(normalized)) {
      if (!seenBanned.has(normalized)) {
        seenBanned.add(normalized);
        bannedTags.push(normalized);
      }
    } else if (!seenClean.has(normalized)) {
      seenClean.add(normalized);
      cleanTags.push(normalized);
    }
  }

  return {
    ok: bannedTags.length === 0,
    cleanTags: Object.freeze(cleanTags),
    bannedTags: Object.freeze(bannedTags),
  };
}

const DEFAULT_TIER_TARGETS: Readonly<Record<HashtagTier, number>> = {
  branded: 1,
  niche: 3,
  mid: 3,
  broad: 2,
};

/**
 * Selects hashtags across tiers while rotating deterministically, avoiding
 * recently used tags, and stripping any banned hashtags.
 */
export function selectHashtags(
  options: HashtagSelectionOptions = {}
): HashtagSelectionResult {
  const maxTags = Math.min(Math.max(1, options.maxTags ?? 10), IG_MAX_HASHTAGS);
  const recentSet = new Set((options.recentTags ?? []).map(normalizeTag).filter(Boolean));
  const topicSet = new Set((options.topics ?? []).map((t) => t.toLowerCase().trim()).filter(Boolean));
  const targets: Record<HashtagTier, number> = {
    branded: options.tierTargets?.branded ?? DEFAULT_TIER_TARGETS.branded,
    niche: options.tierTargets?.niche ?? DEFAULT_TIER_TARGETS.niche,
    mid: options.tierTargets?.mid ?? DEFAULT_TIER_TARGETS.mid,
    broad: options.tierTargets?.broad ?? DEFAULT_TIER_TARGETS.broad,
  };

  const skippedBanned: string[] = [];
  const avoidedRepeats: string[] = [];
  const selected: string[] = [];
  const selectedSet = new Set<string>();
  const byTier: Record<HashtagTier, string[]> = {
    branded: [],
    niche: [],
    mid: [],
    broad: [],
  };

  const pushTag = (tag: string, tier: HashtagTier): boolean => {
    if (selected.length >= maxTags) return false;
    if (selectedSet.has(tag)) return false;
    selected.push(tag);
    selectedSet.add(tag);
    byTier[tier].push(tag);
    return true;
  };

  // Validate and prioritize caller-supplied custom tags first.
  if (options.customTags && options.customTags.length > 0) {
    const customCheck = checkBannedHashtags(options.customTags);
    skippedBanned.push(...customCheck.bannedTags);
    for (const tag of customCheck.cleanTags) {
      if (recentSet.has(tag)) {
        avoidedRepeats.push(tag);
        continue;
      }
      pushTag(tag, "niche");
    }
  }

  const tiers: readonly HashtagTier[] = ["branded", "niche", "mid", "broad"];
  const seedBase = hashSeed(options.seed);

  for (const tier of tiers) {
    const want = targets[tier];
    if (want <= 0 || selected.length >= maxTags) continue;

    const pool = HASHTAG_LIBRARY.filter((e) => e.tier === tier);
    // Score by topic match, then rotate deterministically within equal scores.
    const rotated = pool
      .map((entry, idx) => {
        const topicScore =
          topicSet.size === 0
            ? 0
            : entry.topics.reduce((acc, t) => acc + (topicSet.has(t) ? 1 : 0), 0);
        const orderKey = (seedBase + idx * 31 + tier.length * 17) % 1000;
        return { entry, topicScore, orderKey };
      })
      .sort((a, b) => b.topicScore - a.topicScore || a.orderKey - b.orderKey)
      .map((item) => item.entry.tag);

    const fresh = rotated.filter((t) => {
      if (recentSet.has(t)) {
        if (!avoidedRepeats.includes(t)) avoidedRepeats.push(t);
        return false;
      }
      return true;
    });

    // Prefer fresh tags; only fall back to recent tags if pool is exhausted.
    const ordered = [...fresh, ...rotated.filter((t) => recentSet.has(t))];
    let added = 0;
    for (const tag of ordered) {
      if (added >= want || selected.length >= maxTags) break;
      if (BANNED_HASHTAGS.has(tag)) {
        if (!skippedBanned.includes(tag)) skippedBanned.push(tag);
        continue;
      }
      if (pushTag(tag, tier)) {
        added++;
      }
    }
  }

  return {
    tags: Object.freeze(selected),
    formatted: selected.map((t) => `#${t}`).join(" "),
    byTier: Object.freeze({
      branded: Object.freeze(byTier.branded),
      niche: Object.freeze(byTier.niche),
      mid: Object.freeze(byTier.mid),
      broad: Object.freeze(byTier.broad),
    }),
    skippedBanned: Object.freeze(skippedBanned),
    avoidedRepeats: Object.freeze(avoidedRepeats),
  };
}

// ---------------------------------------------------------------------------
// Rotating Policy-Safe CTA Library
// ---------------------------------------------------------------------------

export const CTA_LIBRARY: readonly CtaEntry[] = Object.freeze([
  // Save
  {
    id: "save-receipts",
    goal: "save",
    text: "Save this for the next time the group chat needs receipts without an essay.",
    toneHint: "chaotic",
    policySafe: true,
  },
  {
    id: "save-archive",
    goal: "save",
    text: "Bookmark this entry for future reference when the situation inevitably repeats.",
    toneHint: "archival",
    policySafe: true,
  },
  {
    id: "save-quiet",
    goal: "save",
    text: "Keep this on file for a future Tuesday.",
    toneHint: "deadpan",
    policySafe: true,
  },
  // Share
  {
    id: "share-groupchat",
    goal: "share",
    text: "Send this to the one person who already knows which part is about them.",
    toneHint: "any",
    policySafe: true,
  },
  {
    id: "share-context",
    goal: "share",
    text: "Pass it along to anyone still piecing together the backstory.",
    toneHint: "deadpan",
    policySafe: true,
  },
  {
    id: "share-mirror",
    goal: "share",
    text: "Share with someone who appreciates quiet honesty disguised as a meme.",
    toneHint: "philosophical",
    policySafe: true,
  },
  // Comment
  {
    id: "comment-verdict",
    goal: "comment",
    text: "Drop your verdict below — canon event or pure coincidence?",
    toneHint: "chaotic",
    policySafe: true,
  },
  {
    id: "comment-fieldnote",
    goal: "comment",
    text: "Add your field notes in the comments if you witnessed this firsthand.",
    toneHint: "archival",
    policySafe: true,
  },
  {
    id: "comment-perspective",
    goal: "comment",
    text: "Which side of this line feels most accurate right now?",
    toneHint: "philosophical",
    policySafe: true,
  },
  // Follow
  {
    id: "follow-drops",
    goal: "follow",
    text: "Follow for more documented lore drops pulled straight from the timeline.",
    toneHint: "archival",
    policySafe: true,
  },
  {
    id: "follow-quiet",
    goal: "follow",
    text: "Stick around if you prefer your timeline with footnotes.",
    toneHint: "deadpan",
    policySafe: true,
  },
  {
    id: "follow-series",
    goal: "follow",
    text: "Follow along — the archive updates whenever reality gets weird again.",
    toneHint: "any",
    policySafe: true,
  },
]);

export function pickCta(options: CtaPickOptions): CtaEntry {
  const recentSet = new Set(options.recentIds ?? []);
  const byGoal = CTA_LIBRARY.filter((c) => c.goal === options.goal);
  const matchingTone = options.voice
    ? byGoal.filter((c) => c.toneHint === options.voice || c.toneHint === "any")
    : byGoal;
  const basePool = matchingTone.length > 0 ? matchingTone : byGoal;
  const freshPool = basePool.filter((c) => !recentSet.has(c.id));
  const pool = freshPool.length > 0 ? freshPool : basePool;
  return pickRotated(pool, options.seed);
}

// ---------------------------------------------------------------------------
// Series Numbering & Continuity Tracker
// ---------------------------------------------------------------------------

export function createSeriesState(
  seriesName: string,
  options: { prefix?: string; startNumber?: number; arc?: string } = {}
): SeriesState {
  const trimmedName = cleanText(seriesName) || "Lore Drop";
  const prefix = cleanText(options.prefix ?? trimmedName) || "Lore Drop";
  const lastNumber = Math.max(0, Math.floor((options.startNumber ?? 1) - 1));
  return Object.freeze({
    seriesName: trimmedName,
    prefix,
    lastNumber,
    ...(options.arc ? { arc: cleanText(options.arc) } : {}),
    callbacks: Object.freeze([]),
  });
}

export function formatSeriesTag(
  prefix: string,
  episodeNumber: number,
  width = 3
): string {
  const num = Math.max(1, Math.floor(episodeNumber));
  const padded = String(num).padStart(width, "0");
  return `${cleanText(prefix) || "Lore Drop"} #${padded}`;
}

export function advanceSeries(
  state: SeriesState,
  entry: { summary: string; arc?: string }
): SeriesAdvanceResult {
  const episodeNumber = state.lastNumber + 1;
  const seriesTag = formatSeriesTag(state.prefix, episodeNumber);
  const previous = state.callbacks[state.callbacks.length - 1];
  const arc = entry.arc ? cleanText(entry.arc) : state.arc;

  let callbackLine: string | null = null;
  if (previous) {
    const arcNote =
      arc && previous.arc === arc ? ` (continuing the ${arc} arc)` : "";
    callbackLine = `Previously in ${previous.tag}${arcNote}: ${ensureSentencePunctuation(
      previous.summary
    )}`;
  }

  const nextCallback: SeriesCallback = {
    number: episodeNumber,
    tag: seriesTag,
    summary: cleanText(entry.summary) || "Another frame entered the archive.",
    ...(arc ? { arc } : {}),
  };

  const nextState: SeriesState = Object.freeze({
    ...state,
    lastNumber: episodeNumber,
    ...(arc ? { arc } : {}),
    callbacks: Object.freeze([...state.callbacks.slice(-9), nextCallback]),
  });

  return {
    state: nextState,
    episodeNumber,
    seriesTag,
    callbackLine,
  };
}

// ---------------------------------------------------------------------------
// Hook Generator & Deterministic Scorer
// ---------------------------------------------------------------------------

const FILLER_PREFIXES = ["so basically", "just wanted to say", "hey guys", "okay so"];

export function scoreHook(
  text: string,
  kind: HookKind = "first-line",
  account: string = DEFAULT_IG_ACCOUNT
): HookCandidate {
  const cleaned = cleanText(text);
  const reasons: string[] = [];
  let score = 50;

  if (!cleaned) {
    return { text: "", kind, score: 0, reasons: ["Empty hook text."] };
  }

  const len = cleaned.length;
  const minIdeal = kind === "on-image" ? 18 : 30;
  const maxIdeal = kind === "on-image" ? 65 : 110;

  if (len >= minIdeal && len <= maxIdeal) {
    score += 18;
    reasons.push(`Ideal ${kind} length (${len} chars).`);
  } else if (len < minIdeal) {
    score -= 8;
    reasons.push(`Short for ${kind} hook (${len} chars).`);
  } else {
    score -= Math.min(20, Math.round((len - maxIdeal) / 6));
    reasons.push(`Longer than ideal ${kind} hook (${len} chars).`);
  }

  if (/[?!:]/.test(cleaned) || /\b(lore|canon|truth|nobody|actually|plot twist|record|evidence)\b/i.test(cleaned)) {
    score += 14;
    reasons.push("Contains curiosity or tension trigger.");
  }

  const lower = cleaned.toLowerCase();
  if (FILLER_PREFIXES.some((p) => lower.startsWith(p))) {
    score -= 15;
    reasons.push("Starts with weak filler phrase.");
  }

  if (/\d/.test(cleaned)) {
    score += 8;
    reasons.push("Includes concrete number/specificity.");
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 4 && words.length <= 16) {
    score += 10;
    reasons.push("Tight, scannable word count.");
  }

  const safety = checkCaptionSafety(cleaned, account, "short");
  if (!safety.ok) {
    score -= 35;
    reasons.push("Flagged by caption safety check.");
  }
  const bannedHits = findBannedPhrases(cleaned);
  if (bannedHits.length > 0) {
    score -= 25;
    reasons.push("Contains banned engagement-bait phrase.");
  }

  const clamped = Math.max(0, Math.min(100, score));
  return { text: cleaned, kind, score: clamped, reasons: Object.freeze(reasons) };
}

export function generateHooks(input: {
  lines: readonly string[];
  templateName: string;
  voice?: CaptionVoice;
  account?: string;
  seriesTag?: string | null;
}): readonly HookCandidate[] {
  const cleanLines = cleanLinesList(input.lines);
  const core = cleanLines[0] || `What the ${input.templateName} frame refuses to admit`;
  const account = input.account ?? DEFAULT_IG_ACCOUNT;
  const prefix = input.seriesTag ? `${input.seriesTag}: ` : "";

  const firstLineCandidates = uniqueStrings([
    `${prefix}${ensureSentencePunctuation(core)}`,
    `${prefix}Nobody briefed us on this ${input.templateName.toLowerCase()} outcome.`,
    `${prefix}The real lore behind "${core}" started way earlier than expected.`,
    `Quick question: at what point did "${core}" become a canon event?`,
  ]);

  const onImageCandidates = uniqueStrings([
    core.slice(0, 62),
    `When the lore writes itself`,
    `${input.templateName}: unedited`,
    `Plot twist nobody requested`,
  ]);

  const scored: HookCandidate[] = [
    ...firstLineCandidates.map((t) => scoreHook(t, "first-line", account)),
    ...onImageCandidates.map((t) => scoreHook(t, "on-image", account)),
  ];

  return Object.freeze(scored.sort((a, b) => b.score - a.score));
}

// ---------------------------------------------------------------------------
// Alt Text Generator (Accessible, Natural Keywords, <= 125–250 chars)
// ---------------------------------------------------------------------------

export function generateAltText(input: AltTextInput): AltTextResult {
  const maxChars = Math.min(Math.max(80, input.maxChars ?? ALT_TEXT_MAX_RECOMMENDED), 500);
  const cleanLines = cleanLinesList(input.lines);
  const templateLabel = cleanText(input.templateName) || "meme";
  const subject = input.visualSubject
    ? cleanText(input.visualSubject)
    : `${templateLabel} meme format`;

  const quotePart =
    cleanLines.length > 0
      ? `reading "${cleanLines.slice(0, 2).join(" / ")}"`
      : "with minimal overlay text";

  const keywords = uniqueStrings(
    (input.keywords ?? []).map((k) => cleanText(k).toLowerCase()).filter(Boolean)
  );
  const keywordsUsed: string[] = [];

  let altText = `Graphic using the ${subject}, ${quotePart}.`;

  // Naturally weave up to 2–3 keywords that aren't already present and fit within maxChars.
  const remainingKeywords = keywords.filter((kw) => !altText.toLowerCase().includes(kw));
  if (remainingKeywords.length > 0) {
    const candidateSuffix = ` Themes include ${remainingKeywords.slice(0, 3).join(", ")}.`;
    if (altText.length + candidateSuffix.length <= maxChars) {
      altText += candidateSuffix;
      keywordsUsed.push(...remainingKeywords.slice(0, 3));
    } else {
      for (const kw of remainingKeywords.slice(0, 3)) {
        const addition =
          keywordsUsed.length === 0 ? ` Topic: ${kw}.` : ` Also ${kw}.`;
        if (altText.length + addition.length <= maxChars) {
          altText += addition;
          keywordsUsed.push(kw);
        }
      }
    }
  }

  // Record any keywords that appeared naturally in the base description.
  for (const kw of keywords) {
    if (!keywordsUsed.includes(kw) && altText.toLowerCase().includes(kw)) {
      keywordsUsed.push(kw);
    }
  }

  // Pad gently toward recommended accessibility floor (125 chars) when space allows.
  const paddingPhrases = [
    " High-contrast white caption text laid over an illustrated layout.",
    " Designed for easy reading in a mobile feed.",
  ];
  for (const pad of paddingPhrases) {
    if (altText.length >= ALT_TEXT_MIN_RECOMMENDED) break;
    if (altText.length + pad.length <= maxChars) {
      altText += pad;
    }
  }

  if (altText.length > maxChars) {
    altText = `${altText.slice(0, maxChars - 3).trimEnd()}...`;
  }

  return {
    altText,
    characterCount: altText.length,
    withinRecommendedRange:
      altText.length >= ALT_TEXT_MIN_RECOMMENDED &&
      altText.length <= ALT_TEXT_MAX_RECOMMENDED,
    keywordsUsed: Object.freeze(keywordsUsed),
  };
}

// ---------------------------------------------------------------------------
// First-Comment Generator
// ---------------------------------------------------------------------------

export function generateFirstComment(input: {
  strategy?: FirstCommentStrategy;
  hashtags?: readonly string[];
  lines?: readonly string[];
  cta?: CtaEntry;
  seriesTag?: string | null;
  account?: string;
}): string {
  const strategy = input.strategy ?? "combined";
  const tags = (input.hashtags ?? []).map((t) => `#${normalizeTag(t)}`).filter((t) => t.length > 1);
  const lines = cleanLinesList(input.lines ?? []);
  const loreLine =
    lines.length > 2
      ? `Bonus footnote: "${lines.slice(2).join(" / ")}"`
      : "Archival footnote: half the lore never even made it onto the canvas.";
  const prefix = input.seriesTag ? `[${input.seriesTag}] ` : "";
  const ctaText = input.cta?.text ?? "Add your own footnote below.";

  const parts: string[] = [];
  if (strategy === "hashtag-parking") {
    parts.push(tags.join(" "));
  } else if (strategy === "lore-continuation") {
    parts.push(`${prefix}${loreLine}`);
  } else if (strategy === "cta") {
    parts.push(`${prefix}${ctaText}`);
  } else {
    parts.push(`${prefix}${loreLine}`);
    parts.push(ctaText);
    if (tags.length > 0) {
      parts.push("");
      parts.push(tags.join(" "));
    }
  }

  return parts.join("\n").trim();
}

// ---------------------------------------------------------------------------
// Readability Checks (Flesch-like Simplicity / Line Length)
// ---------------------------------------------------------------------------

export function computeReadability(caption: string): ReadabilityMetrics {
  const stripped = caption
    .replace(/#[a-zA-Z0-9_]+/g, "")
    .replace(/[→—–]/g, " ")
    .trim();

  const nonEmptyLines = caption
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lineCount = nonEmptyLines.length;
  const lineLengths = nonEmptyLines.map((l) => l.length);
  const avgLineLength =
    lineCount > 0
      ? Math.round(lineLengths.reduce((a, b) => a + b, 0) / lineCount)
      : 0;
  const maxLineLength = lineCount > 0 ? Math.max(...lineLengths) : 0;

  const words = stripped.match(/[a-zA-Z0-9']+/g) ?? [];
  const wordCount = words.length;
  const sentences = stripped
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const syllables = words.reduce((acc, w) => acc + estimateSyllables(w), 0);

  const avgWordsPerSentence =
    wordCount > 0 ? Number((wordCount / sentenceCount).toFixed(1)) : 0;
  const avgSyllablesPerWord = wordCount > 0 ? syllables / wordCount : 1;

  // Flesch Reading Ease approximation, clamped 0..100.
  const rawEase = 206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord;
  const fleschEase =
    wordCount === 0 ? 0 : Math.max(0, Math.min(100, Math.round(rawEase)));

  // Flesch-Kincaid grade approximation, clamped 0..18.
  const rawGrade = 0.39 * avgWordsPerSentence + 11.8 * avgSyllablesPerWord - 15.59;
  const gradeLevel =
    wordCount === 0 ? 0 : Math.max(0, Math.min(18, Number(rawGrade.toFixed(1))));

  // Composite readability score penalizing walls of text (> 220 char lines).
  let readabilityScore = fleschEase;
  if (maxLineLength > 260) {
    readabilityScore -= 15;
  } else if (maxLineLength > 180) {
    readabilityScore -= 6;
  }
  if (lineCount >= 2 && lineCount <= 12) {
    readabilityScore += 6;
  }
  readabilityScore = Math.max(0, Math.min(100, Math.round(readabilityScore)));

  return {
    wordCount,
    sentenceCount,
    lineCount,
    avgWordsPerSentence,
    avgLineLength,
    maxLineLength,
    fleschEase,
    gradeLevel,
    readabilityScore,
  };
}

// ---------------------------------------------------------------------------
// Core Generators (Short, Long Lore Drop, SEO) & Dispatcher
// ---------------------------------------------------------------------------

function weaveKeywordsTastefully(
  keywords: readonly string[],
  existingText: string,
  maxKeywords = 3
): { sentence: string; used: readonly string[] } {
  const cleanKeywords = uniqueStrings(
    keywords.map((k) => cleanText(k).toLowerCase()).filter(Boolean)
  );
  const lower = existingText.toLowerCase();
  const missing = cleanKeywords.filter((kw) => !lower.includes(kw)).slice(0, maxKeywords);
  if (missing.length === 0) {
    return { sentence: "", used: Object.freeze([]) };
  }
  if (missing.length === 1) {
    return {
      sentence: `Filed under ${missing[0]} for anyone searching the archive later.`,
      used: Object.freeze(missing),
    };
  }
  const head = missing.slice(0, -1).join(", ");
  const last = missing[missing.length - 1];
  return {
    sentence: `If you found this via ${head} or ${last}, consider this part of the canonical record.`,
    used: Object.freeze(missing),
  };
}

export function generateShortCaption(
  input: Omit<CaptionInput, "mode">
): GeneratedCaption {
  const voice: CaptionVoice = input.voice ?? "deadpan";
  const account = input.account ?? DEFAULT_IG_ACCOUNT;
  const cleanLines = cleanLinesList(input.lines);
  const punchline = ensureSentencePunctuation(
    cleanLines.length > 0
      ? cleanLines.slice(0, 2).join(" — ")
      : `Another day, another ${input.templateName.toLowerCase()} situation`
  );

  const hashtags = selectHashtags({
    topics: [...(input.topics ?? []), voice, "memes"],
    recentTags: input.recentHashtags,
    customTags: input.customHashtags,
    tierTargets: { branded: 1, niche: 1, mid: 1, broad: 1 },
    maxTags: 4,
    seed: input.seed ?? punchline,
  });

  const cta = pickCta({
    goal: input.ctaGoal ?? "share",
    voice,
    recentIds: input.recentCtaIds,
    seed: input.seed ?? punchline,
  });

  const captionParts = [punchline];
  if (!input.parkHashtagsInFirstComment && hashtags.formatted) {
    captionParts.push("", hashtags.formatted);
  }
  const caption = captionParts.join("\n").trim();

  const hook = scoreHook(punchline, "first-line", account);
  const altText = generateAltText({
    templateName: input.templateName,
    lines: cleanLines,
    keywords: input.keywords ?? input.topics,
    visualSubject: input.visualSubject,
  });
  const firstComment = generateFirstComment({
    strategy: input.parkHashtagsInFirstComment
      ? "hashtag-parking"
      : (input.firstCommentStrategy ?? "cta"),
    hashtags: hashtags.tags,
    lines: cleanLines,
    cta,
    account,
  });
  const readability = computeReadability(caption);
  const safety = applyVoiceSanityCheck(caption, {
    account,
    mode: "short",
    voice,
    hashtags: hashtags.tags,
  });

  return {
    mode: "short",
    voice,
    account,
    caption,
    hook,
    cta,
    hashtags,
    firstComment,
    altText,
    seriesTag: null,
    callbackLine: null,
    readability,
    safety,
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  };
}

export function generateLongLoreDropCaption(
  input: Omit<CaptionInput, "mode">
): GeneratedCaption {
  const voice: CaptionVoice = input.voice ?? "chaotic";
  const preset = VOICE_PRESETS[voice];
  const account = input.account ?? DEFAULT_IG_ACCOUNT;
  const cleanLines = cleanLinesList(input.lines);

  const seriesResult = input.series
    ? advanceSeries(input.series, {
        summary: input.seriesSummary ?? cleanLines[0] ?? input.templateName,
      })
    : null;
  const seriesTag = seriesResult?.seriesTag ?? null;
  const callbackLine = seriesResult?.callbackLine ?? null;

  const hooks = generateHooks({
    lines: cleanLines,
    templateName: input.templateName,
    voice,
    account,
    seriesTag,
  });
  const bestFirstLineHook =
    hooks.find((h) => h.kind === "first-line") ?? hooks[0];

  const intro = pickRotated(preset.introPatterns, input.seed ?? cleanLines.join("|"));
  const bridge = pickRotated(preset.bridgePatterns, input.seed ?? input.templateName, 1);
  const body =
    cleanLines.length > 1
      ? cleanLines.slice(1).join(" / ")
      : "The timeline demanded an explanation and the archives did not disappoint.";

  const cta = pickCta({
    goal: input.ctaGoal ?? "save",
    voice,
    recentIds: input.recentCtaIds,
    seed: input.seed ?? cleanLines.join("|"),
  });

  const hashtags = selectHashtags({
    topics: [...(input.topics ?? []), voice, "lore"],
    recentTags: input.recentHashtags,
    customTags: input.customHashtags,
    tierTargets: { branded: 1, niche: 3, mid: 3, broad: 2 },
    maxTags: 10,
    seed: input.seed ?? cleanLines.join("|"),
  });

  // Leverage existing deterministic builder as structural fallback when no lines are provided.
  let caption: string;
  if (cleanLines.length === 0 && !seriesTag) {
    caption = buildAlgorithmLoreCaption([], input.templateName);
  } else {
    const blocks: string[] = [bestFirstLineHook.text, "", intro, ""];
    if (callbackLine) {
      blocks.push(callbackLine, "");
    }
    blocks.push(bridge, `→ ${body}`, "", `${cta.text} ${preset.closingAccent}`);
    if (!input.parkHashtagsInFirstComment && hashtags.formatted) {
      blocks.push("", hashtags.formatted);
    }
    caption = blocks.join("\n").trim();
  }

  const altText = generateAltText({
    templateName: input.templateName,
    lines: cleanLines,
    keywords: input.keywords ?? input.topics,
    visualSubject: input.visualSubject,
  });
  const firstComment = generateFirstComment({
    strategy: input.parkHashtagsInFirstComment
      ? "combined"
      : (input.firstCommentStrategy ?? "lore-continuation"),
    hashtags: hashtags.tags,
    lines: cleanLines,
    cta,
    seriesTag,
    account,
  });
  const readability = computeReadability(caption);
  const safety = applyVoiceSanityCheck(caption, {
    account,
    mode: "long-lore-drop",
    voice,
    hashtags: hashtags.tags,
  });

  return {
    mode: "long-lore-drop",
    voice,
    account,
    caption,
    hook: bestFirstLineHook,
    cta,
    hashtags,
    firstComment,
    altText,
    seriesTag,
    callbackLine,
    readability,
    safety,
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  };
}

export function generateSeoCaption(
  input: Omit<CaptionInput, "mode">
): GeneratedCaption {
  const voice: CaptionVoice = input.voice ?? "archival";
  const preset = VOICE_PRESETS[voice];
  const account = input.account ?? DEFAULT_IG_ACCOUNT;
  const cleanLines = cleanLinesList(input.lines);
  const keywords = uniqueStrings([
    ...(input.keywords ?? []),
    ...(input.topics ?? []),
    "internet culture",
    "original memes",
  ]);

  const hookText = ensureSentencePunctuation(
    cleanLines[0] || `Breaking down the ${input.templateName.toLowerCase()} meme format`
  );
  const body =
    cleanLines.length > 1
      ? cleanLines.slice(1).join(" / ")
      : `A classic ${input.templateName.toLowerCase()} observation preserved for the timeline.`;

  const intro = pickRotated(preset.introPatterns, input.seed ?? hookText);
  const baseNarrative = `${hookText}\n\n${intro}\n\n→ ${body}`;
  const woven = weaveKeywordsTastefully(keywords, baseNarrative, 3);

  const cta = pickCta({
    goal: input.ctaGoal ?? "comment",
    voice,
    recentIds: input.recentCtaIds,
    seed: input.seed ?? hookText,
  });

  const hashtags = selectHashtags({
    topics: [...keywords, voice],
    recentTags: input.recentHashtags,
    customTags: input.customHashtags,
    tierTargets: { branded: 1, niche: 2, mid: 3, broad: 2 },
    maxTags: 8,
    seed: input.seed ?? hookText,
  });

  const blocks = [baseNarrative];
  if (woven.sentence) {
    blocks.push("", woven.sentence);
  }
  blocks.push("", cta.text);
  if (!input.parkHashtagsInFirstComment && hashtags.formatted) {
    blocks.push("", hashtags.formatted);
  }
  const caption = blocks.join("\n").trim();

  const hook = scoreHook(hookText, "first-line", account);
  const altText = generateAltText({
    templateName: input.templateName,
    lines: cleanLines,
    keywords,
    visualSubject: input.visualSubject,
  });
  const firstComment = generateFirstComment({
    strategy: input.parkHashtagsInFirstComment
      ? "hashtag-parking"
      : (input.firstCommentStrategy ?? "cta"),
    hashtags: hashtags.tags,
    lines: cleanLines,
    cta,
    account,
  });
  const readability = computeReadability(caption);
  const safety = applyVoiceSanityCheck(caption, {
    account,
    mode: "seo",
    voice,
    hashtags: hashtags.tags,
  });

  return {
    mode: "seo",
    voice,
    account,
    caption,
    hook,
    cta,
    hashtags,
    firstComment,
    altText,
    seriesTag: null,
    callbackLine: null,
    readability,
    safety,
    provenance: CAPTION_ENGINE_PROVENANCE,
    estimatedCostUsd: CAPTION_ENGINE_COST_USD,
  };
}

export function generateCaption(input: CaptionInput): GeneratedCaption {
  const mode: CaptionMode = input.mode ?? "long-lore-drop";
  if (mode === "short") return generateShortCaption(input);
  if (mode === "seo") return generateSeoCaption(input);
  return generateLongLoreDropCaption(input);
}

// ---------------------------------------------------------------------------
// A/B Variant Generator & Scorer
// ---------------------------------------------------------------------------

export function scoreCaptionVariant(
  generated: GeneratedCaption,
  keywords: readonly string[] = []
): CaptionVariantScore {
  const spec = getCaptionModeSpec(generated.mode);
  const len = generated.caption.length;
  const reasons: string[] = [];

  // Length fit (0..100)
  let lengthScore = 100;
  if (len < spec.targetMinChars) {
    lengthScore = Math.max(
      20,
      Math.round((len / Math.max(1, spec.targetMinChars)) * 100)
    );
    reasons.push(`Below ${generated.mode} target length (${len}/${spec.targetMinChars}).`);
  } else if (len > spec.targetMaxChars) {
    const over = len - spec.targetMaxChars;
    lengthScore = Math.max(20, 100 - Math.round(over / 10));
    reasons.push(`Above ${generated.mode} target length (${len}/${spec.targetMaxChars}).`);
  } else {
    reasons.push(`Within ${generated.mode} target length.`);
  }

  // Keyword coverage (0..100)
  const cleanKeywords = uniqueStrings(keywords.map((k) => k.toLowerCase()));
  let keywordScore = 80;
  if (cleanKeywords.length > 0) {
    const lowerCaption = generated.caption.toLowerCase();
    const matched = cleanKeywords.filter((kw) => lowerCaption.includes(kw)).length;
    keywordScore = Math.round((matched / cleanKeywords.length) * 100);
    reasons.push(`Matched ${matched}/${cleanKeywords.length} keyword(s).`);
  }

  const hookScore = generated.hook.score;
  const readabilityScore = generated.readability.readabilityScore;
  const safetyScore = generated.safety.ok ? 100 : Math.max(0, 100 - generated.safety.warnings.length * 30);
  const ctaScore = generated.caption.includes(generated.cta.text) || generated.firstComment.includes(generated.cta.text) ? 100 : 50;

  if (!generated.safety.ok) {
    reasons.push("Safety audit reported issues.");
  }

  const weighted =
    hookScore * 0.25 +
    readabilityScore * 0.2 +
    lengthScore * 0.15 +
    keywordScore * 0.15 +
    safetyScore * 0.15 +
    ctaScore * 0.1;

  return {
    totalScore: Math.max(0, Math.min(100, Math.round(weighted))),
    hookScore,
    readabilityScore,
    lengthScore,
    keywordScore,
    safetyScore,
    ctaScore,
    reasons: Object.freeze(reasons),
  };
}

export function generateCaptionVariants(
  input: CaptionInput,
  count = 3
): readonly CaptionVariant[] {
  const safeCount = Math.min(Math.max(1, Math.floor(count)), 4);
  const voices: readonly CaptionVoice[] = ["chaotic", "deadpan", "philosophical", "archival"];
  const startVoice = input.voice;
  const orderedVoices = startVoice
    ? [startVoice, ...voices.filter((v) => v !== startVoice)]
    : voices;

  const variants: CaptionVariant[] = [];
  for (let i = 0; i < safeCount; i++) {
    const voice = orderedVoices[i % orderedVoices.length];
    const generated = generateCaption({
      ...input,
      voice,
      seed: `${input.seed ?? input.templateName}-v${i + 1}`,
    });
    const score = scoreCaptionVariant(generated, input.keywords ?? input.topics);
    variants.push({
      ...generated,
      variantId: `variant-${String.fromCharCode(65 + i).toLowerCase()}`,
      label: `Variant ${String.fromCharCode(65 + i)} (${VOICE_PRESETS[voice].label})`,
      score,
    });
  }

  return Object.freeze(variants.sort((a, b) => b.score.totalScore - a.score.totalScore));
}

// ---------------------------------------------------------------------------
// Versioned Caption Template / Copypasta Library
// ---------------------------------------------------------------------------

export const CAPTION_TEMPLATES: readonly CaptionTemplateRecord[] = Object.freeze([
  {
    id: "lore-drop-standard",
    version: "1.2.0",
    label: "Lore Drop Standard",
    mode: "long-lore-drop",
    voice: "chaotic",
    bodyTemplate: "{{series}}\n{{hook}}\n\n→ {{body}}\n\n{{cta}}\n\n{{hashtags}}",
    performanceTags: ["high-save-rate", "evergreen", "lore-core"],
  },
  {
    id: "lore-drop-standard",
    version: "1.1.0",
    label: "Lore Drop Standard (Legacy)",
    mode: "long-lore-drop",
    voice: "chaotic",
    bodyTemplate: "{{hook}}\n\n{{body}}\n\n{{hashtags}}",
    performanceTags: ["legacy"],
    deprecated: true,
  },
  {
    id: "deadpan-oneliner",
    version: "1.0.0",
    label: "Deadpan One-Liner",
    mode: "short",
    voice: "deadpan",
    bodyTemplate: "{{hook}}\n\n{{hashtags}}",
    performanceTags: ["high-share-rate", "fast-read"],
  },
  {
    id: "archival-catalog",
    version: "2.0.0",
    label: "Archival Catalog Entry",
    mode: "seo",
    voice: "archival",
    bodyTemplate:
      "ARCHIVE ENTRY — {{series}}\n{{hook}}\n\nNotes: {{body}}\nKeywords: {{keywords}}\n\n{{cta}}\n\n{{hashtags}}",
    performanceTags: ["search-friendly", "carousel-friendly", "evergreen"],
  },
  {
    id: "philosophical-mirror",
    version: "1.0.0",
    label: "Philosophical Mirror",
    mode: "long-lore-drop",
    voice: "philosophical",
    bodyTemplate: "{{hook}}\n\n{{body}}\n\n{{cta}}\n\n{{hashtags}}",
    performanceTags: ["comment-friendly", "thoughtful"],
  },
]);

export function listCaptionTemplates(filter?: {
  mode?: CaptionMode;
  voice?: CaptionVoice;
  performanceTag?: string;
  includeDeprecated?: boolean;
}): readonly CaptionTemplateRecord[] {
  return Object.freeze(
    CAPTION_TEMPLATES.filter((t) => {
      if (!filter?.includeDeprecated && t.deprecated) return false;
      if (filter?.mode && t.mode !== filter.mode) return false;
      if (filter?.voice && t.voice !== filter.voice) return false;
      if (
        filter?.performanceTag &&
        !t.performanceTags.includes(filter.performanceTag)
      ) {
        return false;
      }
      return true;
    })
  );
}

export function renderCaptionTemplate(
  templateId: string,
  vars: CaptionTemplateVars,
  version?: string
): { template: CaptionTemplateRecord; rendered: string } {
  const candidates = CAPTION_TEMPLATES.filter((t) => t.id === templateId);
  if (candidates.length === 0) {
    throw new Error(`Unknown caption template: "${templateId}".`);
  }
  const template = version
    ? candidates.find((t) => t.version === version)
    : candidates.find((t) => !t.deprecated) ?? candidates[0];

  if (!template) {
    throw new Error(
      `Caption template "${templateId}" not found for version "${version}".`
    );
  }

  const rendered = template.bodyTemplate
    .replace(/\{\{hook\}\}/g, vars.hook?.trim() ?? "")
    .replace(/\{\{body\}\}/g, vars.body?.trim() ?? "")
    .replace(/\{\{cta\}\}/g, vars.cta?.trim() ?? "")
    .replace(/\{\{series\}\}/g, vars.series?.trim() ?? "")
    .replace(/\{\{keywords\}\}/g, vars.keywords?.trim() ?? "")
    .replace(/\{\{hashtags\}\}/g, vars.hashtags?.trim() ?? "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { template, rendered };
}
