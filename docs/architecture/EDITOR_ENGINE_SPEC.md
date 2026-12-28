# Canvas Editor Engine Specification

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4520–PRJ-4559

## 1. Engine Decision: Custom HTML5 Canvas2D (PRJ-4520–PRJ-4527)
- **Chosen:** Custom lightweight **HTML5 Canvas2D** renderer (`apps/web/src/lib/canvas-renderer.ts`) with zero third-party canvas framework bloat (no Konva/Fabric payload).
- **Document Model:** `MemeDocument` v1 (`packages/shared/src/schemas.ts`) with normalized `0..1` layer coordinates — identical JSON accepted by `POST /api/v1/memes` and `POST /api/v1/mcp`.
- **Canvas Presets:** `1:1` (1080×1080), `4:5` (1080×1350), `9:16` (1080×1920), `16:9` (1280×720).

## 2. Layer Operations (PRJ-4528–PRJ-4535)
- Add, edit, duplicate, delete, reorder (bring forward / send backward), reset template, drag directly on canvas, and arrow-key nudge (`Shift` for 5× step).
- Full Undo/Redo history stack (capped at 25 snapshots in Zustand).

## 3. Text Layout & Styling (PRJ-4536–PRJ-4549)
- Word-wrapping across multiline `\n` paragraphs, uppercase toggle, stroke-behind-fill outline, customizable fill/stroke colours, alignment (`left` / `center` / `right`), font size (`2%..14%` of height), outline width (`0..12px`), and OS-safe font stacks (`Archivo Black/Anton/Impact`, `Inter`, `Georgia`, `Mono`).
- Emoji & Unicode supported natively by Canvas2D.

## 4. Image Import & Manipulation (PRJ-4550–PRJ-4559)
- **Live BYO import:** file picker, **drag-and-drop directly onto canvas**, and **clipboard paste (`Ctrl/Cmd+V`)** — client-side only for anonymous users (never uploaded unless user clicks *Save to CDN*).
- Cover-fit rendering preserves aspect ratio across all 4 presets.
- Future v1 enhancements (tracked cleanly): client crop/mask shapes, brightness/contrast filters, animated GIF frame decoding.
