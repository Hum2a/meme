import { describe, expect, it } from "vitest";
import {
  buildCaptionTranslationEnvelope,
  buildImageUtilityAltText,
  buildMemeExplanation,
  buildTtsNarrationScript,
  computeDHashFromGray,
  computeHashHammingDistance,
  computeRelativeLuminance,
  computeSmartCropRect,
  computeWcagContrastRatio,
  convertOcrBlocksToLayers,
  extractColorPaletteFromRgba,
  findNearDuplicateHashes,
  normalizeImageDescribeResult,
  pickContrastingCaptionColor,
  sanitizeVoiceDictationToPrompt,
  validateBackgroundRemovalSpec,
  validateUpscaleDejpegSpec,
} from "./ai-image-utils";
import { TextLayerSchema } from "./schemas";

describe("@meme/shared ai-image-utils (slice-e)", () => {
  describe("validateBackgroundRemovalSpec", () => {
    it("accepts a valid request spec and applies safe defaults", () => {
      const result = validateBackgroundRemovalSpec({
        imageUrl: "https://cdn.example.com/cat.png",
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.spec.outputFormat).toBe("png");
        expect(result.spec.edgeFeatherPx).toBe(1);
        expect(result.spec.alphaMatting).toBe(false);
        expect(result.spec.replaceWithColor).toBe("transparent");
      }
    });

    it("accepts base64 data URLs and hex background replacements", () => {
      const result = validateBackgroundRemovalSpec({
        imageUrl: "data:image/webp;base64,UklGRh4AAABXRUJQVlA4",
        outputFormat: "webp",
        edgeFeatherPx: 4,
        alphaMatting: true,
        preserveShadow: true,
        replaceWithColor: "#112233",
        maxDimension: 1024,
      });
      expect(result.ok).toBe(true);
    });

    it("rejects unsafe URLs and invalid color/range values", () => {
      const result = validateBackgroundRemovalSpec({
        imageUrl: "javascript:alert(1)",
        edgeFeatherPx: 99,
        replaceWithColor: "neon-blue",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("imageUrl"))).toBe(true);
        expect(result.errors.some((e) => e.includes("edgeFeatherPx"))).toBe(true);
        expect(result.errors.some((e) => e.includes("replaceWithColor"))).toBe(true);
      }
    });
  });

  describe("validateUpscaleDejpegSpec", () => {
    it("validates valid upscale specs and computes output dimensions", () => {
      const result = validateUpscaleDejpegSpec({
        imageUrl: "/assets/lowres.jpg",
        srcWidth: 640,
        srcHeight: 480,
        scaleFactor: 4,
        dejpegStrength: 65,
        outputFormat: "webp",
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.outputWidth).toBe(2560);
        expect(result.outputHeight).toBe(1920);
        expect(result.spec.dejpegStrength).toBe(65);
      }
    });

    it("rejects upscale factor that exceeds maxOutputDimension", () => {
      const result = validateUpscaleDejpegSpec({
        imageUrl: "https://cdn.example.com/big.jpg",
        srcWidth: 2048,
        srcHeight: 1024,
        scaleFactor: 4,
        maxOutputDimension: 4096,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("outputWidth"))).toBe(true);
      }
    });

    it("rejects non-power-of-two scale factors", () => {
      const result = validateUpscaleDejpegSpec({
        imageUrl: "https://cdn.example.com/img.png",
        srcWidth: 500,
        srcHeight: 500,
        scaleFactor: 3,
      });
      expect(result.ok).toBe(false);
    });
  });

  describe("convertOcrBlocksToLayers", () => {
    it("converts normalized OCR blocks into reading-order TextLayer objects", () => {
      const layers = convertOcrBlocksToLayers([
        {
          id: "bottom",
          text: "BOTTOM TEXT",
          bbox: { x: 0.1, y: 0.8, w: 0.8, h: 0.1 },
          confidence: 0.92,
        },
        {
          id: "noise",
          text: "low confidence artifact",
          bbox: { x: 0.2, y: 0.5, w: 0.4, h: 0.05 },
          confidence: 0.1,
        },
        {
          id: "top",
          text: "TOP \u202ETEXT",
          bbox: { x: 0.1, y: 0.05, w: 0.8, h: 0.1 },
          confidence: 0.98,
          suggestedFill: "#fef08a",
        },
      ]);

      expect(layers).toHaveLength(2);
      expect(layers[0].id).toBe("top");
      expect(layers[0].text).toBe("TOP TEXT");
      expect(layers[0].x).toBeCloseTo(0.5, 5);
      expect(layers[0].y).toBeCloseTo(0.1, 5);
      expect(layers[0].uppercase).toBe(true);
      expect(layers[0].fill).toBe("#fef08a");
      expect(layers[1].id).toBe("bottom");
      for (const layer of layers) {
        expect(() => TextLayerSchema.parse(layer)).not.toThrow();
      }
    });

    it("converts pixel-space boxes when image dimensions are supplied", () => {
      const layers = convertOcrBlocksToLayers(
        [
          {
            text: "Hello world",
            bbox: { x: 100, y: 200, w: 800, h: 100 },
            confidence: 0.95,
          },
        ],
        { imageWidth: 1000, imageHeight: 1000, uppercaseMode: "never" }
      );
      expect(layers).toHaveLength(1);
      expect(layers[0].x).toBeCloseTo(0.5, 5);
      expect(layers[0].y).toBeCloseTo(0.25, 5);
      expect(layers[0].maxWidth).toBeCloseTo(0.8, 5);
      expect(layers[0].fontSize).toBeCloseTo(0.08, 5);
      expect(layers[0].uppercase).toBe(false);
    });

    it("throws when pixel coordinateSpace is requested without image dimensions", () => {
      expect(() =>
        convertOcrBlocksToLayers(
          [{ text: "Hi", bbox: { x: 10, y: 10, w: 50, h: 20 }, confidence: 0.9 }],
          { coordinateSpace: "pixel" }
        )
      ).toThrow();
    });

    it("deduplicates duplicate block IDs and caps at maxLayers", () => {
      const layers = convertOcrBlocksToLayers(
        [
          { id: "dup", text: "One", bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, confidence: 0.9 },
          { id: "dup", text: "Two", bbox: { x: 0.5, y: 0.1, w: 0.3, h: 0.1 }, confidence: 0.9 },
          { id: "dup", text: "Three", bbox: { x: 0.1, y: 0.3, w: 0.3, h: 0.1 }, confidence: 0.9 },
        ],
        { maxLayers: 2 }
      );
      expect(layers.map((l) => l.id)).toEqual(["dup", "dup-2"]);
    });
  });

  describe("buildImageUtilityAltText", () => {
    it("composes accessible alt text with deduplicated visible text", () => {
      const result = buildImageUtilityAltText({
        templateName: "Two Buttons",
        style: "cartoon",
        sceneSummary: "a sweating character staring at two red buttons.",
        visibleText: ["Ship fast", "Write tests", "ship fast"],
      });
      expect(result.includesVisibleText).toBe(true);
      expect(result.truncated).toBe(false);
      expect(result.altText).toContain("cartoon Two Buttons meme");
      expect(result.altText).toContain('"Ship fast" / "Write tests"');
      expect(result.characterCount).toBe(result.altText.length);
    });

    it("truncates cleanly at word boundary when exceeding maxLength", () => {
      const result = buildImageUtilityAltText({
        sceneSummary: "an extraordinarily dramatic cat typing aggressively at a glowing terminal",
        visibleText: ["Deploying to production on Friday afternoon without fear or hesitation"],
        maxLength: 60,
      });
      expect(result.truncated).toBe(true);
      expect(result.altText.length).toBeLessThanOrEqual(60);
      expect(result.altText.endsWith("...")).toBe(true);
    });
  });

  describe("buildCaptionTranslationEnvelope", () => {
    it("auto-detects joke-preservation notes for POV, uppercase, and ellipses", () => {
      const env = buildCaptionTranslationEnvelope({
        sourceLocale: "en-US",
        targetLocale: "es-MX",
        sourceCaptions: ["POV: you fixed one CSS bug...", "EVERYTHING IS FINE"],
        translatedCaptions: ["POV: arreglaste un error de CSS...", "TODO ESTÁ BIEN"],
        register: "slang",
      });
      expect(env.sourceLocale).toBe("en-US");
      expect(env.targetLocale).toBe("es-MX");
      expect(env.register).toBe("slang");
      const types = env.jokePreservationNotes.map((n) => n.type);
      expect(types).toContain("format-pun");
      expect(types).toContain("tone");
      expect(env.status).toBe("draft");
    });

    it("preserves explicit joke-preservation notes and cultural adaptations", () => {
      const env = buildCaptionTranslationEnvelope({
        sourceLocale: "en",
        targetLocale: "ja",
        sourceCaptions: ["Commit and pray"],
        jokePreservationNotes: [
          {
            type: "idiom",
            sourcePhrase: "Commit and pray",
            note: "Keep the developer gallows-humor tone.",
          },
        ],
        culturalAdaptations: ["Keep English git term 'commit' in katakana."],
        status: "reviewed",
      });
      expect(env.jokePreservationNotes).toHaveLength(1);
      expect(env.culturalAdaptations).toHaveLength(1);
      expect(env.status).toBe("reviewed");
    });
  });

  describe("sanitizeVoiceDictationToPrompt", () => {
    it("strips wake phrases, filler words, stutters, and converts spoken punctuation", () => {
      const result = sanitizeVoiceDictationToPrompt(
        "Hey meme maker, um make make a meme new line quick CSS fix comma uh three hours later exclamation mark"
      );
      expect(result.isEmpty).toBe(false);
      expect(result.removedFillers).toContain("um");
      expect(result.removedFillers).toContain("uh");
      expect(result.convertedPunctuationCount).toBe(3);
      expect(result.prompt).toBe("make a meme | quick CSS fix, three hours later!");
    });

    it("handles empty and bidi-spoofed transcripts safely", () => {
      const empty = sanitizeVoiceDictationToPrompt("   um   uh  ");
      expect(empty.isEmpty).toBe(true);
      expect(empty.prompt).toBe("");

      const bidi = sanitizeVoiceDictationToPrompt("cat \u202Edebugging");
      expect(bidi.prompt).toBe("cat debugging");
    });
  });

  describe("buildTtsNarrationScript", () => {
    it("builds segments, expands abbreviations, skips hidden layers, and escapes SSML", () => {
      const script = buildTtsNarrationScript({
        title: "Dev Life & Co",
        templateName: "Classic Macro",
        layers: [
          { text: "POV: editing CSS IRL", hidden: false },
          { text: "SECRET HIDDEN LAYER", hidden: true },
          { text: "EVERYTHING BROKE <AGAIN>", hidden: false },
        ],
        pauseMs: 500,
      });

      expect(script.segments.map((s) => s.role)).toEqual(["intro", "setup", "punchline"]);
      expect(script.plainScript).toContain("Point of view:");
      expect(script.plainScript).toContain("C S S");
      expect(script.plainScript).toContain("in real life");
      expect(script.plainScript).not.toContain("SECRET HIDDEN LAYER");
      expect(script.plainScript).toContain("Everything broke <again>.");
      expect(script.cueScript).toContain("[pause 500ms]");
      expect(script.ssml).toContain("&amp;");
      expect(script.ssml).toContain("&lt;again&gt;");
      expect(script.ssml).toContain('<break time="500ms"/>');
      expect(script.estimatedTotalDurationMs).toBeGreaterThan(1000);
    });
  });

  describe("normalizeImageDescribeResult", () => {
    it("normalizes, lowercases, and deduplicates tags and clamps confidence", () => {
      const result = normalizeImageDescribeResult({
        summary: "  A sleepy tabby cat beside a laptop.  ",
        tags: ["#Cat", "cat", "Late Night!", "   ", "tabby cat"],
        mood: "  COZY ",
        subjects: ["cat", "Cat", "laptop"],
        dominantColors: ["#112233", "#FFFFFF"],
        detectedTextSnippets: [" 2AM DEBUG "],
        confidence: 1.5,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.summary).toBe("A sleepy tabby cat beside a laptop.");
        expect(result.data.tags).toEqual(["cat", "late-night", "tabby-cat"]);
        expect(result.data.mood).toBe("cozy");
        expect(result.data.subjects).toEqual(["cat", "laptop"]);
        expect(result.data.containsText).toBe(true);
        expect(result.data.confidence).toBe(1);
      }
    });

    it("rejects missing summary or invalid hex dominant color", () => {
      const result = normalizeImageDescribeResult({
        summary: "",
        tags: ["meme"],
        dominantColors: ["not-a-color"],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe("extractColorPaletteFromRgba & pickContrastingCaptionColor", () => {
    it("extracts dominant opaque swatches and ignores transparent pixels", () => {
      // 4x2 = 8 pixels: 4 red, 2 blue, 2 transparent green
      const rgba = new Uint8ClampedArray([
        240, 20, 20, 255, 242, 18, 22, 255, 238, 22, 18, 255, 240, 20, 20, 255,
        20, 40, 230, 255, 22, 38, 232, 255,
        0, 255, 0, 0, 0, 255, 0, 10,
      ]);

      const palette = extractColorPaletteFromRgba(rgba, 4, 2, { maxColors: 3 });
      expect(palette).toHaveLength(2);
      expect(palette[0].count).toBe(4);
      expect(palette[0].ratio).toBeCloseTo(4 / 6, 3);
      expect(palette[0].rgb.r).toBeGreaterThan(220);
      expect(palette[1].count).toBe(2);
      expect(palette[1].rgb.b).toBeGreaterThan(220);
    });

    it("returns empty array when all pixels are transparent", () => {
      const rgba = new Uint8ClampedArray(4 * 4).fill(0);
      expect(extractColorPaletteFromRgba(rgba, 2, 2)).toEqual([]);
    });

    it("computes accurate WCAG contrast ratios and picks contrasting colors", () => {
      expect(computeRelativeLuminance("#000000")).toBeCloseTo(0, 5);
      expect(computeRelativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
      expect(computeWcagContrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 2);

      const onDark = pickContrastingCaptionColor("#0b0f19");
      expect(onDark.fill).toBe("#FFFFFF");
      expect(onDark.stroke).toBe("#000000");
      expect(onDark.meetsWcagAAA).toBe(true);

      const onLight = pickContrastingCaptionColor("#f8fafc");
      expect(["#111111", "#0F172A"]).toContain(onLight.fill);
      expect(onLight.stroke).toBe("#FFFFFF");
      expect(onLight.meetsWcagAAA).toBe(true);
    });
  });

  describe("computeSmartCropRect", () => {
    it("shifts crop window toward a right-side subject box on landscape image", () => {
      const result = computeSmartCropRect({
        srcWidth: 1600,
        srcHeight: 900,
        targetAspect: "1:1",
        subjectBoxes: [{ x: 0.72, y: 0.2, w: 0.2, h: 0.5, weight: 2 }],
      });
      expect(result.cropRect.h).toBe(1);
      expect(result.cropRect.w).toBeCloseTo(900 / 1600, 5);
      // Clamped flush to the right edge so the subject stays fully framed.
      expect(result.cropRect.x + result.cropRect.w).toBeCloseTo(1, 5);
      expect(result.preservedSubjectCoverage).toBe(1);
      expect(result.clippedSubjects).toBe(0);
      expect(result.pixelRect.w).toBe(900);
      expect(result.pixelRect.h).toBe(900);
    });

    it("defaults to centered crop when no focal hints are provided", () => {
      const result = computeSmartCropRect({
        srcWidth: 1000,
        srcHeight: 2000,
        targetAspect: "1:1",
      });
      expect(result.focalCenter).toEqual({ x: 0.5, y: 0.5 });
      expect(result.cropRect).toEqual({ x: 0, y: 0.25, w: 1, h: 0.5 });
    });

    it("reports clipped subject coverage when a wide subject exceeds crop width", () => {
      const result = computeSmartCropRect({
        srcWidth: 1600,
        srcHeight: 900,
        targetAspect: "9:16",
        subjectBoxes: [{ x: 0.1, y: 0.2, w: 0.8, h: 0.6 }],
      });
      expect(result.clippedSubjects).toBe(1);
      expect(result.preservedSubjectCoverage).toBeLessThan(1);
      expect(result.preservedSubjectCoverage).toBeGreaterThan(0);
    });
  });

  describe("computeDHashFromGray & findNearDuplicateHashes", () => {
    function makeHorizontalGradient(w: number, h: number, offset = 0, reverse = false): Uint8Array {
      const buf = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const val = reverse ? 255 - (x / (w - 1)) * 200 : (x / (w - 1)) * 200;
          buf[y * w + x] = Math.max(0, Math.min(255, Math.round(val + offset)));
        }
      }
      return buf;
    }

    it("produces identical 64-bit hashes for brightness-shifted copies", () => {
      const a = computeDHashFromGray(makeHorizontalGradient(32, 32, 0), 32, 32);
      const b = computeDHashFromGray(makeHorizontalGradient(32, 32, 25), 32, 32);
      const c = computeDHashFromGray(makeHorizontalGradient(32, 32, 0, true), 32, 32);

      expect(a).toHaveLength(16);
      expect(a).toBe(b);
      expect(computeHashHammingDistance(a, b)).toBe(0);
      expect(computeHashHammingDistance(a, c)).toBe(64);
    });

    it("finds near-duplicate pairs sorted by Hamming distance", () => {
      const pairs = findNearDuplicateHashes(
        [
          { id: "m1", hash: "0000000000000000" },
          { id: "m2", hash: "0000000000000003" }, // dist 2
          { id: "m3", hash: "0000000000000001" }, // dist 1 from m1 and m2
          { id: "m4", hash: "ffffffffffffffff" }, // dist 64
        ],
        { maxDistance: 4 }
      );
      expect(pairs).toEqual([
        { idA: "m1", idB: "m3", distance: 1, similarity: 0.9844 },
        { idA: "m2", idB: "m3", distance: 1, similarity: 0.9844 },
        { idA: "m1", idB: "m2", distance: 2, similarity: 0.9688 },
      ]);
    });
  });

  describe("buildMemeExplanation", () => {
    it("produces a structured explanation with setup, punchline, and spoiler-free summary", () => {
      const explanation = buildMemeExplanation({
        templateName: "Approve / Reject",
        templateOrigin: "Classic two-panel preference macro",
        format: "comparison",
        layers: [
          { text: "Reading the documentation", hidden: false },
          { text: "hidden note", hidden: true },
          { text: "Trial and error for 4 hours", hidden: false },
        ],
        audience: "software developers",
        tone: "self-deprecating",
      });

      expect(explanation.visibleText).toEqual([
        "Reading the documentation",
        "Trial and error for 4 hours",
      ]);
      expect(explanation.setup).toBe("Reading the documentation");
      expect(explanation.punchline).toBe("Trial and error for 4 hours");
      expect(explanation.formatMechanic).toContain("side-by-side");
      expect(explanation.culturalNotes.length).toBeGreaterThanOrEqual(2);
      expect(explanation.spoilerFreeSummary).not.toContain("Trial and error");
      expect(explanation.accessibilitySummary).toContain("Approve / Reject");
    });

    it("handles empty layers gracefully with fallback copy", () => {
      const explanation = buildMemeExplanation({
        templateName: "Mystery Frame",
      });
      expect(explanation.setup).toBe("Uses the Mystery Frame template.");
      expect(explanation.punchline).toContain("Single-beat statement");
    });
  });
});
