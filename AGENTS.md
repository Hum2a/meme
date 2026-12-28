# AGENTS.md — meme.humza.website

Rules for all coding agents working in `Hum2a/meme`.

## Architecture
- **Single Cloudflare Worker (`meme`)** on `https://meme.humza.website` serving:
  - Frontend SPA Static Assets (`apps/web/dist`)
  - REST API (`/api/v1/*`) + OpenAPI 3.1 (`/api/v1/openapi.json`)
  - JSON-RPC 2.0 MCP server (`/api/v1/mcp`, 8 tools)
  - R2-backed CDN (`/cdn/*`, bucket `meme-media`)
  - D1 SQLite database (`meme-db`, 9 tables)
- **Monorepo:** `npm workspaces` (`apps/web`, `apps/api`, `apps/render-worker`, `packages/shared`).

## Hard Constraints
1. **Human / Agent parity:** Changes to document shape belong in `packages/shared` (`MemeDocument` v1), the web editor, and `/api/v1/mcp`.
2. **Original / CC0 / licensed / BYO assets only:** No ripped franchise art or copyrighted audio.
3. **Free-tier first & `$0` default AI spend cap:** Paid AI generation requires a cost estimate and explicit human approval.
4. **`@unsolicited.lore.drops` safety:** Automated captions must pass the no-personal-names check. Instagram posting is performed by independent agents reading from `/api/v1/mcp`.
5. **Never commit secrets:** Keep credentials in Cloudflare/GitHub secrets or local `.dev.vars` (gitignored).
6. **Do not touch `Hum2a/26` or `Buzzer`.**
7. **Always verify before pushing:** `npm run typecheck && npm test && npm run build`.

## Key Docs
- [PRD v0.1](docs/product/PRD.md)
- [Decision Log & ADRs](docs/adr/0000-decision-log.md)
- [IP, Asset & Safety Policy](docs/policies/ASSET_AND_SAFETY_POLICY.md)
- [Incident Postmortem Template](docs/incidents/POSTMORTEM_TEMPLATE.md)
