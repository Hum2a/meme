import { describe, expect, it } from "vitest";
import { pixelateRegion } from "./censor";

function getPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number
): [number, number, number, number] {
  const i = (y * width + x) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
}

function setPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgba: [number, number, number, number]
): void {
  const i = (y * width + x) * 4;
  pixels[i] = rgba[0];
  pixels[i + 1] = rgba[1];
  pixels[i + 2] = rgba[2];
  pixels[i + 3] = rgba[3];
}

describe("pixelateRegion", () => {
  it("averages RGBA values within each block inside the rect", () => {
    const width = 4;
    const height = 2;
    const input = new Uint8ClampedArray(width * height * 4);

    // Block 1 (x: 0..1, y: 0..1)
    setPixel(input, width, 0, 0, [0, 40, 80, 100]);
    setPixel(input, width, 1, 0, [100, 40, 80, 200]);
    setPixel(input, width, 0, 1, [200, 120, 80, 200]);
    setPixel(input, width, 1, 1, [100, 120, 160, 200]);
    // Expected mean: R=100, G=80, B=100, A=175

    // Block 2 (x: 2..3, y: 0..1)
    setPixel(input, width, 2, 0, [10, 20, 30, 255]);
    setPixel(input, width, 3, 0, [30, 40, 50, 255]);
    setPixel(input, width, 2, 1, [50, 60, 70, 255]);
    setPixel(input, width, 3, 1, [70, 80, 90, 255]);
    // Expected mean: R=40, G=50, B=60, A=255

    const output = pixelateRegion(
      input,
      width,
      height,
      { x: 0, y: 0, w: 4, h: 2 },
      2
    );

    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        expect(getPixel(output, width, x, y)).toEqual([100, 80, 100, 175]);
      }
      for (let x = 2; x < 4; x += 1) {
        expect(getPixel(output, width, x, y)).toEqual([40, 50, 60, 255]);
      }
    }
  });

  it("leaves pixels outside the rect completely untouched", () => {
    const width = 4;
    const height = 4;
    const input = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        setPixel(input, width, x, y, [x * 50, y * 50, (x + y) * 20, 255]);
      }
    }

    const output = pixelateRegion(
      input,
      width,
      height,
      { x: 1, y: 1, w: 2, h: 2 },
      2
    );

    // Check inside block is averaged
    const expectedAvg: [number, number, number, number] = [75, 75, 60, 255];
    expect(getPixel(output, width, 1, 1)).toEqual(expectedAvg);
    expect(getPixel(output, width, 2, 1)).toEqual(expectedAvg);
    expect(getPixel(output, width, 1, 2)).toEqual(expectedAvg);
    expect(getPixel(output, width, 2, 2)).toEqual(expectedAvg);

    // Check all outside pixels are identical
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const inside = x >= 1 && x < 3 && y >= 1 && y < 3;
        if (!inside) {
          expect(getPixel(output, width, x, y)).toEqual(
            getPixel(input, width, x, y)
          );
        }
      }
    }
  });

  it("clamps rect safely to image bounds", () => {
    const width = 3;
    const height = 3;
    const input = new Uint8ClampedArray(width * height * 4);
    setPixel(input, width, 0, 0, [0, 0, 0, 255]);
    setPixel(input, width, 1, 0, [100, 0, 0, 255]);
    setPixel(input, width, 0, 1, [0, 100, 0, 255]);
    setPixel(input, width, 1, 1, [100, 100, 0, 255]);
    setPixel(input, width, 2, 2, [255, 255, 255, 255]);

    const output = pixelateRegion(
      input,
      width,
      height,
      { x: -5, y: -5, w: 7, h: 7 },
      10
    );

    // Clamped region is [0, 2) x [0, 2)
    expect(getPixel(output, width, 0, 0)).toEqual([50, 50, 0, 255]);
    expect(getPixel(output, width, 1, 1)).toEqual([50, 50, 0, 255]);
    // Outside clamped region remains unchanged
    expect(getPixel(output, width, 2, 2)).toEqual([255, 255, 255, 255]);

    // Completely out-of-bounds rect returns an equal copy without throwing
    const oob = pixelateRegion(
      input,
      width,
      height,
      { x: 10, y: 10, w: 5, h: 5 },
      4
    );
    expect(oob).toEqual(input);
    expect(oob).not.toBe(input);
  });

  it("does not mutate the input buffer and returns a new Uint8ClampedArray", () => {
    const width = 2;
    const height = 2;
    const input = new Uint8ClampedArray([
      10, 20, 30, 255,
      110, 120, 130, 255,
      20, 30, 40, 255,
      120, 130, 140, 255,
    ]);
    const snapshot = new Uint8ClampedArray(input);

    const output = pixelateRegion(
      input,
      width,
      height,
      { x: 0, y: 0, w: 2, h: 2 },
      2
    );

    expect(output).not.toBe(input);
    expect(input).toEqual(snapshot);
    expect(output).not.toEqual(snapshot);
  });
});
