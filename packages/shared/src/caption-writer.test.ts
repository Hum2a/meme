import { describe, expect, it } from "vitest";
import {
  CAPTION_WRITER_COST_USD,
  CAPTION_WRITER_PROVENANCE,
  DEFAULT_CAPTION_ACCOUNT,
  RANKED_CAPTION_COUNT,
  buildCaptionFromDescription,
  fitCaptionToTextBox,
  punchUpCaption,
  resolveToneBand,
  scoreCaptionPunchiness,
  writeRankedCaptions,
} from "./caption-writer";

describe("resolveToneBand", () => {
  it("maps 0..100 cleanly across all five tone bands", () => {
    expect(resolveToneBand(0).band).toBe("wholesome");
    expect(resolveToneBand(19).band).toBe("wholesome");
    expect(resolveToneBand(20).band).toBe("neutral");
    expect(resolveToneBand(39).band).toBe("neutral");
    expect(resolveToneBand(40).band).toBe("dry");
    expect(resolveToneBand(59).band).toBe("dry");
    expect(resolveToneBand(60).band).toBe("chaotic");
    expect(resolveToneBand(79).band).toBe("chaotic");
    expect(resolveToneBand(80).band).toBe("unhinged");
    expect(resolveToneBand(100).band).toBe("unhinged");
  });

  it("clamps out-of-range and non-finite inputs", () => {
    expect(resolveToneBand(-25).clampedValue).toBe(0);
    expect(resolveToneBand(-25).band).toBe("wholesome");
    expect(resolveToneBand(250).clampedValue).toBe(100);
    expect(resolveToneBand(250).band).toBe("unhinged");
    expect(resolveToneBand(Number.NaN).clampedValue).toBe(50);
    expect(resolveToneBand(Number.NaN).band).toBe("dry");
  });
});

describe("writeRankedCaptions", () => {
  it("returns 8 unique deterministic captions sorted descending by punchinessScore", () => {
    const first = writeRankedCaptions({
      topic: "deploying on Friday",
      templateName: "This Is Fine",
      tone: 52,
    });
    const second = writeRankedCaptions({
      topic: "deploying on Friday",
      templateName: "This Is Fine",
      tone: 52,
    });

    expect(first).toEqual(second);
    expect(first.provenance).toBe(CAPTION_WRITER_PROVENANCE);
    expect(first.estimatedCostUsd).toBe(CAPTION_WRITER_COST_USD);
    expect(first.account).toBe(DEFAULT_CAPTION_ACCOUNT);
    expect(first.options).toHaveLength(RANKED_CAPTION_COUNT);
    expect(first.allSafe).toBe(true);

    const uniqueTexts = new Set(first.options.map((opt) => opt.text));
    expect(uniqueTexts.size).toBe(RANKED_CAPTION_COUNT);

    for (let i = 1; i < first.options.length; i += 1) {
      expect(first.options[i - 1].punchinessScore).toBeGreaterThanOrEqual(
        first.options[i].punchinessScore
      );
    }

    for (const opt of first.options) {
      expect(opt.safety.account).toBe(DEFAULT_CAPTION_ACCOUNT);
      expect(opt.safety.ok).toBe(true);
      expect(opt.toneBand).toBe("dry");
    }
  });

  it("flags restricted personal tokens via checkCaptionSafety", () => {
    const result = writeRankedCaptions({
      topic: "humza fixing prod",
      tone: 70,
    });

    expect(result.allSafe).toBe(false);
    expect(result.options.every((opt) => opt.safety.ok === false)).toBe(true);
    expect(result.options[0].safety.flaggedTerms).toContain("humza");
  });

  it("adapts copy across tone bands", () => {
    const wholesome = writeRankedCaptions({ topic: "morning coffee", tone: 10 });
    const unhinged = writeRankedCaptions({ topic: "morning coffee", tone: 95 });

    expect(wholesome.tone.band).toBe("wholesome");
    expect(unhinged.tone.band).toBe("unhinged");
    expect(wholesome.options[0].text).not.toBe(unhinged.options[0].text);
  });
});

describe("scoreCaptionPunchiness", () => {
  it("scores concise punchy lines higher than bloated filler lines", () => {
    const punchy = scoreCaptionPunchiness(
      "Expected peace; received Tuesday standup instead.",
      "dry"
    );
    const bloated = scoreCaptionPunchiness(
      "I mean honestly basically literally it is really just very kind of sort of like a Tuesday standup to be honest.",
      "dry"
    );

    expect(punchy).toBeGreaterThan(bloated);
    expect(punchy).toBeLessThanOrEqual(100);
    expect(bloated).toBeGreaterThanOrEqual(1);
  });
});

describe("fitCaptionToTextBox", () => {
  it("keeps short captions at full font scale on a single line", () => {
    const fit = fitCaptionToTextBox({
      text: "Zero notes.",
      maxWidth: 400,
      fontSize: 32,
      maxLines: 2,
    });

    expect(fit.fits).toBe(true);
    expect(fit.truncated).toBe(false);
    expect(fit.fontScale).toBe(1);
    expect(fit.lineCount).toBe(1);
    expect(fit.overflowChars).toBe(0);
  });

  it("scales down font size to fit medium captions inside maxLines", () => {
    const fit = fitCaptionToTextBox({
      text: "When the quick hotfix turns into a four hour archaeology mission across six repos",
      maxWidth: 260,
      fontSize: 28,
      maxLines: 3,
      minFontScale: 0.5,
    });

    expect(fit.fits).toBe(true);
    expect(fit.truncated).toBe(false);
    expect(fit.fontScale).toBeLessThan(1);
    expect(fit.fontScale).toBeGreaterThanOrEqual(0.5);
    expect(fit.lineCount).toBeLessThanOrEqual(3);
  });

  it("truncates with ellipsis when caption still overflows at minFontScale", () => {
    const fit = fitCaptionToTextBox({
      text: "This is an extraordinarily long meme caption that keeps going and going and going with way too many words for a tiny sticker box corner",
      maxWidth: 160,
      fontSize: 24,
      maxLines: 2,
      minFontScale: 0.65,
    });

    expect(fit.fits).toBe(false);
    expect(fit.truncated).toBe(true);
    expect(fit.fontScale).toBe(0.65);
    expect(fit.lineCount).toBe(2);
    expect(fit.text.endsWith("…")).toBe(true);
    expect(fit.overflowChars).toBeGreaterThan(0);
  });

  it("handles empty text gracefully", () => {
    const fit = fitCaptionToTextBox({
      text: "   ",
      maxWidth: 300,
      fontSize: 24,
      maxLines: 2,
    });

    expect(fit.fits).toBe(true);
    expect(fit.lines).toEqual([]);
    expect(fit.lineCount).toBe(0);
  });
});

describe("punchUpCaption", () => {
  it("strips filler words while preserving core subject words and respecting tone", () => {
    const res = punchUpCaption({
      caption: "Honestly I mean the meeting was literally just kind of a calendar trap",
      tone: 50,
      preserveWords: ["meeting", "calendar", "trap"],
    });

    expect(res.removedWords.length).toBeGreaterThan(0);
    expect(res.rewrittenWordCount).toBeLessThan(res.originalWordCount);
    expect(res.rewritten.toLowerCase()).toContain("meeting");
    expect(res.rewritten.toLowerCase()).toContain("calendar");
    expect(res.rewritten.toLowerCase()).toContain("trap");
    expect(res.rewritten.endsWith(".")).toBe(true);
    expect(res.punchinessAfter).toBeGreaterThanOrEqual(res.punchinessBefore);
    expect(res.safety.ok).toBe(true);
  });

  it("applies chaotic and unhinged tone styling and maxWords clamping", () => {
    const chaotic = punchUpCaption({
      caption: "Basically the WiFi died right before the demo started",
      tone: 72,
      maxWords: 5,
      preserveWords: ["WiFi"],
    });

    expect(chaotic.tone.band).toBe("chaotic");
    expect(chaotic.rewritten.endsWith("!")).toBe(true);
    expect(chaotic.rewritten.toLowerCase()).toContain("wifi");
    expect(chaotic.rewrittenWordCount).toBeLessThanOrEqual(5);

    const unhinged = punchUpCaption({
      caption: "Actually the toaster judged my breakfast",
      tone: 92,
    });

    expect(unhinged.tone.band).toBe("unhinged");
    expect(unhinged.rewritten).toContain("no mercy!");
  });
});

describe("buildCaptionFromDescription", () => {
  it("converts a structured observation into summary and 8 ranked safe captions", () => {
    const result = buildCaptionFromDescription({
      description: {
        subject: "a tired cat",
        setting: "a glowing desk",
        mood: "deadpan",
        action: "staring at an unclosed laptop",
      },
      tone: 48,
      templateName: "Late Night Desk",
    });

    expect(result.provenance).toBe(CAPTION_WRITER_PROVENANCE);
    expect(result.estimatedCostUsd).toBe(CAPTION_WRITER_COST_USD);
    expect(result.summary).toContain("a tired cat");
    expect(result.summary).toContain("a glowing desk");
    expect(result.summary).toContain("deadpan");
    expect(result.summary).toContain("staring at an unclosed laptop");
    expect(result.captions).toHaveLength(RANKED_CAPTION_COUNT);
    expect(result.recommended.text).toBe(result.captions[0].text);
    expect(result.captions.every((c) => c.safety.ok)).toBe(true);
  });
});
