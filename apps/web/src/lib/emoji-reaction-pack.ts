import type { StickerItem } from "./sticker-library";

export type ReactionStickerCategory = "reactions" | "badges" | "elements";

export interface ReactionSticker extends StickerItem {
  id: string;
  name: string;
  category: ReactionStickerCategory;
  tags: readonly string[];
  alt: string;
  svgMarkup: string;
}

export type EmojiPickerCategoryId =
  | "reactions"
  | "hands"
  | "objects"
  | "symbols"
  | "memes";

export interface EmojiPickerCategory {
  id: EmojiPickerCategoryId;
  label: string;
  icon: string;
}

export interface EmojiStickerItem {
  id: string;
  emoji: string;
  name: string;
  category: EmojiPickerCategoryId;
  tags: readonly string[];
}

function svg(label: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="${label}">${body}</svg>`;
}

/**
 * 12 original parametric SVG reaction-face and meme-element stickers (PRJ-4562).
 * All artwork is original inline vector geometry with no scripts, event handlers, or external assets.
 */
export const REACTION_STICKER_PACK: readonly ReactionSticker[] = [
  {
    id: "side-eye",
    name: "Side Eye",
    category: "reactions",
    tags: ["suspicious", "shade", "doubt", "skeptical", "glance", "face"],
    alt: "Yellow reaction face glancing sideways with raised eyebrow and flat smirk",
    svgMarkup: svg(
      "Side eye reaction face",
      `<circle cx="64" cy="64" r="52" fill="#facc15" stroke="#18181b" stroke-width="6"/>` +
        `<ellipse cx="44" cy="54" rx="12" ry="10" fill="#ffffff" stroke="#18181b" stroke-width="4.5"/>` +
        `<ellipse cx="84" cy="54" rx="12" ry="10" fill="#ffffff" stroke="#18181b" stroke-width="4.5"/>` +
        `<circle cx="50" cy="54" r="5.5" fill="#18181b"/>` +
        `<circle cx="90" cy="54" r="5.5" fill="#18181b"/>` +
        `<circle cx="52" cy="52" r="1.8" fill="#ffffff"/>` +
        `<circle cx="92" cy="52" r="1.8" fill="#ffffff"/>` +
        `<path d="M31 39 Q44 33 56 40" fill="none" stroke="#18181b" stroke-width="5.5" stroke-linecap="round"/>` +
        `<path d="M72 41 Q84 29 98 37" fill="none" stroke="#18181b" stroke-width="5.5" stroke-linecap="round"/>` +
        `<path d="M46 86 Q68 82 86 78" fill="none" stroke="#18181b" stroke-width="5.5" stroke-linecap="round"/>` +
        `<ellipse cx="32" cy="72" rx="7" ry="4" fill="#fb7185" opacity="0.45"/>`,
    ),
  },
  {
    id: "brain-expand",
    name: "Brain Expand",
    category: "reactions",
    tags: ["big brain", "genius", "smart", "idea", "galaxy", "enlightened"],
    alt: "Glowing stylized brain radiating bright energy beams outward",
    svgMarkup: svg(
      "Expanding glowing brain",
      `<circle cx="64" cy="64" r="52" fill="#312e81" stroke="#18181b" stroke-width="6"/>` +
        `<path d="M64 14 L64 26 M64 102 L64 114 M14 64 L26 64 M102 64 L114 64 M28 28 L37 37 M91 91 L100 100 M100 28 L91 37 M37 91 L28 100" stroke="#fde047" stroke-width="5" stroke-linecap="round"/>` +
        `<path d="M62 36 C46 32 34 42 36 56 C28 62 30 78 42 82 C44 92 56 96 62 90 Z" fill="#f472b6" stroke="#18181b" stroke-width="4.5" stroke-linejoin="round"/>` +
        `<path d="M66 36 C82 32 94 42 92 56 C100 62 98 78 86 82 C84 92 72 96 66 90 Z" fill="#f9a8d4" stroke="#18181b" stroke-width="4.5" stroke-linejoin="round"/>` +
        `<path d="M46 50 Q54 52 52 60 M42 68 Q52 70 50 78 M82 50 Q74 52 76 60 M86 68 Q76 70 78 78" fill="none" stroke="#9d174d" stroke-width="3.5" stroke-linecap="round"/>` +
        `<circle cx="64" cy="62" r="10" fill="#fef08a" stroke="#ffffff" stroke-width="3"/>`,
    ),
  },
  {
    id: "sweating",
    name: "Sweating",
    category: "reactions",
    tags: ["nervous", "anxious", "panic", "stress", "sweat", "awkward"],
    alt: "Worried reaction face with wide eyes, clenched grimace, and blue sweat drop",
    svgMarkup: svg(
      "Nervous sweating reaction face",
      `<circle cx="64" cy="64" r="52" fill="#facc15" stroke="#18181b" stroke-width="6"/>` +
        `<path d="M34 44 L54 38 M94 44 L74 38" stroke="#18181b" stroke-width="5.5" stroke-linecap="round"/>` +
        `<circle cx="46" cy="58" r="10" fill="#ffffff" stroke="#18181b" stroke-width="4.5"/>` +
        `<circle cx="82" cy="58" r="10" fill="#ffffff" stroke="#18181b" stroke-width="4.5"/>` +
        `<circle cx="46" cy="59" r="4" fill="#18181b"/>` +
        `<circle cx="82" cy="59" r="4" fill="#18181b"/>` +
        `<rect x="42" y="79" width="44" height="16" rx="8" fill="#ffffff" stroke="#18181b" stroke-width="4.5"/>` +
        `<path d="M54 79 L54 95 M64 79 L64 95 M74 79 L74 95 M42 87 L86 87" stroke="#18181b" stroke-width="2.5"/>` +
        `<path d="M100 22 C100 22 114 40 114 49 A14 14 0 0 1 86 49 C86 40 100 22 100 22 Z" fill="#38bdf8" stroke="#18181b" stroke-width="4.5" stroke-linejoin="round"/>` +
        `<path d="M96 44 Q94 50 97 54" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "deadpan",
    name: "Deadpan",
    category: "reactions",
    tags: ["unimpressed", "bruh", "blank", "neutral", "done", "tired"],
    alt: "Unimpressed reaction face with half-closed eyelids and flat straight mouth",
    svgMarkup: svg(
      "Deadpan unimpressed reaction face",
      `<circle cx="64" cy="64" r="52" fill="#fde047" stroke="#18181b" stroke-width="6"/>` +
        `<path d="M32 54 L56 54 M72 54 L96 54" stroke="#18181b" stroke-width="6" stroke-linecap="round"/>` +
        `<path d="M36 54 A8 8 0 0 0 52 54 Z" fill="#18181b"/>` +
        `<path d="M76 54 A8 8 0 0 0 92 54 Z" fill="#18181b"/>` +
        `<line x1="42" y1="84" x2="86" y2="84" stroke="#18181b" stroke-width="6" stroke-linecap="round"/>` +
        `<circle cx="44" cy="48" r="2" fill="#18181b" opacity="0.2"/>`,
    ),
  },
  {
    id: "mind-blown",
    name: "Mind Blown",
    category: "reactions",
    tags: ["shocked", "wow", "explosion", "amazed", "shook", "whoa"],
    alt: "Shocked face with an orange and yellow cloud bursting from the top of the head",
    svgMarkup: svg(
      "Mind blown reaction face",
      `<path d="M34 52 C24 38 38 22 52 28 C58 14 78 14 82 28 C98 22 110 38 96 52 Z" fill="#f97316" stroke="#18181b" stroke-width="5" stroke-linejoin="round"/>` +
        `<circle cx="64" cy="30" r="9" fill="#fde047"/>` +
        `<circle cx="44" cy="38" r="6" fill="#fef08a"/>` +
        `<circle cx="84" cy="38" r="6" fill="#fef08a"/>` +
        `<path d="M22 66 A42 42 0 1 0 106 66 L100 54 L28 54 Z" fill="#facc15" stroke="#18181b" stroke-width="6" stroke-linejoin="round"/>` +
        `<circle cx="47" cy="70" r="8" fill="#18181b"/>` +
        `<circle cx="81" cy="70" r="8" fill="#18181b"/>` +
        `<circle cx="49" cy="68" r="2.6" fill="#ffffff"/>` +
        `<circle cx="83" cy="68" r="2.6" fill="#ffffff"/>` +
        `<ellipse cx="64" cy="92" rx="11" ry="12" fill="#18181b"/>` +
        `<ellipse cx="64" cy="96" rx="7" ry="5" fill="#fb7185"/>`,
    ),
  },
  {
    id: "approved-stamp",
    name: "Approved Stamp",
    category: "badges",
    tags: ["verified", "valid", "yes", "seal", "stamp", "checkmark"],
    alt: "Tilted green rubber stamp badge reading APPROVED with a checkmark",
    svgMarkup: svg(
      "Approved rubber stamp badge",
      `<g transform="rotate(-12 64 64)">` +
        `<rect x="10" y="34" width="108" height="60" rx="10" fill="#dcfce7" stroke="#15803d" stroke-width="6"/>` +
        `<rect x="18" y="42" width="92" height="44" rx="6" fill="none" stroke="#15803d" stroke-width="3" stroke-dasharray="6 4"/>` +
        `<path d="M26 65 L35 74 L50 54" fill="none" stroke="#15803d" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<text x="79" y="70" text-anchor="middle" font-family="Arial Black, sans-serif" font-size="14" font-weight="900" fill="#15803d" letter-spacing="0.5">OK!</text>` +
        `</g>`,
    ),
  },
  {
    id: "red-flag",
    name: "Red Flag",
    category: "elements",
    tags: ["warning", "toxic", "danger", "nope", "flag", "alert"],
    alt: "Bold waving crimson flag mounted on a dark angled flagpole",
    svgMarkup: svg(
      "Red warning flag",
      `<line x1="28" y1="112" x2="40" y2="20" stroke="#18181b" stroke-width="8" stroke-linecap="round"/>` +
        `<circle cx="40" cy="18" r="7" fill="#facc15" stroke="#18181b" stroke-width="4"/>` +
        `<path d="M40 26 C58 20 72 34 94 26 L104 66 C82 74 68 60 44 68 Z" fill="#ef4444" stroke="#18181b" stroke-width="5.5" stroke-linejoin="round"/>` +
        `<path d="M52 38 C64 36 74 44 86 40" fill="none" stroke="#fecaca" stroke-width="4" stroke-linecap="round"/>` +
        `<line x1="20" y1="112" x2="42" y2="112" stroke="#18181b" stroke-width="7" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "chef-kiss",
    name: "Chef Kiss",
    category: "reactions",
    tags: ["perfect", "peak", "masterpiece", "delicious", "exquisite", "italian"],
    alt: "Stylized hand pinching fingertips near sparkling red kiss marks",
    svgMarkup: svg(
      "Chef kiss perfection sticker",
      `<circle cx="64" cy="64" r="52" fill="#fef3c7" stroke="#18181b" stroke-width="6"/>` +
        `<path d="M36 86 C34 68 48 54 64 56 C78 58 84 72 78 88 C74 96 42 98 36 86 Z" fill="#fdba74" stroke="#18181b" stroke-width="5" stroke-linejoin="round"/>` +
        `<path d="M48 58 C46 42 62 38 64 54 M64 54 C68 38 82 44 76 60" fill="#fdba74" stroke="#18181b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M84 36 C88 28 98 30 96 40 C104 42 102 52 92 50 C86 48 80 42 84 36 Z" fill="#f43f5e" stroke="#18181b" stroke-width="3.5" stroke-linejoin="round"/>` +
        `<path d="M28 34 L31 42 L39 45 L31 48 L28 56 L25 48 L17 45 L25 42 Z" fill="#facc15" stroke="#18181b" stroke-width="2.5" stroke-linejoin="round"/>` +
        `<circle cx="96" cy="76" r="4" fill="#f43f5e"/>` +
        `<circle cx="102" cy="66" r="2.5" fill="#facc15"/>`,
    ),
  },
  {
    id: "uno-reverse-arrow",
    name: "Reverse Swap",
    category: "elements",
    tags: ["reverse", "no u", "counter", "swap", "flip", "arrows"],
    alt: "Paired curved arrows forming a bold swap loop on a blue badge",
    svgMarkup: svg(
      "Reverse swap curved arrows",
      `<rect x="14" y="14" width="100" height="100" rx="22" fill="#2563eb" stroke="#18181b" stroke-width="6"/>` +
        `<rect x="24" y="24" width="80" height="80" rx="14" fill="#dbeafe" stroke="#1d4ed8" stroke-width="4"/>` +
        `<path d="M36 56 C40 38 66 34 82 46" fill="none" stroke="#1d4ed8" stroke-width="9" stroke-linecap="round"/>` +
        `<polygon points="88,52 72,53 84,36" fill="#1d4ed8" stroke="#18181b" stroke-width="3" stroke-linejoin="round"/>` +
        `<path d="M92 72 C88 90 62 94 46 82" fill="none" stroke="#ef4444" stroke-width="9" stroke-linecap="round"/>` +
        `<polygon points="40,76 56,75 44,92" fill="#ef4444" stroke="#18181b" stroke-width="3" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "lore-scroll",
    name: "Lore Scroll",
    category: "elements",
    tags: ["lore", "story", "backstory", "canon", "scroll", "history"],
    alt: "Rolled parchment scroll with horizontal text lines and a wax seal",
    svgMarkup: svg(
      "Parchment lore scroll",
      `<rect x="26" y="22" width="76" height="84" rx="8" fill="#fef3c7" stroke="#18181b" stroke-width="5.5"/>` +
        `<rect x="18" y="18" width="92" height="18" rx="9" fill="#fde68a" stroke="#18181b" stroke-width="5"/>` +
        `<rect x="18" y="92" width="92" height="18" rx="9" fill="#fde68a" stroke="#18181b" stroke-width="5"/>` +
        `<line x1="40" y1="50" x2="88" y2="50" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>` +
        `<line x1="40" y1="64" x2="88" y2="64" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>` +
        `<line x1="40" y1="78" x2="68" y2="78" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>` +
        `<circle cx="84" cy="80" r="10" fill="#dc2626" stroke="#18181b" stroke-width="3.5"/>`,
    ),
  },
  {
    id: "sparkle-star",
    name: "Sparkle Star",
    category: "badges",
    tags: ["shine", "magic", "highlight", "new", "glow", "star"],
    alt: "Cluster of golden four-point sparkle stars with crisp dark outlines",
    svgMarkup: svg(
      "Golden sparkle stars",
      `<path d="M64 10 L75 49 L114 60 L75 71 L64 110 L53 71 L14 60 L53 49 Z" fill="#fde047" stroke="#18181b" stroke-width="5.5" stroke-linejoin="round"/>` +
        `<path d="M64 26 L70 50 L94 60 L70 70 L64 94 L58 70 L34 60 L58 50 Z" fill="#fef9c3"/>` +
        `<path d="M98 14 L103 27 L116 32 L103 37 L98 50 L93 37 L80 32 L93 27 Z" fill="#facc15" stroke="#18181b" stroke-width="3.5" stroke-linejoin="round"/>` +
        `<path d="M28 84 L32 94 L42 98 L32 102 L28 112 L24 102 L14 98 L24 94 Z" fill="#fbbf24" stroke="#18181b" stroke-width="3.5" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "warning-tape",
    name: "Warning Tape",
    category: "badges",
    tags: ["caution", "hazard", "alert", "tape", "spoiler", "danger"],
    alt: "Diagonal yellow and black striped hazard caution tape banner",
    svgMarkup: svg(
      "Hazard warning tape strip",
      `<g transform="rotate(-10 64 64)">` +
        `<rect x="6" y="42" width="116" height="44" rx="6" fill="#facc15" stroke="#18181b" stroke-width="6"/>` +
        `<polygon points="18,44 36,44 20,84 8,84" fill="#18181b"/>` +
        `<polygon points="48,44 66,44 50,84 32,84" fill="#18181b"/>` +
        `<polygon points="78,44 96,44 80,84 62,84" fill="#18181b"/>` +
        `<polygon points="108,44 120,44 110,84 92,84" fill="#18181b"/>` +
        `<rect x="30" y="53" width="68" height="22" rx="4" fill="#facc15" stroke="#18181b" stroke-width="3.5"/>` +
        `<text x="64" y="69" text-anchor="middle" font-family="Arial Black, sans-serif" font-size="13" font-weight="900" fill="#18181b" letter-spacing="0.6">HOLD ON</text>` +
        `</g>`,
    ),
  },
];

/**
 * Curated emoji picker categories (PRJ-4566).
 */
export const EMOJI_PICKER_CATEGORIES: readonly EmojiPickerCategory[] = [
  { id: "reactions", label: "Reactions", icon: "😂" },
  { id: "hands", label: "Hands", icon: "🙌" },
  { id: "objects", label: "Objects", icon: "🔥" },
  { id: "symbols", label: "Symbols", icon: "✨" },
  { id: "memes", label: "Memes", icon: "💀" },
];

/**
 * Curated Unicode emoji sticker dataset across reactions, hands, objects, symbols, and memes (PRJ-4566).
 */
export const EMOJI_STICKER_ITEMS: readonly EmojiStickerItem[] = [
  // reactions
  { id: "em-joy", emoji: "😂", name: "Tears of Joy", category: "reactions", tags: ["laugh", "funny", "lol", "cry"] },
  { id: "em-sob", emoji: "😭", name: "Loudly Crying", category: "reactions", tags: ["cry", "dramatic", "sad", "laugh"] },
  { id: "em-rofl", emoji: "🤣", name: "Rolling Laugh", category: "reactions", tags: ["rofl", "hilarious", "dead", "funny"] },
  { id: "em-eye-roll", emoji: "🙄", name: "Eye Roll", category: "reactions", tags: ["annoyed", "sarcasm", "sigh", "whatever"] },
  { id: "em-raised-brow", emoji: "🤨", name: "Raised Eyebrow", category: "reactions", tags: ["sus", "doubt", "skeptical", "huh"] },
  { id: "em-thinking", emoji: "🤔", name: "Thinking", category: "reactions", tags: ["hmm", "wonder", "curious", "ponder"] },
  { id: "em-exploding", emoji: "🤯", name: "Exploding Head", category: "reactions", tags: ["mind blown", "shocked", "wow", "amazed"] },
  { id: "em-pleading", emoji: "🥺", name: "Pleading Face", category: "reactions", tags: ["please", "cute", "puppy eyes", "beg"] },
  { id: "em-shades", emoji: "😎", name: "Cool Shades", category: "reactions", tags: ["sunglasses", "chill", "confident", "swag"] },
  { id: "em-hot-sweat", emoji: "😅", name: "Nervous Smile", category: "reactions", tags: ["sweat", "awkward", "phew", "relieved"] },
  { id: "em-steam", emoji: "😤", name: "Huffing Steam", category: "reactions", tags: ["mad", "determined", "frustrated", "angry"] },
  { id: "em-melting", emoji: "🫠", name: "Melting Face", category: "reactions", tags: ["cringe", "embarrassed", "done", "dissolve"] },

  // hands
  { id: "em-thumbs-up", emoji: "👍", name: "Thumbs Up", category: "hands", tags: ["good", "approve", "yes", "nice"] },
  { id: "em-thumbs-down", emoji: "👎", name: "Thumbs Down", category: "hands", tags: ["bad", "nope", "dislike", "no"] },
  { id: "em-clap", emoji: "👏", name: "Clapping Hands", category: "hands", tags: ["applause", "bravo", "emphasis", "clap"] },
  { id: "em-raised-hands", emoji: "🙌", name: "Raised Hands", category: "hands", tags: ["hype", "celebrate", "praise", "yay"] },
  { id: "em-pinched", emoji: "🤌", name: "Pinched Fingers", category: "hands", tags: ["chef kiss", "italian", "perfect", "sass"] },
  { id: "em-ok", emoji: "👌", name: "OK Hand", category: "hands", tags: ["fine", "exact", "nice", "perfect"] },
  { id: "em-pray", emoji: "🙏", name: "Folded Hands", category: "hands", tags: ["please", "thanks", "bless", "respect"] },
  { id: "em-muscle", emoji: "💪", name: "Flexed Bicep", category: "hands", tags: ["strong", "gains", "power", "flex"] },
  { id: "em-salute", emoji: "🫡", name: "Saluting Face", category: "hands", tags: ["yes sir", "respect", "duty", "understood"] },
  { id: "em-point-right", emoji: "👉", name: "Pointing Right", category: "hands", tags: ["this", "look", "direction", "next"] },

  // objects
  { id: "em-fire", emoji: "🔥", name: "Fire", category: "objects", tags: ["lit", "hot", "peak", "flame"] },
  { id: "em-rocket", emoji: "🚀", name: "Rocket", category: "objects", tags: ["launch", "fast", "moon", "boost"] },
  { id: "em-trophy", emoji: "🏆", name: "Trophy", category: "objects", tags: ["win", "champion", "goat", "award"] },
  { id: "em-crown", emoji: "👑", name: "Crown", category: "objects", tags: ["king", "queen", "royal", "best"] },
  { id: "em-camera", emoji: "📸", name: "Camera Flash", category: "objects", tags: ["caught in 4k", "snap", "photo", "receipts"] },
  { id: "em-popcorn", emoji: "🍿", name: "Popcorn", category: "objects", tags: ["drama", "watching", "tea", "movie"] },
  { id: "em-tea", emoji: "☕", name: "Hot Beverage", category: "objects", tags: ["coffee", "tea", "spill", "morning"] },
  { id: "em-megaphone", emoji: "📣", name: "Megaphone", category: "objects", tags: ["announce", "loud", "psa", "say it"] },
  { id: "em-bomb", emoji: "💣", name: "Bomb", category: "objects", tags: ["boom", "drop", "explosive", "truth"] },
  { id: "em-scroll", emoji: "📜", name: "Scroll", category: "objects", tags: ["lore", "ancient", "rules", "story"] },

  // symbols
  { id: "em-sparkles", emoji: "✨", name: "Sparkles", category: "symbols", tags: ["shine", "magic", "aesthetic", "glow"] },
  { id: "em-100", emoji: "💯", name: "Hundred Points", category: "symbols", tags: ["real", "facts", "perfect", "keep it 100"] },
  { id: "em-warning", emoji: "⚠️", name: "Warning Sign", category: "symbols", tags: ["caution", "alert", "hazard", "danger"] },
  { id: "em-check", emoji: "✅", name: "Check Mark", category: "symbols", tags: ["done", "verified", "approved", "yes"] },
  { id: "em-cross", emoji: "❌", name: "Cross Mark", category: "symbols", tags: ["no", "wrong", "reject", "cancel"] },
  { id: "em-red-flag", emoji: "🚩", name: "Triangular Flag", category: "symbols", tags: ["red flag", "toxic", "warning", "run"] },
  { id: "em-lightning", emoji: "⚡", name: "High Voltage", category: "symbols", tags: ["energy", "fast", "shock", "bolt"] },
  { id: "em-heart", emoji: "❤️", name: "Red Heart", category: "symbols", tags: ["love", "like", "wholesome", "fav"] },
  { id: "em-boom", emoji: "💥", name: "Collision", category: "symbols", tags: ["impact", "bam", "pow", "crash"] },
  { id: "em-question", emoji: "❓", name: "Question Mark", category: "symbols", tags: ["what", "confused", "why", "ask"] },

  // memes
  { id: "em-skull", emoji: "💀", name: "Skull", category: "memes", tags: ["dead", "im dead", "funny", "rip"] },
  { id: "em-clown", emoji: "🤡", name: "Clown Face", category: "memes", tags: ["fool", "joke", "honk", "oops"] },
  { id: "em-cap", emoji: "🧢", name: "Billed Cap", category: "memes", tags: ["cap", "no cap", "lie", "fake"] },
  { id: "em-moai", emoji: "🗿", name: "Moai Statue", category: "memes", tags: ["stone face", "deadpan", "bruh", "chad"] },
  { id: "em-eyes", emoji: "👀", name: "Eyes", category: "memes", tags: ["looking", "side eye", "tea", "notice"] },
  { id: "em-goat", emoji: "🐐", name: "Goat", category: "memes", tags: ["greatest", "legend", "best", "mvp"] },
  { id: "em-snail", emoji: "🐌", name: "Snail", category: "memes", tags: ["slow", "late", "delay", "wait"] },
  { id: "em-trash", emoji: "🗑️", name: "Wastebasket", category: "memes", tags: ["garbage", "bin", "bad take", "delete"] },
  { id: "em-brain", emoji: "🧠", name: "Brain", category: "memes", tags: ["big brain", "smart", "lore", "think"] },
  { id: "em-ghost", emoji: "👻", name: "Ghost", category: "memes", tags: ["ghosted", "boo", "disappear", "spooky"] },
];

/**
 * Case-insensitive search across emoji name, tags, emoji character, and category (PRJ-4566).
 * Treats empty/whitespace category or `"all"` (case-insensitive) as unfiltered.
 */
export function searchEmojiStickers(
  query: string,
  category?: string,
): EmojiStickerItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedCategory = category?.trim().toLowerCase() ?? "";
  const filterByCategory =
    normalizedCategory.length > 0 && normalizedCategory !== "all";

  return EMOJI_STICKER_ITEMS.filter((item) => {
    if (filterByCategory && item.category.toLowerCase() !== normalizedCategory) {
      return false;
    }

    if (normalizedQuery.length === 0) {
      return true;
    }

    if (item.emoji.includes(normalizedQuery)) {
      return true;
    }

    if (item.name.toLowerCase().includes(normalizedQuery)) {
      return true;
    }

    if (item.category.toLowerCase().includes(normalizedQuery)) {
      return true;
    }

    return item.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery));
  });
}
