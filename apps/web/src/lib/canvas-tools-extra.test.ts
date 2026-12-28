import { describe, expect, it } from "vitest";
import {
  buildChatBubbleLayout,
  computeBeforeAfterSplit,
  floodFillRgba,
  resizePanelSplit,
} from "./canvas-tools-extra";

function createSolidRgba(
  width: number,
  height: number,
  color: [number, number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    buf[idx] = color[0];
    buf[idx + 1] = color[1];
    buf[idx + 2] = color[2];
    buf[idx + 3] = color[3];
  }
  return buf;
}

function getPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number
): [number, number, number, number] {
  const i = (y * width + x) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
}

function setPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgba: [number, number, number, number]
): void {
  const i = (y * width + x) * 4;
  pixels[i] = rgba[0];
  pixels[i + 1] = rgba[1];
  pixels[i + 2] = rgba[2];
  pixels[i + 3] = rgba[3];
}

describe("buildChatBubbleLayout", () => {
  it("returns empty layout with vertical padding for empty message list", () => {
    const layout = buildChatBubbleLayout([], { canvasWidth: 400, paddingY: 20 });
    expect(layout.style).toBe("imessage");
    expect(layout.canvasWidth).toBe(400);
    expect(layout.totalHeight).toBe(40);
    expect(layout.bubbles).toEqual([]);
  });

  it("aligns sender/receiver bubbles and places tails only on last bubble in run (imessage)", () => {
    const layout = buildChatBubbleLayout(
      [
        { id: "1", sender: "them", text: "Hey!" },
        { id: "2", sender: "them", text: "You there?", timestamp: "10:01" },
        { id: "3", sender: "me", text: "Yeah, just saw this", timestamp: "10:02" },
      ],
      { style: "imessage", canvasWidth: 360, paddingX: 16, paddingY: 16 }
    );

    expect(layout.bubbles).toHaveLength(3);
    const [b1, b2, b3] = layout.bubbles;

    expect(b1.align).toBe("left");
    expect(b1.x).toBe(16);
    expect(b1.hasTail).toBe(false);
    expect(b1.tail).toBeNull();
    expect(b1.timestamp).toBeNull();

    expect(b2.align).toBe("left");
    expect(b2.hasTail).toBe(true);
    expect(b2.tail).not.toBeNull();
    expect(b2.tail?.side).toBe("left");
    expect(b2.timestamp?.text).toBe("10:01");

    expect(b3.align).toBe("right");
    expect(Math.round(b3.x + b3.width)).toBe(360 - 16);
    expect(b3.hasTail).toBe(true);
    expect(b3.tail?.side).toBe("right");
    expect(b3.timestamp?.text).toBe("10:02");

    expect(b2.y).toBeGreaterThan(b1.y);
    expect(b3.y).toBeGreaterThan(b2.y);
    expect(layout.totalHeight).toBeGreaterThan(b3.y + b3.height);
  });

  it("uses distinct palettes and defaults for whatsapp and minimal styles", () => {
    const wa = buildChatBubbleLayout(
      [
        { sender: "me", text: "WhatsApp test" },
        { sender: "them", text: "Reply" },
      ],
      { style: "whatsapp", canvasWidth: 360 }
    );
    expect(wa.style).toBe("whatsapp");
    expect(wa.bubbles[0].backgroundColor).toBe("#DCF8C6");
    expect(wa.bubbles[0].hasTail).toBe(true);
    expect(wa.bubbles[1].backgroundColor).toBe("#FFFFFF");

    const min = buildChatBubbleLayout(
      [
        { sender: "me", text: "Minimal test" },
        { sender: "them", text: "Clean" },
      ],
      { style: "minimal", canvasWidth: 360 }
    );
    expect(min.style).toBe("minimal");
    expect(min.bubbles[0].hasTail).toBe(false);
    expect(min.bubbles[0].tail).toBeNull();
    expect(min.bubbles[1].hasTail).toBe(false);
  });

  it("wraps long text and hard-breaks very long words within max bubble width", () => {
    const layout = buildChatBubbleLayout(
      [
        {
          sender: "them",
          text: "This is a much longer chat message that should definitely wrap across multiple lines cleanly",
        },
        {
          sender: "me",
          text: "supercalifragilisticexpialidociouswordwithoutspaces",
        },
      ],
      {
        canvasWidth: 260,
        paddingX: 10,
        maxBubbleWidthRatio: 0.7,
        fontSize: 14,
        bubblePaddingX: 10,
      }
    );

    const maxBubbleWidth = Math.floor((260 - 20) * 0.7);
    expect(layout.bubbles[0].lines.length).toBeGreaterThan(2);
    expect(layout.bubbles[0].width).toBeLessThanOrEqual(maxBubbleWidth);
    expect(layout.bubbles[1].lines.length).toBeGreaterThan(1);
    expect(layout.bubbles[1].width).toBeLessThanOrEqual(maxBubbleWidth);
  });

  it("preserves explicit newlines and hides timestamps when showTimestamps is false", () => {
    const layout = buildChatBubbleLayout(
      [{ sender: "me", text: "Line 1\nLine 2\nLine 3", timestamp: "12:00" }],
      { canvasWidth: 360, showTimestamps: false }
    );
    expect(layout.bubbles[0].lines).toEqual(["Line 1", "Line 2", "Line 3"]);
    expect(layout.bubbles[0].timestamp).toBeNull();
  });
});

describe("resizePanelSplit", () => {
  it("computes horizontal split ratio and pane sizes", () => {
    const res = resizePanelSplit("horizontal", 1000, 300);
    expect(res.orientation).toBe("horizontal");
    expect(res.ratio).toBeCloseTo(0.3, 5);
    expect(res.firstSize).toBe(300);
    expect(res.secondSize).toBe(700);
    expect(res.dividerPosition).toBe(300);
    expect(res.clamped).toBe(false);
  });

  it("enforces minRatio and maxRatio bounds for vertical splits", () => {
    const low = resizePanelSplit("vertical", 800, 20, {
      minRatio: 0.25,
      maxRatio: 0.75,
    });
    expect(low.ratio).toBe(0.25);
    expect(low.firstSize).toBe(200);
    expect(low.secondSize).toBe(600);
    expect(low.clamped).toBe(true);

    const high = resizePanelSplit("vertical", 800, 790, {
      minRatio: 0.25,
      maxRatio: 0.75,
    });
    expect(high.ratio).toBe(0.75);
    expect(high.firstSize).toBe(600);
    expect(high.secondSize).toBe(200);
    expect(high.clamped).toBe(true);
  });

  it("accounts for dividerSize and minimum pixel pane sizes", () => {
    const res = resizePanelSplit("horizontal", 510, 50, {
      dividerSize: 10,
      minRatio: 0,
      maxRatio: 1,
      minFirstPx: 100,
      minSecondPx: 100,
    });
    expect(res.firstSize).toBe(100);
    expect(res.secondSize).toBe(400);
    expect(res.dividerPosition).toBe(100);
    expect(res.clamped).toBe(true);
  });

  it("handles zero or invalid containerSize gracefully", () => {
    const res = resizePanelSplit("horizontal", 0, 100, { defaultRatio: 0.4 });
    expect(res.ratio).toBe(0.4);
    expect(res.firstSize).toBe(0);
    expect(res.secondSize).toBe(0);
    expect(res.clamped).toBe(true);
  });
});

describe("computeBeforeAfterSplit", () => {
  it("computes vertical split normalized clip rects and handle position", () => {
    const res = computeBeforeAfterSplit(0.3, 1000, 500);
    expect(res.orientation).toBe("vertical");
    expect(res.ratio).toBe(0.3);
    expect(res.beforeClip).toEqual({ x: 0, y: 0, w: 0.3, h: 1 });
    expect(res.afterClip).toEqual({ x: 0.3, y: 0, w: 0.7, h: 1 });
    expect(res.beforeRect).toEqual({ x: 0, y: 0, w: 300, h: 500 });
    expect(res.afterRect).toEqual({ x: 300, y: 0, w: 700, h: 500 });
    expect(res.handle).toEqual({
      x: 300,
      y: 250,
      normalizedX: 0.3,
      normalizedY: 0.5,
    });
    expect(res.divider).toEqual({ x1: 300, y1: 0, x2: 300, y2: 500 });
  });

  it("computes horizontal split normalized clip rects and handle position", () => {
    const res = computeBeforeAfterSplit(0.25, 800, 400, {
      orientation: "horizontal",
    });
    expect(res.orientation).toBe("horizontal");
    expect(res.beforeClip).toEqual({ x: 0, y: 0, w: 1, h: 0.25 });
    expect(res.afterClip).toEqual({ x: 0, y: 0.25, w: 1, h: 0.75 });
    expect(res.handle).toEqual({
      x: 400,
      y: 100,
      normalizedX: 0.5,
      normalizedY: 0.25,
    });
    expect(res.divider).toEqual({ x1: 0, y1: 100, x2: 800, y2: 100 });
  });

  it("clamps ratio to [minRatio, maxRatio] and falls back to 0.5 on NaN", () => {
    expect(computeBeforeAfterSplit(-0.5, 100, 100).ratio).toBe(0);
    expect(computeBeforeAfterSplit(1.5, 100, 100).ratio).toBe(1);
    expect(
      computeBeforeAfterSplit(0.95, 100, 100, { minRatio: 0.1, maxRatio: 0.9 })
        .ratio
    ).toBe(0.9);
    expect(computeBeforeAfterSplit(Number.NaN, 100, 100).ratio).toBe(0.5);
  });
});

describe("floodFillRgba", () => {
  it("fills contiguous matching region without mutating the input buffer", () => {
    const width = 4;
    const height = 4;
    const input = createSolidRgba(width, height, [10, 20, 30, 255]);
    // Wall along x = 2
    for (let y = 0; y < height; y += 1) {
      setPixel(input, width, 2, y, [255, 0, 0, 255]);
    }
    const snapshot = new Uint8ClampedArray(input);

    const res = floodFillRgba(input, width, height, 0, 0, [0, 255, 0, 255]);

    expect(res.aborted).toBe(false);
    expect(res.filledCount).toBe(8);
    expect(res.bounds).toEqual({ x: 0, y: 0, w: 2, h: 4 });
    // Input untouched
    expect(input).toEqual(snapshot);
    // Left side filled
    expect(getPixel(res.pixels, width, 1, 3)).toEqual([0, 255, 0, 255]);
    // Wall and right side untouched
    expect(getPixel(res.pixels, width, 2, 0)).toEqual([255, 0, 0, 255]);
    expect(getPixel(res.pixels, width, 3, 2)).toEqual([10, 20, 30, 255]);
  });

  it("respects per-channel color tolerance", () => {
    const width = 3;
    const height = 1;
    const input = new Uint8ClampedArray([
      100, 100, 100, 255,
      110, 105, 95, 255,
      130, 100, 100, 255,
    ]);

    const strict = floodFillRgba(input, width, height, 0, 0, [255, 0, 0, 255], {
      tolerance: 5,
    });
    expect(strict.filledCount).toBe(1);
    expect(getPixel(strict.pixels, width, 1, 0)).toEqual([110, 105, 95, 255]);

    const loose = floodFillRgba(input, width, height, 0, 0, [255, 0, 0, 255], {
      tolerance: 12,
    });
    expect(loose.filledCount).toBe(2);
    expect(getPixel(loose.pixels, width, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(getPixel(loose.pixels, width, 2, 0)).toEqual([130, 100, 100, 255]);
  });

  it("supports 8-connectivity when requested", () => {
    const width = 2;
    const height = 2;
    const input = createSolidRgba(width, height, [0, 0, 0, 255]);
    setPixel(input, width, 1, 0, [255, 255, 255, 255]);
    setPixel(input, width, 0, 1, [255, 255, 255, 255]);

    const fourWay = floodFillRgba(input, width, height, 0, 0, [0, 0, 255, 255], {
      connectivity: 4,
    });
    expect(fourWay.filledCount).toBe(1);

    const eightWay = floodFillRgba(input, width, height, 0, 0, [0, 0, 255, 255], {
      connectivity: 8,
    });
    expect(eightWay.filledCount).toBe(2);
    expect(getPixel(eightWay.pixels, width, 1, 1)).toEqual([0, 0, 255, 255]);
  });

  it("enforces maxPixels guard to prevent hangs", () => {
    const width = 10;
    const height = 10;
    const input = createSolidRgba(width, height, [50, 50, 50, 255]);

    const res = floodFillRgba(input, width, height, 0, 0, [200, 200, 200, 255], {
      maxPixels: 12,
    });
    expect(res.aborted).toBe(true);
    expect(res.visitedCount).toBe(12);
    expect(res.filledCount).toBe(12);
  });

  it("handles out-of-bounds start and identical target color safely", () => {
    const width = 2;
    const height = 2;
    const input = createSolidRgba(width, height, [10, 20, 30, 255]);

    const oob = floodFillRgba(input, width, height, -1, 0, [255, 0, 0, 255]);
    expect(oob.filledCount).toBe(0);
    expect(oob.visitedCount).toBe(0);
    expect(oob.aborted).toBe(false);
    expect(oob.bounds).toBeNull();
    expect(oob.pixels).not.toBe(input);

    const same = floodFillRgba(input, width, height, 0, 0, [10, 20, 30, 255]);
    expect(same.filledCount).toBe(0);
    expect(same.visitedCount).toBe(1);
    expect(same.aborted).toBe(false);
    expect(same.bounds).toBeNull();
  });
});
