import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  IG_AVATAR_SRC,
  IG_BIO_DESTINATIONS,
  IG_BIO_TAGLINE,
  IG_CANONICAL_ORIGIN,
  IG_DEFAULT_UTM,
  IG_DISPLAY_NAME,
  IG_HANDLE,
  IG_HIGHLIGHT_CHIPS,
  IgLinkInBioPage,
  IgProfileBadge,
  auditIgBioCopy,
  buildIgUtmUrl,
} from "../src/components/IgLinkInBioPage";

const RESTRICTED_NAME_REGEX = /\b(humza|hum2a|turtwig|baseer)\b/i;

function stripHtmlAndUrls(markup: string): string {
  return markup
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("buildIgUtmUrl (PRJ-5308)", () => {
  it("appends default instagram bio UTM tags to root and nested paths", () => {
    const rootUrl = new URL(buildIgUtmUrl("/", { content: "studio-cta" }));
    expect(rootUrl.origin).toBe(IG_CANONICAL_ORIGIN);
    expect(rootUrl.pathname).toBe("/");
    expect(rootUrl.searchParams.get("utm_source")).toBe(IG_DEFAULT_UTM.source);
    expect(rootUrl.searchParams.get("utm_medium")).toBe(IG_DEFAULT_UTM.medium);
    expect(rootUrl.searchParams.get("utm_campaign")).toBe(IG_DEFAULT_UTM.campaign);
    expect(rootUrl.searchParams.get("utm_content")).toBe("studio-cta");
  });

  it("preserves existing query parameters and supports optional overrides", () => {
    const url = new URL(
      buildIgUtmUrl(
        "/?tab=editor&preset=ig-pack",
        {
          source: "instagram",
          medium: "story",
          campaign: "launch-week",
          content: "highlight-make",
          term: "4x5",
        },
        "https://meme.humza.website"
      )
    );
    expect(url.searchParams.get("tab")).toBe("editor");
    expect(url.searchParams.get("preset")).toBe("ig-pack");
    expect(url.searchParams.get("utm_source")).toBe("instagram");
    expect(url.searchParams.get("utm_medium")).toBe("story");
    expect(url.searchParams.get("utm_campaign")).toBe("launch-week");
    expect(url.searchParams.get("utm_content")).toBe("highlight-make");
    expect(url.searchParams.get("utm_term")).toBe("4x5");
  });
});

describe("auditIgBioCopy and personal-name guardrail", () => {
  it("keeps all default IG link-in-bio visible copy free of personal names", () => {
    const entries = [
      IG_HANDLE,
      IG_DISPLAY_NAME,
      IG_BIO_TAGLINE,
      ...IG_HIGHLIGHT_CHIPS.flatMap((chip) => [chip.label, chip.subtitle]),
      ...IG_BIO_DESTINATIONS.flatMap((dest) => [
        dest.label,
        dest.description,
        dest.badge ?? "",
      ]),
    ];

    const audit = auditIgBioCopy(entries);
    expect(audit.ok).toBe(true);
    expect(audit.flaggedTerms).toEqual([]);
    expect(audit.checkedCount).toBe(entries.length);
  });

  it("flags restricted personal tokens when present", () => {
    const audit = auditIgBioCopy(["Made by humza", "Follow hum2a"]);
    expect(audit.ok).toBe(false);
    expect(audit.flaggedTerms).toContain("humza");
    expect(audit.flaggedTerms).toContain("hum2a");
  });

  it("keeps IG_BIO_TAGLINE strictly within Instagram 150-character bio limit", () => {
    expect(IG_BIO_TAGLINE.length).toBeGreaterThan(0);
    expect(IG_BIO_TAGLINE.length).toBeLessThanOrEqual(150);
  });
});

describe("IgProfileBadge & IgLinkInBioPage SSR (PRJ-5308)", () => {
  it("renders the original profile badge with avatar SVG and zero personal names", () => {
    const html = renderToStaticMarkup(createElement(IgProfileBadge));
    expect(html).toContain(IG_AVATAR_SRC);
    expect(html).toContain('data-ig-badge="original"');
    expect(html).toContain(IG_DISPLAY_NAME);
    expect(html).toContain(IG_HANDLE);
    expect(RESTRICTED_NAME_REGEX.test(stripHtmlAndUrls(html))).toBe(false);
  });

  it("renders all UTM-tagged destinations, unique utm_content values, and highlights", () => {
    const html = renderToStaticMarkup(createElement(IgLinkInBioPage));
    expect(html).toContain('data-ig-link-in-bio=""');
    expect(html).toContain(IG_DISPLAY_NAME);
    expect(html).toContain(IG_HANDLE);
    expect(html).toContain("utm_source=instagram");
    expect(html).toContain("utm_medium=bio");
    expect(html).toContain("utm_campaign=ig-link-in-bio");

    const utmContents = new Set<string>();
    for (const dest of IG_BIO_DESTINATIONS) {
      expect(html).toContain(`data-destination-id="${dest.id}"`);
      expect(html).toContain(`utm_content=${dest.utmContent}`);
      utmContents.add(dest.utmContent);
    }
    expect(utmContents.size).toBe(IG_BIO_DESTINATIONS.length);

    for (const label of ["Start Here", "Best Drops", "Series", "Make Your Own"]) {
      expect(html).toContain(label);
    }

    expect(RESTRICTED_NAME_REGEX.test(stripHtmlAndUrls(html))).toBe(false);
  });

  it("supports hiding highlights and marks external destinations safely", () => {
    const html = renderToStaticMarkup(
      createElement(IgLinkInBioPage, {
        showHighlights: false,
        destinations: [
          {
            id: "ext-docs",
            label: "External Guide",
            description: "Read the open docs.",
            path: "https://example.com/guide",
            utmContent: "ext-guide",
            external: true,
          },
        ],
      })
    );
    expect(html).not.toContain('aria-label="Story highlights preview"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("utm_content=ext-guide");
  });
});

describe("ig-avatar.svg & launch playbook assets (PRJ-5300–5309)", () => {
  const currentDir = dirname(fileURLToPath(import.meta.url));

  it("keeps public/ig-avatar.svg square, safe, original, and free of personal names", () => {
    const svgPath = resolve(currentDir, "../public/ig-avatar.svg");
    const svg = readFileSync(svgPath, "utf8");

    expect(svg).toContain('viewBox="0 0 1080 1080"');
    expect(svg).toContain("<title");
    expect(svg).toContain("<desc");
    expect(svg.toLowerCase()).not.toContain("<script");
    expect(svg.toLowerCase()).not.toContain("<image");
    expect(/\son[a-z]+\s*=/i.test(svg)).toBe(false);
    expect(RESTRICTED_NAME_REGEX.test(svg)).toBe(false);
  });

  it("documents PRJ-5300–5305 & PRJ-5309 with verified bio length <= 150 chars", () => {
    const docPath = resolve(
      currentDir,
      "../../../docs/ig/ACCOUNT_SETUP_AND_LAUNCH_PLAYBOOK.md"
    );
    const doc = readFileSync(docPath, "utf8");

    for (const ticket of [
      "PRJ-5300",
      "PRJ-5301",
      "PRJ-5302",
      "PRJ-5303",
      "PRJ-5304",
      "PRJ-5305",
      "PRJ-5309",
    ]) {
      expect(doc).toContain(ticket);
    }

    for (const highlight of ["Start Here", "Best Drops", "Series", "Make Your Own"]) {
      expect(doc).toContain(highlight);
    }

    const bioMatch = doc.match(/### Recommended Profile Bio[^\r\n]*\r?\n\r?\n```text\r?\n([\s\S]*?)\r?\n```/);
    expect(bioMatch).not.toBeNull();
    const bioText = bioMatch![1];
    expect(bioText.length).toBeLessThanOrEqual(150);
    expect(RESTRICTED_NAME_REGEX.test(bioText)).toBe(false);
  });
});
