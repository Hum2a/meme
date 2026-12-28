import type { Template } from "./schemas";
import { PACK_2_TEMPLATES } from "./templates-pack-2";
import { PACK_3_TEMPLATES } from "./templates-pack-3";
import { PACK_4_TEMPLATES } from "./templates-pack-4";
import { TEMPLATES_PACK_5 } from "./templates-pack-5";
import { EMOJI_SEQUENCE_TEMPLATES } from "./templates-emoji-sequence";

/**
 * Original parametric SVG meme templates created specifically for meme.humza.website.
 * Zero ripped franchise art, watermarks, or copyrighted stills (PRJ-4178).
 */
export const STARTER_TEMPLATES: Template[] = [
  {
    id: "classic-macro",
    slug: "classic-macro",
    name: "Classic Image Macro",
    description: "Bold top and bottom text over a crisp dark-studio gradient canvas (or upload your own BYO image).",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["classic", "top-bottom", "byo-friendly", "square"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <radialGradient id="g1" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#312e81"/>
      <stop offset="55%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#09090b"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#g1)"/>
  <circle cx="540" cy="540" r="320" fill="none" stroke="#6366f1" stroke-opacity="0.25" stroke-width="2" stroke-dasharray="14 10"/>
  <circle cx="540" cy="540" r="210" fill="#4f46e5" fill-opacity="0.14"/>
  <text x="540" y="535" text-anchor="middle" font-family="system-ui, sans-serif" font-size="140">🎭</text>
  <text x="540" y="615" text-anchor="middle" font-family="system-ui, sans-serif" font-size="26" fill="#a5b4fc" letter-spacing="4">UPLOAD YOUR OWN OR EDIT TEXT</text>
</svg>`,
    defaultLayers: [
      {
        id: "top",
        text: "WHEN THE DEPLOY PASSES",
        x: 0.5,
        y: 0.12,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 7,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom",
        text: "ON THE VERY FIRST TRY",
        x: 0.5,
        y: 0.88,
        maxWidth: 0.9,
        fontSize: 0.08,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 7,
        uppercase: true,
        align: "center",
      },
    ],
  },
  {
    id: "approve-reject",
    slug: "approve-reject",
    name: "Nah / Yeah (Two-Panel)",
    description: "Original minimal mascot two-panel rejection/approval format — clean parody-safe replacement.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["two-panel", "comparison", "approval", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <!-- Top panel: reject -->
  <rect x="0" y="0" width="460" height="536" fill="#2b1218"/>
  <rect x="460" y="0" width="620" height="536" fill="#f8fafc"/>
  <circle cx="230" cy="268" r="145" fill="#fb7185" fill-opacity="0.18"/>
  <path d="M165 205 L295 335 M295 205 L165 335" stroke="#fb7185" stroke-width="26" stroke-linecap="round"/>
  <text x="230" y="475" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="38" fill="#fda4af" letter-spacing="4">NAH</text>
  <!-- Divider -->
  <rect x="0" y="536" width="1080" height="8" fill="#09090b"/>
  <!-- Bottom panel: approve -->
  <rect x="0" y="544" width="460" height="536" fill="#0b281c"/>
  <rect x="460" y="544" width="620" height="536" fill="#f8fafc"/>
  <circle cx="230" cy="812" r="145" fill="#34d399" fill-opacity="0.18"/>
  <path d="M150 815 L210 875 L315 745" fill="none" stroke="#34d399" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="230" y="1020" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="38" fill="#6ee7b7" letter-spacing="4">YEAH</text>
</svg>`,
    defaultLayers: [
      {
        id: "reject-text",
        text: "Paying $20/mo for a watermarked meme editor",
        x: 0.71,
        y: 0.25,
        maxWidth: 0.5,
        fontSize: 0.055,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "approve-text",
        text: "Free anonymous export + MCP API for agents",
        x: 0.71,
        y: 0.75,
        maxWidth: 0.5,
        fontSize: 0.055,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
  {
    id: "two-buttons",
    slug: "two-buttons",
    name: "Two Buttons Dilemma",
    description: "Original control-panel console with two glowing red buttons and an impossible decision.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["choice", "dilemma", "buttons", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <radialGradient id="btnGlow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#f87171"/>
      <stop offset="70%" stop-color="#dc2626"/>
      <stop offset="100%" stop-color="#7f1d1d"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#bg)"/>
  <!-- Console deck -->
  <rect x="64" y="120" width="952" height="580" rx="44" fill="#334155" stroke="#475569" stroke-width="6"/>
  <rect x="96" y="152" width="888" height="516" rx="28" fill="#1e293b"/>
  <!-- Left button -->
  <ellipse cx="340" cy="430" rx="165" ry="110" fill="#0f172a"/>
  <ellipse cx="340" cy="408" rx="145" ry="92" fill="url(#btnGlow)"/>
  <ellipse cx="340" cy="390" rx="100" ry="40" fill="#fca5a5" fill-opacity="0.35"/>
  <!-- Right button -->
  <ellipse cx="740" cy="430" rx="165" ry="110" fill="#0f172a"/>
  <ellipse cx="740" cy="408" rx="145" ry="92" fill="url(#btnGlow)"/>
  <ellipse cx="740" cy="390" rx="100" ry="40" fill="#fca5a5" fill-opacity="0.35"/>
  <!-- Bottom status strip -->
  <rect x="140" y="770" width="800" height="180" rx="28" fill="#020617" stroke="#334155" stroke-width="4"/>
  <text x="540" y="818" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#f59e0b" letter-spacing="4">DECISION OVERLOAD</text>
</svg>`,
    defaultLayers: [
      {
        id: "left-btn",
        text: "SHIP THE MVP TONIGHT",
        x: 0.315,
        y: 0.23,
        maxWidth: 0.34,
        fontSize: 0.044,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "right-btn",
        text: "REFACTOR THE MONOREPO",
        x: 0.685,
        y: 0.23,
        maxWidth: 0.34,
        fontSize: 0.044,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom-label",
        text: "ME AT 2:14 AM",
        x: 0.5,
        y: 0.83,
        maxWidth: 0.72,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#fef3c7",
        stroke: "#000000",
        strokeWidth: 5,
        uppercase: true,
        align: "center",
      },
    ],
  },
  {
    id: "expanding-galaxy",
    slug: "expanding-galaxy",
    name: "Ascending Mind (4-Panel)",
    description: "Four escalating tiers of enlightenment rendered with original cosmic geometry.",
    category: "escalation",
    width: 1080,
    height: 1200,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["4-panel", "escalation", "cosmic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1200">
  <rect width="1080" height="1200" fill="#09090b"/>
  <!-- Panel 1 -->
  <rect x="0" y="0" width="660" height="296" fill="#f8fafc"/>
  <rect x="660" y="0" width="420" height="296" fill="#18181b"/>
  <circle cx="870" cy="148" r="46" fill="#52525b"/>
  <!-- Panel 2 -->
  <rect x="0" y="302" width="660" height="296" fill="#f1f5f9"/>
  <rect x="660" y="302" width="420" height="296" fill="#1e293b"/>
  <circle cx="870" cy="450" r="68" fill="#3b82f6" fill-opacity="0.3"/>
  <circle cx="870" cy="450" r="44" fill="#60a5fa"/>
  <!-- Panel 3 -->
  <rect x="0" y="604" width="660" height="296" fill="#e2e8f0"/>
  <rect x="660" y="604" width="420" height="296" fill="#312e81"/>
  <circle cx="870" cy="752" r="98" fill="#a855f7" fill-opacity="0.28"/>
  <circle cx="870" cy="752" r="66" fill="#c084fc" fill-opacity="0.55"/>
  <circle cx="870" cy="752" r="34" fill="#f5d0fe"/>
  <!-- Panel 4 -->
  <rect x="0" y="906" width="660" height="294" fill="#ffffff"/>
  <rect x="660" y="906" width="420" height="294" fill="#0c0a09"/>
  <circle cx="870" cy="1053" r="130" fill="#fbbf24" fill-opacity="0.22"/>
  <circle cx="870" cy="1053" r="96" fill="#f472b6" fill-opacity="0.3"/>
  <circle cx="870" cy="1053" r="64" fill="#38bdf8" fill-opacity="0.55"/>
  <circle cx="870" cy="1053" r="32" fill="#ffffff"/>
  <path d="M870 915 L870 1190 M735 1053 L1005 1053" stroke="#ffffff" stroke-opacity="0.7" stroke-width="4"/>
</svg>`,
    defaultLayers: [
      {
        id: "tier-1",
        text: "Typing a meme in MS Paint",
        x: 0.305,
        y: 0.125,
        maxWidth: 0.56,
        fontSize: 0.04,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "tier-2",
        text: "Using an online template site",
        x: 0.305,
        y: 0.375,
        maxWidth: 0.56,
        fontSize: 0.04,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "tier-3",
        text: "Creating memes with zero login on meme.humza.website",
        x: 0.305,
        y: 0.625,
        maxWidth: 0.56,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "tier-4",
        text: "Letting an AI agent draft JSON docs over MCP",
        x: 0.305,
        y: 0.875,
        maxWidth: 0.56,
        fontSize: 0.038,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
  {
    id: "hot-take-banner",
    slug: "hot-take-banner",
    name: "Hot Take / Change My Mind",
    description: "Clean editorial statement card built for Instagram carousels, lore drops, and spicy takes.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["statement", "hot-take", "instagram", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="ht" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="50%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#ht)"/>
  <rect x="78" y="180" width="924" height="720" rx="40" fill="#fafafa" stroke="#e2e8f0" stroke-width="6"/>
  <rect x="78" y="180" width="924" height="92" rx="40" fill="#4f46e5"/>
  <rect x="78" y="232" width="924" height="40" fill="#4f46e5"/>
  <text x="540" y="238" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="30" fill="#e0e7ff" letter-spacing="5">UNSOLICITED LORE DROP</text>
  <rect x="190" y="742" width="700" height="78" rx="18" fill="#0f172a"/>
  <text x="540" y="792" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="32" fill="#f8fafc" letter-spacing="4">CHANGE MY MIND</text>
</svg>`,
    defaultLayers: [
      {
        id: "take",
        text: "A well-timed PNG beats a 40-slide strategy deck every single time.",
        x: 0.5,
        y: 0.49,
        maxWidth: 0.74,
        fontSize: 0.056,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
  {
    id: "side-by-side",
    slug: "side-by-side",
    name: "Expectation vs Reality",
    description: "Clean split-screen comparison card for quick contrast jokes and product roasts.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["split", "comparison", "expectation", "reality", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect x="0" y="0" width="536" height="1080" fill="#0f172a"/>
  <rect x="544" y="0" width="536" height="1080" fill="#18181b"/>
  <rect x="0" y="0" width="536" height="120" fill="#0d9488"/>
  <rect x="544" y="0" width="536" height="120" fill="#be123c"/>
  <text x="268" y="74" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="38" fill="#ffffff" letter-spacing="4">EXPECTATION</text>
  <text x="812" y="74" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="38" fill="#ffffff" letter-spacing="4">REALITY</text>
  <rect x="536" y="0" width="8" height="1080" fill="#09090b"/>
  <circle cx="268" cy="540" r="140" fill="#14b8a6" fill-opacity="0.16" stroke="#2dd4bf" stroke-opacity="0.4" stroke-width="3"/>
  <circle cx="812" cy="540" r="140" fill="#f43f5e" fill-opacity="0.16" stroke="#fb7185" stroke-opacity="0.4" stroke-width="3"/>
</svg>`,
    defaultLayers: [
      {
        id: "left",
        text: "A quick 10-minute CSS tweak",
        x: 0.25,
        y: 0.5,
        maxWidth: 0.42,
        fontSize: 0.052,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f0fdfa",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "right",
        text: "3 hours later rewriting the layout grid",
        x: 0.75,
        y: 0.5,
        maxWidth: 0.42,
        fontSize: 0.052,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fff1f2",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
  {
    id: "breaking-news",
    slug: "breaking-news",
    name: "Breaking Lore Alert",
    description: "Original broadcast lower-third template built for urgent shitpost announcements.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["news", "breaking", "broadcast", "lore", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="bn" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#172554"/>
      <stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#bn)"/>
  <circle cx="940" cy="120" r="14" fill="#ef4444"/>
  <text x="910" y="130" text-anchor="end" font-family="ui-monospace, monospace" font-weight="700" font-size="28" fill="#fca5a5" letter-spacing="3">LIVE</text>
  <rect x="64" y="680" width="380" height="68" fill="#dc2626"/>
  <text x="254" y="726" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="34" fill="#ffffff" letter-spacing="4">BREAKING NEWS</text>
  <rect x="64" y="748" width="952" height="220" fill="#f8fafc"/>
  <rect x="64" y="968" width="952" height="44" fill="#1e3a8a"/>
  <text x="540" y="998" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#dbeafe" letter-spacing="3">DEVELOPING STORY · SOURCES CONFIRM NO SLEEP</text>
</svg>`,
    defaultLayers: [
      {
        id: "headline",
        text: "Local developer says 'one small fix' before vanishing for 4 hours",
        x: 0.5,
        y: 0.795,
        maxWidth: 0.82,
        fontSize: 0.048,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#0f172a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "top-tag",
        text: "TIMELINE UPDATE",
        x: 0.5,
        y: 0.34,
        maxWidth: 0.8,
        fontSize: 0.068,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
  },
  {
    id: "three-way-triangle",
    slug: "three-way-triangle",
    name: "Pick Two (Triangle)",
    description: "Classic three-constraint tradeoff card with original geometric styling.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["triangle", "choice", "tradeoff", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <polygon points="540,180 900,820 180,820" fill="#4f46e5" fill-opacity="0.14" stroke="#818cf8" stroke-width="6" stroke-linejoin="round"/>
  <circle cx="540" cy="180" r="24" fill="#a5b4fc"/>
  <circle cx="900" cy="820" r="24" fill="#a5b4fc"/>
  <circle cx="180" cy="820" r="24" fill="#a5b4fc"/>
  <text x="540" y="590" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="30" fill="#c7d2fe" letter-spacing="4">PICK TWO</text>
</svg>`,
    defaultLayers: [
      {
        id: "top",
        text: "FAST",
        x: 0.5,
        y: 0.1,
        maxWidth: 0.5,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#ffffff",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom-left",
        text: "FREE",
        x: 0.2,
        y: 0.88,
        maxWidth: 0.35,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#ffffff",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom-right",
        text: "ZERO BUGS",
        x: 0.8,
        y: 0.88,
        maxWidth: 0.35,
        fontSize: 0.06,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#ffffff",
        stroke: "#000000",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
    ],
  },
  {
    id: "four-step-plan",
    slug: "four-step-plan",
    name: "Four-Step Master Plan",
    description: "Original 2x2 storyboard grid where step 4 takes an unexpected plot twist.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["4-panel", "plan", "twist", "storyboard", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="24" y="24" width="504" height="504" rx="28" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="552" y="24" width="504" height="504" rx="28" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="24" y="552" width="504" height="504" rx="28" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="552" y="552" width="504" height="504" rx="28" fill="#2e1065" stroke="#a855f7" stroke-width="4"/>
  <text x="72" y="96" font-family="ui-monospace, monospace" font-weight="800" font-size="34" fill="#a1a1aa">01</text>
  <text x="600" y="96" font-family="ui-monospace, monospace" font-weight="800" font-size="34" fill="#a1a1aa">02</text>
  <text x="72" y="624" font-family="ui-monospace, monospace" font-weight="800" font-size="34" fill="#a1a1aa">03</text>
  <text x="600" y="624" font-family="ui-monospace, monospace" font-weight="800" font-size="34" fill="#d8b4fe">04 (?)</text>
</svg>`,
    defaultLayers: [
      { id: "s1", text: "Write a clean MVP plan", x: 0.255, y: 0.28, maxWidth: 0.4, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "s2", text: "Ship to production in one night", x: 0.745, y: 0.28, maxWidth: 0.4, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "s3", text: "Wake up to 1,220 more tickets", x: 0.255, y: 0.76, maxWidth: 0.4, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "s4", text: "Wake up to 1,220 more tickets", x: 0.745, y: 0.76, maxWidth: 0.4, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f3e8ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "everything-is-fine",
    slug: "everything-is-fine",
    name: "This Is Completely Fine",
    description: "Original warm-amber chaos card for calm optimism during an outage.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["chaos", "fine", "outage", "classic", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="fire" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#991b1b"/>
      <stop offset="45%" stop-color="#ea580c"/>
      <stop offset="100%" stop-color="#451a03"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#fire)"/>
  <rect x="260" y="640" width="560" height="240" rx="20" fill="#78350f"/>
  <rect x="440" y="530" width="200" height="120" rx="24" fill="#fef3c7"/>
  <text x="540" y="608" text-anchor="middle" font-family="system-ui, sans-serif" font-size="68">☕</text>
  <path d="M120 1080 Q180 760 240 940 Q280 820 340 1080 Z" fill="#facc15" fill-opacity="0.45"/>
  <path d="M740 1080 Q800 720 860 920 Q920 790 980 1080 Z" fill="#fb923c" fill-opacity="0.5"/>
</svg>`,
    defaultLayers: [
      { id: "top", text: "ME WATCHING 47 ALERTS FIRE AT 3 AM", x: 0.5, y: 0.16, maxWidth: 0.88, fontSize: 0.056, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#fef3c7", stroke: "#451a03", strokeWidth: 6, uppercase: true, align: "center" },
      { id: "bottom", text: "THIS IS FINE.", x: 0.5, y: 0.88, maxWidth: 0.88, fontSize: 0.075, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#ffffff", stroke: "#000000", strokeWidth: 7, uppercase: true, align: "center" },
    ],
  },
  {
    id: "alignment-2x2",
    slug: "alignment-2x2",
    name: "2×2 Alignment Matrix",
    description: "Clean quadrant grid for classifying takes, tools, or chaotic decisions.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["matrix", "quadrant", "alignment", "chart", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="64" y="64" width="460" height="460" rx="24" fill="#052e16" stroke="#22c55e" stroke-opacity="0.5" stroke-width="3"/>
  <rect x="556" y="64" width="460" height="460" rx="24" fill="#172554" stroke="#60a5fa" stroke-opacity="0.5" stroke-width="3"/>
  <rect x="64" y="556" width="460" height="460" rx="24" fill="#451a03" stroke="#fbbf24" stroke-opacity="0.5" stroke-width="3"/>
  <rect x="556" y="556" width="460" height="460" rx="24" fill="#4c0519" stroke="#fb7185" stroke-opacity="0.5" stroke-width="3"/>
</svg>`,
    defaultLayers: [
      { id: "q1", text: "LAWFUL GOOD", x: 0.27, y: 0.27, maxWidth: 0.36, fontSize: 0.042, fontFamily: "ui-monospace, monospace", fill: "#bbf7d0", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "q2", text: "CHAOTIC GOOD", x: 0.73, y: 0.27, maxWidth: 0.36, fontSize: 0.042, fontFamily: "ui-monospace, monospace", fill: "#bfdbfe", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "q3", text: "LAWFUL CHAOTIC", x: 0.27, y: 0.73, maxWidth: 0.36, fontSize: 0.042, fontFamily: "ui-monospace, monospace", fill: "#fde68a", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "q4", text: "PURE GOBLIN MODE", x: 0.73, y: 0.73, maxWidth: 0.36, fontSize: 0.042, fontFamily: "ui-monospace, monospace", fill: "#fecdd3", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "distracted-focus",
    slug: "distracted-focus",
    name: "Distracted Attention (3-Slot)",
    description: "Minimal geometric three-spotlight layout for shiny-object syndrome jokes.",
    category: "choice",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["distracted", "focus", "3-slot", "shiny", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#0f172a"/>
  <circle cx="240" cy="540" r="185" fill="#ec4899" fill-opacity="0.2" stroke="#f472b6" stroke-width="5"/>
  <circle cx="560" cy="480" r="165" fill="#6366f1" fill-opacity="0.22" stroke="#818cf8" stroke-width="5"/>
  <circle cx="850" cy="560" r="150" fill="#334155" fill-opacity="0.45" stroke="#94a3b8" stroke-width="4"/>
  <path d="M405 510 L350 520" stroke="#f472b6" stroke-width="8" stroke-dasharray="10 10"/>
  <text x="540" y="130" text-anchor="middle" font-family="ui-monospace, monospace" font-size="26" fill="#94a3b8" letter-spacing="4">ATTENTION SPLIT</text>
</svg>`,
    defaultLayers: [
      { id: "shiny", text: "NEW SIDE PROJECT", x: 0.22, y: 0.5, maxWidth: 0.28, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fce7f3", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "me", text: "ME", x: 0.52, y: 0.45, maxWidth: 0.22, fontSize: 0.048, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#e0e7ff", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
      { id: "duty", text: "EXISTING TODO LIST", x: 0.79, y: 0.52, maxWidth: 0.24, fontSize: 0.034, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e2e8f0", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "bell-curve",
    slug: "bell-curve",
    name: "Bell Curve Distribution",
    description: "Clean normal-distribution curve for classic beginner / midwit / veteran agreement jokes.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["curve", "chart", "distribution", "iq", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#fafafa"/>
  <line x1="80" y1="820" x2="1000" y2="820" stroke="#0f172a" stroke-width="6"/>
  <line x1="540" y1="220" x2="540" y2="820" stroke="#cbd5e1" stroke-width="3" stroke-dasharray="10 10"/>
  <path d="M 90 818 C 260 818, 340 240, 540 240 C 740 240, 820 818, 990 818" fill="#6366f1" fill-opacity="0.16" stroke="#312e81" stroke-width="8" stroke-linecap="round"/>
  <circle cx="230" cy="765" r="14" fill="#0f172a"/>
  <circle cx="540" cy="240" r="16" fill="#4f46e5"/>
  <circle cx="850" cy="765" r="14" fill="#0f172a"/>
  <text x="230" y="880" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="24" fill="#475569">0.1%</text>
  <text x="540" y="880" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="24" fill="#475569">68%</text>
  <text x="850" y="880" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="24" fill="#475569">0.1%</text>
</svg>`,
    defaultLayers: [
      { id: "left", text: "Just ship it", x: 0.21, y: 0.62, maxWidth: 0.28, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "mid", text: "NOOO you need 14 microservices and a k8s cluster", x: 0.5, y: 0.14, maxWidth: 0.62, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#312e81", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "right", text: "Just ship it", x: 0.79, y: 0.62, maxWidth: 0.28, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "starter-pack",
    slug: "starter-pack",
    name: "Starter Pack (2×2)",
    description: "Classic crisp white editorial starter-pack grid with title header and 4 slots.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["starter-pack", "grid", "2x2", "editorial", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#ffffff"/>
  <rect x="64" y="190" width="456" height="390" rx="22" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="3"/>
  <rect x="560" y="190" width="456" height="390" rx="22" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="3"/>
  <rect x="64" y="616" width="456" height="390" rx="22" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="3"/>
  <rect x="560" y="616" width="456" height="390" rx="22" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="3"/>
</svg>`,
    defaultLayers: [
      { id: "title", text: "The Late-Night Builder Starter Pack", x: 0.5, y: 0.1, maxWidth: 0.88, fontSize: 0.048, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p1", text: "47 open browser tabs", x: 0.27, y: 0.36, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#1e293b", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p2", text: "Cold coffee mug #3", x: 0.73, y: 0.36, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#1e293b", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p3", text: "'Just one more tweak'", x: 0.27, y: 0.75, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#1e293b", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p4", text: "Deploy green at 2:11 AM", x: 0.73, y: 0.75, maxWidth: 0.36, fontSize: 0.036, fontFamily: "'Inter', system-ui, sans-serif", fill: "#1e293b", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "boardroom-pitch",
    slug: "boardroom-pitch",
    name: "Boardroom Pitch",
    description: "Original 3-column meeting layout ending with the one honest suggestion.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["boardroom", "meeting", "pitch", "corporate", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="40" y="40" width="1000" height="290" rx="26" fill="#1e293b" stroke="#475569" stroke-width="4"/>
  <rect x="40" y="366" width="312" height="674" rx="26" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="384" y="366" width="312" height="674" rx="26" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <rect x="728" y="366" width="312" height="674" rx="26" fill="#3b0764" stroke="#a855f7" stroke-width="4"/>
  <text x="540" y="96" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="24" fill="#94a3b8" letter-spacing="4">STRATEGY MEETING</text>
</svg>`,
    defaultLayers: [
      { id: "prompt", text: "How do we get more users on the meme site?", x: 0.5, y: 0.19, maxWidth: 0.84, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f8fafc", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "a1", text: "Mandatory 9-step onboarding", x: 0.18, y: 0.65, maxWidth: 0.24, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#cbd5e1", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "a2", text: "Add a giant watermark", x: 0.5, y: 0.65, maxWidth: 0.24, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#cbd5e1", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "a3", text: "Make it free & actually fast", x: 0.82, y: 0.65, maxWidth: 0.24, fontSize: 0.032, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f3e8ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "wait-all-orbit",
    slug: "wait-all-orbit",
    name: "Wait, It's All...?",
    description: "Minimal geometric cosmic reveal card for sudden realization memes.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["space", "orbit", "twist", "always-has-been", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#020617"/>
  <circle cx="240" cy="240" r="3" fill="#e2e8f0"/><circle cx="880" cy="180" r="4" fill="#cbd5e1"/>
  <circle cx="160" cy="820" r="3" fill="#94a3b8"/><circle cx="940" cy="760" r="3" fill="#e2e8f0"/>
  <circle cx="540" cy="540" r="270" fill="#1e3a8a" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="5"/>
  <ellipse cx="540" cy="540" rx="430" ry="120" fill="none" stroke="#818cf8" stroke-opacity="0.35" stroke-width="4" transform="rotate(-18 540 540)"/>
</svg>`,
    defaultLayers: [
      { id: "top", text: "WAIT, IT'S ALL ONE CLOUDFLARE WORKER?", x: 0.5, y: 0.14, maxWidth: 0.88, fontSize: 0.048, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#f8fafc", stroke: "#000000", strokeWidth: 6, uppercase: true, align: "center" },
      { id: "bottom", text: "ALWAYS HAS BEEN.", x: 0.5, y: 0.88, maxWidth: 0.88, fontSize: 0.06, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#bae6fd", stroke: "#000000", strokeWidth: 6, uppercase: true, align: "center" },
    ],
  },
  {
    id: "lore-iceberg",
    slug: "lore-iceberg",
    name: "Lore Iceberg (4 Tiers)",
    description: "Four-tier depth chart tailored for @unsolicited.lore.drops deep dives.",
    category: "escalation",
    width: 1080,
    height: 1350,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["iceberg", "lore", "tiers", "instagram", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">
  <rect x="0" y="0" width="1080" height="290" fill="#bae6fd"/>
  <rect x="0" y="290" width="1080" height="330" fill="#0284c7"/>
  <rect x="0" y="620" width="1080" height="350" fill="#1e3a8a"/>
  <rect x="0" y="970" width="1080" height="380" fill="#020617"/>
  <polygon points="540,90 710,290 370,290" fill="#f8fafc" fill-opacity="0.85"/>
  <polygon points="370,290 710,290 830,620 260,620" fill="#e0f2fe" fill-opacity="0.3"/>
  <polygon points="260,620 830,620 750,970 330,970" fill="#93c5fd" fill-opacity="0.2"/>
  <polygon points="330,970 750,970 590,1260 470,1260" fill="#38bdf8" fill-opacity="0.14"/>
  <line x1="0" y1="290" x2="1080" y2="290" stroke="#0ea5e9" stroke-width="5"/>
  <line x1="0" y1="620" x2="1080" y2="620" stroke="#60a5fa" stroke-opacity="0.5" stroke-width="3" stroke-dasharray="14 10"/>
  <line x1="0" y1="970" x2="1080" y2="970" stroke="#818cf8" fill-opacity="0.5" stroke-width="3" stroke-dasharray="14 10"/>
</svg>`,
    defaultLayers: [
      { id: "t1", text: "Public README", x: 0.5, y: 0.14, maxWidth: 0.78, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "t2", text: "Hidden keyboard shortcuts", x: 0.5, y: 0.34, maxWidth: 0.78, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f0f9ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "t3", text: "2 AM architecture rewrites", x: 0.5, y: 0.59, maxWidth: 0.78, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#dbeafe", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "t4", text: "The 1,220-ticket master epic", x: 0.5, y: 0.85, maxWidth: 0.78, fontSize: 0.04, fontFamily: "'Inter', system-ui, sans-serif", fill: "#e0e7ff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "tier-list",
    slug: "tier-list",
    name: "Tier List (S / A / B / C)",
    description: "Clean dark-studio ranking board ready for instant hot takes.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["tier", "ranking", "list", "chart", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="40" y="130" width="160" height="205" rx="16" fill="#ef4444"/><text x="120" y="255" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="78" fill="#fff">S</text>
  <rect x="220" y="130" width="820" height="205" rx="16" fill="#18181b" stroke="#27272a" stroke-width="3"/>
  <rect x="40" y="355" width="160" height="205" rx="16" fill="#f97316"/><text x="120" y="480" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="78" fill="#fff">A</text>
  <rect x="220" y="355" width="820" height="205" rx="16" fill="#18181b" stroke="#27272a" stroke-width="3"/>
  <rect x="40" y="580" width="160" height="205" rx="16" fill="#eab308"/><text x="120" y="705" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="78" fill="#18181b">B</text>
  <rect x="220" y="580" width="820" height="205" rx="16" fill="#18181b" stroke="#27272a" stroke-width="3"/>
  <rect x="40" y="805" width="160" height="205" rx="16" fill="#22c55e"/><text x="120" y="930" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="78" fill="#052e16">C</text>
  <rect x="220" y="805" width="820" height="205" rx="16" fill="#18181b" stroke="#27272a" stroke-width="3"/>
</svg>`,
    defaultLayers: [
      { id: "title", text: "OFFICIAL TIER LIST", x: 0.5, y: 0.065, maxWidth: 0.86, fontSize: 0.044, fontFamily: "ui-monospace, monospace", fill: "#e4e4e7", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "s", text: "Zero-watermark PNG exports", x: 0.58, y: 0.215, maxWidth: 0.68, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fecaca", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "a", text: "Single Cloudflare Worker", x: 0.58, y: 0.425, maxWidth: 0.68, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fed7aa", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "b", text: "Dark-mode toggles", x: 0.58, y: 0.635, maxWidth: 0.68, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#fef08a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "c", text: "Mandatory login walls", x: 0.58, y: 0.84, maxWidth: 0.68, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#bbf7d0", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
  {
    id: "chat-exchange",
    slug: "chat-exchange",
    name: "Group Chat Exchange",
    description: "Clean dark-mode two-message DM parody with zero copied app branding.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["chat", "dm", "text", "relatable", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="64" y="160" width="700" height="270" rx="44" fill="#27272a"/>
  <rect x="316" y="540" width="700" height="270" rx="44" fill="#4f46e5"/>
  <text x="540" y="960" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" fill="#71717a" letter-spacing="3">GROUP CHAT ARCHIVE</text>
</svg>`,
    defaultLayers: [
      { id: "m1", text: "Did you actually finish the feature?", x: 0.38, y: 0.275, maxWidth: 0.56, fontSize: 0.044, fontFamily: "'Inter', system-ui, sans-serif", fill: "#f4f4f5", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "left" },
      { id: "m2", text: "It is deployed, green, and I am scared to touch it", x: 0.61, y: 0.625, maxWidth: 0.56, fontSize: 0.042, fontFamily: "'Inter', system-ui, sans-serif", fill: "#ffffff", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "right" },
    ],
  },
  {
    id: "venn-overlap",
    slug: "venn-overlap",
    name: "Venn Diagram Overlap",
    description: "Minimal glowing two-circle intersection diagram for clever comparisons.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["venn", "diagram", "overlap", "comparison", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <circle cx="380" cy="540" r="290" fill="#6366f1" fill-opacity="0.32" stroke="#818cf8" stroke-width="5"/>
  <circle cx="700" cy="540" r="290" fill="#ec4899" fill-opacity="0.32" stroke="#f472b6" stroke-width="5"/>
</svg>`,
    defaultLayers: [
      { id: "left", text: "HUMANS", x: 0.24, y: 0.5, maxWidth: 0.25, fontSize: 0.042, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#e0e7ff", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
      { id: "center", text: "MEMES", x: 0.5, y: 0.5, maxWidth: 0.2, fontSize: 0.046, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#ffffff", stroke: "#000000", strokeWidth: 5, uppercase: true, align: "center" },
      { id: "right", text: "AI AGENTS", x: 0.76, y: 0.5, maxWidth: 0.25, fontSize: 0.042, fontFamily: "Impact, 'Arial Black', sans-serif", fill: "#fce7f3", stroke: "#000000", strokeWidth: 4, uppercase: true, align: "center" },
    ],
  },
  {
    id: "reaction-mascot",
    slug: "reaction-mascot",
    name: "Minimal Reaction Mascot",
    description: "Original deadpan line-art face card (clean parody-safe alternative to rage/wojak stills).",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["reaction", "deadpan", "mascot", "line-art", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#fafafa"/>
  <circle cx="540" cy="540" r="245" fill="#ffffff" stroke="#0f172a" stroke-width="14"/>
  <circle cx="455" cy="495" r="22" fill="#0f172a"/>
  <circle cx="625" cy="495" r="22" fill="#0f172a"/>
  <line x1="445" y1="620" x2="635" y2="620" stroke="#0f172a" stroke-width="14" stroke-linecap="round"/>
</svg>`,
    defaultLayers: [
      { id: "setup", text: "WHEN THEY SAY 'JUST ONE QUICK CALL'", x: 0.5, y: 0.14, maxWidth: 0.86, fontSize: 0.048, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "caption", text: "IT HAS BEEN 58 MINUTES.", x: 0.5, y: 0.88, maxWidth: 0.86, fontSize: 0.052, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "four-panel-comic",
    slug: "four-panel-comic",
    name: "4-Panel Comic Strip",
    description: "Classic crisp four-panel slice-of-life comic grid with thick ink borders.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["comic", "4-panel", "strip", "story", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#ffffff"/>
  <rect x="44" y="44" width="474" height="474" fill="#f8fafc" stroke="#0f172a" stroke-width="12"/>
  <rect x="562" y="44" width="474" height="474" fill="#f8fafc" stroke="#0f172a" stroke-width="12"/>
  <rect x="44" y="562" width="474" height="474" fill="#f8fafc" stroke="#0f172a" stroke-width="12"/>
  <rect x="562" y="562" width="474" height="474" fill="#fef3c7" stroke="#0f172a" stroke-width="12"/>
</svg>`,
    defaultLayers: [
      { id: "p1", text: "Panel 1: Simple idea", x: 0.26, y: 0.26, maxWidth: 0.36, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p2", text: "Panel 2: Add one more button", x: 0.74, y: 0.26, maxWidth: 0.36, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p3", text: "Panel 3: Check the roadmap", x: 0.26, y: 0.74, maxWidth: 0.36, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#0f172a", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
      { id: "p4", text: "Panel 4: Ship it anyway", x: 0.74, y: 0.74, maxWidth: 0.36, fontSize: 0.038, fontFamily: "'Inter', system-ui, sans-serif", fill: "#78350f", stroke: "#000000", strokeWidth: 0, uppercase: false, align: "center" },
    ],
  },
];


export const PIPELINE_TEMPLATES: Template[] = [
  {
    id: "viral-news", slug: "viral-news", name: "Viral News (1080x1350)",
    description: "Photo background + subject cutout + circular inset + scrim + VIRAL tag + huge Anton headline with *accent* words + footer. Server-rendered exact PNG via create_post MCP tool.",
    category: "statement", width: 1080, height: 1350, license: "original",
    source: "meme.humza.website original layout", tags: ["viral-news","instagram","photo","headline","server-render"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350"><rect width="1080" height="1350" fill="#0f172a"/><rect y="760" width="1080" height="590" fill="#000" opacity="0.85"/><rect x="48" y="790" width="170" height="52" rx="10" fill="#fff"/><text x="133" y="827" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="32">VIRAL</text><text x="540" y="1020" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="84" fill="#fff">HUGE HEADLINE</text><text x="540" y="1308" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="34" fill="#a3e635">FOLLOW FOR MORE</text></svg>`,
    defaultLayers: [
      { id: "headline", text: "HUGE *HEADLINE* HERE", x: 0.5, y: 0.78, maxWidth: 0.9, fontSize: 0.07, fontFamily: "Anton, 'Arial Black', sans-serif", fill: "#FFFFFF", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "tag", text: "VIRAL", x: 0.12, y: 0.605, maxWidth: 0.2, fontSize: 0.024, fontFamily: "Anton, sans-serif", fill: "#000000", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
      { id: "footer", text: "FOLLOW FOR MORE", x: 0.5, y: 0.965, maxWidth: 0.7, fontSize: 0.025, fontFamily: "Anton, sans-serif", fill: "#a3e635", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "center" },
    ],
  },
  {
    id: "youtube-thumbnail", slug: "youtube-thumbnail", name: "YouTube Thumbnail (1280x720)",
    description: "1280x720 thumbnail: photo background, subject right, 3-4 word Anton headline left with *accent* words, tag pill, safe-area aware. Server-rendered via create_post format=youtube-thumbnail.",
    category: "statement", width: 1280, height: 720, license: "original",
    source: "meme.humza.website original layout", tags: ["youtube","thumbnail","1280x720","photo","server-render"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#0f172a"/><text x="52" y="300" font-family="sans-serif" font-weight="900" font-size="110" fill="#fff">BIG TEXT</text><text x="52" y="678" font-family="sans-serif" font-weight="900" font-size="34" fill="#a3e635">WATCH NOW</text></svg>`,
    defaultLayers: [
      { id: "headline", text: "BIG *TEXT* HERE", x: 0.32, y: 0.42, maxWidth: 0.6, fontSize: 0.15, fontFamily: "Anton, 'Arial Black', sans-serif", fill: "#FFFFFF", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "left" },
      { id: "footer", text: "WATCH NOW", x: 0.16, y: 0.94, maxWidth: 0.3, fontSize: 0.047, fontFamily: "Anton, sans-serif", fill: "#a3e635", stroke: "#000000", strokeWidth: 0, uppercase: true, align: "left" },
    ],
  },
];

export const ALL_TEMPLATES: Template[] = [...PIPELINE_TEMPLATES, ...STARTER_TEMPLATES, ...PACK_2_TEMPLATES, ...PACK_3_TEMPLATES, ...PACK_4_TEMPLATES, ...TEMPLATES_PACK_5, ...EMOJI_SEQUENCE_TEMPLATES];

export function getTemplateById(id: string): Template | undefined {
  return ALL_TEMPLATES.find((t) => t.id === id || t.slug === id);
}

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
