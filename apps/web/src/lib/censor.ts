export interface CensorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Pure DOM-free RGBA block-averaging pixelate / censor filter.
 * Returns a new Uint8ClampedArray with pixels inside `rect` replaced by the
 * mean RGBA value of each `blockSize × blockSize` block. Pixels outside `rect`
 * remain identical, `rect` is clamped safely to image bounds, and the input
 * buffer is never mutated.
 */
export function pixelateRegion(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  rect: CensorRect,
  blockSize = 10
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  if (
    width <= 0 ||
    height <= 0 ||
    pixels.length === 0 ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.w) ||
    !Number.isFinite(rect.h) ||
    rect.w <= 0 ||
    rect.h <= 0
  ) {
    return out;
  }

  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.h));

  if (x1 <= x0 || y1 <= y0) {
    return out;
  }

  const size =
    Number.isFinite(blockSize) && blockSize >= 1 ? Math.floor(blockSize) : 1;

  for (let by = y0; by < y1; by += size) {
    const byEnd = Math.min(y1, by + size);
    for (let bx = x0; bx < x1; bx += size) {
      const bxEnd = Math.min(x1, bx + size);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let count = 0;

      for (let y = by; y < byEnd; y += 1) {
        for (let x = bx; x < bxEnd; x += 1) {
          const i = (y * width + x) * 4;
          if (i + 3 >= pixels.length) {
            continue;
          }
          sumR += pixels[i];
          sumG += pixels[i + 1];
          sumB += pixels[i + 2];
          sumA += pixels[i + 3];
          count += 1;
        }
      }

      if (count === 0) {
        continue;
      }

      const avgR = Math.round(sumR / count);
      const avgG = Math.round(sumG / count);
      const avgB = Math.round(sumB / count);
      const avgA = Math.round(sumA / count);

      for (let y = by; y < byEnd; y += 1) {
        for (let x = bx; x < bxEnd; x += 1) {
          const i = (y * width + x) * 4;
          if (i + 3 >= out.length) {
            continue;
          }
          out[i] = avgR;
          out[i + 1] = avgG;
          out[i + 2] = avgB;
          out[i + 3] = avgA;
        }
      }
    }
  }

  return out;
}
