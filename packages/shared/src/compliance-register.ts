/**
 * Edge-safe compliance register, DSAR state machine, 13+ age-gate evaluator,
 * C2PA provenance descriptor, repeat-infringer 3-strike evaluator, and
 * data-minimisation checker.
 *
 * Zero Node-only dependencies — safe for Cloudflare Workers, browsers, and tests.
 *
 * Covers slice-h tickets:
 * PRJ-5035, 5036, 5037, 5038, 5039, 5040, 5041, 5042, 5043, 5046, 5048, 5049,
 * 5050, 5051, 5053, 5057, 5058, 5061, 5064, 5066, 5067.
 */

import type { Template } from "./schemas";
import { ALL_TEMPLATES } from "./templates";

export const COMPLIANCE_POLICY_TICKETS = Object.freeze([
  "PRJ-5035",
  "PRJ-5036",
  "PRJ-5037",
  "PRJ-5038",
  "PRJ-5039",
  "PRJ-5040",
  "PRJ-5041",
  "PRJ-5042",
  "PRJ-5043",
  "PRJ-5046",
  "PRJ-5048",
  "PRJ-5049",
  "PRJ-5050",
  "PRJ-5051",
  "PRJ-5053",
  "PRJ-5057",
  "PRJ-5058",
  "PRJ-5061",
  "PRJ-5064",
  "PRJ-5066",
  "PRJ-5067",
] as const);

export const COMPLIANCE_POLICY_DOC_PATH =
  "docs/legal/COPYRIGHT_PRIVACY_AND_AI_POLICY.md" as const;

export const HARD_DELETE_TIMELINE_DAYS = Object.freeze({
  publicRemovalHours: 0,
  cdnPurgeHours: 24,
  primaryDbHardDeleteDays: 30,
  backupExpiryDays: 35,
  usernameReuseCooldownDays: 30,
});

export const AI_DATA_POLICY = Object.freeze({
  defaultSpendCapUsd: 0,
  allowProviderTrainingByDefault: false,
  zeroRetentionPreferred: true,
  requireExplicitOptInForTraining: true,
  voiceCloningEnabledAtLaunch: false,
  c2paAdoptionStatus: "evaluated-deferred-adoption" as const,
});

export const MONETISATION_READINESS_GATES = Object.freeze({
  monetisationEnabledByDefault: false,
  requiredChecks: Object.freeze([
    "pre-contract-pricing-and-vat",
    "uk-digital-content-refund-and-cooling-off-terms",
    "subscription-cancellation-and-dmcc-check",
    "ad-labelling-and-no-child-targeting",
    "creator-payout-kyc-aml-and-tax",
    "solicitor-signoff",
  ] as const),
});

// ---------------------------------------------------------------------------
// 1. Template Licensing Register & Font/Audio Register (PRJ-5035, 5036, 5042, 5043)
// ---------------------------------------------------------------------------

export const APPROVED_TEMPLATE_LICENSES = Object.freeze([
  "original",
  "cc0",
  "public-domain",
  "licensed",
] as const);

export type ApprovedTemplateLicense =
  (typeof APPROVED_TEMPLATE_LICENSES)[number];

export interface TemplateLicenseRecord {
  readonly templateId: string;
  readonly slug: string;
  readonly name: string;
  readonly license: string;
  readonly author: string;
  readonly source: string;
  readonly proofRef: string;
  readonly territory: "worldwide";
  readonly expiresAt: null;
  readonly derivativeUserMemeRights: boolean;
  readonly rippedFranchiseAsset: boolean;
  readonly takedownReplacementStrategy: string;
  readonly verifiedAt: string;
}

const APPROVED_LICENSE_SET: ReadonlySet<string> = new Set(
  APPROVED_TEMPLATE_LICENSES
);

export function isApprovedTemplateLicense(
  license: string
): license is ApprovedTemplateLicense {
  return APPROVED_LICENSE_SET.has(license);
}

/**
 * Builds an immutable licensing register from a list of templates.
 * By default uses all bundled templates in `ALL_TEMPLATES`.
 */
export function buildTemplateLicensingRegister(
  templates: readonly Template[] = ALL_TEMPLATES
): readonly TemplateLicenseRecord[] {
  const records = templates.map((tpl): TemplateLicenseRecord => {
    const isOriginal = tpl.license === "original";
    const proofRef = isOriginal
      ? "packages/shared/src/templates.ts (first-party parametric SVG/layout)"
      : `${COMPLIANCE_POLICY_DOC_PATH}#11-template-licensing-register-prj-5035`;

    return Object.freeze({
      templateId: tpl.id,
      slug: tpl.slug,
      name: tpl.name,
      license: tpl.license,
      author: isOriginal ? "meme.humza.website contributors" : tpl.source,
      source: tpl.source,
      proofRef,
      territory: "worldwide",
      expiresAt: null,
      derivativeUserMemeRights: isApprovedTemplateLicense(tpl.license),
      rippedFranchiseAsset: false,
      takedownReplacementStrategy:
        "Disable template and migrate affected slugs via planTemplateTakedown() to classic-macro or an equivalent original layout.",
      verifiedAt: "2026-12-29",
    });
  });

  return Object.freeze(records);
}

/**
 * Frozen licensing register covering 100% of bundled templates in ALL_TEMPLATES.
 */
export const TEMPLATE_LICENSING_REGISTER: readonly TemplateLicenseRecord[] =
  buildTemplateLicensingRegister(ALL_TEMPLATES);

export interface TemplateLicensingAuditResult {
  readonly ok: boolean;
  readonly totalTemplates: number;
  readonly approvedCount: number;
  readonly unapprovedTemplateIds: readonly string[];
  readonly missingSourceTemplateIds: readonly string[];
  readonly missingProofTemplateIds: readonly string[];
  readonly duplicateTemplateIds: readonly string[];
  readonly rippedAssetTemplateIds: readonly string[];
}

/**
 * Audits every record in a template licensing register.
 * Fails if any template lacks an approved license, source, proofRef, is duplicated,
 * or is flagged as a ripped franchise asset.
 */
export function auditTemplateLicensingRegister(
  records: readonly TemplateLicenseRecord[]
): TemplateLicensingAuditResult {
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const unapprovedIds: string[] = [];
  const missingSourceIds: string[] = [];
  const missingProofIds: string[] = [];
  const rippedAssetIds: string[] = [];
  let approvedCount = 0;

  for (const record of records) {
    if (seenIds.has(record.templateId)) {
      duplicateIds.push(record.templateId);
    } else {
      seenIds.add(record.templateId);
    }

    const licenseOk = isApprovedTemplateLicense(record.license);
    if (licenseOk) {
      approvedCount += 1;
    } else {
      unapprovedIds.push(record.templateId);
    }

    if (record.source.trim().length === 0) {
      missingSourceIds.push(record.templateId);
    }
    if (record.proofRef.trim().length === 0) {
      missingProofIds.push(record.templateId);
    }
    if (record.rippedFranchiseAsset) {
      rippedAssetIds.push(record.templateId);
    }
  }

  const ok =
    records.length > 0 &&
    unapprovedIds.length === 0 &&
    missingSourceIds.length === 0 &&
    missingProofIds.length === 0 &&
    duplicateIds.length === 0 &&
    rippedAssetIds.length === 0;

  return Object.freeze({
    ok,
    totalTemplates: records.length,
    approvedCount,
    unapprovedTemplateIds: Object.freeze(unapprovedIds),
    missingSourceTemplateIds: Object.freeze(missingSourceIds),
    missingProofTemplateIds: Object.freeze(missingProofIds),
    duplicateTemplateIds: Object.freeze(duplicateIds),
    rippedAssetTemplateIds: Object.freeze(rippedAssetIds),
  });
}

export interface PublishTemplateGateResult {
  readonly allowed: boolean;
  readonly reasons: readonly string[];
}

/**
 * Admin/publish gate preventing unlicensed or unverified templates from being published.
 */
export function canPublishTemplate(
  record: Pick<
    TemplateLicenseRecord,
    "templateId" | "license" | "source" | "proofRef" | "rippedFranchiseAsset"
  >
): PublishTemplateGateResult {
  const reasons: string[] = [];

  if (!isApprovedTemplateLicense(record.license)) {
    reasons.push(
      `Template "${record.templateId}" has unapproved license "${record.license}". Allowed: ${APPROVED_TEMPLATE_LICENSES.join(", ")}.`
    );
  }
  if (record.source.trim().length === 0) {
    reasons.push(`Template "${record.templateId}" is missing source metadata.`);
  }
  if (record.proofRef.trim().length === 0) {
    reasons.push(
      `Template "${record.templateId}" is missing license proof reference.`
    );
  }
  if (record.rippedFranchiseAsset) {
    reasons.push(
      `Template "${record.templateId}" is flagged as a ripped franchise asset and cannot be published.`
    );
  }

  return Object.freeze({
    allowed: reasons.length === 0,
    reasons: Object.freeze(reasons),
  });
}

export interface BundledAssetLicenseEntry {
  readonly id: string;
  readonly kind: "font" | "audio";
  readonly name: string;
  readonly license: string;
  readonly proofPath: string | null;
  readonly embeddingAndExportAllowed: boolean;
  readonly status: "approved" | "none-bundled";
}

export const BUNDLED_FONT_AUDIO_REGISTER: readonly BundledAssetLicenseEntry[] =
  Object.freeze([
    Object.freeze({
      id: "font-anton",
      kind: "font",
      name: "Anton",
      license: "SIL Open Font License 1.1",
      proofPath: "docs/licenses/Anton-OFL.txt",
      embeddingAndExportAllowed: true,
      status: "approved",
    }),
    Object.freeze({
      id: "font-system-stack",
      kind: "font",
      name: "Inter / Georgia / ui-monospace (OS/CSS fallback stack; no proprietary font binaries bundled)",
      license: "system-font-fallback",
      proofPath: "apps/web/src/index.css",
      embeddingAndExportAllowed: true,
      status: "approved",
    }),
    Object.freeze({
      id: "audio-none-bundled",
      kind: "audio",
      name: "No bundled audio tracks at launch",
      license: "n/a",
      proofPath: null,
      embeddingAndExportAllowed: false,
      status: "none-bundled",
    }),
  ]);

// ---------------------------------------------------------------------------
// 2. DSAR Request State Machine (PRJ-5058)
// ---------------------------------------------------------------------------

export const DSAR_SLA_CALENDAR_DAYS = 30 as const;
export const DSAR_WARNING_DAYS_BEFORE_DUE = 7 as const;

export type DsarRequestKind =
  | "access"
  | "rectification"
  | "erasure"
  | "restriction"
  | "objection"
  | "portability";

export type DsarStatus = "received" | "verifying" | "fulfilled" | "rejected";

export const DSAR_ALLOWED_TRANSITIONS: Readonly<
  Record<DsarStatus, readonly DsarStatus[]>
> = Object.freeze({
  received: Object.freeze(["verifying", "rejected"] as const),
  verifying: Object.freeze(["fulfilled", "rejected"] as const),
  fulfilled: Object.freeze([] as const),
  rejected: Object.freeze([] as const),
});

export interface DsarAuditEntry {
  readonly from: DsarStatus | null;
  readonly to: DsarStatus;
  readonly atIso: string;
  readonly actor: string;
  readonly note: string;
}

export interface DsarRequest {
  readonly id: string;
  readonly kind: DsarRequestKind;
  readonly requesterRef: string;
  readonly status: DsarStatus;
  readonly receivedAtIso: string;
  readonly dueAtIso: string;
  readonly identityVerified: boolean;
  readonly thirdPartyRedactionChecked: boolean;
  readonly exemptionReason: string | null;
  readonly auditLog: readonly DsarAuditEntry[];
}

export interface CreateDsarRequestInput {
  id: string;
  kind: DsarRequestKind;
  requesterRef: string;
  receivedAtIso: string;
  actor?: string;
}

const MS_PER_DAY = 86_400_000;

function parseIsoMs(value: string, fieldName: string): number {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new Error(`${fieldName} must be a valid ISO-8601 timestamp.`);
  }
  return ms;
}

/**
 * Creates a new DSAR request in the initial `received` state with a 30-day SLA.
 */
export function createDsarRequest(input: CreateDsarRequestInput): DsarRequest {
  const id = input.id.trim();
  const requesterRef = input.requesterRef.trim();
  const actor = input.actor?.trim() || "intake";

  if (id.length === 0) {
    throw new Error("DSAR id must be a non-empty string.");
  }
  if (requesterRef.length === 0) {
    throw new Error("DSAR requesterRef must be a non-empty string.");
  }

  const receivedMs = parseIsoMs(input.receivedAtIso, "receivedAtIso");
  const dueAtIso = new Date(
    receivedMs + DSAR_SLA_CALENDAR_DAYS * MS_PER_DAY
  ).toISOString();

  return Object.freeze({
    id,
    kind: input.kind,
    requesterRef,
    status: "received",
    receivedAtIso: new Date(receivedMs).toISOString(),
    dueAtIso,
    identityVerified: false,
    thirdPartyRedactionChecked: false,
    exemptionReason: null,
    auditLog: Object.freeze([
      Object.freeze({
        from: null,
        to: "received",
        atIso: new Date(receivedMs).toISOString(),
        actor,
        note: `DSAR (${input.kind}) received; SLA due ${dueAtIso}.`,
      }),
    ]),
  });
}

export interface TransitionDsarRequestInput {
  to: DsarStatus;
  atIso: string;
  actor: string;
  note: string;
  identityVerified?: boolean;
  thirdPartyRedactionChecked?: boolean;
  exemptionReason?: string;
}

/**
 * Applies a strictly validated state transition:
 * `received -> verifying -> fulfilled | rejected` (or `received -> rejected`).
 */
export function transitionDsarRequest(
  request: DsarRequest,
  input: TransitionDsarRequestInput
): DsarRequest {
  const allowed = DSAR_ALLOWED_TRANSITIONS[request.status];
  if (!allowed.includes(input.to)) {
    throw new Error(
      `Invalid DSAR transition from "${request.status}" to "${input.to}".`
    );
  }

  const atMs = parseIsoMs(input.atIso, "atIso");
  const actor = input.actor.trim();
  const note = input.note.trim();

  if (actor.length === 0) {
    throw new Error("Transition actor must be a non-empty string.");
  }
  if (note.length === 0) {
    throw new Error("Transition note must be a non-empty string.");
  }

  const identityVerified =
    input.identityVerified !== undefined
      ? input.identityVerified
      : request.identityVerified;
  const thirdPartyRedactionChecked =
    input.thirdPartyRedactionChecked !== undefined
      ? input.thirdPartyRedactionChecked
      : request.thirdPartyRedactionChecked;
  const exemptionReason =
    input.exemptionReason?.trim() || request.exemptionReason;

  if (input.to === "fulfilled") {
    if (!identityVerified) {
      throw new Error(
        "Cannot fulfill DSAR before identity verification is complete."
      );
    }
    if (
      (request.kind === "access" || request.kind === "portability") &&
      !thirdPartyRedactionChecked
    ) {
      throw new Error(
        `Cannot fulfill "${request.kind}" DSAR before third-party redaction check is complete.`
      );
    }
  }

  if (input.to === "rejected" && (!exemptionReason || exemptionReason.length === 0)) {
    throw new Error("Rejecting a DSAR requires a non-empty exemptionReason.");
  }

  const normalizedAt = new Date(atMs).toISOString();
  const nextEntry: DsarAuditEntry = Object.freeze({
    from: request.status,
    to: input.to,
    atIso: normalizedAt,
    actor,
    note,
  });

  return Object.freeze({
    ...request,
    status: input.to,
    identityVerified,
    thirdPartyRedactionChecked,
    exemptionReason: input.to === "rejected" ? exemptionReason : request.exemptionReason,
    auditLog: Object.freeze([...request.auditLog, nextEntry]),
  });
}

export interface DsarSlaStatus {
  readonly dueAtIso: string;
  readonly daysRemaining: number;
  readonly overdue: boolean;
  readonly warningDue: boolean;
}

/**
 * Evaluates SLA countdown and pre-deadline alert status for a DSAR request.
 */
export function getDsarSlaStatus(
  request: DsarRequest,
  nowIso: string
): DsarSlaStatus {
  const nowMs = parseIsoMs(nowIso, "nowIso");
  const dueMs = parseIsoMs(request.dueAtIso, "dueAtIso");
  const daysRemaining = Math.ceil((dueMs - nowMs) / MS_PER_DAY);
  const closed =
    request.status === "fulfilled" || request.status === "rejected";
  const overdue = !closed && nowMs > dueMs;
  const warningDue =
    !closed && !overdue && daysRemaining <= DSAR_WARNING_DAYS_BEFORE_DUE;

  return Object.freeze({
    dueAtIso: request.dueAtIso,
    daysRemaining,
    overdue,
    warningDue,
  });
}

// ---------------------------------------------------------------------------
// 3. Age-Gate Evaluator — 13+ Minimum Age (PRJ-5061, PRJ-5064)
// ---------------------------------------------------------------------------

export const MINIMUM_SERVICE_AGE = 13 as const;

export type AgeGateSurface =
  | "anonymous-editor"
  | "account-signup"
  | "public-profile"
  | "ai-generation";

export interface AgeGateInput {
  surface: AgeGateSurface;
  nowIso: string;
  birthYear?: number;
  birthMonth?: number;
  birthDay?: number;
  selfDeclaredAge?: number;
  declaredThirteenPlus?: boolean;
  idDocumentProvided?: boolean;
}

export interface AgeGateDecision {
  readonly allowed: boolean;
  readonly minimumAge: typeof MINIMUM_SERVICE_AGE;
  readonly action:
    | "allow"
    | "allow-child-safe"
    | "block-underage"
    | "require-declaration";
  readonly assuranceLevel: "none-anonymous" | "self-declaration" | "blocked";
  readonly childSafeDefaultsApplied: boolean;
  readonly retainBirthDate: false;
  readonly idStorageForbidden: true;
  readonly reason: string;
}

function computeUtcAge(
  birthYear: number,
  birthMonth: number,
  birthDay: number,
  nowIso: string
): number {
  const now = new Date(parseIsoMs(nowIso, "nowIso"));
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();

  let age = year - birthYear;
  if (month < birthMonth || (month === birthMonth && day < birthDay)) {
    age -= 1;
  }
  return age;
}

/**
 * Evaluates minimum-age (13+) access rules using proportionate self-declaration.
 * Never recommends storing raw DOB or government ID documents.
 */
export function evaluateAgeGate(input: AgeGateInput): AgeGateDecision {
  // Anonymous local Canvas editor stores no personal data and needs no DOB screen.
  if (input.surface === "anonymous-editor") {
    return Object.freeze({
      allowed: true,
      minimumAge: MINIMUM_SERVICE_AGE,
      action: "allow-child-safe",
      assuranceLevel: "none-anonymous",
      childSafeDefaultsApplied: true,
      retainBirthDate: false,
      idStorageForbidden: true,
      reason:
        "Anonymous local-only editor requires no account, DOB, or ID; child-safe defaults remain active.",
    });
  }

  let resolvedAge: number | null = null;
  if (
    input.birthYear !== undefined &&
    input.birthMonth !== undefined &&
    input.birthDay !== undefined
  ) {
    if (
      !Number.isInteger(input.birthYear) ||
      !Number.isInteger(input.birthMonth) ||
      input.birthMonth < 1 ||
      input.birthMonth > 12 ||
      !Number.isInteger(input.birthDay) ||
      input.birthDay < 1 ||
      input.birthDay > 31
    ) {
      throw new Error("Provided birth date components must be valid integers.");
    }
    resolvedAge = computeUtcAge(
      input.birthYear,
      input.birthMonth,
      input.birthDay,
      input.nowIso
    );
  } else if (input.selfDeclaredAge !== undefined) {
    if (!Number.isFinite(input.selfDeclaredAge) || input.selfDeclaredAge < 0) {
      throw new Error("selfDeclaredAge must be a non-negative number.");
    }
    resolvedAge = Math.floor(input.selfDeclaredAge);
  }

  const idNotice = input.idDocumentProvided
    ? " Government ID documents must not be retained or stored."
    : "";

  if (resolvedAge !== null) {
    if (resolvedAge < MINIMUM_SERVICE_AGE) {
      return Object.freeze({
        allowed: false,
        minimumAge: MINIMUM_SERVICE_AGE,
        action: "block-underage",
        assuranceLevel: "blocked",
        childSafeDefaultsApplied: true,
        retainBirthDate: false,
        idStorageForbidden: true,
        reason: `Minimum age is ${MINIMUM_SERVICE_AGE}+. Access blocked for under-${MINIMUM_SERVICE_AGE} declaration on "${input.surface}".${idNotice}`,
      });
    }

    const isMinorTeen = resolvedAge < 18;
    return Object.freeze({
      allowed: true,
      minimumAge: MINIMUM_SERVICE_AGE,
      action: isMinorTeen ? "allow-child-safe" : "allow",
      assuranceLevel: "self-declaration",
      childSafeDefaultsApplied: isMinorTeen,
      retainBirthDate: false,
      idStorageForbidden: true,
      reason: isMinorTeen
        ? `Age ${resolvedAge} meets ${MINIMUM_SERVICE_AGE}+ threshold; child-safe private defaults applied (no profiling/ads).${idNotice}`
        : `Age ${resolvedAge} meets ${MINIMUM_SERVICE_AGE}+ threshold.${idNotice}`,
    });
  }

  if (input.declaredThirteenPlus === true) {
    return Object.freeze({
      allowed: true,
      minimumAge: MINIMUM_SERVICE_AGE,
      action: "allow-child-safe",
      assuranceLevel: "self-declaration",
      childSafeDefaultsApplied: true,
      retainBirthDate: false,
      idStorageForbidden: true,
      reason: `Self-declaration confirms ${MINIMUM_SERVICE_AGE}+; privacy-by-default settings remain enabled without storing DOB.${idNotice}`,
    });
  }

  if (input.declaredThirteenPlus === false) {
    return Object.freeze({
      allowed: false,
      minimumAge: MINIMUM_SERVICE_AGE,
      action: "block-underage",
      assuranceLevel: "blocked",
      childSafeDefaultsApplied: true,
      retainBirthDate: false,
      idStorageForbidden: true,
      reason: `Minimum age is ${MINIMUM_SERVICE_AGE}+. Access blocked because user declared under ${MINIMUM_SERVICE_AGE}.${idNotice}`,
    });
  }

  return Object.freeze({
    allowed: false,
    minimumAge: MINIMUM_SERVICE_AGE,
    action: "require-declaration",
    assuranceLevel: "blocked",
    childSafeDefaultsApplied: true,
    retainBirthDate: false,
    idStorageForbidden: true,
    reason: `A neutral ${MINIMUM_SERVICE_AGE}+ age declaration is required before "${input.surface}".${idNotice}`,
  });
}

// ---------------------------------------------------------------------------
// 4. C2PA Provenance Manifest Descriptor (PRJ-5051)
// ---------------------------------------------------------------------------

export type C2paAssetOrigin =
  | "original-template"
  | "human-byo"
  | "ai-generated"
  | "ai-edited";

export type C2paMimeType =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/svg+xml";

export interface C2paManifestInput {
  assetId: string;
  mimeType: C2paMimeType;
  origin: C2paAssetOrigin;
  createdAtIso: string;
  templateId?: string;
  license?: ApprovedTemplateLicense | "byo";
  aiModel?: string;
  aiProvider?: string;
}

export interface C2paActionAssertion {
  readonly action: "c2pa.created" | "c2pa.edited" | "c2pa.drawing";
  readonly digitalSourceType: string;
  readonly when: string;
  readonly softwareAgent?: string;
}

export interface C2paProvenanceManifest {
  readonly specVersion: "c2pa-2.1-eval";
  readonly adoptionStatus: "evaluated-deferred-adoption";
  readonly claimGenerator: "meme.humza.website";
  readonly assetId: string;
  readonly mimeType: C2paMimeType;
  readonly origin: C2paAssetOrigin;
  readonly digitalSourceType: string;
  readonly actions: readonly C2paActionAssertion[];
  readonly fallbackMetadata: {
    readonly iptcDigitalSourceType: string;
    readonly xmpCreatorTool: string;
    readonly xmpAiDisclosure: boolean;
    readonly xmpLicense?: string;
    readonly xmpTemplateId?: string;
    readonly aiModel?: string;
    readonly aiProvider?: string;
  };
  readonly signingRequiredForProduction: boolean;
  readonly notes: string;
}

const IPTC_DIGITAL_SOURCE_TYPE: Readonly<Record<C2paAssetOrigin, string>> =
  Object.freeze({
    "original-template":
      "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation",
    "human-byo":
      "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture",
    "ai-generated":
      "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
    "ai-edited":
      "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia",
  });

/**
 * Builds an edge-safe C2PA provenance manifest descriptor paired with
 * IPTC/XMP fallback disclosure metadata (PRJ-5051 evaluation decision).
 */
export function buildC2paManifestDescriptor(
  input: C2paManifestInput
): C2paProvenanceManifest {
  const assetId = input.assetId.trim();
  if (assetId.length === 0) {
    throw new Error("assetId must be a non-empty string.");
  }

  const createdMs = parseIsoMs(input.createdAtIso, "createdAtIso");
  const when = new Date(createdMs).toISOString();
  const digitalSourceType = IPTC_DIGITAL_SOURCE_TYPE[input.origin];
  const isAi =
    input.origin === "ai-generated" || input.origin === "ai-edited";
  const aiModel = input.aiModel?.trim() || undefined;
  const aiProvider = input.aiProvider?.trim() || undefined;
  const templateId = input.templateId?.trim() || undefined;

  const softwareAgent =
    isAi && (aiProvider || aiModel)
      ? [aiProvider, aiModel].filter(Boolean).join("/")
      : "meme.humza.website";

  const action: C2paActionAssertion["action"] =
    input.origin === "ai-edited"
      ? "c2pa.edited"
      : input.origin === "original-template"
        ? "c2pa.drawing"
        : "c2pa.created";

  return Object.freeze({
    specVersion: "c2pa-2.1-eval",
    adoptionStatus: "evaluated-deferred-adoption",
    claimGenerator: "meme.humza.website",
    assetId,
    mimeType: input.mimeType,
    origin: input.origin,
    digitalSourceType,
    actions: Object.freeze([
      Object.freeze({
        action,
        digitalSourceType,
        when,
        softwareAgent,
      }),
    ]),
    fallbackMetadata: Object.freeze({
      iptcDigitalSourceType: digitalSourceType,
      xmpCreatorTool: "meme.humza.website",
      xmpAiDisclosure: isAi,
      ...(input.license !== undefined ? { xmpLicense: input.license } : {}),
      ...(templateId !== undefined ? { xmpTemplateId: templateId } : {}),
      ...(aiModel !== undefined ? { aiModel } : {}),
      ...(aiProvider !== undefined ? { aiProvider } : {}),
    }),
    signingRequiredForProduction: false,
    notes:
      "Cryptographic C2PA signing is deferred for MVP (edge WASM/KMS cert overhead). Use IPTC/XMP + sidecar JSON disclosure metadata immediately.",
  });
}

// ---------------------------------------------------------------------------
// 5. Repeat-Infringer 3-Strike Policy Evaluator (PRJ-5039)
// ---------------------------------------------------------------------------

export const REPEAT_INFRINGER_STRIKE_THRESHOLD = 3 as const;
export const STRIKE_DECAY_DAYS = 365 as const;

export type StrikeStatus = "upheld" | "appealed-overturned" | "expired";

export interface StrikeRecord {
  readonly strikeId: string;
  readonly noticeId: string;
  readonly targetSlug: string;
  readonly upheldAtIso: string;
  readonly status: StrikeStatus;
}

export type RepeatInfringerStanding =
  | "good"
  | "warning-1"
  | "restricted-2"
  | "terminated-3plus";

export interface RepeatInfringerEvaluation {
  readonly accountId: string;
  readonly activeStrikeCount: number;
  readonly ignoredStrikeCount: number;
  readonly threshold: typeof REPEAT_INFRINGER_STRIKE_THRESHOLD;
  readonly standing: RepeatInfringerStanding;
  readonly uploadRestricted: boolean;
  readonly accountTerminated: boolean;
  readonly appealAllowed: boolean;
  readonly nextStep: string;
}

/**
 * Evaluates repeat-infringer standing under the 3-strike policy.
 * Counts only `status === "upheld"` strikes within the rolling 365-day window.
 */
export function evaluateRepeatInfringerStrikes(
  accountId: string,
  strikes: readonly StrikeRecord[],
  nowIso: string
): RepeatInfringerEvaluation {
  const cleanAccountId = accountId.trim();
  if (cleanAccountId.length === 0) {
    throw new Error("accountId must be a non-empty string.");
  }

  const nowMs = parseIsoMs(nowIso, "nowIso");
  const windowMs = STRIKE_DECAY_DAYS * MS_PER_DAY;
  let activeStrikeCount = 0;
  let ignoredStrikeCount = 0;

  for (const strike of strikes) {
    const upheldMs = parseIsoMs(strike.upheldAtIso, "upheldAtIso");
    const withinWindow = nowMs - upheldMs <= windowMs;

    if (strike.status === "upheld" && withinWindow) {
      activeStrikeCount += 1;
    } else {
      ignoredStrikeCount += 1;
    }
  }

  if (activeStrikeCount === 0) {
    return Object.freeze({
      accountId: cleanAccountId,
      activeStrikeCount: 0,
      ignoredStrikeCount,
      threshold: REPEAT_INFRINGER_STRIKE_THRESHOLD,
      standing: "good",
      uploadRestricted: false,
      accountTerminated: false,
      appealAllowed: false,
      nextStep: "No enforcement action required.",
    });
  }

  if (activeStrikeCount === 1) {
    return Object.freeze({
      accountId: cleanAccountId,
      activeStrikeCount,
      ignoredStrikeCount,
      threshold: REPEAT_INFRINGER_STRIKE_THRESHOLD,
      standing: "warning-1",
      uploadRestricted: false,
      accountTerminated: false,
      appealAllowed: true,
      nextStep:
        "Send strike 1 written warning with takedown summary and fair-dealing/appeal instructions.",
    });
  }

  if (activeStrikeCount === 2) {
    return Object.freeze({
      accountId: cleanAccountId,
      activeStrikeCount,
      ignoredStrikeCount,
      threshold: REPEAT_INFRINGER_STRIKE_THRESHOLD,
      standing: "restricted-2",
      uploadRestricted: true,
      accountTerminated: false,
      appealAllowed: true,
      nextStep:
        "Apply upload/publish restrictions pending review and issue final warning (next upheld strike terminates account).",
    });
  }

  return Object.freeze({
    accountId: cleanAccountId,
    activeStrikeCount,
    ignoredStrikeCount,
    threshold: REPEAT_INFRINGER_STRIKE_THRESHOLD,
    standing: "terminated-3plus",
    uploadRestricted: true,
    accountTerminated: true,
    appealAllowed: true,
    nextStep:
      "Terminate account, revoke all API keys and active sessions, and offer mistaken-identity / fair-dealing appeal route.",
  });
}

// ---------------------------------------------------------------------------
// 6. Data-Minimisation Field Checker (PRJ-5053)
// ---------------------------------------------------------------------------

export const ALLOWED_SIGNUP_FIELDS = Object.freeze([
  "email",
  "username",
  "password",
  "displayName",
  "declaredThirteenPlus",
] as const);

export const PROHIBITED_SIGNUP_FIELDS = Object.freeze([
  "realName",
  "fullName",
  "legalName",
  "firstName",
  "lastName",
  "dateOfBirth",
  "dob",
  "birthDate",
  "age",
  "phoneNumber",
  "phone",
  "mobile",
  "homeAddress",
  "address",
  "streetAddress",
  "postcode",
  "zipCode",
  "governmentId",
  "passportNumber",
  "nationalInsurance",
  "ssn",
  "contacts",
  "contactList",
  "gender",
  "ethnicity",
] as const);

function normalizeFieldKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

const ALLOWED_FIELD_KEYS = new Map<string, string>(
  ALLOWED_SIGNUP_FIELDS.map((field) => [normalizeFieldKey(field), field])
);
const PROHIBITED_FIELD_KEYS = new Set<string>(
  PROHIBITED_SIGNUP_FIELDS.map((field) => normalizeFieldKey(field))
);

export interface DataMinimisationResult {
  readonly ok: boolean;
  readonly acceptedFields: readonly string[];
  readonly prohibitedFields: readonly string[];
  readonly unknownFields: readonly string[];
  readonly warnings: readonly string[];
}

/**
 * Checks signup / profile-collection fields against the data-minimisation policy:
 * only email, pseudonymous username, password, optional displayName, and 13+
 * attestation are permitted; real names, DOB, IDs, addresses, and contact imports
 * are prohibited.
 */
export function checkDataMinimisation(
  fieldNames: readonly string[]
): DataMinimisationResult {
  const acceptedFields: string[] = [];
  const prohibitedFields: string[] = [];
  const unknownFields: string[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (const rawName of fieldNames) {
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const key = normalizeFieldKey(trimmed);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    if (ALLOWED_FIELD_KEYS.has(key)) {
      acceptedFields.push(trimmed);
    } else if (PROHIBITED_FIELD_KEYS.has(key)) {
      prohibitedFields.push(trimmed);
      warnings.push(
        `Prohibited excess identity field "${trimmed}" violates data-minimisation policy (PRJ-5053).`
      );
    } else {
      unknownFields.push(trimmed);
      warnings.push(
        `Unapproved signup field "${trimmed}" requires privacy review before collection.`
      );
    }
  }

  return Object.freeze({
    ok: prohibitedFields.length === 0 && unknownFields.length === 0,
    acceptedFields: Object.freeze(acceptedFields),
    prohibitedFields: Object.freeze(prohibitedFields),
    unknownFields: Object.freeze(unknownFields),
    warnings: Object.freeze(warnings),
  });
}
