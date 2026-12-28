import {
  Check,
  Download,
  Image as ImageIcon,
  Maximize2,
  Package,
  Share2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export type ExportScale = 1 | 2 | 3;
export type ExportFormat = "png" | "jpeg" | "webp";

export interface ExportPreset {
  id: string;
  label: string;
  platform: string;
  width: number;
  height: number;
  aspect: string;
}

export const EXPORT_PRESETS: readonly ExportPreset[] = [
  {
    id: "ig-square",
    label: "IG Square",
    platform: "Instagram",
    width: 1080,
    height: 1080,
    aspect: "1:1",
  },
  {
    id: "ig-portrait",
    label: "IG Portrait",
    platform: "Instagram",
    width: 1080,
    height: 1350,
    aspect: "4:5",
  },
  {
    id: "ig-story",
    label: "IG Story",
    platform: "Instagram",
    width: 1080,
    height: 1920,
    aspect: "9:16",
  },
  {
    id: "x-image",
    label: "X Image",
    platform: "X / Twitter",
    width: 1600,
    height: 900,
    aspect: "16:9",
  },
  {
    id: "discord-emoji",
    label: "Discord Emoji",
    platform: "Discord",
    width: 128,
    height: 128,
    aspect: "1:1",
  },
  {
    id: "discord-sticker",
    label: "Discord Sticker",
    platform: "Discord",
    width: 320,
    height: 320,
    aspect: "1:1",
  },
  {
    id: "whatsapp-sticker",
    label: "WhatsApp Sticker",
    platform: "WhatsApp",
    width: 512,
    height: 512,
    aspect: "1:1",
  },
] as const;

const SCALE_OPTIONS: readonly ExportScale[] = [1, 2, 3];

export interface ExportPresetsPanelProps {
  selectedPresetId: string;
  onSelectPreset: (presetId: string) => void;
  scale: ExportScale;
  onScaleChange: (scale: ExportScale) => void;
  format: ExportFormat;
  quality: number;
  onQualityChange: (quality: number) => void;
  watermarkEnabled?: boolean;
  onWatermarkEnabledChange: (enabled: boolean) => void;
  onExportBundle: () => void;
  onShare: () => void;
  className?: string;
}

export function ExportPresetsPanel({
  selectedPresetId,
  onSelectPreset,
  scale,
  onScaleChange,
  format,
  quality,
  onQualityChange,
  watermarkEnabled = false,
  onWatermarkEnabledChange,
  onExportBundle,
  onShare,
  className,
}: ExportPresetsPanelProps) {
  const selectedPreset =
    EXPORT_PRESETS.find((preset) => preset.id === selectedPresetId) ??
    EXPORT_PRESETS[0];

  const isLossyFormat = format === "jpeg" || format === "webp";
  const outputWidth = selectedPreset.width * scale;
  const outputHeight = selectedPreset.height * scale;
  const normalizedQuality = Math.round(quality <= 1 ? quality * 100 : quality);

  return (
    <div
      className={cn(
        "space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-zinc-100",
        className
      )}
    >
      {/* Platform Preset Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <ImageIcon
              className="h-3.5 w-3.5 text-indigo-400"
              aria-hidden="true"
            />
            Platform Presets
          </div>
          <span className="rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400">
            {outputWidth}×{outputHeight}
          </span>
        </div>

        <div
          className="grid grid-cols-2 gap-1.5"
          role="radiogroup"
          aria-label="Export platform presets"
        >
          {EXPORT_PRESETS.map((preset) => {
            const active = preset.id === selectedPreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onSelectPreset(preset.id)}
                className={cn(
                  "group relative flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/15 text-indigo-100"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/80 hover:text-zinc-100"
                )}
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold">
                    {preset.label}
                  </span>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-indigo-300"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <span
                  className={cn(
                    "mt-0.5 text-[11px] tabular-nums",
                    active ? "text-indigo-200/80" : "text-zinc-500"
                  )}
                >
                  {preset.width}×{preset.height} · {preset.aspect}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* PNG Scale Pills */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <Maximize2
              className="h-3.5 w-3.5 text-indigo-400"
              aria-hidden="true"
            />
            {format.toUpperCase()} Scale
          </div>
          <span className="text-[11px] tabular-nums text-zinc-500">
            {scale}x resolution
          </span>
        </div>

        <div
          className="grid grid-cols-3 gap-1.5"
          role="radiogroup"
          aria-label="Export resolution scale"
        >
          {SCALE_OPTIONS.map((option) => {
            const active = scale === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onScaleChange(option)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/20 text-indigo-200"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                )}
              >
                {option}x
              </button>
            );
          })}
        </div>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Quality Control */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <label
            htmlFor="export-quality-slider"
            className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300"
          >
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-indigo-400"
              aria-hidden="true"
            />
            Quality
          </label>
          <span className="text-[11px] font-medium tabular-nums text-zinc-400">
            {isLossyFormat ? `${normalizedQuality}%` : "Lossless PNG"}
          </span>
        </div>

        <input
          id="export-quality-slider"
          type="range"
          min={10}
          max={100}
          step={5}
          value={normalizedQuality}
          disabled={!isLossyFormat}
          onChange={(event) => {
            const nextPercent = Number(event.target.value);
            onQualityChange(quality <= 1 ? nextPercent / 100 : nextPercent);
          }}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        />

        {!isLossyFormat && (
          <p className="text-[11px] text-zinc-500">
            Quality applies to JPEG and WebP exports. PNG is always lossless.
          </p>
        )}
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Optional Watermark Toggle */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Sparkles
                className="h-3.5 w-3.5 shrink-0 text-indigo-400"
                aria-hidden="true"
              />
              Watermark
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              {watermarkEnabled
                ? "On — adds subtle corner badge"
                : "Off — free watermark-free export"}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={watermarkEnabled}
            aria-label="Toggle optional watermark"
            onClick={() => onWatermarkEnabledChange(!watermarkEnabled)}
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer",
              watermarkEnabled
                ? "border-indigo-400/60 bg-indigo-600"
                : "border-zinc-700 bg-zinc-800"
            )}
          >
            <span
              className={cn(
                "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
                watermarkEnabled ? "translate-x-4" : "translate-x-0.5"
              )}
            />
          </button>
        </div>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* One-Click Actions */}
      <section className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={onExportBundle}
          className="w-full"
        >
          <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
          Export Bundle
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={onShare}
          className="w-full"
        >
          <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          Share
        </Button>
      </section>

      <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
        <Download className="h-3 w-3" aria-hidden="true" />
        Bundle includes all platform sizes at {scale}x {format.toUpperCase()}
      </p>
    </div>
  );
}
