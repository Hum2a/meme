/**
 * Prompt library, meme format templates, few-shot example bank,
 * cheapest-model router, and unified provider error taxonomy.
 *
 * Covers:
 * - PRJ-4714: Cheapest-model routing with strict $0 deterministic fallback
 * - PRJ-4716: Unified provider error normalization taxonomy
 * - PRJ-4740: Versioned system prompt library
 * - PRJ-4741: Meme mechanic format prompt templates
 * - PRJ-4744: Safe, original, no-personal-names few-shot example bank
 */

export const PROMPT_LIBRARY_VERSION = "2026-12-28.v1" as const;

export type SystemPromptId =
  | "caption_lore_drop"
  | "caption_deadpan"
  | "alt_text_a11y"
  | "meme_line_punchup";

export interface SystemPromptEntry {
  id: SystemPromptId;
  version: string;
  title: string;
  purpose: string;
  systemPrompt: string;
  outputConstraints: readonly string[];
  maxTokens: number;
}

/**
 * Versioned system prompts for core meme captioning, accessibility,
 * and line-editing tasks.
 */
export const SYSTEM_PROMPT_LIBRARY: Readonly<
  Record<SystemPromptId, SystemPromptEntry>
> = {
  caption_lore_drop: {
    id: "caption_lore_drop",
    version: "1.0.0",
    title: "Lore Drop Caption",
    purpose:
      "Turn a meme image or scenario into a concise, dramatic mini-backstory caption.",
    systemPrompt:
      "You write playful, dead-serious internet lore captions for original memes. Keep lines punchy, relatable, and free of real personal names or protected franchise names. Focus on everyday situations escalated into miniature mythology.",
    outputConstraints: [
      "Return 1-3 short caption options.",
      "Keep each caption under 140 characters.",
      "No personal names, harassment, or copyrighted characters.",
    ],
    maxTokens: 180,
  },
  caption_deadpan: {
    id: "caption_deadpan",
    version: "1.0.0",
    title: "Deadpan Caption",
    purpose:
      "Write understated, dry humor captions that contrast absurd visuals with calm phrasing.",
    systemPrompt:
      "You write dry, matter-of-fact meme captions. Favor plain phrasing, calm observation, and understated irony over exclamation marks or slang overload. Keep content safe, original, and free of personal names.",
    outputConstraints: [
      "Return 1-3 short caption options.",
      "Avoid exclamation marks unless ironic.",
      "No personal names, slurs, or targeted insults.",
    ],
    maxTokens: 140,
  },
  alt_text_a11y: {
    id: "alt_text_a11y",
    version: "1.0.0",
    title: "Accessible Alt Text",
    purpose:
      "Produce concise, objective screen-reader descriptions capturing visual setup and meme text.",
    systemPrompt:
      "You write clear, objective alt text for memes to support screen-reader users. Describe the scene layout, expression or visual gag, and transcribe visible overlay text verbatim in reading order without editorializing.",
    outputConstraints: [
      "Start directly with the visual subject (do not start with 'Image of').",
      "Include exact overlay text when present.",
      "Target 120-260 characters.",
    ],
    maxTokens: 200,
  },
  meme_line_punchup: {
    id: "meme_line_punchup",
    version: "1.0.0",
    title: "Meme Line Punch-Up",
    purpose:
      "Tighten draft meme panel text for comedic timing, brevity, and readability.",
    systemPrompt:
      "You are a concise meme line editor. Trim filler words, sharpen the setup-to-punchline turn, and preserve the author's original intent and safe tone. Never introduce personal names or protected franchise references.",
    outputConstraints: [
      "Keep each panel line under 60 characters when possible.",
      "Preserve the original meme mechanic and panel count.",
      "Provide clean, publish-ready text without meta commentary.",
    ],
    maxTokens: 160,
  },
};

export type MemeFormatMechanic =
  | "comparison"
  | "escalation"
  | "choice"
  | "statement"
  | "classic";

export interface FormatPromptTemplate {
  mechanic: MemeFormatMechanic;
  version: string;
  label: string;
  slots: readonly string[];
  instruction: string;
  promptTemplate: string;
}

/**
 * Structured prompt templates keyed by meme comedic mechanic.
 */
export const FORMAT_PROMPT_TEMPLATES: Readonly<
  Record<MemeFormatMechanic, FormatPromptTemplate>
> = {
  comparison: {
    mechanic: "comparison",
    version: "1.0.0",
    label: "Comparison (Reject vs. Prefer)",
    slots: ["rejected", "preferred"],
    instruction:
      "Contrast an outdated, exhausting, or unappealing option with a smarter, funnier, or overly simple alternative.",
    promptTemplate:
      "Write a comparison meme about {{topic}} with two short lines.\n- Rejected option: {{rejected}}\n- Preferred option: {{preferred}}\nKeep both sides under 60 characters and parallel in rhythm.",
  },
  escalation: {
    mechanic: "escalation",
    version: "1.0.0",
    label: "Escalation (Multi-Step Build)",
    slots: ["step1", "step2", "step3"],
    instruction:
      "Build comedic intensity across three escalating beats from mildly normal to absurdly intense.",
    promptTemplate:
      "Write an escalation meme about {{topic}} in three ascending tiers.\n1. Normal: {{step1}}\n2. Extra: {{step2}}\n3. Unhinged: {{step3}}\nEach beat should be noticeably bolder than the previous one.",
  },
  choice: {
    mechanic: "choice",
    version: "1.0.0",
    label: "Choice (Tough Dilemma)",
    slots: ["optionA", "optionB", "subject"],
    instruction:
      "Present two competing priorities that create an immediate, relatable dilemma for the subject.",
    promptTemplate:
      "Write a choice meme about {{topic}}.\n- Option A: {{optionA}}\n- Option B: {{optionB}}\n- Subject facing the choice: {{subject}}\nKeep the tension instant and scannable.",
  },
  statement: {
    mechanic: "statement",
    version: "1.0.0",
    label: "Statement (Bold Claim)",
    slots: ["claim"],
    instruction:
      "Deliver a single confident, slightly controversial, or hyper-specific everyday observation.",
    promptTemplate:
      "Write a bold statement meme about {{topic}}.\n- Claim: {{claim}}\nMake it punchy, standalone, and easy to read in under 3 seconds.",
  },
  classic: {
    mechanic: "classic",
    version: "1.0.0",
    label: "Classic (Top / Bottom)",
    slots: ["topText", "bottomText"],
    instruction:
      "Pair a crisp setup line at the top with a sharp payoff or twist at the bottom.",
    promptTemplate:
      "Write a classic top/bottom meme about {{topic}}.\n- Top text (setup): {{topText}}\n- Bottom text (payoff): {{bottomText}}\nKeep both lines bold-font friendly and concise.",
  },
};

export type FewShotTone =
  | "deadpan"
  | "lore_drop"
  | "wholesome"
  | "chaotic"
  | "punchy";

export interface FewShotExample {
  id: string;
  tone: FewShotTone;
  mechanic: MemeFormatMechanic;
  input: string;
  output: string;
}

/**
 * Safe, original few-shot examples containing no personal names or protected IP.
 */
export const FEW_SHOT_BANK: Readonly<
  Record<FewShotTone, readonly FewShotExample[]>
> = {
  deadpan: [
    {
      id: "deadpan-1",
      tone: "deadpan",
      mechanic: "statement",
      input: "Checking a calendar on Monday morning",
      output: "I opened my schedule for the week and decided to reschedule my optimism.",
    },
    {
      id: "deadpan-2",
      tone: "deadpan",
      mechanic: "classic",
      input: "Closing browser tabs after finishing a project",
      output: "TOP: Successfully fixed the bug after four hours | BOTTOM: Closing 37 tabs like I am disarming a satellite",
    },
  ],
  lore_drop: [
    {
      id: "lore-1",
      tone: "lore_drop",
      mechanic: "statement",
      input: "Finding a spare charger in a drawer",
      output: "Recovered an ancient relic from the cable drawer. Nobody knows its origin, only that it still charges at 100%.",
    },
    {
      id: "lore-2",
      tone: "lore_drop",
      mechanic: "escalation",
      input: "Cleaning the kitchen late at night",
      output: "1. Wiped one counter | 2. Reorganized the entire pantry | 3. Entered the final chapter of household diplomacy",
    },
  ],
  wholesome: [
    {
      id: "wholesome-1",
      tone: "wholesome",
      mechanic: "comparison",
      input: "Encouraging a teammate before a demo",
      output: "REJECTED: Pretending there are zero bugs | PREFERRED: Celebrating that the main button actually works",
    },
    {
      id: "wholesome-2",
      tone: "wholesome",
      mechanic: "classic",
      input: "Drinking water during a busy afternoon",
      output: "TOP: Thought I was running out of energy | BOTTOM: Turns out I just needed one glass of water and a stretch",
    },
  ],
  chaotic: [
    {
      id: "chaotic-1",
      tone: "chaotic",
      mechanic: "choice",
      input: "Late-night snack vs. early alarm",
      output: "OPTION A: Go to sleep at a reasonable hour | OPTION B: Toast a bagel like it is a tactical mission | SUBJECT: My brain at 1:14 AM",
    },
    {
      id: "chaotic-2",
      tone: "chaotic",
      mechanic: "escalation",
      input: "Packing for a two-day trip",
      output: "1. Two shirts | 2. Four backup socks | 3. A suitcase engineered for a sudden polar expedition",
    },
  ],
  punchy: [
    {
      id: "punchy-1",
      tone: "punchy",
      mechanic: "comparison",
      input: "Writing notes during a meeting",
      output: "REJECTED: Three-page transcript | PREFERRED: One bullet point that says 'fix later'",
    },
    {
      id: "punchy-2",
      tone: "punchy",
      mechanic: "classic",
      input: "Updating a password",
      output: "TOP: New password cannot match old password | BOTTOM: Bold of you to assume I remember either one",
    },
  ],
};

export type ModelTask =
  | "caption"
  | "alt_text"
  | "punchup"
  | "moderation"
  | "image_draft"
  | "image_hd";

export interface RouteToCheapestModelInput {
  task: ModelTask;
  allowPaid: boolean;
  maxCostUsd: number;
}

export interface ModelRouteDecision {
  task: ModelTask;
  providerId: string;
  modelId: string;
  tier: "deterministic" | "local" | "paid_low" | "paid_standard";
  estimatedCostUsd: number;
  isDeterministic: boolean;
  reason: string;
}

interface CandidateModelRoute {
  providerId: string;
  modelId: string;
  tier: ModelRouteDecision["tier"];
  estimatedCostUsd: number;
  isDeterministic: boolean;
}

const TASK_ROUTES: Readonly<Record<ModelTask, readonly CandidateModelRoute[]>> = {
  caption: [
    {
      providerId: "deterministic",
      modelId: "local-caption-rules-v1",
      tier: "deterministic",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
    {
      providerId: "openai-placeholder",
      modelId: "gpt-mini-placeholder",
      tier: "paid_low",
      estimatedCostUsd: 0.002,
      isDeterministic: false,
    },
  ],
  alt_text: [
    {
      providerId: "deterministic",
      modelId: "local-alt-text-template-v1",
      tier: "deterministic",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
    {
      providerId: "openai-placeholder",
      modelId: "gpt-mini-placeholder",
      tier: "paid_low",
      estimatedCostUsd: 0.002,
      isDeterministic: false,
    },
  ],
  punchup: [
    {
      providerId: "deterministic",
      modelId: "local-punchup-rules-v1",
      tier: "deterministic",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
    {
      providerId: "anthropic-placeholder",
      modelId: "claude-haiku-placeholder",
      tier: "paid_low",
      estimatedCostUsd: 0.002,
      isDeterministic: false,
    },
  ],
  moderation: [
    {
      providerId: "deterministic",
      modelId: "local-safety-rules-v1",
      tier: "local",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
  ],
  image_draft: [
    {
      providerId: "deterministic",
      modelId: "local-template-renderer-v1",
      tier: "deterministic",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
    {
      providerId: "stability-placeholder",
      modelId: "sd-draft-placeholder",
      tier: "paid_low",
      estimatedCostUsd: 0.02,
      isDeterministic: false,
    },
  ],
  image_hd: [
    {
      providerId: "deterministic",
      modelId: "local-template-renderer-v1",
      tier: "deterministic",
      estimatedCostUsd: 0,
      isDeterministic: true,
    },
    {
      providerId: "stability-placeholder",
      modelId: "sd-hd-placeholder",
      tier: "paid_standard",
      estimatedCostUsd: 0.06,
      isDeterministic: false,
    },
  ],
};

/**
 * Routes a generation task to the cheapest eligible model.
 * Always selects a $0 deterministic/local route when `!allowPaid` or `maxCostUsd <= 0`.
 */
export function routeToCheapestModel(
  input: RouteToCheapestModelInput
): ModelRouteDecision {
  const candidates = TASK_ROUTES[input.task];
  const zeroCostRoute =
    candidates.find((c) => c.estimatedCostUsd === 0) ?? candidates[0];

  const budgetUsd = Number.isFinite(input.maxCostUsd)
    ? Math.max(0, input.maxCostUsd)
    : 0;

  if (!input.allowPaid || budgetUsd === 0) {
    return {
      task: input.task,
      ...zeroCostRoute,
      estimatedCostUsd: 0,
      reason: !input.allowPaid
        ? "Paid providers disabled; routed to $0 deterministic/local fallback."
        : "Zero budget cap ($0); routed to $0 deterministic/local fallback.",
    };
  }

  const eligiblePaidOrFree = [...candidates]
    .filter((c) => c.estimatedCostUsd <= budgetUsd)
    .sort((a, b) => a.estimatedCostUsd - b.estimatedCostUsd);

  const selected = eligiblePaidOrFree[0] ?? zeroCostRoute;

  return {
    task: input.task,
    ...selected,
    reason:
      selected.estimatedCostUsd === 0
        ? "Selected cheapest eligible route ($0 deterministic/local)."
        : `Selected cheapest eligible route within $${budgetUsd.toFixed(4)} budget.`,
  };
}

export type ProviderErrorCode =
  | "rate_limited"
  | "auth_failed"
  | "timeout"
  | "safety_blocked"
  | "unavailable"
  | "unknown";

export interface NormalizedProviderError {
  code: ProviderErrorCode;
  retryable: boolean;
  userMessage: string;
}

function extractRawErrorInfo(raw: unknown): {
  status?: number;
  signal: string;
} {
  if (typeof raw === "number") {
    return { status: raw, signal: String(raw) };
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const numeric = Number(trimmed);
    return {
      status: Number.isInteger(numeric) ? numeric : undefined,
      signal: trimmed.toLowerCase(),
    };
  }

  if (raw instanceof Error) {
    const errWithProps = raw as Error & {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
    };
    const rawStatus = errWithProps.status ?? errWithProps.statusCode;
    const status =
      typeof rawStatus === "number" && Number.isFinite(rawStatus)
        ? rawStatus
        : undefined;
    const signal = [raw.name, String(errWithProps.code ?? ""), raw.message]
      .join(" ")
      .toLowerCase();
    return { status, signal };
  }

  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const rawStatus = obj.status ?? obj.statusCode;
    const status =
      typeof rawStatus === "number" && Number.isFinite(rawStatus)
        ? rawStatus
        : typeof rawStatus === "string" && /^\d{3}$/.test(rawStatus.trim())
          ? Number(rawStatus.trim())
          : undefined;
    const signal = [
      String(obj.code ?? ""),
      String(obj.type ?? ""),
      String(obj.name ?? ""),
      String(obj.error ?? ""),
      String(obj.message ?? ""),
    ]
      .join(" ")
      .toLowerCase();
    return { status, signal };
  }

  return { signal: "" };
}

/**
 * Normalizes heterogeneous AI provider errors into a unified, UI-safe taxonomy.
 */
export function normalizeProviderError(raw: unknown): NormalizedProviderError {
  const { status, signal } = extractRawErrorInfo(raw);

  if (
    status === 429 ||
    /\b(429|rate[_ -]?limit|too many requests|quota)\b/.test(signal)
  ) {
    return {
      code: "rate_limited",
      retryable: true,
      userMessage:
        "Too many requests right now. Please wait a moment and try again.",
    };
  }

  if (
    status === 401 ||
    /\b(401|unauthorized|invalid[_ -]?api[_ -]?key|auth(?:entication)?[_ -]?failed)\b/.test(
      signal
    )
  ) {
    return {
      code: "auth_failed",
      retryable: false,
      userMessage:
        "The AI provider could not verify credentials. Use the manual editor or contact support.",
    };
  }

  if (
    status === 408 ||
    status === 504 ||
    /\b(timeout|timed[_ -]?out|etimedout|deadline[_ -]?exceeded|abort(?:ed|error)?)\b/.test(
      signal
    )
  ) {
    return {
      code: "timeout",
      retryable: true,
      userMessage:
        "The request timed out before finishing. Please try again in a moment.",
    };
  }

  if (
    /\b(safety[_ -]?blocked|safety|content[_ -]?filter|moderation[_ -]?blocked|policy[_ -]?violation)\b/.test(
      signal
    )
  ) {
    return {
      code: "safety_blocked",
      retryable: false,
      userMessage:
        "This prompt was blocked by safety filters. Rephrase it and try again.",
    };
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    /\b(unavailable|service[_ -]?unavailable|overloaded|bad[_ -]?gateway|econnrefused|network[_ -]?error)\b/.test(
      signal
    )
  ) {
    return {
      code: "unavailable",
      retryable: true,
      userMessage:
        "The AI service is temporarily unavailable. You can retry shortly or continue editing manually.",
    };
  }

  return {
    code: "unknown",
    retryable: false,
    userMessage:
      "Something went wrong while generating content. Please try again or use the manual editor.",
  };
}
