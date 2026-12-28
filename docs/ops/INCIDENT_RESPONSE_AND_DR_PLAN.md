# Incident Response, Backups & Disaster Recovery Plan

Operational runbook for `meme.humza.website` (single Cloudflare Worker `meme`, D1 `meme-db`, R2 `meme-media`), covering **PRJ-5077** (incident response), **PRJ-5078** (backups & restore), and **PRJ-5079** (disaster recovery & exit plan).

Related docs:
- Postmortem template: [`docs/incidents/POSTMORTEM_TEMPLATE.md`](../incidents/POSTMORTEM_TEMPLATE.md)
- Load testing & alerting thresholds: [`docs/ops/LOAD_TEST_AND_ALERTING_PLAN.md`](./LOAD_TEST_AND_ALERTING_PLAN.md)
- Architecture & security overview: [`docs/architecture/INFRA_SECURITY_AND_OPS.md`](../architecture/INFRA_SECURITY_AND_OPS.md)

---

## 1. Incident Response Plan (PRJ-5077)

### Severity Levels

| Severity | Definition | Target Ack | Target Mitigation | Postmortem |
| --- | --- | --- | --- | --- |
| **SEV-1** | Full outage, data loss/corruption, or active secret/security exposure on `meme.humza.website`, `/api/v1/*`, `/api/v1/mcp`, or `/cdn/*`. | Immediate (`<= 15 min`) | `<= 1 hour` | Required within 48h |
| **SEV-2** | Partial degradation (elevated 5xx `> 5%`, auth/upload/render path broken, or D1/R2 errors affecting a subset of users/agents). | `<= 30 min` | `<= 4 hours` | Required within 48h |
| **SEV-3** | Minor defect, non-critical UI bug, cosmetic regression, or transient warning alert with no data impact. | Next business day | Next release cycle | Optional |

### Immediate Triage Commands

Run these first to confirm scope without mutating production:

```bash
# 1. Verify live endpoints, bindings (d1, r2, assets), OpenAPI, llms.txt, and MCP
node scripts/smoke-test.mjs https://meme.humza.website

# 2. Tail live Worker logs (requires Cloudflare auth)
npx -y wrangler@latest tail meme --config apps/api/wrangler.jsonc

# 3. Inspect recent Worker deployments / version IDs
npx -y wrangler@latest deployments list --config apps/api/wrangler.jsonc

# 4. Check recent GitHub Actions deploys and rollbacks
gh run list -R Hum2a/meme --workflow deploy.yml --limit 5
gh run list -R Hum2a/meme --workflow rollback.yml --limit 5
```

Quick checks in the Cloudflare Dashboard:
- Confirm `meme` Worker routes (`meme.humza.website`) and **Observability → Logs / Traces**.
- Check Cloudflare Status (`https://www.cloudflarestatus.com/`) for platform-wide Workers, D1, or R2 incidents.

### Rollback Procedure

Prefer the GitHub Actions workflow so rollback is audited and automatically smoke-tested:

1. **GitHub UI:** Open **Actions → Rollback Cloudflare Worker → Run workflow** (`.github/workflows/rollback.yml`). Leave `version_id` blank to revert to the previous deployed version, or paste a specific version ID.
2. **GitHub CLI:**
   ```bash
   # Roll back to previous version
   gh workflow run rollback.yml -R Hum2a/meme

   # Roll back to a specific Worker version ID
   gh workflow run rollback.yml -R Hum2a/meme -f version_id=<VERSION_ID>
   ```
3. **Direct CLI fallback** (only if GitHub Actions is unavailable):
   ```bash
   npx -y wrangler@latest rollback --config apps/api/wrangler.jsonc --yes
   node scripts/smoke-test.mjs https://meme.humza.website
   ```

> **Note:** Worker rollbacks revert code and static assets (`ASSETS`) immediately, **not** D1 schema changes. Verify backward compatibility before rolling back across a migration.

### Communications Template

Post concise status updates (replace placeholders; never include tokens, API keys, or stack traces containing secrets):

```markdown
**[SEV-1 | SEV-2 | SEV-3] meme.humza.website — <Short summary>**
- **Status:** Investigating | Identified | Mitigating | Resolved
- **Start Time (UTC):** YYYY-MM-DD HH:MM
- **Impact:** <Affected surfaces: web UI, /api/v1/*, /api/v1/mcp, /cdn/*, D1, R2>
- **Current Action:** <e.g., Rolling back via rollback.yml / rotating token / awaiting Cloudflare status>
- **Next Update (UTC):** YYYY-MM-DD HH:MM
```

### Postmortem

For every **SEV-1** and **SEV-2** incident, copy [`docs/incidents/POSTMORTEM_TEMPLATE.md`](../incidents/POSTMORTEM_TEMPLATE.md) to `docs/incidents/INC-YYYY-MM-DD-01.md` and complete it within 48 hours, linking any follow-up `PRJ-XXXX` tickets.

---

## 2. Backups & Restore Procedures (PRJ-5078)

### RPO / RTO Targets

| Store | Binding / Name | Contents | RPO | RTO | Backup Mechanism |
| --- | --- | --- | --- | --- | --- |
| **Cloudflare D1** | `DB` / `meme-db` (`bf9899b1-c1a7-4e5d-a6fc-665f15db3ba8`) | Relational metadata, templates, users, API key hashes, memes, audit records | `<= 24 hours` (scheduled export) / `< 1 hour` (D1 Time Travel where enabled) | `<= 1 hour` | `wrangler d1 export --remote` + D1 Time Travel |
| **Cloudflare R2** | `MEDIA` / `meme-media` | Rendered images, uploaded assets, media objects served via `/cdn/*` | `<= 24 hours` | `<= 4 hours` | Periodic mirror/sync to secondary S3-compatible bucket or offline encrypted archive |
| **Code & Config** | Git repo (`Hum2a/meme`) | Worker code, web app, migrations, `wrangler.jsonc`, workflows | `0` (per push) | `<= 15 min` | Git history + `.github/workflows/deploy.yml` |

### D1 `meme-db` Export & Restore Verification

Run backups from `apps/api/` (or pass `--config apps/api/wrangler.jsonc`):

```bash
# Export schema + data to a timestamped SQL file (store securely outside git)
npx -y wrangler@latest d1 export meme-db --remote \
  --config apps/api/wrangler.jsonc \
  --output="./backups/meme-db-$(date -u +%Y%m%dT%H%M%SZ).sql"

# Verify restore locally against a disposable local D1 instance (never overwrite prod to test)
npx -y wrangler@latest d1 execute meme-db --local \
  --config apps/api/wrangler.jsonc \
  --file="./backups/meme-db-<TIMESTAMP>.sql"

# Check row counts after local restore
npx -y wrangler@latest d1 execute meme-db --local \
  --config apps/api/wrangler.jsonc \
  --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

For point-in-time recovery on D1:

```bash
# Inspect Time Travel bookmark info
npx -y wrangler@latest d1 time-travel info meme-db --config apps/api/wrangler.jsonc

# Restore ONLY during a confirmed SEV-1 data incident
npx -y wrangler@latest d1 time-travel restore meme-db \
  --config apps/api/wrangler.jsonc \
  --timestamp="<ISO-8601-UTC-TIMESTAMP>"
```

### R2 `meme-media` Backup & Verification

- Keep media object keys deterministic and immutable where possible so incremental syncs (`rclone sync` or S3-compatible replication using R2 API credentials) only copy new/changed objects.
- Verify sampled objects after backup by checking object count, total byte size, and fetching a known `/cdn/*` key against the backup copy.
- Never commit exported SQL dumps, media archives, or R2 credentials to the repository.

### Quarterly Restore Drill Checklist

Perform once per quarter and log the date + outcome:

- [ ] Export a fresh `meme-db` dump using `wrangler d1 export meme-db --remote`.
- [ ] Restore the dump into a clean local D1 instance (`--local`) with zero SQL errors.
- [ ] Spot-check table list and row counts for core tables (templates, users, memes, API keys).
- [ ] Verify R2 `meme-media` backup freshness (last sync `< 24h`) and test-download 3 random objects.
- [ ] Measure total elapsed time against RTO (`<= 1h` D1, `<= 4h` R2) and record any friction.
- [ ] Delete temporary local backup files once verification is complete.
- [ ] Confirm `CLOUDFLARE_API_TOKEN` rotation date is within policy.

---

## 3. Disaster Recovery & Exit Plan (PRJ-5079)

### DNS & Domain Protection (`humza.website`)

- Keep registrar lock and MFA (hardware key / TOTP) enabled on both the domain registrar for `humza.website` and the Cloudflare account.
- Document current DNS records for `meme.humza.website` (managed via Worker custom domain route in `apps/api/wrangler.jsonc`).
- Maintain an out-of-band backup contact email on the registrar and Cloudflare account so recovery does not depend on the affected service.
- If `humza.website` DNS must be redirected during a prolonged outage, point the `meme` record to a static status page or standby origin and lower TTL only as needed during cutover.

### IaC & Configuration Inventory

Single source of truth: [`apps/api/wrangler.jsonc`](../../apps/api/wrangler.jsonc)

| Resource | Identifier / Setting | Notes |
| --- | --- | --- |
| Cloudflare Account ID | `e6d408ebc85e159e6e22ee963641d342` | Non-secret account identifier referenced by `wrangler.jsonc` and rotation script |
| Worker Name | `meme` | Single Worker serving web assets + API + MCP + `/cdn/*` |
| Custom Domain Route | `meme.humza.website` | `custom_domain: true` |
| Static Assets Binding | `ASSETS` (`../web/dist`) | `single-page-application`; `run_worker_first`: `/api/*`, `/cdn/*`, `/m/*`, `/llms.txt`, `/robots.txt`, `/sitemap.xml` |
| D1 Binding | `DB` → `meme-db` | ID `bf9899b1-c1a7-4e5d-a6fc-665f15db3ba8`; initial schema `apps/api/migrations/0001_init.sql` |
| R2 Binding | `MEDIA` → `meme-media` | Object storage for meme media and uploads |
| Public Env Vars | `ENVIRONMENT=production`, `PUBLIC_ORIGIN=https://meme.humza.website` | Non-secret runtime vars |
| Observability | `enabled: true`, `traces.enabled: true` | Workers Logs & Traces |
| CI/CD Workflows | `.github/workflows/deploy.yml`, `.github/workflows/rollback.yml` | Concurrency group `cloudflare-deploy` (`cancel-in-progress: false`) |
| Runtime Secrets | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (GitHub Actions); optional Worker secrets (e.g., `TURNSTILE_SECRET_KEY`, `SENTRY_DSN`) | Never stored in git; managed via GitHub Secrets / `wrangler secret put` |

### Deploy Token Rotation

Rotate the scoped Cloudflare deploy token (`meme-github-deploy`) quarterly or immediately after suspected exposure using [`scripts/rotate-cloudflare-deploy-token.mjs`](../../scripts/rotate-cloudflare-deploy-token.mjs):

```bash
# Dry run: verify admin token and GitHub CLI access without making changes
CLOUDFLARE_ADMIN_API_TOKEN="<ADMIN_TOKEN>" npm run rotate:cloudflare-deploy-token -- --dry-run

# Live rotation: rolls token value and pipes directly to `gh secret set CLOUDFLARE_API_TOKEN -R Hum2a/meme`
CLOUDFLARE_ADMIN_API_TOKEN="<ADMIN_TOKEN>" npm run rotate:cloudflare-deploy-token
```

The script never prints, logs, or writes the token value to disk. After rotating, trigger **Deploy to Cloudflare** on `main` to confirm CI deploys cleanly.

### Exit & Portability Checklist (Migrating Off Cloudflare)

If a prolonged outage, pricing change, or policy requirement requires leaving Cloudflare:

1. **Database (D1 → SQLite / Postgres):** Export `meme-db` via `wrangler d1 export --remote` (SQLite-compatible SQL). Run locally with SQLite/libSQL immediately, or convert DDL types/indexes for Postgres.
2. **Object Storage (R2 → S3-compatible):** Because R2 implements the S3 API, sync `meme-media` directly to AWS S3, Backblaze B2, or GCS S3-interop using `rclone` or AWS CLI while preserving key paths.
3. **API & MCP Runtime (Worker → Node / Container):** `apps/api` uses standard Web Fetch `Request`/`Response` handlers. Adapt the entrypoint (`apps/api/src/index.ts`) and swap `DB` / `MEDIA` / `ASSETS` binding shims for Node SQLite/Postgres, S3 SDK, and static file serving.
4. **Frontend Assets (`apps/web/dist`):** Built with Vite as static files; host on any CDN/object host (Cloudflare Pages, Vercel, Netlify, S3+CloudFront, or Caddy/Nginx).
5. **Cutover & Verification:**
   - Lower DNS TTL on `meme.humza.website` ahead of switchover.
   - Freeze writes briefly, take a final D1 export and R2 delta sync, restore to target.
   - Point DNS to the new origin and run `node scripts/smoke-test.mjs https://meme.humza.website`.
   - Keep old Cloudflare resources read-only for 14 days as rollback safety before decommissioning and revoking tokens.
