import type { Template } from "./schemas";

/**
 * Second pack of 12 original parametric SVG templates (PRJ-4202..PRJ-4236).
 * Zero ripped franchise assets, watermarks, or copyrighted stills.
 */
export const PACK_2_TEMPLATES: Template[] = [
  {
    id: "wanted-poster",
    slug: "wanted-poster",
    name: "Wanted Poster",
    description: "Classic parchment bounty poster with original framing for playful callouts.",
    category: "classic",
    width: 1080,
    height: 1350,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["wanted", "poster", "bounty", "classic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">
  <rect width="1080" height="1350" fill="#e7d3ad"/>
  <rect x="44" y="44" width="992" height="1262" fill="none" stroke="#451a03" stroke-width="10"/>
  <rect x="64" y="64" width="952" height="1222" fill="none" stroke="#78350f" stroke-width="3"/>
  <text x="540" y="210" text-anchor="middle" font-family="Georgia, serif" font-weight="900" font-size="112" fill="#451a03" letter-spacing="10">WANTED</text>
  <rect x="140" y="270" width="800" height="620" fill="#d6be92" stroke="#451a03" stroke-width="6"/>
  <text x="540" y="610" text-anchor="middle" font-family="system-ui, sans-serif" font-size="160">🕵️</text>
  <text x="540" y="1000" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="40" fill="#451a03" letter-spacing="4">REWARD</text>
</svg>`,
    defaultLayers: [
      { id: "crime", text: "PUSHING DIRECTLY TO MAIN ON A FRIDAY", x: 0.5, y: 0.83, maxWidth: 0.82, fontSize: 0.04, fontFamily: "Georgia, 'Times New Roman', serif", fill: "#451a03", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "reward", text: "$0.00 + ONE SIDE-EYE", x: 0.5, y: 0.91, maxWidth: 0.78, fontSize: 0.038, fontFamily: "ui-monospace, monospace", fill: "#7f1d1d", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "trading-card",
    slug: "trading-card",
    name: "Holographic Trading Card",
    description: "Original collectible stat card with rarity frame and custom ability text.",
    category: "statement",
    width: 1080,
    height: 1350,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["card", "trading", "stats", "collectible", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">
  <defs>
    <linearGradient id="holo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f59e0b"/><stop offset="50%" stop-color="#a855f7"/><stop offset="100%" stop-color="#06b6d4"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1350" rx="56" fill="url(#holo)"/>
  <rect x="44" y="44" width="992" height="1262" rx="36" fill="#0f172a"/>
  <rect x="96" y="160" width="888" height="580" rx="20" fill="#1e293b" stroke="#475569" stroke-width="4"/>
  <text x="540" y="485" text-anchor="middle" font-family="system-ui, sans-serif" font-size="160">⚡</text>
  <rect x="96" y="790" width="888" height="440" rx="20" fill="#1e293b"/>
  <text x="540" y="1265" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#94a3b8" letter-spacing="4">RARE · EDITION 001</text>
</svg>`,
    defaultLayers: [
      { id: "title", text: "THE 2 AM SHIPPER", x: 0.5, y: 0.085, maxWidth: 0.8, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fef3c7", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "ability", text: "Special Move: Closes 30 backlog tickets before sunrise. Weak to expired OAuth tokens.", x: 0.5, y: 0.74, maxWidth: 0.76, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e2e8f0", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "bingo-card",
    slug: "bingo-card",
    name: "Group Chat Bingo (3×3)",
    description: "Clean nine-square bingo grid built for instant community inside jokes.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["bingo", "grid", "community", "3x3", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="60" y="170" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="390" y="170" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="720" y="170" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="60" y="470" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="390" y="470" width="300" height="270" rx="18" fill="#312e81" stroke="#818cf8" stroke-width="5"/>
  <rect x="720" y="470" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="60" y="770" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="390" y="770" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="720" y="770" width="300" height="270" rx="18" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      { id: "hdr", text: "DAILY STANDUP BINGO", x: 0.5, y: 0.085, maxWidth: 0.86, fontSize: 0.052, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
      { id: "free", text: "FREE SPACE: 'Can you see my screen?'", x: 0.5, y: 0.56, maxWidth: 0.26, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e0e7ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "c1", text: "'Quick question'", x: 0.195, y: 0.28, maxWidth: 0.24, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e4e4e7", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "c2", text: "'You're on mute'", x: 0.805, y: 0.84, maxWidth: 0.24, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e4e4e7", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "pov-card",
    slug: "pov-card",
    name: "POV Scenario Card",
    description: "Minimal vertical Reels/Feed POV format with high-contrast text framing.",
    category: "statement",
    width: 1080,
    height: 1350,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["pov", "reels", "vertical", "instagram", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">
  <defs>
    <linearGradient id="povg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#18181b"/><stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1350" fill="url(#povg)"/>
  <rect x="72" y="140" width="936" height="1070" rx="40" fill="#09090b" stroke="#27272a" stroke-width="4"/>
  <rect x="440" y="210" width="200" height="58" rx="29" fill="#4f46e5"/>
  <text x="540" y="250" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="800" font-size="28" fill="#ffffff" letter-spacing="5">POV</text>
</svg>`,
    defaultLayers: [
      { id: "pov", text: "You said 'let me just fix this one tiny bug' before lunch and now the sun is setting.", x: 0.5, y: 0.54, maxWidth: 0.72, fontSize: 0.048, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fafafa", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "copypasta-card",
    slug: "copypasta-card",
    name: "Text-Only / Copypasta Card",
    description: "Clean high-contrast note card designed for unhinged essays and lore drops.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["text", "copypasta", "note", "lore", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#fef9c3"/>
  <rect x="72" y="72" width="936" height="936" rx="28" fill="#fffbeb" stroke="#f59e0b" stroke-width="4"/>
  <line x1="140" y1="220" x2="940" y2="220" stroke="#fde68a" stroke-width="4"/>
  <text x="140" y="170" font-family="ui-monospace, monospace" font-weight="700" font-size="28" fill="#b45309">ARCHIVE NOTE · 02:14 AM</text>
</svg>`,
    defaultLayers: [
      { id: "body", text: "I am not saying the deployment worked because I looked away. I am just saying nobody make eye contact with the dashboard.", x: 0.5, y: 0.54, maxWidth: 0.74, fontSize: 0.048, fontFamily: "Georgia, 'Times New Roman', serif", fill: "#451a03", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "rating-card",
    slug: "rating-card",
    name: "Meme Review / Rating Card",
    description: "Crisp verdict stamp card for scoring takes, snacks, or chaotic ideas out of 10.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["rating", "review", "score", "verdict", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <circle cx="540" cy="460" r="240" fill="#18181b" stroke="#22c55e" stroke-width="18"/>
  <text x="540" y="130" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="28" fill="#a1a1aa" letter-spacing="5">OFFICIAL VERDICT</text>
  <rect x="140" y="790" width="800" height="170" rx="28" fill="#18181b" stroke="#27272a" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      { id: "score", text: "10/10", x: 0.5, y: 0.425, maxWidth: 0.4, fontSize: 0.1, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#4ade80", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
      { id: "note", text: "No notes. Absolute cinema.", x: 0.5, y: 0.81, maxWidth: 0.68, fontSize: 0.048, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "flowchart-meme",
    slug: "flowchart-meme",
    name: "Decision Flowchart",
    description: "Minimal YES/NO branching diagram for inevitable punchlines.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["flowchart", "diagram", "decision", "yes-no", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#0f172a"/>
  <rect x="240" y="90" width="600" height="190" rx="24" fill="#1e293b" stroke="#6366f1" stroke-width="5"/>
  <line x1="380" y1="280" x2="260" y2="540" stroke="#94a3b8" stroke-width="6"/>
  <line x1="700" y1="280" x2="820" y2="540" stroke="#94a3b8" stroke-width="6"/>
  <rect x="64" y="540" width="420" height="220" rx="24" fill="#064e3b" stroke="#34d399" stroke-width="5"/>
  <rect x="596" y="540" width="420" height="220" rx="24" fill="#7f1d1d" stroke="#fb7185" stroke-width="5"/>
  <text x="275" y="420" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="800" font-size="26" fill="#6ee7b7">YES</text>
  <text x="805" y="420" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="800" font-size="26" fill="#fda4af">NO</text>
</svg>`,
    defaultLayers: [
      { id: "q", text: "Did it pass tests?", x: 0.5, y: 0.17, maxWidth: 0.5, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f8fafc", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "yes", text: "Deploy it now", x: 0.25, y: 0.6, maxWidth: 0.34, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#d1fae5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "no", text: "Check why & ship", x: 0.75, y: 0.6, maxWidth: 0.34, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#ffe4e6", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "receipt-meme",
    slug: "receipt-meme",
    name: "Thermal Receipt Meme",
    description: "Original paper receipt layout for itemizing absurd costs or life choices.",
    category: "classic",
    width: 1080,
    height: 1350,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["receipt", "invoice", "itemized", "classic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">
  <rect width="1080" height="1350" fill="#18181b"/>
  <rect x="170" y="90" width="740" height="1170" fill="#fafafa"/>
  <line x1="220" y1="260" x2="860" y2="260" stroke="#0f172a" stroke-width="3" stroke-dasharray="10 8"/>
  <line x1="220" y1="1040" x2="860" y2="1040" stroke="#0f172a" stroke-width="3" stroke-dasharray="10 8"/>
  <text x="540" y="190" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="800" font-size="44" fill="#0f172a">OFFICIAL RECEIPT</text>
  <text x="540" y="1140" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" fill="#64748b">THANK YOU · NO REFUNDS</text>
</svg>`,
    defaultLayers: [
      { id: "items", text: "1x 'Quick 5-min fix' ...... 3.5 hrs\n2x Cold coffees ............. $0.00\n1x Clean deploy ............ Priceless", x: 0.5, y: 0.48, maxWidth: 0.58, fontSize: 0.032, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "patch-notes",
    slug: "patch-notes",
    name: "Patch Notes / Changelog",
    description: "Developer changelog card for roasting life updates and friend-group drama.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["patch-notes", "changelog", "dev", "release", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#020617"/>
  <rect x="64" y="64" width="952" height="952" rx="28" fill="#0f172a" stroke="#334155" stroke-width="4"/>
  <rect x="64" y="64" width="952" height="110" rx="28" fill="#1e293b"/>
  <circle cx="122" cy="119" r="14" fill="#ef4444"/><circle cx="166" cy="119" r="14" fill="#eab308"/><circle cx="210" cy="119" r="14" fill="#22c55e"/>
  <text x="540" y="128" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="26" fill="#94a3b8">RELEASE NOTES</text>
</svg>`,
    defaultLayers: [
      { id: "notes", text: "+ Fixed sleep schedule (temporarily)\n- Removed 47 unused tabs\n! Known issue: still checking analytics at 2 AM", x: 0.5, y: 0.52, maxWidth: 0.78, fontSize: 0.04, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fill: "#a5f3fc", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "achievement-unlocked",
    slug: "achievement-unlocked",
    name: "Achievement Unlocked Banner",
    description: "Original dark-glass trophy toast celebrating tiny dubious accomplishments.",
    category: "classic",
    width: 1280,
    height: 720,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["achievement", "gaming", "trophy", "toast", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <rect width="1280" height="720" fill="#09090b"/>
  <rect x="90" y="210" width="1100" height="300" rx="150" fill="#18181b" stroke="#22c55e" stroke-width="8"/>
  <circle cx="250" cy="360" r="102" fill="#22c55e"/>
  <text x="250" y="395" text-anchor="middle" font-family="system-ui, sans-serif" font-size="108">🏆</text>
  <text x="410" y="315" font-family="ui-monospace, monospace" font-weight="800" font-size="28" fill="#4ade80" letter-spacing="4">ACHIEVEMENT UNLOCKED</text>
</svg>`,
    defaultLayers: [
      { id: "title", text: "Deployed on the very first try", x: 0.61, y: 0.55, maxWidth: 0.56, fontSize: 0.068, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fafafa", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "seven-lines-loss",
    slug: "seven-lines-loss",
    name: "Minimal Seven Lines",
    description: "Abstract four-panel minimalist homage rendered purely with seven geometric strokes.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["minimal", "abstract", "lines", "4-panel", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#fafafa"/>
  <line x1="540" y1="80" x2="540" y2="1000" stroke="#0f172a" stroke-width="10"/>
  <line x1="80" y1="540" x2="1000" y2="540" stroke="#0f172a" stroke-width="10"/>
  <!-- Panel 1 -->
  <line x1="290" y1="180" x2="290" y2="440" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <!-- Panel 2 -->
  <line x1="720" y1="180" x2="720" y2="440" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <line x1="830" y1="240" x2="830" y2="440" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <!-- Panel 3 -->
  <line x1="240" y1="640" x2="240" y2="900" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <line x1="350" y1="640" x2="350" y2="900" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <!-- Panel 4 -->
  <line x1="700" y1="640" x2="700" y2="900" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
  <line x1="780" y1="880" x2="920" y2="880" stroke="#0f172a" stroke-width="22" stroke-linecap="round"/>
</svg>`,
    defaultLayers: [
      { id: "caption", text: "IS THIS...?", x: 0.5, y: 0.055, maxWidth: 0.6, fontSize: 0.044, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#0f172a", stroke: "#ffffff", strokeWidth: 4, uppercase: true, align: "center" },
    ],
  },
  {
    id: "split-dialogue",
    slug: "split-dialogue",
    name: "Split Dialogue (Loud vs Calm)",
    description: "Original high-contrast two-side argument card (dramatic left vs unbothered right).",
    category: "comparison",
    width: 1280,
    height: 720,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["split", "dialogue", "argument", "calm", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <rect x="0" y="0" width="636" height="720" fill="#7f1d1d"/>
  <rect x="644" y="0" width="636" height="720" fill="#0f172a"/>
  <rect x="636" y="0" width="8" height="720" fill="#fafafa"/>
  <text x="318" y="210" text-anchor="middle" font-family="system-ui, sans-serif" font-size="130">😤</text>
  <text x="962" y="210" text-anchor="middle" font-family="system-ui, sans-serif" font-size="130">😐</text>
</svg>`,
    defaultLayers: [
      { id: "left", text: "YOU CAN'T JUST PUT EVERYTHING ON ONE WORKER!", x: 0.25, y: 0.64, maxWidth: 0.42, fontSize: 0.062, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#fee2e2", stroke: "#450a0a", strokeWidth: 5, uppercase: true, align: "center" },
      { id: "right", text: "It's already live.", x: 0.75, y: 0.64, maxWidth: 0.42, fontSize: 0.066, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e2e8f0", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
];
