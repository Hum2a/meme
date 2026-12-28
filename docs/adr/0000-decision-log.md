# Architecture & Stack Decisions Log (ADRs)

> **Tickets:** PRJ-4290 through PRJ-4317 · **Status:** Proposed Defaults (Active for Skeleton)

All decisions below follow the recommended defaults from the Projects epic ([PRJ-4169](https://projects.humza.website/issues/PRJ-4169)) so parallel implementation can proceed cleanly. Humza can override any numbered item.

| # | Ticket | Decision | Chosen Default | Alternatives Considered | Status |
|---|---|---|---|---|---|
| 1 | PRJ-4290 | Frontend framework | **React 19 + Vite + TypeScript SPA** served via **Cloudflare Workers Static Assets** (code-split editor) | Next.js (OpenNext), Astro islands, separate Pages | Adopted (Humza) |
| 2 | PRJ-4291 | API runtime | **Single Cloudflare Worker + Hono** serving frontend assets, `/api/v1/*`, and `/cdn/*` on `meme.humza.website` | Pages + separate Worker, separate Node service | Adopted (Humza) |
| 3 | PRJ-4292 | Language & types | **TypeScript strict** across web, API, worker, shared | JS / mixed | Adopted |
| 4 | PRJ-4293 | Primary database | **Cloudflare D1 (SQLite at edge)** | Neon Postgres, Turso | Adopted |
| 5 | PRJ-4294 | ORM / query layer | **Drizzle ORM** | Kysely, raw SQL | Adopted |
| 6 | PRJ-4295 | Object storage | **Cloudflare R2** (zero egress) | Workers KV, S3 | Adopted |
| 7 | PRJ-4296 | Cache / config | **Cache API / HTTP immutable headers** on `/cdn/*` + D1-only config (no KV needed yet) | Workers KV from day 1 | Adopted |
| 8 | PRJ-4297 | Async jobs | **Client Canvas + independent agent MCP polling**; `apps/render-worker` queue stub ready when needed | Durable Object alarms | Adopted |
| 9 | PRJ-4298 | Durable Objects | **Deferred** — not needed for v1 stateless single Worker + D1/R2 | DO per meme room | Adopted |
| 10 | PRJ-4299 | Rendering engine | **Client HTML5 Canvas** for instant anonymous export; **server Worker render** stubbed | Headless browser only | Adopted |
| 11 | PRJ-4300 | Image transforms | **Client-side multi-ratio Canvas export** (1:1, 4:5, 9:16, 16:9) + pre-rendered R2 PNGs | Cloudflare Images paid add-on | Adopted |
| 12 | PRJ-4301 | Auth architecture | **Edge-safe D1 sessions + salted PBKDF2-SHA256 email/password + scoped SHA-256 API keys** (OAuth/magic link optional later) | Clerk, API-key-only | Adopted (Humza) |
| 11 | PRJ-4302 | Validation & contracts | **Zod** shared schemas in `packages/shared` (+ OpenAPI generation) | Manual TS interfaces | Adopted |
| 12 | PRJ-4303 | Styling / UI system | **Tailwind CSS v4 + Radix/shadcn-style components + ReactBits accents + `@hum2a/playground` slot** | CSS modules, heavy UI kit | Adopted |
| 13 | PRJ-4304 | Editor state | **Zustand** (with undo/redo history planned) | Redux Toolkit, Context-only | Adopted |
| 14 | PRJ-4305 | Package manager / monorepo | **npm workspaces** | pnpm/Turborepo, Nx, separate repos | Adopted (Humza) |
| 15 | PRJ-4308 | Test / lint toolchain | **Vitest** for unit/contract tests + TypeScript `tsc --noEmit` | Jest | Adopted |
| 16 | PRJ-4309 | Domain / DNS | **Single origin `meme.humza.website`** (Worker serves Static Assets SPA, `/api/v1/*`, and `/cdn/*` from R2) | Separate api/cdn subdomains & Pages | Adopted (Humza) |
| 17 | PRJ-4311 | Environments | `local` (Vite + Miniflare/Wrangler), `preview` (PR), `staging`, `production` | Prod-only | Adopted |
| 18 | PRJ-4317 | API versioning | **`/api/v1` prefix**, additive changes only in v1, independent `schemaVersion` on `MemeDocument` | Header versioning, unversioned | Adopted |

> **Note on #14:** `pnpm` is not currently installed on this Windows host, while `node v26.11.0` and `npm` are installed. Workspaces are configured using standard `package.json` `"workspaces": ["apps/*", "packages/*"]` so both `npm install` and `pnpm` (if installed later) work seamlessly.

## Signed-Off Decisions (Humza — 2026-12-28)

1. **GitHub repo:** **Public** repo `Hum2a/meme`.
2. **Hosting architecture:** **Single Cloudflare Worker** on `meme.humza.website` serving frontend Static Assets (`apps/web/dist`), backend API (`/api/v1/*`), and CDN routes (`/cdn/*`). No separate Pages project needed.
3. **Package manager:** **npm workspaces**.
4. **Auth providers:** **Email/password + magic link + GitHub + Google** first (Discord second).
5. **AI spend cap:** **`$0` default cap** — show cost estimate and require explicit approval before any paid generation.
6. **`@unsolicited.lore.drops` posting route:** **Draft export + dry-run validation first**; Buffer/Meta Graph API after security checklist `PRJ-5305` is signed off.
