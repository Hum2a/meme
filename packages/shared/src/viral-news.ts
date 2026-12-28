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

export const POST_FORMAT_IDS = ["viral-news","youtube-thumbnail","approve-reject","two-buttons","breaking-news","classic-macro","hot-take-banner","side-by-side"] as const;
export const CreatePostRequestSchema = z.object({
  format: z.enum(POST_FORMAT_IDS).default("viral-news"),
  headline: z.string().min(1).max(180).optional(),
  subheadline: z.string().max(180).optional(),
  topText: z.string().max(180).optional(),
  bottomText: z.string().max(180).optional(),
  leftText: z.string().max(180).optional(),
  rightText: z.string().max(180).optional(),
  rejectText: z.string().max(180).optional(),
  approveText: z.string().max(180).optional(),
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
  "approve-reject": { width: 1080, height: 1350, templateId: "approve-reject" },
  "two-buttons": { width: 1080, height: 1350, templateId: "two-buttons" },
  "breaking-news": { width: 1080, height: 1350, templateId: "breaking-news" },
  "classic-macro": { width: 1080, height: 1350, templateId: "classic-macro" },
  "hot-take-banner": { width: 1080, height: 1350, templateId: "hot-take-banner" },
  "side-by-side": { width: 1080, height: 1350, templateId: "side-by-side" },
} as const;

export function resolveHeadline(req: CreatePostRequest): string {
  const h =
    req.headline ??
    req.brief?.suggestedHook ??
    req.brief?.hook ??
    req.brief?.headline ??
    req.brief?.title ??
    req.topText ?? req.rejectText ?? req.leftText ?? req.bottomText ?? req.approveText ?? req.rightText ??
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
  if (req.format !== "viral-news" && req.format !== "youtube-thumbnail") return buildPrettySvg(req, resolvedImages);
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
    `${req.format} meme: ${headline}. Bold condensed headline over a photo background with a ${req.tag.toUpperCase()} tag${footerText(req)}.`;
  return { caption: caption.slice(0, 2200), altText: altText.slice(0, 1000) };
}
function footerText(req: CreatePostRequest): string {
  return req.footer ? ` and "${req.footer.toUpperCase()}" footer` : "";
}

// ---------- Pretty formats (viral-news quality) ----------
type Box={x:number;y:number;w:number;h:number};
function imgTag(href:string|undefined,b:Box,fit="cover",opacity=1,rx=0,circle=false,id="c"):string{
  if(!href) return "";
  const par=fit==="contain"?"xMidYMid meet":"xMidYMid slice";
  const clip=circle?`<clipPath id="${id}"><ellipse cx="${b.x+b.w/2}" cy="${b.y+b.h/2}" rx="${b.w/2}" ry="${b.h/2}"/></clipPath>`:rx?`<clipPath id="${id}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}"/></clipPath>`:"";
  return `${clip?`<defs>${clip}</defs>`:""}<image href="${href}" xlink:href="${href}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="${par}" opacity="${opacity}"${clip?` clip-path="url(#${id})"`:""}/>${circle?`<ellipse cx="${b.x+b.w/2}" cy="${b.y+b.h/2}" rx="${b.w/2}" ry="${b.h/2}" fill="none" stroke="#fff" stroke-width="8"/>`:""}`;
}
/** Anton text autofit into a box: shrinks until lines fit box height+width. Never overlaps neighbours. */
export function textBox(text:string,b:Box,opts:{maxFont?:number;color?:string;accent?:string;align?:"middle"|"start";maxLines?:number}={}):string{
  const maxLines=opts.maxLines??5;
  let fit=fitHeadline(text||"",b.w,maxLines,opts.maxFont??92);
  // also fit height
  while(fit.lines.length*fit.fontSize*1.04>b.h && fit.fontSize>28){
    fit=fitHeadline(text||"",b.w,maxLines,fit.fontSize-4);
    if(fit.lines.length*fit.fontSize*1.04<=b.h) break;
  }
  const lineH=fit.fontSize*1.04, total=fit.lines.length*lineH;
  const startY=b.y+(b.h-total)/2+fit.fontSize*0.92;
  const x=opts.align==="start"?b.x:b.x+b.w/2;
  return fit.lines.map((words,i)=>{
    const tspans=words.map((w,j)=>`<tspan fill="${w.startsWith("*")?(opts.accent??"#a3e635"):(opts.color??"#ffffff")}">${j?" ":""}${esc(w.replace(/\*/g,""))}</tspan>`).join("");
    return `<text x="${x}" y="${startY+i*lineH}" text-anchor="${opts.align??"middle"}" font-family="Anton" font-size="${fit.fontSize}" letter-spacing="1">${tspans}</text>`;
  }).join("\n");
}
function tagPill(tag:string,x:number,y:number,bg="#ffffff",fg="#000000"):string{
  const t=(tag||"VIRAL").toUpperCase(), w=44+t.length*21;
  return `<rect x="${x}" y="${y}" width="${w}" height="52" rx="10" fill="${bg}"/><text x="${x+w/2}" y="${y+37}" text-anchor="middle" font-family="Anton" font-size="32" letter-spacing="3" fill="${fg}">${esc(t)}</text>`;
}
function splitPair(req:CreatePostRequest,a?:string,b?:string):[string,string]{
  if(a||b) return [a??"",b??""];
  const h=resolveHeadline(req); const parts=h.split(/\s+\|\s+|\s+vs\.?\s+/i);
  return parts.length>1?[parts[0],parts.slice(1).join(" ")]:[h,req.subheadline??""];
}
export function buildPrettySvg(req:CreatePostRequest,resolved:Map<number,string>):string{
  const W=1080,H=1350,accent=req.accentColor,headline=resolveHeadline(req);
  const layers=collectImageLayers(req);
  const byRole=(r:string)=>{const i=layers.findIndex(l=>l.role===r);return i>=0?resolved.get(i):undefined;};
  const bg=byRole("background"),subj=byRole("subject"),inset=byRole("inset");
  const head=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e3a5f"/><stop offset="55%" stop-color="#0f172a"/><stop offset="100%" stop-color="#020617"/></linearGradient>
  <linearGradient id="scrimB" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.94"/></linearGradient>
  <linearGradient id="scrimT" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000" stop-opacity="0.92"/><stop offset="100%" stop-color="#000" stop-opacity="0"/></linearGradient>
  <radialGradient id="btn" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#fca5a5"/><stop offset="45%" stop-color="#ef4444"/><stop offset="100%" stop-color="#991b1b"/></radialGradient>
  <linearGradient id="panelR" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#450a0a"/><stop offset="100%" stop-color="#180505"/></linearGradient>
  <linearGradient id="panelG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#052e16"/><stop offset="100%" stop-color="#04150b"/></linearGradient>
  </defs><rect width="${W}" height="${H}" fill="url(#bg)"/>`;
  const footer=req.footer?`<text x="${W/2}" y="${H-40}" text-anchor="middle" font-family="Anton" font-size="34" letter-spacing="6" fill="${accent}">${esc(req.footer.toUpperCase())}</text>`:"";
  let body="";
  if(req.format==="classic-macro"){
    const [top,bottom]=splitPair(req,req.topText,req.bottomText);
    body=`${imgTag(bg,{x:0,y:0,w:W,h:H})}${imgTag(subj,{x:190,y:330,w:700,h:620},"contain",1,36,false,"cs")}
    <rect y="0" width="${W}" height="430" fill="url(#scrimT)"/><rect y="880" width="${W}" height="470" fill="url(#scrimB)"/>
    ${tagPill(req.tag,48,44)}${textBox(top,{x:56,y:110,w:968,h:300},{maxFont:104,accent,maxLines:4})}
    ${textBox(bottom||req.subheadline||"",{x:56,y:960,w:968,h:270},{maxFont:104,accent,maxLines:4})}${footer}`;
  } else if(req.format==="breaking-news"){
    body=`${imgTag(bg,{x:0,y:0,w:W,h:840})}${imgTag(subj,{x:590,y:90,w:420,h:620},"contain",1,32,false,"bs")}${imgTag(inset,{x:56,y:56,w:250,h:250},"cover",1,0,true,"bi")}
    <rect y="560" width="${W}" height="300" fill="url(#scrimB)"/>
    <rect x="0" y="840" width="${W}" height="96" fill="#dc2626"/><circle cx="76" cy="888" r="17" fill="#fff"/>
    <text x="112" y="905" font-family="Anton" font-size="54" letter-spacing="4" fill="#fff">BREAKING NEWS</text>
    <text x="1024" y="905" text-anchor="end" font-family="Anton" font-size="40" letter-spacing="3" fill="#fecaca">LIVE</text>
    <rect x="0" y="936" width="${W}" height="330" fill="#050505"/>
    ${textBox(headline,{x:56,y:956,w:968,h:290},{maxFont:96,accent,maxLines:4,align:"start"})}
    <rect x="0" y="1266" width="${W}" height="84" fill="#1e3a8a"/>
    ${textBox(req.subheadline||req.footer||"DEVELOPING STORY",{x:40,y:1276,w:1000,h:64},{maxFont:38,accent:"#bfdbfe",maxLines:1})}`;
  } else if(req.format==="approve-reject"){
    const [rej,app]=splitPair(req,req.rejectText,req.approveText);
    body=`
    <rect width="${W}" height="675" fill="url(#panelR)"/>${imgTag(bg,{x:330,y:0,w:750,h:675},"cover",0.38)}
    <rect y="675" width="${W}" height="675" fill="url(#panelG)"/>${imgTag(subj,{x:330,y:675,w:750,h:675},"cover",0.38)}
    <rect y="0" width="${W}" height="675" fill="url(#scrimT)" opacity="0.55"/><rect y="675" width="${W}" height="675" fill="url(#scrimB)" opacity="0.55"/>
    <circle cx="185" cy="300" r="118" fill="#ef4444" fill-opacity="0.18" stroke="#f87171" stroke-width="6"/>
    <path d="M125 240 L245 360 M245 240 L125 360" stroke="#f87171" stroke-width="30" stroke-linecap="round"/>
    <text x="185" y="505" text-anchor="middle" font-family="Anton" font-size="64" letter-spacing="6" fill="#fca5a5">NAH</text>
    <circle cx="185" cy="975" r="118" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="6"/>
    <path d="M115 980 L168 1033 L262 915" fill="none" stroke="${accent}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="185" y="1180" text-anchor="middle" font-family="Anton" font-size="64" letter-spacing="6" fill="${accent}">YEAH</text>
    <rect y="668" width="${W}" height="14" fill="#fff"/>
    ${imgTag(inset,{x:880,y:575,w:170,h:170},"cover",1,0,true,"ai")}
    ${textBox(rej,{x:360,y:70,w:660,h:535},{maxFont:88,accent,maxLines:6})}
    ${textBox(app,{x:360,y:745,w:660,h:535},{maxFont:88,accent,maxLines:6})}`;
  } else if(req.format==="two-buttons"){
    const [left,right]=splitPair(req,req.leftText,req.rightText);
    body=`${imgTag(bg,{x:0,y:0,w:W,h:H},"cover",0.35)}<rect width="${W}" height="${H}" fill="#020617" opacity="0.55"/>
    ${tagPill(req.tag||"CHOOSE",48,44,"#dc2626","#ffffff")}
    ${textBox(headline&&left!==headline?headline:"PICK *ONE*",{x:56,y:110,w:968,h:190},{maxFont:92,accent,maxLines:2})}
    <rect x="48" y="330" width="984" height="560" rx="52" fill="#111827" stroke="#374151" stroke-width="6"/>
    <ellipse cx="300" cy="650" rx="218" ry="178" fill="#000"/><ellipse cx="300" cy="622" rx="205" ry="165" fill="url(#btn)"/>
    <ellipse cx="780" cy="650" rx="218" ry="178" fill="#000"/><ellipse cx="780" cy="622" rx="205" ry="165" fill="url(#btn)"/>
    <ellipse cx="235" cy="545" rx="95" ry="38" fill="#fff" opacity="0.28"/><ellipse cx="715" cy="545" rx="95" ry="38" fill="#fff" opacity="0.28"/>
    ${textBox(left,{x:125,y:500,w:350,h:245},{maxFont:56,accent:"#fef08a",maxLines:4})}
    ${textBox(right,{x:605,y:500,w:350,h:245},{maxFont:56,accent:"#fef08a",maxLines:4})}
    ${imgTag(subj,{x:415,y:900,w:250,h:250},"cover",1,0,true,"ts")}
    ${textBox(req.subheadline||req.bottomText||"ME, SWEATING",{x:56,y:1155,w:968,h:110},{maxFont:72,accent,maxLines:2})}${footer}`;
  } else if(req.format==="hot-take-banner"){
    body=`${imgTag(bg,{x:0,y:0,w:W,h:H})}${imgTag(subj,{x:640,y:70,w:380,h:380},"contain",1,32,false,"hs")}
    <rect width="${W}" height="${H}" fill="#000" opacity="0.42"/>
    <rect x="64" y="300" width="952" height="760" rx="44" fill="#fafafa"/>
    <rect x="64" y="300" width="952" height="104" rx="44" fill="#dc2626"/><rect x="64" y="360" width="952" height="44" fill="#dc2626"/>
    <text x="540" y="370" text-anchor="middle" font-family="Anton" font-size="48" letter-spacing="5" fill="#fff">${esc((req.tag||"HOT TAKE").toUpperCase())}</text>
    ${textBox(headline,{x:116,y:450,w:848,h:430},{maxFont:92,color:"#0f172a",accent:"#dc2626",maxLines:6})}
    <rect x="240" y="918" width="600" height="92" rx="20" fill="#0f172a"/>
    <text x="540" y="980" text-anchor="middle" font-family="Anton" font-size="44" letter-spacing="5" fill="#fff">CHANGE MY MIND</text>${footer}`;
  } else if(req.format==="side-by-side"){
    const [left,right]=splitPair(req,req.leftText,req.rightText);
    body=`<rect width="540" height="${H}" fill="#052e2b"/><rect x="540" width="540" height="${H}" fill="#450a0a"/>
    ${imgTag(bg,{x:0,y:150,w:540,h:760},"cover",0.5)}${imgTag(subj,{x:540,y:150,w:540,h:760},"cover",0.5)}
    <rect width="540" height="150" fill="#0d9488"/><rect x="540" width="540" height="150" fill="#be123c"/>
    <text x="270" y="98" text-anchor="middle" font-family="Anton" font-size="56" letter-spacing="3" fill="#fff">EXPECTATION</text>
    <text x="810" y="98" text-anchor="middle" font-family="Anton" font-size="56" letter-spacing="3" fill="#fff">REALITY</text>
    <rect x="533" width="14" height="${H}" fill="#fff"/>
    <rect y="900" width="${W}" height="450" fill="url(#scrimB)"/>
    ${textBox(left,{x:40,y:930,w:460,h:300},{maxFont:68,accent,maxLines:5})}
    ${textBox(right,{x:580,y:930,w:460,h:300},{maxFont:68,accent,maxLines:5})}${footer}`;
  }
  return head+body+"</svg>";
}

/** Generic server render for ANY template: artwork + Anton autofit text layers + optional photo background. */
export function buildGenericTemplateSvg(tpl:{width:number;height:number;artworkSvg:string},layers:{text:string;x:number;y:number;maxWidth:number;fontSize:number;fill:string;uppercase?:boolean;align?:string}[],backgroundDataUrl?:string):string{
  const W=tpl.width,H=tpl.height;
  const inner=tpl.artworkSvg.replace(/<svg[^>]*>/,"").replace(/<\/svg>\s*$/,"");
  // scale artwork viewBox content to W/H via nested svg
  const vb=/viewBox="([\d.\s-]+)"/.exec(tpl.artworkSvg)?.[1]??`0 0 ${W} ${H}`;
  const texts=layers.map(l=>{
    const w=l.maxWidth*W, maxFont=Math.max(30,l.fontSize*W*1.25);
    return textBox(l.uppercase?l.text.toUpperCase():l.text,{x:l.x*W-w/2,y:l.y*H-maxFont*1.6,w,h:maxFont*3.4},{maxFont,color:l.fill,accent:"#a3e635",maxLines:4});
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#020617"/>${backgroundDataUrl?imgTag(backgroundDataUrl,{x:0,y:0,w:W,h:H}):`<svg x="0" y="0" width="${W}" height="${H}" viewBox="${vb}" preserveAspectRatio="xMidYMid slice">${inner}</svg>`}${texts}</svg>`;
}
