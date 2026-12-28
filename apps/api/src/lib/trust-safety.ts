/**
 * Trust, Safety, Moderation & Appeals Engine.
 *
 * Covers:
 * - PRJ-4938, PRJ-4939, PRJ-4940, PRJ-4942, PRJ-4943, PRJ-4944, PRJ-4945, PRJ-4946, PRJ-4947
 *
 * Complements `apps/api/src/lib/moderation.ts` without duplicating its exported types.
 * Edge-safe: zero Node-only dependencies (works in Cloudflare Workers).
 */

export type TrustSafetyTargetType = "meme" | "comment" | "profile" | "collection";

export type TrustSafetyReason =
  | "csam"
  | "self_harm"
  | "violence_threat"
  | "doxxing"
  | "hate_speech"
  | "harassment"
  | "copyright_dmca"
  | "explicit_nsfw"
  | "impersonation"
  | "scam_phishing"
  | "spam"
  | "misinformation"
  | "ban_evasion"
  | "low_quality"
  | "off_topic"
  | "duplicate"
  | "other";

export type TriagePriority = "critical" | "high" | "normal" | "low";

export type TrustSafetyReportStatus =
  | "open"
  | "triaged"
  | "actioned"
  | "dismissed"
  | "appealed";

export type ModerationActionType = "hide" | "remove" | "warn" | "suspend" | "ban";

export type ModeratorRole = "junior_mod" | "moderator" | "senior_mod" | "admin";

export type ModerationActionStatus = "active" | "overturned" | "expired";

export type AppealStatus = "submitted" | "under_review" | "upheld" | "overturned";

export type AppealDecision = "upheld" | "overturned";

export type AuditEventType =
  | "report_submitted"
  | "action_applied"
  | "appeal_submitted"
  | "appeal_review_started"
  | "appeal_decided";

export type NsfwSeverity = "none" | "suggestive" | "mature" | "explicit";

export type NsfwPreference = "blur" | "show" | "hide";

export type SafetyVisibility = "visible" | "blurred" | "age_gated" | "hidden";

export type SpamRiskLevel = "low" | "medium" | "high" | "critical";

export type SpamRecommendation = "allow" | "throttle" | "review" | "block";

export type ScreeningRecommendation = "allow" | "review" | "block";

export type ScreeningCategory = "slur" | "profanity" | "harassment" | "threat";

export type ScreeningSeverity = "none" | "low" | "medium" | "high" | "critical";

export const TRUST_SAFETY_TARGET_TYPES: readonly TrustSafetyTargetType[] = [
  "meme",
  "comment",
  "profile",
  "collection",
] as const;

export const TRIAGE_SLA_MINUTES: Readonly<Record<TriagePriority, number>> = {
  critical: 15,
  high: 120,
  normal: 1440,
  low: 4320,
};

export const ROLE_ALLOWED_ACTIONS: Readonly<
  Record<ModeratorRole, readonly ModerationActionType[]>
> = {
  junior_mod: ["hide", "warn"],
  moderator: ["hide", "warn", "remove"],
  senior_mod: ["hide", "warn", "remove", "suspend"],
  admin: ["hide", "warn", "remove", "suspend", "ban"],
};

const PRIORITY_ORDER: readonly TriagePriority[] = [
  "low",
  "normal",
  "high",
  "critical",
];

const SEVERITY_ORDER: readonly ScreeningSeverity[] = [
  "none",
  "low",
  "medium",
  "high",
  "critical",
];

const REASON_BASE_PRIORITY: Readonly<Record<TrustSafetyReason, TriagePriority>> = {
  csam: "critical",
  self_harm: "critical",
  violence_threat: "critical",
  doxxing: "critical",
  hate_speech: "high",
  harassment: "high",
  copyright_dmca: "high",
  explicit_nsfw: "high",
  impersonation: "high",
  scam_phishing: "normal",
  spam: "normal",
  misinformation: "normal",
  ban_evasion: "normal",
  low_quality: "low",
  off_topic: "low",
  duplicate: "low",
  other: "low",
};

export interface ContentSnapshot {
  capturedAt: string;
  title?: string;
  body?: string;
  mediaUrl?: string;
  authorId?: string;
  tags?: readonly string[];
  extra?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface TriageSlaContext {
  reporterCount?: number;
  priorStrikes?: number;
  minorInvolved?: boolean;
  verifiedAccountTarget?: boolean;
}

export interface TriageSlaResult {
  priority: TriagePriority;
  slaMinutes: number;
  slaDueAt: string;
  escalated: boolean;
  escalationReasons: string[];
}

export interface SubmitTrustSafetyReportInput {
  targetType: TrustSafetyTargetType;
  targetId: string;
  reason: TrustSafetyReason;
  details: string;
  reporterId?: string;
  snapshot: Omit<ContentSnapshot, "capturedAt"> & { capturedAt?: string };
  context?: TriageSlaContext;
}

export interface TrustSafetyReport {
  id: string;
  targetType: TrustSafetyTargetType;
  targetId: string;
  reason: TrustSafetyReason;
  details: string;
  reporterId?: string;
  snapshot: ContentSnapshot;
  priority: TriagePriority;
  slaMinutes: number;
  slaDueAt: string;
  escalated: boolean;
  escalationReasons: readonly string[];
  status: TrustSafetyReportStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ApplyModerationActionInput {
  reportId?: string;
  targetType: TrustSafetyTargetType;
  targetId: string;
  action: ModerationActionType;
  moderatorId: string;
  moderatorRole: ModeratorRole;
  reason: string;
  note?: string;
  durationHours?: number;
}

export interface ModerationActionRecord {
  id: string;
  reportId?: string;
  targetType: TrustSafetyTargetType;
  targetId: string;
  action: ModerationActionType;
  moderatorId: string;
  moderatorRole: ModeratorRole;
  reason: string;
  note?: string;
  durationHours?: number;
  expiresAt?: string;
  status: ModerationActionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  readonly id: string;
  readonly eventType: AuditEventType;
  readonly actorId: string;
  readonly actorRole?: ModeratorRole | "user" | "system";
  readonly targetType: TrustSafetyTargetType;
  readonly targetId: string;
  readonly actionId?: string;
  readonly reportId?: string;
  readonly appealId?: string;
  readonly summary: string;
  readonly metadata: Readonly<Record<string, string | number | boolean | null>>;
  readonly createdAt: string;
}

export interface CreateAppealInput {
  actionId: string;
  appellantId: string;
  statement: string;
}

export interface ClaimAppealInput {
  appealId: string;
  reviewerId: string;
  reviewerRole: ModeratorRole;
}

export interface DecideAppealInput {
  appealId: string;
  reviewerId: string;
  reviewerRole: ModeratorRole;
  decision: AppealDecision;
  note: string;
}

export interface AppealRecord {
  id: string;
  actionId: string;
  originalModeratorId: string;
  targetType: TrustSafetyTargetType;
  targetId: string;
  appellantId: string;
  statement: string;
  status: AppealStatus;
  reviewerId?: string;
  reviewerRole?: ModeratorRole;
  decision?: AppealDecision;
  decisionNote?: string;
  submittedAt: string;
  reviewStartedAt?: string;
  decidedAt?: string;
  updatedAt: string;
}

export interface ContentSafetyInput {
  selfLabeledNsfw: boolean;
  moderationFlagNsfw?: boolean;
  severity?: NsfwSeverity;
  viewer?: {
    isAuthenticated?: boolean;
    age?: number;
    ageVerified?: boolean;
    nsfwPreference?: NsfwPreference;
    isOwner?: boolean;
    isModerator?: boolean;
  };
}

export interface ContentSafetyView {
  isNsfw: boolean;
  source: "none" | "self_label" | "moderation" | "both";
  effectiveSeverity: NsfwSeverity;
  visibility: SafetyVisibility;
  shouldBlur: boolean;
  requiresAgeGate: boolean;
  canToggleReveal: boolean;
  label: string | null;
  reason: string;
}

export interface SpamRiskInput {
  duplicateHashCount: number;
  postsInLastMinute: number;
  postsInLastHour?: number;
  suspiciousLinkCount: number;
  accountAgeHours?: number;
}

export interface SpamRiskBreakdown {
  duplicateScore: number;
  velocityScore: number;
  linkScore: number;
}

export interface SpamRiskAssessment {
  score: number;
  level: SpamRiskLevel;
  recommendation: SpamRecommendation;
  breakdown: SpamRiskBreakdown;
  signals: string[];
}

export interface FlaggedSpan {
  start: number;
  end: number;
  text: string;
  normalizedTerm: string;
  category: ScreeningCategory;
  severity: Exclude<ScreeningSeverity, "none">;
  contextAdjusted: boolean;
  reason: string;
}

export interface TextScreeningResult {
  recommendation: ScreeningRecommendation;
  highestSeverity: ScreeningSeverity;
  flaggedSpans: FlaggedSpan[];
  summary: string;
}

function normalizeNonEmpty(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${fieldName} must be non-empty`);
  }
  return trimmed;
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function deepFreezeSnapshot(snapshot: ContentSnapshot): ContentSnapshot {
  const frozenTags = snapshot.tags ? Object.freeze([...snapshot.tags]) : undefined;
  const frozenExtra = snapshot.extra ? Object.freeze({ ...snapshot.extra }) : undefined;
  return Object.freeze({
    ...snapshot,
    ...(frozenTags ? { tags: frozenTags } : {}),
    ...(frozenExtra ? { extra: frozenExtra } : {}),
  });
}

function cloneReport(report: TrustSafetyReport): TrustSafetyReport {
  return {
    ...report,
    snapshot: deepFreezeSnapshot(report.snapshot),
    escalationReasons: [...report.escalationReasons],
  };
}

function cloneAction(action: ModerationActionRecord): ModerationActionRecord {
  return { ...action };
}

function cloneAppeal(appeal: AppealRecord): AppealRecord {
  return { ...appeal };
}

function cloneAuditEntry(entry: AuditLogEntry): AuditLogEntry {
  return Object.freeze({
    ...entry,
    metadata: Object.freeze({ ...entry.metadata }),
  });
}

function stepUpPriority(priority: TriagePriority): TriagePriority {
  const idx = PRIORITY_ORDER.indexOf(priority);
  if (idx < PRIORITY_ORDER.length - 1) {
    return PRIORITY_ORDER[idx + 1];
  }
  return priority;
}

function maxSeverity(a: ScreeningSeverity, b: ScreeningSeverity): ScreeningSeverity {
  return SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b;
}

/**
 * Calculates triage priority and SLA due timestamp for a report.
 */
export function calculateTriageSla(
  reason: TrustSafetyReason,
  context: TriageSlaContext = {},
  nowMs: number = Date.now()
): TriageSlaResult {
  let priority: TriagePriority = REASON_BASE_PRIORITY[reason];
  const escalationReasons: string[] = [];

  if (context.minorInvolved && priority !== "critical") {
    priority = "critical";
    escalationReasons.push("minor_involved");
  }

  if ((context.reporterCount ?? 0) >= 5 && priority !== "critical") {
    priority = stepUpPriority(priority);
    escalationReasons.push("multiple_reporters");
  }

  if ((context.priorStrikes ?? 0) >= 2 && priority !== "critical") {
    priority = stepUpPriority(priority);
    escalationReasons.push("repeat_offender");
  }

  if (context.verifiedAccountTarget && priority === "low") {
    priority = "normal";
    escalationReasons.push("high_reach_target");
  }

  const slaMinutes = TRIAGE_SLA_MINUTES[priority];
  const slaDueAt = new Date(nowMs + slaMinutes * 60_000).toISOString();

  return {
    priority,
    slaMinutes,
    slaDueAt,
    escalated: escalationReasons.length > 0,
    escalationReasons,
  };
}

/**
 * Checks whether a moderator role is permitted to perform a given moderation action.
 */
export function canModeratorPerformAction(
  role: ModeratorRole,
  action: ModerationActionType
): boolean {
  return ROLE_ALLOWED_ACTIONS[role].includes(action);
}

/**
 * Resolves how NSFW content should be presented for a given viewer.
 */
export function resolveContentSafetyView(input: ContentSafetyInput): ContentSafetyView {
  const selfLabeled = input.selfLabeledNsfw;
  const modFlagged = Boolean(input.moderationFlagNsfw);
  const rawSeverity: NsfwSeverity = input.severity ?? "none";

  const isNsfw = selfLabeled || modFlagged || rawSeverity !== "none";
  const source: ContentSafetyView["source"] =
    selfLabeled && modFlagged
      ? "both"
      : modFlagged
        ? "moderation"
        : selfLabeled
          ? "self_label"
          : "none";

  const effectiveSeverity: NsfwSeverity = !isNsfw
    ? "none"
    : rawSeverity !== "none"
      ? rawSeverity
      : modFlagged
        ? "explicit"
        : "mature";

  if (!isNsfw) {
    return {
      isNsfw: false,
      source: "none",
      effectiveSeverity: "none",
      visibility: "visible",
      shouldBlur: false,
      requiresAgeGate: false,
      canToggleReveal: false,
      label: null,
      reason: "content_safe",
    };
  }

  const viewer = input.viewer ?? {};
  const label =
    source === "moderation"
      ? "NSFW (Moderated)"
      : source === "both"
        ? "NSFW (Self-labeled & Moderated)"
        : "NSFW";

  if (viewer.isModerator) {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "visible",
      shouldBlur: false,
      requiresAgeGate: false,
      canToggleReveal: false,
      label,
      reason: "moderator_override",
    };
  }

  if (viewer.isOwner) {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "visible",
      shouldBlur: false,
      requiresAgeGate: false,
      canToggleReveal: false,
      label,
      reason: "owner_preview",
    };
  }

  const knownMinor = typeof viewer.age === "number" && viewer.age < 18;
  const isAdult =
    viewer.ageVerified === true || (typeof viewer.age === "number" && viewer.age >= 18);
  const preference: NsfwPreference = viewer.nsfwPreference ?? "blur";

  if (effectiveSeverity === "suggestive") {
    if (knownMinor && preference === "hide") {
      return {
        isNsfw: true,
        source,
        effectiveSeverity,
        visibility: "hidden",
        shouldBlur: true,
        requiresAgeGate: false,
        canToggleReveal: false,
        label,
        reason: "minor_preference_hide",
      };
    }

    if (preference === "show" && !knownMinor) {
      return {
        isNsfw: true,
        source,
        effectiveSeverity,
        visibility: "visible",
        shouldBlur: false,
        requiresAgeGate: false,
        canToggleReveal: false,
        label,
        reason: "viewer_preference_show",
      };
    }

    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "blurred",
      shouldBlur: true,
      requiresAgeGate: false,
      canToggleReveal: preference !== "hide",
      label,
      reason: preference === "hide" ? "viewer_preference_hide" : "suggestive_default_blur",
    };
  }

  // mature or explicit NSFW
  if (knownMinor) {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "hidden",
      shouldBlur: true,
      requiresAgeGate: true,
      canToggleReveal: false,
      label,
      reason: "underage_blocked",
    };
  }

  if (!isAdult) {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "age_gated",
      shouldBlur: true,
      requiresAgeGate: true,
      canToggleReveal: false,
      label,
      reason: "age_verification_required",
    };
  }

  if (preference === "hide") {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "hidden",
      shouldBlur: true,
      requiresAgeGate: false,
      canToggleReveal: false,
      label,
      reason: "viewer_preference_hide",
    };
  }

  if (preference === "show") {
    return {
      isNsfw: true,
      source,
      effectiveSeverity,
      visibility: "visible",
      shouldBlur: false,
      requiresAgeGate: false,
      canToggleReveal: false,
      label,
      reason: "viewer_preference_show",
    };
  }

  return {
    isNsfw: true,
    source,
    effectiveSeverity,
    visibility: "blurred",
    shouldBlur: true,
    requiresAgeGate: false,
    canToggleReveal: true,
    label,
    reason: "viewer_preference_blur",
  };
}

/**
 * Edge-safe deterministic content hash (FNV-1a 64-bit hex) for duplicate detection.
 */
export function computeContentHash(content: string): string {
  const normalized = content.trim().toLowerCase().replace(/\s+/g, " ");
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= BigInt(normalized.charCodeAt(i));
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, "0");
}

/**
 * Scores spam risk combining duplicate content hash frequency, posting velocity,
 * and suspicious link count.
 */
export function scoreSpamRisk(input: SpamRiskInput): SpamRiskAssessment {
  const signals: string[] = [];

  const duplicates = Math.max(0, Math.floor(input.duplicateHashCount));
  let duplicateScore = 0;
  if (duplicates >= 5) {
    duplicateScore = 40;
    signals.push("high_duplicate_hash_count");
  } else if (duplicates >= 3) {
    duplicateScore = 30;
    signals.push("repeated_duplicate_hash");
  } else if (duplicates >= 1) {
    duplicateScore = duplicates * 10;
    signals.push("duplicate_hash_detected");
  }

  const perMin = Math.max(0, input.postsInLastMinute);
  const perHour = Math.max(0, input.postsInLastHour ?? 0);
  let velocityScore = 0;
  if (perMin >= 10 || perHour >= 60) {
    velocityScore = 35;
    signals.push("extreme_posting_velocity");
  } else if (perMin >= 5 || perHour >= 30) {
    velocityScore = 24;
    signals.push("high_posting_velocity");
  } else if (perMin >= 3 || perHour >= 15) {
    velocityScore = 12;
    signals.push("elevated_posting_velocity");
  }

  const links = Math.max(0, Math.floor(input.suspiciousLinkCount));
  let linkScore = 0;
  if (links >= 3) {
    linkScore = 35;
    signals.push("multiple_suspicious_links");
  } else if (links === 2) {
    linkScore = 25;
    signals.push("suspicious_links_detected");
  } else if (links === 1) {
    linkScore = 15;
    signals.push("suspicious_link_detected");
  }

  let rawScore = duplicateScore + velocityScore + linkScore;

  // Slightly higher sensitivity for brand-new accounts when other risk signals exist
  if (
    rawScore > 0 &&
    typeof input.accountAgeHours === "number" &&
    input.accountAgeHours < 24
  ) {
    rawScore += 5;
    signals.push("new_account");
  }

  const score = clamp(rawScore, 0, 100);

  let level: SpamRiskLevel;
  let recommendation: SpamRecommendation;
  if (score >= 75) {
    level = "critical";
    recommendation = "block";
  } else if (score >= 50) {
    level = "high";
    recommendation = "review";
  } else if (score >= 25) {
    level = "medium";
    recommendation = "throttle";
  } else {
    level = "low";
    recommendation = "allow";
  }

  return {
    score,
    level,
    recommendation,
    breakdown: {
      duplicateScore,
      velocityScore,
      linkScore,
    },
    signals,
  };
}

interface ScreeningRule {
  term: string;
  category: ScreeningCategory;
  severity: Exclude<ScreeningSeverity, "none">;
  /** Match exact phrase or single token (with basic leetspeak + repeat normalization). */
  phrase?: boolean;
}

const SCREENING_RULES: readonly ScreeningRule[] = [
  // Severe slurs / dehumanizing terms (kept abstract/canonical for screening without gratuitous repetition)
  { term: "subhuman", category: "slur", severity: "high" },
  { term: "vermin", category: "slur", severity: "medium" },
  { term: "bigot", category: "slur", severity: "low" },
  { term: "nazi", category: "slur", severity: "high" },
  // Threats / severe harassment
  { term: "kill yourself", category: "threat", severity: "critical", phrase: true },
  { term: "kys", category: "threat", severity: "critical" },
  { term: "go die", category: "threat", severity: "critical", phrase: true },
  { term: "i will find you", category: "threat", severity: "critical", phrase: true },
  { term: "dox you", category: "threat", severity: "high", phrase: true },
  { term: "swat you", category: "threat", severity: "critical", phrase: true },
  // Harassment
  { term: "idiot", category: "harassment", severity: "low" },
  { term: "loser", category: "harassment", severity: "low" },
  { term: "trash", category: "harassment", severity: "low" },
  { term: "moron", category: "harassment", severity: "medium" },
  // Profanity
  { term: "fuck", category: "profanity", severity: "medium" },
  { term: "shit", category: "profanity", severity: "low" },
  { term: "asshole", category: "profanity", severity: "medium" },
  { term: "bitch", category: "profanity", severity: "medium" },
  { term: "bastard", category: "profanity", severity: "low" },
];

const LEET_MAP: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "i",
  "!": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "5": "s",
  "$": "s",
  "7": "t",
};

const META_CONTEXT_PATTERNS: readonly RegExp[] = [
  /\b(?:quoting|quoted|report(?:ed|ing)?|example\s+of|definition\s+of|don'?t\s+say|banned\s+word|filter\s+test|flagged\s+term)\b/i,
  /["“][^"”]{1,60}["”]/,
];

const TARGETED_PREFIX_PATTERN = /\b(?:you\s+are|you're|u\s+r|shut\s+up|go\s+away)\b/i;

function normalizeTokenForMatch(token: string): string {
  let mapped = "";
  for (const ch of token.toLowerCase()) {
    const replacement = LEET_MAP[ch] ?? ch;
    if (/[a-z]/.test(replacement)) {
      mapped += replacement;
    }
  }
  // Collapse runs of 3+ identical chars or repeated pairs? Keep simple: collapse 2+ to 1 only for rule comparison fallback
  return mapped;
}

function collapseRepeats(value: string): string {
  return value.replace(/([a-z])\1+/g, "$1");
}

function stepDownSeverity(
  severity: Exclude<ScreeningSeverity, "none">
): Exclude<ScreeningSeverity, "none"> {
  switch (severity) {
    case "critical":
      return "high";
    case "high":
      return "medium";
    case "medium":
      return "low";
    case "low":
      return "low";
  }
}

function stepUpSeverity(
  severity: Exclude<ScreeningSeverity, "none">
): Exclude<ScreeningSeverity, "none"> {
  switch (severity) {
    case "low":
      return "medium";
    case "medium":
      return "high";
    case "high":
      return "critical";
    case "critical":
      return "critical";
  }
}

function hasMetaContextAround(text: string, start: number, end: number): boolean {
  const windowStart = Math.max(0, start - 32);
  const windowEnd = Math.min(text.length, end + 32);
  const snippet = text.slice(windowStart, windowEnd);
  return META_CONTEXT_PATTERNS.some((pattern) => pattern.test(snippet));
}

function hasTargetedPrefix(text: string, start: number): boolean {
  const prefix = text.slice(Math.max(0, start - 24), start);
  return TARGETED_PREFIX_PATTERN.test(prefix);
}

/**
 * Context-aware profanity, slur, harassment, and threat screening.
 * Returns exact character spans in the original text and an allow | review | block recommendation.
 */
export function screenTextSafety(text: string): TextScreeningResult {
  if (!text || !text.trim()) {
    return {
      recommendation: "allow",
      highestSeverity: "none",
      flaggedSpans: [],
      summary: "empty_text",
    };
  }

  const flaggedSpans: FlaggedSpan[] = [];
  const lowerText = text.toLowerCase();
  const seenRanges = new Set<string>();

  // 1. Phrase rules (exact case-insensitive with word boundaries)
  for (const rule of SCREENING_RULES) {
    if (!rule.phrase) continue;
    const escaped = rule.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b`, "gi");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(lowerText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const rangeKey = `${start}:${end}`;
      if (seenRanges.has(rangeKey)) continue;
      seenRanges.add(rangeKey);

      let severity = rule.severity;
      let contextAdjusted = false;
      let reason = `matched_${rule.category}`;

      if (hasMetaContextAround(text, start, end) && rule.severity !== "critical") {
        severity = stepDownSeverity(severity);
        contextAdjusted = true;
        reason = `meta_context_${rule.category}`;
      }

      flaggedSpans.push({
        start,
        end,
        text: text.slice(start, end),
        normalizedTerm: rule.term,
        category: rule.category,
        severity,
        contextAdjusted,
        reason,
      });
    }
  }

  // 2. Single-token rules (with word boundaries + leetspeak/repeat normalization)
  const tokenRegex = /[A-Za-z0-9@!$]+/g;
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = tokenRegex.exec(text)) !== null) {
    const rawMatch = tokenMatch[0];
    const leadingTrim = rawMatch.match(/^!+/)?.[0].length ?? 0;
    const rawToken = rawMatch.slice(leadingTrim).replace(/!+$/, "");
    if (!rawToken) continue;
    const start = tokenMatch.index + leadingTrim;
    const end = start + rawToken.length;

    // Skip if already covered by a phrase span
    const overlapsPhrase = flaggedSpans.some(
      (span) => start >= span.start && end <= span.end
    );
    if (overlapsPhrase) continue;

    const normalized = normalizeTokenForMatch(rawToken);
    if (!normalized) continue;
    const collapsed = collapseRepeats(normalized);

    for (const rule of SCREENING_RULES) {
      if (rule.phrase) continue;
      const ruleCollapsed = collapseRepeats(rule.term);
      if (normalized === rule.term || (normalized.length >= 4 && collapsed === ruleCollapsed)) {
        const rangeKey = `${start}:${end}`;
        if (seenRanges.has(rangeKey)) break;
        seenRanges.add(rangeKey);

        let severity = rule.severity;
        let contextAdjusted = false;
        let reason = `matched_${rule.category}`;

        if (hasMetaContextAround(text, start, end)) {
          severity = stepDownSeverity(severity);
          contextAdjusted = true;
          reason = `meta_context_${rule.category}`;
        } else if (
          (rule.category === "harassment" || rule.category === "profanity") &&
          hasTargetedPrefix(text, start)
        ) {
          severity = stepUpSeverity(severity);
          contextAdjusted = true;
          reason = `targeted_${rule.category}`;
        }

        flaggedSpans.push({
          start,
          end,
          text: rawToken,
          normalizedTerm: rule.term,
          category: rule.category,
          severity,
          contextAdjusted,
          reason,
        });
        break;
      }
    }
  }

  flaggedSpans.sort((a, b) => a.start - b.start || a.end - b.end);

  let highestSeverity: ScreeningSeverity = "none";
  for (const span of flaggedSpans) {
    highestSeverity = maxSeverity(highestSeverity, span.severity);
  }

  let recommendation: ScreeningRecommendation;
  if (highestSeverity === "critical") {
    recommendation = "block";
  } else if (highestSeverity === "high" || highestSeverity === "medium") {
    recommendation = "review";
  } else {
    recommendation = "allow";
  }

  const summary =
    flaggedSpans.length === 0
      ? "clean"
      : `${flaggedSpans.length}_flagged_${recommendation}`;

  return {
    recommendation,
    highestSeverity,
    flaggedSpans,
    summary,
  };
}

/**
 * In-memory Trust, Safety, Moderation & Appeals Engine with immutable audit logging
 * and strict second-moderator appeal review enforcement.
 */
export class TrustSafetyEngine {
  private readonly reports = new Map<string, TrustSafetyReport>();
  private readonly actions = new Map<string, ModerationActionRecord>();
  private readonly appeals = new Map<string, AppealRecord>();
  private readonly auditLog: AuditLogEntry[] = [];
  private readonly now: () => number;

  private reportSeq = 1;
  private actionSeq = 1;
  private appealSeq = 1;
  private auditSeq = 1;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  private timestamp(): string {
    return new Date(this.now()).toISOString();
  }

  private appendAudit(entry: Omit<AuditLogEntry, "id" | "createdAt">): AuditLogEntry {
    const frozen = Object.freeze({
      id: `aud_${this.auditSeq++}`,
      ...entry,
      metadata: Object.freeze({ ...entry.metadata }),
      createdAt: this.timestamp(),
    });
    this.auditLog.push(frozen);
    return cloneAuditEntry(frozen);
  }

  submitReport(input: SubmitTrustSafetyReportInput): TrustSafetyReport {
    const targetId = normalizeNonEmpty(input.targetId, "targetId");
    const details = normalizeNonEmpty(input.details, "details");
    const reporterId = input.reporterId?.trim() || undefined;
    const nowMs = this.now();
    const createdAt = new Date(nowMs).toISOString();

    const sla = calculateTriageSla(input.reason, input.context, nowMs);
    const snapshot = deepFreezeSnapshot({
      ...input.snapshot,
      capturedAt: input.snapshot.capturedAt ?? createdAt,
      ...(input.snapshot.tags ? { tags: [...input.snapshot.tags] } : {}),
    });

    const report: TrustSafetyReport = {
      id: `tsr_${this.reportSeq++}`,
      targetType: input.targetType,
      targetId,
      reason: input.reason,
      details,
      ...(reporterId ? { reporterId } : {}),
      snapshot,
      priority: sla.priority,
      slaMinutes: sla.slaMinutes,
      slaDueAt: sla.slaDueAt,
      escalated: sla.escalated,
      escalationReasons: sla.escalationReasons,
      status: "open",
      createdAt,
      updatedAt: createdAt,
    };

    this.reports.set(report.id, report);
    this.appendAudit({
      eventType: "report_submitted",
      actorId: reporterId ?? "anonymous",
      actorRole: "user",
      targetType: report.targetType,
      targetId: report.targetId,
      reportId: report.id,
      summary: `Report submitted for ${report.reason} (${report.priority})`,
      metadata: {
        reason: report.reason,
        priority: report.priority,
        slaMinutes: report.slaMinutes,
        escalated: report.escalated,
      },
    });

    return cloneReport(report);
  }

  getReport(reportId: string): TrustSafetyReport | null {
    const report = this.reports.get(reportId);
    return report ? cloneReport(report) : null;
  }

  listOpenReports(): TrustSafetyReport[] {
    const rank = (p: TriagePriority) => PRIORITY_ORDER.indexOf(p);
    return [...this.reports.values()]
      .filter((r) => r.status === "open" || r.status === "triaged")
      .sort((a, b) => {
        const byPriority = rank(b.priority) - rank(a.priority);
        if (byPriority !== 0) return byPriority;
        return a.slaDueAt.localeCompare(b.slaDueAt);
      })
      .map(cloneReport);
  }

  applyAction(input: ApplyModerationActionInput): {
    action: ModerationActionRecord;
    auditEntry: AuditLogEntry;
  } {
    const moderatorId = normalizeNonEmpty(input.moderatorId, "moderatorId");
    const targetId = normalizeNonEmpty(input.targetId, "targetId");
    const reason = normalizeNonEmpty(input.reason, "reason");

    if (!canModeratorPerformAction(input.moderatorRole, input.action)) {
      throw new Error(
        `Role '${input.moderatorRole}' is not permitted to perform action '${input.action}'`
      );
    }

    if (input.action === "suspend") {
      if (
        typeof input.durationHours !== "number" ||
        !Number.isFinite(input.durationHours) ||
        input.durationHours <= 0
      ) {
        throw new Error("suspend action requires a positive finite durationHours");
      }
    }

    let linkedReport: TrustSafetyReport | undefined;
    if (input.reportId) {
      linkedReport = this.reports.get(input.reportId);
      if (!linkedReport) {
        throw new Error(`Report not found: ${input.reportId}`);
      }
    }

    const nowMs = this.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt =
      input.action === "suspend" && input.durationHours
        ? new Date(nowMs + input.durationHours * 3_600_000).toISOString()
        : undefined;

    const action: ModerationActionRecord = {
      id: `act_${this.actionSeq++}`,
      ...(linkedReport ? { reportId: linkedReport.id } : {}),
      targetType: input.targetType,
      targetId,
      action: input.action,
      moderatorId,
      moderatorRole: input.moderatorRole,
      reason,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.action === "suspend" ? { durationHours: input.durationHours } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      status: "active",
      createdAt,
      updatedAt: createdAt,
    };

    this.actions.set(action.id, action);

    if (linkedReport) {
      linkedReport.status = "actioned";
      linkedReport.updatedAt = createdAt;
    }

    const auditEntry = this.appendAudit({
      eventType: "action_applied",
      actorId: moderatorId,
      actorRole: input.moderatorRole,
      targetType: action.targetType,
      targetId: action.targetId,
      actionId: action.id,
      ...(linkedReport ? { reportId: linkedReport.id } : {}),
      summary: `Action '${action.action}' applied by ${moderatorId}`,
      metadata: {
        action: action.action,
        reason: action.reason,
        moderatorRole: action.moderatorRole,
        durationHours: action.durationHours ?? null,
      },
    });

    return {
      action: cloneAction(action),
      auditEntry,
    };
  }

  getAction(actionId: string): ModerationActionRecord | null {
    const action = this.actions.get(actionId);
    return action ? cloneAction(action) : null;
  }

  submitAppeal(input: CreateAppealInput): AppealRecord {
    const action = this.actions.get(input.actionId);
    if (!action) {
      throw new Error(`Moderation action not found: ${input.actionId}`);
    }
    if (action.status !== "active") {
      throw new Error(
        `Cannot appeal action ${action.id} with status '${action.status}'`
      );
    }

    const appellantId = normalizeNonEmpty(input.appellantId, "appellantId");
    const statement = normalizeNonEmpty(input.statement, "statement");
    const createdAt = this.timestamp();

    const appeal: AppealRecord = {
      id: `apl_${this.appealSeq++}`,
      actionId: action.id,
      originalModeratorId: action.moderatorId,
      targetType: action.targetType,
      targetId: action.targetId,
      appellantId,
      statement,
      status: "submitted",
      submittedAt: createdAt,
      updatedAt: createdAt,
    };

    this.appeals.set(appeal.id, appeal);

    if (action.reportId) {
      const report = this.reports.get(action.reportId);
      if (report) {
        report.status = "appealed";
        report.updatedAt = createdAt;
      }
    }

    this.appendAudit({
      eventType: "appeal_submitted",
      actorId: appellantId,
      actorRole: "user",
      targetType: appeal.targetType,
      targetId: appeal.targetId,
      actionId: appeal.actionId,
      appealId: appeal.id,
      summary: `Appeal submitted for action ${appeal.actionId}`,
      metadata: {
        originalModeratorId: appeal.originalModeratorId,
        status: appeal.status,
      },
    });

    return cloneAppeal(appeal);
  }

  claimAppealForReview(input: ClaimAppealInput): AppealRecord {
    const appeal = this.appeals.get(input.appealId);
    if (!appeal) {
      throw new Error(`Appeal not found: ${input.appealId}`);
    }
    if (appeal.status !== "submitted") {
      throw new Error(
        `Invalid appeal transition: cannot move from '${appeal.status}' to 'under_review'`
      );
    }

    const reviewerId = normalizeNonEmpty(input.reviewerId, "reviewerId");
    if (normalizeId(reviewerId) === normalizeId(appeal.originalModeratorId)) {
      throw new Error(
        "Second-moderator review required: original actioning moderator cannot review this appeal"
      );
    }

    const action = this.actions.get(appeal.actionId);
    if (action && !canModeratorPerformAction(input.reviewerRole, action.action)) {
      throw new Error(
        `Role '${input.reviewerRole}' is not permitted to review appeals for '${action.action}' actions`
      );
    }

    const timestamp = this.timestamp();
    appeal.status = "under_review";
    appeal.reviewerId = reviewerId;
    appeal.reviewerRole = input.reviewerRole;
    appeal.reviewStartedAt = timestamp;
    appeal.updatedAt = timestamp;

    this.appendAudit({
      eventType: "appeal_review_started",
      actorId: reviewerId,
      actorRole: input.reviewerRole,
      targetType: appeal.targetType,
      targetId: appeal.targetId,
      actionId: appeal.actionId,
      appealId: appeal.id,
      summary: `Appeal ${appeal.id} claimed for second-moderator review`,
      metadata: {
        originalModeratorId: appeal.originalModeratorId,
        reviewerId,
      },
    });

    return cloneAppeal(appeal);
  }

  decideAppeal(input: DecideAppealInput): AppealRecord {
    const appeal = this.appeals.get(input.appealId);
    if (!appeal) {
      throw new Error(`Appeal not found: ${input.appealId}`);
    }
    if (appeal.status !== "under_review") {
      throw new Error(
        `Invalid appeal transition: cannot decide appeal in status '${appeal.status}' (must be 'under_review')`
      );
    }

    const reviewerId = normalizeNonEmpty(input.reviewerId, "reviewerId");
    const note = normalizeNonEmpty(input.note, "note");

    if (normalizeId(reviewerId) === normalizeId(appeal.originalModeratorId)) {
      throw new Error(
        "Second-moderator review required: original actioning moderator cannot decide this appeal"
      );
    }

    const action = this.actions.get(appeal.actionId);
    if (action && !canModeratorPerformAction(input.reviewerRole, action.action)) {
      throw new Error(
        `Role '${input.reviewerRole}' is not permitted to decide appeals for '${action.action}' actions`
      );
    }

    const timestamp = this.timestamp();
    appeal.status = input.decision;
    appeal.decision = input.decision;
    appeal.decisionNote = note;
    appeal.reviewerId = reviewerId;
    appeal.reviewerRole = input.reviewerRole;
    appeal.decidedAt = timestamp;
    appeal.updatedAt = timestamp;

    if (input.decision === "overturned" && action) {
      action.status = "overturned";
      action.updatedAt = timestamp;
    }

    this.appendAudit({
      eventType: "appeal_decided",
      actorId: reviewerId,
      actorRole: input.reviewerRole,
      targetType: appeal.targetType,
      targetId: appeal.targetId,
      actionId: appeal.actionId,
      appealId: appeal.id,
      summary: `Appeal ${appeal.id} decided: ${input.decision}`,
      metadata: {
        decision: input.decision,
        originalModeratorId: appeal.originalModeratorId,
        reviewerId,
      },
    });

    return cloneAppeal(appeal);
  }

  getAppeal(appealId: string): AppealRecord | null {
    const appeal = this.appeals.get(appealId);
    return appeal ? cloneAppeal(appeal) : null;
  }

  getAuditLog(filter?: {
    targetId?: string;
    actionId?: string;
    appealId?: string;
    reportId?: string;
  }): readonly AuditLogEntry[] {
    const entries = this.auditLog.filter((entry) => {
      if (filter?.targetId && entry.targetId !== filter.targetId) return false;
      if (filter?.actionId && entry.actionId !== filter.actionId) return false;
      if (filter?.appealId && entry.appealId !== filter.appealId) return false;
      if (filter?.reportId && entry.reportId !== filter.reportId) return false;
      return true;
    });
    return Object.freeze(entries.map(cloneAuditEntry));
  }
}
