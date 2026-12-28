import { describe, expect, it } from "vitest";
import { CreatePostRequestSchema, buildPostSvg, buildPostCaption, fitHeadline, resolveHeadline, collectImageLayers } from "./viral-news";
import { getTemplateById } from "./templates";

describe("viral-news pipeline", () => {
  it("registers viral-news 1080x1350 and youtube-thumbnail 1280x720 templates", () => {
    expect(getTemplateById("viral-news")).toMatchObject({ width: 1080, height: 1350 });
    expect(getTemplateById("youtube-thumbnail")).toMatchObject({ width: 1280, height: 720 });
  });

  it("resolves headline from BiasLens brief and collects brief image as background", () => {
    const req = CreatePostRequestSchema.parse({
      brief: { headline: "City *bans* Mondays", summary: "s", sourceName: "Guardian", imageUrl: "https://example.com/a.jpg" },
    });
    expect(resolveHeadline(req)).toContain("bans");
    expect(collectImageLayers(req)[0].role).toBe("background");
    const { caption, altText } = buildPostCaption(req);
    expect(caption).toContain("Source: Guardian");
    expect(altText).toContain("City bans Mondays");
  });

  it("accepts verbatim BiasLens brief (source object + excerpt)", () => {
    const req = CreatePostRequestSchema.parse({
      brief: {
        headline: "London has had biggest exodus of residents among global capitals, says OECD",
        excerpt: "OECD data shows London lost more residents than any other global capital.",
        source: { sourceId: "the-guardian", name: "The Guardian", url: "https://theguardian.com/x" },
        risk: { score: 10 },
      },
    });
    const { caption } = buildPostCaption(req);
    expect(caption).toContain("Source: The Guardian");
    expect(caption).toContain("OECD data");
  });

  it("builds SVG with scrim, tag, accent words, footer and image layers", () => {
    const req = CreatePostRequestSchema.parse({
      headline: "Londoners are *fleeing* the capital",
      imageLayers: [
        { url: "https://example.com/bg.jpg", role: "background" },
        { url: "https://example.com/in.jpg", role: "inset" },
      ],
    });
    const svg = buildPostSvg(req, new Map([[0, "data:image/jpeg;base64,AAA"], [1, "data:image/jpeg;base64,BBB"]]));
    expect(svg).toContain('width="1080" height="1350"');
    expect(svg).toContain("VIRAL");
    expect(svg).toContain('fill="#a3e635"');
    expect(svg).toContain("FOLLOW FOR MORE");
    expect(svg).toContain("clip-path");
    expect(svg).not.toContain("*fleeing*");
  });

  it("autofits long headlines into max lines", () => {
    const { fontSize, lines } = fitHeadline("This is an extremely long headline that keeps going and going and going and going forever and ever amen", 984, 5, 104);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(fontSize).toBeLessThan(104);
  });

  it("thumbnail svg is 1280x720", () => {
    const req = CreatePostRequestSchema.parse({ format: "youtube-thumbnail", headline: "I *quit* everything", footer: "WATCH NOW" });
    expect(buildPostSvg(req, new Map())).toContain('width="1280" height="720"');
  });
});

describe("pretty formats", () => {
  const cases: any[] = [
    { format: "approve-reject", rejectText: "Selling the *best* player in January", approveText: "Keeping him and winning the league instead" },
    { format: "two-buttons", headline: "PICK *ONE*", leftText: "Name the hippo something normal", rightText: "Name it after the group chat", subheadline: "THE ZOO, SWEATING" },
    { format: "breaking-news", headline: "40-year-old fire truck *still* saves the day", subheadline: "DEVELOPING STORY" },
    { format: "classic-macro", topText: "WHEN THE TEMPLATE", bottomText: "FINALLY LOOKS *GOOD*" },
    { format: "hot-take-banner", headline: "A well-timed PNG beats a strategy deck" },
    { format: "side-by-side", leftText: "Quick CSS tweak", rightText: "Rewriting the whole layout" },
  ];
  for (const c of cases) {
    it(`${c.format} renders 1080x1350 Anton svg with image slots`, () => {
      const req = CreatePostRequestSchema.parse({ ...c, backgroundImageUrl: "https://example.com/bg.jpg", subjectImageUrl: "https://example.com/s.jpg" });
      const svg = buildPostSvg(req, new Map([[0, "data:image/jpeg;base64,AAA"], [1, "data:image/jpeg;base64,BBB"]]));
      expect(svg).toContain('width="1080" height="1350"');
      expect(svg).toContain("Anton");
      expect(svg).toContain("<image");
      expect(svg).not.toContain("*");
    });
  }
  it("two-buttons long labels autofit (small font, no overlap by construction)", () => {
    const req = CreatePostRequestSchema.parse({ format: "two-buttons", leftText: "An extremely long button label that would previously overlap everything", rightText: "Another very long label with many many words in it yes" });
    const svg = buildPostSvg(req, new Map());
    const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map(m => Number(m[1]));
    expect(Math.min(...sizes)).toBeLessThan(56);
  });
});
