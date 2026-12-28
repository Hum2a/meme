# Design System, Tokens & Brand Spec

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4400–PRJ-4459

## 1. Brand Identity & Principles (PRJ-4400–PRJ-4409)
- **Wordmark:** `meme.humza.website` with compact gradient sparkle mark (`apps/web/public/favicon.svg`).
- **Principles:** Meme-native studio (not corporate SaaS), zero visual clutter around the canvas, crisp AA contrast, fast tactile feedback (150ms transitions, reduced-motion respected).
- **Motion:** Subtle radial aurora backdrop, smooth hover elevations, crisp modal backdrop blur.

## 2. Semantic Colour Tokens & Themes (PRJ-4410–PRJ-4419)
- **Default Theme — Dark Studio:**
  - Canvas surface: `#09090b` (`zinc-950`)
  - Elevated card: `#18181b` (`zinc-900`)
  - Border: `#27272a` (`zinc-800`)
  - Primary accent: Indigo `#6366f1` / Violet `#a855f7`
  - Secondary / success verdigris accent: `#10b981` / `#34d399`
- **Light Paper Theme:** Toggleable via the navbar theme button (`data-theme="light"`, persisted in `localStorage`, zero reload required).

## 3. Typography & Font Licensing (PRJ-4420–PRJ-4429)
- **UI Display & Body:** Inter / system sans stack with clean tight tracking.
- **Metadata & Code:** `ui-monospace` / JetBrains Mono fallback stack.
- **Impact Licensing Audit (`PRJ-4423`, `PRJ-4424`):** Proprietary `Impact` is not bundled as a webfont file; editor provides clean free/OS-safe stack fallbacks (`'Archivo Black', 'Anton', Impact, 'Arial Black', sans-serif`) plus Inter, Georgia Serif, and Mono.
- **Auto-wrap & Unicode:** Canvas renderer wraps long captions cleanly, supports multiline `\n`, uppercase toggle, outline strokes, and emoji/Unicode.

## 4. Per-Format Themes & Component Inventory (PRJ-4430–PRJ-4459)
- Normalized format theme categories across all 44 original templates: `classic`, `comparison`, `escalation`, `choice`, `statement`.
- UI primitives follow shadcn/Tailwind v4 conventions: `Button` variants (`primary`, `secondary`, `ghost`, `danger`), accessible form inputs/sliders/selects, tabbed workspace navigation, dialog modals (`AuthModal`), live Gallery cards, toast/status banners, and ambient Aurora backdrop (`apps/web/src/index.css`).
