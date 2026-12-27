import type { CaptionCheckResult } from "./schemas";

const INSTAGRAM_MAX_CAPTION_CHARS = 2200;

/**
 * Simple blocklist of common personal-name references & owner-identifying handles
 * for @unsolicited.lore.drops (PRJ-5306). Expandable via KV config later.
 */
const RESTRICTED_PERSONAL_TOKENS = [
  "humza",
  "hum2a",
  "turtwig",
  "baseer",
];

const RESTRICTED_REGEX = new RegExp(
  `\\b(${RESTRICTED_PERSONAL_TOKENS.join("|")})\\b`,
  "gi"
);

export function checkCaptionSafety(
  caption: string,
  account = "@unsolicited.lore.drops",
  mode: "short" | "long-lore-drop" = "long-lore-drop"
): CaptionCheckResult {
  const warnings: string[] = [];
  const flaggedTerms: string[] = [];
  const isLoreAccount = account.toLowerCase().includes("unsolicited.lore.drops");

  if (caption.length > INSTAGRAM_MAX_CAPTION_CHARS) {
    warnings.push(
      `Caption exceeds Instagram limit (${caption.length}/${INSTAGRAM_MAX_CAPTION_CHARS} chars).`
    );
  }

  if (mode === "long-lore-drop" && caption.trim().length > 0 && caption.trim().length < 180) {
    warnings.push(
      "Long-description algorithm mode works best with 180+ characters of narrative lore, hook, and hashtags."
    );
  }

  if (isLoreAccount) {
    const matches = caption.match(RESTRICTED_REGEX) ?? [];
    for (const m of matches) {
      const lower = m.toLowerCase();
      if (!flaggedTerms.includes(lower)) flaggedTerms.push(lower);
    }
    if (flaggedTerms.length > 0) {
      warnings.push(
        `Personal/identifying name(s) detected for ${account}: ${flaggedTerms.join(", ")}. Remove before posting.`
      );
    }
  }

  return {
    ok:
      caption.length <= INSTAGRAM_MAX_CAPTION_CHARS &&
      (!isLoreAccount || flaggedTerms.length === 0),
    account,
    characterCount: caption.length,
    maxCharacters: INSTAGRAM_MAX_CAPTION_CHARS,
    warnings,
    flaggedTerms,
  };
}

/**
 * Generates a free, deterministic long-description algorithm-mode caption template
 * (zero paid AI calls required) built from the meme's text layers.
 */
export function buildAlgorithmLoreCaption(lines: string[], templateName: string): string {
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);
  const hook = cleanLines[0] || "Nobody asked for this lore drop, yet here we are.";
  const body =
    cleanLines.length > 1
      ? cleanLines.slice(1).join(" / ")
      : "The timeline demanded an explanation and the archives did not disappoint.";

  return [
    `${hook}.`,
    "",
    `We need to talk about what actually happened here because the lore runs way deeper than a single ${templateName.toLowerCase()} frame.`,
    "",
    `→ ${body}`,
    "",
    "Save this for the exact moment someone in the group chat needs receipts without an essay. Drop your verdict below — canon event or pure chaos?",
    "",
    "#memes #loredrop #unsolicitedlore #internetculture #relatable #groupchat #dailyhumor #chronicallyonline #memearchive #originalmemes",
  ].join("\n");
}
