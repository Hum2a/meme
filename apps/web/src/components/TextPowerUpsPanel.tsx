import { useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Replace,
  SmilePlus,
  SpellCheck2,
  Type,
  Upload,
} from "lucide-react";
import type { TextLayer } from "@meme/shared";
import {
  ALLOWED_FONT_EXTENSIONS,
  EMOJI_CATEGORIES,
  findAndReplaceLayers,
  validateCustomFontFile,
  type EmojiCategory,
} from "../lib/text-utils";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export interface RegisteredCustomFont {
  familyName: string;
  fileName: string;
  licenseNote: string;
  size: number;
  loaded: boolean;
}

export interface TextPowerUpsPanelProps<
  T extends Pick<TextLayer, "id" | "text"> = TextLayer,
> {
  layers: T[];
  selectedLayerId: string | null;
  spellCheck: boolean;
  onSpellCheckChange: (enabled: boolean) => void;
  onInsertEmoji: (symbol: string) => void;
  onReplaceAll: (layers: T[], totalReplacements: number) => void;
  onRegisterFont: (font: RegisteredCustomFont) => void;
}

type FontUploadStatus =
  | { kind: "idle" }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string };

type ReplaceStatus =
  | { kind: "idle" }
  | { kind: "info"; message: string };

export function TextPowerUpsPanel<
  T extends Pick<TextLayer, "id" | "text"> = TextLayer,
>({
  layers,
  selectedLayerId,
  spellCheck,
  onSpellCheckChange,
  onInsertEmoji,
  onReplaceAll,
  onRegisterFont,
}: TextPowerUpsPanelProps<T>) {
  const [activeCategoryId, setActiveCategoryId] =
    useState<EmojiCategory["id"]>(EMOJI_CATEGORIES[0].id);

  const [findQuery, setFindQuery] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [replaceStatus, setReplaceStatus] = useState<ReplaceStatus>({
    kind: "idle",
  });

  const [licenseNote, setLicenseNote] = useState("");
  const [fontStatus, setFontStatus] = useState<FontUploadStatus>({
    kind: "idle",
  });
  const [isRegisteringFont, setIsRegisteringFont] = useState(false);
  const fontInputRef = useRef<HTMLInputElement>(null);

  const activeCategory =
    EMOJI_CATEGORIES.find((cat) => cat.id === activeCategoryId) ??
    EMOJI_CATEGORIES[0];

  const handleReplaceAll = () => {
    if (!findQuery) {
      setReplaceStatus({
        kind: "info",
        message: "Enter text to find across layers.",
      });
      return;
    }

    const result = findAndReplaceLayers(layers, findQuery, replaceValue, {
      caseSensitive,
    });

    if (result.totalReplacements === 0) {
      setReplaceStatus({
        kind: "info",
        message: `No matches found for "${findQuery}".`,
      });
      return;
    }

    onReplaceAll(result.layers, result.totalReplacements);
    setReplaceStatus({
      kind: "info",
      message: `Replaced ${result.totalReplacements} ${
        result.totalReplacements === 1 ? "occurrence" : "occurrences"
      } across layers.`,
    });
  };

  const handleFontFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validation = validateCustomFontFile(file, licenseNote);
    if (!validation.ok) {
      setFontStatus({ kind: "error", message: validation.error });
      return;
    }

    setIsRegisteringFont(true);
    setFontStatus({ kind: "idle" });

    let loaded = false;
    try {
      if (
        typeof FontFace !== "undefined" &&
        typeof document !== "undefined" &&
        "fonts" in document
      ) {
        const buffer = await file.arrayBuffer();
        const fontFace = new FontFace(validation.familyName, buffer);
        const loadedFace = await fontFace.load();
        document.fonts.add(loadedFace);
        loaded = true;
      }

      onRegisterFont({
        familyName: validation.familyName,
        fileName: file.name,
        licenseNote: licenseNote.trim(),
        size: file.size,
        loaded,
      });

      setFontStatus({
        kind: "success",
        message: loaded
          ? `Registered and loaded "${validation.familyName}".`
          : `Registered "${validation.familyName}" (live FontFace preview unavailable in this browser).`,
      });
    } catch {
      setFontStatus({
        kind: "error",
        message: "Failed to load font file. Verify it is a valid font binary.",
      });
    } finally {
      setIsRegisteringFont(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-zinc-100">
      {/* Emoji & Symbol Picker */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <SmilePlus className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            Emoji &amp; Symbols
          </div>
          {!selectedLayerId && (
            <span className="text-[11px] text-amber-400/90">
              Select a text layer
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Emoji categories">
          {EMOJI_CATEGORIES.map((category) => {
            const active = category.id === activeCategory.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategoryId(category.id)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/20 text-indigo-200"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200",
                )}
              >
                {category.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          {activeCategory.items.map((item, idx) => (
            <button
              key={`${activeCategory.id}-${item.label}-${idx}`}
              type="button"
              disabled={!selectedLayerId}
              title={item.label}
              aria-label={`Insert ${item.label} (${item.symbol})`}
              onClick={() => onInsertEmoji(item.symbol)}
              className="flex h-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950/60 text-base transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {item.symbol}
            </button>
          ))}
        </div>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Find & Replace */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
          <Replace className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          Find &amp; Replace
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find across layers..."
            aria-label="Find text"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
          />
          <input
            type="text"
            value={replaceValue}
            onChange={(e) => setReplaceValue(e.target.value)}
            placeholder="Replace with..."
            aria-label="Replace text"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(e) => setCaseSensitive(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 accent-indigo-500"
            />
            Case sensitive
          </label>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleReplaceAll}
            disabled={!findQuery || layers.length === 0}
            className="h-7 px-3 text-xs"
          >
            Replace All
          </Button>
        </div>

        {replaceStatus.kind === "info" && (
          <p role="status" className="text-[11px] text-zinc-400">
            {replaceStatus.message}
          </p>
        )}
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Spellcheck Toggle */}
      <section className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SpellCheck2 className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Spellcheck
            </p>
            <p className="text-[11px] text-zinc-500">
              Browser spellcheck for caption inputs
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={spellCheck}
          aria-label="Toggle spellcheck"
          onClick={() => onSpellCheckChange(!spellCheck)}
          className={cn(
            "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors",
            spellCheck
              ? "border-indigo-500 bg-indigo-500"
              : "border-zinc-700 bg-zinc-800",
          )}
        >
          <span
            className={cn(
              "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
              spellCheck ? "translate-x-4" : "translate-x-0.5",
            )}
          />
        </button>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Custom Font Upload */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <Type className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            Custom Font Upload
          </div>
          <span className="text-[11px] text-zinc-500">
            {ALLOWED_FONT_EXTENSIONS.join(", ")} · max 5 MB
          </span>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-zinc-400">
            Licence note (required)
          </span>
          <input
            type="text"
            value={licenseNote}
            onChange={(e) => setLicenseNote(e.target.value)}
            placeholder="e.g. Original font, CC0, or licensed for commercial use"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
          />
        </label>

        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isRegisteringFont}
            onClick={() => fontInputRef.current?.click()}
            className="h-7 gap-1.5 px-3 text-xs"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            {isRegisteringFont ? "Loading..." : "Upload Font"}
          </Button>
          <input
            ref={fontInputRef}
            type="file"
            accept=".woff2,.woff,.ttf,.otf"
            onChange={(e) => void handleFontFileChange(e)}
            className="hidden"
          />
        </div>

        {fontStatus.kind !== "idle" && (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
              fontStatus.kind === "success" &&
                "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
              fontStatus.kind === "error" &&
                "border-red-500/30 bg-red-500/10 text-red-200",
            )}
          >
            {fontStatus.kind === "success" ? (
              <CheckCircle2
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{fontStatus.message}</span>
          </div>
        )}
      </section>
    </div>
  );
}
