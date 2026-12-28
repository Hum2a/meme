import {
  buildCanvasFilterString,
  getTemplateById,
  svgToDataUri,
  type ExportFormat,
  type ImageMask,
  type MemeDocument,
  type TextLayer,
} from "@meme/shared";

function traceMaskPath(
  ctx: CanvasRenderingContext2D,
  mask: ImageMask,
  w: number,
  h: number
): boolean {
  if (mask.shape === "none") return false;
  const cx = w / 2;
  const cy = h / 2;
  const minSide = Math.min(w, h);
  ctx.beginPath();
  if (mask.shape === "circle") {
    ctx.arc(cx, cy, minSide / 2, 0, Math.PI * 2);
  } else if (mask.shape === "rounded") {
    const r = Math.min(minSide * 0.14, 96);
    ctx.roundRect(0, 0, w, h, r);
  } else if (mask.shape === "star") {
    const outerR = minSide * 0.49;
    const innerR = outerR * 0.44;
    const points = 5;
    for (let i = 0; i < points * 2; i++) {
      const angle = (Math.PI / points) * i - Math.PI / 2;
      const rad = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(angle) * rad;
      const y = cy + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else if (mask.shape === "blob") {
    const r = minSide * 0.42;
    const steps = 12;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < steps; i++) {
      const angle = (Math.PI * 2 * i) / steps;
      const wobble = 1 + 0.12 * Math.sin(angle * 3) + 0.08 * Math.cos(angle * 2);
      pts.push({
        x: cx + Math.cos(angle) * r * wobble,
        y: cy + Math.sin(angle) * r * wobble,
      });
    }
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < steps; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % steps];
      const mx = (curr.x + next.x) / 2;
      const my = (curr.y + next.y) / 2;
      ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
    }
    ctx.closePath();
  }
  return true;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number
): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidthPx) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

interface GradientSpec {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stops: string[];
}

function buildGradientSpec(
  layer: TextLayer,
  boundsWidth: number,
  boundsHeight: number,
  centerX = 0,
  centerY = 0
): GradientSpec | null {
  if (!layer.gradientEnabled) return null;
  const stops = layer.gradientStops;
  if (!stops || stops.length < 2) return null;

  const angleDeg = layer.gradientAngle ?? 90;
  const rad = (angleDeg * Math.PI) / 180;
  const dirX = Math.sin(rad);
  const dirY = -Math.cos(rad);

  const halfW = Math.max(boundsWidth / 2, 1);
  const halfH = Math.max(boundsHeight / 2, 1);
  const halfLen = Math.abs(halfW * dirX) + Math.abs(halfH * dirY);

  return {
    x0: centerX - dirX * halfLen,
    y0: centerY - dirY * halfLen,
    x1: centerX + dirX * halfLen,
    y1: centerY + dirY * halfLen,
    stops,
  };
}

function createCanvasGradientFromSpec(
  ctx: CanvasRenderingContext2D,
  spec: GradientSpec,
  glyphX = 0,
  glyphY = 0,
  glyphAngle = 0
): CanvasGradient {
  let { x0, y0, x1, y1 } = spec;
  if (glyphX !== 0 || glyphY !== 0 || glyphAngle !== 0) {
    const cos = Math.cos(-glyphAngle);
    const sin = Math.sin(-glyphAngle);
    const dx0 = x0 - glyphX;
    const dy0 = y0 - glyphY;
    x0 = dx0 * cos - dy0 * sin;
    y0 = dx0 * sin + dy0 * cos;
    const dx1 = x1 - glyphX;
    const dy1 = y1 - glyphY;
    x1 = dx1 * cos - dy1 * sin;
    y1 = dx1 * sin + dy1 * cos;
  }

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  const count = spec.stops.length;
  spec.stops.forEach((color, idx) => {
    grad.addColorStop(count > 1 ? idx / (count - 1) : 0, color);
  });
  return grad;
}

interface ArcGlyph {
  char: string;
  x: number;
  y: number;
  angle: number;
}

function layoutArcLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  offsetY: number,
  fontSizePx: number,
  arcBend: number,
  arcFlip: boolean
): ArcGlyph[] {
  const chars = Array.from(line);
  if (chars.length === 0) return [];

  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const lineWidth = widths.reduce((sum, w) => sum + w, 0);
  if (lineWidth <= 0) return [];

  const effectiveBend = arcFlip ? -arcBend : arcBend;
  const clampedBend = Math.max(-100, Math.min(100, effectiveBend));
  const targetSweep = (Math.abs(clampedBend) / 100) * Math.PI * 1.25;
  const rawRadius = lineWidth / Math.max(targetSweep, 0.001);
  // Keep radius large enough relative to font height so glyphs don't overlap on short text
  const minRadius = fontSizePx * 1.25;
  const radius = Math.max(rawRadius, minRadius);
  const dir = clampedBend > 0 ? 1 : -1;

  const glyphs: ArcGlyph[] = [];
  let cursor = -lineWidth / 2;
  for (let i = 0; i < chars.length; i++) {
    const w = widths[i];
    const centerDist = cursor + w / 2;
    const theta = centerDist / radius;
    const gx = radius * Math.sin(theta);
    const gy = offsetY + dir * radius * (1 - Math.cos(theta));
    glyphs.push({
      char: chars[i],
      x: gx,
      y: gy,
      angle: dir * theta,
    });
    cursor += w;
  }
  return glyphs;
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number
) {
  if (layer.hidden === true) return;

  const displayText = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  if (!displayText.trim()) return;

  const fontSizePx = Math.round(layer.fontSize * height);
  const scale = width / 1080;
  const maxWidthPx = layer.maxWidth * width;
  const lineHeight = fontSizePx * 1.16;
  const x = layer.x * width;
  const y = layer.y * height;
  const rotationRad = ((layer.rotation ?? 0) * Math.PI) / 180;
  const opacity = layer.opacity ?? 1;
  const shadowBlur = (layer.shadowBlur ?? 0) * scale;
  const shadowColor = layer.shadowColor ?? "rgba(0,0,0,0.7)";
  const preset = layer.effectPreset ?? "none";
  const arcBend = layer.arcBend ?? 0;
  const arcFlip = layer.arcFlip ?? false;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(x, y);
  if (rotationRad !== 0) {
    ctx.rotate(rotationRad);
  }

  ctx.font = `900 ${fontSizePx}px ${layer.fontFamily}`;
  ctx.textAlign = layer.align;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const lines = wrapTextLines(ctx, displayText, maxWidthPx);
  const totalHeight = lines.length * lineHeight;
  const startY = -totalHeight / 2 + lineHeight / 2;

  const applyShadow = () => {
    if (shadowBlur > 0) {
      ctx.shadowBlur = shadowBlur;
      ctx.shadowColor = shadowColor;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
  };

  if (arcBend !== 0) {
    const arcLines = lines.map((line, index) => {
      const offsetY = startY + index * lineHeight;
      return {
        offsetY,
        glyphs: layoutArcLine(ctx, line, offsetY, fontSizePx, arcBend, arcFlip),
      };
    });

    // Compute overall bounds across all curved glyphs so the gradient spans the full text smoothly
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const al of arcLines) {
      for (const g of al.glyphs) {
        if (g.x < minX) minX = g.x;
        if (g.x > maxX) maxX = g.x;
        if (g.y < minY) minY = g.y;
        if (g.y > maxY) maxY = g.y;
      }
    }
    const padX = fontSizePx * 0.5;
    const padY = fontSizePx * 0.6;
    const gradSpec =
      minX <= maxX
        ? buildGradientSpec(
            layer,
            maxX - minX + padX * 2,
            maxY - minY + padY * 2,
            (minX + maxX) / 2,
            (minY + maxY) / 2
          )
        : null;

    ctx.textAlign = "center";

    const drawGlyphPass = (
      glyphs: ArcGlyph[],
      fn: (g: ArcGlyph) => void
    ) => {
      for (const g of glyphs) {
        ctx.save();
        ctx.translate(g.x, g.y);
        if (g.angle !== 0) ctx.rotate(g.angle);
        fn(g);
        ctx.restore();
      }
    };

    const fillGlyph = (g: ArcGlyph) => {
      ctx.fillStyle = gradSpec
        ? createCanvasGradientFromSpec(ctx, gradSpec, g.x, g.y, g.angle)
        : layer.fill;
      ctx.fillText(g.char, 0, 0);
    };

    for (const { glyphs } of arcLines) {
      if (glyphs.length === 0) continue;

      if (preset === "sticker") {
        ctx.save();
        ctx.shadowBlur = Math.max(shadowBlur, 12 * scale);
        ctx.shadowColor = shadowColor || "rgba(0,0,0,0.45)";
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 4 * scale;
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = Math.max(layer.strokeWidth, 10) * scale * 2;
        drawGlyphPass(glyphs, (g) => ctx.strokeText(g.char, 0, 0));
        ctx.restore();
        drawGlyphPass(glyphs, fillGlyph);
        continue;
      }

      if (preset === "3d") {
        const steps = 6;
        const stepOffset = 2.2 * scale;
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
        ctx.fillStyle = shadowColor || "#27272a";
        for (let s = steps; s >= 1; s--) {
          drawGlyphPass(glyphs, (g) =>
            ctx.fillText(g.char, s * stepOffset, s * stepOffset)
          );
        }
        ctx.restore();
      } else if (preset === "retro") {
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
        ctx.fillStyle = shadowColor || "#f97316";
        const d = 5 * scale;
        drawGlyphPass(glyphs, (g) => ctx.fillText(g.char, d, d));
        ctx.restore();
      } else if (preset === "neon") {
        const glowColor = shadowColor || "#22d3ee";
        ctx.save();
        ctx.shadowColor = glowColor;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = glowColor;
        ctx.shadowBlur = Math.max(shadowBlur, 28 * scale);
        drawGlyphPass(glyphs, (g) => ctx.fillText(g.char, 0, 0));
        ctx.shadowBlur = Math.max(shadowBlur * 0.5, 12 * scale);
        drawGlyphPass(glyphs, (g) => ctx.fillText(g.char, 0, 0));
        ctx.restore();
      }

      applyShadow();
      if (layer.strokeWidth > 0) {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth * scale * 2;
        drawGlyphPass(glyphs, (g) => ctx.strokeText(g.char, 0, 0));
      }
      if (preset === "neon") {
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
      }
      drawGlyphPass(glyphs, fillGlyph);
    }

    ctx.restore();
    return;
  }

  const widestLine = lines.reduce(
    (max, line) => Math.max(max, ctx.measureText(line).width),
    0
  );
  const gradCenterX =
    layer.align === "left"
      ? widestLine / 2
      : layer.align === "right"
      ? -widestLine / 2
      : 0;
  const gradSpec = buildGradientSpec(
    layer,
    widestLine,
    totalHeight,
    gradCenterX,
    0
  );
  const resolvedFill = gradSpec
    ? createCanvasGradientFromSpec(ctx, gradSpec)
    : layer.fill;

  lines.forEach((line, index) => {
    const offsetY = startY + index * lineHeight;

    if (preset === "sticker") {
      // Thick white outer cutout border behind fill & optional drop shadow
      ctx.save();
      ctx.shadowBlur = Math.max(shadowBlur, 12 * scale);
      ctx.shadowColor = shadowColor || "rgba(0,0,0,0.45)";
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4 * scale;
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = Math.max(layer.strokeWidth, 10) * scale * 2;
      ctx.strokeText(line, 0, offsetY);
      ctx.restore();
      ctx.fillStyle = resolvedFill;
      ctx.fillText(line, 0, offsetY);
      return;
    }

    if (preset === "3d") {
      const steps = 6;
      const stepOffset = 2.2 * scale;
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
      ctx.fillStyle = shadowColor || "#27272a";
      for (let s = steps; s >= 1; s--) {
        ctx.fillText(line, s * stepOffset, offsetY + s * stepOffset);
      }
      ctx.restore();
    } else if (preset === "retro") {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
      ctx.fillStyle = shadowColor || "#f97316";
      const d = 5 * scale;
      ctx.fillText(line, d, offsetY + d);
      ctx.restore();
    } else if (preset === "neon") {
      const glowColor = shadowColor || "#22d3ee";
      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = glowColor;
      ctx.shadowBlur = Math.max(shadowBlur, 28 * scale);
      ctx.fillText(line, 0, offsetY);
      ctx.shadowBlur = Math.max(shadowBlur * 0.5, 12 * scale);
      ctx.fillText(line, 0, offsetY);
      ctx.restore();
    }

    applyShadow();
    if (layer.strokeWidth > 0) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = layer.strokeWidth * scale * 2;
      ctx.strokeText(line, 0, offsetY);
    }
    if (preset === "neon") {
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
    }
    ctx.fillStyle = resolvedFill;
    ctx.fillText(line, 0, offsetY);
  });

  ctx.restore();
}

export async function renderMemeToCanvas(
  canvas: HTMLCanvasElement,
  doc: MemeDocument
): Promise<void> {
  canvas.width = doc.width;
  canvas.height = doc.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, doc.width, doc.height);
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, doc.width, doc.height);

  const tpl = getTemplateById(doc.templateId);
  const bgSrc =
    doc.customBackgroundDataUrl || (tpl ? svgToDataUri(tpl.artworkSvg) : undefined);

  if (bgSrc) {
    try {
      const img = await loadImage(bgSrc);
      const crop = doc.imageCrop;
      const sx = crop ? crop.x * img.width : 0;
      const sy = crop ? crop.y * img.height : 0;
      const sw = crop ? Math.max(1, crop.w * img.width) : img.width;
      const sh = crop ? Math.max(1, crop.h * img.height) : img.height;

      ctx.save();
      if (doc.imageMask && doc.imageMask.shape !== "none") {
        const clipped = traceMaskPath(ctx, doc.imageMask, doc.width, doc.height);
        if (clipped) ctx.clip();
      }
      if (doc.imageAdjustments) {
        const filterStr = buildCanvasFilterString(doc.imageAdjustments);
        if (filterStr !== "none") {
          ctx.filter = filterStr;
        }
      }
      // Cover-fit cropped source region cleanly
      const imgRatio = sw / sh;
      const canvasRatio = doc.width / doc.height;
      let dw = doc.width;
      let dh = doc.height;
      let dx = 0;
      let dy = 0;
      if (imgRatio > canvasRatio) {
        dw = doc.height * imgRatio;
        dx = (doc.width - dw) / 2;
      } else {
        dh = doc.width / imgRatio;
        dy = (doc.height - dh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    } catch {
      // Keep fallback dark studio background
    }
  }

  for (const layer of doc.layers) {
    drawTextLayer(ctx, layer, doc.width, doc.height);
  }
}

export async function exportCanvasToBlob(
  doc: MemeDocument,
  format: ExportFormat = "png",
  quality = 0.94
): Promise<Blob> {
  const offscreen = document.createElement("canvas");
  await renderMemeToCanvas(offscreen, doc);
  const mime =
    format === "jpeg"
      ? "image/jpeg"
      : format === "webp"
      ? "image/webp"
      : "image/png";

  return new Promise((resolve, reject) => {
    offscreen.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("Canvas export produced an empty blob."));
        resolve(blob);
      },
      mime,
      quality
    );
  });
}
