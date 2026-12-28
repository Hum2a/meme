import { describe, expect, it } from "vitest";
import {
  EMOJI_PICKER_CATEGORIES,
  EMOJI_STICKER_ITEMS,
  REACTION_STICKER_PACK,
  searchEmojiStickers,
  type EmojiPickerCategoryId,
} from "./emoji-reaction-pack";
import { searchStickers } from "./sticker-library";

describe("REACTION_STICKER_PACK", () => {
  it("contains exactly 12 original stickers with required IDs", () => {
    expect(REACTION_STICKER_PACK).toHaveLength(12);

    const ids = REACTION_STICKER_PACK.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    expect(ids).toEqual(
      expect.arrayContaining([
        "side-eye",
        "brain-expand",
        "sweating",
        "deadpan",
        "mind-blown",
        "approved-stamp",
        "red-flag",
        "chef-kiss",
        "uno-reverse-arrow",
        "lore-scroll",
        "sparkle-star",
        "warning-tape",
      ]),
    );
  });

  it("provides safe inline SVG markup with no scripts, handlers, or external URLs", () => {
    for (const sticker of REACTION_STICKER_PACK) {
      const markup = sticker.svgMarkup;

      expect(markup.startsWith("<svg ")).toBe(true);
      expect(markup.endsWith("</svg>")).toBe(true);
      expect(markup).toContain('viewBox="0 0 128 128"');
      expect(markup).toContain('role="img"');
      expect(markup).toContain("aria-label=");

      // Security checks
      expect(markup).not.toMatch(/<script\b/i);
      expect(markup).not.toMatch(/\son[a-z]+\s*=/i);
      expect(markup).not.toMatch(/<foreignObject\b/i);
      expect(markup).not.toMatch(/javascript:/i);
      expect(markup).not.toMatch(/\s(?:href|xlink:href|src)\s*=\s*["']https?:/i);

      // Metadata completeness
      expect(sticker.name.trim().length).toBeGreaterThan(0);
      expect(sticker.alt.trim().length).toBeGreaterThan(0);
      expect(sticker.tags.length).toBeGreaterThanOrEqual(3);
      expect(["reactions", "badges", "elements"]).toContain(sticker.category);
    }
  });

  it("integrates cleanly with searchStickers from sticker-library", () => {
    const matches = searchStickers(REACTION_STICKER_PACK, { query: "suspicious" });
    expect(matches.map((s) => s.id)).toContain("side-eye");

    const badgeMatches = searchStickers(REACTION_STICKER_PACK, { category: "badges" });
    expect(badgeMatches.length).toBeGreaterThan(0);
    expect(badgeMatches.every((s) => s.category === "badges")).toBe(true);
  });
});

describe("EMOJI_PICKER_CATEGORIES and EMOJI_STICKER_ITEMS", () => {
  it("defines the expected 5 picker categories with unique IDs", () => {
    const ids = EMOJI_PICKER_CATEGORIES.map((c) => c.id);
    expect(ids).toEqual(["reactions", "hands", "objects", "symbols", "memes"]);
    expect(new Set(ids).size).toBe(ids.length);

    for (const cat of EMOJI_PICKER_CATEGORIES) {
      expect(cat.label.trim().length).toBeGreaterThan(0);
      expect(cat.icon.length).toBeGreaterThan(0);
    }
  });

  it("has unique IDs and non-empty metadata across all emoji sticker items", () => {
    const ids = EMOJI_STICKER_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    const validCategories = new Set<EmojiPickerCategoryId>(
      EMOJI_PICKER_CATEGORIES.map((c) => c.id),
    );

    for (const item of EMOJI_STICKER_ITEMS) {
      expect(validCategories.has(item.category)).toBe(true);
      expect(item.emoji.length).toBeGreaterThan(0);
      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(item.tags.length).toBeGreaterThan(0);
    }
  });

  it("populates every declared category with items", () => {
    for (const cat of EMOJI_PICKER_CATEGORIES) {
      const count = EMOJI_STICKER_ITEMS.filter(
        (item) => item.category === cat.id,
      ).length;
      expect(count).toBeGreaterThanOrEqual(8);
    }
  });
});

describe("searchEmojiStickers", () => {
  it("returns all items when query is empty and category is omitted or 'all'", () => {
    expect(searchEmojiStickers("")).toHaveLength(EMOJI_STICKER_ITEMS.length);
    expect(searchEmojiStickers("   ", "all")).toHaveLength(EMOJI_STICKER_ITEMS.length);
    expect(searchEmojiStickers("", "ALL")).toHaveLength(EMOJI_STICKER_ITEMS.length);
  });

  it("filters case-insensitively by name and tags", () => {
    const skullResults = searchEmojiStickers("SKULL");
    expect(skullResults.map((i) => i.id)).toContain("em-skull");

    const chefKissResults = searchEmojiStickers("italian");
    expect(chefKissResults.map((i) => i.id)).toContain("em-pinched");

    const deadResults = searchEmojiStickers("dead");
    expect(deadResults.map((i) => i.id)).toEqual(
      expect.arrayContaining(["em-skull", "em-rofl", "em-moai"]),
    );
  });

  it("supports searching by exact emoji character", () => {
    const fire = searchEmojiStickers("🔥");
    expect(fire.map((i) => i.id)).toEqual(["em-fire"]);
  });

  it("combines query with category filter", () => {
    const deadInMemes = searchEmojiStickers("dead", "memes");
    expect(deadInMemes.every((i) => i.category === "memes")).toBe(true);
    expect(deadInMemes.map((i) => i.id)).toContain("em-skull");
    expect(deadInMemes.map((i) => i.id)).not.toContain("em-rofl");

    expect(searchEmojiStickers("rocket", "hands")).toEqual([]);
  });

  it("returns only items from the requested category when query is empty", () => {
    const hands = searchEmojiStickers("", "hands");
    expect(hands.length).toBeGreaterThan(0);
    expect(hands.every((i) => i.category === "hands")).toBe(true);
  });
});
