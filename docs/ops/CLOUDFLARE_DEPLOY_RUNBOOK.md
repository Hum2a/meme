# Cloudflare Deploy & Token Rotation Runbook

Production deployment, smoke-checking, rollback, and deploy-token rotation guide for `meme.humza.website`.

Covers: **PRJ-5299** (deploy pipeline, single Worker architecture, rollback, and secret rotation).

---

## 1. Architecture & Resource Bindings

Production runs as a **single Cloudflare Worker** configured in [`apps/api/wrangler.jsonc`](../../apps/api/wrangler.jsonc):

| Resource | Name / Value | Binding / Role |
| --- | --- | --- |
| Worker | `meme` | Unified SPA + Hono API + MCP server (`src/index.ts`) |
| Custom domain | `meme.humza.website` | Production origin (`PUBLIC_ORIGIN=https://meme.humza.website`) |
| Account ID | `e6d408ebc85e159e6e22ee963641d342` | Cloudflare account hosting Worker, D1, and R2 |
| Compatibility date | `2026-12-27` | Workers runtime compatibility date |
| Static assets | `../web/dist` | `ASSETS` (`single-page-application`) |
| D1 database | `meme-db` (`bf9899b1-c1a7-4e5d-a6fc-665f15db3ba8`) | `DB` |
| R2 bucket | `meme-media` | `MEDIA` |
| Observability | Enabled (`traces.enabled: true`) | Worker logs and traces |

Routes sent to the Worker before static asset fallback (`run_worker_first`):
`/api/*`, `/cdn/*`, `/m/*`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`.

---

## 2. GitHub Actions Workflows

| Workflow | File | Trigger | Behavior |
| --- | --- | --- | --- |
| `CI` | `.github/workflows/ci.yml` | Push / PR to `main` | Node 22: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`. |
| `Deploy to Cloudflare` | `.github/workflows/deploy.yml` | Push to `main` or `workflow_dispatch` | Runs verification + build, checks `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID`, optionally applies D1 migration (`run_migrations`, default `"true"`), deploys Worker from `apps/api`, and runs `scripts/smoke-test.mjs`. Uses concurrency group `cloudflare-deploy` (`cancel-in-progress: false`). |
| `Rollback Cloudflare Worker` | `.github/workflows/rollback.yml` | `workflow_dispatch` | Requires `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID`. Rolls back to optional `version_id` or the previous deployed version via `npx -y wrangler@latest rollback --config apps/api/wrangler.jsonc --yes`, then runs `scripts/smoke-test.mjs`. |

### D1 Migration Note

`apps/api/migrations/` contains:
- `0001_init.sql`
- `0002_extended_schema.sql`

`.github/workflows/deploy.yml` currently runs:

```bash
npx -y wrangler@latest d1 execute meme-db --remote --file=./migrations/0001_init.sql
```

When deploying schema updates that require `0002_extended_schema.sql` (or future migrations), apply them explicitly or update the deploy step with approval.

---

## 3. Manual Smoke Checks

Run after every deploy or rollback:

```bash
node scripts/smoke-test.mjs https://meme.humza.website
```

Checks performed (6 total):
1. `GET /` → HTTP `200`
2. `GET /api/v1/health` → `ok: true` with `bindings.d1`, `bindings.r2`, and `bindings.assets` truthy
3. `GET /api/v1/stats` → `templates >= 1`, `mcpTools >= 1`, reports `defaultAiSpendCapUsd`
4. `GET /api/v1/openapi.json` → `openapi` version starts with `3.`
5. `GET /llms.txt` → HTTP `200` and includes `/api/v1/mcp`
6. `POST /api/v1/mcp` (`tools/list`) → returns `>= 5` tools

---

## 4. Rollback Procedure

1. Open GitHub Actions → **Rollback Cloudflare Worker** (`.github/workflows/rollback.yml`) — or trigger via CLI:
   ```bash
   gh workflow run rollback.yml -R Hum2a/meme
   ```
2. Leave `version_id` blank to revert to the previous deployed version, or supply a specific Worker version ID.
3. Wait for the built-in `scripts/smoke-test.mjs https://meme.humza.website` step to pass.
4. Confirm recovery and document the incident using [docs/incidents/POSTMORTEM_TEMPLATE.md](../incidents/POSTMORTEM_TEMPLATE.md) if user-facing.

---

## 5. Deploy Token Rotation

Use [`scripts/rotate-cloudflare-deploy-token.mjs`](../../scripts/rotate-cloudflare-deploy-token.mjs) to rotate the scoped `meme-github-deploy` token (`Workers Scripts Write`, `D1 Write`, `Workers R2 Storage Write`) and update GitHub Actions secret `CLOUDFLARE_API_TOKEN` on `Hum2a/meme` without printing or writing the token value to disk.

**Prerequisites:**
- Node.js `>=20`
- GitHub CLI (`gh`) authenticated with admin access to `Hum2a/meme` (or `GH_TOKEN` set)
- `CLOUDFLARE_ADMIN_API_TOKEN` set to a Cloudflare account token with **Account API Tokens Write**

**Dry run (verifies access only, changes nothing):**

```bash
# POSIX
CLOUDFLARE_ADMIN_API_TOKEN="<admin-token>" npm run rotate:cloudflare-deploy-token -- --dry-run
```

```powershell
# Windows PowerShell 5.1
$env:CLOUDFLARE_ADMIN_API_TOKEN = "<admin-token>"
npm run rotate:cloudflare-deploy-token -- --dry-run
```

**Rotate and update GitHub Actions secrets:**

```bash
# POSIX
CLOUDFLARE_ADMIN_API_TOKEN="<admin-token>" npm run rotate:cloudflare-deploy-token
```

```powershell
# Windows PowerShell 5.1
$env:CLOUDFLARE_ADMIN_API_TOKEN = "<admin-token>"
npm run rotate:cloudflare-deploy-token
```

The script:
1. Locates the `meme-github-deploy` token metadata by name.
2. Verifies `gh secret list -R Hum2a/meme` succeeds.
3. Rolls the token value (previous value stops working immediately).
4. Pipes the new value directly into `gh secret set CLOUDFLARE_API_TOKEN -R Hum2a/meme` (up to 5 retries).
5. Refreshes `CLOUDFLARE_ACCOUNT_ID` on `Hum2a/meme`.

After rotation, trigger **Deploy to Cloudflare** on `main` to confirm the new token works end-to-end.
