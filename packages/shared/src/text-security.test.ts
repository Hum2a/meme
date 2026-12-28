import { describe, expect, it } from 'vitest';
import {
  detectMixedScriptHomoglyph,
  escapeHtmlText,
  isSvgContentSafe,
  stripBidiOverrides,
} from './text-security.js';

describe('escapeHtmlText (PRJ-5011)', () => {
  it('escapes all five HTML special characters', () => {
    expect(escapeHtmlText(`<script>alert("x" & 'y')</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;',
    );
  });

  it('escapes ampersands without double-escaping subsequent entities', () => {
    expect(escapeHtmlText('a & b < c > d "e" \'f\'')).toBe(
      'a &amp; b &lt; c &gt; d &quot;e&quot; &#39;f&#39;',
    );
  });

  it('leaves safe plain text unchanged', () => {
    expect(escapeHtmlText('hello world 123')).toBe('hello world 123');
    expect(escapeHtmlText('')).toBe('');
  });
});

describe('stripBidiOverrides (PRJ-5017)', () => {
  it('removes RLO/LRO/LRE/RLE/PDF override characters', () => {
    const spoofed = 'report\u202Egpj.exe\u202C';
    expect(stripBidiOverrides(spoofed)).toBe('reportgpj.exe');
    expect(stripBidiOverrides('\u202A\u202B\u202C\u202D\u202Eabc')).toBe('abc');
  });

  it('removes bidi isolate and directional mark characters', () => {
    const input = '\u2066admin\u2069\u2067\u2068\u200E\u200F\u061C_user';
    expect(stripBidiOverrides(input)).toBe('admin_user');
  });

  it('leaves normal text untouched', () => {
    expect(stripBidiOverrides('hello_world.png')).toBe('hello_world.png');
  });
});

describe('detectMixedScriptHomoglyph (PRJ-5017)', () => {
  it('flags mixed Latin and Cyrillic inside a single token', () => {
    // Cyrillic 'а' (U+0430) in "pаypal"
    expect(detectMixedScriptHomoglyph('p\u0430ypal')).toBe(true);
    expect(detectMixedScriptHomoglyph('@admin_\u0430lert')).toBe(true);
  });

  it('flags mixed Latin and Greek inside a single token', () => {
    // Greek omicron 'ο' (U+03BF) in "οk"
    expect(detectMixedScriptHomoglyph('\u03BFk')).toBe(true);
  });

  it('allows normal single-script strings and separate-token multilingual text', () => {
    expect(detectMixedScriptHomoglyph('paypal')).toBe(false);
    expect(detectMixedScriptHomoglyph('Привет мир')).toBe(false);
    expect(detectMixedScriptHomoglyph('Ελλάδα')).toBe(false);
    expect(detectMixedScriptHomoglyph('hello мир')).toBe(false);
    expect(detectMixedScriptHomoglyph('12345')).toBe(false);
    expect(detectMixedScriptHomoglyph('')).toBe(false);
  });
});

describe('isSvgContentSafe (PRJ-5012)', () => {
  it('accepts clean minimal SVG markup', () => {
    const safeSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<defs><path id="p" d="M10 10 H 90"/></defs>' +
      '<use href="#p" fill="#000"/>' +
      '</svg>';
    expect(isSvgContentSafe(safeSvg)).toEqual({ safe: true, reasons: [] });
  });

  it('rejects <script> tags', () => {
    const res = isSvgContentSafe('<svg><script>alert(1)</script></svg>');
    expect(res.safe).toBe(false);
    expect(res.reasons.some((r) => r.includes('<script>'))).toBe(true);
  });

  it('rejects onload= and other inline event handlers', () => {
    const res = isSvgContentSafe('<svg onload="alert(1)"></svg>');
    expect(res.safe).toBe(false);
    expect(res.reasons.some((r) => r.includes('onload='))).toBe(true);
  });

  it('rejects <foreignObject> and <iframe>', () => {
    const fo = isSvgContentSafe('<svg><foreignObject><div>x</div></foreignObject></svg>');
    expect(fo.safe).toBe(false);
    expect(fo.reasons.some((r) => r.includes('<foreignObject>'))).toBe(true);

    const iframe = isSvgContentSafe('<svg><iframe src="https://evil.test"></iframe></svg>');
    expect(iframe.safe).toBe(false);
    expect(iframe.reasons.some((r) => r.includes('<iframe>'))).toBe(true);
  });

  it('rejects javascript: URIs and external href references', () => {
    const js = isSvgContentSafe('<svg><a href="javascript:alert(1)">click</a></svg>');
    expect(js.safe).toBe(false);
    expect(js.reasons.some((r) => r.includes('javascript:'))).toBe(true);

    const ext = isSvgContentSafe('<svg><image href="https://evil.test/track.png"/></svg>');
    expect(ext.safe).toBe(false);
    expect(ext.reasons.some((r) => r.includes('external href'))).toBe(true);

    const protoRel = isSvgContentSafe('<svg><use xlink:href="//evil.test/x.svg#a"/></svg>');
    expect(protoRel.safe).toBe(false);
    expect(protoRel.reasons.some((r) => r.includes('external href'))).toBe(true);
  });
});
