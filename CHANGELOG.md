# Changelog

All notable changes to `meme.humza.website` (`Hum2a/meme`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).  
All npm workspace packages remain at version **`0.1.0`**; post-skeleton milestone work is tracked under `[Unreleased]` until an explicit version bump is approved.

## [Unreleased]

### Added
- **Master Roadmap & Docs (`slice-j`, PRJ-5283..5286, 5288..5289, 5298):**
  - Added [`docs/roadmap/SWARM_ROADMAP_M0_M6.md`](docs/roadmap/SWARM_ROADMAP_M0_M6.md) covering M0–M6 milestones, pre-launch gates, and the Week 0–6 swarm delivery log across slices A–K.
  - Added this `CHANGELOG.md` and refreshed [`README.md`](README.md) with single-Worker deployment details, full workspace layout (including `packages/mcp` `@humza/meme-mcp`), live endpoints, Python 3.11 SDK & Windows PowerShell 5.1 notes, and core guardrails.
- **Performance, Accessibility, i18n, SEO & Growth (`slice-i`, `cd10e49`):**
  - Added performance & bundle budget suite (`apps/web/src/lib/perf-bundle-suite.ts`, `docs/ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md`) with measured Vite 8 baseline (`181.73 KB` JS gzip, `13.62 KB` CSS gzip).
  - Added WCAG 2.2 AA & mobile ergonomics suite (`apps/web/src/lib/a11y-mobile-suite.ts`), audit (`docs/design/WCAG_2_2_AA_AUDIT.md`), and public statement page (`apps/web/public/accessibility.html`).
  - Added tier-1 i18n & grapheme wrapping (`packages/shared/src/i18n-multilingual.ts`).
  - Added SEO engine, sitemap/image/locale bundles, and hreflang helpers (`packages/shared/src/seo-engine.ts`, `docs/ops/SEO_SEARCH_CONSOLE_SETUP.md`).
  - Added growth/SLO/Sentry suite (`apps/api/src/lib/growth-slo-suite.ts`) and 4 tutorial scripts (`docs/help/VIDEO_TUTORIAL_SCRIPTS.md`).
- **Security, Auth/MFA, Compliance & Supply Chain (`slice-h`, `9de3fcd`):**
  - Added [`docs/adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md`](docs/adr/ADR-001-ACCOUNT-AND-AUTH-MODEL.md) (secure SDLC review triggers, anonymous-vs-cloud boundary, admin MFA/OIDC target, OAuth linking invariants).
  - Added upload quarantine & signed R2 URL library (`apps/api/src/lib/upload-pipeline-security.ts`), edge abuse defence & Turnstile readiness (`apps/api/src/lib/edge-abuse-defence.ts`), transparency report generator (`apps/api/src/lib/transparency-report.ts`), and compliance register (`packages/shared/src/compliance-register.ts`).
  - Added SBOM generator (`scripts/generate-sbom.mjs`, `packages/cli/generate-sbom.test.mjs`) and `.github/workflows/security.yml`.
  - Added legal & security docs: `docs/legal/COPYRIGHT_PRIVACY_AND_AI_POLICY.md`, `docs/legal/SAFETY_AND_TRANSPARENCY.md`, and `docs/security/SUPPLY_CHAIN_AND_PENTEST.md`.
- **Social Hub, Remix Graph, Admin Ops & Search/CRDT (`slice-g`, `e9f3c44`):**
  - Added OAuth/PKCE social auth flows (`apps/api/src/lib/social-auth-flows.ts`), admin ops / fail-closed CSAM escalation / copyright workflows (`apps/api/src/lib/social-admin-ops.ts`), profiles & collections (`packages/shared/src/social-hub.ts`), remix chain & QR SVG (`packages/shared/src/social-remix-share.ts`), and search/CRDT collaboration (`packages/shared/src/social-collab-search.ts`).
- **AI Captioning, Image Gen Specs & Evals (`slice-e`, `f399e1a`):**
  - Added deterministic AI suggester & anti-cringe scorer (`packages/shared/src/ai-suggester.ts`), image gen contracts (`packages/shared/src/ai-image-gen.ts`), image utils (`packages/shared/src/ai-image-utils.ts`), provider adapters (`apps/api/src/lib/ai-provider-adapters.ts`), and golden evals / async jobs / unit-economics helpers (`apps/api/src/lib/ai-evals-and-jobs.ts`), all honoring `DEFAULT_AI_SPEND_CAP_USD = 0`.
- **REST API v1, `@humza/meme-mcp` & Developer Platform (`slice-f`, `a738de0`):**
  - Added zero-dependency stdio MCP JSON-RPC 2.0 proxy package `packages/mcp` (`@humza/meme-mcp`, bin `meme-mcp`).
  - Added REST v1 contract helpers & matrix (`apps/api/src/lib/rest-v1-spec.ts`, `docs/developers/REST_API_V1_MATRIX.md`), bot adapters (`apps/api/src/lib/bot-adapters.ts`), Projects CNT bridge (`apps/api/src/lib/projects-bridge.ts`), interactive `SandboxPlayground.tsx`, `api-docs.html`, `status.html`, `docs/developers/POSTMAN_INSOMNIA_BRUNO.md`, and `docs/ops/API_LAUNCH_CHECKLIST.md`.
- **Design System, Media Sources & `@unsolicited.lore.drops` Pipeline (`slice-c`, `slice-d`, `slice-k`, `f4225e6`):**
  - Added design tokens (`apps/web/src/lib/design-system-tokens.ts`), `docs/design/DESIGN_SYSTEM_PROCESS.md`, `MascotAndStage.tsx`, and media source helpers (`apps/web/src/lib/media-sources.ts`).
  - Added IG queue intake/retry/DLQ (`apps/api/src/lib/ig-queue-intake.ts`), [`docs/adr/ADR-002-IG-POSTING-ROUTE.md`](docs/adr/ADR-002-IG-POSTING-ROUTE.md) (`BufferAgentMcpDriver` primary, env-gated `MetaGraphContainerDriver` dry-run only), `InstagramPipelinePanel.tsx`, `IgLinkInBioPage.tsx`, `apps/web/public/ig-avatar.svg`, and `docs/ig/ACCOUNT_SETUP_AND_LAUNCH_PLAYBOOK.md`.
- **Server-Rendered Viral News & Portrait Templates (PRs #7–#10):**
  - Added one-call `create_post` and non-persisting `render_meme` MCP tools (`@resvg/resvg-wasm` + Anton OFL autofit), expanding live MCP tools from **17** to **19** (`apps/api/src/index.ts`).
  - Added pretty server-rendered portrait formats: `viral-news`, `approve-reject`, `two-buttons`, `breaking-news`, `classic-macro`, `hot-take-banner`, `side-by-side`, and `youtube-thumbnail`.
  - Catalogue expanded to **58** original/CC0 templates across `packages/shared/src/templates*.ts`.
- **SDKs, CLI & Operational Scripts:**
  - Added TypeScript SDK (`packages/sdk`), zero-dependency Python stdlib SDK (`packages/sdk-python/humza_meme.py`), zero-dependency Node CLI (`packages/cli/meme-cli.mjs`), `scripts/check-bundle-size.mjs`, `scripts/smoke-test.mjs`, and `scripts/rotate-cloudflare-deploy-token.mjs`.

### Changed
- Upgraded dev toolchain via Dependabot PRs #3–#6: TypeScript `7.1.2`, Vite `8.4.6`, Vitest `5.1.2`, and `@cloudflare/workers-types` `5.20261223.1`.
- Adopted single Cloudflare Worker hosting (`meme` on `https://meme.humza.website`), serving `apps/web/dist` Static Assets alongside `/api/v1/*`, `/cdn/*`, and `/m/:slug` (`d0ac043`, `0883227`).

### Fixed
- Accepted verbatim BiasLens `MemeBrief` object shapes for `risk`/`scores` in `create_post` (PR #8, `d6a0775`, `147fcae`).
- Fixed viral tag overlap above headline blocks and thumbnail gradient panel contrast (PR #9, `563bd51`).
- Excluded WASM test stub from Worker `tsc --noEmit` typecheck (`ed7e324`).

### Security
- Enforced `$0` default AI spend cap (`402 approval_required` for paid calls) and `@unsolicited.lore.drops` no-personal-names caption guardrail across web, REST, MCP, and queue intake.
- Enforced fail-closed CSAM hash-check quarantine until a licensed provider is onboarded (`PRJ-5028`) and isolated Meta publishing tokens out of the Worker via `BufferAgentMcpDriver` (`ADR-002`).
- Added security response headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`), salted PBKDF2-SHA256 passwords, SHA-256 hashed API keys, and SBOM/security CI workflow.

## [0.1.0] - 2026-12-27

### Added
- Initial `meme.humza.website` MVP skeleton (`96a547e`, epic `PRJ-4169`): React 19 + Vite + Tailwind v4 SPA (`apps/web`), Hono Cloudflare Worker API (`apps/api`), Queue consumer stub (`apps/render-worker`), shared Zod schemas and starter templates (`packages/shared`), PRD v0.1, Decision Log (`docs/adr/0000-decision-log.md`), and IP/Asset/Safety Policy (`docs/policies/ASSET_AND_SAFETY_POLICY.md`).
- Followed on `2026-12-28` by live single-Worker deployment (`0883227`), D1 `meme-db` email/password auth and API keys (`e5133aa`), R2 `meme-media` uploads, `/m/:slug` OG previews, OpenAPI 3.1, `/llms.txt`, GitHub Actions CI, and milestone expansions noted in git history (`v0.4`–`v0.6`, 12 → 20 templates) while keeping package versions at `0.1.0`.
