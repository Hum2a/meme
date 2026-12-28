/**
 * Deterministic Sandbox Fixtures, Batch Spec Rendering Helper &
 * Theme-Aware Responsive Embed Wrapper.
 *
 * Covers tickets: PRJ-4839, PRJ-4842, PRJ-4843, PRJ-4844, PRJ-4864, PRJ-4867.
 *
 * Edge-safe: zero Node-only dependencies.
 * Reuses existing schemas and helpers from `./schemas`, `./templates`,
 * `./viral`, `./caption`, and `./caption-engine`.
 */

import { checkCaptionSafety } from "./caption";
import {
  DEFAULT_IG_ACCOUNT,
  generateAltText,
  type AltTextResult,
} from "./caption-engine";
import {
  MemeDocumentSchema,
  SCHEMA_VERSION,
  type CaptionCheckResult,
  type MemeDocument,
  type TextLayer,
} from "./schemas";
import { getTemplateById, STARTER_TEMPLATES } from "./templates";
import {
  buildIframeEmbedCode,
  buildOEmbedResponse,
  DEFAULT_EMBED_HEIGHT,
  DEFAULT_EMBED_WIDTH,
  escapeHtml,
  type OEmbedResponse,
} from "./viral";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SANDBOX_FIXTURE_TIMESTAMP = "2026-12-28T00:00:00.000Z" as const;

export const SANDBOX_EMBED_THEMES = ["light", "dark", "system"] as const;
export type SandboxEmbedTheme = (typeof SANDBOX_EMBED_THEMES)[number];

export const DEFAULT_BATCH_TEMPLATE_IDS = [
  "classic-macro",
  "approve-reject",
  "two-buttons",
  "hot-take-banner",
  "side-by-side",
  "breaking-news",
] as const;

const RESTRICTED_PERSONAL_PATTERN = /\b(humza|hum2a|turtwig|baseer)\b/gi;

// ---------------------------------------------------------------------------
// Internal Helpers (Edge-Safe)
// ---------------------------------------------------------------------------

function slugifySegment(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "batch";
}

function scrubRestrictedPersonalTokens(text: string): string {
  return text
    .replace(RESTRICTED_PERSONAL_PATTERN, "the archive")
    .replace(/\s+/g, " ")
    .trim();
}

function cloneLayerWithText(base: TextLayer, text: string): TextLayer {
  const trimmed = text.trim().slice(0, 400);
  return {
    id: base.id,
    text: trimmed,
    x: base.x,
    y: base.y,
    maxWidth: base.maxWidth,
    fontSize: base.fontSize,
    fontFamily: base.fontFamily,
    fill: base.fill,
    stroke: base.stroke,
    strokeWidth: base.strokeWidth,
    uppercase: base.uppercase,
    align: base.align,
    ...(base.opacity !== undefined ? { opacity: base.opacity } : {}),
    ...(base.hidden !== undefined ? { hidden: base.hidden } : {}),
    ...(base.locked !== undefined ? { locked: base.locked } : {}),
    ...(base.rotation !== undefined ? { rotation: base.rotation } : {}),
    ...(base.shadowBlur !== undefined ? { shadowBlur: base.shadowBlur } : {}),
    ...(base.shadowColor !== undefined ? { shadowColor: base.shadowColor } : {}),
    ...(base.effectPreset !== undefined ? { effectPreset: base.effectPreset } : {}),
    ...(base.arcBend !== undefined ? { arcBend: base.arcBend } : {}),
    ...(base.arcFlip !== undefined ? { arcFlip: base.arcFlip } : {}),
    ...(base.gradientEnabled !== undefined ? { gradientEnabled: base.gradientEnabled } : {}),
    ...(base.gradientAngle !== undefined ? { gradientAngle: base.gradientAngle } : {}),
    ...(base.gradientStops !== undefined ? { gradientStops: [...base.gradientStops] } : {}),
  };
}

function createExtraLayer(index: number, total: number, text: string): TextLayer {
  const step = total <= 1 ? 0.5 : 0.14 + (index / Math.max(1, total - 1)) * 0.72;
  return {
    id: `line-${index + 1}`,
    text: text.trim().slice(0, 400),
    x: 0.5,
    y: Number(Math.min(0.92, Math.max(0.08, step)).toFixed(3)),
    maxWidth: 0.88,
    fontSize: 0.052,
    fontFamily: "'Inter', system-ui, sans-serif",
    fill: "#FFFFFF",
    stroke: "#000000",
    strokeWidth: 4,
    uppercase: false,
    align: "center",
  };
}

function parseSeedMeme(raw: MemeDocument): MemeDocument {
  return MemeDocumentSchema.parse(raw);
}

// ---------------------------------------------------------------------------
// Deterministic Sandbox Seed Fixtures (PRJ-4839, PRJ-4842)
// ---------------------------------------------------------------------------

export interface SandboxFixtureUser {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly role: "creator" | "reviewer" | "agent" | "viewer";
  readonly accountScope: string;
  readonly createdAt: string;
  readonly isSandbox: true;
}

export interface SandboxFixtureRequest {
  readonly id: string;
  readonly kind: "caption-check" | "ai-estimate" | "ig-dry-run" | "batch-render";
  readonly account: string;
  readonly createdAt: string;
  readonly expectedStatus: "ok" | "approval-required" | "flagged";
  readonly payload: Readonly<Record<string, unknown>>;
}

export const SANDBOX_FIXTURE_MEMES: readonly MemeDocument[] = Object.freeze([
  parseSeedMeme({
    schemaVersion: SCHEMA_VERSION,
    id: "sandbox-meme-001",
    templateId: "classic-macro",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "top",
        text: "WHEN THE SANDBOX BUILD PASSES",
        x: 0.5,
        y: 0.12,
        maxWidth: 0.9,
        fontSize: 0.075,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 7,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom",
        text: "WITH ZERO FLAKY FIXTURES",
        x: 0.5,
        y: 0.88,
        maxWidth: 0.9,
        fontSize: 0.075,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 7,
        uppercase: true,
        align: "center",
      },
    ],
    altText:
      'Graphic using the Classic Image Macro meme format, reading "WHEN THE SANDBOX BUILD PASSES / WITH ZERO FLAKY FIXTURES". High-contrast white caption text laid over a dark-studio gradient canvas.',
    captionMode: "long-lore-drop",
    captionText:
      "When the sandbox build passes with zero flaky fixtures. We filed this directly in the archive because deterministic seeds are rare internet lore. Save this for the next release checklist. #memes #loredrop #unsolicitedloredrops #internetculture",
    createdBy: "human",
  }),
  parseSeedMeme({
    schemaVersion: SCHEMA_VERSION,
    id: "sandbox-meme-002",
    templateId: "approve-reject",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "reject-text",
        text: "Debugging random seed data at 2 AM",
        x: 0.71,
        y: 0.25,
        maxWidth: 0.5,
        fontSize: 0.055,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "approve-text",
        text: "Schema-validated deterministic fixtures",
        x: 0.71,
        y: 0.75,
        maxWidth: 0.5,
        fontSize: 0.055,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
    altText:
      'Two-panel comparison graphic reading "Debugging random seed data at 2 AM" under Nah and "Schema-validated deterministic fixtures" under Yeah.',
    captionMode: "short",
    captionText: "Deterministic fixtures win every Tuesday. #memes #loredrop #relatable",
    createdBy: "agent",
  }),
  parseSeedMeme({
    schemaVersion: SCHEMA_VERSION,
    id: "sandbox-meme-003",
    templateId: "two-buttons",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "left-btn",
        text: "KEEP IT SIMPLE",
        x: 0.315,
        y: 0.23,
        maxWidth: 0.34,
        fontSize: 0.044,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "right-btn",
        text: "ADD ONE MORE FLAG",
        x: 0.685,
        y: 0.23,
        maxWidth: 0.34,
        fontSize: 0.044,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom-label",
        text: "THE RELEASE CONSOLE",
        x: 0.5,
        y: 0.83,
        maxWidth: 0.72,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#fef3c7",
        stroke: "#000000",
        strokeWidth: 5,
        uppercase: true,
        align: "center",
      },
    ],
    altText:
      'Control-panel dilemma graphic with two red buttons labeled "KEEP IT SIMPLE" and "ADD ONE MORE FLAG" above "THE RELEASE CONSOLE".',
    captionMode: "long-lore-drop",
    captionText:
      "Every release console eventually comes down to two glowing buttons. Keep it simple or add one more flag right before midnight. Catalog entry preserved in the unsolicited lore repository for future generations. #memes #unsolicitedloredrops #groupchat",
    createdBy: "agent",
  }),
  parseSeedMeme({
    schemaVersion: SCHEMA_VERSION,
    id: "sandbox-meme-004",
    templateId: "hot-take-banner",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "take",
        text: "Clean alt text and readable typography outperform every shiny gimmick.",
        x: 0.5,
        y: 0.49,
        maxWidth: 0.74,
        fontSize: 0.056,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
    altText:
      'Editorial statement card reading "Clean alt text and readable typography outperform every shiny gimmick." beneath an UNSOLICITED LORE DROP header.',
    captionMode: "short",
    captionText: "Accessibility is the real flex on any feed. #originalmemes #loredrop",
    createdBy: "human",
  }),
]);

export const SANDBOX_FIXTURE_USERS: readonly SandboxFixtureUser[] = Object.freeze([
  {
    id: "sandbox-user-creator",
    handle: "@lore.curator.sandbox",
    displayName: "Lore Curator (Sandbox)",
    role: "creator",
    accountScope: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    isSandbox: true,
  },
  {
    id: "sandbox-user-reviewer",
    handle: "@editorial.desk.sandbox",
    displayName: "Editorial Desk (Sandbox)",
    role: "reviewer",
    accountScope: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    isSandbox: true,
  },
  {
    id: "sandbox-user-agent",
    handle: "@mcp.batch.bot",
    displayName: "Batch Renderer Agent (Sandbox)",
    role: "agent",
    accountScope: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    isSandbox: true,
  },
  {
    id: "sandbox-user-viewer",
    handle: "@feed.observer.sandbox",
    displayName: "Feed Observer (Sandbox)",
    role: "viewer",
    accountScope: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    isSandbox: true,
  },
]);

export const SANDBOX_FIXTURE_REQUESTS: readonly SandboxFixtureRequest[] = Object.freeze([
  {
    id: "sandbox-req-caption-ok",
    kind: "caption-check",
    account: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    expectedStatus: "ok",
    payload: {
      caption:
        "Catalog entry verified from the unsolicited lore archive. Clean timing, zero names, ready for the feed. Save this for the next group chat debate. #unsolicitedloredrops #memes #internetculture #loredrop #relatable",
      account: DEFAULT_IG_ACCOUNT,
      mode: "long-lore-drop",
    },
  },
  {
    id: "sandbox-req-caption-flagged",
    kind: "caption-check",
    account: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    expectedStatus: "flagged",
    payload: {
      caption: "This caption should fail because it mentions Humza directly.",
      account: DEFAULT_IG_ACCOUNT,
      mode: "short",
    },
  },
  {
    id: "sandbox-req-ai-estimate-cap",
    kind: "ai-estimate",
    account: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    expectedStatus: "approval-required",
    payload: {
      kind: "ai-image-draft",
      count: 2,
    },
  },
  {
    id: "sandbox-req-ig-dry-run",
    kind: "ig-dry-run",
    account: DEFAULT_IG_ACCOUNT,
    createdAt: SANDBOX_FIXTURE_TIMESTAMP,
    expectedStatus: "ok",
    payload: {
      document: SANDBOX_FIXTURE_MEMES[0],
      account: DEFAULT_IG_ACCOUNT,
      altText: SANDBOX_FIXTURE_MEMES[0].altText ?? "",
      scheduledForIso: "2026-12-29T17:00:00.000Z",
    },
  },
]);

// ---------------------------------------------------------------------------
// Batch Caption + Render Document Builder (PRJ-4843, PRJ-4844, PRJ-4864)
// ---------------------------------------------------------------------------

export interface BatchMemeDocsOptions {
  /** Override account scope (defaults to `@unsolicited.lore.drops`). */
  account?: string;
  /** Template IDs to cycle across the batch. Defaults to starter template IDs. */
  templateIds?: readonly string[];
  /** Caption mode stored on each generated `MemeDocument`. */
  captionMode?: "short" | "long-lore-drop";
  /** Creator attribution stored on each generated `MemeDocument`. */
  createdBy?: "human" | "agent";
  /** Optional explicit width/height override applied to every generated doc. */
  width?: number;
  height?: number;
  /** Optional visual subject override forwarded to `generateAltText`. */
  visualSubject?: string;
  /** Optional deterministic ID prefix (defaults to `batch`). */
  idPrefix?: string;
  /**
   * When true (default for `@unsolicited.lore.drops`), scrubs restricted personal
   * tokens from generated captions and alt text so output remains policy-safe.
   * When false, leaves text untouched and lets `captionSafety.ok` report flags.
   */
  scrubPersonalNames?: boolean;
  /**
   * When true, throws an Error if any restricted personal token is detected in
   * `topic` or `linesPerMeme` under `@unsolicited.lore.drops`.
   */
  strictPolicy?: boolean;
}

export interface BatchMemeDocMetadata {
  readonly index: number;
  readonly id: string;
  readonly templateId: string;
  readonly altText: string;
  readonly altTextResult: AltTextResult;
  readonly captionSafety: CaptionCheckResult;
}

export interface BatchMemeDocsResult {
  readonly topic: string;
  readonly account: string;
  readonly count: number;
  readonly docs: readonly MemeDocument[];
  readonly metadata: readonly BatchMemeDocMetadata[];
  readonly allPolicySafe: boolean;
}

function buildBatchCaption(
  topic: string,
  lines: readonly string[],
  mode: "short" | "long-lore-drop",
  templateName: string,
  index: number
): string {
  const headline = lines[0] ?? topic;
  const rest = lines.slice(1).join(" / ");
  if (mode === "short") {
    return `${headline} (${topic}). #memes #loredrop #unsolicitedloredrops`;
  }
  return [
    `${headline}.`,
    "",
    `Entry ${index + 1} in the ${topic} batch using the ${templateName.toLowerCase()} layout.`,
    rest ? `Follow-up context: ${rest}.` : "Filed straight into the archive for future reference.",
    "",
    "Save this for the next group chat recap and drop your take below.",
    "",
    "#unsolicitedloredrops #loredrop #memes #internetculture #relatable #originalmemes",
  ].join("\n");
}

/**
 * Generates N deterministic, schema-validated `MemeDocument` v1 payloads from
 * a `topic` and `linesPerMeme`, complete with accessible `altText` metadata and
 * `@unsolicited.lore.drops` no-personal-names policy enforcement.
 */
export function buildBatchMemeDocs(
  topic: string,
  linesPerMeme: readonly (readonly string[])[],
  options: BatchMemeDocsOptions = {}
): BatchMemeDocsResult {
  const rawTopic = topic.trim();
  if (!rawTopic) {
    throw new Error("buildBatchMemeDocs requires a non-empty topic.");
  }
  if (!Array.isArray(linesPerMeme) || linesPerMeme.length === 0) {
    throw new Error("buildBatchMemeDocs requires at least one entry in linesPerMeme.");
  }

  const account = options.account ?? DEFAULT_IG_ACCOUNT;
  const isLoreAccount = account.toLowerCase().includes("unsolicited.lore.drops");
  const scrubPersonalNames = options.scrubPersonalNames ?? isLoreAccount;
  const captionMode = options.captionMode ?? "long-lore-drop";
  const createdBy = options.createdBy ?? "agent";
  const idPrefix = slugifySegment(options.idPrefix ?? "batch");
  const templateIds =
    options.templateIds && options.templateIds.length > 0
      ? options.templateIds
      : DEFAULT_BATCH_TEMPLATE_IDS;

  if (options.strictPolicy && isLoreAccount) {
    const topicSafety = checkCaptionSafety(rawTopic, account, "short");
    if (!topicSafety.ok) {
      throw new Error(
        `Batch topic violates ${account} policy: ${topicSafety.warnings.join(" ")}`
      );
    }
    for (let i = 0; i < linesPerMeme.length; i++) {
      const joined = linesPerMeme[i].join(" ");
      const lineSafety = checkCaptionSafety(joined, account, "short");
      if (!lineSafety.ok) {
        throw new Error(
          `Batch item ${i + 1} violates ${account} policy: ${lineSafety.warnings.join(" ")}`
        );
      }
    }
  }

  const effectiveTopic = scrubPersonalNames
    ? scrubRestrictedPersonalTokens(rawTopic)
    : rawTopic;
  const topicSlug = slugifySegment(effectiveTopic);

  const docs: MemeDocument[] = [];
  const metadata: BatchMemeDocMetadata[] = [];
  let allPolicySafe = true;

  for (let i = 0; i < linesPerMeme.length; i++) {
    const rawLines = linesPerMeme[i];
    const cleanLines = rawLines
      .map((line: string) => (scrubPersonalNames ? scrubRestrictedPersonalTokens(line) : line.trim()))
      .filter(Boolean);

    const requestedTemplateId = templateIds[i % templateIds.length];
    const template = getTemplateById(requestedTemplateId) ?? STARTER_TEMPLATES[0];

    const layers: TextLayer[] = [];
    const baseLayers = template.defaultLayers;

    if (cleanLines.length === 0) {
      for (const base of baseLayers) {
        layers.push(cloneLayerWithText(base, effectiveTopic));
      }
    } else {
      const maxCount = Math.min(20, Math.max(baseLayers.length, cleanLines.length));
      for (let j = 0; j < maxCount; j++) {
        const text =
          j < cleanLines.length
            ? cleanLines[j]
            : baseLayers[j]?.text ?? "";
        if (j < baseLayers.length) {
          layers.push(cloneLayerWithText(baseLayers[j], text));
        } else {
          layers.push(createExtraLayer(j, maxCount, text));
        }
      }
    }

    const id = `${idPrefix}-${topicSlug}-${String(i + 1).padStart(2, "0")}`;
    const width = options.width ?? template.width;
    const height = options.height ?? template.height;

    const altTextResult = generateAltText({
      templateName: template.name,
      lines: cleanLines.length > 0 ? cleanLines : [effectiveTopic],
      keywords: [effectiveTopic],
      visualSubject: options.visualSubject,
      maxChars: 250,
    });

    const safeAltText = scrubPersonalNames
      ? scrubRestrictedPersonalTokens(altTextResult.altText)
      : altTextResult.altText;

    const rawCaption = buildBatchCaption(
      effectiveTopic,
      cleanLines.length > 0 ? cleanLines : [effectiveTopic],
      captionMode,
      template.name,
      i
    );
    const captionText = scrubPersonalNames
      ? scrubRestrictedPersonalTokens(rawCaption)
      : rawCaption;

    const captionSafety = checkCaptionSafety(captionText, account, captionMode);
    if (!captionSafety.ok) {
      allPolicySafe = false;
    }

    const doc = MemeDocumentSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      id,
      templateId: template.id,
      width,
      height,
      layers,
      altText: safeAltText,
      captionMode,
      captionText,
      createdBy,
    });

    docs.push(doc);
    metadata.push({
      index: i,
      id,
      templateId: template.id,
      altText: safeAltText,
      altTextResult: {
        ...altTextResult,
        altText: safeAltText,
        characterCount: safeAltText.length,
      },
      captionSafety,
    });
  }

  return {
    topic: effectiveTopic,
    account,
    count: docs.length,
    docs: Object.freeze(docs),
    metadata: Object.freeze(metadata),
    allPolicySafe,
  };
}

// ---------------------------------------------------------------------------
// Theme-Aware Responsive Embed Config Wrapper (PRJ-4867)
// ---------------------------------------------------------------------------

export interface ResponsiveEmbedSnippetOptions {
  embedUrl: string;
  title?: string;
  theme?: SandboxEmbedTheme;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  borderRadiusPx?: number;
  lazy?: boolean;
  allowFullscreen?: boolean;
  providerName?: string;
  providerUrl?: string;
  authorName?: string;
  authorUrl?: string;
  thumbnailUrl?: string;
  cacheAge?: number;
}

export interface ResponsiveEmbedSnippet {
  readonly theme: SandboxEmbedTheme;
  readonly embedUrl: string;
  readonly width: number;
  readonly height: number;
  readonly wrapperStyle: string;
  readonly iframeHtml: string;
  readonly html: string;
  readonly oembed: OEmbedResponse;
  readonly attributes: Readonly<Record<string, string>>;
}

const THEME_STYLES: Readonly<
  Record<SandboxEmbedTheme, { background: string; border: string; colorScheme: string }>
> = {
  light: {
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    colorScheme: "light",
  },
  dark: {
    background: "#09090b",
    border: "1px solid #27272a",
    colorScheme: "dark",
  },
  system: {
    background: "transparent",
    border: "1px solid rgba(148,163,184,0.35)",
    colorScheme: "light dark",
  },
};

function appendThemeParam(rawUrl: string, theme: SandboxEmbedTheme): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Unsafe embedUrl protocol "${parsed.protocol}": only http: and https: are allowed.`
    );
  }
  parsed.searchParams.set("theme", theme);
  return parsed.toString();
}

/**
 * Wraps `buildIframeEmbedCode` and `buildOEmbedResponse` from `./viral` into a
 * theme-aware responsive embed configuration payload.
 */
export function buildResponsiveEmbedSnippet(
  options: ResponsiveEmbedSnippetOptions
): ResponsiveEmbedSnippet {
  const theme: SandboxEmbedTheme = options.theme ?? "system";
  const themedUrl = appendThemeParam(options.embedUrl, theme);
  const title = (options.title ?? "Meme Embed").trim() || "Meme Embed";
  const width = options.width ?? DEFAULT_EMBED_WIDTH;
  const height = options.height ?? DEFAULT_EMBED_HEIGHT;
  const borderRadiusPx = Math.max(0, Math.min(48, Math.round(options.borderRadiusPx ?? 12)));
  const palette = THEME_STYLES[theme];

  const iframeHtml = buildIframeEmbedCode({
    embedUrl: themedUrl,
    title,
    width,
    height,
    responsive: true,
    lazy: options.lazy ?? true,
    allowFullscreen: options.allowFullscreen ?? false,
  });

  const oembed = buildOEmbedResponse({
    embedUrl: themedUrl,
    title,
    width,
    height,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    providerName: options.providerName,
    providerUrl: options.providerUrl,
    authorName: options.authorName,
    authorUrl: options.authorUrl,
    thumbnailUrl: options.thumbnailUrl,
    cacheAge: options.cacheAge,
    responsive: true,
  });

  const wrapperStyle = [
    `color-scheme:${palette.colorScheme}`,
    `background:${palette.background}`,
    `border:${palette.border}`,
    `border-radius:${borderRadiusPx}px`,
    "overflow:hidden",
    "width:100%",
    `max-width:${oembed.width}px`,
  ].join(";");

  const attributes: Record<string, string> = {
    "data-meme-embed": "true",
    "data-meme-theme": theme,
    "data-meme-title": title,
  };

  const html = `<figure data-meme-embed="true" data-meme-theme="${escapeHtml(theme)}" data-meme-title="${escapeHtml(title)}" style="${escapeHtml(wrapperStyle)}">${iframeHtml}</figure>`;

  return {
    theme,
    embedUrl: themedUrl,
    width: oembed.width,
    height: oembed.height,
    wrapperStyle,
    iframeHtml,
    html,
    oembed,
    attributes: Object.freeze(attributes),
  };
}
