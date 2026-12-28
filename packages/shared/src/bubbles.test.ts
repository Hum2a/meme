import { describe, expect, it } from "vitest";
import {
  buildCaptionBarSvg,
  buildSpeechBubbleSvg,
  measureBubbleSize,
  type BubbleTailDirection,
  type BubbleVariant,
} from "./bubbles";
import { isSvgContentSafe } from "./text-security";

const VARIANTS: BubbleVariant[] = ["speech", "thought", "shout"];
const DIRECTIONS: BubbleTailDirection[] = [
  "bottom-left",
  "bottom-right",
  "bottom-center",
];

describe("measureBubbleSize (PRJ-4581)", () => {
  it("is deterministic for identical inputs", () => {
    const a = measureBubbleSize("Hello world", 20, 20);
    const b = measureBubbleSize("Hello world", 20, 20);
    expect(a).toEqual(b);
  });

  it("uses default padding of 20px when omitted", () => {
    expect(measureBubbleSize("Test", 24)).toEqual(
      measureBubbleSize("Test", 24, 20)
    );
  });

  it("scales width with longer text and fontSizePx", () => {
    const shortSize = measureBubbleSize("Hi", 16, 20);
    const longSize = measureBubbleSize("This is a much longer meme caption", 16, 20);
    const largerFont = measureBubbleSize("This is a much longer meme caption", 32, 20);

    expect(longSize.width).toBeGreaterThan(shortSize.width);
    expect(largerFont.width).toBeGreaterThan(longSize.width);
    expect(largerFont.height).toBeGreaterThan(longSize.height);
  });

  it("scales height with multiline text and keeps width driven by the longest line", () => {
    const oneLine = measureBubbleSize("Hello world", 20, 16);
    const threeLines = measureBubbleSize("Line 1\nLongest line here!\nEnd", 20, 16);
    const crlfLines = measureBubbleSize("Line 1\r\nLongest line here!\r\nEnd", 20, 16);

    expect(threeLines.height).toBeGreaterThan(oneLine.height);
    expect(threeLines.width).toBeGreaterThan(oneLine.width);
    expect(crlfLines).toEqual(threeLines);
  });

  it("returns positive integer dimensions for empty text", () => {
    const size = measureBubbleSize("", 18, 20);
    expect(size.width).toBeGreaterThan(0);
    expect(size.height).toBeGreaterThan(0);
    expect(Number.isInteger(size.width)).toBe(true);
    expect(Number.isInteger(size.height)).toBe(true);
  });
});

describe("buildSpeechBubbleSvg (PRJ-4579 / PRJ-4580)", () => {
  it("generates safe SVG markup for all variants and tail directions", () => {
    for (const variant of VARIANTS) {
      for (const tailDirection of DIRECTIONS) {
        const svg = buildSpeechBubbleSvg({
          variant,
          width: 280,
          height: 140,
          tailDirection,
        });

        expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
        expect(svg).toContain('viewBox="0 0 280 140"');
        expect(svg).toContain(`data-variant="${variant}"`);
        expect(svg).toContain(`data-tail="${tailDirection}"`);
        expect(svg).toMatch(/<\/svg>$/);

        expect(isSvgContentSafe(svg)).toEqual({ safe: true, reasons: [] });
        expect(svg).not.toMatch(/<script\b/i);
        expect(svg).not.toMatch(/\bon[a-z]+\s*=/i);
        expect(svg).not.toMatch(/\b(?:xlink:)?href\s*=/i);
        expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(
          /https?:\/\//i
        );
      }
    }
  });

  it("uses distinct SVG primitives for speech, thought, and shout variants", () => {
    const speech = buildSpeechBubbleSvg({
      variant: "speech",
      width: 240,
      height: 120,
      tailDirection: "bottom-left",
    });
    const thought = buildSpeechBubbleSvg({
      variant: "thought",
      width: 240,
      height: 120,
      tailDirection: "bottom-left",
    });
    const shout = buildSpeechBubbleSvg({
      variant: "shout",
      width: 240,
      height: 120,
      tailDirection: "bottom-left",
    });

    expect(speech).toContain("<path ");
    expect(thought).toContain("<circle ");
    expect(shout).toContain("<polygon ");
  });

  it("produces different geometry for each tail direction", () => {
    for (const variant of VARIANTS) {
      const left = buildSpeechBubbleSvg({
        variant,
        width: 240,
        height: 120,
        tailDirection: "bottom-left",
      });
      const right = buildSpeechBubbleSvg({
        variant,
        width: 240,
        height: 120,
        tailDirection: "bottom-right",
      });
      const center = buildSpeechBubbleSvg({
        variant,
        width: 240,
        height: 120,
        tailDirection: "bottom-center",
      });

      expect(left).not.toBe(right);
      expect(left).not.toBe(center);
      expect(right).not.toBe(center);
    }
  });

  it("applies custom valid colors and rejects unsafe color injection", () => {
    const custom = buildSpeechBubbleSvg({
      variant: "speech",
      width: 200,
      height: 100,
      tailDirection: "bottom-center",
      fill: "#fef08a",
      stroke: "#1d4ed8",
    });
    expect(custom).toContain('fill="#fef08a"');
    expect(custom).toContain('stroke="#1d4ed8"');

    const injected = buildSpeechBubbleSvg({
      variant: "speech",
      width: 200,
      height: 100,
      tailDirection: "bottom-center",
      fill: '" onload="alert(1)',
      stroke: 'url(https://evil.example/x)',
    });
    expect(isSvgContentSafe(injected)).toEqual({ safe: true, reasons: [] });
    expect(injected).toContain('fill="#ffffff"');
    expect(injected).toContain('stroke="#111827"');
    expect(injected).not.toMatch(/\bonload\s*=/i);
  });
});

describe("buildCaptionBarSvg (PRJ-4582)", () => {
  it("generates clean lower-third and header caption bar SVGs", () => {
    const bottom = buildCaptionBarSvg({ width: 1080, height: 120 });
    expect(bottom).toContain('data-position="bottom"');
    expect(bottom).toContain('viewBox="0 0 1080 120"');
    expect(bottom).toContain("<rect ");
    expect(isSvgContentSafe(bottom)).toEqual({ safe: true, reasons: [] });
    expect(bottom).not.toMatch(/<script\b/i);
    expect(bottom).not.toMatch(/\bon[a-z]+\s*=/i);

    const top = buildCaptionBarSvg({
      width: 1080,
      height: 100,
      background: "#0f172a",
      position: "top",
    });
    expect(top).toContain('data-position="top"');
    expect(top).toContain('fill="#0f172a"');
    expect(isSvgContentSafe(top)).toEqual({ safe: true, reasons: [] });
  });

  it("sanitizes unsafe background values", () => {
    const svg = buildCaptionBarSvg({
      width: 640,
      height: 80,
      background: 'javascript:alert(1)',
      position: "bottom",
    });
    expect(svg).toContain('fill="#111827"');
    expect(isSvgContentSafe(svg)).toEqual({ safe: true, reasons: [] });
  });
});
