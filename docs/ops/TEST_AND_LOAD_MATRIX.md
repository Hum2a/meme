# Test, Load, Abuse, Migration & Device Matrix (`slice-j`)

> **Scope:** PRJ-5196, PRJ-5197, PRJ-5198, PRJ-5199, PRJ-5200, PRJ-5201, PRJ-5202, PRJ-5203, PRJ-5204, PRJ-5206, PRJ-5207
> **Primary Test Suite:** [`apps/api/src/slice-j-e2e-and-load.test.ts`](../../apps/api/src/slice-j-e2e-and-load.test.ts) (100% edge-safe, zero `node:fs`/`node:path` imports)
> **Related Docs:** [`LOAD_TEST_AND_ALERTING_PLAN.md`](./LOAD_TEST_AND_ALERTING_PLAN.md), [`WCAG_2_2_AA_AUDIT.md`](../design/WCAG_2_2_AA_AUDIT.md)

---

## 1. Execution Summary (Observed)

| Check | Command | Result | Duration |
| --- | --- | --- | --- |
| Slice-J Vitest Suite | `npx vitest run --config apps/api/vitest.config.ts apps/api/src/slice-j-e2e-and-load.test.ts` | **1 passed (1) — 20 passed (20)** | `2966ms` tests (`7.02s` total) |
| Root Vitest invocation | `npx vitest run apps/api/src/slice-j-e2e-and-load.test.ts` | Fails at root without workspace config (`Cannot find package 'wbg'` for `@resvg/resvg-wasm/index_bg.wasm`); run via `--config apps/api/vitest.config.ts` or `npm --workspace @meme/api test` | `1.38s` |
| `@meme/api` Typecheck | `npm --workspace @meme/api exec -- tsc --noEmit --singleThreaded` | **0 errors** in `src/slice-j-e2e-and-load.test.ts` (1 pre-existing error outside scope: `src/lib/billing-engine.test.ts(388,22)` `TS2339`) | — |

---

## 2. Test Coverage Matrix (`slice-j-e2e-and-load.test.ts`)

| Ticket(s) | Suite Section | Tests | Verified Contracts & Invariants | Observed Time |
| --- | --- | ---: | --- | --- |
| PRJ-5196 | Account flow E2E contracts | 2 | Disposable-email block (`400`), `POST /api/v1/auth/register` (`201`, HttpOnly `meme_session`), duplicate email block (`409`), `/api/v1/auth/me`, logout clears session, wrong-password rejection (`401`), login (`200`), `POST /api/v1/memes` D1 + R2 persistence (`201`), `GET /api/v1/memes/:slug` reopen + `igDryRun`, `GET /api/v1/memes` listing, unauth (`401`) & cross-user (`403`) delete guards, owner delete (`200`, removes D1 + R2, reopen `404`), `buildUserDataExport` sensitive-field scrubbing, `planAccountDeletion` `"DELETE"` confirmation + ordered cascade (`sessions → api_keys → memes → users`) + R2 keys | `676ms` (E2E) |
| PRJ-5197 | Billing test-mode lifecycle & entitlements | 3 | `FREE_TIER_ALLOWANCE` (unlimited watermark-free anonymous exports, `$0` free AI credits), `PLAN_ENTITLEMENTS` (anonymous/free `$0` cap, pro `$5` cap), `checkEntitlement` (`export`, `saved_memes`, `ai_spend`, kill switch), `InMemoryCreditsLedger` lifecycle (grant → unapproved blocked `approval_required` → approved debit → idempotent retry → partial refund `1 - delivered/requested` → double-refund blocked `already_refunded`), `detectCreditFarming` (disposable email, exact IP burst), live `POST /api/v1/ai/generate` returns `402 approval_required` | `< 50ms` |
| PRJ-5198, PRJ-5199 | Deterministic SVG/PNG/JPG/GIF/MP4 spec hash invariants | 4 | Key-order-independent `canonicalizeMemeDocument` + pure-JS `sha256Hex` (64-char hex), `validateSpecPortabilityRoundTrip`, `exportMemeDocumentJsonSchema` (Draft 2020-12), byte-identical `buildPostSvg` across `viral-news`/`approve-reject`/`classic-macro`/`youtube-thumbnail` and `buildGenericTemplateSvg`, deterministic `buildHeadlessRenderDescriptor` cache keys (`png` vs `jpeg`), `PLATFORM_EXPORT_PRESETS` (`>= 7` presets), `validateAnimatedRenderRequest` (`gif`/`mp4`/`webm` codecs + GIF >30fps rejection), `buildBatchRenderManifest` deterministic up to 50 items and rejection of 51, live `POST /api/v1/posts/render` PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`) + identical Web Crypto SHA-256 across repeated calls, `buildSignedHotlinkUrl`/`verifySignedHotlinkUrl` HMAC + expiry + tamper rejection | `326ms` (render + HMAC) |
| PRJ-5199 | Embedded Anton font determinism check | 1 | `ANTON_FONT_BASE64` (`> 50,000` chars) decodes via edge-safe `atob` to `> 100,000` bytes, valid SFNT TrueType header (`0x00 0x01 0x00 0x00`), identical byte length and Web Crypto SHA-256 across repeated decodes | `< 50ms` |
| PRJ-5200 | Concurrent rate-limit & quota abuse burst tests | 3 | 250-call `Promise.all` burst on `InMemoryTokenBucketLimiter` enforces exact ceiling (`30` allowed / `220` denied, `remaining === 0`, `retryAfterSeconds >= 1`); Hono `createRateLimitMiddleware` burst emits exact `429` + `Retry-After` + `RateLimit-Remaining: 0` while `/api/v1/health` and `/api/v1/ready` stay `200`; `ENDPOINT_RATE_LIMIT_MATRIX` blocks anon on `publish`/`upload`/`ai_gen` (`limit === 0`) and marks `ai_gen` fail-closed; `checkSignupVelocity` (`5/hr`), `detectAgentKeyAnomaly` (`meme_badkey`), and `evaluateCostExhaustionAlarm` (`critical`, `shouldPageOps`, `shouldShedAiGen`) | `< 50ms` |
| PRJ-5201, PRJ-5202 | Export & render queue spike load tests | 2 | 40 concurrent `GET /api/v1/templates` + 12 concurrent `POST /api/v1/posts/render` (`viral-news` & `classic-macro`) with `0` 5xx responses, bounded `p95` latencies, and `evaluateSloThresholds` returning `healthy`; 100-item overdue queue recovery via `recoverMissedSlots` guaranteeing strict `>= 3_600_000 ms` anti-burst spacing against existing future slots; `shiftQueueSchedule`, `swapQueueOrder`, `buildDailyDigest`, `reconcileQueueWithPublished`, and `evaluateApprovalTransition` (`auto_post_disabled` when `actorRole: "system"` and `autoPostAllowed: false`) | `1843ms` (spike) |
| PRJ-5203 | Static HTML a11y sanity checks | 2 | Edge-safe `auditHtmlA11y` validator checking `html[lang]`, `<title>`, responsive viewport without zoom lock, `<header>`, `<nav aria-label>`, `<main>`, `<h1>`, `<footer>`, and skip link against structural mirrors of `accessibility.html`, `api-docs.html`, and `status.html` plus broken fixture catching `html-has-lang`, `document-title`, `landmark-main`, `meta-viewport-zoom` | `< 10ms` |
| PRJ-5204 | D1 migration expand-contract validation | 2 | Edge-safe `validateD1MigrationSafety` validates canonical table graphs of `0001_init.sql` (9 tables) and `0002_extended_schema.sql` (10 tables) for `IF NOT EXISTS` idempotency, zero destructive ops, and complete FK target resolution; negative fixture flags `non_idempotent_create_table`, `missing_fk_target`, `not_null_without_default`, `breaking_rename_column`, `destructive_drop_column`, `destructive_drop_table` | `< 10ms` |
| PRJ-5206, PRJ-5207 | Browser & device viewport matrix | 1 | Validates frozen `DEVICE_VIEWPORT_MATRIX` uniqueness, engine coverage (`chromium`, `webkit`, `gecko`), `>= 320×568` bounds, `>= 24px` WCAG target floor, `>= 44px` touch target floor (`>= 360px` touch viewports), and foldable dual-screen hinge gutter (`32px`) | `< 10ms` |
| **Total** | **9 `describe` blocks** | **20** | **All passing** | **`2966ms`** |

---

## 3. Golden-File & Format Determinism Matrix

| Artifact / Format | Generator / Validator | Determinism Guarantee | Notes |
| --- | --- | --- | --- |
| `MemeDocument v1` JSON | `canonicalizeMemeDocument`, `sha256Hex` | Identical 64-char SHA-256 regardless of object key order | Draft 2020-12 JSON Schema exported via `exportMemeDocumentJsonSchema` |
| `SVG` (post formats) | `buildPostSvg` (`@meme/shared`) | Byte-for-byte identical output across repeated renders | Verified for `viral-news`, `approve-reject`, `classic-macro`, `youtube-thumbnail` |
| `SVG` (generic templates) | `buildGenericTemplateSvg` | Byte-for-byte identical output across repeated renders | Covers starter template library artwork |
| `PNG` (edge server render) | `POST /api/v1/posts/render` (`renderSvgToPng` + Resvg WASM) | Valid PNG signature (`89 50 4E 47 0D 0A 1A 0A`) + identical Web Crypto SHA-256 | Uses embedded Anton font with `loadSystemFonts: false` |
| `JPG` / `PNG` descriptors | `buildHeadlessRenderDescriptor` | Distinct, reproducible `cacheKey` per `(doc, format, scale, quality)` | Export sizes sourced from `PLATFORM_EXPORT_PRESETS` |
| `GIF` / `MP4` / `WebM` | `validateAnimatedRenderRequest` | Codec pinning (`gif89a`, `h264/yuv420p`, `vp9/opus-none`) + frame/FPS bounds | Rejects `gif` at `> 30 fps` and animations `> 600` frames |
| Batch Manifest (up to 50) | `buildBatchRenderManifest` | Reproducible `batchId` from item cache-key SHA-256 digest | Hard-rejects batch requests with `> 50` items |
| Signed CDN Hotlink | `buildSignedHotlinkUrl` / `verifySignedHotlinkUrl` | HMAC-SHA256 with constant-time `timingSafeEqualHex` | Verified valid, expired, and tampered URL rejections |
| Embedded Font (`Anton`) | `ANTON_FONT_BASE64` (`apps/api/src/lib/anton-font.ts`) | SFNT header `0x00010000`, `> 100 KB`, identical SHA-256 across decodes | OFL-1.1 (`docs/licenses/Anton-OFL.txt`); zero external network dependency |

---

## 4. Load, Abuse & Queue Spike Matrix

| Scenario | Concurrency / Volume | Guard / Mechanism | Expected Behavior | Test Status |
| --- | --- | --- | --- | --- |
| Token bucket burst | 250 concurrent calls (`limit = 30`) | `InMemoryTokenBucketLimiter` | Exact `30` allowed / `220` denied; no negative remaining count | PASS |
| Auth endpoint flood | `authLimit + 15` concurrent `POST /api/v1/auth/login` | `createRateLimitMiddleware` | Exact `429` + `Retry-After` + `RateLimit-Remaining: 0`; `/health` & `/ready` stay `200` | PASS |
| Anonymous write/cost abuse | Matrix lookup | `ENDPOINT_RATE_LIMIT_MATRIX` | `anon.limit === 0` for `publish`, `upload`, `ai_gen`; `failClosedOnStoreError: true` | PASS |
| Signup burst | 7 attempts / 7s (`maxPerHour = 5`) | `checkSignupVelocity` | `5` allowed, `2` throttled | PASS |
| Rogue agent API key | 20 events (15 × `429`) | `detectAgentKeyAnomaly` | Flags `meme_badkey` | PASS |
| DDoS / budget spike | `$4.80/$5.00`, `120` RPS (12× baseline), `35%` throttle | `evaluateCostExhaustionAlarm` | `level: "critical"`, `shouldPageOps: true`, `shouldShedAiGen: true` | PASS |
| Mixed read + render spike | 40 concurrent `GET /api/v1/templates` + 12 concurrent `POST /api/v1/posts/render` | `@meme/api` + `evaluateSloThresholds` | `0` 5xx, read p95 `< 2000ms`, render p95 `< 10000ms`, `overallSeverity: "healthy"` | PASS |
| Overdue IG queue spike | 100 overdue items + 1 future slot | `recoverMissedSlots` | All 100 rescheduled with `>= 3_600_000 ms` spacing and zero collisions | PASS |

---

## 5. Static HTML Accessibility Audit Findings (PRJ-5203)

> Note: `apps/api/src/slice-j-e2e-and-load.test.ts` audits structural mirrors of the three static HTML pages in `apps/web/public/` to remain edge-safe without `node:fs`. Full DOM/axe checks are specified in [`WCAG_2_2_AA_AUDIT.md`](../design/WCAG_2_2_AA_AUDIT.md).

| Page (`apps/web/public/`) | `lang` | `<title>` | Responsive Viewport | Landmarks (`header`/`nav`/`main`/`footer`) | `<h1>` | Skip Link | Audit Result |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| `accessibility.html` | Yes (`en`) | Yes | Yes | Yes (`role="banner"`, `aria-label`, `role="contentinfo"`) | Yes | Yes | **PASS** (0 errors, 0 warnings) |
| `api-docs.html` | Yes (`en`) | Yes | Yes | Yes (`nav aria-label="Primary"`) | Yes | Missing (warning) | **PASS** (0 errors) |
| `status.html` | Yes (`en`) | Yes | Yes | Yes (`nav aria-label="Primary"`) | Missing (warning) | Missing (warning) | **PASS** (0 errors; follow-up: add `<h1>` + skip link) |

---

## 6. D1 Migration Expand-Contract Validation (PRJ-5204)

| Migration File | Tables Created | Idempotent (`IF NOT EXISTS`) | Destructive Ops | Foreign Key Graph | Result |
| --- | ---: | :---: | :---: | :---: | --- |
| `apps/api/migrations/0001_init.sql` | 9 (`users`, `sessions`, `accounts`, `verifications`, `api_keys`, `templates`, `memes`, `ai_usage_ledger`, `ig_queue_items`) | Yes | None | Valid | **PASS** |
| `apps/api/migrations/0002_extended_schema.sql` | 10 (`assets`, `renders`, `credits_ledger`, `collections`, `collection_items`, `signals`, `reports`, `audit_log`, `webhooks`, `idempotency_keys`) | Yes | None | Valid against `0001` + `0002` | **PASS** |

Enforced expand-contract rules:
- Rejects `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, and `ALTER TABLE ... RENAME COLUMN`.
- Rejects `ALTER TABLE ... ADD COLUMN ... NOT NULL` without `DEFAULT`.
- Requires `IF NOT EXISTS` on `CREATE TABLE`.
- Verifies all `REFERENCES <table>(...)` targets exist in prior or current migration statements.

---

## 7. Browser & Device Viewport Matrix (PRJ-5206, PRJ-5207)

| ID | Label | Viewport (CSS px) | DPR | Engine | Touch | Min Target (px) | Special Notes |
| --- | --- | :---: | :---: | --- | :---: | :---: | --- |
| `reflow-320` | WCAG 1.4.10 Reflow Narrow | `320×568` | 2× | Chromium | Yes | 24 | Single-column reflow check (2D canvas exempted) |
| `android-phone-360` | Low-End Android Chrome | `360×800` | 2× | Chromium | Yes | 44 | Slow 4G / 4× CPU budget target |
| `ios-iphone-390` | iOS Safari Standard | `390×844` | 3× | WebKit | Yes | 44 | Safe-area inset notch & home indicator |
| `large-phone-600` | Large Phone Portrait | `600×960` | 2× | Chromium | Yes | 44 | Thumb-zone bottom bar ergonomics |
| `tablet-portrait-768` | iPad Safari Portrait | `768×1024` | 2× | WebKit | Yes | 44 | Split panel transition breakpoint |
| `tablet-landscape-1024` | Tablet Landscape | `1024×768` | 2× | Gecko | Yes | 44 | Inspector + canvas side-by-side |
| `desktop-1280` | Desktop Laptop (Chrome/Firefox) | `1280×800` | 1× | Gecko | No | 24 | Standard laptop studio layout |
| `desktop-wide-1440` | Desktop Wide (Chromium) | `1440×900` | 2× | Chromium | No | 24 | Wide desktop + keyboard shortcut focus ring check |
| `foldable-dual-1440` | Foldable Dual-Screen Spanning | `1440×900` | 2× | Chromium | Yes | 44 | `32px` hinge gutter spanning layout |

### Pre-Release Cross-Browser Verification Checklist
- Run Playwright + `@axe-core/playwright` across `/`, `/accessibility.html`, `/status.html`, and `/api-docs.html` with `wcag2a`/`wcag2aa`/`wcag21a`/`wcag21aa`/`wcag22aa`.
- Verify `prefers-color-scheme: dark` & `light`, `forced-colors: active`, `prefers-reduced-motion: reduce`, and 200% root font-size zoom.
- Verify manual assistive technology passes: NVDA (Windows), VoiceOver (macOS/iOS), TalkBack (Android).
- Verify pre-existing type error in `apps/api/src/lib/billing-engine.test.ts(388,22)` is resolved separately so workspace `tsc --noEmit` exits `0`.
