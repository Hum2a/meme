import { describe, expect, it } from "vitest";
import { buildAlgorithmLoreCaption, checkCaptionSafety } from "./caption";
import {
  CaptionCheckRequestSchema,
  CaptionCheckResultSchema,
  TextLayerSchema,
} from "./schemas";
import {
  detectMixedScriptHomoglyph,
  escapeHtmlText,
  stripBidiOverrides,
} from "./text-security";

describe("caption safety & layout (PRJ-5190)", () => {
  describe("checkCaptionSafety", () => {
    it("allows empty and whitespace-only captions without flagging restricted terms", () => {
      for (const empty of ["", "   ", "\n\n\t\n"]) {
        const result = checkCaptionSafety(empty, "@unsolicited.lore.drops", "long-lore-drop");
        expect(result.ok).toBe(true);
        expect(result.characterCount).toBe(empty.length);
        expect(result.maxCharacters).toBe(2200);
        expect(result.flaggedTerms).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(CaptionCheckResultSchema.safeParse(result).success).toBe(true);
      }
    });

    it("enforces exact Instagram 2200-character boundary", () => {
      const at2199 = "a".repeat(2199);
      const at2200 = "a".repeat(2200);
      const at2201 = "a".repeat(2201);

      const res2199 = checkCaptionSafety(at2199);
      expect(res2199.ok).toBe(true);
      expect(res2199.characterCount).toBe(2199);
      expect(res2199.warnings).toEqual([]);

      const res2200 = checkCaptionSafety(at2200);
      expect(res2200.ok).toBe(true);
      expect(res2200.characterCount).toBe(2200);
      expect(res2200.warnings).toEqual([]);

      const res2201 = checkCaptionSafety(at2201);
      expect(res2201.ok).toBe(false);
      expect(res2201.characterCount).toBe(2201);
      expect(res2201.warnings.some((w) => w.includes("2201/2200"))).toBe(true);

      // Schema gate aligns with the 2200 limit
      expect(CaptionCheckRequestSchema.safeParse({ caption: at2200 }).success).toBe(true);
      expect(CaptionCheckRequestSchema.safeParse({ caption: at2201 }).success).toBe(false);
    });

    it("applies the 180-character recommendation warning in long-lore-drop mode only", () => {
      const len179 = "x".repeat(179);
      const len180 = "x".repeat(180);

      const warnRes = checkCaptionSafety(len179, "@unsolicited.lore.drops", "long-lore-drop");
      expect(warnRes.ok).toBe(true);
      expect(warnRes.warnings).toHaveLength(1);
      expect(warnRes.warnings[0]).toContain("180+");

      const okRes = checkCaptionSafety(len180, "@unsolicited.lore.drops", "long-lore-drop");
      expect(okRes.ok).toBe(true);
      expect(okRes.warnings).toEqual([]);

      const shortMode = checkCaptionSafety("short take", "@unsolicited.lore.drops", "short");
      expect(shortMode.ok).toBe(true);
      expect(shortMode.warnings).toEqual([]);
    });

    it("handles Unicode, CJK, accented text, and emoji accurately", () => {
      const unicodeCaption = "Café lore drop ☕🔥✨ 日本語のテスト — canon event or chaos?";
      const result = checkCaptionSafety(unicodeCaption, "@unsolicited.lore.drops", "short");
      expect(result.ok).toBe(true);
      expect(result.characterCount).toBe(unicodeCaption.length);
      expect(result.flaggedTerms).toEqual([]);

      const emojiAtBoundary = "🔥".repeat(1100); // 1100 emoji = 2200 UTF-16 code units
      expect(emojiAtBoundary.length).toBe(2200);
      expect(checkCaptionSafety(emojiAtBoundary, "@unsolicited.lore.drops", "short").ok).toBe(true);

      const emojiOverBoundary = "🔥".repeat(1101);
      expect(emojiOverBoundary.length).toBe(2202);
      expect(checkCaptionSafety(emojiOverBoundary, "@unsolicited.lore.drops", "short").ok).toBe(false);
    });

    it("blocks personal/identifying names on @unsolicited.lore.drops case-insensitively", () => {
      const tokens = ["Humza", "HUM2A", "turtwig", "Baseer"];
      for (const token of tokens) {
        const res = checkCaptionSafety(
          `Credit to ${token} for the lore drop.`,
          "@unsolicited.lore.drops",
          "short"
        );
        expect(res.ok).toBe(false);
        expect(res.flaggedTerms).toContain(token.toLowerCase());
        expect(res.warnings.some((w) => w.includes("@unsolicited.lore.drops"))).toBe(true);
      }
    });

    it("deduplicates repeated flagged terms and respects word boundaries", () => {
      const repeated = checkCaptionSafety(
        "Humza and HUMZA and @humza posted about turtwig.",
        "@UNSOLICITED.LORE.DROPS",
        "short"
      );
      expect(repeated.ok).toBe(false);
      expect(repeated.flaggedTerms).toEqual(["humza", "turtwig"]);

      // Non-lore account allows those terms without blocking
      const otherAccount = checkCaptionSafety(
        "Shoutout to Humza and Turtwig!",
        "@other.account",
        "short"
      );
      expect(otherAccount.ok).toBe(true);
      expect(otherAccount.flaggedTerms).toEqual([]);
    });

    it("flags both length overflow and personal names simultaneously", () => {
      const combined = `Humza ${"a".repeat(2200)}`;
      const res = checkCaptionSafety(combined, "@unsolicited.lore.drops", "long-lore-drop");
      expect(res.ok).toBe(false);
      expect(res.flaggedTerms).toEqual(["humza"]);
      expect(res.warnings.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("buildAlgorithmLoreCaption", () => {
    it("falls back to default hook and body when given empty or blank lines", () => {
      const caption = buildAlgorithmLoreCaption(["", "   ", "\t"], "Classic Macro");
      expect(caption).toContain("Nobody asked for this lore drop, yet here we are.");
      expect(caption).toContain("The timeline demanded an explanation");
      expect(caption).toContain("classic macro");
      expect(caption).toContain("#loredrop");
      expect(checkCaptionSafety(caption).ok).toBe(true);
      expect(caption.length).toBeGreaterThanOrEqual(180);
    });

    it("uses single line as hook and multiple trimmed lines joined by slash", () => {
      const single = buildAlgorithmLoreCaption(["  ONLY ONE LINE  "], "Hot Take");
      expect(single).toContain("ONLY ONE LINE.");
      expect(single).toContain("The timeline demanded an explanation");

      const multi = buildAlgorithmLoreCaption(
        ["  Hook line  ", "", "Second line  ", "  Third line"],
        "Two-Panel"
      );
      expect(multi).toContain("Hook line.");
      expect(multi).toContain("→ Second line / Third line");
      expect(multi).toContain("two-panel frame");
    });

    it("preserves Unicode and emoji in generated lore captions", () => {
      const caption = buildAlgorithmLoreCaption(
        ["POV: 3 AM deploy 🚀", "Zero bugs… supposedly 😅"],
        "Breaking Lore"
      );
      expect(caption).toContain("POV: 3 AM deploy 🚀.");
      expect(caption).toContain("→ Zero bugs… supposedly 😅");
      expect(checkCaptionSafety(caption).ok).toBe(true);
    });
  });

  describe("TextLayerSchema layout & character boundaries", () => {
    const base = { id: "slot-1", text: "Hello", x: 0.5, y: 0.5 };

    it("enforces max 400 characters and allows empty text", () => {
      expect(TextLayerSchema.safeParse({ ...base, text: "" }).success).toBe(true);
      expect(TextLayerSchema.safeParse({ ...base, text: "a".repeat(400) }).success).toBe(true);
      expect(TextLayerSchema.safeParse({ ...base, text: "a".repeat(401) }).success).toBe(false);
    });

    it("enforces normalized x, y, maxWidth, and fontSize bounds", () => {
      expect(TextLayerSchema.safeParse({ ...base, x: 0, y: 1, maxWidth: 0.1, fontSize: 0.01 }).success).toBe(true);
      expect(TextLayerSchema.safeParse({ ...base, x: 1, y: 0, maxWidth: 1, fontSize: 0.25 }).success).toBe(true);
      expect(TextLayerSchema.safeParse({ ...base, x: -0.01 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, x: 1.01 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, y: -0.01 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, y: 1.01 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, maxWidth: 0.09 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, maxWidth: 1.01 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, fontSize: 0.009 }).success).toBe(false);
      expect(TextLayerSchema.safeParse({ ...base, fontSize: 0.26 }).success).toBe(false);
    });

    it("escapes HTML, strips bidi overrides, and flags mixed-script homoglyphs", () => {
      expect(escapeHtmlText('<script>"x" & \'y\'</script>')).toBe(
        "&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;"
      );
      expect(stripBidiOverrides("safe\u202Egpj.exe\u2066name")).toBe("safegpj.exename");
      expect(detectMixedScriptHomoglyph("unsolicited")).toBe(false);
      expect(detectMixedScriptHomoglyph("аdmin")).toBe(true); // Cyrillic 'а' + Latin 'dmin'
    });
  });
});
