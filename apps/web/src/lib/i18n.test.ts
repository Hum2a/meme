import { describe, expect, it } from "vitest";
import {
  MESSAGES,
  SUPPORTED_LOCALES,
  detectPreferredLocale,
  formatNumber,
  formatRelativeTime,
  isRtlLocale,
  t,
} from "./i18n";

describe("SUPPORTED_LOCALES", () => {
  it("contains all required locales with accurate direction metadata", () => {
    expect(SUPPORTED_LOCALES.map((item) => item.code)).toEqual([
      "en",
      "es",
      "pt-BR",
      "hi",
      "id",
      "ar",
      "ur",
    ]);

    for (const meta of SUPPORTED_LOCALES) {
      expect(meta.label.trim().length).toBeGreaterThan(0);
      expect(meta.dir).toBe(isRtlLocale(meta.code) ? "rtl" : "ltr");
    }
  });
});

describe("isRtlLocale", () => {
  it("returns true for ar, he, ur, and fa (including regional variants)", () => {
    expect(isRtlLocale("ar")).toBe(true);
    expect(isRtlLocale("ar-EG")).toBe(true);
    expect(isRtlLocale("he")).toBe(true);
    expect(isRtlLocale("he-IL")).toBe(true);
    expect(isRtlLocale("ur")).toBe(true);
    expect(isRtlLocale("ur_PK")).toBe(true);
    expect(isRtlLocale("fa")).toBe(true);
    expect(isRtlLocale("FA-IR")).toBe(true);
  });

  it("returns false for LTR and unknown locales", () => {
    expect(isRtlLocale("en")).toBe(false);
    expect(isRtlLocale("es")).toBe(false);
    expect(isRtlLocale("pt-BR")).toBe(false);
    expect(isRtlLocale("hi")).toBe(false);
    expect(isRtlLocale("id")).toBe(false);
    expect(isRtlLocale("fr-FR")).toBe(false);
    expect(isRtlLocale("")).toBe(false);
  });
});

describe("detectPreferredLocale", () => {
  it("prioritizes explicit storedLocale over browserLocales", () => {
    expect(
      detectPreferredLocale({
        storedLocale: "ar",
        browserLocales: ["es-ES", "en-US"],
      }),
    ).toBe("ar");

    expect(
      detectPreferredLocale({
        storedLocale: "pt-br",
        browserLocales: ["en-US"],
      }),
    ).toBe("pt-BR");
  });

  it("matches browser locales exactly or by primary subtag prefix", () => {
    expect(
      detectPreferredLocale({
        storedLocale: null,
        browserLocales: ["fr-FR", "es-MX", "en-US"],
      }),
    ).toBe("es");

    expect(
      detectPreferredLocale({
        storedLocale: "  ",
        browserLocales: ["pt", "en-US"],
      }),
    ).toBe("pt-BR");

    expect(
      detectPreferredLocale({
        browserLocales: ["ur-PK"],
      }),
    ).toBe("ur");
  });

  it("falls back to English when stored and browser locales are missing or unsupported", () => {
    expect(detectPreferredLocale()).toBe("en");
    expect(
      detectPreferredLocale({
        storedLocale: "de-DE",
        browserLocales: ["ja-JP", "ko-KR"],
      }),
    ).toBe("en");
  });
});

describe("Intl formatting helpers", () => {
  it("formats numbers using native Intl.NumberFormat", () => {
    expect(formatNumber(1234567, "en")).toBe(new Intl.NumberFormat("en").format(1234567));
    expect(formatNumber(1234.5, "es")).toBe(new Intl.NumberFormat("es").format(1234.5));
    expect(formatNumber(4200, "ar")).toBe(new Intl.NumberFormat("ar").format(4200));
  });

  it("formats relative times across units using native Intl.RelativeTimeFormat", () => {
    expect(formatRelativeTime(0, "en")).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(0, "second"),
    );
    expect(formatRelativeTime(-120, "en")).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-2, "minute"),
    );
    expect(formatRelativeTime(3600, "en")).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(1, "hour"),
    );
    expect(formatRelativeTime(-86400 * 3, "es")).toBe(
      new Intl.RelativeTimeFormat("es", { numeric: "auto" }).format(-3, "day"),
    );
  });
});

describe("MESSAGES and t()", () => {
  it("returns localized strings for en, es, and ar", () => {
    expect(t("templates", "en")).toBe(MESSAGES.en.templates);
    expect(t("templates", "es")).toBe(MESSAGES.es.templates);
    expect(t("exportPng", "es-MX")).toBe(MESSAGES.es.exportPng);
    expect(t("editor", "ar")).toBe(MESSAGES.ar.editor);
    expect(t("freeNoWatermark", "ar-SA")).toBe(MESSAGES.ar.freeNoWatermark);
  });

  it("falls back to English for untranslated supported locales and unknown locales", () => {
    expect(t("gallery", "pt-BR")).toBe(MESSAGES.en.gallery);
    expect(t("loreMode", "hi")).toBe(MESSAGES.en.loreMode);
    expect(t("agentMcp", "ur")).toBe(MESSAGES.en.agentMcp);
    expect(t("saveCdn", "fr-FR")).toBe(MESSAGES.en.saveCdn);
  });

  it("returns the key itself when a message key does not exist", () => {
    expect(t("nonExistentKey", "es")).toBe("nonExistentKey");
    expect(t("nonExistentKey", "en")).toBe("nonExistentKey");
  });
});
