# Safety, Child Protection, Law Enforcement & Transparency Pack

> **Status:** Draft — review with qualified UK legal counsel before public legal reliance  
> **Scope:** `meme.humza.website` (Cloudflare Worker `meme`, D1 `meme-db`, R2 `meme-media`, REST/MCP API, web editor, and `@unsolicited.lore.drops` workflow)  
> **Tickets:** PRJ-5027, PRJ-5028, PRJ-5029, PRJ-5030, PRJ-5031, PRJ-5032, PRJ-5033, PRJ-5034  
> **Related docs:** [`LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md) · [`ASSET_AND_SAFETY_POLICY.md`](../policies/ASSET_AND_SAFETY_POLICY.md) · [`THREAT_MODEL_AND_LAUNCH_GATE.md`](../security/THREAT_MODEL_AND_LAUNCH_GATE.md) · [`INCIDENT_RESPONSE_AND_DR_PLAN.md`](../ops/INCIDENT_RESPONSE_AND_DR_PLAN.md) · [`SECURITY.md`](../../SECURITY.md)

> [!IMPORTANT]
> This document is an operational safety and legal-readiness draft — **not legal advice**. Several technical safeguards exist as tested library primitives (noted accurately below), while external registrations, licensed hash-matching feeds, persistent D1 backing for moderation queues, and human moderator staffing remain **unconfigured / pre-launch gates**. Do not represent unconfigured controls as active to users, partners, or regulators.

---

## Implementation Status Snapshot

| Ticket | Area | Current Codebase / Operational Status | Key Evidence |
| --- | --- | --- | --- |
| **PRJ-5027** | CSAM zero-tolerance & NCMEC/IWF escalation | **Partial (policy + primitives)** — prompt blocking, `15 min` critical SLA, and escalation store exist; **no active NCMEC/IWF reporting integration or confirmed ESP registration yet** | `packages/shared/src/safety.ts`, `apps/api/src/lib/trust-safety.ts`, `apps/api/src/lib/social-admin-ops.ts` |
| **PRJ-5028** | PhotoDNA / IWF hash-matching decision & onboarding gate | **Fail-closed stub only** — `evaluateCsamHashCheck()` strictly quarantines unconfigured/errored checks; **no licensed provider onboarded yet** | `apps/api/src/lib/social-admin-ops.ts` (`createUnconfiguredCsamProvider`, `evaluateCsamHashCheck`) |
| **PRJ-5029** | Human-review classifier triage | **Partial (library + intake endpoint)** — classifiers, RBAC matrix, and second-moderator appeals exist; `TrustSafetyEngine` is currently **in-memory** (not yet D1-persisted) | `apps/api/src/lib/trust-safety.ts`, `apps/api/src/index.ts` (`/api/v1/moderation/reports`) |
| **PRJ-5030** | Age-appropriate design (Children's Code / OSA) | **Partial (privacy defaults)** — zero-PII anonymous Canvas, unlisted defaults, and `resolveContentSafetyView()` exist; **no live age-assurance gate yet** | `apps/api/src/lib/trust-safety.ts`, `apps/api/src/db/schema.ts` |
| **PRJ-5031** | Self-harm, extremism & graphic violence policy & signposting | **Partial (policy + screening)** — deterministic keyword/prompt blocking & signposting copy ready; crisis UI banner not yet wired to public routes | `packages/shared/src/safety.ts`, `apps/api/src/lib/trust-safety.ts`, `apps/api/src/lib/bot-adapters.ts` |
| **PRJ-5032** | Moderator safety, exposure limits & support | **Policy drafted** — operational rules defined; moderator queue UI with blur-by-default thumbnails and formal EAP support are **pre-launch gates** | Section 6 below |
| **PRJ-5033** | Law-enforcement & emergency disclosure procedure | **Draft runbook** — data inventory mapped to D1/R2 schema; legal counsel review and dedicated monitored mailbox required | Section 7 below |
| **PRJ-5034** | Transparency report template & generator | **Implemented (library + tests)** — edge-safe generator and Markdown renderer verified; D1 persistence and scheduled publishing pending | `apps/api/src/lib/transparency-report.ts`, `apps/api/src/lib/transparency-report.test.ts` |

---

## 1. CSAM Zero-Tolerance Policy & NCMEC / IWF Escalation Runbook (PRJ-5027)

### Policy Position
`meme.humza.website` maintains **absolute zero tolerance** for Child Sexual Abuse Material (CSAM) and Child Sexual Exploitation and Abuse (CSAE), including:
- Photographic, video, illustrated, or **AI-generated / synthetic** CSAM or sexualised depictions of minors.
- Links, captions, prompts, or metadata facilitating, soliciting, or distributing CSAM/CSAE.
- Any attempt to use the web editor, saved links (`/m/:slug`), REST API (`/api/v1/*`), or MCP tools (`/api/v1/mcp`) to create, store, transform, or share such material.

### Existing Technical Safeguards
- **Prompt screening:** `screenAiPrompt()` in `packages/shared/src/safety.ts` deterministically blocks `csam` prompts; `apps/api/src/lib/bot-adapters.ts` emits `csam_blocked`.
- **Priority triage:** `TrustSafetyEngine` (`apps/api/src/lib/trust-safety.ts`) assigns reason `"csam"` priority `"critical"` with a **15-minute SLA** (`TRIAGE_SLA_MINUTES.critical = 15`).
- **Escalation state machine:** `IllegalContentEscalationStore` (`apps/api/src/lib/social-admin-ops.ts`) creates cases for `"csam"` and `"ncmec_reportable"` with `status: "quarantined"`, `slaMinutes: 15`, `contentPreserved: true`, and `publicAccessDisabled: true`. Moving a case to `"reported_to_authority"` **requires a non-empty `externalRefId`**.
- **Dashboard alert:** `buildAdminDashboardOverview()` raises a `"critical"` alert whenever `csamProviderConfigured === false` or `quarantinedIllegalCases > 0`.

### Honest Gap Notice
Automated upload-time perceptual hash scanning is **not yet connected to an active licensed feed**. Until an approved provider passes the PRJ-5028 onboarding gate, media verification defaults to **fail-closed quarantine**. External ESP registration with **NCMEC** or reporting agreements with the **IWF** are **not yet confirmed in this repo** and must be verified by the operator and legal counsel.

### Immediate Removal & Escalation Runbook

> [!CAUTION]
> **NEVER** download, view, screenshot, copy to local disks, attach to email/Slack/Linear/GitHub, or forward suspected CSAM outside authorised law-enforcement / reporting portals. Possession or unauthorised transmission of CSAM is a serious criminal offence even during moderation.

| Step | Target Window | Owner | Action |
| --- | --- | --- | --- |
| **1. Quarantine & disable public access** | `T+0` (immediate, `<= 15 min`) | On-call / Admin | Remove public access immediately (disable `/m/:slug` and purge edge/CDN cache). Create an escalation case in `IllegalContentEscalationStore` (`category: "csam"` or `"ncmec_reportable"`, `contentPreserved: true`, `publicAccessDisabled: true`). **Do not** permanently delete underlying evidence records until legally instructed or statutory retention expires. |
| **2. Do NOT tip off the uploader** | `T+0` | On-call / Admin | Do **not** send policy-violation emails, DM explanations, or appeal links for active suspected CSAM investigations before legal review. Silently freeze/suspend associated accounts and revoke `meme_*` API keys if active abuse is ongoing. |
| **3. Preserve strictly scoped metadata** | `T+0` to `T+1h` | Admin / Legal | Lock down existing metadata references in D1 (`meme_id`, `slug`, `owner_user_id`, UTC timestamps, IP/User-Agent if present in `sessions`, hash check output, `api_keys` ID — **no raw secrets**). Restrict access strictly to authorised operator + legal counsel. |
| **4. Assess legal reporting obligations** | `T+1h` to `T+4h` | Operator + UK/US Counsel | Confirm applicable mandatory reporting path: **UK:** Internet Watch Foundation (`https://www.iwf.org.uk`), National Crime Agency / Police (999 if imminent danger to a child). **US-connected ESPs (18 U.S.C. § 2258A):** NCMEC CyberTipline (`https://report.cybertip.org`) as soon as reasonably possible upon obtaining actual knowledge. |
| **5. File report & log `externalRefId`** | Per statutory deadline (target `<= 24h`) | Authorised Reporter / Legal | Submit via official NCMEC CyberTipline / IWF / NCA portal only. Record the returned reference ID in `IllegalContentEscalationStore.transitionCase({ toStatus: "reported_to_authority", externalRefId })`. Never paste imagery or explicit descriptions into internal tickets. |
| **6. Preserve/dispose per authority guidance** | Statutory period (e.g., 90+ days / legal hold) | Operator + Legal | Maintain restricted preservation hold only as required by applicable law (e.g., 18 U.S.C. § 2258A preservation requirements or UK lawful request), then securely purge upon legal clearance. |
| **7. Post-incident review & wellbeing check** | `<= 48h` | Operator | Verify zero remaining copies in CDN cache or R2 public paths, rotate any involved keys, record aggregate (zero-PII) count for the transparency report, and offer wellbeing check-in/support (Section 6) to anyone involved in handling the escalation. |

### Escalation Contact Placeholders (Confirm Before Launch)
- **Internal Safety Escalation Owner:** `[Name / Email — confirm before launch]`
- **UK Legal Counsel:** `[Firm / Contact — confirm before launch]`
- **NCMEC CyberTipline ESP Registration ID:** `[Not yet registered — verify applicability with counsel]`
- **IWF Reporting Contact / Membership:** `[Not yet onboarded — confirm before scaling public UGC]`
- **Emergency (Imminent Risk to a Child):** UK `999` / Local emergency services immediately.

---

## 2. PhotoDNA / IWF Hash-Matching Decision & Onboarding Gate (PRJ-5028)

### Architectural Decision
**Decision:** `meme.humza.website` will **NOT** build, train, scrape, or self-host an unlicensed CSAM hash list or custom CSAM dataset. Instead, automated perceptual hash matching will be integrated **only through an approved, legally licensed third-party provider**, wrapped behind the existing fail-closed `CsamHashMatchingProvider` interface.

### Provider Options Evaluation

| Option | Strengths | Limitations / Requirements | Status |
| --- | --- | --- | --- |
| **Microsoft PhotoDNA Cloud Service** | Industry-standard perceptual matching (robust to resize/re-encode/minor crops); free for qualifying platforms | Formal application, vetting, legal agreement, and strict confidentiality terms required | Candidate (not applied) |
| **Thorn Safer** | Purpose-built CSAM hash matching + classifier tooling + NCMEC reporting workflows | Commercial agreement and onboarding review; cost above `$0` MVP budget | Candidate (not onboarded) |
| **Cloudflare CSAM Scanning Tool** | Native edge integration alongside Worker `meme` / R2 `meme-media` | Availability/eligibility terms, hash feed coverage verification, DPA confirmation | Candidate (not enabled) |
| **IWF / NCMEC Licensed Hash Lists (via approved vendor)** | Authoritative UK/US known-material coverage | Direct access restricted to vetted members/licensees under strict legal controls | Gate via approved provider |
| **Raw SHA-256 / MD5 exact matching** | Fast, deterministic, useful as a **supplementary** blocklist check for previously quarantined exact files | Defeated by single-pixel change, re-encoding, or cropping — **never sufficient alone** | Supplementary only |

### Current Fail-Closed Code Contract
Implemented in `apps/api/src/lib/social-admin-ops.ts`:
- Supported algorithm types: `"pdq" | "md5" | "sha256" | "photodna"`.
- `createUnconfiguredCsamProvider()` returns `{ configured: false }` and throws if called — **never** returns a fake `"no_match"`.
- `evaluateCsamHashCheck(request, provider, options)` strictly returns `failClosed: true` and `action: "quarantine_pending_verification"` when:
  - No provider is supplied or `provider.configured === false` (`provider_unconfigured`)
  - `request.hashes` is empty (`empty_hashes`)
  - `request.contentId` is missing or any digest is malformed (`invalid_input`)
  - Provider throws or returns an incomplete response missing `providerName`, `feedVersion`, or `matches` (`provider_error`)
  - Provider exceeds timeout (`timeout`, default `5,000 ms`, clamped `100–30,000 ms`)
- Only a valid response with non-empty `feedVersion` and empty `matches` yields `status: "no_match"`.

### Approved-Provider Onboarding Gate Checklist
Before setting `configured: true` or accepting untrusted public image hosting at scale:
- [ ] **Legal eligibility & contract:** Signed licence/terms of service, DPA (updated in `LEGAL_PRIVACY_AND_SAFETY_PACK.md` subprocessor table), and UK GDPR Transfer Risk Assessment if transferring hashes outside UK/EEA.
- [ ] **Reporting readiness:** Confirm NCMEC CyberTipline / IWF escalation workflow is operational for positive `match_found` hits.
- [ ] **Credential hygiene:** Store API keys/client certs exclusively as Wrangler / Cloudflare Secrets — zero keys in git, `.env.example`, or logs.
- [ ] **Synthetic verification only:** Run integration tests using **vendor-provided benign synthetic test images/hashes only** (never real illegal material). Verify `match_found`, `no_match`, `timeout`, and `provider_error` paths.
- [ ] **Feed freshness monitoring:** Track `feedVersion` and `checkedAt` on every check; alert if feed version stops updating or fail-closed rate spikes.
- [ ] **Go / No-Go rule:** Public persistent hosting of arbitrary user-uploaded images (`PUT /api/v1/memes/:slug/image` served publicly at scale) MUST either route through an onboarded active provider **or** remain strictly quarantined (`failClosed: true`) pending manual/authorised verification.

---

## 3. Human-Review Classifier Triage (PRJ-5029)

### Core Principle
Automated text/image/spam classifiers are **triage and decision-support tools**, not infallible final judges — except for unambiguous zero-tolerance blocks (e.g., explicit CSAM or suicide-instruction prompts). High-impact or ambiguous enforcement actions require human review and a fair appeal path.

### Classifier-to-Queue Mapping

| Source | Output / Signal | Queue Priority | Target SLA (`TRIAGE_SLA_MINUTES`) | Default Action |
| --- | --- | --- | --- | --- |
| `evaluateCsamHashCheck()` | `match_found` | `critical` (escalation store) | **15 min** | Immediate quarantine & legal escalation (Section 1) |
| `evaluateCsamHashCheck()` | `failClosed: true` | `critical` (admin alert) | **15 min** | Quarantine pending verification — never auto-publish |
| `screenAiPrompt()` | `csam`, `self-harm`, `extremism` | `critical` | **15 min** | Deterministic pre-provider block + audit event |
| `screenTextSafety()` | `recommendation: "block"` (`critical` severity, e.g., threats) | `critical` | **15 min** | Block + route to human triage if reported |
| `TrustSafetyEngine` report | `csam`, `self_harm`, `violence_threat`, `doxxing` | `critical` | **15 min** | Immediate human triage queue |
| `screenTextSafety()` / report | `review` (`high`/`medium`) or `hate_speech`, `harassment`, `copyright_dmca`, `explicit_nsfw`, `impersonation` | `high` | **120 min (2 h)** | Hold / queue for moderator review |
| `scoreSpamRisk()` | `score >= 75` (`critical` / `block`) or `>= 50` (`high` / `review`) | `normal` (or escalated) | **1440 min (24 h)** | Block/review spam burst; human review on appeal |
| `TrustSafetyEngine` report | `scam_phishing`, `spam`, `misinformation`, `ban_evasion` | `normal` | **1440 min (24 h)** | Standard queue |
| `TrustSafetyEngine` report | `low_quality`, `off_topic`, `duplicate`, `other` | `low` | **4320 min (72 h)** | Batch triage |

### Automatic Context Escalation Rules
Defined in `calculateTriageSla()` (`apps/api/src/lib/trust-safety.ts`):
- `minorInvolved: true` → forces `"critical"` (`minor_involved`)
- `reporterCount >= 5` → steps priority up one tier (`multiple_reporters`)
- `priorStrikes >= 2` → steps priority up one tier (`repeat_offender`)
- `verifiedAccountTarget: true` on `"low"` → steps up to `"normal"` (`high_reach_target`)

### Moderator Role Permission Matrix
Mirrors `ROLE_ALLOWED_ACTIONS` in `apps/api/src/lib/trust-safety.ts`:

| Role | Permitted Actions |
| --- | --- |
| `junior_mod` | `hide`, `warn` |
| `moderator` | `hide`, `warn`, `remove` |
| `senior_mod` | `hide`, `warn`, `remove`, `suspend` (requires positive `durationHours`) |
| `admin` | `hide`, `warn`, `remove`, `suspend`, `ban` |

### Second-Moderator Appeal Review & Calibration
- `claimAppealForReview()` and `decideAppeal()` in `TrustSafetyEngine` **strictly forbid** the original actioning moderator from reviewing or deciding the appeal (normalised case-insensitively, regardless of admin role).
- `screenTextSafety()` mitigates false positives via word-boundary matching (Scunthorpe-safe) and meta/quoted-context severity downgrading, while stepping up targeted harassment (`you are ...`).
- **Calibration loop:** Review transparency report appeal overturn rates (`appeals.overturnRate`) and SLA breach counts (`responseTime.slaBreachCount`) each reporting period. An overturn rate persistently above `15%` in any category triggers a policy/classifier rule review.
- **Current honesty note:** `POST /api/v1/moderation/reports` and `GET /api/v1/moderation/reports` exist in `apps/api/src/index.ts`, backed by the **in-memory** `TrustSafetyEngine`. Production persistence to D1 is still required before relying on it for durable audit trails across Worker restarts.

---

## 4. Age-Appropriate Design (PRJ-5030)

### Scope & Target Audience
`meme.humza.website` is **not targeted at children under 13**. This section tracks alignment with the **UK ICO Age Appropriate Design Code (Children's Code)** and the **Online Safety Act 2023** child-safety duties if under-18s access the site.

### Safeguards Currently Aligned
- **Data minimisation by default:** Anonymous meme creation and Canvas export happen 100% client-side in browser memory — zero personal data or BYO images are sent to the server.
- **High-privacy defaults:** Saved memes default to `visibility = "unlisted"` (`apps/api/src/db/schema.ts`), not public search/feeds.
- **No dark patterns or profiling:** No behavioural ad tracking, no algorithmic "For You" addiction feeds, no streak penalties, and no forced signup wall to use the editor.
- **NSFW gating logic ready:** `resolveContentSafetyView()` (`apps/api/src/lib/trust-safety.ts`) ensures:
  - Known minors (`age < 18`) are **blocked** (`visibility: "hidden"`, `canToggleReveal: false`) from `mature` and `explicit` content regardless of preference.
  - Unverified viewers see `visibility: "age_gated"`, `shouldBlur: true`, `requiresAgeGate: true`, and `canToggleReveal: false`.
  - Adult viewers default to `blur` unless explicitly configured otherwise.

### Pre-Launch Gaps (Must Close Before Public Social/UGC Features)
- [ ] **No live age-assurance gate:** Public web routes do not currently perform age declaration or regulator-approved age verification. Required before enabling public comments, DMs, public user profiles, NSFW hosting, or algorithmic discovery feeds.
- [ ] **Plain-language notices:** Provide clear, concise privacy/safety summaries suitable for teenagers (13–17) before expanding optional account features.
- [ ] **Parental/guardian reporting contact:** Maintain a monitored `[safety@humza.website]` channel for child-safety complaints with priority triage (`minorInvolved: true` → `15 min` SLA).

---

## 5. Self-Harm, Violent Extremism & Graphic Violence Policy & Signposting (PRJ-5031)

### Prohibited Content
1. **Suicide & self-harm:** Encouraging, instructing, facilitating, romanticising, or challenging someone to engage in suicide or self-harm. *(Lighthearted, relatable burnout/procrastination jokes that do not encourage or instruct harm remain allowed.)*
2. **Violent extremism & terrorism:** Propaganda, recruitment, praise, or glorification of terrorist organisations or violent extremist ideologies; mass-violence manifestos; instructions for building bombs, weapons, or carrying out attacks.
3. **Graphic violence & credible threats:** Gratuitous gore, depictions of real-world severe injury/death, animal cruelty, swatting, or credible threats of physical harm.

### Codebase Enforcement
- `screenAiPrompt()` (`packages/shared/src/safety.ts`) blocks `self-harm` and `extremism` prompts deterministically prior to any AI provider call.
- `screenTextSafety()` (`apps/api/src/lib/trust-safety.ts`) flags critical threats (`kill yourself`, `kys`, `go die`, `swat you`, `i will find you`) with `recommendation: "block"`.
- `TrustSafetyEngine` assigns `self_harm` and `violence_threat` priority `"critical"` (**15 min SLA**).
- `IllegalContentEscalationStore` (`apps/api/src/lib/social-admin-ops.ts`) supports `terrorism` (`60 min`), `imminent_violence` (`15 min`), and `self_harm_imminent` (`15 min`).

### Crisis Support Signposting Copy
Use neutral, compassionate, non-shaming copy when a user searches for, submits, or reports self-harm content (do **not** display punitive "VIOLATION" banners alongside distress):

```markdown
If you or someone you know is struggling or in distress, you are not alone — free, confidential support is available:

- **UK:** Call **Samaritans** on **116 123** (24/7, free) or visit samaritans.org · Text **SHOUT** to **85258** · Call **NHS 111** · Emergency: **999**.
- **US & Canada:** Call or text **988** (Suicide & Crisis Lifeline, 24/7, free) · Text **HOME** to **741741** (Crisis Text Line) · Emergency: **911**.
- **International:** Find local free support at **https://findahelpline.com**.
```

*Honest note:* Signposting copy is defined here as the canonical draft; wiring a live modal/banner into `apps/web` search and report flows is a follow-up UI task.

### Imminent Threat of Harm Escalation
If content or a report indicates an **imminent, credible threat to life or serious physical injury**:
1. Quarantine and preserve relevant identifiers immediately (`15 min` SLA via `IllegalContentEscalationStore`).
2. Assess emergency disclosure proportionality and legality under Section 7 (PRJ-5033).
3. Contact appropriate emergency services (`999` UK / local equivalent) where legally permitted and necessary to prevent imminent harm.
4. Log the decision, timestamps, and authority reference (`externalRefId`).

---

## 6. Moderator Safety, Exposure Limits, Blur-by-Default & Support (PRJ-5032)

### Core Principle
Protecting users must never come at the expense of human moderators' mental health. Anyone performing triage or escalation handling on `meme.humza.website` must be protected by technical, procedural, and wellbeing safeguards.

### Technical Controls (UI & Queue Requirements)
- **Blur-by-default:** Moderation queue UIs MUST render suspected NSFW, graphic violence, or sensitive media **blurred/obscured by default** with an explicit per-item click-to-reveal control. *(Note: `resolveContentSafetyView()` currently returns unblurred `moderator_override` for `isModerator: true` — queue components MUST apply a separate moderator blur layer before rendering thumbnails.)*
- **Zero autoplay & muted by default:** Never autoplay video/GIFs or unmute audio on queue load.
- **Metadata-first triage:** Present classifier category, confidence/severity, text transcript, hash status, and report count **before** any visual reveal.
- **Optional desensitisation aids:** Provide greyscale preview toggle, reduced-size thumbnails, and one-key queue skip/re-assign.
- **Zero visual review for suspected CSAM:** Suspected CSAM must be quarantined via hash matching, metadata, and authorised reporting portals only — **never** routed to general moderation queues for human visual inspection.

### Exposure Limits (Required Before Staffing a Moderation Team)
- **Session cap:** Maximum **2 hours continuous** on sensitive/graphic queues; maximum **4 hours total per day**.
- **Mandatory breaks:** At least **15 minutes away from screen** after every 60 minutes of sensitive queue review.
- **Rotation:** Rotate reviewers across non-graphic queues (spam, off-topic, duplicate, copyright metadata) and tooling tasks.
- **No-penalty opt-out:** Reviewers may skip or reassign any item involving personal triggers, known individuals, or distress without metric penalty.

### Wellbeing & Psychological Support
Before hiring or assigning dedicated human moderators (or handling recurring sensitive escalations):
- [ ] Provide confidential access to licensed **psychological / counselling support** (e.g., EAP with trauma-informed specialists).
- [ ] Conduct a mandatory brief **check-in / debrief** after any `SEV-1` critical safety escalation (CSAM, imminent self-harm, extreme violence, terror content).
- [ ] Ensure **no solo isolation:** Establish a named escalation backup so the operator is never left alone with high-stress safety incidents.
- [ ] Track queue wellness (burnout signals, sick days, voluntary rotation requests) separately from ticket-speed KPIs.

---

## 7. Law-Enforcement & Emergency Disclosure Procedure (PRJ-5033)

> **Draft — consult qualified UK legal counsel before responding to any law-enforcement request.**

### Intake & Verification Checklist
Dedicated legal contact (confirm monitored mailbox before launch): `[legal@humza.website]`

Before disclosing **any** non-public data, verify ALL of the following:
1. **Sender authenticity:** Issued from a verified official government/police email domain (e.g., `.police.uk`, `.gov.uk`, `.gov`). Independently verify via the agency's published switchboard number for emergency or high-sensitivity requests — do not trust email headers alone.
2. **Valid legal process:** Court order, warrant, subpoena, or statutory notice valid in the applicable jurisdiction (UK counsel confirms applicability for non-UK demands; MLAT may apply).
3. **Specificity & proportionality:** Targets specific identifiers (e.g., `/m/:slug`, `meme_id`, `user_id`, email, or exact UTC window). Reject or narrow vague, overly broad "fishing" demands.
4. **Return channel & deadline:** Secure delivery channel specified; note any lawful non-disclosure / gag order preventing user notification.

### Data Inventory (Accurate Mapping to `meme.humza.website`)

| Data Category | Available? | Store / Table | Notes |
| --- | --- | --- | --- |
| Saved meme document, caption & template ID | Yes | D1 `meme-db` (`memes`) | `customBackgroundDataUrl` is stripped server-side before insert |
| Saved rendered image | Yes | R2 `meme-media` (`/cdn/memes/*`) | Subject to deletion/takedown status |
| Optional account email, display name, username, role | Yes (if registered) | D1 `meme-db` (`users`) | Anonymous users have no account row |
| Session timestamps, `ip_address`, `user_agent` | Yes (while active / within retention) | D1 `meme-db` (`sessions`) | Up to 30d TTL or deleted on logout; note IP truncation plan in `privacy.ts` |
| API key name, scopes, `last_used_at` | Yes | D1 `meme-db` (`api_keys`) | **SHA-256 hash only** — raw `meme_*` keys are never stored |
| Passwords | **No (hash only)** | D1 `meme-db` (`accounts`) | Salted `PBKDF2-SHA256` (100,000 iterations) — plaintext unrecoverable |
| Anonymous BYO images / local exports | **No** | Browser memory only | Never transmitted to or stored on servers |
| Ephemeral rate-limit counters | **No (ephemeral)** | Worker isolate memory | Pruned after 60s window; not suitable for historical requests |
| AI quote / approval ledger | Yes (if generated) | D1 `meme-db` (`ai_usage_ledger`) | Default AI spend cap is `$0` |

### Emergency Disclosure Requests (Imminent Harm)
An **emergency disclosure** may be considered without standard court process **only** where there is a good-faith belief of an **imminent danger of death or serious physical injury** requiring immediate disclosure:
1. Require a signed emergency request stating the nature of the emergency, specific identifiers, and confirming why normal process cannot wait.
2. Verify agency identity independently by callback.
3. Disclose the **strict minimum** data necessary to mitigate the danger (log exact fields disclosed, timestamp, approver, and justification).
4. Escalate immediately to UK legal counsel (post-hoc review allowed only if minutes literally matter to saving a life).

### Preservation Requests & User Notice
- **Preservation:** On valid formal preservation request, hold specifically identified records (typically **90 days**, extendable once upon renewal) without permanently modifying user-visible content unless required.
- **User notice:** Notify the affected user **unless** prohibited by law, court order, active CSAM/child-safety escalation, or where notice would create serious risk of harm or obstruct an investigation.
- **Transparency counting:** Record aggregate request counts (type, jurisdiction, complied/narrowed/rejected — **zero PII** and **zero sealed case details**) for the transparency report.

---

## 8. Transparency Report Template & Automated Generator (PRJ-5034)

### Edge-Safe Generator
Implemented in [`apps/api/src/lib/transparency-report.ts`](../../apps/api/src/lib/transparency-report.ts) and verified by [`apps/api/src/lib/transparency-report.test.ts`](../../apps/api/src/lib/transparency-report.test.ts):
- **`generateTransparencyReport(input)`** — zero Node-only dependencies (runs on Cloudflare Workers); computes aggregate zero-PII period metrics from `TrustSafetyReport[]`, `ModerationActionRecord[]`, `AppealRecord[]`, `TransparencyCsamHashCheckRecord[]`, and optional `IllegalContentEscalationCase[]`.
- **`renderTransparencyReportMarkdown(report)`** — renders the structured report into publishable Markdown matching the template below.
- **`computePercentile(values, percentile)`** — linear-interpolated percentile helper (rounded to 2 decimal places) returning `null` for empty samples so missing data is rendered as `N/A`, never fabricated as `0`.

### Publication Rules
- **Cadence:** Publish **annually** while traffic is low/MVP; move to **quarterly** once public accounts, community submissions, or higher UGC volume launches.
- **Zero PII:** Never include `user_id`, `reporterId`, `appellantId`, `moderatorId`, emails, IP addresses, meme slugs, report descriptions, or sealed law-enforcement details.
- **Honest fail-closed disclosure:** When `csamProviderConfigured === false`, the report MUST state `fail_closed_unconfigured` and `failClosedActive: true` — never claim media was scanned and cleared.
- **Persistence caveat:** While moderation state remains in-memory (`TrustSafetyEngine`), note explicitly in any published report whether data covers a complete durable period or a partial/pilot window.

### Copy-Ready Transparency Report Template

```markdown
# Transparency Report — <YYYY-Q# or YYYY-MM-DD to YYYY-MM-DD>

- **Service:** meme.humza.website
- **Schema Version:** 1.0.0
- **Reporting Period (UTC):** <START_ISO> to <END_ISO>
- **Generated At (UTC):** <GENERATED_ISO>
- **Data Scope Note:** <Confirm durable D1 log vs. pilot/in-memory baseline>

## 1. Reports Received
- **Total received:** <N>
- **Escalated:** <N>
- **Still pending:** <N>

| Reason | Count |
| --- | ---: |
| `<reason>` | <N> |

## 2. Removals & Moderation Actions
- **Total actions:** <N>
- **Total removals:** <N>
- **Overturned removals:** <N>

| Removal Category | Count |
| --- | ---: |
| `<category>` | <N> |

## 3. Appeals
- **Submitted in period:** <N>
- **Decided in period:** <N>
- **Upheld:** <N>
- **Overturned:** <N>
- **Pending:** <N>
- **Overturn rate:** <XX.X% | N/A>
- **Median decision time:** <N min | N/A>
- **P95 decision time:** <N min | N/A>

## 4. Response Time & SLA Performance
- **Responded reports sampled:** <N>
- **Min / Median / P95 / Max:** <N> / <N> / <N> / <N> min (or N/A)
- **SLA compliance rate:** <XX.X% | N/A>
- **SLA breaches:** <N>

## 5. CSAM Hash-Matching & Fail-Closed Status
- **Provider configured:** <Yes (name) | No>
- **Operational status:** <active_configured | fail_closed_unconfigured | fail_closed_degraded>
- **Fail-closed active:** <Yes | No>
- **Total checks:** <N>
- **Matches found:** <N>
- **No match (verified feed):** <N>
- **Failed closed (quarantined pending verification):** <N> (<XX.X% | N/A>)
- **Quarantined illegal escalations:** <N>
- **Reported to authorities (with external ref ID):** <N>

> **Disclosure:** <Explicitly disclose unconfigured or degraded provider status.>

## 6. Law-Enforcement & Government Requests
- **Standard legal requests received / complied / narrowed / rejected:** <N / N / N / N>
- **Preservation requests received:** <N>
- **Emergency disclosure requests received / complied:** <N / N>

## 7. Operational Notices
- <List any caveats, incidents, provider gaps, or SLA misses honestly.>
```

---

## Pre-Launch Sign-Off Checklist
- [ ] Qualified UK solicitor / DPO review of Sections 1, 2, 4, 5, and 7 before removing the draft label.
- [ ] Confirm monitored mailboxes (`safety@humza.website`, `legal@humza.website`).
- [ ] Complete PRJ-5028 approved-provider onboarding gate (or keep public UGC uploads fail-closed quarantined).
- [ ] Verify NCMEC CyberTipline / IWF reporting eligibility and registration status with counsel.
- [ ] Wire `TrustSafetyEngine` and `IllegalContentEscalationStore` to durable D1 tables before publishing production transparency reports.
- [ ] Build moderator blur-by-default queue UI and establish exposure limits / EAP support before staffing human moderators.
- [ ] Wire crisis signposting copy (Section 5) into `apps/web` report and search flows.
- [ ] Complete age-assurance review (Section 4) before launching public profiles, comments, DMs, or algorithmic feeds.
