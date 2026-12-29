import { useId, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Coins,
  Layers,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { DEFAULT_AI_SPEND_CAP_USD, PRICING_TIERS } from "@meme/shared";
import { cn } from "../lib/utils";
import { AuroraHero } from "./AuroraHero";

export type WaitlistMode = "pre-launch" | "live";

export type WaitlistSubmitState = "idle" | "submitting" | "success" | "error";

export interface WaitlistEmailValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export interface HonestCopySection {
  id: "pricing" | "limits" | "errors" | "onboarding";
  title: string;
  summary: string;
  bullets: readonly string[];
}

export interface WaitlistLandingProps {
  /** Switch between pre-launch waitlist capture and live launch CTAs (PRJ-5252). */
  mode?: WaitlistMode;
  /** Initial email input value (useful for controlled tests or prefill). */
  initialEmail?: string;
  /** Initial submission state (useful for SSR previews and tests). */
  initialStatus?: WaitlistSubmitState;
  /** Initial error message shown when status is "error". */
  initialError?: string | null;
  /** Email echoed inside the success confirmation banner. */
  initialSubmittedEmail?: string | null;
  /** Async or sync handler invoked with the normalized email address. */
  onSubmitEmail?: (email: string) => Promise<void> | void;
  /** Action triggered in live mode to open the editor. */
  onLaunchEditor?: () => void;
  /** Action triggered to browse built-in templates. */
  onBrowseTemplates?: () => void;
  /** Optional container classes. */
  className?: string;
}

export const WAITLIST_MAX_EMAIL_LENGTH = 254;
export const WAITLIST_MAX_LOCAL_LENGTH = 64;
export const WAITLIST_EMAIL_STORAGE_KEY = "meme-studio:waitlist-email";

const FREE_PRICE_USD = PRICING_TIERS.free.monthlyPriceUsd;
const PRO_PRICE_USD = PRICING_TIERS.pro.monthlyPriceUsd;

/**
 * Honest `$0` free-forever copy covering pricing, limits, errors, and onboarding (PRJ-5296).
 * Every bullet reflects actual enforced repo behavior with zero dark patterns.
 */
export const HONEST_COPY_SECTIONS: readonly HonestCopySection[] = [
  {
    id: "pricing",
    title: "Pricing — $0 free forever",
    summary: `Core meme creation is $${FREE_PRICE_USD} with no account, no card, and no watermark.`,
    bullets: [
      `Anonymous and Free accounts: $${FREE_PRICE_USD}/month forever with unlimited local template edits.`,
      "Watermark-free PNG, JPEG, and WebP exports directly in your browser.",
      `Default AI spend cap is $${DEFAULT_AI_SPEND_CAP_USD} — paid AI calls stay off unless you explicitly approve them.`,
      `If you ever choose the optional Pro tier ($${PRO_PRICE_USD}/month), total cost is shown upfront and you can cancel anytime.`,
    ],
  },
  {
    id: "limits",
    title: "Real limits, stated plainly",
    summary: "No surprise throttles or hidden paywalls — here is what we actually enforce.",
    bullets: [
      "Anonymous BYO image uploads stay local in your browser and are never sent to our servers.",
      "Saved and shared memes hosted on R2 have an 8 MB upload cap per image.",
      "API routes enforce rate limits and return HTTP 429 with Retry-After and RateLimit-* headers when reached.",
      "Automated captions for @unsolicited.lore.drops must contain zero personal names.",
    ],
  },
  {
    id: "errors",
    title: "Clear errors & quick recovery",
    summary: "When something breaks, errors tell you what happened and how to fix it.",
    bullets: [
      "Blank or blocked export: re-upload a local PNG/JPEG/WebP file or pick a built-in template if a remote image tainted the canvas.",
      "HTTP 402 approval_required: paid AI is blocked by the $0 default cap — switch to deterministic captions ($0) or approve spend first.",
      "HTTP 401/403 on API/MCP: check that your scoped meme_* API key is valid and unrevoked; never paste keys into memes or issues.",
      "HTTP 429 Too Many Requests: pause until the Retry-After window clears before retrying.",
    ],
  },
  {
    id: "onboarding",
    title: "Start in three honest steps",
    summary: "No mandatory tour, no sign-up wall, and no surprise marketing opt-ins.",
    bullets: [
      "1. Pick a built-in original/CC0 template or drop in your own local image.",
      "2. Edit text layers directly or run $0 deterministic captioning with safety checks.",
      "3. Export a clean, watermark-free image — sign in only if you want saved links or API keys.",
    ],
  },
] as const;

const SECTION_ICONS = {
  pricing: Coins,
  limits: ShieldCheck,
  errors: Wrench,
  onboarding: Layers,
} as const;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const LOCAL_PART_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const TLD_PATTERN = /^[a-z]{2,63}$/i;

/**
 * Validates and normalizes a waitlist email address with honest, actionable errors.
 */
export function validateWaitlistEmail(raw: string): WaitlistEmailValidationResult {
  const normalized = raw.trim().toLowerCase();

  if (normalized.length === 0) {
    return {
      valid: false,
      normalized,
      error: "Enter an email address to join the waitlist.",
    };
  }

  if (CONTROL_CHAR_PATTERN.test(normalized) || /\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "Remove any spaces or invalid characters from your email address.",
    };
  }

  if (normalized.length > WAITLIST_MAX_EMAIL_LENGTH) {
    return {
      valid: false,
      normalized,
      error: `Email addresses must be ${WAITLIST_MAX_EMAIL_LENGTH} characters or fewer.`,
    };
  }

  const atIndex = normalized.indexOf("@");
  if (atIndex === -1 || atIndex !== normalized.lastIndexOf("@")) {
    return {
      valid: false,
      normalized,
      error: "Enter a valid email address with a single @ symbol.",
    };
  }

  const localPart = normalized.slice(0, atIndex);
  const domainPart = normalized.slice(atIndex + 1);

  if (
    localPart.length === 0 ||
    localPart.length > WAITLIST_MAX_LOCAL_LENGTH ||
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    !LOCAL_PART_PATTERN.test(localPart)
  ) {
    return {
      valid: false,
      normalized,
      error: "Check the part of your email address before the @ symbol.",
    };
  }

  if (
    domainPart.length === 0 ||
    domainPart.startsWith(".") ||
    domainPart.endsWith(".") ||
    domainPart.includes("..")
  ) {
    return {
      valid: false,
      normalized,
      error: "Enter a valid domain after the @ symbol (for example, name@example.com).",
    };
  }

  const labels = domainPart.split(".");
  if (labels.length < 2) {
    return {
      valid: false,
      normalized,
      error: "Include a domain extension after the @ symbol (for example, .com or .website).",
    };
  }

  const tld = labels[labels.length - 1];
  if (!TLD_PATTERN.test(tld) || !labels.every((label) => DOMAIN_LABEL_PATTERN.test(label))) {
    return {
      valid: false,
      normalized,
      error: "Enter a valid email domain (for example, name@example.com).",
    };
  }

  return {
    valid: true,
    normalized,
    error: null,
  };
}

/**
 * Pre-launch waitlist and launch landing page component (PRJ-5252) with
 * reduced-motion-safe micro-interactions (PRJ-5295) and honest `$0` copy (PRJ-5296).
 */
export function WaitlistLanding({
  mode = "pre-launch",
  initialEmail = "",
  initialStatus = "idle",
  initialError = null,
  initialSubmittedEmail = null,
  onSubmitEmail,
  onLaunchEditor,
  onBrowseTemplates,
  className,
}: WaitlistLandingProps) {
  const headingId = useId();
  const emailInputId = useId();
  const emailHintId = useId();
  const emailErrorId = useId();
  const statusRegionId = useId();

  const [email, setEmail] = useState(initialEmail);
  const [status, setStatus] = useState<WaitlistSubmitState>(initialStatus);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(
    initialSubmittedEmail
  );

  const isSubmitting = status === "submitting";
  const hasError = status === "error" && Boolean(errorMessage);
  const describedBy = hasError ? `${emailHintId} ${emailErrorId}` : emailHintId;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const validation = validateWaitlistEmail(email);
    if (!validation.valid) {
      setStatus("error");
      setErrorMessage(validation.error);
      return;
    }

    setStatus("submitting");
    setErrorMessage(null);

    try {
      await onSubmitEmail?.(validation.normalized);
      setSubmittedEmail(validation.normalized);
      setEmail(validation.normalized);
      setStatus("success");
    } catch (error) {
      const detail =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "We could not save your email right now. Check your connection and try again.";
      setStatus("error");
      setErrorMessage(detail);
    }
  };

  return (
    <div
      data-waitlist-landing=""
      data-mode={mode}
      className={cn("mx-auto w-full max-w-5xl space-y-10 px-4 py-8 sm:px-6 sm:py-12", className)}
    >
      <AuroraHero
        intensity="subtle"
        as="section"
        className="rounded-3xl border border-zinc-800/80 bg-zinc-950/80 px-6 py-10 shadow-2xl sm:px-10 sm:py-14"
      >
        <div className="mx-auto max-w-2xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-200">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {mode === "pre-launch"
                ? "Closed beta invites · $0 free forever"
                : "Now live · $0 free forever"}
            </span>
          </div>

          <h1
            id={headingId}
            className="mt-5 text-3xl font-bold tracking-tight text-zinc-50 sm:text-5xl"
          >
            Crisp memes for humans and AI agents.
          </h1>

          <p className="mt-4 text-base leading-relaxed text-zinc-300 sm:text-lg">
            Make watermark-free memes right in your browser using original and CC0 templates
            or your own local images. No account required, no credit card, and a{" "}
            <strong className="font-semibold text-zinc-100">
              ${DEFAULT_AI_SPEND_CAP_USD} default AI spend cap
            </strong>
            .
          </p>

          {mode === "pre-launch" ? (
            <div className="mt-8 rounded-2xl border border-zinc-800/90 bg-zinc-900/75 p-5 text-left shadow-lg backdrop-blur-sm sm:p-6">
              {status === "success" && submittedEmail ? (
                <div
                  id={statusRegionId}
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-sm font-semibold text-zinc-100">
                        You are on the invite list.
                      </p>
                      <p className="mt-1 text-sm text-zinc-300">
                        We saved <span className="font-mono text-zinc-100">{submittedEmail}</span>.
                        We will only send beta-wave and launch updates — no spam, and you can
                        opt out anytime.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("idle");
                      setErrorMessage(null);
                    }}
                    className={cn(
                      "shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200",
                      "transition-[background-color,border-color,transform] duration-150 hover:border-zinc-600 hover:bg-zinc-800 active:scale-[0.98]",
                      "motion-reduce:transition-none motion-reduce:transform-none",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 cursor-pointer"
                    )}
                  >
                    Use another email
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-3">
                  <label
                    htmlFor={emailInputId}
                    className="block text-sm font-medium text-zinc-100"
                  >
                    Email address for beta invite
                  </label>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <Mail
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                      />
                      <input
                        id={emailInputId}
                        name="email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        disabled={isSubmitting}
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          if (status === "error") {
                            setStatus("idle");
                            setErrorMessage(null);
                          }
                        }}
                        aria-invalid={hasError ? "true" : undefined}
                        aria-describedby={describedBy}
                        placeholder="you@example.com"
                        className={cn(
                          "w-full rounded-xl border bg-zinc-950 py-2.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500",
                          "transition-[border-color,box-shadow] duration-150 motion-reduce:transition-none",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950",
                          "disabled:cursor-not-allowed disabled:opacity-60",
                          hasError
                            ? "border-rose-500/80 focus-visible:ring-rose-400"
                            : "border-zinc-700 hover:border-zinc-600"
                        )}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={cn(
                        "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white",
                        "transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-indigo-400 active:scale-[0.98]",
                        "motion-reduce:transition-none motion-reduce:transform-none",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950",
                        "disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 cursor-pointer"
                      )}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                          Joining…
                        </>
                      ) : (
                        <>
                          Join waitlist
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>

                  <p id={emailHintId} className="text-xs leading-relaxed text-zinc-400">
                    Used only for beta-wave and launch invites. No spam, no third-party
                    trackers, and you can unsubscribe anytime.
                  </p>

                  {hasError && errorMessage && (
                    <p
                      id={emailErrorId}
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
                    >
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300"
                        aria-hidden="true"
                      />
                      <span>{errorMessage}</span>
                    </p>
                  )}
                </form>
              )}
            </div>
          ) : (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onLaunchEditor}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white",
                  "transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-indigo-400 active:scale-[0.98]",
                  "motion-reduce:transition-none motion-reduce:transform-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 cursor-pointer"
                )}
              >
                Open editor — $0 free
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onBrowseTemplates}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900/90 px-5 py-2.5 text-sm font-medium text-zinc-100",
                  "transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-zinc-600 hover:bg-zinc-800 active:scale-[0.98]",
                  "motion-reduce:transition-none motion-reduce:transform-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 cursor-pointer"
                )}
              >
                Browse templates
              </button>
            </div>
          )}

          <ul
            aria-label="Core guarantees"
            className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-zinc-400"
          >
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              $0 free forever
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              Watermark-free export
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              No account required
            </li>
          </ul>
        </div>
      </AuroraHero>

      <section
        aria-label="Transparent pricing, limits, errors, and onboarding"
        className="grid gap-4 sm:grid-cols-2"
      >
        {HONEST_COPY_SECTIONS.map((section) => {
          const Icon = SECTION_ICONS[section.id];
          const sectionHeadingId = `${headingId}-${section.id}`;
          return (
            <article
              key={section.id}
              data-copy-section={section.id}
              aria-labelledby={sectionHeadingId}
              className={cn(
                "rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-5",
                "transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-zinc-700",
                "motion-reduce:transition-none motion-reduce:transform-none"
              )}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2
                  id={sectionHeadingId}
                  className="text-base font-semibold tracking-tight text-zinc-100"
                >
                  {section.title}
                </h2>
              </div>

              <p className="mt-2.5 text-sm leading-relaxed text-zinc-300">
                {section.summary}
              </p>

              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-400">
                {section.bullets.map((bullet) => (
                  <li key={bullet} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400/80"
                    />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </section>
    </div>
  );
}
