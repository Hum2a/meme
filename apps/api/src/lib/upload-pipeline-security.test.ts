import { describe, expect, it } from "vitest";
import {
  assertPrivateR2BucketConfig,
  buildSignedR2Url,
  canServeUploadPublicly,
  createQuarantineItem,
  evaluateHotlinkRequest,
  GENERIC_VERIFICATION_RESPONSE_MESSAGE,
  ImmutableAdminAuditStore,
  InMemoryBandwidthQuotaGuard,
  InMemoryVerificationAbuseGuard,
  scanUploadFailClosed,
  signWebhookPayload,
  transitionQuarantineState,
  UnconfiguredMalwareScanner,
  validateCallbackTargetUrl,
  validateTranscodeLimits,
  validateUploadConsent,
  verifySignedR2Url,
  verifyWebhookCallbackRequest,
  type AuditAlertEvent,
  type MalwareScanner,
} from "./upload-pipeline-security";

/* -------------------------------------------------------------------------- */
/* PRJ-4991: Password Reset / Email Verification Anti-Abuse                   */
/* -------------------------------------------------------------------------- */

describe("InMemoryVerificationAbuseGuard (PRJ-4991)", () => {
  it("issues single-use hashed token and returns generic message", async () => {
    const guard = new InMemoryVerificationAbuseGuard();
    const t0 = 1_700_000_000_000;

    const issued = await guard.issue({
      kind: "password_reset",
      email: "User@Example.COM ",
      ip: "203.0.113.10",
      nowMs: t0,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.email).toBe("user@example.com");
    expect(issued.publicMessage).toBe(GENERIC_VERIFICATION_RESPONSE_MESSAGE);

    const verified = await guard.verify({
      kind: "password_reset",
      email: "user@example.com",
      token: issued.token,
      nowMs: t0 + 1000,
    });
    expect(verified).toEqual({
      ok: true,
      kind: "password_reset",
      email: "user@example.com",
      issuedAtMs: t0,
    });

    const replay = await guard.verify({
      kind: "password_reset",
      email: "user@example.com",
      token: issued.token,
      nowMs: t0 + 2000,
    });
    expect(replay).toEqual({ ok: false, error: "already_used" });
  });

  it("enforces resend cooldown, per-email cap, and per-IP cap", async () => {
    const guard = new InMemoryVerificationAbuseGuard({
      resendCooldownMs: 60_000,
      maxRequestsPerEmailPerWindow: 2,
      maxRequestsPerIpPerWindow: 3,
      windowMs: 3_600_000,
    });
    const t0 = 1_700_000_000_000;

    const first = await guard.issue({
      kind: "email_verify",
      email: "a@example.com",
      ip: "198.51.100.5",
      nowMs: t0,
    });
    expect(first.ok).toBe(true);

    const cooldown = await guard.issue({
      kind: "email_verify",
      email: "a@example.com",
      ip: "198.51.100.5",
      nowMs: t0 + 10_000,
    });
    expect(cooldown.ok).toBe(false);
    if (!cooldown.ok) {
      expect(cooldown.error).toBe("cooldown");
      expect(cooldown.retryAfterMs).toBe(50_000);
      expect(cooldown.publicMessage).toBe(GENERIC_VERIFICATION_RESPONSE_MESSAGE);
    }

    const second = await guard.issue({
      kind: "email_verify",
      email: "a@example.com",
      ip: "198.51.100.5",
      nowMs: t0 + 60_000,
    });
    expect(second.ok).toBe(true);

    // First token must now be superseded.
    if (first.ok) {
      const oldCheck = await guard.verify({
        kind: "email_verify",
        email: "a@example.com",
        token: first.token,
        nowMs: t0 + 61_000,
      });
      expect(oldCheck).toEqual({ ok: false, error: "superseded" });
    }

    const thirdEmail = await guard.issue({
      kind: "email_verify",
      email: "a@example.com",
      ip: "198.51.100.5",
      nowMs: t0 + 120_000,
    });
    expect(thirdEmail.ok).toBe(false);
    if (!thirdEmail.ok) {
      expect(thirdEmail.error).toBe("email_rate_limited");
    }

    // Consume 3rd IP slot with a different email, then 4th fails ip_rate_limited.
    const otherOk = await guard.issue({
      kind: "email_verify",
      email: "b@example.com",
      ip: "198.51.100.5",
      nowMs: t0 + 125_000,
    });
    expect(otherOk.ok).toBe(true);

    const ipLimited = await guard.issue({
      kind: "email_verify",
      email: "c@example.com",
      ip: "198.51.100.5",
      nowMs: t0 + 130_000,
    });
    expect(ipLimited.ok).toBe(false);
    if (!ipLimited.ok) {
      expect(ipLimited.error).toBe("ip_rate_limited");
    }
  });

  it("expires tokens and locks out after max failed verify attempts", async () => {
    const guard = new InMemoryVerificationAbuseGuard({
      passwordResetTtlMs: 5_000,
      maxVerifyAttempts: 2,
    });
    const t0 = 1_700_000_000_000;

    const issued = await guard.issue({
      kind: "password_reset",
      email: "lock@example.com",
      nowMs: t0,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(
      await guard.verify({
        kind: "password_reset",
        email: "lock@example.com",
        token: "wrong-1",
        nowMs: t0 + 100,
      })
    ).toEqual({ ok: false, error: "invalid_token" });

    expect(
      await guard.verify({
        kind: "password_reset",
        email: "lock@example.com",
        token: "wrong-2",
        nowMs: t0 + 200,
      })
    ).toEqual({ ok: false, error: "attempts_exceeded" });

    // Even valid token is rejected once attempts are exceeded.
    expect(
      await guard.verify({
        kind: "password_reset",
        email: "lock@example.com",
        token: issued.token,
        nowMs: t0 + 300,
      })
    ).toEqual({ ok: false, error: "attempts_exceeded" });

    const expIssued = await guard.issue({
      kind: "password_reset",
      email: "exp@example.com",
      nowMs: t0,
    });
    expect(expIssued.ok).toBe(true);
    if (!expIssued.ok) return;

    expect(
      await guard.verify({
        kind: "password_reset",
        email: "exp@example.com",
        token: expIssued.token,
        nowMs: t0 + 5_000,
      })
    ).toEqual({ ok: false, error: "expired" });

    expect(guard.pruneExpired(t0 + 6_000)).toBeGreaterThanOrEqual(1);
  });

  it("rejects malformed email addresses", async () => {
    const guard = new InMemoryVerificationAbuseGuard();
    const res = await guard.issue({ kind: "password_reset", email: "not-an-email" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("invalid_email");
    }
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-4994: Immutable Searchable Admin Audit Store                           */
/* -------------------------------------------------------------------------- */

describe("ImmutableAdminAuditStore (PRJ-4994)", () => {
  it("appends frozen hash-chained records, strips secrets, and triggers alerts", async () => {
    const alerts: AuditAlertEvent[] = [];
    const store = new ImmutableAdminAuditStore({
      onSensitiveAction: (alert) => alerts.push(alert),
    });

    const r1 = await store.append({
      actorId: "mod_1",
      actorRole: "moderator",
      action: "queue.reviewed",
      targetType: "queue_item",
      targetId: "q_10",
      metadata: { note: "checked", token: "secret-should-be-stripped" },
      timestamp: "2026-12-29T10:00:00.000Z",
    });

    const r2 = await store.append({
      actorId: "owner_1",
      actorRole: "owner",
      action: "role.changed",
      targetType: "user",
      targetId: "u_42",
      ipTruncated: "203.0.113.0",
      metadata: { from: "user", to: "moderator", nested: { password: "pw", ok: true } },
      timestamp: "2026-12-29T10:05:00.000Z",
    });

    expect(Object.isFrozen(r1)).toBe(true);
    expect(r1.metadata).toEqual({ note: "checked" });
    expect(r2.prevHash).toBe(r1.entryHash);
    expect(r2.sensitive).toBe(true);
    expect(r2.severity).toBe("critical");
    expect((r2.metadata?.nested as Record<string, unknown>)).toEqual({ ok: true });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].action).toBe("role.changed");
    expect(alerts[0].auditId).toBe(r2.id);

    expect(await store.verifyIntegrity()).toEqual({ valid: true, checkedCount: 2 });
    expect(store.size()).toBe(2);
    expect(store.getAlerts()).toHaveLength(1);

    // Search filters
    expect(store.search({ sensitiveOnly: true }).map((r) => r.id)).toEqual([r2.id]);
    expect(store.search({ query: "q_10" }).map((r) => r.id)).toEqual([r1.id]);
    expect(
      store.search({
        fromMs: Date.parse("2026-12-29T10:01:00.000Z"),
        toMs: Date.parse("2026-12-29T10:10:00.000Z"),
      }).map((r) => r.id)
    ).toEqual([r2.id]);
    expect(store.getById(r1.id)?.action).toBe("queue.reviewed");
  });

  it("rejects incomplete audit inputs", async () => {
    const store = new ImmutableAdminAuditStore();
    await expect(
      store.append({
        actorId: "",
        actorRole: "admin",
        action: "flag.toggled",
        targetType: "flag",
        targetId: "x",
      })
    ).rejects.toThrow();
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-4998: Malware Scan Interface Failing Closed                            */
/* -------------------------------------------------------------------------- */

describe("scanUploadFailClosed (PRJ-4998)", () => {
  const sampleInput = {
    bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    sha256Hex: "a".repeat(64),
    contentType: "image/png",
  };

  it("fails closed when scanner is missing or unconfigured", async () => {
    const noScanner = await scanUploadFailClosed(sampleInput, undefined, 100);
    expect(noScanner.ok).toBe(false);
    expect(noScanner.verdict).toBe("scanner_unconfigured");
    expect(noScanner.failClosed).toBe(true);

    const defaultRes = await scanUploadFailClosed(
      sampleInput,
      new UnconfiguredMalwareScanner(),
      100
    );
    expect(defaultRes.ok).toBe(false);
    expect(defaultRes.verdict).toBe("scanner_unconfigured");
    expect(defaultRes.failClosed).toBe(true);
  });

  it("fails closed when scanner throws or reports infection", async () => {
    const throwing: MalwareScanner = {
      name: "broken-av",
      async scan() {
        throw new Error("timeout");
      },
    };
    const errRes = await scanUploadFailClosed(sampleInput, throwing, 200);
    expect(errRes.ok).toBe(false);
    expect(errRes.verdict).toBe("error");
    expect(errRes.failClosed).toBe(true);
    expect(errRes.detail).toBe("timeout");

    const infected: MalwareScanner = {
      name: "mock-av",
      async scan() {
        return {
          ok: false,
          verdict: "infected",
          scanner: "mock-av",
          scannedAtMs: 300,
          failClosed: true,
          signature: "EICAR-Test",
        };
      },
    };
    const infRes = await scanUploadFailClosed(sampleInput, infected, 300);
    expect(infRes.ok).toBe(false);
    expect(infRes.verdict).toBe("infected");
    expect(infRes.signature).toBe("EICAR-Test");
  });

  it("returns ok=true only when scanner reports clean verdict", async () => {
    const clean: MalwareScanner = {
      name: "mock-av",
      async scan() {
        return {
          ok: true,
          verdict: "clean",
          scanner: "mock-av",
          scannedAtMs: 400,
          failClosed: false,
        };
      },
    };
    const res = await scanUploadFailClosed(sampleInput, clean, 400);
    expect(res).toEqual({
      ok: true,
      verdict: "clean",
      scanner: "mock-av",
      scannedAtMs: 400,
      failClosed: false,
    });
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-4999: Quarantine Pipeline State Machine                                */
/* -------------------------------------------------------------------------- */

describe("Quarantine pipeline state machine (PRJ-4999)", () => {
  it("walks valid lifecycle received -> validated -> scanning -> clean -> published -> quarantined -> deleted", () => {
    let item = createQuarantineItem({
      id: "up_1",
      storageKey: "uploads/abc.png",
      sha256Hex: "b".repeat(64),
      contentType: "image/png",
      sizeBytes: 1024,
      actor: "system",
      nowMs: 1,
    });
    expect(canServeUploadPublicly(item)).toBe(false);

    const s1 = transitionQuarantineState(item, {
      to: "validated",
      actor: "validator",
      reason: "magic_bytes_ok",
      nowMs: 2,
    });
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;
    item = s1.item;

    const s2 = transitionQuarantineState(item, {
      to: "scanning",
      actor: "scanner",
      reason: "scan_started",
      nowMs: 3,
    });
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;
    item = s2.item;

    // Cannot mark clean without scanClean=true
    const badClean = transitionQuarantineState(item, {
      to: "clean",
      actor: "scanner",
      reason: "missing_flag",
      nowMs: 4,
    });
    expect(badClean.ok).toBe(false);
    if (!badClean.ok) expect(badClean.error).toBe("scan_not_clean");

    const s3 = transitionQuarantineState(item, {
      to: "clean",
      actor: "scanner",
      reason: "scan_passed",
      scanClean: true,
      nowMs: 5,
    });
    expect(s3.ok).toBe(true);
    if (!s3.ok) return;
    item = s3.item;
    expect(canServeUploadPublicly(item)).toBe(false);

    const s4 = transitionQuarantineState(item, {
      to: "published",
      actor: "publisher",
      reason: "promoted",
      nowMs: 6,
    });
    expect(s4.ok).toBe(true);
    if (!s4.ok) return;
    item = s4.item;
    expect(canServeUploadPublicly(item)).toBe(true);

    // Post-publish quarantine takes item offline immediately.
    const s5 = transitionQuarantineState(item, {
      to: "quarantined",
      actor: "mod_1",
      reason: "abuse_report",
      nowMs: 7,
    });
    expect(s5.ok).toBe(true);
    if (!s5.ok) return;
    item = s5.item;
    expect(canServeUploadPublicly(item)).toBe(false);

    // Cannot jump straight back from quarantined to published.
    const badPub = transitionQuarantineState(item, {
      to: "published",
      actor: "mod_1",
      reason: "bypass_scan",
      nowMs: 8,
    });
    expect(badPub.ok).toBe(false);

    const s6 = transitionQuarantineState(item, {
      to: "deleted",
      actor: "mod_1",
      reason: "removed",
      nowMs: 9,
    });
    expect(s6.ok).toBe(true);
    if (!s6.ok) return;
    expect(s6.item.history).toHaveLength(7);

    // Terminal state.
    expect(
      transitionQuarantineState(s6.item, {
        to: "received",
        actor: "system",
        reason: "reopen",
      }).ok
    ).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-5000: Private R2 Bucket & Signed URL Builder/Verifier                  */
/* -------------------------------------------------------------------------- */

describe("Private R2 bucket & HMAC signed URLs (PRJ-5000)", () => {
  const secret = "r2-signing-secret-test";

  it("rejects public R2 bucket configurations", () => {
    expect(assertPrivateR2BucketConfig({ publicAccessEnabled: false })).toEqual({ ok: true });
    expect(assertPrivateR2BucketConfig({ publicAccessEnabled: true }).ok).toBe(false);
    expect(assertPrivateR2BucketConfig({ customDomainPublic: true }).ok).toBe(false);
  });

  it("builds and verifies HMAC-SHA256 signed URLs and blocks tampering/expiry", async () => {
    const nowSec = 1_700_000_000;
    const built = await buildSignedR2Url({
      baseUrl: "https://media.meme.humza.website",
      bucketKey: "private/u1/image-01.png",
      secret,
      method: "GET",
      ttlSeconds: 300,
      nowSec,
      audience: "user:u1",
      keyVersion: "v2",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const ok = await verifySignedR2Url({
      url: built.url,
      secret,
      method: "GET",
      nowSec: nowSec + 100,
      expectedAudience: "user:u1",
      expectedKeyVersion: "v2",
    });
    expect(ok).toEqual({
      ok: true,
      bucketKey: "private/u1/image-01.png",
      expiresAtSec: nowSec + 300,
      method: "GET",
    });

    // Expired
    const expired = await verifySignedR2Url({
      url: built.url,
      secret,
      nowSec: nowSec + 300,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error).toBe("expired");

    // Method mismatch
    const wrongMethod = await verifySignedR2Url({
      url: built.url,
      secret,
      method: "HEAD",
      nowSec: nowSec + 10,
    });
    expect(wrongMethod.ok).toBe(false);
    if (!wrongMethod.ok) expect(wrongMethod.error).toBe("method_mismatch");

    // Audience mismatch
    const wrongAud = await verifySignedR2Url({
      url: built.url,
      secret,
      expectedAudience: "user:other",
      nowSec: nowSec + 10,
    });
    expect(wrongAud.ok).toBe(false);
    if (!wrongAud.ok) expect(wrongAud.error).toBe("audience_mismatch");

    // Tampered key path
    const tampered = built.url.replace("image-01.png", "image-02.png");
    const badSig = await verifySignedR2Url({
      url: tampered,
      secret,
      nowSec: nowSec + 10,
    });
    expect(badSig.ok).toBe(false);
    if (!badSig.ok) expect(badSig.error).toBe("invalid_signature");

    // Path traversal & overlong TTL rejected at build
    expect(
      (
        await buildSignedR2Url({
          baseUrl: "https://media.meme.humza.website",
          bucketKey: "../etc/passwd",
          secret,
        })
      ).ok
    ).toBe(false);
    expect(
      (
        await buildSignedR2Url({
          baseUrl: "https://media.meme.humza.website",
          bucketKey: "private/ok.png",
          secret,
          ttlSeconds: 99999,
        })
      ).ok
    ).toBe(false);
    expect(
      (
        await buildSignedR2Url({
          baseUrl: "http://media.meme.humza.website",
          bucketKey: "private/ok.png",
          secret,
        })
      ).ok
    ).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-5002: Animated GIF/WebP/Video Transcoding Safety Limits                */
/* -------------------------------------------------------------------------- */

describe("validateTranscodeLimits (PRJ-5002)", () => {
  it("accepts safe animated media within limits", () => {
    const res = validateTranscodeLimits({
      mimeType: "image/gif; charset=binary",
      inputBytes: 2 * 1024 * 1024,
      width: 640,
      height: 480,
      durationMs: 4000,
      frameCount: 60,
      fps: 15,
      hasAudio: false,
      estimatedCpuMs: 1200,
    });
    expect(res).toEqual({
      ok: true,
      mimeType: "image/gif",
      estimatedFrames: 60,
      decodedPixels: 640 * 480 * 60,
    });
  });

  it("blocks disallowed MIME, oversized duration/frames/pixel budget, CPU, and audio", () => {
    expect(
      validateTranscodeLimits({
        mimeType: "image/svg+xml",
        inputBytes: 1000,
        width: 500,
        height: 500,
      }).ok
    ).toBe(false);

    const tooLong = validateTranscodeLimits({
      mimeType: "video/mp4",
      inputBytes: 1000,
      width: 640,
      height: 360,
      durationMs: 30_000,
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toBe("duration_exceeded");

    const bomb = validateTranscodeLimits({
      mimeType: "image/webp",
      inputBytes: 500_000,
      width: 2048,
      height: 2048,
      frameCount: 200,
    });
    expect(bomb.ok).toBe(false);
    if (!bomb.ok) expect(bomb.error).toBe("pixel_budget_exceeded");

    const audio = validateTranscodeLimits({
      mimeType: "video/webm",
      inputBytes: 100_000,
      width: 640,
      height: 360,
      hasAudio: true,
    });
    expect(audio.ok).toBe(false);
    if (!audio.ok) expect(audio.error).toBe("audio_not_allowed");

    const cpu = validateTranscodeLimits({
      mimeType: "video/mp4",
      inputBytes: 100_000,
      width: 640,
      height: 360,
      estimatedCpuMs: 25_000,
    });
    expect(cpu.ok).toBe(false);
    if (!cpu.ok) expect(cpu.error).toBe("cpu_budget_exceeded");
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-5004: Upload Rights / Likeness / AI-Disclosure Consent Validator       */
/* -------------------------------------------------------------------------- */

describe("validateUploadConsent (PRJ-5004)", () => {
  it("accepts fully attested original and AI-edited uploads", () => {
    const original = validateUploadConsent({
      sourceType: "original",
      rightsConfirmed: true,
      depictsIdentifiablePerson: false,
      aiGeneratedOrEdited: false,
      forPublicPublish: true,
      attestationVersion: "2026-12-v1",
      acceptedAtMs: 1234,
    });
    expect(original.ok).toBe(true);
    if (original.ok) {
      expect(original.attestation.disclosureRequired).toBe(false);
      expect(original.attestation.disclosureBadge).toBeNull();
    }

    const aiEdited = validateUploadConsent({
      sourceType: "ai_edited",
      rightsConfirmed: true,
      depictsIdentifiablePerson: true,
      likenessConsentConfirmed: true,
      aiGeneratedOrEdited: true,
      aiDisclosureAccepted: true,
      forPublicPublish: true,
      attestationVersion: "2026-12-v1",
      acceptedAtMs: 1234,
    });
    expect(aiEdited.ok).toBe(true);
    if (aiEdited.ok) {
      expect(aiEdited.attestation.disclosureRequired).toBe(true);
      expect(aiEdited.attestation.disclosureBadge).toBe("[AI-edited]");
    }
  });

  it("collects all missing consent/rights/license/minor/AI violations", () => {
    const res = validateUploadConsent({
      sourceType: "licensed",
      rightsConfirmed: false,
      depictsIdentifiablePerson: true,
      depictsMinor: true,
      aiGeneratedOrEdited: true,
      forPublicPublish: true,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const codes = res.violations.map((v) => v.code);
    expect(codes).toEqual([
      "rights_not_confirmed",
      "missing_license_reference",
      "likeness_consent_required",
      "minor_guardian_consent_required",
      "ai_disclosure_required",
      "missing_attestation_version",
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-5008: Hotlink & Bandwidth Protection Guard                             */
/* -------------------------------------------------------------------------- */

describe("Hotlink & bandwidth protection (PRJ-5008)", () => {
  it("evaluates allowed origins, wildcards, signed URLs, empty referers, and hotlinks", () => {
    const allowedOrigins = ["https://meme.humza.website", "https://*.humza.website"];

    expect(
      evaluateHotlinkRequest({
        referer: "https://meme.humza.website/m/abc",
        allowedOrigins,
      })
    ).toEqual({ allowed: true, reason: "origin_allowed" });

    expect(
      evaluateHotlinkRequest({
        referer: "https://preview.humza.website/editor",
        allowedOrigins,
      })
    ).toEqual({ allowed: true, reason: "origin_allowed" });

    expect(
      evaluateHotlinkRequest({
        referer: "https://evil.example/steal",
        allowedOrigins,
        hasValidSignature: true,
      })
    ).toEqual({ allowed: true, reason: "signed_url" });

    expect(
      evaluateHotlinkRequest({
        referer: "https://evil.example/steal",
        allowedOrigins,
      })
    ).toEqual({
      allowed: false,
      reason: "hotlink_blocked",
      sourceOrigin: "https://evil.example",
    });

    expect(
      evaluateHotlinkRequest({
        allowedOrigins,
        allowEmptyReferer: false,
      })
    ).toEqual({ allowed: false, reason: "empty_referer_blocked" });

    expect(
      evaluateHotlinkRequest({
        referer: "https://evil.example",
        allowedOrigins,
        isVerifiedCrawler: true,
      })
    ).toEqual({ allowed: true, reason: "verified_crawler" });
  });

  it("enforces bandwidth and request limits per window and resets on expiry", () => {
    const guard = new InMemoryBandwidthQuotaGuard({
      maxBytesPerWindow: 1000,
      maxRequestsPerWindow: 2,
      windowMs: 10_000,
    });
    const t0 = 1_000;

    expect(guard.consume("ip_1", 600, t0)).toEqual({
      allowed: true,
      remainingBytes: 400,
      remainingRequests: 1,
      resetAtMs: 11_000,
    });

    const overBytes = guard.consume("ip_1", 500, t0 + 100);
    expect(overBytes.allowed).toBe(false);
    if (!overBytes.allowed) expect(overBytes.reason).toBe("bandwidth_exceeded");

    expect(guard.consume("ip_1", 300, t0 + 200).allowed).toBe(true);

    const overReq = guard.consume("ip_1", 10, t0 + 300);
    expect(overReq.allowed).toBe(false);
    if (!overReq.allowed) expect(overReq.reason).toBe("request_limit_exceeded");

    // Resets in next window
    expect(guard.consume("ip_1", 600, t0 + 10_000).allowed).toBe(true);
    expect(guard.pruneExpired(t0 + 25_000)).toBe(1);
  });
});

/* -------------------------------------------------------------------------- */
/* PRJ-5010: Webhook / Callback SSRF + HMAC Signature Verifier                */
/* -------------------------------------------------------------------------- */

describe("Webhook/callback SSRF + HMAC verifier (PRJ-5010)", () => {
  it("blocks private, metadata, CGNAT, multicast, IPv6-mapped, and non-allowlisted hosts", () => {
    expect(validateCallbackTargetUrl("https://hooks.example.com/cb").ok).toBe(true);
    expect(validateCallbackTargetUrl("http://hooks.example.com/cb").ok).toBe(false);
    expect(validateCallbackTargetUrl("https://169.254.169.254/latest").ok).toBe(false);
    expect(validateCallbackTargetUrl("https://100.64.0.10/internal").ok).toBe(false);
    expect(validateCallbackTargetUrl("https://224.0.0.1/mcast").ok).toBe(false);
    expect(validateCallbackTargetUrl("https://255.255.255.255/bcast").ok).toBe(false);
    expect(validateCallbackTargetUrl("https://[::ffff:100.64.0.5]/cb").ok).toBe(false);
    expect(
      validateCallbackTargetUrl("https://other.example.com/cb", {
        allowedHosts: ["hooks.example.com"],
      }).ok
    ).toBe(false);
  });

  it("verifies valid callbacks and blocks replays and bad signatures", async () => {
    const secret = "whsec_test_5010";
    const nowSec = 1_700_000_000;
    const body = JSON.stringify({ event: "meme.published", slug: "abc" });
    const sigHeader = await signWebhookPayload(secret, nowSec, body);
    const seen = new Set<string>();

    const ok = await verifyWebhookCallbackRequest({
      callbackUrl: "https://hooks.example.com/meme",
      secret,
      signatureHeader: sigHeader,
      body,
      deliveryId: "del_1",
      seenDeliveryIds: seen,
      allowedHosts: ["hooks.example.com"],
      nowSec: nowSec + 10,
    });
    expect(ok).toEqual({
      ok: true,
      url: "https://hooks.example.com/meme",
      timestampSec: nowSec,
      deliveryId: "del_1",
    });

    const replay = await verifyWebhookCallbackRequest({
      callbackUrl: "https://hooks.example.com/meme",
      secret,
      signatureHeader: sigHeader,
      body,
      deliveryId: "del_1",
      seenDeliveryIds: seen,
      nowSec: nowSec + 10,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) {
      expect(replay.stage).toBe("replay");
      expect(replay.error).toBe("replay_detected");
    }

    const badSig = await verifyWebhookCallbackRequest({
      callbackUrl: "https://hooks.example.com/meme",
      secret,
      signatureHeader: sigHeader,
      body: JSON.stringify({ event: "tampered" }),
      deliveryId: "del_2",
      seenDeliveryIds: seen,
      nowSec: nowSec + 10,
    });
    expect(badSig.ok).toBe(false);
    if (!badSig.ok) {
      expect(badSig.stage).toBe("signature");
      expect(badSig.error).toBe("invalid_signature");
    }

    const ssrf = await verifyWebhookCallbackRequest({
      callbackUrl: "https://127.0.0.1/cb",
      secret,
      signatureHeader: sigHeader,
      body,
      nowSec: nowSec + 10,
    });
    expect(ssrf.ok).toBe(false);
    if (!ssrf.ok) {
      expect(ssrf.stage).toBe("url");
      expect(ssrf.error).toBe("ssrf_blocked");
    }
  });
});
