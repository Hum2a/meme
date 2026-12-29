import { describe, expect, it } from "vitest";
import {
  AI_DATA_POLICY,
  ALLOWED_SIGNUP_FIELDS,
  APPROVED_TEMPLATE_LICENSES,
  BUNDLED_FONT_AUDIO_REGISTER,
  COMPLIANCE_POLICY_TICKETS,
  DSAR_SLA_CALENDAR_DAYS,
  HARD_DELETE_TIMELINE_DAYS,
  MINIMUM_SERVICE_AGE,
  MONETISATION_READINESS_GATES,
  REPEAT_INFRINGER_STRIKE_THRESHOLD,
  TEMPLATE_LICENSING_REGISTER,
  auditTemplateLicensingRegister,
  buildC2paManifestDescriptor,
  buildTemplateLicensingRegister,
  canPublishTemplate,
  checkDataMinimisation,
  createDsarRequest,
  evaluateAgeGate,
  evaluateRepeatInfringerStrikes,
  getDsarSlaStatus,
  transitionDsarRequest,
} from "./compliance-register";
import { ALL_TEMPLATES } from "./templates";

describe("@meme/shared compliance-register", () => {
  describe("policy constants & ticket coverage", () => {
    it("tracks all 21 slice-h tickets and preserves hard guardrails", () => {
      expect(COMPLIANCE_POLICY_TICKETS).toHaveLength(21);
      expect(AI_DATA_POLICY.defaultSpendCapUsd).toBe(0);
      expect(AI_DATA_POLICY.allowProviderTrainingByDefault).toBe(false);
      expect(AI_DATA_POLICY.voiceCloningEnabledAtLaunch).toBe(false);
      expect(MONETISATION_READINESS_GATES.monetisationEnabledByDefault).toBe(
        false
      );
      expect(HARD_DELETE_TIMELINE_DAYS.primaryDbHardDeleteDays).toBe(30);
      expect(MINIMUM_SERVICE_AGE).toBe(13);
      expect(REPEAT_INFRINGER_STRIKE_THRESHOLD).toBe(3);
    });
  });

  describe("TEMPLATE_LICENSING_REGISTER & audit helpers", () => {
    it("covers 100% of ALL_TEMPLATES with only approved licenses", () => {
      expect(TEMPLATE_LICENSING_REGISTER.length).toBe(ALL_TEMPLATES.length);
      expect(TEMPLATE_LICENSING_REGISTER.length).toBeGreaterThanOrEqual(58);
      expect(Object.isFrozen(TEMPLATE_LICENSING_REGISTER)).toBe(true);

      const allowed = new Set<string>(APPROVED_TEMPLATE_LICENSES);
      for (const record of TEMPLATE_LICENSING_REGISTER) {
        expect(allowed.has(record.license)).toBe(true);
        expect(record.source.trim().length).toBeGreaterThan(0);
        expect(record.proofRef.trim().length).toBeGreaterThan(0);
        expect(record.derivativeUserMemeRights).toBe(true);
        expect(record.rippedFranchiseAsset).toBe(false);
      }

      const audit = auditTemplateLicensingRegister(TEMPLATE_LICENSING_REGISTER);
      expect(audit.ok).toBe(true);
      expect(audit.totalTemplates).toBe(ALL_TEMPLATES.length);
      expect(audit.approvedCount).toBe(ALL_TEMPLATES.length);
      expect(audit.unapprovedTemplateIds).toEqual([]);
      expect(audit.missingSourceTemplateIds).toEqual([]);
      expect(audit.missingProofTemplateIds).toEqual([]);
      expect(audit.duplicateTemplateIds).toEqual([]);
      expect(audit.rippedAssetTemplateIds).toEqual([]);
    });

    it("detects unapproved licenses, missing proof, duplicates, and ripped assets", () => {
      const base = buildTemplateLicensingRegister(ALL_TEMPLATES.slice(0, 1))[0];
      const audit = auditTemplateLicensingRegister([
        base,
        {
          ...base,
          templateId: "bad-byo",
          license: "byo",
        },
        {
          ...base,
          templateId: "bad-empty-proof",
          source: "",
          proofRef: "",
          rippedFranchiseAsset: true,
        },
        base,
      ]);

      expect(audit.ok).toBe(false);
      expect(audit.unapprovedTemplateIds).toEqual(["bad-byo"]);
      expect(audit.missingSourceTemplateIds).toEqual(["bad-empty-proof"]);
      expect(audit.missingProofTemplateIds).toEqual(["bad-empty-proof"]);
      expect(audit.duplicateTemplateIds).toEqual([base.templateId]);
      expect(audit.rippedAssetTemplateIds).toEqual(["bad-empty-proof"]);
    });

    it("blocks publishing unlicensed or ripped templates via canPublishTemplate", () => {
      expect(canPublishTemplate(TEMPLATE_LICENSING_REGISTER[0])).toEqual({
        allowed: true,
        reasons: [],
      });

      const blocked = canPublishTemplate({
        templateId: "ripped-still",
        license: "unknown",
        source: "",
        proofRef: "",
        rippedFranchiseAsset: true,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.reasons).toHaveLength(4);
    });

    it("records Anton OFL 1.1 and confirms zero bundled audio at launch", () => {
      const anton = BUNDLED_FONT_AUDIO_REGISTER.find(
        (entry) => entry.id === "font-anton"
      );
      const audio = BUNDLED_FONT_AUDIO_REGISTER.find(
        (entry) => entry.kind === "audio"
      );
      expect(anton?.proofPath).toBe("docs/licenses/Anton-OFL.txt");
      expect(anton?.embeddingAndExportAllowed).toBe(true);
      expect(audio?.status).toBe("none-bundled");
    });
  });

  describe("DSAR request state machine", () => {
    it("supports received -> verifying -> fulfilled with SLA tracking", () => {
      const created = createDsarRequest({
        id: "dsar-001",
        kind: "access",
        requesterRef: "user-hash-abc",
        receivedAtIso: "2026-12-01T10:00:00.000Z",
      });
      expect(created.status).toBe("received");
      expect(DSAR_SLA_CALENDAR_DAYS).toBe(30);
      expect(created.dueAtIso).toBe("2026-12-31T10:00:00.000Z");

      const earlySla = getDsarSlaStatus(created, "2026-12-10T10:00:00.000Z");
      expect(earlySla.overdue).toBe(false);
      expect(earlySla.warningDue).toBe(false);

      const warningSla = getDsarSlaStatus(created, "2026-12-26T10:00:00.000Z");
      expect(warningSla.warningDue).toBe(true);
      expect(warningSla.overdue).toBe(false);

      const overdueSla = getDsarSlaStatus(created, "2027-01-02T10:00:00.000Z");
      expect(overdueSla.overdue).toBe(true);

      const verifying = transitionDsarRequest(created, {
        to: "verifying",
        atIso: "2026-12-02T09:00:00.000Z",
        actor: "privacy-ops",
        note: "Sent proportionate email verification challenge.",
      });
      expect(verifying.status).toBe("verifying");

      // Cannot fulfill before identity verification and redaction check
      expect(() =>
        transitionDsarRequest(verifying, {
          to: "fulfilled",
          atIso: "2026-12-05T09:00:00.000Z",
          actor: "privacy-ops",
          note: "Premature fulfillment.",
        })
      ).toThrow(/identity verification/i);

      expect(() =>
        transitionDsarRequest(verifying, {
          to: "fulfilled",
          atIso: "2026-12-05T09:00:00.000Z",
          actor: "privacy-ops",
          note: "Missing redaction check.",
          identityVerified: true,
        })
      ).toThrow(/third-party redaction/i);

      const fulfilled = transitionDsarRequest(verifying, {
        to: "fulfilled",
        atIso: "2026-12-05T12:00:00.000Z",
        actor: "privacy-ops",
        note: "Export delivered after redacting third-party records.",
        identityVerified: true,
        thirdPartyRedactionChecked: true,
      });
      expect(fulfilled.status).toBe("fulfilled");
      expect(fulfilled.auditLog).toHaveLength(3);

      // Terminal state cannot transition further
      expect(() =>
        transitionDsarRequest(fulfilled, {
          to: "rejected",
          atIso: "2026-12-06T00:00:00.000Z",
          actor: "privacy-ops",
          note: "Invalid revert.",
          exemptionReason: "test",
        })
      ).toThrow(/invalid dsar transition/i);
    });

    it("supports received -> rejected and verifying -> rejected with exemption reason", () => {
      const req = createDsarRequest({
        id: "dsar-002",
        kind: "erasure",
        requesterRef: "user-hash-xyz",
        receivedAtIso: "2026-12-01T00:00:00.000Z",
      });

      expect(() =>
        transitionDsarRequest(req, {
          to: "rejected",
          atIso: "2026-12-02T00:00:00.000Z",
          actor: "privacy-ops",
          note: "No reason given.",
        })
      ).toThrow(/exemptionReason/i);

      expect(() =>
        transitionDsarRequest(req, {
          to: "fulfilled",
          atIso: "2026-12-02T00:00:00.000Z",
          actor: "privacy-ops",
          note: "Skipped verifying.",
          identityVerified: true,
        })
      ).toThrow(/invalid dsar transition/i);

      const rejected = transitionDsarRequest(req, {
        to: "rejected",
        atIso: "2026-12-02T00:00:00.000Z",
        actor: "privacy-ops",
        note: "Subject to active legal hold.",
        exemptionReason: "UK GDPR Art. 17(3)(e) legal claims exemption",
      });
      expect(rejected.status).toBe("rejected");
      expect(rejected.exemptionReason).toContain("Art. 17(3)(e)");
    });
  });

  describe("evaluateAgeGate (13+)", () => {
    const nowIso = "2026-12-29T12:00:00.000Z";

    it("allows anonymous editor without DOB or ID collection", () => {
      const decision = evaluateAgeGate({
        surface: "anonymous-editor",
        nowIso,
      });
      expect(decision.allowed).toBe(true);
      expect(decision.assuranceLevel).toBe("none-anonymous");
      expect(decision.childSafeDefaultsApplied).toBe(true);
      expect(decision.retainBirthDate).toBe(false);
      expect(decision.idStorageForbidden).toBe(true);
    });

    it("requires neutral 13+ declaration on signup and blocks under-13 accurately", () => {
      const missing = evaluateAgeGate({
        surface: "account-signup",
        nowIso,
      });
      expect(missing.allowed).toBe(false);
      expect(missing.action).toBe("require-declaration");

      // Birthday tomorrow means user is still 12 on 2026-12-29
      const justUnder13 = evaluateAgeGate({
        surface: "account-signup",
        nowIso,
        birthYear: 2013,
        birthMonth: 12,
        birthDay: 30,
      });
      expect(justUnder13.allowed).toBe(false);
      expect(justUnder13.action).toBe("block-underage");
      expect(justUnder13.retainBirthDate).toBe(false);

      const declaredUnder = evaluateAgeGate({
        surface: "ai-generation",
        nowIso,
        declaredThirteenPlus: false,
      });
      expect(declaredUnder.allowed).toBe(false);
      expect(declaredUnder.action).toBe("block-underage");
    });

    it("applies child-safe defaults for 13-17 and allows 18+ without retaining DOB/ID", () => {
      const teen = evaluateAgeGate({
        surface: "public-profile",
        nowIso,
        selfDeclaredAge: 15,
        idDocumentProvided: true,
      });
      expect(teen.allowed).toBe(true);
      expect(teen.action).toBe("allow-child-safe");
      expect(teen.childSafeDefaultsApplied).toBe(true);
      expect(teen.idStorageForbidden).toBe(true);
      expect(teen.reason).toContain("must not be retained");

      const adult = evaluateAgeGate({
        surface: "account-signup",
        nowIso,
        birthYear: 2000,
        birthMonth: 5,
        birthDay: 10,
      });
      expect(adult.allowed).toBe(true);
      expect(adult.action).toBe("allow");
      expect(adult.childSafeDefaultsApplied).toBe(false);
    });
  });

  describe("buildC2paManifestDescriptor", () => {
    it("produces C2PA evaluation descriptor with IPTC/XMP fallback for AI outputs", () => {
      const manifest = buildC2paManifestDescriptor({
        assetId: "meme-ai-001",
        mimeType: "image/png",
        origin: "ai-generated",
        createdAtIso: "2026-12-29T12:00:00.000Z",
        templateId: "classic-macro",
        license: "original",
        aiProvider: "google",
        aiModel: "gemini-2.5-flash",
      });

      expect(manifest.specVersion).toBe("c2pa-2.1-eval");
      expect(manifest.adoptionStatus).toBe("evaluated-deferred-adoption");
      expect(manifest.digitalSourceType).toContain("trainedAlgorithmicMedia");
      expect(manifest.fallbackMetadata.xmpAiDisclosure).toBe(true);
      expect(manifest.fallbackMetadata.aiProvider).toBe("google");
      expect(manifest.fallbackMetadata.aiModel).toBe("gemini-2.5-flash");
      expect(manifest.actions[0].softwareAgent).toBe("google/gemini-2.5-flash");
      expect(manifest.signingRequiredForProduction).toBe(false);
    });

    it("maps original template SVGs to digitalCreation without AI disclosure", () => {
      const manifest = buildC2paManifestDescriptor({
        assetId: "tpl-classic-macro",
        mimeType: "image/svg+xml",
        origin: "original-template",
        createdAtIso: "2026-12-29T12:00:00.000Z",
        license: "original",
      });

      expect(manifest.digitalSourceType).toContain("digitalCreation");
      expect(manifest.fallbackMetadata.xmpAiDisclosure).toBe(false);
      expect(manifest.actions[0].action).toBe("c2pa.drawing");
    });
  });

  describe("evaluateRepeatInfringerStrikes (3-strike policy)", () => {
    const nowIso = "2026-12-29T12:00:00.000Z";

    it("progresses from good -> warning-1 -> restricted-2 -> terminated-3plus", () => {
      expect(
        evaluateRepeatInfringerStrikes("acct-1", [], nowIso).standing
      ).toBe("good");

      const one = evaluateRepeatInfringerStrikes(
        "acct-1",
        [
          {
            strikeId: "s1",
            noticeId: "n1",
            targetSlug: "m1",
            upheldAtIso: "2026-11-01T00:00:00.000Z",
            status: "upheld",
          },
        ],
        nowIso
      );
      expect(one.standing).toBe("warning-1");
      expect(one.uploadRestricted).toBe(false);
      expect(one.accountTerminated).toBe(false);

      const two = evaluateRepeatInfringerStrikes(
        "acct-1",
        [
          {
            strikeId: "s1",
            noticeId: "n1",
            targetSlug: "m1",
            upheldAtIso: "2026-10-01T00:00:00.000Z",
            status: "upheld",
          },
          {
            strikeId: "s2",
            noticeId: "n2",
            targetSlug: "m2",
            upheldAtIso: "2026-11-15T00:00:00.000Z",
            status: "upheld",
          },
        ],
        nowIso
      );
      expect(two.standing).toBe("restricted-2");
      expect(two.uploadRestricted).toBe(true);
      expect(two.accountTerminated).toBe(false);

      const three = evaluateRepeatInfringerStrikes(
        "acct-1",
        [
          {
            strikeId: "s1",
            noticeId: "n1",
            targetSlug: "m1",
            upheldAtIso: "2026-06-01T00:00:00.000Z",
            status: "upheld",
          },
          {
            strikeId: "s2",
            noticeId: "n2",
            targetSlug: "m2",
            upheldAtIso: "2026-09-01T00:00:00.000Z",
            status: "upheld",
          },
          {
            strikeId: "s3",
            noticeId: "n3",
            targetSlug: "m3",
            upheldAtIso: "2026-12-10T00:00:00.000Z",
            status: "upheld",
          },
        ],
        nowIso
      );
      expect(three.standing).toBe("terminated-3plus");
      expect(three.uploadRestricted).toBe(true);
      expect(three.accountTerminated).toBe(true);
      expect(three.appealAllowed).toBe(true);
    });

    it("ignores appealed-overturned and expired strikes outside the 365-day window", () => {
      const result = evaluateRepeatInfringerStrikes(
        "acct-2",
        [
          {
            strikeId: "s-old",
            noticeId: "n-old",
            targetSlug: "m-old",
            upheldAtIso: "2025-01-01T00:00:00.000Z",
            status: "upheld",
          },
          {
            strikeId: "s-overturned",
            noticeId: "n-ov",
            targetSlug: "m-ov",
            upheldAtIso: "2026-12-01T00:00:00.000Z",
            status: "appealed-overturned",
          },
          {
            strikeId: "s-active",
            noticeId: "n-act",
            targetSlug: "m-act",
            upheldAtIso: "2026-12-20T00:00:00.000Z",
            status: "upheld",
          },
        ],
        nowIso
      );

      expect(result.activeStrikeCount).toBe(1);
      expect(result.ignoredStrikeCount).toBe(2);
      expect(result.standing).toBe("warning-1");
    });
  });

  describe("checkDataMinimisation", () => {
    it("accepts minimal pseudonymous signup fields", () => {
      const res = checkDataMinimisation(ALLOWED_SIGNUP_FIELDS);
      expect(res.ok).toBe(true);
      expect(res.prohibitedFields).toEqual([]);
      expect(res.unknownFields).toEqual([]);
    });

    it("flags prohibited real-name, DOB, address, ID, and contact-list fields regardless of casing", () => {
      const res = checkDataMinimisation([
        "email",
        "username",
        "real_name",
        "date_of_birth",
        "phone-number",
        "homeAddress",
        "governmentId",
        "contacts",
        "favouriteColour",
      ]);

      expect(res.ok).toBe(false);
      expect(res.acceptedFields).toEqual(["email", "username"]);
      expect(res.prohibitedFields).toEqual([
        "real_name",
        "date_of_birth",
        "phone-number",
        "homeAddress",
        "governmentId",
        "contacts",
      ]);
      expect(res.unknownFields).toEqual(["favouriteColour"]);
      expect(res.warnings.length).toBe(7);
    });
  });
});
