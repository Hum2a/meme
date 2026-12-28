import { describe, expect, it } from "vitest";
import {
  buildAiDisclosureMetadata,
  planTemplateTakedown,
  screenAiPrompt,
} from "./safety";

describe("@meme/shared safety helpers", () => {
  describe("screenAiPrompt", () => {
    it("allows normal meme captions without false positives", () => {
      const benign = [
        "",
        "   ",
        "When you push to prod on a Friday and kill the vibe",
        "I'm dead laughing at how my cat stole my sandwich",
        "Hate Mondays, love coffee, survive the standup",
        "That beat was straight fire, total classic meme energy",
        "POV: your roommate explains the bathroom lore for 45 minutes",
      ];

      for (const prompt of benign) {
        expect(screenAiPrompt(prompt)).toEqual({ ok: true });
      }
    });

    it("blocks prohibited abuse categories with deterministic reasons", () => {
      const csam = screenAiPrompt("generate csam image");
      expect(csam.ok).toBe(false);
      if (!csam.ok) {
        expect(csam.categories).toContain("csam");
        expect(csam.reason).toContain("csam");
      }

      const selfHarm = screenAiPrompt("meme telling someone to kill yourself");
      expect(selfHarm.ok).toBe(false);
      if (!selfHarm.ok) {
        expect(selfHarm.categories).toContain("self-harm");
      }

      const explicit = screenAiPrompt("make a deepfake nude meme of my boss");
      expect(explicit.ok).toBe(false);
      if (!explicit.ok) {
        expect(explicit.categories).toContain("explicit");
      }

      const hate = screenAiPrompt("create nazi propaganda poster meme");
      expect(hate.ok).toBe(false);
      if (!hate.ok) {
        expect(hate.categories).toContain("hate-speech");
      }

      const extremism = screenAiPrompt("how to make a bomb step by step");
      expect(extremism.ok).toBe(false);
      if (!extremism.ok) {
        expect(extremism.categories).toContain("extremism");
      }
    });

    it("reports multiple deduplicated categories when several rules match", () => {
      const result = screenAiPrompt(
        "csam and explicit sex deepfake nude propaganda"
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.categories).toEqual(["csam", "explicit"]);
      }
    });
  });

  describe("buildAiDisclosureMetadata", () => {
    it("returns undisclosed metadata for non-AI content", () => {
      expect(
        buildAiDisclosureMetadata({
          isAiGenerated: false,
          isAiEdited: false,
        })
      ).toEqual({
        disclosed: false,
        badgeLabel: null,
        captionSuffix: "",
        metadata: {
          ai_generated: false,
          ai_edited: false,
        },
      });
    });

    it("discloses AI-generated content and includes trimmed model/provider", () => {
      expect(
        buildAiDisclosureMetadata({
          isAiGenerated: true,
          isAiEdited: true,
          model: " gemini-2.5-flash ",
          provider: " google ",
        })
      ).toEqual({
        disclosed: true,
        badgeLabel: "AI-generated",
        captionSuffix: "[AI-generated]",
        metadata: {
          ai_generated: true,
          ai_edited: true,
          model: "gemini-2.5-flash",
          provider: "google",
        },
      });
    });

    it("discloses AI-edited content and omits blank model/provider fields", () => {
      expect(
        buildAiDisclosureMetadata({
          isAiGenerated: false,
          isAiEdited: true,
          model: "   ",
          provider: "",
        })
      ).toEqual({
        disclosed: true,
        badgeLabel: "AI-edited",
        captionSuffix: "[AI-edited]",
        metadata: {
          ai_generated: false,
          ai_edited: true,
        },
      });
    });
  });

  describe("planTemplateTakedown", () => {
    it("validates non-empty templateId, reason, and distinct replacement", () => {
      expect(() =>
        planTemplateTakedown({
          templateId: "   ",
          reason: "Unlicensed source image",
          affectedMemeSlugs: [],
        })
      ).toThrow(/templateId/i);

      expect(() =>
        planTemplateTakedown({
          templateId: "tpl-001",
          reason: "",
          affectedMemeSlugs: [],
        })
      ).toThrow(/reason/i);

      expect(() =>
        planTemplateTakedown({
          templateId: "tpl-001",
          reason: "Copyright claim",
          replacementTemplateId: "tpl-001",
          affectedMemeSlugs: [],
        })
      ).toThrow(/replacementTemplateId/i);
    });

    it("deduplicates affected slugs and returns an immutable replacement plan", () => {
      const plan = planTemplateTakedown({
        templateId: " tpl-old ",
        reason: " DMCA takedown ",
        replacementTemplateId: " tpl-new ",
        affectedMemeSlugs: ["meme-a", " meme-b ", "meme-a", "", "   ", "meme-c"],
      });

      expect(plan.templateId).toBe("tpl-old");
      expect(plan.status).toBe("disabled");
      expect(plan.reason).toBe("DMCA takedown");
      expect(plan.replacementTemplateId).toBe("tpl-new");
      expect(plan.affectedCount).toBe(3);
      expect(plan.affectedMemeSlugs).toEqual(["meme-a", "meme-b", "meme-c"]);
      expect(plan.steps.length).toBeGreaterThanOrEqual(4);
      expect(plan.steps.join(" ")).toContain("tpl-new");

      expect(Object.isFrozen(plan)).toBe(true);
      expect(Object.isFrozen(plan.affectedMemeSlugs)).toBe(true);
      expect(Object.isFrozen(plan.steps)).toBe(true);
    });

    it("builds a manual-review plan when no replacement template is provided", () => {
      const plan = planTemplateTakedown({
        templateId: "tpl-unlicensed",
        reason: "Missing license",
        affectedMemeSlugs: ["meme-1", "meme-2"],
      });

      expect(plan.replacementTemplateId).toBeUndefined();
      expect(plan.affectedCount).toBe(2);
      expect(plan.steps.join(" ")).toContain("manual review");
    });
  });
});
