import type { ReactNode } from "react";
import {
  DEFAULT_STAGE_GUIDES,
  DEFAULT_STAGE_VIEWPORT,
  type CanvasGuideSettings,
} from "../lib/design-system-tokens";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  computeSafeAreaRect,
  type ViewportState,
} from "../lib/editor-viewport";
import { cn } from "../lib/utils";

/* -------------------------------------------------------------------------- */
/* PRJ-4504: Original inline SVG mascot character (5 expressions, zero scripts) */
/* -------------------------------------------------------------------------- */

export const MASCOT_EXPRESSIONS = [
  "neutral",
  "smug",
  "shocked",
  "thinking",
  "celebrating",
] as const;

export type MascotExpression = (typeof MASCOT_EXPRESSIONS)[number];

export interface MemeMascotProps {
  expression?: MascotExpression;
  size?: number;
  className?: string;
  /** Accessible label override; defaults to a description of the expression. */
  title?: string;
  /** When true, marks the SVG decorative with `aria-hidden="true"`. */
  decorative?: boolean;
  /** Primary accent color used for antenna spark and expression highlights. */
  accentColor?: string;
}

const EXPRESSION_LABELS: Readonly<Record<MascotExpression, string>> = {
  neutral: "Meme Studio mascot looking neutral and ready",
  smug: "Meme Studio mascot looking smug",
  shocked: "Meme Studio mascot looking shocked",
  thinking: "Meme Studio mascot deep in thought",
  celebrating: "Meme Studio mascot celebrating",
};

function renderMascotFace(expression: MascotExpression, accentColor: string): ReactNode {
  switch (expression) {
    case "smug":
      return (
        <g data-expression="smug">
          {/* Slightly lowered asymmetric brows */}
          <path d="M29 44 L45 47" stroke="#09090b" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M55 46 L71 42" stroke="#09090b" strokeWidth="3.2" strokeLinecap="round" />
          {/* Half-lidded confident eyes */}
          <rect x="32" y="48" width="11" height="7" rx="3.5" fill="#09090b" />
          <rect x="57" y="47" width="11" height="7" rx="3.5" fill="#09090b" />
          <circle cx="39" cy="50" r="1.6" fill="#fafafa" />
          <circle cx="64" cy="49" r="1.6" fill="#fafafa" />
          {/* Cheeky smirk */}
          <path
            d="M36 66 Q52 67 66 59"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <circle cx="29" cy="60" r="3.5" fill={accentColor} opacity="0.3" />
          <circle cx="71" cy="58" r="3.5" fill={accentColor} opacity="0.3" />
        </g>
      );

    case "shocked":
      return (
        <g data-expression="shocked">
          {/* Raised high brows */}
          <path
            d="M28 40 Q37 33 45 39"
            fill="none"
            stroke="#09090b"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M55 39 Q63 33 72 40"
            fill="none"
            stroke="#09090b"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Wide open eyes */}
          <circle cx="37" cy="50" r="7.5" fill="#ffffff" stroke="#09090b" strokeWidth="2.8" />
          <circle cx="63" cy="50" r="7.5" fill="#ffffff" stroke="#09090b" strokeWidth="2.8" />
          <circle cx="37" cy="50" r="2.8" fill="#09090b" />
          <circle cx="63" cy="50" r="2.8" fill="#09090b" />
          {/* O mouth */}
          <ellipse cx="50" cy="67" rx="7" ry="8" fill="#09090b" />
          <ellipse cx="50" cy="70" rx="4" ry="2.6" fill="#f43f5e" />
          {/* Sweat drop */}
          <path
            d="M78 39 C78 39 83 45 83 48 A5 5 0 1 1 73 48 C73 45 78 39 78 39 Z"
            fill="#38bdf8"
            stroke="#09090b"
            strokeWidth="1.6"
          />
        </g>
      );

    case "thinking":
      return (
        <g data-expression="thinking">
          {/* One raised brow, one flat */}
          <path d="M29 45 L45 45" stroke="#09090b" strokeWidth="3.2" strokeLinecap="round" />
          <path
            d="M55 40 Q63 35 71 41"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Eyes looking up-right */}
          <circle cx="37" cy="51" r="5" fill="#09090b" />
          <circle cx="63" cy="50" r="5" fill="#09090b" />
          <circle cx="39" cy="49" r="1.8" fill="#fafafa" />
          <circle cx="65" cy="48" r="1.8" fill="#fafafa" />
          {/* Wavy puzzled mouth */}
          <path
            d="M38 66 Q45 63 50 66 Q56 69 62 64"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Thought dots */}
          <circle cx="81" cy="30" r="2.6" fill={accentColor} />
          <circle cx="87" cy="23" r="4" fill={accentColor} opacity="0.85" />
          <circle cx="92" cy="14" r="5" fill={accentColor} opacity="0.65" />
        </g>
      );

    case "celebrating":
      return (
        <g data-expression="celebrating">
          {/* Joyful curved eyes */}
          <path
            d="M30 52 Q37 42 44 52"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d="M56 52 Q63 42 70 52"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          {/* Big open smile */}
          <path
            d="M35 61 Q50 78 65 61 Z"
            fill="#09090b"
            stroke="#09090b"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M42 68 Q50 73 58 68" fill="#f43f5e" />
          {/* Static confetti geometry */}
          <rect x="11" y="20" width="6" height="6" rx="1.5" fill={accentColor} transform="rotate(18 14 23)" />
          <rect x="83" y="20" width="6" height="6" rx="1.5" fill="#a855f7" transform="rotate(-22 86 23)" />
          <circle cx="15" cy="40" r="3" fill="#facc15" />
          <circle cx="87" cy="40" r="3" fill="#38bdf8" />
          <path d="M18 10 L22 15 M82 10 L78 15" stroke="#fafafa" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );

    case "neutral":
    default:
      return (
        <g data-expression="neutral">
          {/* Balanced friendly eyes */}
          <circle cx="37" cy="50" r="5.2" fill="#09090b" />
          <circle cx="63" cy="50" r="5.2" fill="#09090b" />
          <circle cx="38.8" cy="48.2" r="1.8" fill="#fafafa" />
          <circle cx="64.8" cy="48.2" r="1.8" fill="#fafafa" />
          {/* Subtle smile */}
          <path
            d="M39 65 Q50 71 61 65"
            fill="none"
            stroke="#09090b"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <circle cx="28" cy="59" r="3.2" fill={accentColor} opacity="0.22" />
          <circle cx="72" cy="59" r="3.2" fill={accentColor} opacity="0.22" />
        </g>
      );
  }
}

/**
 * Original inline SVG mascot character for meme.humza.website.
 * Strictly static vector primitives — zero `<script>`, zero `on*` handlers, zero external refs.
 */
export function MemeMascot({
  expression = "neutral",
  size = 96,
  className,
  title,
  decorative = false,
  accentColor = "var(--verdigris, #10b981)",
}: MemeMascotProps) {
  const safeSize = Number.isFinite(size) && size > 0 ? Math.round(size) : 96;
  const label = title ?? EXPRESSION_LABELS[expression];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={safeSize}
      height={safeSize}
      className={cn("inline-block shrink-0 select-none", className)}
      data-mascot-expression={expression}
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
    >
      {!decorative && <title>{label}</title>}
      {/* Antenna stem and studio spark */}
      <line
        x1="50"
        y1="26"
        x2="50"
        y2="16"
        stroke="#27272a"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="50" cy="13" r="6" fill={accentColor} stroke="#09090b" strokeWidth="2.4" />
      <circle cx="48" cy="11" r="1.8" fill="#ffffff" opacity="0.85" />

      {/* Side ear dials */}
      <rect x="10" y="47" width="8" height="16" rx="4" fill="#3f3f46" stroke="#09090b" strokeWidth="2.4" />
      <rect x="82" y="47" width="8" height="16" rx="4" fill="#3f3f46" stroke="#09090b" strokeWidth="2.4" />

      {/* Outer chassis */}
      <rect
        x="16"
        y="26"
        width="68"
        height="58"
        rx="20"
        fill="#18181b"
        stroke="#09090b"
        strokeWidth="3.2"
      />
      {/* Subtle chassis top rim */}
      <rect x="20" y="29" width="60" height="4" rx="2" fill="#3f3f46" opacity="0.55" />

      {/* Cream paper screen visor */}
      <rect
        x="22"
        y="34"
        width="56"
        height="42"
        rx="14"
        fill="#f8fafc"
        stroke="#09090b"
        strokeWidth="2.2"
      />

      {/* Expression layer */}
      {renderMascotFace(expression, accentColor)}

      {/* Compact base stand / collar */}
      <rect x="34" y="84" width="32" height="7" rx="3.5" fill="#27272a" stroke="#09090b" strokeWidth="2.4" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* PRJ-4491 + PRJ-4504: CanvasStageFrame wrapper for zoom / pan / guides      */
/* -------------------------------------------------------------------------- */

export interface CanvasStageFrameProps {
  children: ReactNode;
  viewport?: ViewportState;
  guides?: Partial<CanvasGuideSettings>;
  canvasWidth?: number;
  canvasHeight?: number;
  stageLabel?: string;
  className?: string;
  contentClassName?: string;
  dataTestId?: string;
}

/**
 * Reusable frame that wraps the meme canvas with safe clamped zoom/pan
 * transforms and optional non-interactive ruler, grid, crosshair, and
 * social safe-area guide overlays.
 */
export function CanvasStageFrame({
  children,
  viewport = DEFAULT_STAGE_VIEWPORT,
  guides,
  canvasWidth = 600,
  canvasHeight = 600,
  stageLabel = "Canvas stage",
  className,
  contentClassName,
  dataTestId = "canvas-stage-frame",
}: CanvasStageFrameProps) {
  const safeWidth = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 600;
  const safeHeight = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : 600;
  const safeZoom = Number.isFinite(viewport.zoom)
    ? clampZoom(viewport.zoom, MIN_ZOOM, MAX_ZOOM)
    : DEFAULT_STAGE_VIEWPORT.zoom;
  const safePanX = Number.isFinite(viewport.panX) ? viewport.panX : 0;
  const safePanY = Number.isFinite(viewport.panY) ? viewport.panY : 0;

  const resolvedGuides: CanvasGuideSettings = {
    ...DEFAULT_STAGE_GUIDES,
    ...guides,
  };

  const safeAreaRect =
    resolvedGuides.safeAreaPreset !== "none"
      ? computeSafeAreaRect(
          { width: safeWidth, height: safeHeight },
          resolvedGuides.safeAreaPreset,
        )
      : null;

  const activeGuideFlags = [
    resolvedGuides.showGrid ? "grid" : null,
    resolvedGuides.showRulers ? "rulers" : null,
    resolvedGuides.showCrosshair ? "crosshair" : null,
    resolvedGuides.showSmartGuides ? "smart" : null,
    resolvedGuides.safeAreaPreset !== "none" ? `safe:${resolvedGuides.safeAreaPreset}` : null,
  ]
    .filter(Boolean)
    .join(",");

  const gridStep =
    Number.isFinite(resolvedGuides.gridSpacing) && resolvedGuides.gridSpacing > 0
      ? resolvedGuides.gridSpacing
      : DEFAULT_STAGE_GUIDES.gridSpacing;

  return (
    <section
      aria-label={stageLabel}
      data-testid={dataTestId}
      data-zoom={safeZoom.toFixed(2)}
      data-pan-x={Math.round(safePanX)}
      data-pan-y={Math.round(safePanY)}
      data-safe-area={resolvedGuides.safeAreaPreset}
      data-stage-guides={activeGuideFlags}
      className={cn(
        "relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950/90",
        className,
      )}
    >
      {/* Subtle ruler bars when enabled */}
      {resolvedGuides.showRulers && (
        <>
          <div
            aria-hidden="true"
            data-stage-rulers="top"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-4 border-b border-zinc-800/80 bg-zinc-900/80"
          />
          <div
            aria-hidden="true"
            data-stage-rulers="left"
            className="pointer-events-none absolute inset-y-0 left-0 z-20 w-4 border-r border-zinc-800/80 bg-zinc-900/80"
          />
        </>
      )}

      {/* Transformed stage surface */}
      <div
        className={cn(
          "relative flex min-h-[240px] items-center justify-center p-6",
          resolvedGuides.showRulers && "pl-8 pt-8",
        )}
      >
        <div
          className={cn(
            "relative origin-top-left transition-transform duration-150 ease-out motion-reduce:transition-none",
            contentClassName,
          )}
          style={{
            width: safeWidth,
            height: safeHeight,
            transform: `translate3d(${safePanX}px, ${safePanY}px, 0) scale(${safeZoom})`,
          }}
        >
          {children}

          {/* Grid overlay */}
          {resolvedGuides.showGrid && (
            <div
              aria-hidden="true"
              data-stage-overlay="grid"
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(99, 102, 241, 0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(99, 102, 241, 0.18) 1px, transparent 1px)",
                backgroundSize: `${gridStep}px ${gridStep}px`,
              }}
            />
          )}

          {/* Crosshair / smart guide center axes */}
          {(resolvedGuides.showCrosshair || resolvedGuides.showSmartGuides) && (
            <div
              aria-hidden="true"
              data-stage-overlay="crosshair"
              className="pointer-events-none absolute inset-0 z-10"
            >
              <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-emerald-400/45" />
              <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-emerald-400/45" />
            </div>
          )}

          {/* Social safe-area overlay */}
          {safeAreaRect && (
            <div
              aria-hidden="true"
              data-stage-overlay="safe-area"
              className="pointer-events-none absolute z-10 rounded-md border border-dashed border-amber-400/80 bg-amber-400/5"
              style={{
                left: safeAreaRect.x,
                top: safeAreaRect.y,
                width: safeAreaRect.width,
                height: safeAreaRect.height,
              }}
            />
          )}
        </div>
      </div>

      {/* Read-only zoom pill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 right-2 z-20 rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
      >
        {Math.round(safeZoom * 100)}%
      </div>
    </section>
  );
}
