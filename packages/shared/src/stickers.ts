/**
 * Original parametric SVG sticker pack (PRJ-4506).
 *
 * Every sticker is an original geometric SVG asset with zero external URLs
 * (aside from the SVG namespace URI), zero scripts, and zero inline event
 * handlers so it passes `isSvgContentSafe`.
 */

export type StickerCategory = 'callout' | 'reaction' | 'badge' | 'accent';

export interface OriginalSticker {
  readonly id: string;
  readonly name: string;
  readonly category: StickerCategory;
  readonly license: 'original';
  readonly tags: readonly string[];
  readonly svg: string;
}

export const ORIGINAL_STICKERS: readonly OriginalSticker[] = [
  {
    id: 'arrow-right',
    name: 'Bold Right Arrow',
    category: 'callout',
    license: 'original',
    tags: ['arrow', 'pointer', 'direction', 'callout'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M16 48H72V24L114 64L72 104V80H16V48Z" fill="#FF5A36" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="M24 56H74" stroke="#FFD6CC" stroke-width="4" stroke-linecap="round"/>' +
      '</svg>',
  },
  {
    id: 'star-burst',
    name: 'Star Burst',
    category: 'reaction',
    license: 'original',
    tags: ['star', 'burst', 'pow', 'emphasis'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<polygon points="64,8 78,34 108,22 96,50 122,64 96,78 108,106 78,94 64,120 50,94 20,106 32,78 6,64 32,50 20,22 50,34" fill="#FACC15" stroke="#1F2937" stroke-width="5" stroke-linejoin="round"/>' +
      '<circle cx="64" cy="64" r="22" fill="#FEF08A"/>' +
      '</svg>',
  },
  {
    id: 'speech-badge',
    name: 'Speech Badge',
    category: 'callout',
    license: 'original',
    tags: ['speech', 'bubble', 'quote', 'caption'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M20 26H108C114.627 26 120 31.373 120 38V80C120 86.627 114.627 92 108 92H54L30 112V92H20C13.373 92 8 86.627 8 80V38C8 31.373 13.373 26 20 26Z" fill="#FFFFFF" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<circle cx="44" cy="59" r="7" fill="#3B82F6"/>' +
      '<circle cx="64" cy="59" r="7" fill="#3B82F6"/>' +
      '<circle cx="84" cy="59" r="7" fill="#3B82F6"/>' +
      '</svg>',
  },
  {
    id: 'crown',
    name: 'Royal Crown',
    category: 'badge',
    license: 'original',
    tags: ['crown', 'winner', 'top', 'badge'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M16 96L12 38L42 62L64 24L86 62L116 38L112 96H16Z" fill="#F59E0B" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<rect x="16" y="96" width="96" height="14" rx="4" fill="#D97706" stroke="#1F2937" stroke-width="6"/>' +
      '<circle cx="12" cy="34" r="6" fill="#FDE047" stroke="#1F2937" stroke-width="4"/>' +
      '<circle cx="64" cy="20" r="6" fill="#FDE047" stroke="#1F2937" stroke-width="4"/>' +
      '<circle cx="116" cy="34" r="6" fill="#FDE047" stroke="#1F2937" stroke-width="4"/>' +
      '</svg>',
  },
  {
    id: 'checkmark',
    name: 'Verified Checkmark',
    category: 'badge',
    license: 'original',
    tags: ['check', 'approved', 'done', 'valid'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<circle cx="64" cy="64" r="50" fill="#10B981" stroke="#1F2937" stroke-width="6"/>' +
      '<path d="M38 66L56 84L92 46" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>',
  },
  {
    id: 'warning',
    name: 'Warning Triangle',
    category: 'badge',
    license: 'original',
    tags: ['warning', 'alert', 'caution', 'notice'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M64 16L116 106H12L64 16Z" fill="#FACC15" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="M64 46V74" stroke="#1F2937" stroke-width="10" stroke-linecap="round"/>' +
      '<circle cx="64" cy="91" r="6" fill="#1F2937"/>' +
      '</svg>',
  },
  {
    id: 'coffee-cup',
    name: 'Coffee Cup',
    category: 'accent',
    license: 'original',
    tags: ['coffee', 'mug', 'morning', 'mood'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M24 52H88V88C88 101.255 77.255 112 64 112H48C34.745 112 24 101.255 24 88V52Z" fill="#FFFFFF" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="M88 60H100C106.627 60 112 65.373 112 72C112 78.627 106.627 84 100 84H88" stroke="#1F2937" stroke-width="6" stroke-linecap="round"/>' +
      '<rect x="30" y="58" width="52" height="10" rx="3" fill="#78350F"/>' +
      '<path d="M40 38C40 30 48 30 48 22" stroke="#6B7280" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M60 38C60 30 68 30 68 22" stroke="#6B7280" stroke-width="5" stroke-linecap="round"/>' +
      '</svg>',
  },
  {
    id: 'lightning',
    name: 'Lightning Bolt',
    category: 'reaction',
    license: 'original',
    tags: ['lightning', 'energy', 'fast', 'zap'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M74 12L26 70H62L54 116L102 58H66L74 12Z" fill="#38BDF8" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="M68 26L40 60" stroke="#E0F2FE" stroke-width="4" stroke-linecap="round"/>' +
      '</svg>',
  },
  {
    id: 'sparkle',
    name: 'Four-Point Sparkle',
    category: 'reaction',
    license: 'original',
    tags: ['sparkle', 'magic', 'shine', 'glow'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M64 12C68 42 86 60 116 64C86 68 68 86 64 116C60 86 42 68 12 64C42 60 60 42 64 12Z" fill="#A855F7" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<circle cx="98" cy="28" r="8" fill="#FDE047" stroke="#1F2937" stroke-width="4"/>' +
      '<circle cx="28" cy="98" r="6" fill="#FDE047" stroke="#1F2937" stroke-width="4"/>' +
      '</svg>',
  },
  {
    id: 'heart',
    name: 'Pixel Heart',
    category: 'reaction',
    license: 'original',
    tags: ['heart', 'love', 'like', 'favorite'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M64 108C64 108 16 78 16 44C16 28.536 28.536 16 44 16C52.956 16 60.936 20.205 64 26.75C67.064 20.205 75.044 16 84 16C99.464 16 112 28.536 112 44C112 78 64 108 64 108Z" fill="#F43F5E" stroke="#1F2937" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="M36 36C40 30 46 28 50 30" stroke="#FECDD3" stroke-width="5" stroke-linecap="round"/>' +
      '</svg>',
  },
  {
    id: 'stamp-lore',
    name: 'Lore Stamp',
    category: 'callout',
    license: 'original',
    tags: ['stamp', 'lore', 'canon', 'label'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<g transform="rotate(-12 64 64)">' +
      '<rect x="10" y="38" width="108" height="52" rx="8" fill="#FEF2F2" stroke="#DC2626" stroke-width="6"/>' +
      '<rect x="18" y="46" width="92" height="36" rx="4" stroke="#DC2626" stroke-width="3" stroke-dasharray="6 4"/>' +
      '<text x="64" y="72" text-anchor="middle" fill="#DC2626" font-family="sans-serif" font-weight="800" font-size="26" letter-spacing="4">LORE</text>' +
      '</g>' +
      '</svg>',
  },
  {
    id: 'frame-corner',
    name: 'Frame Corner Bracket',
    category: 'accent',
    license: 'original',
    tags: ['frame', 'corner', 'bracket', 'border'],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">' +
      '<path d="M18 110V26C18 21.582 21.582 18 26 18H110" stroke="#1F2937" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M18 110V26C18 21.582 21.582 18 26 18H110" stroke="#6366F1" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="26" cy="26" r="5" fill="#FFFFFF"/>' +
      '</svg>',
  },
];

/**
 * Returns all original stickers matching the given category.
 */
export function getStickersByCategory(category: StickerCategory): OriginalSticker[] {
  return ORIGINAL_STICKERS.filter((sticker) => sticker.category === category);
}
