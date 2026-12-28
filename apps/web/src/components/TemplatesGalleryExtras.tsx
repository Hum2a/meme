import { useEffect, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Bot,
  FolderOpen,
  Layers,
  Sparkles,
} from "lucide-react";
import { svgToDataUri, type Template } from "@meme/shared";
import { cn } from "../lib/utils";
import { SpotlightCard } from "./SpotlightCard";

export type EmptyStateVariant = "no-results" | "no-drafts" | "no-uploads";

export type TemplateCategoryFilter = Template["category"] | "all";

export interface TemplateSlotSummary {
  count: number;
  label: string;
  aspectRatio: string;
  dimensions: string;
  slotIds: string[];
  hasMultipleSlots: boolean;
}

export interface CreatorStat {
  label: string;
  value: string | number;
}

export interface CreatorCollection {
  id: string;
  title: string;
  itemCount: number;
  description?: string;
  accentClass?: string;
}

export interface CreatorProfileHeaderProps {
  handle: string;
  displayName?: string;
  bio: string;
  badge?: "verified" | "agent" | "none";
  stats: CreatorStat[];
  collections?: CreatorCollection[];
  onSelectCollection?: (collectionId: string) => void;
  className?: string;
}

export interface EmptyStateIllustrationProps {
  variant: EmptyStateVariant;
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export interface HeroMemeWallProps {
  templates: Template[];
  activeIndex?: number;
  intervalMs?: number;
  paused?: boolean;
  onSelectTemplate?: (template: Template) => void;
  className?: string;
}

export interface SpotlightGalleryCardProps {
  template: Template;
  onSelect?: (template: Template) => void;
  badge?: string;
  showTags?: boolean;
  className?: string;
}

const DEFAULT_EMPTY_COPY: Record<
  EmptyStateVariant,
  { title: string; description: string }
> = {
  "no-results": {
    title: "No templates match",
    description:
      "Try a broader keyword or switch back to all categories to browse the full catalog.",
  },
  "no-drafts": {
    title: "No saved drafts yet",
    description:
      "Open any template in the studio to save local drafts and iterate before exporting.",
  },
  "no-uploads": {
    title: "No uploaded images yet",
    description:
      "Bring your own PNG, JPEG, or WebP to caption locally with zero watermarks.",
  },
};

export function EmptyStateArtwork({
  variant,
  className,
}: {
  variant: EmptyStateVariant;
  className?: string;
}) {
  if (variant === "no-results") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 200 140"
        fill="none"
        role="img"
        aria-label="No matching search results"
        className={cn("h-28 w-40", className)}
      >
        <rect
          x="24"
          y="20"
          width="112"
          height="84"
          rx="14"
          fill="#18181b"
          stroke="#3f3f46"
          strokeWidth="2"
          strokeDasharray="6 5"
        />
        <rect x="40" y="38" width="56" height="8" rx="4" fill="#27272a" />
        <rect x="40" y="54" width="76" height="8" rx="4" fill="#27272a" />
        <rect x="40" y="70" width="42" height="8" rx="4" fill="#312e81" />
        <circle
          cx="132"
          cy="78"
          r="26"
          fill="#09090b"
          stroke="#6366f1"
          strokeWidth="4"
        />
        <circle cx="132" cy="78" r="14" fill="#6366f1" fillOpacity="0.16" />
        <line
          x1="151"
          y1="97"
          x2="170"
          y2="116"
          stroke="#818cf8"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (variant === "no-drafts") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 200 140"
        fill="none"
        role="img"
        aria-label="No saved drafts"
        className={cn("h-28 w-40", className)}
      >
        <rect
          x="44"
          y="26"
          width="96"
          height="92"
          rx="12"
          fill="#18181b"
          stroke="#3f3f46"
          strokeWidth="2"
          transform="rotate(-5 44 26)"
        />
        <rect
          x="56"
          y="20"
          width="96"
          height="96"
          rx="12"
          fill="#09090b"
          stroke="#52525b"
          strokeWidth="2"
        />
        <rect x="74" y="42" width="48" height="8" rx="4" fill="#3f3f46" />
        <rect x="74" y="58" width="60" height="8" rx="4" fill="#27272a" />
        <rect
          x="74"
          y="78"
          width="60"
          height="22"
          rx="6"
          fill="#312e81"
          fillOpacity="0.5"
          stroke="#6366f1"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle cx="152" cy="100" r="16" fill="#18181b" stroke="#6366f1" strokeWidth="2.5" />
        <path
          d="M152 93V107M145 100H159"
          stroke="#a5b4fc"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 200 140"
      fill="none"
      role="img"
      aria-label="No uploaded images"
      className={cn("h-28 w-40", className)}
    >
      <rect
        x="30"
        y="22"
        width="140"
        height="96"
        rx="16"
        fill="#18181b"
        stroke="#3f3f46"
        strokeWidth="2"
        strokeDasharray="7 5"
      />
      <circle cx="72" cy="54" r="10" fill="#4f46e5" fillOpacity="0.45" />
      <path
        d="M46 98L76 68L98 90L122 62L154 98H46Z"
        fill="#27272a"
        stroke="#52525b"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="146" cy="40" r="18" fill="#09090b" stroke="#10b981" strokeWidth="2.5" />
      <path
        d="M146 47V33M140 39L146 33L152 39"
        stroke="#6ee7b7"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function EmptyStateIllustration({
  variant,
  title,
  description,
  action,
  className,
}: EmptyStateIllustrationProps) {
  const copy = DEFAULT_EMPTY_COPY[variant];

  return (
    <div
      data-empty-variant={variant}
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-10 text-center",
        className
      )}
    >
      <EmptyStateArtwork variant={variant} />
      <h3 className="mt-4 text-base font-semibold text-zinc-100">
        {title ?? copy.title}
      </h3>
      <p className="mt-1.5 max-w-sm text-sm text-zinc-400">
        {description ?? copy.description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function getTemplateSlotSummary(
  template: Pick<Template, "width" | "height" | "defaultLayers">
): TemplateSlotSummary {
  const slotIds = template.defaultLayers.map((layer) => layer.id);
  const count = slotIds.length;
  const label =
    count === 0 ? "No text slots" : count === 1 ? "1 text slot" : `${count} text slots`;
  const divisor = gcd(template.width, template.height);
  const aspectRatio = `${Math.round(template.width / divisor)}:${Math.round(
    template.height / divisor
  )}`;

  return {
    count,
    label,
    aspectRatio,
    dimensions: `${template.width}×${template.height}`,
    slotIds,
    hasMultipleSlots: count > 1,
  };
}

export function filterAndSearchTemplates(
  templates: readonly Template[],
  query: string,
  category: TemplateCategoryFilter | string = "all"
): Template[] {
  const normalizedCategory = (category ?? "all").trim().toLowerCase();
  const tokens = (query ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return templates.filter((template) => {
    if (
      normalizedCategory &&
      normalizedCategory !== "all" &&
      template.category.toLowerCase() !== normalizedCategory
    ) {
      return false;
    }

    if (tokens.length === 0) {
      return true;
    }

    const haystack = [
      template.id,
      template.slug,
      template.name,
      template.description,
      template.category,
      template.source,
      ...template.tags,
    ]
      .join(" ")
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}

function getHandleInitials(handle: string, displayName?: string): string {
  const source = (displayName ?? handle).replace(/^@/, "").trim();
  if (!source) return "M";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function CreatorProfileHeader({
  handle,
  displayName,
  bio,
  badge = "none",
  stats,
  collections = [],
  onSelectCollection,
  className,
}: CreatorProfileHeaderProps) {
  const formattedHandle = handle.startsWith("@") ? handle : `@${handle}`;
  const initials = getHandleInitials(formattedHandle, displayName);

  return (
    <section
      aria-label={`Profile header for ${formattedHandle}`}
      className={cn(
        "rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-5 sm:p-6",
        className
      )}
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/15 font-mono text-lg font-bold text-indigo-200"
          >
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold text-zinc-100">
                {displayName ?? formattedHandle}
              </h2>
              {badge === "verified" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-200">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Verified
                </span>
              ) : null}
              {badge === "agent" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-200">
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  Agent
                </span>
              ) : null}
            </div>
            <p className="font-mono text-xs text-zinc-400">{formattedHandle}</p>
            <p className="mt-2 max-w-xl text-sm text-zinc-300">{bio}</p>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5 text-center sm:min-w-[88px]"
            >
              <dt className="text-[11px] uppercase tracking-wider text-zinc-500">
                {stat.label}
              </dt>
              <dd className="mt-0.5 font-mono text-base font-semibold text-zinc-100">
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {collections.length > 0 ? (
        <div className="mt-5 border-t border-zinc-800/80 pt-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Collections
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {collections.map((collection) => (
              <button
                key={collection.id}
                type="button"
                onClick={() => onSelectCollection?.(collection.id)}
                className={cn(
                  "flex flex-col items-start rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 text-left transition-colors hover:border-indigo-500/40 hover:bg-zinc-900/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70",
                  collection.accentClass
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-zinc-100">
                    {collection.title}
                  </span>
                  <span className="shrink-0 rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                    {collection.itemCount}
                  </span>
                </div>
                {collection.description ? (
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                    {collection.description}
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function HeroMemeWall({
  templates,
  activeIndex: controlledIndex,
  intervalMs = 3500,
  paused = false,
  onSelectTemplate,
  className,
}: HeroMemeWallProps) {
  const [internalIndex, setInternalIndex] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (
      controlledIndex !== undefined ||
      paused ||
      prefersReducedMotion ||
      templates.length <= 1
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setInternalIndex((prev) => (prev + 1) % templates.length);
    }, Math.max(1200, intervalMs));
    return () => window.clearInterval(timer);
  }, [controlledIndex, intervalMs, paused, prefersReducedMotion, templates.length]);

  if (templates.length === 0) {
    return null;
  }

  const activeIdx =
    ((controlledIndex ?? internalIndex) % templates.length + templates.length) %
    templates.length;

  return (
    <section
      aria-label="Featured template showcase"
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      className={cn("space-y-4", className)}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-indigo-300">
          <Sparkles className="h-3.5 w-3.5 motion-reduce:animate-none" aria-hidden="true" />
          Original Template Wall
        </div>
        <span className="font-mono text-xs text-zinc-500">
          {activeIdx + 1} / {templates.length}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {templates.map((template, index) => {
          const isActive = index === activeIdx;
          const slots = getTemplateSlotSummary(template);

          return (
            <button
              key={template.id}
              type="button"
              onClick={() => onSelectTemplate?.(template)}
              data-active={isActive ? "true" : "false"}
              className={cn(
                "group relative overflow-hidden rounded-2xl border bg-zinc-900/60 p-2 text-left transition-all duration-300 motion-reduce:animate-none motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70",
                isActive
                  ? "border-indigo-500/80 ring-1 ring-indigo-500/35"
                  : "border-zinc-800/80 hover:border-zinc-700/90"
              )}
            >
              <div className="relative aspect-square overflow-hidden rounded-xl bg-zinc-950">
                <img
                  src={svgToDataUri(template.artworkSvg)}
                  alt={template.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:animate-none motion-reduce:transition-none"
                />
                {isActive ? (
                  <span className="absolute right-2 top-2 rounded-full bg-indigo-600/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white motion-reduce:animate-none">
                    Spotlight
                  </span>
                ) : null}
              </div>
              <div className="mt-2 px-1">
                <p className="truncate text-xs font-medium text-zinc-100">
                  {template.name}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                  {slots.label} · {slots.aspectRatio}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function SpotlightGalleryCard({
  template,
  onSelect,
  badge,
  showTags = true,
  className,
}: SpotlightGalleryCardProps) {
  const slots = getTemplateSlotSummary(template);

  return (
    <SpotlightCard className={cn("h-full", className)}>
      <button
        type="button"
        onClick={() => onSelect?.(template)}
        className="flex h-full w-full flex-col p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-zinc-950">
          <img
            src={svgToDataUri(template.artworkSvg)}
            alt={template.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02] motion-reduce:transition-none"
          />
          {badge ? (
            <span className="absolute left-2.5 top-2.5 rounded-full border border-indigo-400/30 bg-zinc-950/85 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200 backdrop-blur-sm">
              {badge}
            </span>
          ) : null}
        </div>

        <div className="mt-3 flex flex-1 flex-col">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-sm font-semibold text-zinc-100">
              {template.name}
            </h3>
            <span className="shrink-0 rounded-full border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 text-[10px] font-medium capitalize text-zinc-300">
              {template.category}
            </span>
          </div>

          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
            {template.description}
          </p>

          <div className="mt-3 flex items-center gap-2 font-mono text-[11px] text-zinc-500">
            <Layers className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            <span>{slots.label}</span>
            <span aria-hidden="true">·</span>
            <span>{slots.dimensions}</span>
          </div>

          {showTags && template.tags.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {template.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-md bg-zinc-800/70 px-1.5 py-0.5 text-[10px] text-zinc-400"
                >
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </button>
    </SpotlightCard>
  );
}
