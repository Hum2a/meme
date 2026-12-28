import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";

export type AlertTone = "info" | "success" | "warning" | "error";

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

const alertToneClasses: Record<AlertTone, string> = {
  info: "border-indigo-500/30 bg-indigo-500/10 text-indigo-100",
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-100",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-100",
  error: "border-rose-500/30 bg-rose-500/10 text-rose-100",
};

const alertIconClasses: Record<AlertTone, string> = {
  info: "text-indigo-400",
  success: "text-emerald-400",
  warning: "text-amber-400",
  error: "text-rose-400",
};

const alertIcons: Record<AlertTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function Alert({
  tone = "info",
  title,
  children,
  action,
  className,
}: AlertProps) {
  const Icon = alertIcons[tone];
  const role = tone === "error" || tone === "warning" ? "alert" : "status";

  return (
    <div
      role={role}
      aria-live={role === "alert" ? "assertive" : "polite"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
        alertToneClasses[tone],
        className
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 h-4 w-4 shrink-0", alertIconClasses[tone])}
      />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold leading-snug">{title}</p>}
        {children && (
          <div className="text-xs leading-relaxed opacity-90">{children}</div>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface AlertDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
  className?: string;
}

export function AlertDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
  children,
  className,
}: AlertDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) {
        event.stopPropagation();
        onCancel();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        onClick={() => {
          if (!loading) onCancel();
        }}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity duration-150 motion-reduce:transition-none"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          "relative z-10 w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-zinc-100 shadow-2xl shadow-black/70",
          "transition-all duration-150 motion-reduce:transition-none",
          className
        )}
      >
        <div className="space-y-2">
          <h2 id={titleId} className="text-base font-semibold text-zinc-50">
            {title}
          </h2>
          {description && (
            <p
              id={descriptionId}
              className="text-sm leading-relaxed text-zinc-400"
            >
              {description}
            </p>
          )}
        </div>

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            ref={cancelRef}
            type="button"
            disabled={loading}
            onClick={onCancel}
            className={cn(
              "inline-flex items-center justify-center font-medium transition-all duration-150 motion-reduce:transition-none",
              "h-8 px-3 text-xs rounded-lg gap-1.5 cursor-pointer disabled:opacity-45 disabled:pointer-events-none",
              "bg-zinc-900 text-zinc-100 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
            )}
          >
            {cancelLabel}
          </button>
          <Button
            type="button"
            variant={destructive ? "danger" : "primary"}
            size="sm"
            disabled={loading}
            onClick={onConfirm}
          >
            {loading ? "Working..." : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
