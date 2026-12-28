# Support FAQ, Triage SLA & `@unsolicited.lore.drops` Policy

User-facing FAQ, support triage expectations, and Instagram posting authorisation policy / editorial charter for `meme.humza.website`.

Covers: **PRJ-5279**, **PRJ-5280** (FAQ, support inbox & triage SLA), **PRJ-5232**, **PRJ-5306**, **PRJ-5307** (`@unsolicited.lore.drops` authorisation policy, editorial charter, and no-personal-names guardrail).

---

## 1. Frequently Asked Questions (Export, Billing, Account & Anonymous Use)

### Anonymous Use
- **Do I need an account?** No. Browsing templates, editing text layers, BYO image uploads, deterministic captions (`$0`), and image exports work anonymously with no signup or login.
- **When do I need an API key or account?** Only for authenticated write workflows, managing saved resources you own, or automated agent access via scoped `meme_*` API keys.

### Export
- **Are exports free and watermark-free?** Yes. Client-side Canvas rendering is free by default and adds no watermark or forced branding overlay.
- **Why is my export blank or blocked?** A remote image may have tainted the browser canvas, or the uploaded file failed to decode. Re-upload a local PNG/JPEG/WebP file or choose one of the built-in original/CC0 templates.

### Billing & AI Spend Cap
- **How much does it cost to generate memes?** `$0` by default. `DEFAULT_AI_SPEND_CAP_USD = 0` (`packages/shared/src/policy.ts`) enforces a hard zero-spend default.
- **What happens if a feature needs paid AI?** Requests for `ai-caption`, `ai-image-draft`, or `ai-image-hd` are estimated first (`estimate_ai_cost`) and blocked unless a human explicitly approves spend above `$0`. Deterministic captions (`deterministic-caption`) always cost `$0`.
- **Will I be billed automatically?** No. There is no surprise auto-billing on the anonymous or deterministic path.

### Account & Data
- **Where are BYO uploads processed?** For anonymous editing, images are handled client-side in your browser so you can edit and export without signing in. Only upload images you have the right to use.
- **Can I delete a saved meme or revoke an API key?** Yes, authenticated owners can delete memes they own and revoke scoped `meme_*` API keys. Never share or commit keys.

---

## 2. Support Inbox & Triage SLA

Route user and operator reports to the project's designated support/issue intake channel (GitHub Issues on `Hum2a/meme` or the maintainer's configured support inbox). Do **not** post secrets, API keys, OAuth tokens, raw stack traces, or personal names in public reports.

### Triage Severity & Response Targets

| Severity | Scope | Initial Acknowledgement | Target Resolution / Mitigation |
| --- | --- | --- | --- |
| **SEV-1 (Critical)** | Site/API outage, D1/R2 failure, security/secret leak, or guardrail bypass | **15–30 min** (best effort) | Immediate rollback or containment; public update every 30 min |
| **SEV-2 (High)** | Degraded exports/uploads, broken MCP tool, or widespread `5xx` | **2 hours** | Fix or workaround same business day; update every 60 min |
| **SEV-3 (Normal)** | Non-blocking bug, template request, docs typo, or billing/FAQ question | **1 business day** | Triage into backlog with clear status |
| **SEV-4 (Low)** | Feature idea, polish, or general feedback | **3 business days** | Tracked for future prioritization |

For public status updates and postmortem process, see [HELP_AND_LAUNCH_RUNBOOK.md](./HELP_AND_LAUNCH_RUNBOOK.md) and [POSTMORTEM_TEMPLATE.md](../incidents/POSTMORTEM_TEMPLATE.md).

---

## 3. `@unsolicited.lore.drops` Posting Authorisation Policy

### Authorised Scope
Automated posting/queueing workflows are authorised **only** for:
- **Account:** `@unsolicited.lore.drops`
- **Content:** Memes created on `meme.humza.website` with generated captions (including `long-lore-drop` / long-description algorithm mode)
- **Route:** Dry-run packaging (`buildInstagramDryRunPackage` in `packages/shared/src/policy.ts`) and guarded queue tools (`schedule_meme`, `list_queue`, `reschedule_post`, `pause_queue`)

### Explicitly Not Authorised
- Any Instagram or social account other than `@unsolicited.lore.drops`
- Sending direct messages (DMs)
- Following, unfollowing, or bulk engagement automation
- Paid ad spend or boosted posts
- Cross-posting to other platforms without separate explicit authorisation

### Queue & Pause Controls
- `pause_queue` requires explicit `confirm: true` alongside `paused: true | false`.
- Default AI spend remains `$0`; paid generation requires explicit prior approval.

---

## 4. Editorial Charter & Safety Rules

1. **No personal names rule (mandatory):** Captions generated for or queued to `@unsolicited.lore.drops` **must not** contain personal names. Always run `checkCaptionSafety` / `check_caption_safety` (also enforced by `generate_caption` and `schedule_meme`).
2. **Situational, archival humor:** Keep lore-drop captions focused on relatable scenarios, software/internet culture, and absurd fictional framing rather than targeting real individuals.
3. **No harassment, threats, or doxxing:** Requests containing doxxing signals, private addresses, phone numbers, self-harm abuse, or targeted threats are blocked (`checkHarassmentRisk` in `packages/shared/src/ai-policy.ts`).
4. **Copyright & likeness respect:** Prefer original artwork, CC0/public-domain assets, or clear parody (`checkCopyrightPrompt`). Real-person photos require explicit likeness consent (`validateLikenessConsent`).
5. **Accessibility & format checks:** Target Instagram-compatible aspect ratios (`0.50–1.91`) and provide at least 12 characters of descriptive alt text (flagged by `buildInstagramDryRunPackage`).
6. **Zero secrets in content:** Never place tokens, keys, credentials, or private URLs inside memes, captions, or alt text.

---

## Related Documents

- Help Centre & launch runbook: [HELP_AND_LAUNCH_RUNBOOK.md](./HELP_AND_LAUNCH_RUNBOOK.md)
- Cloudflare deploy & token rotation: [CLOUDFLARE_DEPLOY_RUNBOOK.md](./CLOUDFLARE_DEPLOY_RUNBOOK.md)
- Asset & safety policy: [ASSET_AND_SAFETY_POLICY.md](../policies/ASSET_AND_SAFETY_POLICY.md)
- Legal, privacy & safety pack: [LEGAL_PRIVACY_AND_SAFETY_PACK.md](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md)
