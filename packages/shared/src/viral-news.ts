import { z } from "zod";

/**
 * Viral-news / YouTube-thumbnail post pipeline.
 * One call: headline (or BiasLens MemeBrief) + image layers -> exact PNG
 * rendered server-side + caption + alt text. $0, deterministic.
 * Headline accent markup: wrap words in *asterisks* for lime accent.
 */

export const ImageLayerSchema = z.object({
  /** https URL or data:image/(png|jpeg|webp);base64,... */
  url: z.string().min(1).max(12_000_000),
  role: z.enum(["background", "subject", "inset", "overlay"]).default("overlay"),
  /** normalized 0..1 box; defaults depend on role */
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
  width: z.number().min(0.05).max(1).optional(),
  height: z.number().min(0.05).max(1).optional(),
  shape: z.enum(["rect", "circle", "rounded"]).optional(),
  fit: z.enum(["cover", "contain"]).default("cover"),
  opacity: z.number().min(0).max(1).default(1),
});
export type ImageLayer = z.infer<typeof ImageLayerSchema>;

export const BiasLensBriefSchema = z
  .object({
    headline: z.string().max(300).optional(),
    title: z.string().max(300).optional(),
    summary: z.string().max(2000).optional(),
    excerpt: z.string().max(2000).optional(),
    source: z
      .union([z.string().max(120), z.object({ name: z.string().max(120).optional(), url: z.string().max(500).optional() }).passthrough()])
      .optional(),
    sourceName: z.string().max(120).optional(),
    url: z.string().max(500).optional(),
    imageUrl: z.string().max(2000).optional(),
    image: z.string().max(2000).optional(),
    suggestedHook: z.string().max(300).optional(),
    hook: z.string().max(300).optional(),
    angle: z.string().max(500).optional(),
    risk: z.union([z.number(), z.object({}).passthrough()]).optional(),
    memeability: z.union([z.number(), z.object({}).passthrough()]).optional(),
  })
  .passthrough();
export type BiasLensBrief = z.infer<typeof BiasLensBriefSchema>;

export const CreatePostRequestSchema = z.object({
  format: z.enum(["viral-news", "youtube-thumbnail"]).default("viral-news"),
  headline: z.string().min(1).max(180).optional(),
  brief: BiasLensBriefSchema.optional(),
  tag: z.string().max(24).default("VIRAL"),
  footer: z.string().max(60).default("FOLLOW FOR MORE"),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#a3e635"),
  backgroundImageUrl: z.string().max(12_000_000).optional(),
  subjectImageUrl: z.string().max(12_000_000).optional(),
  insetImageUrl: z.string().max(12_000_000).optional(),
  imageLayers: z.array(ImageLayerSchema).max(6).default([]),
  caption: z.string().max(2200).optional(),
  altText: z.string().max(1000).optional(),
  /** persist to D1+R2 and return slug/CDN URL (default true when bindings exist) */
  persist: z.boolean().default(true),
});
export type CreatePostRequest = z.infer<typeof CreatePostRequestSchema>;

export const POST_FORMATS = {
  "viral-news": { width: 1080, height: 1350, templateId: "viral-news" },
  "youtube-thumbnail": { width: 1280, height: 720, templateId: "youtube-thumbnail" },
} as const;

export function resolveHeadline(req: CreatePostRequest): string {
  const h =
    req.headline ??
    req.brief?.suggestedHook ??
    req.brief?.hook ??
    req.brief?.headline ??
    req.brief?.title ??
    "";
  return h.replace(/\s+/g, " ").trim();
}

export function collectImageLayers(req: CreatePostRequest): ImageLayer[] {
  const layers: ImageLayer[] = [...req.imageLayers];
  const briefImg = req.brief?.imageUrl ?? req.brief?.image;
  if (req.backgroundImageUrl) layers.unshift({ url: req.backgroundImageUrl, role: "background", fit: "cover", opacity: 1 });
  else if (briefImg && !layers.some((l) => l.role === "background"))
    layers.unshift({ url: briefImg, role: "background", fit: "cover", opacity: 1 });
  if (req.subjectImageUrl) layers.push({ url: req.subjectImageUrl, role: "subject", fit: "contain", opacity: 1 });
  if (req.insetImageUrl) layers.push({ url: req.insetImageUrl, role: "inset", fit: "cover", opacity: 1 });
  return layers;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Wrap words to lines fitting maxChars (Anton ~0.52em avg advance). */
export function wrapHeadline(headline: string, maxChars: number): string[][] {
  // tokens keep accent flag: *word* or *multi word*
  const tokens: { text: string; accent: boolean }[] = [];
  const re = /\*([^*]+)\*|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(headline.toUpperCase()))) {
    if (m[1]) for (const w of m[1].trim().split(/\s+/)) tokens.push({ text: w, accent: true });
    else tokens.push({ text: m[2], accent: false });
  }
  const lines: { text: string; accent: boolean }[][] = [];
  let line: typeof tokens = [];
  let len = 0;
  for (const t of tokens) {
    const add = t.text.length + (line.length ? 1 : 0);
    if (len + add > maxChars && line.length) {
      lines.push(line);
      line = [t];
      len = t.text.length;
    } else {
      line.push(t);
      len += add;
    }
  }
  if (line.length) lines.push(line);
  return lines.map((l) => l.map((t) => (t.accent ? `*${t.text}*` : t.text)));
}

/** Pick font size so wrapped headline fits width & maxLines. */
export function fitHeadline(headline: string, width: number, maxLines: number, maxFont: number) {
  for (let font = maxFont; font >= 34; font -= 4) {
    const maxChars = Math.floor(width / (font * 0.5));
    const lines = wrapHeadline(headline, Math.max(6, maxChars));
    if (lines.length <= maxLines) return { fontSize: font, lines };
  }
  const font = 34;
  return { fontSize: font, lines: wrapHeadline(headline, Math.floor(width / (font * 0.5))).slice(0, maxLines + 2) };
}

function lineSvg(words: string[], x: number, y: number, font: number, accent: string, align: "middle" | "start"): string {
  const tspans = words
    .map((w, i) => {
      const isAccent = w.startsWith("*");
      const text = esc(w.replace(/\*/g, ""));
      return `<tspan fill="${isAccent ? accent : "#ffffff"}">${i ? " " : ""}${text}</tspan>`;
    })
    .join("");
  return `<text x="${x}" y="${y}" text-anchor="${align}" font-family="Anton" font-size="${font}" letter-spacing="1">${tspans}</text>`;
}

const ROLE_BOX: Record<string, { x: number; y: number; width: number; height: number; shape: string }> = {
  background: { x: 0, y: 0, width: 1, height: 1, shape: "rect" },
  subject: { x: 0.18, y: 0.04, width: 0.64, height: 0.52, shape: "rect" },
  inset: { x: 0.66, y: 0.05, width: 0.29, height: 0.23, shape: "circle" },
  overlay: { x: 0.3, y: 0.1, width: 0.4, height: 0.3, shape: "rounded" },
};

/**
 * Build the exact SVG. `resolvedImages` maps layer index -> data URI
 * (server fetches URLs first; data: URLs pass through).
 */
export function buildPostSvg(req: CreatePostRequest, resolvedImages: Map<number, string>): string {
  const fmt = POST_FORMATS[req.format];
  const { width: W, height: H } = fmt;
  const thumb = req.format === "youtube-thumbnail";
  const headline = resolveHeadline(req);
  const layers = collectImageLayers(req);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs>
      <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
        <stop offset="45%" stop-color="#000000" stop-opacity="0.25"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0.94"/>
      </linearGradient>
      <linearGradient id="side" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#000000" stop-opacity="0.62"/>
        <stop offset="70%" stop-color="#000000" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e3a5f"/><stop offset="55%" stop-color="#0f172a"/><stop offset="100%" stop-color="#020617"/>
      </linearGradient>
      ${layers.map((_, i) => `<clipPath id="clip${i}"><rect id="cliprect${i}" x="0" y="0" width="${W}" height="${H}"/></clipPath>`).join("")}
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>`
  );

  // image layers (background first, then subject/inset/overlay)
  const order = layers.map((l, i) => ({ l, i })).sort((a, b) => (a.l.role === "background" ? -1 : b.l.role === "background" ? 1 : a.i - b.i));
  for (const { l, i } of order) {
    const href = resolvedImages.get(i);
    if (!href) continue;
    const box = { ...ROLE_BOX[l.role], ...(l.x !== undefined ? { x: l.x } : {}), ...(l.y !== undefined ? { y: l.y } : {}), ...(l.width !== undefined ? { width: l.width } : {}), ...(l.height !== undefined ? { height: l.height } : {}), ...(l.shape ? { shape: l.shape } : {}) };
    if (thumb && l.role === "subject" && l.x === undefined) Object.assign(box, { x: 0.55, y: 0.05, width: 0.42, height: 0.9 });
    if (thumb && l.role === "inset" && l.x === undefined) Object.assign(box, { x: 0.8, y: 0.06, width: 0.16, height: 0.28 });
    const x = box.x * W, y = box.y * H, w = box.width * W, h = box.height * H;
    const par = l.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice";
    const clip =
      box.shape === "circle"
        ? `<clipPath id="c${i}"><ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"/></clipPath>`
        : box.shape === "rounded"
          ? `<clipPath id="c${i}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="28"/></clipPath>`
          : "";
    if (clip) parts.push(`<defs>${clip}</defs>`);
    parts.push(
      `<image href="${href}" xlink:href="${href}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${par}" opacity="${l.opacity}"${clip ? ` clip-path="url(#c${i})"` : ""}/>`
    );
    if (box.shape === "circle")
      parts.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="none" stroke="#ffffff" stroke-width="8"/>`);
  }

  // scrim over bottom (viral) / left (thumbnail)
  if (thumb) {
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#side)"/>`);
    parts.push(`<rect x="0" y="${H * 0.55}" width="${W}" height="${H * 0.45}" fill="url(#scrim)"/>`);
  } else {
    parts.push(`<rect x="0" y="${H * 0.42}" width="${W}" height="${H * 0.58}" fill="url(#scrim)"/>`);
  }

  // headline (computed first so tag sits above the block, never overlapping)
  const textWidth = thumb ? W * 0.62 : W - 96;
  const { fontSize, lines } = fitHeadline(headline, textWidth, thumb ? 4 : 5, thumb ? 118 : 104);
  const lineH = fontSize * 1.04;
  const headlineTop = thumb ? 150 : H - 118 - lines.length * lineH;

  // tag pill
  const tag = (req.tag || "VIRAL").toUpperCase();
  const tagW = 44 + tag.length * 21;
  const tagY = thumb ? 36 : Math.max(48, headlineTop - 76);
  parts.push(
    `<rect x="48" y="${tagY}" width="${tagW}" height="52" rx="10" fill="#ffffff"/>`,
    `<text x="${48 + tagW / 2}" y="${tagY + 37}" text-anchor="middle" font-family="Anton" font-size="32" letter-spacing="3" fill="#000000">${esc(tag)}</text>`
  );
  if (thumb) {
    const startY = 150 + fontSize;
    lines.forEach((words, idx) => parts.push(lineSvg(words, 52, startY + idx * lineH, fontSize, req.accentColor, "start")));
  } else {
    const blockH = lines.length * lineH;
    const startY = headlineTop + fontSize;
    lines.forEach((words, idx) => parts.push(lineSvg(words, W / 2, startY + idx * lineH, fontSize, req.accentColor, "middle")));
  }

  // footer
  const footer = (req.footer || "").toUpperCase();
  if (footer) {
    parts.push(
      `<text x="${thumb ? 52 : W / 2}" y="${H - 42}" text-anchor="${thumb ? "start" : "middle"}" font-family="Anton" font-size="34" letter-spacing="6" fill="${req.accentColor}">${esc(footer)}</text>`
    );
  }
  parts.push(`</svg>`);
  return parts.join("\n");
}

export function buildPostCaption(req: CreatePostRequest): { caption: string; altText: string } {
  const headline = resolveHeadline(req).replace(/\*/g, "");
  const source =
    req.brief?.sourceName ??
    (typeof req.brief?.source === "string" ? req.brief.source : req.brief?.source?.name);
  const summary = (req.brief?.summary ?? req.brief?.excerpt)?.trim();
  const caption =
    req.caption ??
    [
      `${headline} 👀`,
      "",
      summary
        ? `${summary.slice(0, 420)}`
        : "Nobody asked for this lore drop, yet here we are — and the timeline is already arguing about it.",
      "",
      "We need to talk about what actually happened here because the lore runs way deeper than a single frame. Save this for the exact moment someone in the group chat needs receipts without an essay. Drop your verdict below — canon event or pure chaos?",
      ...(source ? ["", `Source: ${source}`] : []),
      "",
      "#memes #loredrop #unsolicitedlore #internetculture #relatable #groupchat #dailyhumor #chronicallyonline #memearchive #originalmemes",
    ].join("\n");
  const altText =
    req.altText ??
    `${req.format === "youtube-thumbnail" ? "YouTube thumbnail" : "Viral news meme"}: ${headline}. Bold condensed headline over a photo background with a ${req.tag.toUpperCase()} tag${footerText(req)}.`;
  return { caption: caption.slice(0, 2200), altText: altText.slice(0, 1000) };
}
function footerText(req: CreatePostRequest): string {
  return req.footer ? ` and "${req.footer.toUpperCase()}" footer` : "";
}
