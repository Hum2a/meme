/**
 * Text security helpers for stored-XSS defense, SVG sanitization policy,
 * and bidi/homoglyph spoofing detection (PRJ-5011, PRJ-5012, PRJ-5017).
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const HTML_ESCAPE_RE = /[&<>"']/g;

/**
 * Escapes HTML special characters (`&`, `<`, `>`, `"`, `'`) to prevent
 * stored or reflected XSS when interpolating untrusted text into HTML (PRJ-5011).
 */
export function escapeHtmlText(input: string): string {
  return input.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Unicode bidirectional override, embedding, pop, mark, and isolate control
 * characters commonly abused to spoof filenames and handles (PRJ-5017):
 * - U+202A–U+202E (LRE, RLE, PDF, LRO, RLO)
 * - U+2066–U+2069 (LRI, RLI, FSI, PDI)
 * - U+200E (LRM), U+200F (RLM), U+061C (ALM)
 */
const BIDI_CONTROL_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;

/**
 * Strips Unicode bidirectional override/isolate control characters from text (PRJ-5017).
 */
export function stripBidiOverrides(input: string): string {
  return input.replace(BIDI_CONTROL_RE, '');
}

const LATIN_SCRIPT_RE = /\p{Script=Latin}/u;
const CYRILLIC_SCRIPT_RE = /\p{Script=Cyrillic}/u;
const GREEK_SCRIPT_RE = /\p{Script=Greek}/u;

/**
 * Detects whether any single whitespace-delimited identifier token mixes
 * Latin characters with Cyrillic or Greek characters (homoglyph impersonation) (PRJ-5017).
 */
export function detectMixedScriptHomoglyph(input: string): boolean {
  const tokens = input.split(/\s+/);
  for (const token of tokens) {
    if (!token) continue;
    const hasLatin = LATIN_SCRIPT_RE.test(token);
    if (!hasLatin) continue;
    if (CYRILLIC_SCRIPT_RE.test(token) || GREEK_SCRIPT_RE.test(token)) {
      return true;
    }
  }
  return false;
}

export interface SvgSafetyResult {
  safe: boolean;
  reasons: string[];
}

const SVG_POLICY_RULES: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /<script\b/i, reason: 'Contains disallowed <script> element' },
  { pattern: /<foreignObject\b/i, reason: 'Contains disallowed <foreignObject> element' },
  { pattern: /<iframe\b/i, reason: 'Contains disallowed <iframe> element' },
  { pattern: /\bonload\s*=/i, reason: 'Contains disallowed onload= event handler' },
  { pattern: /\bon[a-z]+\s*=/i, reason: 'Contains disallowed inline event handler' },
  { pattern: /javascript\s*:/i, reason: 'Contains disallowed javascript: URI' },
  {
    pattern: /\b(?:xlink:)?href\s*=\s*["']?\s*(?:https?:)?\/\//i,
    reason: 'Contains disallowed external href reference',
  },
];

/**
 * Quick policy gate for untrusted SVG content (PRJ-5012).
 * Rejects `<script>`, inline event handlers (`onload=`, etc.), `<foreignObject>`,
 * `<iframe>`, `javascript:` URIs, and external `href` references.
 */
export function isSvgContentSafe(svg: string): SvgSafetyResult {
  const reasons: string[] = [];
  for (const rule of SVG_POLICY_RULES) {
    if (rule.pattern.test(svg) && !reasons.includes(rule.reason)) {
      reasons.push(rule.reason);
    }
  }
  return {
    safe: reasons.length === 0,
    reasons,
  };
}
