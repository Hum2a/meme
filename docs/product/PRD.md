# meme.humza.website — Product Requirements Document (PRD v0.1)

> **Status:** Draft v0.1 · **Date:** 2026-12-27 · **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4170, PRJ-4171, PRJ-4172, PRJ-4173, PRJ-4175, PRJ-4178, PRJ-4181

## 1. One-Sentence Vision (PRJ-4170)

**Create, remix, and publish original memes in under 30 seconds — with equal power for humans on the web and AI agents over API/MCP.**

## 2. Problem

- Making a meme that actually looks sharp on mobile is slow, ad-riddled, watermarked, or trapped behind logins on incumbent tools.
- AI agents have no clean, structured, deterministic meme API or MCP server that uses the exact same document schema as a human editor.
- Social distribution (e.g., `@unsolicited.lore.drops` on Instagram) lacks a repeatable pipeline for meme rendering, long-description algorithm-mode captions, safety checks, and approval-gated scheduling.

## 3. Product Principles (PRJ-4175)

1. **Funny first, friction last:** Zero login required to create and export PNG/JPG memes at full quality.
2. **Human-first, agent-equal parity (PRJ-4172):** Every meme is a versioned JSON `MemeDocument`. Both the web editor and the REST/MCP API read, validate, and render the exact same schema.
3. **30-second core loop (PRJ-4173):** Land → pick template → type caption → export/share in ≤ 30 seconds on desktop or mobile.
4. **Original & licensed assets only (PRJ-4178):** Built-in templates use original, public-domain (CC0), or explicitly licensed vector/illustrated assets, plus user-supplied (BYO) uploads. No ripped franchise art, watermarks, or copyrighted recordings.
5. **Free tier first & explicit AI spend approval:** Deterministic rendering runs client-side (Canvas) at zero server cost. Any paid AI generation shows an estimated cost and requires explicit approval before spend.
6. **Clean brand boundaries:** For `@unsolicited.lore.drops`, captions must pass a no-personal-names guardrail. Long-description algorithm mode is supported for feed/Reels/carousel captions.

## 4. Target Audiences

- **Group-Chat Joker (Primary Human):** Wants a fast, mobile-friendly meme with zero watermark and instant download/share.
- **Meme Creator / Page Admin:** Posts daily, wants reusable templates, caption variants, and queue scheduling.
- **AI Agent / Bot Builder:** Calls `/api/v1` REST endpoints or MCP tools using scoped API keys to generate, inspect, and schedule memes.
- **Casual Remixer:** Opens a shared meme link, tweaks the caption, and re-exports.

## 5. MVP Scope (MoSCoW)

- **Must Have (Phase 1 — shipped in this scaffold):**
  - Product vision, PRD v0.1, IP policy, decision log, and architecture ADRs.
  - Monorepo skeleton (`apps/web`, `apps/api`, `apps/render-worker`, `packages/shared`).
  - Shared `MemeDocument` Zod schema & versioned API contract (`/api/v1/health`, `/api/v1/templates`, `/api/v1/memes`).
  - Design system tokens (Tailwind v4 + shadcn-style primitives + dark-first playful studio aesthetic + `@hum2a/playground` integration hook).
  - Editor MVP supporting multiple classic layouts with original vector/SVG artwork (Image Macro, Two-Panel Approve/Reject, Two Buttons Choice, Expanding Brain 4-Panel, Change My Mind Banner).
  - Live client-side HTML5 Canvas preview + instant anonymous PNG/JPEG export & download + copy-to-clipboard + JSON document import/export.
  - Long-description algorithm-mode caption composer stub with a no-personal-names check for `@unsolicited.lore.drops`.
  - Drizzle + Cloudflare D1 schema skeleton for users, sessions, API keys, templates, and memes.
- **Should Have (Next phases):**
  - Server-side rendering consumer (`apps/render-worker`) via Cloudflare Queues + R2 storage.
  - MCP server endpoint exposing `list_templates`, `create_meme`, `render_meme`, `generate_caption`, `schedule_meme`.
  - Better Auth (magic link + OAuth) with guest-to-account draft upgrade.
  - Public gallery, remix links (`/m/:slug`), moderation queue.
- **Could Have:**
  - Animated GIF / WebP / Reels video export.
  - Multi-provider AI caption & image generation with cost estimator + credit cap ledger.
  - Instagram publishing pipeline for `@unsolicited.lore.drops` (approval-gated).
- **Won't Have (MVP):**
  - Ripped copyrighted templates or unlicensed audio.
  - Unauthenticated paid AI generation.
  - Touching `Hum2a/26` or `Buzzer`.

## 6. Information Architecture (MVP)

- `/` — Meme Studio landing + quick-start template picker (loads editor immediately).
- `/templates` — Filterable catalogue of original/CC0 templates with licensing metadata.
- `/editor` — Full canvas editor (code-split route) with text layers, styling controls, caption mode, and anonymous export.
- `/playground` — Design system & component showcase (shadcn + ReactBits + `@hum2a/playground` slot).
- `/api/v1/*` — Versioned Cloudflare Workers + Hono REST API (OpenAPI-aligned).
- `/cdn/*` — Single-worker CDN route backed by R2 once provisioned.

All frontend assets (`apps/web/dist`), `/api/v1/*`, and `/cdn/*` run on a **single Cloudflare Worker** at `meme.humza.website` (no separate Pages project).

## 7. Open Questions & Decisions Log

See [`docs/adr/0000-decision-log.md`](../adr/0000-decision-log.md) for the numbered decisions with recommended defaults awaiting Humza's sign-off.
