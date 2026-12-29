import { describe, expect, it, vi } from "vitest";
import {
  ACCOUNT_TRUST_TIER_LIMITS,
  BULK_TRIAGE_SLA_MINUTES,
  ENDPOINT_RATE_LIMIT_MATRIX,
  OUTBOUND_UGC_REL,
  REPORT_REASONS,
  REPORT_TARGET_TYPES,
  TURNSTILE_SITEVERIFY_ENDPOINT,
  annotateUserLinks,
  buildProtectedReportRecord,
  buildSandboxUgcHeaders,
  escapeEmailHtml,
  evaluateAccountTrustTier,
  evaluateCostExhaustionAlarm,
  evaluateModerationBulkTriage,
  getEndpointRateLimit,
  isActiveUgcContentType,
  isTrustedPostMessageOrigin,
  redactReportForAudience,
  reportSubmissionSchema,
  sanitizeEmailHeaderValue,
  sanitizeSafeUrl,
  sanitizeUrlSearchParam,
  scoreBanEvasionRisk,
  verifyTurnstileToken,
} from "./edge-abuse-defence";

describe("edge-abuse-defence (PRJ-5015..5026)", () => {
  describe("PRJ-5015: buildSandboxUgcHeaders", () => {
    it("emits strict sandbox CSP and isolation headers by default", () => {
      const headers = buildSandboxUgcHeaders();
      expect(headers["Content-Security-Policy"]).toContain("default-src 'none'");
      expect(headers["Content-Security-Policy"]).toContain("sandbox");
      expect(headers["Content-Security-Policy"]).toContain("script-src 'none'");
      expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
      expect(headers["X-Content-Type-Options"]).toBe("nosniff");
      expect(headers["Referrer-Policy"]).toBe("no-referrer");
      expect(headers["Cross-Origin-Resource-Policy"]).toBe("cross-origin");
      expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
      expect(headers["X-Frame-Options"]).toBe("DENY");
      expect(headers["Content-Disposition"]).toBe("attachment");
    });

    it("forces attachment for active UGC MIME types and sanitizes filenames", () => {
      expect(isActiveUgcContentType("image/svg+xml; charset=utf-8")).toBe(true);
      expect(isActiveUgcContentType("image/png")).toBe(false);

      const svgHeaders = buildSandboxUgcHeaders({
        contentType: "image/svg+xml",
        disposition: "inline",
        filename: 'evil\r\n"../../xss.svg',
      });
      expect(svgHeaders["Content-Disposition"]).toBe(
        'attachment; filename="evil_.._.._xss.svg"'
      );

      const pngHeaders = buildSandboxUgcHeaders({
        contentType: "image/png",
        disposition: "inline",
        frameAncestors: ["https://meme.humza.website"],
        allowOrigin: "https://meme.humza.website",
        reportOnly: true,
      });
      expect(pngHeaders["Content-Disposition"]).toBe("inline");
      expect(pngHeaders["Content-Security-Policy-Report-Only"]).toContain(
        "frame-ancestors https://meme.humza.website"
      );
      expect(pngHeaders["Access-Control-Allow-Origin"]).toBe(
        "https://meme.humza.website"
      );
      expect(pngHeaders["Vary"]).toBe("Origin");
    });

    it("rejects matching sandbox/app origins and invalid headers", () => {
      expect(() =>
        buildSandboxUgcHeaders({
          sandboxOrigin: "https://meme.humza.website",
          appOrigin: "https://meme.humza.website",
        })
      ).toThrow("separate from app origin");

      expect(() =>
        buildSandboxUgcHeaders({
          sandboxOrigin: "https://ugc.meme.humza.website",
          appOrigin: "https://meme.humza.website",
        })
      ).not.toThrow();

      expect(() =>
        buildSandboxUgcHeaders({
          allowOrigin: "*",
        })
      ).toThrow("explicit http(s) origin");

      expect(() =>
        buildSandboxUgcHeaders({
          frameAncestors: ["https://example.com; script-src 'unsafe-inline'"],
        })
      ).toThrow("Invalid frame-ancestors");
    });
  });

  describe("PRJ-5016: sanitizeSafeUrl & isTrustedPostMessageOrigin", () => {
    it("allows safe absolute and relative URLs", () => {
      expect(sanitizeSafeUrl("https://example.com/path?a=1")).toBe(
        "https://example.com/path?a=1"
      );
      expect(sanitizeSafeUrl("http://example.com")).toBe("http://example.com/");
      expect(sanitizeSafeUrl("mailto:support@example.com")).toBe(
        "mailto:support@example.com"
      );
      expect(sanitizeSafeUrl("/memes/hello-world")).toBe("/memes/hello-world");
      expect(sanitizeSafeUrl("?tab=top")).toBe("?tab=top");
      expect(sanitizeSafeUrl("#comments")).toBe("#comments");
    });

    it("blocks dangerous schemes, control chars, protocol-relative, and userinfo", () => {
      expect(sanitizeSafeUrl("javascript:alert(1)")).toBeNull();
      expect(sanitizeSafeUrl("JaVaScRiPt:alert(1)")).toBeNull();
      expect(sanitizeSafeUrl("java\tscript:alert(1)")).toBeNull();
      expect(sanitizeSafeUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
      expect(sanitizeSafeUrl("vbscript:msgbox(1)")).toBeNull();
      expect(sanitizeSafeUrl("//evil.example/phish")).toBeNull();
      expect(sanitizeSafeUrl("/\\evil.example")).toBeNull();
      expect(sanitizeSafeUrl("https://user:pass@example.com")).toBeNull();
      expect(
        sanitizeSafeUrl("/relative", { allowRelative: false })
      ).toBeNull();
      expect(
        sanitizeSafeUrl("https://evil.example", { allowedHosts: ["meme.humza.website"] })
      ).toBeNull();
      expect(
        sanitizeSafeUrl("https://meme.humza.website/x", {
          allowedHosts: ["meme.humza.website"],
        })
      ).toBe("https://meme.humza.website/x");
    });

    it("sanitizes query params for DOM reflection", () => {
      expect(sanitizeUrlSearchParam('hi <script>"\r\n`x`</script>', 20)).toBe(
        "hi scriptx/script"
      );
      expect(sanitizeUrlSearchParam(null)).toBe("");
    });

    it("validates exact postMessage origins strictly", () => {
      const trusted = ["https://meme.humza.website", "https://app.humza.website"];
      expect(isTrustedPostMessageOrigin("https://meme.humza.website", trusted)).toBe(true);
      expect(isTrustedPostMessageOrigin("https://meme.humza.website.evil.com", trusted)).toBe(
        false
      );
      expect(isTrustedPostMessageOrigin("https://meme.humza.website/", trusted)).toBe(false);
      expect(isTrustedPostMessageOrigin("null", trusted)).toBe(false);
      expect(isTrustedPostMessageOrigin("*", ["*"])).toBe(false);
      expect(isTrustedPostMessageOrigin("javascript:alert(1)", trusted)).toBe(false);
      expect(isTrustedPostMessageOrigin(undefined, trusted)).toBe(false);
    });
  });

  describe("PRJ-5018: sanitizeEmailHeaderValue & escapeEmailHtml", () => {
    it("strips CRLF, null bytes, and unicode line separators", () => {
      expect(
        sanitizeEmailHeaderValue("Hello\r\nBcc: attacker@evil.com\u2028\u0000")
      ).toBe("Hello Bcc: attacker@evil.com");
      expect(sanitizeEmailHeaderValue("   a\t\nb   ", { maxLength: 5 })).toBe("a b");
      expect(sanitizeEmailHeaderValue(undefined)).toBe("");
    });

    it("escapes all HTML special characters for email bodies", () => {
      expect(escapeEmailHtml(`<a href="x" onclick='y'>\`&</a>`)).toBe(
        "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&#96;&amp;&lt;/a&gt;"
      );
      expect(escapeEmailHtml(null)).toBe("");
    });
  });

  describe("PRJ-5019: ENDPOINT_RATE_LIMIT_MATRIX", () => {
    it("defines all six required endpoint categories monotonically", () => {
      const categories = [
        "publish",
        "upload",
        "ai_gen",
        "report",
        "search",
        "auth",
      ] as const;

      for (const category of categories) {
        const entry = ENDPOINT_RATE_LIMIT_MATRIX[category];
        expect(entry.category).toBe(category);
        expect(entry.anon.limit).toBeLessThanOrEqual(entry.session.limit);
        expect(entry.session.limit).toBeLessThanOrEqual(entry.api_key.limit);
        expect(entry.costWeight).toBeGreaterThan(0);
      }

      expect(getEndpointRateLimit("ai_gen", "anon").limit).toBe(0);
      expect(getEndpointRateLimit("search", "api_key").limit).toBe(300);
      expect(ENDPOINT_RATE_LIMIT_MATRIX.auth.failClosedOnStoreError).toBe(true);
    });
  });

  describe("PRJ-5020: verifyTurnstileToken (fail-closed)", () => {
    it("fails closed when TURNSTILE_SECRET_KEY is missing", async () => {
      const fetchSpy = vi.fn();
      const result = await verifyTurnstileToken({
        token: "tok_123",
        env: {},
        fetchImpl: fetchSpy,
      });
      expect(result).toEqual({ ok: false, error: "missing_secret_key" });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("rejects missing or oversized tokens", async () => {
      expect(
        await verifyTurnstileToken({ token: "   ", secretKey: "sec_test" })
      ).toEqual({ ok: false, error: "missing_token" });

      expect(
        await verifyTurnstileToken({
          token: "x".repeat(2049),
          secretKey: "sec_test",
        })
      ).toEqual({ ok: false, error: "token_too_long" });
    });

    it("verifies valid tokens and enforces action/hostname checks", async () => {
      const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        expect(String(url)).toBe(TURNSTILE_SITEVERIFY_ENDPOINT);
        expect(init?.method).toBe("POST");
        expect(String(init?.body)).toContain("secret=sec_test");
        expect(String(init?.body)).toContain("response=tok_valid");
        expect(String(init?.body)).toContain("remoteip=203.0.113.10");
        return new Response(
          JSON.stringify({
            success: true,
            action: "publish",
            hostname: "meme.humza.website",
            challenge_ts: "2026-12-29T19:00:00Z",
          }),
          { status: 200 }
        );
      });

      const okRes = await verifyTurnstileToken({
        token: "tok_valid",
        env: { TURNSTILE_SECRET_KEY: "sec_test" },
        remoteIp: "203.0.113.10",
        expectedAction: "publish",
        expectedHostname: "meme.humza.website",
        fetchImpl: fetchImpl as typeof fetch,
      });
      expect(okRes.ok).toBe(true);
      expect(okRes.action).toBe("publish");

      const badAction = await verifyTurnstileToken({
        token: "tok_valid",
        secretKey: "sec_test",
        expectedAction: "signup",
        fetchImpl: (async () =>
          new Response(JSON.stringify({ success: true, action: "publish" }), {
            status: 200,
          })) as typeof fetch,
      });
      expect(badAction).toMatchObject({ ok: false, error: "action_mismatch" });

      const badHost = await verifyTurnstileToken({
        token: "tok_valid",
        secretKey: "sec_test",
        expectedHostname: "meme.humza.website",
        fetchImpl: (async () =>
          new Response(JSON.stringify({ success: true, hostname: "evil.example" }), {
            status: 200,
          })) as typeof fetch,
      });
      expect(badHost).toMatchObject({ ok: false, error: "hostname_mismatch" });
    });

    it("fails closed on HTTP errors, invalid JSON, timeout, and network failures", async () => {
      const httpErr = await verifyTurnstileToken({
        token: "tok",
        secretKey: "sec",
        fetchImpl: (async () => new Response("err", { status: 503 })) as typeof fetch,
      });
      expect(httpErr).toEqual({
        ok: false,
        error: "siteverify_http_error",
        status: 503,
      });

      const badJson = await verifyTurnstileToken({
        token: "tok",
        secretKey: "sec",
        fetchImpl: (async () => new Response("not-json", { status: 200 })) as typeof fetch,
      });
      expect(badJson).toEqual({ ok: false, error: "siteverify_invalid_json" });

      const failedCodes = await verifyTurnstileToken({
        token: "tok",
        secretKey: "sec",
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              success: false,
              "error-codes": ["invalid-input-response"],
            }),
            { status: 200 }
          )) as typeof fetch,
      });
      expect(failedCodes).toMatchObject({
        ok: false,
        error: "verification_failed",
        errorCodes: ["invalid-input-response"],
      });

      const netErr = await verifyTurnstileToken({
        token: "tok",
        secretKey: "sec",
        fetchImpl: (async () => {
          throw new Error("boom");
        }) as typeof fetch,
      });
      expect(netErr).toEqual({ ok: false, error: "siteverify_network_error" });
    });
  });

  describe("PRJ-5021: evaluateAccountTrustTier", () => {
    it("restricts banned, suspended, unverified, and high-strike accounts", () => {
      const banned = evaluateAccountTrustTier({
        accountAgeHours: 1000,
        emailVerified: true,
        isBanned: true,
      });
      expect(banned.tier).toBe("restricted");
      expect(banned.limits.publishesPerDay).toBe(0);
      expect(banned.limits.reportsPerDay).toBe(0);

      const unverified = evaluateAccountTrustTier({
        accountAgeHours: 500,
        emailVerified: false,
      });
      expect(unverified.tier).toBe("restricted");
      expect(unverified.reasons).toContain("email_unverified");
      expect(unverified.limits).toEqual(ACCOUNT_TRUST_TIER_LIMITS.restricted);
    });

    it("classifies new, standard, and trusted tiers correctly", () => {
      const brandNew = evaluateAccountTrustTier({
        accountAgeHours: 2,
        emailVerified: true,
        approvedPostsCount: 10,
      });
      expect(brandNew.tier).toBe("new");
      expect(brandNew.limits.requiresTurnstile).toBe(true);
      expect(brandNew.limits.canPostExternalLinks).toBe(false);

      const standard = evaluateAccountTrustTier({
        accountAgeHours: 72,
        emailVerified: true,
        approvedPostsCount: 5,
      });
      expect(standard.tier).toBe("standard");
      expect(standard.limits.canPostExternalLinks).toBe(true);

      const trusted = evaluateAccountTrustTier({
        accountAgeHours: 24 * 45,
        emailVerified: true,
        approvedPostsCount: 25,
        priorStrikes: 0,
      });
      expect(trusted.tier).toBe("trusted");
      expect(trusted.limits.aiGenerationsPerDay).toBe(100);

      const passkeyTrusted = evaluateAccountTrustTier({
        accountAgeHours: 24 * 10,
        emailVerified: true,
        approvedPostsCount: 12,
        hasPhoneOrPasskeyVerified: true,
      });
      expect(passkeyTrusted.tier).toBe("trusted");
    });
  });

  describe("PRJ-5022: annotateUserLinks", () => {
    it("annotates external links with nofollow ugc noopener noreferrer", () => {
      const result = annotateUserLinks(
        '<p>Visit <a href="https://spam.example/deal">deal</a> and <a href="https://meme.humza.website/about" target="_blank">about</a></p>',
        { trustedHosts: ["meme.humza.website"] }
      );
      expect(result.totalLinks).toBe(2);
      expect(result.outboundLinks).toBe(1);
      expect(result.html).toContain(
        `<a href="https://spam.example/deal" rel="${OUTBOUND_UGC_REL}">`
      );
      expect(result.html).toContain('rel="noopener noreferrer"');
      expect(result.spamFlagged).toBe(false);
    });

    it("strips unsafe hrefs and flags link spam signals", () => {
      const result = annotateUserLinks(
        [
          '<a href="javascript:alert(1)">bad</a>',
          '<a href="https://phish.bad/a">p</a>',
          '<a href="https://dup.example">1</a>',
          '<a href="https://dup.example">2</a>',
          '<a href="https://dup.example">3</a>',
        ].join(" "),
        {
          blockedDomains: ["phish.bad"],
          maxOutboundLinks: 2,
        }
      );
      expect(result.strippedUnsafeLinks).toBe(1);
      expect(result.blockedDomainLinks).toBe(1);
      expect(result.html).not.toContain("javascript:");
      expect(result.spamFlagged).toBe(true);
      expect(result.spamReasons).toEqual([
        "too_many_outbound_links",
        "blocked_domain_detected",
        "unsafe_protocol_stripped",
        "repeated_outbound_url",
      ]);
    });
  });

  describe("PRJ-5023 & PRJ-5024: report schema, protection & bulk triage SLA", () => {
    it("validates reports and strips reporter PII for non-moderator audiences", () => {
      expect(REPORT_TARGET_TYPES).toContain("meme");
      expect(REPORT_REASONS).toContain("ban_evasion");

      expect(() =>
        reportSubmissionSchema.parse({
          targetType: "meme",
          targetId: "meme_1",
          reason: "spam",
          details: "Repeating scam links",
          evidenceUrls: ["javascript:alert(1)"],
        })
      ).toThrow();

      const anonRecord = buildProtectedReportRecord(
        {
          targetType: "comment",
          targetId: "cmt_1",
          reason: "harassment",
          details: "Repeated targeted harassment",
          evidenceUrls: ["https://meme.humza.website/c/1"],
          anonymous: true,
          reporterId: "usr_secret",
        },
        {
          id: "rpt_1",
          createdAt: "2026-12-29T19:00:00.000Z",
          reporterIp: "198.51.100.5",
          reporterEmail: "r@example.com",
        }
      );
      expect(anonRecord.reporterId).toBeUndefined();

      const namedRecord = buildProtectedReportRecord(
        {
          targetType: "meme",
          targetId: "meme_9",
          reason: "doxxing",
          details: "Posted personal info",
          reporterId: "usr_reporter",
        },
        {
          id: "rpt_2",
          createdAt: "2026-12-29T19:00:00.000Z",
          reporterIp: "198.51.100.6",
          reporterEmail: "rep@example.com",
        }
      );

      const authorView = redactReportForAudience(namedRecord, "target_author");
      expect(authorView.reporterId).toBeUndefined();
      expect(authorView.details).toBeUndefined();
      expect(authorView.anonymous).toBe(true);
      expect("reporterIp" in authorView).toBe(false);

      const modView = redactReportForAudience(namedRecord, "moderator");
      expect(modView.reporterId).toBe("usr_reporter");
      expect("reporterIp" in modView).toBe(false);
      expect("reporterEmail" in modView).toBe(false);
    });

    it("prioritizes breached and high-severity items and caps bulk triage batch size", () => {
      const nowMs = Date.UTC(2026, 11, 29, 19, 0, 0);
      const result = evaluateModerationBulkTriage(
        [
          { id: "r_low", priority: "low", createdAtMs: nowMs - 60_000 },
          {
            id: "r_breached",
            priority: "high",
            createdAtMs: nowMs - (BULK_TRIAGE_SLA_MINUTES.high + 5) * 60_000,
          },
          {
            id: "r_crit_at_risk",
            priority: "critical",
            createdAtMs: nowMs - 13 * 60_000,
          },
          { id: "r_normal", priority: "normal", createdAtMs: nowMs - 60_000 },
        ],
        { nowMs, maxBatchSize: 3 }
      );

      expect(result.total).toBe(4);
      expect(result.breachedCount).toBe(1);
      expect(result.atRiskCount).toBe(1);
      expect(result.onTrackCount).toBe(2);
      expect(result.truncated).toBe(true);
      expect(result.batchIds).toEqual(["r_breached", "r_crit_at_risk", "r_normal"]);
      expect(result.items[0].recommendedQueue).toBe("immediate");
    });
  });

  describe("PRJ-5025: scoreBanEvasionRisk", () => {
    it("expires signals past retention window and never authorizes auto-ban", () => {
      const expired = scoreBanEvasionRisk({
        subnetHashMatched: true,
        deviceTokenHashMatched: true,
        emailCanonicalHashMatched: true,
        signalAgeDays: 91,
        retentionDays: 90,
      });
      expect(expired.signalExpired).toBe(true);
      expect(expired.score).toBe(0);
      expect(expired.level).toBe("none");
      expect(expired.autoBanPermitted).toBe(false);
    });

    it("discounts shared-network subnet matches and scores strong multi-signal matches", () => {
      const shared = scoreBanEvasionRisk({
        subnetHashMatched: true,
        deviceTokenHashMatched: false,
        emailCanonicalHashMatched: false,
        signalAgeDays: 5,
        isSharedNetwork: true,
      });
      expect(shared.score).toBe(5);
      expect(shared.level).toBe("none");
      expect(shared.recommendedAction).toBe("allow");

      const high = scoreBanEvasionRisk({
        subnetHashMatched: true,
        deviceTokenHashMatched: true,
        emailCanonicalHashMatched: true,
        behaviourSimilarity: 0.9,
        signalAgeDays: 2,
        linkedBannedAccountCount: 3,
      });
      expect(high.level).toBe("high");
      expect(high.recommendedAction).toBe("hold_for_review");
      expect(high.autoBanPermitted).toBe(false);
    });
  });

  describe("PRJ-5026: evaluateCostExhaustionAlarm", () => {
    it("returns ok under normal traffic and budget", () => {
      const res = evaluateCostExhaustionAlarm({
        currentCostUsd: 10,
        budgetCapUsd: 100,
        requestsPerSecond: 12,
        baselineRps: 10,
        aiGenCallsInWindow: 10,
        aiGenCapInWindow: 100,
        throttleRatio: 0.01,
      });
      expect(res.level).toBe("ok");
      expect(res.actions).toEqual(["none"]);
      expect(res.shouldPageOps).toBe(false);
      expect(res.shouldShedAiGen).toBe(false);
    });

    it("escalates on RPS spikes, AI cap saturation, and budget exhaustion", () => {
      const spike = evaluateCostExhaustionAlarm({
        currentCostUsd: 75,
        budgetCapUsd: 100,
        requestsPerSecond: 60,
        baselineRps: 10,
        throttleRatio: 0.25,
      });
      expect(spike.level).toBe("warn");
      expect(spike.actions).toContain("enable_turnstile_challenge");
      expect(spike.triggeredReasons).toContain("budget_warning");
      expect(spike.triggeredReasons).toContain("rps_spike");
      expect(spike.triggeredReasons).toContain("elevated_throttle_ratio");

      const emergency = evaluateCostExhaustionAlarm({
        currentCostUsd: 105,
        budgetCapUsd: 100,
        requestsPerSecond: 150,
        baselineRps: 10,
        aiGenCallsInWindow: 500,
        aiGenCapInWindow: 500,
      });
      expect(emergency.level).toBe("emergency");
      expect(emergency.shouldPageOps).toBe(true);
      expect(emergency.shouldShedAiGen).toBe(true);
      expect(emergency.actions).toContain("freeze_paid_ai_and_rate_limit");
    });
  });
});
