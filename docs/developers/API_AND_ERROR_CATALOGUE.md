# Developer Quickstart & Error Catalogue

> Applies to `https://meme.humza.website` (REST API v1 + JSON-RPC 2.0 MCP Server).
> Free anonymous creation, watermark-free export, full human/agent parity, and a **`$0` default AI spend cap**.

## 5-Minute Quickstart

### Humans (Web Editor & Direct REST)

1. Open `https://meme.humza.website` to create and export watermark-free memes with **no login required**.
2. To integrate via REST, inspect live templates and run a `$0` lore-drop caption check:

```bash
# 1. Check service health & active bindings
curl -sS https://meme.humza.website/api/v1/health

# 2. List starter templates
curl -sS https://meme.humza.website/api/v1/templates

# 3. Generate a deterministic $0 long-description caption
curl -sS -X POST https://meme.humza.website/api/v1/captions/generate-lore \
  -H "Content-Type: application/json" \
  -d '{
    "templateId": "classic-two-line",
    "lines": ["me fixing a typo", "breaks three microservices"]
  }'

# 4. Verify the @unsolicited.lore.drops no-personal-names guardrail
curl -sS -X POST https://meme.humza.website/api/v1/captions/check \
  -H "Content-Type: application/json" \
  -d '{
    "caption": "Filed in the internet archive: fixing one typo somehow awakens three legacy services. Send to your group chat.",
    "account": "@unsolicited.lore.drops",
    "mode": "long-lore-drop"
  }'

# 5. Estimate AI cost before calling any paid generation route ($0 default cap)
curl -sS -X POST https://meme.humza.website/api/v1/ai/estimate \
  -H "Content-Type: application/json" \
  -d '{"kind": "deterministic-caption", "count": 1}'
```

### AI Agents (MCP JSON-RPC 2.0 on `POST /api/v1/mcp`)

Read-only tools, `resources/list`, and `prompts/list` work anonymously. For API-key–authenticated mutations (`create_meme`, `schedule_meme`, `reschedule_post`, `pause_queue`), pass `Authorization: Bearer <your-meme-api-key>` with the matching scope (`memes:write`, `queue:write`, or `*`).

```bash
# 1. Initialize MCP session
curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'

# 2. List all 17 MCP tools
curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

# 3. List growth resources & prompts
curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"resources/list","params":{}}'

curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":4,"method":"prompts/list","params":{}}'

# 4. Call a tool (generate_caption, $0 deterministic)
curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 5,
    "method": "tools/call",
    "params": {
      "name": "generate_caption",
      "arguments": {
        "templateId": "classic-two-line",
        "lines": ["shipped on friday", "pager rings at 2am"],
        "tone": "archival",
        "mode": "long-lore-drop"
      }
    }
  }'
```

### Minting a Scoped Agent API Key

Sign in via `/api/v1/auth/register` or `/api/v1/auth/login` (HttpOnly session cookie), then mint a key:

```bash
curl -sS -X POST https://meme.humza.website/api/v1/auth/api-keys \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "name": "IG Posting Agent",
    "scopes": ["templates:read", "memes:read", "memes:write", "growth:read", "queue:read", "queue:write"]
  }'
```

The raw `meme_*` key is returned **once** and stored only as a SHA-256 hash in D1.

---

## Rate Limits

Sliding/token-bucket limits per 60-second window (exempt paths: `/api/v1/health`, `/api/v1/ready`):

| Principal | `auth` | `render` | `write` | `read` |
|-----------|--------|----------|---------|--------|
| `anon` (by IP) | 10/min | 20/min | 30/min | 120/min |
| `session` (cookie) | 20/min | 40/min | 60/min | 240/min |
| `api_key` (`Bearer meme_*`) | 30/min | 80/min | 120/min | 600/min |

When throttled, responses return HTTP `429` with a `Retry-After` header.

---

## Error Code Catalogue

| HTTP Status | Error Key / Payload | Where It Happens | Cause | Exact Fix |
|-------------|---------------------|------------------|-------|-----------|
| `400` | `invalid_input` (with Zod `issues`), `disposable_email_blocked`, `unknown_template_id`, `invalid_slug`, `invalid_image_size`, `invalid_kind`, `invalid_telemetry_event`, `missing_asset_key`, JSON-RPC `-32600 Invalid Request` | Auth, Memes, Captions, AI, IG dry-run, Telemetry, MCP, CDN | Request body failed Zod validation, used a blocked disposable email domain, referenced an unknown `templateId`, uploaded a `0`-byte or `> 8 MB` image, or omitted `jsonrpc: "2.0"` / `method` on MCP. | Inspect `issues[]` in the response JSON, fix the offending fields to match `openapi.json` / `MemeDocument` v1, use a valid template ID from `GET /api/v1/templates`, keep uploaded images between `1 byte` and `8 MB`, and use valid JSON-RPC `2.0` envelopes for `POST /api/v1/mcp`. |
| `401` | `unauthorized`, `invalid_credentials` | `/api/v1/auth/login`, `/api/v1/auth/api-keys`, `DELETE /api/v1/memes/:slug` | Wrong email/password, missing/expired session cookie, or missing/invalid `Authorization: Bearer meme_*` header. | Re-authenticate via `POST /api/v1/auth/login`, verify your `email`/`password`, or pass a valid, non-revoked `Authorization: Bearer meme_*` API key. |
| `402` | `approval_required` (includes `estimate`) | `POST /api/v1/ai/generate` | Request triggers paid AI spend above the **`$0` default spend cap** without explicit human confirmation. | Prefer `$0` deterministic routes (`/api/v1/captions/generate-lore` or MCP `generate_caption`). If paid generation is explicitly intended, review `estimate` from `POST /api/v1/ai/estimate` and obtain explicit human approval before setting `"approvalConfirmed": true`. |
| `403` | `forbidden` | `DELETE /api/v1/memes/:slug`, `/api/v1/admin/*` | Authenticated user does not own the meme and is not `admin`/`owner`, or caller lacks admin permissions/scopes for `/api/v1/admin/*`. | Only delete memes owned by the authenticated account, or use an API key/session belonging to an authorized admin account listed in `ADMIN_EMAILS`. |
| `404` | `template_not_found`, `meme_not_found`, `flag_not_found`, `asset_not_found`, `assets_binding_missing`, `not_found`, JSON-RPC `-32601` | Templates, Memes, Admin Flags, CDN, MCP | Unknown template ID, meme slug/ID, feature flag key, R2 object key, or unknown MCP tool/method name. | Verify the ID/slug against `GET /api/v1/templates`, `GET /api/v1/memes`, or `POST /api/v1/mcp` (`tools/list`). For CDN misses, upload the rendered image via `PUT /api/v1/memes/:slug/image` first. |
| `415` | `unsupported_media_type` (includes `allowed`) | `PUT /api/v1/memes/:slug/image` | `Content-Type` header is not in the allowed allowlist. | Send the raw image binary with `Content-Type` set to one of `image/png`, `image/jpeg`, or `image/webp`. |
| `429` | Rate-limit response or `signup_velocity_exceeded` (includes `retryAfterSeconds` & `Retry-After`) | All `/api/v1/*` routes (except `/health`, `/ready`), `/api/v1/auth/register` | Exceeded per-minute token bucket for principal/route class or signup velocity limit for the client IP. | Honor the `Retry-After` response header with exponential backoff + jitter. Authenticate with a scoped `Bearer meme_*` API key to use higher `api_key` tier limits. |
| `503` | `db_not_configured`, `r2_not_configured`, `cdn_binding_missing`, `provider_not_configured`, readiness `ok: false` | `/api/v1/ready`, Auth, Memes, CDN, `POST /api/v1/ai/generate` | Required Cloudflare binding (`DB` D1 or `MEDIA` R2) is missing/unreachable, or a paid AI provider is intentionally disabled under the `$0` default cap. | Check `GET /api/v1/health` and `GET /api/v1/ready` to verify `d1`, `r2`, and `assets` bindings in `apps/api/wrangler.jsonc`. For `provider_not_configured`, use deterministic `$0` caption generation instead of paid AI endpoints. |

### Additional Notes
- **`409 email_already_registered`**: Returned by `POST /api/v1/auth/register` when the email already exists. Fix: sign in via `POST /api/v1/auth/login` instead.
- **MCP `scope_denied`**: When calling a mutating (`:write`) tool on `POST /api/v1/mcp` with a `Bearer meme_*` API key lacking the required scope, the Worker returns HTTP `200` with JSON-RPC `result.isError: true` and `{"error":"scope_denied","requiredScope":"...","reason":"missing_scope"}`. Fix: mint or rotate an API key containing the required scope from `apps/web/public/llms-full.txt`.
- **Policy Rejection (`@unsolicited.lore.drops`)**: Captions containing personal names fail safety checks on `POST /api/v1/captions/check`, `POST /api/v1/ig/dry-run`, and MCP `schedule_meme`. Fix: remove personal names/handles and re-run safety validation before scheduling.

---

## Further Reading

- [Short Agent Guide (`llms.txt`)](https://meme.humza.website/llms.txt) (served dynamically by `apps/api/src/index.ts`)
- [Extended Agent Guide (`llms-full.txt`)](../../apps/web/public/llms-full.txt)
- [AI Plugin Manifest (`ai-plugin.json`)](../../apps/web/public/.well-known/ai-plugin.json)
- [IP, Asset & Safety Policy](../policies/ASSET_AND_SAFETY_POLICY.md)
- [ADR 0001 — Rate Limit Store](../adr/0001-rate-limit-store.md)
