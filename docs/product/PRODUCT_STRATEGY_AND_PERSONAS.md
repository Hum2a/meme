# Product Strategy, Personas & Journeys

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4173–PRJ-4177, PRJ-4179–PRJ-4193

## 1. The 30-Second Core Loop (PRJ-4173)
`Land on / (0–2s)` → `Pick or Surprise template (2–6s)` → `Type / edit caption (6–20s)` → `Export PNG/IG Pack or Copy (20–30s)`.
- Zero login gate, zero watermark, zero server render queue latency for standard exports.

## 2. Positioning vs Incumbents (PRJ-4174)
| Tool | Gap We Solve |
|---|---|
| Imgflip | Ad-heavy, watermarked exports, dated UI, no MCP server |
| Kapwing | Login/paywall walls, slow video-heavy UI |
| Canva | Overkill general design suite for a 30-second meme |
| Tenor / GIPHY | Search/distribution only, weak structured creation API |
| **meme.humza.website** | Free anonymous export, zero watermark, original/licensed assets, full REST + MCP parity on one fast Cloudflare Worker |

## 3. Product Principles (PRJ-4175)
1. **Funny first, friction last.**
2. **Human-first, agent-equal parity** (`MemeDocument` v1 shared everywhere).
3. **Original, CC0, licensed, or BYO assets only.**
4. **Share everywhere** (1:1, 4:5, 9:16, 16:9, OG-tagged `/m/:slug` links).
5. **Free-tier first** with explicit `$0` AI spend cap approval gate.

## 4. Launch Audience & Deliberate Non-Targets (PRJ-4176)
- **Target:** Group-chat jokers, daily meme page admins (e.g., `@unsolicited.lore.drops`), AI agent builders, casual remixers.
- **Deliberately ignored at MVP:** Enterprise brand asset governance, paid ad-creative suites, video timeline editing.

## 5. Humour & Editorial Guardrails (PRJ-4177)
Punch up, never harass private individuals. No personal names in automated `@unsolicited.lore.drops` captions (`checkCaptionSafety`). No hate speech, doxxing, or fabricated breaking-news misinformation presented as real fact.

## 6. MVP Information Architecture & Sitemap (PRJ-4179)
- `/` — Studio Editor (anonymous creation + export)
- `/templates` (tab) — Searchable catalogue of 22 original templates with license metadata
- `/gallery` (tab) — Live D1/R2 saved memes + one-click Remix
- `/captions` (tab) — Lore Mode long-description generator + IG dry-run checklist
- `/agent` (tab) — Live `MemeDocument` JSON, import/export, MCP tool manifest
- `/m/:slug` — OG-enriched permalink that opens directly into remix mode
- `/api/v1/*`, `/api/v1/mcp`, `/api/v1/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`

## 7. MVP MoSCoW Cut Line (PRJ-4180)
- **Must:** Anonymous editor, Canvas PNG/JPG/WebP export, original templates, REST + MCP parity, D1/R2 persistence, email/password auth + API keys, `@unsolicited.lore.drops` safety validator.
- **Should:** Live gallery/remix, OG previews, IG Pack 3-size export, GitHub Actions CI/CD, OpenAPI 3.1, `/llms.txt`.
- **Could:** OAuth providers, magic link email delivery, animated GIF/WebP, multi-user comments/likes.
- **Won't (MVP):** Ripped copyrighted stills, unapproved paid AI spend, touching `Hum2a/26` or `Buzzer`.

## 8. Decision Register (PRJ-4181)
Maintained in [`docs/adr/0000-decision-log.md`](../adr/0000-decision-log.md).

## 9. Personas (PRJ-4182–PRJ-4187)
1. **Group-Chat Joker (Primary Human, PRJ-4182):** Needs a sharp PNG in under 30s on phone/desktop with zero watermark.
2. **Meme Page Admin (PRJ-4183):** Posts daily, uses Lore Mode captions, IG Pack (1:1, 4:5, 9:16), and dry-run checklists.
3. **AI Agent / Bot Builder (Primary Agent, PRJ-4184):** Calls `/api/v1/mcp` (`create_meme`, `get_meme`, `generate_caption`) using scoped `meme_...` API keys.
4. **Community Moderator (PRJ-4185):** Drops fast reaction memes in Discord/Reddit threads via shared `/m/:slug` links.
5. **Casual Remixer (PRJ-4186):** Clicks a `/m/:slug` link, edits one caption, re-exports without signing up.
6. **Small Business Social Manager (Secondary / Post-MVP, PRJ-4187):** Wants brand-safe licensed templates and scheduled exports.

## 10. Jobs-to-be-Done (PRJ-4188 & PRJ-4189)
**Core Human Jobs (12):** React to news fast · Roast a shared struggle · Explain a concept visually · Turn a chat quote into a PNG · Make an IG carousel pack · Remix a friend's meme · Draft a long algorithm-friendly caption · Check caption safety · Add accessible alt text · Save a draft to cloud · Reuse an aspect ratio · Export without a watermark.

**Agent Job Stories:** Illustrate a summary · React in thread · Summarise a changelog as a meme · Celebrate a ship/merge · Friendly consensual roast.

## 11. End-to-End Journeys (PRJ-4190)
- **First Visit:** `/` → edit default text → Export PNG (<30s).
- **Return Visit:** Sign in → open Gallery → remix saved meme → Save to CDN.
- **Shared-Link Remix:** Open `/m/:slug` (OG card preview) → auto-loads document into editor → tweak & export.
- **Agent Call:** `POST /api/v1/mcp` (`tools/list` → `generate_caption` → `create_meme` → `get_meme`) → agent uploads via Buffer/Instagram connector.

## 12. Accessibility Personas & Needs (PRJ-4191)
- **Low vision / zoom:** High-contrast dark studio chrome, readable font size sliders, stroke outlines.
- **Motor / keyboard:** Full keyboard arrow-key nudging (`Shift` for 5×), `Ctrl/Cmd+Z` undo/redo, tab-accessible buttons.
- **Screen readers:** Explicit `aria-label` on live canvas, alt-text field in Lore Mode & IG dry-run checklist.
- **Colour blindness:** Text labels & PASS/WARN badges alongside colour indicators.

## 13. Research & Validation Plan (PRJ-4192)
Interview 8–12 meme creators/group-chat users post-launch (5-minute task: create & export a meme on mobile, time to export, confusion points, missing formats). Track top 3 requested original formats.

## 14. Anti-Personas & Misuse Cases (PRJ-4193)
- **Spam farms / bots:** Mitigated by scoped API keys & auth on key minting.
- **Harassment / personal-name leaks:** Mitigated by `@unsolicited.lore.drops` blocklist validator (`checkCaptionSafety`).
- **Copyright infringement:** Mitigated by original/CC0/licensed/BYO-only template policy.
- **Uncontrolled AI spend:** Mitigated by `$0` default cap + `402 approval_required` gate.
