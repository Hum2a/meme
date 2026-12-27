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
  const displayText = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  if (!displayText.trim()) return;

  const fontSizePx = Math.round(layer.fontSize * height);
  ctx.font = `900 ${fontSizePx}px ${layer.fontFamily}`;
  ctx.textAlign = layer.align;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const maxWidthPx = layer.maxWidth * width;
  const lines = wrapTextLines(ctx, displayText, maxWidthPx);
  const lineHeight = fontSizePx * 1.16;
  const totalHeight = lines.length * lineHeight;
  const startY = layer.y * height - totalHeight / 2 + lineHeight / 2;
  const x = layer.x * width;

  lines.forEach((line, index) => {
    const y = startY + index * lineHeight;
    if (layer.strokeWidth > 0) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = layer.strokeWidth * (width / 1080) * 2;
      ctx.strokeText(line, x, y);
    }
    ctx.fillStyle = layer.fill;
    ctx.fillText(line, x, y);
  });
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
