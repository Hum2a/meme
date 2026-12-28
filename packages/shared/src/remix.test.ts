import { describe, expect, it } from "vitest";
import {
  ANONYMOUS_CREATOR,
  compareMemeDocuments,
  forkMemeForRemix,
  formatRemixCredit,
  type RemixLineage,
} from "./remix";
import { SCHEMA_VERSION, type MemeDocument } from "./schemas";

function makeBaseDoc(overrides: Partial<MemeDocument> = {}): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "meme-original-1",
    templateId: "tpl-two-panel",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "top",
        text: "ORIGINAL TOP",
        x: 0.5,
        y: 0.12,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
        gradientStops: ["#6366f1", "#ec4899"],
      },
      {
        id: "bottom",
        text: "ORIGINAL BOTTOM",
        x: 0.5,
        y: 0.88,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
    imageCrop: { x: 0, y: 0, w: 1, h: 1 },
    captionMode: "short",
    captionText: "Original caption",
    createdBy: "human",
    ...overrides,
  };
}

describe("@meme/shared remix — forkMemeForRemix", () => {
  it("deep-clones the source document without mutating it and attaches depth-1 lineage", () => {
    const source = makeBaseDoc();
    const forked = forkMemeForRemix(source, {
      newId: "meme-remix-1",
      sourceSlug: "original-meme",
      originalCreator: "Studio A",
      nowIso: "2026-12-28T17:00:00.000Z",
    });

    expect(forked.id).toBe("meme-remix-1");
    expect(forked.lineage).toEqual({
      parentSlug: "original-meme",
      rootSlug: "original-meme",
      originalCreator: "Studio A",
      depth: 1,
      forkedAt: "2026-12-28T17:00:00.000Z",
    });

    // Mutate nested structures on the fork and verify source stays untouched
    forked.layers[0].text = "REMIXED TOP";
    forked.layers[0].gradientStops?.push("#22c55e");
    if (forked.imageCrop) {
      forked.imageCrop.w = 0.5;
    }

    expect(source.id).toBe("meme-original-1");
    expect(source.layers[0].text).toBe("ORIGINAL TOP");
    expect(source.layers[0].gradientStops).toEqual(["#6366f1", "#ec4899"]);
    expect(source.imageCrop?.w).toBe(1);
    expect("lineage" in source).toBe(false);
  });

  it("clears id when newId is omitted and defaults creator to anonymous", () => {
    const source = makeBaseDoc();
    const forked = forkMemeForRemix(source, {
      sourceSlug: "anon-source",
      nowIso: "2026-12-28T17:05:00.000Z",
    });

    expect(forked.id).toBeUndefined();
    expect(forked.lineage.originalCreator).toBe(ANONYMOUS_CREATOR);
    expect(forked.lineage.depth).toBe(1);
    expect(source.id).toBe("meme-original-1");
  });

  it("increments depth and preserves rootSlug and originalCreator across multi-hop forks", () => {
    const root = makeBaseDoc();
    const hop1 = forkMemeForRemix(root, {
      newId: "hop-1",
      sourceSlug: "root-slug",
      originalCreator: "Creator One",
      nowIso: "2026-12-28T17:01:00.000Z",
    });
    const hop2 = forkMemeForRemix(hop1, {
      newId: "hop-2",
      sourceSlug: "hop-1-slug",
      nowIso: "2026-12-28T17:02:00.000Z",
    });
    const hop3 = forkMemeForRemix(hop2, {
      newId: "hop-3",
      sourceSlug: "hop-2-slug",
      nowIso: "2026-12-28T17:03:00.000Z",
    });

    expect(hop1.lineage.depth).toBe(1);
    expect(hop1.lineage.parentSlug).toBe("root-slug");
    expect(hop1.lineage.rootSlug).toBe("root-slug");

    expect(hop2.lineage.depth).toBe(2);
    expect(hop2.lineage.parentSlug).toBe("hop-1-slug");
    expect(hop2.lineage.rootSlug).toBe("root-slug");
    expect(hop2.lineage.originalCreator).toBe("Creator One");

    expect(hop3.lineage.depth).toBe(3);
    expect(hop3.lineage.parentSlug).toBe("hop-2-slug");
    expect(hop3.lineage.rootSlug).toBe("root-slug");
    expect(hop3.lineage.originalCreator).toBe("Creator One");
  });
});

describe("@meme/shared remix — compareMemeDocuments", () => {
  it("reports no changes for identical documents", () => {
    const original = makeBaseDoc();
    const copy = forkMemeForRemix(original, { sourceSlug: "same-meme" });

    const diff = compareMemeDocuments(original, copy);

    expect(diff).toEqual({
      dimensionsChanged: false,
      templateChanged: false,
      captionChanged: false,
      layersAdded: [],
      layersRemoved: [],
      layersModified: [],
      summary: "No changes",
    });
  });

  it("detects template, dimension, caption, and layer additions/removals/modifications", () => {
    const original = makeBaseDoc();
    const remixed = forkMemeForRemix(original, {
      newId: "remixed-1",
      sourceSlug: "orig-slug",
    });

    remixed.templateId = "tpl-wide";
    remixed.width = 1280;
    remixed.height = 720;
    remixed.captionText = "Updated lore drop caption";
    remixed.layers[0].text = "NEW TOP";
    remixed.layers[0].fill = "#22d3ee";
    // Remove "bottom" and add "sticker-1"
    remixed.layers = [
      remixed.layers[0],
      {
        id: "sticker-1",
        text: "PLOT TWIST",
        x: 0.5,
        y: 0.5,
        maxWidth: 0.6,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#fef08a",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
    ];

    const diff = compareMemeDocuments(original, remixed);

    expect(diff.templateChanged).toBe(true);
    expect(diff.dimensionsChanged).toBe(true);
    expect(diff.captionChanged).toBe(true);
    expect(diff.layersAdded).toEqual(["sticker-1"]);
    expect(diff.layersRemoved).toEqual(["bottom"]);
    expect(diff.layersModified).toEqual([
      { id: "top", fields: ["fill", "text"] },
    ]);
    expect(diff.summary).toBe(
      "template changed, dimensions changed, caption changed, 1 layer added, 1 layer removed, 1 layer modified",
    );
  });
});

describe("@meme/shared remix — formatRemixCredit", () => {
  it("formats attributed single-hop and multi-hop credit lines", () => {
    const singleHop: RemixLineage = {
      parentSlug: "original-post",
      rootSlug: "original-post",
      originalCreator: "@lore.maker",
      depth: 1,
      forkedAt: "2026-12-28T17:00:00.000Z",
    };
    const multiHop: RemixLineage = {
      parentSlug: "remix-one",
      rootSlug: "original-post",
      originalCreator: "@lore.maker",
      depth: 3,
      forkedAt: "2026-12-28T17:05:00.000Z",
    };

    expect(formatRemixCredit(singleHop)).toBe(
      'Remixed from "original-post" by @lore.maker',
    );
    expect(formatRemixCredit(multiHop)).toBe(
      'Remixed from "remix-one" (original "original-post" by @lore.maker, depth 3)',
    );
  });

  it("omits personal/creator names when creator is anonymous", () => {
    const anonSingle: RemixLineage = {
      parentSlug: "mystery-meme",
      rootSlug: "mystery-meme",
      originalCreator: "anonymous",
      depth: 1,
      forkedAt: "2026-12-28T17:00:00.000Z",
    };
    const anonMulti: RemixLineage = {
      parentSlug: "branch-meme",
      rootSlug: "mystery-meme",
      originalCreator: "  Anonymous  ",
      depth: 2,
      forkedAt: "2026-12-28T17:05:00.000Z",
    };

    const singleCredit = formatRemixCredit(anonSingle);
    const multiCredit = formatRemixCredit(anonMulti);

    expect(singleCredit).toBe('Remixed from "mystery-meme"');
    expect(singleCredit.toLowerCase()).not.toContain("by ");
    expect(singleCredit.toLowerCase()).not.toContain("anonymous");

    expect(multiCredit).toBe(
      'Remixed from "branch-meme" (root "mystery-meme", depth 2)',
    );
    expect(multiCredit.toLowerCase()).not.toContain("by ");
    expect(multiCredit.toLowerCase()).not.toContain("anonymous");
  });
});
