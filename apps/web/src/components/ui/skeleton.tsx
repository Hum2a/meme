import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export type SkeletonProps = HTMLAttributes<HTMLDivElement>;

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-lg bg-zinc-800/80 border border-zinc-700/30",
        className
      )}
      {...props}
    />
  );
}
