# API & MCP Launch Checklist (`PRJ-4869`)

Pre-launch and go-live readiness checklist for `https://meme.humza.website` REST API v1, JSON-RPC 2.0 MCP server (`POST /api/v1/mcp`), bot adapters, and Projects CNT bridge.

Related docs:
- Developer Quickstart & Error Catalogue: [`docs/developers/API_AND_ERROR_CATALOGUE.md`](../developers/API_AND_ERROR_CATALOGUE.md)
- Recipes & Examples: [`docs/developers/RECIPES_AND_EXAMPLES.md`](../developers/RECIPES_AND_EXAMPLES.md)
- Help Centre & Launch-Day Runbook: [`docs/ops/HELP_AND_LAUNCH_RUNBOOK.md`](./HELP_AND_LAUNCH_RUNBOOK.md)
- Incident Response & DR Plan: [`docs/ops/INCIDENT_RESPONSE_AND_DR_PLAN.md`](./INCIDENT_RESPONSE_AND_DR_PLAN.md)
- Threat Model & Launch Gate: [`docs/security/THREAT_MODEL_AND_LAUNCH_GATE.md`](../security/THREAT_MODEL_AND_LAUNCH_GATE.md)

---

## 1. Documentation & Discovery

- [ ] `GET /api/v1/openapi.json` returns valid OpenAPI JSON with versioned `/api/v1/*` routes and error schemas.
- [ ] `GET /llms.txt` and `apps/web/public/llms-full.txt` match the live MCP tool list and `$0` default spend cap policy.
- [ ] `apps/web/public/.well-known/ai-plugin.json` points to the live OpenAPI spec and support/policy URLs.
- [ ] [`docs/developers/API_AND_ERROR_CATALOGUE.md`](../developers/API_AND_ERROR_CATALOGUE.md) covers `400`, `401`, `402`, `403`, `404`, `409`, `415`, `429`, and `503` responses plus MCP `scope_denied`.
- [ ] Interactive browser sandbox (`SandboxPlayground`) previews REST and MCP JSON-RPC payloads with `$0` sample responses and **zero hardcoded keys**.
- [ ] Versioning and deprecation headers (`Deprecation: true`, `Sunset`, `Link`) are verified via `buildDeprecationHeaders`.
- [ ] Swarm recipe contract (`ticket -> meme -> cnt -> report`) passes `validateSwarmRecipe` before automation rollout.

## 2. API Keys, Auth & SSO Boundaries

- [ ] Live (`meme_live_*`) and test/sandbox (`meme_test_*`) keys are generated with least-privilege scopes (`api-key-lifecycle.ts`).
- [ ] Raw API keys are returned **once** at mint time and stored solely as SHA-256 hashes in D1.
- [ ] Rotation grace window (`DEFAULT_ROTATION_GRACE_WINDOW_MS`, 24h) and revocation checks (`isKeyActive`) are tested.
- [ ] Optional IPv4 exact and `/24` CIDR allowlists (`isIpAllowedForKey`) are documented for high-privilege agent keys.
- [ ] Projects SSO boundary policy (`evaluateSsoBoundaryPolicy` / `guardTokenExchange`) enforces issuer allowlist, audience check, PKCE, TTL limit (`<= 900s`), same-tenant isolation, and scope allowlist with `Cache-Control: no-store`.
- [ ] No secrets (`meme_*`, `CLOUDFLARE_API_TOKEN`, OAuth tokens, Meta credentials) exist in git history, docs, logs, sandbox previews, or client bundles.
- [ ] CSRF origin checks, hardened `HttpOnly; Secure; SameSite` cookies, and login throttling are enabled on session auth routes.

## 3. Quotas, Rate Limits & Spend Caps

- [ ] Sliding/token-bucket rate limits are active per 60s window across `anon`, `session`, and `api_key` tiers (`auth`, `render`, `write`, `read`).
- [ ] Throttled responses return HTTP `429` with `Retry-After` headers and backoff guidance.
- [ ] Exempt health paths (`/api/v1/health`, `/api/v1/ready`) remain unthrottled for uptime probes.
- [ ] **`$0` default AI spend cap** (`DEFAULT_AI_SPEND_CAP_USD = 0`) is enforced everywhere; deterministic captions and client-side Canvas exports cost `$0`.
- [ ] Paid AI routes (`ai-caption`, `ai-image-draft`, `ai-image-hd`) require `estimate_ai_cost` and explicit human approval (`approvalConfirmed: true`) before debit.
- [ ] Per-agent AI/render/storage spend transparency ledger (`AgentSpendLedger`) tracks free vs. paid calls, enforces caps, and supports CSV export.
- [ ] Credits auto-refund and partial-refund invariants are verified in unit tests.

## 4. Status, Audit Logs & Observability

- [ ] `GET /api/v1/health` and `GET /api/v1/ready` confirm `d1`, `r2`, and `assets` bindings are healthy.
- [ ] Live smoke test passes: `node scripts/smoke-test.mjs https://meme.humza.website`.
- [ ] Golden signals (`p50`/`p95`/`p99`, error rate %, health status) and alert routing thresholds are configured per [`docs/ops/LOAD_TEST_AND_ALERTING_PLAN.md`](./LOAD_TEST_AND_ALERTING_PLAN.md).
- [ ] Immutable, tamper-evident audit log (`ImmutableAuditLogStore`) records `api`, `mcp`, and `bot` events with secret redaction and hash-chain verification (`verifyChain()`).
- [ ] Public status definitions and incident comms template (SEV-1 30m, SEV-2 60m cadence) are ready in [`docs/ops/HELP_AND_LAUNCH_RUNBOOK.md`](./HELP_AND_LAUNCH_RUNBOOK.md).
- [ ] Previous Worker version ID is recorded and `.github/workflows/rollback.yml` is accessible before cutover.

## 5. Support & Safety Guardrails

- [ ] Help Centre, FAQ, and troubleshooting table are published and accurate (anonymous use, watermark-free export, 429/401/402 fixes).
- [ ] `@unsolicited.lore.drops` safety guardrail is enforced across `check_caption_safety`, `generate_caption`, `schedule_meme`, cross-post builders, and `buildProjectsCntPayload`.
- [ ] Personal-names rejection is verified for automated captions; DMs, follows/unfollows, ad spend, and unauthorized accounts remain blocked.
- [ ] Destructive MCP operations (e.g., `pause_queue`) enforce `requiresConfirmation: true` / explicit `confirm: true`.
- [ ] Support escalation and abuse-reporting channel are live with response expectations documented (never asking users to paste API keys in tickets).

## 6. Pricing Page & Cost Transparency

- [ ] Pricing page matches `PRICING_TIERS` (`packages/shared/src/pricing.ts`):
  - **Anonymous:** `$0` (no account required), watermark-free PNG/WebP/JPEG exports, unlimited local edits, `$0` AI cap by default.
  - **Free:** `$0/month` forever, watermark-free exports, cross-session saves, `$0` AI cap by default.
  - **Pro (optional):** `$9/month`, explicit auto-renew disclosure, always-visible cancel path.
- [ ] No-dark-patterns guard passes on all pricing/checkout copy (no hidden fees, forced upsells, or obscured cancellation).
- [ ] `$0` default AI spend cap and per-call cost estimates are prominently linked from both the pricing page and developer docs.
- [ ] Per-agent spend breakdown (`AgentSpendLedger.getReport()` / `exportCsv()`) is available to operators reviewing usage.

---

## 7. Pre-Launch Sign-Off Gate

| Gate | Verification Command / Check | Owner | Status |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | Engineering | [ ] Pass |
| Unit tests | `npm test` | Engineering | [ ] Pass |
| Build & bundle budget | `npm run build; if ($LASTEXITCODE -eq 0) { node scripts/check-bundle-size.mjs }` | Engineering | [ ] Pass |
| Python SDK tests | `$env:PYTHONPATH="packages/sdk-python"; python -m unittest discover -s packages/sdk-python` | Engineering | [ ] Pass |
| CLI tests | `node --test packages/cli/meme-cli.test.mjs` | Engineering | [ ] Pass |
| Live smoke test | `node scripts/smoke-test.mjs https://meme.humza.website` | Ops | [ ] Pass |
| Secret scan | Verify no `meme_live_`, `meme_test_`, or Cloudflare tokens committed | Security | [ ] Pass |
| Pricing & `$0` cap review | Confirm `PRICING_TIERS` and `DEFAULT_AI_SPEND_CAP_USD === 0` | Product | [ ] Pass |
| Rollback rehearsal | Confirm `.github/workflows/rollback.yml` target version ID recorded | Ops | [ ] Pass |
