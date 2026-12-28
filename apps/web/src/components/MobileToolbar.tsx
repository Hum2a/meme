import {
  Download,
  ImagePlus,
  LayoutGrid,
  Redo2,
  Sparkles,
  Type,
  Undo2,
} from "lucide-react";
import { cn } from "../lib/utils";

export type MobileToolId = "text" | "image" | "templates" | "lore";

export interface MobileToolbarProps {
  activeTool?: MobileToolId | null;
  onSelectTool: (tool: MobileToolId) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onExport: () => void;
  isExporting?: boolean;
  className?: string;
}

const TOOL_ITEMS: Array<{
  id: MobileToolId;
  label: string;
  Icon: typeof Type;
}> = [
  { id: "text", label: "Text", Icon: Type },
  { id: "image", label: "Image", Icon: ImagePlus },
  { id: "templates", label: "Templates", Icon: LayoutGrid },
  { id: "lore", label: "Lore", Icon: Sparkles },
];

export function MobileToolbar({
  activeTool = null,
  onSelectTool,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onExport,
  isExporting = false,
  className,
}: MobileToolbarProps) {
  return (
    <nav
      aria-label="Mobile editor toolbar"
      className={cn(
        "lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/95 backdrop-blur-xl",
        "px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        className
      )}
    >
      <div className="mx-auto flex max-w-lg items-center justify-between gap-1">
        <div className="flex items-center gap-0.5 min-w-0">
          {TOOL_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectTool(id)}
                className={cn(
                  "flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 text-[10px] font-medium transition-colors motion-reduce:transition-none cursor-pointer",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70",
                  isActive
                    ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/40"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 border border-transparent"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="leading-none">{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center rounded-xl border border-zinc-800/80 bg-zinc-900/60">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-xl text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-35 disabled:pointer-events-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <span
              aria-hidden="true"
              className="h-5 w-px bg-zinc-800/90"
            />
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-xl text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-35 disabled:pointer-events-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onExport}
            disabled={isExporting}
            aria-label={isExporting ? "Exporting meme" : "Export meme"}
            className={cn(
              "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-white shrink-0 cursor-pointer",
              "bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 border border-indigo-400/25 shadow-lg shadow-indigo-500/20",
              "disabled:opacity-50 disabled:pointer-events-none transition-colors motion-reduce:transition-none",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            )}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
