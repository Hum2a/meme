# Storage, Rendering & Queue Architecture

> **Epic:** [PRJ-4169](https://projects.humza.website/issues/PRJ-4169) · **Tickets:** PRJ-4338–PRJ-4363

## 1. R2 Storage Layout & CDN Delivery (PRJ-4338–PRJ-4346)
- Bucket: **`meme-media`** (WEUR, zero egress).
- Key layout: `memes/<slug>.png` (served via `/cdn/memes/<slug>.png` on the single Worker with `ETag` + `Cache-Control: public, max-age=31536000, immutable`).
- Upload pipeline: streamed through Worker (`PUT /api/v1/memes/:slug/image`, max 8 MB validated).
- No-watermark policy (`PRJ-4363`): **Free exports carry zero watermark.**
- Image normalisation: PNG/JPEG/WebP client-side Canvas rasterization strips camera EXIF automatically.
- Content-addressing / dedup: `renders.document_hash` prevents duplicate server renders once queue consumer activates.

## 2. Rendering Pipeline (PRJ-4347–PRJ-4356, PRJ-4360–PRJ-4362)
- `MemeDocument` v1 (normalized `0..1` layer coordinates) → **HTML5 Canvas2D** client-side renderer (`apps/web/src/lib/canvas-renderer.ts`).
- Text engine supports word-wrapping, uppercase transform, outline stroke, font selector, alignment, and Unicode/emoji.
- Multi-ratio client export: `1:1` (1080×1080), `4:5` (1080×1350), `9:16` (1080×1920), `16:9` (1280×720), PNG/JPEG/WebP, clipboard copy, and one-click **IG Pack** (3 sizes).
- OG/social previews injected server-side on `/m/:slug` inside the single Worker.
- Animated GIF/WebP deferred to v1 to keep MVP free-tier fast (`PRJ-4347`).

## 3. Queues, Schedules & Backpressure (PRJ-4357–PRJ-4359)
- `apps/render-worker` queue consumer stub validates `MemeDocumentSchema` with structured JSON logging.
- Cron reconciliation, DLQ retries, and per-user concurrency caps activate when async server-side rendering is needed.
- Error taxonomy: structured JSON envelopes (`invalid_input`, `approval_required`, `unauthorized`, `forbidden`, `meme_not_found`, `invalid_image_size`).
