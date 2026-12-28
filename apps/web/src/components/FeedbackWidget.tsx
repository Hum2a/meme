import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Lightbulb,
  MessageSquare,
  Send,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";

export type FeedbackCategory = "bug" | "idea" | "content";

export interface FeedbackWidgetProps {
  /** Optional custom telemetry endpoint. Defaults to `/api/v1/telemetry`. */
  endpoint?: string;
  /** Optional extra classes applied to the floating trigger button. */
  className?: string;
}

interface CapturedContext {
  route: string;
  viewport: string;
  online: boolean;
}

type SubmitStatus = "idle" | "submitting" | "success" | "error";

const MIN_MESSAGE_LENGTH = 5;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_ROUTE_LENGTH = 200;

const CATEGORY_OPTIONS: ReadonlyArray<{
  id: FeedbackCategory;
  label: string;
  placeholder: string;
  icon: typeof Bug;
}> = [
  {
    id: "bug",
    label: "Bug",
    placeholder: "Describe what went wrong and how to reproduce it...",
    icon: Bug,
  },
  {
    id: "idea",
    label: "Idea",
    placeholder: "Share a feature request or workflow improvement...",
    icon: Lightbulb,
  },
  {
    id: "content",
    label: "Content",
    placeholder: "Tell us about a template, caption, or asset issue...",
    icon: FileText,
  },
];

function captureSafeContext(): CapturedContext {
  if (typeof window === "undefined") {
    return { route: "/", viewport: "0x0", online: true };
  }
  const route = (window.location.pathname || "/").slice(0, MAX_ROUTE_LENGTH);
  const viewport = `${window.innerWidth}x${window.innerHeight}`;
  const online = typeof navigator !== "undefined" ? navigator.onLine : true;
  return { route, viewport, online };
}

export function FeedbackWidget({
  endpoint = "/api/v1/telemetry",
  className,
}: FeedbackWidgetProps) {
  const titleId = useId();
  const messageId = useId();
  const contextPanelId = useId();

  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<FeedbackCategory>("idea");
  const [message, setMessage] = useState("");
  const [includeContext, setIncludeContext] = useState(true);
  const [showContextDetails, setShowContextDetails] = useState(false);
  const [context, setContext] = useState<CapturedContext>(captureSafeContext);
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);

  const openModal = useCallback(() => {
    setContext(captureSafeContext());
    setErrorText(null);
    if (status === "success") {
      setStatus("idle");
      setMessage("");
    }
    setOpen(true);
  }, [status]);

  const closeModal = useCallback(() => {
    if (status === "submitting") return;
    setOpen(false);
  }, [status]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, closeModal]);

  const trimmedLength = message.trim().length;
  const isValid =
    trimmedLength >= MIN_MESSAGE_LENGTH && message.length <= MAX_MESSAGE_LENGTH;
  const activeOption =
    CATEGORY_OPTIONS.find((opt) => opt.id === category) ?? CATEGORY_OPTIONS[0];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < MIN_MESSAGE_LENGTH) {
      setErrorText(
        `Please enter at least ${MIN_MESSAGE_LENGTH} characters.`
      );
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setErrorText(
        `Feedback must be ${MAX_MESSAGE_LENGTH} characters or fewer.`
      );
      return;
    }

    const snapshot = captureSafeContext();
    setContext(snapshot);
    setStatus("submitting");
    setErrorText(null);

    // Payload conforms strictly to TelemetryEventSchema in apps/api/src/lib/admin.ts
    // Zero cookies, auth tokens, query strings, or PII are attached.
    const payload = {
      kind: category === "bug" ? ("client_error" as const) : ("perf_mark" as const),
      name: `feedback:${category}`,
      route: includeContext ? snapshot.route : undefined,
      message: trimmed.slice(0, MAX_MESSAGE_LENGTH),
      timestamp: new Date().toISOString(),
      meta: {
        category,
        contextIncluded: includeContext,
        ...(includeContext
          ? {
              route: snapshot.route,
              viewport: snapshot.viewport,
              online: snapshot.online,
            }
          : {}),
      },
    };

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }

      setStatus("success");
    } catch (err) {
      setStatus("error");
      setErrorText(
        err instanceof Error && err.message
          ? `Could not send feedback: ${err.message}`
          : "Could not send feedback. Please try again."
      );
    }
  };

  const handleReset = () => {
    setMessage("");
    setStatus("idle");
    setErrorText(null);
    setContext(captureSafeContext());
  };

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        aria-label="Send feedback"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-xs font-medium text-zinc-200 shadow-xl shadow-black/40 backdrop-blur-md transition-all duration-150 hover:border-indigo-500/50 hover:bg-zinc-900 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer",
          className
        )}
      >
        <MessageSquare className="h-3.5 w-3.5 text-indigo-400" />
        <span className="hidden sm:inline">Feedback</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-400">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id={titleId}
                    className="text-base font-bold tracking-tight text-zinc-100"
                  >
                    Send Feedback
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Help us improve the meme editor
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={status === "submitting"}
                aria-label="Close feedback dialog"
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {status === "success" ? (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Thanks for the feedback!
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Your {category} note has been recorded.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleReset}
                  >
                    Send another
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={closeModal}
                  >
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Category
                  </span>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Feedback category"
                  >
                    {CATEGORY_OPTIONS.map((option) => {
                      const Icon = option.icon;
                      const active = category === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setCategory(option.id)}
                          disabled={status === "submitting"}
                          className={cn(
                            "inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all duration-150 cursor-pointer disabled:opacity-50",
                            active
                              ? "border-indigo-500/60 bg-indigo-600/20 text-indigo-200 shadow-sm shadow-indigo-500/10"
                              : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={messageId}
                      className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500"
                    >
                      Message
                    </label>
                    <span
                      className={cn(
                        "font-mono text-[10px]",
                        message.length > MAX_MESSAGE_LENGTH
                          ? "text-rose-400"
                          : "text-zinc-500"
                      )}
                    >
                      {message.length}/{MAX_MESSAGE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id={messageId}
                    value={message}
                    onChange={(event) => {
                      setMessage(event.target.value);
                      if (errorText) setErrorText(null);
                    }}
                    minLength={MIN_MESSAGE_LENGTH}
                    maxLength={MAX_MESSAGE_LENGTH}
                    rows={4}
                    required
                    disabled={status === "submitting"}
                    placeholder={activeOption.placeholder}
                    className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 disabled:opacity-50"
                  />
                  {trimmedLength > 0 && trimmedLength < MIN_MESSAGE_LENGTH && (
                    <p className="text-[11px] text-amber-400">
                      Enter at least {MIN_MESSAGE_LENGTH - trimmedLength} more{" "}
                      {MIN_MESSAGE_LENGTH - trimmedLength === 1
                        ? "character"
                        : "characters"}
                      .
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeContext}
                        onChange={(event) =>
                          setIncludeContext(event.target.checked)
                        }
                        disabled={status === "submitting"}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-950 accent-indigo-500"
                      />
                      <span>Include basic context</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowContextDetails((prev) => !prev)}
                      aria-expanded={showContextDetails}
                      aria-controls={contextPanelId}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 cursor-pointer"
                    >
                      <span>{showContextDetails ? "Hide" : "Preview"}</span>
                      {showContextDetails ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {showContextDetails && (
                    <div
                      id={contextPanelId}
                      className="mt-2.5 space-y-1.5 border-t border-zinc-800/80 pt-2 text-[11px] text-zinc-400"
                    >
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[10px]">
                        <dt className="text-zinc-500">route</dt>
                        <dd className="truncate text-zinc-200">
                          {context.route}
                        </dd>
                        <dt className="text-zinc-500">viewport</dt>
                        <dd className="text-zinc-200">{context.viewport}</dd>
                        <dt className="text-zinc-500">online</dt>
                        <dd
                          className={
                            context.online
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }
                        >
                          {context.online ? "true" : "false"}
                        </dd>
                      </dl>
                      <p className="text-[10px] text-zinc-500">
                        No cookies, tokens, query strings, or personal data are
                        captured.
                      </p>
                    </div>
                  )}
                </div>

                {errorText && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{errorText}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-zinc-500">
                    Press{" "}
                    <kbd className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                      Esc
                    </kbd>{" "}
                    to close
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={closeModal}
                      disabled={status === "submitting"}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={!isValid || status === "submitting"}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>
                        {status === "submitting" ? "Sending..." : "Send"}
                      </span>
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
