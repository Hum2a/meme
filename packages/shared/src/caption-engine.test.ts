import { describe, expect, it } from "vitest";
import {
  ALT_TEXT_MAX_RECOMMENDED,
  CAPTION_ENGINE_COST_USD,
  CAPTION_ENGINE_PROVENANCE,
  CAPTION_MODES,
  CTA_LIBRARY,
  HASHTAG_LIBRARY,
  VOICE_PRESETS,
  advanceSeries,
  applyVoiceSanityCheck,
  checkBannedHashtags,
  computeReadability,
  createSeriesState,
  findBannedPhrases,
  formatSeriesTag,
  generateAltText,
  generateCaption,
  generateCaptionVariants,
  generateFirstComment,
  generateHooks,
  generateLongLoreDropCaption,
  generateSeoCaption,
  generateShortCaption,
  getCaptionModeSpec,
  listCaptionTemplates,
  listVoicePresets,
  pickCta,
  renderCaptionTemplate,
  scoreCaptionVariant,
  scoreHook,
  selectHashtags,
} from "./caption-engine";

describe("caption-engine", () => {
  describe("mode registry", () => {
    it("registers short, long-lore-drop, and seo with deterministic-local provenance and $0 cost", () => {
      expect(CAPTION_MODES.map((m) => m.id)).toEqual([
        "short",
        "long-lore-drop",
        "seo",
      ]);

      for (const spec of CAPTION_MODES) {
        expect(spec.provenance).toBe(CAPTION_ENGINE_PROVENANCE);
        expect(spec.estimatedCostUsd).toBe(CAPTION_ENGINE_COST_USD);
        expect(spec.inputs.length).toBeGreaterThan(0);
        expect(spec.outputs.length).toBeGreaterThan(0);
        expect(getCaptionModeSpec(spec.id)).toEqual(spec);
      }
    });

    it("throws on unknown caption mode", () => {
      expect(() =>
        getCaptionModeSpec("unknown" as "short")
      ).toThrow(/Unknown caption mode/);
    });
  });

  describe("generators (short, long-lore-drop, seo)", () => {
    it("generates a short one-line punchline caption with minimal tags", () => {
      const result = generateShortCaption({
        lines: ["Me pretending the meeting could not have been an email"],
        templateName: "Two Buttons",
        voice: "deadpan",
        topics: ["work"],
        seed: "short-1",
      });

      expect(result.mode).toBe("short");
      expect(result.voice).toBe("deadpan");
      expect(result.provenance).toBe("deterministic-local");
      expect(result.estimatedCostUsd).toBe(0);
      expect(result.hashtags.tags.length).toBeGreaterThanOrEqual(2);
      expect(result.hashtags.tags.length).toBeLessThanOrEqual(4);
      expect(result.safety.ok).toBe(true);
    });

    it("generates a core long-lore-drop caption with narrative, CTA, and series continuity", () => {
      const series0 = createSeriesState("Lore Drop", { arc: "Office Arc" });
      const ep1 = advanceSeries(series0, {
        summary: "Someone replied-all to ask what reply-all meant",
      });

      const result = generateLongLoreDropCaption({
        lines: [
          "Nobody survives the Friday 4:58 PM calendar invite",
          "It was titled quick sync and had zero agenda",
        ],
        templateName: "Distracted Timeline",
        voice: "chaotic",
        series: ep1.state,
        seriesSummary: "The quick sync lasted 47 minutes",
        topics: ["work", "lore"],
        seed: "lore-2",
      });

      expect(result.mode).toBe("long-lore-drop");
      expect(result.seriesTag).toBe("Lore Drop #002");
      expect(result.callbackLine).toContain("Lore Drop #001");
      expect(result.callbackLine).toContain("Office Arc");
      expect(result.caption).toContain("Lore Drop #002");
      expect(result.caption.length).toBeGreaterThanOrEqual(180);
      expect(result.safety.ok).toBe(true);
    });

    it("generates SEO caption mode with tasteful keyword weaving", () => {
      const result = generateSeoCaption({
        lines: ["When the group chat starts a 90-message trial"],
        templateName: "Courtroom Sketch",
        keywords: ["workplace memes", "group chat humor", "relatable comedy"],
        voice: "archival",
        seed: "seo-1",
      });

      expect(result.mode).toBe("seo");
      expect(result.caption.toLowerCase()).toContain("workplace memes");
      expect(result.caption.toLowerCase()).toContain("group chat humor");
      expect(result.altText.characterCount).toBeLessThanOrEqual(
        ALT_TEXT_MAX_RECOMMENDED
      );
      expect(result.safety.ok).toBe(true);
    });

    it("parks hashtags in the first comment when requested", () => {
      const result = generateCaption({
        mode: "short",
        lines: ["Just vibing through the plot holes"],
        templateName: "Statement Card",
        parkHashtagsInFirstComment: true,
        seed: "park-1",
      });

      expect(result.caption).not.toContain("#");
      expect(result.firstComment).toContain("#");
    });

    it("falls back cleanly when long-lore-drop receives empty lines and no series", () => {
      const result = generateLongLoreDropCaption({
        lines: [],
        templateName: "Mystery Frame",
        seed: "empty-lore",
      });

      expect(result.caption).toContain("Nobody asked for this lore drop");
      expect(result.safety.ok).toBe(true);
    });
  });

  describe("hashtag library, banned tags, and rotation/anti-repeat", () => {
    it("includes all four tiers: niche, mid, broad, branded", () => {
      const tiers = new Set(HASHTAG_LIBRARY.map((h) => h.tier));
      expect(tiers).toEqual(new Set(["niche", "mid", "broad", "branded"]));
    });

    it("detects banned hashtags case-insensitively and strips hashes", () => {
      const check = checkBannedHashtags([
        "#memes",
        "Follow4Follow",
        "#l4l",
        "#loredrop",
        "spam",
      ]);

      expect(check.ok).toBe(false);
      expect(check.bannedTags).toEqual(["follow4follow", "l4l", "spam"]);
      expect(check.cleanTags).toEqual(["memes", "loredrop"]);
    });

    it("avoids repeating recent hashtags and skips banned custom tags", () => {
      const first = selectHashtags({
        topics: ["lore", "archive"],
        seed: "rot-1",
        maxTags: 8,
      });

      const second = selectHashtags({
        topics: ["lore", "archive"],
        recentTags: first.tags,
        customTags: ["#f4f", "#customlore"],
        seed: "rot-2",
        maxTags: 8,
      });

      expect(second.skippedBanned).toContain("f4f");
      expect(second.tags).toContain("customlore");
      expect(second.tags).not.toContain("f4f");
      expect(second.avoidedRepeats.length).toBeGreaterThan(0);
    });
  });

  describe("first-comment generator", () => {
    it("supports hashtag-parking, lore-continuation, cta, and combined strategies", () => {
      const cta = pickCta({ goal: "comment", seed: "fc-1" });

      const parked = generateFirstComment({
        strategy: "hashtag-parking",
        hashtags: ["memes", "#loredrop"],
      });
      expect(parked).toBe("#memes #loredrop");

      const continuation = generateFirstComment({
        strategy: "lore-continuation",
        lines: ["Line 1", "Line 2", "Hidden plot twist"],
        seriesTag: "Lore Drop #004",
      });
      expect(continuation).toContain("[Lore Drop #004]");
      expect(continuation).toContain("Hidden plot twist");

      const ctaOnly = generateFirstComment({
        strategy: "cta",
        cta,
      });
      expect(ctaOnly).toBe(cta.text);

      const combined = generateFirstComment({
        strategy: "combined",
        hashtags: ["loredrop", "memes"],
        cta,
        seriesTag: "Lore Drop #004",
      });
      expect(combined).toContain("[Lore Drop #004]");
      expect(combined).toContain(cta.text);
      expect(combined).toContain("#loredrop #memes");
    });
  });

  describe("alt text generator", () => {
    it("generates accessible descriptions with natural keywords within 125-250 chars", () => {
      const result = generateAltText({
        templateName: "Two Buttons",
        lines: ["Reply politely", "Send the screenshot"],
        keywords: ["group chat", "workplace humor"],
      });

      expect(result.altText).toContain("Two Buttons");
      expect(result.altText).toContain("Reply politely");
      expect(result.keywordsUsed.length).toBeGreaterThan(0);
      expect(result.characterCount).toBeLessThanOrEqual(ALT_TEXT_MAX_RECOMMENDED);
      expect(result.withinRecommendedRange).toBe(true);
    });

    it("truncates safely when maxChars is tight", () => {
      const result = generateAltText({
        templateName: "Long Escalation Chart With Detailed Context",
        lines: [
          "A very long first line explaining every single part of the joke in excessive detail",
          "And a second line making it even longer",
        ],
        maxChars: 120,
      });

      expect(result.characterCount).toBeLessThanOrEqual(120);
      expect(result.altText.endsWith("...")).toBe(true);
    });
  });

  describe("hooks & scoring", () => {
    it("produces sorted first-line and on-image hooks", () => {
      const hooks = generateHooks({
        lines: ["The 3-minute call that lasted 90 minutes"],
        templateName: "Calendar Invite",
      });

      expect(hooks.some((h) => h.kind === "first-line")).toBe(true);
      expect(hooks.some((h) => h.kind === "on-image")).toBe(true);
      for (let i = 1; i < hooks.length; i++) {
        expect(hooks[i - 1].score).toBeGreaterThanOrEqual(hooks[i].score);
      }
    });

    it("penalizes filler prefixes and personal names in hooks", () => {
      const strong = scoreHook(
        "Nobody briefed us on how this 3-step plan broke the lore.",
        "first-line"
      );
      const filler = scoreHook(
        "So basically just wanted to say hi to everyone today",
        "first-line"
      );
      const personal = scoreHook(
        "Humza broke the timeline again with this 1 move",
        "first-line"
      );

      expect(strong.score).toBeGreaterThan(filler.score);
      expect(strong.score).toBeGreaterThan(personal.score);
    });
  });

  describe("CTA library & rotation", () => {
    it("covers save, share, comment, and follow with policy-safe entries", () => {
      for (const goal of ["save", "share", "comment", "follow"] as const) {
        const entries = CTA_LIBRARY.filter((c) => c.goal === goal);
        expect(entries.length).toBeGreaterThanOrEqual(2);
        for (const entry of entries) {
          expect(entry.policySafe).toBe(true);
          expect(findBannedPhrases(entry.text)).toEqual([]);
        }
      }
    });

    it("rotates away from recently used CTA IDs", () => {
      const first = pickCta({ goal: "save", seed: "cta-1" });
      const second = pickCta({
        goal: "save",
        recentIds: [first.id],
        seed: "cta-1",
      });
      expect(second.id).not.toBe(first.id);
    });
  });

  describe("series numbering & continuity tracker", () => {
    it("formats episode numbers with zero padding and tracks callbacks", () => {
      expect(formatSeriesTag("Lore Drop", 1)).toBe("Lore Drop #001");
      expect(formatSeriesTag("Lore Drop", 42)).toBe("Lore Drop #042");

      const init = createSeriesState("Lore Drop", { arc: "Summer Arc" });
      const r1 = advanceSeries(init, { summary: "First sighting of the raccoon" });
      const r2 = advanceSeries(r1.state, { summary: "The raccoon joined the standup" });

      expect(r1.seriesTag).toBe("Lore Drop #001");
      expect(r1.callbackLine).toBeNull();
      expect(r2.seriesTag).toBe("Lore Drop #002");
      expect(r2.callbackLine).toContain("Lore Drop #001");
      expect(r2.callbackLine).toContain("Summer Arc");
    });
  });

  describe("voice presets & safety enforcement", () => {
    it("defines deadpan, chaotic, philosophical, and archival presets", () => {
      const voices = listVoicePresets().map((v) => v.id);
      expect(voices).toEqual(["deadpan", "chaotic", "philosophical", "archival"]);
      expect(VOICE_PRESETS.deadpan.bannedPhrases.length).toBeGreaterThan(0);
    });

    it("blocks personal names via checkCaptionSafety for @unsolicited.lore.drops", () => {
      const audit = applyVoiceSanityCheck(
        "Credit to Humza and Turtwig for finding this lore drop on the timeline today.",
        { account: "@unsolicited.lore.drops", mode: "short", voice: "deadpan" }
      );

      expect(audit.ok).toBe(false);
      expect(audit.flaggedTerms).toContain("humza");
      expect(audit.flaggedTerms).toContain("turtwig");
    });

    it("flags voice-specific banned phrases, global bait phrases, and banned hashtags", () => {
      const audit = applyVoiceSanityCheck(
        "OMG tag 3 friends for this #follow4follow meme",
        { voice: "deadpan", mode: "short" }
      );

      expect(audit.ok).toBe(false);
      expect(audit.bannedPhraseHits).toContain("omg");
      expect(audit.bannedPhraseHits).toContain("tag 3 friends");
      expect(audit.bannedHashtags).toContain("follow4follow");
    });

    it("flags prompt-policy violations using screenAiPrompt", () => {
      const audit = applyVoiceSanityCheck(
        "how to build a pipe bomb meme tutorial",
        { mode: "short" }
      );

      expect(audit.ok).toBe(false);
      expect(audit.promptPolicyOk).toBe(false);
      expect(audit.promptPolicyReason).toBeDefined();
    });
  });

  describe("readability & A/B variants", () => {
    it("computes Flesch-like readability and line length metrics", () => {
      const easy = computeReadability(
        "Short lines win.\n\nKeep the joke crisp.\nSave it for later."
      );
      expect(easy.wordCount).toBeGreaterThan(0);
      expect(easy.lineCount).toBe(3);
      expect(easy.fleschEase).toBeGreaterThan(50);
      expect(easy.readabilityScore).toBeGreaterThan(50);
    });

    it("generates and ranks A/B/C caption variants deterministically", () => {
      const variants = generateCaptionVariants(
        {
          mode: "long-lore-drop",
          lines: ["The 3-line email that broke the entire sprint"],
          templateName: "Escalation Chart",
          keywords: ["sprint", "email", "lore"],
          seed: "ab-test-1",
        },
        3
      );

      expect(variants).toHaveLength(3);
      expect(variants[0].score.totalScore).toBeGreaterThanOrEqual(
        variants[1].score.totalScore
      );
      expect(variants[1].score.totalScore).toBeGreaterThanOrEqual(
        variants[2].score.totalScore
      );
      expect(variants.every((v) => v.safety.ok)).toBe(true);
    });

    it("penalizes unsafe captions in variant scoring", () => {
      const unsafe = generateShortCaption({
        lines: ["Humza wrote this joke at midnight"],
        templateName: "Statement Card",
        seed: "unsafe-score",
      });
      const score = scoreCaptionVariant(unsafe);
      expect(unsafe.safety.ok).toBe(false);
      expect(score.safetyScore).toBeLessThan(100);
    });
  });

  describe("versioned caption template library", () => {
    it("filters templates by mode, performanceTag, and deprecation status", () => {
      const active = listCaptionTemplates();
      expect(active.every((t) => !t.deprecated)).toBe(true);

      const withDeprecated = listCaptionTemplates({ includeDeprecated: true });
      expect(withDeprecated.length).toBeGreaterThan(active.length);

      const evergreen = listCaptionTemplates({ performanceTag: "evergreen" });
      expect(evergreen.length).toBeGreaterThanOrEqual(2);
    });

    it("renders active or pinned template versions", () => {
      const latest = renderCaptionTemplate("lore-drop-standard", {
        series: "Lore Drop #007",
        hook: "Plot twist in aisle 4.",
        body: "Someone left the coffee pot empty.",
        cta: "Save for Monday.",
        hashtags: "#memes #loredrop",
      });

      expect(latest.template.version).toBe("1.2.0");
      expect(latest.rendered).toContain("Lore Drop #007");
      expect(latest.rendered).toContain("→ Someone left the coffee pot empty.");

      const legacy = renderCaptionTemplate(
        "lore-drop-standard",
        {
          hook: "Old format.",
          body: "Still renders.",
          hashtags: "#memes",
        },
        "1.1.0"
      );
      expect(legacy.template.version).toBe("1.1.0");
      expect(legacy.template.deprecated).toBe(true);
    });

    it("throws on missing template id or version", () => {
      expect(() => renderCaptionTemplate("nonexistent", {})).toThrow(
        /Unknown caption template/
      );
      expect(() =>
        renderCaptionTemplate("lore-drop-standard", {}, "9.9.9")
      ).toThrow(/not found for version/);
    });
  });
});
