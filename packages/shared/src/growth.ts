import { checkCaptionSafety } from "./caption";
import type { CaptionCheckResult, Template } from "./schemas";

export type CaptionTone = "deadpan" | "chaotic" | "philosophical" | "archival";
export type CaptionMode = "short" | "long-lore-drop";

export const LORE_VOICE_GUIDE = {
  account: "@unsolicited.lore.drops",
  defaultMode: "long-lore-drop" as CaptionMode,
  allowPersonalNames: false,
  minRecommendedChars: 180,
  maxChars: 2200,
  maxHashtags: 10,
  rules: [
    "Write as an anonymous, overly committed internet-culture archivist — never break character.",
    "Never include personal names, owner handles, or identifying references in captions or alt text.",
    "Default to long-description algorithm mode (180+ chars) with a hook, brief lore breakdown, and a save/share prompt.",
    "Keep hashtags tightly curated and capped at 10 per post, matched to the meme pillar/category.",
    "Favor timeless, group-chat-sendable phrasing over ephemeral slang or forced hype.",
  ],
  tones: {
    deadpan: "Flat, clinical understatement delivered with complete sincerity.",
    chaotic: "Rapid-fire escalation, unhinged logic, and mock-emergency urgency.",
    philosophical: "Over-analyzing trivial internet moments like peer-reviewed metaphysics.",
    archival: "Museum-placard framing treating every meme as a recovered historical artifact.",
  } satisfies Record<CaptionTone, string>,
  pillars: ["classic", "comparison", "escalation", "choice", "statement"] as const,
} as const;

export const HASHTAG_SETS: Record<Template["category"], readonly string[]> = {
  classic: [
    "#memes",
    "#loredrop",
    "#unsolicitedlore",
    "#classicmeme",
    "#internetculture",
    "#relatable",
    "#groupchat",
    "#chronicallyonline",
    "#memearchive",
    "#dailyhumor",
  ],
  comparison: [
    "#memes",
    "#loredrop",
    "#unsolicitedlore",
    "#expectationvsreality",
    "#comparisonmeme",
    "#relatable",
    "#groupchat",
    "#internetculture",
    "#memearchive",
    "#originalmemes",
  ],
  escalation: [
    "#memes",
    "#loredrop",
    "#unsolicitedlore",
    "#escalatedquickly",
    "#chaos",
    "#chronicallyonline",
    "#groupchat",
    "#internetculture",
    "#memearchive",
    "#dailyhumor",
  ],
  choice: [
    "#memes",
    "#loredrop",
    "#unsolicitedlore",
    "#toughchoice",
    "#decisions",
    "#relatable",
    "#groupchat",
    "#internetculture",
    "#memearchive",
    "#originalmemes",
  ],
  statement: [
    "#memes",
    "#loredrop",
    "#unsolicitedlore",
    "#hottake",
    "#unpopularopinion",
    "#relatable",
    "#groupchat",
    "#internetculture",
    "#memearchive",
    "#dailyhumor",
  ],
};

export interface McpResourceMeta {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpPromptArgumentMeta {
  name: string;
  description: string;
  required: boolean;
}

export interface McpPromptMeta {
  name: string;
  description: string;
  arguments: McpPromptArgumentMeta[];
}

export const MCP_RESOURCES: readonly McpResourceMeta[] = [
  {
    uri: "meme://growth/voice-guide",
    name: "Lore Voice Guide",
    description: "Voice, tone, anonymity, and algorithm-mode defaults for @unsolicited.lore.drops.",
    mimeType: "application/json",
  },
  {
    uri: "meme://growth/hashtag-sets",
    name: "Hashtag Sets by Pillar",
    description: "Curated hashtag pools grouped by template category (max 10 per post).",
    mimeType: "application/json",
  },
  {
    uri: "meme://growth/templates",
    name: "Meme Template Catalog",
    description: "Available original, CC0, and licensed meme templates with categories and layer metadata.",
    mimeType: "application/json",
  },
  {
    uri: "meme://growth/performance-ranking",
    name: "Template Performance Ranking",
    description: "Decaying weighted Instagram engagement scores with minimum-sample guards.",
    mimeType: "application/json",
  },
  {
    uri: "meme://growth/post-plan",
    name: "Suggested Next Posts",
    description: "Upcoming post ideas balancing categories and avoiding recent template repeats.",
    mimeType: "application/json",
  },
];

export const MCP_PROMPTS: readonly McpPromptMeta[] = [
  {
    name: "generate_caption",
    description: "Generate deterministic $0 caption variants with tone, mode, series, and safety checks.",
    arguments: [
      { name: "templateId", description: "Template identifier.", required: true },
      { name: "templateName", description: "Human-readable template name.", required: true },
      { name: "lines", description: "Meme text lines separated by newlines.", required: true },
      { name: "mode", description: "Caption mode: short or long-lore-drop.", required: false },
      { name: "tone", description: "Voice tone: deadpan, chaotic, philosophical, or archival.", required: false },
      { name: "series", description: "Optional recurring series label.", required: false },
      { name: "variants", description: "Number of caption variants to generate (1-10).", required: false },
    ],
  },
  {
    name: "suggest_next_posts",
    description: "Recommend the next meme templates to post, balancing pillars and avoiding recent repeats.",
    arguments: [
      { name: "count", description: "Number of post ideas to return (default 5).", required: false },
      { name: "recentTemplateIds", description: "Comma-separated list of recently used template IDs.", required: false },
    ],
  },
  {
    name: "rank_templates_by_ig_performance",
    description: "Rank templates by decaying weighted Instagram engagement with minimum-sample protection.",
    arguments: [
      { name: "minSamples", description: "Minimum post samples before deviating from prior (default 3).", required: false },
      { name: "decayHalfLifeDays", description: "Exponential decay half-life in days (default 30).", required: false },
    ],
  },
];

export interface TemplatePerformanceMetric {
  templateId: string;
  views: number;
  likes: number;
  shares: number;
  saves: number;
  postedAtIso: string;
}

export interface RankTemplatesOptions {
  minSamples?: number;
  decayHalfLifeDays?: number;
  nowMs?: number;
}

export interface RankedTemplate {
  templateId: string;
  name: string;
  category: Template["category"];
  score: number;
  samples: number;
  deviatedFromPrior: boolean;
  reason: string;
}

const MS_PER_DAY = 86_400_000;
const FALLBACK_NEUTRAL_PRIOR = 0.05;

export function rankTemplatesByPerformance(
  templates: readonly Template[],
  metrics: readonly TemplatePerformanceMetric[],
  options: RankTemplatesOptions = {}
): RankedTemplate[] {
  const minSamples = options.minSamples ?? 3;
  const decayHalfLifeDays = options.decayHalfLifeDays ?? 30;
  const nowMs = options.nowMs ?? Date.now();

  const metricsByTemplate = new Map<string, TemplatePerformanceMetric[]>();
  for (const metric of metrics) {
    const existing = metricsByTemplate.get(metric.templateId);
    if (existing) {
      existing.push(metric);
    } else {
      metricsByTemplate.set(metric.templateId, [metric]);
    }
  }

  const rawScores = new Map<string, { score: number; samples: number }>();
  const eligibleScores: number[] = [];

  for (const tpl of templates) {
    const tplMetrics = metricsByTemplate.get(tpl.id) ?? [];
    const samples = tplMetrics.length;
    if (samples === 0) {
      rawScores.set(tpl.id, { score: 0, samples: 0 });
      continue;
    }

    let weightedSum = 0;
    let totalWeight = 0;
    for (const m of tplMetrics) {
      const engagementRate =
        (m.saves * 3 + m.shares * 2 + m.likes) / Math.max(m.views, 1);
      const postedMs = Date.parse(m.postedAtIso);
      const ageDays = Number.isFinite(postedMs)
        ? Math.max(0, (nowMs - postedMs) / MS_PER_DAY)
        : 0;
      const weight =
        decayHalfLifeDays > 0
          ? Math.pow(0.5, ageDays / decayHalfLifeDays)
          : 1;
      weightedSum += engagementRate * weight;
      totalWeight += weight;
    }

    const weightedScore = totalWeight > 0 ? weightedSum / totalWeight : 0;
    rawScores.set(tpl.id, { score: weightedScore, samples });
    if (samples >= minSamples) {
      eligibleScores.push(weightedScore);
    }
  }

  const neutralPrior =
    eligibleScores.length > 0
      ? eligibleScores.reduce((acc, s) => acc + s, 0) / eligibleScores.length
      : FALLBACK_NEUTRAL_PRIOR;

  const ranked: RankedTemplate[] = templates.map((tpl) => {
    const entry = rawScores.get(tpl.id) ?? { score: 0, samples: 0 };
    if (entry.samples < minSamples) {
      return {
        templateId: tpl.id,
        name: tpl.name,
        category: tpl.category,
        score: Number(neutralPrior.toFixed(6)),
        samples: entry.samples,
        deviatedFromPrior: false,
        reason: `Held at neutral prior (${neutralPrior.toFixed(4)}): ${entry.samples}/${minSamples} samples collected.`,
      };
    }

    return {
      templateId: tpl.id,
      name: tpl.name,
      category: tpl.category,
      score: Number(entry.score.toFixed(6)),
      samples: entry.samples,
      deviatedFromPrior: true,
      reason: `Decaying weighted engagement score ${entry.score.toFixed(4)} from ${entry.samples} samples (half-life ${decayHalfLifeDays}d).`,
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.samples !== a.samples) return b.samples - a.samples;
    return a.templateId.localeCompare(b.templateId);
  });

  return ranked;
}

export interface PostHistoryEntry {
  templateId: string;
  postedAtIso?: string;
  category?: Template["category"];
}

export interface SuggestedPost {
  templateId: string;
  name: string;
  category: Template["category"];
  reason: string;
  hashtags: readonly string[];
}

export function suggestNextPosts(
  templates: readonly Template[],
  recentHistory: readonly PostHistoryEntry[],
  count = 5
): SuggestedPost[] {
  if (count <= 0 || templates.length === 0) return [];

  const templateById = new Map<string, Template>();
  for (const tpl of templates) {
    templateById.set(tpl.id, tpl);
  }

  const recentIds = new Set<string>();
  const categoryUsage = new Map<Template["category"], number>();

  for (const entry of recentHistory) {
    recentIds.add(entry.templateId);
    const category = entry.category ?? templateById.get(entry.templateId)?.category;
    if (category) {
      categoryUsage.set(category, (categoryUsage.get(category) ?? 0) + 1);
    }
  }

  const remaining = [...templates];
  const suggestions: SuggestedPost[] = [];
  const target = Math.min(count, templates.length);

  while (suggestions.length < target && remaining.length > 0) {
    remaining.sort((a, b) => {
      const aRecent = recentIds.has(a.id) ? 1 : 0;
      const bRecent = recentIds.has(b.id) ? 1 : 0;
      if (aRecent !== bRecent) return aRecent - bRecent;

      const aCatCount = categoryUsage.get(a.category) ?? 0;
      const bCatCount = categoryUsage.get(b.category) ?? 0;
      if (aCatCount !== bCatCount) return aCatCount - bCatCount;

      return a.id.localeCompare(b.id);
    });

    const chosen = remaining.shift()!;
    const priorCatCount = categoryUsage.get(chosen.category) ?? 0;
    const isRepeat = recentIds.has(chosen.id);

    categoryUsage.set(chosen.category, priorCatCount + 1);

    suggestions.push({
      templateId: chosen.id,
      name: chosen.name,
      category: chosen.category,
      reason: isRepeat
        ? `Fallback selection balancing '${chosen.category}' pillar (usage count ${priorCatCount}).`
        : `Avoids recent repeats and balances '${chosen.category}' pillar (prior usage ${priorCatCount}).`,
      hashtags: HASHTAG_SETS[chosen.category].slice(0, LORE_VOICE_GUIDE.maxHashtags),
    });
  }

  return suggestions;
}

export interface GenerateEnhancedCaptionInput {
  templateId: string;
  templateName: string;
  lines: readonly string[];
  mode?: CaptionMode;
  tone?: CaptionTone;
  series?: string;
  variants?: number;
  account?: string;
  category?: Template["category"];
}

export interface CaptionVariant {
  variantIndex: number;
  caption: string;
  tone: CaptionTone;
  mode: CaptionMode;
  series?: string;
  safety: CaptionCheckResult;
}

export interface GenerateEnhancedCaptionResult {
  templateId: string;
  templateName: string;
  mode: CaptionMode;
  tone: CaptionTone;
  series?: string;
  costUsd: 0;
  variants: CaptionVariant[];
}

const TONE_OPENERS: Record<CaptionTone, readonly string[]> = {
  deadpan: [
    "Filing this under routine documentation.",
    "No dramatic reaction is required. Just observe.",
    "Another completely normal entry in the timeline.",
  ],
  chaotic: [
    "STOP EVERYTHING — the group chat just breached containment.",
    "Nobody is surviving this lore drop with their dignity intact.",
    "Emergency broadcast: this frame broke three unspoken rules at once.",
  ],
  philosophical: [
    "Consider what this single frame quietly reveals about modern ambition.",
    "If you stare at this long enough, it stops being a joke and becomes a thesis.",
    "Every era gets the myth it deserves. Apparently ours looks like this.",
  ],
  archival: [
    "Archive Note: recovered from the collective memory without further context.",
    "Exhibit logged under late-stage internet folklore.",
    "Preserved verbatim for future historians who will definitely have questions.",
  ],
};

const TONE_CTAS: Record<CaptionTone, readonly string[]> = {
  deadpan: [
    "Save for the next inevitable repeat. Verdict below.",
    "Bookmark for reference when someone denies this happens.",
    "Send to the one person who already knows.",
  ],
  chaotic: [
    "Save this immediately before the algorithm forgets. Canon event or pure chaos?",
    "Tag the exact friend who would cause this in 4K. Verdict below.",
    "Drop your unhinged defense in the comments — no wrong answers.",
  ],
  philosophical: [
    "Save this for quiet reflection and share your interpretation below.",
    "Is this inevitability or free will? State your thesis in the comments.",
    "Archive this thought for when the cycle repeats.",
  ],
  archival: [
    "Preserve this entry for future reference. Leave your field note below.",
    "Save to your permanent collection. Canon or apocryphal?",
    "Add your commentary to the public record below.",
  ],
};

export function generateEnhancedCaption(
  input: GenerateEnhancedCaptionInput
): GenerateEnhancedCaptionResult {
  const mode: CaptionMode = input.mode ?? LORE_VOICE_GUIDE.defaultMode;
  const tone: CaptionTone = input.tone ?? "deadpan";
  const account = input.account ?? LORE_VOICE_GUIDE.account;
  const variantCount = Math.max(1, Math.min(10, Math.floor(input.variants ?? 3)));
  const cleanSeries = input.series?.trim() || undefined;
  const cleanLines = input.lines.map((l) => l.trim()).filter(Boolean);
  const hook = cleanLines[0] || "Nobody requested this update, yet the record stands.";
  const body =
    cleanLines.length > 1
      ? cleanLines.slice(1).join(" / ")
      : "The context speaks louder than any explanation could.";
  const hashtags = HASHTAG_SETS[input.category ?? "classic"]
    .slice(0, LORE_VOICE_GUIDE.maxHashtags)
    .join(" ");
  const seriesPrefix = cleanSeries ? `[${cleanSeries}] ` : "";
  const templateLabel = input.templateName.toLowerCase();

  const openers = TONE_OPENERS[tone];
  const ctas = TONE_CTAS[tone];
  const variants: CaptionVariant[] = [];

  for (let i = 0; i < variantCount; i += 1) {
    const opener = openers[i % openers.length];
    const cta = ctas[i % ctas.length];

    const caption =
      mode === "short"
        ? [`${seriesPrefix}${hook}.`, `→ ${body}`, cta, hashtags].join("\n\n")
        : [
            `${seriesPrefix}${hook}.`,
            `${opener} Even inside a ${templateLabel} format, the underlying lore refuses to stay subtle.`,
            `→ ${body}`,
            cta,
            hashtags,
          ].join("\n\n");

    const safety = checkCaptionSafety(caption, account, mode);
    variants.push({
      variantIndex: i + 1,
      caption,
      tone,
      mode,
      ...(cleanSeries ? { series: cleanSeries } : {}),
      safety,
    });
  }

  return {
    templateId: input.templateId,
    templateName: input.templateName,
    mode,
    tone,
    ...(cleanSeries ? { series: cleanSeries } : {}),
    costUsd: 0,
    variants,
  };
}
