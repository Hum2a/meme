import { describe, expect, it } from "vitest";
import {
  EMOJI_CATEGORIES,
  MAX_FONT_FILE_BYTES,
  findAndReplaceLayers,
  parseRichTextSegments,
  validateCustomFontFile,
} from "./text-utils";

describe("EMOJI_CATEGORIES", () => {
  it("contains Reactions, Lore & Chaos, and Arrows & UI categories", () => {
    expect(EMOJI_CATEGORIES.map((c) => c.label)).toEqual([
      "Reactions",
      "Lore & Chaos",
      "Arrows & UI",
    ]);
    for (const category of EMOJI_CATEGORIES) {
      expect(category.items.length).toBeGreaterThan(0);
    }
  });
});

describe("parseRichTextSegments", () => {
  it("parses bold, italic, code, and plain text segments", () => {
    expect(
      parseRichTextSegments("Hello **bold**, *italic*, and `code`!"),
    ).toEqual([
      { text: "Hello ", bold: false, italic: false, code: false },
      { text: "bold", bold: true, italic: false, code: false },
      { text: ", ", bold: false, italic: false, code: false },
      { text: "italic", bold: false, italic: true, code: false },
      { text: ", and ", bold: false, italic: false, code: false },
      { text: "code", bold: false, italic: false, code: true },
      { text: "!", bold: false, italic: false, code: false },
    ]);
  });

  it("handles unclosed markers gracefully as plain text", () => {
    expect(parseRichTextSegments("Unclosed **bold and *italic and `code")).toEqual(
      [
        {
          text: "Unclosed **bold and *italic and `code",
          bold: false,
          italic: false,
          code: false,
        },
      ],
    );
  });

  it("returns an empty array for empty input", () => {
    expect(parseRichTextSegments("")).toEqual([]);
  });
});

describe("findAndReplaceLayers", () => {
  const sampleLayers = [
    { id: "1", text: "Meme life is meme culture" },
    { id: "2", text: "NO MEMES HERE" },
  ];

  it("replaces case-insensitively by default without mutating inputs", () => {
    const result = findAndReplaceLayers(sampleLayers, "meme", "lore");
    expect(result.totalReplacements).toBe(3);
    expect(result.layers).toEqual([
      { id: "1", text: "lore life is lore culture" },
      { id: "2", text: "NO loreS HERE" },
    ]);
    // Verify original input was not mutated
    expect(sampleLayers[0].text).toBe("Meme life is meme culture");
    expect(sampleLayers[1].text).toBe("NO MEMES HERE");
  });

  it("supports case-sensitive replacement", () => {
    const result = findAndReplaceLayers(sampleLayers, "meme", "lore", {
      caseSensitive: true,
    });
    expect(result.totalReplacements).toBe(1);
    expect(result.layers).toEqual([
      { id: "1", text: "Meme life is lore culture" },
      { id: "2", text: "NO MEMES HERE" },
    ]);
  });

  it("returns unchanged layers and 0 replacements for an empty query", () => {
    const result = findAndReplaceLayers(sampleLayers, "", "ignored");
    expect(result.totalReplacements).toBe(0);
    expect(result.layers).toEqual(sampleLayers);
  });

  it("escapes regex special characters in find string", () => {
    const layers = [{ id: "1", text: "price is $10.00 (final)" }];
    const result = findAndReplaceLayers(layers, "$10.00", "$5.00");
    expect(result.totalReplacements).toBe(1);
    expect(result.layers[0].text).toBe("price is $5.00 (final)");
  });
});

describe("validateCustomFontFile", () => {
  it("accepts a valid .woff2 file with a licence note", () => {
    const result = validateCustomFontFile(
      { name: "My-Cool_Font.woff2", size: 120_000 },
      "CC0 - Public domain",
    );
    expect(result).toEqual({
      ok: true,
      familyName: "My Cool Font",
      extension: ".woff2",
    });
  });

  it("rejects unsupported extensions like .exe", () => {
    const result = validateCustomFontFile(
      { name: "malware.exe", size: 50_000 },
      "Original",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/unsupported font format/i);
    }
  });

  it("rejects files larger than 5 MB", () => {
    const result = validateCustomFontFile(
      { name: "huge.ttf", size: MAX_FONT_FILE_BYTES + 1 },
      "Licensed font",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/5 mb/i);
    }
  });

  it("rejects missing or whitespace-only licence notes", () => {
    const result = validateCustomFontFile(
      { name: "impact-alt.otf", size: 64_000 },
      "   ",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/licence note/i);
    }
  });
});
