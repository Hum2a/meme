# Performance, Images & Bundle Budgets (`slice-i`)

Covers **PRJ-5081, 5082, 5085, 5087, 5088, 5089, 5090, 5091, 5095, 5096, 5097, 5099, 5100, 5101, 5102, 5103, 5104, 5105, 5106, 5107**.

Pure-TS enforcement helpers live in [`apps/web/src/lib/perf-bundle-suite.ts`](../../apps/web/src/lib/perf-bundle-suite.ts) with unit tests in [`apps/web/src/lib/perf-bundle-suite.test.ts`](../../apps/web/src/lib/perf-bundle-suite.test.ts).

---

## 1. Current Vite 8 Build Baseline

Measured from the current `apps/web/dist/assets` build output and verified with [`scripts/check-bundle-size.mjs`](../../scripts/check-bundle-size.mjs) (gzip level 9, Brotli quality 11):

| Type | File | Raw | Gzip-9 | Brotli-11 | Budget (Gzip) | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| JS | `index-Ttd_KOyK.js` | 672.04 KB (688,174 B) | 181.73 KB (186,091 B) | 151.79 KB (155,433 B) | 250.00 KB | PASS (72.7% used) |
| CSS | `index-DTQFI_lW.css` | 92.78 KB (95,007 B) | 13.62 KB (13,949 B) | 10.83 KB (11,087 B) | 35.00 KB | PASS (38.9% used) |
| Map | `index-Ttd_KOyK.js.map` | 2,986.37 KB (3,058,038 B) | — | — | Excluded from SW/budgets | Source map |

Other `apps/web/dist` static assets:
- `index.html`: `800 B`
- `favicon.svg`: `420 B`
- `manifest.webmanifest`: `682 B`
- `sw.js`: `1,962 B`
- `ig-avatar.svg`: `4,120 B`
- `api-docs.html`: `14,960 B`
- `status.html`: `11,759 B`
- `llms-full.txt`: `11,056 B`
- `.well-known/ai-plugin.json`: `1,090 B`
- `.well-known/security.txt`: `299 B`

### Bundle Check Command

```bash
node scripts/check-bundle-size.mjs
```

Environment overrides supported by `scripts/check-bundle-size.mjs`:
- `MAX_JS_GZIP_KB` (default: `250`)
- `MAX_CSS_GZIP_KB` (default: `35`)

Brotli-11 shrinks the current JS bundle by **16.5%** over Gzip-9 (`155,433 B` vs `186,091 B`) and the CSS bundle by **20.5%** over Gzip-9 (`11,087 B` vs `13,949 B`).

---

## 2. Core Web Vitals, Attribution & Regression Budgets

Standard thresholds encoded in `CWV_THRESHOLDS` and evaluated by `buildCwvAttributionReport`:

| Metric | Good | Needs Improvement | Poor | Weekly Regression Gate (Warning) |
| --- | ---: | ---: | ---: | --- |
| LCP | `<= 2500 ms` | `<= 4000 ms` | `> 4000 ms` | `+250 ms` and `+10%` |
| INP | `<= 200 ms` | `<= 500 ms` | `> 500 ms` | `+30 ms` and `+10%` |
| CLS | `<= 0.1` | `<= 0.25` | `> 0.25` | `+0.02` and `+20%` |
| FCP | `<= 1800 ms` | `<= 3000 ms` | `> 3000 ms` | `+200 ms` and `+10%` |
| TTFB | `<= 800 ms` | `<= 1800 ms` | `> 1800 ms` | `+100 ms` and `+15%` |

- Attribution beacons strip query strings and hash fragments before leaving the browser (`sanitizeRoutePath`).
- Minimum sample size for weekly regression alerts is `50` per route/device cohort (`insufficient-data` below that).
- Long-task threshold is `50 ms`; `chunkWorkItems` yields to the main thread using a 60 FPS budget (`~12.67 ms` after 4 ms paint reserve) and supports `AbortSignal`.
- `createInputDebouncer` provides deterministic trailing/leading debouncing with `maxWaitMs`, `cancel()`, and `flush()`.

---

## 3. Fonts, Critical CSS & Third-Party Zero Budget

- **2-weight font policy (`FONT_SUBSET_MANIFEST`):**
  - `Inter` (`400`, `700`, Latin `woff2`, `OFL-1.1`, `font-display: swap`, critical preload capped at 2 files)
  - `Anton` (`400`, Latin `woff2`, `OFL-1.1` — matches `docs/licenses/Anton-OFL.txt`)
  - Total font subset budget: `60 KB`. Proprietary `Impact` is explicitly rejected.
- **Critical CSS budget:** `14 KB` (`CRITICAL_CSS_BUDGET_BYTES`). Current Tailwind v4 output is `13.62 KB` gzip / `10.83 KB` Brotli.
- **Resource hints (`planResourceHints`):** At most 4 high-priority preloads (`preload` / `modulepreload`); non-active tabs (`templates`, `gallery`, `agent`) use low-priority `prefetch`.
- **Third-party script budget (`THIRD_PARTY_SCRIPT_BUDGET`):** `0` external scripts, `0 B` external JS transfer, zero inline analytics/tracker snippets (`gtag`, `fbq`, `hotjar`, `segment`, `clarity`, `mixpanel`). Any future exception must be allowlisted and carry an SRI `integrity` attribute.

---

## 4. Images, Templates, Animated Exports & CDN Egress

- **LQIP placeholders (`buildLqipSvgPlaceholder`):** Generates sanitized, aspect-ratio-preserving SVG data URIs (`<= 1024 B`) with optional validated Base83 blurhash metadata and hex-only color stops.
- **Template ingestion (`DEFAULT_TEMPLATE_INGESTION_LIMITS`):**
  - Raw upload cap: `8 MB` (matches Worker upload limit); optimized cap: `350 KB`.
  - Allowed MIME types: `image/webp`, `image/avif`, `image/png`, `image/jpeg`, `image/svg+xml` (SVG checked against `<script>`, `javascript:`, `on*=`, `<foreignObject>`).
  - Dimensions: `320–4096 px`; aspect ratio: `0.35–3.0`; max `20` text slots inside normalized `[0, 1]` bounds.
  - Allowed licenses: `cc0`, `cc0-1.0`, `public-domain`, `original`, `mit`, `ofl-1.1`.
  - Responsive widths emitted: `[320, 640, 1080]`; format order: `avif`, `webp`, `png`.
- **Animated export planner (`ANIMATED_EXPORT_LIMITS`):**
  - Max duration `15 s`; max fps `24` (clamped to `15` for GIF, `18` for WebP); max width `1080 px` (`720 px` for GIF).
  - Size caps: GIF `8 MB`, MP4 `6 MB`, WebM `5 MB`, WebP `4 MB`.
  - Flags `offloadToRenderWorker: true` when total pixel-frames exceed `120M` or estimated size exceeds the format cap.
- **CDN egress & hotlink monitor (`DEFAULT_HOTLINK_POLICY`):**
  - Allowed origins: `https://meme.humza.website`, `http://localhost:5173`, `http://127.0.0.1:5173`.
  - Daily egress thresholds: `5 GB` warn, `10 GB` critical; hotlink ratio cap: `15%`.
  - Checks `/cdn/*` responses for `Cache-Control: public, max-age=31536000, immutable`.

---

## 5. Per-Route JS Budgets, Code-Splitting & Dependency Audit

Current `apps/web/src/App.tsx` statically imports secondary tabs (`AdminTab`, `DesignShowcaseTab`, `GalleryTab`) and produces a single `181.73 KB` gzip JS bundle. `LAZY_CHUNK_REGISTRY` tracks the high-impact splits to reclaim `> 50 KB` gzip from the initial entry:

| Route / Chunk | Max Gzip | Max Brotli | Trigger / Notes |
| --- | ---: | ---: | --- |
| `editor` (shell) | 200 KB | 165 KB | Currently `181.73 KB` gz / `151.79 KB` br (PASS) |
| `templates` | 45 KB | 38 KB | Template browser & marquee |
| `gallery` (`GalleryTab`) | 35 KB | 30 KB | `tab-select` (~10 KB gz) |
| `captions` | 30 KB | 25 KB | Caption safety & IG dry-run |
| `agent` | 35 KB | 30 KB | MCP & JSON parity workbench |
| `admin` (`AdminTab`) | 25 KB | 21 KB | `tab-select` (~12 KB gz) |
| `design` (`DesignShowcaseTab`) | 30 KB | 25 KB | `tab-select` (~14 KB gz) |
| `api-docs` | 20 KB | 16 KB | Static HTML (`14,960 B` raw) |
| `status` | 15 KB | 12 KB | Static HTML (`11,759 B` raw) |

Approved runtime dependency manifest (`DEPENDENCY_AUDIT_MANIFEST`): `react`, `react-dom`, `zustand`, `lucide-react`, `clsx`, `tailwind-merge`, `@meme/shared`, `zod` (all `sideEffects: false`, tree-shakeable). Explicitly forbidden heavy dependencies: `moment`, `lodash`, `axios`, `jquery`, `chart.js`, `echarts`, `three`.

---

## 6. Compression & Service Worker Precache Policy

- **Differential / Brotli policy (`COMPRESSION_POLICY`):**
  - Target: `es2022` modern bundle only (no legacy polyfill bundle).
  - Pre-compress text/JS/CSS/JSON/SVG assets `>= 1024 B` with Brotli-11 and Gzip-9; dynamic responses use Brotli-5.
  - Skip binary/pre-compressed MIME types (`image/webp`, `image/avif`, `image/png`, `font/woff2`, `video/mp4`) and `.map` sourcemaps.
  - Hashed `/assets/*` serve `public, max-age=31536000, immutable`; HTML/SW/manifests serve `public, max-age=0, must-revalidate`. Always emit `Vary: Accept-Encoding`.
- **Service Worker precache allowlist (`apps/web/public/sw.js`):**
  - Cache name: `meme-shell-v1`.
  - Precache allowlist: `["/", "/favicon.svg", "/manifest.webmanifest"]` (`1,902 B` total — well under the `500 KB` total / `250 KB` single-asset caps).
  - Never precached or runtime-cached: non-`GET` requests, cross-origin URLs, `/api/*`, `/cdn/*`, `/.well-known/*`, `/share-target/*`, `/sw.js`, `*.map`, and URLs with query strings or hash fragments.
