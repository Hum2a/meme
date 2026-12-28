import { type ReactNode, useEffect } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { cn } from "../lib/utils";

export type SnapPoint = "collapsed" | "half" | "full";

export const SNAP_ORDER: readonly SnapPoint[] = [
  "collapsed",
  "half",
  "full",
] as const;

export const SNAP_HEIGHT_CLASSES: Record<SnapPoint, string> = {
  collapsed: "h-[96px]",
  half: "h-[50dvh]",
  full: "h-[90dvh]",
};

export function nextSnapPoint(
  current: SnapPoint,
  direction: "up" | "down"
): SnapPoint {
  const index = SNAP_ORDER.indexOf(current);
  const safeIndex = index === -1 ? 0 : index;
  if (direction === "up") {
    return SNAP_ORDER[Math.min(safeIndex + 1, SNAP_ORDER.length - 1)];
  }
  return SNAP_ORDER[Math.max(safeIndex - 1, 0)];
}

export interface MobileInspectorSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  snap?: SnapPoint;
  onSnapChange?: (snap: SnapPoint) => void;
  children?: ReactNode;
  toolRail?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function MobileInspectorSheet({
  open,
  onClose,
  title,
  snap = "half",
  onSnapChange,
  children,
  toolRail,
  ariaLabel,
  className,
}: MobileInspectorSheetProps) {
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const canExpand = snap !== "full";
  const canCollapse = snap !== "collapsed";

  const handleExpand = () => {
    if (!onSnapChange || !canExpand) return;
    onSnapChange(nextSnapPoint(snap, "up"));
  };

  const handleCollapse = () => {
    if (!onSnapChange || !canCollapse) return;
    onSnapChange(nextSnapPoint(snap, "down"));
  };

  return (
    <div
      className={cn(
        "lg:hidden fixed inset-x-0 bottom-0 z-50 flex flex-col justify-end pointer-events-none",
        className
      )}
    >
      {/* Backdrop shown when expanded beyond collapsed */}
      {snap !== "collapsed" && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 -z-10 bg-black/50 backdrop-blur-[2px] pointer-events-auto transition-opacity duration-200 motion-reduce:transition-none"
        />
      )}

      <section
        role="dialog"
        aria-modal={snap === "full" ? true : undefined}
        aria-label={ariaLabel ?? title}
        data-snap={snap}
        className={cn(
          "pointer-events-auto flex w-full flex-col overflow-hidden rounded-t-2xl border-t border-zinc-800/90 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-xl",
          "pb-[env(safe-area-inset-bottom)]",
          "transition-[height,transform] duration-200 ease-out motion-reduce:transition-none",
          SNAP_HEIGHT_CLASSES[snap]
        )}
      >
        {/* Drag handle & header bar */}
        <div className="shrink-0 border-b border-zinc-800/80 px-3 pt-2 pb-1.5">
          <div
            aria-hidden="true"
            className="mx-auto mb-1.5 h-1 w-10 rounded-full bg-zinc-700"
          />

          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate pl-1 text-sm font-semibold tracking-tight text-zinc-100">
              {title}
            </h2>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleExpand}
                disabled={!canExpand}
                aria-label="Expand inspector sheet"
                className={cn(
                  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-300",
                  "hover:bg-zinc-900 hover:text-zinc-50 disabled:opacity-35 disabled:pointer-events-none",
                  "transition-colors motion-reduce:transition-none cursor-pointer",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
                )}
              >
                <ChevronUp className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleCollapse}
                disabled={!canCollapse}
                aria-label="Collapse inspector sheet"
                className={cn(
                  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-300",
                  "hover:bg-zinc-900 hover:text-zinc-50 disabled:opacity-35 disabled:pointer-events-none",
                  "transition-colors motion-reduce:transition-none cursor-pointer",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
                )}
              >
                <ChevronDown className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close inspector sheet"
                className={cn(
                  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-300",
                  "hover:bg-zinc-900 hover:text-zinc-50",
                  "transition-colors motion-reduce:transition-none cursor-pointer",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
                )}
              >
                <X className="h-4 w-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>

        {/* Optional horizontal tool rail */}
        {toolRail && snap !== "collapsed" && (
          <div
            role="toolbar"
            aria-label={`${title} tools`}
            className="shrink-0 overflow-x-auto border-b border-zinc-800/70 px-3 py-2"
          >
            {toolRail}
          </div>
        )}

        {/* Scrollable inspector content */}
        {snap !== "collapsed" && (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {children}
          </div>
        )}
      </section>
    </div>
  );
}
