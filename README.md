# meme.humza.website

Create, remix, and publish original memes in under 30 seconds — with equal power for **humans on the web** and **AI agents over REST/MCP**.

> **Live:** https://meme.humza.website · **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Repo:** `Hum2a/meme` · **Version:** `0.1.0` (see [`CHANGELOG.md`](CHANGELOG.md))

- **58 original / CC0 templates** + BYO image uploads (no ripped franchise stills, no watermarks, no forced signup)
- **19 live MCP tools** over JSON-RPC 2.0 (`POST /api/v1/mcp` and stdio proxy `@humza/meme-mcp`) — 17 core tools plus server-rendered `create_post` and `render_meme`
- **Free-first, `$0` default AI spend cap** (`DEFAULT_AI_SPEND_CAP_USD = 0`; paid calls return HTTP `402 approval_required` without explicit approval)
- **`@unsolicited.lore.drops` safety guardrail** — automated posting/queueing is scoped strictly to `@unsolicited.lore.drops` and validated with the no-personal-names checker

---

## Architecture (Single Cloudflare Worker)

Production deploys as **one Cloudflare Worker** named `meme` (`apps/api/wrangler.jsonc`) on `https://meme.humza.website` — serving frontend assets, REST/MCP API, R2 CDN, and SSR share cards from a single origin (no separate Pages deployment):

- **`ASSETS`** (`../web/dist`) — React 19 + Vite 8 + TypeScript + Tailwind v4 SPA with HTML5 Canvas editor, anonymous PNG/JPEG/WebP export, template picker, caption composer, `SandboxPlayground`, and IG pipeline/link-in-bio views.
- **Hono Worker** (`apps/api/src/index.ts`) — handles `/api/v1/*`, `/cdn/*` (R2 `meme-media`), `/m/:slug` (SSR Open Graph share pages), `/llms.txt`, `/robots.txt`, and `/sitemap.xml` via `run_worker_first`.
- **Server-side rendering** — `@resvg/resvg-wasm` + bundled `Anton` (OFL) renders portrait formats (`viral-news`, `approve-reject`, `two-buttons`, `breaking-news`, `classic-macro`, `hot-take-banner`, `side-by-side`, `youtube-thumbnail`) directly inside the Worker.
- **Storage** — Cloudflare **D1** (`meme-db`, Drizzle ORM, migrations in `apps/api/migrations/`) and **R2** (`meme-media`).

---

## Workspace Layout

| Path | Package | Purpose |
| --- | --- | --- |
| `apps/api` | `@meme/api` | Cloudflare Worker + Hono REST/MCP API, D1/R2 bindings, migrations, Vitest tests |
| `apps/web` | `@meme/web` | React 19 + Vite 8 + Tailwind v4 SPA (`apps/web/dist`), static docs (`api-docs.html`, `status.html`, `accessibility.html`) |
| `apps/render-worker` | `@meme/render-worker` | Cloudflare Queues render consumer stub for async server-side rendering |
| `packages/shared` | `@meme/shared` | Zod schemas (`MemeDocument`), **58** original/CC0 templates, caption/safety/`$0` policy engines, i18n, SEO, compliance register |
| `packages/mcp` | `@humza/meme-mcp` | Zero-dependency stdio MCP JSON-RPC 2.0 proxy (`bin/meme-mcp.mjs`, bin `meme-mcp`) forwarding to `https://meme.humza.website/api/v1/mcp` |
| `packages/sdk` | — | TypeScript client SDK (`src/index.ts`) |
| `packages/sdk-python` | — | Zero-dependency Python stdlib SDK (`humza_meme.py`) |
| `packages/cli` | — | Zero-dependency Node CLI (`meme-cli.mjs`) + CLI, SBOM, and offline PWA tests |
| `scripts/` | — | `check-bundle-size.mjs`, `smoke-test.mjs`, `generate-sbom.mjs`, `rotate-cloudflare-deploy-token.mjs` |
| `docs/` | — | Roadmap, ADRs, architecture, design/a11y, API matrices, legal/safety, security, ops & IG playbooks |

---

## Quickstart & Scripts

Requires **Node.js `>=20`** (CI runs Node 22).

```bash
npm install
npm run typecheck                       # shared, api, render-worker, web
npm test                                # Vitest suite for @meme/shared and @meme/api
npm run build                           # builds @meme/shared then @meme/web
npm run dev:web                         # start @meme/web Vite dev server (alias: npm run dev)
npm run dev:api                         # start @meme/api via wrangler dev
```

Operational & verification scripts:

```bash
node scripts/check-bundle-size.mjs                    # verify JS (<=250 KB) & CSS (<=35 KB) gzip budgets
node scripts/smoke-test.mjs https://meme.humza.website # run live production smoke checks
node scripts/generate-sbom.mjs                        # generate dependency SBOM
npm run rotate:cloudflare-deploy-token -- --dry-run   # preview Cloudflare deploy token rotation
```

### Running Additional Test Suites

- **`@humza/meme-mcp` stdio proxy:**
  ```bash
  npm --workspace @humza/meme-mcp test
  ```
- **Node CLI, SBOM & offline PWA tests:**
  ```bash
  node --test packages/cli/meme-cli.test.mjs packages/cli/generate-sbom.test.mjs packages/cli/offline-pwa.test.mjs
  ```
- **Python 3.11 SDK tests:** `packages/sdk-python` contains a hyphen, so import `humza_meme` via `PYTHONPATH` (not a dotted module path):
  - **POSIX:** `PYTHONPATH=packages/sdk-python python3.11 -m unittest discover -s packages/sdk-python`
  - **Windows PowerShell 5.1:**
    ```powershell
    $env:PYTHONPATH = "packages/sdk-python"; py -3.11 -m unittest discover -s packages/sdk-python
    ```

### Windows PowerShell 5.1 Note

This repo is developed on Windows PowerShell 5.1. Do **not** use `&&` or `||` command chaining — use `;` and check `$LASTEXITCODE` (for example: `npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test }`), and prefer PowerShell cmdlets over POSIX utilities (`grep`, `head`, `tail`, `rm -rf`).

---

## Live Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /` | Web editor SPA (anonymous creation, watermark-free export) |
| `GET /api/v1/health` · `/api/v1/ready` | Liveness and binding health (`d1`, `r2`, `assets`) |
| `GET /api/v1/stats` | Live counts (`templates: 58`, `mcpTools: 19`, `defaultAiSpendCapUsd: 0`) |
| `GET /api/v1/templates` · `/api/v1/templates/:id` | Searchable catalogue of 58 original/CC0 templates |
| `POST /api/v1/memes` · `/api/v1/memes/validate` | Validate and persist `MemeDocument` JSON |
| `GET /api/v1/memes` · `/api/v1/memes/:slug` · `DELETE` | List, fetch, or delete saved memes |
| `POST /api/v1/posts` · `/api/v1/posts/render` | One-call server-rendered post pipeline (`@resvg/resvg-wasm`) |
| `POST /api/v1/captions/check` · `/captions/generate-lore` | `$0` deterministic lore-drop captions & safety check |
| `POST /api/v1/ai/estimate` · `/api/v1/ai/generate` | Cost estimation & `$0`-capped AI gate (`402 approval_required`) |
| `POST /api/v1/ig/dry-run` | `@unsolicited.lore.drops` preflight & checklist |
| `GET /api/v1/mcp/tools` · `POST /api/v1/mcp` | JSON-RPC 2.0 MCP server (**19 live tools**) |
| `GET /api/v1/openapi.json` · `/api/v1/oembed` | OpenAPI 3.1 schema and oEmbed endpoint |
| `GET /m/:slug` · `/cdn/*` | SSR Open Graph share pages & R2-backed media CDN |
| `GET /llms.txt` · `/robots.txt` · `/sitemap.xml` | Agent discovery and crawler metadata |
| `GET /api-docs.html` · `/status.html` · `/accessibility.html` | Static API docs, status definitions, and WCAG 2.2 AA statement |

Using `@humza/meme-mcp` over stdio:

```bash
MEME_API_BASE_URL=https://meme.humza.website node packages/mcp/bin/meme-mcp.mjs
```

Set `MEME_API_KEY` only when calling authenticated write tools (never commit or log `meme_*` keys).

---

## Deploying

Production deploys via GitHub Actions (`.github/workflows/deploy.yml`) with rollback via `.github/workflows/rollback.yml`, CI via `.github/workflows/ci.yml`, and supply-chain/security checks via `.github/workflows/security.yml`. See [`docs/ops/CLOUDFLARE_DEPLOY_RUNBOOK.md`](docs/ops/CLOUDFLARE_DEPLOY_RUNBOOK.md) for Wrangler setup, D1 migrations, and secret rotation.

---

## Core Guardrails

- **Original/CC0/licensed/BYO assets only** — no ripped franchise stills, copyrighted audio, or watermarked stock.
- **Anonymous & watermark-free** — free client-side Canvas export with zero forced signup.
- **`$0` default AI spend cap** — paid AI calls require `estimate_ai_cost` and explicit approval before spend.
- **`@unsolicited.lore.drops` scope** — automated captions/queues are limited strictly to `@unsolicited.lore.drops` and must pass the no-personal-names validator (`checkCaptionSafety`). No DMs, follows/unfollows, ad spend, or cross-posting. Primary posting route is Agent-via-MCP + Buffer connector ([ADR-002](docs/adr/ADR-002-IG-POSTING-ROUTE.md)).
- **No secrets anywhere** — never commit, log, or paste API keys (`meme_*`), Cloudflare tokens, OAuth secrets, or Meta credentials.

---

## Documentation

- **Roadmap & History:** [Master Roadmap M0–M6 & Swarm Log](docs/roadmap/SWARM_ROADMAP_M0_M6.md) · [Changelog](CHANGELOG.md) · [Agent Operating Manual (`AGENTS.md`)](AGENTS.md)
- **Product & Decisions:** [PRD v0.1](docs/product/PRD.md) · [Decision Log](docs/adr/0000-decision-log.md) · [ADR-001: Auth & MFA](docs/adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md) · [ADR-002: IG Posting Route](docs/adr/ADR-002-IG-POSTING-ROUTE.md)
- **API & Developers:** [REST API v1 Matrix](docs/developers/REST_API_V1_MATRIX.md) · [API & Error Catalogue](docs/developers/API_AND_ERROR_CATALOGUE.md) · [API Launch Checklist](docs/ops/API_LAUNCH_CHECKLIST.md) · [Postman/Insomnia/Bruno](docs/developers/POSTMAN_INSOMNIA_BRUNO.md)
- **Quality & Ops:** [Performance & Bundle Budgets](docs/ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md) · [WCAG 2.2 AA Audit](docs/design/WCAG_2_2_AA_AUDIT.md) · [SEO & Search Console Setup](docs/ops/SEO_SEARCH_CONSOLE_SETUP.md) · [Definition of Done](docs/ops/DEFINITION_OF_DONE.md) · [Help & Launch Runbook](docs/ops/HELP_AND_LAUNCH_RUNBOOK.md) · [IG Launch Playbook](docs/ig/ACCOUNT_SETUP_AND_LAUNCH_PLAYBOOK.md)
- **Security & Legal:** [Security Policy](SECURITY.md) · [Supply Chain & Pentest](docs/security/SUPPLY_CHAIN_AND_PENTEST.md) · [Safety & Transparency](docs/legal/SAFETY_AND_TRANSPARENCY.md) · [IP, Asset & Safety Policy](docs/policies/ASSET_AND_SAFETY_POLICY.md) · [Copyright, Privacy & AI Policy](docs/legal/COPYRIGHT_PRIVACY_AND_AI_POLICY.md)
