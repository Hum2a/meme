import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STARTER_TEMPLATES, type Template } from "@meme/shared";
import {
  CreatorProfileHeader,
  EmptyStateArtwork,
  EmptyStateIllustration,
  HeroMemeWall,
  SpotlightGalleryCard,
  filterAndSearchTemplates,
  getTemplateSlotSummary,
  type EmptyStateVariant,
} from "./TemplatesGalleryExtras";

const SAMPLE_TEMPLATES: Template[] = STARTER_TEMPLATES.slice(0, 6);

describe("EmptyStateIllustration SVG safety and variants", () => {
  const variants: EmptyStateVariant[] = [
    "no-results",
    "no-drafts",
    "no-uploads",
  ];

  it("renders inline SVG with zero <script> or on*= event attributes for every variant", () => {
    for (const variant of variants) {
      const svgHtml = renderToStaticMarkup(
        createElement(EmptyStateArtwork, { variant })
      );
      expect(svgHtml).toContain("<svg");
      expect(svgHtml).toContain("</svg>");
      expect(svgHtml.toLowerCase()).not.toContain("<script");
      expect(/\son[a-z]+\s*=/i.test(svgHtml)).toBe(false);
    }
  });

  it("renders default copy and optional custom title, description, and action", () => {
    const noResults = renderToStaticMarkup(
      createElement(EmptyStateIllustration, { variant: "no-results" })
    );
    expect(noResults).toContain("No templates match");
    expect(noResults).toContain('data-empty-variant="no-results"');

    const custom = renderToStaticMarkup(
      createElement(EmptyStateIllustration, {
        variant: "no-uploads",
        title: "Drop a PNG here",
        description: "Nothing uploaded in this session.",
        action: createElement("button", { type: "button" }, "Upload image"),
      })
    );
    expect(custom).toContain("Drop a PNG here");
    expect(custom).toContain("Nothing uploaded in this session.");
    expect(custom).toContain("Upload image");
  });
});

describe("filterAndSearchTemplates", () => {
  it("returns all templates when query is blank and category is all", () => {
    const result = filterAndSearchTemplates(STARTER_TEMPLATES, "   ", "all");
    expect(result).toHaveLength(STARTER_TEMPLATES.length);
    expect(result).not.toBe(STARTER_TEMPLATES);
  });

  it("filters by category case-insensitively", () => {
    const comparisons = filterAndSearchTemplates(
      STARTER_TEMPLATES,
      "",
      "COMPARISON"
    );
    expect(comparisons.length).toBeGreaterThan(0);
    expect(comparisons.every((t) => t.category === "comparison")).toBe(true);
  });

  it("matches multi-token queries across name, description, and tags", () => {
    const results = filterAndSearchTemplates(
      STARTER_TEMPLATES,
      "buttons dilemma",
      "all"
    );
    expect(results.some((t) => t.id === "two-buttons")).toBe(true);
    expect(results.every((t) => t.id !== "classic-macro")).toBe(true);
  });

  it("returns an empty array when category and query conflict", () => {
    const results = filterAndSearchTemplates(
      STARTER_TEMPLATES,
      "two buttons",
      "classic"
    );
    expect(results).toEqual([]);
  });
});

describe("getTemplateSlotSummary", () => {
  it("summarizes multi-slot and single-slot templates accurately", () => {
    const multi = STARTER_TEMPLATES.find((t) => t.id === "two-buttons")!;
    const multiSummary = getTemplateSlotSummary(multi);
    expect(multiSummary.count).toBe(3);
    expect(multiSummary.label).toBe("3 text slots");
    expect(multiSummary.aspectRatio).toBe("1:1");
    expect(multiSummary.dimensions).toBe("1080×1080");
    expect(multiSummary.hasMultipleSlots).toBe(true);
    expect(multiSummary.slotIds).toEqual([
      "left-btn",
      "right-btn",
      "bottom-label",
    ]);

    const single = STARTER_TEMPLATES.find((t) => t.id === "hot-take-banner")!;
    const singleSummary = getTemplateSlotSummary(single);
    expect(singleSummary.count).toBe(1);
    expect(singleSummary.label).toBe("1 text slot");
    expect(singleSummary.hasMultipleSlots).toBe(false);
  });

  it("handles zero-layer templates and non-square aspect ratios", () => {
    const summary = getTemplateSlotSummary({
      width: 1080,
      height: 1350,
      defaultLayers: [],
    });
    expect(summary.count).toBe(0);
    expect(summary.label).toBe("No text slots");
    expect(summary.aspectRatio).toBe("4:5");
    expect(summary.dimensions).toBe("1080×1350");
    expect(summary.hasMultipleSlots).toBe(false);
  });
});

describe("CreatorProfileHeader SSR", () => {
  it("renders handle, bio, verified badge, stats, and collection cards", () => {
    const html = renderToStaticMarkup(
      createElement(CreatorProfileHeader, {
        handle: "unsolicited.lore.drops",
        displayName: "Lore Drops",
        bio: "Original templates and fast takes.",
        badge: "verified",
        stats: [
          { label: "Templates", value: 18 },
          { label: "Remixes", value: "2.4k" },
        ],
        collections: [
          {
            id: "c-1",
            title: "Friday Outages",
            itemCount: 7,
            description: "Calm coffee energy during deploys.",
          },
        ],
      })
    );
    expect(html).toContain("@unsolicited.lore.drops");
    expect(html).toContain("Lore Drops");
    expect(html).toContain("Original templates and fast takes.");
    expect(html).toContain("Verified");
    expect(html).toContain("Templates");
    expect(html).toContain("18");
    expect(html).toContain("2.4k");
    expect(html).toContain("Friday Outages");
    expect(html).toContain("Calm coffee energy during deploys.");
  });

  it("renders agent badge when badge is agent", () => {
    const html = renderToStaticMarkup(
      createElement(CreatorProfileHeader, {
        handle: "@mcp-bot",
        bio: "Automated caption drafts over MCP.",
        badge: "agent",
        stats: [{ label: "Drafts", value: 12 }],
      })
    );
    expect(html).toContain("Agent");
    expect(html).toContain("@mcp-bot");
  });
});

describe("HeroMemeWall SSR", () => {
  it("renders responsive wall with motion-reduce awareness and active spotlight", () => {
    const html = renderToStaticMarkup(
      createElement(HeroMemeWall, {
        templates: SAMPLE_TEMPLATES,
        activeIndex: 2,
      })
    );
    expect(html).toContain("Original Template Wall");
    expect(html).toContain("3 / 6");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain('data-active="true"');
    expect(html).toContain("Spotlight");
    for (const template of SAMPLE_TEMPLATES) {
      expect(html).toContain(template.name);
    }
  });

  it("returns empty markup when templates list is empty", () => {
    const html = renderToStaticMarkup(
      createElement(HeroMemeWall, { templates: [] })
    );
    expect(html).toBe("");
  });
});

describe("SpotlightGalleryCard SSR", () => {
  it("wraps template preview with SpotlightCard glow, slot summary, badge, and tags", () => {
    const template = STARTER_TEMPLATES[0];
    const html = renderToStaticMarkup(
      createElement(SpotlightGalleryCard, {
        template,
        badge: "Featured",
      })
    );
    expect(html).toContain("radial-gradient");
    expect(html).toContain(template.name);
    expect(html).toContain("Featured");
    expect(html).toContain("classic");
    expect(html).toContain("2 text slots");
    expect(html).toContain("1080×1080");
    expect(html).toContain(`#${template.tags[0]}`);
  });
});
