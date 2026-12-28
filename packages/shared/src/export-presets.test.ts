import { describe, expect, it } from "vitest";
import {
  PLATFORM_EXPORT_PRESETS,
  estimateExportBytes,
  formatBatchExportFilename,
  getPlatformExportPreset,
} from "./export-presets";

const KB = 1024;
const MB = 1024 * 1024;

describe("export-presets", () => {
  describe("PLATFORM_EXPORT_PRESETS", () => {
    it("contains all required platform presets with exact dimensions", () => {
      const expected: Array<{ id: string; platform: string; width: number; height: number }> = [
        { id: "ig-square", platform: "instagram", width: 1080, height: 1080 },
        { id: "ig-portrait", platform: "instagram", width: 1080, height: 1350 },
        { id: "ig-story", platform: "instagram", width: 1080, height: 1920 },
        { id: "x-image", platform: "x", width: 1200, height: 675 },
        { id: "x-header", platform: "x", width: 1500, height: 500 },
        { id: "discord-post", platform: "discord", width: 1280, height: 1280 },
        { id: "discord-emoji", platform: "discord", width: 128, height: 128 },
        { id: "discord-sticker", platform: "discord", width: 320, height: 320 },
        { id: "wa-image", platform: "whatsapp", width: 1080, height: 1080 },
        { id: "wa-sticker", platform: "whatsapp", width: 512, height: 512 },
      ];

      expect(PLATFORM_EXPORT_PRESETS.length).toBe(expected.length);

      for (const spec of expected) {
        const preset = getPlatformExportPreset(spec.id);
        expect(preset).toBeDefined();
        expect(preset?.platform).toBe(spec.platform);
        expect(preset?.width).toBe(spec.width);
        expect(preset?.height).toBe(spec.height);
      }
    });

    it("enforces Discord and WhatsApp file-size caps", () => {
      expect(getPlatformExportPreset("discord-post")?.maxBytes).toBe(8 * MB);
      expect(getPlatformExportPreset("discord-emoji")?.maxBytes).toBe(256 * KB);
      expect(getPlatformExportPreset("discord-sticker")?.maxBytes).toBe(512 * KB);
      expect(getPlatformExportPreset("wa-sticker")?.maxBytes).toBe(100 * KB);
      expect(getPlatformExportPreset("wa-image")?.maxBytes).toBe(16 * MB);
    });

    it("uses unique preset IDs and positive dimensions", () => {
      const ids = new Set(PLATFORM_EXPORT_PRESETS.map((p) => p.id));
      expect(ids.size).toBe(PLATFORM_EXPORT_PRESETS.length);
      for (const preset of PLATFORM_EXPORT_PRESETS) {
        expect(preset.width).toBeGreaterThan(0);
        expect(preset.height).toBeGreaterThan(0);
      }
    });
  });

  describe("estimateExportBytes", () => {
    it("is deterministic and returns 0 for non-positive dimensions", () => {
      const a = estimateExportBytes({
        width: 1080,
        height: 1080,
        format: "png",
        scale: 1,
      });
      const b = estimateExportBytes({
        width: 1080,
        height: 1080,
        format: "png",
        scale: 1,
      });
      expect(a).toBe(b);
      expect(a).toBeGreaterThan(0);
      expect(
        estimateExportBytes({ width: 0, height: 1080, format: "png", scale: 1 })
      ).toBe(0);
      expect(
        estimateExportBytes({ width: 1080, height: -5, format: "webp", scale: 1 })
      ).toBe(0);
    });

    it("increases monotonically with scale (1 < 2 < 3) for every format", () => {
      for (const format of ["png", "jpeg", "webp"] as const) {
        const s1 = estimateExportBytes({ width: 1080, height: 1350, format, scale: 1 });
        const s2 = estimateExportBytes({ width: 1080, height: 1350, format, scale: 2 });
        const s3 = estimateExportBytes({ width: 1080, height: 1350, format, scale: 3 });
        expect(s2).toBeGreaterThan(s1);
        expect(s3).toBeGreaterThan(s2);
      }
    });

    it("increases monotonically with quality and clamps into [0.1, 1.0]", () => {
      for (const format of ["jpeg", "webp"] as const) {
        const qTooLow = estimateExportBytes({
          width: 1200,
          height: 675,
          format,
          scale: 1,
          quality: -0.5,
        });
        const qMin = estimateExportBytes({
          width: 1200,
          height: 675,
          format,
          scale: 1,
          quality: 0.1,
        });
        const qMid = estimateExportBytes({
          width: 1200,
          height: 675,
          format,
          scale: 1,
          quality: 0.6,
        });
        const qMax = estimateExportBytes({
          width: 1200,
          height: 675,
          format,
          scale: 1,
          quality: 1.0,
        });
        const qTooHigh = estimateExportBytes({
          width: 1200,
          height: 675,
          format,
          scale: 1,
          quality: 2.5,
        });

        expect(qTooLow).toBe(qMin);
        expect(qMid).toBeGreaterThan(qMin);
        expect(qMax).toBeGreaterThan(qMid);
        expect(qTooHigh).toBe(qMax);
      }
    });

    it("produces smaller estimates for webp than jpeg and png at the same dimensions and quality", () => {
      const png = estimateExportBytes({ width: 1080, height: 1080, format: "png", scale: 1 });
      const jpeg = estimateExportBytes({
        width: 1080,
        height: 1080,
        format: "jpeg",
        scale: 1,
        quality: 0.85,
      });
      const webp = estimateExportBytes({
        width: 1080,
        height: 1080,
        format: "webp",
        scale: 1,
        quality: 0.85,
      });
      expect(webp).toBeLessThan(jpeg);
      expect(jpeg).toBeLessThan(png);
    });

    it("estimates WhatsApp sticker WebP under the 100 KB cap at 1x scale", () => {
      const sticker = getPlatformExportPreset("wa-sticker")!;
      const est = estimateExportBytes({
        width: sticker.width,
        height: sticker.height,
        format: "webp",
        scale: 1,
        quality: 0.85,
      });
      expect(est).toBeLessThan(sticker.maxBytes!);
    });
  });

  describe("formatBatchExportFilename", () => {
    it("formats zero-padded filenames matching my-meme-ig-portrait-01of03.png", () => {
      expect(
        formatBatchExportFilename({
          baseSlug: "my-meme",
          presetId: "ig-portrait",
          index: 1,
          total: 3,
          format: "png",
        })
      ).toBe("my-meme-ig-portrait-01of03.png");
    });

    it("widens zero padding for totals >= 100", () => {
      expect(
        formatBatchExportFilename({
          baseSlug: "launch-pack",
          presetId: "x-image",
          index: 7,
          total: 120,
          format: "webp",
        })
      ).toBe("launch-pack-x-image-007of120.webp");
    });

    it("includes sanitized dateStamp when provided", () => {
      expect(
        formatBatchExportFilename({
          baseSlug: "My Meme",
          presetId: "discord-post",
          index: 2,
          total: 4,
          format: "jpeg",
          dateStamp: "2026/12/28",
        })
      ).toBe("my-meme-discord-post-2026-12-28-02of04.jpeg");
    });

    it("sanitizes unsafe characters, path traversal, and empty inputs", () => {
      expect(
        formatBatchExportFilename({
          baseSlug: "../../Café: Best *Meme*?!",
          presetId: "IG\\Portrait",
          index: 1,
          total: 2,
          format: "png",
        })
      ).toBe("cafe-best-meme-ig-portrait-01of02.png");

      expect(
        formatBatchExportFilename({
          baseSlug: "///",
          presetId: "",
          index: 0,
          total: 0,
          format: "png",
        })
      ).toBe("meme-export-01of01.png");
    });

    it("clamps index into [1, total]", () => {
      expect(
        formatBatchExportFilename({
          baseSlug: "demo",
          presetId: "wa-sticker",
          index: 99,
          total: 5,
          format: "webp",
        })
      ).toBe("demo-wa-sticker-05of05.webp");
    });
  });
});
