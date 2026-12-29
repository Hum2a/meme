import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Grid3x3,
  Hash,
  Layers,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  buildQueueAssetManifest,
  CAPTION_MODES,
  checkBannedHashtags,
  checkCaptionSafety,
  checkCopyrightPrompt,
  computeFeedGridCrop,
  DEFAULT_LORE_DROPS_ACCOUNT,
  evaluateIgPublishEligibility,
  findBannedPhrases,
  IG_MAX_CAPTION_CHARS,
  IG_MAX_HASHTAGS,
  screenAiPrompt,
  validateIgPostSpec,
  type CaptionEngineMode,
  type CaptionVoice,
  type IgFormat,
  type IgPublishEligibilityInput,
  type IgPublishEligibilityResult,
  type QueueAssetManifest,
  type QueueAssetManifestInput,
  type QueueState,
  type ValidateIgPostSpecInput,
} from "@meme/shared";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

/* -------------------------------------------------------------------------- */
/* Shared Constants                                                           */
/* -------------------------------------------------------------------------- */

export const IG_CAPTION_FOLD_CHARS = 125 as const;

export const IG_EXPORT_PRESETS = [
  {
    id: "feed-4x5",
    label: "4:5 Feed",
    subtitle: "Portrait feed post",
    aspect: "4:5",
    width: 1080,
    height: 1350,
    format: "feed-post" as IgFormat,
    safeZone: { topPct: 4, bottomPct: 4, leftPct: 4, rightPct: 4 },
    safeZoneNote: "Keep text inside the center 4:5 margin; profile grid crops to 1:1 center.",
    gridCropped: true,
  },
  {
    id: "square-1x1",
    label: "1:1 Square",
    subtitle: "Grid-native post",
    aspect: "1:1",
    width: 1080,
    height: 1080,
    format: "feed-post" as IgFormat,
    safeZone: { topPct: 4, bottomPct: 4, leftPct: 4, rightPct: 4 },
    safeZoneNote: "Matches the 3-column profile grid exactly with no crop loss.",
    gridCropped: false,
  },
  {
    id: "reel-9x16",
    label: "9:16 Reel / Story",
    subtitle: "Vertical full-screen",
    aspect: "9:16",
    width: 1080,
    height: 1920,
    format: "reel" as IgFormat,
    safeZone: { topPct: 14, bottomPct: 20, leftPct: 6, rightPct: 12 },
    safeZoneNote: "Avoid top 14% header, bottom 20% caption/UI bar, and right 12% action icons.",
    gridCropped: true,
  },
] as const;

export type IgExportPreset = (typeof IG_EXPORT_PRESETS)[number];
export type IgExportPresetId = IgExportPreset["id"];

export interface IgCalendarSlot {
  id: string;
  title: string;
  scheduledFor: string;
  status: QueueState;
  format?: IgFormat;
  pillar?: string;
}

export type IgCalendarViewMode = "week" | "month";

export interface IgProfileGridItem {
  id: string;
  imageUrl?: string;
  altText: string;
  title?: string;
  status: "queued" | "existing";
  format?: IgFormat;
  srcWidth?: number;
  srcHeight?: number;
  focalX?: number;
  focalY?: number;
}

/* -------------------------------------------------------------------------- */
/* PRJ-5311: SendToLoreQueueButton & Pure Eligibility Helpers                 */
/* -------------------------------------------------------------------------- */

export interface LoreQueueSendEvaluation extends IgPublishEligibilityResult {
  account: string;
  manifest: QueueAssetManifest | null;
  summaryReason: string;
}

export interface EvaluateLoreQueueSendInput extends IgPublishEligibilityInput {
  account?: string;
  manifestInput?: Partial<QueueAssetManifestInput>;
}

export function evaluateLoreQueueSend(
  input: EvaluateLoreQueueSendInput
): LoreQueueSendEvaluation {
  const account = input.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const eligibility = evaluateIgPublishEligibility(input);

  const summaryReason = eligibility.eligible
    ? eligibility.warnings.length > 0
      ? `Eligible with ${eligibility.warnings.length} warning(s): ${eligibility.warnings[0]!.message}`
      : `Eligible to queue for ${account}.`
    : eligibility.blockingReasons.map((r) => r.message).join(" ");

  let manifest: QueueAssetManifest | null = null;
  if (
    eligibility.eligible &&
    input.manifestInput?.contentHash &&
    input.manifestInput?.perceptualHash
  ) {
    manifest = buildQueueAssetManifest({
      mediaUrl: input.mediaUrl,
      caption: input.caption,
      altText: input.altText,
      source: input.rights.source,
      contentHash: input.manifestInput.contentHash,
      perceptualHash: input.manifestInput.perceptualHash,
      account,
      format: input.spec?.format ?? input.manifestInput.format ?? "feed-post",
      pillar: input.manifestInput.pillar,
      series: input.manifestInput.series,
      coverUrl: input.manifestInput.coverUrl,
      createdAt: input.manifestInput.createdAt,
    });
  }

  return {
    ...eligibility,
    account,
    manifest,
    summaryReason,
  };
}

export interface SendToLoreQueueButtonProps {
  eligible: boolean;
  reason?: string;
  account?: string;
  isSending?: boolean;
  alreadyQueued?: boolean;
  onSend: () => void;
  className?: string;
}

export function SendToLoreQueueButton({
  eligible,
  reason,
  account = DEFAULT_LORE_DROPS_ACCOUNT,
  isSending = false,
  alreadyQueued = false,
  onSend,
  className,
}: SendToLoreQueueButtonProps) {
  const statusLabel = alreadyQueued
    ? "Queued"
    : eligible
      ? "Eligible"
      : "Blocked";

  const statusDetail =
    reason?.trim() ||
    (alreadyQueued
      ? `Already in the ${account} queue.`
      : eligible
        ? `Ready to queue for ${account}.`
        : "Resolve blocking policy or spec checks before queueing.");

  const disabled = !eligible || isSending || alreadyQueued;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-zinc-200">
          {account}
        </span>
        <span
          role="status"
          data-eligibility={alreadyQueued ? "queued" : eligible ? "eligible" : "blocked"}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
            alreadyQueued
              ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
              : eligible
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/15 text-rose-300"
          )}
        >
          {alreadyQueued ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : eligible ? (
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          )}
          {statusLabel}
        </span>
      </div>

      <p
        id="lore-queue-eligibility-reason"
        className={cn(
          "text-xs leading-relaxed",
          eligible || alreadyQueued ? "text-zinc-400" : "text-rose-300/90"
        )}
      >
        {statusDetail}
      </p>

      <Button
        type="button"
        variant={eligible && !alreadyQueued ? "primary" : "secondary"}
        size="md"
        disabled={disabled}
        aria-describedby="lore-queue-eligibility-reason"
        onClick={onSend}
        className="w-full"
      >
        {alreadyQueued ? (
          <>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            Sent to Lore Queue
          </>
        ) : isSending ? (
          <>
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            Queueing...
          </>
        ) : (
          <>
            <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
            Send to Lore Queue
          </>
        )}
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PRJ-5312: IgExportPresetSelector                                           */
/* -------------------------------------------------------------------------- */

export function getIgExportPreset(id: IgExportPresetId): IgExportPreset {
  return IG_EXPORT_PRESETS.find((p) => p.id === id) ?? IG_EXPORT_PRESETS[0];
}

export function validateIgExportPreset(
  presetId: IgExportPresetId,
  overrides: Partial<Omit<ValidateIgPostSpecInput, "format" | "width" | "height">> = {}
) {
  const preset = getIgExportPreset(presetId);
  return validateIgPostSpec({
    format: preset.format,
    width: preset.width,
    height: preset.height,
    sizeBytes: overrides.sizeBytes ?? 1024 * 1024,
    durationSec:
      overrides.durationSec ?? (preset.format === "reel" ? 15 : undefined),
    caption: overrides.caption ?? "",
  });
}

export interface IgExportPresetSelectorProps {
  selectedPresetId: IgExportPresetId;
  onSelectPreset: (presetId: IgExportPresetId) => void;
  showSafeZone?: boolean;
  onToggleSafeZone?: (show: boolean) => void;
  className?: string;
}

export function IgExportPresetSelector({
  selectedPresetId,
  onSelectPreset,
  showSafeZone = true,
  onToggleSafeZone,
  className,
}: IgExportPresetSelectorProps) {
  const selected = getIgExportPreset(selectedPresetId);

  return (
    <section
      aria-label="Instagram export preset selector"
      className={cn(
        "space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
          <Layers className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          IG Export Presets
        </div>
        <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400">
          {selected.width}×{selected.height}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="Instagram aspect ratio presets"
        className="grid grid-cols-3 gap-1.5"
      >
        {IG_EXPORT_PRESETS.map((preset) => {
          const active = preset.id === selected.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelectPreset(preset.id)}
              className={cn(
                "flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer",
                active
                  ? "border-indigo-500/70 bg-indigo-500/15 text-indigo-100"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
              )}
            >
              <span className="text-xs font-semibold">{preset.label}</span>
              <span
                className={cn(
                  "mt-0.5 text-[10px] tabular-nums",
                  active ? "text-indigo-200/80" : "text-zinc-500"
                )}
              >
                {preset.width}×{preset.height}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-zinc-800/90 bg-zinc-900/50 p-3">
        <div
          aria-label={`${selected.label} safe-zone preview`}
          className="relative shrink-0 overflow-hidden rounded-md border border-zinc-700 bg-zinc-950"
          style={{
            width: selected.aspect === "9:16" ? 54 : selected.aspect === "4:5" ? 64 : 72,
            height: selected.aspect === "9:16" ? 96 : selected.aspect === "4:5" ? 80 : 72,
          }}
        >
          {showSafeZone && (
            <>
              <div
                data-testid="safe-zone-overlay"
                className="absolute border border-dashed border-emerald-400/80 bg-emerald-500/10"
                style={{
                  top: `${selected.safeZone.topPct}%`,
                  bottom: `${selected.safeZone.bottomPct}%`,
                  left: `${selected.safeZone.leftPct}%`,
                  right: `${selected.safeZone.rightPct}%`,
                }}
              />
              {selected.gridCropped && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 border-y border-indigo-400/50"
                  style={{
                    height:
                      selected.aspect === "9:16"
                        ? "56.25%"
                        : selected.aspect === "4:5"
                          ? "80%"
                          : "100%",
                  }}
                />
              )}
            </>
          )}
          <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold tabular-nums text-zinc-200">
            {selected.aspect}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">
              Safe-Zone Preview
            </span>
            {onToggleSafeZone && (
              <button
                type="button"
                role="switch"
                aria-checked={showSafeZone}
                aria-label="Toggle safe-zone overlay"
                onClick={() => onToggleSafeZone(!showSafeZone)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                  showSafeZone
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-400"
                )}
              >
                {showSafeZone ? "On" : "Off"}
              </button>
            )}
          </div>
          <p className="text-[11px] leading-snug text-zinc-400">
            {selected.safeZoneNote}
          </p>
          <p className="text-[10px] tabular-nums text-zinc-500">
            Margins: top {selected.safeZone.topPct}% · bottom{" "}
            {selected.safeZone.bottomPct}% · left {selected.safeZone.leftPct}% ·
            right {selected.safeZone.rightPct}%
          </p>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* PRJ-5321: IgProfileGridPreview                                             */
/* -------------------------------------------------------------------------- */

export function computeGridCropObjectPosition(
  item: Pick<IgProfileGridItem, "srcWidth" | "srcHeight" | "focalX" | "focalY">
): string {
  const srcWidth = item.srcWidth && item.srcWidth > 0 ? item.srcWidth : 1080;
  const srcHeight = item.srcHeight && item.srcHeight > 0 ? item.srcHeight : 1350;
  const crop = computeFeedGridCrop({
    srcWidth,
    srcHeight,
    focalX: item.focalX,
    focalY: item.focalY,
  });
  const centerX = ((crop.x + crop.width / 2) / srcWidth) * 100;
  const centerY = ((crop.y + crop.height / 2) / srcHeight) * 100;
  return `${Math.round(centerX)}% ${Math.round(centerY)}%`;
}

export interface IgProfileGridPreviewProps {
  account?: string;
  items: readonly IgProfileGridItem[];
  className?: string;
}

export function IgProfileGridPreview({
  account = DEFAULT_LORE_DROPS_ACCOUNT,
  items,
  className,
}: IgProfileGridPreviewProps) {
  const queuedItems = items.filter((item) => item.status === "queued");
  const existingItems = items.filter((item) => item.status === "existing");
  const ordered = [...queuedItems, ...existingItems];

  return (
    <section
      aria-label="Instagram profile grid preview"
      className={cn(
        "space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Grid3x3 className="h-3.5 w-3.5 shrink-0 text-indigo-400" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-zinc-100">
            {account}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] tabular-nums text-zinc-400">
          <span className="text-indigo-300">{queuedItems.length} queued</span>
          <span aria-hidden="true">·</span>
          <span>{existingItems.length} live</span>
        </div>
      </div>

      {ordered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-6 text-center text-xs text-zinc-500">
          No queued or existing posts to preview yet.
        </div>
      ) : (
        <div
          className="grid grid-cols-3 gap-1"
          role="list"
          aria-label="3-column Instagram feed grid"
        >
          {ordered.map((item) => {
            const isQueued = item.status === "queued";
            const objectPosition = computeGridCropObjectPosition(item);
            return (
              <div
                key={item.id}
                role="listitem"
                data-status={item.status}
                className={cn(
                  "group relative aspect-square overflow-hidden rounded-sm border bg-zinc-900",
                  isQueued
                    ? "border-indigo-500/70 ring-1 ring-inset ring-indigo-500/30"
                    : "border-zinc-800"
                )}
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.altText}
                    className="h-full w-full object-cover"
                    style={{ objectPosition }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950 p-2 text-center text-[10px] font-medium text-zinc-300">
                    <span className="line-clamp-3">
                      {item.title || item.altText}
                    </span>
                  </div>
                )}

                <span
                  className={cn(
                    "absolute bottom-1 left-1 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
                    isQueued
                      ? "bg-indigo-600/90 text-white"
                      : "bg-zinc-950/80 text-zinc-300"
                  )}
                >
                  {isQueued ? "Queued" : "Live"}
                </span>

                {(item.format === "reel" || item.format === "carousel") && (
                  <span
                    className="absolute right-1 top-1 rounded bg-zinc-950/80 p-0.5 text-zinc-200"
                    title={item.format === "reel" ? "Reel" : "Carousel"}
                  >
                    {item.format === "reel" ? (
                      <Film className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Layers className="h-3 w-3" aria-hidden="true" />
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[10px] text-zinc-500">
        Frames are center-cropped to 1:1 using focal-point coordinates so text stays crop-safe.
      </p>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* PRJ-5335 / PRJ-5336: IgCaptionEditor & Pure Lint Helpers                   */
/* -------------------------------------------------------------------------- */

const MISINFO_PATTERNS: readonly RegExp[] = [
  /\b(?:miracle\s+cure|cures?\s+cancer|drink\s+bleach|vaccines?\s+cause\s+autism)\b/i,
  /\b(?:rigged\s+election|stolen\s+ballots|vote\s+by\s+text|guaranteed\s+100%\s+returns?)\b/i,
  /\b(?:flat\s+earth\s+proof|5g\s+causes?\s+covid|chemtrails?\s+confirmed)\b/i,
];

export function screenMisinfoClaims(text: string): {
  ok: boolean;
  matches: string[];
} {
  const matches: string[] = [];
  for (const pattern of MISINFO_PATTERNS) {
    const found = text.match(pattern);
    if (found && found[0]) {
      const normalized = found[0].toLowerCase();
      if (!matches.includes(normalized)) {
        matches.push(normalized);
      }
    }
  }
  return { ok: matches.length === 0, matches };
}

export function countCaptionLineBreaks(caption: string): number {
  if (!caption) return 0;
  return (caption.match(/\r?\n/g) ?? []).length;
}

export function extractCaptionHashtags(caption: string): string[] {
  const matches = Array.from(caption.matchAll(/#([a-zA-Z0-9_]+)/g), (m) =>
    m[1]!.toLowerCase()
  );
  return matches;
}

export type CaptionLintStatus = "pass" | "warn" | "fail";

export interface CaptionLintBadge {
  id:
    | "length"
    | "personal-names"
    | "banned-phrases"
    | "misinfo"
    | "slurs-safety"
    | "copyright"
    | "hashtags";
  label: string;
  status: CaptionLintStatus;
  detail: string;
}

export interface IgCaptionLintResult {
  ok: boolean;
  characterCount: number;
  maxCharacters: number;
  foldChars: number;
  exceedsFold: boolean;
  foldPreview: string;
  lineBreakCount: number;
  hashtagCount: number;
  maxHashtags: number;
  badges: CaptionLintBadge[];
  warnings: string[];
}

export interface LintIgCaptionOptions {
  account?: string;
  mode?: CaptionEngineMode;
  voice?: CaptionVoice;
}

export function lintIgCaption(
  caption: string,
  options: LintIgCaptionOptions = {}
): IgCaptionLintResult {
  const account = options.account?.trim() || DEFAULT_LORE_DROPS_ACCOUNT;
  const mode: CaptionEngineMode = options.mode ?? "long-lore-drop";
  const safetyMode: "short" | "long-lore-drop" =
    mode === "short" ? "short" : "long-lore-drop";

  const safety = checkCaptionSafety(caption, account, safetyMode);
  const bannedPhrases = findBannedPhrases(caption, options.voice);
  const misinfo = screenMisinfoClaims(caption);
  const promptSafety = screenAiPrompt(caption);
  const copyright = checkCopyrightPrompt(caption);
  const hashtags = extractCaptionHashtags(caption);
  const bannedTagCheck = checkBannedHashtags(hashtags);

  const characterCount = caption.length;
  const exceedsFold = characterCount > IG_CAPTION_FOLD_CHARS;
  const foldPreview = caption.slice(0, IG_CAPTION_FOLD_CHARS);
  const lineBreakCount = countCaptionLineBreaks(caption);
  const hashtagCount = hashtags.length;

  const lengthStatus: CaptionLintStatus =
    characterCount > IG_MAX_CAPTION_CHARS
      ? "fail"
      : mode === "long-lore-drop" &&
          caption.trim().length > 0 &&
          caption.trim().length < 180
        ? "warn"
        : "pass";

  const badges: CaptionLintBadge[] = [
    {
      id: "length",
      label: "Length",
      status: lengthStatus,
      detail:
        lengthStatus === "fail"
          ? `Over ${IG_MAX_CAPTION_CHARS} char limit.`
          : lengthStatus === "warn"
            ? "Long-lore mode recommends 180+ chars."
            : `${characterCount} / ${IG_MAX_CAPTION_CHARS} chars.`,
    },
    {
      id: "personal-names",
      label: "No personal names",
      status: safety.flaggedTerms.length > 0 ? "fail" : "pass",
      detail:
        safety.flaggedTerms.length > 0
          ? `Flagged for ${account}: ${safety.flaggedTerms.join(", ")}.`
          : `Clear for ${account}.`,
    },
    {
      id: "banned-phrases",
      label: "Banned phrases",
      status: bannedPhrases.length > 0 ? "fail" : "pass",
      detail:
        bannedPhrases.length > 0
          ? `Found: ${bannedPhrases.join(", ")}.`
          : "No banned phrases.",
    },
    {
      id: "misinfo",
      label: "Misinfo screen",
      status: misinfo.ok ? "pass" : "fail",
      detail: misinfo.ok
        ? "No flagged misinfo claims."
        : `Review claim: ${misinfo.matches.join(", ")}.`,
    },
    {
      id: "slurs-safety",
      label: "Slur / harm screen",
      status: promptSafety.ok ? "pass" : "fail",
      detail: promptSafety.ok ? "Safety screen clear." : promptSafety.reason,
    },
    {
      id: "copyright",
      label: "Copyright screen",
      status: copyright.allowed ? "pass" : "fail",
      detail: copyright.allowed
        ? "No protected franchise flags."
        : copyright.reason ?? "Protected IP detected.",
    },
    {
      id: "hashtags",
      label: "Hashtags",
      status:
        !bannedTagCheck.ok || hashtagCount > IG_MAX_HASHTAGS ? "fail" : "pass",
      detail: !bannedTagCheck.ok
        ? `Banned hashtag(s): ${bannedTagCheck.bannedTags.map((t) => `#${t}`).join(", ")}.`
        : hashtagCount > IG_MAX_HASHTAGS
          ? `${hashtagCount} exceeds ${IG_MAX_HASHTAGS} hashtag limit.`
          : `${hashtagCount} / ${IG_MAX_HASHTAGS} hashtags.`,
    },
  ];

  const warnings = [...safety.warnings];
  if (bannedPhrases.length > 0) {
    warnings.push(`Banned phrase(s): ${bannedPhrases.join(", ")}.`);
  }
  if (!misinfo.ok) {
    warnings.push(`Misinfo review: ${misinfo.matches.join(", ")}.`);
  }
  if (!promptSafety.ok) {
    warnings.push(promptSafety.reason);
  }
  if (!copyright.allowed && copyright.reason) {
    warnings.push(copyright.reason);
  }
  if (!bannedTagCheck.ok) {
    warnings.push(
      `Banned hashtag(s): ${bannedTagCheck.bannedTags.map((t) => `#${t}`).join(", ")}.`
    );
  }

  const ok = badges.every((b) => b.status !== "fail");

  return {
    ok,
    characterCount,
    maxCharacters: IG_MAX_CAPTION_CHARS,
    foldChars: IG_CAPTION_FOLD_CHARS,
    exceedsFold,
    foldPreview,
    lineBreakCount,
    hashtagCount,
    maxHashtags: IG_MAX_HASHTAGS,
    badges,
    warnings,
  };
}

export interface IgCaptionEditorProps {
  value: string;
  onChange: (value: string) => void;
  account?: string;
  mode?: CaptionEngineMode;
  onModeChange?: (mode: CaptionEngineMode) => void;
  voice?: CaptionVoice;
  className?: string;
}

export function IgCaptionEditor({
  value,
  onChange,
  account = DEFAULT_LORE_DROPS_ACCOUNT,
  mode = "long-lore-drop",
  onModeChange,
  voice,
  className,
}: IgCaptionEditorProps) {
  const lint = lintIgCaption(value, { account, mode, voice });
  const overLimit = lint.characterCount > lint.maxCharacters;

  return (
    <section
      aria-label="Instagram caption editor"
      className={cn(
        "space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="ig-caption-editor-textarea"
          className="text-xs font-semibold uppercase tracking-wider text-zinc-300"
        >
          Caption Editor
        </label>
        <span
          className={cn(
            "text-xs font-semibold tabular-nums",
            overLimit ? "text-rose-400" : "text-zinc-300"
          )}
        >
          {lint.characterCount} / {lint.maxCharacters}
        </span>
      </div>

      {onModeChange && (
        <div
          role="radiogroup"
          aria-label="Caption mode"
          className="flex flex-wrap gap-1.5"
        >
          {CAPTION_MODES.map((spec) => {
            const active = spec.id === mode;
            return (
              <button
                key={spec.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onModeChange(spec.id)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                  active
                    ? "border-indigo-500/70 bg-indigo-500/15 text-indigo-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                )}
              >
                {spec.label}
              </button>
            );
          })}
        </div>
      )}

      <textarea
        id="ig-caption-editor-textarea"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={6}
        placeholder={`Write a caption for ${account}...`}
        aria-invalid={overLimit || !lint.ok}
        className={cn(
          "w-full resize-y rounded-lg border bg-zinc-900/80 px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2",
          overLimit || !lint.ok
            ? "border-rose-500/60 focus:ring-rose-500/40"
            : "border-zinc-800 focus:ring-indigo-500/40"
        )}
      />

      {/* Metrics row */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-zinc-400">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded border px-1.5 py-0.5",
            lint.exceedsFold
              ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
              : "border-zinc-800 bg-zinc-900 text-zinc-400"
          )}
        >
          Fold: {lint.foldChars} chars
          {lint.exceedsFold ? " (truncated)" : " (visible)"}
        </span>
        <span>Line breaks: {lint.lineBreakCount}</span>
        <span className="inline-flex items-center gap-0.5">
          <Hash className="h-3 w-3 text-zinc-500" aria-hidden="true" />
          Hashtags: {lint.hashtagCount} / {lint.maxHashtags}
        </span>
      </div>

      {/* Fold / truncation preview */}
      {lint.characterCount > 0 && (
        <div
          data-testid="caption-fold-preview"
          className="rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-2.5 py-2 text-[11px] leading-snug text-zinc-300"
        >
          <span className="font-semibold text-zinc-400">Above the fold: </span>
          <span>{lint.foldPreview}</span>
          {lint.exceedsFold && (
            <span className="ml-1 font-medium text-indigo-300">... more</span>
          )}
        </div>
      )}

      {/* Live policy & safety lint badges */}
      <div
        aria-label="Caption policy lint checks"
        className="flex flex-wrap gap-1.5"
      >
        {lint.badges.map((badge) => (
          <span
            key={badge.id}
            data-lint-id={badge.id}
            data-lint-status={badge.status}
            title={badge.detail}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
              badge.status === "pass"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                : badge.status === "warn"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-rose-500/45 bg-rose-500/15 text-rose-300"
            )}
          >
            {badge.status === "pass" ? (
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            ) : badge.status === "warn" ? (
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            ) : (
              <XCircle className="h-3 w-3" aria-hidden="true" />
            )}
            {badge.label}
          </span>
        ))}
      </div>

      {lint.warnings.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2 text-[11px] text-amber-200/90">
          {lint.warnings.map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* PRJ-5339: IgScheduleCalendar                                               */
/* -------------------------------------------------------------------------- */

const STATUS_STYLES: Readonly<Record<QueueState, { label: string; cls: string }>> = {
  draft: {
    label: "Draft",
    cls: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
  },
  queued: {
    label: "Queued",
    cls: "border-indigo-500/40 bg-indigo-500/15 text-indigo-200",
  },
  scheduled: {
    label: "Scheduled",
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  },
  posting: {
    label: "Posting",
    cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  },
  posted: {
    label: "Posted",
    cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  failed: {
    label: "Failed",
    cls: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  },
  paused: {
    label: "Paused",
    cls: "border-zinc-600 bg-zinc-900 text-zinc-400",
  },
};

export function resolveSafeTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}

export function formatSlotDateKey(iso: string, timeZone = "UTC"): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "invalid";
  const tz = resolveSafeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function formatSlotTime(iso: string, timeZone = "UTC"): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "Invalid time";
  const tz = resolveSafeTimeZone(timeZone);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function rescheduleSlotByStep(
  iso: string,
  direction: "earlier" | "later",
  stepMinutes = 60
): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    throw new RangeError(`Invalid scheduledFor ISO timestamp: "${iso}".`);
  }
  const delta = direction === "earlier" ? -stepMinutes * 60_000 : stepMinutes * 60_000;
  return new Date(ms + delta).toISOString();
}

export interface CalendarDayCell {
  dateKey: string;
  label: string;
  inCurrentMonth: boolean;
}

export function buildCalendarDays(
  anchorIso: string,
  viewMode: IgCalendarViewMode,
  timeZone = "UTC"
): CalendarDayCell[] {
  const anchorMs = Date.parse(anchorIso);
  const baseDate = Number.isFinite(anchorMs) ? new Date(anchorMs) : new Date();
  const tz = resolveSafeTimeZone(timeZone);
  const anchorKey = formatSlotDateKey(baseDate.toISOString(), tz);
  const [yStr, mStr, dStr] = anchorKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr) - 1;
  const day = Number(dStr);

  const utcAnchor = new Date(Date.UTC(year, month, day, 12, 0, 0));

  if (viewMode === "week") {
    const dow = utcAnchor.getUTCDay();
    const start = new Date(utcAnchor);
    start.setUTCDate(start.getUTCDate() - dow);
    return Array.from({ length: 7 }, (_, i) => {
      const current = new Date(start);
      current.setUTCDate(start.getUTCDate() + i);
      const dateKey = current.toISOString().slice(0, 10);
      const label = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(current);
      return {
        dateKey,
        label,
        inCurrentMonth: current.getUTCMonth() === month,
      };
    });
  }

  const firstOfMonth = new Date(Date.UTC(year, month, 1, 12, 0, 0));
  const lastOfMonth = new Date(Date.UTC(year, month + 1, 0, 12, 0, 0));
  const startOffset = firstOfMonth.getUTCDay();
  const totalDays = lastOfMonth.getUTCDate();
  const cellCount = Math.ceil((startOffset + totalDays) / 7) * 7;

  return Array.from({ length: cellCount }, (_, i) => {
    const current = new Date(Date.UTC(year, month, 1 - startOffset + i, 12, 0, 0));
    const dateKey = current.toISOString().slice(0, 10);
    return {
      dateKey,
      label: String(current.getUTCDate()),
      inCurrentMonth: current.getUTCMonth() === month,
    };
  });
}

export interface IgScheduleCalendarProps {
  slots: readonly IgCalendarSlot[];
  anchorDateIso: string;
  viewMode: IgCalendarViewMode;
  onViewModeChange: (mode: IgCalendarViewMode) => void;
  timeZone?: string;
  stepMinutes?: number;
  onReschedule: (slotId: string, nextScheduledFor: string) => void;
  className?: string;
}

export function IgScheduleCalendar({
  slots,
  anchorDateIso,
  viewMode,
  onViewModeChange,
  timeZone = "UTC",
  stepMinutes = 60,
  onReschedule,
  className,
}: IgScheduleCalendarProps) {
  const safeTz = resolveSafeTimeZone(timeZone);
  const days = buildCalendarDays(anchorDateIso, viewMode, safeTz);

  const slotsByDate = new Map<string, IgCalendarSlot[]>();
  for (const slot of slots) {
    const key = formatSlotDateKey(slot.scheduledFor, safeTz);
    const list = slotsByDate.get(key) ?? [];
    list.push(slot);
    slotsByDate.set(key, list);
  }
  for (const list of slotsByDate.values()) {
    list.sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor));
  }

  return (
    <section
      aria-label="Instagram scheduling calendar"
      className={cn(
        "space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarIcon
            className="h-3.5 w-3.5 text-indigo-400"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Schedule Calendar
          </span>
          <span
            data-testid="calendar-timezone"
            className="rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400"
          >
            {safeTz}
          </span>
        </div>

        <div
          role="group"
          aria-label="Calendar view mode"
          className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5"
        >
          {(["week", "month"] as const).map((mode) => {
            const active = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => onViewModeChange(mode)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer",
                  active
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      {viewMode === "month" && (
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-zinc-500">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
      )}

      <div
        className={cn(
          "grid gap-1.5",
          viewMode === "month" ? "grid-cols-7" : "grid-cols-1"
        )}
      >
        {days.map((day) => {
          const daySlots = slotsByDate.get(day.dateKey) ?? [];
          return (
            <div
              key={day.dateKey}
              data-date={day.dateKey}
              className={cn(
                "rounded-lg border p-2",
                day.inCurrentMonth
                  ? "border-zinc-800 bg-zinc-900/50"
                  : "border-zinc-900 bg-zinc-950/40 opacity-60",
                viewMode === "month" ? "min-h-[68px]" : "space-y-1.5"
              )}
            >
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold tabular-nums text-zinc-300">
                <span>{day.label}</span>
                {viewMode === "month" && daySlots.length > 0 && (
                  <span className="rounded bg-indigo-500/20 px-1 text-[9px] text-indigo-200">
                    {daySlots.length}
                  </span>
                )}
              </div>

              {daySlots.length === 0 && viewMode === "week" && (
                <p className="text-[11px] text-zinc-600">No slots scheduled</p>
              )}

              <div className="space-y-1">
                {daySlots.map((slot) => {
                  const style = STATUS_STYLES[slot.status];
                  const locked = slot.status === "posted" || slot.status === "posting";
                  return (
                    <div
                      key={slot.id}
                      data-slot-id={slot.id}
                      className="rounded-md border border-zinc-800 bg-zinc-950/80 p-1.5 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold tabular-nums text-zinc-200">
                          {formatSlotTime(slot.scheduledFor, safeTz)}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-1.5 py-0.5 text-[9px] font-semibold",
                            style.cls
                          )}
                        >
                          {style.label}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-[11px] text-zinc-300">
                        {slot.title}
                      </p>

                      <div className="mt-1.5 flex items-center gap-1">
                        <button
                          type="button"
                          disabled={locked}
                          aria-label={`Move Earlier: ${slot.title}`}
                          onClick={() =>
                            onReschedule(
                              slot.id,
                              rescheduleSlotByStep(
                                slot.scheduledFor,
                                "earlier",
                                stepMinutes
                              )
                            )
                          }
                          className="inline-flex items-center gap-0.5 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                          Move Earlier
                        </button>
                        <button
                          type="button"
                          disabled={locked}
                          aria-label={`Move Later: ${slot.title}`}
                          onClick={() =>
                            onReschedule(
                              slot.id,
                              rescheduleSlotByStep(
                                slot.scheduledFor,
                                "later",
                                stepMinutes
                              )
                            )
                          }
                          className="inline-flex items-center gap-0.5 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                        >
                          Move Later
                          <ChevronRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Composed Panel                                                             */
/* -------------------------------------------------------------------------- */

export interface InstagramPipelinePanelProps {
  account?: string;
  queueEligible: boolean;
  queueReason?: string;
  isSending?: boolean;
  alreadyQueued?: boolean;
  onSendToQueue: () => void;
  selectedPresetId: IgExportPresetId;
  onSelectPreset: (presetId: IgExportPresetId) => void;
  showSafeZone?: boolean;
  onToggleSafeZone?: (show: boolean) => void;
  gridItems: readonly IgProfileGridItem[];
  caption: string;
  onCaptionChange: (caption: string) => void;
  captionMode?: CaptionEngineMode;
  onCaptionModeChange?: (mode: CaptionEngineMode) => void;
  captionVoice?: CaptionVoice;
  calendarSlots: readonly IgCalendarSlot[];
  anchorDateIso: string;
  calendarViewMode: IgCalendarViewMode;
  onCalendarViewModeChange: (mode: IgCalendarViewMode) => void;
  timeZone?: string;
  stepMinutes?: number;
  onRescheduleSlot: (slotId: string, nextScheduledFor: string) => void;
  className?: string;
}

export function InstagramPipelinePanel({
  account = DEFAULT_LORE_DROPS_ACCOUNT,
  queueEligible,
  queueReason,
  isSending,
  alreadyQueued,
  onSendToQueue,
  selectedPresetId,
  onSelectPreset,
  showSafeZone,
  onToggleSafeZone,
  gridItems,
  caption,
  onCaptionChange,
  captionMode,
  onCaptionModeChange,
  captionVoice,
  calendarSlots,
  anchorDateIso,
  calendarViewMode,
  onCalendarViewModeChange,
  timeZone = "UTC",
  stepMinutes = 60,
  onRescheduleSlot,
  className,
}: InstagramPipelinePanelProps) {
  return (
    <div
      className={cn(
        "space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-zinc-100",
        className
      )}
    >
      <SendToLoreQueueButton
        account={account}
        eligible={queueEligible}
        reason={queueReason}
        isSending={isSending}
        alreadyQueued={alreadyQueued}
        onSend={onSendToQueue}
      />
      <IgExportPresetSelector
        selectedPresetId={selectedPresetId}
        onSelectPreset={onSelectPreset}
        showSafeZone={showSafeZone}
        onToggleSafeZone={onToggleSafeZone}
      />
      <IgCaptionEditor
        value={caption}
        onChange={onCaptionChange}
        account={account}
        mode={captionMode}
        onModeChange={onCaptionModeChange}
        voice={captionVoice}
      />
      <IgProfileGridPreview account={account} items={gridItems} />
      <IgScheduleCalendar
        slots={calendarSlots}
        anchorDateIso={anchorDateIso}
        viewMode={calendarViewMode}
        onViewModeChange={onCalendarViewModeChange}
        timeZone={timeZone}
        stepMinutes={stepMinutes}
        onReschedule={onRescheduleSlot}
      />
    </div>
  );
}
