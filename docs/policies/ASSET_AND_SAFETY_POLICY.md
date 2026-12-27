# IP, Asset & Account Safety Policy

> **Tickets:** PRJ-4178, PRJ-5306 · **Status:** Active

## 1. Asset Policy (PRJ-4178)

Every built-in template on `meme.humza.website` MUST be one of:
- **Original** artwork created for this project (e.g., parametric SVG/Canvas compositions).
- **Public Domain (CC0)** with source attribution recorded in template metadata.
- **Explicitly Licensed** for redistribution and derivative works.
- **User-Supplied (BYO)** uploaded locally/by the user for their own meme (client-side only for anonymous use).

**Prohibited:** Ripped franchise characters/screenshots, copyrighted audio recordings, watermarked stock images, or scraped template packs without clear license metadata.

## 2. AI Cost & Approval Policy

- Deterministic client-side Canvas rendering is free and default.
- Any **paid** AI generation (image or LLM caption API beyond free tier) MUST:
  1. Display a clear cost estimate before execution.
  2. Require explicit human approval or pre-configured credit cap.
  3. Log usage to the ledger for transparency.

## 3. `@unsolicited.lore.drops` Posting Policy (PRJ-5306)

- **Authorised scope:** Memes created on `meme.humza.website` with generated captions (including long-description algorithm mode) posted to `@unsolicited.lore.drops` only.
- **No personal names:** Automated captions for `@unsolicited.lore.drops` MUST NOT include personal names. The caption validator checks and flags potential personal names before export/queueing.
- **Not authorised:** Any other social account, DMs, follows/unfollows, ad spend, or cross-posting without explicit separate opt-in authorisation.
- **Secrets:** Never commit API keys, OAuth tokens, recovery codes, or Meta credentials to git, chat, or tickets.
