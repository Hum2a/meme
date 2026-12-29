import { describe, expect, it } from "vitest";
import {
  CORE_TEMPLATE_CATEGORIES,
  DEFAULT_LAUNCH_LOCALE,
  I18N_SLICE_TICKETS,
  LAUNCH_LOCALE_BUNDLES,
  LAUNCH_LOCALES,
  LEGAL_CONSENT_BUNDLES,
  LOCALE_METADATA,
  MODERATION_NOTE_BUNDLES,
  MODERATION_REASON_CODES,
  SCRIPT_FONT_FALLBACKS,
  TEMPLATE_CATEGORY_METADATA,
  TRANSLATED_TEMPLATE_METADATA,
  assertLocaleKeyParity,
  checkLocaleKeyParity,
  detectTextScripts,
  estimateGraphemeTextWidth,
  formatModerationNotice,
  getLegalConsentBundle,
  getLocaleSearchSynonyms,
  getLocalizedTemplateCategory,
  getLocalizedTemplateMetadata,
  getModerationNoteBundle,
  isLaunchLocale,
  resolveFontFallbackStack,
  resolveLaunchLocale,
  searchTemplatesLocalized,
  segmentGraphemes,
  tLocale,
  wrapGraphemeSafeText,
} from "./i18n-multilingual";
import { STARTER_TEMPLATES } from "./templates";

describe("@meme/shared i18n-multilingual", () => {
  describe("launch locales & metadata (PRJ-5137)", () => {
    it("covers all slice-i tickets and the 5 tier-1 launch locales", () => {
      expect(I18N_SLICE_TICKETS).toEqual([
        "PRJ-5137",
        "PRJ-5140",
        "PRJ-5141",
        "PRJ-5143",
      ]);
      expect(LAUNCH_LOCALES).toEqual(["en", "es", "pt-BR", "hi", "id"]);
      expect(DEFAULT_LAUNCH_LOCALE).toBe("en");

      for (const locale of LAUNCH_LOCALES) {
        expect(isLaunchLocale(locale)).toBe(true);
        const meta = LOCALE_METADATA[locale];
        expect(meta.locale).toBe(locale);
        expect(meta.nativeName.trim().length).toBeGreaterThan(0);
        expect(meta.englishName.trim().length).toBeGreaterThan(0);
        expect(meta.bcp47.trim().length).toBeGreaterThan(0);
        expect(meta.draftPendingNativeReview).toBe(locale !== "en");
      }
      expect(LOCALE_METADATA.hi.primaryScript).toBe("devanagari");
      expect(isLaunchLocale("fr")).toBe(false);
    });

    it("resolves regional BCP-47 tags and falls back to en", () => {
      expect(resolveLaunchLocale("es-MX")).toBe("es");
      expect(resolveLaunchLocale("ES_AR")).toBe("es");
      expect(resolveLaunchLocale("pt")).toBe("pt-BR");
      expect(resolveLaunchLocale("pt_BR")).toBe("pt-BR");
      expect(resolveLaunchLocale("pt-PT")).toBe("pt-BR");
      expect(resolveLaunchLocale("hi-IN")).toBe("hi");
      expect(resolveLaunchLocale("id-ID")).toBe("id");
      expect(resolveLaunchLocale("in-ID")).toBe("id");
      expect(resolveLaunchLocale("en-GB")).toBe("en");
      expect(resolveLaunchLocale("ja-JP")).toBe("en");
      expect(resolveLaunchLocale("")).toBe("en");
      expect(resolveLaunchLocale(undefined)).toBe("en");
      expect(resolveLaunchLocale(null)).toBe("en");
    });
  });

  describe("LAUNCH_LOCALE_BUNDLES parity & tLocale (PRJ-5137)", () => {
    it("passes strict key, non-empty value, and placeholder parity across all 5 locales", () => {
      const report = checkLocaleKeyParity(LAUNCH_LOCALE_BUNDLES);
      expect(report.ok).toBe(true);
      expect(report.referenceLocale).toBe("en");
      expect(report.totalKeys).toBeGreaterThanOrEqual(70);

      for (const locale of LAUNCH_LOCALES) {
        expect(report.missingKeysByLocale[locale]).toEqual([]);
        expect(report.extraKeysByLocale[locale]).toEqual([]);
        expect(report.emptyValueKeysByLocale[locale]).toEqual([]);
        expect(report.mismatchedPlaceholderKeysByLocale[locale]).toEqual([]);
      }

      expect(() => assertLocaleKeyParity()).not.toThrow();
    });

    it("detects missing keys, extra keys, empty values, and mismatched placeholders", () => {
      const broken = {
        ...LAUNCH_LOCALE_BUNDLES,
        es: {
          ...LAUNCH_LOCALE_BUNDLES.es,
          "common.save": "   ",
          "export.downloadBtn": "Descargar", // missing {{format}}
          "extra.untrackedKey": "Oops",
        },
        hi: Object.fromEntries(
          Object.entries(LAUNCH_LOCALE_BUNDLES.hi).filter(
            ([k]) => k !== "common.cancel"
          )
        ),
      };

      const report = checkLocaleKeyParity(broken);
      expect(report.ok).toBe(false);
      expect(report.emptyValueKeysByLocale.es).toEqual(["common.save"]);
      expect(report.mismatchedPlaceholderKeysByLocale.es).toEqual([
        "export.downloadBtn",
      ]);
      expect(report.extraKeysByLocale.es).toEqual(["extra.untrackedKey"]);
      expect(report.missingKeysByLocale.hi).toEqual(["common.cancel"]);
      expect(() => assertLocaleKeyParity(broken)).toThrow(
        /parity check failed/i
      );
    });

    it("translates keys and interpolates variables across locales", () => {
      expect(tLocale("en", "export.downloadBtn", { format: "PNG" })).toBe(
        "Download PNG"
      );
      expect(tLocale("es-MX", "export.downloadBtn", { format: "WEBP" })).toBe(
        "Descargar WEBP"
      );
      expect(tLocale("pt", "editor.charactersCount", { count: 12, max: 140 })).toBe(
        "12/140 caracteres"
      );
      expect(tLocale("hi-IN", "legal.ageGateLabel", { age: 13 })).toContain(
        "13"
      );
      expect(tLocale("id-ID", "errors.rateLimited", { seconds: 30 })).toContain(
        "30"
      );
      // Unknown placeholders are preserved safely
      expect(tLocale("en", "export.downloadBtn", {})).toBe(
        "Download {{format}}"
      );
      // Unsupported locale falls back to en
      expect(tLocale("fr-FR", "common.save")).toBe("Save");
    });
  });

  describe("script detection & font fallback stack resolver (PRJ-5140)", () => {
    it("detects Latin, Devanagari, CJK, Arabic (RTL), and Emoji scripts", () => {
      const latin = detectTextScripts("HELLO WORLD");
      expect(latin.primaryScript).toBe("latin");
      expect(latin.direction).toBe("ltr");
      expect(latin.hasLatin).toBe(true);
      expect(latin.hasRtl).toBe(false);
      expect(latin.requiresComplexShaping).toBe(false);

      const dev = detectTextScripts("जब डिप्लॉय पहली बार में पास हो जाए");
      expect(dev.primaryScript).toBe("devanagari");
      expect(dev.hasDevanagari).toBe(true);
      expect(dev.direction).toBe("ltr");
      expect(dev.requiresComplexShaping).toBe(true);

      const cjk = detectTextScripts("本番デプロイ成功 很好 한국어");
      expect(cjk.primaryScript).toBe("cjk");
      expect(cjk.hasCjk).toBe(true);
      expect(cjk.direction).toBe("ltr");

      const ar = detectTextScripts("مرحبا بالعالم");
      expect(ar.primaryScript).toBe("arabic");
      expect(ar.hasArabic).toBe(true);
      expect(ar.hasRtl).toBe(true);
      expect(ar.direction).toBe("rtl");
      expect(ar.requiresComplexShaping).toBe(true);

      const mixed = detectTextScripts("Release दिन 🚀👨‍👩‍👧‍👦");
      expect(mixed.hasLatin).toBe(true);
      expect(mixed.hasDevanagari).toBe(true);
      expect(mixed.hasEmoji).toBe(true);
      expect(mixed.isMixedScript).toBe(true);
      expect(mixed.requiresComplexShaping).toBe(true);
    });

    it("resolves deduplicated font fallback stacks with appropriate line height", () => {
      const latinStack = resolveFontFallbackStack("SHIP IT", {
        baseFont: "Anton, Impact",
      });
      expect(latinStack.stack[0]).toBe("Anton");
      expect(latinStack.stack[latinStack.stack.length - 1]).toBe("sans-serif");
      expect(
        latinStack.stack.filter((f) => f.toLowerCase() === "impact")
      ).toHaveLength(1);
      expect(latinStack.cssFontFamily).toContain("'Noto Color Emoji'");

      const hiStack = resolveFontFallbackStack("123 !!", { locale: "hi" });
      expect(hiStack.stack).toContain(SCRIPT_FONT_FALLBACKS.devanagari[0]);

      const devTextStack = resolveFontFallbackStack("नमस्ते दोस्त");
      expect(devTextStack.primaryScript).toBe("devanagari");
      expect(devTextStack.cssFontFamily).toContain("'Noto Sans Devanagari'");
      expect(devTextStack.recommendedLineHeightMultiplier).toBeGreaterThanOrEqual(
        1.35
      );

      const cjkStack = resolveFontFallbackStack("太好了");
      expect(cjkStack.primaryScript).toBe("cjk");
      expect(cjkStack.cssFontFamily).toContain("'Noto Sans SC'");
      expect(cjkStack.recommendedLineHeightMultiplier).toBeGreaterThanOrEqual(
        1.25
      );

      const arStack = resolveFontFallbackStack("أهلاً وسهلاً");
      expect(arStack.direction).toBe("rtl");
      expect(arStack.cssFontFamily).toContain("'Noto Sans Arabic'");
      expect(arStack.recommendedLineHeightMultiplier).toBeGreaterThanOrEqual(
        1.4
      );
    });
  });

  describe("grapheme-cluster-safe wrapping (PRJ-5140)", () => {
    it("segments combining marks, Devanagari matras, flags, and ZWJ emoji intact", () => {
      const decomposedCafe = "cafe\u0301";
      expect(segmentGraphemes(decomposedCafe)).toEqual(["c", "a", "f", "e\u0301"]);

      const family = "👨‍👩‍👧‍👦";
      expect(segmentGraphemes(family)).toEqual([family]);

      const coder = "👩‍💻";
      expect(segmentGraphemes(coder)).toEqual([coder]);

      const flags = "🇧🇷🇮🇳🇮🇩🇪🇸";
      expect(segmentGraphemes(flags)).toEqual(["🇧🇷", "🇮🇳", "🇮🇩", "🇪🇸"]);

      const keycap = "1️⃣";
      expect(segmentGraphemes(keycap)).toEqual([keycap]);

      const hindi = segmentGraphemes("हिन्दी");
      expect(hindi.join("")).toBe("हिन्दी");
      expect(hindi.every((cluster) => !/^\p{M}$/u.test(cluster))).toBe(true);
    });

    it("never splits combining marks or emoji ZWJ sequences when wrapping long tokens", () => {
      const zwjChain = "👨‍👩‍👧‍👦👩‍💻🏳️‍🌈👨‍👩‍👧‍👦";
      const wrappedEmoji = wrapGraphemeSafeText(zwjChain, 3);
      expect(wrappedEmoji.lines.length).toBeGreaterThan(1);
      for (const line of wrappedEmoji.lines) {
        expect(line.startsWith("\u200D")).toBe(false);
        expect(line.endsWith("\u200D")).toBe(false);
      }
      expect(wrappedEmoji.lines.join("")).toBe(zwjChain);

      const combiningToken = "e\u0301e\u0301e\u0301e\u0301e\u0301";
      const wrappedCombining = wrapGraphemeSafeText(combiningToken, 2);
      expect(wrappedCombining.lines).toEqual([
        "e\u0301e\u0301",
        "e\u0301e\u0301",
        "e\u0301",
      ]);
      for (const line of wrappedCombining.lines) {
        expect(line.startsWith("\u0301")).toBe(false);
      }
      expect(wrappedCombining.lines.join("")).toBe(combiningToken);

      const devLong = "प्रशिक्षणकार्यक्रम";
      const wrappedDev = wrapGraphemeSafeText(devLong, 4);
      expect(wrappedDev.lines.length).toBeGreaterThan(1);
      expect(wrappedDev.lines.join("")).toBe(devLong);
      for (const line of wrappedDev.lines) {
        const firstCluster = segmentGraphemes(line)[0];
        expect(/^\p{M}/u.test(firstCluster)).toBe(false);
      }
    });

    it("wraps CJK without spaces, preserves newlines, supports custom measureText, and truncates maxLines", () => {
      const cjkWrapped = wrapGraphemeSafeText("一二三四五六七八", 6);
      expect(cjkWrapped.lines).toEqual(["一二三", "四五六", "七八"]);
      expect(cjkWrapped.maxObservedWidth).toBeLessThanOrEqual(6);

      const multiline = wrapGraphemeSafeText("First line\nSecond line\nThird line", 40, {
        maxLines: 2,
      });
      expect(multiline.lines).toEqual(["First line", "Second line"]);
      expect(multiline.truncated).toBe(true);

      const flattened = wrapGraphemeSafeText("First line\nSecond line", 40, {
        preserveNewlines: false,
      });
      expect(flattened.lines).toEqual(["First line Second line"]);

      const custom = wrapGraphemeSafeText("one two three four", 90, {
        measureText: (s) => s.length * 10,
      });
      expect(custom.lines).toEqual(["one two", "three", "four"]);
      expect(custom.maxObservedWidth).toBeLessThanOrEqual(90);

      expect(wrapGraphemeSafeText("hello", 0).lines).toEqual(["hello"]);
      expect(wrapGraphemeSafeText("superlongword", 4, { breakLongWords: false }).lines).toEqual([
        "superlongword",
      ]);
      expect(estimateGraphemeTextWidth("a中🚀")).toBe(5);
    });
  });

  describe("translated template metadata & locale-aware search synonyms (PRJ-5141)", () => {
    it("translates all 5 core categories across all 5 launch locales", () => {
      for (const category of CORE_TEMPLATE_CATEGORIES) {
        for (const locale of LAUNCH_LOCALES) {
          const meta = getLocalizedTemplateCategory(category, locale);
          expect(meta.label.trim().length).toBeGreaterThan(0);
          expect(meta.description.trim().length).toBeGreaterThan(0);
          expect(meta.searchSynonyms.length).toBeGreaterThanOrEqual(4);
          expect(TEMPLATE_CATEGORY_METADATA[category][locale]).toBe(meta);
        }
      }
    });

    it("covers all starter templates plus viral-news & youtube-thumbnail in all 5 launch locales", () => {
      const translatedIds = Object.keys(TRANSLATED_TEMPLATE_METADATA);
      expect(translatedIds.length).toBeGreaterThanOrEqual(STARTER_TEMPLATES.length);
      expect(translatedIds).toContain("viral-news");
      expect(translatedIds).toContain("youtube-thumbnail");
      for (const tpl of STARTER_TEMPLATES) {
        for (const locale of LAUNCH_LOCALES) {
          const meta = getLocalizedTemplateMetadata(tpl.id, locale);
          expect(meta).toBeDefined();
          expect(meta!.name.trim().length).toBeGreaterThan(0);
          expect(meta!.description.trim().length).toBeGreaterThan(0);
          expect(meta!.tags.length).toBeGreaterThan(0);
        }
      }
      for (const id of translatedIds) {
        for (const locale of LAUNCH_LOCALES) {
          const meta = getLocalizedTemplateMetadata(id, locale);
          expect(meta).toBeDefined();
          expect(meta!.name.trim().length).toBeGreaterThan(0);
          expect(meta!.description.trim().length).toBeGreaterThan(0);
          expect(meta!.tags.length).toBeGreaterThan(0);
        }
      }
      expect(getLocalizedTemplateMetadata("unknown-id", "es")).toBeUndefined();
    });

    it("expands accent-insensitive locale synonyms and ranks localized template searches", () => {
      expect(
        getLocaleSearchSynonyms("comparacion", "es").matchedCategories
      ).toContain("comparison");
      expect(
        getLocaleSearchSynonyms("comparação", "pt-BR").matchedCategories
      ).toContain("comparison");
      expect(
        getLocaleSearchSynonyms("तुलना", "hi").matchedCategories
      ).toContain("comparison");
      expect(
        getLocaleSearchSynonyms("perbandingan", "id").matchedCategories
      ).toContain("comparison");
      expect(
        getLocaleSearchSynonyms("ultima hora", "es").matchedCategories
      ).toContain("statement");

      const esResults = searchTemplatesLocalized(
        STARTER_TEMPLATES,
        "comparacion",
        "es"
      );
      expect(esResults.length).toBeGreaterThan(0);
      expect(esResults.some((t) => t.id === "approve-reject")).toBe(true);
      expect(esResults.some((t) => t.id === "side-by-side")).toBe(true);

      const hiResults = searchTemplatesLocalized(
        STARTER_TEMPLATES,
        "दो बटन",
        "hi"
      );
      expect(hiResults[0]?.id).toBe("two-buttons");

      const idResults = searchTemplatesLocalized(
        STARTER_TEMPLATES,
        "komik",
        "id"
      );
      expect(idResults[0]?.id).toBe("four-panel-comic");

      const allResults = searchTemplatesLocalized(STARTER_TEMPLATES, "", "en");
      expect(allResults.length).toBe(STARTER_TEMPLATES.length);
    });
  });

  describe("legal/consent summaries & moderation-note bundles (PRJ-5143)", () => {
    it("explicitly marks non-en legal bundles as draft pending native review", () => {
      for (const locale of LAUNCH_LOCALES) {
        const bundle = getLegalConsentBundle(locale);
        expect(bundle).toBe(LEGAL_CONSENT_BUNDLES[locale]);
        expect(bundle.canonicalLanguage).toBe("en");
        expect(bundle.minimumAge).toBe(13);
        expect(bundle.pendingReviewNotice.trim().length).toBeGreaterThan(10);

        if (locale === "en") {
          expect(bundle.translationStatus).toBe("source-en");
          expect(bundle.requiresNativeLegalReview).toBe(false);
        } else {
          expect(bundle.translationStatus).toBe("draft-pending-native-review");
          expect(bundle.requiresNativeLegalReview).toBe(true);
        }

        for (const sectionText of Object.values(bundle.sections)) {
          expect(sectionText.trim().length).toBeGreaterThan(0);
        }
      }
    });

    it("provides all moderation reason codes across all 5 launch locales with draft review flags and interpolation", () => {
      expect(MODERATION_REASON_CODES.length).toBe(10);

      for (const locale of LAUNCH_LOCALES) {
        const bundle = getModerationNoteBundle(locale);
        expect(bundle).toBe(MODERATION_NOTE_BUNDLES[locale]);
        expect(bundle.pendingReviewNotice.trim().length).toBeGreaterThan(10);

        if (locale === "en") {
          expect(bundle.translationStatus).toBe("source-en");
          expect(bundle.requiresNativeReview).toBe(false);
        } else {
          expect(bundle.translationStatus).toBe("draft-pending-native-review");
          expect(bundle.requiresNativeReview).toBe(true);
        }

        for (const code of MODERATION_REASON_CODES) {
          const entry = bundle.notes[code];
          expect(entry.title.trim().length).toBeGreaterThan(0);
          expect(entry.userMessage.trim().length).toBeGreaterThan(0);
          expect(entry.moderatorTemplate.trim().length).toBeGreaterThan(0);
          expect(entry.appealHint.trim().length).toBeGreaterThan(0);
        }
      }

      const notice = formatModerationNotice("es-ES", "repeat_infringer_strike", {
        strikeCount: 2,
        accountId: "acct_123",
      });
      expect(notice.userMessage).toContain("2");
      expect(notice.moderatorTemplate).toContain("2/3");
      expect(notice.moderatorTemplate).toContain("acct_123");

      const dmca = formatModerationNotice("hi", "copyright_infringement", {
        itemId: "meme_99",
        ref: "DMCA-42",
      });
      expect(dmca.moderatorTemplate).toContain("meme_99");
      expect(dmca.moderatorTemplate).toContain("DMCA-42");
    });
  });
});
