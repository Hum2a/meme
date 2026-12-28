import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export type AuroraIntensity = "subtle" | "vivid";

export interface AuroraHeroProps {
  children?: ReactNode;
  className?: string;
  /** Visual strength of the animated aurora gradient backdrop. */
  intensity?: AuroraIntensity;
  /** Semantic wrapper element. */
  as?: "section" | "div" | "header";
}

const INTENSITY_OPACITY: Record<AuroraIntensity, string> = {
  subtle: "opacity-35",
  vivid: "opacity-75",
};

const AURORA_KEYFRAMES = `
@keyframes aurora-drift-a {
  0%, 100% { transform: translate3d(-6%, -4%, 0) scale(1); }
  50% { transform: translate3d(8%, 6%, 0) scale(1.12); }
}
@keyframes aurora-drift-b {
  0%, 100% { transform: translate3d(6%, 4%, 0) scale(1.06); }
  50% { transform: translate3d(-8%, -6%, 0) scale(0.95); }
}
@keyframes aurora-drift-c {
  0%, 100% { transform: translate3d(0%, 8%, 0) scale(1); }
  50% { transform: translate3d(-5%, -8%, 0) scale(1.1); }
}
@media (prefers-reduced-motion: reduce) {
  .aurora-blob-a,
  .aurora-blob-b,
  .aurora-blob-c {
    animation: none !important;
  }
}
`;

/**
 * Pure-CSS animated Aurora gradient hero wrapper (PRJ-4458).
 * Decorative layer is aria-hidden and honors prefers-reduced-motion.
 */
export function AuroraHero({
  children,
  className,
  intensity = "subtle",
  as: Tag = "section",
}: AuroraHeroProps) {
  const layerOpacity = INTENSITY_OPACITY[intensity];

  return (
    <Tag
      data-aurora-hero=""
      data-intensity={intensity}
      className={cn("relative overflow-hidden", className)}
    >
      <style>{AURORA_KEYFRAMES}</style>
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden",
          layerOpacity
        )}
      >
        <div
          className="aurora-blob-a motion-reduce:animate-none absolute -top-1/3 -left-1/4 h-[75%] w-[65%] rounded-full blur-3xl will-change-transform"
          style={{
            background:
              "radial-gradient(circle at center, rgba(99, 102, 241, 0.72), rgba(79, 70, 229, 0) 70%)",
            animation: "aurora-drift-a 16s ease-in-out infinite",
          }}
        />
        <div
          className="aurora-blob-b motion-reduce:animate-none absolute -bottom-1/3 -right-1/4 h-[80%] w-[70%] rounded-full blur-3xl will-change-transform"
          style={{
            background:
              "radial-gradient(circle at center, rgba(34, 211, 238, 0.6), rgba(14, 165, 233, 0) 70%)",
            animation: "aurora-drift-b 20s ease-in-out infinite",
          }}
        />
        <div
          className="aurora-blob-c motion-reduce:animate-none absolute top-1/4 left-1/4 h-[60%] w-[55%] rounded-full blur-3xl will-change-transform"
          style={{
            background:
              "radial-gradient(circle at center, rgba(236, 72, 153, 0.48), rgba(168, 85, 247, 0) 72%)",
            animation: "aurora-drift-c 24s ease-in-out infinite",
          }}
        />
      </div>
      <div className="relative z-10">{children}</div>
    </Tag>
  );
}
