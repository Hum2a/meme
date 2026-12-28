# AGENTS.md — Repository Operating Manual

Concise guide for AI agents and contributors working in `meme-humza-website` (`Hum2a/meme`, live at `https://meme.humza.website`).

## Hard Guardrails (Never Violate)

- **`$0` default AI spend cap:** `DEFAULT_AI_SPEND_CAP_USD = 0` (`packages/shared/src/policy.ts`). Deterministic captioning and client-side Canvas exports are `$0`. Never trigger paid AI calls (`ai-caption`, `ai-image-draft`, `ai-image-hd`) without calling `estimateAiCost` / `estimate_ai_cost` and obtaining explicit human approval.
- **`@unsolicited.lore.drops` safety guardrail:** Automated posting/queueing is scoped **only** to `@unsolicited.lore.drops` and **must not** contain personal names. Always validate captions with `checkCaptionSafety` / `check_caption_safety` (or `generate_caption` / `schedule_meme`). Other accounts, DMs, follows/unfollows, ad spend, and cross-posting are **not** authorised.
- **No secrets anywhere:** Never print, log, commit, or paste API keys (`meme_*`), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ADMIN_API_TOKEN`, OAuth tokens, or Meta credentials into files, memes, captions, issues, or chat.
- **Single Cloudflare Worker deploy:** Production serves both the built SPA (`apps/web/dist` via `ASSETS`) and the Hono API/MCP server (`apps/api/src/index.ts`) from one Worker named `meme` (`apps/api/wrangler.jsonc`). Do not split production into separate Pages + API deploys without an ADR.

## Repository Layout

- `apps/api/` — Hono Worker (`@meme/api`), D1 (`meme-db`), R2 (`meme-media`), migrations (`0001_init.sql`, `0002_extended_schema.sql`), Vitest suite.
- `apps/web/` — Vite + React SPA (`@meme/web`), outputs to `apps/web/dist`.
- `apps/render-worker/` — Render worker workspace (`@meme/render-worker`).
- `packages/shared/` — Shared schemas, templates, `$0` cost policy, safety/AI policy checks (`@meme/shared`).
- `packages/sdk/` — TypeScript SDK (`packages/sdk/src/index.ts`).
- `packages/sdk-python/` — Zero-dependency Python stdlib SDK (`humza_meme.py`).
- `packages/cli/` — Zero-dependency Node CLI (`meme-cli.mjs`, tests in `meme-cli.test.mjs`).
- `scripts/` — `check-bundle-size.mjs`, `smoke-test.mjs`, `rotate-cloudflare-deploy-token.mjs`.
- `docs/` — Architecture, design, developer, security, policy, and ops documentation.

## Core Commands

Requires Node.js `>=20` (CI uses Node 22).

```bash
npm run dev                         # Start @meme/web dev server
npm run dev:api                     # Start @meme/api via wrangler dev
npm run typecheck                   # Typecheck shared, api, render-worker, web
npm test                            # Vitest tests for @meme/shared and @meme/api
npm run build                       # Build @meme/shared then @meme/web
node scripts/check-bundle-size.mjs  # Verify JS/CSS gzip budgets
node scripts/smoke-test.mjs https://meme.humza.website
npm run rotate:cloudflare-deploy-token -- --dry-run
```

## Environment & Tooling Notes

- **Windows PowerShell 5.1:** Do not use `&&` or `||` command chaining. Use `;` and check `$LASTEXITCODE` (for example: `npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test }`). Do not assume POSIX utilities (`grep`, `head`, `tail`, `rm -rf`).
- **Python 3.11 SDK tests:** `packages/sdk-python` contains a hyphen, so import `humza_meme` via `PYTHONPATH` rather than a dotted package path.
  - POSIX: `PYTHONPATH=packages/sdk-python python -m unittest discover -s packages/sdk-python`
  - PowerShell 5.1: `$env:PYTHONPATH="packages/sdk-python"; python -m unittest discover -s packages/sdk-python`
- **CLI tests:** `node --test packages/cli/meme-cli.test.mjs`

## Workflows & Operational Docs

- CI / Deploy / Rollback: `.github/workflows/ci.yml`, `deploy.yml`, `rollback.yml`
- Definition of Done & ticket hygiene: [docs/ops/DEFINITION_OF_DONE.md](./docs/ops/DEFINITION_OF_DONE.md)
- Cloudflare deploy & token rotation: [docs/ops/CLOUDFLARE_DEPLOY_RUNBOOK.md](./docs/ops/CLOUDFLARE_DEPLOY_RUNBOOK.md)
- Support FAQ & `@unsolicited.lore.drops` policy: [docs/ops/SUPPORT_AND_IG_POLICY.md](./docs/ops/SUPPORT_AND_IG_POLICY.md)
- Help Centre & launch runbook: [docs/ops/HELP_AND_LAUNCH_RUNBOOK.md](./docs/ops/HELP_AND_LAUNCH_RUNBOOK.md)
