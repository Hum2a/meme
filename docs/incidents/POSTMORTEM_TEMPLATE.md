# Incident Postmortem Template

> **Ticket:** PRJ-4399 · Complete within 48 hours for Sev 1 / Sev 2 incidents.

- **Incident ID:** INC-YYYY-MM-DD-01
- **Severity:** Sev 1 (Outage) | Sev 2 (Degraded) | Sev 3 (Minor)
- **Date / Duration:**
- **Detected by:** Smoke test | Cloudflare Logs | User report | Agent
- **Affected Surface:** `meme.humza.website` | `/api/v1/*` | `/api/v1/mcp` | `/cdn/*` | D1 `meme-db` | R2 `meme-media`

## Timeline (UTC)
- `HH:MM` — Issue began
- `HH:MM` — Detected
- `HH:MM` — Mitigated / rolled back
- `HH:MM` — Resolved

## Root Cause
Describe the exact failure without blame.

## Impact
User/agent flows affected and duration.

## Verification Checklist
- [ ] `node scripts/smoke-test.mjs https://meme.humza.website` passes
- [ ] Cloudflare Worker Logs & Traces checked
- [ ] Rollback verified if applicable
- [ ] No secrets leaked in logs/commits

## Follow-Up Tickets
- [ ] `PRJ-XXXX` —
