/**
 * Privacy-friendly Analytics Event Taxonomy, Consent Mode, Search Demand & KPI
 * Aggregator helpers for @meme/api
 * (PRJ-5166, PRJ-5167, PRJ-5168, PRJ-5169, PRJ-5171, PRJ-5173).
 *
 * Edge-safe: zero Node-only dependencies.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_SESSION_ID_LENGTH = 128;
const MAX_STRING_PROPERTY_LENGTH = 200;

export const DEFAULT_KPI_WINDOW_DAYS = 7;
export const DEFAULT_NPS_COOLDOWN_DAYS = 30;
export const DEFAULT_NPS_MIN_EXPORTS = 1;

export const FUNNEL_EVENT_TYPES = [
  "template_viewed",
  "edit_started",
  "export_completed",
  "share_clicked",
  "remix_started",
  "search_performed",
  "editor_slow_frame",
  "nps_submitted",
] as const;

export type FunnelEventType = (typeof FUNNEL_EVENT_TYPES)[number];

const FUNNEL_EVENT_SET: ReadonlySet<string> = new Set(FUNNEL_EVENT_TYPES);

/**
 * Normalized (lowercase, alphanumeric-only) property keys that are strictly
 * disallowed from entering analytics payloads.
 */
export const FORBIDDEN_PII_KEYS: ReadonlySet<string> = new Set([
  "email",
  "emailaddress",
  "mail",
  "ip",
  "ipaddress",
  "clientip",
  "remoteip",
  "xforwardedfor",
  "name",
  "firstname",
  "lastname",
  "fullname",
  "displayname",
  "username",
  "cookie",
  "cookies",
  "setcookie",
  "phone",
  "phonenumber",
  "mobile",
  "address",
  "streetaddress",
  "password",
  "passwd",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "auth",
  "secret",
  "ssn",
  "fingerprint",
  "userid",
]);

const FORBIDDEN_PII_SUBSTRINGS = [
  "email",
  "cookie",
  "password",
  "passwd",
  "secret",
  "token",
  "ipaddr",
  "clientip",
  "remoteip",
  "firstname",
  "lastname",
  "fullname",
  "authorization",
] as const;

export type AnalyticsPrimitive = string | number | boolean | null;

export interface AnalyticsConsent {
  analyticsOptIn?: boolean;
  optOut?: boolean;
  doNotTrack?: boolean | string | null;
  globalPrivacyControl?: boolean;
}

export interface AnalyticsEventInput {
  type: FunnelEventType | string;
  sessionId: string;
  timestamp?: string | number;
  properties?: Record<string, unknown>;
}

export interface SanitizedAnalyticsEvent {
  type: FunnelEventType;
  sessionId: string;
  timestamp: string;
  properties: Record<string, AnalyticsPrimitive>;
}

export interface SearchDemandOptions {
  minCount?: number;
  limit?: number;
  onlyZeroResults?: boolean;
}

export interface SearchDemandEntry {
  query: string;
  count: number;
  zeroResultCount: number;
  zeroResultRate: number;
  lastSeenAt: string;
}

export interface NorthStarKpiOptions {
  now?: string | number;
  windowDays?: number;
}

export interface NorthStarKpis {
  windowDays: number;
  weeklyCreators: number;
  totalSessions: number;
  viewedSessions: number;
  editStartedSessions: number;
  exportedSessions: number;
  sharedSessions: number;
  remixedSessions: number;
  slowFrameSessions: number;
  abandonedAfterEditSessions: number;
  slowFrameAbandonedSessions: number;
  normalEditAbandonedSessions: number;
  exportRate: number;
  shareRate: number;
  remixRate: number;
  slowFrameAbandonRate: number;
  normalAbandonRate: number;
  slowEditorAbandonCorrelation: number;
  eventCounts: Record<FunnelEventType, number>;
}

export interface NpsPromptInput {
  now: string | number;
  lastPromptedAt?: string | number | null;
  lastSubmittedAt?: string | number | null;
  exportCount: number;
  dismissed?: boolean;
  optOut?: boolean;
  cooldownDays?: number;
  minExports?: number;
  consent?: AnalyticsConsent | null;
}

export interface NpsPromptDecision {
  show: boolean;
  reason:
    | "eligible"
    | "no_consent"
    | "opted_out"
    | "dismissed"
    | "insufficient_exports"
    | "cooldown_active";
  nextEligibleAt: string | null;
}

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(4));
}

function toTimestampMs(value: string | number | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isDoNotTrackEnabled(value: boolean | string | null | undefined): boolean {
  if (value === true) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "yes" || normalized === "true";
  }
  return false;
}

function normalizeQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

function createEmptyEventCounts(): Record<FunnelEventType, number> {
  return {
    template_viewed: 0,
    edit_started: 0,
    export_completed: 0,
    share_clicked: 0,
    remix_started: 0,
    search_performed: 0,
    editor_slow_frame: 0,
    nps_submitted: 0,
  };
}

/**
 * Returns true if the property key represents PII or credential material that
 * must be stripped from analytics events.
 */
export function isPiiKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return true;
  if (FORBIDDEN_PII_KEYS.has(normalized)) return true;
  return FORBIDDEN_PII_SUBSTRINGS.some((fragment) => normalized.includes(fragment));
}

/**
 * Consent-mode gate (default-off):
 * Records analytics events only when the user has explicitly opted in and has
 * not enabled opt-out, Do-Not-Track, or Global Privacy Control.
 */
export function shouldRecordEvent(consent?: AnalyticsConsent | null): boolean {
  if (!consent) return false;
  if (consent.optOut === true) return false;
  if (isDoNotTrackEnabled(consent.doNotTrack)) return false;
  if (consent.globalPrivacyControl === true) return false;
  return consent.analyticsOptIn === true;
}

/**
 * Validates an event against the canonical funnel taxonomy and strips all PII
 * keys and non-primitive property values. Returns `null` for unknown event
 * types or missing anonymous session identifiers.
 */
export function sanitizeAnalyticsEvent(
  input: AnalyticsEventInput
): SanitizedAnalyticsEvent | null {
  if (!input || typeof input !== "object") return null;
  if (typeof input.type !== "string" || !FUNNEL_EVENT_SET.has(input.type)) {
    return null;
  }

  const sessionId =
    typeof input.sessionId === "string"
      ? input.sessionId.trim().slice(0, MAX_SESSION_ID_LENGTH)
      : "";
  if (!sessionId) return null;

  const tsMs = toTimestampMs(input.timestamp);
  const timestamp =
    tsMs !== null ? new Date(tsMs).toISOString() : new Date().toISOString();

  const properties: Record<string, AnalyticsPrimitive> = {};
  if (input.properties && typeof input.properties === "object" && !Array.isArray(input.properties)) {
    for (const [key, value] of Object.entries(input.properties)) {
      if (isPiiKey(key)) continue;
      if (value === null) {
        properties[key] = null;
      } else if (typeof value === "boolean") {
        properties[key] = value;
      } else if (typeof value === "number") {
        if (Number.isFinite(value)) {
          properties[key] = value;
        }
      } else if (typeof value === "string") {
        properties[key] = value.trim().slice(0, MAX_STRING_PROPERTY_LENGTH);
      }
      // Drop nested objects, arrays, functions, symbols, and undefined to
      // prevent accidental PII smuggling.
    }
  }

  return {
    type: input.type as FunnelEventType,
    sessionId,
    timestamp,
    properties,
  };
}

/**
 * Aggregates `search_performed` events to rank top missing (zero-result)
 * queries for the template backlog.
 */
export function aggregateSearchDemand(
  events: ReadonlyArray<SanitizedAnalyticsEvent>,
  options?: SearchDemandOptions
): SearchDemandEntry[] {
  const onlyZeroResults = options?.onlyZeroResults ?? true;
  const minCount =
    typeof options?.minCount === "number" && options.minCount > 0
      ? options.minCount
      : 1;

  const buckets = new Map<
    string,
    {
      count: number;
      zeroResultCount: number;
      lastSeenMs: number;
      lastSeenAt: string;
    }
  >();

  for (const event of events) {
    if (event.type !== "search_performed") continue;
    const query = normalizeQuery(event.properties.query);
    if (!query) continue;

    const rawResultCount = event.properties.resultCount;
    const rawHasResults = event.properties.hasResults;
    const isZeroResult =
      rawResultCount === 0 ||
      rawHasResults === false ||
      (typeof rawResultCount === "number" && rawResultCount <= 0);

    const eventMs = toTimestampMs(event.timestamp) ?? 0;
    const existing = buckets.get(query);
    if (existing) {
      existing.count += 1;
      if (isZeroResult) existing.zeroResultCount += 1;
      if (eventMs >= existing.lastSeenMs) {
        existing.lastSeenMs = eventMs;
        existing.lastSeenAt = event.timestamp;
      }
    } else {
      buckets.set(query, {
        count: 1,
        zeroResultCount: isZeroResult ? 1 : 0,
        lastSeenMs: eventMs,
        lastSeenAt: event.timestamp,
      });
    }
  }

  const ranked = Array.from(buckets.entries())
    .map(([query, agg]) => ({
      query,
      count: agg.count,
      zeroResultCount: agg.zeroResultCount,
      zeroResultRate: agg.count > 0 ? round4(agg.zeroResultCount / agg.count) : 0,
      lastSeenAt: agg.lastSeenAt,
    }))
    .filter((entry) => entry.count >= minCount)
    .filter((entry) => (!onlyZeroResults ? true : entry.zeroResultCount > 0))
    .sort((a, b) => {
      if (b.zeroResultCount !== a.zeroResultCount) {
        return b.zeroResultCount - a.zeroResultCount;
      }
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.query.localeCompare(b.query);
    });

  if (typeof options?.limit === "number" && options.limit >= 0) {
    return ranked.slice(0, options.limit);
  }
  return ranked;
}

/**
 * Computes north-star and funnel KPIs across a window of sanitized events:
 * - `weeklyCreators`: unique sessions that completed an export.
 * - `exportRate`: exported sessions / edit-started sessions.
 * - `shareRate`: shared sessions / exported sessions.
 * - `remixRate`: remixed sessions / template-viewed sessions.
 * - `slowEditorAbandonCorrelation`: risk difference between abandon rate on
 *   sessions experiencing `editor_slow_frame` and normal edit sessions
 *   (bounded in `[-1, 1]`).
 */
export function computeNorthStarKpis(
  events: ReadonlyArray<SanitizedAnalyticsEvent>,
  options?: NorthStarKpiOptions
): NorthStarKpis {
  const windowDays =
    typeof options?.windowDays === "number" && options.windowDays > 0
      ? options.windowDays
      : DEFAULT_KPI_WINDOW_DAYS;
  const nowMs = options?.now !== undefined ? toTimestampMs(options.now) : null;
  const cutoffMs = nowMs !== null ? nowMs - windowDays * MS_PER_DAY : null;

  const eventCounts = createEmptyEventCounts();
  const totalSessions = new Set<string>();
  const viewedSessions = new Set<string>();
  const editStartedSessions = new Set<string>();
  const exportedSessions = new Set<string>();
  const sharedSessions = new Set<string>();
  const remixedSessions = new Set<string>();
  const slowFrameSessions = new Set<string>();

  for (const event of events) {
    if (cutoffMs !== null && nowMs !== null) {
      const tsMs = toTimestampMs(event.timestamp);
      if (tsMs === null || tsMs < cutoffMs || tsMs > nowMs) continue;
    }

    totalSessions.add(event.sessionId);
    eventCounts[event.type] += 1;

    switch (event.type) {
      case "template_viewed":
        viewedSessions.add(event.sessionId);
        break;
      case "edit_started":
        editStartedSessions.add(event.sessionId);
        break;
      case "export_completed":
        exportedSessions.add(event.sessionId);
        break;
      case "share_clicked":
        sharedSessions.add(event.sessionId);
        break;
      case "remix_started":
        remixedSessions.add(event.sessionId);
        break;
      case "editor_slow_frame":
        slowFrameSessions.add(event.sessionId);
        break;
      case "search_performed":
      case "nps_submitted":
        break;
    }
  }

  let abandonedAfterEditSessions = 0;
  let slowEditSessions = 0;
  let slowFrameAbandonedSessions = 0;
  let normalEditSessions = 0;
  let normalEditAbandonedSessions = 0;

  for (const sessionId of editStartedSessions) {
    const exported = exportedSessions.has(sessionId);
    const hasSlowFrame = slowFrameSessions.has(sessionId);

    if (!exported) {
      abandonedAfterEditSessions += 1;
    }
    if (hasSlowFrame) {
      slowEditSessions += 1;
      if (!exported) slowFrameAbandonedSessions += 1;
    } else {
      normalEditSessions += 1;
      if (!exported) normalEditAbandonedSessions += 1;
    }
  }

  const exportRate =
    editStartedSessions.size > 0
      ? round4(exportedSessions.size / editStartedSessions.size)
      : 0;
  const shareRate =
    exportedSessions.size > 0
      ? round4(sharedSessions.size / exportedSessions.size)
      : 0;
  const remixRate =
    viewedSessions.size > 0
      ? round4(remixedSessions.size / viewedSessions.size)
      : 0;
  const slowFrameAbandonRate =
    slowEditSessions > 0
      ? round4(slowFrameAbandonedSessions / slowEditSessions)
      : 0;
  const normalAbandonRate =
    normalEditSessions > 0
      ? round4(normalEditAbandonedSessions / normalEditSessions)
      : 0;
  const slowEditorAbandonCorrelation = round4(
    slowFrameAbandonRate - normalAbandonRate
  );

  return {
    windowDays,
    weeklyCreators: exportedSessions.size,
    totalSessions: totalSessions.size,
    viewedSessions: viewedSessions.size,
    editStartedSessions: editStartedSessions.size,
    exportedSessions: exportedSessions.size,
    sharedSessions: sharedSessions.size,
    remixedSessions: remixedSessions.size,
    slowFrameSessions: slowFrameSessions.size,
    abandonedAfterEditSessions,
    slowFrameAbandonedSessions,
    normalEditAbandonedSessions,
    exportRate,
    shareRate,
    remixRate,
    slowFrameAbandonRate,
    normalAbandonRate,
    slowEditorAbandonCorrelation,
    eventCounts,
  };
}

/**
 * Evaluates whether the optional NPS / micro-survey prompt may be displayed,
 * enforcing consent, opt-out, dismissal, minimum export engagement, and
 * cooldown window rules.
 */
export function shouldShowNpsPrompt(input: NpsPromptInput): NpsPromptDecision {
  if (input.consent !== undefined && !shouldRecordEvent(input.consent)) {
    return { show: false, reason: "no_consent", nextEligibleAt: null };
  }
  if (input.optOut === true) {
    return { show: false, reason: "opted_out", nextEligibleAt: null };
  }
  if (input.dismissed === true) {
    return { show: false, reason: "dismissed", nextEligibleAt: null };
  }

  const minExports =
    typeof input.minExports === "number" && input.minExports >= 0
      ? input.minExports
      : DEFAULT_NPS_MIN_EXPORTS;
  if (!Number.isFinite(input.exportCount) || input.exportCount < minExports) {
    return { show: false, reason: "insufficient_exports", nextEligibleAt: null };
  }

  const cooldownDays =
    typeof input.cooldownDays === "number" && input.cooldownDays >= 0
      ? input.cooldownDays
      : DEFAULT_NPS_COOLDOWN_DAYS;
  const nowMs = toTimestampMs(input.now) ?? Date.now();
  const promptedMs = toTimestampMs(input.lastPromptedAt);
  const submittedMs = toTimestampMs(input.lastSubmittedAt);

  const lastInteractionMs =
    promptedMs !== null && submittedMs !== null
      ? Math.max(promptedMs, submittedMs)
      : promptedMs ?? submittedMs;

  if (lastInteractionMs !== null) {
    const eligibleAtMs = lastInteractionMs + cooldownDays * MS_PER_DAY;
    if (nowMs < eligibleAtMs) {
      return {
        show: false,
        reason: "cooldown_active",
        nextEligibleAt: new Date(eligibleAtMs).toISOString(),
      };
    }
  }

  return { show: true, reason: "eligible", nextEligibleAt: null };
}
