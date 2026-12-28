import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_WIDTHS,
  OG_CARD_HEIGHT,
  OG_CARD_WIDTH,
  buildOgCardSvg,
  buildPictureSources,
  buildSizes,
  buildSrcSet,
  computeReservedDimensions,
  escapeXml,
  planExportOptimization,
  resolveImageLoadingAttrs,
} from "./media-perf";

describe("DEFAULT_IMAGE_WIDTHS & buildSrcSet", () => {
  it("exposes ascending default widths", () => {
    expect(DEFAULT_IMAGE_WIDTHS.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < DEFAULT_IMAGE_WIDTHS.length; i++) {
      expect(DEFAULT_IMAGE_WIDTHS[i]).toBeGreaterThan(
        DEFAULT_IMAGE_WIDTHS[i - 1]
      );
    }
  });

  it("builds a valid srcset using default widths", () => {
    const srcSet = buildSrcSet((w) => `https://cdn.example.com/img?w=${w}`);
    expect(srcSet).toBe(
      DEFAULT_IMAGE_WIDTHS.map(
        (w) => `https://cdn.example.com/img?w=${w} ${w}w`
      ).join(", ")
    );
  });

  it("deduplicates, sorts, and filters invalid widths", () => {
    const srcSet = buildSrcSet((w) => `/img/${w}.webp`, [
      800, 320, 800, -100, 0, Number.NaN, 640.4,
    ]);
    expect(srcSet).toBe("/img/320.webp 320w, /img/640.webp 640w, /img/800.webp 800w");
  });

  it("caps widths at maxWidth to avoid upscaling", () => {
    const srcSet = buildSrcSet(
      (w) => `/img/${w}.webp`,
      [320, 640, 1024, 1600],
      800
    );
    expect(srcSet).toBe("/img/320.webp 320w, /img/640.webp 640w");
  });

  it("falls back to maxWidth when all candidate widths exceed maxWidth", () => {
    const srcSet = buildSrcSet((w) => `/img/${w}.webp`, [640, 1024], 400);
    expect(srcSet).toBe("/img/400.webp 400w");
  });
});

describe("buildSizes", () => {
  it("formats media-query rules and appends fallback", () => {
    const sizes = buildSizes(
      [
        { maxWidth: 640, size: "100vw" },
        { maxWidth: 1024, size: "50vw" },
      ],
      "33vw"
    );
    expect(sizes).toBe("(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw");
  });

  it("returns fallback when rules are empty", () => {
    expect(buildSizes([], "100vw")).toBe("100vw");
  });

  it("does not duplicate fallback when last rule has no maxWidth", () => {
    const sizes = buildSizes(
      [
        { maxWidth: 640, size: "100vw" },
        { size: "600px" },
      ],
      "100vw"
    );
    expect(sizes).toBe("(max-width: 640px) 100vw, 600px");
  });
});

describe("buildPictureSources", () => {
  it("creates avif and webp sources with jpeg fallback by default", () => {
    const result = buildPictureSources({
      urlBuilder: (w, fmt) => `/memes/42/${w}.${fmt}`,
      widths: [320, 640],
      sizes: "(max-width: 640px) 100vw, 640px",
    });

    expect(result.sources).toHaveLength(2);
    expect(result.sources[0]).toEqual({
      format: "avif",
      type: "image/avif",
      srcSet: "/memes/42/320.avif 320w, /memes/42/640.avif 640w",
      sizes: "(max-width: 640px) 100vw, 640px",
    });
    expect(result.sources[1]).toEqual({
      format: "webp",
      type: "image/webp",
      srcSet: "/memes/42/320.webp 320w, /memes/42/640.webp 640w",
      sizes: "(max-width: 640px) 100vw, 640px",
    });
    expect(result.fallback).toEqual({
      format: "jpeg",
      type: "image/jpeg",
      srcSet: "/memes/42/320.jpeg 320w, /memes/42/640.jpeg 640w",
      sizes: "(max-width: 640px) 100vw, 640px",
    });
  });

  it("supports png fallback and omits sizes when undefined", () => {
    const result = buildPictureSources({
      urlBuilder: (w, fmt) => `/stickers/${w}.${fmt}`,
      widths: [256],
      fallbackFormat: "png",
    });

    expect(result.fallback.format).toBe("png");
    expect(result.fallback.type).toBe("image/png");
    expect("sizes" in result.fallback).toBe(false);
    expect("sizes" in result.sources[0]).toBe(false);
  });
});

describe("computeReservedDimensions", () => {
  it("computes reduced aspect ratio for intrinsic dimensions", () => {
    expect(computeReservedDimensions(1920, 1080)).toEqual({
      width: 1920,
      height: 1080,
      aspectRatio: "16 / 9",
      numericRatio: 1920 / 1080,
    });
  });

  it("scales height proportionally for a target width", () => {
    const dims = computeReservedDimensions(1200, 630, 600);
    expect(dims.width).toBe(600);
    expect(dims.height).toBe(315);
    expect(dims.aspectRatio).toBe("40 / 21");
    expect(dims.numericRatio).toBeCloseTo(1200 / 630, 6);
  });

  it("throws RangeError for non-positive or non-finite inputs", () => {
    expect(() => computeReservedDimensions(0, 100)).toThrow(RangeError);
    expect(() => computeReservedDimensions(100, -10)).toThrow(RangeError);
    expect(() => computeReservedDimensions(100, 100, 0)).toThrow(RangeError);
    expect(() => computeReservedDimensions(Number.NaN, 100)).toThrow(RangeError);
  });
});

describe("resolveImageLoadingAttrs", () => {
  it("resolves hero images to eager + high + sync", () => {
    expect(resolveImageLoadingAttrs({ isHero: true })).toEqual({
      loading: "eager",
      fetchPriority: "high",
      decoding: "sync",
    });
  });

  it("resolves LCP images to eager + high + sync even if belowFold is set", () => {
    expect(resolveImageLoadingAttrs({ isLcp: true, belowFold: true })).toEqual({
      loading: "eager",
      fetchPriority: "high",
      decoding: "sync",
    });
  });

  it("resolves below-fold and default images to lazy + auto + async", () => {
    expect(resolveImageLoadingAttrs({ belowFold: true })).toEqual({
      loading: "lazy",
      fetchPriority: "auto",
      decoding: "async",
    });
    expect(resolveImageLoadingAttrs()).toEqual({
      loading: "lazy",
      fetchPriority: "auto",
      decoding: "async",
    });
  });
});

describe("planExportOptimization", () => {
  it("selects highest quality format fitting within targetMaxBytes", () => {
    const plan = planExportOptimization({
      targetMaxBytes: 500_000,
      initialBytes: 1_000_000,
    });

    expect(plan.fitsByteCap).toBe(true);
    expect(plan.format).toBe("avif");
    expect(plan.quality).toBe(90);
    expect(plan.estimatedBytes).toBeLessThanOrEqual(500_000);
    expect(plan.attempts.length).toBeGreaterThanOrEqual(1);
  });

  it("steps down quality ladder to meet a tighter cap", () => {
    const plan = planExportOptimization({
      targetMaxBytes: 260_000,
      initialBytes: 1_000_000,
    });

    expect(plan.fitsByteCap).toBe(true);
    expect(plan.format).toBe("avif");
    expect(plan.quality).toBeLessThan(90);
    expect(plan.estimatedBytes).toBeLessThanOrEqual(260_000);
  });

  it("avoids jpeg when hasTransparency is true", () => {
    const plan = planExportOptimization({
      targetMaxBytes: 1,
      initialBytes: 1_000_000,
      hasTransparency: true,
    });

    expect(plan.fitsByteCap).toBe(false);
    expect(plan.attempts.some((step) => step.format === "jpeg")).toBe(false);
    expect(plan.attempts.some((step) => step.format === "png")).toBe(true);
  });

  it("supports custom byte estimator and returns smallest attempt when cap cannot be met", () => {
    const plan = planExportOptimization({
      targetMaxBytes: 50_000,
      initialBytes: 500_000,
      preferredFormats: ["webp", "jpeg"],
      qualityLadder: [80, 60],
      estimateBytes: (format, quality) =>
        format === "jpeg" && quality === 60 ? 75_000 : 120_000,
    });

    expect(plan.fitsByteCap).toBe(false);
    expect(plan.format).toBe("jpeg");
    expect(plan.quality).toBe(60);
    expect(plan.estimatedBytes).toBe(75_000);
    expect(plan.attempts).toHaveLength(4);
  });

  it("validates byte cap inputs", () => {
    expect(() =>
      planExportOptimization({ targetMaxBytes: 0, initialBytes: 100 })
    ).toThrow(RangeError);
    expect(() =>
      planExportOptimization({ targetMaxBytes: 100, initialBytes: -5 })
    ).toThrow(RangeError);
  });
});

describe("escapeXml & buildOgCardSvg", () => {
  it("escapes XML special characters and strips invalid control chars", () => {
    expect(escapeXml(`<script>alert("x" & 'y')</script>\u0000\u0007`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
    );
  });

  it("generates strictly 1200x630 SVG with proper attributes", () => {
    const svg = buildOgCardSvg({
      title: "Distracted Boyfriend",
      subtitle: "Classic meme template for quick edits",
      author: "@humza",
      brand: "MemeForge",
      badge: "Trending",
    });

    expect(OG_CARD_WIDTH).toBe(1200);
    expect(OG_CARD_HEIGHT).toBe(630);
    expect(svg).toContain(`width="1200"`);
    expect(svg).toContain(`height="630"`);
    expect(svg).toContain(`viewBox="0 0 1200 630"`);
    expect(svg).toContain("Distracted Boyfriend");
    expect(svg).toContain("Classic meme template");
    expect(svg).toContain("@humza");
    expect(svg).toContain("MemeForge");
    expect(svg).toContain("Trending");
  });

  it("escapes all user text to prevent XSS or broken SVG", () => {
    const payload = `"><script>alert('xss')</script>&<img src=x onerror=1>`;
    const svg = buildOgCardSvg({
      title: payload,
      subtitle: payload,
      author: payload,
      brand: payload,
      badge: payload,
    });

    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("<img ");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&quot;");
    expect(svg).toContain("&#39;");
  });

  it("sanitizes unsafe color inputs back to safe hex defaults", () => {
    const svg = buildOgCardSvg({
      title: "Safe Colors",
      backgroundColor: `red" onload="alert(1)`,
      accentColor: "javascript:alert(1)",
    });

    expect(svg).not.toContain("onload=");
    expect(svg).not.toContain("javascript:");
    expect(svg).toContain("#0f172a");
    expect(svg).toContain("#38bdf8");
  });
});
