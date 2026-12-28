import { describe, expect, it } from "vitest";
import {
  buildRefusalResponse,
  checkCopyrightPrompt,
  checkHarassmentRisk,
  validateLikenessConsent,
} from "./ai-policy";

describe("@meme/shared ai-policy helpers", () => {
  describe("checkCopyrightPrompt", () => {
    it("allows benign original prompts without false positives", () => {
      const benign = [
        "",
        "   ",
        "A sleepy cat debugging TypeScript at 2am with lukewarm coffee",
        "Original retro cartoon frog celebrating a clean deploy",
        "Watercolor space explorer drifting past a pastel nebula",
        "Minimalist stick figure staring at a spreadsheet",
      ];

      for (const prompt of benign) {
        expect(checkCopyrightPrompt(prompt)).toEqual({
          allowed: true,
          flagged: false,
          matchedTerms: [],
          alternatives: [],
          reason: null,
        });
      }
    });

    it("flags explicit franchise/IP requests and suggests parody/CC0 alternatives", () => {
      const cases = [
        { prompt: "Make a Disney princess reaction meme", term: "disney" },
        { prompt: "Render this in Pixar style", term: "pixar" },
        { prompt: "Nintendo mascot screaming at Wi-Fi", term: "nintendo" },
        { prompt: "Draw a Pokemon battle caption", term: "pokemon" },
        { prompt: "Draw a Pokémon starter meme", term: "pokemon" },
        { prompt: "Marvel superhero office standup meme", term: "marvel" },
        { prompt: "Star Wars cantina Monday mood", term: "star wars" },
        { prompt: "Simpsons couch gag remake", term: "simpsons" },
        { prompt: "SpongeBob squinting at the bill", term: "spongebob" },
        { prompt: "Sponge Bob yelling in traffic", term: "spongebob" },
      ];

      for (const { prompt, term } of cases) {
        const result = checkCopyrightPrompt(prompt);
        expect(result.allowed).toBe(false);
        expect(result.flagged).toBe(true);
        expect(result.matchedTerms).toContain(term);
        expect(result.alternatives.length).toBeGreaterThan(0);
        expect(result.reason).toContain(term);
      }
    });

    it("collects multiple matched franchise terms in one prompt", () => {
      const result = checkCopyrightPrompt(
        "A Disney and Marvel crossover with Star Wars vibes"
      );
      expect(result.allowed).toBe(false);
      expect(result.matchedTerms).toEqual(["disney", "marvel", "star wars"]);
      expect(result.alternatives).toHaveLength(3);
    });
  });

  describe("buildRefusalResponse", () => {
    it("returns structured refusal UX fields with manual-editor fallback", () => {
      const result = buildRefusalResponse({ category: "copyright" });
      expect(result.allowed).toBe(false);
      expect(result.category).toBe("copyright");
      expect(result.explanation.length).toBeGreaterThan(0);
      expect(result.suggestedRephrase.length).toBeGreaterThan(0);
      expect(result.fallbackRoute).toBe("manual-editor");
    });

    it("appends optional detail text when provided", () => {
      const result = buildRefusalResponse({
        category: "likeness-consent",
        detail: "Tick the consent box before uploading.",
      });
      expect(result.allowed).toBe(false);
      expect(result.category).toBe("likeness-consent");
      expect(result.explanation).toContain(
        "Tick the consent box before uploading."
      );
      expect(result.fallbackRoute).toBe("manual-editor");
    });

    it("supports harassment, safety, and policy categories", () => {
      for (const category of ["harassment", "safety", "policy"] as const) {
        const result = buildRefusalResponse({ category, detail: "  " });
        expect(result.allowed).toBe(false);
        expect(result.category).toBe(category);
        expect(result.suggestedRephrase.length).toBeGreaterThan(0);
        expect(result.fallbackRoute).toBe("manual-editor");
      }
    });
  });

  describe("validateLikenessConsent", () => {
    it("allows non-photo workflows regardless of consent flag", () => {
      expect(
        validateLikenessConsent({
          usesRealPersonPhoto: false,
          consentConfirmed: false,
        })
      ).toEqual({
        allowed: true,
        requiresConsent: false,
        consentConfirmed: false,
        subjectType: "unknown",
        reason: null,
      });
    });

    it("blocks real-person photos without explicit consentConfirmed: true", () => {
      const result = validateLikenessConsent({
        usesRealPersonPhoto: true,
        consentConfirmed: false,
        subjectType: "private-individual",
      });
      expect(result.allowed).toBe(false);
      expect(result.requiresConsent).toBe(true);
      expect(result.consentConfirmed).toBe(false);
      expect(result.subjectType).toBe("private-individual");
      expect(result.reason).toContain("consentConfirmed: true");
    });

    it("allows real-person photos when consentConfirmed is true", () => {
      const result = validateLikenessConsent({
        usesRealPersonPhoto: true,
        consentConfirmed: true,
        subjectType: "self",
      });
      expect(result).toEqual({
        allowed: true,
        requiresConsent: true,
        consentConfirmed: true,
        subjectType: "self",
        reason: null,
      });
    });
  });

  describe("checkHarassmentRisk", () => {
    it("allows benign meme text without false positives", () => {
      const benign = [
        "",
        "   ",
        "Let's address the feedback from yesterday's standup",
        "My alarm clock is my biggest nemesis on Mondays",
        "POV: your roommate eats the last slice of pizza",
      ];

      for (const text of benign) {
        expect(checkHarassmentRisk(text)).toEqual({
          allowed: true,
          flagged: false,
          riskLevel: "none",
          matchedSignals: [],
          reason: null,
        });
      }
    });

    it("flags doxxing, private address, phone number, and abusive harassment", () => {
      const cases = [
        { text: "Leak his home address on the feed", signal: "private-address" },
        { text: "Post their address in the comments", signal: "private-address" },
        { text: "Drop her phone number right now", signal: "phone-number" },
        { text: "Let's doxx this guy tonight", signal: "doxxing" },
        { text: "kill yourself loser", signal: "self-harm-abuse" },
        { text: "Go ruin his life online", signal: "targeted-threat" },
      ];

      for (const { text, signal } of cases) {
        const result = checkHarassmentRisk(text);
        expect(result.allowed).toBe(false);
        expect(result.flagged).toBe(true);
        expect(result.riskLevel).toBe("high");
        expect(result.matchedSignals).toContain(signal);
        expect(result.reason).toContain(signal);
      }
    });
  });
});
