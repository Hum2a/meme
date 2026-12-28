# Template Curation, Discovery & Agent Onboarding Spec

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4242–PRJ-4271

## 1. Template Metadata Schema (PRJ-4243)
Every template conforms to `TemplateSchema` in `packages/shared/src/schemas.ts`:
- `id`, `slug`, `name`, `description`, `category`, `width`, `height`, `license` (`original | cc0 | licensed | byo`), `source`, `tags[]`, `artworkSvg`, `defaultLayers[]`.

## 2. Curation Workflow & Quality Bar (PRJ-4244, PRJ-4245)
- **Lifecycle:** `draft` → `review` (license check + mobile wrap test + alt-text check) → `published` → `retired` (hidden from search while existing memes continue to render).
- **Quality Bar:** Clear focal hierarchy, readable contrast at 320px thumbnail width, max-width wrapping verified on long captions, zero watermarks or ripped assets.

## 3. Original Artwork Style Guide & Mascot Set (PRJ-4246, PRJ-4247)
- Dark-first studio palette (`#09090b`, `#18181b`, indigo `#6366f1`, violet `#a855f7`) paired with crisp high-contrast white/editorial cards.
- Vector-first parametric SVGs so templates scale cleanly across `1:1`, `4:5`, `9:16`, and `16:9`.
- Deadpan line-art mascot (`reaction-mascot`) serves as the reusable original reaction character baseline.

## 4. Tagging Taxonomy & Seasonal Calendar (PRJ-4248, PRJ-4249)
- Categories: `classic`, `comparison`, `escalation`, `choice`, `statement`.
- Search matches `name`, `description`, `category`, and `tags` (instant client-side filter + server `?q=` query param).
- Seasonal packs roadmap: New Year, Exams, Summer/Football, Halloween, Christmas, Product Launch.

## 5. Community Submissions, Versioning & Dedup (PRJ-4250–PRJ-4252)
- Submissions require explicit license attestation (`original` or `cc0`), creator credit, and passing `TemplateSchema`.
- Existing memes store their own `layers` snapshot so template artwork updates never break saved memes.
- Duplicate detection compares normalized title/slug and category before approving new entries.

## 6. Trending, Analytics & Related Picks (PRJ-4253–PRJ-4256, PRJ-4260, PRJ-4262)
- Track privacy-respecting aggregate counters (`savedMemes`, `templates`, `mcpTools`) via `GET /api/v1/stats`.
- Trending windows (planned once traffic grows): `Now` (1h), `Today` (24h), `This week` (7d) with anti-gaming caps per account/key.
- Empty/launch-day state cleanly falls back to curated original templates.

## 7. Agent Onboarding Quickstart (PRJ-4267)
- Discovery doc: `https://meme.humza.website/llms.txt`
- OpenAPI 3.1: `https://meme.humza.website/api/v1/openapi.json`
- MCP JSON-RPC 2.0 endpoint: `POST https://meme.humza.website/api/v1/mcp`
- Optional Bearer key: `Authorization: Bearer meme_...` (mint inside the **Sign In** modal → *Agent MCP API Keys*).
- Tools available: `list_templates` (with `category` & `q`), `create_meme`, `get_meme`, `list_memes`, `validate_meme_document`, `generate_caption`, `check_caption_safety`, `estimate_ai_cost`.
