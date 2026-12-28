import { useMemo, useState } from "react";
import {
  Check,
  Download,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Type,
  Wand2,
} from "lucide-react";
import {
  DARK_STUDIO_THEME,
  DENSITY_MODES,
  PAPER_LIGHT_THEME,
  VERDIGRIS_SCALE,
  themeToCssVars,
  type ColorStep,
  type DensityMode,
  type ThemeTokens,
} from "../lib/themes";
import { cn } from "../lib/utils";
import {
  EXPORT_PRESETS,
  ExportPresetsPanel,
  type ExportFormat,
  type ExportScale,
} from "./ExportPresetsPanel";
import {
  AnimatedList,
  ClickSpark,
  Dock,
  DotGrid,
  Magnet,
  MasonryGrid,
  ShinyText,
  SplitText,
  type DockItem,
} from "./motion-extras";
import { Button } from "./ui/button";
import {
  FormField,
  Select,
  Slider,
  Switch,
  ToggleGroup,
} from "./ui/controls";

const COLOR_STEPS: readonly ColorStep[] = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950,
];

const SPECIMEN_CARDS = [
  {
    id: "card-ratio",
    title: "Aspect Lock",
    tag: "4:5 Portrait",
    heightClass: "h-28",
    note: "Safe-zone padding preserved across feed crops.",
  },
  {
    id: "card-caption",
    title: "Impact Stroke",
    tag: "Typography",
    heightClass: "h-40",
    note: "High-contrast outline caption legibility over busy photographs and reaction frames.",
  },
  {
    id: "card-batch",
    title: "Batch Export",
    tag: "Bundle",
    heightClass: "h-32",
    note: "Simultaneous PNG / WebP sizing for X, Instagram, and Discord.",
  },
  {
    id: "card-sticker",
    title: "Cutout Trim",
    tag: "Sticker",
    heightClass: "h-36",
    note: "Transparent alpha trim with optional corner badge watermark.",
  },
  {
    id: "card-verdigris",
    title: "Verdigris Accent",
    tag: "Tokens",
    heightClass: "h-24",
    note: "WCAG AA verified contrast pairs on dark and paper surfaces.",
  },
  {
    id: "card-queue",
    title: "Render Queue",
    tag: "Motion",
    heightClass: "h-36",
    note: "Staggered AnimatedList entries respecting prefers-reduced-motion.",
  },
] as const;

const ACTIVITY_ITEMS = [
  { id: "a1", label: "IG Portrait exported", meta: "1080×1350 · WebP" },
  { id: "a2", label: "Discord Sticker packed", meta: "320×320 · PNG 2x" },
  { id: "a3", label: "Verdigris theme verified", meta: "AA contrast pass" },
  { id: "a4", label: "DotGrid layer toggled", meta: "22px cell spacing" },
] as const;

const FORMAT_OPTIONS = [
  { value: "png", label: "PNG (Lossless)" },
  { value: "webp", label: "WebP (Compact)" },
  { value: "jpeg", label: "JPEG (Photo)" },
];

export function DesignShowcaseTab() {
  const [density, setDensity] = useState<DensityMode>("comfortable");
  const [previewThemeId, setPreviewThemeId] = useState<
    "dark-studio" | "paper-light"
  >("dark-studio");

  // Controls showcase state
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>("webp");
  const [autoTrim, setAutoTrim] = useState(true);
  const [reducedMotionHint, setReducedMotionHint] = useState(false);
  const [dotSpacing, setDotSpacing] = useState(22);
  const [alignmentMode, setAlignmentMode] = useState<string>("center");

  // Dock showcase state
  const [activeToolId, setActiveToolId] = useState<string>("canvas");

  // Export preset showcase state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    EXPORT_PRESETS[0].id
  );
  const [exportScale, setExportScale] = useState<ExportScale>(2);
  const [exportQuality, setExportQuality] = useState<number>(85);
  const [watermarkEnabled, setWatermarkEnabled] = useState<boolean>(false);
  const [lastAction, setLastAction] = useState<string | null>(null);

  // Replay key for AnimatedList / SplitText
  const [replayKey, setReplayKey] = useState(0);

  const activeTheme: ThemeTokens =
    previewThemeId === "paper-light" ? PAPER_LIGHT_THEME : DARK_STUDIO_THEME;
  const densityTokens = DENSITY_MODES[density];

  const cssVars = useMemo(
    () => themeToCssVars(activeTheme, density),
    [activeTheme, density]
  );

  const dockItems: DockItem[] = useMemo(
    () => [
      {
        id: "canvas",
        label: "Canvas Frame",
        icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" />,
        active: activeToolId === "canvas",
        onClick: () => setActiveToolId("canvas"),
      },
      {
        id: "type",
        label: "Caption Type",
        icon: <Type className="h-4 w-4" aria-hidden="true" />,
        active: activeToolId === "type",
        onClick: () => setActiveToolId("type"),
      },
      {
        id: "layers",
        label: "Layer Stack",
        icon: <Layers className="h-4 w-4" aria-hidden="true" />,
        active: activeToolId === "layers",
        onClick: () => setActiveToolId("layers"),
      },
      {
        id: "fx",
        label: "Spark & FX",
        icon: <Wand2 className="h-4 w-4" aria-hidden="true" />,
        active: activeToolId === "fx",
        onClick: () => setActiveToolId("fx"),
      },
      {
        id: "export",
        label: "Export Preset",
        icon: <Download className="h-4 w-4" aria-hidden="true" />,
        active: activeToolId === "export",
        onClick: () => setActiveToolId("export"),
      },
    ],
    [activeToolId]
  );

  const selectedPreset =
    EXPORT_PRESETS.find((p) => p.id === selectedPresetId) ?? EXPORT_PRESETS[0];

  return (
    <div
      style={cssVars}
      className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950 p-6 text-zinc-100 sm:p-8"
    >
      {/* PRJ-4471: DotGrid texture backdrop */}
      <DotGrid
        dotColor={
          previewThemeId === "paper-light"
            ? "rgba(4, 120, 87, 0.16)"
            : "rgba(52, 211, 153, 0.14)"
        }
        dotSize={1}
        spacing={dotSpacing}
      />

      <div className="relative z-10 space-y-8">
        {/* Specimen Catalogue Shell Header (PRJ-4475) */}
        <header className="flex flex-col gap-4 border-b border-zinc-800/80 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <ShinyText>Internal Specimen Catalogue</ShinyText>
            </div>
            <SplitText
              key={`split-${replayKey}`}
              as="h1"
              text="Design System Showcase"
              className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl"
            />
            <p className="max-w-2xl text-sm text-zinc-400">
              Live reference for Verdigris tokens, Paper Light &amp; Dark Studio
              themes, density modes, motion extras, controls, and export
              presets.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Density mode switcher"
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1"
            >
              {(["comfortable", "compact"] as const).map((mode) => {
                const active = density === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDensity(mode)}
                    className={cn(
                      "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors",
                      active
                        ? "bg-emerald-600 text-white"
                        : "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    )}
                  >
                    {DENSITY_MODES[mode].label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setPreviewThemeId((prev) =>
                  prev === "dark-studio" ? "paper-light" : "dark-studio"
                )
              }
            >
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              {previewThemeId === "dark-studio"
                ? "Preview Paper Light"
                : "Preview Dark Studio"}
            </Button>

            <Magnet strength={0.22}>
              <ClickSpark sparkColor={VERDIGRIS_SCALE[400]}>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setReplayKey((k) => k + 1)}
                >
                  Replay Motion
                </Button>
              </ClickSpark>
            </Magnet>
          </div>
        </header>

        {/* Tokens & Theme Swatches */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
              <Palette className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              Verdigris Scale &amp; Themes
            </h2>
            <span className="font-mono text-xs text-zinc-400">
              density: {densityTokens.id} ({densityTokens.controlHeightPx}px
              control height, {densityTokens.gap} gap)
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-11">
            {COLOR_STEPS.map((step) => (
              <div
                key={step}
                className="overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/70"
              >
                <div
                  className="h-10 w-full"
                  style={{ backgroundColor: VERDIGRIS_SCALE[step] }}
                />
                <div className="px-2 py-1.5">
                  <div className="text-[11px] font-semibold text-zinc-200 tabular-nums">
                    {step}
                  </div>
                  <div className="font-mono text-[10px] text-zinc-500">
                    {VERDIGRIS_SCALE[step]}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {[PAPER_LIGHT_THEME, DARK_STUDIO_THEME].map((theme) => {
              const selected = previewThemeId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() =>
                    setPreviewThemeId(
                      theme.id === "paper-light" ? "paper-light" : "dark-studio"
                    )
                  }
                  className={cn(
                    "cursor-pointer rounded-2xl border p-4 text-left transition-colors",
                    selected
                      ? "border-emerald-500/70 ring-1 ring-emerald-500/30"
                      : "border-zinc-800 hover:border-zinc-700"
                  )}
                  style={{
                    backgroundColor: theme.background,
                    color: theme.foreground,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{theme.name}</div>
                      <div
                        className="text-xs"
                        style={{ color: theme.mutedForeground }}
                      >
                        {theme.colorScheme} · bg {theme.background} · accent{" "}
                        {theme.accent}
                      </div>
                    </div>
                    <span
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{
                        backgroundColor: theme.accent,
                        color: theme.accentForeground,
                      }}
                    >
                      {selected && (
                        <Check className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                  <div
                    className="mt-3 flex items-center gap-2 rounded-xl border p-2.5 text-xs"
                    style={{
                      backgroundColor: theme.surface,
                      borderColor: theme.border,
                    }}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: theme.accent }}
                    />
                    Surface panel sample using theme tokens
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Controls & Export Preset Switcher (PRJ-4473) */}
        <section className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 lg:col-span-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
              <SlidersHorizontal
                className="h-4 w-4 text-emerald-400"
                aria-hidden="true"
              />
              Form Controls
            </h2>

            <div className="space-y-4" style={{ gap: densityTokens.gap }}>
              <FormField
                label="Output Format"
                hint="Syncs directly with the Export Presets panel."
              >
                <Select
                  value={selectedFormat}
                  onChange={(e) =>
                    setSelectedFormat(e.target.value as ExportFormat)
                  }
                  options={FORMAT_OPTIONS}
                  style={{
                    height: densityTokens.controlHeightPx,
                    fontSize: densityTokens.fontSize,
                    borderRadius: densityTokens.radius,
                  }}
                />
              </FormField>

              <Slider
                label="DotGrid Spacing"
                min={14}
                max={40}
                step={2}
                value={dotSpacing}
                onValueChange={setDotSpacing}
                formatValue={(v) => `${v}px`}
              />

              <FormField label="Caption Alignment">
                <ToggleGroup
                  aria-label="Caption alignment"
                  value={alignmentMode}
                  onValueChange={(val) => {
                    if (typeof val === "string") setAlignmentMode(val);
                  }}
                  items={[
                    { value: "left", label: "Left" },
                    { value: "center", label: "Center" },
                    { value: "right", label: "Right" },
                  ]}
                />
              </FormField>

              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <Switch
                  checked={autoTrim}
                  onCheckedChange={setAutoTrim}
                  label="Auto-trim alpha"
                  description="Crop empty sticker margins"
                />
                <Switch
                  checked={reducedMotionHint}
                  onCheckedChange={setReducedMotionHint}
                  label="Static preview"
                  description="Show reduced-motion state"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
                <ImageIcon
                  className="h-4 w-4 text-emerald-400"
                  aria-hidden="true"
                />
                Export Preset Switcher
              </h2>
              <span className="text-xs text-zinc-400">
                Active: {selectedPreset.label} ({selectedPreset.aspect})
              </span>
            </div>

            <ExportPresetsPanel
              selectedPresetId={selectedPresetId}
              onSelectPreset={(id) => {
                setSelectedPresetId(id);
                setLastAction(`Selected preset: ${id}`);
              }}
              scale={exportScale}
              onScaleChange={setExportScale}
              format={selectedFormat}
              quality={exportQuality}
              onQualityChange={setExportQuality}
              watermarkEnabled={watermarkEnabled}
              onWatermarkEnabledChange={setWatermarkEnabled}
              onExportBundle={() =>
                setLastAction(
                  `Queued bundle for ${selectedPreset.label} (${exportScale}x ${selectedFormat.toUpperCase()})`
                )
              }
              onShare={() =>
                setLastAction(`Prepared share link for ${selectedPreset.label}`)
              }
            />

            {lastAction && (
              <p
                role="status"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
              >
                {lastAction}
              </p>
            )}
          </div>
        </section>

        {/* Motion Extras: Dock (PRJ-4468), ClickSpark, Magnet, AnimatedList */}
        <section className="grid gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 lg:col-span-7">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                Quick Tool Dock &amp; Interactions
              </h2>
              <p className="text-xs text-zinc-400">
                Hover icons to preview magnification. Active tool:{" "}
                <span className="font-mono text-emerald-300">
                  {activeToolId}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Dock items={dockItems} magnify={!reducedMotionHint} />
              <Magnet disabled={reducedMotionHint} strength={0.25}>
                <ClickSpark sparkColor={VERDIGRIS_SCALE[400]}>
                  <Button type="button" variant="secondary" size="md">
                    Click for Spark
                  </Button>
                </ClickSpark>
              </Magnet>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 lg:col-span-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-300">
              AnimatedList
            </h2>
            <AnimatedList key={`list-${replayKey}`} className="gap-2">
              {ACTIVITY_ITEMS.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-zinc-200">{item.label}</span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {item.meta}
                  </span>
                </div>
              ))}
            </AnimatedList>
          </div>
        </section>

        {/* PRJ-4469: MasonryGrid specimen */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
            <LayoutGrid
              className="h-4 w-4 text-emerald-400"
              aria-hidden="true"
            />
            MasonryGrid Gallery Specimen
          </h2>
          <MasonryGrid columnsClassName="columns-1 sm:columns-2 lg:columns-3">
            {SPECIMEN_CARDS.map((card) => (
              <article
                key={card.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 transition-colors hover:border-emerald-500/50"
              >
                <div
                  className={cn(
                    "mb-3 flex items-end rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3",
                    card.heightClass
                  )}
                >
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    {card.tag}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  {card.title}
                </h3>
                <p className="mt-1 text-xs text-zinc-400">{card.note}</p>
              </article>
            ))}
          </MasonryGrid>
        </section>
      </div>
    </div>
  );
}
