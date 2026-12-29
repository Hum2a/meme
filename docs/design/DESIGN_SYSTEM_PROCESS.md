# Design System Process, QA Matrix & Parity Governance

> **Tickets:** PRJ-4479, PRJ-4515, PRJ-4518, PRJ-4519  
> **Companion docs:** [DESIGN_SYSTEM_AND_TOKENS.md](./DESIGN_SYSTEM_AND_TOKENS.md) · [EDITOR_AND_INTERACTION_SPEC.md](./EDITOR_AND_INTERACTION_SPEC.md)  
> **Source of truth:** `apps/web/src/index.css`, `apps/web/src/lib/design-system-tokens.ts`, `apps/web/src/components/DesignShowcaseTab.tsx`, `apps/web/src/components/MascotAndStage.tsx`

---

## 1. Contribution Path Back to the Playground (PRJ-4479)

Every visual token, UI primitive, motion preset, stage preset, and mascot expression added or modified in product code must flow back into the living Design Showcase (`DesignShowcaseTab.tsx`) in the same pull request so specimens never drift from production.

### Step-by-step workflow
1. **Update the CSS or token source first.**
   - Raw CSS custom properties live in `apps/web/src/index.css` (`@theme`, `:root`, `:root[data-theme="light"]`).
   - Mirror changes in `apps/web/src/lib/design-system-tokens.ts` (`CSS_CUSTOM_PROPERTY_MANIFEST`, `FONT_MANIFEST`, `SHARED_COLOR_TOKENS`, `MOTION_PRESETS`, `CANVAS_STAGE_PRESETS`).
2. **Add or update unit/parity coverage.**
   - Run `npx vitest run apps/web/src/lib/design-system-tokens.test.ts apps/web/src/lib/token-lint.test.ts apps/web/src/lib/themes.test.ts`.
   - Any new color token must be lowercase kebab-case `#RGB`/`#RRGGBB` and pass `lintColorTokens`.
   - Any new foreground/background pair must meet WCAG AA (`4.5:1` text, `3.0:1` UI).
3. **Update reduced-motion & accessibility behavior.**
   - Animations must route through `resolveMotionConfig` / `buildMotionStyle` (or `motion-reduce:*` utilities) so `prefers-reduced-motion: reduce` collapses duration, delay, springs, and repeat counts safely.
   - Inline SVG assets (e.g., `MemeMascot`) must remain static vector primitives with zero `<script>`, `<foreignObject>`, `on*=` attributes, `javascript:` URIs, or external `href`/`src` references.
4. **Register the specimen in the playground.**
   - Add a specimen tile or interactive state toggle to `apps/web/src/components/DesignShowcaseTab.tsx`.
   - Verify the component renders cleanly in both Dark Studio (`:root`) and Paper Light (`data-theme="light"`), and in both `comfortable` and `compact` densities.
5. **Log the change in the Design System Changelog** (Section 4 starter below).

### Contribution PR checklist
- [ ] `apps/web/src/index.css` and `apps/web/src/lib/design-system-tokens.ts` match (`design-system-tokens.test.ts` green).
- [ ] New UI primitive or variant is visible in `DesignShowcaseTab.tsx`.
- [ ] `prefers-reduced-motion: reduce` path verified.
- [ ] Keyboard focus ring, ARIA role/label, and AA contrast verified.
- [ ] Changelog entry drafted with ticket ID and migration note (if breaking).

---

## 2. Visual Regression Screenshot Matrix Spec (PRJ-4515)

Baseline screenshots are captured deterministically with animations paused (`reducedMotion: "reduce"` where noted) and fixed mock seed data (no live clock, random IDs, or external image CDN flake).

### Viewport breakpoints
| Key | Viewport (`W × H`) | DPR | Purpose |
| --- | --- | --- | --- |
| `desktop` | `1440 × 900` | `1` | Primary studio layout & inspector rail |
| `laptop` | `1280 × 720` | `1` | Compact desktop & header wrapping |
| `tablet` | `768 × 1024` | `2` | Responsive grid & collapsible panels |
| `mobile` | `390 × 844` | `2` | Mobile toolbar, bottom sheet & touch targets |

### Capture matrix
| Surface | Themes | Viewports | Required States |
| --- | --- | --- | --- |
| Home / Hero & Featured | Dark Studio, Paper Light | `desktop`, `mobile` | Default, reduced-motion |
| Template Gallery | Dark Studio, Paper Light | `desktop`, `tablet`, `mobile` | Default grid, empty search, loading skeleton |
| Meme Editor + `CanvasStageFrame` | Dark Studio, Paper Light | `desktop`, `laptop`, `mobile` | Fit (`100%`), `inspect-200` (grid + crosshair), `tiktok-safe` safe-area overlay |
| Design Showcase Playground | Dark Studio, Paper Light | `desktop`, `tablet` | Default (`comfortable`), `compact` density |
| `MemeMascot` Expression Sheet | Dark Studio, Paper Light | `desktop` | `neutral`, `smug`, `shocked`, `thinking`, `celebrating` |
| Error & Onboarding Views | Dark Studio | `desktop`, `mobile` | `not-found`, `offline`, `upload-failed`, coach mark step 1 & final |
| Auth Modal & Command Palette | Dark Studio, Paper Light | `desktop`, `mobile` | Open with focused input |

### Snapshot policy
- **Naming convention:** `<surface>--<theme>--<viewport>--<state>.png`
- **Diff threshold:** Fail PR check if pixel mismatch exceeds `0.2%` per image (anti-aliasing tolerance `maxDiffPixelRatio: 0.002`).
- **Font stabilization:** Wait for `document.fonts.ready` before capturing.
- **Updating baselines:** Only intentional visual changes may regenerate baselines; reviewer sign-off is required for any baseline diff in PR review.

---

## 3. Cross-Browser & Device QA Checklist (PRJ-4518)

### Recorded Automation Decision
> **Decision (PRJ-4518):** Automate a **Chromium, WebKit, and mobile viewport smoke matrix in CI** rather than relying solely on manual spot checks before releases.
>
> - **Automated in CI (every PR touching `apps/web/`):** Playwright smoke suite running against `vite preview` across **Desktop Chromium (`1440 × 900`)**, **Desktop WebKit (`1440 × 900`)**, and **Mobile Chromium/WebKit (`390 × 844`, touch enabled)**. Asserts zero console/page errors, theme toggle persistence, canvas stage render & zoom preset switch, mascot SVG safety, and reduced-motion emulation.
> - **Manual pre-release sweep (minor/major releases only):** Physical iOS Safari, Android Chrome, and Desktop Firefox check for hardware-accelerated canvas quirks, pinch-zoom feel, and OS font fallback rendering.
> - **Rationale:** Catches layout regressions, Safari/WebKit CSS custom property and `backdrop-filter` bugs, and mobile overflow bugs automatically on every PR without slowing down day-to-day merges.

### QA checklist
- [ ] **Chromium (latest, Windows/macOS/Linux):** Editor canvas rendering, zoom/pan transforms, export PNG download, keyboard shortcuts, command palette.
- [ ] **WebKit / Safari (latest macOS):** `backdrop-filter` blur on modals/dock, `:root[data-theme="light"]` aurora gradients, flexbox sizing inside `CanvasStageFrame`, `prefers-reduced-motion` media query.
- [ ] **Firefox (latest):** Font fallback rendering (`--font-sans`, `--font-mono`, caption stack), scrollbar layout, SVG `MemeMascot` crispness.
- [ ] **iOS Safari (`390 × 844`):** Safe-area insets, bottom inspector sheet drag/dismiss, tap target sizing (`>= 40px` in `comfortable` mode), zero unintended zoom on input focus.
- [ ] **Android Chrome (`390 × 844`):** Virtual keyboard viewport resize, touch dragging on canvas, theme toggle persistence across reload.
- [ ] **Accessibility sweep:** Keyboard-only navigation across tabs/modals/controls, visible focus rings, screen reader announcement of `MemeMascot` (`role="img"` / `aria-label`) and decorative SVGs (`aria-hidden="true"`).

---

## 4. Design Review & Figma-to-Code Parity Process (PRJ-4519)

### Review workflow
1. **Spec & frame readiness (before engineering starts):**
   - Figma frames reference semantic token names matching `apps/web/src/lib/design-system-tokens.ts` (no unnamed raw hex values for surfaces, borders, or brand accents).
   - Required states included: default, hover, focus-visible, disabled, empty, loading, error, Dark Studio, and Paper Light.
2. **Implementation & automated parity check:**
   - Developer implements using Tailwind v4 utilities + CSS variables from `apps/web/src/index.css`.
   - Automated checks must pass:
     - `design-system-tokens.test.ts` (CSS ↔ TS manifest parity, font licensing, reduced-motion collapse, stage preset bounds)
     - `mascot-and-stage.test.ts` (SSR render, SVG safety, stage guide overlays)
     - `token-lint.test.ts` & `themes.test.ts` (kebab-case naming, monotonic type scale, WCAG AA contrast)
3. **Design review sign-off:**
   - Reviewer compares rendered PR screenshots (Section 2 matrix) side-by-side with Figma frames covering spacing, hierarchy, contrast, copy, and mobile wrapping.
   - Minor polish tweaks (`<= 2px` alignment, label wording) may be flagged as non-blocking follow-ups only if tracked with a ticket ID; contrast, overflow, or token-drift defects block merge.
   - **Review SLA:** 1 business day for routine component PRs; same day for release-blocking polish.

### Figma-to-code token drift resolution
- If Figma introduces a new hex or spacing value not in the manifest, either map it to the closest existing token or open a paired token-addition PR updating `index.css`, `design-system-tokens.ts`, `DesignShowcaseTab.tsx`, and this changelog.

### Design System Changelog Starter

Copy the section below into releases or `CHANGELOG.md` as design system versions ship:

```markdown
# Design System Changelog

All notable changes to tokens, primitives, motion presets, stage presets, and brand assets follow [Semantic Versioning](https://semver.org/).

## [Unreleased]
### Added
- Shared token/font manifest (`apps/web/src/lib/design-system-tokens.ts`) synced with `apps/web/src/index.css` (PRJ-4474).
- Reduced-motion-safe motion config helpers (`resolveMotionConfig`, `buildMotionStyle`) (PRJ-4476).
- Canvas stage defaults and presets (`DEFAULT_CANVAS_STAGE_STATE`, `CANVAS_STAGE_PRESETS`, `applyCanvasStagePreset`) (PRJ-4491).
- Original inline SVG `MemeMascot` (`neutral`, `smug`, `shocked`, `thinking`, `celebrating`) and `CanvasStageFrame` (PRJ-4504).
- Token/specimen parity test suite (`design-system-tokens.test.ts`) and SSR/SVG safety tests (`mascot-and-stage.test.ts`) (PRJ-4478).
- Playground contribution path, visual regression matrix spec, cross-browser CI decision, and Figma-to-code parity governance (PRJ-4479, PRJ-4515, PRJ-4518, PRJ-4519).

### Changed
- _None yet._

### Deprecated
- _None yet._

### Fixed
- _None yet._

## [0.1.0] - YYYY-MM-DD
### Added
- Initial Dark Studio & Paper Light theme tokens, verdigris accent scale, typography scale, and token lint rules.
```
