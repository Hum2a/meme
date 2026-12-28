import { cn } from "../../lib/utils";

export type ProgressTone = "indigo" | "emerald" | "amber" | "rose";
export type ProgressSize = "sm" | "md";

export interface ProgressProps {
  value: number;
  label?: string;
  showValue?: boolean;
  tone?: ProgressTone;
  size?: ProgressSize;
  className?: string;
}

const toneClasses: Record<ProgressTone, string> = {
  indigo: "bg-indigo-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
};

const sizeClasses: Record<ProgressSize, string> = {
  sm: "h-1.5",
  md: "h-2.5",
};

export function Progress({
  value,
  label,
  showValue = false,
  tone = "indigo",
  size = "md",
  className,
}: ProgressProps) {
  const safeValue = Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : 0;
  const rounded = Math.round(safeValue);

  return (
    <div className={cn("w-full space-y-1.5", className)}>
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          {label ? (
            <span className="font-medium text-zinc-300 truncate">{label}</span>
          ) : (
            <span />
          )}
          {showValue && (
            <span className="font-mono text-zinc-400 tabular-nums shrink-0">
              {rounded}%
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label ?? "Progress"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        className={cn(
          "w-full overflow-hidden rounded-full bg-zinc-800/90 border border-zinc-700/40",
          sizeClasses[size]
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-all duration-200 ease-out motion-reduce:transition-none",
            toneClasses[tone]
          )}
          style={{ width: `${safeValue}%` }}
        />
      </div>
    </div>
  );
}
