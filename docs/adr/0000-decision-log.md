# Architecture & Stack Decisions Log (ADRs)

> **Tickets:** PRJ-4290 through PRJ-4317 · **Status:** Proposed Defaults (Active for Skeleton)

All decisions below follow the recommended defaults from the Projects epic ([PRJ-4169](https://projects.humza.website/issues/PRJ-4169)) so parallel implementation can proceed cleanly. Humza can override any numbered item.

| # | Ticket | Decision | Chosen Default | Alternatives Considered | Status |
|---|---|---|---|---|---|
| 1 | PRJ-4290 | Frontend framework | **React 19 + Vite + TypeScript SPA** on Cloudflare Pages (code-split editor) | Next.js (OpenNext), Astro islands | Adopted |
| 2 | PRJ-4291 | API runtime | **Cloudflare Workers + Hono** | Pages Functions, separate Node service | Adopted |
| 3 | PRJ-4292 | Language & types | **TypeScript strict** across web, API, worker, shared | JS / mixed | Adopted |
| 4 | PRJ-4293 | Primary database | **Cloudflare D1 (SQLite at edge)** | Neon Postgres, Turso | Adopted |
| 5 | PRJ-4294 | ORM / query layer | **Drizzle ORM** | Kysely, raw SQL | Adopted |
| 6 | PRJ-4295 | Object storage | **Cloudflare R2** (zero egress) | Workers KV, S3 | Adopted |
| 7 | PRJ-4296 | Cache / config | **Workers KV** + Cache API for public templates | D1-only | Adopted |
| 8 | PRJ-4297 | Async jobs | **Cloudflare Queues** (server render, IG queue) | Durable Object alarms, cron polling | Adopted |
| 9 | PRJ-4299 | Rendering engine | **Client HTML5 Canvas** for instant anonymous export; **server Worker render** (planned) | Headless browser only | Adopted |
| 10 | PRJ-4301 | Auth architecture | **Better Auth** (magic link + OAuth) + scoped API keys for agents | Clerk, API-key-only | Adopted |
| 11 | PRJ-4302 | Validation & contracts | **Zod** shared schemas in `packages/shared` (+ OpenAPI generation) | Manual TS interfaces | Adopted |
| 12 | PRJ-4303 | Styling / UI system | **Tailwind CSS v4 + Radix/shadcn-style components + ReactBits accents + `@hum2a/playground` slot** | CSS modules, heavy UI kit | Adopted |
| 13 | PRJ-4304 | Editor state | **Zustand** (with undo/redo history planned) | Redux Toolkit, Context-only | Adopted |
| 14 | PRJ-4305 | Package manager / monorepo | **npm workspaces** locally (matches installed Node 26/npm; pnpm/Turborepo compatible) | Nx, separate repos | Adopted (see note) |
| 15 | PRJ-4308 | Test / lint toolchain | **Vitest** for unit/contract tests + TypeScript `tsc --noEmit` | Jest | Adopted |
| 16 | PRJ-4309 | Domain / DNS | `meme.humza.website` (Pages), `api.meme.humza.website` (Worker), `cdn.meme.humza.website` (R2 custom domain) | Single-origin subpath proxy | Pending DNS |
| 17 | PRJ-4311 | Environments | `local` (Vite + Miniflare/Wrangler), `preview` (PR), `staging`, `production` | Prod-only | Adopted |
| 18 | PRJ-4317 | API versioning | **`/api/v1` prefix**, additive changes only in v1, independent `schemaVersion` on `MemeDocument` | Header versioning, unversioned | Adopted |

> **Note on #14:** `pnpm` is not currently installed on this Windows host, while `node v26.11.0` and `npm` are installed. Workspaces are configured using standard `package.json` `"workspaces": ["apps/*", "packages/*"]` so both `npm install` and `pnpm` (if installed later) work seamlessly.

## Open Questions for Humza (Batched)

1. **GitHub repo creation:** Create `Hum2a/meme` now (private or public)? *(Default: public repo once initial skeleton is verified, or private until launch — awaiting confirmation.)*
2. **Cloudflare provisioning:** Confirm Cloudflare account/zone access for `meme.humza.website`, `api.meme.humza.website`, `cdn.meme.humza.website`, D1, R2, KV, and Queues. *(Default: keep Wrangler configs ready locally with `compatibility_date: 2026-12-27` and observability enabled.)*
3. **Package manager:** Keep `npm workspaces` or install `pnpm` + Turborepo? *(Default: `npm workspaces` for zero-friction local dev.)*
4. **OAuth providers:** Enable Google + GitHub + Discord for account sign-in? *(Default: magic link + GitHub + Google first, Discord second.)*
5. **AI provider & cap:** Default free-tier caption provider and monthly spend cap before approval gate triggers? *(Default: `$0` cap — require explicit approval for every paid generation call.)*
6. **`@unsolicited.lore.drops` posting route:** Meta Graph API direct vs Buffer vs manual draft export for v1? *(Default: draft export + dry-run validation first, Buffer/Meta API after security checklist PRJ-5305 is signed off.)*
