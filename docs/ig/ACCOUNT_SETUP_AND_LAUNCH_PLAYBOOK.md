# `@unsolicited.lore.drops` Account Setup, Brand Kit & Launch Playbook

Canonical operational playbook for standing up, securing, branding, and seeding the official **`@unsolicited.lore.drops`** Instagram account connected to `meme.humza.website`.

> **Covers:** `PRJ-5300`, `PRJ-5301`, `PRJ-5302`, `PRJ-5303`, `PRJ-5304`, `PRJ-5305`, `PRJ-5308`, `PRJ-5309`  
> **Companion Policy:** [SUPPORT_AND_IG_POLICY.md](../ops/SUPPORT_AND_IG_POLICY.md) · **Design System:** [DESIGN_SYSTEM_AND_TOKENS.md](../design/DESIGN_SYSTEM_AND_TOKENS.md)

---

## Mandatory Identity Guardrail

All public-facing profile copy, bio text, searchable name field values, avatar artwork, captions, alt text, Story Highlights, and pinned posts for `@unsolicited.lore.drops` **must contain zero personal names** and zero owner-identifying handles. Run `checkCaptionSafety` (`packages/shared/src/caption.ts`) and `buildInstagramDryRunPackage` (`packages/shared/src/policy.ts`) before publishing any asset or copy.

---

## 1. Handle & Ownership Record (`PRJ-5300`)

### Decisions
- **Primary handle:** `@unsolicited.lore.drops` (exact, lowercase, dots as separators).
- **Backup / defensive handles (do not actively post):** `@unsolicitedloredrops`, `@lore.drops.archive`.
- **Account category:** **Creator** (recommended for insights, Reels audio flexibility, and clean link-in-bio UX) or **Business — Digital Creator / Humor** if Meta Graph API publishing is enabled later.
- **Brand separation:** Dedicated brand-only login email alias and password-manager vault entry. Never attach to a personal phone number or personal profile inside Meta Accounts Center.
- **Scope boundary:** Authorised strictly for memes and lore-drop captions created through the studio workflow. No automated DMs, follow/unfollow loops, or paid ads without separate explicit sign-off (see [SUPPORT_AND_IG_POLICY.md](../ops/SUPPORT_AND_IG_POLICY.md)).

### Ownership Record Template

Fill this record privately inside the operator password manager / internal wiki — **never commit real emails, phone numbers, recovery codes, or personal names to Git**.

| Field | Value / Placeholder | Notes |
| --- | --- | --- |
| Primary handle | `@unsolicited.lore.drops` | Locked primary identity |
| Account type | `Creator` / `Business` | Select prior to launch day |
| Account category | `Digital Creator` / `Just for Fun` | Visible label optional |
| Primary login email | `<ROLE_ALIAS_EMAIL>` | Brand-dedicated mailbox alias |
| Recovery email | `<BACKUP_ROLE_ALIAS_EMAIL>` | Separate domain/provider recommended |
| Password vault item | `<VAULT_NAME> / ig-unsolicited-lore-drops` | Unique 24+ char random password |
| Primary owner role | `<PRIMARY_STEWARD_ROLE>` | Account recovery & Meta admin |
| Backup steward role | `<BACKUP_STEWARD_ROLE>` | Break-glass 2FA escrow |
| Meta Business Portfolio | `<PORTFOLIO_ID_OR_NONE>` | Required only if enabling API publishing |
| Authorised posting route | Draft / dry-run export first | `buildInstagramDryRunPackage` |
| AI spend cap | `$0` default | Paid generation blocked without approval |
| Last ownership audit | `YYYY-MM-DD` | Review quarterly |

---

## 2. Visual Identity Kit (`PRJ-5301`)

Aligns directly with the studio design system (`docs/design/DESIGN_SYSTEM_AND_TOKENS.md`) while remaining unmistakably recognizable at 32px avatar size in Instagram feeds and comment threads.

### Avatar / Profile Mark
- **Source asset:** [`apps/web/public/ig-avatar.svg`](../../apps/web/public/ig-avatar.svg)
- **Canvas:** Square `1080×1080` vector SVG (`viewBox="0 0 1080 1080"`), export to `1080×1080` PNG for Instagram upload.
- **Safe circular crop:** Primary emblem and gradient ring sit inside `r = 462` centered at `(540, 540)` so nothing clips inside Instagram's circular mask.
- **Concept:** Layered dark archival lore card + speech-drop badge + studio four-point spark + verdigris live-signal dot.
- **Provenance & safety:** 100% original geometric vectors, zero ripped assets, zero external asset URLs, zero scripts, zero embedded personal names.
- **Clearspace rule:** Maintain at least `12%` padding around the circular badge on external promo graphics. Never stretch, skew, or recolor the spark away from `#ffffff`.

### Color Palette Tokens

| Token Role | Hex | Usage |
| --- | --- | --- |
| Studio Canvas (Background) | `#09090b` | Avatar ground, dark frame cards, link-in-bio page |
| Elevated Card | `#18181b` | Secondary frame plates, carousel slide cards |
| Hairline Border | `#27272a` | Subtle grid lines, card outlines, dividers |
| Primary Accent (Indigo) | `#6366f1` | Gradient start, primary CTAs, highlight rings |
| Secondary Accent (Violet) | `#a855f7` | Gradient end, Series highlights, lore badge |
| Deep Violet Midpoint | `#7c3aed` | Badge body depth gradient |
| Signal Accent (Verdigris) | `#10b981` | Live/safe dot, verified studio badge, checkmarks |
| Signal Highlight | `#34d399` | Caption bar accent on dark surfaces |
| Primary Text | `#f4f4f5` | Headlines, card titles, high-contrast captions |
| Muted Text | `#a1a1aa` | Metadata, handle sub-labels, footer disclaimers |

### Typography Stacks
- **UI & Headlines:** `"Inter", ui-sans-serif, system-ui, -apple-system, sans-serif` (tight tracking `-0.02em` on display headings).
- **Handles, Metadata & Ratios:** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`.
- **Meme Overlay Captions (license-safe):** `'Archivo Black', 'Anton', Impact, 'Arial Black', sans-serif` — proprietary `Impact` is **not** bundled as a webfont file.
- **Editorial / Quote Slides:** `Georgia, serif` for deadpan archival lore excerpts.

### Post & Carousel Frame Standards
- **Preferred Feed Ratio:** `4:5` (`1080×1350`) for maximum vertical feed presence and carousel storytelling.
- **Square Ratio:** `1:1` (`1080×1080`) for classic punchline frames and clean 3×3 grid previews.
- **Safe Margins:** Keep critical text inside the central `1080×1080` square on `4:5` posts so Instagram's grid thumbnail never crops punchlines.
- **Watermarks:** Zero forced watermarks. Brand cohesion comes from consistent dark studio borders, typography, and caption craft.

---

## 3. Finalized Bio & Searchable Name Field (`PRJ-5302`)

Instagram enforces a strict **150-character maximum** on bios and a **64-character maximum** on the searchable Name field. All options below are verified strictly within limits and contain **zero personal names**.

### Recommended Profile Bio (Final — 135 / 150 chars)

```text
Original meme frames & long-form internet lore.
No watermarks. Zero recycled slop.
Make your own in 30s — free, in browser.
Link below.
```

- **Character count:** `135` chars (including 3 newline characters) — `PASS (<= 150)`
- **Personal names:** `0` (`checkCaptionSafety` clean)
- **Hook + Value + CTA:** Establishes format, differentiates quality, links straight to the free browser studio.

### Alternate Bio Options (All `<= 150` chars, Zero Personal Names)

| Option | Bio Copy | Exact Length | Check |
| --- | --- | --- | --- |
| **Option B (Punchy 4:5)** | `Unsolicited internet lore in crisp 4:5 frames.\nOriginal templates. Zero watermarks.\nBuild & remix your own free in 30 seconds.` | `126 / 150` | PASS |
| **Option C (Editorial)** | `Daily lore drops & original meme formats.\nSituational humor, long-form captions, zero personal names.\nCreate free — link below.` | `127 / 150` | PASS |
| **Web `/ig` Tagline** | `Original meme frames & long-form internet lore. No watermarks, no recycled slop. Make your own in 30s — free, right in your browser.` | `132 / 150` | PASS |

*(Note: `\n` above represents a single line break counted as 1 character.)*

### Searchable Name Field Options (`<= 64` chars, Zero Personal Names)

| Option | Exact Name Field Value | Exact Length | Best For |
| --- | --- | --- | --- |
| **Primary** | `Unsolicited Lore Drops \| Original Memes` | `39 / 64` | Keyword discovery for "lore" + "original memes" |
| **Alt 1** | `Unsolicited Lore Drops — Meme Studio` | `36 / 64` | Driving studio maker brand recall |
| **Alt 2** | `Lore Drops \| Internet Culture Memes` | `35 / 64` | Broad internet-culture search intent |
| **Alt 3** | `Original Memes & Lore Drops` | `27 / 64` | Ultra-clean minimal header |

### Link-in-Bio Destination (`PRJ-5308`)
- **Profile URL field:** `https://meme.humza.website/ig` (renders [`IgLinkInBioPage.tsx`](../../apps/web/src/components/IgLinkInBioPage.tsx)).
- **UTM tracking baseline:** Every outbound link carries `utm_source=instagram&utm_medium=bio&utm_campaign=ig-link-in-bio&utm_content=<slot>`.

---

## 4. Story Highlights Architecture (`PRJ-5303`)

Maintain **exactly 4 permanent Story Highlights** in left-to-right onboarding order. Cover icons use dark `#09090b` backgrounds with crisp single-color line marks matching the accent rings shown on `/ig`.

| Order | Highlight Title | Accent Ring | Purpose & Frame Sequence | Maintenance Cadence |
| --- | --- | --- | --- | --- |
| **1** | **Start Here** | Indigo `#6366f1` | 1. What `@unsolicited.lore.drops` is · 2. Posting cadence & humor rules (situational, zero personal names) · 3. How to read long-form lore captions · 4. Swipe/link sticker to `/ig` | Review monthly; update when bio or cadence changes |
| **2** | **Best Drops** | Violet `#a855f7` | Curated hall-of-fame reshare cards of top-performing posts (saves + shares ratio, not raw likes). Max 12 frames; rotate weakest out when adding a new breakout drop. | Update weekly on Fridays |
| **3** | **Series** | Verdigris `#10b981` | Index of recurring narrative arcs (e.g., *Friday Deploy Archives*, *Group Chat Forensics*, *Patch Notes for Reality*), with 1 explainer frame + 2 sample frames per series. | Update whenever a new series hits 3+ posts |
| **4** | **Make Your Own** | Zinc `#71717a` | 1. 30-second studio walkthrough · 2. Pick from 52+ original templates · 3. Export 4:5/1:1 watermark-free · 4. Try Caption Lab (`$0` deterministic) · 5. Link sticker to studio CTA | Update on major studio feature releases |

---

## 5. Three Pinned-Post Strategy (`PRJ-5304`)

Pin **3 evergreen anchor posts** across the top row of the grid. Each pin serves a distinct funnel stage:

| Grid Slot (Left → Right) | Role | Recommended Format | Goal / Primary Metric | Rotation Trigger |
| --- | --- | --- | --- | --- |
| **Pin 1 (Left)** | **Identity / Manifesto** | `4:5` 4-slide carousel — *"Welcome to the Unsolicited Lore Archive"* (premise, rules, zero-watermark ethos, zero-personal-names guarantee) | Follows from profile visits | Only update on major brand pivot or rebrand |
| **Pin 2 (Center)** | **Best Proof / Viral Hook** | `4:5` top-performing lore-drop post or carousel (proven highest saves + shares in rolling 30–90 days) | Saves & DM shares | Swap when a newer drop beats current save-rate by `>= 25%` over 14 days |
| **Pin 3 (Right)** | **Studio Conversion** | `4:5` 5-slide visual guide — *"Build this meme free in 30 seconds (no watermarks, no signup)"* ending with `/ig` link-in-bio CTA | Bio link clicks (`utm_content=studio-cta`) | Refresh whenever studio UX or template count changes materially |

---

## 6. Security Baseline Checklist (`PRJ-5305`)

Complete **every** item before publishing Post #1 and re-verify quarterly.

- [ ] **Unique vault password:** Generated 24+ character random password stored in the operator password manager; never reused anywhere else.
- [ ] **App-based 2FA (TOTP) enabled:** Configure authenticator app 2FA inside Meta Accounts Center. **Do not** rely on SMS-only 2FA.
- [ ] **Backup recovery codes stored offline:** Save generated 8-digit recovery codes in encrypted offline/vault escrow separate from the primary phone. Verify at least 1 backup steward role can access escrow in an emergency.
- [ ] **Login alerts enabled:** Turn on unrecognized-login notifications (in-app + dedicated role email alias). Document triage rule: any unexpected alert triggers immediate password rotation + session revocation.
- [ ] **Active sessions reviewed:** Audit *Where You're Logged In* prior to launch and remove every stale, test, or unknown device/browser session.
- [ ] **Connected apps & permissions pruned:** Audit *Apps and Websites* and Meta Business Integrations; revoke any unused third-party schedulers, analytics toys, or expired OAuth tokens.
- [ ] **Personal account isolation:** Confirm zero personal Instagram, Facebook, or WhatsApp profiles are linked inside the same Accounts Center login graph.
- [ ] **Role-based recovery email secured:** Protect the dedicated mailbox alias with phishing-resistant MFA (passkey/security key or TOTP) and disable insecure legacy protocols (IMAP/POP basic auth).
- [ ] **Contact info locked down:** Never expose private phone numbers, home locations, or personal emails on public profile action buttons.
- [ ] **Incident escalation wired:** Keep account lockout / compromise response aligned with [INCIDENT_RESPONSE_AND_DR_PLAN.md](../ops/INCIDENT_RESPONSE_AND_DR_PLAN.md). Report unauthorized access immediately and rotate all connected tokens.

---

## 7. Launch Seeding Plan: First 9 Grid Posts & Test-Post Archive Rules (`PRJ-5309`)

Seed **9 cohesive posts (full 3×3 grid)** before opening broad promotion so every first-time profile visitor sees depth, format variety, and brand polish.

### First 9 Grid Posts (Publish Order #1 → #9)

*(Instagram displays newest top-left: #9 ends top-left, #1 ends bottom-right.)*

| Publish # | Final Grid Pos | Format / Template Family | Ratio | Caption Mode | Concept / Hook | Pre-Flight Gate |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | Bottom-Right | `classic` | `1:1` | `long-lore-drop` | Origin joke: *"Day 1 of opening an archive nobody asked for."* | `checkCaptionSafety` + alt text >= 12 chars |
| **2** | Bottom-Center | `comparison` | `4:5` | `long-lore-drop` | Expectations vs. reality of "quick 5-minute fixes." | `checkCaptionSafety` + alt text >= 12 chars |
| **3** | Bottom-Left | `escalation` | `4:5` | `long-lore-drop` | 4-stage escalation of reading a group-chat screenshot with zero context. | `checkCaptionSafety` + alt text >= 12 chars |
| **4** | Middle-Right | `choice` | `1:1` | `short` | Two-buttons dilemma: *"Read the docs"* vs. *"Debug for 4 hours on vibes."* | `checkCaptionSafety` + alt text >= 12 chars |
| **5** | Middle-Center | `statement` | `4:5` | `long-lore-drop` | Hot-take banner: *"Every group chat has one historian keeping receipts."* | `checkCaptionSafety` + alt text >= 12 chars |
| **6** | Middle-Left | `carousel (4 slides)` | `4:5` | `long-lore-drop` | *Series Pilot — Patch Notes for Everyday Objects* (funny release-notes lore). | `checkCaptionSafety` + alt text on every slide |
| **7** | Top-Right (**Pin 3**) | `carousel (5 slides)` | `4:5` | `long-lore-drop` | Studio tour: *"How to make watermark-free memes in 30 seconds — link in bio."* | `checkCaptionSafety` + `/ig` UTM link check |
| **8** | Top-Center (**Pin 2**) | `comparison / top-lore` | `4:5` | `long-lore-drop` | Flagship relatable lore drop engineered for saves & shares (initial Pin 2 candidate). | `checkCaptionSafety` + alt text >= 12 chars |
| **9** | Top-Left (**Pin 1**) | `carousel (4 slides)` | `4:5` | `long-lore-drop` | **Welcome Manifesto:** *"Welcome to @unsolicited.lore.drops"* — rules, cadence, no personal names. | `checkCaptionSafety` + alt text >= 12 chars |

### Seeding Cadence
- **Day 0 (Private prep):** Finalize avatar, bio, name field, security checklist, `/ig` link, and run dry-run validation (`buildInstagramDryRunPackage`) on all 9 payloads.
- **Days 1–3 (Quiet seed):** Publish 3 posts/day spaced `>= 4 hours` apart (`#1–3`, `#4–6`, `#7–9`) so the grid fills evenly without spamming notifications.
- **Day 3 (Post-#9 lock):** Pin Posts `#9` (Left), `#8` (Center), `#7` (Right) and populate all 4 Story Highlights (`Start Here`, `Best Drops`, `Series`, `Make Your Own`).
- **Day 4+ (Steady state):** Transition to sustainable cadence (`3–5` drops/week) and log save/share ratios weekly.

### Archive Rules for Test Posts

1. **Test in dry-run first:** Always validate layout, crop, alt text, and caption safety using `buildInstagramDryRunPackage` before uploading anything to Instagram.
2. **Prefix temporary tests:** If a live upload is ever required to verify API formatting or aspect-ratio cropping, keep the test brief, mark it clearly as internal validation in the caption note, and remove it from public view within **15 minutes**.
3. **Archive vs. Delete decision rule:**
   - **Archive** (preferred) any post that received real user comments/shares, served as a launch seed later retired, or needs to stay auditable for insights and moderation history.
   - **Delete permanently** (after capturing a local note if needed) any accidental upload containing a typo in the graphic, wrong aspect-ratio crop, **broken/placeholder URL**, duplicate frame, or **any safety/personal-name violation**.
4. **Never leave broken test posts visible:** Zero `"test 123"`, blank exports, or unstyled draft frames may remain on the live 3×3 grid past verification window.
5. **Re-check before unarchiving:** Before restoring any archived post to the grid, re-run `checkCaptionSafety` against current blocklists and verify its visual frame matches the current dark-studio brand kit and link-in-bio URL (`https://meme.humza.website/ig`).
6. **Quarterly archive sweep:** During the quarterly security review (`PRJ-5305`), inspect the Archive and Drafts folders to purge stale failed experiments and ensure no restricted tokens or personal names remain in saved drafts.
