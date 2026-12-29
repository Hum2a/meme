import { describe, expect, it } from "vitest";
import {
  AdminContentManager,
  AdminPlatformConfigManager,
  AdminUserManager,
  COPYRIGHT_STRIKE_LIMIT,
  CopyrightTakedownStore,
  DEFAULT_LEADERBOARD_WEIGHTS,
  DEFAULT_TRENDING_WEIGHTS,
  IllegalContentEscalationStore,
  KILL_SWITCH_NAMES,
  LEADERBOARD_PERIODS,
  addBusinessDaysMs,
  aggregateCreatorLeaderboard,
  buildAdminDashboardOverview,
  buildEmailDigest,
  buildOneClickUnsubscribeHeaders,
  buildPollingFallbackDescriptor,
  calculateFunnelConversions,
  calculateRetentionCohorts,
  calculateShareConversionCohorts,
  computeBadgeStreamRetryDelay,
  createSseBadgeStreamHeaders,
  createUnconfiguredCsamProvider,
  evaluateCsamHashCheck,
  evaluatePushPermissionGate,
  formatBadgeUpdateSseEvent,
  formatSseComment,
  formatSseEvent,
  generateUnsubscribeToken,
  standingForStrikeCount,
  verifyUnsubscribeToken,
  type AdminContentRecord,
  type AdminUserRecord,
  type CsamHashMatchingProvider,
} from "./social-admin-ops";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

describe("social-admin-ops (slice-g)", () => {
  const fixedNow = Date.UTC(2026, 11, 29, 12, 0, 0);

  // -------------------------------------------------------------------------
  // 1. Creator Leaderboard Aggregator (PRJ-4928)
  // -------------------------------------------------------------------------
  describe("aggregateCreatorLeaderboard (PRJ-4928)", () => {
    const events = [
      {
        creatorId: "u_alice",
        displayName: "Alice",
        handle: "@alice",
        avatarUrl: "https://example.com/alice.png",
        verified: true,
        timestampMs: fixedNow - 2 * DAY_MS,
        memesCreated: 2,
        likesReceived: 10,
        remixesReceived: 1,
        commentsReceived: 2,
        sharesReceived: 1,
        viewsReceived: 100,
      },
      {
        creatorId: "u_bob",
        displayName: "Bob",
        handle: "@bob",
        timestampMs: fixedNow - 15 * DAY_MS,
        memesCreated: 5,
        likesReceived: 50,
        remixesReceived: 4,
      },
      {
        creatorId: "u_carol",
        displayName: "Carol",
        handle: "@carol",
        avatarUrl: "javascript:alert(1)",
        timestampMs: fixedNow - 60 * DAY_MS,
        memesCreated: 10,
        likesReceived: 100,
      },
      {
        creatorId: "u_alice",
        displayName: "Alice Updated",
        timestampMs: fixedNow - 1 * DAY_MS,
        likesReceived: 5,
      },
      {
        creatorId: "u_future",
        timestampMs: fixedNow + DAY_MS,
        memesCreated: 999,
      },
    ];

    it("supports weekly, monthly, and all-time windows", () => {
      expect(LEADERBOARD_PERIODS).toEqual(["weekly", "monthly", "all-time"]);

      const weekly = aggregateCreatorLeaderboard(events, {
        period: "weekly",
        nowMs: fixedNow,
      });
      expect(weekly.windowStartMs).toBe(fixedNow - 7 * DAY_MS);
      expect(weekly.totalCreators).toBe(1);
      expect(weekly.entries[0].creatorId).toBe("u_alice");
      expect(weekly.entries[0].rank).toBe(1);
      expect(weekly.entries[0].displayName).toBe("Alice Updated");
      expect(weekly.entries[0].likesReceived).toBe(15);
      const expectedAliceScore =
        2 * DEFAULT_LEADERBOARD_WEIGHTS.memesCreated +
        15 * DEFAULT_LEADERBOARD_WEIGHTS.likesReceived +
        1 * DEFAULT_LEADERBOARD_WEIGHTS.remixesReceived +
        2 * DEFAULT_LEADERBOARD_WEIGHTS.commentsReceived +
        1 * DEFAULT_LEADERBOARD_WEIGHTS.sharesReceived +
        100 * DEFAULT_LEADERBOARD_WEIGHTS.viewsReceived;
      expect(weekly.entries[0].score).toBe(expectedAliceScore);

      const monthly = aggregateCreatorLeaderboard(events, {
        period: "monthly",
        nowMs: fixedNow,
      });
      expect(monthly.totalCreators).toBe(2);
      expect(monthly.entries.map((e) => e.creatorId)).toEqual(["u_bob", "u_alice"]);

      const allTime = aggregateCreatorLeaderboard(events, {
        period: "all-time",
        nowMs: fixedNow,
      });
      expect(allTime.windowStartMs).toBeNull();
      expect(allTime.totalCreators).toBe(3);
      expect(allTime.entries.map((e) => e.creatorId)).toEqual(["u_carol", "u_bob", "u_alice"]);
      // Rejects unsafe avatarUrl protocols
      expect(allTime.entries[0].avatarUrl).toBeUndefined();
    });

    it("respects exclusions, minScore, limit, custom weights, and deterministic tie-breaking", () => {
      const tied = [
        { creatorId: "u_b", timestampMs: fixedNow - 1000, memesCreated: 1 },
        { creatorId: "u_a", timestampMs: fixedNow - 1000, memesCreated: 1 },
        { creatorId: "u_c", timestampMs: fixedNow - 1000, memesCreated: 1 },
      ];
      const result = aggregateCreatorLeaderboard(tied, {
        period: "weekly",
        nowMs: fixedNow,
        excludeCreatorIds: ["u_a"],
        limit: 1,
        weights: { memesCreated: 20 },
      });
      expect(result.totalCreators).toBe(2);
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].creatorId).toBe("u_b");
      expect(result.entries[0].score).toBe(20);

      const filteredOut = aggregateCreatorLeaderboard(tied, {
        period: "weekly",
        nowMs: fixedNow,
        minScore: 999,
      });
      expect(filteredOut.totalCreators).toBe(0);
      expect(filteredOut.entries).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Email Digest & HMAC Unsubscribe Tokens (PRJ-4933)
  // -------------------------------------------------------------------------
  describe("email digest & HMAC unsubscribe tokens (PRJ-4933)", () => {
    const testSecret = "unit-test-hmac-secret-value-not-for-prod-1234";

    it("generates and verifies HMAC-signed unsubscribe tokens", async () => {
      const token = await generateUnsubscribeToken({
        userId: "user_42",
        scope: "likes",
        secret: testSecret,
        ttlSeconds: 3600,
        nowMs: fixedNow,
      });

      const ok = await verifyUnsubscribeToken(token, testSecret, {
        nowMs: fixedNow + 1000,
        expectedUserId: "user_42",
        expectedScope: "likes",
      });
      expect(ok.valid).toBe(true);
      if (ok.valid) {
        expect(ok.payload.sub).toBe("user_42");
        expect(ok.payload.scope).toBe("likes");
      }

      // Wrong secret fails with invalid_signature
      const wrongSecret = await verifyUnsubscribeToken(
        token,
        "another-different-hmac-secret-value-5678",
        { nowMs: fixedNow }
      );
      expect(wrongSecret).toEqual({ valid: false, reason: "invalid_signature" });

      // Tampered payload fails
      const [payload, sig] = token.split(".");
      const tampered = `${payload.slice(0, -1)}${payload.endsWith("A") ? "B" : "A"}.${sig}`;
      const tamperedRes = await verifyUnsubscribeToken(tampered, testSecret, {
        nowMs: fixedNow,
      });
      expect(tamperedRes.valid).toBe(false);

      // Expired token fails
      const expired = await verifyUnsubscribeToken(token, testSecret, {
        nowMs: fixedNow + 3601 * 1000,
      });
      expect(expired).toEqual({ valid: false, reason: "expired" });

      // Scope mismatch and user mismatch
      const scopeMismatch = await verifyUnsubscribeToken(token, testSecret, {
        nowMs: fixedNow,
        expectedScope: "comments",
      });
      expect(scopeMismatch).toEqual({ valid: false, reason: "scope_mismatch" });

      const userMismatch = await verifyUnsubscribeToken(token, testSecret, {
        nowMs: fixedNow,
        expectedUserId: "other_user",
      });
      expect(userMismatch).toEqual({ valid: false, reason: "user_mismatch" });

      // 'all' scope satisfies specific expectedScope
      const allToken = await generateUnsubscribeToken({
        userId: "user_42",
        scope: "all",
        secret: testSecret,
        nowMs: fixedNow,
      });
      const allOk = await verifyUnsubscribeToken(allToken, testSecret, {
        nowMs: fixedNow,
        expectedScope: "remixes",
      });
      expect(allOk.valid).toBe(true);
    });

    it("rejects weak/empty secrets and malformed tokens", async () => {
      await expect(
        generateUnsubscribeToken({ userId: "u1", scope: "all", secret: "" })
      ).rejects.toThrow(/at least 16/i);
      await expect(
        generateUnsubscribeToken({ userId: "u1", scope: "all", secret: "too-short" })
      ).rejects.toThrow(/at least 16/i);

      expect(await verifyUnsubscribeToken("not-a-token", testSecret)).toEqual({
        valid: false,
        reason: "malformed",
      });
      expect(await verifyUnsubscribeToken("a.b.c", testSecret)).toEqual({
        valid: false,
        reason: "malformed",
      });
    });

    it("builds escaped email digests with RFC 8058 one-click headers", () => {
      const headers = buildOneClickUnsubscribeHeaders(
        "https://meme.example/api/unsubscribe?token=abc"
      );
      expect(headers["List-Unsubscribe"]).toBe(
        "<https://meme.example/api/unsubscribe?token=abc>"
      );
      expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(() => buildOneClickUnsubscribeHeaders("javascript:alert(1)")).toThrow();

      const digest = buildEmailDigest({
        recipientId: "u_1",
        recipientEmail: "alice@example.com",
        recipientName: "<Alice>",
        frequency: "weekly",
        unsubscribeUrl: "https://meme.example/unsubscribe?t=xyz",
        nowMs: fixedNow,
        maxItemsPerCategory: 1,
        unsubscribedCategories: ["system"],
        items: [
          {
            id: "i1",
            category: "likes",
            title: "<b>Meme 1</b>",
            summary: "10 likes",
            actorName: "Bob",
            targetUrl: "https://meme.example/m/1",
            timestampMs: fixedNow - 1000,
          },
          {
            id: "i2",
            category: "likes",
            title: "Meme 2",
            summary: "5 likes",
            targetUrl: "javascript:evil()",
            timestampMs: fixedNow - 2000,
          },
          {
            id: "i3",
            category: "system",
            title: "Ignored system note",
            summary: "Muted",
            timestampMs: fixedNow - 500,
          },
        ],
      });

      expect(digest.shouldSend).toBe(true);
      expect(digest.totalItems).toBe(2);
      expect(digest.sections).toHaveLength(1);
      expect(digest.sections[0].count).toBe(2);
      expect(digest.sections[0].items).toHaveLength(1);
      expect(digest.htmlBody).toContain("&lt;Alice&gt;");
      expect(digest.htmlBody).toContain("&lt;b&gt;Meme 1&lt;/b&gt;");
      expect(digest.htmlBody).toContain("...and 1 more");
      expect(digest.htmlBody).not.toContain("javascript:");
      expect(digest.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

      const unsub = buildEmailDigest({
        recipientId: "u_1",
        recipientEmail: "alice@example.com",
        frequency: "daily",
        unsubscribedAll: true,
        items: [{ id: "i1", category: "likes", title: "X", summary: "Y", timestampMs: fixedNow }],
      });
      expect(unsub.shouldSend).toBe(false);
      expect(unsub.reason).toBe("unsubscribed");

      const empty = buildEmailDigest({
        recipientId: "u_1",
        recipientEmail: "alice@example.com",
        frequency: "daily",
        items: [],
      });
      expect(empty.shouldSend).toBe(false);
      expect(empty.reason).toBe("no_activity");
    });
  });

  // -------------------------------------------------------------------------
  // 3. Respectful Web-Push Permission Timing Gate (PRJ-4934)
  // -------------------------------------------------------------------------
  describe("evaluatePushPermissionGate (PRJ-4934)", () => {
    it("blocks prompts on first visit, active composer, denied, or insufficient engagement", () => {
      const base = {
        permissionState: "default" as const,
        meaningfulActionsCompleted: 3,
        sessionsCount: 3,
        timeOnPageMs: 30_000,
        dismissCount: 0,
        nowMs: fixedNow,
      };

      expect(evaluatePushPermissionGate({ ...base, permissionState: "unsupported" }).reason).toBe(
        "unsupported"
      );
      expect(evaluatePushPermissionGate({ ...base, permissionState: "granted" }).reason).toBe(
        "already_granted"
      );
      expect(evaluatePushPermissionGate({ ...base, permissionState: "denied" }).reason).toBe(
        "browser_denied"
      );
      expect(evaluatePushPermissionGate({ ...base, permanentlyOptedOut: true }).reason).toBe(
        "permanently_opted_out"
      );
      expect(evaluatePushPermissionGate({ ...base, dismissCount: 3 }).reason).toBe(
        "max_dismissals_reached"
      );
      expect(evaluatePushPermissionGate({ ...base, inActiveComposer: true }).reason).toBe(
        "active_composer"
      );
      expect(evaluatePushPermissionGate({ ...base, isFirstVisit: true }).reason).toBe(
        "first_visit_hold"
      );
      expect(evaluatePushPermissionGate({ ...base, sessionsCount: 1 }).reason).toBe(
        "insufficient_sessions"
      );
      expect(evaluatePushPermissionGate({ ...base, meaningfulActionsCompleted: 1 }).reason).toBe(
        "insufficient_engagement"
      );
      expect(evaluatePushPermissionGate({ ...base, timeOnPageMs: 5_000 }).reason).toBe(
        "insufficient_time_on_page"
      );
    });

    it("enforces exponential dismissal cooldown and approves eligible soft-ask moments", () => {
      const cooling = evaluatePushPermissionGate({
        permissionState: "default",
        meaningfulActionsCompleted: 5,
        sessionsCount: 5,
        timeOnPageMs: 60_000,
        dismissCount: 2,
        lastDismissedAtMs: fixedNow - 20 * DAY_MS,
        nowMs: fixedNow,
      });
      // Base 14d * 2^(2-1) = 28d cooldown
      expect(cooling.shouldPrompt).toBe(false);
      expect(cooling.reason).toBe("cooldown_active");
      expect(cooling.cooldownMs).toBe(28 * DAY_MS);
      expect(cooling.nextEligibleAtMs).toBe(fixedNow + 8 * DAY_MS);

      const eligible = evaluatePushPermissionGate({
        permissionState: "default",
        meaningfulActionsCompleted: 0,
        sessionsCount: 2,
        timeOnPageMs: 1_000,
        dismissCount: 1,
        lastDismissedAtMs: fixedNow - 15 * DAY_MS,
        justCompletedExportOrPublish: true,
        nowMs: fixedNow,
      });
      expect(eligible.shouldPrompt).toBe(true);
      expect(eligible.reason).toBe("eligible");
      expect(eligible.recommendedStrategy).toBe("soft_ask");
    });
  });

  // -------------------------------------------------------------------------
  // 4. SSE Badge Update Stream & Polling Fallback (PRJ-4936)
  // -------------------------------------------------------------------------
  describe("SSE badge stream & polling fallback (PRJ-4936)", () => {
    it("formats SSE headers, events, heartbeats, and strips control chars", () => {
      const headers = createSseBadgeStreamHeaders();
      expect(headers["Content-Type"]).toContain("text/event-stream");
      expect(headers["X-Accel-Buffering"]).toBe("no");

      const frame = formatSseEvent({
        id: "42\r\ninjected",
        event: "badge\nupdate",
        retryMs: 5000,
        data: "line1\nline2",
      });
      expect(frame).toBe("id: 42injected\nevent: badgeupdate\nretry: 5000\ndata: line1\ndata: line2\n\n");

      expect(formatSseComment("keep-alive\nnow")).toBe(": keep-alivenow\n\n");

      const badge = formatBadgeUpdateSseEvent(
        {
          unreadNotifications: 4.9,
          unreadMessages: -2,
          pendingModeration: 3,
          updatedAt: "2026-12-29T12:00:00.000Z",
          version: 7,
        },
        { id: "v7" }
      );
      expect(badge).toContain("id: v7\n");
      expect(badge).toContain("event: badge_update\n");
      expect(badge).toContain('"unreadNotifications":4');
      expect(badge).toContain('"unreadMessages":0');
      expect(badge).toContain('"pendingModeration":3');
      expect(badge.endsWith("\n\n")).toBe(true);
    });

    it("computes backoff retry delay and polling fallback descriptor", () => {
      expect(computeBadgeStreamRetryDelay(0, 1000, 10000)).toBe(1000);
      expect(computeBadgeStreamRetryDelay(2, 1000, 10000)).toBe(4000);
      expect(computeBadgeStreamRetryDelay(10, 1000, 10000)).toBe(10000);

      const fallback = buildPollingFallbackDescriptor({
        endpoint: "/api/notifications/badges",
        intervalMs: 1000, // clamped to 5000
      });
      expect(fallback.mode).toBe("polling");
      expect(fallback.method).toBe("GET");
      expect(fallback.intervalMs).toBe(5000);
      expect(fallback.eTagHeader).toBe("ETag");
      expect(fallback.ifNoneMatchHeader).toBe("If-None-Match");

      expect(() =>
        buildPollingFallbackDescriptor({ endpoint: "ftp://bad.example/badges" })
      ).toThrow();
    });
  });

  // -------------------------------------------------------------------------
  // 5. Illegal Content Escalation & CSAM Hash-Matching (PRJ-4948)
  // -------------------------------------------------------------------------
  describe("illegal content escalation & fail-closed CSAM provider (PRJ-4948)", () => {
    const validSha256 = "a".repeat(64);

    it("fails closed when provider is missing, unconfigured, errors, times out, or returns invalid response", async () => {
      const req = {
        contentId: "meme_123",
        hashes: [{ algorithm: "sha256" as const, value: validSha256 }],
      };

      const noProvider = await evaluateCsamHashCheck(req, undefined, { nowMs: fixedNow });
      expect(noProvider.status).toBe("provider_unconfigured");
      expect(noProvider.action).toBe("quarantine_pending_verification");
      expect(noProvider.failClosed).toBe(true);

      const unconf = createUnconfiguredCsamProvider("thorn_stub");
      expect(unconf.configured).toBe(false);
      await expect(unconf.checkHashes(req)).rejects.toThrow(/not configured/i);
      const resUnconf = await evaluateCsamHashCheck(req, unconf, { nowMs: fixedNow });
      expect(resUnconf.status).toBe("provider_unconfigured");
      expect(resUnconf.failClosed).toBe(true);

      const emptyHashes = await evaluateCsamHashCheck({ contentId: "m1", hashes: [] }, unconf);
      expect(emptyHashes.status).toBe("empty_hashes");
      expect(emptyHashes.failClosed).toBe(true);

      const badHash = await evaluateCsamHashCheck(
        { contentId: "m1", hashes: [{ algorithm: "md5", value: "not-md5" }] },
        unconf
      );
      expect(badHash.status).toBe("invalid_input");
      expect(badHash.failClosed).toBe(true);

      const throwingProvider: CsamHashMatchingProvider = {
        name: "broken_feed",
        configured: true,
        async checkHashes() {
          throw new Error("502 Bad Gateway");
        },
      };
      const errRes = await evaluateCsamHashCheck(req, throwingProvider, { nowMs: fixedNow });
      expect(errRes.status).toBe("provider_error");
      expect(errRes.failClosed).toBe(true);
      expect(errRes.action).toBe("quarantine_pending_verification");

      const incompleteProvider: CsamHashMatchingProvider = {
        name: "incomplete_feed",
        configured: true,
        async checkHashes() {
          return { providerName: "incomplete_feed", feedVersion: "", checkedAt: "", matches: [] };
        },
      };
      const incRes = await evaluateCsamHashCheck(req, incompleteProvider, { nowMs: fixedNow });
      expect(incRes.status).toBe("provider_error");
      expect(incRes.failClosed).toBe(true);

      const slowProvider: CsamHashMatchingProvider = {
        name: "slow_feed",
        configured: true,
        async checkHashes() {
          await new Promise((r) => setTimeout(r, 250));
          return { providerName: "slow_feed", feedVersion: "2026.12", checkedAt: "", matches: [] };
        },
      };
      const timeoutRes = await evaluateCsamHashCheck(req, slowProvider, {
        timeoutMs: 100,
        nowMs: fixedNow,
      });
      expect(timeoutRes.status).toBe("timeout");
      expect(timeoutRes.failClosed).toBe(true);
    });

    it("handles real configured provider match and clean responses", async () => {
      const req = {
        contentId: "meme_456",
        hashes: [{ algorithm: "sha256" as const, value: validSha256 }],
      };

      const matchingProvider: CsamHashMatchingProvider = {
        name: "verified_feed",
        configured: true,
        async checkHashes() {
          return {
            providerName: "verified_feed",
            feedVersion: "v2026-12-29",
            checkedAt: "2026-12-29T12:00:00.000Z",
            matches: [
              {
                algorithm: "sha256",
                matchedHash: validSha256,
                feedName: "primary_hash_feed",
                severity: "critical",
                confidence: 1,
              },
            ],
          };
        },
      };
      const matchRes = await evaluateCsamHashCheck(req, matchingProvider, { nowMs: fixedNow });
      expect(matchRes.status).toBe("match_found");
      expect(matchRes.action).toBe("quarantine_and_escalate");
      expect(matchRes.failClosed).toBe(false);

      const cleanProvider: CsamHashMatchingProvider = {
        name: "verified_feed",
        configured: true,
        async checkHashes() {
          return {
            providerName: "verified_feed",
            feedVersion: "v2026-12-29",
            checkedAt: "2026-12-29T12:00:00.000Z",
            matches: [],
          };
        },
      };
      const cleanRes = await evaluateCsamHashCheck(req, cleanProvider, { nowMs: fixedNow });
      expect(cleanRes.status).toBe("no_match");
      expect(cleanRes.failClosed).toBe(false);
    });

    it("tracks evidence-preserved escalation cases and authority reporting", () => {
      let clock = fixedNow;
      const store = new IllegalContentEscalationStore({ now: () => clock });
      const created = store.createCase({
        contentId: "meme_999",
        uploaderUserId: "u_bad",
        category: "csam",
        actorId: "system",
        note: "Hash check failed closed",
      });
      expect(created.contentPreserved).toBe(true);
      expect(created.publicAccessDisabled).toBe(true);
      expect(created.slaMinutes).toBe(15);

      clock += 5 * MINUTE_MS;
      expect(() =>
        store.transitionCase({
          caseId: created.id,
          toStatus: "reported_to_authority",
          actorId: "legal_1",
          note: "Missing external ID",
        })
      ).toThrow(/externalRefId/i);

      const reported = store.transitionCase({
        caseId: created.id,
        toStatus: "reported_to_authority",
        actorId: "legal_1",
        note: "Filed report",
        externalRefId: "NCMEC-2026-0001",
      });
      expect(reported.externalRefId).toBe("NCMEC-2026-0001");

      const closed = store.transitionCase({
        caseId: created.id,
        toStatus: "closed_confirmed",
        actorId: "legal_1",
        note: "Confirmed removal",
      });
      expect(closed.history).toHaveLength(3);

      expect(() =>
        store.transitionCase({
          caseId: created.id,
          toStatus: "quarantined",
          actorId: "legal_1",
          note: "Cannot reopen",
        })
      ).toThrow(/Invalid escalation transition/i);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Copyright Takedown / Counter-Notice / 3-Strike Machine (PRJ-4949)
  // -------------------------------------------------------------------------
  describe("CopyrightTakedownStore (PRJ-4949)", () => {
    it("computes business days excluding weekends", () => {
      // Friday 2026-12-25 + 2 business days = Tuesday 2026-12-29
      const fri = Date.UTC(2026, 11, 25, 12, 0, 0);
      const result = addBusinessDaysMs(fri, 2);
      expect(new Date(result).toISOString()).toBe("2026-12-29T12:00:00.000Z");
    });

    it("enforces DMCA declarations, counter-notice waiting period, and restoration strike retraction", () => {
      let clock = Date.UTC(2026, 11, 28, 12, 0, 0); // Monday
      const store = new CopyrightTakedownStore({ now: () => clock });

      expect(() =>
        store.submitTakedown({
          targetContentId: "m1",
          uploaderUserId: "u1",
          claimantName: "Owner",
          claimantEmail: "owner@example.com",
          workDescription: "Original meme art",
          infringingUrl: "https://meme.example/m1",
          goodFaithDeclaration: false,
          perjuryDeclaration: true,
          signature: "Owner",
        })
      ).toThrow(/goodFaithDeclaration/i);

      const c = store.submitTakedown({
        targetContentId: "m1",
        uploaderUserId: "u1",
        claimantName: "Owner",
        claimantEmail: "owner@example.com",
        workDescription: "Original meme art",
        infringingUrl: "https://meme.example/m1",
        goodFaithDeclaration: true,
        perjuryDeclaration: true,
        signature: "Owner Sig",
      });
      store.startReview(c.id, "mod_1");
      const takenDown = store.executeTakedown(c.id, "mod_1");
      expect(takenDown.userStanding.activeStrikes).toBe(1);
      expect(takenDown.userStanding.standing).toBe("warning");

      // Only uploader can counter-notice
      expect(() =>
        store.submitCounterNotice({
          caseId: c.id,
          respondentUserId: "u_other",
          respondentName: "Other",
          statement: "Fair use",
          consentToJurisdiction: true,
          perjuryDeclaration: true,
          signature: "Other",
        })
      ).toThrow(/Only the content uploader/i);

      const cn = store.submitCounterNotice({
        caseId: c.id,
        respondentUserId: "u1",
        respondentName: "Alice",
        statement: "Parody/fair use",
        consentToJurisdiction: true,
        perjuryDeclaration: true,
        signature: "Alice",
        waitingBusinessDays: 10,
      });
      expect(cn.status).toBe("counter_notice_waiting_period");

      // Cannot restore early
      expect(() => store.finalizeCounterNoticeRestoration(c.id)).toThrow(
        /waiting period has not elapsed/i
      );

      // Advance past 10 business days
      clock = cn.counterNotice!.restorationEligibleAtMs;
      const restored = store.finalizeCounterNoticeRestoration(c.id);
      expect(restored.status).toBe("restored");
      // Strike retracted on restoration
      expect(store.getUserStrikeSummary("u1").activeStrikes).toBe(0);
      expect(store.getUserStrikeSummary("u1").standing).toBe("good_standing");
    });

    it("enforces 3-strike repeat-infringer escalation and lawsuit hold", () => {
      let clock = fixedNow;
      const store = new CopyrightTakedownStore({ now: () => clock, strikeWindowDays: 30 });
      expect(COPYRIGHT_STRIKE_LIMIT).toBe(3);
      expect(standingForStrikeCount(0)).toBe("good_standing");
      expect(standingForStrikeCount(1)).toBe("warning");
      expect(standingForStrikeCount(2)).toBe("restricted");
      expect(standingForStrikeCount(3)).toBe("terminated");

      const makeTakedown = (contentId: string) => {
        const c = store.submitTakedown({
          targetContentId: contentId,
          uploaderUserId: "u_repeat",
          claimantName: "Studio",
          claimantEmail: "legal@studio.example",
          workDescription: "Copyrighted clip",
          infringingUrl: `https://meme.example/${contentId}`,
          goodFaithDeclaration: true,
          perjuryDeclaration: true,
          signature: "Studio Counsel",
        });
        return store.executeTakedown(c.id, "mod_1");
      };

      const s1 = makeTakedown("m1");
      expect(s1.userStanding.standing).toBe("warning");

      const s2 = makeTakedown("m2");
      expect(s2.userStanding.standing).toBe("restricted");

      const s3 = makeTakedown("m3");
      expect(s3.userStanding.standing).toBe("terminated");
      expect(s3.userStanding.terminationRequired).toBe(true);

      // Lawsuit filed during counter-notice moves case to permanently_removed
      store.submitCounterNotice({
        caseId: s3.caseRecord.id,
        respondentUserId: "u_repeat",
        respondentName: "Repeat User",
        statement: "Dispute",
        consentToJurisdiction: true,
        perjuryDeclaration: true,
        signature: "Repeat User",
      });
      const held = store.recordLawsuitFiled(s3.caseRecord.id, "legal_1", "CASE-2026-99");
      expect(held.status).toBe("permanently_removed");
      expect(held.counterNotice?.lawsuitRef).toBe("CASE-2026-99");

      // After 31 days strikes expire
      clock += 31 * DAY_MS;
      const afterExpiry = store.getUserStrikeSummary("u_repeat");
      expect(afterExpiry.activeStrikes).toBe(0);
      expect(afterExpiry.standing).toBe("good_standing");
    });
  });

  // -------------------------------------------------------------------------
  // 7. Admin Dashboard Overview (PRJ-4950)
  // -------------------------------------------------------------------------
  describe("buildAdminDashboardOverview (PRJ-4950)", () => {
    it("reports healthy, degraded, and critical health states with alerts", () => {
      const healthy = buildAdminDashboardOverview({
        nowMs: fixedNow,
        users: { total: 100, active: 40, newInPeriod: 5, suspended: 1, verified: 10 },
        content: { total: 500, published: 490, hidden: 10, featured: 5, pinned: 2, newInPeriod: 20, pendingReview: 0 },
        safety: {
          openReports: 2,
          criticalReports: 0,
          slaBreaches: 0,
          pendingAppeals: 0,
          activeCopyrightCases: 0,
          quarantinedIllegalCases: 0,
          csamProviderConfigured: true,
        },
        system: { errorCount: 1, webVitalPoorCount: 0, queueDepth: 12, activeKillSwitches: [] },
      });
      expect(healthy.health).toBe("healthy");
      expect(healthy.alerts).toEqual([]);

      const critical = buildAdminDashboardOverview({
        nowMs: fixedNow,
        users: { total: 100, active: 40, newInPeriod: 5, suspended: 1, verified: 10 },
        content: { total: 500, published: 490, hidden: 10, featured: 5, pinned: 2, newInPeriod: 20, pendingReview: 3 },
        safety: {
          openReports: 12,
          criticalReports: 2,
          slaBreaches: 1,
          pendingAppeals: 1,
          activeCopyrightCases: 1,
          quarantinedIllegalCases: 1,
          csamProviderConfigured: false,
          csamFailClosedCount: 4,
        },
        system: { errorCount: 15, webVitalPoorCount: 3, queueDepth: 150, activeKillSwitches: ["uploads"] },
      });
      expect(critical.health).toBe("critical");
      expect(critical.alerts.some((a) => a.code === "csam_provider_unconfigured")).toBe(true);
      expect(critical.alerts.some((a) => a.code === "moderation_sla_breach")).toBe(true);
      expect(critical.alerts.some((a) => a.code === "kill_switches_active")).toBe(true);
      expect(critical.alerts.some((a) => a.code === "high_queue_depth")).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Admin User Management (PRJ-4951)
  // -------------------------------------------------------------------------
  describe("AdminUserManager (PRJ-4951)", () => {
    const seedUsers: AdminUserRecord[] = [
      {
        id: "u_owner",
        email: "owner@example.com",
        username: "owner",
        displayName: "Site Owner",
        role: "owner",
        verified: true,
        suspended: false,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        contentCount: 5,
        strikeCount: 0,
      },
      {
        id: "u_admin",
        email: "admin@example.com",
        username: "admin1",
        displayName: "Admin One",
        role: "admin",
        verified: true,
        suspended: false,
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
        contentCount: 10,
        strikeCount: 0,
      },
      {
        id: "u_creator",
        email: "alice@example.com",
        username: "alice",
        displayName: "Alice Meme",
        role: "creator",
        verified: false,
        suspended: false,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        contentCount: 42,
        strikeCount: 1,
      },
    ];

    it("supports search, role RBAC guards, suspend/unsuspend, verify, and audit trail", () => {
      const mgr = new AdminUserManager(seedUsers, { now: () => fixedNow });

      const found = mgr.searchUsers({ query: "alice", verified: false });
      expect(found.total).toBe(1);
      expect(found.items[0].id).toBe("u_creator");

      // Non-owner cannot grant admin
      expect(() =>
        mgr.setUserRole({
          actorId: "u_admin",
          actorRole: "admin",
          targetUserId: "u_creator",
          newRole: "admin",
        })
      ).toThrow(/Only an owner/i);

      // Admin can promote creator -> moderator
      const promoted = mgr.setUserRole({
        actorId: "u_admin",
        actorRole: "admin",
        targetUserId: "u_creator",
        newRole: "moderator",
        reason: "Trusted community mod",
      });
      expect(promoted.role).toBe("moderator");

      // Cannot suspend self or owner
      expect(() =>
        mgr.suspendUser({
          actorId: "u_admin",
          actorRole: "admin",
          targetUserId: "u_admin",
          reason: "Oops",
        })
      ).toThrow(/themselves/i);
      expect(() =>
        mgr.suspendUser({
          actorId: "u_admin",
          actorRole: "admin",
          targetUserId: "u_owner",
          reason: "No",
        })
      ).toThrow(/equal or higher role/i);

      const suspended = mgr.suspendUser({
        actorId: "u_admin",
        actorRole: "admin",
        targetUserId: "u_creator",
        reason: "Cooldown",
        durationHours: 24,
      });
      expect(suspended.suspended).toBe(true);
      expect(suspended.suspensionExpiresAt).toBe(new Date(fixedNow + 24 * HOUR_MS).toISOString());

      const unsuspended = mgr.unsuspendUser({
        actorId: "u_owner",
        actorRole: "owner",
        targetUserId: "u_creator",
        reason: "Appeal accepted",
      });
      expect(unsuspended.suspended).toBe(false);

      const verified = mgr.setUserVerified({
        actorId: "u_admin",
        actorRole: "admin",
        targetUserId: "u_creator",
        verified: true,
      });
      expect(verified.verified).toBe(true);
      expect(mgr.getAuditLog().length).toBe(4);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Admin Content Management (PRJ-4952)
  // -------------------------------------------------------------------------
  describe("AdminContentManager (PRJ-4952)", () => {
    const seedContent: AdminContentRecord[] = [
      {
        id: "c1",
        slug: "doge-1",
        title: "Classic Doge",
        creatorId: "u1",
        creatorHandle: "@alice",
        tags: ["doge", "classic"],
        status: "published",
        featured: false,
        pinned: false,
        likesCount: 50,
        viewsCount: 500,
        remixesCount: 4,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "c2",
        slug: "cat-2",
        title: "Cat Coding",
        creatorId: "u2",
        tags: ["cat", "dev"],
        status: "published",
        featured: true,
        pinned: true,
        pinnedOrder: 1,
        likesCount: 20,
        viewsCount: 200,
        remixesCount: 2,
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
      {
        id: "c3",
        slug: "hold-3",
        title: "Quarantined Item",
        creatorId: "u3",
        tags: ["hold"],
        status: "quarantined",
        featured: false,
        pinned: false,
        likesCount: 0,
        viewsCount: 0,
        remixesCount: 0,
        createdAt: "2026-12-03T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      },
    ];

    it("searches, features, pins, bulk-hides, and respects legal-hold quarantine", () => {
      const mgr = new AdminContentManager(seedContent, { now: () => fixedNow });

      expect(mgr.searchContent({ tag: "DOG" }).total).toBe(0);
      expect(mgr.searchContent({ tag: "doge" }).items.map((i) => i.id)).toEqual(["c1"]);
      expect(mgr.searchContent({ featured: true }).items.map((i) => i.id)).toEqual(["c2"]);

      const feat = mgr.setFeatured({ actorId: "admin1", contentId: "c1", featured: true });
      expect(feat.featured).toBe(true);
      const pin = mgr.setPinned({
        actorId: "admin1",
        contentId: "c1",
        pinned: true,
        pinnedOrder: 0,
      });
      expect(pin.pinned).toBe(true);
      expect(pin.pinnedOrder).toBe(0);

      expect(() =>
        mgr.setFeatured({ actorId: "admin1", contentId: "c3", featured: true })
      ).toThrow(/Cannot feature/i);

      const bulk = mgr.bulkHide({
        actorId: "admin1",
        contentIds: ["c1", "c2", "c2", "c3", "missing_id"],
        reason: "Coordinated spam wave",
      });
      expect(bulk.totalRequested).toBe(4);
      expect(bulk.succeeded).toEqual(["c1", "c2"]);
      expect(bulk.skipped).toEqual([{ contentId: "c3", reason: "legal_hold_quarantined" }]);
      expect(bulk.notFound).toEqual(["missing_id"]);

      // Hiding clears featured/pinned flags
      const afterHide = mgr.getContent("c2");
      expect(afterHide?.status).toBe("hidden");
      expect(afterHide?.featured).toBe(false);
      expect(afterHide?.pinned).toBe(false);

      // Cannot restore quarantined legal-hold content
      expect(() =>
        mgr.restoreContent({ actorId: "admin1", contentId: "c3", reason: "Try restore" })
      ).toThrow(/quarantined/i);

      const restored = mgr.restoreContent({
        actorId: "admin1",
        contentId: "c1",
        reason: "False positive",
      });
      expect(restored.status).toBe("published");
    });
  });

  // -------------------------------------------------------------------------
  // 10. Trending Weights & Kill-Switch Config Manager (PRJ-4953)
  // -------------------------------------------------------------------------
  describe("AdminPlatformConfigManager (PRJ-4953)", () => {
    it("manages validated trending weights, expiring kill switches, and rollback", () => {
      let clock = fixedNow;
      const cfg = new AdminPlatformConfigManager({ now: () => clock });
      expect(KILL_SWITCH_NAMES).toContain("ai_generation");
      expect(cfg.getTrendingWeights()).toEqual(DEFAULT_TRENDING_WEIGHTS);

      // Atomic validation rejects invalid weights
      expect(() =>
        cfg.updateTrendingWeights({
          actorId: "admin1",
          weights: { likes: 5, freshnessDecayHours: 0 },
          reason: "Invalid decay",
        })
      ).toThrow(/freshnessDecayHours/i);
      expect(cfg.getTrendingWeights().likes).toBe(DEFAULT_TRENDING_WEIGHTS.likes);

      const v2 = cfg.updateTrendingWeights({
        actorId: "admin1",
        weights: { likes: 6, remixes: 10 },
        reason: "Boost remix engagement",
      });
      expect(v2.version).toBe(2);

      const freshScore = cfg.computeTrendingScore({
        likes: 10,
        comments: 0,
        remixes: 2,
        shares: 0,
        views: 0,
        ageHours: 0,
        verifiedCreator: true,
      });
      const oldScore = cfg.computeTrendingScore({
        likes: 10,
        comments: 0,
        remixes: 2,
        shares: 0,
        views: 0,
        ageHours: DEFAULT_TRENDING_WEIGHTS.freshnessDecayHours,
        verifiedCreator: true,
      });
      expect(oldScore).toBeCloseTo(freshScore / 2, 1);

      // Kill switch with TTL auto-expires
      const v3 = cfg.setKillSwitch({
        actorId: "admin1",
        key: "ai_generation",
        enabled: true,
        reason: "Upstream outage",
        ttlMinutes: 30,
      });
      expect(v3.activeKillSwitches).toEqual(["ai_generation"]);
      expect(cfg.isKillSwitchActive("ai_generation")).toBe(true);

      clock += 31 * MINUTE_MS;
      expect(cfg.isKillSwitchActive("ai_generation")).toBe(false);

      // Rollback to v1 restores defaults as new version v4
      const v4 = cfg.rollbackToVersion({
        actorId: "owner1",
        targetVersion: 1,
        reason: "Revert tuning",
      });
      expect(v4.version).toBe(4);
      expect(v4.trendingWeights).toEqual(DEFAULT_TRENDING_WEIGHTS);
      expect(cfg.getHistory()).toHaveLength(4);
    });
  });

  // -------------------------------------------------------------------------
  // 11. Retention, Funnel & Share-Conversion Cohorts (PRJ-4954)
  // -------------------------------------------------------------------------
  describe("cohort calculators (PRJ-4954)", () => {
    it("calculates retention cohorts with immature day masking", () => {
      const d0 = Date.UTC(2026, 11, 1, 8, 0, 0);
      const d1 = Date.UTC(2026, 11, 2, 9, 0, 0);
      const d28 = Date.UTC(2026, 11, 28, 10, 0, 0);
      const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);

      const report = calculateRetentionCohorts({
        nowMs,
        retentionDays: [1, 7],
        users: [
          { userId: "u1", signupAtMs: d0 },
          { userId: "u2", signupAtMs: d0 },
          { userId: "u3", signupAtMs: d28 },
        ],
        activity: [
          { userId: "u1", timestampMs: d1 },
          { userId: "u1", timestampMs: d0 + 7 * DAY_MS },
          { userId: "u2", timestampMs: d0 + 2 * HOUR_MS }, // day 0 only
        ],
      });

      expect(report.cohorts).toHaveLength(2);
      const c1 = report.cohorts[0];
      expect(c1.cohortDate).toBe("2026-12-01");
      expect(c1.cohortSize).toBe(2);
      expect(c1.days[0]).toEqual({ day: 1, mature: true, retainedUsers: 1, retentionRate: 0.5 });
      expect(c1.days[1]).toEqual({ day: 7, mature: true, retainedUsers: 1, retentionRate: 0.5 });

      const c2 = report.cohorts[1];
      expect(c2.cohortDate).toBe("2026-12-28");
      // Day 1 ended at 2026-12-30T00:00Z > nowMs, so immature!
      expect(c2.days[0]).toEqual({ day: 1, mature: false, retainedUsers: 0, retentionRate: null });
    });

    it("calculates ordered and unordered funnel conversions", () => {
      const events = [
        { userId: "u1", step: "view", timestampMs: 10 },
        { userId: "u1", step: "edit", timestampMs: 20 },
        { userId: "u1", step: "export", timestampMs: 30 },
        { userId: "u2", step: "view", timestampMs: 10 },
        { userId: "u2", step: "export", timestampMs: 20 }, // skipped edit
        { userId: "u3", step: "edit", timestampMs: 10 },
        { userId: "u3", step: "view", timestampMs: 20 }, // out of order
      ];

      const ordered = calculateFunnelConversions({
        steps: ["view", "edit", "export"],
        events,
        enforceOrder: true,
      });
      expect(ordered.steps.map((s) => s.users)).toEqual([3, 1, 1]);
      expect(ordered.overallConversionRate).toBe(0.3333);

      const unordered = calculateFunnelConversions({
        steps: ["view", "edit", "export"],
        events,
        enforceOrder: false,
      });
      expect(unordered.steps.map((s) => s.users)).toEqual([3, 2, 2]);
      expect(unordered.overallConversionRate).toBe(0.6667);
    });

    it("calculates share-conversion cohorts per channel with attribution window", () => {
      const base = fixedNow - 10 * DAY_MS;
      const report = calculateShareConversionCohorts({
        attributionWindowDays: 7,
        shares: [
          { shareId: "s1", creatorId: "u1", channel: "X", sharedAtMs: base },
          { shareId: "s2", creatorId: "u1", channel: "discord", sharedAtMs: base },
        ],
        visits: [
          { shareId: "s1", visitorId: "v1", visitedAtMs: base + HOUR_MS },
          { shareId: "s1", visitorId: "v1", visitedAtMs: base + 2 * HOUR_MS }, // deduped
          { shareId: "s1", visitorId: "v2", visitedAtMs: base + 2 * DAY_MS },
          { shareId: "s1", visitorId: "v_late", visitedAtMs: base + 9 * DAY_MS }, // outside window
          { shareId: "s2", visitorId: "v3", visitedAtMs: base + DAY_MS },
        ],
        signups: [{ shareId: "s1", userId: "new1", signedUpAtMs: base + 3 * HOUR_MS }],
        creations: [{ shareId: "s1", userId: "new1", createdAtMs: base + 4 * HOUR_MS }],
      });

      expect(report.totals.shares).toBe(2);
      expect(report.totals.uniqueVisits).toBe(3);
      expect(report.totals.signups).toBe(1);
      expect(report.totals.creations).toBe(1);
      expect(report.totals.kFactorEstimate).toBe(0.5);

      const xChannel = report.byChannel.find((c) => c.channel === "x");
      expect(xChannel).toBeDefined();
      expect(xChannel?.uniqueVisits).toBe(2);
      expect(xChannel?.signupConversionRate).toBe(0.5);
    });
  });
});
