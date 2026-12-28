import { cn } from "../lib/utils";

export interface TemplateMarqueeItem {
  id: string;
  name: string;
  category: string;
}

export interface TemplateMarqueeProps {
  templates: Array<TemplateMarqueeItem>;
  onSelect: (id: string) => void;
  className?: string;
}

const marqueeStyles = `
@keyframes meme-template-marquee {
  0% {
    transform: translate3d(0, 0, 0);
  }
  100% {
    transform: translate3d(-50%, 0, 0);
  }
}

.meme-marquee-track {
  display: flex;
  width: max-content;
  animation: meme-template-marquee 32s linear infinite;
  will-change: transform;
}

.meme-marquee:hover .meme-marquee-track,
.meme-marquee:focus-within .meme-marquee-track {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .meme-marquee {
    overflow-x: auto;
  }
  .meme-marquee-track {
    animation: none;
    transform: none;
  }
  .meme-marquee-duplicate {
    display: none;
  }
}
`;

export function TemplateMarquee({
  templates,
  onSelect,
  className,
}: TemplateMarqueeProps) {
  if (templates.length === 0) return null;

  const renderGroup = (isDuplicate: boolean) => (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2 pr-2",
        isDuplicate && "meme-marquee-duplicate"
      )}
      aria-hidden={isDuplicate || undefined}
    >
      {templates.map((tpl) => (
        <button
          key={`${isDuplicate ? "dup" : "main"}-${tpl.id}`}
          type="button"
          tabIndex={isDuplicate ? -1 : undefined}
          onClick={() => onSelect(tpl.id)}
          className={cn(
            "group inline-flex shrink-0 items-center gap-2 rounded-full border border-zinc-800/80 bg-zinc-900/70 px-3.5 py-1.5 text-xs font-medium text-zinc-200",
            "transition-colors duration-150 hover:border-indigo-500/50 hover:bg-zinc-800/90 hover:text-white",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
          )}
        >
          <span className="truncate max-w-[160px]">{tpl.name}</span>
          <span className="rounded-full bg-zinc-800/90 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400 transition-colors group-hover:bg-indigo-500/20 group-hover:text-indigo-200">
            {tpl.category}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div
      className={cn(
        "meme-marquee relative w-full overflow-hidden py-1",
        className
      )}
      role="region"
      aria-label="Template quick picker"
    >
      <style>{marqueeStyles}</style>
      <div
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-[var(--surface-bg,#09090b)] to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-[var(--surface-bg,#09090b)] to-transparent"
        aria-hidden="true"
      />
      <div className="meme-marquee-track">
        {renderGroup(false)}
        {renderGroup(true)}
      </div>
    </div>
  );
}
