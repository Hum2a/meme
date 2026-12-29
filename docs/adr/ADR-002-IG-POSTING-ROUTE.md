# ADR-002: Instagram Posting Route (`@unsolicited.lore.drops`)

- **Status:** Accepted
- **Date:** 2026-12-29
- **Tickets:** PRJ-5342, PRJ-5343
- **Related:** [0000-decision-log.md](./0000-decision-log.md) (#6 `@unsolicited.lore.drops` posting route), [0001-rate-limit-store.md](./0001-rate-limit-store.md), [SUPPORT_AND_IG_POLICY.md](../ops/SUPPORT_AND_IG_POLICY.md), `apps/api/src/lib/ig-queue-intake.ts`

## Context

`meme.humza.website` generates memes and `long-lore-drop` captions intended for **`@unsolicited.lore.drops`**, running on a single Cloudflare Worker (`apps/api`) with:

- A **`$0` default AI spend cap** (`DEFAULT_AI_SPEND_CAP_USD = 0`).
- A strict **single-account scope** (`@unsolicited.lore.drops` only — no DMs, follows/unfollows, ad spend, or unapproved cross-posting).
- A mandatory **no-personal-names caption safety guardrail** (`checkCaptionSafety`).
- A **no-secrets-in-repo/logs** invariant and pending Meta security checklist (`PRJ-5305`).

We need a concrete, maintainable posting route architecture that decouples queue intake, retry/DLQ handling, and format validation from the external Instagram publishing mechanism.

## Decision

Adopt **Agent-via-MCP + Buffer connector as the primary posting route** (per Humza's decision), encapsulated behind the `IgPostingDriver` interface in `apps/api/src/lib/ig-queue-intake.ts`.

1. **Primary Driver — `BufferAgentMcpDriver` (`route: "buffer-agent-mcp"`):**
   - Requires **zero Meta/Instagram OAuth secrets** inside the Cloudflare Worker.
   - Re-validates account scope (`@unsolicited.lore.drops`), caption safety (`checkCaptionSafety`), and media URL protocol before emitting a deterministic `BufferMcpHandoffManifest` (`manifestVersion: 1`, `mcpTool: "buffer_schedule_post"`).
   - The agent pulls the handoff manifest over MCP and completes scheduling/drafting via the connected Buffer connector, keeping credentials isolated outside `meme.humza.website`.

2. **Optional Future Driver — `MetaGraphContainerDriver` (`route: "meta-graph-container"`):**
   - Supported behind the same `IgPostingDriver` interface and strictly **env-gated** on both:
     - `META_IG_ACCESS_TOKEN`
     - `META_IG_USER_ID`
   - When either variable is missing or blank, `publish()` returns `{ ok: false, status: "not_configured", route: "meta-graph-container", missingEnv, message }` and **never** fakes live network success.
   - Even when configured, the current implementation returns a non-secret `dry_run` container plan (`createContainerEndpoint`, `publishContainerEndpoint`, `mediaType`, `dryRun: true`) and never logs, stores, or echoes `META_IG_ACCESS_TOKEN`.
   - Promotion from `dry_run` to live Meta Graph API publishing requires explicit sign-off on `PRJ-5305` and a follow-up ADR amendment.

## Options Considered

| Option | Auth & Secret Burden | App Review / Maintenance | Rate-Limit & Failure Handling | Time to Safe Operation | Status |
| --- | --- | --- | --- | --- | --- |
| **A. Agent-via-MCP + Buffer Connector** | **None in Worker**; connector auth isolated in agent/Buffer | Low; Buffer absorbs Meta Graph version churn & token refreshes | Buffer manages IG publishing windows; Worker enforces queue backoff & DLQ | Immediate | **Adopted (Primary)** |
| **B. Direct Meta Graph API Containers** | High (`META_IG_ACCESS_TOKEN`, `META_IG_USER_ID`, periodic rotation) | High; Meta App Review, version deprecations, container polling | Worker must handle IG 2-step container errors, 429s, and token expiry | Deferred pending `PRJ-5305` | **Optional Future Driver (Env-Gated)** |
| **C. Manual Export-Only** | None | Lowest | Manual copy/paste; breaks automation and SLA tracking | Immediate | **Fallback / Rollback** |

## Trade-Off Analysis

### Why Agent-via-MCP + Buffer Wins for v1
- **Zero Worker secret blast radius:** Compromise of a Worker log or misconfigured preview deploy cannot leak a Meta publishing token.
- **No premature Meta App Review dependency:** `@unsolicited.lore.drops` can iterate on formats (Feed Posts, Carousels, Reels, Stories) and cadence rules immediately while `PRJ-5305` is completed.
- **Human-in-the-loop auditability:** `BufferMcpHandoffManifest` includes an explicit verification checklist (`account-scope`, `caption-safety`, `media-url`) so agents and operators see the exact payload before Buffer posts it.
- **Clean seam for future migration:** Queue intake (`IgQueueIntakeService`), retry ladder/DLQ, format conversion validators, and reconciliation logic are completely driver-agnostic.

### Accepted Trade-Offs
- **Extra hop:** Requires an MCP-connected agent session with Buffer access to pull manifests rather than headless cron publishing from the Worker alone.
- **Platform feature lag:** Some cutting-edge Instagram container parameters (e.g. niche Reel flags) may lag behind direct Meta Graph API availability.
- **Connector dependency:** Publishing availability temporarily depends on Buffer connector uptime and plan limits.

## Safety & Guardrail Invariants

Every posting route driver enforces:

1. **Account lock:** Only `@unsolicited.lore.drops` is permitted; all other handles return `account_not_authorized`.
2. **Caption safety:** `checkCaptionSafety` runs at intake (`IgQueueIntakeService.enqueue`) and again at driver handoff (`publish`). Personal names and over-length captions (>2,200 chars) are rejected.
3. **Rights gate:** Only `original`, `licensed`, and `byo` sources are accepted (`evaluateRightsGate` from `@meme/shared`).
4. **Idempotency:** Callers from `site`, `agent`, and `automation` must supply an `idempotencyKey`. Duplicate keys return the original queue item (`deduplicated: true`) without creating duplicate posts.
5. **No secrets in payloads or alerts:** Operator alerts redact common token patterns (`meme_*`, `Bearer *`, `EAAG*`), and `MetaGraphContainerDriver` never exposes `META_IG_ACCESS_TOKEN`.

## Rate-Limit & Failure Safety

- **Retry ladder (PRJ-5319):** Export/render/upload/publish failures follow capped exponential backoff (`baseDelayMs * backoffFactor^(attempt - 1)`, capped at `maxDelayMs`, default `1s -> 2s -> 4s`, `maxAttempts: 4`).
- **Dead-letter queue (DLQ):** Exhausted or non-retryable failures transition to `dead_letter`, stop retrying, emit a sanitized `OperatorAlertPayload` (`severity: "critical"`), and remain inspectable/replayable via `listDeadLetters()` and `retryDeadLetter()`.
- **HTTP 429 cooldown:** Upstream rate-limit signals invoke the stop-and-shift rule (`applyRateLimitShift` in `packages/shared/src/ig-pipeline.ts`) to pause active dispatches and space queued slots past cooldown without burst storms.
- **Worker-side throttling:** API endpoints remain protected by [ADR-0001](./0001-rate-limit-store.md) token buckets (`render` and `write` tiers).
- **Anti-burst cadence:** Daily caps, minimum spacing, and pillar/series balance remain enforced by `validateCadenceRules` (`packages/shared/src/ig-pipeline.ts`).

## Rollback Plan

If the primary posting route misbehaves, produces unintended drafts, or hits repeated rate limits:

1. **Immediate stop:** Call `pause_queue(paused: true, confirm: true)` to freeze new scheduling without deleting queued items.
2. **Isolate / revert driver:**
   - If testing `meta-graph-container`, switch driver selection back to `createIgPostingDriver("buffer-agent-mcp")` and remove `META_IG_ACCESS_TOKEN` / `META_IG_USER_ID` from Worker secrets (causing the Meta driver to fail closed as `not_configured`).
   - If the Buffer connector itself is degraded, pause agent pulls and fall back to **manual draft export** (`buildInstagramDryRunPackage` in `packages/shared/src/policy.ts`).
3. **Revoke credentials if exposed:** Rotate/revoke any affected Buffer connector grant or Meta token immediately per [CLOUDFLARE_DEPLOY_RUNBOOK.md](../ops/CLOUDFLARE_DEPLOY_RUNBOOK.md).
4. **Reconcile & recover:** Run `reconcileQueueWithPublished` (`apps/api/src/lib/queue-ops.ts`) to compare queue state against actually published `@unsolicited.lore.drops` slugs before replaying any DLQ items via `retryDeadLetter()`.
5. **Postmortem:** Log root cause, blast radius, and preventive checks using [POSTMORTEM_TEMPLATE.md](../incidents/POSTMORTEM_TEMPLATE.md).

## Future Promotion Path to Direct Meta Graph API

To enable live publishing through `MetaGraphContainerDriver`:

1. Complete and sign off the security checklist (`PRJ-5305`).
2. Provision least-privilege Meta App credentials and store `META_IG_ACCESS_TOKEN` and `META_IG_USER_ID` via Wrangler secrets (never committed or logged).
3. Verify `dry_run` container plans in staging across `IMAGE`, `CAROUSEL`, `REELS`, and `STORIES` media types.
4. Add a dedicated HTTP client wrapper with timeout, 429 cooldown handling, and token-redacted error logging behind a new ADR amendment.
5. Canary with a single approved `@unsolicited.lore.drops` post before flipping the default route from `buffer-agent-mcp`.
