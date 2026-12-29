# WCAG 2.2 AA Accessibility, Mobile Ergonomics & PWA Audit

> **Scope:** `slice-i` (PRJ-5108, PRJ-5110, PRJ-5111, PRJ-5114, PRJ-5115, PRJ-5116, PRJ-5117, PRJ-5119, PRJ-5121, PRJ-5122, PRJ-5123, PRJ-5129, PRJ-5130, PRJ-5132, PRJ-5133, PRJ-5134)
> **Code Module:** `apps/web/src/lib/a11y-mobile-suite.ts` (unit tests: `apps/web/src/lib/a11y-mobile-suite.test.ts`)
> **Statement Page:** `apps/web/public/accessibility.html`

## 1. WCAG 2.2 AA Audit Checklist

| Criterion | Area | Backing Utility / Artifact | Status |
| --- | --- | --- | --- |
| SC 1.2.2 / 1.2.3 | Captions & transcripts (WebVTT parse, serialize, CPS readability) | `parseWebVtt`, `serializeWebVtt`, `formatTranscript`, `getActiveVttCues`, `evaluateVttReadability` | Implemented & unit-tested |
| SC 1.3.1 | Landmarks (`banner`, `navigation`, `main`, `contentinfo`) & unique labels | `validateLandmarks` + `apps/web/public/accessibility.html` | Implemented & unit-tested |
| SC 1.3.5 | Identify input purpose (`autocomplete` token allow-list) | `buildFormFieldA11yDescriptor`, `VALID_AUTOCOMPLETE_TOKENS` | Implemented & unit-tested |
| SC 1.4.3 / 1.4.11 | Color contrast, high-contrast palettes & `forced-colors` system tokens | `CONTRAST_TOKEN_MAP`, `resolveContrastTokens`, `auditContrastTokenPalette` | Implemented & unit-tested |
| SC 1.4.4 | 200% zoom text resize without clipping | `evaluateReflow` (`fontClippedAt200`) | Implemented & unit-tested |
| SC 1.4.10 | 320px CSS reflow without horizontal overflow (2D canvas exempted) | `evaluateReflow` (`REFLOW_VIEWPORT_WIDTH_PX = 320`) | Implemented & unit-tested |
| SC 2.3.3 | Reduced motion (`prefers-reduced-motion: reduce`) & safe motion CSS vars | `prefersReducedMotion`, `resolveMotionConfig`, `buildMotionCssVars` | Implemented & unit-tested |
| SC 2.4.3 | Deterministic focus trap order & wrap-around | `computeFocusTrapOrder`, `resolveFocusTrapNextIndex` | Implemented & unit-tested |
| SC 2.4.11 / 2.4.13 | Visible focus indicator (&ge; 2px, &ge; 3:1) & unobscured target check | `evaluateVisibleFocus` | Implemented & unit-tested |
| SC 2.5.8 | Target size (24px WCAG AA minimum + 44px mobile ergonomic + 8px gap) | `evaluateTouchTargets`, `MIN_WCAG_TARGET_PX`, `ERGONOMIC_TARGET_PX` | Implemented & unit-tested |
| SC 3.3.1 / 3.3.3 | Form error association (`aria-invalid`, `aria-describedby`, `aria-errormessage`) | `buildFormFieldA11yDescriptor` + feedback form in `accessibility.html` | Implemented & unit-tested |
| SC 4.1.3 | Status & alert live regions (`aria-live`, `aria-atomic`, uniqueness) | `validateLiveRegions` | Implemented & unit-tested |

## 2. Mobile Ergonomics, Foldable & PWA Readiness

| Capability | Backing Utility | Policy / Default |
| --- | --- | --- |
| Thumb-zone & safe-area insets | `computeSafeAreaInsets`, `buildSafeAreaCssPadding`, `classifyThumbZone`, `resolveBottomBarLayout` | Home indicator & notch clearance via `env(safe-area-inset-*)`; easy/stretch/hard handedness arcs |
| Tablet & foldable breakpoints | `resolveResponsiveLayout`, `BREAKPOINTS_PX` | Phone (`<600`), Large Phone (`600`), Tablet Portrait (`768`), Tablet Landscape (`1024`), Desktop (`1280`), dual-screen `viewportSegments` & `half-opened` hinge gutter |
| Reduced-motion-safe haptics | `triggerSafeHaptic`, `HAPTIC_PATTERNS` | Suppressed under reduced-motion, user opt-out, missing user activation, or missing `navigator.vibrate` |
| Respectful badge & notification opt-in | `evaluateNotificationOptIn`, `recordNotificationPromptOutcome`, `resolveAppBadgeCount`, `applyAppBadge` | User-initiated only, &ge; 2 completed actions, 14-day cooldown, max 3 prompts, badge capped at `99` and cleared at `0` |
| Low-end Android perf budget | `PERFORMANCE_BUDGETS`, `LOW_END_ANDROID_PERF_BUDGET`, `detectPerformanceTier`, `checkPerformanceBudget` | LCP &le; 2500ms, INP &le; 200ms, CLS &le; 0.1, FCP &le; 1800ms, TTFB &le; 800ms, JS &le; 170KB gz, CSS &le; 35KB gz, images &le; 250KB, blur/prefetch disabled on low tier |

## 3. CI Automated Axe & Keyboard Smoke Plan

### 3.1 Unit & Static Checks (every PR)
1. Pure TypeScript logic suite:
   ```sh
   npx vitest run apps/web/src/lib/a11y.test.ts apps/web/src/lib/a11y-mobile-suite.test.ts
   ```
2. Type safety gate:
   ```sh
   npm --workspace @meme/web exec -- tsc --noEmit --singleThreaded
   ```

### 3.2 Headless Browser Axe Gate (Playwright + `@axe-core/playwright`)
Target routes: `/`, `/accessibility.html`, `/status.html`, `/api-docs.html`.
- Run axe rulesets with tags `["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]`.
- Fail CI on any `serious` or `critical` violation.
- Run matrix across:
  - Color schemes: `dark`, `light`, `forcedColors: "active"`
  - Motion: `reducedMotion: "reduce"`
  - Viewports: `320×568` (reflow), `390×844` (mobile), `768×1024` (tablet portrait), `1280×800` (desktop)
  - Text zoom check: root `font-size: 200%` verifying zero horizontal page scroll (`scrollWidth <= clientWidth`).

### 3.3 Keyboard Smoke Flow
1. Load `/` and press `Tab` once — verify skip link or first interactive header control receives a visible focus ring (&ge; 2px, &ge; 3:1 contrast) and is not clipped by sticky chrome.
2. Open a modal dialog (e.g., Auth or Export modal) — verify focus enters the dialog, `Tab` / `Shift + Tab` wrap strictly inside the dialog, and `Escape` closes the modal and restores focus to the trigger.
3. On the editor canvas layer list — verify layers can be reordered via keyboard controls without drag-and-drop and nudged via `Arrow` / `Shift + Arrow` keys.
4. Load `/accessibility.html` — submit the empty feedback form via keyboard, verify focus moves to the first invalid field (`aria-invalid="true"`), `role="alert"` error displays, and live status announces validation feedback; then fill valid inputs and verify the report generates locally with copy/download actions operable by `Enter`/`Space`.

### 3.4 Performance Smoke Budget (Low-End Android Profile)
- Emulate 4&times; CPU slowdown and Slow 4G network throttling (Lighthouse CI or WebPageTest).
- Pass collected metrics (`lcpMs`, `inpMs`, `cls`, `fcpMs`, `ttfbMs`, gzip JS/CSS/image sizes) into `checkPerformanceBudget(metrics, "low")` and fail CI on regressions.

### 3.5 Manual Assistive Technology Verification (pre-release)
- Windows: NVDA + Firefox/Chrome (landmarks, live regions, `forced-colors` High Contrast Black/White).
- macOS / iOS: VoiceOver + Safari (focus order, safe-area inset clearance, 44px touch targets, Dynamic Type).
- Android: TalkBack + Chrome (touch exploration, reduced motion, haptics opt-in, low-end RAM tier).
