import { describe, expect, it } from "vitest";
import {
  STICKER_ANIMATION_PRESETS,
  recordRecentSticker,
  searchStickers,
  wrapSvgWithStickerOutline,
  type StickerAnimationPresetId,
  type StickerItem,
} from "./sticker-library";

const SAMPLE_STICKERS: StickerItem[] = [
  {
    id: "stk-1",
    name: "Fire Emoji",
    category: "Reactions",
    tags: ["hot", "lit", "flame"],
  },
  {
    id: "stk-2",
    name: "Cool Sunglasses",
    category: "Faces",
    tags: ["deal with it", "chill", "shades"],
  },
  {
    id: "stk-3",
    name: "Rocket Ship",
    category: "Objects",
    tags: ["moon", "launch", "hot take"],
  },
  {
    id: "stk-4",
    name: "Mind Blown",
    category: "Reactions",
    tags: ["shocked", "explosion", "wow"],
  },
];

describe("searchStickers", () => {
  it("returns all stickers when no query or category is provided", () => {
    expect(searchStickers(SAMPLE_STICKERS)).toEqual(SAMPLE_STICKERS);
    expect(searchStickers(SAMPLE_STICKERS, { query: "   ", category: "all" })).toEqual(
      SAMPLE_STICKERS,
    );
  });

  it("performs case-insensitive search across name and tags", () => {
    expect(searchStickers(SAMPLE_STICKERS, { query: "FIRE" }).map((s) => s.id)).toEqual([
      "stk-1",
    ]);
    expect(searchStickers(SAMPLE_STICKERS, { query: "SHADES" }).map((s) => s.id)).toEqual([
      "stk-2",
    ]);
    expect(searchStickers(SAMPLE_STICKERS, { query: "hot" }).map((s) => s.id)).toEqual([
      "stk-1",
      "stk-3",
    ]);
  });

  it("filters by category case-insensitively and combines with query", () => {
    expect(
      searchStickers(SAMPLE_STICKERS, { category: "reactions" }).map((s) => s.id),
    ).toEqual(["stk-1", "stk-4"]);

    expect(
      searchStickers(SAMPLE_STICKERS, { query: "hot", category: "Objects" }).map(
        (s) => s.id,
      ),
    ).toEqual(["stk-3"]);

    expect(
      searchStickers(SAMPLE_STICKERS, { query: "fire", category: "Faces" }),
    ).toEqual([]);
  });

  it("does not mutate the input array", () => {
    const copy = [...SAMPLE_STICKERS];
    searchStickers(SAMPLE_STICKERS, { query: "rocket" });
    expect(SAMPLE_STICKERS).toEqual(copy);
  });
});

describe("recordRecentSticker", () => {
  it("prepends new stickers to the front", () => {
    expect(recordRecentSticker(["a", "b"], "c")).toEqual(["c", "a", "b"]);
  });

  it("moves existing stickers to the front and deduplicates", () => {
    expect(recordRecentSticker(["a", "b", "c", "b"], "c")).toEqual(["c", "a", "b"]);
  });

  it("caps length at maxRecents (default 12)", () => {
    const existing = Array.from({ length: 12 }, (_, i) => `s${i + 1}`);
    const updated = recordRecentSticker(existing, "s99");
    expect(updated).toHaveLength(12);
    expect(updated[0]).toBe("s99");
    expect(updated[11]).toBe("s11");
    expect(updated).not.toContain("s12");
  });

  it("respects custom maxRecents and handles non-positive values", () => {
    expect(recordRecentSticker(["a", "b", "c", "d"], "e", 3)).toEqual([
      "e",
      "a",
      "b",
    ]);
    expect(recordRecentSticker(["a", "b"], "c", 0)).toEqual([]);
    expect(recordRecentSticker(["a", "b"], "c", -5)).toEqual([]);
  });

  it("ignores blank sticker IDs and does not mutate input", () => {
    const existing = ["a", "b", "a"];
    expect(recordRecentSticker(existing, "   ")).toEqual(["a", "b"]);
    expect(existing).toEqual(["a", "b", "a"]);
  });
});

describe("STICKER_ANIMATION_PRESETS", () => {
  const expectedIds: StickerAnimationPresetId[] = [
    "none",
    "bounce",
    "spin",
    "pulse",
    "shake",
  ];

  it("defines all required animation presets", () => {
    expect(Object.keys(STICKER_ANIMATION_PRESETS).sort()).toEqual(
      [...expectedIds].sort(),
    );
  });

  it("configures none preset with disabled CSS animation", () => {
    const none = STICKER_ANIMATION_PRESETS.none;
    expect(none.id).toBe("none");
    expect(none.cssAnimation).toBe("none");
    expect(none.durationMs).toBe(0);
    expect(none.keyframes).toBe("");
  });

  it("provides valid CSS animation and keyframes metadata for active presets", () => {
    for (const id of expectedIds.filter((preset) => preset !== "none")) {
      const preset = STICKER_ANIMATION_PRESETS[id];
      expect(preset.id).toBe(id);
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.className).toBe(`sticker-anim-${id}`);
      expect(preset.durationMs).toBeGreaterThan(0);
      expect(preset.cssAnimation).toContain(`sticker-${id}`);
      expect(preset.cssAnimation).toContain(`${preset.durationMs}ms`);
      expect(preset.keyframes).toContain(`@keyframes sticker-${id}`);
    }
  });
});

describe("wrapSvgWithStickerOutline", () => {
  const simpleSvg = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>';

  it("wraps SVG with default white 4px drop-shadow border filter", () => {
    const wrapped = wrapSvgWithStickerOutline(simpleSvg);
    expect(wrapped).toContain('class="sticker-outline"');
    expect(wrapped).toContain("drop-shadow(4px 0 0 #ffffff)");
    expect(wrapped).toContain("drop-shadow(-4px 0 0 #ffffff)");
    expect(wrapped).toContain("drop-shadow(0 4px 0 #ffffff)");
    expect(wrapped).toContain("drop-shadow(0 -4px 0 #ffffff)");
    expect(wrapped).toContain(simpleSvg);
  });

  it("supports custom outline color and width", () => {
    const wrapped = wrapSvgWithStickerOutline(simpleSvg, "#ff00aa", 6);
    expect(wrapped).toContain("drop-shadow(6px 0 0 #ff00aa)");
    expect(wrapped).toContain("drop-shadow(0 -6px 0 #ff00aa)");
  });

  it("disables filter when outlineWidth is 0 or negative", () => {
    expect(wrapSvgWithStickerOutline(simpleSvg, "#ffffff", 0)).toContain(
      "filter:none;",
    );
    expect(wrapSvgWithStickerOutline(simpleSvg, "#ffffff", -2)).toContain(
      "filter:none;",
    );
  });

  it("sanitizes unsafe SVG tags, event handlers, javascript URLs, and invalid colors", () => {
    const unsafeSvg =
      '<svg><script>alert(1)</script><foreignObject>bad</foreignObject><circle onclick="evil()" /><a href="javascript:alert(2)">x</a></svg>';
    const wrapped = wrapSvgWithStickerOutline(
      unsafeSvg,
      "#fff; background:url(javascript:alert(1))",
      3,
    );

    expect(wrapped).not.toContain("<script");
    expect(wrapped).not.toContain("<foreignObject");
    expect(wrapped).not.toContain("onclick");
    expect(wrapped).not.toContain("javascript:");
    expect(wrapped).toContain("drop-shadow(3px 0 0 #ffffff)");
  });
});
