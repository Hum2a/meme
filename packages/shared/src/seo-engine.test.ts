import { describe, expect, it } from "vitest";
import {
  buildAllCategoryHubs,
  buildAllTemplateLandingSeo,
  buildBreadcrumbs,
  buildCategoryHub,
  buildDefaultSitemapBundle,
  buildFaqPageJsonLd,
  buildHowToJsonLd,
  buildHreflangAlternates,
  buildImageObjectJsonLd,
  buildInternalLinkGraph,
  buildMemePageSeo,
  buildOpenGraphAndTwitterTags,
  buildTemplateLandingSeo,
  buildTopicHub,
  buildWebSiteSearchActionJsonLd,
  buildBreadcrumbListJsonLd,
  DEFAULT_SEO_ORIGIN,
  evaluateProgrammaticSeoQuality,
  generateImageSitemapXml,
  generateLocaleSitemapXml,
  generateRobotsTxt,
  generateSitemapIndexXml,
  generateXmlSitemap,
  getRelatedTemplates,
  isCanonicalMatch,
  normalizeCanonicalUrl,
  renderHreflangLinksHtml,
  renderJsonLdScriptTag,
  SEO_SUPPORTED_LOCALES,
  serializeJsonLd,
} from "./seo-engine";
import { ALL_TEMPLATES } from "./templates";

describe("normalizeCanonicalUrl & isCanonicalMatch", () => {
  it("normalizes scheme, host, default port, duplicate slashes, trailing slash, hash, and tracking params", () => {
    const raw =
      "http://MEME.Humza.Website:80//templates//classic-macro/?utm_source=x&fbclid=abc&z=2&a=1&ref=friend#section";
    expect(normalizeCanonicalUrl(raw)).toBe(
      "https://meme.humza.website/templates/classic-macro?a=1&z=2",
    );
  });

  it("strips :443 on https and preserves root slash", () => {
    expect(normalizeCanonicalUrl("https://meme.humza.website:443///?gclid=99")).toBe(
      "https://meme.humza.website/",
    );
  });

  it("supports trailingSlash=always, allowedParams, stripAllParams, and lowercasePath", () => {
    expect(
      normalizeCanonicalUrl("https://meme.humza.website/Templates/Classic?page=2&foo=bar", {
        trailingSlash: "always",
        allowedParams: ["page"],
        lowercasePath: true,
      }),
    ).toBe("https://meme.humza.website/templates/classic/?page=2");

    expect(
      normalizeCanonicalUrl("https://meme.humza.website/templates/classic?page=2&sort=new", {
        stripAllParams: true,
      }),
    ).toBe("https://meme.humza.website/templates/classic");
  });

  it("rejects unsafe or malformed URLs", () => {
    expect(() => normalizeCanonicalUrl("javascript:alert(1)")).toThrow();
    expect(() => normalizeCanonicalUrl("data:text/html,hi")).toThrow();
    expect(() => normalizeCanonicalUrl("not-a-url")).toThrow();
  });

  it("checks canonical match cleanly and returns false on invalid inputs", () => {
    expect(
      isCanonicalMatch(
        "http://meme.humza.website/templates/classic-macro/?utm_medium=social",
        "https://meme.humza.website/templates/classic-macro",
      ),
    ).toBe(true);
    expect(
      isCanonicalMatch(
        "https://meme.humza.website/templates/two-buttons",
        "https://meme.humza.website/templates/classic-macro",
      ),
    ).toBe(false);
    expect(isCanonicalMatch("javascript:void(0)", DEFAULT_SEO_ORIGIN)).toBe(false);
  });
});

describe("buildOpenGraphAndTwitterTags", () => {
  it("emits complete OG and Twitter large-image tags and escapes XSS payloads", () => {
    const bundle = buildOpenGraphAndTwitterTags({
      type: "article",
      title: `Meme <script>"alert"</script> & Fun`,
      description: `Top caption with 'quotes' & <img src=x>`,
      canonicalUrl: "https://meme.humza.website/m/test-123?utm_source=ig",
      imageUrl: "https://meme.humza.website/cdn/memes/test-123.png",
      imageAlt: `Alt "text" <tag>`,
      imageWidth: 1080,
      imageHeight: 1350,
      imageType: "image/png",
      locale: "en",
      alternateLocales: ["es", "pt-BR", "en"],
      twitterSite: "@meme_site",
      twitterCreator: "@creator",
    });

    const props = Object.fromEntries(
      bundle.tags.filter((t) => t.property && t.property !== "og:locale:alternate").map((t) => [t.property!, t.content]),
    );
    const names = Object.fromEntries(
      bundle.tags.filter((t) => t.name).map((t) => [t.name!, t.content]),
    );

    expect(props["og:type"]).toBe("article");
    expect(props["og:url"]).toBe("https://meme.humza.website/m/test-123");
    expect(props["og:image:secure_url"]).toBe("https://meme.humza.website/cdn/memes/test-123.png");
    expect(props["og:image:width"]).toBe("1080");
    expect(props["og:image:height"]).toBe("1350");
    expect(props["og:image:type"]).toBe("image/png");
    expect(props["og:locale"]).toBe("en_US");

    const altLocales = bundle.tags
      .filter((t) => t.property === "og:locale:alternate")
      .map((t) => t.content);
    expect(altLocales).toEqual(["es_ES", "pt_BR"]);

    expect(names["twitter:card"]).toBe("summary_large_image");
    expect(names["twitter:site"]).toBe("@meme_site");
    expect(names["twitter:creator"]).toBe("@creator");

    expect(bundle.html).not.toContain("<script>");
    expect(bundle.html).toContain("&lt;script&gt;&quot;alert&quot;&lt;/script&gt; &amp; Fun");
    expect(bundle.html).toContain("&#39;quotes&#39;");
  });

  it("defaults twitter:card to summary when no image is supplied", () => {
    const bundle = buildOpenGraphAndTwitterTags({
      title: "Text Only Page",
      description: "No image attached to this page.",
      canonicalUrl: "https://meme.humza.website/about",
    });
    const card = bundle.tags.find((t) => t.name === "twitter:card");
    expect(card?.content).toBe("summary");
    expect(bundle.tags.find((t) => t.property === "og:image")).toBeUndefined();
  });
});

describe("buildHreflangAlternates", () => {
  it("builds unprefixed default locale alternates plus x-default", () => {
    const alternates = buildHreflangAlternates({
      path: "/templates/classic-macro/",
    });
    expect(alternates).toHaveLength(SEO_SUPPORTED_LOCALES.length + 1);
    expect(alternates.find((a) => a.hreflang === "en")?.href).toBe(
      "https://meme.humza.website/templates/classic-macro",
    );
    expect(alternates.find((a) => a.hreflang === "es")?.href).toBe(
      "https://meme.humza.website/es/templates/classic-macro",
    );
    expect(alternates.find((a) => a.hreflang === "pt-BR")?.href).toBe(
      "https://meme.humza.website/pt-br/templates/classic-macro",
    );
    expect(alternates.find((a) => a.hreflang === "x-default")?.href).toBe(
      "https://meme.humza.website/templates/classic-macro",
    );

    const html = renderHreflangLinksHtml(alternates);
    expect(html).toContain('hreflang="x-default"');
    expect(html).toContain('hreflang="ur"');
  });

  it("supports prefixDefaultLocale for root path", () => {
    const alternates = buildHreflangAlternates({
      path: "/",
      locales: ["en", "ar"],
      prefixDefaultLocale: true,
    });
    expect(alternates).toEqual([
      { hreflang: "en", href: "https://meme.humza.website/en" },
      { hreflang: "ar", href: "https://meme.humza.website/ar" },
      { hreflang: "x-default", href: "https://meme.humza.website/en" },
    ]);
  });
});

describe("JSON-LD builders & XSS-safe serialization", () => {
  it("builds valid ImageObject, FAQPage, HowTo, BreadcrumbList, and WebSite SearchAction", () => {
    const imageLd = buildImageObjectJsonLd({
      url: "https://meme.humza.website/templates/classic-macro",
      contentUrl: "https://meme.humza.website/cdn/templates/classic-macro.png",
      name: "Classic Image Macro",
      width: 1080,
      height: 1080,
      encodingFormat: "image/png",
      datePublished: "2026-01-15T12:00:00Z",
      creatorName: "meme.humza.website",
    });
    expect(imageLd["@type"]).toBe("ImageObject");
    expect(imageLd.width).toBe(1080);
    expect(imageLd.datePublished).toBe("2026-01-15T12:00:00.000Z");

    const faqLd = buildFaqPageJsonLd([
      { question: "Is it free?", answer: "Yes, zero watermark." },
      { question: "   ", answer: "Ignored empty question." },
    ]);
    expect(faqLd["@type"]).toBe("FAQPage");
    expect((faqLd.mainEntity as unknown[]).length).toBe(1);

    const howToLd = buildHowToJsonLd({
      name: "Make a meme",
      description: "Quick guide",
      totalTime: "PT1M",
      estimatedCost: { currency: "USD", value: "0" },
      steps: [
        { name: "Pick template", text: "Choose one." },
        { name: "Export", text: "Download PNG." },
      ],
    });
    expect(howToLd["@type"]).toBe("HowTo");
    expect((howToLd.step as Array<{ position: number }>)[1].position).toBe(2);

    const crumbs = buildBreadcrumbs([
      { name: "Home", path: "/" },
      { name: "Templates", path: "/templates" },
    ]);
    const crumbLd = buildBreadcrumbListJsonLd(crumbs);
    expect(crumbLd["@type"]).toBe("BreadcrumbList");
    expect((crumbLd.itemListElement as Array<{ position: number }>)[0].position).toBe(1);

    const websiteLd = buildWebSiteSearchActionJsonLd();
    expect(websiteLd["@type"]).toBe("WebSite");
    expect(
      (websiteLd.potentialAction as { target: { urlTemplate: string } }).target.urlTemplate,
    ).toContain("{search_term_string}");
  });

  it("prevents </script> breakout inside JSON-LD script tags", () => {
    const raw = { "@context": "https://schema.org", name: "</script><script>alert(1)&x" };
    const serialized = serializeJsonLd(raw);
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script\\u003e");
    expect(serialized).toContain("\\u0026x");
    const parsed = JSON.parse(serialized);
    expect(parsed.name).toBe("</script><script>alert(1)&x");
    expect(renderJsonLdScriptTag(raw)).toMatch(
      /^<script type="application\/ld\+json">.*<\/script>$/,
    );
  });
});

describe("buildAllTemplateLandingSeo (all 58 templates)", () => {
  it("generates unique title, description, h1, canonical, imageUrl, and valid structured data for all 58 templates", () => {
    expect(ALL_TEMPLATES).toHaveLength(58);
    const seos = buildAllTemplateLandingSeo(ALL_TEMPLATES);
    expect(seos).toHaveLength(58);

    const titles = new Set<string>();
    const descriptions = new Set<string>();
    const h1s = new Set<string>();
    const canonicals = new Set<string>();

    for (const seo of seos) {
      expect(seo.robots).toBe("index, follow");
      expect(titles.has(seo.title)).toBe(false);
      expect(descriptions.has(seo.metaDescription)).toBe(false);
      expect(h1s.has(seo.h1)).toBe(false);
      expect(canonicals.has(seo.canonicalUrl)).toBe(false);

      titles.add(seo.title);
      descriptions.add(seo.metaDescription);
      h1s.add(seo.h1);
      canonicals.add(seo.canonicalUrl);

      expect(seo.faqs.length).toBeGreaterThanOrEqual(4);
      expect(seo.howTo.steps.length).toBe(4);
      expect(seo.breadcrumbs.length).toBe(4);
      expect(seo.relatedTemplateSlugs.length).toBeGreaterThan(0);
      expect(seo.relatedTemplateSlugs).not.toContain(seo.slug);
      expect(seo.hreflang.some((a) => a.hreflang === "x-default")).toBe(true);
      expect(seo.jsonLd.imageObject["@type"]).toBe("ImageObject");
      expect(seo.jsonLd.faqPage["@type"]).toBe("FAQPage");
      expect(seo.jsonLd.howTo["@type"]).toBe("HowTo");
      expect(seo.jsonLd.breadcrumbList["@type"]).toBe("BreadcrumbList");
      expect(seo.headHtml).toContain('<link rel="canonical"');
      expect(seo.headHtml).toContain('type="application/ld+json"');
    }
  });

  it("produces deterministic template SEO for a single template", () => {
    const seo = buildTemplateLandingSeo(ALL_TEMPLATES[0]);
    expect(seo.slug).toBe(ALL_TEMPLATES[0].slug);
    expect(seo.canonicalUrl).toBe(`${DEFAULT_SEO_ORIGIN}/templates/${ALL_TEMPLATES[0].slug}`);
  });
});

describe("buildMemePageSeo (SSR meta, canonical & noindex rules)", () => {
  it("marks public approved meme with quality caption as indexable", () => {
    const seo = buildMemePageSeo({
      slug: "deploy-win-42",
      caption: "When the Cloudflare Worker deploy passes every smoke check on attempt one.",
      templateSlug: "classic-macro",
      templateName: "Classic Image Macro",
      width: 1080,
      height: 1080,
      moderationState: "approved",
      isPublic: true,
    });

    expect(seo.indexable).toBe(true);
    expect(seo.robots).toBe("index, follow");
    expect(seo.noindexReasons).toEqual([]);
    expect(seo.canonicalUrl).toBe("https://meme.humza.website/m/deploy-win-42");
    expect(seo.imageUrl).toBe("https://meme.humza.website/cdn/memes/deploy-win-42.png");
    expect(seo.breadcrumbs).toHaveLength(4);
    expect(seo.jsonLd.imageObject["@type"]).toBe("ImageObject");
  });

  it("applies noindex, nofollow for removed, flagged, private, and unlisted memes", () => {
    for (const state of ["removed", "flagged", "private"] as const) {
      const seo = buildMemePageSeo({
        slug: `meme-${state}`,
        caption: "A sufficiently long caption for testing moderation state.",
        moderationState: state,
      });
      expect(seo.indexable).toBe(false);
      expect(seo.robots).toBe("noindex, nofollow");
    }

    const unlisted = buildMemePageSeo({
      slug: "meme-unlisted",
      caption: "A sufficiently long caption for testing unlisted state.",
      isUnlisted: true,
    });
    expect(unlisted.indexable).toBe(false);
    expect(unlisted.robots).toBe("noindex, nofollow");
    expect(unlisted.noindexReasons).toContain("unlisted_meme");
  });

  it("applies noindex, follow for embeds, pending moderation, thin metadata, ephemeral, and duplicate canonicals", () => {
    const embed = buildMemePageSeo({
      slug: "meme-embed",
      caption: "Valid caption text for an embedded meme card.",
      isEmbed: true,
    });
    expect(embed.robots).toBe("noindex, follow");
    expect(embed.noindexReasons).toContain("embed_view");

    const pending = buildMemePageSeo({
      slug: "meme-pending",
      caption: "Valid caption text awaiting moderation review.",
      moderationState: "pending",
    });
    expect(pending.robots).toBe("noindex, follow");
    expect(pending.noindexReasons).toContain("pending_moderation");

    const thin = buildMemePageSeo({ slug: "meme-thin", caption: "hi" });
    expect(thin.robots).toBe("noindex, follow");
    expect(thin.noindexReasons).toContain("thin_metadata");

    const dup = buildMemePageSeo({
      slug: "meme-copy",
      canonicalSlug: "meme-original",
      caption: "Valid caption text on a duplicate meme page.",
    });
    expect(dup.canonicalUrl).toBe("https://meme.humza.website/m/meme-original");
    expect(dup.robots).toBe("noindex, follow");
    expect(dup.noindexReasons).toContain("duplicate_canonical_override");
  });
});

describe("Category hubs, topic hubs, related templates & internal link graph", () => {
  it("builds all 5 category hubs covering all 58 templates and passing quality gate", () => {
    const hubs = buildAllCategoryHubs(ALL_TEMPLATES);
    expect(hubs).toHaveLength(5);
    const total = hubs.reduce((sum, hub) => sum + hub.templateCount, 0);
    expect(total).toBe(58);

    for (const hub of hubs) {
      expect(hub.qualityGate.indexable).toBe(true);
      expect(hub.qualityGate.includeInSitemap).toBe(true);
      expect(hub.topTags.length).toBeGreaterThan(0);
      expect(hub.hreflang.some((a) => a.hreflang === "x-default")).toBe(true);
    }

    const fallback = buildCategoryHub("custom-edge-category", []);
    expect(fallback.category).toBe("custom-edge-category");
    expect(fallback.qualityGate.indexable).toBe(false);
  });

  it("gates thin tag-based topic hubs out of indexing", () => {
    const strongTopic = buildTopicHub("original", ALL_TEMPLATES);
    expect(strongTopic).not.toBeNull();
    expect(strongTopic!.templateCount).toBeGreaterThanOrEqual(2);

    const singleTemplate = [ALL_TEMPLATES.find((t) => t.slug === "classic-macro")!];
    const thinTopic = buildTopicHub("byo-friendly", singleTemplate);
    expect(thinTopic).not.toBeNull();
    expect(thinTopic!.qualityGate.indexable).toBe(false);
    expect(thinTopic!.qualityGate.includeInSitemap).toBe(false);
    expect(thinTopic!.qualityGate.reasons.some((r) => r.startsWith("insufficient_templates"))).toBe(true);
    expect(buildTopicHub("does-not-exist", ALL_TEMPLATES)).toBeNull();
  });

  it("scores related templates deterministically and leaves zero orphan templates", () => {
    const tpl = ALL_TEMPLATES.find((t) => t.slug === "classic-macro")!;
    const related = getRelatedTemplates(tpl, ALL_TEMPLATES, 5);
    expect(related).toHaveLength(5);
    expect(related.every((r) => r.slug !== tpl.slug)).toBe(true);

    const graph = buildInternalLinkGraph(ALL_TEMPLATES);
    expect(graph.orphanTemplateUrls).toEqual([]);
    expect(graph.nodeCount).toBeGreaterThanOrEqual(58 + 5 + 2);
    expect(graph.edgeCount).toBeGreaterThan(58 * 4);
  });
});

describe("evaluateProgrammaticSeoQuality", () => {
  it("approves substantive unique pages and blocks thin AI-generated pages", () => {
    const good = evaluateProgrammaticSeoQuality({
      path: "/templates/category/classic",
      title: "Classic Meme Templates (18) | meme.humza.website",
      description:
        "Timeless top-bottom image macros, reaction frames, and versatile layouts built for fast captioning with zero watermarks.",
      wordCount: 320,
      uniqueContentRatio: 0.85,
      templateCount: 18,
      hasStructuredData: true,
      hasUniqueH1: true,
      faqCount: 3,
    });
    expect(good.indexable).toBe(true);
    expect(good.includeInSitemap).toBe(true);
    expect(good.robots).toBe("index, follow");
    expect(good.score).toBe(100);

    const thinAi = evaluateProgrammaticSeoQuality({
      path: "/topics/ai-generated-thin-page",
      title: "Short",
      description: "Tiny desc.",
      wordCount: 180,
      uniqueContentRatio: 0.65,
      isAiGenerated: true,
      templateCount: 1,
      hasStructuredData: false,
      hasUniqueH1: false,
    });
    expect(thinAi.indexable).toBe(false);
    expect(thinAi.includeInSitemap).toBe(false);
    expect(thinAi.robots).toBe("noindex, follow");
    expect(thinAi.reasons).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^thin_ai_content:/),
        expect.stringMatching(/^low_ai_uniqueness:/),
        expect.stringMatching(/^title_too_short:/),
        expect.stringMatching(/^description_too_short:/),
        expect.stringMatching(/^insufficient_templates:/),
        "missing_unique_h1",
        "missing_structured_data",
      ]),
    );
  });

  it("blocks duplicate pages", () => {
    const dup = evaluateProgrammaticSeoQuality({
      path: "/topics/alias-page",
      title: "Alias Classic Meme Templates | meme.humza.website",
      description:
        "Timeless top-bottom image macros, reaction frames, and versatile layouts built for fast captioning with zero watermarks.",
      wordCount: 300,
      uniqueContentRatio: 0.9,
      duplicateOfPath: "/templates/category/classic",
    });
    expect(dup.indexable).toBe(false);
    expect(dup.reasons).toContain("duplicate_of:/templates/category/classic");
  });
});

describe("XML sitemaps, image sitemap, locale sitemap & robots.txt", () => {
  it("escapes XML special characters and invalid control characters in all sitemap generators", () => {
    const xml = generateXmlSitemap([
      {
        loc: "https://meme.humza.website/templates/test?a=1&b=2",
        lastmod: "2026-06-01T00:00:00Z",
        changefreq: "weekly",
        priority: 1.5,
      },
    ]);
    expect(xml).toContain("?a=1&amp;b=2");
    expect(xml).toContain("<priority>1.0</priority>");
    expect(xml).toContain("<lastmod>2026-06-01T00:00:00.000Z</lastmod>");

    const imgXml = generateImageSitemapXml([
      {
        loc: "https://meme.humza.website/templates/classic-macro",
        images: [
          {
            loc: "https://meme.humza.website/cdn/templates/classic-macro.png",
            title: `Classic <Macro> & "Template"\u0000`,
            caption: `Caption 'with' special & chars`,
            license: "https://meme.humza.website/legal/licenses",
          },
        ],
      },
    ]);
    expect(imgXml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(imgXml).toContain("Classic &lt;Macro&gt; &amp; &quot;Template&quot;");
    expect(imgXml).not.toContain("\u0000");

    const localeXml = generateLocaleSitemapXml(["/templates/classic-macro"], {
      locales: ["en", "es"],
    });
    expect(localeXml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(localeXml).toContain('hreflang="en"');
    expect(localeXml).toContain('hreflang="es"');
    expect(localeXml).toContain('hreflang="x-default"');

    const indexXml = generateSitemapIndexXml([
      { loc: "https://meme.humza.website/sitemap-pages.xml", lastmod: "2026-06-01" },
    ]);
    expect(indexXml).toContain("<sitemapindex");
    expect(indexXml).toContain("https://meme.humza.website/sitemap-pages.xml");
  });

  it("generates production robots.txt and full default bundle across all 58 templates", () => {
    const robots = generateRobotsTxt({ crawlDelay: 1 });
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /api/v1/openapi.json");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /admin/");
    expect(robots).toContain("Crawl-delay: 1");
    expect(robots).toContain("Sitemap: https://meme.humza.website/sitemap.xml");
    expect(robots).toContain("Sitemap: https://meme.humza.website/sitemap-images.xml");
    expect(robots).toContain("Sitemap: https://meme.humza.website/sitemap-locales.xml");

    const bundle = buildDefaultSitemapBundle({ lastModified: "2026-06-01T00:00:00Z" });
    expect(bundle.includedTemplateCount).toBe(58);
    expect(bundle.includedHubCount).toBe(5);
    expect(bundle.pagesSitemapXml).toContain("/templates/classic-macro");
    expect(bundle.pagesSitemapXml).toContain("/templates/category/classic");
    expect(bundle.imageSitemapXml).toContain("/cdn/templates/classic-macro.png");
    expect(bundle.localeSitemapXml).toContain("/es/templates/classic-macro");
    expect(bundle.localeSitemapXml).toContain("/ur/templates/classic-macro");
    expect(bundle.sitemapIndexXml).toContain("sitemap-pages.xml");
    expect(bundle.sitemapIndexXml).toContain("sitemap-images.xml");
    expect(bundle.sitemapIndexXml).toContain("sitemap-locales.xml");
  });
});
