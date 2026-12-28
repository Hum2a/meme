import type { MemeDocument } from "@meme/shared";

export type ReplaceImageResult<T extends MemeDocument = MemeDocument> =
  | { ok: true; doc: T }
  | { ok: false; error: string };

export interface ColorKeyBgRemovalOptions {
  targetRgb: [number, number, number];
  tolerance: number;
  feather?: number;
}

export interface SpotHealOptions {
  cx: number;
  cy: number;
  radius: number;
}

const ALLOWED_IMAGE_URL_PREFIXES = ["data:image/", "https://", "/cdn/"] as const;

function isAllowedImageUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return ALLOWED_IMAGE_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Shallow-clones a MemeDocument with a new `customBackgroundDataUrl` while
 * strictly preserving `imageCrop`, `imageMask`, `imageAdjustments`, `width`,
 * `height`, and all `layers`. Rejects empty or disallowed URL schemes.
 */
export function replaceImagePreservingTransforms<T extends MemeDocument>(
  doc: T,
  newDataUrl: string
): ReplaceImageResult<T> {
  if (typeof newDataUrl !== "string") {
    return { ok: false, error: "Image URL must be a string." };
  }

  const trimmed = newDataUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "Image URL must not be empty." };
  }

  if (!isAllowedImageUrl(trimmed)) {
    return {
      ok: false,
      error: "Image URL must start with data:image/, https://, or /cdn/.",
    };
  }

  const nextDoc: T = {
    ...doc,
    customBackgroundDataUrl: trimmed,
    imageCrop: doc.imageCrop,
    imageMask: doc.imageMask,
    imageAdjustments: doc.imageAdjustments,
    width: doc.width,
    height: doc.height,
    layers: doc.layers,
  };

  return { ok: true, doc: nextDoc };
}

/**
 * Pure RGBA color-key background removal.
 * Returns a new Uint8ClampedArray where pixels within `tolerance` Euclidean
 * RGB distance of `targetRgb` become transparent, with a smooth alpha ramp
 * across the optional `feather` band. Does not mutate the input buffer.
 */
export function applyColorKeyBgRemoval(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options: ColorKeyBgRemovalOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  if (width <= 0 || height <= 0 || pixels.length === 0) {
    return out;
  }

  const [tr, tg, tb] = options.targetRgb;
  const tolerance = Math.max(0, options.tolerance);
  const feather = Math.max(0, options.feather ?? 0);
  const pixelCount = Math.min(width * height, Math.floor(pixels.length / 4));

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4;
    const dr = pixels[i] - tr;
    const dg = pixels[i + 1] - tg;
    const db = pixels[i + 2] - tb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);

    if (dist <= tolerance) {
      out[i + 3] = 0;
    } else if (feather > 0 && dist < tolerance + feather) {
      const ramp = (dist - tolerance) / feather;
      out[i + 3] = Math.round(pixels[i + 3] * ramp);
    }
  }

  return out;
}

/**
 * Pure RGBA spot-heal brush helper.
 * Returns a new Uint8ClampedArray where pixels inside `(cx, cy, radius)` are
 * smoothly blended toward the average RGB of the surrounding ring
 * (`radius` < distance <= `radius + 3`). Does not mutate the input buffer.
 */
export function applySpotHeal(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options: SpotHealOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const { cx, cy, radius } = options;

  if (width <= 0 || height <= 0 || radius <= 0 || pixels.length === 0) {
    return out;
  }

  const outerRadius = radius + 3;
  const minX = Math.max(0, Math.floor(cx - outerRadius));
  const maxX = Math.min(width - 1, Math.ceil(cx + outerRadius));
  const minY = Math.max(0, Math.floor(cy - outerRadius));
  const maxY = Math.min(height - 1, Math.ceil(cy + outerRadius));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius && dist <= outerRadius) {
        const i = (y * width + x) * 4;
        if (i + 3 >= pixels.length) continue;
        if (pixels[i + 3] === 0) continue;
        sumR += pixels[i];
        sumG += pixels[i + 1];
        sumB += pixels[i + 2];
        count += 1;
      }
    }
  }

  if (count === 0) {
    return out;
  }

  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;

  const healMinX = Math.max(0, Math.floor(cx - radius));
  const healMaxX = Math.min(width - 1, Math.ceil(cx + radius));
  const healMinY = Math.max(0, Math.floor(cy - radius));
  const healMaxY = Math.min(height - 1, Math.ceil(cy + radius));

  for (let y = healMinY; y <= healMaxY; y += 1) {
    for (let x = healMinX; x <= healMaxX; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= radius) {
        const i = (y * width + x) * 4;
        if (i + 3 >= pixels.length) continue;
        const t = 1 - dist / radius;
        const blend = t * t * (3 - 2 * t);
        out[i] = Math.round(pixels[i] + (avgR - pixels[i]) * blend);
        out[i + 1] = Math.round(pixels[i + 1] + (avgG - pixels[i + 1]) * blend);
        out[i + 2] = Math.round(pixels[i + 2] + (avgB - pixels[i + 2]) * blend);
      }
    }
  }

  return out;
}
