# Legal, Privacy & Safety Policy Pack

> **Status:** Draft — review before public legal reliance  
> **Scope:** `meme.humza.website` (single Cloudflare Worker `meme`, D1 `meme-db`, R2 `meme-media`, REST/MCP API, and `@unsolicited.lore.drops` publishing workflow)  
> **Tickets:** PRJ-5052, PRJ-5059, PRJ-5060, PRJ-5062, PRJ-5063, PRJ-5065  
> **Related docs:** [`ASSET_AND_SAFETY_POLICY.md`](./ASSET_AND_SAFETY_POLICY.md) · [`SECURITY.md`](../../SECURITY.md) · [`INCIDENT_RESPONSE_AND_DR_PLAN.md`](../ops/INCIDENT_RESPONSE_AND_DR_PLAN.md) · [`INFRA_SECURITY_AND_OPS.md`](../architecture/INFRA_SECURITY_AND_OPS.md)

> [!IMPORTANT]
> Legal sections in this document are operational **drafts — review before public legal reliance** (qualified UK solicitor / DPO review recommended before publishing as binding public terms or privacy notices, especially before enabling paid tiers, OAuth, or public accounts at scale). This pack contains **zero secrets, credentials, or tokens**.

---

## 1. UK GDPR Lawful Bases & ROPA (PRJ-5052)

> **Draft — review before public legal reliance**

### Controller & Key Facts
- **Service:** `meme.humza.website` (human web editor + REST/MCP API).
- **Controller:** `[Operator legal name / entity — confirm before publication]`
- **Contact / Privacy Email:** `[privacy@humza.website — confirm mailbox is monitored]`
- **UK Supervisory Authority:** Information Commissioner's Office (ICO) — `https://ico.org.uk`
- **Data minimisation baseline:** Anonymous meme creation and Canvas export store **zero** personal data on the server. BYO images for anonymous creation stay client-side in the browser. Default AI spend cap is **`$0`** (paid endpoints require explicit approval).

### Record of Processing Activities (ROPA)

| Activity | Data Categories | Store / Location | UK GDPR Art. 6 Lawful Basis | Retention | Safeguards / Notes |
| --- | --- | --- | --- | --- | --- |
| **Anonymous meme creation & export** (browser Canvas PNG/JPEG/WebP) | None sent to server (local-only text & BYO images) | Browser memory only | N/A (no server-side personal data processing) | Until tab closes / user clears | No forced signup, no watermark, no tracking cookies |
| **Saving & sharing memes** (`POST /api/v1/memes`, `PUT /api/v1/memes/:slug/image`) | MemeDocument JSON, caption text, template ID, optional `owner_user_id`, rendered image | D1 `meme-db` (`memes`), R2 `meme-media` (`/cdn/memes/*.png`), `WEUR` (`LHR`) | **Contract** (providing requested save/share URL) / **Legitimate interests** (unlisted link hosting) | Until deleted by owner (`DELETE /api/v1/memes/:slug`) or retention sweep | `customBackgroundDataUrl` stripped server-side before D1 insert; `8 MB` R2 upload cap |
| **Optional user accounts** (`POST /api/v1/auth/register`, `login`) | Email, optional display name/username, role, verification token, salted password hash | D1 `meme-db` (`users`, `accounts`, `verifications`) | **Contract** (Art. 6(1)(b)) — account creation & authentication | While account is active; delete on erasure request | `PBKDF2-SHA256` (100,000 iterations) + constant-time comparison; no plaintext passwords |
| **Sessions & authentication security** (`meme_session` cookie) | Random session token, `user_id`, expiry, IP address (`cf-connecting-ip`), User-Agent | D1 `meme-db` (`sessions`) | **Contract** (keeping user signed in) & **Legitimate interests** (session security / abuse prevention) | 30 days max TTL, or deleted immediately on `/api/v1/auth/logout` | `HttpOnly`, `Secure`, `SameSite=Lax`; never cached (`private, no-store`) |
| **Agent API keys & MCP access** (`/api/v1/auth/api-keys`, `/api/v1/mcp`) | Key name, SHA-256 hash of `meme_*` key, scopes JSON, `last_used_at` | D1 `meme-db` (`api_keys`) | **Contract** (providing API/MCP access requested by user) | Until revoked (`DELETE /api/v1/auth/api-keys/:id`) | Raw key shown once at creation; only SHA-256 hash stored |
| **Rate limiting & abuse protection** (`/api/v1/*`) | Ephemeral hashed session/key prefix or client IP in isolate memory | Worker isolate memory (non-persistent v1 token bucket) | **Legitimate interests** (Art. 6(1)(f)) — service stability & abuse defence | Ephemeral (pruned after window, default 60s) | Exempt: `/api/v1/health`, `/api/v1/ready`; returns HTTP `429` + `Retry-After` |
| **AI cost estimation & usage ledger** (`/api/v1/ai/estimate`) | `user_id` (nullable), generation kind, provider, estimated USD cost, approver, status | D1 `meme-db` (`ai_usage_ledger`) | **Legitimate interests** / **Legal obligation** (financial & approval audit trail) | Up to 6 years if billing/paid spend occurs; 90 days for `$0` quotes (TBD) | Default cap `$0` — paid calls blocked (`402 approval_required`) without approval |
| **`@unsolicited.lore.drops` posting queue** | Meme ID, caption, alt text, scheduled timestamp, status | D1 `meme-db` (`ig_queue_items`) | **Legitimate interests** (operating owned brand account) | Operational lifecycle; purge rejected/draft items periodically | No-personal-names caption validator enforced prior to export/queueing |
| **Operational logs & traces** | HTTP method/path, status code, latency, error diagnostics, edge metadata | Cloudflare Workers Observability / Traces | **Legitimate interests** (reliability, security, incident response) | Per Cloudflare plan retention (default short-window) | Do not log passwords, raw API keys, cookies, or full request bodies with PII |

### Additional UK GDPR Notes
- **Special category data (Art. 9):** Not intentionally collected. Users must not upload sensitive personal data (health, biometric, racial/ethnic origin, etc.) into memes, captions, or alt text.
- **Children:** Service is not targeted at children under 13. Review UK Age Appropriate Design Code (Children's Code) obligations before enabling public social profiles, comments, or algorithmic feeds.
- **Data Subject Rights (target SLA: 1 calendar month):**
  - *Access & Portability:* Export saved memes directly as `MemeDocument` JSON via UI or `GET /api/v1/memes/:slug`; manual export for account rows on verified request.
  - *Erasure:* Users can delete owned memes (`DELETE /api/v1/memes/:slug`) and revoke API keys; account deletion cascades across `sessions`, `accounts`, and `api_keys` (and sets `memes.owner_user_id` to `NULL` — review whether associated memes should also be deleted on request).
  - *Rectification / Objection / Restriction:* Handled via `[privacy@humza.website]` with identity verification proportional to the account.
- **Automated decision-making (Art. 22):** None producing legal or similarly significant effects. The no-personal-names caption check is a safety filter, not profiling of users.

---

## 2. Subprocessors & International Transfers (PRJ-5059)

> **Draft — review before public legal reliance**

### Current Subprocessors

| Subprocessor | Role / Processing | Data Shared | Primary Location / Residency | Status |
| --- | --- | --- | --- | --- |
| **Cloudflare, Inc.** | Edge network/DNS, Worker `meme`, static assets, D1 `meme-db`, R2 `meme-media`, Workers Logs & Traces | All live HTTP traffic, saved memes, R2 media, auth/session/API-key tables, operational logs | D1 & R2 pinned/located in `WEUR` (`LHR`); global edge routing for requests | **Active** |
| **GitHub, Inc.** | Source code hosting, CI/CD (`.github/workflows/deploy.yml`, `rollback.yml`) | Repo code, migration SQL, deploy logs (no end-user PII or runtime secrets in repo) | US / Global (GitHub DPA applies) | **Active** |

### Conditional / Planned Subprocessors (Not Active by Default)

| Subprocessor | Trigger to Activate | Safeguards Required Before Enabling |
| --- | --- | --- |
| **Meta Platforms / Instagram** (or **Buffer**) | Only if automated posting to `@unsolicited.lore.drops` is switched on | Confirm OAuth scope limited strictly to `@unsolicited.lore.drops`, pass no-personal-names check, verify DPA |
| **OAuth providers** (GitHub, Google, Discord) | Only when planned OAuth login is implemented | Minimise requested scopes (email/id only), update privacy notice & ROPA |
| **Paid AI / LLM / Image providers** | Only when a user explicitly approves spend above the `$0` default cap | Confirm zero-training / API data retention terms, update this table, log cost to `ai_usage_ledger` |
| **Backup S3-compatible destination** (if added) | Only if off-Cloudflare encrypted R2/D1 backups are enabled | Client-side encryption at rest, UK/EEA region preferred, add DPA |

### International Transfers (UK GDPR Chapter V)
- Primary persistent data stores (`meme-db` D1 and `meme-media` R2) are located in **`WEUR` (`LHR`)**, keeping stored data within the UK/EEA adequacy zone where possible.
- Edge request routing, Cloudflare corporate support/observability, and GitHub CI/CD may involve transfers outside the UK (including to the US).
- **Required transfer safeguards before public commercial launch:**
  1. Execute/verify the **Cloudflare Data Processing Addendum (DPA)** (including the **UK Addendum to the EU SCCs** or **UK International Data Transfer Agreement (IDTA)**, and **UK Extension to the EU-US Data Privacy Framework** where applicable).
  2. Record the **GitHub DPA** / UK transfer mechanism for CI/CD.
  3. Complete a brief **Transfer Risk Assessment (TRA)** for any non-adequate third-country access if processing identifiable user data at scale.
  4. Re-verify this list before adding any new API, analytics, email, captcha (e.g., Turnstile), or AI provider.

### Change Notice
- Review subprocessors at least **annually** and before introducing any new external binding or secret in `apps/api/wrangler.jsonc`.
- Provide advance notice (e.g., updating this doc and `/privacy` page, plus email notice for major changes once registered accounts exist).

---

## 3. ICO 72-Hour Breach Notification Runbook (PRJ-5060)

> **Operational Runbook** · Pair with [`INCIDENT_RESPONSE_AND_DR_PLAN.md`](../ops/INCIDENT_RESPONSE_AND_DR_PLAN.md) (`SEV-1`) and [`SECURITY.md`](../../SECURITY.md).  
> **Draft — review legal thresholds before public legal reliance.**

### What Counts as a Personal Data Breach?
A security incident leading to the accidental or unlawful **destruction, loss, alteration, unauthorised disclosure of, or access to** personal data on `meme.humza.website`. Examples:
- Unauthorised export or leak of D1 `meme-db` (`users`, `sessions`, `accounts`, `verifications`).
- Exposure of active `meme_session` tokens, raw `meme_*` API keys, or `CLOUDFLARE_API_TOKEN`.
- Misconfigured public access to private R2 objects or accidental deletion of user records without recoverable backup.
- Confirmed account takeover affecting one or more users.

*Not usually a personal data breach:* anonymous public template outages with no user data impact, failed login attempts that were rate-limited/blocked, or exposure of purely public/CC0 templates.

### 72-Hour Timeline (UK GDPR Art. 33 Clock Starts at "Becoming Aware")

| Window | Owner | Actions |
| --- | --- | --- |
| **T+0 to T+1h** | On-call / Operator | **Contain & Preserve Evidence:** Declare `SEV-1`. Rotate compromised secrets (`npm run rotate:cloudflare-deploy-token` for deploy tokens; revoke affected `api_keys` and delete compromised `sessions` in D1). Roll back bad deploy via `rollback.yml` if applicable. Save Worker logs/timestamps before expiry — **do not** destroy evidence. |
| **T+1 to T+6h** | Operator / Engineering | **Assess Scope:** Identify exact tables/buckets affected (`users`, `sessions`, `accounts`, `api_keys`, `memes`, R2 `meme-media`), approximate number of records and individuals, whether passwords (`PBKDF2-SHA256`) or only hashes were exposed, and exact start/end timestamps (UTC). |
| **T+6 to T+24h** | Operator + Legal/DPO | **Notification Decision:** Decide if the breach is **likely to result in a risk** to individuals' rights and freedoms (→ notify ICO within 72h) and whether the risk is **high** (→ also notify affected individuals without undue delay under Art. 34). Even if *unlikely*, log it in the Internal Breach Register. |
| **T+24 to T+48h** | Operator + Legal/DPO | **Draft Notices:** Prepare the ICO submission (using the ICO online breach reporting tool or helpline) and, if high risk, affected-user notification emails. Never include secrets, tokens, or unrelated users' data. |
| **T+48 to T+72h** | Operator | **Submit ICO Notification:** File within **72 hours** of awareness. If investigation is incomplete, submit an initial phased report noting what is known and when the follow-up will arrive (permitted under Art. 33(4)). |
| **Post-72h** | Operator | **Remediate & Learn:** Complete follow-up updates to ICO/users, finish postmortem using [`POSTMORTEM_TEMPLATE.md`](../incidents/POSTMORTEM_TEMPLATE.md) within 48h of resolution, and update controls/tests. |

### Copy-Ready ICO Notification Outline (Art. 33(3))

```markdown
1. Nature of the breach: [Confidentiality / Integrity / Availability] — brief factual summary.
2. Categories & approx. number of data subjects affected: [e.g., registered users, API key holders].
3. Categories & approx. number of personal data records affected: [e.g., email addresses, session IPs, hashed passwords].
4. Contact point: [Name, email, phone — DPO or operator contact].
5. Likely consequences: [e.g., phishing risk, unauthorised account access, credential stuffing].
6. Measures taken or proposed to address/mitigate: [e.g., sessions invalidated, keys revoked, deploy rolled back, users prompted to reset passwords].
7. Whether report is phased (further info to follow): [Yes / No + expected update date].
```

### Copy-Ready Affected User Notice (Art. 34 — High Risk)

```markdown
Subject: Security notice regarding your meme.humza.website account

We are writing to let you know about a security incident affecting meme.humza.website on [DATE/UTC].

What happened: [Plain-language summary — no jargon or internal secrets.]
What information was involved: [Specific categories only — e.g., email address; confirm whether plaintext passwords were NOT exposed.]
What we have done: [e.g., invalidated sessions, revoked affected API keys, patched vulnerability.]
What you should do: [e.g., change your password, rotate any agent API keys created before DATE, beware of phishing emails.]
Where to get help: Contact [privacy@humza.website]. You also have the right to complain to the UK ICO (https://ico.org.uk).
```

### Internal Personal Data Breach Register (Maintain Even If Not Reported)

| Breach ID | Date Aware (UTC) | Summary & Systems | Data / Users Affected | Risk Assessment (Low / Medium / High) | ICO Notified? (Date / Reason) | Users Notified? | Remediation Ticket |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `BR-YYYY-MM-01` | — | — | — | — | — | — | — |

---

## 4. UK Consumer Terms of Service Outline (PRJ-5062)

> **Draft — review before public legal reliance** (align final wording with the UK Consumer Rights Act 2015, Electronic Commerce Regulations, and Digital Markets, Competition and Consumers Act 2024 as applicable).

1. **About Us & Scope:** Service operated at `https://meme.humza.website` by `[Operator legal name, trading address, contact email]`. Governs use of the web editor, saved meme pages (`/m/:slug`), CDN media (`/cdn/*`), REST API (`/api/v1/*`), and MCP endpoint (`/api/v1/mcp`).
2. **Who Can Use It (Free Anonymous vs. Optional Accounts):**
   - Anyone can create and export memes anonymously in the browser for free — no watermark, no forced signup.
   - Optional accounts require a valid email, a password of at least 8 characters, and accurate info. Users must be 13+ (or obtain parental consent where required).
3. **Acceptable Use & Safety:** Use must comply with the Acceptable Use Policy (Section 5), Community Guidelines (Section 6), and [`ASSET_AND_SAFETY_POLICY.md`](./ASSET_AND_SAFETY_POLICY.md).
4. **Intellectual Property & Licences:**
   - **Built-in templates:** Original, CC0/public domain, or explicitly licensed assets as recorded in template metadata. Attribution/licence terms remain intact.
   - **User content & BYO uploads:** You keep ownership of your original text and BYO images. You must have rights to upload them. For **saved/hosted** memes (D1/R2), you grant us a limited, non-exclusive, royalty-free licence to store, process, render, and serve them via `/m/:slug` and `/cdn/*` solely to operate the service. Deleting the meme terminates this licence (subject to short-lived CDN caches/backups).
5. **AI Features & `$0` Default Spend Cap:**
   - Deterministic client-side Canvas rendering and deterministic lore-drop captions are free (`$0`).
   - Paid AI generation is disabled by default (`$0` cap; API returns HTTP `402 approval_required`). If enabled in future, a clear cost estimate and explicit user approval are required before any charge.
6. **Agent, REST API & MCP Access:**
   - Keep `meme_*` API keys confidential; you are responsible for actions taken under your keys and scopes.
   - Respect rate limits (`RateLimit-*` headers / HTTP `429`) and safety validators (including the no-personal-names check for `@unsolicited.lore.drops`).
7. **Availability, Changes & Beta Features:**
   - The service is provided on an "as available" basis and may change, pause, or retire features (with reasonable notice for material adverse changes to paid features, once any exist).
8. **Suspension, Termination & Deletion:**
   - Users may stop using the service, delete saved memes, revoke API keys, or request account deletion at any time.
   - We may suspend/remove content or revoke keys/accounts for breach of these Terms, the AUP, or legal requirement, giving notice/appeal path where lawful and safe.
9. **Liability (UK Consumer Carve-Outs):**
   - Nothing excludes or limits liability for death or personal injury caused by negligence, fraud, fraudulent misrepresentation, or **statutory rights** of UK consumers that cannot lawfully be excluded (including digital content rights under the Consumer Rights Act 2015).
   - Subject to the above, for free services we are not liable for indirect or unforeseeable losses or loss of business profit/revenue.
10. **Complaints, Notices & Governing Law:**
    - Contact `[support@humza.website]` first to resolve issues informally.
    - Governed by the laws of **England and Wales**, without depriving UK consumers in Scotland or Northern Ireland of mandatory protections or local court rights.

---

## 5. Acceptable Use Policy (PRJ-5063)

> **Draft — review before public legal reliance**

You may not use `meme.humza.website` (web editor, saved links, REST API, or MCP endpoint) to create, upload, store, distribute, or automate any of the following:

### Prohibited Content & Conduct
1. **Illegal content:** Anything unlawful in the UK, including content regulated as priority illegal content under the Online Safety Act 2023 (e.g., CSAM/child exploitation, terrorism, encouragement of suicide/self-harm, fraud).
2. **Harassment, hate & threats:** Credible threats of violence, targeted harassment, bullying campaigns, stalking, or incitement to hatred/violence against protected groups.
3. **Non-consensual & private personal data:** Non-consensual intimate imagery, doxxing (addresses, phone numbers, private IDs, workplace/school details), or leaking confidential messages/records.
4. **Personal names on `@unsolicited.lore.drops`:** Submitting or queueing automated captions containing personal names for `@unsolicited.lore.drops` (enforced by `check_caption_safety`).
5. **IP & licence violations:** Ripped copyrighted franchise artwork/screenshots, watermarked stock images, pirated audio, or template packs without clear redistribution rights (see [`ASSET_AND_SAFETY_POLICY.md`](./ASSET_AND_SAFETY_POLICY.md)).
6. **Deception & impersonation:** Phishing, scams, fraudulent endorsements, or impersonating real individuals/organisations in a way likely to mislead or cause harm.
7. **Abuse of infrastructure, APIs & AI limits:** Bypassing rate limits, scraping excessively, uploading malware/oversized payloads (`> 8 MB`), probing for vulnerabilities outside authorised disclosure, or attempting to bypass the `$0` AI spend cap or safety validators.

### Specific Expectations
- **BYO uploads:** You warrant you have permission to use any image you load or upload. Anonymous uploads stay local in your browser; saved memes are hosted on R2 `meme-media`.
- **Agents & MCP callers:** Automated callers must use scoped `meme_*` API keys, honour `Retry-After` on `429`, avoid spamming `/api/v1/memes`, and run `check_caption_safety` before queueing captions.

### Enforcement Ladder
1. **Filter / warning** (e.g., `check_caption_safety` warning or `402 approval_required` block).
2. **Content removal / unlisting** of offending memes or R2 objects.
3. **Rate-limiting or API key revocation** for automated misuse.
4. **Account suspension / termination** for serious or repeated breaches.
5. **Legal escalation** where required by UK law (e.g., CSAM or imminent threat).

**Reporting & appeals:** Report policy violations or request review of a takedown at `[safety@humza.website]` (include the `/m/:slug` URL or key ID — never send passwords or tokens). Security vulnerabilities should be reported privately via GitHub Security Advisories on `Hum2a/meme` (see [`SECURITY.md`](../../SECURITY.md)).

---

## 6. Community Guidelines — Meme-Specific Examples (PRJ-5065)

Welcome to `meme.humza.website`. We build fast, original, funny memes for both **humans and AI agents** — without turning the internet into a junkyard.

### Core Principles
1. **Punch at situations, not private people.** Relatable chaos, dev pain, office tropes, and everyday lore travel further (and hurt nobody).
2. **Keep `@unsolicited.lore.drops` anonymous.** No real personal names, DMs, or identifying workplace drama in captions.
3. **Create original or properly licensed memes.** Use our built-in original/CC0 templates or BYO assets you actually have the right to share.
4. **Make memes readable for everyone.** High contrast, clean text layers, and a short alt-text description (12+ chars recommended in the IG dry-run checklist).
5. **Be transparent with agents & AI.** Agents and humans share the same rules — rate limits, safety checks, and honest labelling when content could be mistaken for a real event.

### Meme-Specific Do / Don't Examples

| Area | ✅ Do (Good Lore) | ❌ Don't (Crosses the Line) |
| --- | --- | --- |
| **`@unsolicited.lore.drops` captions** | *"Me fixing a one-line CSS bug and breaking three unrelated pages — unsolicited lore drop."* | *"Shoutout to [Real Person Name] at [Company] who pushed broken prod code on Friday."* |
| **Workplace / tech humour** | *"When the 'quick 5-minute sync' becomes a 45-minute architecture meeting."* | Posting an identifiable colleague's Slack screenshot, email address, or badge photo. |
| **Templates & IP** | Using built-in original/CC0 SVG templates, your own sketches, or public-domain photos with attribution. | Ripping watermarked stock photos, TV/movie frames without rights, or scraped copyrighted meme packs. |
| **Parody & public commentary** | Clearly comedic memes mocking generic hype cycles, buzzwords, or absurd situations. | Realistic fake breaking-news screenshots claiming a real person committed a crime or endorsed a scam. |
| **Group chats & screenshots (BYO)** | Recreating a funny relatable dialogue anonymously on a clean template. | Uploading unredacted screenshots showing phone numbers, home addresses, or private faces without consent. |
| **Mental health / sensitive topics** | Lighthearted, relatable burnout/procrastination jokes that don't encourage harm. | Memes mocking self-harm, glorifying suicide, or targeting vulnerable individuals/groups. |
| **Agent / automated posting** | Running `check_caption_safety`, pacing posts with the queue, and including descriptive alt text. | Flood-creating hundreds of low-effort spam memes, hammering `/api/v1/memes`, or bypassing caption checks. |

### Quick Pre-Publish Self-Check
- [ ] Would this be funny even if the person reading it didn't know who I am?
- [ ] Zero private personal names, faces, addresses, or leaked screenshots?
- [ ] Built-in original/CC0 template or BYO asset I have permission to use?
- [ ] Passes `check_caption_safety` (especially for `@unsolicited.lore.drops`)?
- [ ] Short, descriptive alt text added for accessibility?

---

## Review & Maintenance Checklist
- [ ] Confirm controller legal name, trading address, and monitored mailboxes (`privacy@`, `support@`, `safety@`).
- [ ] Have UK legal counsel review Sections 1–5 before removing the `"Draft — review before public legal reliance"` label.
- [ ] Verify signed Cloudflare & GitHub DPAs / UK transfer addenda (PRJ-5059).
- [ ] Revisit ROPA and subprocessor table whenever enabling OAuth, Turnstile, backups, social posting tokens, or paid AI providers.
