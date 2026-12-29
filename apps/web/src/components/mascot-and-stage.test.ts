import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM } from "../lib/editor-viewport";
import {
  CanvasStageFrame,
  MASCOT_EXPRESSIONS,
  MemeMascot,
} from "./MascotAndStage";

function assertSvgSafety(html: string): void {
  expect(html.toLowerCase()).not.toContain("<script");
  expect(html.toLowerCase()).not.toContain("<foreignobject");
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  expect(html.toLowerCase()).not.toContain("javascript:");
  expect(html).not.toMatch(/(?:href|src)\s*=\s*["']https?:\/\//i);
}

describe("MemeMascot (PRJ-4504)", () => {
  it("defines exactly the 5 required expressions", () => {
    expect(MASCOT_EXPRESSIONS).toEqual([
      "neutral",
      "smug",
      "shocked",
      "thinking",
      "celebrating",
    ]);
  });

  it("renders unique, safe inline SVG markup for all 5 expressions", () => {
    const rendered = new Map<string, string>();
    for (const expression of MASCOT_EXPRESSIONS) {
      const html = renderToStaticMarkup(
        createElement(MemeMascot, { expression, size: 120 }),
      );
      expect(html.startsWith("<svg")).toBe(true);
      expect(html).toContain('viewBox="0 0 100 100"');
      expect(html).toContain('width="120"');
      expect(html).toContain('height="120"');
      expect(html).toContain('role="img"');
      expect(html).toContain(`data-mascot-expression="${expression}"`);
      expect(html).toContain(`data-expression="${expression}"`);
      expect(html).toContain("<title>");
      assertSvgSafety(html);
      rendered.set(expression, html);
    }

    expect(new Set(rendered.values()).size).toBe(MASCOT_EXPRESSIONS.length);
  });

  it("marks SVG decorative when decorative=true and supports custom title/size fallback", () => {
    const decorativeHtml = renderToStaticMarkup(
      createElement(MemeMascot, { expression: "smug", decorative: true, size: -20 }),
    );
    expect(decorativeHtml).toContain('aria-hidden="true"');
    expect(decorativeHtml).not.toContain('role="img"');
    expect(decorativeHtml).not.toContain("<title>");
    expect(decorativeHtml).toContain('width="96"');
    assertSvgSafety(decorativeHtml);

    const titledHtml = renderToStaticMarkup(
      createElement(MemeMascot, {
        expression: "celebrating",
        title: "Rendered your meme!",
      }),
    );
    expect(titledHtml).toContain('aria-label="Rendered your meme!"');
    expect(titledHtml).toContain("<title>Rendered your meme!</title>");
  });
});

describe("CanvasStageFrame (PRJ-4491 / PRJ-4504)", () => {
  it("renders default stage state safely with non-interactive ruler and smart guides", () => {
    const html = renderToStaticMarkup(
      createElement(CanvasStageFrame, {
        canvasWidth: 600,
        canvasHeight: 600,
        stageLabel: "Meme editor stage",
        children: createElement(MemeMascot, {
          expression: "neutral",
          decorative: true,
        }),
      }),
    );
    expect(html).toContain('aria-label="Meme editor stage"');
    expect(html).toContain('data-zoom="1.00"');
    expect(html).toContain("100%");
    expect(html).toContain('data-stage-rulers="top"');
    expect(html).toContain('data-stage-rulers="left"');
    expect(html).toContain('data-stage-overlay="crosshair"');
    expect(html).not.toContain('data-stage-overlay="grid"');
    expect(html).not.toContain('data-stage-overlay="safe-area"');
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("motion-reduce:transition-none");
    assertSvgSafety(html);
  });

  it("renders zoomed/panned stage with grid, crosshair, and social safe-area overlay", () => {
    const html = renderToStaticMarkup(
      createElement(CanvasStageFrame, {
        canvasWidth: 1000,
        canvasHeight: 1000,
        viewport: { zoom: 1.5, panX: 40, panY: -20 },
        guides: {
          showGrid: true,
          gridSpacing: 20,
          showRulers: true,
          showCrosshair: true,
          showSmartGuides: true,
          safeAreaPreset: "tiktok",
        },
        children: createElement("div", null, "stage content"),
      }),
    );
    expect(html).toContain('data-zoom="1.50"');
    expect(html).toContain('data-pan-x="40"');
    expect(html).toContain('data-pan-y="-20"');
    expect(html).toContain('data-safe-area="tiktok"');
    expect(html).toContain('data-stage-overlay="grid"');
    expect(html).toContain('data-stage-overlay="safe-area"');
    expect(html).toContain("150%");
    expect(html).toContain("translate3d(40px, -20px, 0) scale(1.5)");
    expect(html).toContain("background-size:20px 20px");
    assertSvgSafety(html);
  });

  it("clamps extreme zoom values to [MIN_ZOOM, MAX_ZOOM]", () => {
    const tooLarge = renderToStaticMarkup(
      createElement(CanvasStageFrame, {
        viewport: { zoom: 999, panX: Number.NaN, panY: Number.POSITIVE_INFINITY },
        children: createElement("span", null, "x"),
      }),
    );
    expect(tooLarge).toContain(`data-zoom="${MAX_ZOOM.toFixed(2)}"`);
    expect(tooLarge).toContain('data-pan-x="0"');
    expect(tooLarge).toContain('data-pan-y="0"');

    const tooSmall = renderToStaticMarkup(
      createElement(CanvasStageFrame, {
        viewport: { zoom: -5, panX: 0, panY: 0 },
        children: createElement("span", null, "x"),
      }),
    );
    expect(tooSmall).toContain(`data-zoom="${MIN_ZOOM.toFixed(2)}"`);
  });
});
