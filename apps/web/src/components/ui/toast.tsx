import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  title?: string;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  className?: string;
}

const toneStyles: Record<
  ToastTone,
  {
    container: string;
    icon: string;
    Icon: typeof Info;
  }
> = {
  info: {
    container: "border-indigo-500/30 bg-zinc-950/90 text-zinc-100",
    icon: "text-indigo-400",
    Icon: Info,
  },
  success: {
    container: "border-emerald-500/30 bg-zinc-950/90 text-zinc-100",
    icon: "text-emerald-400",
    Icon: CheckCircle2,
  },
  warning: {
    container: "border-amber-500/30 bg-zinc-950/90 text-zinc-100",
    icon: "text-amber-400",
    Icon: AlertTriangle,
  },
  error: {
    container: "border-rose-500/35 bg-zinc-950/90 text-zinc-100",
    icon: "text-rose-400",
    Icon: AlertCircle,
  },
};

export function ToastStack({ toasts, onDismiss, className }: ToastStackProps) {
  return (
    <div
      aria-live="polite"
      aria-relevant="additions text"
      aria-label="Notifications"
      className={cn(
        "pointer-events-none fixed bottom-20 right-4 left-4 sm:left-auto sm:bottom-5 z-50 flex flex-col gap-2 sm:w-full sm:max-w-sm",
        className
      )}
    >
      {toasts.map((toast) => {
        const style = toneStyles[toast.tone];
        const Icon = style.Icon;

        return (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-2xl shadow-black/50 backdrop-blur-xl",
              "transition-all duration-200 motion-reduce:transition-none",
              style.container
            )}
          >
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
            <div className="min-w-0 flex-1">
              {toast.title && (
                <p className="text-xs font-semibold text-zinc-50 leading-snug">
                  {toast.title}
                </p>
              )}
              <p className="text-xs text-zinc-300 leading-relaxed break-words">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
