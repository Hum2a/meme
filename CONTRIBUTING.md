# Contributing to meme.humza.website

## Ground Rules
1. **Human / agent parity:** Every creation feature belongs in `packages/shared` (`MemeDocument` v1), the web UI (`apps/web`), and the REST/MCP API (`apps/api`).
2. **Original & licensed assets only:** No ripped franchise stills, copyrighted audio, or watermarked stock. Built-in templates must carry `license: "original" | "cc0" | "licensed"`.
3. **Free-tier first:** Prefer client-side Canvas rendering and deterministic caption helpers. Any paid AI call must show an estimate and require approval above the `$0` default cap.
4. **`@unsolicited.lore.drops` safety:** Automated captions must pass the no-personal-names validator before export/posting.
5. **Link PRs to Projects tickets** (`PRJ-XXXX`) and verify `npm run typecheck`, `npm test`, and `npm run build` before merging.
