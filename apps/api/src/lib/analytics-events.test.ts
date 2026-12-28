import { describe, expect, it } from "vitest";
import {
  DEFAULT_KPI_WINDOW_DAYS,
  DEFAULT_NPS_COOLDOWN_DAYS,
  DEFAULT_NPS_MIN_EXPORTS,
  FORBIDDEN_PII_KEYS,
  FUNNEL_EVENT_TYPES,
  aggregateSearchDemand,
  computeNorthStarKpis,
  isPiiKey,
  sanitizeAnalyticsEvent,
  shouldRecordEvent,
  shouldShowNpsPrompt,
  type SanitizedAnalyticsEvent,
} from "./analytics-events";

describe("analytics-events (PRJ-5166, PRJ-5167, PRJ-5168, PRJ-5169, PRJ-5171, PRJ-5173)", () => {
  describe("shouldRecordEvent (consent-mode gate)", () => {
    it("defaults to false when consent is missing or not opted in", () => {
      expect(shouldRecordEvent()).toBe(false);
      expect(shouldRecordEvent(null)).toBe(false);
      expect(shouldRecordEvent({})).toBe(false);
      expect(shouldRecordEvent({ analyticsOptIn: false })).toBe(false);
    });

    it("returns true only when explicitly opted in with no privacy signals", () => {
      expect(shouldRecordEvent({ analyticsOptIn: true })).toBe(true);
      expect(
        shouldRecordEvent({
          analyticsOptIn: true,
          optOut: false,
          doNotTrack: "0",
          globalPrivacyControl: false,
        })
      ).toBe(true);
    });

    it("respects optOut, Do-Not-Track, and Global Privacy Control", () => {
      expect(shouldRecordEvent({ analyticsOptIn: true, optOut: true })).toBe(false);
      expect(shouldRecordEvent({ analyticsOptIn: true, doNotTrack: true })).toBe(false);
      expect(shouldRecordEvent({ analyticsOptIn: true, doNotTrack: "1" })).toBe(false);
      expect(shouldRecordEvent({ analyticsOptIn: true, doNotTrack: "yes" })).toBe(false);
      expect(
        shouldRecordEvent({ analyticsOptIn: true, globalPrivacyControl: true })
      ).toBe(false);
    });
  });

  describe("event taxonomy & sanitizeAnalyticsEvent", () => {
    it("exposes all required funnel event types", () => {
      expect(FUNNEL_EVENT_TYPES).toEqual([
        "template_viewed",
        "edit_started",
        "export_completed",
        "share_clicked",
        "remix_started",
        "search_performed",
        "editor_slow_frame",
        "nps_submitted",
      ]);
      expect(FORBIDDEN_PII_KEYS.has("email")).toBe(true);
      expect(FORBIDDEN_PII_KEYS.has("ip")).toBe(true);
      expect(FORBIDDEN_PII_KEYS.has("name")).toBe(true);
      expect(FORBIDDEN_PII_KEYS.has("cookie")).toBe(true);
    });

    it("detects PII keys across casing and separator variants", () => {
      expect(isPiiKey("email")).toBe(true);
      expect(isPiiKey("user_email")).toBe(true);
      expect(isPiiKey("IP")).toBe(true);
      expect(isPiiKey("ip_address")).toBe(true);
      expect(isPiiKey("firstName")).toBe(true);
      expect(isPiiKey("name")).toBe(true);
      expect(isPiiKey("Set-Cookie")).toBe(true);
      expect(isPiiKey("cookie")).toBe(true);
      expect(isPiiKey("authToken")).toBe(true);
      expect(isPiiKey("templateId")).toBe(false);
      expect(isPiiKey("resultCount")).toBe(false);
      expect(isPiiKey("query")).toBe(false);
    });

    it("rejects unknown event types and empty sessionIds", () => {
      expect(
        sanitizeAnalyticsEvent({ type: "unknown_event", sessionId: "sess-1" })
      ).toBeNull();
      expect(
        sanitizeAnalyticsEvent({ type: "template_viewed", sessionId: "   " })
      ).toBeNull();
    });

    it("strips PII keys and non-primitive values while keeping safe properties", () => {
      const sanitized = sanitizeAnalyticsEvent({
        type: "export_completed",
        sessionId: "  anon-sess-42  ",
        timestamp: "2026-12-20T12:00:00.000Z",
        properties: {
          templateId: "drake",
          format: "png",
          durationMs: 412,
          isRemix: true,
          note: null,
          email: "user@example.com",
          ip: "203.0.113.10",
          ip_address: "203.0.113.10",
          name: "Alice",
          cookie: "sid=abc",
          nested: { leak: "nope" },
          arr: [1, 2, 3],
          badNum: Number.NaN,
          undef: undefined,
        },
      });

      expect(sanitized).toEqual({
        type: "export_completed",
        sessionId: "anon-sess-42",
        timestamp: "2026-12-20T12:00:00.000Z",
        properties: {
          templateId: "drake",
          format: "png",
          durationMs: 412,
          isRemix: true,
          note: null,
        },
      });
    });

    it("normalizes numeric timestamps and truncates overly long strings", () => {
      const longQuery = "a".repeat(250);
      const sanitized = sanitizeAnalyticsEvent({
        type: "search_performed",
        sessionId: "s-1",
        timestamp: Date.UTC(2026, 11, 21, 8, 30, 0),
        properties: { query: longQuery, resultCount: 0 },
      });

      expect(sanitized?.timestamp).toBe("2026-12-21T08:30:00.000Z");
      expect(typeof sanitized?.properties.query).toBe("string");
      expect((sanitized?.properties.query as string).length).toBe(200);
    });
  });

  describe("aggregateSearchDemand", () => {
    const events: SanitizedAnalyticsEvent[] = [
      {
        type: "search_performed",
        sessionId: "s1",
        timestamp: "2026-12-20T10:00:00.000Z",
        properties: { query: "  Distracted   Cat ", resultCount: 0 },
      },
      {
        type: "search_performed",
        sessionId: "s2",
        timestamp: "2026-12-21T10:00:00.000Z",
        properties: { query: "distracted cat", resultCount: 0 },
      },
      {
        type: "search_performed",
        sessionId: "s3",
        timestamp: "2026-12-22T10:00:00.000Z",
        properties: { query: "distracted cat", resultCount: 2 },
      },
      {
        type: "search_performed",
        sessionId: "s4",
        timestamp: "2026-12-22T11:00:00.000Z",
        properties: { query: "frog coffee", hasResults: false },
      },
      {
        type: "search_performed",
        sessionId: "s5",
        timestamp: "2026-12-22T12:00:00.000Z",
        properties: { query: "drake", resultCount: 5 },
      },
      {
        type: "template_viewed",
        sessionId: "s5",
        timestamp: "2026-12-22T12:01:00.000Z",
        properties: { templateId: "drake" },
      },
    ];

    it("ranks normalized zero-result queries descending by zeroResultCount", () => {
      const demand = aggregateSearchDemand(events);
      expect(demand).toEqual([
        {
          query: "distracted cat",
          count: 3,
          zeroResultCount: 2,
          zeroResultRate: 0.6667,
          lastSeenAt: "2026-12-22T10:00:00.000Z",
        },
        {
          query: "frog coffee",
          count: 1,
          zeroResultCount: 1,
          zeroResultRate: 1,
          lastSeenAt: "2026-12-22T11:00:00.000Z",
        },
      ]);
    });

    it("supports onlyZeroResults=false, minCount, and limit", () => {
      expect(aggregateSearchDemand(events, { onlyZeroResults: false })).toHaveLength(3);
      expect(aggregateSearchDemand(events, { minCount: 2 })).toHaveLength(1);
      expect(aggregateSearchDemand(events, { limit: 1 })).toHaveLength(1);
      expect(aggregateSearchDemand(events, { limit: 1 })[0].query).toBe(
        "distracted cat"
      );
    });
  });

  describe("computeNorthStarKpis", () => {
    const base = "2026-12-28T12:00:00.000Z";
    const mk = (
      type: SanitizedAnalyticsEvent["type"],
      sessionId: string,
      timestamp = "2026-12-26T12:00:00.000Z"
    ): SanitizedAnalyticsEvent => ({
      type,
      sessionId,
      timestamp,
      properties: {},
    });

    it("computes weekly creators, rates, and slow-editor abandon correlation", () => {
      const events: SanitizedAnalyticsEvent[] = [
        // s1: full happy path + remix
        mk("template_viewed", "s1"),
        mk("edit_started", "s1"),
        mk("export_completed", "s1"),
        mk("share_clicked", "s1"),
        mk("remix_started", "s1"),
        // s2: viewed, edited, exported (normal)
        mk("template_viewed", "s2"),
        mk("edit_started", "s2"),
        mk("export_completed", "s2"),
        // s3: viewed, edited with slow frame, abandoned
        mk("template_viewed", "s3"),
        mk("edit_started", "s3"),
        mk("editor_slow_frame", "s3"),
        // s4: viewed, edited with slow frame, abandoned
        mk("template_viewed", "s4"),
        mk("edit_started", "s4"),
        mk("editor_slow_frame", "s4"),
        // Outside 7-day window — must be ignored
        mk("export_completed", "old-session", "2026-12-10T12:00:00.000Z"),
      ];

      const kpis = computeNorthStarKpis(events, { now: base });
      expect(kpis.windowDays).toBe(DEFAULT_KPI_WINDOW_DAYS);
      expect(kpis.weeklyCreators).toBe(2);
      expect(kpis.totalSessions).toBe(4);
      expect(kpis.viewedSessions).toBe(4);
      expect(kpis.editStartedSessions).toBe(4);
      expect(kpis.exportedSessions).toBe(2);
      expect(kpis.sharedSessions).toBe(1);
      expect(kpis.remixedSessions).toBe(1);
      expect(kpis.slowFrameSessions).toBe(2);
      expect(kpis.abandonedAfterEditSessions).toBe(2);
      expect(kpis.slowFrameAbandonedSessions).toBe(2);
      expect(kpis.normalEditAbandonedSessions).toBe(0);
      expect(kpis.exportRate).toBe(0.5);
      expect(kpis.shareRate).toBe(0.5);
      expect(kpis.remixRate).toBe(0.25);
      expect(kpis.slowFrameAbandonRate).toBe(1);
      expect(kpis.normalAbandonRate).toBe(0);
      expect(kpis.slowEditorAbandonCorrelation).toBe(1);
      expect(kpis.eventCounts.export_completed).toBe(2);
      expect(kpis.eventCounts.editor_slow_frame).toBe(2);
    });

    it("returns zeroes cleanly for empty event streams", () => {
      const kpis = computeNorthStarKpis([]);
      expect(kpis.weeklyCreators).toBe(0);
      expect(kpis.exportRate).toBe(0);
      expect(kpis.shareRate).toBe(0);
      expect(kpis.remixRate).toBe(0);
      expect(kpis.slowEditorAbandonCorrelation).toBe(0);
    });
  });

  describe("shouldShowNpsPrompt", () => {
    const now = "2026-12-28T12:00:00.000Z";

    it("uses expected defaults", () => {
      expect(DEFAULT_NPS_COOLDOWN_DAYS).toBe(30);
      expect(DEFAULT_NPS_MIN_EXPORTS).toBe(1);
    });

    it("shows when eligible and outside cooldown", () => {
      expect(
        shouldShowNpsPrompt({
          now,
          exportCount: 2,
          lastPromptedAt: "2026-11-20T12:00:00.000Z",
          consent: { analyticsOptIn: true },
        })
      ).toEqual({ show: true, reason: "eligible", nextEligibleAt: null });
    });

    it("suppresses during active cooldown based on latest prompt or submission", () => {
      const decision = shouldShowNpsPrompt({
        now,
        exportCount: 5,
        lastPromptedAt: "2026-11-01T12:00:00.000Z",
        lastSubmittedAt: "2026-12-10T12:00:00.000Z",
      });
      expect(decision.show).toBe(false);
      expect(decision.reason).toBe("cooldown_active");
      expect(decision.nextEligibleAt).toBe("2027-01-09T12:00:00.000Z");
    });

    it("blocks when consent is missing, opted out, dismissed, or below minExports", () => {
      expect(
        shouldShowNpsPrompt({ now, exportCount: 3, consent: { doNotTrack: "1" } })
          .reason
      ).toBe("no_consent");
      expect(
        shouldShowNpsPrompt({ now, exportCount: 3, optOut: true }).reason
      ).toBe("opted_out");
      expect(
        shouldShowNpsPrompt({ now, exportCount: 3, dismissed: true }).reason
      ).toBe("dismissed");
      expect(shouldShowNpsPrompt({ now, exportCount: 0 }).reason).toBe(
        "insufficient_exports"
      );
    });
  });
});
