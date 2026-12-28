import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface AspectRatioProps extends HTMLAttributes<HTMLDivElement> {
  ratio?: number;
  children: ReactNode;
}

export function AspectRatio({
  ratio = 16 / 9,
  style,
  className,
  children,
  ...props
}: AspectRatioProps) {
  return (
    <div
      style={{ aspectRatio: String(ratio), ...style }}
      className={cn("relative w-full overflow-hidden", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export interface ScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  maxHeight?: string | number;
  children: ReactNode;
}

export function ScrollArea({
  maxHeight,
  style,
  className,
  children,
  ...props
}: ScrollAreaProps) {
  return (
    <div
      style={{ maxHeight, ...style }}
      className={cn(
        "overflow-auto overscroll-contain",
        "[scrollbar-width:thin] [scrollbar-color:theme(colors.zinc.700)_transparent]",
        "[&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2",
        "[&::-webkit-scrollbar-track]:bg-transparent",
        "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-zinc-700/80 hover:[&::-webkit-scrollbar-thumb]:bg-zinc-600",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
