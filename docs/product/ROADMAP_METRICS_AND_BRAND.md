# Roadmap, Metrics, Risk Register & Brand Guide

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4274–PRJ-4289

## 1. Phased Roadmap (PRJ-4274–PRJ-4276)
- **MVP (Shipped):** Single Cloudflare Worker on `meme.humza.website`, 44 original SVG templates, drag/undo/nudge Canvas editor, anonymous PNG/JPEG/WebP + IG Pack export, live D1 Gallery & `/m/:slug` OG previews, email/password auth + agent API keys, JSON-RPC 2.0 MCP server (8 tools), OpenAPI 3.1, `/llms.txt`, GitHub Actions CI/CD, `@unsolicited.lore.drops` dry-run safety validator.
- **v1:** OAuth providers (GitHub/Google), magic-link email delivery, community template submissions, server-side queue rendering (`apps/render-worker`), GIF/WebP animation exploration.
- **v2:** Contests, brand kits, creator monetization experiments (only after explicit Humza sign-off).

## 2. Launch Plan & Beta Cohort (PRJ-4277, PRJ-4278)
- Soft launch with **20 human beta users + 5 AI agent builders** hitting `POST /api/v1/mcp`.
- Feedback collected via Projects issues linked directly to `Hum2a/meme`.

## 3. Critical Path & Risk Register (PRJ-4279–PRJ-4281)
- **IP takedown:** Original/CC0/licensed/BYO only; instant retire/delete route.
- **Abuse/spam:** Salted PBKDF2 auth, SHA-256 scoped API keys, `@unsolicited.lore.drops` name blocklist.
- **Cost blowout:** Client-side Canvas rendering + `$0` default AI spend cap (`402 approval_required`).
- **Sunset/pivot triggers:** Prune templates with zero exports over 90 days; never pay for idle compute.

## 4. Metrics & Event Taxonomy (PRJ-4282–PRJ-4285)
- **North Star:** Share-ready memes exported/created in ≤ 30s per active human or agent.
- **Events:** `template_view`, `editor_start`, `layer_edit`, `export_png`, `export_ig_pack`, `meme_save_cdn`, `meme_remix`, `mcp_tool_call`.
- **Activation:** First PNG export or MCP `create_meme` success.
- **Retention:** D7 returning creator/agent.

## 5. Brand Voice, Visual Identity & Share Kit (PRJ-4286–PRJ-4289)
- **Name / Domain:** `meme.humza.website`
- **Tagline:** *Make a share-ready meme in 30 seconds — humans & AI agents equal.*
- **Voice:** Funny, brief, sharp, never cringe, punching up.
- **Visual identity:** Dark-first zinc studio (`#09090b`), electric indigo (`#6366f1`) & violet (`#a855f7`) accents, crisp SVG favicon (`apps/web/public/favicon.svg`), rich OG cards on `/m/:slug`.
