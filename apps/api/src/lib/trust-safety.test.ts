import { describe, expect, it } from "vitest";
import {
  ROLE_ALLOWED_ACTIONS,
  TRIAGE_SLA_MINUTES,
  TRUST_SAFETY_TARGET_TYPES,
  TrustSafetyEngine,
  calculateTriageSla,
  canModeratorPerformAction,
  computeContentHash,
  resolveContentSafetyView,
  scoreSpamRisk,
  screenTextSafety,
} from "./trust-safety";

describe("trust-safety engine (PRJ-4938..4940, PRJ-4942..4947)", () => {
  const fixedNow = Date.UTC(2026, 11, 28, 12, 0, 0);

  describe("calculateTriageSla", () => {
    it("assigns expected base priorities and SLA minutes", () => {
      const crit = calculateTriageSla("violence_threat", {}, fixedNow);
      expect(crit.priority).toBe("critical");
      expect(crit.slaMinutes).toBe(TRIAGE_SLA_MINUTES.critical);
      expect(crit.slaDueAt).toBe("2026-12-28T12:15:00.000Z");
      expect(crit.escalated).toBe(false);

      const high = calculateTriageSla("harassment", {}, fixedNow);
      expect(high.priority).toBe("high");
      expect(high.slaMinutes).toBe(120);
      expect(high.slaDueAt).toBe("2026-12-28T14:00:00.000Z");

      const normal = calculateTriageSla("spam", {}, fixedNow);
      expect(normal.priority).toBe("normal");
      expect(normal.slaMinutes).toBe(1440);

      const low = calculateTriageSla("off_topic", {}, fixedNow);
      expect(low.priority).toBe("low");
      expect(low.slaMinutes).toBe(4320);
    });

    it("escalates priority based on context signals", () => {
      const minor = calculateTriageSla("spam", { minorInvolved: true }, fixedNow);
      expect(minor.priority).toBe("critical");
      expect(minor.escalated).toBe(true);
      expect(minor.escalationReasons).toContain("minor_involved");

      const massReported = calculateTriageSla(
        "spam",
        { reporterCount: 6, priorStrikes: 2 },
        fixedNow
      );
      expect(massReported.priority).toBe("critical");
      expect(massReported.escalationReasons).toEqual([
        "multiple_reporters",
        "repeat_offender",
      ]);

      const verifiedLow = calculateTriageSla(
        "duplicate",
        { verifiedAccountTarget: true },
        fixedNow
      );
      expect(verifiedLow.priority).toBe("normal");
      expect(verifiedLow.escalationReasons).toEqual(["high_reach_target"]);
    });
  });

  describe("canModeratorPerformAction", () => {
    it("enforces role permission matrix across moderation actions", () => {
      expect(ROLE_ALLOWED_ACTIONS.junior_mod).toEqual(["hide", "warn"]);
      expect(canModeratorPerformAction("junior_mod", "hide")).toBe(true);
      expect(canModeratorPerformAction("junior_mod", "remove")).toBe(false);
      expect(canModeratorPerformAction("moderator", "remove")).toBe(true);
      expect(canModeratorPerformAction("moderator", "suspend")).toBe(false);
      expect(canModeratorPerformAction("senior_mod", "suspend")).toBe(true);
      expect(canModeratorPerformAction("senior_mod", "ban")).toBe(false);
      expect(canModeratorPerformAction("admin", "ban")).toBe(true);
    });
  });

  describe("TrustSafetyEngine reports, actions, audit log & appeals", () => {
    it("submits reports for all target types with frozen snapshots and SLA ordering", () => {
      expect(TRUST_SAFETY_TARGET_TYPES).toEqual([
        "meme",
        "comment",
        "profile",
        "collection",
      ]);

      let tick = fixedNow;
      const engine = new TrustSafetyEngine({ now: () => tick });

      const lowReport = engine.submitReport({
        targetType: "collection",
        targetId: "col_1",
        reason: "off_topic",
        details: "Wrong category",
        reporterId: "usr_1",
        snapshot: { title: "My Collection", tags: ["cats"] },
      });

      tick += 1000;
      const criticalReport = engine.submitReport({
        targetType: "comment",
        targetId: "cmt_99",
        reason: "doxxing",
        details: "Posted private address",
        reporterId: "usr_2",
        snapshot: { body: "123 Secret St", authorId: "usr_bad" },
      });

      tick += 1000;
      engine.submitReport({
        targetType: "meme",
        targetId: "meme_7",
        reason: "spam",
        details: "Duplicate promo",
        snapshot: { mediaUrl: "https://cdn.example/m.png" },
      });

      tick += 1000;
      engine.submitReport({
        targetType: "profile",
        targetId: "usr_bad",
        reason: "impersonation",
        details: "Fake brand account",
        snapshot: { title: "@official_fake" },
      });

      expect(Object.isFrozen(lowReport.snapshot)).toBe(true);
      expect(Object.isFrozen(lowReport.snapshot.tags)).toBe(true);
      expect(criticalReport.priority).toBe("critical");
      expect(criticalReport.slaMinutes).toBe(15);

      const ordered = engine.listOpenReports();
      expect(ordered.map((r) => r.priority)).toEqual([
        "critical",
        "high",
        "normal",
        "low",
      ]);
    });

    it("rejects empty report fields", () => {
      const engine = new TrustSafetyEngine({ now: () => fixedNow });
      expect(() =>
        engine.submitReport({
          targetType: "meme",
          targetId: "   ",
          reason: "spam",
          details: "spam",
          snapshot: {},
        })
      ).toThrow("targetId must be non-empty");

      expect(() =>
        engine.submitReport({
          targetType: "meme",
          targetId: "meme_1",
          reason: "spam",
          details: "  ",
          snapshot: {},
        })
      ).toThrow("details must be non-empty");
    });

    it("applies moderation actions with permission checks and immutable audit logs", () => {
      const engine = new TrustSafetyEngine({ now: () => fixedNow });
      const report = engine.submitReport({
        targetType: "meme",
        targetId: "meme_42",
        reason: "harassment",
        details: "Targeted insult",
        snapshot: { title: "Bad meme" },
      });

      // Junior mod cannot remove
      expect(() =>
        engine.applyAction({
          reportId: report.id,
          targetType: "meme",
          targetId: "meme_42",
          action: "remove",
          moderatorId: "mod_jr",
          moderatorRole: "junior_mod",
          reason: "harassment",
        })
      ).toThrow("not permitted");

      // Suspend requires positive durationHours
      expect(() =>
        engine.applyAction({
          targetType: "profile",
          targetId: "usr_7",
          action: "suspend",
          moderatorId: "mod_sr",
          moderatorRole: "senior_mod",
          reason: "repeat_offense",
          durationHours: 0,
        })
      ).toThrow("durationHours");

      const { action, auditEntry } = engine.applyAction({
        reportId: report.id,
        targetType: "meme",
        targetId: "meme_42",
        action: "remove",
        moderatorId: "mod_1",
        moderatorRole: "moderator",
        reason: "harassment",
        note: "Violates policy 3.2",
      });

      expect(action.status).toBe("active");
      expect(engine.getReport(report.id)?.status).toBe("actioned");
      expect(Object.isFrozen(auditEntry)).toBe(true);
      expect(Object.isFrozen(auditEntry.metadata)).toBe(true);

      const suspended = engine.applyAction({
        targetType: "profile",
        targetId: "usr_7",
        action: "suspend",
        moderatorId: "mod_sr",
        moderatorRole: "senior_mod",
        reason: "repeat_offense",
        durationHours: 24,
      });
      expect(suspended.action.expiresAt).toBe("2026-12-29T12:00:00.000Z");

      const banned = engine.applyAction({
        targetType: "profile",
        targetId: "usr_9",
        action: "ban",
        moderatorId: "mod_admin",
        moderatorRole: "admin",
        reason: "severe_abuse",
      });
      expect(banned.action.action).toBe("ban");

      const log = engine.getAuditLog();
      expect(Object.isFrozen(log)).toBe(true);
      expect(log.length).toBe(4);
      expect(engine.getAuditLog({ targetId: "meme_42" })).toHaveLength(2);
    });

    it("enforces appeals state machine and strict second-moderator review", () => {
      let tick = fixedNow;
      const engine = new TrustSafetyEngine({ now: () => tick });
      const report = engine.submitReport({
        targetType: "meme",
        targetId: "meme_100",
        reason: "explicit_nsfw",
        details: "Unlabeled",
        snapshot: { title: "Meme 100" },
      });

      const { action } = engine.applyAction({
        reportId: report.id,
        targetType: "meme",
        targetId: "meme_100",
        action: "hide",
        moderatorId: "mod_alice",
        moderatorRole: "moderator",
        reason: "explicit_nsfw",
      });

      tick += 1000;
      const appeal = engine.submitAppeal({
        actionId: action.id,
        appellantId: "usr_owner",
        statement: "This was satire, not NSFW",
      });
      expect(appeal.status).toBe("submitted");
      expect(engine.getReport(report.id)?.status).toBe("appealed");

      // Cannot decide directly from submitted
      expect(() =>
        engine.decideAppeal({
          appealId: appeal.id,
          reviewerId: "mod_bob",
          reviewerRole: "moderator",
          decision: "overturned",
          note: "Looks fine",
        })
      ).toThrow("must be 'under_review'");

      // Original moderator cannot claim (case/whitespace normalized)
      expect(() =>
        engine.claimAppealForReview({
          appealId: appeal.id,
          reviewerId: "  MOD_ALICE ",
          reviewerRole: "admin",
        })
      ).toThrow("Second-moderator review required");

      tick += 1000;
      const claimed = engine.claimAppealForReview({
        appealId: appeal.id,
        reviewerId: "mod_bob",
        reviewerRole: "moderator",
      });
      expect(claimed.status).toBe("under_review");
      expect(claimed.reviewerId).toBe("mod_bob");

      // Original moderator cannot decide even after claim
      expect(() =>
        engine.decideAppeal({
          appealId: appeal.id,
          reviewerId: "mod_alice",
          reviewerRole: "admin",
          decision: "upheld",
          note: "Self-confirm",
        })
      ).toThrow("Second-moderator review required");

      tick += 1000;
      const decided = engine.decideAppeal({
        appealId: appeal.id,
        reviewerId: "mod_bob",
        reviewerRole: "moderator",
        decision: "overturned",
        note: "Confirmed satire, no explicit content",
      });
      expect(decided.status).toBe("overturned");
      expect(engine.getAction(action.id)?.status).toBe("overturned");

      // Terminal state cannot be re-decided
      expect(() =>
        engine.decideAppeal({
          appealId: appeal.id,
          reviewerId: "mod_carol",
          reviewerRole: "admin",
          decision: "upheld",
          note: "Too late",
        })
      ).toThrow("Invalid appeal transition");

      // Cannot submit appeal on an already overturned action
      expect(() =>
        engine.submitAppeal({
          actionId: action.id,
          appellantId: "usr_owner",
          statement: "Appeal again",
        })
      ).toThrow("status 'overturned'");
    });

    it("upheld appeal keeps original action active and enforces reviewer role", () => {
      const engine = new TrustSafetyEngine({ now: () => fixedNow });
      const { action } = engine.applyAction({
        targetType: "profile",
        targetId: "usr_55",
        action: "suspend",
        moderatorId: "mod_sr_1",
        moderatorRole: "senior_mod",
        reason: "spam",
        durationHours: 48,
      });

      const appeal = engine.submitAppeal({
        actionId: action.id,
        appellantId: "usr_55",
        statement: "Mistake",
      });

      expect(() =>
        engine.claimAppealForReview({
          appealId: appeal.id,
          reviewerId: "mod_jr_1",
          reviewerRole: "junior_mod",
        })
      ).toThrow("not permitted");

      engine.claimAppealForReview({
        appealId: appeal.id,
        reviewerId: "mod_sr_2",
        reviewerRole: "senior_mod",
      });

      const decided = engine.decideAppeal({
        appealId: appeal.id,
        reviewerId: "mod_sr_2",
        reviewerRole: "senior_mod",
        decision: "upheld",
        note: "Logs confirm automated spam burst",
      });

      expect(decided.status).toBe("upheld");
      expect(engine.getAction(action.id)?.status).toBe("active");
    });
  });

  describe("resolveContentSafetyView", () => {
    it("returns visible safe view when not NSFW", () => {
      expect(resolveContentSafetyView({ selfLabeledNsfw: false })).toEqual({
        isNsfw: false,
        source: "none",
        effectiveSeverity: "none",
        visibility: "visible",
        shouldBlur: false,
        requiresAgeGate: false,
        canToggleReveal: false,
        label: null,
        reason: "content_safe",
      });
    });

    it("age-gates unverified viewers on self-labeled or moderated NSFW content", () => {
      const selfView = resolveContentSafetyView({
        selfLabeledNsfw: true,
        viewer: { ageVerified: false },
      });
      expect(selfView.visibility).toBe("age_gated");
      expect(selfView.requiresAgeGate).toBe(true);
      expect(selfView.shouldBlur).toBe(true);
      expect(selfView.canToggleReveal).toBe(false);
      expect(selfView.source).toBe("self_label");
      expect(selfView.label).toBe("NSFW");

      const modView = resolveContentSafetyView({
        selfLabeledNsfw: false,
        moderationFlagNsfw: true,
        viewer: {},
      });
      expect(modView.source).toBe("moderation");
      expect(modView.effectiveSeverity).toBe("explicit");
      expect(modView.label).toBe("NSFW (Moderated)");
      expect(modView.visibility).toBe("age_gated");
    });

    it("blocks confirmed minors from mature/explicit NSFW content", () => {
      const view = resolveContentSafetyView({
        selfLabeledNsfw: true,
        severity: "mature",
        viewer: { age: 16, nsfwPreference: "show" },
      });
      expect(view.visibility).toBe("hidden");
      expect(view.requiresAgeGate).toBe(true);
      expect(view.canToggleReveal).toBe(false);
      expect(view.reason).toBe("underage_blocked");
    });

    it("respects adult blur, show, and hide preferences", () => {
      const blurred = resolveContentSafetyView({
        selfLabeledNsfw: true,
        moderationFlagNsfw: true,
        viewer: { ageVerified: true },
      });
      expect(blurred.source).toBe("both");
      expect(blurred.visibility).toBe("blurred");
      expect(blurred.shouldBlur).toBe(true);
      expect(blurred.canToggleReveal).toBe(true);

      const shown = resolveContentSafetyView({
        selfLabeledNsfw: true,
        viewer: { age: 25, nsfwPreference: "show" },
      });
      expect(shown.visibility).toBe("visible");
      expect(shown.shouldBlur).toBe(false);

      const hidden = resolveContentSafetyView({
        selfLabeledNsfw: true,
        viewer: { ageVerified: true, nsfwPreference: "hide" },
      });
      expect(hidden.visibility).toBe("hidden");
      expect(hidden.canToggleReveal).toBe(false);
    });

    it("allows moderators and owners to preview without blur or age gate", () => {
      const mod = resolveContentSafetyView({
        selfLabeledNsfw: true,
        moderationFlagNsfw: true,
        viewer: { isModerator: true },
      });
      expect(mod.visibility).toBe("visible");
      expect(mod.shouldBlur).toBe(false);
      expect(mod.requiresAgeGate).toBe(false);
      expect(mod.reason).toBe("moderator_override");

      const owner = resolveContentSafetyView({
        selfLabeledNsfw: true,
        viewer: { isOwner: true },
      });
      expect(owner.visibility).toBe("visible");
      expect(owner.reason).toBe("owner_preview");
    });
  });

  describe("computeContentHash & scoreSpamRisk", () => {
    it("produces stable normalized hashes", () => {
      const h1 = computeContentHash("  Check   out   this meme! ");
      const h2 = computeContentHash("check out this meme!");
      const h3 = computeContentHash("different meme");
      expect(h1).toHaveLength(16);
      expect(h1).toBe(h2);
      expect(h1).not.toBe(h3);
    });

    it("scores clean, throttled, review, and critical spam profiles", () => {
      const clean = scoreSpamRisk({
        duplicateHashCount: 0,
        postsInLastMinute: 1,
        suspiciousLinkCount: 0,
      });
      expect(clean.score).toBe(0);
      expect(clean.level).toBe("low");
      expect(clean.recommendation).toBe("allow");

      const medium = scoreSpamRisk({
        duplicateHashCount: 1,
        postsInLastMinute: 1,
        suspiciousLinkCount: 1,
      });
      expect(medium.score).toBe(25);
      expect(medium.level).toBe("medium");
      expect(medium.recommendation).toBe("throttle");

      const high = scoreSpamRisk({
        duplicateHashCount: 3,
        postsInLastMinute: 5,
        suspiciousLinkCount: 0,
      });
      expect(high.score).toBe(54);
      expect(high.level).toBe("high");
      expect(high.recommendation).toBe("review");

      const critical = scoreSpamRisk({
        duplicateHashCount: 6,
        postsInLastMinute: 12,
        postsInLastHour: 80,
        suspiciousLinkCount: 4,
        accountAgeHours: 2,
      });
      expect(critical.score).toBe(100);
      expect(critical.level).toBe("critical");
      expect(critical.recommendation).toBe("block");
      expect(critical.signals).toContain("high_duplicate_hash_count");
      expect(critical.signals).toContain("extreme_posting_velocity");
      expect(critical.signals).toContain("multiple_suspicious_links");
      expect(critical.signals).toContain("new_account");
    });
  });

  describe("screenTextSafety", () => {
    it("allows clean text and avoids Scunthorpe false positives", () => {
      const result = screenTextSafety(
        "This classic compass document helps assess every shell script safely."
      );
      expect(result.recommendation).toBe("allow");
      expect(result.highestSeverity).toBe("none");
      expect(result.flaggedSpans).toEqual([]);
    });

    it("blocks severe threats and returns accurate character spans", () => {
      const text = "Stop posting or I will find you right now.";
      const result = screenTextSafety(text);
      expect(result.recommendation).toBe("block");
      expect(result.highestSeverity).toBe("critical");
      expect(result.flaggedSpans).toHaveLength(1);
      const span = result.flaggedSpans[0];
      expect(text.slice(span.start, span.end)).toBe("I will find you");
      expect(span.category).toBe("threat");
    });

    it("detects leetspeak and repeated-character obfuscation", () => {
      const text = "What a fuuuucking... wait no, fuuuck that @sshole!";
      const result = screenTextSafety(text);
      expect(result.recommendation).toBe("review");
      expect(result.flaggedSpans.map((s) => s.normalizedTerm)).toEqual([
        "fuck",
        "asshole",
      ]);
      expect(text.slice(result.flaggedSpans[1].start, result.flaggedSpans[1].end)).toBe(
        "@sshole"
      );
    });

    it("downgrades meta/quoted context and upgrades targeted harassment", () => {
      const meta = screenTextSafety('Quoting the report: he used the word "fuck" once.');
      expect(meta.flaggedSpans).toHaveLength(1);
      expect(meta.flaggedSpans[0].contextAdjusted).toBe(true);
      expect(meta.flaggedSpans[0].severity).toBe("low");
      expect(meta.recommendation).toBe("allow");

      const targeted = screenTextSafety("You are an idiot and a loser");
      expect(targeted.flaggedSpans.length).toBe(2);
      expect(targeted.flaggedSpans[0].contextAdjusted).toBe(true);
      expect(targeted.flaggedSpans[0].severity).toBe("medium");
      expect(targeted.recommendation).toBe("review");
    });
  });
});
