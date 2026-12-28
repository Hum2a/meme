import { describe, expect, it } from "vitest";
import {
  CropAspectSchema,
  CropRectSchema,
  DEFAULT_CROP_RECT,
  DEFAULT_IMAGE_ADJUSTMENTS,
  ImageAdjustmentsSchema,
  ImageMaskSchema,
  buildCanvasFilterString,
  computeAspectCrop,
  sanitizeSvgMarkup,
} from "./image-ops";

describe("image-ops", () => {
  describe("CropAspectSchema & computeAspectCrop", () => {
    it("accepts all supported crop aspects", () => {
      for (const aspect of ["free", "1:1", "4:5", "16:9", "9:16"]) {
        expect(CropAspectSchema.parse(aspect)).toBe(aspect);
      }
    });

    it("returns full DEFAULT_CROP_RECT for free aspect or invalid dimensions", () => {
      expect(computeAspectCrop("free", 1600, 900)).toEqual(DEFAULT_CROP_RECT);
      expect(computeAspectCrop("1:1", 0, 900)).toEqual(DEFAULT_CROP_RECT);
      expect(computeAspectCrop("16:9", 1000, -10)).toEqual(DEFAULT_CROP_RECT);
    });

    it("computes exact centered aspect ratios", () => {
      const square = computeAspectCrop("1:1", 1600, 800);
      expect(square).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
      expect((square.w * 1600) / (square.h * 800)).toBeCloseTo(1, 5);

      const portrait = computeAspectCrop("4:5", 1000, 1000);
      expect(portrait).toEqual({ x: 0.1, y: 0, w: 0.8, h: 1 });
      expect((portrait.w * 1000) / (portrait.h * 1000)).toBeCloseTo(4 / 5, 5);

      const wide = computeAspectCrop("16:9", 1080, 1350);
      expect(wide.w).toBe(1);
      expect(wide.x).toBe(0);
      expect((wide.w * 1080) / (wide.h * 1350)).toBeCloseTo(16 / 9, 5);

      const tall = computeAspectCrop("9:16", 1920, 1080);
      expect(tall.h).toBe(1);
      expect(tall.y).toBe(0);
      expect((tall.w * 1920) / (tall.h * 1080)).toBeCloseTo(9 / 16, 5);
    });
  });

  describe("CropRectSchema", () => {
    it("accepts valid normalized crop rects", () => {
      expect(CropRectSchema.parse(DEFAULT_CROP_RECT)).toEqual(DEFAULT_CROP_RECT);
      expect(CropRectSchema.parse({ x: 0.1, y: 0.2, w: 0.5, h: 0.6 })).toEqual({
        x: 0.1,
        y: 0.2,
        w: 0.5,
        h: 0.6,
      });
    });

    it("rejects overflow beyond 1.001 bounds", () => {
      expect(CropRectSchema.safeParse({ x: 0.6, y: 0, w: 0.5, h: 1 }).success).toBe(false);
      expect(CropRectSchema.safeParse({ x: 0, y: 0.7, w: 1, h: 0.4 }).success).toBe(false);
    });

    it("rejects negative offsets or zero dimensions", () => {
      expect(CropRectSchema.safeParse({ x: -0.1, y: 0, w: 0.5, h: 0.5 }).success).toBe(false);
      expect(CropRectSchema.safeParse({ x: 0, y: 0, w: 0, h: 0.5 }).success).toBe(false);
    });
  });

  describe("ImageMaskSchema", () => {
    it("defaults to none with feather 0 and rejects invalid values", () => {
      expect(ImageMaskSchema.parse({})).toEqual({ shape: "none", feather: 0 });
      expect(ImageMaskSchema.parse({ shape: "star", feather: 12 })).toEqual({
        shape: "star",
        feather: 12,
      });
      expect(ImageMaskSchema.safeParse({ shape: "hexagon", feather: 0 }).success).toBe(false);
      expect(ImageMaskSchema.safeParse({ shape: "circle", feather: 60 }).success).toBe(false);
    });
  });

  describe("ImageAdjustmentsSchema & buildCanvasFilterString", () => {
    it("returns 'none' for default adjustments", () => {
      expect(buildCanvasFilterString(DEFAULT_IMAGE_ADJUSTMENTS)).toBe("none");
      expect(ImageAdjustmentsSchema.parse({})).toEqual(DEFAULT_IMAGE_ADJUSTMENTS);
    });

    it("formats custom filter values and omits unsupported sharpen token", () => {
      const adj = ImageAdjustmentsSchema.parse({
        brightness: 120,
        contrast: 90,
        saturation: 150,
        hue: -45,
        blur: 3,
        sharpen: 65,
      });
      const filter = buildCanvasFilterString(adj);
      expect(filter).toBe(
        "brightness(120%) contrast(90%) saturate(150%) hue-rotate(-45deg) blur(3px)"
      );
      expect(filter).not.toContain("sharpen");
    });

    it("rejects out-of-range adjustment values", () => {
      expect(ImageAdjustmentsSchema.safeParse({ brightness: 250 }).success).toBe(false);
      expect(ImageAdjustmentsSchema.safeParse({ hue: 200 }).success).toBe(false);
      expect(ImageAdjustmentsSchema.safeParse({ blur: 25 }).success).toBe(false);
      expect(ImageAdjustmentsSchema.safeParse({ sharpen: 150 }).success).toBe(false);
    });
  });

  describe("sanitizeSvgMarkup", () => {
    it("accepts clean SVG with strippedCount 0", () => {
      const clean = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#6366f1"/></svg>`;
      const res = sanitizeSvgMarkup(clean);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.strippedCount).toBe(0);
        expect(res.svg).toContain("<circle");
      }
    });

    it("strips script blocks and dangerous elements", () => {
      const dirty = `<svg viewBox="0 0 100 100"><script>alert(1)</script><foreignObject><div>x</div></foreignObject><iframe src="https://evil.com"></iframe><rect width="10" height="10"/></svg>`;
      const res = sanitizeSvgMarkup(dirty);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.strippedCount).toBe(3);
        expect(res.svg.toLowerCase()).not.toContain("<script");
        expect(res.svg.toLowerCase()).not.toContain("alert(1)");
        expect(res.svg.toLowerCase()).not.toContain("<foreignobject");
        expect(res.svg.toLowerCase()).not.toContain("<iframe");
        expect(res.svg).toContain("<rect");
      }
    });

    it("strips event handlers, javascript URLs, and external href references", () => {
      const dirty = `<svg viewBox="0 0 100 100" onload="evil()" ONERROR=alert(1)><a href="javascript:alert(1)">click</a><use xlink:href="https://evil.com/x"/><image href="http://evil.com/y"/><a href="data:text/html,<script>x</script>">bad</a></svg>`;
      const res = sanitizeSvgMarkup(dirty);
      expect(res.ok).toBe(true);
      if (res.ok) {
        // 6 unsafe attrs/refs plus the nested <script> block inside data:text/html
        expect(res.strippedCount).toBe(7);
        expect(res.svg.toLowerCase()).not.toContain("onload");
        expect(res.svg.toLowerCase()).not.toContain("onerror");
        expect(res.svg.toLowerCase()).not.toContain("javascript:");
        expect(res.svg.toLowerCase()).not.toContain("https://evil.com/x");
        expect(res.svg.toLowerCase()).not.toContain("http://evil.com/y");
        expect(res.svg.toLowerCase()).not.toContain("data:text/html");
      }
    });

    it("rejects non-SVG input cleanly", () => {
      expect(sanitizeSvgMarkup("hello world").ok).toBe(false);
      expect(sanitizeSvgMarkup("   ").ok).toBe(false);
      expect(sanitizeSvgMarkup("<div>not an svg</div>").ok).toBe(false);
    });

    it("recolors single-color SVG fills and strokes while preserving none", () => {
      const input = `<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="none"/><path d="M12 2L2 22h20z" fill="#000000" stroke="#333333"/></svg>`;
      const res = sanitizeSvgMarkup(input, { recolorHex: "#6366f1" });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.svg).toContain('fill="none"');
        expect(res.svg).toContain('fill="#6366f1"');
        expect(res.svg).toContain('stroke="#6366f1"');
        expect(res.svg).not.toContain("#000000");
        expect(res.svg).not.toContain("#333333");
      }
    });
  });
});
