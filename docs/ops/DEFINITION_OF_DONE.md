# Definition of Done & Ticket Hygiene

Operational standards for feature tickets, pull requests, releases, and ticket tracking on `meme.humza.website`.

Covers: **PRJ-5290**, **PRJ-5291**, **PRJ-5292**, **PRJ-5293** (feature DoD, PR DoD, release go/no-go, ticket hygiene).

---

## 1. Feature Ticket Definition of Done

A feature ticket is **Done** only when all applicable criteria are met:

- **Scope complete:** Behaviour matches the ticket acceptance criteria with no unapproved scope creep.
- **Guardrails honored:**
  - `$0` default AI spend cap preserved (`DEFAULT_AI_SPEND_CAP_USD = 0` in `packages/shared/src/policy.ts`).
  - `@unsolicited.lore.drops` scope and no-personal-names guardrail enforced for caption/queue changes (`checkCaptionSafety`).
  - No secrets, tokens, or personal data committed or logged.
- **Tests added/updated:** Unit or contract tests cover new logic and edge cases (`@meme/shared`, `@meme/api`, `packages/cli/meme-cli.test.mjs`, or `packages/sdk-python/test_humza_meme.py` as appropriate).
- **Verification green:** `npm run typecheck`, `npm test`, and `npm run build` pass locally and in CI.
- **Docs updated:** Relevant docs under `docs/` or `AGENTS.md` updated if endpoints, scripts, env vars, or policies changed.
- **Single-Worker compatibility:** Changes work inside the unified `meme` Worker (`apps/api/wrangler.jsonc`) without introducing extra required services unless documented via ADR.

---

## 2. Pull Request Definition of Done

Before merging any PR to `main`:

- **CI passes:** `.github/workflows/ci.yml` (`CI`) is green on Node 22 (`npm ci`, `npm run typecheck`, `npm test`, `npm run build`).
- **Focused diff:** Changes stay strictly within the ticket's file ownership; no unrelated reformatting or stray artifacts.
- **Clear summary:** PR description states what changed, why, which `PRJ-*` ticket(s) it closes, and exact verification commands run.
- **Security & policy check:**
  - No hardcoded credentials, API keys, or Cloudflare tokens.
  - Rate-limit, auth, and input-validation behaviour preserved on `/api/v1/*` and `/api/v1/mcp`.
  - No personal names in sample captions or test fixtures intended for `@unsolicited.lore.drops`.
- **Bundle budget checked** (for `apps/web` or `packages/shared` changes): `node scripts/check-bundle-size.mjs` passes (JS gzip `<= 250 KB`, CSS gzip `<= 35 KB`).
- **Migrations reviewed** (for D1 changes): SQL files under `apps/api/migrations/` are additive/backward-compatible and deployment workflow alignment is verified.

---

## 3. Release Go / No-Go Criteria

Confirm **all** items before declaring a production release **Go**:

| Gate | Requirement | Verification |
| --- | --- | --- |
| CI & build | `CI` workflow green on `main` | `.github/workflows/ci.yml` |
| Deploy | `Deploy to Cloudflare` completed cleanly | `.github/workflows/deploy.yml` |
| Smoke checks | All 6 live checks pass against `https://meme.humza.website` | `node scripts/smoke-test.mjs https://meme.humza.website` |
| Bindings healthy | `/api/v1/health` reports `d1`, `r2`, and `assets` healthy | Included in smoke test |
| AI spend cap | `/api/v1/stats` reports `defaultAiSpendCapUsd` = `0` | Included in smoke test |
| Bundle size | Within gzip limits | `node scripts/check-bundle-size.mjs` |
| Rollback ready | Previous Worker version known; `rollback.yml` runnable | `.github/workflows/rollback.yml` |

**No-Go triggers (hold or roll back immediately):**
- Any failing smoke test check on `https://meme.humza.website`.
- `5xx` spike or broken `d1` / `r2` / `assets` binding.
- Regression allowing paid AI calls without approval under the `$0` default cap.
- Regression bypassing the `@unsolicited.lore.drops` no-personal-names guardrail.
- Exposed secret or token (rotate immediately — see [CLOUDFLARE_DEPLOY_RUNBOOK.md](./CLOUDFLARE_DEPLOY_RUNBOOK.md)).

---

## 4. Ticket Hygiene

- **One outcome per ticket:** Keep `PRJ-*` tickets small, testable, and tied to a single deliverable.
- **Explicit status transitions:** Move tickets accurately (`Backlog` → `In Progress` → `In Review` → `Done`); do not mark `Done` with failing checks or unmerged work.
- **Link evidence:** Reference commit SHA, PR URL, or file paths and exact test/smoke-test results when closing a ticket.
- **No sensitive content:** Never paste tokens, credentials, private user details, or personal names in ticket titles, descriptions, or comments.
- **Log follow-ups separately:** File discovered bugs or out-of-scope improvements as new tickets instead of expanding active work silently.
