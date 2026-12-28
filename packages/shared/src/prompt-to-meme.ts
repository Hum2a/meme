import {
  MemeDocumentSchema,
  SCHEMA_VERSION,
  type MemeDocument,
  type Template,
  type TextLayer,
} from "./schemas";
import { ALL_TEMPLATES } from "./templates";

/**
 * Hint for the comedic layout/category of a meme prompt.
 * Mirrors `Template["category"]` plus `"auto"` when no explicit format is named.
 */
export type PromptMemeFormatHint = Template["category"] | "auto";

/**
 * Detected comedic tone for deterministic prompt parsing.
 */
export type PromptMemeTone =
  | "deadpan"
  | "hype"
  | "wholesome"
  | "chaotic"
  | "sarcastic"
  | "corporate";

/**
 * Structured intent extracted deterministically from a user prompt
 * without calling any paid AI provider (PRJ-4661, PRJ-4662).
 */
export interface ParsedMemePromptIntent {
  subject: string;
  formatHint: PromptMemeFormatHint;
  captions: string[];
  tone: PromptMemeTone;
  isAmbiguous: boolean;
  clarifyingQuestion?: string;
}

const MAX_CAPTION_LENGTH = 400;
const MAX_CAPTIONS = 6;
const MAX_ALT_TEXT_LENGTH = 1000;

const LEADING_REQUEST_PATTERNS: RegExp[] = [
  /^(?:please\s+)?(?:can|could|would)\s+you\s+(?:make|create|generate|build|draft)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:funny\s+|viral\s+|original\s+)?meme(?:\s+(?:about|of|for|where|with|showing))?\s*:?\s*/i,
  /^(?:make|create|generate|build|draft)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:funny\s+|viral\s+|original\s+)?meme(?:\s+(?:about|of|for|where|with|showing))?\s*:?\s*/i,
  /^meme(?:\s+(?:about|of|for|where|with))?\s*:?\s*/i,
];

const GENERIC_AMBIGUOUS_WORDS = new Set([
  "meme",
  "memes",
  "funny",
  "humor",
  "joke",
  "jokes",
  "something",
  "anything",
  "stuff",
  "thing",
  "things",
  "help",
  "idk",
  "test",
  "hello",
  "hi",
  "hey",
  "surprise",
  "random",
  "viral",
  "good",
  "cool",
  "make",
  "create",
  "generate",
  "build",
  "a",
  "an",
  "the",
  "me",
  "please",
  "one",
  "for",
  "about",
  "with",
]);

function normalizeWhitespace(input: string): string {
  return input.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
}

function clampCaption(text: string): string {
  const cleaned = normalizeWhitespace(text).replace(/^["'`]+|["'`]+$/g, "").trim();
  if (cleaned.length <= MAX_CAPTION_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_CAPTION_LENGTH - 3).trimEnd()}...`;
}

function stripLeadingRequest(input: string): string {
  let result = normalizeWhitespace(input);
  for (const pattern of LEADING_REQUEST_PATTERNS) {
    const next = result.replace(pattern, "").trim();
    if (next !== result) {
      result = next;
      break;
    }
  }
  return result;
}

function detectFormatHint(text: string): PromptMemeFormatHint {
  const lower = text.toLowerCase();

  if (
    /\b(hot take|change my mind|breaking news|unpopular opinion|announcement|psa|fact:|reminder:|always has been)\b/.test(
      lower
    )
  ) {
    return "statement";
  }

  if (
    /\b(two buttons?|dilemma|pick two|triangle|option [ab]|choose between|distracted|hard choice)\b/.test(
      lower
    ) ||
    /\beither\s+.+\s+or\s+/i.test(text)
  ) {
    return "choice";
  }

  if (
    /\b(escalat\w*|galaxy|ascending|iceberg|tiers?|steps?|4[- ]panel|four[- ]panel|comic|stage\s*\d|level\s*\d)\b/.test(
      lower
    )
  ) {
    return "escalation";
  }

  if (
    /\b(vs\.?|versus|expectation|reality|nah|yeah|instead of|better than|worse than|tier list|venn|matrix|alignment|quadrant|boardroom|compare|comparison)\b/.test(
      lower
    )
  ) {
    return "comparison";
  }

  if (
    /\b(top\s*\/\s*bottom|top and bottom|classic|macro|pov:?|me when|this is fine|starter pack)\b/.test(
      lower
    ) ||
    /^when\s+.+[,:]\s+.+/i.test(text)
  ) {
    return "classic";
  }

  return "auto";
}

function detectTone(text: string): PromptMemeTone {
  const lower = text.toLowerCase();

  if (
    /\b(wholesome|cozy|proud|kind|grateful|sweet|supportive|celebrat\w*|drink water|self[- ]care|good job)\b/.test(
      lower
    )
  ) {
    return "wholesome";
  }

  if (
    /\b(chaotic|goblin|unhinged|feral|2\s*am|3\s*am|disaster|fire|panic|outage|alerts?|meltdown|cursed)\b/.test(
      lower
    )
  ) {
    return "chaotic";
  }

  if (
    /\b(synergy|roadmap|stakeholder|quarterly|standup|sprint|agile|kpi|alignment|corporate|onboarding|deck|slides?)\b/.test(
      lower
    )
  ) {
    return "corporate";
  }

  if (
    /\b(sarcastic|ironic|quick fix|just one|totally|definitely|obviously|fine\.?$)\b/.test(
      lower
    )
  ) {
    return "sarcastic";
  }

  if (
    /\b(hype|epic|launch|shipped?|rocket|victory|massive|banger|legend|undefeated|first try|lets go|let's go)\b/.test(
      lower
    )
  ) {
    return "hype";
  }

  return "deadpan";
}

function extractQuotedCaptions(text: string): string[] {
  const matches: string[] = [];
  const regex = /"([^"\n]{2,400})"|'([^'\n]{2,400})'/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const candidate = clampCaption(match[1] ?? match[2] ?? "");
    if (candidate.length > 0) {
      matches.push(candidate);
    }
  }
  return matches.slice(0, MAX_CAPTIONS);
}

const LEADING_FORMAT_LABEL_PATTERN =
  /^(?:hot take|unpopular opinion|breaking news|pov|psa|reminder|two buttons?(?:\s+dilemma)?|(?:4|four)[- ]panel(?:\s+escalation|\s+comic)?|escalation|comparison)\s*:\s*/i;

function extractCaptions(cleaned: string): string[] {
  if (!cleaned) {
    return [];
  }

  const body = cleaned.replace(LEADING_FORMAT_LABEL_PATTERN, "").trim() || cleaned;

  // 1. Explicit structural delimiters (newline, pipe, arrow, spaced slash, semicolon).
  const delimiterSplitters: RegExp[] = [
    /\n+/,
    /\s*\|\s*/,
    /\s*(?:->|=>|→)\s*/,
    /\s+\/\s+/,
    /\s*;\s*/,
  ];
  for (const splitter of delimiterSplitters) {
    if (splitter.test(body)) {
      const parts = body
        .split(splitter)
        .map(clampCaption)
        .filter((p) => p.length > 0);
      if (parts.length >= 2) {
        return parts.slice(0, MAX_CAPTIONS);
      }
    }
  }

  // 2. Quoted phrases ("A" vs "B").
  const quoted = extractQuotedCaptions(body);
  if (quoted.length >= 2) {
    return quoted;
  }

  // 3. Natural-language contrast / setup patterns.
  const vsMatch = body.match(/^(.+?)\s+(?:vs\.?|versus)\s+(.+)$/i);
  if (vsMatch) {
    const left = clampCaption(vsMatch[1]);
    const right = clampCaption(vsMatch[2]);
    if (left && right) {
      return [left, right];
    }
  }

  const insteadMatch = body.match(/^instead of\s+(.+?)[,:]\s+(.+)$/i);
  if (insteadMatch) {
    const rejected = clampCaption(insteadMatch[1]);
    const preferred = clampCaption(insteadMatch[2]);
    if (rejected && preferred) {
      return [rejected, preferred];
    }
  }

  const eitherMatch = body.match(/^either\s+(.+?)\s+or\s+(.+)$/i);
  if (eitherMatch) {
    const optA = clampCaption(eitherMatch[1]);
    const optB = clampCaption(eitherMatch[2]);
    if (optA && optB) {
      return [optA, optB];
    }
  }

  const whenMatch = body.match(/^(when\s+.+?)[,:]\s+(.+)$/i);
  if (whenMatch) {
    const setup = clampCaption(whenMatch[1]);
    const payoff = clampCaption(whenMatch[2]);
    if (setup && payoff) {
      return [setup, payoff];
    }
  }

  return [clampCaption(body)];
}

function checkAmbiguity(
  rawTrimmed: string,
  subject: string
): { isAmbiguous: boolean; clarifyingQuestion?: string } {
  if (!rawTrimmed || !subject) {
    return {
      isAmbiguous: true,
      clarifyingQuestion:
        "What situation, comparison, or punchline should this meme be about?",
    };
  }

  const tokens = subject
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const meaningfulTokens = tokens.filter((t) => !GENERIC_AMBIGUOUS_WORDS.has(t));

  if (meaningfulTokens.length === 0) {
    return {
      isAmbiguous: true,
      clarifyingQuestion:
        "Give me a specific topic or contrast (for example: 'quick CSS fix vs 3 hours later').",
    };
  }

  if (meaningfulTokens.length === 1 && subject.length < 14 && !/\b(vs|or|when)\b/i.test(subject)) {
    return {
      isAmbiguous: true,
      clarifyingQuestion: `What is the joke or twist about "${subject}"? Try adding a comparison or punchline.`,
    };
  }

  return { isAmbiguous: false };
}

/**
 * Deterministically parses a natural-language meme prompt into structured intent
 * without making any network or paid AI calls (PRJ-4661, PRJ-4662).
 */
export function parseMemePromptIntent(prompt: string): ParsedMemePromptIntent {
  const rawTrimmed = normalizeWhitespace(prompt ?? "");
  const formatHint = detectFormatHint(rawTrimmed);
  const tone = detectTone(rawTrimmed);
  const subject = stripLeadingRequest(rawTrimmed);
  const ambiguity = checkAmbiguity(rawTrimmed, subject);
  const captions = ambiguity.isAmbiguous ? [] : extractCaptions(subject);

  const result: ParsedMemePromptIntent = {
    subject,
    formatHint,
    captions,
    tone,
    isAmbiguous: ambiguity.isAmbiguous,
  };

  if (ambiguity.isAmbiguous && ambiguity.clarifyingQuestion) {
    result.clarifyingQuestion = ambiguity.clarifyingQuestion;
  }

  return result;
}

/**
 * Deterministic 32-bit mixing helper for repeatable surprise prompt generation.
 */
function mixSeed(seed: number, salt: number): number {
  const normalized = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  let h = (normalized ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function pickSeeded<T>(items: readonly T[], seed: number, salt: number): T {
  const idx = mixSeed(seed, salt) % items.length;
  return items[idx];
}

const SURPRISE_SETUP_TOPICS = [
  "closing 42 browser tabs after one bug fix",
  "reorganizing the cable drawer at midnight",
  "a five-minute meeting that turns into an hour",
  "cold coffee mug number three",
  "deploying on Friday afternoon with full confidence",
  "fixing one margin in CSS",
  "opening the fridge for the fourth time",
  "updating a password you will immediately forget",
  "packing for a two-day trip like a polar expedition",
  "finding the one working charger in the house",
  "writing a todo list instead of doing the todo list",
  "answering a group chat message three days late",
] as const;

const SURPRISE_OPTION_A = [
  "going to sleep at a reasonable hour",
  "reading the documentation first",
  "keeping the MVP ridiculously simple",
  "taking a ten-minute walk outside",
  "writing one clear bullet point",
  "cooking the meal you actually bought groceries for",
] as const;

const SURPRISE_OPTION_B = [
  "rewriting the layout grid at 2 AM",
  "opening a brand new side project",
  "adding seventeen extra config flags",
  "toast a bagel like it is a tactical mission",
  "rebuilding the whole spreadsheet with custom colors",
  "clicking refresh hoping the status turns green",
] as const;

const SURPRISE_ESCALATION_STEPS = [
  [
    "taking a quick screenshot",
    "exporting a crisp PNG without watermarks",
    "building a full local template pipeline",
    "drafting lore captions over MCP at 3 AM",
  ],
  [
    "wiping one kitchen counter",
    "reorganizing every shelf by height",
    "labeling jars nobody asked to label",
    "entering the final chapter of household diplomacy",
  ],
  [
    "fixing a single typo",
    "refactoring two helper functions",
    "updating every test snapshot",
    "celebrating like a spacecraft just landed",
  ],
  [
    "setting one morning alarm",
    "adding three backup alarms",
    "scheduling a stern reminder from past self",
    "negotiating with the snooze button like a hostage crisis",
  ],
] as const;

const SURPRISE_HOT_TAKES = [
  "Hot take: a clear screenshot beats a 40-slide strategy deck every single time",
  "Unpopular opinion: half of all productivity apps are just fancy checklists in disguise",
  "Breaking news: local calendar declares 'quick sync' officially longer than lunch",
  "Hot take: drinking one glass of water fixes 60% of afternoon dramatic monologues",
  "Unpopular opinion: renaming a file final_v3_REAL.png is a rite of passage",
  "Breaking news: spare charging cable recovered from drawer after four missing seasons",
] as const;

/**
 * Deterministic topic-seed generator producing varied, original, safe meme prompt ideas (PRJ-4665).
 */
export function generateSurprisePrompt(seed: number): string {
  const mode = mixSeed(seed, 1) % 5;

  switch (mode) {
    case 0: {
      // Classic top/bottom
      const topic = pickSeeded(SURPRISE_SETUP_TOPICS, seed, 2);
      const twist = pickSeeded(SURPRISE_OPTION_B, seed, 3);
      return `When ${topic} | somehow ending up ${twist}`;
    }
    case 1: {
      // Comparison (vs)
      const a = pickSeeded(SURPRISE_OPTION_A, seed, 4);
      const b = pickSeeded(SURPRISE_OPTION_B, seed, 5);
      return `${a} vs ${b}`;
    }
    case 2: {
      // Choice dilemma
      const a = pickSeeded(SURPRISE_OPTION_A, seed, 6);
      const b = pickSeeded(SURPRISE_OPTION_B, seed, 7);
      return `Two buttons dilemma: ${a} | ${b}`;
    }
    case 3: {
      // Escalation (4-step)
      const steps = pickSeeded(SURPRISE_ESCALATION_STEPS, seed, 8);
      return `4-panel escalation: ${steps.join(" | ")}`;
    }
    default: {
      // Statement / hot take
      return pickSeeded(SURPRISE_HOT_TAKES, seed, 9);
    }
  }
}

const PREFERRED_TEMPLATE_IDS: Record<
  Exclude<PromptMemeFormatHint, "auto">,
  readonly string[]
> = {
  classic: ["classic-macro", "everything-is-fine", "reaction-mascot", "starter-pack"],
  comparison: ["approve-reject", "side-by-side", "boardroom-pitch", "tier-list"],
  choice: ["two-buttons", "distracted-focus", "three-way-triangle"],
  escalation: ["expanding-galaxy", "four-step-plan", "four-panel-comic", "lore-iceberg"],
  statement: ["hot-take-banner", "breaking-news", "wait-all-orbit"],
};

function selectOriginalTemplate(intent: ParsedMemePromptIntent): Template {
  const originalPool = ALL_TEMPLATES.filter((t) => t.license === "original");
  const pool = originalPool.length > 0 ? originalPool : ALL_TEMPLATES;

  const captionCount = Math.max(1, intent.captions.length);

  if (intent.formatHint !== "auto") {
    const preferredIds = PREFERRED_TEMPLATE_IDS[intent.formatHint];
    for (const id of preferredIds) {
      const candidate = pool.find((t) => t.id === id);
      if (candidate && candidate.defaultLayers.length >= captionCount) {
        return candidate;
      }
    }
    const categoryMatches = pool.filter((t) => t.category === intent.formatHint);
    if (categoryMatches.length > 0) {
      categoryMatches.sort((a, b) => {
        const diffA = Math.abs(a.defaultLayers.length - captionCount);
        const diffB = Math.abs(b.defaultLayers.length - captionCount);
        return diffA - diffB;
      });
      return categoryMatches[0];
    }
  }

  // Auto-select based on caption count.
  if (captionCount === 1) {
    return (
      pool.find((t) => t.id === "hot-take-banner") ??
      pool.find((t) => t.category === "statement") ??
      pool[0]
    );
  }
  if (captionCount === 2) {
    return (
      pool.find((t) => t.id === "classic-macro") ??
      pool.find((t) => t.defaultLayers.length === 2) ??
      pool[0]
    );
  }
  if (captionCount === 3) {
    return (
      pool.find((t) => t.id === "two-buttons") ??
      pool.find((t) => t.defaultLayers.length === 3) ??
      pool[0]
    );
  }

  return (
    pool.find((t) => t.id === "four-step-plan") ??
    pool.find((t) => t.id === "expanding-galaxy") ??
    pool.find((t) => t.defaultLayers.length >= 4) ??
    pool[0]
  );
}

function buildEditableLayers(
  template: Template,
  captions: string[]
): TextLayer[] {
  if (captions.length === 0) {
    return template.defaultLayers.map((layer) => ({ ...layer }));
  }

  const layers: TextLayer[] = template.defaultLayers.map((layer, index) => ({
    ...layer,
    text: captions[index] !== undefined ? clampCaption(captions[index]) : "",
  }));

  // If the user provided more captions than template slots, append stacked editable layers.
  const maxExtra = Math.min(captions.length, 20);
  for (let i = template.defaultLayers.length; i < maxExtra; i++) {
    const y = Math.min(0.92, 0.2 + (i / maxExtra) * 0.68);
    layers.push({
      id: `prompt-layer-${i + 1}`,
      text: clampCaption(captions[i]),
      x: 0.5,
      y,
      maxWidth: 0.85,
      fontSize: 0.045,
      fontFamily: "'Inter', system-ui, sans-serif",
      fill: "#FFFFFF",
      stroke: "#000000",
      strokeWidth: 4,
      uppercase: false,
      align: "center",
    });
  }

  return layers;
}

/**
 * Builds a validated, editable `MemeDocument` v1 (never a baked image)
 * from a natural-language prompt, matched to an original template (PRJ-4660).
 */
export function buildEditableMemeFromPrompt(prompt: string): MemeDocument {
  const intent = parseMemePromptIntent(prompt);
  const template = selectOriginalTemplate(intent);
  const layers = buildEditableLayers(template, intent.captions);

  const visibleTexts = layers
    .map((l) => l.text.trim())
    .filter((t) => t.length > 0);

  const altTextRaw =
    visibleTexts.length > 0
      ? `${template.name} meme with editable text: ${visibleTexts.join(" / ")}`
      : `${template.name} meme template ready for editing.`;

  const captionTextRaw =
    visibleTexts.length > 0
      ? visibleTexts.join(" — ")
      : intent.subject || template.name;

  return MemeDocumentSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    templateId: template.id,
    width: template.width,
    height: template.height,
    layers,
    altText: altTextRaw.slice(0, MAX_ALT_TEXT_LENGTH),
    captionMode: "short",
    captionText: captionTextRaw.slice(0, 2200),
    createdBy: "human",
  });
}
