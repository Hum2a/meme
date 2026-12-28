import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileQuestion,
  RotateCcw,
  Sparkles,
  UploadCloud,
  WifiOff,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";

export type ErrorStateVariant = "not-found" | "offline" | "upload-failed";

export interface ErrorStateViewProps {
  variant: ErrorStateVariant;
  title?: string;
  description?: string;
  detail?: string;
  onPrimaryAction?: () => void;
  primaryActionLabel?: string;
  onSecondaryAction?: () => void;
  secondaryActionLabel?: string;
  className?: string;
}

interface VariantPreset {
  badge: string;
  title: string;
  description: string;
  primaryLabel: string;
  icon: ReactNode;
  accentClass: string;
}

const ERROR_VARIANT_PRESETS: Record<ErrorStateVariant, VariantPreset> = {
  "not-found": {
    badge: "404 · Not found",
    title: "We couldn't find that meme",
    description:
      "The link may be expired, renamed, or deleted. Head back to browse templates and start fresh.",
    primaryLabel: "Back to templates",
    icon: <FileQuestion className="h-6 w-6 text-indigo-300" aria-hidden="true" />,
    accentClass: "border-indigo-500/30 bg-indigo-500/10",
  },
  offline: {
    badge: "Offline",
    title: "You're currently offline",
    description:
      "Check your internet connection and retry. Any local canvas edits stay right here in your browser.",
    primaryLabel: "Try again",
    icon: <WifiOff className="h-6 w-6 text-amber-300" aria-hidden="true" />,
    accentClass: "border-amber-500/30 bg-amber-500/10",
  },
  "upload-failed": {
    badge: "Upload failed",
    title: "Couldn't upload your image",
    description:
      "The file may be too large or the upload timed out. Try a PNG, JPEG, or WebP under 10 MB.",
    primaryLabel: "Retry upload",
    icon: <UploadCloud className="h-6 w-6 text-rose-300" aria-hidden="true" />,
    accentClass: "border-rose-500/30 bg-rose-500/10",
  },
};

/**
 * Reusable empty/error state card covering 404, offline, and upload failure flows.
 */
export function ErrorStateView({
  variant,
  title,
  description,
  detail,
  onPrimaryAction,
  primaryActionLabel,
  onSecondaryAction,
  secondaryActionLabel,
  className,
}: ErrorStateViewProps) {
  const preset = ERROR_VARIANT_PRESETS[variant];
  const resolvedPrimaryLabel = primaryActionLabel ?? preset.primaryLabel;

  return (
    <section
      role="alert"
      data-variant={variant}
      className={cn(
        "mx-auto flex w-full max-w-md flex-col items-center rounded-2xl border border-zinc-800/80 bg-zinc-900/70 px-6 py-8 text-center shadow-xl backdrop-blur-sm",
        className
      )}
    >
      <div
        className={cn(
          "mb-4 flex h-12 w-12 items-center justify-center rounded-xl border",
          preset.accentClass
        )}
      >
        {preset.icon}
      </div>

      <span className="mb-2 inline-flex items-center rounded-full border border-zinc-800 bg-zinc-950/70 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
        {preset.badge}
      </span>

      <h2 className="text-lg font-semibold tracking-tight text-zinc-100">
        {title ?? preset.title}
      </h2>

      <p className="mt-2 text-sm leading-relaxed text-zinc-400">
        {description ?? preset.description}
      </p>

      {detail && (
        <p className="mt-3 w-full rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 font-mono text-xs text-zinc-400">
          {detail}
        </p>
      )}

      {(onPrimaryAction || onSecondaryAction) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {onPrimaryAction && (
            <button
              type="button"
              onClick={onPrimaryAction}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white",
                "transition-colors duration-150 hover:bg-indigo-400",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
              )}
            >
              {variant === "not-found" ? (
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              )}
              {resolvedPrimaryLabel}
            </button>
          )}
          {onSecondaryAction && secondaryActionLabel && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/90 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200",
                "transition-colors duration-150 hover:border-zinc-600 hover:bg-zinc-800 hover:text-white",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
              )}
            >
              {secondaryActionLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  target?: string;
}

export const ONBOARDING_STORAGE_KEY = "meme-studio:onboarding-dismissed";

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    id: "pick-template",
    title: "Pick a template or upload",
    description:
      "Start from a classic template in the marquee or drop in your own PNG, JPEG, or WebP.",
    target: "template-picker",
  },
  {
    id: "add-caption",
    title: "Dial in your captions",
    description:
      "Type top and bottom text, drag layers directly on the canvas, and toggle the crosshair for pixel precision.",
    target: "editor-canvas",
  },
  {
    id: "export-share",
    title: "Export or remix anytime",
    description:
      "Download a crisp image or copy a shareable link so friends can remix your creation.",
    target: "export-controls",
  },
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Safely checks whether first-meme onboarding coach marks should be shown.
 */
export function shouldShowOnboarding(
  storage: StorageLike | null = resolveDefaultStorage(),
  key: string = ONBOARDING_STORAGE_KEY
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const value = storage.getItem(key);
    return value !== "true" && value !== "1";
  } catch {
    return false;
  }
}

/**
 * Safely persists that the user dismissed or completed onboarding.
 */
export function markOnboardingDismissed(
  storage: StorageLike | null = resolveDefaultStorage(),
  key: string = ONBOARDING_STORAGE_KEY
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(key, "true");
    return true;
  } catch {
    return false;
  }
}

export interface OnboardingCoachMarksProps {
  steps?: readonly OnboardingStep[];
  initialStep?: number;
  open?: boolean;
  persistDismissal?: boolean;
  storageKey?: string;
  onStepChange?: (stepIndex: number, step: OnboardingStep) => void;
  onComplete?: () => void;
  onSkip?: () => void;
  className?: string;
}

/**
 * Step-by-step coach mark card guiding users through creating their first meme.
 */
export function OnboardingCoachMarks({
  steps = ONBOARDING_STEPS,
  initialStep = 0,
  open = true,
  persistDismissal = true,
  storageKey = ONBOARDING_STORAGE_KEY,
  onStepChange,
  onComplete,
  onSkip,
  className,
}: OnboardingCoachMarksProps) {
  const safeInitial = Math.min(
    Math.max(initialStep, 0),
    Math.max(steps.length - 1, 0)
  );
  const [stepIndex, setStepIndex] = useState(safeInitial);
  const [dismissed, setDismissed] = useState(false);

  if (!open || dismissed || steps.length === 0) {
    return null;
  }

  const currentStep = steps[stepIndex] ?? steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  const handleSkip = () => {
    if (persistDismissal) {
      markOnboardingDismissed(undefined, storageKey);
    }
    setDismissed(true);
    onSkip?.();
  };

  const handleBack = () => {
    if (isFirst) return;
    const nextIndex = stepIndex - 1;
    setStepIndex(nextIndex);
    onStepChange?.(nextIndex, steps[nextIndex]);
  };

  const handleNext = () => {
    if (isLast) {
      if (persistDismissal) {
        markOnboardingDismissed(undefined, storageKey);
      }
      setDismissed(true);
      onComplete?.();
      return;
    }
    const nextIndex = stepIndex + 1;
    setStepIndex(nextIndex);
    onStepChange?.(nextIndex, steps[nextIndex]);
  };

  return (
    <aside
      role="dialog"
      aria-label="First meme walkthrough"
      data-step-id={currentStep.id}
      className={cn(
        "w-full max-w-sm rounded-2xl border border-indigo-500/35 bg-zinc-900/95 p-5 text-left shadow-2xl shadow-black/40 backdrop-blur-md",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Step {stepIndex + 1} of {steps.length}
        </span>
        <button
          type="button"
          onClick={handleSkip}
          aria-label="Skip onboarding"
          className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <h3 className="mt-3 text-base font-semibold tracking-tight text-zinc-100">
        {currentStep.title}
      </h3>
      <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
        {currentStep.description}
      </p>

      <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
        {steps.map((step, index) => (
          <span
            key={step.id}
            className={cn(
              "h-1.5 rounded-full transition-all duration-150 motion-reduce:transition-none",
              index === stepIndex ? "w-6 bg-indigo-400" : "w-1.5 bg-zinc-700"
            )}
          />
        ))}
      </div>

      <div className="mt-5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleSkip}
          className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
        >
          Skip
        </button>

        <div className="flex items-center gap-2">
          {!isFirst && (
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/90 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
          )}
          <button
            type="button"
            onClick={handleNext}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
          >
            {isLast ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Done
              </>
            ) : (
              <>
                Next
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
