import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AuroraHero } from "./AuroraHero";

describe("AuroraHero (PRJ-4458)", () => {
  it("renders children inside a foreground layer above the decorative backdrop", () => {
    const html = renderToStaticMarkup(
      createElement(AuroraHero, null, createElement("h1", null, "Make memes fast"))
    );

    expect(html).toContain("<section");
    expect(html).toContain("Make memes fast");
    expect(html).toContain('class="relative z-10"');
    expect(html).toContain('data-intensity="subtle"');
  });

  it("marks the decorative aurora layer aria-hidden and pointer-events-none", () => {
    const html = renderToStaticMarkup(
      createElement(AuroraHero, null, createElement("span", null, "Hero"))
    );

    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("pointer-events-none");
  });

  it("honors prefers-reduced-motion with motion-reduce:animate-none and media query", () => {
    const html = renderToStaticMarkup(
      createElement(AuroraHero, null, createElement("span", null, "Hero"))
    );

    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain("prefers-reduced-motion: reduce");
    expect(html).toContain("animation: none !important");
  });

  it("supports subtle and vivid intensity modes", () => {
    const subtleHtml = renderToStaticMarkup(
      createElement(
        AuroraHero,
        { intensity: "subtle" },
        createElement("span", null, "Subtle")
      )
    );
    const vividHtml = renderToStaticMarkup(
      createElement(
        AuroraHero,
        { intensity: "vivid" },
        createElement("span", null, "Vivid")
      )
    );

    expect(subtleHtml).toContain('data-intensity="subtle"');
    expect(subtleHtml).toContain("opacity-35");
    expect(vividHtml).toContain('data-intensity="vivid"');
    expect(vividHtml).toContain("opacity-75");
  });

  it("supports custom className and semantic container tag", () => {
    const html = renderToStaticMarkup(
      createElement(
        AuroraHero,
        { as: "header", className: "py-24 rounded-3xl" },
        createElement("span", null, "Header")
      )
    );

    expect(html).toContain("<header");
    expect(html).toContain("py-24");
    expect(html).toContain("rounded-3xl");
  });
});
