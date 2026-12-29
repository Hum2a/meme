import { describe, expect, it } from "vitest";
import {
  TRANSPARENCY_REPORT_SCHEMA_VERSION,
  computePercentile,
  generateTransparencyReport,
  renderTransparencyReportMarkdown,
  type TransparencyCsamHashCheckRecord,
} from "./transparency-report";
import type {
  AppealRecord,
  ModerationActionRecord,
  TrustSafetyReport,
} from "./trust-safety";
import type { IllegalContentEscalationCase } from "./social-admin-ops";

function makeReport(overrides: Partial<TrustSafetyReport> & { id: string }): TrustSafetyReport {
  return {
    targetType: "meme",
    targetId: `meme_${overrides.id}`,
    reason: "spam",
    details: "Private report details that must not leak",
    reporterId: "usr_secret_reporter",
    snapshot: {
      capturedAt: "2026-12-01T00:00:00.000Z",
      body: "Sensitive snapshot content",
    },
    priority: "normal",
    slaMinutes: 1440,
    slaDueAt: "2026-12-02T00:00:00.000Z",
    escalated: false,
    escalationReasons: [],
    status: "actioned",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function makeAction(
  overrides: Partial<ModerationActionRecord> & { id: string }
): ModerationActionRecord {
  return {
    targetType: "meme",
    targetId: `meme_${overrides.id}`,
    action: "remove",
    moderatorId: "mod_private_id",
    moderatorRole: "moderator",
    reason: "spam",
    status: "active",
    createdAt: "2026-12-01T10:30:00.000Z",
    updatedAt: "2026-12-01T10:30:00.000Z",
    ...overrides,
  };
}

function makeAppeal(overrides: Partial<AppealRecord> & { id: string }): AppealRecord {
  return {
    actionId: "act_1",
    originalModeratorId: "mod_alice",
    targetType: "meme",
    targetId: "meme_1",
    appellantId: "usr_secret_appellant",
    statement: "Private appeal statement",
    status: "upheld",
    reviewerId: "mod_bob",
    submittedAt: "2026-12-02T10:00:00.000Z",
    decidedAt: "2026-12-02T12:00:00.000Z",
    updatedAt: "2026-12-02T12:00:00.000Z",
    ...overrides,
  };
}

describe("transparency-report generator (PRJ-5034)", () => {
  const period = {
    start: "2026-12-01T00:00:00.000Z",
    end: "2026-12-31T23:59:59.999Z",
    label: "2026-Q4 December",
  };
  const generatedAt = "2026-12-31T23:59:59.999Z";

  describe("computePercentile", () => {
    it("handles empty, single, and interpolated multi-sample datasets", () => {
      expect(computePercentile([], 50)).toBeNull();
      expect(computePercentile([-5, Number.NaN, Number.POSITIVE_INFINITY], 95)).toBeNull();
      expect(computePercentile([42], 50)).toBe(42);
      expect(computePercentile([42], 95)).toBe(42);

      // Sorted: [10, 20, 30, 40, 100]
      expect(computePercentile([100, 20, 10, 40, 30], 50)).toBe(30);
      // rank = 0.95 * 4 = 3.8 -> 40 + 0.8 * (100 - 40) = 88
      expect(computePercentile([100, 20, 10, 40, 30], 95)).toBe(88);
      // Even count interpolation: [10, 20] -> 15
      expect(computePercentile([20, 10], 50)).toBe(15);
    });

    it("rejects out-of-range percentiles", () => {
      expect(() => computePercentile([1, 2], -1)).toThrow("percentile");
      expect(() => computePercentile([1, 2], 101)).toThrow("percentile");
    });
  });

  describe("generateTransparencyReport", () => {
    it("validates period bounds and generatedAt", () => {
      expect(() =>
        generateTransparencyReport({
          period: { start: "invalid", end: "2026-12-31T00:00:00.000Z" },
          reports: [],
          actions: [],
          appeals: [],
          csamChecks: [],
          csamProviderConfigured: false,
        })
      ).toThrow("valid ISO");

      expect(() =>
        generateTransparencyReport({
          period: {
            start: "2026-12-31T00:00:00.000Z",
            end: "2026-12-01T00:00:00.000Z",
          },
          reports: [],
          actions: [],
          appeals: [],
          csamChecks: [],
          csamProviderConfigured: false,
        })
      ).toThrow("less than or equal");

      expect(() =>
        generateTransparencyReport({
          period,
          generatedAt: "not-a-date",
          reports: [],
          actions: [],
          appeals: [],
          csamChecks: [],
          csamProviderConfigured: false,
        })
      ).toThrow("generatedAt");
    });

    it("aggregates in-period reports, removals, appeals, response times, and SLA breaches with zero PII", () => {
      const reports: TrustSafetyReport[] = [
        makeReport({
          id: "r1",
          reason: "csam",
          priority: "critical",
          slaMinutes: 15,
          escalated: true,
          targetType: "meme",
          status: "actioned",
          createdAt: "2026-12-01T10:00:00.000Z",
        }),
        makeReport({
          id: "r2",
          reason: "harassment",
          priority: "high",
          slaMinutes: 120,
          targetType: "comment",
          status: "actioned",
          createdAt: "2026-12-05T10:00:00.000Z",
        }),
        makeReport({
          id: "r3",
          reason: "spam",
          priority: "normal",
          slaMinutes: 1440,
          targetType: "meme",
          status: "appealed",
          createdAt: "2026-12-10T10:00:00.000Z",
        }),
        makeReport({
          id: "r4",
          reason: "copyright_dmca",
          priority: "high",
          slaMinutes: 120,
          targetType: "meme",
          status: "open",
          createdAt: "2026-12-15T10:00:00.000Z",
        }),
        // Boundary report actioned right after period end (response time still captured)
        makeReport({
          id: "r5",
          reason: "harassment",
          priority: "high",
          slaMinutes: 120,
          targetType: "profile",
          status: "actioned",
          createdAt: "2026-12-31T23:50:00.000Z",
        }),
        // Out of period report (excluded)
        makeReport({
          id: "r_old",
          reason: "spam",
          createdAt: "2026-11-30T23:59:59.000Z",
        }),
      ];

      const actions: ModerationActionRecord[] = [
        // r1: 10 min (SLA compliant <= 15)
        makeAction({
          id: "a1",
          reportId: "r1",
          action: "remove",
          reason: "CSAM",
          createdAt: "2026-12-01T10:10:00.000Z",
        }),
        // r2: 200 min (SLA breach > 120)
        makeAction({
          id: "a2",
          reportId: "r2",
          action: "remove",
          reason: "harassment",
          status: "overturned",
          createdAt: "2026-12-05T13:20:00.000Z",
        }),
        // r3: 30 min (SLA compliant <= 1440)
        makeAction({
          id: "a3",
          reportId: "r3",
          action: "hide",
          reason: "spam",
          createdAt: "2026-12-10T10:30:00.000Z",
        }),
        // Later duplicate action on r1 should not overwrite earliest 10 min response
        makeAction({
          id: "a4",
          reportId: "r1",
          action: "ban",
          reason: "csam",
          createdAt: "2026-12-01T10:45:00.000Z",
        }),
        // Standalone removal without reportId
        makeAction({
          id: "a5",
          action: "remove",
          reason: "harassment",
          createdAt: "2026-12-20T09:00:00.000Z",
        }),
        // Action just after period end linked to r5 (20 min response, excluded from in-period action totals)
        makeAction({
          id: "a6",
          reportId: "r5",
          action: "warn",
          reason: "harassment",
          createdAt: "2026-12-31T00:10:00.000Z".replace("2026-12-31", "2027-01-01"),
        }),
      ];

      const appeals: AppealRecord[] = [
        // Upheld in 60 min
        makeAppeal({
          id: "ap1",
          status: "upheld",
          submittedAt: "2026-12-02T10:00:00.000Z",
          decidedAt: "2026-12-02T11:00:00.000Z",
        }),
        // Overturned in 180 min
        makeAppeal({
          id: "ap2",
          status: "overturned",
          submittedAt: "2026-12-06T10:00:00.000Z",
          decidedAt: "2026-12-06T13:00:00.000Z",
        }),
        // Overturned in 300 min (submitted prior month, decided in Dec)
        makeAppeal({
          id: "ap3",
          status: "overturned",
          submittedAt: "2026-11-30T10:00:00.000Z",
          decidedAt: "2026-11-30T15:00:00.000Z".replace("11-30", "12-01"),
        }),
        // Pending in period
        makeAppeal({
          id: "ap4",
          status: "under_review",
          submittedAt: "2026-12-28T10:00:00.000Z",
          decidedAt: undefined,
        }),
      ];

      const csamChecks: TransparencyCsamHashCheckRecord[] = [
        {
          checkedAt: "2026-12-01T10:05:00.000Z",
          result: {
            status: "match_found",
            action: "quarantine_and_escalate",
            failClosed: false,
            providerName: "verified_feed",
            feedVersion: "v2026.12",
            checkedAt: "2026-12-01T10:05:00.000Z",
            matches: [
              {
                algorithm: "sha256",
                matchedHash: "a".repeat(64),
                feedName: "test-feed",
                severity: "critical",
                confidence: 1,
              },
            ],
          },
        },
        {
          checkedAt: "2026-12-02T10:05:00.000Z",
          result: {
            status: "no_match",
            action: "allow_pending_standard_moderation",
            failClosed: false,
            providerName: "verified_feed",
            feedVersion: "v2026.12",
            checkedAt: "2026-12-02T10:05:00.000Z",
            matches: [],
          },
        },
        {
          checkedAt: "2026-12-03T10:05:00.000Z",
          result: {
            status: "timeout",
            action: "quarantine_pending_verification",
            failClosed: true,
            reason: "timed out",
            providerName: "verified_feed",
            checkedAt: "2026-12-03T10:05:00.000Z",
          },
        },
        {
          checkedAt: "2026-12-04T10:05:00.000Z",
          result: {
            status: "provider_error",
            action: "quarantine_pending_verification",
            failClosed: true,
            reason: "502",
            providerName: "verified_feed",
            checkedAt: "2026-12-04T10:05:00.000Z",
          },
        },
      ];

      const illegalEscalations: IllegalContentEscalationCase[] = [
        {
          id: "esc_1",
          contentId: "meme_1",
          category: "csam",
          status: "reported_to_authority",
          slaMinutes: 15,
          slaDueAt: "2026-12-01T10:20:00.000Z",
          contentPreserved: true,
          publicAccessDisabled: true,
          externalRefId: "NCMEC-TEST-1",
          createdAt: "2026-12-01T10:05:00.000Z",
          updatedAt: "2026-12-01T10:30:00.000Z",
          history: [],
        },
        {
          id: "esc_2",
          contentId: "meme_2",
          category: "csam",
          status: "quarantined",
          slaMinutes: 15,
          slaDueAt: "2026-12-03T10:20:00.000Z",
          contentPreserved: true,
          publicAccessDisabled: true,
          createdAt: "2026-12-03T10:05:00.000Z",
          updatedAt: "2026-12-03T10:05:00.000Z",
          history: [],
        },
      ];

      const report = generateTransparencyReport({
        period,
        generatedAt,
        reports,
        actions,
        appeals,
        csamChecks,
        csamProviderConfigured: true,
        csamProviderName: "verified_feed",
        illegalEscalations,
      });

      expect(report.schemaVersion).toBe(TRANSPARENCY_REPORT_SCHEMA_VERSION);
      expect(report.generatedAt).toBe(generatedAt);
      expect(report.period.label).toBe("2026-Q4 December");

      // Reports summary
      expect(report.reports.totalReceived).toBe(5);
      expect(report.reports.escalatedCount).toBe(1);
      expect(report.reports.pendingCount).toBe(1);
      expect(report.reports.byReason).toEqual({
        csam: 1,
        harassment: 2,
        spam: 1,
        copyright_dmca: 1,
      });
      expect(report.reports.byTargetType).toEqual({
        meme: 3,
        comment: 1,
        profile: 1,
      });

      // Removals summary (in-period actions: a1..a5)
      expect(report.removals.totalActions).toBe(5);
      expect(report.removals.totalRemovals).toBe(3);
      expect(report.removals.overturnedRemovals).toBe(1);
      expect(report.removals.removalsByCategory).toEqual({
        csam: 1,
        harassment: 2,
      });
      expect(report.removals.actionsByType).toEqual({
        remove: 3,
        hide: 1,
        ban: 1,
      });

      // Appeals summary
      expect(report.appeals.totalSubmitted).toBe(3);
      expect(report.appeals.pending).toBe(1);
      expect(report.appeals.totalDecided).toBe(3);
      expect(report.appeals.upheld).toBe(1);
      expect(report.appeals.overturned).toBe(2);
      expect(report.appeals.overturnRate).toBe(0.6667);
      // Decision times: [60, 180, 1740] (ap3 submitted Nov 30 10:00 -> decided Dec 1 15:00 = 29h = 1740m)
      expect(report.appeals.medianDecisionMinutes).toBe(180);
      expect(report.appeals.p95DecisionMinutes).toBe(1584);

      // Response time: [10, 20, 30, 200]
      expect(report.responseTime.sampleCount).toBe(4);
      expect(report.responseTime.minMinutes).toBe(10);
      expect(report.responseTime.medianMinutes).toBe(25);
      expect(report.responseTime.p95Minutes).toBe(174.5);
      expect(report.responseTime.maxMinutes).toBe(200);
      expect(report.responseTime.slaComplianceRate).toBe(0.75);
      expect(report.responseTime.slaBreachCount).toBe(1);

      // CSAM fail-closed degraded status
      expect(report.csam.providerConfigured).toBe(true);
      expect(report.csam.operationalStatus).toBe("fail_closed_degraded");
      expect(report.csam.failClosedActive).toBe(true);
      expect(report.csam.totalChecks).toBe(4);
      expect(report.csam.matchesFound).toBe(1);
      expect(report.csam.noMatches).toBe(1);
      expect(report.csam.failClosedCount).toBe(2);
      expect(report.csam.failClosedRate).toBe(0.5);
      expect(report.csam.failClosedByReason.timeout).toBe(1);
      expect(report.csam.failClosedByReason.provider_error).toBe(1);
      expect(report.csam.quarantinedEscalations).toBe(1);
      expect(report.csam.reportedToAuthorities).toBe(1);

      // Ensure zero PII leaks in JSON or Markdown
      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain("usr_secret_reporter");
      expect(serialized).not.toContain("usr_secret_appellant");
      expect(serialized).not.toContain("mod_private_id");
      expect(serialized).not.toContain("Private report details");
      expect(serialized).not.toContain("Sensitive snapshot content");
      expect(serialized).not.toContain("NCMEC-TEST-1");
    });

    it("reports fail_closed_unconfigured honestly for empty periods with no provider", () => {
      const report = generateTransparencyReport({
        period: {
          start: "2026-12-01T00:00:00.000Z",
          end: "2026-12-31T23:59:59.999Z",
        },
        generatedAt,
        reports: [],
        actions: [],
        appeals: [],
        csamChecks: [
          {
            checkedAt: "2026-12-10T12:00:00.000Z",
            result: {
              status: "provider_unconfigured",
              action: "quarantine_pending_verification",
              failClosed: true,
              reason: "not configured",
              checkedAt: "2026-12-10T12:00:00.000Z",
            },
          },
        ],
        csamProviderConfigured: false,
      });

      expect(report.period.label).toBe("2026-12-01 to 2026-12-31");
      expect(report.csam.operationalStatus).toBe("fail_closed_unconfigured");
      expect(report.csam.failClosedActive).toBe(true);
      expect(report.csam.failClosedByReason.provider_unconfigured).toBe(1);
      expect(report.csam.failClosedRate).toBe(1);
      expect(report.responseTime.medianMinutes).toBeNull();
      expect(report.responseTime.p95Minutes).toBeNull();
      expect(report.appeals.overturnRate).toBeNull();
      expect(report.csam.disclosureNote).toMatch(/never treated as cleared/i);

      const md = renderTransparencyReportMarkdown(report);
      expect(md).toContain("# Transparency Report — 2026-12-01 to 2026-12-31");
      expect(md).toContain("`fail_closed_unconfigured`");
      expect(md).toContain("N/A");
      expect(md).toContain("_No reports received in this period._");
      expect(md).toContain("_No removals recorded in this period._");
    });

    it("reports active_configured when provider runs cleanly without fail-closed events", () => {
      const report = generateTransparencyReport({
        period,
        generatedAt,
        reports: [],
        actions: [],
        appeals: [],
        csamChecks: [
          {
            checkedAt: "2026-12-10T12:00:00.000Z",
            result: {
              status: "no_match",
              action: "allow_pending_standard_moderation",
              failClosed: false,
              providerName: "approved_feed",
              feedVersion: "2026.12.10",
              checkedAt: "2026-12-10T12:00:00.000Z",
              matches: [],
            },
          },
        ],
        csamProviderConfigured: true,
        csamProviderName: "approved_feed",
      });

      expect(report.csam.operationalStatus).toBe("active_configured");
      expect(report.csam.failClosedActive).toBe(false);
      expect(report.csam.failClosedCount).toBe(0);
      expect(report.csam.failClosedRate).toBe(0);
      expect(report.csam.noMatches).toBe(1);

      const md = renderTransparencyReportMarkdown(report);
      expect(md).toContain("Yes (approved_feed)");
      expect(md).toContain("`active_configured`");
      expect(md).toContain("Fail-closed active:** No");
    });
  });
});
