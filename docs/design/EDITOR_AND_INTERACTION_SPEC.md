# UI Interactions, Responsive Layout & Design QA Spec

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4460–PRJ-4519

## 1. ReactBits & Motion Governance Registry (PRJ-4460–PRJ-4472)
Every visual flourish respects `@media (prefers-reduced-motion: reduce)` and degrades cleanly without layout shift:
- **Ambient Aurora Backdrop:** CSS radial gradients (`apps/web/src/index.css`) — zero JS overhead, zero CLS.
- **Tactile Hover & Transitions:** 150ms CSS transitions on buttons, template cards, and gallery cards.
- **No heavy WebGL shaders** in the editor route so mid-range mobile devices maintain 60fps canvas dragging.

## 2. `@hum2a/playground` Reuse & React 19 Compatibility (PRJ-4473–PRJ-4479)
- Shared dark zinc studio aesthetic, Tailwind v4 tokens, Lucide icons, and shadcn-style `Button` primitives.
- All packages compile cleanly under **React 19.1** and **TypeScript strict**.

## 3. Homepage, Gallery & Three-Pane Editor Chrome (PRJ-4480–PRJ-4499)
- **Sticky Navbar:** Brand mark + wordmark, workspace tabs (`Editor`, `Templates`, `Gallery`, `Lore Mode`, `Agent / MCP`), and `Sign In` / Account key manager.
- **Three-Pane Editor:**
  1. Left rail: scrollable template picker + **Surprise** randomizer + BYO local upload.
  2. Center stage: Undo/Redo, Safe-Area overlay, aspect ratio pills (`1:1`, `4:5`, `9:16`, `16:9`), interactive drag/drop/paste Canvas2D, Export bar (`PNG`/`JPEG`/`WebP`, **Save to CDN**, **IG Pack**, **Copy**).
  3. Right inspector: layer selector pills, caption textarea, font picker, alignment buttons, size/outline/X/Y sliders, fill/stroke/CAPS controls, reorder/duplicate/reset/delete, Copy/Save JSON.
- **Shortcuts (`?` overlay):** `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Shift+Z` redo, `Arrow` nudge (1%), `Shift+Arrow` nudge (5%), `Ctrl/Cmd+V` paste BYO image, drag-drop image onto canvas.

## 4. Responsive Breakpoints & States (PRJ-4500–PRJ-4519)
- **Desktop (`lg+`):** 12-column three-pane grid (`3 / 5 / 4`).
- **Tablet & Mobile (`< lg`):** Stacked single-column flow with touch-friendly pointer capture (`touch-none`) on canvas dragging and wrap-safe export controls.
- **States:** Empty search recovery (`Clear Filters` + `Surprise Me`), empty gallery onboarding state, inline status toast confirmations, D1-backed error envelopes, WCAG 2.2 AA contrast baseline.
- **Performance budget:** JS bundle < 150 KB gzip (currently **~123 KB gzip**), Worker startup < 15 ms.
