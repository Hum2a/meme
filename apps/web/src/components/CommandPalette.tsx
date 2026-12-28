import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, LayoutTemplate, Search, X, Zap } from "lucide-react";
import { cn } from "../lib/utils";

export interface CommandPaletteTemplate {
  id: string;
  name: string;
  category: string;
}

export interface CommandPaletteAction {
  id: string;
  label: string;
  hint?: string;
  onRun: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  templates: Array<{ id: string; name: string; category: string }>;
  onSelectTemplate: (id: string) => void;
  actions: Array<{ id: string; label: string; hint?: string; onRun: () => void }>;
}

type PaletteEntry =
  | { kind: "action"; id: string; label: string; hint?: string; run: () => void }
  | { kind: "template"; id: string; label: string; category: string; run: () => void };

export function CommandPalette({
  open,
  onClose,
  templates,
  onSelectTemplate,
  actions,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const { filteredActions, filteredTemplates, entries } = useMemo(() => {
    const q = query.trim().toLowerCase();

    const matchedActions: PaletteEntry[] = actions
      .filter((a) => {
        if (!q) return true;
        return (
          a.label.toLowerCase().includes(q) ||
          (a.hint?.toLowerCase().includes(q) ?? false)
        );
      })
      .map((a) => ({
        kind: "action",
        id: `action:${a.id}`,
        label: a.label,
        hint: a.hint,
        run: a.onRun,
      }));

    const matchedTemplates: PaletteEntry[] = templates
      .filter((t) => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
        );
      })
      .map((t) => ({
        kind: "template",
        id: `template:${t.id}`,
        label: t.name,
        category: t.category,
        run: () => onSelectTemplate(t.id),
      }));

    return {
      filteredActions: matchedActions,
      filteredTemplates: matchedTemplates,
      entries: [...matchedActions, ...matchedTemplates],
    };
  }, [actions, templates, query, onSelectTemplate]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (entries.length === 0) return;
        setActiveIndex((prev) => (prev + 1) % entries.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (entries.length === 0) return;
        setActiveIndex((prev) => (prev - 1 + entries.length) % entries.length);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const target = entries[activeIndex] ?? entries[0];
        if (target) {
          target.run();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, entries, activeIndex, onClose]);

  if (!open) return null;

  const actionCount = filteredActions.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center p-4 pt-[14vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-zinc-950 border border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-800">
          <Search className="h-4 w-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search templates or run a quick action..."
            aria-label="Search commands and templates"
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            Esc
          </kbd>
        </div>

        <div
          className="overflow-y-auto p-2 space-y-3"
          role="listbox"
          aria-label="Command results"
        >
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              No actions or templates matching &ldquo;{query}&rdquo;
            </div>
          ) : (
            <>
              {filteredActions.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Quick Actions
                  </div>
                  {filteredActions.map((entry, idx) => {
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={entry.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          entry.run();
                          onClose();
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer",
                          isActive
                            ? "bg-indigo-600/20 text-zinc-50 border border-indigo-500/40"
                            : "text-zinc-300 hover:bg-zinc-900 border border-transparent"
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Zap
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              isActive ? "text-indigo-400" : "text-zinc-500"
                            )}
                          />
                          <span className="truncate font-medium">
                            {entry.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          {entry.kind === "action" && entry.hint && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {entry.hint}
                            </span>
                          )}
                          {isActive && (
                            <CornerDownLeft className="h-3 w-3 text-indigo-400" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredTemplates.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Templates
                  </div>
                  {filteredTemplates.map((entry, idx) => {
                    const globalIdx = actionCount + idx;
                    const isActive = globalIdx === activeIndex;
                    return (
                      <button
                        key={entry.id}
                        ref={(el) => {
                          itemRefs.current[globalIdx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        onClick={() => {
                          entry.run();
                          onClose();
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer",
                          isActive
                            ? "bg-indigo-600/20 text-zinc-50 border border-indigo-500/40"
                            : "text-zinc-300 hover:bg-zinc-900 border border-transparent"
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <LayoutTemplate
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              isActive ? "text-indigo-400" : "text-zinc-500"
                            )}
                          />
                          <span className="truncate font-medium">
                            {entry.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          {entry.kind === "template" && (
                            <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                              {entry.category}
                            </span>
                          )}
                          {isActive && (
                            <CornerDownLeft className="h-3 w-3 text-indigo-400" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-zinc-800 bg-zinc-900/40 text-[10px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 font-mono text-zinc-400">↑↓</kbd> Navigate
            </span>
            <span>
              <kbd className="rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 font-mono text-zinc-400">↵</kbd> Run
            </span>
            <span>
              <kbd className="rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 font-mono text-zinc-400">Esc</kbd> Close
            </span>
          </div>
          <span>{entries.length} results</span>
        </div>
      </div>
    </div>
  );
}
