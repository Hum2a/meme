import type { Template } from "./schemas";

/**
 * Original parametric SVG meme templates for emoji/emoticon sequence formats
 * (PRJ-4213, final slice-a format pack).
 * Safe inline SVG only: zero scripts, zero event handlers, zero external URLs.
 */
export const EMOJI_SEQUENCE_TEMPLATES: Template[] = [
  {
    id: "emoji-story-strip",
    slug: "emoji-story-strip",
    name: "Emoji Story Strip",
    description:
      "Four-beat horizontal emoji narrative strip with expressive parametric icons, directional arrows, and caption slots.",
    category: "classic",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["emoji", "sequence", "story", "strip", "prj-4213", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="essBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e1b4b"/>
    </linearGradient>
    <linearGradient id="essCard" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#essBg)"/>
  <rect x="44" y="44" width="992" height="992" rx="36" fill="none" stroke="#334155" stroke-width="3"/>
  <!-- Header pill -->
  <rect x="330" y="92" width="420" height="44" rx="22" fill="#312e81" stroke="#6366f1" stroke-width="2"/>
  <text x="540" y="121" text-anchor="middle" font-family="system-ui, sans-serif" font-size="20" font-weight="700" fill="#e0e7ff" letter-spacing="3">EMOJI SEQUENCE</text>
  <!-- 4 beat cards -->
  <rect x="76" y="310" width="204" height="390" rx="28" fill="url(#essCard)" stroke="#475569" stroke-width="2.5"/>
  <rect x="316" y="310" width="204" height="390" rx="28" fill="url(#essCard)" stroke="#475569" stroke-width="2.5"/>
  <rect x="556" y="310" width="204" height="390" rx="28" fill="url(#essCard)" stroke="#6366f1" stroke-width="2.5"/>
  <rect x="796" y="310" width="204" height="390" rx="28" fill="url(#essCard)" stroke="#f43f5e" stroke-width="2.5"/>
  <!-- Connector arrows -->
  <path d="M288 455 L308 455 M301 447 L309 455 L301 463" fill="none" stroke="#94a3b8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M528 455 L548 455 M541 447 L549 455 L541 463" fill="none" stroke="#94a3b8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M768 455 L788 455 M781 447 L789 455 L781 463" fill="none" stroke="#f43f5e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Beat 1: Happy / confident -->
  <circle cx="178" cy="446" r="62" fill="#facc15" stroke="#ca8a04" stroke-width="4"/>
  <circle cx="156" cy="430" r="8" fill="#1e293b"/>
  <circle cx="200" cy="430" r="8" fill="#1e293b"/>
  <path d="M150 462 Q178 492 206 462" fill="none" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
  <text x="178" y="352" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" fill="#94a3b8">01</text>
  <!-- Beat 2: Thinking / pause -->
  <circle cx="418" cy="446" r="62" fill="#fbbf24" stroke="#b45309" stroke-width="4"/>
  <line x1="388" y1="422" x2="408" y2="416" stroke="#1e293b" stroke-width="5" stroke-linecap="round"/>
  <circle cx="396" cy="434" r="7" fill="#1e293b"/>
  <circle cx="440" cy="434" r="7" fill="#1e293b"/>
  <line x1="398" y1="472" x2="438" y2="464" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
  <text x="418" y="352" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" fill="#94a3b8">02</text>
  <!-- Beat 3: Shocked / wide eyes -->
  <circle cx="658" cy="446" r="62" fill="#a5b4fc" stroke="#4f46e5" stroke-width="4"/>
  <circle cx="636" cy="430" r="11" fill="#ffffff" stroke="#1e293b" stroke-width="4"/>
  <circle cx="680" cy="430" r="11" fill="#ffffff" stroke="#1e293b" stroke-width="4"/>
  <circle cx="636" cy="430" r="4" fill="#1e293b"/>
  <circle cx="680" cy="430" r="4" fill="#1e293b"/>
  <circle cx="658" cy="472" r="14" fill="#1e293b"/>
  <text x="658" y="352" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" fill="#a5b4fc">03</text>
  <!-- Beat 4: Meltdown / spiral -->
  <circle cx="898" cy="446" r="62" fill="#fb7185" stroke="#be123c" stroke-width="4"/>
  <path d="M866 420 L886 440 M886 420 L866 440" stroke="#1e293b" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M910 420 L930 440 M930 420 L910 440" stroke="#1e293b" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M868 474 Q883 456 898 474 Q913 492 928 474" fill="none" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
  <text x="898" y="352" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" fill="#fda4af">04</text>
  <!-- Divider lines inside cards -->
  <line x1="108" y1="542" x2="248" y2="542" stroke="#334155" stroke-width="2"/>
  <line x1="348" y1="542" x2="488" y2="542" stroke="#334155" stroke-width="2"/>
  <line x1="588" y1="542" x2="728" y2="542" stroke="#4338ca" stroke-width="2"/>
  <line x1="828" y1="542" x2="968" y2="542" stroke="#9f1239" stroke-width="2"/>
  <!-- Bottom summary bar -->
  <rect x="76" y="764" width="924" height="196" rx="28" fill="#111827" stroke="#334155" stroke-width="2.5"/>
</svg>`,
    defaultLayers: [
      {
        id: "title",
        text: "MY MONDAY IN 4 FACES",
        x: 0.5,
        y: 0.21,
        maxWidth: 0.86,
        fontSize: 0.056,
        fontFamily: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "beat-1",
        text: "coffee hits",
        x: 0.165,
        y: 0.57,
        maxWidth: 0.16,
        fontSize: 0.028,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "beat-2",
        text: "reads slack",
        x: 0.387,
        y: 0.57,
        maxWidth: 0.16,
        fontSize: 0.028,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "beat-3",
        text: "prod is down",
        x: 0.609,
        y: 0.57,
        maxWidth: 0.16,
        fontSize: 0.028,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#c7d2fe",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "beat-4",
        text: "closes laptop",
        x: 0.831,
        y: 0.57,
        maxWidth: 0.16,
        fontSize: 0.028,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fecdd3",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
      {
        id: "punchline",
        text: "Speedran all four stages before 9:15 AM.",
        x: 0.5,
        y: 0.8,
        maxWidth: 0.78,
        fontSize: 0.036,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e2e8f0",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
  {
    id: "emoticon-escalation",
    slug: "emoticon-escalation",
    name: "Emoticon Escalation Ladder",
    description:
      "Four-stage vertical emoticon escalation from calm to full chaos with glowing intensity meters.",
    category: "escalation",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["emoticon", "kaomoji", "escalation", "sequence", "prj-4213", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#09090b"/>
  <rect x="48" y="48" width="984" height="984" rx="32" fill="#18181b" stroke="#27272a" stroke-width="3"/>
  <!-- Row 1: Calm -->
  <rect x="84" y="156" width="912" height="180" rx="24" fill="#14532d" fill-opacity="0.28" stroke="#22c55e" stroke-width="2.5"/>
  <rect x="116" y="188" width="212" height="116" rx="18" fill="#052e16" stroke="#4ade80" stroke-width="2"/>
  <text x="222" y="258" text-anchor="middle" font-family="ui-monospace, monospace" font-size="38" font-weight="700" fill="#86efac">:-)</text>
  <rect x="844" y="226" width="120" height="40" rx="20" fill="#052e16"/>
  <rect x="854" y="236" width="26" height="20" rx="6" fill="#4ade80"/>
  <!-- Row 2: Concerned -->
  <rect x="84" y="366" width="912" height="180" rx="24" fill="#78350f" fill-opacity="0.28" stroke="#f59e0b" stroke-width="2.5"/>
  <rect x="116" y="398" width="212" height="116" rx="18" fill="#451a03" stroke="#fbbf24" stroke-width="2"/>
  <text x="222" y="468" text-anchor="middle" font-family="ui-monospace, monospace" font-size="38" font-weight="700" fill="#fde68a">:-/</text>
  <rect x="844" y="436" width="120" height="40" rx="20" fill="#451a03"/>
  <rect x="854" y="446" width="52" height="20" rx="6" fill="#fbbf24"/>
  <!-- Row 3: Alarmed -->
  <rect x="84" y="576" width="912" height="180" rx="24" fill="#7c2d12" fill-opacity="0.34" stroke="#f97316" stroke-width="2.5"/>
  <rect x="116" y="608" width="212" height="116" rx="18" fill="#431407" stroke="#fb923c" stroke-width="2"/>
  <text x="222" y="678" text-anchor="middle" font-family="ui-monospace, monospace" font-size="38" font-weight="700" fill="#fed7aa">&gt;:O</text>
  <rect x="844" y="646" width="120" height="40" rx="20" fill="#431407"/>
  <rect x="854" y="656" width="76" height="20" rx="6" fill="#fb923c"/>
  <!-- Row 4: Full meltdown -->
  <rect x="84" y="786" width="912" height="180" rx="24" fill="#881337" fill-opacity="0.4" stroke="#f43f5e" stroke-width="3"/>
  <rect x="116" y="818" width="212" height="116" rx="18" fill="#4c0519" stroke="#fb7185" stroke-width="2.5"/>
  <text x="222" y="888" text-anchor="middle" font-family="ui-monospace, monospace" font-size="34" font-weight="700" fill="#fecdd3">(@_@)</text>
  <rect x="844" y="856" width="120" height="40" rx="20" fill="#4c0519"/>
  <rect x="854" y="866" width="100" height="20" rx="6" fill="#f43f5e"/>
</svg>`,
    defaultLayers: [
      {
        id: "title",
        text: "DEBUGGING ESCALATION",
        x: 0.5,
        y: 0.098,
        maxWidth: 0.84,
        fontSize: 0.044,
        fontFamily: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif",
        fill: "#fafafa",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "tier-1",
        text: "Quick 5-minute fix",
        x: 0.56,
        y: 0.23,
        maxWidth: 0.44,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#dcfce7",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "tier-2",
        text: "Why is this test flaky?",
        x: 0.56,
        y: 0.424,
        maxWidth: 0.44,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fef3c7",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "tier-3",
        text: "Who commented out this guard?",
        x: 0.56,
        y: 0.618,
        maxWidth: 0.44,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ffedd5",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "tier-4",
        text: "git blame says it was me",
        x: 0.56,
        y: 0.812,
        maxWidth: 0.44,
        fontSize: 0.034,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ffe4e6",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },
  {
    id: "emoji-tier-row",
    slug: "emoji-tier-row",
    name: "Emoji Tier Row",
    description:
      "Horizontal tier matrix pairing bold S/A/B/F badges with original vector face emblems and editable item labels.",
    category: "comparison",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["emoji", "tier", "ranking", "comparison", "prj-4213", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="#0f172a"/>
  <!-- Outer frame -->
  <rect x="64" y="180" width="952" height="820" rx="28" fill="#1e293b" stroke="#334155" stroke-width="3"/>
  <!-- Tier S -->
  <rect x="88" y="204" width="144" height="176" rx="18" fill="#fbbf24"/>
  <text x="160" y="314" text-anchor="middle" font-family="system-ui, sans-serif" font-size="68" font-weight="900" fill="#0f172a">S</text>
  <rect x="248" y="204" width="744" height="176" rx="18" fill="#0f172a" stroke="#334155" stroke-width="2"/>
  <circle cx="324" cy="292" r="46" fill="#fde047"/>
  <path d="M306 278 L314 290 L300 290 Z M342 278 L350 290 L336 290 Z" fill="#0f172a"/>
  <path d="M302 308 Q324 330 346 308" fill="none" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
  <!-- Tier A -->
  <rect x="88" y="400" width="144" height="176" rx="18" fill="#4ade80"/>
  <text x="160" y="510" text-anchor="middle" font-family="system-ui, sans-serif" font-size="68" font-weight="900" fill="#0f172a">A</text>
  <rect x="248" y="400" width="744" height="176" rx="18" fill="#0f172a" stroke="#334155" stroke-width="2"/>
  <circle cx="324" cy="488" r="46" fill="#86efac"/>
  <circle cx="308" cy="476" r="6" fill="#0f172a"/>
  <circle cx="340" cy="476" r="6" fill="#0f172a"/>
  <path d="M306 502 Q324 518 342 502" fill="none" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
  <!-- Tier B -->
  <rect x="88" y="596" width="144" height="176" rx="18" fill="#38bdf8"/>
  <text x="160" y="706" text-anchor="middle" font-family="system-ui, sans-serif" font-size="68" font-weight="900" fill="#0f172a">B</text>
  <rect x="248" y="596" width="744" height="176" rx="18" fill="#0f172a" stroke="#334155" stroke-width="2"/>
  <circle cx="324" cy="684" r="46" fill="#7dd3fc"/>
  <circle cx="308" cy="672" r="6" fill="#0f172a"/>
  <circle cx="340" cy="672" r="6" fill="#0f172a"/>
  <line x1="306" y1="704" x2="342" y2="704" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
  <!-- Tier F -->
  <rect x="88" y="792" width="144" height="176" rx="18" fill="#fb7185"/>
  <text x="160" y="902" text-anchor="middle" font-family="system-ui, sans-serif" font-size="68" font-weight="900" fill="#0f172a">F</text>
  <rect x="248" y="792" width="744" height="176" rx="18" fill="#0f172a" stroke="#334155" stroke-width="2"/>
  <circle cx="324" cy="880" r="46" fill="#fda4af"/>
  <path d="M302 864 L314 876 M314 864 L302 876" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M334 864 L346 876 M346 864 L334 876" stroke="#0f172a" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M304 904 Q324 888 344 904" fill="none" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
</svg>`,
    defaultLayers: [
      {
        id: "title",
        text: "OFFICIAL EMOJI TIER LIST",
        x: 0.5,
        y: 0.095,
        maxWidth: 0.88,
        fontSize: 0.05,
        fontFamily: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "s-row",
        text: "Instant ship, zero regressions",
        x: 0.625,
        y: 0.27,
        maxWidth: 0.52,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#fef08a",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "a-row",
        text: "Works after one refresh",
        x: 0.625,
        y: 0.452,
        maxWidth: 0.52,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#dcfce7",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "b-row",
        text: "Needs a TODO comment",
        x: 0.625,
        y: 0.634,
        maxWidth: 0.52,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#e0f2fe",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
      {
        id: "f-row",
        text: "Force-pushed straight to main",
        x: 0.625,
        y: 0.816,
        maxWidth: 0.52,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#ffe4e6",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "left",
      },
    ],
  },
  {
    id: "status-emoji-card",
    slug: "status-emoji-card",
    name: "Status Emoji Card",
    description:
      "Clean centered status statement card featuring a geometric mood emblem, pill badge, headline, and footer note.",
    category: "statement",
    width: 1080,
    height: 1080,
    license: "original",
    source: "meme.humza.website original SVG",
    tags: ["emoji", "status", "mood", "card", "prj-4213", "original"],
    artworkSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080">
  <defs>
    <radialGradient id="secGlow" cx="50%" cy="38%" r="55%">
      <stop offset="0%" stop-color="#6366f1" stop-opacity="0.45"/>
      <stop offset="55%" stop-color="#0ea5e9" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#020617" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="secBadge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="#020617"/>
  <rect width="1080" height="1080" fill="url(#secGlow)"/>
  <!-- Main card -->
  <rect x="96" y="128" width="888" height="824" rx="48" fill="#0f172a" fill-opacity="0.88" stroke="#334155" stroke-width="3"/>
  <!-- Top status pill -->
  <rect x="352" y="188" width="376" height="52" rx="26" fill="#1e293b" stroke="#475569" stroke-width="2"/>
  <circle cx="388" cy="214" r="10" fill="#22c55e"/>
  <text x="556" y="222" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" font-weight="600" fill="#e2e8f0" letter-spacing="2">CURRENT STATUS</text>
  <!-- Emblem ring -->
  <circle cx="540" cy="436" r="136" fill="none" stroke="url(#secBadge)" stroke-width="6" stroke-dasharray="14 10"/>
  <circle cx="540" cy="436" r="112" fill="#fde047" stroke="#eab308" stroke-width="5"/>
  <!-- Chill sunglasses glyph -->
  <rect x="462" y="396" width="66" height="40" rx="10" fill="#0f172a"/>
  <rect x="552" y="396" width="66" height="40" rx="10" fill="#0f172a"/>
  <line x1="528" y1="412" x2="552" y2="412" stroke="#0f172a" stroke-width="8"/>
  <line x1="476" y1="406" x2="504" y2="424" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" stroke-opacity="0.7"/>
  <line x1="566" y1="406" x2="594" y2="424" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" stroke-opacity="0.7"/>
  <path d="M494 476 Q540 508 586 476" fill="none" stroke="#0f172a" stroke-width="8" stroke-linecap="round"/>
  <!-- Bottom divider -->
  <line x1="184" y1="772" x2="896" y2="772" stroke="#334155" stroke-width="2"/>
  <!-- Mood dots -->
  <circle cx="496" cy="890" r="7" fill="#38bdf8"/>
  <circle cx="540" cy="890" r="7" fill="#818cf8"/>
  <circle cx="584" cy="890" r="7" fill="#f472b6"/>
</svg>`,
    defaultLayers: [
      {
        id: "headline",
        text: "RUNNING ON VIBES ONLY",
        x: 0.5,
        y: 0.62,
        maxWidth: 0.78,
        fontSize: 0.052,
        fontFamily: "'Archivo Black', Anton, Impact, 'Arial Black', sans-serif",
        fill: "#f8fafc",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: true,
        align: "center",
      },
      {
        id: "subtext",
        text: "Do not ask for an ETA until after lunch.",
        x: 0.5,
        y: 0.74,
        maxWidth: 0.74,
        fontSize: 0.032,
        fontFamily: "'Inter', system-ui, sans-serif",
        fill: "#cbd5e1",
        stroke: "#000000",
        strokeWidth: 0,
        uppercase: false,
        align: "center",
      },
    ],
  },
];
