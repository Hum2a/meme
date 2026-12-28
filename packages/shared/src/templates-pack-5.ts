import type { Template } from "./schemas";

/**
 * Fifth pack of 8 original parametric SVG format templates
 * (PRJ-4200, PRJ-4201, PRJ-4206, PRJ-4208, PRJ-4209, PRJ-4210, PRJ-4211, PRJ-4212).
 * Zero ripped franchise art, zero external URLs, zero scripts.
 */
export const TEMPLATES_PACK_5: Template[] = [
  // PRJ-4200: Chat screenshot fictional UI
  {
    id: "chat-screenshot-ui",
    slug: "chat-screenshot-ui",
    name: "Fictional Chat Thread",
    description: "Clean dark-mode messaging thread UI with incoming and outgoing bubbles — no real app branding.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["chat", "dm", "messages", "screenshot", "ui", "prj-4200", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="chatBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="bubbleOut" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#4f46e5"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#chatBg)"/>
  <!-- Phone frame -->
  <rect x="72" y="56" width="936" height="968" rx="48" fill="#111827" stroke="#334155" stroke-width="4"/>
  <!-- Header bar -->
  <rect x="72" y="56" width="936" height="132" rx="48" fill="#1e293b"/>
  <rect x="72" y="140" width="936" height="48" fill="#1e293b"/>
  <line x1="72" y1="188" x2="1008" y2="188" stroke="#334155" stroke-width="2"/>
  <!-- Fictional avatar -->
  <circle cx="164" cy="122" r="38" fill="#312e81" stroke="#818cf8" stroke-width="3"/>
  <circle cx="164" cy="112" r="12" fill="#c7d2fe"/>
  <path d="M142 142 C142 128 186 128 186 142" fill="#c7d2fe"/>
  <circle cx="192" cy="148" r="9" fill="#22c55e" stroke="#1e293b" stroke-width="3"/>
  <!-- Timestamp pill -->
  <rect x="448" y="218" width="184" height="36" rx="18" fill="#1e293b"/>
  <text x="540" y="242" text-anchor="middle" font-family="system-ui, sans-serif" font-size="18" fill="#94a3b8" letter-spacing="1">TODAY 2:14 AM</text>
  <!-- Incoming bubble 1 -->
  <rect x="120" y="292" width="620" height="168" rx="32" fill="#1e293b" stroke="#334155" stroke-width="2"/>
  <rect x="120" y="428" width="32" height="32" fill="#1e293b"/>
  <text x="150" y="492" font-family="system-ui, sans-serif" font-size="18" fill="#64748b">2:14 AM</text>
  <!-- Outgoing bubble 2 -->
  <rect x="316" y="520" width="644" height="168" rx="32" fill="url(#bubbleOut)"/>
  <rect x="928" y="656" width="32" height="32" fill="#4f46e5"/>
  <text x="932" y="720" text-anchor="end" font-family="system-ui, sans-serif" font-size="18" fill="#818cf8">2:15 AM · Read</text>
  <!-- Incoming bubble 3 -->
  <rect x="120" y="744" width="540" height="128" rx="32" fill="#1e293b" stroke="#334155" stroke-width="2"/>
  <rect x="120" y="840" width="32" height="32" fill="#1e293b"/>
  <!-- Composer bar -->
  <rect x="116" y="916" width="848" height="72" rx="36" fill="#0f172a" stroke="#334155" stroke-width="2"/>
  <text x="160" y="960" font-family="system-ui, sans-serif" font-size="24" fill="#475569">Message...</text>
  <circle cx="924" cy="952" r="24" fill="#4f46e5"/>
  <path d="M916 952 L932 952 M926 945 L933 952 L926 959" fill="none" stroke="#f8fafc" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`,
    defaultLayers: [
      {
        id: "contact-name",
        text: "Group Chat (4 online)",
        x: 0.44,
        y: 0.112,
        maxWidth: 0.52,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "msg-1",
        text: "quick question — did you push to prod on a Friday?",
        x: 0.398,
        y: 0.348,
        maxWidth: 0.5,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e2e8f0",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "msg-2",
        text: "technically it's Saturday in Tokyo so we're fine",
        x: 0.59,
        y: 0.56,
        maxWidth: 0.52,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ffffff",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "msg-3",
        text: "say less, grabbing snacks",
        x: 0.36,
        y: 0.748,
        maxWidth: 0.44,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e2e8f0",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },

  // PRJ-4201: Tweet / social post mock
  {
    id: "social-post-mock",
    slug: "social-post-mock",
    name: "Social Post Card",
    description: "Fictional microblog post mockup with avatar, handle, quote slot, and clean engagement footer.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["tweet", "social", "post", "quote", "mock", "prj-4201", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <radialGradient id="socGlow" cx="25%" cy="20%" r="85%">
      <stop offset="0%" stop-color="#1e1b4b"/>
      <stop offset="55%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#09090b"/>
    </radialGradient>
    <linearGradient id="avatarGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#6366f1"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#socGlow)"/>
  <!-- Subtle dot grid -->
  <rect x="64" y="168" width="952" height="744" rx="40" fill="#18181b" stroke="#3f3f46" stroke-width="3"/>
  <!-- Avatar -->
  <circle cx="168" cy="272" r="52" fill="url(#avatarGrad)"/>
  <circle cx="168" cy="258" r="17" fill="#f8fafc"/>
  <path d="M138 302 C138 282 198 282 198 302" fill="#f8fafc"/>
  <!-- Generic sparkle badge -->
  <circle cx="514" cy="252" r="14" fill="#38bdf8"/>
  <path d="M508 252 L512 256 L521 247" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Menu dots -->
  <circle cx="928" cy="264" r="5" fill="#71717a"/>
  <circle cx="944" cy="264" r="5" fill="#71717a"/>
  <circle cx="960" cy="264" r="5" fill="#71717a"/>
  <!-- Content divider -->
  <line x1="116" y1="762" x2="964" y2="762" stroke="#27272a" stroke-width="3"/>
  <!-- Timestamp -->
  <text x="116" y="726" font-family="system-ui, sans-serif" font-size="22" fill="#71717a">9:41 AM · Posted from FictionalFeed</text>
  <!-- Engagement row -->
  <g transform="translate(116, 808)" fill="none" stroke="#94a3b8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
    <!-- Reply -->
    <path d="M4 18 C4 10 12 4 24 4 L32 4 C44 4 50 10 50 18 C50 26 42 32 32 32 L18 32 L6 40 L8 28 C5 25 4 22 4 18 Z"/>
    <text x="64" y="28" fill="#cbd5e1" stroke="none" font-family="system-ui, sans-serif" font-size="26" font-weight="600">412</text>
    <!-- Repost -->
    <g transform="translate(210, 0)">
      <path d="M8 14 L8 10 C8 6 12 4 16 4 L40 4 L34 -2 M40 22 L40 26 C40 30 36 32 32 32 L8 32 L14 38"/>
      <text x="58" y="28" fill="#cbd5e1" stroke="none" font-family="system-ui, sans-serif" font-size="26" font-weight="600">2.8K</text>
    </g>
    <!-- Like -->
    <g transform="translate(440, 0)">
      <path d="M24 38 C24 38 6 26 6 14 C6 7 11 2 17 2 C21 2 23 4 24 7 C25 4 27 2 31 2 C37 2 42 7 42 14 C42 26 24 38 24 38 Z"/>
      <text x="58" y="28" fill="#cbd5e1" stroke="none" font-family="system-ui, sans-serif" font-size="26" font-weight="600">19.4K</text>
    </g>
    <!-- Share -->
    <g transform="translate(700, 0)">
      <path d="M22 24 L22 2 M14 10 L22 2 L30 10 M8 20 L8 32 C8 34 10 36 12 36 L32 36 C34 36 36 34 36 32 L36 20"/>
    </g>
  </g>
</svg>`,
    defaultLayers: [
      {
        id: "display-name",
        text: "Unsolicited Lore",
        x: 0.34,
        y: 0.233,
        maxWidth: 0.4,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fafafa",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "handle",
        text: "@fictional.account",
        x: 0.34,
        y: 0.276,
        maxWidth: 0.4,
        fontSize: 0.026,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#94a3b8",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "post-body",
        text: "Nobody talks enough about the quiet confidence of closing 47 browser tabs after a bug finally gets fixed.",
        x: 0.5,
        y: 0.48,
        maxWidth: 0.78,
        fontSize: 0.048,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f4f4f5",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },

  // PRJ-4206: Bracket / tournament
  {
    id: "tournament-bracket",
    slug: "tournament-bracket",
    name: "Tournament Bracket (4-Seed)",
    description: "Clean 16:9 single-elimination bracket with four contenders, finals connectors, and champion crown.",
    category: "choice",
    width: 1280,
    height: 720,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["bracket", "tournament", "versus", "ranking", "wide", "prj-4206", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="brBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#09090b"/>
      <stop offset="50%" stop-color="#172554"/>
      <stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
    <linearGradient id="goldBox" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#facc15"/>
      <stop offset="100%" stop-color="#ca8a04"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#brBg)"/>
  <!-- Header bar -->
  <rect x="340" y="28" width="600" height="58" rx="29" fill="#1e293b" stroke="#60a5fa" stroke-width="2"/>
  <!-- Left seeds -->
  <rect x="52" y="150" width="286" height="84" rx="16" fill="#1e293b" stroke="#3b82f6" stroke-width="3"/>
  <rect x="52" y="274" width="286" height="84" rx="16" fill="#1e293b" stroke="#3b82f6" stroke-width="3"/>
  <rect x="52" y="424" width="286" height="84" rx="16" fill="#1e293b" stroke="#3b82f6" stroke-width="3"/>
  <rect x="52" y="548" width="286" height="84" rx="16" fill="#1e293b" stroke="#3b82f6" stroke-width="3"/>
  <!-- Left connectors to finals -->
  <path d="M338 192 L404 192 L404 316 L338 316 M404 254 L468 254" fill="none" stroke="#60a5fa" stroke-width="4" stroke-linecap="round"/>
  <path d="M338 466 L404 466 L404 590 L338 590 M404 528 L468 528" fill="none" stroke="#60a5fa" stroke-width="4" stroke-linecap="round"/>
  <!-- Finalist boxes -->
  <rect x="468" y="212" width="320" height="84" rx="16" fill="#1e1b4b" stroke="#a78bfa" stroke-width="3"/>
  <rect x="468" y="486" width="320" height="84" rx="16" fill="#1e1b4b" stroke="#a78bfa" stroke-width="3"/>
  <!-- Connector to Champion -->
  <path d="M788 254 L860 254 L860 528 L788 528 M860 391 L924 391" fill="none" stroke="#facc15" stroke-width="4" stroke-linecap="round"/>
  <!-- Champion box -->
  <rect x="924" y="316" width="304" height="150" rx="22" fill="#1c1917" stroke="url(#goldBox)" stroke-width="5"/>
  <!-- Crown icon -->
  <path d="M1044 294 L1056 266 L1076 286 L1096 266 L1108 294 Z" fill="#facc15"/>
  <rect x="1044" y="294" width="64" height="10" rx="4" fill="#eab308"/>
  <!-- Round labels -->
  <text x="195" y="132" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" fill="#93c5fd" letter-spacing="3">SEMIFINALS</text>
  <text x="628" y="194" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" fill="#c4b5fd" letter-spacing="3">FINALISTS</text>
  <text x="1076" y="352" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" fill="#fde047" letter-spacing="3">CHAMPION</text>
</svg>`,
    defaultLayers: [
      {
        id: "title",
        text: "BEST SNACK BRACKET",
        x: 0.5,
        y: 0.08,
        maxWidth: 0.44,
        fontSize: 0.044,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "seed-1",
        text: "1. Spicy Noodles",
        x: 0.152,
        y: 0.268,
        maxWidth: 0.2,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f1f5f9",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "seed-2",
        text: "4. Cold Pizza",
        x: 0.152,
        y: 0.44,
        maxWidth: 0.2,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f1f5f9",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "seed-3",
        text: "2. Loaded Nachos",
        x: 0.152,
        y: 0.648,
        maxWidth: 0.2,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f1f5f9",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "seed-4",
        text: "3. Garlic Fries",
        x: 0.152,
        y: 0.82,
        maxWidth: 0.2,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f1f5f9",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "final-1",
        text: "Spicy Noodles",
        x: 0.49,
        y: 0.354,
        maxWidth: 0.22,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ede9fe",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "final-2",
        text: "Garlic Fries",
        x: 0.49,
        y: 0.734,
        maxWidth: 0.22,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ede9fe",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "champion",
        text: "GARLIC FRIES",
        x: 0.84,
        y: 0.568,
        maxWidth: 0.21,
        fontSize: 0.044,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#fef08a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
    ],
  },

  // PRJ-4208: Caption contest
  {
    id: "caption-contest",
    slug: "caption-contest",
    name: "Caption Contest Card",
    description: "Spotlight stage with a bold header ribbon and entry box — upload any photo for instant community contests.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["caption", "contest", "prompt", "byo", "community", "prj-4208", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <radialGradient id="spot" cx="50%" cy="46%" r="55%">
      <stop offset="0%" stop-color="#3f3f46"/>
      <stop offset="55%" stop-color="#18181b"/>
      <stop offset="100%" stop-color="#09090b"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1080" fill="#09090b"/>
  <!-- Corner accent border -->
  <rect x="36" y="36" width="1008" height="1008" rx="36" fill="none" stroke="#f59e0b" stroke-width="4" stroke-dasharray="18 12"/>
  <!-- Header ribbon -->
  <rect x="190" y="72" width="700" height="88" rx="44" fill="#f59e0b"/>
  <!-- Stage frame (BYO ready) -->
  <rect x="88" y="196" width="904" height="580" rx="28" fill="url(#spot)" stroke="#71717a" stroke-width="4"/>
  <!-- Viewfinder corners -->
  <path d="M124 268 L124 232 L160 232 M956 268 L956 232 L920 232 M124 704 L124 740 L160 740 M956 704 L956 740 L920 740" fill="none" stroke="#fbbf24" stroke-width="5" stroke-linecap="round"/>
  <!-- Minimalist trophy/camera center cue -->
  <circle cx="540" cy="468" r="92" fill="#27272a" stroke="#52525b" stroke-width="3"/>
  <rect x="496" y="442" width="88" height="58" rx="12" fill="none" stroke="#fbbf24" stroke-width="5"/>
  <circle cx="540" cy="471" r="16" fill="none" stroke="#fbbf24" stroke-width="5"/>
  <path d="M518 442 L526 428 L554 428 L562 442" fill="none" stroke="#fbbf24" stroke-width="5" stroke-linejoin="round"/>
  <text x="540" y="616" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#a1a1aa" letter-spacing="3">DROP YOUR IMAGE HERE</text>
  <!-- Bottom entry prompt box -->
  <rect x="88" y="812" width="904" height="196" rx="28" fill="#fafafa"/>
  <rect x="128" y="838" width="184" height="34" rx="17" fill="#18181b"/>
  <text x="220" y="861" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" fill="#fbbf24" letter-spacing="2">YOUR ENTRY</text>
</svg>`,
    defaultLayers: [
      {
        id: "ribbon-title",
        text: "CAPTION THIS",
        x: 0.5,
        y: 0.11,
        maxWidth: 0.58,
        fontSize: 0.056,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#09090b",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "entry-prompt",
        text: "Wrong answers only — best caption takes the crown in the comments.",
        x: 0.5,
        y: 0.87,
        maxWidth: 0.76,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#18181b",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },

  // PRJ-4209: GIF / looping card
  {
    id: "gif-loop-card",
    slug: "gif-loop-card",
    name: "GIF Loop Frame",
    description: "Looping media card styled with a timeline scrubber, LOOP pill badge, and retro-clean frame ticks.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["gif", "loop", "animation", "frame", "card", "prj-4209", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="loopBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#052e16"/>
      <stop offset="50%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e1b4b"/>
    </linearGradient>
    <linearGradient id="loopBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22d3ee"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#loopBg)"/>
  <!-- Outer frame -->
  <rect x="64" y="64" width="952" height="952" rx="36" fill="#09090b" fill-opacity="0.72" stroke="#34d399" stroke-width="3"/>
  <!-- Top bar -->
  <rect x="108" y="108" width="150" height="52" rx="26" fill="#10b981"/>
  <text x="183" y="142" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" font-weight="800" fill="#052e16" letter-spacing="2">GIF</text>
  <!-- Loop badge icon -->
  <g transform="translate(866, 114)" fill="none" stroke="#6ee7b7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8 20 C8 12 14 8 22 8 L44 8 L36 0 M48 22 C48 30 42 34 34 34 L12 34 L20 42"/>
  </g>
  <text x="844" y="143" text-anchor="end" font-family="ui-monospace, monospace" font-size="20" fill="#6ee7b7" letter-spacing="2">LOOP ∞</text>
  <!-- Stage canvas -->
  <rect x="108" y="196" width="864" height="620" rx="28" fill="#111827" stroke="#334155" stroke-width="3"/>
  <!-- Motion ring accents -->
  <circle cx="540" cy="506" r="210" fill="none" stroke="#22d3ee" stroke-opacity="0.25" stroke-width="4" stroke-dasharray="28 16"/>
  <circle cx="540" cy="506" r="154" fill="none" stroke="#a855f7" stroke-opacity="0.3" stroke-width="3" stroke-dasharray="12 12"/>
  <!-- Timeline scrubber -->
  <rect x="108" y="868" width="864" height="18" rx="9" fill="#1e293b"/>
  <rect x="108" y="868" width="520" height="18" rx="9" fill="url(#loopBar)"/>
  <circle cx="628" cy="877" r="20" fill="#f8fafc" stroke="#22d3ee" stroke-width="5"/>
  <!-- Frame ticks -->
  <g stroke="#475569" stroke-width="3">
    <line x1="108" y1="912" x2="108" y2="932"/>
    <line x1="252" y1="912" x2="252" y2="928"/>
    <line x1="396" y1="912" x2="396" y2="928"/>
    <line x1="540" y1="912" x2="540" y2="932"/>
    <line x1="684" y1="912" x2="684" y2="928"/>
    <line x1="828" y1="912" x2="828" y2="928"/>
    <line x1="972" y1="912" x2="972" y2="932"/>
  </g>
  <text x="108" y="968" font-family="ui-monospace, monospace" font-size="20" fill="#94a3b8">FRAME 01 / 24</text>
  <text x="972" y="968" text-anchor="end" font-family="ui-monospace, monospace" font-size="20" fill="#94a3b8">00:02.4 · 10 FPS</text>
</svg>`,
    defaultLayers: [
      {
        id: "loop-top",
        text: "ME CHECKING IF IT'S FIXED",
        x: 0.5,
        y: 0.28,
        maxWidth: 0.72,
        fontSize: 0.052,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
      {
        id: "loop-center",
        text: "⟳ REFRESH → HOPE → REFRESH",
        x: 0.5,
        y: 0.47,
        maxWidth: 0.7,
        fontSize: 0.036,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fill: "#67e8f9",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "loop-bottom",
        text: "STILL ON LOOP #42",
        x: 0.5,
        y: 0.68,
        maxWidth: 0.72,
        fontSize: 0.052,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#fde047",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
  },

  // PRJ-4210: 9:16 vertical video card
  {
    id: "vertical-video-card",
    slug: "vertical-video-card",
    name: "9:16 Vertical Video Card",
    description: "Reels/Stories/Shorts-ready 1080×1920 safe-zone frame with subtle playback and caption guides.",
    category: "statement",
    width: 1080,
    height: 1920,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["vertical", "9:16", "reels", "shorts", "stories", "video", "prj-4210", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="vertBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1e1b4b"/>
      <stop offset="45%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#020617"/>
    </linearGradient>
    <radialGradient id="vertOrb" cx="50%" cy="42%" r="45%">
      <stop offset="0%" stop-color="#ec4899" stop-opacity="0.32"/>
      <stop offset="60%" stop-color="#6366f1" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#020617" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1920" fill="url(#vertBg)"/>
  <rect width="1080" height="1920" fill="url(#vertOrb)"/>
  <!-- Safe zone outline -->
  <rect x="64" y="180" width="952" height="1480" rx="44" fill="none" stroke="#6366f1" stroke-opacity="0.38" stroke-width="3" stroke-dasharray="16 12"/>
  <!-- Top progress segments -->
  <rect x="64" y="96" width="298" height="10" rx="5" fill="#f8fafc"/>
  <rect x="391" y="96" width="298" height="10" rx="5" fill="#f8fafc" fill-opacity="0.35"/>
  <rect x="718" y="96" width="298" height="10" rx="5" fill="#f8fafc" fill-opacity="0.35"/>
  <!-- Top-left pill -->
  <rect x="96" y="218" width="188" height="48" rx="24" fill="#ec4899"/>
  <text x="190" y="250" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" font-weight="800" fill="#ffffff" letter-spacing="2">9:16 REEL</text>
  <!-- Center play reticle -->
  <circle cx="540" cy="920" r="110" fill="#0f172a" fill-opacity="0.65" stroke="#f8fafc" stroke-opacity="0.55" stroke-width="4"/>
  <path d="M518 872 L584 920 L518 968 Z" fill="#f8fafc" fill-opacity="0.88"/>
  <!-- Right-side action rail silhouettes -->
  <g transform="translate(912, 1180)" fill="#f8fafc" fill-opacity="0.28">
    <circle cx="32" cy="0" r="28"/>
    <circle cx="32" cy="108" r="28"/>
    <circle cx="32" cy="216" r="28"/>
    <rect x="8" y="296" width="48" height="48" rx="10"/>
  </g>
  <!-- Bottom caption safe dock -->
  <rect x="64" y="1700" width="952" height="140" rx="32" fill="#09090b" fill-opacity="0.72" stroke="#334155" stroke-width="2"/>
  <text x="108" y="1782" font-family="ui-monospace, monospace" font-size="24" fill="#94a3b8" letter-spacing="2">SAFE CAPTION ZONE · 1080 × 1920</text>
</svg>`,
    defaultLayers: [
      {
        id: "hook",
        text: "POV: YOU SHIPPED ON THE FIRST DEPLOY",
        x: 0.5,
        y: 0.25,
        maxWidth: 0.78,
        fontSize: 0.044,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
      {
        id: "cta",
        text: "Save this for your next late-night release",
        x: 0.44,
        y: 0.78,
        maxWidth: 0.68,
        fontSize: 0.026,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e2e8f0",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },

  // PRJ-4211: Audio / soundboard card
  {
    id: "audio-soundboard-card",
    slug: "audio-soundboard-card",
    name: "Audio Soundboard Card",
    description: "Studio pad grid and waveform visualizer card for quotes, audio clips, and sound-effect jokes.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["audio", "soundboard", "waveform", "pads", "clip", "prj-4211", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <!-- Hardware deck chassis -->
  <rect x="48" y="48" width="984" height="984" rx="44" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
  <!-- Waveform display screen -->
  <rect x="96" y="100" width="888" height="248" rx="24" fill="#020617" stroke="#334155" stroke-width="3"/>
  <!-- Waveform bars -->
  <g fill="#22d3ee">
    <rect x="132" y="212" width="12" height="60" rx="6"/>
    <rect x="158" y="182" width="12" height="120" rx="6"/>
    <rect x="184" y="198" width="12" height="88" rx="6"/>
    <rect x="210" y="160" width="12" height="164" rx="6"/>
    <rect x="236" y="190" width="12" height="104" rx="6"/>
    <rect x="262" y="146" width="12" height="192" rx="6"/>
    <rect x="288" y="176" width="12" height="132" rx="6"/>
    <rect x="314" y="138" width="12" height="208" rx="6"/>
    <rect x="340" y="168" width="12" height="148" rx="6"/>
    <rect x="366" y="196" width="12" height="92" rx="6"/>
    <rect x="392" y="156" width="12" height="172" rx="6"/>
    <rect x="418" y="186" width="12" height="112" rx="6"/>
    <rect x="444" y="144" width="12" height="196" rx="6"/>
    <rect x="470" y="174" width="12" height="136" rx="6"/>
    <rect x="496" y="162" width="12" height="160" rx="6"/>
  </g>
  <g fill="#334155">
    <rect x="522" y="194" width="12" height="96" rx="6"/>
    <rect x="548" y="152" width="12" height="180" rx="6"/>
    <rect x="574" y="180" width="12" height="124" rx="6"/>
    <rect x="600" y="140" width="12" height="204" rx="6"/>
    <rect x="626" y="170" width="12" height="144" rx="6"/>
    <rect x="652" y="198" width="12" height="88" rx="6"/>
    <rect x="678" y="162" width="12" height="160" rx="6"/>
    <rect x="704" y="188" width="12" height="108" rx="6"/>
    <rect x="730" y="150" width="12" height="184" rx="6"/>
    <rect x="756" y="178" width="12" height="128" rx="6"/>
    <rect x="782" y="204" width="12" height="76" rx="6"/>
    <rect x="808" y="172" width="12" height="140" rx="6"/>
    <rect x="834" y="192" width="12" height="100" rx="6"/>
    <rect x="860" y="164" width="12" height="156" rx="6"/>
    <rect x="886" y="202" width="12" height="80" rx="6"/>
    <rect x="912" y="216" width="12" height="52" rx="6"/>
  </g>
  <!-- Playhead -->
  <line x1="515" y1="116" x2="515" y2="332" stroke="#f43f5e" stroke-width="4"/>
  <circle cx="515" cy="116" r="8" fill="#f43f5e"/>
  <!-- 2x2 Tactile Pad Grid -->
  <rect x="96" y="420" width="424" height="256" rx="28" fill="#1e1b4b" stroke="#6366f1" stroke-width="5"/>
  <rect x="560" y="420" width="424" height="256" rx="28" fill="#3b0764" stroke="#d946ef" stroke-width="5"/>
  <rect x="96" y="716" width="424" height="256" rx="28" fill="#064e3b" stroke="#10b981" stroke-width="5"/>
  <rect x="560" y="716" width="424" height="256" rx="28" fill="#451a03" stroke="#f59e0b" stroke-width="5"/>
  <!-- Corner LED dots -->
  <circle cx="136" cy="460" r="9" fill="#818cf8"/>
  <circle cx="600" cy="460" r="9" fill="#e879f9"/>
  <circle cx="136" cy="756" r="9" fill="#34d399"/>
  <circle cx="600" cy="756" r="9" fill="#fbbf24"/>
</svg>`,
    defaultLayers: [
      {
        id: "deck-title",
        text: "MY BRAIN DURING A MEETING",
        x: 0.5,
        y: 0.355,
        maxWidth: 0.78,
        fontSize: 0.036,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "pad-1",
        text: "PAD 01\n\"Let's circle back\"",
        x: 0.285,
        y: 0.51,
        maxWidth: 0.34,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e0e7ff",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "pad-2",
        text: "PAD 02\n\"Quick 5-min sync\"",
        x: 0.715,
        y: 0.51,
        maxWidth: 0.34,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fae8ff",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "pad-3",
        text: "PAD 03\n\"Per my last email\"",
        x: 0.285,
        y: 0.78,
        maxWidth: 0.34,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#d1fae5",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "pad-4",
        text: "PAD 04\n*loud keyboard typing*",
        x: 0.715,
        y: 0.78,
        maxWidth: 0.34,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fef3c7",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },

  // PRJ-4212: Sticker pack grid
  {
    id: "sticker-pack-grid",
    slug: "sticker-pack-grid",
    name: "Sticker Pack Sheet (2×2)",
    description: "Die-cut 4-sticker sheet with thick white borders and dashed trim guides for reaction packs.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["sticker", "pack", "grid", "die-cut", "sheet", "prj-4212", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#18181b"/>
  <!-- Subtle cutting mat grid -->
  <g stroke="#27272a" stroke-width="2">
    <line x1="540" y1="0" x2="540" y2="1080" stroke-dasharray="12 10"/>
    <line x1="0" y1="590" x2="1080" y2="590" stroke-dasharray="12 10"/>
  </g>
  <!-- Header label -->
  <text x="540" y="72" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#a1a1aa" letter-spacing="5">CUT ALONG DASHED LINES · 4-PACK</text>
  <!-- Sticker 1: Top-left badge -->
  <g transform="rotate(-5 290 340)">
    <rect x="108" y="168" width="364" height="344" rx="56" fill="#fafafa"/>
    <rect x="128" y="188" width="324" height="304" rx="42" fill="#6366f1"/>
  </g>
  <!-- Sticker 2: Top-right pill burst -->
  <g transform="rotate(4 790 340)">
    <circle cx="790" cy="340" r="178" fill="#fafafa"/>
    <circle cx="790" cy="340" r="158" fill="#f43f5e"/>
  </g>
  <!-- Sticker 3: Bottom-left ribbon card -->
  <g transform="rotate(4 290 820)">
    <rect x="108" y="652" width="364" height="328" rx="48" fill="#fafafa"/>
    <rect x="128" y="672" width="324" height="288" rx="36" fill="#10b981"/>
  </g>
  <!-- Sticker 4: Bottom-right star/tag -->
  <g transform="rotate(-4 790 820)">
    <rect x="608" y="652" width="364" height="328" rx="164" fill="#fafafa"/>
    <rect x="628" y="672" width="324" height="288" rx="144" fill="#f59e0b"/>
  </g>
</svg>`,
    defaultLayers: [
      {
        id: "sticker-1",
        text: "SHIPPED IT",
        x: 0.268,
        y: 0.315,
        maxWidth: 0.26,
        fontSize: 0.048,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#ffffff",
        stroke: "#1e1b4b",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "sticker-2",
        text: "NO NOTES",
        x: 0.732,
        y: 0.315,
        maxWidth: 0.24,
        fontSize: 0.048,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#ffffff",
        stroke: "#4c0519",
        strokeWidth: 4,
        uppercase: true,
        align: "center",
      },
      {
        id: "sticker-3",
        text: "GREEN CI",
        x: 0.268,
        y: 0.758,
        maxWidth: 0.26,
        fontSize: 0.048,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#052e16",
        stroke: "#ffffff",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "sticker-4",
        text: "LORE DROP",
        x: 0.732,
        y: 0.758,
        maxWidth: 0.24,
        fontSize: 0.044,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#18181b",
        stroke: "#ffffff",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
    ],
  },
];
