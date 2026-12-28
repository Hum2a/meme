import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/utils";

export interface CrosshairPoint {
  x: number;
  y: number;
}

export interface EditorCrosshairProps {
  /** Whether the crosshair overlay and coordinate badge are active. */
  enabled?: boolean;
  /** Logical or rendered canvas width in pixels. */
  width: number;
  /** Logical or rendered canvas height in pixels. */
  height: number;
  /** Optional controlled pointer coordinates relative to the canvas container. */
  pointer?: CrosshairPoint | null;
  /** Whether to display the floating coordinate readout badge. */
  showBadge?: boolean;
  className?: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Format canvas crosshair coordinates into a compact pixel and percentage readout.
 */
export function formatCrosshairCoords(
  x: number,
  y: number,
  width: number,
  height: number
): string {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;

  if (safeWidth === 0 || safeHeight === 0) {
    const px = Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0;
    const py = Number.isFinite(y) ? Math.max(0, Math.round(y)) : 0;
    return `${px}, ${py}`;
  }

  const clampedX = clamp(x, 0, safeWidth);
  const clampedY = clamp(y, 0, safeHeight);
  const px = Math.round(clampedX);
  const py = Math.round(clampedY);
  const pctX = Math.round((clampedX / safeWidth) * 100);
  const pctY = Math.round((clampedY / safeHeight) * 100);

  return `${px}, ${py} (${pctX}%, ${pctY}%)`;
}

function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReduced(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReduced(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  return prefersReduced;
}

/**
 * Lightweight, non-interactive crosshair overlay and coordinate badge for the
 * meme editor canvas. Tracks pointer movement on its parent container unless a
 * controlled `pointer` prop is supplied.
 */
export function EditorCrosshair({
  enabled = true,
  width,
  height,
  pointer,
  showBadge = true,
  className,
}: EditorCrosshairProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [trackedPoint, setTrackedPoint] = useState<CrosshairPoint | null>(null);
  const prefersReducedMotion = usePrefersReducedMotion();

  const isControlled = pointer !== undefined;

  useEffect(() => {
    if (!enabled || isControlled) {
      return;
    }

    const parent = overlayRef.current?.parentElement;
    if (!parent) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      const relX = clamp(event.clientX - rect.left, 0, rect.width);
      const relY = clamp(event.clientY - rect.top, 0, rect.height);
      const scaleX = width > 0 ? width / rect.width : 1;
      const scaleY = height > 0 ? height / rect.height : 1;

      setTrackedPoint({
        x: relX * scaleX,
        y: relY * scaleY,
      });
    };

    const handlePointerLeave = () => {
      setTrackedPoint(null);
    };

    parent.addEventListener("pointermove", handlePointerMove);
    parent.addEventListener("pointerleave", handlePointerLeave);
    return () => {
      parent.removeEventListener("pointermove", handlePointerMove);
      parent.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [enabled, height, isControlled, width]);

  if (!enabled) {
    return null;
  }

  const activePoint = isControlled ? pointer : trackedPoint;
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;

  const hasPoint = activePoint !== null;
  const leftPercent =
    hasPoint && safeWidth > 0
      ? (clamp(activePoint.x, 0, safeWidth) / safeWidth) * 100
      : 0;
  const topPercent =
    hasPoint && safeHeight > 0
      ? (clamp(activePoint.y, 0, safeHeight) / safeHeight) * 100
      : 0;

  const flipBadgeLeft = leftPercent > 72;
  const flipBadgeTop = topPercent > 82;

  return (
    <div
      ref={overlayRef}
      aria-hidden="true"
      data-testid="editor-crosshair"
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden select-none",
        !prefersReducedMotion && "transition-opacity duration-150",
        "motion-reduce:transition-none",
        hasPoint ? "opacity-100" : "opacity-0",
        className
      )}
    >
      {hasPoint && (
        <>
          <div
            className="absolute inset-y-0 w-px bg-indigo-400/70 shadow-[0_0_6px_rgba(99,102,241,0.45)]"
            style={{ left: `${leftPercent}%` }}
          />
          <div
            className="absolute inset-x-0 h-px bg-indigo-400/70 shadow-[0_0_6px_rgba(99,102,241,0.45)]"
            style={{ top: `${topPercent}%` }}
          />
          <div
            className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-indigo-200 bg-indigo-500/80"
            style={{ left: `${leftPercent}%`, top: `${topPercent}%` }}
          />
          {showBadge && (
            <div
              data-testid="editor-crosshair-badge"
              className={cn(
                "absolute rounded-md border border-zinc-700/90 bg-zinc-950/90 px-2 py-0.5 font-mono text-[10px] font-medium whitespace-nowrap text-zinc-100 shadow-lg backdrop-blur-sm",
                flipBadgeLeft ? "-translate-x-[calc(100%+10px)]" : "translate-x-2.5",
                flipBadgeTop ? "-translate-y-[calc(100%+10px)]" : "translate-y-2.5"
              )}
              style={{ left: `${leftPercent}%`, top: `${topPercent}%` }}
            >
              {formatCrosshairCoords(activePoint.x, activePoint.y, width, height)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
