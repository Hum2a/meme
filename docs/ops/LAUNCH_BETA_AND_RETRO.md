# Launch Beta, Legal, SEO QA, Post-Launch Retro & Final Sign-Off

Operational launch pack for `meme.humza.website` (`Hum2a/meme`), covering:
- **PRJ-5251** — Closed beta invite waves, feedback loop & exit criteria
- **PRJ-5253** — Legal, privacy, terms & cookies launch checklist
- **PRJ-5255** — SEO, Open Graph & share-link launch QA
- **PRJ-5258** — Post-launch retrospective & 30-day review template
- **PRJ-5297** — Final cross-device QA & launch polish sign-off checklist

Related implementation and docs:
- Waitlist & honest `$0` landing UI: [`apps/web/src/components/WaitlistLanding.tsx`](../../apps/web/src/components/WaitlistLanding.tsx)
- Pricing & dark-pattern guard: [`packages/shared/src/pricing.ts`](../../packages/shared/src/pricing.ts)
- Launch-day runbook & rollback: [`docs/ops/HELP_AND_LAUNCH_RUNBOOK.md`](./HELP_AND_LAUNCH_RUNBOOK.md)
- SEO & Search Console runbook: [`docs/ops/SEO_SEARCH_CONSOLE_SETUP.md`](./SEO_SEARCH_CONSOLE_SETUP.md)
- Legal, privacy & safety pack: [`docs/policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md)
- WCAG 2.2 AA & mobile audit: [`docs/design/WCAG_2_2_AA_AUDIT.md`](../design/WCAG_2_2_AA_AUDIT.md)
- Performance & bundle budgets: [`docs/ops/PERFORMANCE_AND_BUNDLE_BUDGETS.md`](./PERFORMANCE_AND_BUNDLE_BUDGETS.md)
- Support FAQ & `@unsolicited.lore.drops` policy: [`docs/ops/SUPPORT_AND_IG_POLICY.md`](./SUPPORT_AND_IG_POLICY.md)

---

## 1. Closed Beta Plan — Invite Waves, Feedback & Success Criteria (PRJ-5251)

### Invite Wave Schedule

Keep each wave bounded until the previous wave holds steady on reliability, guardrail compliance, and support load. Use honest beta labelling in all invites (no countdowns, fake scarcity, or pre-checked marketing opt-ins).

| Wave | Cohort Size | Audience | Entry Gate | Duration |
| --- | --- | --- | --- | --- |
| **Wave 0 (Dogfood)** | 2–5 | Maintainer & internal smoke testers | `main` CI green, `smoke-test.mjs` 6/6 pass, bundle budget green | 2–3 days |
| **Wave 1 (Creators)** | 15–25 | Meme editors & mobile/desktop browser testers | Zero open SEV-1/P0 bugs from Wave 0; anonymous export verified | 5–7 days |
| **Wave 2 (Agents / Devs)** | 50–75 | MCP, REST API, CLI & TypeScript/Python SDK users | Scoped `meme_*` key lifecycle & `429`/`402` handling verified | 7 days |
| **Wave 3 (Waitlist Broad)** | 100–250 | Waitlist sign-ups across iOS, Android (incl. low-end), and desktop | Wave 1–2 error rate `< 1%`, CWV p75 within budget, FAQ updated | 7–10 days |

### Feedback Capture & Triage Rubric

- **Channels:** GitHub Issues on `Hum2a/meme`, in-app `FeedbackWidget`, or the designated support inbox. Remind testers **never** to share secrets, `meme_*` keys, session cookies, or personal names.
- **Required fields for bug reports:** route/tab, device/browser, reproduction steps, expected vs. actual result, and redacted HTTP status / `Retry-After` if API-related.
- **Triage mapping** (aligned with [`SUPPORT_AND_IG_POLICY.md`](./SUPPORT_AND_IG_POLICY.md)):
  - **P0 / SEV-1:** Outage, data loss, secret exposure, `$0` AI cap bypass, or `@unsolicited.lore.drops` personal-name leak → halt next wave and mitigate immediately.
  - **P1 / SEV-2:** Broken anonymous export, failed BYO upload, broken MCP tool, or widespread `5xx` → fix before expanding wave.
  - **P2 / SEV-3:** Minor layout glitch, confusing error copy, keyboard snag, or missing FAQ item → queue for polish pass.
  - **P3 / SEV-4:** Nice-to-have template/feature request → log to backlog.

### Beta Exit / Launch Success Criteria

All criteria must hold for **48 consecutive hours** during Wave 3 before opening public launch (`mode="live"` on `WaitlistLanding`):

| Metric | Target | Verification Source |
| --- | --- | --- |
| Live smoke test | 6/6 checks passing (`GET /`, `/api/v1/health`, `/api/v1/stats`, `/api/v1/openapi.json`, `/llms.txt`, `POST /api/v1/mcp`) | `node scripts/smoke-test.mjs https://meme.humza.website` |
| API/Worker `5xx` rate | `< 1%` (zero sustained `> 5%` spikes) | Cloudflare Workers Logs / Observability |
| Anonymous export success | `>= 98%` successful PNG/JPEG/WebP exports in tester cohort | Beta tester checklist + error reports |
| `$0` AI spend cap integrity | `defaultAiSpendCapUsd === 0`; zero unapproved paid AI calls | `/api/v1/stats` & `ai_usage_ledger` |
| Safety guardrail compliance | `100%` of `@unsolicited.lore.drops` test captions checked; zero personal names leaked | `check_caption_safety` tests & dry-run audit |
| Accessibility blockers | `0` serious/critical axe violations; keyboard-only modal & form flows pass | [`WCAG_2_2_AA_AUDIT.md`](../design/WCAG_2_2_AA_AUDIT.md) |
| Bundle size budgets | JS gzip `<= 250 KB`, CSS gzip `<= 35 KB` | `node scripts/check-bundle-size.mjs` |
| Beta satisfaction signal | Clear majority of testers complete first meme export without assistance; recurring friction points documented | Wave 1–3 feedback summary |

---

## 2. Legal, Privacy, Terms & Cookies Launch Checklist (PRJ-5253)

> [!IMPORTANT]
> Legal docs referenced below remain **"Draft — review before public legal reliance"** until qualified UK counsel confirms final publication copy. Do not remove the draft banner until sign-off is recorded.

### Privacy, Data Protection & Governance

- [ ] Controller legal name, contact email (`privacy@`), and UK supervisory authority link (ICO — `https://ico.org.uk`) confirmed and live on `/privacy`.
- [ ] ROPA matches live bindings (`meme-db` D1, `meme-media` R2 in `WEUR` / `LHR`, `ASSETS`) per [`LEGAL_PRIVACY_AND_SAFETY_PACK.md`](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md).
- [ ] Waitlist email handling verified: emails stored only for beta/launch invites, no third-party ad/tracker sharing, working unsubscribe/deletion request path.
- [ ] Subprocessor list current (Cloudflare, GitHub) with signed DPAs / UK transfer addenda (IDTA or UK Addendum to EU SCCs) confirmed.
- [ ] ICO 72-hour breach runbook owner named and internal breach register initialised.
- [ ] Account deletion and meme deletion flows (`DELETE /api/v1/memes/:slug`, API key revocation) tested end-to-end.

### Terms, AUP, IP & Honest Pricing

- [ ] UK Consumer Terms of Service, Acceptable Use Policy, and Community Guidelines reviewed and linked from footer (`SiteFooter` links `/privacy`, `/terms`).
- [ ] Built-in template provenance verified: original, CC0/public domain, or explicitly licensed assets only; `docs/licenses/Anton-OFL.txt` present; zero proprietary `Impact` or ripped franchise images.
- [ ] BYO upload notice clearly states users must hold rights to uploaded images and anonymous uploads remain local in the browser.
- [ ] All launch/pricing/waitlist copy passes `checkDarkPatterns` with zero findings and confirms `$0` free-forever, watermark-free exports, `$0` default AI spend cap, and visible cancellation path for any optional paid plan.
- [ ] `@unsolicited.lore.drops` authorisation policy and no-personal-names guardrail documented and enforced in API/MCP.

### Cookies & Browser Storage Audit (UK PECR)

| Storage Key / Cookie | Type | Purpose | Duration | Strictly Necessary? | Consent Banner Trigger? |
| --- | --- | --- | --- | --- | --- |
| `meme_session` (`HttpOnly`, `Secure`, `SameSite=Lax`) | First-party cookie | Optional authenticated session | Up to 30 days (cleared on logout) | Yes (user-initiated login) | No |
| `meme-studio:onboarding-dismissed` | `localStorage` | Remember dismissed onboarding walkthrough | Persistent until cleared | Functional preference | No |
| Theme preference key | `localStorage` | Remember dark/light theme choice | Persistent until cleared | Functional preference | No |
| `meme-studio:waitlist-email` (optional client flag) | `localStorage` | Optional local state convenience | Persistent until cleared | Functional preference | No |
| Third-party analytics / ad cookies | None (`0` scripts) | Not used (`THIRD_PARTY_SCRIPT_BUDGET = 0`) | N/A | N/A | **Stop & add PECR consent UI before ever adding any non-essential tracker** |

- [ ] Verify in DevTools **Application → Cookies / Local Storage** on an incognito visit that **zero** third-party cookies or tracking scripts load on `/`.

---

## 3. SEO, Open Graph & Share-Link Launch QA (PRJ-5255)

Pair this checklist with [`SEO_SEARCH_CONSOLE_SETUP.md`](./SEO_SEARCH_CONSOLE_SETUP.md).

### Indexing, Sitemaps & Canonicals

- [ ] Google Search Console Domain TXT record verified and kept permanently in Cloudflare DNS.
- [ ] Bing Webmaster Tools imported from Search Console (optional IndexNow key stored only in deployment secrets).
- [ ] `https://meme.humza.website/sitemap.xml`, `sitemap-pages.xml`, `sitemap-images.xml`, and `sitemap-locales.xml` return `200 OK` with XML `Content-Type` and show **Success** in Search Console.
- [ ] `https://meme.humza.website/robots.txt` returns `200 OK` — allows `/`, `/api/v1/openapi.json`; disallows `/api/`, `/admin/`, `/auth/`, `/account/`, `/drafts/`, `/settings/`.
- [ ] Canonical check: URLs with `?utm_source=test&fbclid=123` or trailing slashes (except `/`) canonicalise cleanly to the stripped URL.
- [ ] Embed/private/removed meme pages (`?embed=1`, unlisted, deleted) serve `noindex` as expected.
- [ ] Reciprocal `hreflang` + `x-default` entries validated for supported locales.
- [ ] `/llms.txt`, `/llms-full.txt`, `/api/v1/openapi.json`, and `/.well-known/ai-plugin.json` return `200 OK`.

### Structured Data & Rich Results

- [ ] `/` passes `WebSite` + `SearchAction` JSON-LD check.
- [ ] `/templates/category/classic` passes `BreadcrumbList` and `FAQPage` checks.
- [ ] `/templates/classic-macro` passes `ImageObject`, `FAQPage`, `HowTo`, and `BreadcrumbList` checks.
- [ ] Public `/m/<slug>` passes `ImageObject` validation with zero critical errors.

### Open Graph & Share-Link Preview Matrix

Test representative URLs (`/`, `/templates/classic-macro`, a public `/m/<slug>`, and a non-existent `/m/does-not-exist-qa`):

| Surface / Network | Check | Pass? |
| --- | --- | --- |
| `<title>` & `<meta name="description">` | Unique, accurate, `$0` / watermark-free copy, zero dark patterns | [ ] |
| `og:title`, `og:description`, `og:url`, `og:type` | Present, absolute canonical URL, properly HTML-escaped | [ ] |
| `og:image` + `og:image:alt` | `1200×630` (or valid aspect), returns `200 OK` without auth/cookie, descriptive alt text | [ ] |
| `twitter:card` | `summary_large_image` renders cleanly with image and title | [ ] |
| Discord / Slack / WhatsApp / X / LinkedIn | Paste real link into unfurler/debugger; verify crisp preview, no broken image, no login wall | [ ] |
| Removed / `404` / private link | Does **not** leak private captions, images, or internal stack traces in OG tags | [ ] |

---

## 4. Post-Launch Retro & 30-Day Review Template (PRJ-5258)

### Part A — Post-Launch Retrospective (Run T+48h to T+72h)

```markdown
# Launch Retrospective — meme.humza.website
- **Launch Date (UTC):** YYYY-MM-DD
- **Worker Version ID:** <id>
- **Facilitator / Owner:** <name or handle — no private personal info>
- **Overall Outcome:** Smooth | Minor issues | Rolled back & re-launched

## 1. Timeline vs. Runbook
| Milestone | Planned (UTC) | Actual (UTC) | Delta / Notes |
| --- | --- | --- | --- |
| T-60 readiness check | | | |
| T-15 freeze & baseline smoke | | | |
| T-0 deploy & live smoke | | | |
| T+30 tail logs & watch | | | |
| T+24h verification | | | |

## 2. Launch-Window Metrics
| Metric | Target | Observed | Status |
| --- | --- | --- | --- |
| Smoke test (`scripts/smoke-test.mjs`) | 6/6 | | |
| `5xx` rate | `< 1%` | | |
| `429` rate-limit ratio | `< 15%` | | |
| JS / CSS gzip bundle size | `<= 250 KB` / `<= 35 KB` | | |
| `defaultAiSpendCapUsd` | `$0` | | |
| Incidents / rollbacks triggered | 0 | | |

## 3. What Went Well
- ...

## 4. What Surprised Us / Rough Edges
- ...

## 5. Action Items
| Ticket | Action | Owner | Due Date | Status |
| --- | --- | --- | --- | --- |
| PRJ-XXXX | | | YYYY-MM-DD | Open |
```

### Part B — 30-Day Post-Launch Review Template

```markdown
# 30-Day Review — meme.humza.website
- **Review Period (UTC):** YYYY-MM-DD to YYYY-MM-DD
- **Baseline Worker Version:** <start-id> → <end-id>

## 1. Product Adoption & Feedback
- Total exports (anonymous vs. signed-in, if measured without tracking cookies): ...
- Waitlist conversion / beta cohort completion rate: ...
- Top 3 templates used & remixed: ...
- Top 3 support/feedback themes (with PRJ-* links): ...

## 2. Reliability, Performance & CWV (p75)
| Route | LCP (target) | INP (target) | CLS (target) | TTFB (target) | Status |
| --- | --- | --- | --- | --- | --- |
| `/` (`home`) | `<= 2200 ms` | `<= 150 ms` | `<= 0.10` | `<= 600 ms` | |
| `/templates/:slug` | `<= 2500 ms` | `<= 200 ms` | `<= 0.10` | `<= 800 ms` | |
| Editor | `<= 3000 ms` | `<= 200 ms` | `<= 0.10` | `<= 1000 ms` | |
| `/m/:slug` | `<= 2000 ms` | `<= 150 ms` | `<= 0.05` | `<= 600 ms` | |

- Uptime / `5xx` incidents / rollbacks (link postmortems): ...
- Current bundle sizes (`node scripts/check-bundle-size.mjs`): JS `___ KB gz`, CSS `___ KB gz`

## 3. Cost, Spend Cap & Safety Compliance
- `defaultAiSpendCapUsd` remained `$0` all 30 days? Yes / No (explain)
- `ai_usage_ledger` total approved spend: `$0.00` (or exact approved figure)
- Cloudflare Workers / D1 / R2 usage vs. plan limits (check egress & `8 MB` cap): ...
- `@unsolicited.lore.drops` safety audit: `___` captions checked, `0` personal-name violations
- Third-party tracker audit: still `0` external tracker scripts? Yes / No

## 4. SEO & Search Health
- Search Console indexed template pages / unexpected `noindex` count: ...
- Crawl errors / soft 404s / rich-result warnings: ...
- Top organic queries & share-link referral sanity check: ...

## 5. Next-30-Day Decisions
| Area | Decision (Keep / Iterate / Defer / Cut) | Rationale | Ticket |
| --- | --- | --- | --- |
| | | | |
```

---

## 5. Final Cross-Device QA & Launch Polish Sign-Off Checklist (PRJ-5297)

### Cross-Device & Browser Matrix

| Environment | Viewport / Mode | Anonymous Edit + Export | BYO Upload | Waitlist / Live CTAs | Layout / Overflow | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop Chrome (latest) | `1280×800`, `1440×900` | [ ] | [ ] | [ ] | [ ] | [ ] |
| Desktop Firefox (latest) | `1280×800` | [ ] | [ ] | [ ] | [ ] | [ ] |
| Desktop Safari / Edge | `1280×800` | [ ] | [ ] | [ ] | [ ] | [ ] |
| iOS Safari | `390×844` + safe-area insets | [ ] | [ ] | [ ] | [ ] | [ ] |
| Android Chrome (incl. low-end / 4× CPU) | `390×844` | [ ] | [ ] | [ ] | [ ] | [ ] |
| Tablet / Foldable | `768×1024`, `1024×768` | [ ] | [ ] | [ ] | [ ] | [ ] |
| Reflow & Zoom | `320×568` & `200%` text zoom | [ ] | [ ] | [ ] | Zero horizontal scroll | [ ] |

### Accessibility, Motion & Copy Polish

- [ ] `prefers-reduced-motion: reduce`: aurora blobs stop animating, buttons/cards disable hover lift and spinner animation, `WaitlistLanding` transitions collapse cleanly (`motion-reduce:*`).
- [ ] Dark mode, light mode, and `forced-colors` preserve legible contrast and visible `>= 2px` focus rings.
- [ ] Keyboard-only pass: Tab order logical, `Escape` closes modals and restores focus, waitlist form submits via `Enter`, inline error links via `aria-describedby` and announces via `role="alert"`.
- [ ] Screen reader spot-check (NVDA / VoiceOver / TalkBack): landmarks announced, `aria-live="polite"` success message spoken, icon-only controls labelled, touch targets `>= 24px` (44px ergonomic on mobile).
- [ ] Honest `$0` copy pass confirmed across landing, editor, export, pricing, limits, errors, and onboarding: zero dark patterns (`checkDarkPatterns`), zero fake scarcity, clear recovery steps for `401`/`402`/`403`/`429` and canvas taint errors.
- [ ] Zero console errors or unhandled promise rejections on `/`, `/accessibility.html`, `/status.html`, and `/api-docs.html`.

### Verification Gates & Final Go / No-Go Sign-Off

```powershell
# Run from repo root (Windows PowerShell 5.1)
npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test }; if ($LASTEXITCODE -eq 0) { npm run build }; if ($LASTEXITCODE -eq 0) { node scripts/check-bundle-size.mjs }
node scripts/smoke-test.mjs https://meme.humza.website
```

| Role | Gate / Sign-Off Item | Status (Go / Hold) | Date (UTC) | Notes |
| --- | --- | --- | --- | --- |
| Engineering | CI green, typecheck, tests, build, bundle budget & `smoke-test.mjs` 6/6 | Pending | — | |
| Product / Copy | Honest `$0` free-forever copy pass & zero dark patterns (`PRJ-5296`) | Pending | — | |
| Accessibility / QA | Cross-device matrix, reduced motion & WCAG 2.2 AA check (`PRJ-5295`, `PRJ-5297`) | Pending | — | |
| Legal / Safety | Legal/privacy/PECR checklist (`PRJ-5253`) & `@unsolicited.lore.drops` guardrail | Pending | — | |
| SEO / Comms | Search Console, sitemaps, OG/share previews (`PRJ-5255`) & status template ready | Pending | — | |
| Operator | Rollback target Worker version recorded (`rollback.yml` verified) | Pending | — | |
