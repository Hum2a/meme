import type { Template } from "./schemas";

/**
 * Fourth pack of 5 original parametric SVG templates (PRJ-4215, 4218, 4223, 4225, 4226).
 * Brings total live original template catalogue to 44.
 */
export const PACK_4_TEMPLATES: Template[] = [
  {
    id: "collage-moodboard",
    slug: "collage-moodboard",
    name: "Collage / Moodboard",
    description: "Asymmetric editorial 3-tile moodboard for vibes, eras, and aesthetic roundups.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["collage", "moodboard", "aesthetic", "grid", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="44" y="44" width="600" height="992" rx="28" fill="#1e1b4b" stroke="#6366f1" stroke-width="4"/>
  <rect x="668" y="44" width="368" height="484" rx="28" fill="#3b0764" stroke="#a855f7" stroke-width="4"/>
  <rect x="668" y="552" width="368" height="484" rx="28" fill="#064e3b" stroke="#34d399" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      { id: "main", text: "CURRENT ERA", x: 0.31, y: 0.5, maxWidth: 0.48, fontSize: 0.052, fontFamily: "Georgia, 'Times New Roman', serif", fill: "#e0e7ff", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "top-r", text: "2 AM deploys", x: 0.785, y: 0.27, maxWidth: 0.28, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f3e8ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "bot-r", text: "Green CI checks", x: 0.785, y: 0.74, maxWidth: 0.28, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#d1fae5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "reaction-caption",
    slug: "reaction-caption",
    name: "Reaction Caption Frame",
    description: "Top white reaction bar above a crisp dark studio frame (BYO-image ready).",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["reaction", "caption", "bar", "byo", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="0" y="0" width="1080" height="280" fill="#ffffff"/>
  <circle cx="540" cy="680" r="190" fill="#27272a" stroke="#52525b" stroke-width="5"/>
  <text x="540" y="725" text-anchor="middle" font-family="system-ui, sans-serif" font-size="140">👀</text>
</svg>`,
    defaultLayers: [
      { id: "bar", text: "Me pretending I definitely read the docs before hitting deploy:", x: 0.5, y: 0.13, maxWidth: 0.88, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "reverse-draw-cards",
    slug: "reverse-draw-cards",
    name: "Draw 25 / Reverse Choice",
    description: "Original card-game dilemma format with zero copyrighted card branding.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["cards", "draw", "reverse", "choice", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#0f172a"/>
  <rect x="120" y="130" width="520" height="720" rx="44" fill="#fafafa" stroke="#e2e8f0" stroke-width="8" transform="rotate(-8 380 490)"/>
  <rect x="170" y="170" width="420" height="640" rx="30" fill="#dc2626" transform="rotate(-8 380 490)"/>
  <rect x="650" y="420" width="320" height="440" rx="32" fill="#2563eb" stroke="#93c5fd" stroke-width="6" transform="rotate(10 810 640)"/>
  <text x="810" y="660" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="96" fill="#fff" transform="rotate(10 810 640)">+25</text>
</svg>`,
    defaultLayers: [
      { id: "dare", text: "Write unit tests before shipping\nOR\nDraw 25", x: 0.36, y: 0.45, maxWidth: 0.34, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#ffffff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "chad-comparison",
    slug: "chad-comparison",
    name: "Dramatic vs Unbothered Chart",
    description: "Original side-by-side comparison poster contrasting overthinking with simplicity.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["comparison", "chart", "contrast", "simple", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="44" y="44" width="474" height="992" rx="28" fill="#18181b" stroke="#f43f5e" stroke-width="5"/>
  <rect x="562" y="44" width="474" height="992" rx="28" fill="#18181b" stroke="#22c55e" stroke-width="5"/>
  <text x="281" y="230" text-anchor="middle" font-family="system-ui, sans-serif" font-size="130">😩</text>
  <text x="799" y="230" text-anchor="middle" font-family="system-ui, sans-serif" font-size="130">😎</text>
</svg>`,
    defaultLayers: [
      { id: "left", text: "OVERTHINKER\n\n• 14 microservices\n• 3 build tools\n• Still not live", x: 0.26, y: 0.58, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fecdd3", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
      { id: "right", text: "UNBOTHERED\n\n• One Worker\n• Shared Zod types\n• Deployed in 20s", x: 0.74, y: 0.58, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#bbf7d0", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "crowd-reaction",
    slug: "crowd-reaction",
    name: "Crowd Reaction Card",
    description: "Original minimalist crowd spotlight card for unanimous group-chat reactions.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["crowd", "reaction", "group-chat", "classic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#18181b"/>
  <rect x="64" y="64" width="952" height="580" rx="32" fill="#27272a" stroke="#52525b" stroke-width="4"/>
  <text x="540" y="870" text-anchor="middle" font-family="system-ui, sans-serif" font-size="140">🤯 🤯 🤯</text>
</svg>`,
    defaultLayers: [
      { id: "event", text: "WHEN SOMEONE FINALLY\nDROPS THE CLEAN PNG\nWITHOUT A WATERMARK", x: 0.5, y: 0.33, maxWidth: 0.78, fontSize: 0.052, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#fafafa", stroke: "#000000", strokeWidth: 6, uppercase: true, align: "center" },
    ],
  },
];
