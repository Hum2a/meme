import { describe, expect, it } from 'vitest';
import {
  ORIGINAL_STICKERS,
  getStickersByCategory,
  type StickerCategory,
} from './stickers.js';
import { isSvgContentSafe } from './text-security.js';

const EXPECTED_IDS = [
  'arrow-right',
  'star-burst',
  'speech-badge',
  'crown',
  'checkmark',
  'warning',
  'coffee-cup',
  'lightning',
  'sparkle',
  'heart',
  'stamp-lore',
  'frame-corner',
] as const;

describe('ORIGINAL_STICKERS (PRJ-4506)', () => {
  it('contains exactly 12 unique original stickers with expected IDs', () => {
    expect(ORIGINAL_STICKERS).toHaveLength(12);
    const ids = ORIGINAL_STICKERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(12);
    for (const expectedId of EXPECTED_IDS) {
      expect(ids).toContain(expectedId);
    }
  });

  it('marks every sticker with license "original" and valid metadata', () => {
    for (const sticker of ORIGINAL_STICKERS) {
      expect(sticker.license).toBe('original');
      expect(sticker.name.trim().length).toBeGreaterThan(0);
      expect(sticker.tags.length).toBeGreaterThan(0);
      expect(sticker.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(sticker.svg.endsWith('</svg>')).toBe(true);
    }
  });

  it('passes isSvgContentSafe and contains no external URLs, scripts, or event handlers', () => {
    for (const sticker of ORIGINAL_STICKERS) {
      expect(isSvgContentSafe(sticker.svg), `sticker ${sticker.id}`).toEqual({
        safe: true,
        reasons: [],
      });
      expect(sticker.svg).not.toMatch(/<script\b/i);
      expect(sticker.svg).not.toMatch(/\bon[a-z]+\s*=/i);
      const urls = sticker.svg.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
      expect(urls).toEqual(['http://www.w3.org/2000/svg']);
    }
  });
});

describe('getStickersByCategory (PRJ-4506)', () => {
  it('filters stickers by category and covers the full pack', () => {
    const categories: StickerCategory[] = ['callout', 'reaction', 'badge', 'accent'];
    const combined: string[] = [];

    for (const category of categories) {
      const items = getStickersByCategory(category);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.category).toBe(category);
        combined.push(item.id);
      }
    }

    expect(combined).toHaveLength(ORIGINAL_STICKERS.length);
    expect(new Set(combined).size).toBe(ORIGINAL_STICKERS.length);
  });
});
