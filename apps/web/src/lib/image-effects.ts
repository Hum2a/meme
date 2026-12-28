export const FILTER_PRESETS = [
  "none",
  "bw",
  "sepia",
  "vivid",
  "faded",
  "duotone",
  "invert",
] as const;

export type FilterPreset = (typeof FILTER_PRESETS)[number];

export type RgbTuple = [number, number, number];

export interface FilterPresetOptions {
  /** Blend factor between original and filtered pixels (0..1, default 1). */
  intensity?: number;
  /** Shadow color for the `duotone` preset (default [24, 32, 92]). */
  duotoneShadow?: RgbTuple;
  /** Highlight color for the `duotone` preset (default [255, 196, 84]). */
  duotoneHighlight?: RgbTuple;
}

export interface DeepFriedOptions {
  /** Saturation multiplier (default 2.4). */
  saturation?: number;
  /** Contrast multiplier around midpoint 128 (default 1.65). */
  contrast?: number;
  /** Warm tint strength (0..1, default 0.25). */
  warmth?: number;
  /** Symmetric noise amplitude in channel units (default 28). */
  noise?: number;
  /** Deterministic PRNG seed (default 42). */
  seed?: number;
}

export interface LightLeakOptions {
  /** Normalized horizontal origin (0..1, default 0). */
  originX?: number;
  /** Normalized vertical origin (0..1, default 0). */
  originY?: number;
  /** Normalized radius relative to canvas diagonal (default 0.85). */
  radius?: number;
  /** Overlay RGB tint (default [255, 140, 60]). */
  color?: RgbTuple;
  /** Overlay blend strength (0..1, default 0.55). */
  intensity?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AspectFillGeometry {
  /** Cover-scaled rect that fills the destination completely (for blurred/extended backdrop). */
  background: Rect;
  /** Contain-scaled rect that fits the entire source inside the destination. */
  foreground: Rect;
}

const DEFAULT_DUOTONE_SHADOW: RgbTuple = [24, 32, 92];
const DEFAULT_DUOTONE_HIGHLIGHT: RgbTuple = [255, 196, 84];
const DEFAULT_LIGHT_LEAK_COLOR: RgbTuple = [255, 140, 60];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function luminance(r: number, g: number, b: number): number {
  if (r === g && g === b) return r;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Deterministic Mulberry32 PRNG returning values in [0, 1). */
function createSeededRng(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function applySaturationAndContrast(
  r: number,
  g: number,
  b: number,
  saturation: number,
  contrast: number
): RgbTuple {
  const lum = luminance(r, g, b);
  const sr = lum + (r - lum) * saturation;
  const sg = lum + (g - lum) * saturation;
  const sb = lum + (b - lum) * saturation;

  return [
    (sr - 128) * contrast + 128,
    (sg - 128) * contrast + 128,
    (sb - 128) * contrast + 128,
  ];
}

function getUsablePixelCount(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): number {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    pixels.length < 4
  ) {
    return 0;
  }
  return Math.min(Math.floor(width) * Math.floor(height), Math.floor(pixels.length / 4));
}

/**
 * Returns a CSS `filter` string approximating a preset for lightweight previews.
 */
export function getFilterCssPreview(preset: FilterPreset): string {
  switch (preset) {
    case "none":
      return "none";
    case "bw":
      return "grayscale(100%)";
    case "sepia":
      return "sepia(100%)";
    case "vivid":
      return "saturate(145%) contrast(112%)";
    case "faded":
      return "contrast(82%) brightness(108%) saturate(75%)";
    case "duotone":
      return "grayscale(100%) sepia(100%) hue-rotate(190deg) saturate(160%)";
    case "invert":
      return "invert(100%)";
  }
}

/**
 * Pure RGBA filter preset processor.
 * Returns a new Uint8ClampedArray with the preset applied while preserving alpha
 * and never mutating the input buffer.
 */
export function applyFilterPreset(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  preset: FilterPreset,
  options?: FilterPresetOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const pixelCount = getUsablePixelCount(pixels, width, height);
  if (pixelCount === 0 || preset === "none") {
    return out;
  }

  const intensity = clamp(options?.intensity ?? 1, 0, 1);
  if (intensity === 0) {
    return out;
  }

  const shadow = options?.duotoneShadow ?? DEFAULT_DUOTONE_SHADOW;
  const highlight = options?.duotoneHighlight ?? DEFAULT_DUOTONE_HIGHLIGHT;

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];

    let nr = r;
    let ng = g;
    let nb = b;

    switch (preset) {
      case "bw": {
        const lum = luminance(r, g, b);
        nr = lum;
        ng = lum;
        nb = lum;
        break;
      }
      case "sepia": {
        nr = 0.393 * r + 0.769 * g + 0.189 * b;
        ng = 0.349 * r + 0.686 * g + 0.168 * b;
        nb = 0.272 * r + 0.534 * g + 0.131 * b;
        break;
      }
      case "vivid": {
        [nr, ng, nb] = applySaturationAndContrast(r, g, b, 1.45, 1.12);
        break;
      }
      case "faded": {
        const [sr, sg, sb] = applySaturationAndContrast(r, g, b, 0.75, 0.82);
        nr = sr + 24;
        ng = sg + 20;
        nb = sb + 18;
        break;
      }
      case "duotone": {
        const t = luminance(r, g, b) / 255;
        nr = shadow[0] + (highlight[0] - shadow[0]) * t;
        ng = shadow[1] + (highlight[1] - shadow[1]) * t;
        nb = shadow[2] + (highlight[2] - shadow[2]) * t;
        break;
      }
      case "invert": {
        nr = 255 - r;
        ng = 255 - g;
        nb = 255 - b;
        break;
      }
    }

    if (intensity < 1) {
      out[i] = clampByte(r + (nr - r) * intensity);
      out[i + 1] = clampByte(g + (ng - g) * intensity);
      out[i + 2] = clampByte(b + (nb - b) * intensity);
    } else {
      out[i] = clampByte(nr);
      out[i + 1] = clampByte(ng);
      out[i + 2] = clampByte(nb);
    }
    // Alpha preserved via initial buffer copy.
  }

  return out;
}

/**
 * Pure RGBA horizontal RGB-split / chromatic aberration glitch filter.
 * Shifts the red channel horizontally by `-offsetPx` and the blue channel by
 * `+offsetPx` (clamped to image bounds), leaving green and alpha untouched.
 */
export function applyRgbSplit(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  offsetPx: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0 || pixels.length < 4) {
    return out;
  }

  const offset = Number.isFinite(offsetPx) ? Math.round(offsetPx) : 0;
  if (offset === 0) {
    return out;
  }

  for (let y = 0; y < h; y += 1) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x += 1) {
      const dst = (rowOffset + x) * 4;
      if (dst + 3 >= pixels.length) {
        return out;
      }

      const rx = clamp(x - offset, 0, w - 1);
      const bx = clamp(x + offset, 0, w - 1);
      const rIdx = (rowOffset + rx) * 4;
      const bIdx = (rowOffset + bx) * 4;

      if (rIdx < pixels.length) {
        out[dst] = pixels[rIdx];
      }
      if (bIdx + 2 < pixels.length) {
        out[dst + 2] = pixels[bIdx + 2];
      }
      // Green and alpha preserved from initial copy.
    }
  }

  return out;
}

/**
 * Pure RGBA posterize filter that quantizes each RGB channel to `levels`
 * evenly spaced discrete values (clamped to [2, 256]). Alpha is preserved.
 */
export function applyPosterize(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  levels = 4
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const pixelCount = getUsablePixelCount(pixels, width, height);
  if (pixelCount === 0) {
    return out;
  }

  const n = Math.floor(clamp(levels, 2, 256));
  const step = 255 / (n - 1);

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    out[i] = clampByte(Math.round(pixels[i] / step) * step);
    out[i + 1] = clampByte(Math.round(pixels[i + 1] / step) * step);
    out[i + 2] = clampByte(Math.round(pixels[i + 2] / step) * step);
  }

  return out;
}

/**
 * Pure RGBA binary threshold filter using BT.601 luminance.
 * Pixels with luminance >= `cutoff` become white (255, 255, 255); otherwise
 * black (0, 0, 0). Alpha is preserved.
 */
export function applyThreshold(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  cutoff = 128
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const pixelCount = getUsablePixelCount(pixels, width, height);
  if (pixelCount === 0) {
    return out;
  }

  const threshold = clamp(cutoff, 0, 255);

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    const value = luminance(pixels[i], pixels[i + 1], pixels[i + 2]) >= threshold ? 255 : 0;
    out[i] = value;
    out[i + 1] = value;
    out[i + 2] = value;
  }

  return out;
}

/**
 * Pure RGBA monochrome halftone dot-grid approximation.
 * Computes the average luminance of each `cellSize × cellSize` cell and draws a
 * centered black dot whose radius grows as the cell gets darker. Alpha is preserved.
 */
export function applyHalftone(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  cellSize = 6
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0 || pixels.length < 4) {
    return out;
  }

  const size = Number.isFinite(cellSize) && cellSize >= 2 ? Math.floor(cellSize) : 2;

  for (let cy0 = 0; cy0 < h; cy0 += size) {
    const cy1 = Math.min(h, cy0 + size);
    const centerY = (cy0 + cy1 - 1) / 2;

    for (let cx0 = 0; cx0 < w; cx0 += size) {
      const cx1 = Math.min(w, cx0 + size);
      const centerX = (cx0 + cx1 - 1) / 2;

      let lumSum = 0;
      let count = 0;

      for (let y = cy0; y < cy1; y += 1) {
        for (let x = cx0; x < cx1; x += 1) {
          const i = (y * w + x) * 4;
          if (i + 3 >= pixels.length) continue;
          lumSum += luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
          count += 1;
        }
      }

      if (count === 0) continue;

      const avgLum = lumSum / count;
      const darkness = clamp(1 - avgLum / 255, 0, 1);
      const maxRadius = size * 0.5;
      const dotRadius = maxRadius * Math.sqrt(darkness);

      for (let y = cy0; y < cy1; y += 1) {
        for (let x = cx0; x < cx1; x += 1) {
          const i = (y * w + x) * 4;
          if (i + 3 >= out.length) continue;
          const dx = x - centerX;
          const dy = y - centerY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const ink = dotRadius > 0 && dist <= dotRadius ? 0 : 255;
          out[i] = ink;
          out[i + 1] = ink;
          out[i + 2] = ink;
        }
      }
    }
  }

  return out;
}

/**
 * Pure RGBA "deep-fried" meme preset combining high saturation, strong contrast,
 * a warm orange/red tint, and subtle deterministic grain. Alpha is preserved.
 */
export function applyDeepFried(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options?: DeepFriedOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const pixelCount = getUsablePixelCount(pixels, width, height);
  if (pixelCount === 0) {
    return out;
  }

  const saturation = clamp(options?.saturation ?? 2.4, 0, 10);
  const contrast = clamp(options?.contrast ?? 1.65, 0, 10);
  const warmth = clamp(options?.warmth ?? 0.25, 0, 1);
  const noise = clamp(options?.noise ?? 28, 0, 128);
  const rng = createSeededRng(options?.seed ?? 42);

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    let [r, g, b] = applySaturationAndContrast(
      pixels[i],
      pixels[i + 1],
      pixels[i + 2],
      saturation,
      contrast
    );

    if (warmth > 0) {
      r += 70 * warmth;
      g += 20 * warmth;
      b -= 45 * warmth;
    }

    if (noise > 0) {
      const delta = (rng() * 2 - 1) * noise;
      r += delta;
      g += delta * 0.85;
      b += delta * 0.7;
    }

    out[i] = clampByte(r);
    out[i + 1] = clampByte(g);
    out[i + 2] = clampByte(b);
  }

  return out;
}

/**
 * Pure RGBA radial vignette darkening filter.
 * Pixels inside normalized `radius` (0..1) remain bright; beyond it they darken
 * smoothly toward black up to `strength` (0..1) at the corners. Alpha is preserved.
 */
export function applyVignette(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 0.6,
  radius = 0.5
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0 || pixels.length < 4) {
    return out;
  }

  const s = clamp(strength, 0, 1);
  const rInner = clamp(radius, 0, 1);
  if (s === 0) {
    return out;
  }

  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  if (maxDist === 0) {
    return out;
  }

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (i + 3 >= pixels.length) {
        return out;
      }

      const dx = x - cx;
      const dy = y - cy;
      const normDist = Math.sqrt(dx * dx + dy * dy) / maxDist;

      let darken = 0;
      if (normDist > rInner) {
        const span = Math.max(1e-6, 1 - rInner);
        const t = clamp((normDist - rInner) / span, 0, 1);
        const smooth = t * t * (3 - 2 * t);
        darken = smooth * s;
      }

      const factor = 1 - darken;
      out[i] = clampByte(pixels[i] * factor);
      out[i + 1] = clampByte(pixels[i + 1] * factor);
      out[i + 2] = clampByte(pixels[i + 2] * factor);
    }
  }

  return out;
}

/**
 * Pure RGBA deterministic seeded monochrome film grain filter.
 * Identical `seed` values always produce identical output. Alpha is preserved.
 */
export function applyGrain(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 20,
  seed = 1337
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const pixelCount = getUsablePixelCount(pixels, width, height);
  if (pixelCount === 0) {
    return out;
  }

  const amp = clamp(amount, 0, 255);
  if (amp === 0) {
    return out;
  }

  const rng = createSeededRng(seed);

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    const delta = (rng() * 2 - 1) * amp;
    out[i] = clampByte(pixels[i] + delta);
    out[i + 1] = clampByte(pixels[i + 1] + delta);
    out[i + 2] = clampByte(pixels[i + 2] + delta);
  }

  return out;
}

/**
 * Pure RGBA radial light-leak overlay using screen blending.
 * Blends a soft warm (or custom) radial glow anchored at `(originX, originY)`
 * over the RGB channels while preserving alpha.
 */
export function applyLightLeak(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options?: LightLeakOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0 || pixels.length < 4) {
    return out;
  }

  const originX = clamp(options?.originX ?? 0, 0, 1) * (w - 1);
  const originY = clamp(options?.originY ?? 0, 0, 1) * (h - 1);
  const radiusNorm = clamp(options?.radius ?? 0.85, 0.01, 4);
  const intensity = clamp(options?.intensity ?? 0.55, 0, 1);
  const [cr, cg, cb] = options?.color ?? DEFAULT_LIGHT_LEAK_COLOR;

  if (intensity === 0) {
    return out;
  }

  const diagonal = Math.max(1, Math.sqrt(w * w + h * h));
  const radiusPx = radiusNorm * diagonal;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (i + 3 >= pixels.length) {
        return out;
      }

      const dx = x - originX;
      const dy = y - originY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist >= radiusPx) {
        continue;
      }

      const t = 1 - dist / radiusPx;
      const falloff = t * t * intensity;

      const lr = cr * falloff;
      const lg = cg * falloff;
      const lb = cb * falloff;

      // Screen blend: 1 - (1 - a)(1 - b)
      out[i] = clampByte(255 - ((255 - pixels[i]) * (255 - lr)) / 255);
      out[i + 1] = clampByte(255 - ((255 - pixels[i + 1]) * (255 - lg)) / 255);
      out[i + 2] = clampByte(255 - ((255 - pixels[i + 2]) * (255 - lb)) / 255);
    }
  }

  return out;
}

/**
 * Computes centered `background` (cover) and `foreground` (contain) geometry
 * for extending an image into a target aspect ratio with a blurred/filled backdrop.
 */
export function computeAspectFillGeometry(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number
): AspectFillGeometry {
  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    !Number.isFinite(dstWidth) ||
    !Number.isFinite(dstHeight) ||
    srcWidth <= 0 ||
    srcHeight <= 0 ||
    dstWidth <= 0 ||
    dstHeight <= 0
  ) {
    const empty: Rect = { x: 0, y: 0, width: 0, height: 0 };
    return { background: { ...empty }, foreground: { ...empty } };
  }

  const coverScale = Math.max(dstWidth / srcWidth, dstHeight / srcHeight);
  const bgWidth = srcWidth * coverScale;
  const bgHeight = srcHeight * coverScale;

  const containScale = Math.min(dstWidth / srcWidth, dstHeight / srcHeight);
  const fgWidth = srcWidth * containScale;
  const fgHeight = srcHeight * containScale;

  return {
    background: {
      x: (dstWidth - bgWidth) / 2,
      y: (dstHeight - bgHeight) / 2,
      width: bgWidth,
      height: bgHeight,
    },
    foreground: {
      x: (dstWidth - fgWidth) / 2,
      y: (dstHeight - fgHeight) / 2,
      width: fgWidth,
      height: fgHeight,
    },
  };
}
