# Postman, Insomnia & Bruno Collections + SDK Codegen Pipeline

> Source of truth: `https://meme.humza.website/api/v1/openapi.json` (OpenAPI 3.1.0).
> Local dev server: `http://127.0.0.1:8787/api/v1/openapi.json`.
> Default AI spend cap: **`$0`** (deterministic templates, caption checks, lore-drop captions, and exports are free).

---

## 1. Importing & Exporting API Collections

Never commit raw `meme_*` API keys into exported collections. Always store tokens in local environment variables (`{{apiKey}}` / `process.env.MEME_API_KEY`).

### Postman (v10 / v11)

1. **Import from OpenAPI 3.1:**
   - Open **Import** → paste `https://meme.humza.website/api/v1/openapi.json` (or upload a downloaded `openapi.json`).
   - Choose **Generate Collection** from the imported API definition.
2. **Configure environment variables:**
   - Create an environment named `meme.humza.website`:
     - `baseUrl`: `https://meme.humza.website` (or `http://127.0.0.1:8787` locally)
     - `apiKey`: leave empty for anonymous read-only calls; set locally (type: **Secret**) for scoped `:write` mutations (`Authorization: Bearer {{apiKey}}`).
3. **Export collection:**
   - Right-click the collection → **Export** → select **Collection v2.1** (JSON).
   - Confirm no `Authorization` literal secrets remain in the exported file before sharing.

### Insomnia

1. **Import from OpenAPI 3.1:**
   - Create a **Collection** or **Design Document**.
   - Click **Import** → **From URL** → `https://meme.humza.website/api/v1/openapi.json`.
2. **Configure base environment JSON:**
   ```json
   {
     "baseUrl": "https://meme.humza.website",
     "apiKey": ""
   }
   ```
3. **Set auth header on mutating routes:**
   - `Authorization: Bearer {{ _.apiKey }}`
4. **Export collection:**
   - **Application → Export Data → Current Project** as JSON/YAML (strip secret environment values first).

### Bruno (Git-Friendly `.bru` Files)

1. **Import from OpenAPI 3.1:**
   - In Bruno, click **Import Collection** → **OpenAPI V3**.
   - Provide `https://meme.humza.website/api/v1/openapi.json` or a local snapshot file.
   - Select a target folder (e.g. `collections/meme-api`).
2. **Add environments (`environments/prod.bru` & `environments/local.bru`):**
   ```bru
   vars {
     baseUrl: https://meme.humza.website
   }
   vars:secret [
     apiKey
   ]
   ```
3. **Run smoke checks via Bruno CLI:**
   ```bash
   bru run --env prod --output results.json
   ```
4. **Export / share:**
   - Commit the `.bru` folder directly (Bruno keeps `vars:secret` out of version control).
   - Or export to Postman JSON from **Collection menu → Share / Export** when needed.

---

## 2. Recommended Smoke Request Sequence

1. `GET {{baseUrl}}/api/v1/health` — confirm `{ ok: true }` and active bindings (`d1`, `r2`, `assets`).
2. `GET {{baseUrl}}/api/v1/stats` — verify `defaultAiSpendCapUsd: 0`.
3. `GET {{baseUrl}}/api/v1/templates` — list available original/CC0 templates.
4. `POST {{baseUrl}}/api/v1/captions/generate-lore` — test `$0` deterministic lore-drop caption generation.
5. `POST {{baseUrl}}/api/v1/ai/estimate` — inspect cost before any paid AI action.
6. `POST {{baseUrl}}/api/v1/mcp` (`tools/list`) — confirm JSON-RPC 2.0 MCP parity.

---

## 3. SDK Versioning & Codegen Pipeline

The monorepo maintains three client surfaces aligned with the Worker's OpenAPI 3.1 contract:

| Package | Path | Language / Target |
|---------|------|-------------------|
| TypeScript SDK | `packages/sdk/src/index.ts` | ESM / Edge / Node 20+ |
| Python SDK | `packages/sdk-python/humza_meme.py` | Python 3.11+ (stdlib) |
| CLI | `packages/cli/meme-cli.mjs` | Node 20+ |

### Versioning Policy

- **API path version:** `/api/v1/*` stays backwards compatible for additive changes.
- **Document spec version:** `MemeDocument` `schemaVersion` is pinned to `1` (`packages/shared/src/schemas.ts`, JSON Schema via `exportMemeDocumentJsonSchema()` in `packages/shared/src/spec-rendering.ts`).
- **SDK SemVer:**
  - **Patch (`x.y.Z`)**: bug fixes, doc updates, non-breaking test additions.
  - **Minor (`x.Y.0`)**: new endpoints, optional fields, new template categories, new MCP tools.
  - **Major (`X.0.0`)**: breaking request/response shape changes or `schemaVersion` bump (`v2`).

### Codegen & Drift-Check Workflow

1. **Snapshot the live/local OpenAPI spec:**
   ```bash
   curl -sS http://127.0.0.1:8787/api/v1/openapi.json > openapi.snapshot.json
   ```
2. **Generate typed clients (optional local tooling — no runtime dependency added to Worker):**
   ```bash
   # TypeScript types from OpenAPI 3.1
   npx openapi-typescript openapi.snapshot.json -o packages/sdk/src/generated.d.ts

   # Python model/client check
   python -m unittest packages/sdk-python/test_humza_meme.py
   ```
3. **Validate shared spec & round-trip portability:**
   ```bash
   npx vitest run packages/shared/src/spec-rendering.test.ts
   ```
4. **Verify interactive docs & status shells:**
   - Open `/api-docs.html` (reads `/api/v1/openapi.json` dynamically).
   - Open `/status.html` (polls `/api/v1/health` and `/api/v1/stats`).
5. **Release checklist:**
   - Bump `info.version` in `apps/api/src/index.ts` when publishing breaking or minor API additions.
   - Update changelog entries in `apps/web/public/status.html`.
   - Confirm zero secrets exist in committed snapshots, `.bru` files, or exported Postman/Insomnia JSON.
