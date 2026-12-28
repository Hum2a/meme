import {
  Children,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { cn } from "../lib/utils";

const MOTION_EXTRAS_STYLE_ID = "meme-motion-extras-keyframes";

const MOTION_EXTRAS_KEYFRAMES = `
@keyframes meme-shiny-sweep {
  0% { background-position: 200% center; }
  100% { background-position: -200% center; }
}
@keyframes meme-spark-burst {
  0% {
    opacity: 1;
    transform: rotate(var(--spark-angle, 0deg)) translateY(0) scaleY(1);
  }
  100% {
    opacity: 0;
    transform: rotate(var(--spark-angle, 0deg)) translateY(calc(var(--spark-radius, 26px) * -1)) scaleY(0.25);
  }
}
@keyframes meme-fade-slide-up {
  0% {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}
`;

function ensureMotionStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(MOTION_EXTRAS_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = MOTION_EXTRAS_STYLE_ID;
  style.textContent = MOTION_EXTRAS_KEYFRAMES;
  document.head.appendChild(style);
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event: MediaQueryListEvent) => {
      setReduced(event.matches);
    };
    setReduced(query.matches);
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

  return reduced;
}

/* -------------------------------------------------------------------------- */
/* Magnet (PRJ-4460)                                                          */
/* -------------------------------------------------------------------------- */

export interface MagnetProps {
  children: ReactNode;
  className?: string;
  /** Pull strength multiplier (0.05–0.4 recommended). */
  strength?: number;
  disabled?: boolean;
}

/**
 * Subtle mouse-pull hover wrapper for primary CTAs and brand marks.
 */
export function Magnet({
  children,
  className,
  strength = 0.2,
  disabled = false,
}: MagnetProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const active = !disabled && !prefersReducedMotion;

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!active) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    setOffset({
      x: (event.clientX - centerX) * strength,
      y: (event.clientY - centerY) * strength,
    });
  };

  const handleMouseLeave = () => {
    if (offset.x !== 0 || offset.y !== 0) {
      setOffset({ x: 0, y: 0 });
    }
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn("inline-flex", className)}
    >
      <div
        className="inline-flex transition-transform duration-200 ease-out will-change-transform motion-reduce:transform-none motion-reduce:transition-none"
        style={
          active
            ? { transform: `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)` }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* SplitText (PRJ-4462 / PRJ-4463)                                            */
/* -------------------------------------------------------------------------- */

export interface SplitTextProps {
  text: string;
  className?: string;
  /** Delay before the first word starts animating (ms). */
  delayMs?: number;
  /** Delay between consecutive words (ms). */
  staggerMs?: number;
  /** Element tag to render. */
  as?: "span" | "h1" | "h2" | "h3" | "p";
}

/**
 * Animated word-by-word heading reveal. Renders instantly when reduced motion is preferred.
 */
export function SplitText({
  text,
  className,
  delayMs = 0,
  staggerMs = 45,
  as = "span",
}: SplitTextProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [revealed, setRevealed] = useState(prefersReducedMotion);

  useEffect(() => {
    ensureMotionStyles();
    if (prefersReducedMotion) {
      setRevealed(true);
      return;
    }
    const frame = window.requestAnimationFrame(() => setRevealed(true));
    return () => window.cancelAnimationFrame(frame);
  }, [prefersReducedMotion]);

  const Tag = as;

  return (
    <Tag className={cn("inline-flex flex-wrap gap-x-[0.25em]", className)} aria-label={text}>
      {words.map((word, index) => (
        <span
          key={`${word}-${index}`}
          aria-hidden="true"
          className={cn(
            "inline-block transition-[opacity,transform] duration-400 ease-out motion-reduce:translate-y-0 motion-reduce:opacity-100 motion-reduce:transition-none",
            revealed ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
          )}
          style={
            prefersReducedMotion
              ? undefined
              : { transitionDelay: `${delayMs + index * staggerMs}ms` }
          }
        >
          {word}
        </span>
      ))}
    </Tag>
  );
}

/* -------------------------------------------------------------------------- */
/* ShinyText (PRJ-4464)                                                       */
/* -------------------------------------------------------------------------- */

export interface ShinyTextProps {
  children: ReactNode;
  className?: string;
  /** Animation duration in milliseconds. */
  speedMs?: number;
  disabled?: boolean;
}

/**
 * Subtle accent shimmer text effect using a moving linear gradient.
 */
export function ShinyText({
  children,
  className,
  speedMs = 2800,
  disabled = false,
}: ShinyTextProps) {
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    ensureMotionStyles();
  }, []);

  const animated = !disabled && !prefersReducedMotion;

  return (
    <span
      className={cn(
        "inline-block",
        animated &&
          "bg-[linear-gradient(110deg,currentColor_35%,rgba(165,180,252,0.95)_50%,currentColor_65%)] bg-[length:250%_100%] bg-clip-text text-transparent motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-current",
        className
      )}
      style={
        animated
          ? { animation: `meme-shiny-sweep ${speedMs}ms linear infinite` }
          : undefined
      }
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* ClickSpark (PRJ-4466)                                                      */
/* -------------------------------------------------------------------------- */

interface SparkBurst {
  id: number;
  x: number;
  y: number;
}

export interface ClickSparkProps {
  children: ReactNode;
  className?: string;
  sparkColor?: string;
  sparkCount?: number;
  sparkRadius?: number;
  durationMs?: number;
}

/**
 * Lightweight CSS burst wrapper rendered at the pointer coordinates on click.
 */
export function ClickSpark({
  children,
  className,
  sparkColor = "rgba(129, 140, 248, 0.95)",
  sparkCount = 8,
  sparkRadius = 26,
  durationMs = 420,
}: ClickSparkProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [bursts, setBursts] = useState<SparkBurst[]>([]);
  const nextIdRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    ensureMotionStyles();
    return () => {
      for (const timer of timersRef.current) {
        window.clearTimeout(timer);
      }
      timersRef.current = [];
    };
  }, []);

  const handleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (prefersReducedMotion) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const id = ++nextIdRef.current;
      const burst: SparkBurst = {
        id,
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      setBursts((prev) => [...prev, burst]);

      const timer = window.setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.id !== id));
        timersRef.current = timersRef.current.filter((t) => t !== timer);
      }, durationMs + 40);
      timersRef.current.push(timer);
    },
    [durationMs, prefersReducedMotion]
  );

  const angles = useMemo(
    () => Array.from({ length: sparkCount }, (_, i) => (360 / sparkCount) * i),
    [sparkCount]
  );

  return (
    <div onClick={handleClick} className={cn("relative inline-block", className)}>
      {children}
      {!prefersReducedMotion &&
        bursts.map((burst) => (
          <span
            key={burst.id}
            aria-hidden="true"
            className="pointer-events-none absolute z-50 h-0 w-0 motion-reduce:hidden"
            style={{ left: burst.x, top: burst.y }}
          >
            {angles.map((angle) => {
              const style = {
                backgroundColor: sparkColor,
                "--spark-angle": `${angle}deg`,
                "--spark-radius": `${sparkRadius}px`,
                animation: `meme-spark-burst ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards`,
              } as CSSProperties;
              return (
                <span
                  key={angle}
                  className="absolute -left-[1px] -top-[5px] h-[10px] w-[2px] origin-bottom rounded-full"
                  style={style}
                />
              );
            })}
          </span>
        ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* AnimatedList (PRJ-4467)                                                    */
/* -------------------------------------------------------------------------- */

export interface AnimatedListProps {
  children: ReactNode;
  className?: string;
  itemClassName?: string;
  /** Stagger interval between consecutive items (ms). */
  staggerMs?: number;
  /** Delay before the first item enters (ms). */
  initialDelayMs?: number;
}

/**
 * Staggered entrance wrapper for queue, activity, and trending lists.
 */
export function AnimatedList({
  children,
  className,
  itemClassName,
  staggerMs = 50,
  initialDelayMs = 0,
}: AnimatedListProps) {
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    ensureMotionStyles();
  }, []);

  const items = Children.toArray(children);

  return (
    <div className={cn("flex flex-col", className)}>
      {items.map((child, index) => (
        <div
          key={index}
          className={cn(
            "motion-reduce:animate-none motion-reduce:transform-none motion-reduce:opacity-100",
            itemClassName
          )}
          style={
            prefersReducedMotion
              ? undefined
              : {
                  animation: `meme-fade-slide-up 340ms cubic-bezier(0.22, 1, 0.36, 1) both`,
                  animationDelay: `${initialDelayMs + index * staggerMs}ms`,
                }
          }
        >
          {child}
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Dock (PRJ-4468)                                                            */
/* -------------------------------------------------------------------------- */

export interface DockItem {
  id: string;
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
}

export interface DockProps {
  items: DockItem[];
  className?: string;
  /** Enable subtle macOS-style neighbor hover scaling. */
  magnify?: boolean;
}

/**
 * macOS-style quick tool rail with subtle distance-based hover scale.
 */
export function Dock({ items, className, magnify = true }: DockProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const getScale = (index: number): number => {
    if (!magnify || prefersReducedMotion || hoveredIndex === null) return 1;
    const distance = Math.abs(hoveredIndex - index);
    if (distance === 0) return 1.22;
    if (distance === 1) return 1.1;
    return 1;
  };

  return (
    <nav
      aria-label="Quick tool dock"
      onMouseLeave={() => setHoveredIndex(null)}
      className={cn(
        "inline-flex items-end gap-1.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/75 px-2.5 py-2 shadow-lg backdrop-blur-md",
        className
      )}
    >
      {items.map((item, index) => {
        const scale = getScale(index);
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-pressed={item.active}
            disabled={item.disabled}
            onClick={item.onClick}
            onMouseEnter={() => setHoveredIndex(index)}
            onFocus={() => setHoveredIndex(index)}
            onBlur={() => setHoveredIndex(null)}
            className={cn(
              "group relative flex h-10 w-10 origin-bottom items-center justify-center rounded-xl border border-transparent text-zinc-300 transition-[transform,colors,background-color] duration-200 ease-out hover:border-zinc-700/80 hover:bg-zinc-800/90 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transform-none motion-reduce:transition-none",
              item.active &&
                "border-indigo-500/50 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/20 hover:text-indigo-200"
            )}
            style={
              prefersReducedMotion || !magnify
                ? undefined
                : { transform: `scale(${scale})` }
            }
          >
            {item.icon}
            {item.active && (
              <span
                aria-hidden="true"
                className="absolute -bottom-1 h-1 w-1 rounded-full bg-indigo-400"
              />
            )}
          </button>
        );
      })}
    </nav>
  );
}

/* -------------------------------------------------------------------------- */
/* MasonryGrid (PRJ-4469)                                                     */
/* -------------------------------------------------------------------------- */

export interface MasonryGridProps {
  children: ReactNode;
  className?: string;
  itemClassName?: string;
  /** Column gap Tailwind utility (e.g. "gap-4"). */
  gapClassName?: string;
  /** Bottom spacing between stacked cards inside a column (e.g. "mb-4"). */
  rowGapClassName?: string;
  /** Responsive CSS column counts. */
  columnsClassName?: string;
}

/**
 * Responsive CSS columns masonry layout for gallery cards.
 */
export function MasonryGrid({
  children,
  className,
  itemClassName,
  gapClassName = "gap-4",
  rowGapClassName = "mb-4",
  columnsClassName = "columns-1 sm:columns-2 lg:columns-3 xl:columns-4",
}: MasonryGridProps) {
  const items = Children.toArray(children);

  return (
    <div className={cn(columnsClassName, gapClassName, className)}>
      {items.map((child, index) => (
        <div
          key={index}
          className={cn("break-inside-avoid", rowGapClassName, itemClassName)}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* DotGrid (PRJ-4471)                                                         */
/* -------------------------------------------------------------------------- */

export interface DotGridProps {
  className?: string;
  /** CSS color for dots. */
  dotColor?: string;
  /** Dot radius in pixels. */
  dotSize?: number;
  /** Grid cell spacing in pixels. */
  spacing?: number;
}

/**
 * Subtle radial-gradient dot grid background texture layer.
 */
export function DotGrid({
  className,
  dotColor = "rgba(161, 161, 170, 0.18)",
  dotSize = 1,
  spacing = 22,
}: DotGridProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0", className)}
      style={{
        backgroundImage: `radial-gradient(${dotColor} ${dotSize}px, transparent ${dotSize}px)`,
        backgroundSize: `${spacing}px ${spacing}px`,
      }}
    />
  );
}
