import { useRef, useState, type ChangeEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  FileCode2,
  RotateCcw,
  Shapes,
  SlidersHorizontal,
  Upload,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_CROP_RECT,
  DEFAULT_IMAGE_ADJUSTMENTS,
  computeAspectCrop,
  sanitizeSvgMarkup,
  type CropAspect,
  type CropRect,
  type ImageAdjustments,
  type ImageMask,
  type ImageMaskShape,
} from "@meme/shared";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export interface ImageToolsPanelProps {
  crop: CropRect;
  onCropChange: (crop: CropRect) => void;
  mask: ImageMask;
  onMaskChange: (mask: ImageMask) => void;
  adjustments: ImageAdjustments;
  onAdjustmentsChange: (adjustments: ImageAdjustments) => void;
  onSvgImported: (sanitizedSvg: string) => void;
  srcWidth?: number;
  srcHeight?: number;
}

const CROP_ASPECTS: { id: CropAspect; label: string }[] = [
  { id: "free", label: "Free" },
  { id: "1:1", label: "1:1" },
  { id: "4:5", label: "4:5" },
  { id: "16:9", label: "16:9" },
  { id: "9:16", label: "9:16" },
];

const MASK_SHAPES: { id: ImageMaskShape; label: string }[] = [
  { id: "none", label: "None" },
  { id: "circle", label: "Circle" },
  { id: "rounded", label: "Rounded" },
  { id: "star", label: "Star" },
  { id: "blob", label: "Blob" },
];

interface AdjustmentConfig {
  key: keyof ImageAdjustments;
  label: string;
  min: number;
  max: number;
  unit: string;
  defaultValue: number;
}

const ADJUSTMENT_SLIDERS: AdjustmentConfig[] = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, unit: "%", defaultValue: 100 },
  { key: "contrast", label: "Contrast", min: 0, max: 200, unit: "%", defaultValue: 100 },
  { key: "saturation", label: "Saturation", min: 0, max: 200, unit: "%", defaultValue: 100 },
  { key: "hue", label: "Hue", min: -180, max: 180, unit: "°", defaultValue: 0 },
  { key: "blur", label: "Blur", min: 0, max: 20, unit: "px", defaultValue: 0 },
  { key: "sharpen", label: "Sharpen", min: 0, max: 100, unit: "%", defaultValue: 0 },
];

type SvgStatus =
  | { kind: "idle" }
  | { kind: "clean" }
  | { kind: "sanitized"; strippedCount: number }
  | { kind: "error"; message: string };

function rectsClose(a: CropRect, b: CropRect): boolean {
  const eps = 0.002;
  return (
    Math.abs(a.x - b.x) < eps &&
    Math.abs(a.y - b.y) < eps &&
    Math.abs(a.w - b.w) < eps &&
    Math.abs(a.h - b.h) < eps
  );
}

export function ImageToolsPanel({
  crop,
  onCropChange,
  mask,
  onMaskChange,
  adjustments,
  onAdjustmentsChange,
  onSvgImported,
  srcWidth = 1080,
  srcHeight = 1350,
}: ImageToolsPanelProps) {
  const [activeAspect, setActiveAspect] = useState<CropAspect>("free");
  const [svgInput, setSvgInput] = useState("");
  const [recolorEnabled, setRecolorEnabled] = useState(false);
  const [recolorHex, setRecolorHex] = useState("#6366f1");
  const [svgStatus, setSvgStatus] = useState<SvgStatus>({ kind: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isCropModified = !rectsClose(crop, DEFAULT_CROP_RECT);
  const areAdjustmentsModified = ADJUSTMENT_SLIDERS.some(
    (s) => adjustments[s.key] !== s.defaultValue
  );

  const handleSelectAspect = (aspect: CropAspect) => {
    setActiveAspect(aspect);
    onCropChange(computeAspectCrop(aspect, srcWidth, srcHeight));
  };

  const handleResetCrop = () => {
    setActiveAspect("free");
    onCropChange({ ...DEFAULT_CROP_RECT });
  };

  const handleImportSvg = (raw: string) => {
    const result = sanitizeSvgMarkup(
      raw,
      recolorEnabled ? { recolorHex } : undefined
    );
    if (!result.ok) {
      setSvgStatus({ kind: "error", message: result.error });
      return;
    }

    onSvgImported(result.svg);
    if (result.strippedCount > 0) {
      setSvgStatus({ kind: "sanitized", strippedCount: result.strippedCount });
    } else {
      setSvgStatus({ kind: "clean" });
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setSvgInput(text);
      handleImportSvg(text);
    } catch {
      setSvgStatus({ kind: "error", message: "Could not read SVG file." });
    } finally {
      event.target.value = "";
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-zinc-100">
      {/* Crop Section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <Crop className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            Crop Aspect
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetCrop}
            disabled={!isCropModified && activeAspect === "free"}
            className="h-7 gap-1 px-2 text-xs text-zinc-400 hover:text-zinc-100"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset Crop
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CROP_ASPECTS.map((preset) => {
            const active = activeAspect === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectAspect(preset.id)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/20 text-indigo-200"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">
          x: {Math.round(crop.x * 100)}% · y: {Math.round(crop.y * 100)}% · w:{" "}
          {Math.round(crop.w * 100)}% · h: {Math.round(crop.h * 100)}%
        </p>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Mask Section */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
          <Shapes className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          Mask Shape
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {MASK_SHAPES.map((shape) => {
            const active = mask.shape === shape.id;
            return (
              <button
                key={shape.id}
                type="button"
                onClick={() => onMaskChange({ ...mask, shape: shape.id })}
                className={cn(
                  "rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition-colors",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/20 text-indigo-200"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                )}
              >
                {shape.label}
              </button>
            );
          })}
        </div>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Feather</span>
            <span className="tabular-nums text-zinc-300">{mask.feather}px</span>
          </div>
          <input
            type="range"
            min={0}
            max={40}
            step={1}
            value={mask.feather}
            onChange={(e) =>
              onMaskChange({ ...mask, feather: Number(e.target.value) })
            }
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-indigo-500"
          />
        </label>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* Adjustments Section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            Adjustments
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onAdjustmentsChange({ ...DEFAULT_IMAGE_ADJUSTMENTS })}
            disabled={!areAdjustmentsModified}
            className="h-7 gap-1 px-2 text-xs text-zinc-400 hover:text-zinc-100"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset All
          </Button>
        </div>

        <div className="space-y-2.5">
          {ADJUSTMENT_SLIDERS.map((slider) => {
            const value = adjustments[slider.key];
            const isChanged = value !== slider.defaultValue;
            return (
              <div key={slider.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">{slider.label}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums text-zinc-300">
                      {value}
                      {slider.unit}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAdjustmentsChange({
                          ...adjustments,
                          [slider.key]: slider.defaultValue,
                        })
                      }
                      disabled={!isChanged}
                      aria-label={`Reset ${slider.label}`}
                      title={`Reset ${slider.label}`}
                      className={cn(
                        "rounded p-0.5 transition-colors",
                        isChanged
                          ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          : "cursor-default text-zinc-700"
                      )}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  step={1}
                  value={value}
                  onChange={(e) =>
                    onAdjustmentsChange({
                      ...adjustments,
                      [slider.key]: Number(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-indigo-500"
                />
              </div>
            );
          })}
        </div>
      </section>

      <div className="h-px bg-zinc-800/80" />

      {/* SVG Import Section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <FileCode2 className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            Import SVG
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            Upload .svg
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".svg,image/svg+xml"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
        </div>

        <textarea
          rows={3}
          value={svgInput}
          onChange={(e) => setSvgInput(e.target.value)}
          placeholder='<svg viewBox="0 0 24 24">...</svg>'
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={recolorEnabled}
              onChange={(e) => setRecolorEnabled(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 accent-indigo-500"
            />
            <span>Recolor</span>
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(recolorHex) ? recolorHex : "#6366f1"}
              onChange={(e) => setRecolorHex(e.target.value)}
              disabled={!recolorEnabled}
              aria-label="SVG recolor picker"
              className="h-6 w-6 cursor-pointer rounded border border-zinc-700 bg-transparent disabled:opacity-40"
            />
            <input
              type="text"
              value={recolorHex}
              onChange={(e) => setRecolorHex(e.target.value)}
              disabled={!recolorEnabled}
              placeholder="#6366f1"
              className="w-20 rounded-md border border-zinc-800 bg-zinc-950/70 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200 focus:border-indigo-500/70 focus:outline-none disabled:opacity-40"
            />
          </label>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => handleImportSvg(svgInput)}
            disabled={!svgInput.trim()}
            className="h-7 px-3 text-xs"
          >
            Sanitize &amp; Import
          </Button>
        </div>

        {svgStatus.kind !== "idle" && (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
              svgStatus.kind === "clean" &&
                "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
              svgStatus.kind === "sanitized" &&
                "border-amber-500/30 bg-amber-500/10 text-amber-200",
              svgStatus.kind === "error" &&
                "border-red-500/30 bg-red-500/10 text-red-200"
            )}
          >
            {svgStatus.kind === "clean" && (
              <>
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>SVG imported cleanly. No unsafe elements or attributes found.</span>
              </>
            )}
            {svgStatus.kind === "sanitized" && (
              <>
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  SVG sanitized &amp; imported. Stripped {svgStatus.strippedCount} unsafe{" "}
                  {svgStatus.strippedCount === 1 ? "element/attribute" : "elements/attributes"}.
                </span>
              </>
            )}
            {svgStatus.kind === "error" && (
              <>
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{svgStatus.message}</span>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
