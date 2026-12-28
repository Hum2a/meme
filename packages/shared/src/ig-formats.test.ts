import { describe, expect, it } from "vitest";
import {
  IG_CAROUSEL_MAX_SLIDES,
  buildCarouselOutline,
  computeFeedGridCrop,
  recommendIgFormat,
  validateIgPostSpec,
} from "./ig-formats";

describe("recommendIgFormat (PRJ-5350)", () => {
  it("recommends reel when audio is present", () => {
    const result = recommendIgFormat({ memeType: "single-joke", hasAudio: true });
    expect(result.format).toBe("reel");
    expect(result.rationale.length).toBeGreaterThan(0);
  });

  it("prioritizes reel over multi-slide when audio is present", () => {
    const result = recommendIgFormat({
      memeType: "deep-lore",
      hasMultipleSlides: true,
      hasAudio: true,
    });
    expect(result.format).toBe("reel");
  });

  it("recommends carousel when hasMultipleSlides is true", () => {
    const result = recommendIgFormat({ memeType: "single-joke", hasMultipleSlides: true });
    expect(result.format).toBe("carousel");
  });

  it("maps each memeType to the expected default format", () => {
    expect(recommendIgFormat({ memeType: "single-joke" }).format).toBe("feed-post");
    expect(recommendIgFormat({ memeType: "reaction" }).format).toBe("feed-post");
    expect(recommendIgFormat({ memeType: "deep-lore" }).format).toBe("carousel");
    expect(recommendIgFormat({ memeType: "comparison" }).format).toBe("carousel");
    expect(recommendIgFormat({ memeType: "announcement" }).format).toBe("story");
  });
});

describe("buildCarouselOutline (PRJ-5351)", () => {
  it("places hook first, lore points in the middle, and cta last", () => {
    const outline = buildCarouselOutline({
      hookLine: "Nobody asked, yet here is the lore.",
      lorePoints: ["Point A", "Point B", "Point C"],
      ctaLine: "Follow for part 2.",
    });

    expect(outline.totalSlides).toBe(5);
    expect(outline.truncatedLoreCount).toBe(0);
    expect(outline.slides.map((s) => s.role)).toEqual(["hook", "lore", "lore", "lore", "cta"]);
    expect(outline.slides.map((s) => s.index)).toEqual([1, 2, 3, 4, 5]);
    expect(outline.slides[0]?.text).toBe("Nobody asked, yet here is the lore.");
    expect(outline.slides[4]?.text).toBe("Follow for part 2.");
  });

  it("caps slides at 10 even when maxSlides exceeds 10 or there are many lore points", () => {
    const lorePoints = Array.from({ length: 12 }, (_, i) => `Lore ${i + 1}`);
    const outline = buildCarouselOutline({
      hookLine: "Hook",
      lorePoints,
      ctaLine: "CTA",
      maxSlides: 15,
    });

    expect(outline.totalSlides).toBe(IG_CAROUSEL_MAX_SLIDES);
    expect(outline.slides[0]?.role).toBe("hook");
    expect(outline.slides[9]?.role).toBe("cta");
    expect(outline.slides.slice(1, 9).every((s) => s.role === "lore")).toBe(true);
    expect(outline.truncatedLoreCount).toBe(4);
  });

  it("respects custom maxSlides below 10 and trims empty lore points", () => {
    const outline = buildCarouselOutline({
      hookLine: "  Start  ",
      lorePoints: ["", "  One  ", "   ", "Two", "Three"],
      ctaLine: "  End  ",
      maxSlides: 4,
    });

    expect(outline.totalSlides).toBe(4);
    expect(outline.slides.map((s) => s.text)).toEqual(["Start", "One", "Two", "End"]);
    expect(outline.truncatedLoreCount).toBe(1);
  });

  it("handles maxSlides of 1 by returning only the hook slide", () => {
    const outline = buildCarouselOutline({
      hookLine: "Solo hook",
      lorePoints: ["A", "B"],
      ctaLine: "CTA",
      maxSlides: 1,
    });

    expect(outline.totalSlides).toBe(1);
    expect(outline.slides).toEqual([{ index: 1, role: "hook", text: "Solo hook" }]);
    expect(outline.truncatedLoreCount).toBe(2);
  });
});

describe("computeFeedGridCrop (PRJ-5355)", () => {
  it("computes a centered 1:1 crop for portrait images by default", () => {
    const crop = computeFeedGridCrop({ srcWidth: 1080, srcHeight: 1350 });
    expect(crop).toEqual({
      x: 0,
      y: 135,
      width: 1080,
      height: 1080,
      focalX: 0.5,
      focalY: 0.5,
    });
  });

  it("computes a centered 1:1 crop for landscape images", () => {
    const crop = computeFeedGridCrop({ srcWidth: 1920, srcHeight: 1080 });
    expect(crop).toEqual({
      x: 420,
      y: 0,
      width: 1080,
      height: 1080,
      focalX: 0.5,
      focalY: 0.5,
    });
  });

  it("clamps focal points and keeps crop inside image bounds", () => {
    const topCrop = computeFeedGridCrop({
      srcWidth: 1080,
      srcHeight: 1350,
      focalX: -0.5,
      focalY: 0,
    });
    expect(topCrop).toEqual({
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
      focalX: 0,
      focalY: 0,
    });

    const bottomRightCrop = computeFeedGridCrop({
      srcWidth: 1920,
      srcHeight: 1080,
      focalX: 2.0,
      focalY: 1.5,
    });
    expect(bottomRightCrop).toEqual({
      x: 840,
      y: 0,
      width: 1080,
      height: 1080,
      focalX: 1,
      focalY: 1,
    });
  });

  it("throws on non-positive dimensions", () => {
    expect(() => computeFeedGridCrop({ srcWidth: 0, srcHeight: 1080 })).toThrow(RangeError);
    expect(() => computeFeedGridCrop({ srcWidth: 1080, srcHeight: -10 })).toThrow(RangeError);
  });
});

describe("validateIgPostSpec (PRJ-5357)", () => {
  it("accepts a valid 4:5 feed post", () => {
    const result = validateIgPostSpec({
      format: "feed-post",
      width: 1080,
      height: 1350,
      sizeBytes: 2 * 1024 * 1024,
      caption: "Fresh drop.",
    });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("accepts a valid 9:16 reel", () => {
    const result = validateIgPostSpec({
      format: "reel",
      width: 1080,
      height: 1920,
      sizeBytes: 25 * 1024 * 1024,
      durationSec: 15,
      caption: "Quick lore reel.",
    });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects feed post with invalid aspect ratio, oversized file, and too-long caption", () => {
    const result = validateIgPostSpec({
      format: "feed-post",
      width: 1080,
      height: 1920, // 0.5625 < 0.8
      sizeBytes: 12 * 1024 * 1024, // > 8 MB
      caption: "x".repeat(2201),
    });
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toEqual([
      "aspect-ratio-out-of-range",
      "file-too-large",
      "caption-too-long",
    ]);
  });

  it("rejects reel missing duration or out of duration bounds", () => {
    const missing = validateIgPostSpec({
      format: "reel",
      width: 1080,
      height: 1920,
      sizeBytes: 10 * 1024 * 1024,
      caption: "Missing duration",
    });
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((i) => i.code === "duration-required")).toBe(true);

    const tooLong = validateIgPostSpec({
      format: "reel",
      width: 1080,
      height: 1920,
      sizeBytes: 10 * 1024 * 1024,
      durationSec: 120,
      caption: "Too long",
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.issues.some((i) => i.code === "duration-too-long")).toBe(true);
  });

  it("allows video stories up to 100 MB and 60s, and rejects > 60s", () => {
    const valid = validateIgPostSpec({
      format: "story",
      width: 1080,
      height: 1920,
      sizeBytes: 40 * 1024 * 1024,
      durationSec: 30,
      caption: "Story video",
    });
    expect(valid.ok).toBe(true);

    const invalid = validateIgPostSpec({
      format: "story",
      width: 1080,
      height: 1920,
      sizeBytes: 10 * 1024 * 1024,
      durationSec: 75,
      caption: "Too long story",
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues.map((i) => i.code)).toEqual(["duration-too-long"]);
  });

  it("rejects images narrower than minimum width", () => {
    const result = validateIgPostSpec({
      format: "carousel",
      width: 200,
      height: 200,
      sizeBytes: 500_000,
      caption: "Too small",
    });
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toEqual(["width-out-of-range"]);
  });
});
