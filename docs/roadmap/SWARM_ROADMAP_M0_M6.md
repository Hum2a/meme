# Master Roadmap (M0–M6) & Weekly Swarm Delivery Log

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Slice:** `slice-j`  
> **Tickets:** PRJ-5283, PRJ-5284, PRJ-5285, PRJ-5286, PRJ-5288, PRJ-5289  
> **Live Service:** `https://meme.humza.website` · **Repo:** `Hum2a/meme` (public)  
> **Architecture:** Single Cloudflare Worker (`meme`, `apps/api/wrangler.jsonc`) serving Static Assets (`apps/web/dist`), Hono REST/MCP API (`/api/v1/*`), R2 CDN (`/cdn/*`), SSR OG share pages (`/m/:slug`), D1 (`meme-db`), and R2 (`meme-media`).

---

## 1. Platform Baseline & Non-Negotiable Guardrails

| Dimension | Verified Current State | Source of Truth |
| --- | --- | --- |
| Live origin | `https://meme.humza.website` (single Cloudflare Worker `meme`) | `apps/api/wrangler.jsonc` |
| Template catalogue | **58** original / CC0 templates (`24` core + `12` pack-2 + `5` pack-3 + `5` pack-4 + `8` pack-5 + `4` emoji-sequence) | `packages/shared/src/templates*.ts`, `apps/api/src/api.test.ts` |
| MCP tool surface | **19** live JSON-RPC 2.0 tools on `POST /api/v1/mcp` (**17** core tools + server-rendered `create_post` and `render_meme` from PR #7 / #10) | `apps/api/src/index.ts`, `packages/mcp/bin/meme-mcp.mjs` |
| Workspace versions | All npm workspace packages held at **`0.1.0`** (`Unreleased` changes tracked in `CHANGELOG.md`) | Root & workspace `package.json` |
| AI spend policy | **`$0` default cap** (`DEFAULT_AI_SPEND_CAP_USD = 0`); paid generation returns HTTP `402 approval_required` unless estimated and explicitly approved | `packages/shared/src/policy.ts` |
| Instagram scope | **`@unsolicited.lore.drops` only**; mandatory no-personal-names validator (`checkCaptionSafety`); Agent-via-MCP + Buffer connector adopted as primary route (ADR-002) | `docs/adr/ADR-002-IG-POSTING-ROUTE.md`, `packages/shared/src/policy.ts` |
| Auth & secrets | Salted PBKDF2-SHA256 sessions, SHA-256 hashed `meme_*` API keys, zero secrets in git/docs/logs, SBOM + security workflow | `docs/adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md`, `.github/workflows/security.yml` |
| Bundle baseline | JS `181.73 KB` gzip (`<= 250 KB`), CSS `13.62 KB` gzip (`<= 35 KB`) | `scripts/check-bundle-size.mjs`, `docs/ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md` |

> [!NOTE]
> Older snapshots (for example `docs/ops/HELP_AND_LAUNCH_RUNBOOK.md`) reference **52** templates and **17** MCP tools. The live codebase at `cd10e49` verifies **58** templates and **19** MCP tools via `GET /api/v1/stats` and automated contract tests (`apps/api/src/api.test.ts`, `apps/api/src/contracts.test.ts`, `apps/api/src/guest-tiers.test.ts`, `apps/api/src/mcp-growth.test.ts`).

---

## 2. Master Milestone Overview (M0–M6)

```mermaid
flowchart LR
  M0["M0: Foundation & Single-Worker MVP (Slices A-B)"] --> M1["M1: Design, Media & Templates (Slices C-D)"]
  M1 --> M2["M2: AI & Guardrails (Slice E)"]
  M2 --> M3["M3: Agent, REST v1 & MCP (Slice F)"]
  M3 --> M4["M4: Social, Remix & IG Pipeline (Slices G, K)"]
  M4 --> M5["M5: Security, Compliance & Legal (Slice H)"]
  M5 --> M6["M6: Perf, A11y, i18n, SEO & Launch (Slices I-J)"]
```

| Milestone | Tickets | Primary Slices | Status | Core Deliverables | Exit Gate |
| --- | --- | --- | --- | --- | --- |
| **M0 — Foundation & Live MVP** | PRJ-4169..4339, PRJ-5283 | A, B | **Shipped** | PRD v0.1, ADRs (`0000-decision-log.md`), `MemeDocument` Zod schema, single Cloudflare Worker deploy on `meme.humza.website`, D1 `meme-db`, R2 `meme-media`, email/password auth, scoped `meme_*` API keys, anonymous Canvas export, CI/CD + rollback workflows | `GET /api/v1/health` reports `d1`, `r2`, `assets` healthy; live smoke test passes |
| **M1 — Design System, Media & Template Catalogue** | Slices C–D, PRJ-5284 | C, D | **Shipped** | Design tokens, mascot & stage components (`MascotAndStage.tsx`), media source pickers (`media-sources.ts`), **58** original/CC0 templates incl. server-rendered portrait formats (`@resvg/resvg-wasm` + Anton autofit), `DESIGN_SYSTEM_PROCESS.md` | `apps/web/tests/design-system-tokens.test.ts` green; 58 templates returned by `GET /api/v1/templates` |
| **M2 — Deterministic & Gated AI Stack** | PRJ-4621..4769, PRJ-5285 | E | **Shipped** *(paid providers gated off at `$0`)* | Deterministic caption writer & anti-cringe scorer (`ai-suggester.ts`), image gen specs & utilities, provider adapters (`ai-provider-adapters.ts`), safety screening, golden evals, unit-economics dashboard, strict `$0` cap enforcement (`402 approval_required`) | Zero paid calls executed without `estimate_ai_cost` + explicit approval; eval suite passes |
| **M3 — REST v1, `@humza/meme-mcp` & Developer Platform** | PRJ-4770..4869, PRJ-5286 | F | **Shipped** | REST v1 capability matrix & envelope/quota/ETag/job contracts (`rest-v1-spec.ts`), zero-dependency stdio MCP proxy (`packages/mcp` `@humza/meme-mcp`), **19** live MCP tools (17 core + `create_post` / `render_meme`), bot adapters, Projects bridge, interactive `SandboxPlayground`, `api-docs.html`, `status.html`, Postman/Insomnia/Bruno guide, `API_LAUNCH_CHECKLIST.md` | Contract tests pass for all 19 MCP tools; `packages/mcp/meme-mcp.test.mjs` and Python 3.11 SDK tests pass |
| **M4 — Social Hub, Remix Graph & IG Pipeline** | PRJ-4870..4984, PRJ-5305..5343, PRJ-5288 | G, K | **Shipped (code/policy)** *(Meta live publish gated on `PRJ-5305`)* | Social auth / OAuth / PKCE helpers, profiles & collections, remix chain & QR SVG, D1-ready admin ops / CSAM escalation / copyright helpers, search & CRDT collab, IG queue intake / retry / DLQ (`ig-queue-intake.ts`), ADR-002 (`buffer-agent-mcp` primary driver), `InstagramPipelinePanel.tsx`, `IgLinkInBioPage.tsx`, `ig-avatar.svg`, IG launch playbook | Queue strictly scoped to `@unsolicited.lore.drops` + `checkCaptionSafety`; zero Meta tokens in Worker |
| **M5 — Security, Abuse Defence, Compliance & Supply Chain** | PRJ-4985..5075, PRJ-5289 | H | **Shipped (code/docs)** *(external feeds/counsel pending)* | ADR-001 (account/auth/MFA/secure SDLC), upload quarantine & signed R2 URLs, edge abuse defence / Turnstile readiness, transparency report generator, compliance register, `COPYRIGHT_PRIVACY_AND_AI_POLICY.md`, `SAFETY_AND_TRANSPARENCY.md`, `SUPPLY_CHAIN_AND_PENTEST.md`, `scripts/generate-sbom.mjs`, `.github/workflows/security.yml` | Security workflow green; zero committed secrets; CSAM provider fails closed until onboarded |
| **M6 — Performance, A11y, i18n, SEO & Launch Readiness** | PRJ-5076..5298 | I, J | **Shipped (code/docs)** *(Search Console & beta cohort next)* | Perf/bundle suite (`PERFORMANCE_AND_BUNDLE_BUDGETS.md`), WCAG 2.2 AA audit & mobile ergonomics (`WCAG_2_2_AA_AUDIT.md`, `accessibility.html`), tier-1 i18n & grapheme wrap (`en`, `es`, `pt-BR`, `hi`, `id`, `ar`, `ur`), SEO engine / sitemaps / hreflang (`SEO_SEARCH_CONSOLE_SETUP.md`), viral/SLO/Sentry helpers, video tutorial scripts, master roadmap (`SWARM_ROADMAP_M0_M6.md`), `CHANGELOG.md`, updated `README.md` | Bundle budget script passes; `npm run typecheck`, `npm test`, `npm run build` green; Search Console DNS TXT ready |

### Explicit Pre-Launch / External-Dependency Gates (Honest Status)
These items are intentionally **not** represented as live until configured or signed off externally:
1. **Licensed CSAM hash-matching feed (PhotoDNA / IWF) & NCMEC ESP registration** (`PRJ-5027`, `PRJ-5028`): code fails closed (`quarantined`) until an approved provider is onboarded.
2. **D1-backed moderation queue & human moderator staffing** (`PRJ-5029`, `PRJ-5032`): triage primitives exist in-memory; persistent D1 queue wiring is queued for post-beta hardening.
3. **OAuth client credentials & Turnstile site/secret keys** (`ADR-001`): flow helpers and fail-closed guards exist; runtime provider secrets are not yet enabled in production.
4. **Paid AI providers** (`$0` default cap): provider adapters and cost gating are implemented; live spend remains disabled until explicit per-call approval.
5. **Direct Meta Graph API publishing** (`ADR-002`, `PRJ-5305`): optional env-gated `MetaGraphContainerDriver` stays in `dry_run` mode; primary posting route is Agent-via-MCP + Buffer connector.
6. **Legal counsel review**: `docs/legal/SAFETY_AND_TRANSPARENCY.md` and `docs/legal/COPYRIGHT_PRIVACY_AND_AI_POLICY.md` are operational drafts awaiting UK legal counsel review prior to public legal reliance.

---

## 3. Detailed Weekly Swarm Delivery Log (Week 0–6)

> Note: Commit activity in `Hum2a/meme` executed across compressed parallel swarm sprints (`2026-12-27`–`2026-12-29`, 78 commits to `cd10e49`). Weeks 0–6 below map the logical **M0–M6** delivery cadence onto verified repo slices, commits, and artifacts.

### Week 0 — Kickoff, Architecture Lock & Live Single-Worker MVP (M0 · Slices A–B)
- **Tickets:** `PRJ-4169`–`PRJ-4339`, `PRJ-5283`
- **Grounded commits:** `96a547e` (`2026-12-27`), `d0ac043`, `501162b`, `0883227`, `e5133aa`, `de95eff`, `e43b629`, `866e435` (`2026-12-28`)
- **Delivered:**
  - Product vision, PRD v0.1, personas, asset & safety policy (`docs/product/PRD.md`, `docs/policies/ASSET_AND_SAFETY_POLICY.md`).
  - Decision log locking single Cloudflare Worker, npm workspaces, React 19 + Vite SPA, Hono API, D1 + Drizzle, R2, `$0` AI cap, and `@unsolicited.lore.drops` dry-run route (`docs/adr/0000-decision-log.md`).
  - Live deployment of `meme` Worker to `https://meme.humza.website` with D1 (`meme-db`), R2 (`meme-media`), PBKDF2-SHA256 auth, SHA-256 `meme_*` API keys, `/api/v1/openapi.json`, `/llms.txt`, `/m/:slug` OG cards, GitHub Actions CI/CD, and initial 8 → 20 templates.
- **Verification:** `smoke-test.mjs` against `https://meme.humza.website`; CI workflow green.

### Week 1 — Design System, Media Sources & Template Expansion (M1 · Slices C–D + PRs #3–#10)
- **Tickets:** `PRJ-5284` + Slices C & D + Dependabot PRs #3–#6 + Viral News PRs #7–#10
- **Grounded commits:** `f4225e6` (`slice-c`, `slice-d`), `7f640fe` (TS 7.1.2), `5ee7de4` (Vite 8.4.6), `f6011dd` (Vitest 5.1.2), `db0c867` (`@cloudflare/workers-types`), `975702d` / `41d2fca` (`create_post` viral-news pipeline), `d6a0775` / `147fcae` / `7d452df` (BiasLens brief shape), `563bd51` / `8400d9d` (viral tag overlap fix), `9201b8b` / `3fba7eb` (pretty server-rendered templates)
- **Delivered:**
  - Design token system (`apps/web/src/lib/design-system-tokens.ts`), `docs/design/DESIGN_SYSTEM_PROCESS.md`, `MascotAndStage.tsx`.
  - Media source connectors & tests (`apps/web/src/lib/media-sources.ts`).
  - Server-side `@resvg/resvg-wasm` rendering with Anton OFL font autofit (`docs/licenses/Anton-OFL.txt`) and portrait formats (`viral-news`, `approve-reject`, `two-buttons`, `breaking-news`, `classic-macro`, `hot-take-banner`, `side-by-side`, `youtube-thumbnail`).
  - Catalogue expanded to **58** original/CC0 templates.
- **Verification:** `design-system-tokens.test.ts`, `media-sources.test.ts`, `create-post.test.ts`, `viral-news.test.ts`, `templates-pack-5.test.ts`.

### Week 2 — AI Captioning, Image Gen Specs & `$0` Spend Enforcement (M2 · Slice E)
- **Tickets:** `PRJ-5285` + Slice E
- **Grounded commit:** `f399e1a` (`2026-12-29`)
- **Delivered:**
  - Deterministic caption suggester & anti-cringe scorer (`packages/shared/src/ai-suggester.ts`).
  - AI image generation contracts & image utility helpers (`packages/shared/src/ai-image-gen.ts`, `ai-image-utils.ts`).
  - Provider adapter layer (`apps/api/src/lib/ai-provider-adapters.ts`).
  - Safety screening, golden evals, async job contracts & unit-economics dashboard (`apps/api/src/lib/ai-evals-and-jobs.ts`).
  - Preserved `DEFAULT_AI_SPEND_CAP_USD = 0` (`402 approval_required` gate).
- **Verification:** 5 test suites (`ai-suggester`, `ai-image-gen`, `ai-image-utils`, `ai-provider-adapters`, `ai-evals-and-jobs`).

### Week 3 — REST API v1, `@humza/meme-mcp`, Bot Adapters & Sandbox (M3 · Slice F)
- **Tickets:** `PRJ-4770`–`4784`, `PRJ-4805`, `PRJ-4807`, `PRJ-4827`–`4832`, `PRJ-4869`, `PRJ-5286`
- **Grounded commit:** `a738de0` (`2026-12-29`)
- **Delivered:**
  - REST v1 capability matrix (`docs/developers/REST_API_V1_MATRIX.md`), envelope/ETag/quota/async-job/diagnostics helpers (`apps/api/src/lib/rest-v1-spec.ts`).
  - Zero-dependency stdio MCP JSON-RPC 2.0 proxy (`packages/mcp`, published name `@humza/meme-mcp`, bin `meme-mcp`).
  - Bot adapters (`apps/api/src/lib/bot-adapters.ts`), Projects CNT bridge (`apps/api/src/lib/projects-bridge.ts`), interactive `SandboxPlayground.tsx`.
  - Static developer portals: `apps/web/public/api-docs.html`, `apps/web/public/status.html`.
  - Docs: `docs/developers/POSTMAN_INSOMNIA_BRUNO.md`, `docs/ops/API_LAUNCH_CHECKLIST.md`.
  - Confirmed **19** live MCP tools (17 core + `create_post` and `render_meme`).
- **Verification:** `rest-v1-spec.test.ts`, `bot-adapters.test.ts`, `projects-bridge.test.ts`, `sandbox-playground.test.ts`, `packages/mcp/meme-mcp.test.mjs`, `packages/cli/meme-cli.test.mjs`, Python 3.11 SDK `unittest`.

### Week 4 — Social Hub, Remix Chain, Admin Ops & `@unsolicited.lore.drops` Pipeline (M4 · Slices G & K)
- **Tickets:** `PRJ-5288`, `PRJ-5342`, `PRJ-5343` + Slices G & K
- **Grounded commits:** `f4225e6` (`slice-k`), `e9f3c44` (`slice-g`) (`2026-12-29`)
- **Delivered:**
  - **Slice G:** OAuth/PKCE social auth flows (`social-auth-flows.ts`), profiles & collections (`social-hub.ts`), remix chain & QR SVG (`social-remix-share.ts`), search & CRDT collab (`social-collab-search.ts`), admin ops / CSAM escalation / copyright workflows (`social-admin-ops.ts`).
  - **Slice K:** IG queue intake / retry / DLQ (`apps/api/src/lib/ig-queue-intake.ts`), `docs/adr/ADR-002-IG-POSTING-ROUTE.md` (`BufferAgentMcpDriver` primary, env-gated `MetaGraphContainerDriver` dry-run only), `InstagramPipelinePanel.tsx`, `IgLinkInBioPage.tsx`, `apps/web/public/ig-avatar.svg`, `docs/ig/ACCOUNT_SETUP_AND_LAUNCH_PLAYBOOK.md`.
- **Verification:** `ig-queue-intake.test.ts`, `instagram-pipeline-panel.test.ts`, `ig-link-in-bio.test.ts`, `social-auth-flows.test.ts`, `social-admin-ops.test.ts`, `social-hub.test.ts`, `social-remix-share.test.ts`, `social-collab-search.test.ts`.

### Week 5 — Auth/MFA ADR-001, Upload Quarantine, Abuse Defence & Supply Chain (M5 · Slice H)
- **Tickets:** `PRJ-4985`–`5075`, `PRJ-5289`
- **Grounded commit:** `9de3fcd` (`2026-12-29`)
- **Delivered:**
  - `docs/adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md` (secure SDLC triggers, anonymous vs cloud-publish boundary, admin MFA/OIDC target, OAuth linking invariants).
  - Upload quarantine & signed R2 URL library (`apps/api/src/lib/upload-pipeline-security.ts`).
  - Edge abuse defence & Turnstile readiness (`apps/api/src/lib/edge-abuse-defence.ts`).
  - Transparency report generator (`apps/api/src/lib/transparency-report.ts`) & compliance register (`packages/shared/src/compliance-register.ts`).
  - Legal/safety/supply-chain docs: `docs/legal/COPYRIGHT_PRIVACY_AND_AI_POLICY.md`, `docs/legal/SAFETY_AND_TRANSPARENCY.md`, `docs/security/SUPPLY_CHAIN_AND_PENTEST.md`.
  - SBOM generator (`scripts/generate-sbom.mjs`, `packages/cli/generate-sbom.test.mjs`) and CI security workflow (`.github/workflows/security.yml`).
- **Verification:** `edge-abuse-defence.test.ts`, `upload-pipeline-security.test.ts`, `transparency-report.test.ts`, `compliance-register.test.ts`, `generate-sbom.test.mjs`.

### Week 6 — Perf Budgets, WCAG 2.2 AA, i18n, SEO, Docs & Release Prep (M6 · Slices I & J)
- **Tickets:** `PRJ-5081`–`5298` (`PRJ-5283..5286, 5288..5289, 5298`)
- **Grounded commits:** `cd10e49` (`slice-i`) + `slice-j` (`2026-12-29`)
- **Delivered:**
  - **Slice I:** Performance & bundle suite (`apps/web/src/lib/perf-bundle-suite.ts`, `docs/ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md`), WCAG 2.2 AA & mobile ergonomics (`apps/web/src/lib/a11y-mobile-suite.ts`, `docs/design/WCAG_2_2_AA_AUDIT.md`, `apps/web/public/accessibility.html`), tier-1 i18n & grapheme wrapping (`packages/shared/src/i18n-multilingual.ts`), SEO engine / sitemaps / hreflang (`packages/shared/src/seo-engine.ts`, `docs/ops/SEO_SEARCH_CONSOLE_SETUP.md`), growth/SLO/Sentry suite (`apps/api/src/lib/growth-slo-suite.ts`), `docs/help/VIDEO_TUTORIAL_SCRIPTS.md`.
  - **Slice J:** This master roadmap & delivery log (`docs/roadmap/SWARM_ROADMAP_M0_M6.md`), `CHANGELOG.md` (Keep-a-Changelog, keeping `0.1.0` / `Unreleased`), and refreshed `README.md` (`PRJ-5298`).
- **Verification:** `npm run typecheck`, `npm test`, `npm run build`, `node scripts/check-bundle-size.mjs`, `npm --workspace @humza/meme-mcp test`, `node --test packages/cli/meme-cli.test.mjs`, Python 3.11 SDK `unittest`.

---

## 4. Module Inventory & Slice Traceability

| Workspace | Count | Highlights |
| --- | ---: | --- |
| `apps/api/src/lib/*.ts` (non-test) | 53 | Auth, rate limiting, REST v1 spec, bot/Projects adapters, AI evals/providers, social/admin ops, IG queue intake, upload quarantine, edge abuse, transparency reports, growth/SLO |
| `packages/shared/src/*.ts` (non-test) | 65 | `MemeDocument` Zod schemas, **58** original/CC0 templates, caption/safety/`$0` policy engines, AI suggester/image specs, social/remix/CRDT, compliance register, i18n, SEO engine |
| `apps/web/src/components/*.tsx` | 27 | Canvas editor, template picker, `SandboxPlayground`, `MascotAndStage`, `InstagramPipelinePanel`, `IgLinkInBioPage` |
| `packages/mcp` (`@humza/meme-mcp`) | 1 bin | Zero-dependency stdio JSON-RPC 2.0 proxy for `https://meme.humza.website/api/v1/mcp` |
| `packages/sdk` & `packages/sdk-python` | 2 SDKs | TypeScript SDK (`src/index.ts`) and zero-dependency Python stdlib SDK (`humza_meme.py`) |
| `packages/cli` | 1 CLI | Zero-dependency Node CLI (`meme-cli.mjs`) + SBOM & offline PWA tests |

---

## 5. Next Post-M6 Priorities (Backlog)

1. Verify Google Search Console / Bing Webmaster DNS TXT & submit `/sitemap.xml` (`docs/ops/SEO_SEARCH_CONSOLE_SETUP.md`).
2. Complete soft-launch beta cohort (20 human creators + 5 AI agent builders calling `POST /api/v1/mcp`).
3. Persist moderation/triage queues and transparency reports in D1 (moving off in-memory stores).
4. Wire live OAuth providers + Turnstile keys + optional admin MFA (`ADR-001`) when credentials are provisioned.
5. Complete `PRJ-5305` security review before any move from `BufferAgentMcpDriver` to live Meta Graph API publishing (`ADR-002`).
6. Onboard licensed CSAM hash-matching provider (PhotoDNA / IWF) and complete UK legal counsel review of `docs/legal/*`.
7. Align historical docs (`HELP_AND_LAUNCH_RUNBOOK.md`, `VIDEO_TUTORIAL_SCRIPTS.md`) from `52` templates / `17` MCP tools to `58` / `19`.

---

## 6. Related Docs

- [README.md](../../README.md) · [CHANGELOG.md](../../CHANGELOG.md) · [AGENTS.md](../../AGENTS.md)
- [PRD v0.1](../product/PRD.md) · [Roadmap, Metrics & Brand](../product/ROADMAP_METRICS_AND_BRAND.md)
- [Decision Log](../adr/0000-decision-log.md) · [ADR-001: Auth & MFA](../adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md) · [ADR-002: IG Posting Route](../adr/ADR-002-IG-POSTING-ROUTE.md)
- [REST API v1 Matrix](../developers/REST_API_V1_MATRIX.md) · [API Launch Checklist](../ops/API_LAUNCH_CHECKLIST.md)
- [Performance & Bundle Budgets](../ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md) · [WCAG 2.2 AA Audit](../design/WCAG_2_2_AA_AUDIT.md)
- [Supply Chain & Pentest](../security/SUPPLY_CHAIN_AND_PENTEST.md) · [Safety & Transparency](../legal/SAFETY_AND_TRANSPARENCY.md)
- [Definition of Done](../ops/DEFINITION_OF_DONE.md) · [Cloudflare Deploy Runbook](../ops/CLOUDFLARE_DEPLOY_RUNBOOK.md)
