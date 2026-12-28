import { checkCaptionSafety } from "./caption";
import type { CaptionCheckResult } from "./schemas";

/**
 * Batch 47 (`slice-k` Multi-Platform Cross-Post Pipelines):
 * - PRJ-5386: Cross-post destination model & opt-in multi-destination planner
 * - PRJ-5387: YouTube Shorts adapter
 * - PRJ-5388: TikTok adapter (separate authorization gate)
 * - PRJ-5389: X/Twitter thread adapter
 */

export const CROSS_POST_DESTINATIONS = [
  "instagram",
  "x",
  "tiktok",
  "youtube-shorts",
] as const;

export type CrossPostDestination = (typeof CROSS_POST_DESTINATIONS)[number];

export const DEFAULT_LORE_DROPS_ACCOUNT = "@unsolicited.lore.drops";

export const X_MAX_TWEET_CHARS = 280;
export const X_MAX_ALT_TEXT_CHARS = 1000;

export const YOUTUBE_SHORTS_MAX_TITLE_CHARS = 100;
export const YOUTUBE_SHORTS_MAX_DESCRIPTION_CHARS = 5000;
export const YOUTUBE_SHORTS_MAX_TAGS = 15;
export const YOUTUBE_SHORTS_MAX_TAG_CHARS = 100;
export const YOUTUBE_SHORTS_MAX_TOTAL_TAG_CHARS = 500;

export const TIKTOK_MAX_CAPTION_CHARS = 2200;
export const TIKTOK_MAX_HASHTAGS = 10;

export const INSTAGRAM_MAX_CAPTION_CHARS = 2200;

function truncateAtBoundary(text: string, maxChars: number): { value: string; truncated: boolean } {
  const normalized = text.trim();
  if (normalized.length <= maxChars) {
    return { value: normalized, truncated: false };
  }
  if (maxChars <= 0) {
    return { value: "", truncated: normalized.length > 0 };
  }
  if (maxChars <= 3) {
    return { value: normalized.slice(0, maxChars), truncated: true };
  }

  const budget = maxChars - 3;
  const candidate = normalized.slice(0, budget);
  const lastSpace = candidate.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(budget * 0.5) ? candidate.slice(0, lastSpace) : candidate;

  return {
    value: `${cut.trimEnd()}...`,
    truncated: true,
  };
}

function splitLongWord(word: string, maxChars: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < word.length; i += maxChars) {
    chunks.push(word.slice(i, i + maxChars));
  }
  return chunks;
}

function packTextIntoChunks(text: string, maxChars: number): string[] {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim().length > 0) {
      chunks.push(current.trim());
      current = "";
    }
  };

  for (const paragraph of paragraphs) {
    if (!current && paragraph.length <= maxChars) {
      current = paragraph;
      continue;
    }

    const withParagraphBreak = current ? `${current}\n\n${paragraph}` : paragraph;
    if (withParagraphBreak.length <= maxChars) {
      current = withParagraphBreak;
      continue;
    }

    if (current) {
      pushCurrent();
    }

    if (paragraph.length <= maxChars) {
      current = paragraph;
      continue;
    }

    const words = paragraph.split(/\s+/).filter(Boolean);
    for (const word of words) {
      if (word.length > maxChars) {
        pushCurrent();
        const slices = splitLongWord(word, maxChars);
        for (const slice of slices.slice(0, -1)) {
          chunks.push(slice);
        }
        current = slices[slices.length - 1] ?? "";
        continue;
      }

      const next = current ? `${current} ${word}` : word;
      if (next.length <= maxChars) {
        current = next;
      } else {
        pushCurrent();
        current = word;
      }
    }
  }

  pushCurrent();
  return chunks;
}

/**
 * Splits a caption cleanly into thread tweets, each guaranteed `<= maxChars`.
 * When multiple tweets are needed, appends thread numbering (` (1/N)`).
 */
export function splitIntoXThread(caption: string, maxChars = X_MAX_TWEET_CHARS): string[] {
  const trimmed = caption.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  // Iteratively converge on the suffix budget (e.g. " (1/9)" vs " (10/12)").
  let reserve = " (9/9)".length;
  let chunks: string[] = [];

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const budget = Math.max(1, maxChars - reserve);
    chunks = packTextIntoChunks(trimmed, budget);
    const maxSuffixLen = ` (${chunks.length}/${chunks.length})`.length;
    if (maxSuffixLen <= reserve) {
      break;
    }
    reserve = maxSuffixLen;
  }

  if (chunks.length <= 1) {
    return chunks.map((c) => c.slice(0, maxChars));
  }

  const total = chunks.length;
  return chunks.map((chunk, idx) => {
    const suffix = ` (${idx + 1}/${total})`;
    const bodyBudget = Math.max(0, maxChars - suffix.length);
    const body = chunk.length <= bodyBudget ? chunk : chunk.slice(0, bodyBudget).trimEnd();
    return `${body}${suffix}`;
  });
}

export interface AdaptForXInput {
  slug: string;
  caption: string;
  altText?: string;
  account?: string;
}

export interface XThreadAdaptation {
  destination: "x";
  slug: string;
  account: string;
  tweets: string[];
  threadCount: number;
  altText: string;
  altTextTruncated: boolean;
  safety: CaptionCheckResult;
  warnings: string[];
}

export function adaptForX({
  slug,
  caption,
  altText = "",
  account = DEFAULT_LORE_DROPS_ACCOUNT,
}: AdaptForXInput): XThreadAdaptation {
  const warnings: string[] = [];
  const safety = checkCaptionSafety(caption, account, "long-lore-drop");
  const tweets = splitIntoXThread(caption, X_MAX_TWEET_CHARS);
  const adaptedAlt = truncateAtBoundary(altText, X_MAX_ALT_TEXT_CHARS);

  if (adaptedAlt.truncated) {
    warnings.push(
      `Alt text truncated to ${X_MAX_ALT_TEXT_CHARS} characters for X.`
    );
  }
  if (tweets.length > 1) {
    warnings.push(`Caption split into ${tweets.length}-tweet thread (<= ${X_MAX_TWEET_CHARS} chars each).`);
  }
  if (safety.flaggedTerms.length > 0) {
    warnings.push(...safety.warnings.filter((w) => w.includes("Personal/identifying")));
  }

  return {
    destination: "x",
    slug,
    account,
    tweets,
    threadCount: tweets.length,
    altText: adaptedAlt.value,
    altTextTruncated: adaptedAlt.truncated,
    safety,
    warnings,
  };
}

export interface AdaptForYouTubeShortsInput {
  slug: string;
  title: string;
  caption: string;
  tags?: string[];
}

export interface YouTubeShortsAdaptation {
  destination: "youtube-shorts";
  slug: string;
  title: string;
  titleTruncated: boolean;
  description: string;
  descriptionTruncated: boolean;
  tags: string[];
  droppedTags: string[];
  totalTagChars: number;
  warnings: string[];
}

export function adaptForYouTubeShorts({
  slug,
  title,
  caption,
  tags = [],
}: AdaptForYouTubeShortsInput): YouTubeShortsAdaptation {
  const warnings: string[] = [];
  const adaptedTitle = truncateAtBoundary(title, YOUTUBE_SHORTS_MAX_TITLE_CHARS);
  const adaptedDescription = truncateAtBoundary(
    caption,
    YOUTUBE_SHORTS_MAX_DESCRIPTION_CHARS
  );

  if (adaptedTitle.truncated) {
    warnings.push(
      `YouTube Shorts title truncated to ${YOUTUBE_SHORTS_MAX_TITLE_CHARS} characters.`
    );
  }
  if (adaptedDescription.truncated) {
    warnings.push(
      `YouTube Shorts description truncated to ${YOUTUBE_SHORTS_MAX_DESCRIPTION_CHARS} characters.`
    );
  }

  const keptTags: string[] = [];
  const droppedTags: string[] = [];
  const seen = new Set<string>();
  let totalTagChars = 0;

  for (const raw of tags) {
    const cleaned = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ");
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    if (cleaned.length > YOUTUBE_SHORTS_MAX_TAG_CHARS) {
      droppedTags.push(cleaned);
      continue;
    }
    if (keptTags.length >= YOUTUBE_SHORTS_MAX_TAGS) {
      droppedTags.push(cleaned);
      continue;
    }
    if (totalTagChars + cleaned.length > YOUTUBE_SHORTS_MAX_TOTAL_TAG_CHARS) {
      droppedTags.push(cleaned);
      continue;
    }

    keptTags.push(cleaned);
    totalTagChars += cleaned.length;
  }

  if (droppedTags.length > 0) {
    warnings.push(
      `Dropped ${droppedTags.length} tag(s) to satisfy YouTube Shorts tag limits (${YOUTUBE_SHORTS_MAX_TAGS} max tags, ${YOUTUBE_SHORTS_MAX_TOTAL_TAG_CHARS} total chars).`
    );
  }

  return {
    destination: "youtube-shorts",
    slug,
    title: adaptedTitle.value,
    titleTruncated: adaptedTitle.truncated,
    description: adaptedDescription.value,
    descriptionTruncated: adaptedDescription.truncated,
    tags: keptTags,
    droppedTags,
    totalTagChars,
    warnings,
  };
}

function normalizeHashtag(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_]/gu, "");
  if (!cleaned) return null;
  return `#${cleaned.toLowerCase()}`;
}

export interface AdaptForTikTokInput {
  slug: string;
  caption: string;
  hashtags?: string[];
  authorized: boolean;
}

export interface TikTokAdaptation {
  destination: "tiktok";
  slug: string;
  authorized: boolean;
  ready: boolean;
  blockedReason: string | null;
  caption: string;
  captionTruncated: boolean;
  hashtags: string[];
  droppedHashtags: string[];
  warnings: string[];
}

export function adaptForTikTok({
  slug,
  caption,
  hashtags = [],
  authorized,
}: AdaptForTikTokInput): TikTokAdaptation {
  const warnings: string[] = [];
  const keptHashtags: string[] = [];
  const droppedHashtags: string[] = [];
  const seen = new Set<string>();

  for (const raw of hashtags) {
    const normalized = normalizeHashtag(raw);
    if (!normalized) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    if (keptHashtags.length >= TIKTOK_MAX_HASHTAGS) {
      droppedHashtags.push(normalized);
    } else {
      keptHashtags.push(normalized);
    }
  }

  if (droppedHashtags.length > 0) {
    warnings.push(
      `TikTok hashtag limit reached: kept ${TIKTOK_MAX_HASHTAGS}, dropped ${droppedHashtags.length}.`
    );
  }

  const hashtagBlock = keptHashtags.join(" ");
  const separator = hashtagBlock && caption.trim() ? "\n\n" : "";
  const bodyBudget = Math.max(
    0,
    TIKTOK_MAX_CAPTION_CHARS - hashtagBlock.length - separator.length
  );
  const adaptedBody = truncateAtBoundary(caption, bodyBudget);
  const combined =
    hashtagBlock && adaptedBody.value
      ? `${adaptedBody.value}${separator}${hashtagBlock}`
      : adaptedBody.value || hashtagBlock;

  const finalCaption =
    combined.length <= TIKTOK_MAX_CAPTION_CHARS
      ? combined
      : combined.slice(0, TIKTOK_MAX_CAPTION_CHARS);
  const captionTruncated = adaptedBody.truncated || combined.length > TIKTOK_MAX_CAPTION_CHARS;

  if (captionTruncated) {
    warnings.push(
      `TikTok caption truncated to ${TIKTOK_MAX_CAPTION_CHARS} characters.`
    );
  }

  const blockedReason = authorized
    ? null
    : "TikTok requires separate authorization before cross-posting.";
  if (blockedReason) {
    warnings.push(blockedReason);
  }

  return {
    destination: "tiktok",
    slug,
    authorized,
    ready: authorized,
    blockedReason,
    caption: finalCaption,
    captionTruncated,
    hashtags: keptHashtags,
    droppedHashtags,
    warnings,
  };
}

export interface InstagramAdaptation {
  destination: "instagram";
  slug: string;
  account: string;
  caption: string;
  altText: string;
  safety: CaptionCheckResult;
}

export interface CrossPostMemeInput {
  slug: string;
  title?: string;
  caption: string;
  altText?: string;
  account?: string;
  tags?: string[];
  hashtags?: string[];
}

export interface BuildMultiDestinationPlanInput {
  meme: CrossPostMemeInput;
  destinations: CrossPostDestination[];
  authorizedDestinations: CrossPostDestination[];
}

export type CrossPostPlanStatus = "ready" | "skipped" | "blocked";

export type CrossPostAdaptedPayload =
  | InstagramAdaptation
  | XThreadAdaptation
  | YouTubeShortsAdaptation
  | TikTokAdaptation;

export interface CrossPostPlanEntry {
  destination: CrossPostDestination;
  status: CrossPostPlanStatus;
  reason: string | null;
  payload: CrossPostAdaptedPayload | null;
}

export interface MultiDestinationPlan {
  slug: string;
  account: string;
  safety: CaptionCheckResult;
  entries: CrossPostPlanEntry[];
  readyDestinations: CrossPostDestination[];
  skippedDestinations: CrossPostDestination[];
  blockedDestinations: CrossPostDestination[];
}

/**
 * Builds an opt-in multi-destination cross-post plan.
 * - Unauthorized destinations are skipped with an explicit reason.
 * - `@unsolicited.lore.drops` captions run through `checkCaptionSafety`.
 *   Any flagged personal/identifying tokens block publishing to every destination.
 */
export function buildMultiDestinationPlan({
  meme,
  destinations,
  authorizedDestinations,
}: BuildMultiDestinationPlanInput): MultiDestinationPlan {
  const account = meme.account ?? DEFAULT_LORE_DROPS_ACCOUNT;
  const isLoreAccount = account.toLowerCase().includes("unsolicited.lore.drops");
  const safety = checkCaptionSafety(meme.caption, account, "long-lore-drop");
  const authorizedSet = new Set<CrossPostDestination>(authorizedDestinations);

  const uniqueDestinations: CrossPostDestination[] = [];
  for (const dest of destinations) {
    if (!uniqueDestinations.includes(dest)) {
      uniqueDestinations.push(dest);
    }
  }

  const entries: CrossPostPlanEntry[] = [];
  const readyDestinations: CrossPostDestination[] = [];
  const skippedDestinations: CrossPostDestination[] = [];
  const blockedDestinations: CrossPostDestination[] = [];

  for (const destination of uniqueDestinations) {
    if (!authorizedSet.has(destination)) {
      const reason =
        destination === "tiktok"
          ? "TikTok destination skipped: separate authorization required (opt-in only)."
          : `Destination "${destination}" skipped: not authorized (opt-in only).`;
      entries.push({
        destination,
        status: "skipped",
        reason,
        payload: null,
      });
      skippedDestinations.push(destination);
      continue;
    }

    if (isLoreAccount && safety.flaggedTerms.length > 0) {
      const reason = `Blocked by caption safety check for ${account}: flagged term(s) ${safety.flaggedTerms.join(", ")}.`;
      entries.push({
        destination,
        status: "blocked",
        reason,
        payload: null,
      });
      blockedDestinations.push(destination);
      continue;
    }

    if (destination === "instagram" && meme.caption.length > INSTAGRAM_MAX_CAPTION_CHARS) {
      const reason = `Blocked by caption safety check: exceeds Instagram limit (${meme.caption.length}/${INSTAGRAM_MAX_CAPTION_CHARS} chars).`;
      entries.push({
        destination,
        status: "blocked",
        reason,
        payload: null,
      });
      blockedDestinations.push(destination);
      continue;
    }

    let payload: CrossPostAdaptedPayload;
    switch (destination) {
      case "instagram":
        payload = {
          destination: "instagram",
          slug: meme.slug,
          account,
          caption: meme.caption,
          altText: meme.altText ?? "",
          safety,
        };
        break;
      case "x":
        payload = adaptForX({
          slug: meme.slug,
          caption: meme.caption,
          altText: meme.altText,
          account,
        });
        break;
      case "youtube-shorts":
        payload = adaptForYouTubeShorts({
          slug: meme.slug,
          title: meme.title ?? meme.slug,
          caption: meme.caption,
          tags: meme.tags ?? meme.hashtags ?? [],
        });
        break;
      case "tiktok":
        payload = adaptForTikTok({
          slug: meme.slug,
          caption: meme.caption,
          hashtags: meme.hashtags ?? meme.tags ?? [],
          authorized: true,
        });
        break;
    }

    entries.push({
      destination,
      status: "ready",
      reason: null,
      payload,
    });
    readyDestinations.push(destination);
  }

  return {
    slug: meme.slug,
    account,
    safety,
    entries,
    readyDestinations,
    skippedDestinations,
    blockedDestinations,
  };
}
