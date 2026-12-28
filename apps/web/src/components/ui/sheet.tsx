import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export type SheetSide = "bottom" | "left" | "right";
export type SheetSnap = "collapsed" | "half" | "full";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  side?: SheetSide;
  snap?: SheetSnap;
  defaultSnap?: SheetSnap;
  onSnapChange?: (snap: SheetSnap) => void;
  title?: string;
  description?: string;
  showBackdrop?: boolean;
  showCloseButton?: boolean;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

const SNAP_ORDER: SheetSnap[] = ["collapsed", "half", "full"];

const bottomSnapClasses: Record<SheetSnap, string> = {
  collapsed: "h-[20vh] min-h-[72px] max-h-[180px]",
  half: "h-[52vh] max-h-[52dvh]",
  full: "h-[88vh] max-h-[90dvh]",
};

export function Sheet({
  open,
  onClose,
  side = "bottom",
  snap: controlledSnap,
  defaultSnap = "half",
  onSnapChange,
  title,
  description,
  showBackdrop = true,
  showCloseButton = true,
  className,
  contentClassName,
  children,
}: SheetProps) {
  const titleId = useId();
  const descriptionId = useId();
  const [internalSnap, setInternalSnap] = useState<SheetSnap>(defaultSnap);
  const dragStartY = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const currentSnap = controlledSnap ?? internalSnap;

  const updateSnap = (next: SheetSnap) => {
    if (controlledSnap === undefined) {
      setInternalSnap(next);
    }
    onSnapChange?.(next);
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const cycleSnap = () => {
    const idx = SNAP_ORDER.indexOf(currentSnap);
    const next = SNAP_ORDER[(idx + 1) % SNAP_ORDER.length];
    updateSnap(next);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (side !== "bottom") return;
    dragStartY.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (side !== "bottom" || dragStartY.current === null) return;
    const deltaY = event.clientY - dragStartY.current;
    dragStartY.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const threshold = 40;
    const currentIndex = SNAP_ORDER.indexOf(currentSnap);

    if (deltaY < -threshold) {
      const next = SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, currentIndex + 1)];
      updateSnap(next);
    } else if (deltaY > threshold) {
      if (currentIndex === 0) {
        onClose();
      } else {
        updateSnap(SNAP_ORDER[currentIndex - 1]);
      }
    } else {
      cycleSnap();
    }
  };

  const handlePointerCancel = () => {
    dragStartY.current = null;
  };

  const positionClasses =
    side === "bottom"
      ? cn(
          "inset-x-0 bottom-0 rounded-t-2xl border-t",
          bottomSnapClasses[currentSnap]
        )
      : side === "left"
        ? "inset-y-0 left-0 w-[min(90vw,360px)] rounded-r-2xl border-r"
        : "inset-y-0 right-0 w-[min(90vw,360px)] rounded-l-2xl border-l";

  return (
    <div className="fixed inset-0 z-50">
      {showBackdrop && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none"
        />
      )}

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        aria-label={title ? undefined : "Sheet dialog"}
        tabIndex={-1}
        className={cn(
          "fixed flex flex-col bg-zinc-950/95 text-zinc-100 border-zinc-800 shadow-2xl shadow-black/60 backdrop-blur-xl outline-none",
          "transition-all duration-200 ease-out motion-reduce:transition-none",
          positionClasses,
          className
        )}
      >
        {side === "bottom" && (
          <div className="flex justify-center pt-2 pb-1 shrink-0">
            <button
              type="button"
              aria-label={`Resize sheet (currently ${currentSnap}). Click or drag to toggle height.`}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  cycleSnap();
                }
              }}
              className="group flex h-6 w-20 items-center justify-center rounded-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
            >
              <span className="h-1.5 w-10 rounded-full bg-zinc-700 group-hover:bg-zinc-500 transition-colors motion-reduce:transition-none" />
            </button>
          </div>
        )}

        {(title || description || showCloseButton) && (
          <div className="flex items-start justify-between gap-3 px-4 py-2.5 border-b border-zinc-800/80 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2
                  id={titleId}
                  className="text-sm font-semibold text-zinc-100 truncate"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  id={descriptionId}
                  className="mt-0.5 text-xs text-zinc-400 line-clamp-2"
                >
                  {description}
                </p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sheet"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        <div
          className={cn(
            "flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
            contentClassName
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
