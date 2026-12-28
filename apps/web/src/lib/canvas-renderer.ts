import {
  getTemplateById,
  svgToDataUri,
  type ExportFormat,
  type MemeDocument,
  type TextLayer,
} from "@meme/shared";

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
      ctx.fillStyle = layer.fill;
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
    ctx.fillStyle = layer.fill;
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
      // Cover-fit image cleanly
      const imgRatio = img.width / img.height;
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
      ctx.drawImage(img, dx, dy, dw, dh);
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
