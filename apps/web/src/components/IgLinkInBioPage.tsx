import { checkCaptionSafety } from "@meme/shared";
import {
  ArrowUpRight,
  Bot,
  Download,
  Images,
  LayoutGrid,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AuroraHero } from "./AuroraHero";
import { cn } from "../lib/utils";

export const IG_HANDLE = "@unsolicited.lore.drops";
export const IG_DISPLAY_NAME = "Unsolicited Lore Drops";
export const IG_CANONICAL_ORIGIN = "https://meme.humza.website";
export const IG_LINK_IN_BIO_PATH = "/ig";
export const IG_AVATAR_SRC = "/ig-avatar.svg";
export const IG_BIO_TAGLINE =
  "Original meme frames & long-form internet lore. No watermarks, no recycled slop. Make your own in 30s — free, right in your browser.";

export const IG_DEFAULT_UTM = {
  source: "instagram",
  medium: "bio",
  campaign: "ig-link-in-bio",
} as const;

export interface IgBioUtmParams {
  source?: string;
  medium?: string;
  campaign?: string;
  content: string;
  term?: string;
}

export type IgBioIconName =
  | "sparkles"
  | "grid"
  | "images"
  | "download"
  | "bot"
  | "message";

export interface IgBioDestination {
  id: string;
  label: string;
  description: string;
  path: string;
  utmContent: string;
  utmCampaign?: string;
  utmMedium?: string;
  utmSource?: string;
  badge?: string;
  featured?: boolean;
  external?: boolean;
  icon?: IgBioIconName;
}

export interface IgBioHighlightChip {
  id: string;
  label: string;
  subtitle: string;
  accent: "indigo" | "violet" | "emerald" | "zinc";
}

export const IG_HIGHLIGHT_CHIPS: readonly IgBioHighlightChip[] = [
  {
    id: "start-here",
    label: "Start Here",
    subtitle: "Account lore & posting rules",
    accent: "indigo",
  },
  {
    id: "best-drops",
    label: "Best Drops",
    subtitle: "Top saved frames & captions",
    accent: "violet",
  },
  {
    id: "series",
    label: "Series",
    subtitle: "Recurring format arcs",
    accent: "emerald",
  },
  {
    id: "make-your-own",
    label: "Make Your Own",
    subtitle: "30s free studio guide",
    accent: "zinc",
  },
];

export const IG_BIO_DESTINATIONS: readonly IgBioDestination[] = [
  {
    id: "make-a-meme",
    label: "Make a Meme Free",
    description: "Open the browser studio and export crisp, watermark-free PNGs in 30 seconds.",
    path: "/",
    utmContent: "studio-cta",
    badge: "30s · $0",
    featured: true,
    icon: "sparkles",
  },
  {
    id: "templates",
    label: "Browse Original Templates",
    description: "52+ original and CC0 layouts across classic, comparison, and escalation formats.",
    path: "/?tab=templates",
    utmContent: "templates",
    badge: "52+",
    icon: "grid",
  },
  {
    id: "gallery",
    label: "Latest Gallery Drops",
    description: "Explore recent share-ready drops and remix any layout with one click.",
    path: "/?tab=gallery",
    utmContent: "gallery",
    icon: "images",
  },
  {
    id: "captions",
    label: "Lore-Drop Caption Lab",
    description: "Generate structured long-form captions with zero-spend deterministic safety checks.",
    path: "/?tab=captions",
    utmContent: "captions",
    badge: "Safe",
    icon: "message",
  },
  {
    id: "ig-pack",
    label: "Export an IG Pack",
    description: "Download 4:5 and 1:1 frames sized for Instagram feeds with alt-text guidance.",
    path: "/?tab=editor&preset=ig-pack",
    utmContent: "ig-pack",
    badge: "4:5 · 1:1",
    icon: "download",
  },
  {
    id: "agent-api",
    label: "Agent & MCP Docs",
    description: "Connect automated workflows to the same templates, schemas, and safety rules.",
    path: "/llms.txt",
    utmContent: "agent-docs",
    badge: "MCP",
    icon: "bot",
  },
];

/**
 * Builds a canonical UTM-tagged destination URL for link-in-bio traffic attribution (PRJ-5308).
 */
export function buildIgUtmUrl(
  path: string,
  utm: IgBioUtmParams,
  baseUrl = IG_CANONICAL_ORIGIN
): string {
  const url = /^https?:\/\//i.test(path) ? new URL(path) : new URL(path, baseUrl);
  url.searchParams.set("utm_source", utm.source ?? IG_DEFAULT_UTM.source);
  url.searchParams.set("utm_medium", utm.medium ?? IG_DEFAULT_UTM.medium);
  url.searchParams.set("utm_campaign", utm.campaign ?? IG_DEFAULT_UTM.campaign);
  url.searchParams.set("utm_content", utm.content);
  if (utm.term) {
    url.searchParams.set("utm_term", utm.term);
  }
  return url.toString();
}

export interface IgCopyAuditResult {
  ok: boolean;
  flaggedTerms: string[];
  checkedCount: number;
}

/**
 * Audits visible link-in-bio copy against the @unsolicited.lore.drops no-personal-names guardrail.
 */
export function auditIgBioCopy(entries: readonly string[]): IgCopyAuditResult {
  const flaggedSet = new Set<string>();
  for (const entry of entries) {
    const result = checkCaptionSafety(entry, IG_HANDLE, "short");
    for (const term of result.flaggedTerms) {
      flaggedSet.add(term);
    }
  }
  return {
    ok: flaggedSet.size === 0,
    flaggedTerms: Array.from(flaggedSet),
    checkedCount: entries.length,
  };
}

export interface IgProfileBadgeProps {
  avatarSrc?: string;
  displayName?: string;
  handle?: string;
  badgeLabel?: string;
  className?: string;
}

/**
 * Original profile visual badge for @unsolicited.lore.drops using the crisp square studio SVG mark.
 */
export function IgProfileBadge({
  avatarSrc = IG_AVATAR_SRC,
  displayName = IG_DISPLAY_NAME,
  handle = IG_HANDLE,
  badgeLabel = "Original Drops",
  className,
}: IgProfileBadgeProps) {
  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <div className="relative">
        <div className="rounded-full bg-gradient-to-tr from-indigo-500 via-purple-500 to-emerald-400 p-[3px] shadow-lg shadow-indigo-950/60">
          <div className="overflow-hidden rounded-full bg-zinc-950 p-[3px]">
            <img
              src={avatarSrc}
              alt={`${displayName} emblem for ${handle}`}
              width={96}
              height={96}
              className="h-24 w-24 rounded-full object-cover"
            />
          </div>
        </div>
        <span
          data-ig-badge="original"
          className="absolute -bottom-1 -right-1 inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-zinc-950 bg-indigo-500 text-white shadow-md"
          title={badgeLabel}
          aria-label={badgeLabel}
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>

      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium tracking-wide text-emerald-300">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        {badgeLabel}
      </span>
    </div>
  );
}

const HIGHLIGHT_ACCENT_STYLES: Record<IgBioHighlightChip["accent"], string> = {
  indigo: "from-indigo-500/80 to-indigo-400/20 text-indigo-200 border-indigo-500/30",
  violet: "from-purple-500/80 to-fuchsia-400/20 text-purple-200 border-purple-500/30",
  emerald: "from-emerald-500/80 to-teal-400/20 text-emerald-200 border-emerald-500/30",
  zinc: "from-zinc-500/60 to-zinc-700/20 text-zinc-200 border-zinc-700/70",
};

function renderDestinationIcon(icon: IgBioIconName = "sparkles", featured?: boolean) {
  const iconClass = cn("h-4 w-4", featured ? "text-white" : "text-indigo-300");
  switch (icon) {
    case "grid":
      return <LayoutGrid className={iconClass} aria-hidden="true" />;
    case "images":
      return <Images className={iconClass} aria-hidden="true" />;
    case "download":
      return <Download className={iconClass} aria-hidden="true" />;
    case "bot":
      return <Bot className={iconClass} aria-hidden="true" />;
    case "message":
      return <MessageSquareText className={iconClass} aria-hidden="true" />;
    case "sparkles":
    default:
      return <Sparkles className={iconClass} aria-hidden="true" />;
  }
}

export interface IgLinkInBioPageProps {
  handle?: string;
  displayName?: string;
  tagline?: string;
  avatarSrc?: string;
  badgeLabel?: string;
  baseUrl?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  destinations?: readonly IgBioDestination[];
  highlights?: readonly IgBioHighlightChip[];
  showHighlights?: boolean;
  onDestinationClick?: (destination: IgBioDestination, href: string) => void;
  className?: string;
}

/**
 * Link-in-bio landing page for /ig (PRJ-5308) with UTM-tagged destinations,
 * original visual identity badge, Story Highlights preview, and zero personal names.
 */
export function IgLinkInBioPage({
  handle = IG_HANDLE,
  displayName = IG_DISPLAY_NAME,
  tagline = IG_BIO_TAGLINE,
  avatarSrc = IG_AVATAR_SRC,
  badgeLabel = "Original Drops · Zero Watermark",
  baseUrl = IG_CANONICAL_ORIGIN,
  utmSource = IG_DEFAULT_UTM.source,
  utmMedium = IG_DEFAULT_UTM.medium,
  utmCampaign = IG_DEFAULT_UTM.campaign,
  destinations = IG_BIO_DESTINATIONS,
  highlights = IG_HIGHLIGHT_CHIPS,
  showHighlights = true,
  onDestinationClick,
  className,
}: IgLinkInBioPageProps) {
  return (
    <AuroraHero
      as="div"
      intensity="subtle"
      className={cn(
        "min-h-screen bg-zinc-950 text-zinc-100 antialiased",
        className
      )}
    >
      <main
        aria-label="Instagram link in bio"
        data-ig-link-in-bio=""
        className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-12 pt-10 sm:px-6"
      >
        <header className="flex flex-col items-center text-center">
          <IgProfileBadge
            avatarSrc={avatarSrc}
            displayName={displayName}
            handle={handle}
            badgeLabel={badgeLabel}
          />

          <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-50">
            {displayName}
          </h1>

          <p className="mt-1 font-mono text-sm text-indigo-300">{handle}</p>

          <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-300">
            {tagline}
          </p>
        </header>

        {showHighlights && highlights.length > 0 && (
          <section aria-label="Story highlights preview">
            <ul className="grid grid-cols-4 gap-2">
              {highlights.map((chip) => (
                <li
                  key={chip.id}
                  data-highlight-id={chip.id}
                  className="flex flex-col items-center gap-1.5 text-center"
                >
                  <div
                    className={cn(
                      "flex h-12 w-12 items-center justify-center rounded-full border bg-gradient-to-br text-xs font-semibold shadow-sm",
                      HIGHLIGHT_ACCENT_STYLES[chip.accent]
                    )}
                    title={chip.subtitle}
                    aria-hidden="true"
                  >
                    {chip.label
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0] ?? "")
                      .join("")
                      .toUpperCase()}
                  </div>
                  <span className="line-clamp-1 text-[11px] font-medium text-zinc-300">
                    {chip.label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <nav aria-label="Quick links">
          <ul className="flex flex-col gap-3">
            {destinations.map((dest) => {
              const href = buildIgUtmUrl(
                dest.path,
                {
                  source: dest.utmSource ?? utmSource,
                  medium: dest.utmMedium ?? utmMedium,
                  campaign: dest.utmCampaign ?? utmCampaign,
                  content: dest.utmContent,
                },
                baseUrl
              );

              return (
                <li key={dest.id}>
                  <a
                    href={href}
                    target={dest.external ? "_blank" : undefined}
                    rel={dest.external ? "noopener noreferrer" : undefined}
                    data-destination-id={dest.id}
                    data-utm-content={dest.utmContent}
                    onClick={
                      onDestinationClick
                        ? () => onDestinationClick(dest, href)
                        : undefined
                    }
                    className={cn(
                      "group flex items-start gap-3.5 rounded-2xl border p-4 transition-all duration-150 motion-reduce:transition-none",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950",
                      dest.featured
                        ? "border-indigo-400/60 bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-950/50 hover:from-indigo-500 hover:to-purple-500"
                        : "border-zinc-800/90 bg-zinc-900/75 text-zinc-100 hover:border-indigo-500/50 hover:bg-zinc-900"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                        dest.featured
                          ? "border-white/25 bg-white/15"
                          : "border-zinc-700/80 bg-zinc-950/80"
                      )}
                    >
                      {renderDestinationIcon(dest.icon, dest.featured)}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold leading-tight">
                          {dest.label}
                        </span>
                        {dest.badge && (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                              dest.featured
                                ? "bg-white/20 text-white"
                                : "border border-indigo-500/30 bg-indigo-500/15 text-indigo-200"
                            )}
                          >
                            {dest.badge}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "mt-1 block text-xs leading-relaxed",
                          dest.featured ? "text-indigo-50/90" : "text-zinc-400"
                        )}
                      >
                        {dest.description}
                      </span>
                    </span>

                    <ArrowUpRight
                      className={cn(
                        "mt-1 h-4 w-4 shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none",
                        dest.featured ? "text-white/90" : "text-zinc-500 group-hover:text-indigo-300"
                      )}
                      aria-hidden="true"
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <footer className="mt-2 border-t border-zinc-800/80 pt-5 text-center">
          <p className="text-xs text-zinc-400">
            Free client-side exports · Zero watermarks · Original &amp; CC0 templates
          </p>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
            {handle} · Studio Edition
          </p>
        </footer>
      </main>
    </AuroraHero>
  );
}
