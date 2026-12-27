# meme.humza.website

Create, remix, and publish original memes in under 30 seconds — with equal power for **humans on the web** and **AI agents over REST/MCP**.

> Epic: [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · Repo: `Hum2a/meme` · Status: Initial MVP Skeleton

## Architecture

- `apps/web` — React 19 + Vite + TypeScript + Tailwind v4 SPA (Cloudflare Pages). Includes code-split Canvas editor with anonymous PNG/JPG export, template picker, long-description algorithm mode caption composer, and design system playground.
- `apps/api` — Cloudflare Workers + Hono REST API (`/api/v1/*`) + Drizzle D1 schema skeleton + MCP tool manifest.
- `apps/render-worker` — Cloudflare Queues render consumer stub for future server-side/agent rendering.
- `packages/shared` — Shared Zod schemas (`MemeDocument`, `Template`, `CaptionDraft`), original/CC0 SVG starter template catalogue, and `@unsolicited.lore.drops` caption safety validator.

## Quickstart

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev:web
```

## Documentation

- [PRD v0.1](docs/product/PRD.md)
- [Decision Log & ADRs](docs/adr/0000-decision-log.md)
- [IP, Asset & Safety Policy](docs/policies/ASSET_AND_SAFETY_POLICY.md)
- [Pulled Root Tickets Snapshot](docs/tickets/README.md)

## Rules

- Original, public-domain (CC0), licensed, or user-supplied (BYO) assets only.
- Free anonymous creation and export — no watermark, no forced signup.
- Paid AI generation requires a cost estimate and explicit approval before spend.
- `@unsolicited.lore.drops` captions must pass the no-personal-names validator.
- Never commit secrets.
