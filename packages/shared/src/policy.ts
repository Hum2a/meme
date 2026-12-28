import type {
  AiEstimateResponse,
  AiGenerationKind,
  MemeDocument,
} from "./schemas";
import { checkCaptionSafety } from "./caption";

/**
 * Signed-off default AI spend cap from Humza (2026-12-28): $0.
 * Any non-zero estimated cost requires explicit human approval before execution.
 */
export const DEFAULT_AI_SPEND_CAP_USD = 0;

const UNIT_COST_USD: Record<AiGenerationKind, number> = {
  "deterministic-caption": 0,
  "ai-caption": 0.002,
  "ai-image-draft": 0.02,
  "ai-image-hd": 0.06,
};

export function estimateAiCost(
  kind: AiGenerationKind,
  count = 1,
  capUsd = DEFAULT_AI_SPEND_CAP_USD
): AiEstimateResponse {
  const unitCostUsd = UNIT_COST_USD[kind];
  const estimatedCostUsd = Number((unitCostUsd * count).toFixed(4));
  const requiresApproval = estimatedCostUsd > capUsd;

  return {
    kind,
    count,
    unitCostUsd,
    estimatedCostUsd,
    defaultCapUsd: capUsd,
    requiresApproval,
    note: requiresApproval
      ? `Estimated cost $${estimatedCostUsd.toFixed(4)} exceeds $${capUsd.toFixed(2)} cap. Explicit approval required before paid spend.`
      : "Free tier / deterministic generation — no approval needed.",
  };
}

export interface IgDryRunPackage {
  account: string;
  postingRoute: "draft-export-dry-run";
  ok: boolean;
  checks: Array<{ id: string; label: string; pass: boolean; detail: string }>;
  payload: {
    templateId: string;
    aspectRatio: string;
    dimensions: { width: number; height: number };
    captionMode: string;
    caption: string;
    altText: string;
    scheduledForIso: string | null;
    schemaVersion: number;
  };
}

export function buildInstagramDryRunPackage(
  doc: MemeDocument,
  account = "@unsolicited.lore.drops",
  altText = "",
  scheduledForIso?: string
): IgDryRunPackage {
  const caption = doc.captionText ?? "";
  const safety = checkCaptionSafety(caption, account, doc.captionMode);
  const ratio = doc.width / doc.height;
  const aspectOk = ratio >= 0.5 && ratio <= 1.91;
  const altOk = altText.trim().length >= 12;
  const accountAllowed = account.toLowerCase() === "@unsolicited.lore.drops";

  const checks = [
    {
      id: "account-scope",
      label: "Authorised account scope",
      pass: accountAllowed,
      detail: accountAllowed
        ? "Scoped to @unsolicited.lore.drops (PRJ-5306)."
        : `Account ${account} is not authorised in the current policy.`,
    },
    {
      id: "caption-safety",
      label: "Caption & no-personal-names guardrail",
      pass: safety.ok,
      detail: safety.ok
        ? `Clean (${safety.characterCount}/${safety.maxCharacters} chars).`
        : safety.warnings.join(" "),
    },
    {
      id: "aspect-ratio",
      label: "Instagram aspect ratio compatibility",
      pass: aspectOk,
      detail: `${doc.width}x${doc.height} (ratio ${ratio.toFixed(2)}, valid 0.50–1.91).`,
    },
    {
      id: "alt-text",
      label: "Accessibility alt text",
      pass: altOk,
      detail: altOk
        ? `Provided (${altText.trim().length} chars).`
        : "Recommended: add at least 12 characters of descriptive alt text.",
    },
  ];

  return {
    account,
    postingRoute: "draft-export-dry-run",
    ok: accountAllowed && safety.ok && aspectOk,
    checks,
    payload: {
      templateId: doc.templateId,
      aspectRatio: `${doc.width}:${doc.height}`,
      dimensions: { width: doc.width, height: doc.height },
      captionMode: doc.captionMode,
      caption,
      altText: altText.trim(),
      scheduledForIso: scheduledForIso ?? null,
      schemaVersion: doc.schemaVersion,
    },
  };
}
