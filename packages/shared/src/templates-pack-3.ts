import type { Template } from "./schemas";

/**
 * Third pack of 5 original parametric SVG templates (PRJ-4237..PRJ-4241).
 * Brings total live original template catalogue to 39.
 */
export const PACK_3_TEMPLATES: Template[] = [
  {
    id: "boss-health-bar",
    slug: "boss-health-bar",
    name: "Boss Health Bar UI",
    description: "Original RPG boss-bar overlay for turning minor inconveniences into final battles.",
    category: "classic",
    width: 1280,
    height: 720,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["gaming", "boss", "health-bar", "rpg", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="bossBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#09090b"/><stop offset="100%" stop-color="#271216"/>
    </linearGradient>
    <linearGradient id="hp" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#7f1d1d"/><stop offset="100%" stop-color="#ef4444"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bossBg)"/>
  <text x="640" y="340" text-anchor="middle" font-family="system-ui, sans-serif" font-size="140">⚔️</text>
  <rect x="140" y="555" width="1000" height="44" rx="6" fill="#09090b" stroke="#fbbf24" stroke-width="4"/>
  <rect x="146" y="561" width="840" height="32" rx="3" fill="url(#hp)"/>
</svg>`,
    defaultLayers: [
      { id: "boss", text: "MONDAY MORNING INBOX", x: 0.5, y: 0.72, maxWidth: 0.76, fontSize: 0.056, fontFamily: "Georgia, 'Times New Roman', serif", fill: "#fef3c7", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
      { id: "phase", text: "PHASE II: 'PER MY LAST EMAIL'", x: 0.5, y: 0.89, maxWidth: 0.76, fontSize: 0.04, fontFamily: "ui-monospace, monospace", fill: "#fca5a5", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "red-green-flags",
    slug: "red-green-flags",
    name: "Green Flags vs Red Flags",
    description: "Crisp two-column checklist card for playful dating, product, or friend-group audits.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["flags", "dating", "comparison", "checklist", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="44" y="130" width="474" height="900" rx="28" fill="#052e16" stroke="#22c55e" stroke-width="4"/>
  <rect x="562" y="130" width="474" height="900" rx="28" fill="#450a0a" stroke="#ef4444" stroke-width="4"/>
  <text x="281" y="210" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="38" fill="#4ade80">GREEN FLAGS</text>
  <text x="799" y="210" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="38" fill="#f87171">RED FLAGS</text>
</svg>`,
    defaultLayers: [
      { id: "hdr", text: "APP REVIEW CHECKLIST", x: 0.5, y: 0.065, maxWidth: 0.86, fontSize: 0.044, fontFamily: "ui-monospace, monospace", fill: "#fafafa", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "green", text: "• Exports PNG with zero login\n• No watermark\n• Has an MCP API", x: 0.26, y: 0.48, maxWidth: 0.38, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#dcfce7", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
      { id: "red", text: "• 'Sign up to download'\n• Giant corner logo\n• Surprise subscription", x: 0.74, y: 0.48, maxWidth: 0.38, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fee2e2", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "corporate-humblebrag",
    slug: "corporate-humblebrag",
    name: "Corporate Humblebrag Card",
    description: "Clean satire post card parodying dramatic business-network life lessons.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["corporate", "linkedin", "satire", "humblebrag", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#f1f5f9"/>
  <rect x="64" y="100" width="952" height="880" rx="28" fill="#ffffff" stroke="#cbd5e1" stroke-width="4"/>
  <circle cx="150" cy="195" r="46" fill="#334155"/>
  <rect x="220" y="162" width="310" height="26" rx="8" fill="#0f172a"/>
  <rect x="220" y="200" width="220" height="18" rx="6" fill="#94a3b8"/>
  <rect x="820" y="170" width="130" height="44" rx="22" fill="#e0e7ff"/>
  <text x="885" y="200" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="20" fill="#3730a3">SATIRE</text>
  <line x1="110" y1="860" x2="970" y2="860" stroke="#e2e8f0" stroke-width="3"/>
  <text x="540" y="925" text-anchor="middle" font-family="system-ui, sans-serif" font-size="28" fill="#64748b">Agree?   ·   Repost   ·   Reflect</text>
</svg>`,
    defaultLayers: [
      { id: "post", text: "Today my toaster burned my bread.\n\nHere are 7 things it taught me about scalable cloud architecture and radical humility.\n\nAgree? 🧵", x: 0.5, y: 0.52, maxWidth: 0.78, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
  {
    id: "weather-forecast",
    slug: "weather-forecast",
    name: "Chaotic Weather Forecast",
    description: "Original forecast card for predicting mood swings, deadlines, or group-chat drama.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["weather", "forecast", "mood", "classic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#sky)"/>
  <text x="540" y="340" text-anchor="middle" font-family="system-ui, sans-serif" font-size="180">⛈️</text>
  <rect x="80" y="640" width="920" height="340" rx="32" fill="#0f172a" fill-opacity="0.72" stroke="#38bdf8" stroke-opacity="0.4" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      { id: "title", text: "TODAY'S FORECAST", x: 0.5, y: 0.11, maxWidth: 0.84, fontSize: 0.052, fontFamily: "ui-monospace, monospace", fill: "#e0f2fe", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "temp", text: "98% CHANCE OF SCOPE CREEP", x: 0.5, y: 0.72, maxWidth: 0.78, fontSize: 0.048, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#ffffff", stroke: "#000000", strokeWidth: 5, uppercase: true, align: "center" },
      { id: "note", text: "Low chance of going to bed on time.", x: 0.5, y: 0.83, maxWidth: 0.76, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#bae6fd", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "calendar-schedule",
    slug: "calendar-schedule",
    name: "Chaotic Calendar Block",
    description: "Minimal daily agenda card parodying overbooked schedules and procrastination.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["calendar", "schedule", "agenda", "work", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#fafafa"/>
  <rect x="72" y="72" width="936" height="150" rx="28" fill="#4f46e5"/>
  <text x="540" y="164" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="800" font-size="44" fill="#ffffff" letter-spacing="4">MY SCHEDULE</text>
  <rect x="72" y="270" width="936" height="200" rx="20" fill="#e0e7ff" stroke="#818cf8" stroke-width="4"/>
  <rect x="72" y="510" width="936" height="200" rx="20" fill="#fef3c7" stroke="#f59e0b" stroke-width="4"/>
  <rect x="72" y="750" width="936" height="200" rx="20" fill="#fee2e2" stroke="#ef4444" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      { id: "slot1", text: "09:00 — Stare at coffee", x: 0.5, y: 0.34, maxWidth: 0.8, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#312e81", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
      { id: "slot2", text: "14:00 — 'Quick 10-min tweak'", x: 0.5, y: 0.565, maxWidth: 0.8, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#78350f", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
      { id: "slot3", text: "23:45 — Rebuild everything from scratch", x: 0.5, y: 0.785, maxWidth: 0.8, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#7f1d1d", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
    ],
  },
];
