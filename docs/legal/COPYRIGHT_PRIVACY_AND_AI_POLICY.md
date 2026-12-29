# Copyright, Privacy, Age-Gating & AI Disclosure Policy

> **Status:** Draft — operational policy & compliance baseline; review with qualified UK legal counsel / DPO before binding public legal reliance  
> **Scope:** `meme.humza.website` (single Cloudflare Worker `meme`, D1 `meme-db`, R2 `meme-media`, web editor, REST API `/api/v1/*`, MCP endpoint `/api/v1/mcp`, and `@unsolicited.lore.drops` workflow)  
> **Last reviewed:** 2026-12-29  
> **Related docs:** [`ASSET_AND_SAFETY_POLICY.md`](../policies/ASSET_AND_SAFETY_POLICY.md) · [`LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md) · [`SECURITY.md`](../../SECURITY.md) · [`Anton-OFL.txt`](../licenses/Anton-OFL.txt) · [`HELP_AND_LAUNCH_RUNBOOK.md`](../ops/HELP_AND_LAUNCH_RUNBOOK.md)  
> **Companion module:** [`packages/shared/src/compliance-register.ts`](../../packages/shared/src/compliance-register.ts) (edge-safe automated checks & register)

> [!IMPORTANT]
> **No Legal Advice Notice:** Nothing in this document — or anywhere on `meme.humza.website` — constitutes legal advice, a legal opinion, or a guarantee that any meme, parody, upload, caption, or automated export is lawful in your jurisdiction. This document is an operational policy draft for engineering, moderation, and governance. Users remain responsible for the rights and legality of anything they upload, generate, or publish. Qualified solicitor review is required before treating terms or notices below as binding legal advice. This document contains **zero secrets, tokens, or credentials**.

---

## Ticket Coverage Matrix (`slice-h`, 21 Tickets)

| Ticket | Area | Summary | Section |
| --- | --- | --- | --- |
| **PRJ-5035** | copyright-licensing | Template licensing register (original/CC0/PD/licensed only) | [§1.1](#11-template-licensing-register-prj-5035) |
| **PRJ-5036** | copyright-licensing | Commissioned/original artwork contracts & releases | [§1.2](#12-commissioned--original-artwork-contracts-and-releases-prj-5036) |
| **PRJ-5037** | copyright-licensing | Narrow user-content licence; user retains ownership | [§1.3](#13-user-content-licence-prj-5037) |
| **PRJ-5038** | copyright-licensing | UK/EU notice-and-takedown + US DMCA process | [§1.4](#14-copyright-notice-and-takedown-ukey--us-dmca-prj-5038) |
| **PRJ-5039** | copyright-licensing | Repeat-infringer 3-strike policy | [§1.5](#15-repeat-infringer-3-strike-policy-prj-5039) |
| **PRJ-5040** | copyright-licensing | UK fair-dealing / parody guidance (no guarantees) | [§1.6](#16-uk-fair-dealing--parody-guidance-prj-5040) |
| **PRJ-5041** | copyright-licensing | Trademark, brand & franchise-name rules | [§1.7](#17-trademark-brand--franchise-name-rules-prj-5041) |
| **PRJ-5042** | copyright-licensing | Font & audio licensing register | [§1.8](#18-font--audio-licensing-prj-5042) |
| **PRJ-5043** | copyright-licensing | Stock / public-domain source verification workflow | [§1.9](#19-stock--public-domain-verification-workflow-prj-5043) |
| **PRJ-5046** | ai-disclosure | Deepfake / real-person likeness prohibition | [§2.1](#21-deepfake--likeness-prohibition-prj-5046) |
| **PRJ-5048** | ai-disclosure | `$0` default & AI zero-training data terms | [§2.2](#22-ai-provider-data-terms--zero-training-requirement-prj-5048) |
| **PRJ-5049** | ai-disclosure | Election / political deepfake & misinfo escalation | [§2.3](#23-election--political-deepfake--misinformation-escalation-prj-5049) |
| **PRJ-5050** | ai-disclosure | Voice / likeness cloning prohibition | [§2.4](#24-voice--likeness-cloning-prohibition-prj-5050) |
| **PRJ-5051** | ai-disclosure | C2PA provenance evaluation & IPTC/XMP fallback | [§2.5](#25-c2pa-provenance-credentials-evaluation-prj-5051) |
| **PRJ-5053** | privacy-gdpr | Data minimisation (no real-name/DOB requirement) | [§3.1](#31-data-minimisation-prj-5053) |
| **PRJ-5057** | privacy-gdpr | Account & content hard-delete timeline, backups & legal holds | [§3.2](#32-account--content-deletion-hard-delete-timeline-backups--legal-holds-prj-5057) |
| **PRJ-5058** | privacy-gdpr | DSAR workflow (access, rectification, erasure, restriction, objection) | [§3.3](#33-dsar-workflow-prj-5058) |
| **PRJ-5061** | privacy-gdpr | Children's privacy & UK AADC assessment | [§4.1](#41-childrens-privacy--uk-aadc-assessment-prj-5061) |
| **PRJ-5064** | terms-age | `13+` age-gating decision & proportionate assurance | [§4.2](#42-age-gating-decision-13-prj-5064) |
| **PRJ-5066** | terms-age | Monetisation terms readiness gate | [§5.1](#51-monetisation-terms-readiness-prj-5066) |
| **PRJ-5067** | terms-age | Consumer-information, complaints, accessibility & ADR duties | [§5.2](#52-consumer-information-complaints-accessibility--adr-duties-prj-5067) |

---

## 1. Copyright, Licensing & Takedown Policies

### 1.1 Template Licensing Register (PRJ-5035)

Every bundled template in `ALL_TEMPLATES` (`packages/shared/src/templates.ts` and packs 2–5 plus emoji sequence templates) MUST carry an approved licence tag from:
- `original` — original parametric SVG / layout artwork authored specifically for `meme.humza.website`
- `cc0` — Creative Commons CC0 1.0 Public Domain Dedication with recorded source proof
- `public-domain` — verified public-domain asset (jurisdiction checked) with recorded source proof
- `licensed` — explicitly licensed for redistribution, modification, and user derivative memes

User-supplied uploads use `byo` (Bring Your Own) and are **never** bundled into the template library.

**Current repository verification:**
- **58 bundled templates** across 6 modules (`templates.ts`: 24, `templates-pack-2.ts`: 12, `templates-pack-3.ts`: 5, `templates-pack-4.ts`: 5, `templates-pack-5.ts`: 8, `templates-emoji-sequence.ts`: 4).
- **100% (58/58)** are declared `license: "original"` with source `"meme.humza.website original SVG"` or `"meme.humza.website original layout"`.
- Zero ripped franchise screenshots, film/TV stills, watermarked stock photos, or scraped Imgflip packs are included.
- Programmatic audit and publish-gate enforcement live in `TEMPLATE_LICENSING_REGISTER`, `auditTemplateLicensingRegister()`, and `canPublishTemplate()` inside `packages/shared/src/compliance-register.ts`. Any template missing source/proof metadata, flagged as a ripped franchise asset, or carrying an unapproved licence is blocked from publishing.
- **Takedown replacement readiness:** Existing `planTemplateTakedown()` in `packages/shared/src/safety.ts` generates immutable disable/replace migration plans for affected meme slugs when a template must be withdrawn.

### 1.2 Commissioned & Original Artwork Contracts and Releases (PRJ-5036)

All built-in templates today are first-party parametric SVGs/layouts authored internally for this project (no external commissioned photos or paid illustrator deliveries are currently active). Before accepting **any** commissioned illustration, photograph, or third-party original template in the future, all of the following MUST be executed and archived outside the public git repo (with a non-sensitive reference ID linked in `TEMPLATE_LICENSING_REGISTER`):

1. **Written IP assignment or exclusive perpetual licence** covering worldwide reproduction, modification, CDN hosting, display, redistribution, and **explicit derivative user-meme creation/export rights** (royalty-free, sublicensable to end users for generated memes).
2. **Moral-rights waiver** (where lawful, e.g., UK CDPA 1988 s. 87 written waiver of paternity/integrity rights to the extent needed for cropping, overlaying captions, and remixing).
3. **Model and property releases** for any identifiable real person or private property depicted (note: minors require verified parent/guardian consent; default preference is abstract/non-human SVG art to avoid release risk).
4. **AI-use disclosure statement** confirming whether any AI tool was used to generate or edit the commissioned asset, naming the tool/model and licence terms.
5. **Payment & invoice record retention** retained for statutory accounting periods (up to 6 years in the UK) as proof of consideration and ownership chain.

### 1.3 User-Content Licence (PRJ-5037)

> **Draft clause — review with qualified UK solicitor before publishing as binding Terms.**

- **Plain-English summary:** *You own the memes, text, and images you create or upload. We only take the narrow permission needed to store, render, show, and share your meme where you ask us to. We do not sell your memes, and our licence ends when you delete them (allowing short windows for CDN cache expiry, backups, and legal holds).*
- **Anonymous local-only editing:** When you create and export a meme anonymously in the browser without saving, your text and BYO image stay in browser memory — `meme.humza.website` receives no content licence because it does not store your content.
- **Draft Terms grant (hosted/saved memes):** By saving, hosting, or sharing content via `/api/v1/memes`, `/m/:slug`, `/cdn/*`, or `/api/v1/mcp`, you retain all ownership rights you hold in your original text and user-supplied media, and you grant the operator of `meme.humza.website` a **limited, non-exclusive, worldwide, royalty-free, revocable licence** solely to host, store, cache, reproduce, format-convert (e.g., PNG/JPEG/WebP thumbnails and renders), display, and transmit that content as directed by you (or by your authorised API key/agent) to operate, secure, and deliver the service.
- **Explicit exclusions:** This licence does **not** permit selling your memes, licensing them as stock media, training AI models on them without separate explicit opt-in consent, or using them in paid advertising without your permission.
- **Termination on deletion:** The licence terminates when you delete the meme (`DELETE /api/v1/memes/:slug`) or account, subject to: (a) automatic expiry of short-lived CDN/edge caches, (b) rolling deletion of encrypted backups on the stated schedule ([§3.2](#32-account--content-deletion-hard-delete-timeline-backups--legal-holds-prj-5057)), and (c) narrow retention required by law, active dispute, or legal hold.

### 1.4 Copyright Notice-and-Takedown (UK/EU & US DMCA) (PRJ-5038)

> **Draft operational process — designate legal mailboxes & confirm US DMCA agent registration with counsel if targeting US users.**

- **Designated contact (pending mailbox confirmation before launch):** `[copyright@humza.website]` (also linked from site footer, Terms, and takedown help page).
- **Required elements of a valid notice** (aligned with UK Electronic Commerce Regulations Reg. 19 / EU DSA notice-and-action norms / US 17 U.S.C. § 512(c)(3)):
  1. Identification of the copyrighted work claimed to be infringed (or representative list).
  2. Exact URL(s) / meme slug(s) (`/m/:slug` or `/cdn/*`) or template ID where the allegedly infringing material appears.
  3. Claimant's name, contact email/address, and signature (physical or electronic).
  4. Good-faith statement that use of the material is not authorised by the rights-holder, agent, or law.
  5. Accuracy statement confirming the notice is accurate (and, for US DMCA notices, made **under penalty of perjury** that the claimant is authorised to act for the owner).
- **Operational SLA & Workflow:**
  1. **Intake & logging:** Log notice in the internal takedown register (and `reports` / `audit_log` tables in D1 `meme-db`). Send acknowledgement within **1 business day**.
  2. **Completeness review:** If mandatory elements are missing, request clarification; do not ignore notices referencing clear illegality.
  3. **Expeditious removal / disablement:** For complete, facially valid claims, disable public access to the meme/template (HTTP `404`/`410` on `/m/:slug`, purge R2/CDN cache) within **24–48 hours** (faster for urgent court orders or priority illegal content). For built-in templates, run `planTemplateTakedown()` (`packages/shared/src/safety.ts`).
  4. **Uploader notification:** Notify the account owner (if registered) with the reason, affected URL/slug, policy link, strike impact (if any), and counter-notice/appeal instructions. Never expose the claimant's private home address beyond what law requires.
  5. **Counter-notice & restoration:** An uploader who believes removal resulted from mistake, misidentification, or lawful fair dealing/parody may submit a counter-notice containing their contact details, identification of the removed URL, a good-faith statement of mistake/misidentification, and consent to relevant jurisdiction (for DMCA). Forward valid counter-notices to the claimant; if the claimant does not notify us of court action within **10–14 business days** (DMCA window), content may be restored at operator discretion consistent with applicable law.
  6. **Record retention:** Retain notice, decision, uploader notification, and counter-notice records in an access-restricted audit trail for at least **6 years** (or longer during active disputes).
- **US DMCA Designated Agent status:** If US traffic grows or counsel advises seeking § 512 safe-harbour protection, register a Designated Agent with the U.S. Copyright Office (DMCA directory, renewed every 3 years) and publish the agent's exact details on `/legal/takedown`.

### 1.5 Repeat-Infringer 3-Strike Policy (PRJ-5039)

Enforced programmatically via `evaluateRepeatInfringerStrikes()` in `packages/shared/src/compliance-register.ts`.

- **Rolling window:** Upheld strikes remain active for **365 days** (`STRIKE_DECAY_DAYS = 365`). Strikes overturned on appeal (mistaken identity, valid licence proof, or upheld fair dealing) or expired past 365 days do **not** count toward enforcement.
- **Strike ladder (threshold: 3 upheld strikes):**
  - **0 active strikes (`good`):** Normal account standing.
  - **1 active strike (`warning-1`):** Written warning email detailing the upheld notice, policy links, and appeal path.
  - **2 active strikes (`restricted-2`):** Temporary upload / publish / queue restrictions pending manual moderator review; final warning that a 3rd strike triggers termination.
  - **3+ active strikes (`terminated-3plus`):** Account termination, revocation of all `meme_*` API keys and active sessions, and takedown of infringing public items.
- **Anonymous / API-key abuse:** Unregistered repeat abuse via IP/API key may result in key revocation and rate-limit/abuse blocks without storing unnecessary personal data.
- **Appeals:** Users may appeal any strike within **30 days** for mistaken identity, licence proof, or fair-dealing review via `[copyright@humza.website]`. Overturned strikes are marked `appealed-overturned` and immediately recalculate account standing.

### 1.6 UK Fair-Dealing & Parody Guidance (PRJ-5040)

> **Not legal advice — solicitor review required before public publication.**

- Under UK copyright law (**Copyright, Designs and Patents Act 1988, s. 30A**), there is a statutory exception for **caricature, parody, or pastiche**, subject to the requirement that the use be **fair dealing** (fact-specific).
- **Key points communicated at upload and in Help:**
  1. **Not all memes are automatically protected parody.** Courts weigh factors such as how much of the original was copied, whether the use competes with or undermines the market for the original, whether the meme actually mocks/comments/evokes for humour, and whether the amount taken is proportionate.
  2. **Other rights still apply.** Fair dealing for copyright does **not** excuse trademark infringement/passing off, defamation, data protection breaches, breach of confidence, or non-consensual intimate imagery.
  3. **International exposure:** Memes shared publicly online may be viewed outside the UK (e.g., EU, US), where parody/fair-use rules differ.
  4. **Safer path:** Use `meme.humza.website`'s built-in **original SVG templates**, verified **CC0/public-domain** assets, or your own photos/artwork.
  5. **User responsibility:** By uploading a BYO image, you confirm you have the necessary rights or lawful basis. `meme.humza.website` makes **no guarantee of legality** and may still act on valid takedown notices.

### 1.7 Trademark, Brand & Franchise-Name Rules (PRJ-5041)

- **Template naming & artwork:** Name templates descriptively and originally (e.g., `approve-reject` / *"Nah / Yeah (Two-Panel)"*, `reaction-mascot` / *"Minimal Reaction Mascot"*, `two-buttons` / *"Two Buttons Dilemma"*). **Zero** third-party franchise logos, studio wordmarks, character art, or trademarked UI chrome may appear in bundled SVGs or starter packs.
- **Franchise-name screening:** `checkCopyrightPrompt()` in `packages/shared/src/ai-policy.ts` already flags explicit franchise-ripping prompts (Disney, Pixar, Nintendo, Pokémon, Marvel, Star Wars, Simpsons, SpongeBob) and suggests original parody/CC0 alternatives.
- **SEO, metadata & marketing copy:** Do not stuff franchise names into page `<title>`, meta descriptions, OpenGraph tags, or ad keywords. Nominative reference to a third-party brand is permitted **only** when strictly necessary, accurate, and reviewed against confusion/endorsement risk.
- **Non-affiliation disclaimer:** Display in footer/legal docs: *"meme.humza.website is an independent service and is not affiliated with, endorsed by, or sponsored by any film studio, game publisher, social network, or third-party brand."*

### 1.8 Font & Audio Licensing (PRJ-5042)

Tracked in `BUNDLED_FONT_AUDIO_REGISTER` (`packages/shared/src/compliance-register.ts`):

| Asset | Kind | Licence | Proof / Location | Redistribution / Export Rights | Status |
| --- | --- | --- | --- | --- | --- |
| **Anton** | Font | SIL Open Font License 1.1 | [`docs/licenses/Anton-OFL.txt`](../licenses/Anton-OFL.txt) | Free to bundle, embed, and export documents/PNGs (do not sell font standalone; keep OFL notice). | **Approved** |
| **Inter / System Sans / Georgia / ui-monospace** | Font stack | OS/system fonts (or SIL OFL 1.1 if self-hosted later) | CSS stack in `apps/web/src/index.css` & `packages/shared/src/schemas.ts` | No proprietary font files bundled in repo; confirm OFL licence file before self-hosting any `.woff2`. | **Approved (system stack)** |
| **Audio / Music / SFX** | Audio | None bundled | N/A | Zero bundled audio tracks at launch. Any future bundled track requires original/CC0/commercial sync+redistribution licence before merging to release build. | **None bundled** |

- **User-supplied audio (future):** If audio upload is ever enabled, require explicit user rights declaration and block ripped commercial/franchise recordings. No unlicensed font or audio file may enter a release build.

### 1.9 Stock & Public-Domain Verification Workflow (PRJ-5043)

Before adding **any** external asset from Wikimedia Commons, Openverse, Pexels, Unsplash, or similar libraries to the built-in template catalogue:

1. **Verify at primary source:** Confirm the licence directly on the author's/archive's original page — never rely solely on aggregator thumbnails or third-party "free meme" blogs.
2. **Capture immutable proof:** Record source URL, author/uploader, licence identifier (`cc0` / `public-domain` / `licensed`), capture date (UTC), and a screenshot/archive reference in the private asset-proof folder linked from `proofRef`.
3. **Check jurisdiction & underlying rights separately:** Public-domain status varies by country (e.g., US federal works vs. UK Crown copyright). Check separately for **trademarks, logos, recognisable real people (personality/privacy rights), and embedded artwork** inside photos.
4. **Confirm derivative/meme compatibility:** Reject NC (Non-Commercial), ND (No-Derivatives), or editorial-only stock licences for bundled templates.
5. **Two-person check:** Featured templates require independent verification by a second reviewer before publishing.
6. **Bulk-disable readiness:** Any asset whose licence is later revoked or challenged must be disableable immediately via `planTemplateTakedown()` (`packages/shared/src/safety.ts`).

---

## 2. AI Disclosure, Safety & Provenance Policies

### 2.1 Deepfake & Likeness Prohibition (PRJ-5046)

- **Prohibited at launch:** Non-consensual impersonation, deepfakes, or realistic synthetic depictions of real people (including face-swaps, fabricated endorsements, defamatory scenarios, or non-consensual intimate imagery — also blocked deterministically by `screenAiPrompt()` in `packages/shared/src/safety.ts`).
- **Heightened protection:** Strictly prohibited for **private individuals**, **minors** (zero tolerance — immediate removal & legal escalation where required), and **public officials / candidates during election periods** ([§2.3](#23-election--political-deepfake--misinformation-escalation-prj-5049)).
- **Consent enforcement:** `validateLikenessConsent()` (`packages/shared/src/ai-policy.ts`) requires `consentConfirmed: true` whenever a workflow uses a real person's photograph. Consent evidence may be requested when resolving a report.
- **Reporting & SLA:** Add/maintain a dedicated *"Impersonation / Deepfake / Likeness"* report reason in the moderation queue (`reports` table). Verified non-consensual impersonation reports are prioritised for **same-day removal (target SLA ≤ 24 hours; urgent/minors immediately)**.
- **No face-swap feature:** Known-person face-swap tools are **not offered** at launch; if ever reconsidered, automated blocking of known public figures and verified consent workflows are mandatory prerequisites.

### 2.2 AI Provider Data Terms & `$0` Zero-Training Requirement (PRJ-5048)

- **`$0` default AI spend cap:** `DEFAULT_AI_SPEND_CAP_USD = 0` (`packages/shared/src/policy.ts`). Deterministic client-side Canvas rendering and deterministic lore-drop captions cost **`$0`** and send zero user prompts/images to external AI providers. Paid AI calls return HTTP `402 approval_required` unless explicitly estimated (`estimateAiCost`) and approved by a human.
- **Zero-training requirement:** Whenever any optional AI provider (e.g., Gemini/LLM/image API) is enabled via explicit approval:
  1. Contractually and technically configure **zero data training** and **zero/minimal retention** API tiers so **user uploads, images, and prompts are never used to train foundation models** without explicit, separate, opt-in user consent (`allowProviderTrainingByDefault: false`, `AI_DATA_POLICY` in `compliance-register.ts`).
  2. File a dated screenshot/contract summary confirming the provider's no-training setting before activating the provider key in production.
  3. Update the **Subprocessors & International Transfers** table in [`LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md) with provider name, data shared, retention window, and UK GDPR transfer mechanism (DPA / UK IDTA / SCC Addendum / DPF).
  4. Never send personal names or private user identifiers in automated `@unsolicited.lore.drops` caption prompts (`checkCaptionSafety`).
- **AI disclosure labelling:** Assets generated or materially edited with AI must carry disclosure metadata (`[AI-generated]` / `[AI-edited]` badge and structured `ai_generated` / `ai_edited` / `model` / `provider` payload) generated via `buildAiDisclosureMetadata()` in `packages/shared/src/safety.ts`.

### 2.3 Election / Political Deepfake & Misinformation Escalation (PRJ-5049)

- **Trigger window:** Heightened review activates automatically during **UK general/local elections, national referendums, and major international election windows** (from formal announcement through close of polls + 7 days), or when a viral synthetic political meme receives reports.
- **Controls during sensitive periods:**
  1. **Mandatory synthetic-media label:** Realistic AI-generated or AI-edited political memes must display a clear `[AI-generated]` / `[AI-edited]` disclosure label and context note (*"Satire / synthetic media — not an authentic recording"*).
  2. **Rapid-report escalation:** Election deepfakes and fabricated voter-suppression/misinformation claims (e.g., false polling-place hours, fake official notices) enter the urgent moderation lane for **same-day review (target ≤ 4–8 hours during polling periods)**.
  3. **No paid promotion:** Paid boosting/advertising of political memes is **prohibited** without separate written legal review and statutory imprint/disclosure checks (e.g., UK Elections Act 2022 digital imprint rules where applicable).
  4. **Operator playbook:** Preserve evidence, unlist/remove deceptive content or attach neutral context labels, log action in `audit_log`, and escalate credible impersonation/fraud risks per [`INCIDENT_RESPONSE_AND_DR_PLAN.md`](../ops/INCIDENT_RESPONSE_AND_DR_PLAN.md).

### 2.4 Voice / Likeness Cloning Prohibition (PRJ-5050)

- **Launch decision:** **No voice cloning or synthetic voice generation of real people is offered at launch** (`voiceCloningEnabledAtLaunch: false` in `AI_DATA_POLICY`). The current product produces static/animated image memes and text captions only.
- **Prerequisites before any future voice feature:**
  1. Documented, auditable, **verified voice-owner consent** (with identity verification proportionate to fraud risk).
  2. **Mandatory audible/metadata watermark and disclosure label** on every synthetic clip.
  3. **Instant consent revocation & model deletion SLA** (hard deletion of voice samples/embeddings within **7 days**, immediate disabling of generation endpoint).
  4. Updated UK GDPR DPIA covering biometric voice data (Art. 9 special-category assessment).

### 2.5 C2PA Provenance Credentials Evaluation (PRJ-5051)

**Evaluation decision (`evaluated-deferred-adoption`):**

| Criterion | C2PA Cryptographic Signing (JUMBF Manifest) | IPTC / XMP + Sidecar JSON Fallback |
| --- | --- | --- |
| **Tamper-evidence** | High (X.509 certificate chain + hard/soft bindings) | Low–Medium (metadata can be stripped by re-encodes) |
| **Edge Worker compatibility** | Heavyweight (Rust/WASM `c2pa-rs` + HSM/KMS cert signing adds bundle size & cold-start cost) | Lightweight (pure JS/TypeScript, `$0`, zero WASM/native deps) |
| **Cost & key ops** | CA-issued signing cert + rotation + TSA (time-stamping authority) overhead | `$0` on existing single Worker architecture |
| **Social-platform survival** | Often stripped by Instagram/X/Discord unless platform-integrated | Also often stripped on social upload; preserved in direct downloads & `/m/:slug` JSON |
| **Current recommendation** | **Defer for MVP** (re-evaluate when paid AI exports launch at volume or Cloudflare offers native edge signing) | **Adopt immediately** via `buildC2paManifestDescriptor()` & `buildAiDisclosureMetadata()` |

- **Implementation:** `buildC2paManifestDescriptor()` in `packages/shared/src/compliance-register.ts` emits a structured descriptor mapping asset origins to official **IPTC NewsCodes `digitalSourceType` URIs** (e.g., `trainedAlgorithmicMedia`, `compositeWithTrainedAlgorithmicMedia`, `digitalCreation`), C2PA-aligned `actions`, and `fallbackMetadata` (`xmpCreatorTool`, `xmpAiDisclosure`, `xmpLicense`, `xmpTemplateId`).
- **Re-evaluation triggers:** Enabling paid AI image generation at scale, regulatory mandates requiring cryptographic Content Credentials, or availability of a lightweight WebCrypto-native C2PA signer with zero extra infra cost.

---

## 3. Privacy, Data Minimisation & UK GDPR Rights

### 3.1 Data Minimisation (PRJ-5053)

- **Anonymous-first baseline:** Creating, editing, and exporting memes requires **zero** account and **zero** server-side personal data. BYO images for anonymous exports stay local in browser memory.
- **Minimal optional account fields** (checked by `checkDataMinimisation()` in `packages/shared/src/compliance-register.ts`):
  - **Allowed:** `email` (account auth & essential notices), `username` (pseudonymous handle allowed — **no real name required**), `password` (stored solely as salted `PBKDF2-SHA256` hash), optional `displayName`, and boolean `declaredThirteenPlus` attestation.
  - **Prohibited at signup:** `realName` / `legalName` / `firstName` / `lastName`, `dateOfBirth` / `dob` (unless legally required for elevated assurance in future), `phoneNumber`, `homeAddress` / `postcode`, `governmentId` / `passportNumber` / `nationalInsurance`, contact list importing (`contacts`), and demographic attributes (`gender`, `ethnicity`).
- **Privacy by default:** Public profiles default to **private / pseudonymous** with `email: null` and `realName: null` (`PublicProfile` in `packages/shared/src/rbac.ts`). No contact importing, no ad-tech pixels, no third-party cross-site tracking cookies.

### 3.2 Account & Content Deletion: Hard-Delete Timeline, Backups & Legal Holds (PRJ-5057)

Synchronised with `HARD_DELETE_TIMELINE_DAYS` in `packages/shared/src/compliance-register.ts`:

| Stage | Target Timeline | System Actions |
| --- | --- | --- |
| **1. Confirmation & immediate hide** | **T+0 (immediate)** | Require explicit confirmation (and step-up/password check for full account deletion). Immediately delete `sessions` and revoke `api_keys`; unlist/remove target memes so `/m/:slug` and API return HTTP `404`. |
| **2. CDN / edge cache purge** | **≤ 24 hours** | Delete R2 objects (`meme-media`) and trigger edge cache purge / wait out short `Cache-Control` TTL so `/cdn/*` returns `404`. |
| **3. Primary DB & storage hard delete** | **≤ 30 calendar days** | Hard-delete account rows (`users`, `accounts`, `verifications`, `sessions`, `api_keys`, `collections`, `webhooks`) and requested memes/assets from D1 `meme-db` and R2 `meme-media`. (For memes created with `owner_user_id`, offer explicit choice at deletion: delete hosted memes too vs. anonymise `owner_user_id = NULL`.) |
| **4. Backup expiry window** | **≤ 35 days** | Encrypted D1/R2 backups expire automatically on their rolling retention cycle (maximum 35 days). Restore runbooks MUST replay a **deletion tombstone log** so deleted users/memes are **never resurrected** by a backup restore. |
| **5. Username reuse cooldown** | **30 days** | Hold deleted usernames for **30 days** before returning them to the pool to reduce impersonation and cache confusion. |

- **Narrow legal-hold & statutory exceptions:** Data may be retained beyond 30 days **only** in a restricted, non-public legal-hold state when strictly required for: (a) compliance with UK tax/accounting law (e.g., paid invoice/ledger records up to 6 years if monetisation launches), (b) defending/establishing legal claims or responding to a valid court order/police preservation request, (c) preventing repeat abuse/CSAM reporting obligations (minimum hash/evidence only). Affected users are notified where lawful.

### 3.3 DSAR Workflow (PRJ-5058)

Covers UK GDPR Arts. 15–22: **access**, **rectification**, **erasure**, **restriction**, **objection**, and **data portability**.

- **Intake:** `[privacy@humza.website]` (with in-app self-serve export/delete shortcuts where available).
- **Target SLA:** **1 calendar month (`30` days)** (`DSAR_SLA_CALENDAR_DAYS = 30`). Internal alert fires **7 days before deadline** (`DSAR_WARNING_DAYS_BEFORE_DUE = 7`). Complex/numerous requests may be extended by up to 2 months only if written notice + reason are sent inside the initial 1-month window.
- **State machine** (enforced by `createDsarRequest()` and `transitionDsarRequest()` in `packages/shared/src/compliance-register.ts`):
  - `received` → `verifying` (send acknowledgement; perform **proportionate** identity check — e.g., reply from registered email or authenticated session; never demand government ID copies unnecessarily).
  - `received` → `rejected` (only with documented lawful exemption/manifestly unfounded rationale).
  - `verifying` → `fulfilled` (requires `identityVerified: true`, and for `access`/`portability`, requires `thirdPartyRedactionChecked: true` confirming no third-party emails, IPs, moderation reporter identities, or secrets are leaked).
  - `verifying` → `rejected` (requires explicit `exemptionReason`, e.g., legal privilege, third-party rights, or failed proportionate verification).
  - `fulfilled` and `rejected` are terminal states.
- **Audit trail:** Every transition appends an immutable `{ from, to, atIso, actor, note }` entry. Retain redacted DSAR outcome logs to evidence GDPR compliance (minimum 3 years).

---

## 4. Children's Privacy & Age-Gating

### 4.1 Children's Privacy & UK AADC Assessment (PRJ-5061)

The **UK Age Appropriate Design Code (Children's Code)** applies to information society services *likely to be accessed by children* (under 18 in the UK). Because humorous meme tools can appeal to teenagers (13–17), we apply **child-safe, privacy-by-default design** across the service:

| AADC Principle | How `meme.humza.website` Aligns |
| --- | --- |
| **Best interests & data minimisation** | Zero tracking cookies, zero ad profiling, anonymous Canvas editor stores nothing server-side; minimal signup fields ([§3.1](#31-data-minimisation-prj-5053)). |
| **Default-high privacy** | Optional profiles default to **private / pseudonymous** (`publicOptIn: false`, `email: null`, `realName: null`). |
| **No profiling / behavioural ads / nudge techniques** | No algorithmic profiling feeds targeting minors, no behavioural advertising, no manipulative dark-pattern signup or streak traps. |
| **Geolocation off by default** | No GPS or fine-grained location collection (only coarse Cloudflare edge routing for security/rate limiting). |
| **Parental / reporting routes** | Clear plain-language privacy notice; accessible safety reporting (`[safety@humza.website]`) for underage exposure, harassment, or likeness misuse. |
| **Connected toys / AI safeguards** | Paid AI disabled by default (`$0` cap); deterministic pre-provider safety screen blocks CSAM, self-harm, explicit/NCII, hate speech, and extremism (`screenAiPrompt()`). |

### 4.2 Age-Gating Decision: `13+` (PRJ-5064)

- **Explicit minimum age decision:** **`13+`** (`MINIMUM_SERVICE_AGE = 13`), consistent with the UK GDPR age of digital consent (13 years) and standard consumer meme/creative platforms. Children **under 13 are not permitted** to create accounts, hold public profiles, or invoke AI-generation endpoints.
- **Proportionate age assurance (no ID storage):**
  - **Anonymous local editor (`anonymous-editor`):** No DOB prompt, no ID check — the tool is deterministic, local-only, and contains no user-generated public feed.
  - **Account signup, public profiles & AI generation (`account-signup`, `public-profile`, `ai-generation`):** Neutral, non-leading `13+` self-declaration gate (must not encourage users to lie or allow trivial back-button bypass after an underage rejection in UI flows). Under-13 declarations are blocked (`block-underage`).
  - **Teens (13–17):** Permitted with `childSafeDefaultsApplied: true` (private-by-default profile, no profiling/ads, no real-name requirement).
  - **Zero excess data retention:** `evaluateAgeGate()` guarantees `retainBirthDate: false` and `idStorageForbidden: true` — do **not** persist raw dates of birth or government ID images by default. Store only the minimal boolean eligibility attestation (or none for anonymous use).
- **Escalation trigger:** Reassess stronger age assurance (e.g., third-party privacy-preserving age estimation) **before** launching any public unmoderated user feed, user-to-user DMs, voice/video features, or adult-oriented templates (UK Online Safety Act 2023 duties).

---

## 5. Monetisation Readiness & Consumer-Information Duties

### 5.1 Monetisation Terms Readiness (PRJ-5066)

- **Current state:** **Monetisation is OFF by default** (`monetisationEnabledByDefault: false` in `MONETISATION_READINESS_GATES`, `DEFAULT_AI_SPEND_CAP_USD = 0`). The service is free and watermark-free.
- **Mandatory sign-off gate before turning on payments, subscriptions, credits, ads, or creator payouts:**
  1. **Pre-contract pricing transparency:** Display total price (including VAT/taxes) and billing cycle *before* checkout; confirm explicit human approval before any paid AI call (`estimateAiCost`).
  2. **UK Consumer Rights Act / CCR 2013 compliance:** Publish digital-content refund rules, 14-day cooling-off waiver consent for instant digital delivery, and clear cancellation flow (aligned with DMCC Act 2024 subscription rules).
  3. **Tax & VAT registration:** Verify UK/EU/global VAT threshold and invoicing duties (e.g., Merchant of Record or Stripe Tax configuration).
  4. **Advertising labelling:** Any future sponsored template or ad must carry prominent *"Ad"* / *"Sponsored"* labelling (UK ASA CAP Code) and exclude children/minors from behavioural targeting.
  5. **Creator payouts (if ever launched):** Complete KYC/AML checks, tax-form collection (e.g., W-9/W-8BEN or UK HMRC reporting), and chargeback/fraud reserve controls.
  6. **Separate solicitor review:** Update Terms of Service and Privacy Notice before flipping any monetisation feature flag.

### 5.2 Consumer-Information, Complaints, Accessibility & ADR Duties (PRJ-5067)

Before removing the `"Draft"` banner or launching paid tiers, publish and verify the following on the site footer / `/contact` / `/accessibility` pages (aligned with UK Electronic Commerce Regulations 2002 & Consumer Rights Act 2015):

- **Operator identity & contact details:**
  - Service name: `meme.humza.website` (repo: `https://github.com/Hum2a/meme`)
  - Legal operator name & trading/service address: `[CONFIRM BEFORE PUBLIC COMMERCIAL LAUNCH]`
  - Monitored mailboxes: `[support@humza.website]` (general & complaints), `[privacy@humza.website]` (GDPR/DSAR), `[copyright@humza.website]` (takedown/DMCA/appeals), `[safety@humza.website]` (harm/impersonation/elections)
  - Security disclosures: `/.well-known/security.txt` → [`https://github.com/Hum2a/meme/security/advisories/new`](https://github.com/Hum2a/meme/security/advisories/new)
  - Public status page: [`https://meme.humza.website/status.html`](https://meme.humza.website/status.html)
- **Complaints handling & SLA:**
  - Acknowledge consumer or moderation complaints within **2 business days**; provide a substantive response within **10 business days** (urgent safety/deepfake/illegal-content reports handled faster per §2.1 & §2.3).
  - Support hours: `[Confirm published hours, e.g., Mon–Fri 09:00–17:00 UK time — best-effort outside paid tiers]`.
- **Alternative Dispute Resolution (ADR) information:**
  - Currently `meme.humza.website` is a free service and is **not** a member of a mandatory sectoral ADR scheme (confirm prior to any paid launch). Under UK consumer rules, when a complaint cannot be resolved directly, we notify the consumer in writing whether we are willing to use a certified ADR provider and provide the relevant contact details at that time.
- **Accessibility statement:**
  - **Target standard:** **WCAG 2.2 Level AA** across the web editor, template gallery, and legal/help pages.
  - **Core features:** Keyboard-accessible controls, high-contrast dark theme tokens, semantic landmarks, and alt-text guidance (12+ chars recommended in IG dry-run checklist).
  - **Feedback & remediation:** Report accessibility barriers to `[support@humza.website]` with page URL and assistive technology used; target review within **5 business days**.
  - **Statement date:** 2026-12-29 (review annually or after major UI changes).

---

## Pre-Publication Legal Sign-Off Checklist

- [ ] Qualified UK solicitor / DPO reviews Sections 1.3–1.6, 2, 3, 4, and 5 before removing Draft label.
- [ ] Confirm and test monitored mailboxes: `support@`, `privacy@`, `copyright@`, `safety@`.
- [ ] Confirm operator legal name and trading/service address for footer & Terms.
- [ ] Decide with counsel whether to register a US DMCA Designated Agent with the U.S. Copyright Office.
- [ ] Verify Cloudflare & GitHub DPAs / UK transfer addenda ([`LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md)).
- [ ] Keep monetisation flag OFF until §5.1 checklist is signed off.
- [ ] Run automated compliance tests on every release: `npx vitest run packages/shared/src/compliance-register.test.ts`.
