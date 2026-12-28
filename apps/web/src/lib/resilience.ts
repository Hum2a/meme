export const DRAFT_STORAGE_KEY = "meme-editor-draft-v1";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface EditorDraft {
  templateId: string;
  savedAt: number;
  [key: string]: unknown;
}

function isValidDraft(value: unknown): value is EditorDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.templateId === "string" &&
    candidate.templateId.trim().length > 0 &&
    typeof candidate.savedAt === "number" &&
    Number.isFinite(candidate.savedAt) &&
    candidate.savedAt >= 0
  );
}

/**
 * Persist an editor draft to a Storage-compatible object.
 * Swallows quota, security, and serialization errors and returns `false` on failure.
 */
export function saveDraftToStorage(
  storage: StorageLike | null | undefined,
  draft: EditorDraft,
): boolean {
  if (!storage || !isValidDraft(draft)) {
    return false;
  }
  try {
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/**
 * Load and validate an editor draft from a Storage-compatible object.
 * Returns `null` when missing, corrupted, invalid, or when storage throws.
 */
export function loadDraftFromStorage<T extends EditorDraft = EditorDraft>(
  storage: StorageLike | null | undefined,
): T | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDraft(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * Remove the saved editor draft from a Storage-compatible object.
 * Swallows storage errors and returns `false` on failure.
 */
export function clearDraftFromStorage(
  storage: StorageLike | null | undefined,
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(DRAFT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Execute an async operation with exponential backoff retries (`baseDelayMs * 2^attempt`).
 * Re-throws the last encountered error after the final attempt fails.
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, Math.floor(options.attempts ?? 3));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 200);
  const sleep = options.sleep ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts - 1) {
        await sleep(baseDelayMs * 2 ** attempt);
      }
    }
  }
  throw lastError;
}

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
}

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    id: "pick-template",
    title: "Pick a template",
    description: "Choose a meme format from the gallery to start your canvas.",
  },
  {
    id: "edit-text",
    title: "Edit text",
    description: "Customize captions, fonts, colors, or text effects.",
  },
  {
    id: "try-lore-mode",
    title: "Try Lore Mode",
    description: "Generate context-aware caption ideas with Lore Mode.",
  },
  {
    id: "export-png",
    title: "Export PNG",
    description: "Download a crisp PNG ready to share.",
  },
  {
    id: "explore-agent-mcp",
    title: "Explore Agent / MCP",
    description: "Connect AI agents using the built-in MCP tools.",
  },
];

export interface OnboardingProgress {
  completed: number;
  total: number;
  percent: number;
  isComplete: boolean;
  nextStep: OnboardingStep | null;
}

/**
 * Compute onboarding progress from a collection of completed step IDs.
 * Deduplicates and ignores unknown IDs so progress is always clamped to 0..100%.
 */
export function getOnboardingProgress(
  completedIds: Iterable<string>,
): OnboardingProgress {
  const completedSet = new Set(completedIds);
  const total = ONBOARDING_STEPS.length;
  let completed = 0;
  let nextStep: OnboardingStep | null = null;

  for (const step of ONBOARDING_STEPS) {
    if (completedSet.has(step.id)) {
      completed += 1;
    } else if (nextStep === null) {
      nextStep = step;
    }
  }

  const clampedCompleted = Math.min(total, Math.max(0, completed));
  const percent = total === 0 ? 100 : Math.min(100, Math.round((clampedCompleted / total) * 100));

  return {
    completed: clampedCompleted,
    total,
    percent,
    isComplete: total > 0 && clampedCompleted === total,
    nextStep,
  };
}

export interface ChangelogEntry {
  id: string;
  milestone: string;
  date: string;
  title: string;
  highlights: readonly string[];
}

/**
 * User-facing release highlights labeled by date and milestone (no hardcoded release version).
 */
export const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    id: "resilience-and-guidance",
    milestone: "Workspace Polish",
    date: "2026-12",
    title: "Autosave, export retries, onboarding, and changelog",
    highlights: [
      "Local draft autosave with safe storage recovery for quota and private-browsing limits.",
      "Exponential backoff retry helper for more resilient exports.",
      "Interactive onboarding checklist helpers and user-facing changelog highlights.",
    ],
  },
  {
    id: "observability-and-feedback",
    milestone: "Operations & Support",
    date: "2026-12",
    title: "Admin observability and feedback widget",
    highlights: [
      "Admin observability views for monitoring runtime health and usage.",
      "In-app feedback widget for reporting bugs and suggesting improvements.",
    ],
  },
  {
    id: "agent-mcp-tools",
    milestone: "Agent Workflows",
    date: "2026-12",
    title: "Expanded MCP integration",
    highlights: [
      "17 MCP tools available for automated template browsing, editing, and rendering.",
    ],
  },
  {
    id: "creative-tools",
    milestone: "Editor & Media",
    date: "2026-12",
    title: "Rich text styling, image editing, and template library",
    highlights: [
      "Interactive meme editor backed by 44 built-in templates.",
      "Text effects including arc text and gradient fills.",
      "Image crop, mask, adjustments, and SVG sanitization.",
    ],
  },
];
