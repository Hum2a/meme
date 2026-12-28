# Help Centre, Status Comms & Launch-Day Runbook

Operational and user-facing reference for `meme.humza.website`, covering **PRJ-5182** (public status & incident communications), **PRJ-5185** (Help Centre), **PRJ-5189** (FAQ & troubleshooting), and **PRJ-5257** (launch-day runbook & timeline).

Related docs:
- Incident response, backups & DR: [`docs/ops/INCIDENT_RESPONSE_AND_DR_PLAN.md`](./INCIDENT_RESPONSE_AND_DR_PLAN.md)
- Load testing & alerting thresholds: [`docs/ops/LOAD_TEST_AND_ALERTING_PLAN.md`](./LOAD_TEST_AND_ALERTING_PLAN.md)
- Asset & safety policy: [`docs/policies/ASSET_AND_SAFETY_POLICY.md`](../policies/ASSET_AND_SAFETY_POLICY.md)
- Postmortem template: [`docs/incidents/POSTMORTEM_TEMPLATE.md`](../incidents/POSTMORTEM_TEMPLATE.md)

---

## 1. User Help Centre & FAQ (PRJ-5185, PRJ-5189)

### Quick Start

1. Open `https://meme.humza.website` — no account, signup, or payment is required.
2. Pick one of the **52 original / CC0 templates** or upload your own image (**BYO upload**).
3. Edit the text layers and optionally generate a deterministic caption (`$0`, no AI spend).
4. Export a clean, **watermark-free** image directly from your browser.

### Core Capabilities

- **Anonymous use:** Browse templates, edit text layers, upload local images, and export memes without creating an account. An account / API key (`meme_*`) is only needed for saved gallery management, authenticated write quotas, or automated agent access.
- **Free, watermark-free export:** Deterministic client-side Canvas rendering is free and the default. Exports carry no watermark and no forced branding overlay.
- **52 original templates:** Built-in templates are original artwork (e.g., parametric SVG/Canvas compositions), Public Domain (`CC0`) with recorded attribution, or explicitly licensed for redistribution and derivatives. Ripped franchise screenshots, copyrighted audio, and watermarked stock packs are not included.
- **BYO (Bring Your Own) uploads:** Supply your own image for a meme. For anonymous use, images are handled client-side in the browser so you can edit and export without signing in. Only upload images you have the right to use.
- **AI cost guardrails:** Default AI spend cap is `$0`. Paid AI generation (captions or images beyond free/deterministic modes) requires an explicit cost estimate (`estimate_ai_cost`) and approval/cap before execution.

### Agent & MCP Integration (17 Tools)

`meme.humza.website` exposes a Model Context Protocol (MCP) JSON-RPC endpoint at `POST https://meme.humza.website/api/v1/mcp` (also discoverable via `/llms.txt` and `/api/v1/openapi.json`).

| # | Tool Name | Purpose |
| --- | --- | --- |
| 1 | `list_templates` | List original/CC0 meme templates with normalized text-layer slots. |
| 2 | `create_meme` | Validate and persist a `MemeDocument` to D1 for sharing or posting agents. |
| 3 | `get_meme` | Fetch a saved meme by `slug` with document JSON, CDN URL, caption, and `@unsolicited.lore.drops` dry-run checklist. |
| 4 | `list_memes` | List recent saved memes for posting agents. |
| 5 | `validate_meme_document` | Validate a versioned `MemeDocument` JSON payload for human/agent parity. |
| 6 | `generate_caption` | Generate a deterministic long-description lore-drop caption (`$0`) with safety check. |
| 7 | `check_caption_safety` | Check a caption against length limits and the no-personal-names policy. |
| 8 | `estimate_ai_cost` | Estimate cost before any paid AI call (`deterministic-caption`, `ai-caption`, `ai-image-draft`, `ai-image-hd`). |
| 9 | `rank_templates_by_ig_performance` | Rank templates by decaying Instagram engagement score with min-sample protection. |
| 10 | `suggest_next_posts` | Suggest balanced next post ideas avoiding recently used templates. |
| 11 | `schedule_meme` | Add a meme to the posting queue after passing the no-personal-names guardrail. |
| 12 | `list_queue` | List scheduled or paused items in the posting queue. |
| 13 | `reschedule_post` | Move an existing queued post to a future ISO-8601 timestamp. |
| 14 | `pause_queue` | Pause or resume the posting queue (requires explicit `confirm: true`). |
| 15 | `analyze_best_times` | Analyze posting history by UTC weekday and hour slot. |
| 16 | `detect_viral_outliers` | Flag viral outliers above a median engagement multiplier with post-mortem prompts. |
| 17 | `analytics_query` | Run read-only IG analytics grouped by `post`, `format`, `mode`, or `weekday`. |

### `@unsolicited.lore.drops` Safety Rules

- **Authorised scope:** Only memes created on `meme.humza.website` with generated captions (including long-description algorithm mode) posted to `@unsolicited.lore.drops`.
- **No personal names:** Automated captions **must not** contain personal names. Always run `check_caption_safety` (or use `generate_caption` / `schedule_meme`, which enforce the guardrail) before queueing or exporting for posting.
- **Not authorised:** Other social accounts, DMs, follows/unfollows, ad spend, or cross-posting without explicit separate opt-in authorisation.
- **No secrets in public channels:** Never paste API keys, OAuth tokens, recovery codes, or Meta credentials into memes, captions, issues, chat, or git.

### Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| Export button produces a blank or blocked image | Remote image tainted the canvas or BYO file failed to decode | Re-upload a local PNG/JPEG/WebP file or pick a built-in template. |
| `429 Too Many Requests` from `/api/v1/*` | Rate limit reached for anonymous IP or API key bucket | Wait for the `Retry-After` header window; check `RateLimit-Remaining` and `RateLimit-Reset`. |
| `401` / `403` on `/api/v1/mcp` or write routes | Missing, malformed, or revoked `meme_*` API key | Confirm header format and key status; never commit or share keys. |
| `schedule_meme` or `check_caption_safety` rejects caption | Caption triggered the no-personal-names guardrail or length limit | Remove personal names and trim to the platform limit, then re-validate. |
| `create_meme` / `validate_meme_document` fails | Invalid `MemeDocument` schema version, dimensions, or layer slots | Call `list_templates` to confirm slot IDs and re-run `validate_meme_document`. |
| `pause_queue` refuses to run | Safety confirmation missing | Pass `"confirm": true` explicitly alongside `"paused": true \| false`. |
| Paid AI request blocked | Default `$0` spend cap active | Use `deterministic-caption` (`$0`) or run `estimate_ai_cost` and get explicit approval before raising caps. |
| Site returns 5xx or stale UI | Recent deployment regression or edge/platform issue | Hard-refresh; check status updates below and run `node scripts/smoke-test.mjs https://meme.humza.website`. |

---

## 2. Public Status & Incident Comms Template (PRJ-5182)

Use this template for public status updates (status page, pinned announcement, or community channel). Never include secrets, tokens, internal IP addresses, raw stack traces, or personal names.

### Status Definitions

- **Operational:** All core surfaces (`/`, `/api/v1/*`, `/api/v1/mcp`, `/cdn/*`) are healthy and `scripts/smoke-test.mjs` passes.
- **Degraded Performance:** Site is reachable, but latency is elevated or a subset of features (e.g., uploads, scheduling, or MCP writes) is impaired.
- **Partial Outage:** One or more surfaces are unavailable while client-side editing or other routes remain usable.
- **Major Outage:** `meme.humza.website` or core API/storage bindings (D1/R2/Assets) are down for most or all users.

### Update Template

```markdown
**[Status: Operational | Degraded Performance | Partial Outage | Major Outage] meme.humza.website**
- **Severity:** SEV-1 | SEV-2 | SEV-3
- **State:** Investigating | Identified | Mitigating | Resolved
- **Started (UTC):** YYYY-MM-DD HH:MM
- **Affected surfaces:** <web UI | /api/v1/* | /api/v1/mcp | /cdn/* | BYO uploads | posting queue>
- **User impact:** <One plain-language sentence on what works and what does not>
- **Current action:** <e.g., Rolling back to previous Worker version / monitoring Cloudflare platform status>
- **Workaround:** <If applicable, e.g., local anonymous Canvas export remains available>
- **Next update (UTC):** YYYY-MM-DD HH:MM
```

### Cadence

- **SEV-1:** Update every **30 minutes** until mitigated, then post a final **Resolved** notice. Follow up with a postmortem using [`docs/incidents/POSTMORTEM_TEMPLATE.md`](../incidents/POSTMORTEM_TEMPLATE.md) within 48 hours.
- **SEV-2:** Update every **60 minutes** until resolved; postmortem within 48 hours.
- **SEV-3:** Post an opening and closing note once resolved (postmortem optional).

---

## 3. Launch-Day Runbook & Timeline (PRJ-5257)

### Automated Pre-Flight & Verification Gates

| Gate | Command / Workflow | Pass Criteria |
| --- | --- | --- |
| Build & typecheck | `npm run typecheck && npm run build && npm test` | Exit code `0` across all workspaces. |
| Bundle size budget | `node scripts/check-bundle-size.mjs` | Total JS gzip `<= 250 KB` (`MAX_JS_GZIP_KB`) and CSS gzip `<= 35 KB` (`MAX_CSS_GZIP_KB`). |
| Live smoke test | `node scripts/smoke-test.mjs https://meme.humza.website` | All 6 checks pass: `GET /`, `GET /api/v1/health` (`d1`, `r2`, `assets`), `GET /api/v1/stats`, `GET /api/v1/openapi.json`, `GET /llms.txt`, and `POST /api/v1/mcp` (`tools/list`). |
| Rollback readiness | `.github/workflows/rollback.yml` | Verified workflow access via GitHub Actions UI or `gh workflow run rollback.yml -R Hum2a/meme`. |

### Timeline

#### T-60 min — Readiness Check
- Confirm `main` is green in `.github/workflows/ci.yml` and no unreviewed migrations are queued.
- Run locally from repo root:
  ```bash
  npm run typecheck && npm run build && npm test
  node scripts/check-bundle-size.mjs
  ```
- Note the current live Worker version ID (so you have an explicit rollback target):
  ```bash
  npx -y wrangler@latest deployments list --config apps/api/wrangler.jsonc
  ```
- Confirm backup snapshot exists per [`docs/ops/INCIDENT_RESPONSE_AND_DR_PLAN.md`](./INCIDENT_RESPONSE_AND_DR_PLAN.md).

#### T-15 min — Pre-Launch Freeze & Smoke Baseline
- Freeze non-essential merges to `main`.
- Run baseline smoke check against production:
  ```bash
  node scripts/smoke-test.mjs https://meme.humza.website
  ```
- Verify Cloudflare Status (`https://www.cloudflarestatus.com/`) shows no active Workers, D1, or R2 incidents.

#### T-0 — Deploy & Announce
- Trigger or confirm `.github/workflows/deploy.yml` succeeds.
- Immediately verify live endpoints and MCP tool count:
  ```bash
  node scripts/smoke-test.mjs https://meme.humza.website
  ```
- Spot-check in a browser (incognito window):
  - Homepage loads cleanly without console errors.
  - Anonymous template edit + watermark-free export works.
  - BYO local image upload + export works.
  - `@unsolicited.lore.drops` caption check blocks a test personal name.
- Post launch status note (**Operational**).

#### T+30 min — Early Watch
- Tail live Worker logs for unexpected 5xx, auth, or binding errors (never paste raw logs with secrets):
  ```bash
  npx -y wrangler@latest tail meme --config apps/api/wrangler.jsonc
  ```
- Compare metrics against alerting thresholds in [`docs/ops/LOAD_TEST_AND_ALERTING_PLAN.md`](./LOAD_TEST_AND_ALERTING_PLAN.md):
  - 5xx rate `< 1%` (critical `> 5%` over 5 min).
  - `/api/v1/health` passing continuously.
  - `429` ratio `< 15%` of total traffic.

#### T+24 hr — Post-Launch Review
- Re-run `node scripts/smoke-test.mjs https://meme.humza.website`.
- Review error rates, rate-limit spikes, and user feedback; file `PRJ-XXXX` follow-up tickets for any rough edges.
- Lift the merge freeze if all SLOs remain green.

### Rollback Triggers & Execution

**Roll back immediately** if any of the following persist for `> 5 min` after deploy:
- `node scripts/smoke-test.mjs https://meme.humza.website` fails.
- 5xx error rate exceeds `5%` on `/api/v1/*` or `/api/v1/mcp`.
- Anonymous editing/export or D1/R2 bindings are broken.

**How to roll back (preferred — audited & auto smoke-tested):**
1. **GitHub UI:** **Actions → Rollback Cloudflare Worker → Run workflow** (`.github/workflows/rollback.yml`). Leave `version_id` empty to revert to the previous version, or supply a specific version ID.
2. **GitHub CLI:**
   ```bash
   gh workflow run rollback.yml -R Hum2a/meme
   # Or pin a specific Worker version ID:
   gh workflow run rollback.yml -R Hum2a/meme -f version_id=<VERSION_ID>
   ```
3. **Post-rollback:** The workflow automatically runs `node scripts/smoke-test.mjs https://meme.humza.website`. Post a status update using Section 2 and confirm D1 schema compatibility (Worker rollbacks revert code and static assets, **not** D1 migrations).
