import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";

export interface ShortcutModalProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Editing",
    items: [
      { keys: ["Ctrl/Cmd", "Z"], description: "Undo" },
      { keys: ["Ctrl/Cmd", "Shift", "Z"], description: "Redo" },
      { keys: ["Arrow keys"], description: "Nudge layer 1%" },
      { keys: ["Shift", "Arrow"], description: "Nudge 5%" },
      { keys: ["Ctrl/Cmd", "V"], description: "Paste BYO image" },
    ],
  },
  {
    title: "Navigation",
    items: [
      { keys: ["Ctrl/Cmd", "K"], description: "Command Palette" },
      { keys: ["?"], description: "Toggle shortcuts help" },
    ],
  },
];

export function ShortcutModal({ open, onClose }: ShortcutModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-zinc-950 border border-zinc-800 p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="shortcut-modal-title"
                className="text-base font-bold tracking-tight text-zinc-100"
              >
                Keyboard Shortcuts
              </h2>
              <p className="text-[11px] text-zinc-400">
                Quick controls for the meme editor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {group.title}
              </div>
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-zinc-200">{item.description}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((key, idx) => (
                        <span key={key} className="inline-flex items-center gap-1">
                          {idx > 0 && (
                            <span className="text-[10px] text-zinc-600">+</span>
                          )}
                          <kbd className="inline-flex items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-300 shadow-sm">
                            {key}
                          </kbd>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-500">
          <span>
            Press <kbd className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">Esc</kbd> to close
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
