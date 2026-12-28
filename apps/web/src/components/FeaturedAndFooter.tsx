import { Repeat2, Sparkles } from "lucide-react";
import { cn } from "../lib/utils";

export interface FeaturedMemeData {
  id: string;
  title: string;
  imageUrl?: string;
  templateName?: string;
  author?: string;
  topCaption?: string;
  bottomCaption?: string;
  remixCount?: number;
  dateLabel?: string;
}

export interface FeaturedMemeSlotProps {
  meme: FeaturedMemeData;
  onRemix: (meme: FeaturedMemeData) => void;
  className?: string;
}

/**
 * Highlights the featured meme of the day with a preview and one-click remix CTA.
 */
export function FeaturedMemeSlot({
  meme,
  onRemix,
  className,
}: FeaturedMemeSlotProps) {
  return (
    <section
      aria-label="Featured meme of the day"
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 transition-colors duration-200 hover:border-indigo-500/40 sm:p-5",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-indigo-500/10 blur-3xl"
      />

      <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950 sm:w-48">
          {meme.imageUrl ? (
            <img
              src={meme.imageUrl}
              alt={meme.title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-between bg-gradient-to-br from-zinc-900 via-zinc-950 to-indigo-950/60 p-3 text-center">
              <span className="line-clamp-2 text-[10px] font-bold uppercase tracking-wide text-zinc-200">
                {meme.topCaption ?? "MEME OF THE DAY"}
              </span>
              <Sparkles className="h-5 w-5 text-indigo-400/70" aria-hidden="true" />
              <span className="line-clamp-2 text-[10px] font-bold uppercase tracking-wide text-zinc-200">
                {meme.bottomCaption ?? meme.title}
              </span>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col items-start">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Meme of the Day
            </span>
            {meme.dateLabel && (
              <span className="text-xs text-zinc-500">{meme.dateLabel}</span>
            )}
          </div>

          <h2 className="mt-2.5 truncate text-lg font-semibold tracking-tight text-zinc-100">
            {meme.title}
          </h2>

          <p className="mt-1 text-sm text-zinc-400">
            {[
              meme.templateName,
              meme.author ? `by ${meme.author}` : undefined,
              typeof meme.remixCount === "number"
                ? `${meme.remixCount.toLocaleString()} remixes`
                : undefined,
            ]
              .filter(Boolean)
              .join(" · ") || "Ready to remix with your own caption."}
          </p>

          <button
            type="button"
            onClick={() => onRemix(meme)}
            className={cn(
              "mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white",
              "transition-colors duration-150 hover:bg-indigo-400",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
            )}
          >
            <Repeat2 className="h-4 w-4" aria-hidden="true" />
            Remix this meme
          </button>
        </div>
      </div>
    </section>
  );
}

export interface SiteFooterLink {
  label: string;
  href: string;
  external?: boolean;
}

export const DEFAULT_FOOTER_LINKS: readonly SiteFooterLink[] = [
  { label: "llms.txt", href: "/llms.txt" },
  { label: "OpenAPI", href: "/api/v1/openapi.json" },
  { label: "GitHub", href: "https://github.com", external: true },
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
];

export interface SiteFooterProps {
  links?: readonly SiteFooterLink[];
  tagline?: string;
  className?: string;
}

/**
 * Site footer featuring the giant MEME wordmark and concise utility/legal links.
 */
export function SiteFooter({
  links = DEFAULT_FOOTER_LINKS,
  tagline = "Fast, crisp memes made right in your browser.",
  className,
}: SiteFooterProps) {
  return (
    <footer
      className={cn(
        "relative mt-16 w-full overflow-hidden border-t border-zinc-800/80 bg-zinc-950 px-6 pb-8 pt-10",
        className
      )}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <p className="max-w-xs text-sm text-zinc-400">{tagline}</p>

          <nav aria-label="Footer links">
            <ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {links.map((link) => (
                <li key={`${link.label}-${link.href}`}>
                  <a
                    href={link.href}
                    target={link.external ? "_blank" : undefined}
                    rel={link.external ? "noreferrer noopener" : undefined}
                    className="text-sm text-zinc-400 transition-colors duration-150 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-sm"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div
          aria-hidden="true"
          className="select-none overflow-hidden text-center font-black leading-[0.82] tracking-[-0.06em] text-transparent bg-clip-text bg-gradient-to-b from-zinc-700/60 via-zinc-800/35 to-transparent text-[clamp(4.5rem,22vw,16rem)]"
        >
          MEME
        </div>
      </div>
    </footer>
  );
}
