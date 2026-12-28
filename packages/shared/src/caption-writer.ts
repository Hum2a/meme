/**
 * Edge-safe, zero-cost, deterministic Caption Writer, Punchiness Ranker,
 * Tone Dial, Punch-Up Rewriter & Text-Box Length Fitter.
 *
 * Covers tickets:
 * - PRJ-4670: 8-option caption writer
 * - PRJ-4671: Deterministic punchiness ranker
 * - PRJ-4672: Tone dial (0..100: wholesome -> neutral -> dry -> chaotic -> unhinged)
 * - PRJ-4673: Text-box length fitter (wrapped lines & font scale factor)
 * - PRJ-4674: Punch-up mode rewriter & describe-then-caption helper
 *
 * All outputs carry provenance `"deterministic-local"` and `$0` estimated cost.
 * Reuses `checkCaptionSafety` from `./caption`.
 */

import { checkCaptionSafety } from "./caption";
import type { CaptionCheckResult } from "./schemas";

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

export const CAPTION_WRITER_PROVENANCE = "deterministic-local" as const;
export const CAPTION_WRITER_COST_USD = 0 as const;
export const DEFAULT_CAPTION_ACCOUNT = "@unsolicited.lore.drops" as const;
export const RANKED_CAPTION_COUNT = 8 as const;

export type ToneBand = "wholesome" | "neutral" | "dry" | "chaotic" | "unhinged";

export interface ToneDialResult {
  readonly value: number;
  readonly clampedValue: number;
  readonly band: ToneBand;
  readonly label: string;
  readonly description: string;
}

export type CaptionAngle =
  | "pov"
  | "deadpan-report"
  | "contrast-turn"
  | "group-chat"
  | "internal-monologue"
  | "tiny-drama"
  | "caption-flip"
  | "lore-verdict";

export interface CaptionOption {
  readonly id: string;
  readonly text: string;
  readonly angle: CaptionAngle;
  readonly toneBand: ToneBand;
  readonly toneValue: number;
  readonly punchinessScore: number;
  readonly wordCount: number;
  readonly characterCount: number;
  readonly safety: CaptionCheckResult;
}

export interface WriteRankedCaptionsInput {
  readonly topic: string;
  readonly templateName?: string;
  readonly context?: string;
  readonly tone?: number;
  readonly account?: string;
  readonly mode?: "short" | "long-lore-drop";
  readonly seed?: number;
}

export interface WriteRankedCaptionsResult {
  readonly options: CaptionOption[];
  readonly tone: ToneDialResult;
  readonly provenance: typeof CAPTION_WRITER_PROVENANCE;
  readonly estimatedCostUsd: typeof CAPTION_WRITER_COST_USD;
  readonly account: string;
  readonly allSafe: boolean;
}

export interface TextBoxFitInput {
  readonly text: string;
  readonly maxWidth: number;
  readonly fontSize: number;
  readonly maxLines: number;
  readonly minFontScale?: number;
  readonly charWidthRatio?: number;
  readonly lineHeightRatio?: number;
}

export interface TextBoxFitResult {
  readonly text: string;
  readonly lines: string[];
  readonly lineCount: number;
  readonly fits: boolean;
  readonly truncated: boolean;
  readonly fontScale: number;
  readonly effectiveFontSize: number;
  readonly estimatedHeight: number;
  readonly maxLineWidth: number;
  readonly overflowChars: number;
}

export interface PunchUpInput {
  readonly caption: string;
  readonly tone?: number;
  readonly maxWords?: number;
  readonly preserveWords?: readonly string[];
  readonly account?: string;
}

export interface PunchUpResult {
  readonly original: string;
  readonly rewritten: string;
  readonly removedWords: string[];
  readonly preservedCoreWords: string[];
  readonly tone: ToneDialResult;
  readonly originalWordCount: number;
  readonly rewrittenWordCount: number;
  readonly punchinessBefore: number;
  readonly punchinessAfter: number;
  readonly safety: CaptionCheckResult;
}

export interface ImageDescription {
  readonly subject: string;
  readonly setting: string;
  readonly mood: string;
  readonly action: string;
}

export interface BuildCaptionFromDescriptionInput {
  readonly description: ImageDescription;
  readonly tone?: number;
  readonly templateName?: string;
  readonly account?: string;
  readonly seed?: number;
}

export interface DescriptionCaptionResult {
  readonly summary: string;
  readonly captions: CaptionOption[];
  readonly recommended: CaptionOption;
  readonly tone: ToneDialResult;
  readonly observation: ImageDescription;
  readonly provenance: typeof CAPTION_WRITER_PROVENANCE;
  readonly estimatedCostUsd: typeof CAPTION_WRITER_COST_USD;
}

// ---------------------------------------------------------------------------
// Tone Dial (PRJ-4672)
// ---------------------------------------------------------------------------

interface ToneBandSpec {
  readonly band: ToneBand;
  readonly label: string;
  readonly description: string;
  readonly min: number;
  readonly max: number;
}

const TONE_BAND_SPECS: readonly ToneBandSpec[] = [
  {
    band: "wholesome",
    label: "Wholesome",
    description: "Warm, encouraging, gentle humor with zero sting.",
    min: 0,
    max: 19,
  },
  {
    band: "neutral",
    label: "Neutral",
    description: "Clean, conversational, broadly relatable observational framing.",
    min: 20,
    max: 39,
  },
  {
    band: "dry",
    label: "Dry",
    description: "Deadpan, understated, straight-faced comedic delivery.",
    min: 40,
    max: 59,
  },
  {
    band: "chaotic",
    label: "Chaotic",
    description: "High-energy, dramatic escalation, group-chat mayhem.",
    min: 60,
    max: 79,
  },
  {
    band: "unhinged",
    label: "Unhinged",
    description: "Absurd, maximalist, gremlin-logic meme energy.",
    min: 80,
    max: 100,
  },
];

export function resolveToneBand(tone: number = 50): ToneDialResult {
  const numeric = Number.isFinite(tone) ? tone : 50;
  const clampedValue = Math.max(0, Math.min(100, Math.round(numeric)));

  let spec = TONE_BAND_SPECS[2]; // default dry
  for (const candidate of TONE_BAND_SPECS) {
    if (clampedValue >= candidate.min && clampedValue <= candidate.max) {
      spec = candidate;
      break;
    }
  }

  return {
    value: numeric,
    clampedValue,
    band: spec.band,
    label: spec.label,
    description: spec.description,
  };
}

// ---------------------------------------------------------------------------
// Internal text helpers
// ---------------------------------------------------------------------------

const FILLER_PHRASES: readonly string[] = [
  "if you really think about it",
  "at the end of the day",
  "to be completely honest",
  "to be honest",
  "that being said",
  "in my opinion",
  "if you think about it",
  "pretty much",
  "kind of",
  "sort of",
  "i mean",
  "honestly",
  "basically",
  "literally",
  "actually",
  "really",
  "very",
  "quite",
  "simply",
  "definitely",
  "probably",
  "maybe",
  "totally",
  "super",
  "just",
  "like",
  "tbh",
  "imo",
];

const STOPWORDS = new Set<string>([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "this",
  "that",
  "it",
  "its",
  "my",
  "your",
  "our",
  "their",
  "me",
  "you",
  "we",
  "they",
  "as",
  "so",
  "no",
  "not",
]);

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function splitWords(input: string): string[] {
  const clean = normalizeWhitespace(input);
  return clean ? clean.split(" ") : [];
}

function stripOuterPunctuation(word: string): string {
  return word.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "");
}

function cleanTopicPhrase(raw: string): string {
  const cleaned = normalizeWhitespace(raw).replace(/[.!?]+$/g, "");
  return cleaned || "Monday energy";
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// Punchiness Ranker (PRJ-4671)
// ---------------------------------------------------------------------------

function countFillers(text: string): number {
  const lower = ` ${text.toLowerCase()} `;
  let count = 0;
  for (const phrase of FILLER_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b`, "gi");
    const matches = lower.match(regex);
    if (matches) count += matches.length;
  }
  return count;
}

export function scoreCaptionPunchiness(
  text: string,
  toneBand: ToneBand = "dry"
): number {
  const normalized = normalizeWhitespace(text);
  if (!normalized) return 0;

  const words = splitWords(normalized);
  const wordCount = words.length;
  let score = 45;

  // 1. Word-count sweet spot (6..14 words reads punchiest on a meme frame).
  if (wordCount >= 6 && wordCount <= 14) {
    score += 22;
  } else if (wordCount >= 4 && wordCount <= 18) {
    score += 14;
  } else if (wordCount >= 2 && wordCount <= 22) {
    score += 6;
  } else {
    score -= 10;
  }

  // 2. Comedic pivot / contrast structure.
  if (/[—–:]|\b(?:but|yet|meanwhile|still|plot twist|except|until)\b/i.test(normalized)) {
    score += 12;
  }
  if (/\b(?:pov|me|nobody|everyone|when)\b/i.test(normalized)) {
    score += 4;
  }

  // 3. Unique non-stopword density (specificity).
  const coreTokens = words
    .map((w) => stripOuterPunctuation(w).toLowerCase())
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  const uniqueCore = new Set(coreTokens);
  if (coreTokens.length > 0) {
    const uniqueness = uniqueCore.size / coreTokens.length;
    score += Math.round(uniqueness * 10);
  }
  if (/\d/.test(normalized)) {
    score += 3;
  }

  // 4. Filler penalty.
  const fillerHits = countFillers(normalized);
  score -= fillerHits * 8;

  // 5. Tone-aligned punctuation snap.
  const hasBang = normalized.includes("!");
  const hasQuestion = normalized.includes("?");
  const endsWithPeriod = normalized.endsWith(".");
  if (toneBand === "dry" && endsWithPeriod && !hasBang) {
    score += 5;
  } else if ((toneBand === "chaotic" || toneBand === "unhinged") && hasBang) {
    score += 5;
  } else if (toneBand === "wholesome" && (hasBang || endsWithPeriod)) {
    score += 4;
  } else if (toneBand === "neutral" && (endsWithPeriod || hasQuestion)) {
    score += 4;
  }

  // 6. Conciseness penalty for sprawling run-ons.
  if (normalized.length > 140) {
    score -= Math.min(18, Math.floor((normalized.length - 140) / 10) * 2);
  }

  // Clamp into 1..100 for readable ranking.
  return Math.max(1, Math.min(100, Math.round(score)));
}

// ---------------------------------------------------------------------------
// 8-Option Caption Writer (PRJ-4670, PRJ-4671)
// ---------------------------------------------------------------------------

interface AngleTemplate {
  readonly angle: CaptionAngle;
  readonly render: (topic: string, context: string, templateLabel: string) => string;
}

function buildTemplatesForBand(band: ToneBand): readonly AngleTemplate[] {
  switch (band) {
    case "wholesome":
      return [
        {
          angle: "pov",
          render: (t, c) => `POV: ${t} finally clicks${c ? ` — ${c}` : " and everyone wins."}`,
        },
        {
          angle: "deadpan-report",
          render: (t) => `Good news: ${t} turned out gentler than expected.`,
        },
        {
          angle: "contrast-turn",
          render: (t) => `Came for the worry about ${t}, stayed for the small victory.`,
        },
        {
          angle: "group-chat",
          render: (t) => `Sending this to the friend who deserves a soft day with ${t}.`,
        },
        {
          angle: "internal-monologue",
          render: (t) => `Me quietly cheering myself on through ${t}.`,
        },
        {
          angle: "tiny-drama",
          render: (t) => `Small step with ${t}, huge boost to the whole week.`,
        },
        {
          angle: "caption-flip",
          render: (t, _c, tpl) => `${tpl}: actually wholesome edition — ${t} healed a little bit of my brain.`,
        },
        {
          angle: "lore-verdict",
          render: (t) => `Official verdict: ${t} gets a gold star today.`,
        },
      ];

    case "neutral":
      return [
        {
          angle: "pov",
          render: (t, c) => `POV: you run into ${t}${c ? ` (${c})` : " before noon"}.`,
        },
        {
          angle: "deadpan-report",
          render: (t) => `Update: ${t} is happening right on schedule.`,
        },
        {
          angle: "contrast-turn",
          render: (t) => `The plan was simple, yet ${t} had its own outline.`,
        },
        {
          angle: "group-chat",
          render: (t) => `The group chat explaining ${t} with zero context.`,
        },
        {
          angle: "internal-monologue",
          render: (t) => `Me deciding whether ${t} counts as a Tuesday problem.`,
        },
        {
          angle: "tiny-drama",
          render: (t) => `Normal afternoon interrupted politely by ${t}.`,
        },
        {
          angle: "caption-flip",
          render: (t, _c, tpl) => `${tpl} energy: just observing ${t} unfold.`,
        },
        {
          angle: "lore-verdict",
          render: (t) => `Note for the archive: ${t} remains undefeated?`,
        },
      ];

    case "dry":
      return [
        {
          angle: "pov",
          render: (t, c) => `POV: ${t}${c ? `: ${c}` : " — no further questions."}`,
        },
        {
          angle: "deadpan-report",
          render: (t) => `Status report: ${t} has entered the chat. Morale is unchanged.`,
        },
        {
          angle: "contrast-turn",
          render: (t) => `Expected peace; received ${t} instead.`,
        },
        {
          angle: "group-chat",
          render: (t) => `Nobody in the group chat asked for ${t}, yet here is the slide deck.`,
        },
        {
          angle: "internal-monologue",
          render: (t) => `Staring politely at ${t} until it resolves itself.`,
        },
        {
          angle: "tiny-drama",
          render: (t) => `A minor inconvenience named ${t}, presented in four acts.`,
        },
        {
          angle: "caption-flip",
          render: (t, _c, tpl) => `${tpl} but strictly administrative: ${t}.`,
        },
        {
          angle: "lore-verdict",
          render: (t) => `Filing ${t} under: canon event, low budget.`,
        },
      ];

    case "chaotic":
      return [
        {
          angle: "pov",
          render: (t, c) => `POV: ${t} went sideways in 4 seconds${c ? ` — ${c}` : "!"}`,
        },
        {
          angle: "deadpan-report",
          render: (t) => `Breaking: ${t} broke containment and we are improvising!`,
        },
        {
          angle: "contrast-turn",
          render: (t) => `Started chill, then ${t} flipped the entire table!`,
        },
        {
          angle: "group-chat",
          render: (t) => `The group chat at 2 AM debating ${t} like a jury!`,
        },
        {
          angle: "internal-monologue",
          render: (t) => `My last two brain cells speed-running ${t}!`,
        },
        {
          angle: "tiny-drama",
          render: (t) => `Plot twist: ${t} was the main villain all along!`,
        },
        {
          angle: "caption-flip",
          render: (t, _c, tpl) => `${tpl} on zero sleep: ${t} edition!`,
        },
        {
          angle: "lore-verdict",
          render: (t) => `Verdict on ${t}: pure mayhem, 10/10 no notes!`,
        },
      ];

    case "unhinged":
      return [
        {
          angle: "pov",
          render: (t, c) => `POV: ${t} unlocked secret boss music${c ? ` (${c})` : "!"}`,
        },
        {
          angle: "deadpan-report",
          render: (t) => `ALERT: ${t} has elected itself mayor of my nervous system!`,
        },
        {
          angle: "contrast-turn",
          render: (t) => `Refused to panic — accidentally built a shrine to ${t}!`,
        },
        {
          angle: "group-chat",
          render: (t) => `Group chat banned me from speaking about ${t} after slide 19!`,
        },
        {
          angle: "internal-monologue",
          render: (t) => `Me whispering lore about ${t} to a houseplant at 3 AM!`,
        },
        {
          angle: "tiny-drama",
          render: (t) => `${t} looked at my calendar and chose violence immediately!`,
        },
        {
          angle: "caption-flip",
          render: (t, _c, tpl) => `${tpl} after three espressos: behold ${t}!`,
        },
        {
          angle: "lore-verdict",
          render: (t) => `Historians will call ${t} the exact moment the timeline blinked!`,
        },
      ];
  }
}

export function writeRankedCaptions(
  input: WriteRankedCaptionsInput
): WriteRankedCaptionsResult {
  const tone = resolveToneBand(input.tone ?? 50);
  const account = input.account ?? DEFAULT_CAPTION_ACCOUNT;
  const mode = input.mode ?? "short";
  const topic = cleanTopicPhrase(input.topic);
  const context = normalizeWhitespace(input.context ?? "");
  const templateLabel = cleanTopicPhrase(input.templateName ?? "Classic Frame");
  const seed = Number.isFinite(input.seed) ? Math.trunc(input.seed as number) : 0;

  const templates = buildTemplatesForBand(tone.band);
  const seen = new Set<string>();
  const built: CaptionOption[] = [];

  for (let i = 0; i < templates.length; i += 1) {
    const tpl = templates[i];
    let text = normalizeWhitespace(tpl.render(topic, context, templateLabel));
    if (seen.has(text.toLowerCase())) {
      text = `${text} (take ${i + 1})`;
    }
    seen.add(text.toLowerCase());

    const baseScore = scoreCaptionPunchiness(text, tone.band);
    // Tiny deterministic tie-breaker offset when caller passes a seed.
    const seedNudge = seed === 0 ? 0 : (hashString(`${seed}:${tpl.angle}:${text}`) % 3) - 1;
    const punchinessScore = Math.max(1, Math.min(100, baseScore + seedNudge));
    const safety = checkCaptionSafety(text, account, mode);

    built.push({
      id: `cap-${tpl.angle}-${i + 1}`,
      text,
      angle: tpl.angle,
      toneBand: tone.band,
      toneValue: tone.clampedValue,
      punchinessScore,
      wordCount: splitWords(text).length,
      characterCount: text.length,
      safety,
    });
  }

  // Strictly sort descending by punchinessScore, then deterministic tie-breakers.
  built.sort((a, b) => {
    if (b.punchinessScore !== a.punchinessScore) {
      return b.punchinessScore - a.punchinessScore;
    }
    if (a.wordCount !== b.wordCount) {
      return a.wordCount - b.wordCount;
    }
    return a.id.localeCompare(b.id);
  });

  return {
    options: built,
    tone,
    provenance: CAPTION_WRITER_PROVENANCE,
    estimatedCostUsd: CAPTION_WRITER_COST_USD,
    account,
    allSafe: built.every((opt) => opt.safety.ok),
  };
}

// ---------------------------------------------------------------------------
// Text-Box Length Fitter (PRJ-4673)
// ---------------------------------------------------------------------------

function estimateCharFactor(ch: string): number {
  if (ch === " ") return 0.52;
  if ("ilIjrt!|.,;:'`".includes(ch)) return 0.58;
  if ("WMQ@#%&".includes(ch)) return 1.38;
  if (ch >= "A" && ch <= "Z") return 1.12;
  return 1.0;
}

function estimateLineWidth(
  line: string,
  fontSize: number,
  charWidthRatio: number
): number {
  let width = 0;
  for (let i = 0; i < line.length; i += 1) {
    width += fontSize * charWidthRatio * estimateCharFactor(line[i]);
  }
  return width;
}

function wrapWordsToWidth(
  words: readonly string[],
  maxWidth: number,
  fontSize: number,
  charWidthRatio: number
): { lines: string[]; anyWordOverflows: boolean } {
  const lines: string[] = [];
  let current = "";
  let anyWordOverflows = false;

  for (const word of words) {
    const wordWidth = estimateLineWidth(word, fontSize, charWidthRatio);
    if (wordWidth > maxWidth) {
      anyWordOverflows = true;
    }

    if (!current) {
      current = word;
      continue;
    }

    const candidate = `${current} ${word}`;
    if (estimateLineWidth(candidate, fontSize, charWidthRatio) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return { lines, anyWordOverflows };
}

function truncateLineToWidth(
  line: string,
  maxWidth: number,
  fontSize: number,
  charWidthRatio: number
): string {
  const ellipsis = "…";
  if (estimateLineWidth(line, fontSize, charWidthRatio) <= maxWidth) {
    return line;
  }
  let trimmed = line;
  while (
    trimmed.length > 0 &&
    estimateLineWidth(`${trimmed}${ellipsis}`, fontSize, charWidthRatio) > maxWidth
  ) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return trimmed ? `${trimmed}${ellipsis}` : ellipsis;
}

export function fitCaptionToTextBox(input: TextBoxFitInput): TextBoxFitResult {
  const normalized = normalizeWhitespace(input.text);
  const maxWidth = Math.max(1, input.maxWidth);
  const fontSize = Math.max(1, input.fontSize);
  const maxLines = Math.max(1, Math.floor(input.maxLines));
  const minFontScale = Math.max(0.25, Math.min(1, input.minFontScale ?? 0.55));
  const charWidthRatio = input.charWidthRatio ?? 0.56;
  const lineHeightRatio = input.lineHeightRatio ?? 1.2;

  if (!normalized) {
    return {
      text: "",
      lines: [],
      lineCount: 0,
      fits: true,
      truncated: false,
      fontScale: 1,
      effectiveFontSize: fontSize,
      estimatedHeight: 0,
      maxLineWidth: 0,
      overflowChars: 0,
    };
  }

  const words = splitWords(normalized);
  const step = 0.02;

  for (let scale = 1.0; scale >= minFontScale - 1e-6; scale -= step) {
    const roundedScale = Math.max(minFontScale, Math.round(scale * 100) / 100);
    const effectiveFontSize = Math.round(fontSize * roundedScale * 100) / 100;
    const wrapped = wrapWordsToWidth(words, maxWidth, effectiveFontSize, charWidthRatio);

    if (wrapped.lines.length <= maxLines && !wrapped.anyWordOverflows) {
      const maxLineWidth = wrapped.lines.reduce(
        (max, line) => Math.max(max, estimateLineWidth(line, effectiveFontSize, charWidthRatio)),
        0
      );
      return {
        text: wrapped.lines.join("\n"),
        lines: wrapped.lines,
        lineCount: wrapped.lines.length,
        fits: true,
        truncated: false,
        fontScale: roundedScale,
        effectiveFontSize,
        estimatedHeight: Math.round(wrapped.lines.length * effectiveFontSize * lineHeightRatio * 100) / 100,
        maxLineWidth: Math.round(maxLineWidth * 100) / 100,
        overflowChars: 0,
      };
    }

    if (roundedScale === minFontScale) {
      break;
    }
  }

  // Fallback at minFontScale: truncate cleanly to maxLines with ellipsis.
  const effectiveFontSize = Math.round(fontSize * minFontScale * 100) / 100;
  const wrapped = wrapWordsToWidth(words, maxWidth, effectiveFontSize, charWidthRatio);
  const kept = wrapped.lines.slice(0, maxLines);

  if (wrapped.lines.length > maxLines) {
    const lastIdx = kept.length - 1;
    kept[lastIdx] = truncateLineToWidth(
      `${kept[lastIdx]}…`,
      maxWidth,
      effectiveFontSize,
      charWidthRatio
    );
  } else {
    kept[kept.length - 1] = truncateLineToWidth(
      kept[kept.length - 1],
      maxWidth,
      effectiveFontSize,
      charWidthRatio
    );
  }

  const droppedChars = wrapped.lines.slice(maxLines).join(" ").length;
  const keptLength = kept.join(" ").replace(/…/g, "").length;
  const overflowChars = Math.max(droppedChars, Math.max(0, normalized.length - keptLength));
  const maxLineWidth = kept.reduce(
    (max, line) => Math.max(max, estimateLineWidth(line, effectiveFontSize, charWidthRatio)),
    0
  );

  return {
    text: kept.join("\n"),
    lines: kept,
    lineCount: kept.length,
    fits: false,
    truncated: true,
    fontScale: minFontScale,
    effectiveFontSize,
    estimatedHeight: Math.round(kept.length * effectiveFontSize * lineHeightRatio * 100) / 100,
    maxLineWidth: Math.round(maxLineWidth * 100) / 100,
    overflowChars,
  };
}

// ---------------------------------------------------------------------------
// Punch-Up Mode Rewriter (PRJ-4674)
// ---------------------------------------------------------------------------

function extractCoreWords(caption: string, explicit?: readonly string[]): string[] {
  const core = new Set<string>();
  for (const w of explicit ?? []) {
    const cleaned = stripOuterPunctuation(w).toLowerCase();
    if (cleaned) core.add(cleaned);
  }

  const fillerSet = new Set(
    FILLER_PHRASES.flatMap((p) => p.split(" ")).map((w) => w.toLowerCase())
  );

  for (const word of splitWords(caption)) {
    const cleaned = stripOuterPunctuation(word).toLowerCase();
    if (cleaned.length >= 4 && !STOPWORDS.has(cleaned) && !fillerSet.has(cleaned)) {
      core.add(cleaned);
    }
  }

  return Array.from(core);
}

export function punchUpCaption(input: PunchUpInput): PunchUpResult {
  const original = normalizeWhitespace(input.caption);
  const tone = resolveToneBand(input.tone ?? 50);
  const account = input.account ?? DEFAULT_CAPTION_ACCOUNT;
  const protectedCore = new Set(
    (input.preserveWords ?? []).map((w) => stripOuterPunctuation(w).toLowerCase()).filter(Boolean)
  );
  const preservedCoreWords = extractCoreWords(original, input.preserveWords);
  const removedWords: string[] = [];

  let working = original;

  // Remove multi-word filler phrases first (longest-first ordering in FILLER_PHRASES).
  for (const phrase of FILLER_PHRASES) {
    const wordsInPhrase = phrase.split(" ");
    if (wordsInPhrase.some((w) => protectedCore.has(w))) continue;

    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b[,]?`, "gi");
    const matches = working.match(regex);
    if (matches && matches.length > 0) {
      for (const m of matches) {
        removedWords.push(m.replace(/,+$/, "").trim());
      }
      working = working.replace(regex, " ");
    }
  }

  // Clean up spacing & orphaned punctuation after removals.
  working = normalizeWhitespace(working)
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/^[,;:\s]+/, "")
    .replace(/[,;:\s]+$/, "");

  // If stripping emptied the string, fall back to original.
  if (!working) {
    working = original;
  }

  // Apply maxWords trimming while preserving core words where possible.
  const maxWords =
    typeof input.maxWords === "number" && input.maxWords > 0
      ? Math.floor(input.maxWords)
      : undefined;
  if (maxWords && splitWords(working).length > maxWords) {
    const words = splitWords(working);
    const trimmed = words.slice(0, maxWords);
    const keptLower = new Set(
      trimmed.map((w) => stripOuterPunctuation(w).toLowerCase())
    );
    // Keep any explicitly protected words that got trimmed out.
    for (const req of protectedCore) {
      if (!keptLower.has(req)) {
        const matchWord = words.find(
          (w) => stripOuterPunctuation(w).toLowerCase() === req
        );
        if (matchWord) {
          trimmed[trimmed.length - 1] = matchWord;
          keptLower.add(req);
        }
      }
    }
    working = trimmed.join(" ");
  }

  // Capitalize first letter if it started lowercase after trimming.
  if (working.length > 0 && /^[a-z]/.test(working)) {
    working = `${working[0].toUpperCase()}${working.slice(1)}`;
  }

  // Tone-aware punctuation / accent polish.
  const strippedEnd = working.replace(/[.!?]+$/g, "");
  if (tone.band === "dry") {
    working = `${strippedEnd}.`;
  } else if (tone.band === "chaotic") {
    working = `${strippedEnd}!`;
  } else if (tone.band === "unhinged") {
    const suffix =
      !maxWords || splitWords(strippedEnd).length + 2 <= maxWords
        ? " — no mercy!"
        : "!";
    working = `${strippedEnd}${suffix}`;
  } else if (tone.band === "wholesome") {
    working = `${strippedEnd}.`;
  } else {
    working = working.endsWith("?") ? working : `${strippedEnd}.`;
  }

  const safety = checkCaptionSafety(working, account, "short");

  return {
    original,
    rewritten: working,
    removedWords,
    preservedCoreWords,
    tone,
    originalWordCount: splitWords(original).length,
    rewrittenWordCount: splitWords(working).length,
    punchinessBefore: scoreCaptionPunchiness(original, tone.band),
    punchinessAfter: scoreCaptionPunchiness(working, tone.band),
    safety,
  };
}

// ---------------------------------------------------------------------------
// Describe-Then-Caption Helper (PRJ-4674)
// ---------------------------------------------------------------------------

export function buildCaptionFromDescription(
  input: BuildCaptionFromDescriptionInput
): DescriptionCaptionResult {
  const observation: ImageDescription = {
    subject: cleanTopicPhrase(input.description.subject),
    setting: cleanTopicPhrase(input.description.setting),
    mood: cleanTopicPhrase(input.description.mood),
    action: cleanTopicPhrase(input.description.action),
  };

  const summary = normalizeWhitespace(
    `${observation.subject} ${observation.action} in ${observation.setting}, giving ${observation.mood} energy.`
  );

  const topic = `${observation.subject} ${observation.action}`;
  const context = `${observation.setting}, ${observation.mood} mood`;

  const ranked = writeRankedCaptions({
    topic,
    context,
    templateName: input.templateName ?? "Photo Frame",
    tone: input.tone ?? 50,
    account: input.account ?? DEFAULT_CAPTION_ACCOUNT,
    mode: "short",
    seed: input.seed,
  });

  return {
    summary,
    captions: ranked.options,
    recommended: ranked.options[0],
    tone: ranked.tone,
    observation,
    provenance: CAPTION_WRITER_PROVENANCE,
    estimatedCostUsd: CAPTION_WRITER_COST_USD,
  };
}
