import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CROP_RECT,
  DEFAULT_IMAGE_ADJUSTMENTS,
  PLAIN_ENGLISH_PRICE_LIST,
  PRICING_TIERS,
  checkDarkPatterns,
  validateCheckoutOptions,
  type CropRect,
  type ImageAdjustments,
} from "@meme/shared";
import { ALLOWED_FONT_EXTENSIONS, EMOJI_CATEGORIES } from "../lib/text-utils";
import {
  EXPORT_PRESETS,
  ExportPresetsPanel,
} from "./ExportPresetsPanel";
import { ImageToolsPanel } from "./ImageToolsPanel";
import { TextPowerUpsPanel } from "./TextPowerUpsPanel";

describe("TextPowerUpsPanel (PRJ-5193)", () => {
  it("renders valid state with enabled emoji controls, tabs, and spellcheck on", () => {
    const html = renderToStaticMarkup(
      createElement(TextPowerUpsPanel, {
        layers: [{ id: "layer-1", text: "Top text" }],
        selectedLayerId: "layer-1",
        spellCheck: true,
        onSpellCheckChange: vi.fn(),
        onInsertEmoji: vi.fn(),
        onReplaceAll: vi.fn(),
        onRegisterFont: vi.fn(),
      })
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Emoji categories"');
    expect(html).not.toContain("Select a text layer");

    for (const category of EMOJI_CATEGORIES) {
      expect(html).toContain(category.label.replace(/&/g, "&amp;"));
    }

    // First tab is selected by default
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');

    // Emoji insert button has an accessible label and is enabled when a layer is selected
    const firstEmoji = EMOJI_CATEGORIES[0].items[0];
    expect(html).toContain(
      `aria-label="Insert ${firstEmoji.label} (${firstEmoji.symbol})"`
    );
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Toggle spellcheck"');

    // Find & Replace accessible inputs
    expect(html).toContain('aria-label="Find text"');
    expect(html).toContain('aria-label="Replace text"');
    expect(html).toContain("Case sensitive");
    expect(html).toContain("Replace All");

    // Font upload policy hints and required licence note
    expect(html).toContain("Licence note (required)");
    expect(html).toContain("Upload Font");
    expect(html).toContain(ALLOWED_FONT_EXTENSIONS.join(", "));
    expect(html).toContain("max 5 MB");
  });

  it("renders empty/disabled state when no layer is selected and layers are empty", () => {
    const html = renderToStaticMarkup(
      createElement(TextPowerUpsPanel, {
        layers: [],
        selectedLayerId: null,
        spellCheck: false,
        onSpellCheckChange: vi.fn(),
        onInsertEmoji: vi.fn(),
        onReplaceAll: vi.fn(),
        onRegisterFont: vi.fn(),
      })
    );

    expect(html).toContain("Select a text layer");
    expect(html).toContain('aria-checked="false"');

    // Emoji buttons should be disabled when no layer is selected
    const firstEmoji = EMOJI_CATEGORIES[0].items[0];
    expect(html).toMatch(
      new RegExp(
        `<button[^>]*disabled=""[^>]*aria-label="Insert ${firstEmoji.label}`
      )
    );

    // Replace All button should be disabled when findQuery is empty / layers empty
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Replace All<\/button>/);
  });
});

describe("ImageToolsPanel (PRJ-5193)", () => {
  it("renders default state with disabled reset buttons and all preset controls", () => {
    const html = renderToStaticMarkup(
      createElement(ImageToolsPanel, {
        crop: DEFAULT_CROP_RECT,
        onCropChange: vi.fn(),
        mask: { shape: "none", feather: 0 },
        onMaskChange: vi.fn(),
        adjustments: DEFAULT_IMAGE_ADJUSTMENTS,
        onAdjustmentsChange: vi.fn(),
        onSvgImported: vi.fn(),
      })
    );

    for (const aspect of ["Free", "1:1", "4:5", "16:9", "9:16"]) {
      expect(html).toContain(aspect);
    }
    expect(html).toContain("x: 0% · y: 0% · w: 100% · h: 100%");

    for (const shape of ["None", "Circle", "Rounded", "Star", "Blob"]) {
      expect(html).toContain(shape);
    }
    expect(html).toContain("0px");

    for (const label of [
      "Brightness",
      "Contrast",
      "Saturation",
      "Hue",
      "Blur",
      "Sharpen",
    ]) {
      expect(html).toContain(label);
      expect(html).toContain(`aria-label="Reset ${label}"`);
      expect(html).toMatch(
        new RegExp(`<button[^>]*disabled=""[^>]*aria-label="Reset ${label}"`)
      );
    }

    // Reset Crop, Reset All, and Sanitize & Import are disabled at defaults
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Reset Crop<\/button>/
    );
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Reset All<\/button>/
    );
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>Sanitize &amp; Import<\/button>/
    );

    // SVG upload & recolor accessible controls
    expect(html).toContain("Upload .svg");
    expect(html).toContain('aria-label="SVG recolor picker"');
  });

  it("enables reset controls when crop and adjustments are modified", () => {
    const modifiedCrop: CropRect = { x: 0.1, y: 0.2, w: 0.8, h: 0.6 };
    const modifiedAdjustments: ImageAdjustments = {
      ...DEFAULT_IMAGE_ADJUSTMENTS,
      brightness: 135,
      blur: 4,
    };

    const html = renderToStaticMarkup(
      createElement(ImageToolsPanel, {
        crop: modifiedCrop,
        onCropChange: vi.fn(),
        mask: { shape: "circle", feather: 12 },
        onMaskChange: vi.fn(),
        adjustments: modifiedAdjustments,
        onAdjustmentsChange: vi.fn(),
        onSvgImported: vi.fn(),
      })
    );

    expect(html).toContain("x: 10% · y: 20% · w: 80% · h: 60%");
    expect(html).toContain("12px");
    expect(html).toContain("135%");
    expect(html).toContain("4px");

    // Reset Brightness is enabled, Reset Contrast remains disabled
    expect(html).not.toMatch(
      /<button[^>]*disabled=""[^>]*aria-label="Reset Brightness"/
    );
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*aria-label="Reset Contrast"/
    );

    // Reset Crop and Reset All are enabled
    expect(html).not.toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Reset Crop<\/button>/
    );
    expect(html).not.toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Reset All<\/button>/
    );
  });
});

describe("ExportPresetsPanel (PRJ-5193 & PRJ-5194)", () => {
  it("renders all platform presets, lossless PNG quality state, and watermark-free default", () => {
    const html = renderToStaticMarkup(
      createElement(ExportPresetsPanel, {
        selectedPresetId: "ig-portrait",
        onSelectPreset: vi.fn(),
        scale: 2,
        onScaleChange: vi.fn(),
        format: "png",
        quality: 0.9,
        onQualityChange: vi.fn(),
        watermarkEnabled: false,
        onWatermarkEnabledChange: vi.fn(),
        onExportBundle: vi.fn(),
        onShare: vi.fn(),
      })
    );

    expect(html).toContain('aria-label="Export platform presets"');
    expect(html).toContain('aria-label="Export resolution scale"');
    expect(html).toContain("2160×2700");

    for (const preset of EXPORT_PRESETS) {
      expect(html).toContain(preset.label);
      expect(html).toContain(`${preset.width}×${preset.height}`);
    }

    // PNG is lossless -> quality slider disabled
    expect(html).toContain("Lossless PNG");
    expect(html).toContain(
      "Quality applies to JPEG and WebP exports. PNG is always lossless."
    );
    expect(html).toMatch(
      /<input id="export-quality-slider"[^>]*disabled=""[^>]*\/>/
    );

    // Watermark toggle is off by default with free watermark-free copy
    expect(html).toContain('aria-label="Toggle optional watermark"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain("Off — free watermark-free export");

    // Primary export & share actions
    expect(html).toContain("Export Bundle");
    expect(html).toContain("Share");
    expect(html).toContain("Bundle includes all platform sizes at 2x PNG");
  });

  it("enables quality slider for lossy formats and reflects enabled watermark toggle", () => {
    const webpHtml = renderToStaticMarkup(
      createElement(ExportPresetsPanel, {
        selectedPresetId: "discord-emoji",
        onSelectPreset: vi.fn(),
        scale: 1,
        onScaleChange: vi.fn(),
        format: "webp",
        quality: 0.8,
        onQualityChange: vi.fn(),
        watermarkEnabled: true,
        onWatermarkEnabledChange: vi.fn(),
        onExportBundle: vi.fn(),
        onShare: vi.fn(),
      })
    );

    expect(webpHtml).toContain("128×128");
    expect(webpHtml).toContain("80%");
    expect(webpHtml).not.toMatch(
      /<input id="export-quality-slider"[^>]*disabled=""[^>]*\/>/
    );
    expect(webpHtml).toContain('aria-checked="true"');
    expect(webpHtml).toContain("On — adds subtle corner badge");
    expect(webpHtml).toContain("Bundle includes all platform sizes at 1x WEBP");

    const jpegHtml = renderToStaticMarkup(
      createElement(ExportPresetsPanel, {
        selectedPresetId: "x-image",
        onSelectPreset: vi.fn(),
        scale: 3,
        onScaleChange: vi.fn(),
        format: "jpeg",
        quality: 75,
        onQualityChange: vi.fn(),
        onWatermarkEnabledChange: vi.fn(),
        onExportBundle: vi.fn(),
        onShare: vi.fn(),
      })
    );

    expect(jpegHtml).toContain("4800×2700");
    expect(jpegHtml).toContain("75%");
    expect(jpegHtml).toContain("Bundle includes all platform sizes at 3x JPEG");
  });
});

describe("Pricing tiers & dark-pattern policy (PRJ-5194)", () => {
  it("guarantees $0 watermark-free exports and unlimited local edits for anonymous and free tiers", () => {
    for (const id of ["anonymous", "free"] as const) {
      const tier = PRICING_TIERS[id];
      expect(tier.monthlyPriceUsd).toBe(0);
      expect(tier.watermarkFreeExport).toBe(true);
      expect(tier.unlimitedLocalEdits).toBe(true);
      expect(tier.localEditsLimit).toBeNull();
      expect(tier.aiCapUsdByDefault).toBe(0);
      expect(tier.cancelPathAlwaysVisible).toBe(true);
      expect(tier.autoRenewDisclosureRequired).toBe(false);
    }

    expect(PRICING_TIERS.anonymous.requiresAccount).toBe(false);
    expect(PRICING_TIERS.free.requiresAccount).toBe(true);
    expect(PRICING_TIERS.pro.monthlyPriceUsd).toBeGreaterThan(0);
    expect(PRICING_TIERS.pro.watermarkFreeExport).toBe(true);
    expect(PRICING_TIERS.pro.autoRenewDisclosureRequired).toBe(true);
    expect(PRICING_TIERS.pro.cancelPathAlwaysVisible).toBe(true);
  });

  it("exposes $0 deterministic core actions and disables paid AI by default in PLAIN_ENGLISH_PRICE_LIST", () => {
    const freeCoreActions = ["deterministic_caption", "export_image", "template_edit"];
    for (const action of freeCoreActions) {
      const entry = PLAIN_ENGLISH_PRICE_LIST.find((item) => item.action === action);
      expect(entry).toBeDefined();
      expect(entry?.estimatedUsd).toBe(0);
      expect(entry?.priceLabel).toBe("$0 (Free)");
      expect(entry?.enabledByDefault).toBe(true);
      expect(entry?.isAiAction).toBe(false);
    }

    const aiEntries = PLAIN_ENGLISH_PRICE_LIST.filter((item) => item.isAiAction);
    expect(aiEntries.length).toBeGreaterThan(0);
    for (const entry of aiEntries) {
      expect(entry.enabledByDefault).toBe(false);
      expect(entry.estimatedUsd).toBeGreaterThan(0);
    }
  });

  it("passes checkDarkPatterns across all pricing tiers, price list entries, and export copy", () => {
    for (const tier of Object.values(PRICING_TIERS)) {
      const text = [
        tier.label,
        tier.priceLabel,
        tier.summary,
        ...tier.includedFeatures,
      ].join(" ");
      const result = checkDarkPatterns(text);
      expect(result.clean).toBe(true);
      expect(result.findings).toEqual([]);
    }

    for (const entry of PLAIN_ENGLISH_PRICE_LIST) {
      const result = checkDarkPatterns(
        `${entry.label} ${entry.priceLabel} ${entry.description}`
      );
      expect(result.clean).toBe(true);
      expect(result.findings).toEqual([]);
    }

    expect(checkDarkPatterns("Off — free watermark-free export").clean).toBe(true);
  });

  it("flags deceptive copy and broken checkout invariants", () => {
    const flagged = checkDarkPatterns(
      "Hurry! Only 1 left — limited time only. Extras pre-checked."
    );
    expect(flagged.clean).toBe(false);
    expect(flagged.findings.length).toBeGreaterThanOrEqual(4);

    expect(
      validateCheckoutOptions({
        preselectedAddOns: false,
        cancelPathVisible: true,
        totalShownUpfront: true,
      })
    ).toEqual({ valid: true, violations: [] });

    const invalid = validateCheckoutOptions({
      preselectedAddOns: true,
      cancelPathVisible: false,
      totalShownUpfront: false,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.violations.map((v) => v.code)).toEqual([
      "preselected_add_ons",
      "hidden_cancel_path",
      "hidden_total",
    ]);
  });
});
