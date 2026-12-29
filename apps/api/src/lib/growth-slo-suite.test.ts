import { describe, expect, it } from "vitest";
import {
  ALLOWED_SCREENSHOT_MIME_TYPES,
  CORE_EXPERIMENTS,
  DEFAULT_CHALLENGE_THEMES,
  DEFAULT_SLO_THRESHOLDS,
  DEFAULT_WATERMARK_CONFIG,
  FEEDBACK_CATEGORIES,
  MAX_FEEDBACK_MESSAGE_LENGTH,
  MAX_SCREENSHOT_BYTES,
  MIN_FEEDBACK_MESSAGE_LENGTH,
  WATERMARK_POSITIONS,
  assignCoreExperiments,
  assignExperimentVariant,
  buildSentryEnvelope,
  buildShareLandingPayload,
  buildWeeklyChallengeSchedule,
  evaluateSloThresholds,
  formatSocialProofCounter,
  formatSocialProofList,
  getExperimentBucket,
  parseSentryDsn,
  redactFeedbackPii,
  resolveWatermarkConfig,
  validateExperimentSpec,
  validateFeedbackSubmission,
  type ExperimentSpec,
} from "./growth-slo-suite";

const TEST_SYNTHETIC_DSN =
  "https://00000000000000000000000000000000@sentry.example.invalid/42";

describe("resolveWatermarkConfig", () => {
  it("defaults to optional watermark OFF with no forced branding", () => {
    const config = resolveWatermarkConfig();
    expect(config).toEqual(DEFAULT_WATERMARK_CONFIG);
    expect(config.enabled).toBe(false);
    expect(config.optional).toBe(true);
    expect(config.userCanToggle).toBe(true);
    expect(config.forcedForFreeTier).toBe(false);
    expect(config.source).toBe("default_off");
  });

  it("lets explicit user preference override experiment default", () => {
    const optOut = resolveWatermarkConfig({
      userPreference: false,
      experimentEnabled: true,
    });
    expect(optOut.enabled).toBe(false);
    expect(optOut.source).toBe("user_preference");

    const optIn = resolveWatermarkConfig({
      userPreference: true,
      experimentEnabled: false,
    });
    expect(optIn.enabled).toBe(true);
    expect(optIn.source).toBe("user_preference");
  });

  it("applies experiment default when user has not chosen, clamping opacity and label", () => {
    const config = resolveWatermarkConfig({
      experimentEnabled: true,
      label: "   " + "A".repeat(60),
      position: "top-left",
      opacity: 2.5,
    });
    expect(config.enabled).toBe(true);
    expect(config.source).toBe("experiment");
    expect(config.label.length).toBe(40);
    expect(config.position).toBe("top-left");
    expect(config.opacity).toBe(1);
    expect(WATERMARK_POSITIONS).toContain(config.position);
  });

  it("falls back safely on invalid position, empty label, and sub-minimum opacity", () => {
    const config = resolveWatermarkConfig({
      label: "   ",
      position: "center" as never,
      opacity: -1,
    });
    expect(config.label).toBe("meme.humza.website");
    expect(config.position).toBe("bottom-right");
    expect(config.opacity).toBe(0.1);
  });
});

describe("formatSocialProofCounter / formatSocialProofList", () => {
  it("hides unverified counts even when positive", () => {
    const result = formatSocialProofCounter({
      metric: "remixes",
      count: 2500,
      verified: false,
    });
    expect(result.visible).toBe(false);
    expect(result.reason).toBe("unverified");
    expect(result.label).toBeNull();
    expect(result.displayCount).toBeNull();
  });

  it("hides zero, negative, null, undefined, and NaN counts", () => {
    for (const badCount of [0, -5, null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = formatSocialProofCounter({
        metric: "exports",
        count: badCount,
        verified: true,
      });
      expect(result.visible).toBe(false);
      expect(result.reason).toBe("zero_or_invalid");
      expect(result.label).toBeNull();
    }
  });

  it("hides counts below optional minThreshold", () => {
    const result = formatSocialProofCounter({
      metric: "shares",
      count: 4,
      verified: true,
      minThreshold: 5,
    });
    expect(result.visible).toBe(false);
    expect(result.reason).toBe("below_threshold");
  });

  it("formats verified positive counts cleanly with singular/plural and compact units", () => {
    expect(
      formatSocialProofCounter({ metric: "remixes", count: 1, verified: true })
    ).toMatchObject({ visible: true, displayCount: "1", label: "1 remix", reason: "shown" });

    expect(
      formatSocialProofCounter({ metric: "exports", count: 1250, verified: true })
    ).toMatchObject({
      visible: true,
      displayCount: "1.2K",
      label: "1.2K exports",
      reason: "shown",
    });

    expect(
      formatSocialProofCounter({ metric: "shares", count: 2_000_000, verified: true })
    ).toMatchObject({
      visible: true,
      displayCount: "2M",
      label: "2M shares",
      reason: "shown",
    });
  });

  it("omits hidden items from formatSocialProofList", () => {
    const list = formatSocialProofList([
      { metric: "remixes", count: 0, verified: true },
      { metric: "exports", count: 500, verified: false },
      { metric: "shares", count: 12, verified: true },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe("12 shares");
  });
});

describe("buildShareLandingPayload", () => {
  it("builds conversion-focused URLs, OG metadata, CTAs, and honest social proof", () => {
    const payload = buildShareLandingPayload({
      slug: "patch-notes-v2",
      title: "Monday deploy vibes",
      templateId: "tpl-two-panel",
      templateName: "Two Panel Contrast",
      imageUrl: "https://meme.humza.website/cdn/patch-notes-v2.png",
      caption: "Shipped on Friday, debugged on Monday.",
      creatorHandle: "humza_demo",
      remixCount: 14,
      exportCount: 0,
      shareCount: 99,
      countsVerified: true,
    });

    expect(payload.canonicalUrl).toBe("https://meme.humza.website/m/patch-notes-v2");
    expect(payload.remixUrl).toBe(
      "https://meme.humza.website/editor?template=tpl-two-panel&remix=patch-notes-v2"
    );
    expect(payload.creatorHandle).toBe("@humza_demo");
    expect(payload.watermarkFreeBadge).toBe(true);
    expect(payload.noSignupRequiredBadge).toBe(true);
    expect(payload.ctas.map((c) => c.id)).toEqual(["remix", "create_own", "copy_link"]);
    expect(payload.ctas[0].role).toBe("primary");
    expect(payload.og.siteName).toBe("meme.humza.website");
    // Export count 0 is omitted honestly; remixes and shares remain visible.
    expect(payload.socialProof.map((s) => s.label)).toEqual(["14 remixes", "99 shares"]);
  });

  it("hides all social proof when countsVerified is false or omitted", () => {
    const payload = buildShareLandingPayload({
      slug: "unverified-demo",
      title: "Demo",
      templateId: "tpl-1",
      templateName: "Classic",
      imageUrl: "https://meme.humza.website/cdn/demo.png",
      remixCount: 420,
      exportCount: 1337,
    });
    expect(payload.socialProof).toEqual([]);
  });

  it("rejects unsafe imageUrl schemes and invalid slugs", () => {
    expect(() =>
      buildShareLandingPayload({
        slug: "../bad",
        title: "Test",
        templateId: "tpl-1",
        templateName: "Classic",
        imageUrl: "https://meme.humza.website/cdn/a.png",
      })
    ).toThrow(/slug/i);

    expect(() =>
      buildShareLandingPayload({
        slug: "ok-slug",
        title: "Test",
        templateId: "tpl-1",
        templateName: "Classic",
        imageUrl: "javascript:alert(1)",
      })
    ).toThrow(/imageUrl/i);
  });
});

describe("buildWeeklyChallengeSchedule", () => {
  it("normalizes mid-week start dates to UTC Monday and rotates themes", () => {
    const schedule = buildWeeklyChallengeSchedule({
      startDateIso: "2026-12-30T15:30:00.000Z", // Wednesday
      weeks: 8,
    });

    expect(schedule.cadence).toBe("weekly");
    expect(schedule.timezone).toBe("UTC");
    expect(schedule.startMondayIso).toBe("2026-12-28T00:00:00.000Z");
    expect(schedule.totalWeeks).toBe(8);
    expect(schedule.challenges).toHaveLength(8);

    const first = schedule.challenges[0];
    expect(first.weekKey).toBe("2026-W53");
    expect(first.themeId).toBe(DEFAULT_CHALLENGE_THEMES[0].id);
    expect(first.startsAt).toBe("2026-12-28T00:00:00.000Z");
    expect(first.submissionsCloseAt).toBe("2027-01-03T23:59:59.999Z");
    expect(first.spotlightAt).toBe("2027-01-04T16:00:00.000Z");
    expect(first.remixUrl).toContain("challenge=2026-W53");

    // Rotates cleanly after DEFAULT_CHALLENGE_THEMES.length (6)
    expect(schedule.challenges[6].themeId).toBe(DEFAULT_CHALLENGE_THEMES[0].id);
    expect(schedule.challenges[1].weekKey).toBe("2027-W01");
  });

  it("clamps weeks to 1..12 and rejects invalid dates or empty themes", () => {
    expect(
      buildWeeklyChallengeSchedule({ startDateIso: "2026-01-05T00:00:00Z", weeks: 99 })
        .totalWeeks
    ).toBe(12);
    expect(
      buildWeeklyChallengeSchedule({ startDateIso: "2026-01-05T00:00:00Z", weeks: 0 })
        .totalWeeks
    ).toBe(1);
    expect(() =>
      buildWeeklyChallengeSchedule({ startDateIso: "not-a-date" })
    ).toThrow();
    expect(() =>
      buildWeeklyChallengeSchedule({ startDateIso: "2026-01-05T00:00:00Z", themes: [] })
    ).toThrow();
  });
});

describe("experiments & deterministic assignment", () => {
  it("defines valid core experiments for watermark, remix CTA, and onboarding", () => {
    expect(CORE_EXPERIMENTS.map((e) => e.key)).toEqual([
      "watermark_default_opt_in",
      "remix_cta_copy",
      "onboarding_flow",
    ]);
    for (const spec of CORE_EXPERIMENTS) {
      expect(validateExperimentSpec(spec)).toEqual({ valid: true, errors: [] });
    }
    // Watermark experiment never forces watermark ON by default.
    for (const variant of CORE_EXPERIMENTS[0].variants) {
      expect(variant.payload.watermarkDefaultEnabled).toBe(false);
    }
  });

  it("rejects malformed experiment specs", () => {
    const badSpec: ExperimentSpec = {
      key: "bad",
      name: "Bad",
      hypothesis: "Test",
      status: "running",
      primaryMetric: "m",
      guardrailMetrics: [],
      requiresConsent: false,
      variants: [
        { key: "dup", label: "A", weight: 40, payload: {} },
        { key: "dup", label: "B", weight: 40, payload: {} },
      ],
    };
    const res = validateExperimentSpec(badSpec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("duplicate"))).toBe(true);
    expect(res.errors.some((e) => e.includes("sum to 100"))).toBe(true);
  });

  it("assigns deterministically and respects consent & paused status", () => {
    const bucketA = getExperimentBucket("remix_cta_copy", "session-abc");
    const bucketB = getExperimentBucket("remix_cta_copy", "session-abc");
    expect(bucketA).toBe(bucketB);
    expect(bucketA).toBeGreaterThanOrEqual(0);
    expect(bucketA).toBeLessThan(100);

    const noConsent = assignCoreExperiments("session-abc", { consentGranted: false });
    expect(noConsent.onboarding_flow.assigned).toBe(false);
    expect(noConsent.onboarding_flow.reason).toBe("consent_not_granted");
    expect(noConsent.onboarding_flow.variantKey).toBe("control");
    expect(noConsent.remix_cta_copy.assigned).toBe(true);

    const withConsent = assignCoreExperiments("session-abc", {
      consentGranted: true,
      overrides: { watermark_default_opt_in: "treatment" },
    });
    expect(withConsent.onboarding_flow.assigned).toBe(true);
    expect(withConsent.onboarding_flow.reason).toBe("deterministic_bucket");
    expect(withConsent.watermark_default_opt_in.variantKey).toBe("treatment");
    expect(withConsent.watermark_default_opt_in.reason).toBe("override");

    const paused = assignExperimentVariant({
      spec: { ...CORE_EXPERIMENTS[1], status: "paused" },
      subjectId: "session-abc",
    });
    expect(paused.assigned).toBe(false);
    expect(paused.reason).toBe("experiment_not_running");
  });
});

describe("parseSentryDsn / buildSentryEnvelope", () => {
  it("fails closed when SENTRY_DSN is missing or invalid", () => {
    for (const missing of [undefined, null, "", "   "]) {
      const res = buildSentryEnvelope({
        dsn: missing,
        error: new Error("boom"),
      });
      expect(res.sent).toBe(false);
      expect(res.reason).toBe("dsn_missing");
      expect(res.body).toBeNull();
      expect(res.envelopeUrl).toBeNull();
    }

    for (const invalid of ["not-a-url", "ftp://key@host/12", "https://no-project@host/", "https://key@host/abc"]) {
      expect(parseSentryDsn(invalid)).toBeNull();
      const res = buildSentryEnvelope({ dsn: invalid, error: "fail" });
      expect(res.sent).toBe(false);
      expect(res.reason).toBe("dsn_invalid");
    }
  });

  it("parses valid synthetic DSN and builds redacted 3-line NDJSON envelope", () => {
    const parsed = parseSentryDsn(TEST_SYNTHETIC_DSN);
    expect(parsed).not.toBeNull();
    expect(parsed?.envelopeUrl).toBe("https://sentry.example.invalid/api/42/envelope/");
    expect(parsed?.projectId).toBe("42");

    const err = new TypeError(
      "Failed for alice@example.com using Bearer supersecret.jwt and meme_live_1234567890"
    );
    const res = buildSentryEnvelope({
      dsn: TEST_SYNTHETIC_DSN,
      error: err,
      environment: "staging",
      release: "meme@1.0.0",
      requestId: "req_123",
      route: "/api/v1/memes",
      method: "post",
      tags: { authorization: "should-hide", surface: "api" },
      extra: {
        email: "hidden@example.com",
        note: "client ip 192.168.1.42",
      },
      eventId: "0123456789abcdef0123456789abcdef",
      timestampIso: "2026-12-29T19:00:00.000Z",
    });

    expect(res.sent).toBe(true);
    if (!res.sent) return;

    expect(res.envelopeUrl).toBe("https://sentry.example.invalid/api/42/envelope/");
    expect(res.headers["Content-Type"]).toBe("application/x-sentry-envelope");
    expect(res.headers["X-Sentry-Auth"]).toContain("sentry_version=7");

    const lines = res.body.split("\n");
    expect(lines).toHaveLength(3);

    const envelopeHeader = JSON.parse(lines[0]);
    const itemHeader = JSON.parse(lines[1]);
    const payload = JSON.parse(lines[2]);

    expect(envelopeHeader.event_id).toBe("0123456789abcdef0123456789abcdef");
    expect(itemHeader.type).toBe("event");
    expect(itemHeader.length).toBe(new TextEncoder().encode(lines[2]).byteLength);
    expect(payload.exception.values[0].type).toBe("TypeError");
    expect(payload.exception.values[0].value).not.toContain("alice@example.com");
    expect(payload.exception.values[0].value).not.toContain("supersecret.jwt");
    expect(payload.exception.values[0].value).not.toContain("meme_live_1234567890");
    expect(payload.tags.authorization).toBe("[REDACTED]");
    expect(payload.extra.email).toBe("[REDACTED]");
    expect(payload.extra.note).toBe("client ip [REDACTED_IP]");
  });
});

describe("evaluateSloThresholds", () => {
  it("reports healthy when all metrics meet default SLOs", () => {
    const res = evaluateSloThresholds({
      totalRequests: 1000,
      errorCount: 2, // 0.2%
      totalExports: 200,
      exportFailures: 1, // 0.5%
      apiLatencyP95Ms: 180,
      uptimePct: 99.98,
    });
    expect(res.overallSeverity).toBe("healthy");
    expect(res.shouldAlert).toBe(false);
    expect(res.shouldPage).toBe(false);
    expect(res.breaches).toEqual([]);
  });

  it("triggers warning alerts without paging and avoids false alarms on tiny samples", () => {
    const res = evaluateSloThresholds({
      totalRequests: 5,
      errorCount: 5, // 100% but below minSample=20
      totalExports: 4,
      exportFailures: 2, // 50% but below minSample=10
      apiLatencyP95Ms: 550, // > 400 warning
      uptimePct: 99.85, // < 99.9 warning
    });
    expect(res.metrics.errorRatePct.severity).toBe("insufficient_sample");
    expect(res.metrics.exportFailureRatePct.severity).toBe("insufficient_sample");
    expect(res.metrics.apiLatencyP95Ms.severity).toBe("warning");
    expect(res.metrics.uptimePct.severity).toBe("warning");
    expect(res.overallSeverity).toBe("warning");
    expect(res.shouldAlert).toBe(true);
    expect(res.shouldPage).toBe(false);
    expect(res.breaches).toHaveLength(2);
  });

  it("pages on critical breaches across error rate, export failures, latency, or uptime", () => {
    const res = evaluateSloThresholds({
      totalRequests: 100,
      errorCount: 8, // 8% > 5%
      totalExports: 50,
      exportFailures: 3, // 6% > 3%
      apiLatencyP95Ms: 1200, // > 1000
      uptimePct: 99.1, // < 99.5
    });
    expect(res.overallSeverity).toBe("critical");
    expect(res.shouldAlert).toBe(true);
    expect(res.shouldPage).toBe(true);
    expect(res.breaches).toHaveLength(4);
    expect(DEFAULT_SLO_THRESHOLDS.apiLatencyP95Ms.critical).toBe(1000);
  });
});

describe("redactFeedbackPii / validateFeedbackSubmission", () => {
  it("redacts emails, phones, IPv4 addresses, Bearer tokens, and API keys", () => {
    const { redacted, redactions } = redactFeedbackPii(
      "Contact me@example.com or 555-234-5678 from 10.0.0.9 with Bearer tok_abc and meme_abcd1234efgh"
    );
    expect(redacted).not.toContain("me@example.com");
    expect(redacted).not.toContain("555-234-5678");
    expect(redacted).not.toContain("10.0.0.9");
    expect(redacted).not.toContain("tok_abc");
    expect(redacted).not.toContain("meme_abcd1234efgh");
    expect(redactions).toEqual(
      expect.arrayContaining(["email", "phone", "ip_address", "bearer_token", "api_key"])
    );
  });

  it("rejects screenshots when explicit consent is missing", () => {
    const res = validateFeedbackSubmission({
      category: "bug",
      message: "Export button clipped on mobile viewport",
      screenshot: {
        mimeType: "image/png",
        sizeBytes: 12_345,
        consentGranted: false,
      },
    });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("screenshot_consent_required"))).toBe(true);
  });

  it("accepts valid submission with consented screenshot, strips query strings, and masks opted-in email", () => {
    const res = validateFeedbackSubmission({
      category: FEEDBACK_CATEGORIES[0],
      message: "Bug when saving with email bob@example.com in caption.",
      stepsToReproduce: "Call API with meme_secret_1234567890",
      pageUrl: "https://meme.humza.website/editor?token=secret-query#frag",
      rating: 4,
      contactEmail: "bob@example.com",
      allowFollowUp: true,
      screenshot: {
        mimeType: ALLOWED_SCREENSHOT_MIME_TYPES[0],
        sizeBytes: 1024,
        consentGranted: true,
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
    });

    expect(res.valid).toBe(true);
    if (!res.valid) return;

    expect(res.submission.pagePathUrl).toBe("https://meme.humza.website/editor");
    expect(res.submission.message).not.toContain("bob@example.com");
    expect(res.submission.stepsToReproduce).not.toContain("meme_secret_1234567890");
    expect(res.submission.contactEmailMasked).toBe("b***@example.com");
    expect(res.submission.screenshot?.consentGranted).toBe(true);
    expect(res.submission.piiRedactions).toEqual(
      expect.arrayContaining(["email", "api_key"])
    );
  });

  it("drops contactEmail when follow-up consent is false and validates bounds", () => {
    const dropped = validateFeedbackSubmission({
      category: "ux_issue",
      message: "Love the clean export flow!",
      contactEmail: "anon@example.com",
      allowFollowUp: false,
    });
    expect(dropped.valid).toBe(true);
    if (dropped.valid) {
      expect(dropped.submission.contactEmailMasked).toBeNull();
      expect(dropped.submission.piiRedactions).toContain("contact_email_dropped");
    }

    const invalid = validateFeedbackSubmission({
      category: "invalid_cat",
      message: "a".repeat(MIN_FEEDBACK_MESSAGE_LENGTH - 1),
      rating: 9,
      pageUrl: "javascript:void(0)",
      screenshot: {
        mimeType: "image/svg+xml",
        sizeBytes: MAX_SCREENSHOT_BYTES + 1,
        consentGranted: true,
        dataUrl: "data:text/html;base64,AAAA",
      },
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(5);

    const tooLong = validateFeedbackSubmission({
      category: "other",
      message: "x".repeat(MAX_FEEDBACK_MESSAGE_LENGTH + 1),
    });
    expect(tooLong.valid).toBe(false);
  });
});
