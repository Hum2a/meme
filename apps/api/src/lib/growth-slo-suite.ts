/**
 * Viral Conversion, A/B Experiments, Sentry Error Envelopes, Alerting SLOs &
 * Privacy-Safe Feedback Suite for @meme/api.
 *
 * Covers: PRJ-5156, PRJ-5158, PRJ-5162, PRJ-5163, PRJ-5175, PRJ-5176, PRJ-5177,
 * PRJ-5179, PRJ-5180, PRJ-5183.
 *
 * Edge-safe: zero Node-only dependencies, zero hardcoded DSNs or secrets.
 */

const DEFAULT_PUBLIC_ORIGIN = "https://meme.humza.website";
const DEFAULT_WATERMARK_LABEL = "meme.humza.website";
const MAX_WATERMARK_LABEL_LENGTH = 40;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const FNV_OFFSET_BASIS_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;

const SLUG_RE = /^[a-z0-9][a-z0-9-_]{0,80}$/i;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const STRICT_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const API_KEY_RE = /\b(?:meme_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,})\b/g;
const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;

const SENSITIVE_KEY_SET: ReadonlySet<string> = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "passwordhash",
  "password_hash",
  "secret",
  "token",
  "accesstoken",
  "refreshtoken",
  "apikey",
  "api_key",
  "keyhash",
  "key_hash",
  "dsn",
  "sentry_dsn",
  "email",
  "ip",
  "clientip",
  "remoteip",
]);

// ---------------------------------------------------------------------------
// Shared edge-safe helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function sanitizeHttpUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeOrigin(raw?: string): string {
  const candidate = raw ? raw.trim() : DEFAULT_PUBLIC_ORIGIN;
  const parsed = sanitizeHttpUrl(candidate);
  if (!parsed) {
    throw new Error("origin must be a valid http:// or https:// URL");
  }
  return new URL(parsed).origin;
}

function fnv1aBucket(input: string): number {
  let hash = FNV_OFFSET_BASIS_32;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME_32) >>> 0;
  }
  return (hash >>> 0) % 100;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function randomHex32(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function redactInlineString(value: string): { redacted: string; redactions: string[] } {
  const found = new Set<string>();
  let out = value;

  out = out.replace(BEARER_TOKEN_RE, () => {
    found.add("bearer_token");
    return "Bearer [REDACTED_TOKEN]";
  });
  out = out.replace(API_KEY_RE, () => {
    found.add("api_key");
    return "[REDACTED_KEY]";
  });
  out = out.replace(EMAIL_RE, () => {
    found.add("email");
    return "[REDACTED_EMAIL]";
  });
  out = out.replace(IPV4_RE, () => {
    found.add("ip_address");
    return "[REDACTED_IP]";
  });
  out = out.replace(PHONE_RE, () => {
    found.add("phone");
    return "[REDACTED_PHONE]";
  });

  return { redacted: out, redactions: Array.from(found) };
}

function sanitizeRecordForTelemetry(
  record: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!record) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = key.toLowerCase();
    if (SENSITIVE_KEY_SET.has(normalizedKey)) {
      out[key] = "[REDACTED]";
      continue;
    }
    if (typeof value === "string") {
      out[key] = redactInlineString(value).redacted;
    } else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) =>
        typeof item === "string"
          ? redactInlineString(item).redacted
          : typeof item === "number" || typeof item === "boolean" || item === null
            ? item
            : "[Object]"
      );
    } else if (typeof value === "object") {
      out[key] = sanitizeRecordForTelemetry(value as Record<string, unknown>);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Optional Watermark Default Toggle
// ---------------------------------------------------------------------------

export const WATERMARK_POSITIONS = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
] as const;

export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];

const WATERMARK_POSITION_SET: ReadonlySet<string> = new Set(WATERMARK_POSITIONS);

export interface WatermarkConfig {
  enabled: boolean;
  optional: true;
  userCanToggle: true;
  forcedForFreeTier: false;
  label: string;
  position: WatermarkPosition;
  opacity: number;
  source: "default_off" | "user_preference" | "experiment";
}

export interface WatermarkResolveInput {
  userPreference?: boolean;
  experimentEnabled?: boolean;
  label?: string;
  position?: WatermarkPosition;
  opacity?: number;
}

export const DEFAULT_WATERMARK_CONFIG: Readonly<WatermarkConfig> = {
  enabled: false,
  optional: true,
  userCanToggle: true,
  forcedForFreeTier: false,
  label: DEFAULT_WATERMARK_LABEL,
  position: "bottom-right",
  opacity: 0.7,
  source: "default_off",
};

/**
 * Resolves watermark export settings.
 * Watermark is optional and OFF by default on free exports; explicit user
 * choice always takes precedence over experiment defaults.
 */
export function resolveWatermarkConfig(
  input: WatermarkResolveInput = {}
): WatermarkConfig {
  let enabled = DEFAULT_WATERMARK_CONFIG.enabled;
  let source: WatermarkConfig["source"] = "default_off";

  if (typeof input.userPreference === "boolean") {
    enabled = input.userPreference;
    source = "user_preference";
  } else if (typeof input.experimentEnabled === "boolean") {
    enabled = input.experimentEnabled;
    source = "experiment";
  }

  const trimmedLabel =
    typeof input.label === "string"
      ? input.label.trim().slice(0, MAX_WATERMARK_LABEL_LENGTH)
      : "";
  const label = trimmedLabel || DEFAULT_WATERMARK_LABEL;

  const position: WatermarkPosition =
    input.position && WATERMARK_POSITION_SET.has(input.position)
      ? input.position
      : DEFAULT_WATERMARK_CONFIG.position;

  const rawOpacity =
    typeof input.opacity === "number" && Number.isFinite(input.opacity)
      ? input.opacity
      : DEFAULT_WATERMARK_CONFIG.opacity;
  const opacity = round2(clamp(rawOpacity, 0.1, 1));

  return {
    enabled,
    optional: true,
    userCanToggle: true,
    forcedForFreeTier: false,
    label,
    position,
    opacity,
    source,
  };
}

// ---------------------------------------------------------------------------
// 2. Honest Non-Fake Social-Proof Counter Formatter
// ---------------------------------------------------------------------------

export const SOCIAL_PROOF_METRICS = [
  "remixes",
  "exports",
  "shares",
  "templates",
  "creators",
] as const;

export type SocialProofMetric = (typeof SOCIAL_PROOF_METRICS)[number];

const METRIC_LABELS: Readonly<Record<SocialProofMetric, { singular: string; plural: string }>> = {
  remixes: { singular: "remix", plural: "remixes" },
  exports: { singular: "export", plural: "exports" },
  shares: { singular: "share", plural: "shares" },
  templates: { singular: "template", plural: "templates" },
  creators: { singular: "creator", plural: "creators" },
};

export interface SocialProofFormatInput {
  metric: SocialProofMetric;
  count: number | null | undefined;
  verified: boolean;
  minThreshold?: number;
}

export type SocialProofHideReason =
  | "shown"
  | "unverified"
  | "zero_or_invalid"
  | "below_threshold";

export interface FormattedSocialProof {
  metric: SocialProofMetric;
  visible: boolean;
  verified: boolean;
  reason: SocialProofHideReason;
  rawCount: number | null;
  displayCount: string | null;
  label: string | null;
}

function formatCompactCount(count: number): string {
  if (count >= 1_000_000) {
    const val = Math.floor((count / 1_000_000) * 10) / 10;
    return `${Number.isInteger(val) ? val.toFixed(0) : val.toFixed(1)}M`;
  }
  if (count >= 1_000) {
    const val = Math.floor((count / 1_000) * 10) / 10;
    return `${Number.isInteger(val) ? val.toFixed(0) : val.toFixed(1)}K`;
  }
  return String(count);
}

/**
 * Formats a social-proof counter honestly.
 * Unverified, zero, negative, non-finite, or below-threshold counts are hidden
 * instead of faked or displayed as discouraging zeros.
 */
export function formatSocialProofCounter(
  input: SocialProofFormatInput
): FormattedSocialProof {
  if (!input.verified) {
    return {
      metric: input.metric,
      visible: false,
      verified: false,
      reason: "unverified",
      rawCount: null,
      displayCount: null,
      label: null,
    };
  }

  if (
    typeof input.count !== "number" ||
    !Number.isFinite(input.count) ||
    input.count <= 0
  ) {
    return {
      metric: input.metric,
      visible: false,
      verified: true,
      reason: "zero_or_invalid",
      rawCount: null,
      displayCount: null,
      label: null,
    };
  }

  const normalizedCount = Math.floor(input.count);
  const minThreshold =
    typeof input.minThreshold === "number" && Number.isFinite(input.minThreshold)
      ? Math.max(1, Math.floor(input.minThreshold))
      : 1;

  if (normalizedCount < minThreshold) {
    return {
      metric: input.metric,
      visible: false,
      verified: true,
      reason: "below_threshold",
      rawCount: null,
      displayCount: null,
      label: null,
    };
  }

  const displayCount = formatCompactCount(normalizedCount);
  const words = METRIC_LABELS[input.metric];
  const noun = normalizedCount === 1 ? words.singular : words.plural;

  return {
    metric: input.metric,
    visible: true,
    verified: true,
    reason: "shown",
    rawCount: normalizedCount,
    displayCount,
    label: `${displayCount} ${noun}`,
  };
}

/**
 * Returns only visible, verified, non-zero social-proof counters.
 */
export function formatSocialProofList(
  inputs: readonly SocialProofFormatInput[]
): FormattedSocialProof[] {
  return inputs
    .map((item) => formatSocialProofCounter(item))
    .filter((item) => item.visible);
}

// ---------------------------------------------------------------------------
// 3. Conversion-Focused Share Landing Payload
// ---------------------------------------------------------------------------

export interface ShareLandingInput {
  slug: string;
  title: string;
  templateId: string;
  templateName: string;
  imageUrl: string;
  caption?: string;
  origin?: string;
  creatorHandle?: string;
  remixCount?: number | null;
  exportCount?: number | null;
  shareCount?: number | null;
  countsVerified?: boolean;
  remixCtaLabel?: string;
}

export interface ShareLandingCta {
  id: "remix" | "create_own" | "copy_link";
  role: "primary" | "secondary" | "tertiary";
  label: string;
  href: string;
}

export interface ShareLandingOgMeta {
  title: string;
  description: string;
  image: string;
  url: string;
  type: "website";
  siteName: string;
}

export interface ShareLandingPayload {
  slug: string;
  canonicalUrl: string;
  remixUrl: string;
  createOwnUrl: string;
  title: string;
  caption: string;
  templateId: string;
  templateName: string;
  imageUrl: string;
  creatorHandle: string | null;
  watermarkFreeBadge: true;
  noSignupRequiredBadge: true;
  ctas: ShareLandingCta[];
  og: ShareLandingOgMeta;
  socialProof: FormattedSocialProof[];
}

/**
 * Builds a conversion-focused share landing page payload with safe URLs,
 * OG metadata, remix CTAs, and honest (verified, non-zero) social proof.
 */
export function buildShareLandingPayload(
  input: ShareLandingInput
): ShareLandingPayload {
  const slug = input.slug.trim();
  if (!SLUG_RE.test(slug)) {
    throw new Error("slug must be 1-81 URL-safe alphanumeric/hyphen/underscore characters");
  }

  const title = input.title.trim();
  if (!title) {
    throw new Error("title must be non-empty");
  }

  const templateId = input.templateId.trim();
  if (!templateId) {
    throw new Error("templateId must be non-empty");
  }

  const templateName = input.templateName.trim();
  if (!templateName) {
    throw new Error("templateName must be non-empty");
  }

  const imageUrl = sanitizeHttpUrl(input.imageUrl);
  if (!imageUrl) {
    throw new Error("imageUrl must be a valid http:// or https:// URL");
  }

  const origin = normalizeOrigin(input.origin);
  const canonicalUrl = `${origin}/m/${encodeURIComponent(slug)}`;
  const remixUrl = `${origin}/editor?template=${encodeURIComponent(templateId)}&remix=${encodeURIComponent(slug)}`;
  const createOwnUrl = `${origin}/`;

  const caption = (input.caption ?? "").trim();
  const creatorHandleRaw = (input.creatorHandle ?? "").trim();
  const creatorHandle = creatorHandleRaw
    ? creatorHandleRaw.startsWith("@")
      ? creatorHandleRaw
      : `@${creatorHandleRaw}`
    : null;

  const remixCtaLabel = (input.remixCtaLabel ?? "Remix this meme").trim() || "Remix this meme";
  const countsVerified = input.countsVerified === true;

  const socialProof = formatSocialProofList([
    { metric: "remixes", count: input.remixCount, verified: countsVerified },
    { metric: "exports", count: input.exportCount, verified: countsVerified },
    { metric: "shares", count: input.shareCount, verified: countsVerified },
  ]);

  const description =
    caption.length > 0
      ? caption.slice(0, 200)
      : `Remix "${templateName}" free on meme.humza.website — no signup, no watermark.`;

  return {
    slug,
    canonicalUrl,
    remixUrl,
    createOwnUrl,
    title: title.slice(0, 120),
    caption,
    templateId,
    templateName,
    imageUrl,
    creatorHandle,
    watermarkFreeBadge: true,
    noSignupRequiredBadge: true,
    ctas: [
      {
        id: "remix",
        role: "primary",
        label: remixCtaLabel,
        href: remixUrl,
      },
      {
        id: "create_own",
        role: "secondary",
        label: "Make your own (free)",
        href: createOwnUrl,
      },
      {
        id: "copy_link",
        role: "tertiary",
        label: "Copy share link",
        href: canonicalUrl,
      },
    ],
    og: {
      title: `${title.slice(0, 90)} | meme.humza.website`,
      description,
      image: imageUrl,
      url: canonicalUrl,
      type: "website",
      siteName: "meme.humza.website",
    },
    socialProof,
  };
}

// ---------------------------------------------------------------------------
// 4. Weekly Trending / Remix Challenge Schedule Builder
// ---------------------------------------------------------------------------

export interface ChallengeTheme {
  id: string;
  title: string;
  prompt: string;
  hashtag: string;
  templateTags: readonly string[];
}

export interface RemixChallengeSlot {
  weekIndex: number;
  weekKey: string;
  themeId: string;
  title: string;
  prompt: string;
  hashtag: string;
  templateTags: string[];
  startsAt: string;
  submissionsCloseAt: string;
  spotlightAt: string;
  remixUrl: string;
  rules: string[];
}

export interface WeeklyChallengeScheduleInput {
  startDateIso?: string;
  weeks?: number;
  themes?: readonly ChallengeTheme[];
  origin?: string;
}

export interface WeeklyChallengeSchedule {
  startMondayIso: string;
  totalWeeks: number;
  cadence: "weekly";
  timezone: "UTC";
  challenges: RemixChallengeSlot[];
}

export const DEFAULT_CHALLENGE_THEMES: readonly ChallengeTheme[] = [
  {
    id: "monday-patch-notes",
    title: "Monday Patch Notes",
    prompt: "Describe your week like a software release changelog.",
    hashtag: "#PatchNotesRemix",
    templateTags: ["changelog", "tech", "relatable"],
  },
  {
    id: "unsolicited-lore",
    title: "Unsolicited Lore Drop",
    prompt: "Explain an everyday inconvenience like dramatic ancient history.",
    hashtag: "#LoreDropRemix",
    templateTags: ["lore", "dramatic", "storytelling"],
  },
  {
    id: "two-word-plot-twist",
    title: "Two-Word Plot Twist",
    prompt: "Set up a serious panel and flip it with just two words.",
    hashtag: "#TwoWordTwist",
    templateTags: ["minimal", "twist", "classic"],
  },
  {
    id: "tab-overload",
    title: "Browser Tab Survival",
    prompt: "Turn your open tabs or side projects into a balanced meme.",
    hashtag: "#TabOverloadRemix",
    templateTags: ["work", "internet", "chaos"],
  },
  {
    id: "cc0-remix-relay",
    title: "Template Relay",
    prompt: "Take a featured original template and invert its punchline.",
    hashtag: "#TemplateRelay",
    templateTags: ["remix", "original", "flip"],
  },
  {
    id: "calm-panic",
    title: "Calm Panic",
    prompt: "Contrast a completely relaxed visual with mild everyday chaos.",
    hashtag: "#CalmPanicRemix",
    templateTags: ["contrast", "reaction", "humor"],
  },
];

function startOfUtcMondayMs(dateMs: number): number {
  const date = new Date(dateMs);
  const utcMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const day = date.getUTCDay(); // 0=Sun, 1=Mon...
  const diffFromMonday = day === 0 ? 6 : day - 1;
  return utcMidnight - diffFromMonday * MS_PER_DAY;
}

function getIsoWeekKey(mondayMs: number): string {
  const target = new Date(mondayMs);
  // Thursday in current ISO week decides the year
  const thursday = new Date(mondayMs + 3 * MS_PER_DAY);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const firstMondayMs = startOfUtcMondayMs(jan4.getTime());
  const weekNo = Math.floor((target.getTime() - firstMondayMs) / (7 * MS_PER_DAY)) + 1;
  return `${isoYear}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * Generates a deterministic UTC weekly trending/remix challenge schedule.
 */
export function buildWeeklyChallengeSchedule(
  input: WeeklyChallengeScheduleInput = {}
): WeeklyChallengeSchedule {
  const origin = normalizeOrigin(input.origin);
  const themes = input.themes ?? DEFAULT_CHALLENGE_THEMES;
  if (themes.length === 0) {
    throw new Error("themes must contain at least one challenge theme");
  }

  const baseMs = input.startDateIso ? Date.parse(input.startDateIso) : Date.now();
  if (!Number.isFinite(baseMs)) {
    throw new Error("startDateIso must be a valid ISO-8601 date string");
  }

  const rawWeeks =
    typeof input.weeks === "number" && Number.isFinite(input.weeks)
      ? Math.floor(input.weeks)
      : 4;
  const totalWeeks = clamp(rawWeeks, 1, 12);

  const startMondayMs = startOfUtcMondayMs(baseMs);
  const challenges: RemixChallengeSlot[] = [];

  for (let i = 0; i < totalWeeks; i += 1) {
    const mondayMs = startMondayMs + i * 7 * MS_PER_DAY;
    const closeMs = mondayMs + 7 * MS_PER_DAY - 1;
    const spotlightMs = mondayMs + 7 * MS_PER_DAY + 16 * 60 * 60 * 1000;
    const weekKey = getIsoWeekKey(mondayMs);
    const theme = themes[i % themes.length];

    challenges.push({
      weekIndex: i,
      weekKey,
      themeId: theme.id,
      title: theme.title,
      prompt: theme.prompt,
      hashtag: theme.hashtag,
      templateTags: [...theme.templateTags],
      startsAt: new Date(mondayMs).toISOString(),
      submissionsCloseAt: new Date(closeMs).toISOString(),
      spotlightAt: new Date(spotlightMs).toISOString(),
      remixUrl: `${origin}/?challenge=${encodeURIComponent(weekKey)}&theme=${encodeURIComponent(theme.id)}`,
      rules: [
        "Use original/CC0 built-in templates or your own licensed upload.",
        "No personal names, private info, or third-party watermarks.",
        "Exports remain free and watermark-free with no signup required.",
      ],
    });
  }

  return {
    startMondayIso: new Date(startMondayMs).toISOString(),
    totalWeeks,
    cadence: "weekly",
    timezone: "UTC",
    challenges,
  };
}

// ---------------------------------------------------------------------------
// 5. A/B Experiment Specs & Deterministic Assignment
// ---------------------------------------------------------------------------

export type ExperimentStatus = "draft" | "running" | "paused" | "concluded";

export type ExperimentKey =
  | "watermark_default_opt_in"
  | "remix_cta_copy"
  | "onboarding_flow";

export interface ExperimentVariant {
  key: string;
  label: string;
  weight: number;
  payload: Record<string, string | number | boolean>;
}

export interface ExperimentSpec {
  key: string;
  name: string;
  hypothesis: string;
  status: ExperimentStatus;
  primaryMetric: string;
  guardrailMetrics: readonly string[];
  requiresConsent: boolean;
  variants: readonly ExperimentVariant[];
}

export interface ExperimentValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ExperimentAssignmentInput {
  spec: ExperimentSpec;
  subjectId: string;
  consentGranted?: boolean;
  forceVariant?: string;
}

export interface ExperimentAssignment {
  experimentKey: string;
  variantKey: string;
  payload: Record<string, string | number | boolean>;
  bucket: number | null;
  assigned: boolean;
  reason:
    | "deterministic_bucket"
    | "override"
    | "experiment_not_running"
    | "consent_not_granted"
    | "missing_subject"
    | "invalid_spec";
}

export const CORE_EXPERIMENTS: readonly ExperimentSpec[] = [
  {
    key: "watermark_default_opt_in",
    name: "Optional Watermark Default Offer",
    hypothesis:
      "Showing an optional, unchecked watermark toggle increases attribution shares without hurting export completion.",
    status: "running",
    primaryMetric: "export_to_share_rate",
    guardrailMetrics: ["export_completion_rate", "bounce_rate"],
    requiresConsent: false,
    variants: [
      {
        key: "control",
        label: "Hidden toggle (default off)",
        weight: 50,
        payload: { watermarkDefaultEnabled: false, showAttributionToggle: false },
      },
      {
        key: "treatment",
        label: "Visible optional toggle (default off)",
        weight: 50,
        payload: { watermarkDefaultEnabled: false, showAttributionToggle: true },
      },
    ],
  },
  {
    key: "remix_cta_copy",
    name: "Share Page Remix CTA Copy",
    hypothesis:
      "Action-oriented remix CTA copy improves remix starts from shared meme landing pages.",
    status: "running",
    primaryMetric: "share_landing_to_remix_rate",
    guardrailMetrics: ["export_completion_rate"],
    requiresConsent: false,
    variants: [
      {
        key: "control",
        label: "Remix this meme",
        weight: 50,
        payload: { ctaLabel: "Remix this meme" },
      },
      {
        key: "treatment",
        label: "Edit this template free",
        weight: 50,
        payload: { ctaLabel: "Edit this template free" },
      },
    ],
  },
  {
    key: "onboarding_flow",
    name: "First-Time Editor Onboarding",
    hypothesis:
      "Compact starter chips reduce time-to-first-export compared to a blank text canvas.",
    status: "running",
    primaryMetric: "first_export_within_90s_rate",
    guardrailMetrics: ["edit_started_rate", "exit_before_export_rate"],
    requiresConsent: true,
    variants: [
      {
        key: "control",
        label: "Direct editor",
        weight: 50,
        payload: { mode: "direct_editor", showStarterChips: false },
      },
      {
        key: "treatment",
        label: "Guided starter chips",
        weight: 50,
        payload: { mode: "guided_chips", showStarterChips: true },
      },
    ],
  },
];

/**
 * Validates an A/B experiment definition before running assignment.
 */
export function validateExperimentSpec(
  spec: ExperimentSpec
): ExperimentValidationResult {
  const errors: string[] = [];

  if (!spec.key || !spec.key.trim()) {
    errors.push("key must be non-empty");
  }
  if (!spec.variants || spec.variants.length < 2) {
    errors.push("variants must include at least 2 entries");
  } else {
    const seen = new Set<string>();
    let totalWeight = 0;
    for (const variant of spec.variants) {
      if (!variant.key || !variant.key.trim()) {
        errors.push("variant key must be non-empty");
      } else if (seen.has(variant.key)) {
        errors.push(`duplicate variant key: ${variant.key}`);
      } else {
        seen.add(variant.key);
      }
      if (!Number.isFinite(variant.weight) || variant.weight < 0) {
        errors.push(`variant ${variant.key || "(unnamed)"} weight must be >= 0`);
      } else {
        totalWeight += variant.weight;
      }
    }
    if (totalWeight !== 100) {
      errors.push(`variant weights must sum to 100 (got ${totalWeight})`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Deterministic edge-safe FNV-1a bucket in `0..99`.
 */
export function getExperimentBucket(experimentKey: string, subjectId: string): number {
  return fnv1aBucket(`${experimentKey}:${subjectId}`);
}

/**
 * Deterministically assigns a subject to an experiment variant while honoring
 * experiment status, privacy consent, and spec validity.
 */
export function assignExperimentVariant(
  input: ExperimentAssignmentInput
): ExperimentAssignment {
  const { spec } = input;
  const validation = validateExperimentSpec(spec);
  if (!validation.valid || spec.variants.length === 0) {
    return {
      experimentKey: spec.key,
      variantKey: spec.variants[0]?.key ?? "control",
      payload: { ...(spec.variants[0]?.payload ?? {}) },
      bucket: null,
      assigned: false,
      reason: "invalid_spec",
    };
  }

  const control = spec.variants[0];

  if (input.forceVariant) {
    const match = spec.variants.find((v) => v.key === input.forceVariant);
    if (match) {
      return {
        experimentKey: spec.key,
        variantKey: match.key,
        payload: { ...match.payload },
        bucket: null,
        assigned: true,
        reason: "override",
      };
    }
  }

  if (spec.status !== "running") {
    return {
      experimentKey: spec.key,
      variantKey: control.key,
      payload: { ...control.payload },
      bucket: null,
      assigned: false,
      reason: "experiment_not_running",
    };
  }

  if (spec.requiresConsent && input.consentGranted !== true) {
    return {
      experimentKey: spec.key,
      variantKey: control.key,
      payload: { ...control.payload },
      bucket: null,
      assigned: false,
      reason: "consent_not_granted",
    };
  }

  const subjectId = input.subjectId.trim();
  if (!subjectId) {
    return {
      experimentKey: spec.key,
      variantKey: control.key,
      payload: { ...control.payload },
      bucket: null,
      assigned: false,
      reason: "missing_subject",
    };
  }

  const bucket = getExperimentBucket(spec.key, subjectId);
  let cumulative = 0;
  for (const variant of spec.variants) {
    cumulative += variant.weight;
    if (bucket < cumulative) {
      return {
        experimentKey: spec.key,
        variantKey: variant.key,
        payload: { ...variant.payload },
        bucket,
        assigned: true,
        reason: "deterministic_bucket",
      };
    }
  }

  const last = spec.variants[spec.variants.length - 1];
  return {
    experimentKey: spec.key,
    variantKey: last.key,
    payload: { ...last.payload },
    bucket,
    assigned: true,
    reason: "deterministic_bucket",
  };
}

/**
 * Assigns all core growth experiments for a subject in one deterministic call.
 */
export function assignCoreExperiments(
  subjectId: string,
  options: {
    consentGranted?: boolean;
    overrides?: Partial<Record<ExperimentKey, string>>;
  } = {}
): Record<ExperimentKey, ExperimentAssignment> {
  const result = {} as Record<ExperimentKey, ExperimentAssignment>;
  for (const spec of CORE_EXPERIMENTS) {
    const key = spec.key as ExperimentKey;
    result[key] = assignExperimentVariant({
      spec,
      subjectId,
      consentGranted: options.consentGranted,
      forceVariant: options.overrides?.[key],
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// 6. Sentry-Compatible Error Envelope Builder (Fail-Closed on Missing DSN)
// ---------------------------------------------------------------------------

export type SentryLevel = "fatal" | "error" | "warning" | "info" | "debug";

export interface ParsedSentryDsn {
  rawDsn: string;
  protocol: "http:" | "https:";
  publicKey: string;
  host: string;
  projectId: string;
  envelopeUrl: string;
}

export interface SentryErrorInput {
  dsn?: string | null;
  error: unknown;
  level?: SentryLevel;
  environment?: string;
  release?: string;
  requestId?: string;
  route?: string;
  method?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  timestampIso?: string;
  eventId?: string;
}

export interface SentryEventPayload {
  event_id: string;
  timestamp: string;
  platform: "javascript";
  level: SentryLevel;
  environment: string;
  release?: string;
  exception: {
    values: Array<{
      type: string;
      value: string;
      stacktrace?: { frames: Array<{ filename: string }> };
    }>;
  };
  tags: Record<string, string>;
  extra?: Record<string, unknown>;
  request?: { method?: string; url?: string };
  sdk: { name: string; version: string };
}

export type SentryEnvelopeResult =
  | {
      sent: false;
      reason: "dsn_missing" | "dsn_invalid";
      envelopeUrl: null;
      headers: null;
      body: null;
      eventId: null;
      event: null;
    }
  | {
      sent: true;
      reason: "envelope_ready";
      envelopeUrl: string;
      headers: Record<string, string>;
      body: string;
      eventId: string;
      event: SentryEventPayload;
    };

/**
 * Parses a Sentry DSN safely without hardcoding any fallback value.
 * Returns `null` when absent or malformed.
 */
export function parseSentryDsn(dsn: string | undefined | null): ParsedSentryDsn | null {
  if (typeof dsn !== "string") return null;
  const trimmed = dsn.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  if (!parsed.username || !parsed.hostname) {
    return null;
  }

  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) return null;

  const projectId = segments[segments.length - 1];
  if (!/^\d+$/.test(projectId)) return null;

  const prefixPath = segments.slice(0, -1).join("/");
  const basePath = prefixPath ? `/${prefixPath}` : "";
  const hostWithPort = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  const envelopeUrl = `${parsed.protocol}//${hostWithPort}${basePath}/api/${projectId}/envelope/`;

  return {
    rawDsn: trimmed,
    protocol: parsed.protocol,
    publicKey: parsed.username,
    host: hostWithPort,
    projectId,
    envelopeUrl,
  };
}

/**
 * Builds a Sentry-compatible NDJSON envelope with PII redaction.
 * Strictly fails closed (`sent: false`) when `SENTRY_DSN` is absent or invalid.
 */
export function buildSentryEnvelope(input: SentryErrorInput): SentryEnvelopeResult {
  if (!input.dsn || !input.dsn.trim()) {
    return {
      sent: false,
      reason: "dsn_missing",
      envelopeUrl: null,
      headers: null,
      body: null,
      eventId: null,
      event: null,
    };
  }

  const parsedDsn = parseSentryDsn(input.dsn);
  if (!parsedDsn) {
    return {
      sent: false,
      reason: "dsn_invalid",
      envelopeUrl: null,
      headers: null,
      body: null,
      eventId: null,
      event: null,
    };
  }

  const eventId =
    input.eventId && /^[0-9a-f]{32}$/.test(input.eventId)
      ? input.eventId
      : randomHex32();
  const timestamp = input.timestampIso ?? new Date().toISOString();

  let errorType = "Error";
  let errorMessage = "Unknown error";
  let rawStack: string | undefined;

  if (input.error instanceof Error) {
    errorType = input.error.name || "Error";
    errorMessage = input.error.message || "Error";
    rawStack = input.error.stack;
  } else if (typeof input.error === "string") {
    errorMessage = input.error;
  } else if (input.error !== null && typeof input.error === "object") {
    try {
      errorMessage = JSON.stringify(sanitizeRecordForTelemetry(input.error as Record<string, unknown>));
    } catch {
      errorMessage = "[Unserializable error object]";
    }
  }

  const redactedMessage = redactInlineString(errorMessage).redacted;
  const frames = rawStack
    ? rawStack
        .split("\n")
        .slice(1, 16)
        .map((line) => ({ filename: redactInlineString(line.trim()).redacted }))
    : undefined;

  const tags: Record<string, string> = {};
  if (input.requestId) tags.request_id = input.requestId.slice(0, 64);
  if (input.route) tags.route = input.route.slice(0, 120);
  if (input.method) tags.method = input.method.toUpperCase().slice(0, 12);
  if (input.tags) {
    for (const [k, v] of Object.entries(input.tags)) {
      if (SENSITIVE_KEY_SET.has(k.toLowerCase())) {
        tags[k] = "[REDACTED]";
      } else {
        tags[k] = redactInlineString(String(v)).redacted.slice(0, 200);
      }
    }
  }

  const event: SentryEventPayload = {
    event_id: eventId,
    timestamp,
    platform: "javascript",
    level: input.level ?? "error",
    environment: (input.environment ?? "production").trim() || "production",
    ...(input.release ? { release: input.release.trim() } : {}),
    exception: {
      values: [
        {
          type: errorType,
          value: redactedMessage,
          ...(frames && frames.length > 0 ? { stacktrace: { frames } } : {}),
        },
      ],
    },
    tags,
    ...(input.extra ? { extra: sanitizeRecordForTelemetry(input.extra) } : {}),
    ...(input.route || input.method
      ? {
          request: {
            ...(input.method ? { method: input.method.toUpperCase() } : {}),
            ...(input.route ? { url: redactInlineString(input.route).redacted } : {}),
          },
        }
      : {}),
    sdk: { name: "meme-edge-sentry", version: "1.0.0" },
  };

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: timestamp,
    dsn: parsedDsn.rawDsn,
  });
  const payloadJson = JSON.stringify(event);
  const itemHeader = JSON.stringify({
    type: "event",
    content_type: "application/json",
    length: utf8ByteLength(payloadJson),
  });

  const body = `${envelopeHeader}\n${itemHeader}\n${payloadJson}`;
  const sentryAuth = [
    "Sentry sentry_version=7",
    `sentry_key=${parsedDsn.publicKey}`,
    "sentry_client=meme-edge-sentry/1.0.0",
  ].join(", ");

  return {
    sent: true,
    reason: "envelope_ready",
    envelopeUrl: parsedDsn.envelopeUrl,
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": sentryAuth,
    },
    body,
    eventId,
    event,
  };
}

// ---------------------------------------------------------------------------
// 7. Alerting SLO Threshold Evaluator
// ---------------------------------------------------------------------------

export type SloSeverity = "healthy" | "warning" | "critical" | "insufficient_sample";

export type SloMetricKey =
  | "errorRatePct"
  | "exportFailureRatePct"
  | "apiLatencyP95Ms"
  | "uptimePct";

export interface SloThreshold {
  direction: "above" | "below";
  warning: number;
  critical: number;
  minSample?: number;
  unit: "%" | "ms";
}

export interface SloEvaluationInput {
  windowLabel?: string;
  totalRequests: number;
  errorCount: number;
  totalExports: number;
  exportFailures: number;
  apiLatencyP95Ms: number;
  uptimePct: number;
  evaluatedAt?: string;
}

export interface SloMetricEvaluation {
  metric: SloMetricKey;
  value: number;
  unit: "%" | "ms";
  sampleSize?: number;
  severity: SloSeverity;
  threshold: SloThreshold;
}

export interface SloBreach {
  metric: SloMetricKey;
  severity: "warning" | "critical";
  value: number;
  limit: number;
  unit: "%" | "ms";
  message: string;
}

export interface SloEvaluationResult {
  windowLabel: string;
  overallSeverity: "healthy" | "warning" | "critical";
  shouldAlert: boolean;
  shouldPage: boolean;
  metrics: Record<SloMetricKey, SloMetricEvaluation>;
  breaches: SloBreach[];
  evaluatedAt: string;
}

/**
 * Default SLO alerting thresholds aligned with `docs/ops/LOAD_TEST_AND_ALERTING_PLAN.md`.
 */
export const DEFAULT_SLO_THRESHOLDS: Readonly<Record<SloMetricKey, SloThreshold>> = {
  errorRatePct: {
    direction: "above",
    warning: 1,
    critical: 5,
    minSample: 20,
    unit: "%",
  },
  exportFailureRatePct: {
    direction: "above",
    warning: 1,
    critical: 3,
    minSample: 10,
    unit: "%",
  },
  apiLatencyP95Ms: {
    direction: "above",
    warning: 400,
    critical: 1000,
    unit: "ms",
  },
  uptimePct: {
    direction: "below",
    warning: 99.9,
    critical: 99.5,
    unit: "%",
  },
};

function evaluateSingleMetric(
  metric: SloMetricKey,
  value: number,
  threshold: SloThreshold,
  sampleSize?: number
): { evaluation: SloMetricEvaluation; breach: SloBreach | null } {
  if (
    typeof threshold.minSample === "number" &&
    typeof sampleSize === "number" &&
    sampleSize < threshold.minSample
  ) {
    return {
      evaluation: {
        metric,
        value,
        unit: threshold.unit,
        sampleSize,
        severity: "insufficient_sample",
        threshold,
      },
      breach: null,
    };
  }

  let severity: SloSeverity = "healthy";
  let breachedLimit: number | null = null;

  if (threshold.direction === "above") {
    if (value > threshold.critical) {
      severity = "critical";
      breachedLimit = threshold.critical;
    } else if (value > threshold.warning) {
      severity = "warning";
      breachedLimit = threshold.warning;
    }
  } else {
    if (value < threshold.critical) {
      severity = "critical";
      breachedLimit = threshold.critical;
    } else if (value < threshold.warning) {
      severity = "warning";
      breachedLimit = threshold.warning;
    }
  }

  const evaluation: SloMetricEvaluation = {
    metric,
    value,
    unit: threshold.unit,
    ...(sampleSize !== undefined ? { sampleSize } : {}),
    severity,
    threshold,
  };

  if (severity === "healthy" || breachedLimit === null) {
    return { evaluation, breach: null };
  }

  const comparator = threshold.direction === "above" ? ">" : "<";
  return {
    evaluation,
    breach: {
      metric,
      severity,
      value,
      limit: breachedLimit,
      unit: threshold.unit,
      message: `${metric} is ${value}${threshold.unit} (${severity} threshold ${comparator} ${breachedLimit}${threshold.unit})`,
    },
  };
}

/**
 * Evaluates error rate, export failure rate, API p95 latency, and uptime
 * against SLO thresholds to drive warning/critical alert routing.
 */
export function evaluateSloThresholds(
  input: SloEvaluationInput,
  overrides: Partial<Record<SloMetricKey, SloThreshold>> = {}
): SloEvaluationResult {
  const safeRequests =
    Number.isFinite(input.totalRequests) && input.totalRequests > 0
      ? Math.floor(input.totalRequests)
      : 0;
  const safeErrors =
    Number.isFinite(input.errorCount) && input.errorCount > 0
      ? Math.min(Math.floor(input.errorCount), safeRequests)
      : 0;

  const safeExports =
    Number.isFinite(input.totalExports) && input.totalExports > 0
      ? Math.floor(input.totalExports)
      : 0;
  const safeExportFailures =
    Number.isFinite(input.exportFailures) && input.exportFailures > 0
      ? Math.min(Math.floor(input.exportFailures), safeExports)
      : 0;

  const errorRatePct = safeRequests > 0 ? round2((safeErrors / safeRequests) * 100) : 0;
  const exportFailureRatePct =
    safeExports > 0 ? round2((safeExportFailures / safeExports) * 100) : 0;
  const apiLatencyP95Ms =
    Number.isFinite(input.apiLatencyP95Ms) && input.apiLatencyP95Ms >= 0
      ? round2(input.apiLatencyP95Ms)
      : 0;
  const uptimePct =
    Number.isFinite(input.uptimePct) ? round2(clamp(input.uptimePct, 0, 100)) : 0;

  const merged: Record<SloMetricKey, SloThreshold> = {
    errorRatePct: overrides.errorRatePct ?? DEFAULT_SLO_THRESHOLDS.errorRatePct,
    exportFailureRatePct:
      overrides.exportFailureRatePct ?? DEFAULT_SLO_THRESHOLDS.exportFailureRatePct,
    apiLatencyP95Ms: overrides.apiLatencyP95Ms ?? DEFAULT_SLO_THRESHOLDS.apiLatencyP95Ms,
    uptimePct: overrides.uptimePct ?? DEFAULT_SLO_THRESHOLDS.uptimePct,
  };

  const results = [
    evaluateSingleMetric("errorRatePct", errorRatePct, merged.errorRatePct, safeRequests),
    evaluateSingleMetric(
      "exportFailureRatePct",
      exportFailureRatePct,
      merged.exportFailureRatePct,
      safeExports
    ),
    evaluateSingleMetric("apiLatencyP95Ms", apiLatencyP95Ms, merged.apiLatencyP95Ms),
    evaluateSingleMetric("uptimePct", uptimePct, merged.uptimePct),
  ];

  const metrics = {} as Record<SloMetricKey, SloMetricEvaluation>;
  const breaches: SloBreach[] = [];
  let overallSeverity: SloEvaluationResult["overallSeverity"] = "healthy";

  for (const r of results) {
    metrics[r.evaluation.metric] = r.evaluation;
    if (r.breach) {
      breaches.push(r.breach);
      if (r.breach.severity === "critical") {
        overallSeverity = "critical";
      } else if (overallSeverity !== "critical") {
        overallSeverity = "warning";
      }
    }
  }

  return {
    windowLabel: input.windowLabel?.trim() || "5m",
    overallSeverity,
    shouldAlert: overallSeverity !== "healthy",
    shouldPage: overallSeverity === "critical",
    metrics,
    breaches,
    evaluatedAt: input.evaluatedAt ?? new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 8. Feedback Widget Submission Validator (Screenshot Consent & PII Redaction)
// ---------------------------------------------------------------------------

export const FEEDBACK_CATEGORIES = [
  "bug",
  "feature_request",
  "template_idea",
  "ux_issue",
  "other",
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const ALLOWED_SCREENSHOT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type AllowedScreenshotMimeType = (typeof ALLOWED_SCREENSHOT_MIME_TYPES)[number];

export const MIN_FEEDBACK_MESSAGE_LENGTH = 5;
export const MAX_FEEDBACK_MESSAGE_LENGTH = 2000;
export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024; // 2 MiB

const FEEDBACK_CATEGORY_SET: ReadonlySet<string> = new Set(FEEDBACK_CATEGORIES);
const SCREENSHOT_MIME_SET: ReadonlySet<string> = new Set(ALLOWED_SCREENSHOT_MIME_TYPES);

export interface FeedbackScreenshotInput {
  mimeType: string;
  sizeBytes: number;
  consentGranted: boolean;
  dataUrl?: string;
}

export interface FeedbackSubmissionInput {
  category: string;
  message: string;
  pageUrl?: string;
  rating?: number;
  stepsToReproduce?: string;
  contactEmail?: string;
  allowFollowUp?: boolean;
  screenshot?: FeedbackScreenshotInput | null;
}

export interface ValidatedFeedbackScreenshot {
  mimeType: AllowedScreenshotMimeType;
  sizeBytes: number;
  consentGranted: true;
  dataUrl?: string;
}

export interface ValidatedFeedbackSubmission {
  category: FeedbackCategory;
  message: string;
  stepsToReproduce: string | null;
  pagePathUrl: string | null;
  rating: number | null;
  allowFollowUp: boolean;
  contactEmailMasked: string | null;
  piiRedactions: string[];
  screenshot: ValidatedFeedbackScreenshot | null;
}

export type FeedbackValidationResult =
  | { valid: true; submission: ValidatedFeedbackSubmission; errors: [] }
  | { valid: false; submission: null; errors: string[] };

/**
 * Redacts emails, phone numbers, IPv4 addresses, Bearer tokens, and API keys
 * from free-text feedback fields.
 */
export function redactFeedbackPii(text: string): {
  redacted: string;
  redactions: string[];
} {
  return redactInlineString(text);
}

function maskEmail(email: string): string {
  const atIndex = email.indexOf("@");
  if (atIndex <= 0) return "[REDACTED_EMAIL]";
  const domain = email.slice(atIndex + 1);
  return `${email[0]}***@${domain}`;
}

/**
 * Validates and sanitizes a user feedback widget submission.
 * Enforces explicit consent for optional screenshots and redacts PII from
 * free-text fields and URL query strings.
 */
export function validateFeedbackSubmission(
  input: FeedbackSubmissionInput
): FeedbackValidationResult {
  const errors: string[] = [];

  if (!FEEDBACK_CATEGORY_SET.has(input.category)) {
    errors.push(`category must be one of: ${FEEDBACK_CATEGORIES.join(", ")}`);
  }

  const trimmedMessage = typeof input.message === "string" ? input.message.trim() : "";
  if (trimmedMessage.length < MIN_FEEDBACK_MESSAGE_LENGTH) {
    errors.push(`message must be at least ${MIN_FEEDBACK_MESSAGE_LENGTH} characters`);
  } else if (trimmedMessage.length > MAX_FEEDBACK_MESSAGE_LENGTH) {
    errors.push(`message must be at most ${MAX_FEEDBACK_MESSAGE_LENGTH} characters`);
  }

  let rating: number | null = null;
  if (input.rating !== undefined) {
    if (
      typeof input.rating !== "number" ||
      !Number.isInteger(input.rating) ||
      input.rating < 1 ||
      input.rating > 5
    ) {
      errors.push("rating must be an integer between 1 and 5");
    } else {
      rating = input.rating;
    }
  }

  let pagePathUrl: string | null = null;
  if (input.pageUrl !== undefined && input.pageUrl.trim().length > 0) {
    const safeUrl = sanitizeHttpUrl(input.pageUrl);
    if (!safeUrl) {
      errors.push("pageUrl must be a valid http:// or https:// URL");
    } else {
      const parsed = new URL(safeUrl);
      // Drop query string & hash to prevent accidental token/PII leakage.
      pagePathUrl = `${parsed.origin}${parsed.pathname}`;
    }
  }

  const allowFollowUp = input.allowFollowUp === true;
  let contactEmailMasked: string | null = null;
  const redactionSet = new Set<string>();

  if (input.contactEmail && input.contactEmail.trim().length > 0) {
    const trimmedEmail = input.contactEmail.trim();
    if (!STRICT_EMAIL_RE.test(trimmedEmail)) {
      errors.push("contactEmail must be a valid email address");
    } else if (allowFollowUp) {
      contactEmailMasked = maskEmail(trimmedEmail);
    } else {
      // Do not retain email when user did not opt in to follow-up contact.
      redactionSet.add("contact_email_dropped");
    }
  }

  let validatedScreenshot: ValidatedFeedbackScreenshot | null = null;
  if (input.screenshot) {
    if (input.screenshot.consentGranted !== true) {
      errors.push("screenshot_consent_required: explicit consent is required to attach a screenshot");
    } else {
      const mime = input.screenshot.mimeType.trim().toLowerCase();
      if (!SCREENSHOT_MIME_SET.has(mime)) {
        errors.push(
          `screenshot mimeType must be one of: ${ALLOWED_SCREENSHOT_MIME_TYPES.join(", ")}`
        );
      }
      if (
        typeof input.screenshot.sizeBytes !== "number" ||
        !Number.isFinite(input.screenshot.sizeBytes) ||
        input.screenshot.sizeBytes <= 0 ||
        input.screenshot.sizeBytes > MAX_SCREENSHOT_BYTES
      ) {
        errors.push(`screenshot sizeBytes must be between 1 and ${MAX_SCREENSHOT_BYTES}`);
      }
      if (input.screenshot.dataUrl !== undefined) {
        const expectedPrefix = `data:${mime};base64,`;
        if (!input.screenshot.dataUrl.startsWith(expectedPrefix)) {
          errors.push("screenshot dataUrl must match its declared MIME type and be base64-encoded");
        }
      }
      if (errors.length === 0) {
        validatedScreenshot = {
          mimeType: mime as AllowedScreenshotMimeType,
          sizeBytes: Math.floor(input.screenshot.sizeBytes),
          consentGranted: true,
          ...(input.screenshot.dataUrl !== undefined
            ? { dataUrl: input.screenshot.dataUrl }
            : {}),
        };
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, submission: null, errors };
  }

  const messageRedacted = redactFeedbackPii(trimmedMessage);
  for (const tag of messageRedacted.redactions) redactionSet.add(tag);

  let stepsToReproduce: string | null = null;
  if (typeof input.stepsToReproduce === "string" && input.stepsToReproduce.trim().length > 0) {
    const stepsRedacted = redactFeedbackPii(
      input.stepsToReproduce.trim().slice(0, MAX_FEEDBACK_MESSAGE_LENGTH)
    );
    stepsToReproduce = stepsRedacted.redacted;
    for (const tag of stepsRedacted.redactions) redactionSet.add(tag);
  }

  return {
    valid: true,
    errors: [],
    submission: {
      category: input.category as FeedbackCategory,
      message: messageRedacted.redacted,
      stepsToReproduce,
      pagePathUrl,
      rating,
      allowFollowUp,
      contactEmailMasked,
      piiRedactions: Array.from(redactionSet),
      screenshot: validatedScreenshot,
    },
  };
}
