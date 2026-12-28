export interface EmojiItem {
  symbol: string;
  label: string;
}

export interface EmojiCategory {
  id: "reactions" | "lore-chaos" | "arrows-ui";
  label: string;
  items: readonly EmojiItem[];
}

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: "reactions",
    label: "Reactions",
    items: [
      { symbol: "😂", label: "Laughing" },
      { symbol: "😭", label: "Crying" },
      { symbol: "💀", label: "Skull" },
      { symbol: "🔥", label: "Fire" },
      { symbol: "👀", label: "Eyes" },
      { symbol: "🤡", label: "Clown" },
      { symbol: "🗿", label: "Moai" },
      { symbol: "🫠", label: "Melting" },
      { symbol: "🫡", label: "Salute" },
      { symbol: "🤝", label: "Handshake" },
      { symbol: "🙃", label: "Upside down" },
      { symbol: "😤", label: "Steaming" },
    ],
  },
  {
    id: "lore-chaos",
    label: "Lore & Chaos",
    items: [
      { symbol: "🧠", label: "Big brain" },
      { symbol: "🚨", label: "Alert" },
      { symbol: "⚡", label: "Lightning" },
      { symbol: "🌀", label: "Spiral" },
      { symbol: "👑", label: "Crown" },
      { symbol: "🍿", label: "Popcorn" },
      { symbol: "☕", label: "Tea" },
      { symbol: "🫠", label: "Unraveling" },
      { symbol: "🎭", label: "Drama" },
      { symbol: "🐸", label: "Frog" },
      { symbol: "✨", label: "Sparkles" },
      { symbol: "💯", label: "100" },
    ],
  },
  {
    id: "arrows-ui",
    label: "Arrows & UI",
    items: [
      { symbol: "→", label: "Right arrow" },
      { symbol: "←", label: "Left arrow" },
      { symbol: "↑", label: "Up arrow" },
      { symbol: "↓", label: "Down arrow" },
      { symbol: "↗", label: "Up-right arrow" },
      { symbol: "➜", label: "Heavy arrow" },
      { symbol: "▸", label: "Pointer" },
      { symbol: "✓", label: "Check" },
      { symbol: "✗", label: "Cross" },
      { symbol: "★", label: "Star" },
      { symbol: "•", label: "Bullet" },
      { symbol: "⚠", label: "Warning" },
    ],
  },
] as const;

export interface RichTextSegment {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
}

function pushSegment(
  segments: RichTextSegment[],
  text: string,
  bold: boolean,
  italic: boolean,
  code: boolean,
): void {
  if (!text) return;
  const prev = segments[segments.length - 1];
  if (
    prev &&
    prev.bold === bold &&
    prev.italic === italic &&
    prev.code === code
  ) {
    prev.text += text;
    return;
  }
  segments.push({ text, bold, italic, code });
}

/**
 * Parses inline markdown-style `**bold**`, `*italic*`, and `` `code` `` spans
 * into typed rich text segments. Unclosed markers are kept as plain text.
 */
export function parseRichTextSegments(input: string): RichTextSegment[] {
  if (!input) return [];

  const segments: RichTextSegment[] = [];
  let i = 0;

  while (i < input.length) {
    // Code span: `...`
    if (input[i] === "`") {
      const closeIdx = input.indexOf("`", i + 1);
      if (closeIdx > i + 1) {
        pushSegment(segments, input.slice(i + 1, closeIdx), false, false, true);
        i = closeIdx + 1;
        continue;
      }
      pushSegment(segments, "`", false, false, false);
      i += 1;
      continue;
    }

    // Bold span: **...**
    if (input[i] === "*" && input[i + 1] === "*") {
      const closeIdx = input.indexOf("**", i + 2);
      if (closeIdx > i + 2) {
        pushSegment(segments, input.slice(i + 2, closeIdx), true, false, false);
        i = closeIdx + 2;
        continue;
      }
      pushSegment(segments, "**", false, false, false);
      i += 2;
      continue;
    }

    // Italic span: *...*
    if (input[i] === "*") {
      const closeIdx = input.indexOf("*", i + 1);
      if (closeIdx > i + 1) {
        pushSegment(segments, input.slice(i + 1, closeIdx), false, true, false);
        i = closeIdx + 1;
        continue;
      }
      pushSegment(segments, "*", false, false, false);
      i += 1;
      continue;
    }

    // Consume plain text until next potential marker
    let next = i + 1;
    while (next < input.length && input[next] !== "*" && input[next] !== "`") {
      next += 1;
    }
    pushSegment(segments, input.slice(i, next), false, false, false);
    i = next;
  }

  return segments;
}

export interface FindReplaceOptions {
  caseSensitive?: boolean;
}

export interface FindReplaceResult<T extends { text: string }> {
  layers: T[];
  totalReplacements: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replaces all literal occurrences of `find` with `replace` across layer text
 * without mutating the input array or layer objects.
 */
export function findAndReplaceLayers<T extends { text: string }>(
  layers: readonly T[],
  find: string,
  replace: string,
  options?: FindReplaceOptions,
): FindReplaceResult<T> {
  if (!find) {
    return { layers: layers.slice(), totalReplacements: 0 };
  }

  const flags = options?.caseSensitive ? "g" : "gi";
  const pattern = new RegExp(escapeRegExp(find), flags);
  let totalReplacements = 0;

  const updated = layers.map((layer) => {
    let layerReplacements = 0;
    const nextText = layer.text.replace(pattern, () => {
      layerReplacements += 1;
      return replace;
    });

    if (layerReplacements === 0) {
      return layer;
    }

    totalReplacements += layerReplacements;
    return { ...layer, text: nextText };
  });

  return { layers: updated, totalReplacements };
}

export const ALLOWED_FONT_EXTENSIONS = [
  ".woff2",
  ".woff",
  ".ttf",
  ".otf",
] as const;

export const MAX_FONT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type FontValidationResult =
  | {
      ok: true;
      familyName: string;
      extension: (typeof ALLOWED_FONT_EXTENSIONS)[number];
    }
  | {
      ok: false;
      error: string;
    };

function deriveFontFamilyName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  const cleaned = base
    .replace(/[_-]+/g, " ")
    .replace(/[^a-zA-Z0-9 ]+/g, "")
    .trim()
    .replace(/\s+/g, " ");
  return cleaned || "CustomFont";
}

/**
 * Validates a user-uploaded font file (`.woff2`, `.woff`, `.ttf`, `.otf`, <= 5 MB)
 * and requires a non-empty licence/rights attestation note.
 */
export function validateCustomFontFile(
  file: { name: string; size: number },
  licenseNote: string,
): FontValidationResult {
  const lowerName = file.name.trim().toLowerCase();
  const matchedExt = ALLOWED_FONT_EXTENSIONS.find((ext) =>
    lowerName.endsWith(ext),
  );

  if (!matchedExt) {
    return {
      ok: false,
      error: `Unsupported font format. Allowed formats: ${ALLOWED_FONT_EXTENSIONS.join(", ")}.`,
    };
  }

  if (file.size <= 0) {
    return {
      ok: false,
      error: "Font file is empty.",
    };
  }

  if (file.size > MAX_FONT_FILE_BYTES) {
    return {
      ok: false,
      error: "Font file exceeds the 5 MB size limit.",
    };
  }

  if (!licenseNote.trim()) {
    return {
      ok: false,
      error:
        "A licence note is required (confirm original, licensed, or CC0 font rights).",
    };
  }

  return {
    ok: true,
    familyName: deriveFontFamilyName(file.name),
    extension: matchedExt,
  };
}
