import { describe, expect, it } from "vitest";
import {
  buildEditableMemeFromPrompt,
  generateSurprisePrompt,
  parseMemePromptIntent,
} from "./prompt-to-meme";
import { MemeDocumentSchema, SCHEMA_VERSION } from "./schemas";
import { ALL_TEMPLATES } from "./templates";

describe("prompt-to-meme", () => {
  describe("parseMemePromptIntent", () => {
    it("splits pipe-delimited captions and detects format and tone", () => {
      const intent = parseMemePromptIntent(
        "Make a meme about two buttons dilemma: ship tonight | refactor at 3 am"
      );
      expect(intent.isAmbiguous).toBe(false);
      expect(intent.clarifyingQuestion).toBeUndefined();
      expect(intent.formatHint).toBe("choice");
      expect(intent.tone).toBe("chaotic");
      expect(intent.captions).toEqual([
        "ship tonight",
        "refactor at 3 am",
      ]);
    });

    it("splits vs/versus comparisons", () => {
      const intent = parseMemePromptIntent(
        "quick 10 minute CSS tweak vs rewriting the entire layout grid"
      );
      expect(intent.isAmbiguous).toBe(false);
      expect(intent.formatHint).toBe("comparison");
      expect(intent.captions).toEqual([
        "quick 10 minute CSS tweak",
        "rewriting the entire layout grid",
      ]);
    });

    it("splits natural when-clause setup and payoff", () => {
      const intent = parseMemePromptIntent(
        "When the deploy passes, nobody touches the keyboard"
      );
      expect(intent.isAmbiguous).toBe(false);
      expect(intent.formatHint).toBe("classic");
      expect(intent.captions).toEqual([
        "When the deploy passes",
        "nobody touches the keyboard",
      ]);
    });

    it("splits arrow and spaced-slash delimiters and quoted strings", () => {
      expect(
        parseMemePromptIntent("sleep early -> debug all night").captions
      ).toEqual(["sleep early", "debug all night"]);

      expect(
        parseMemePromptIntent("plan clean MVP / wake up to 100 tickets").captions
      ).toEqual(["plan clean MVP", "wake up to 100 tickets"]);

      expect(
        parseMemePromptIntent('"Cold coffee" vs "Hot deadline"').captions
      ).toEqual(["Cold coffee", "Hot deadline"]);
    });

    it("detects statement format and strips label prefix", () => {
      const intent = parseMemePromptIntent(
        "Hot take: a clean screenshot beats a 40-slide corporate deck"
      );
      expect(intent.isAmbiguous).toBe(false);
      expect(intent.formatHint).toBe("statement");
      expect(intent.tone).toBe("corporate");
      expect(intent.captions).toEqual([
        "a clean screenshot beats a 40-slide corporate deck",
      ]);
    });

    it("flags empty, generic, and overly short prompts as ambiguous", () => {
      const empty = parseMemePromptIntent("   ");
      expect(empty.isAmbiguous).toBe(true);
      expect(empty.clarifyingQuestion).toBeTruthy();
      expect(empty.captions).toEqual([]);

      const generic = parseMemePromptIntent("make me a funny meme");
      expect(generic.isAmbiguous).toBe(true);
      expect(generic.clarifyingQuestion).toBeTruthy();
      expect(generic.captions).toEqual([]);

      const singleWord = parseMemePromptIntent("coffee");
      expect(singleWord.isAmbiguous).toBe(true);
      expect(singleWord.clarifyingQuestion).toContain("coffee");
    });

    it("detects wholesome and hype tones", () => {
      expect(
        parseMemePromptIntent("Wholesome reminder to drink water during work")
          .tone
      ).toBe("wholesome");
      expect(
        parseMemePromptIntent("Hype launch day shipped on the first try").tone
      ).toBe("hype");
    });
  });

  describe("generateSurprisePrompt", () => {
    it("is strictly deterministic for the same seed including negatives and floats", () => {
      expect(generateSurprisePrompt(42)).toBe(generateSurprisePrompt(42));
      expect(generateSurprisePrompt(0)).toBe(generateSurprisePrompt(0));
      expect(generateSurprisePrompt(-7)).toBe(generateSurprisePrompt(-7));
      expect(generateSurprisePrompt(3.9)).toBe(generateSurprisePrompt(3));
    });

    it("produces varied original non-empty prompts across seeds", () => {
      const results = new Set<string>();
      for (let seed = 0; seed < 25; seed++) {
        const prompt = generateSurprisePrompt(seed);
        expect(prompt.length).toBeGreaterThan(10);
        results.add(prompt);
      }
      expect(results.size).toBeGreaterThanOrEqual(8);
    });
  });

  describe("buildEditableMemeFromPrompt", () => {
    it("produces a valid editable MemeDocument v1 matching an original template", () => {
      const doc = buildEditableMemeFromPrompt(
        "Paying for watermarks vs Free anonymous meme export"
      );

      const parsed = MemeDocumentSchema.parse(doc);
      expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
      expect(parsed.customBackgroundDataUrl).toBeUndefined();
      expect(parsed.createdBy).toBe("human");
      expect(parsed.layers.length).toBeGreaterThanOrEqual(2);
      expect(parsed.layers[0].text).toBe("Paying for watermarks");
      expect(parsed.layers[1].text).toBe("Free anonymous meme export");

      const tpl = ALL_TEMPLATES.find((t) => t.id === parsed.templateId);
      expect(tpl).toBeDefined();
      expect(tpl?.license).toBe("original");
    });

    it("handles escalation prompts with 4 captions without mutating templates", () => {
      const beforeText = ALL_TEMPLATES.map((t) =>
        t.defaultLayers.map((l) => l.text)
      );

      const doc = buildEditableMemeFromPrompt(
        "4-panel escalation: step one | step two | step three | step four"
      );
      const parsed = MemeDocumentSchema.parse(doc);
      const tpl = ALL_TEMPLATES.find((t) => t.id === parsed.templateId);
      expect(tpl?.category).toBe("escalation");
      expect(parsed.layers.slice(0, 4).map((l) => l.text)).toEqual([
        "step one",
        "step two",
        "step three",
        "step four",
      ]);

      const afterText = ALL_TEMPLATES.map((t) =>
        t.defaultLayers.map((l) => l.text)
      );
      expect(afterText).toEqual(beforeText);
    });

    it("works cleanly for surprise prompts and ambiguous prompts", () => {
      for (let seed = 0; seed < 10; seed++) {
        const prompt = generateSurprisePrompt(seed);
        const doc = buildEditableMemeFromPrompt(prompt);
        expect(() => MemeDocumentSchema.parse(doc)).not.toThrow();
        expect(doc.customBackgroundDataUrl).toBeUndefined();
        expect(doc.layers.length).toBeGreaterThan(0);
      }

      const fallbackDoc = buildEditableMemeFromPrompt("");
      expect(() => MemeDocumentSchema.parse(fallbackDoc)).not.toThrow();
      expect(fallbackDoc.layers.length).toBeGreaterThan(0);
    });
  });
});
