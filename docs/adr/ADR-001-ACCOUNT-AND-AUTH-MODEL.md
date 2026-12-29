# ADR-001: Account, Auth, MFA & Secure SDLC Model

- **Status:** Accepted (Phased rollout noted where marked *Target*)
- **Date:** 2026-12-29
- **Tickets:** PRJ-4985, PRJ-4986, PRJ-4987, PRJ-4993
- **Related:**
  - [0000-decision-log.md](./0000-decision-log.md) (#12 Auth architecture, #4 Auth providers)
  - [ADR-002-IG-POSTING-ROUTE.md](./ADR-002-IG-POSTING-ROUTE.md)
  - [THREAT_MODEL_AND_LAUNCH_GATE.md](../security/THREAT_MODEL_AND_LAUNCH_GATE.md)
  - [LEGAL_PRIVACY_AND_SAFETY_PACK.md](../policies/LEGAL_PRIVACY_AND_SAFETY_PACK.md)
  - `apps/api/src/lib/auth.ts`, `apps/api/src/lib/auth-security.ts`, `apps/api/src/lib/social-auth-flows.ts`, `apps/api/src/lib/analytics-and-auth-plan.ts`, `apps/api/src/lib/admin.ts`, `apps/api/src/lib/upload-pipeline-security.ts`

---

## Context

`meme.humza.website` serves two distinct audiences on a single Cloudflare Worker (`apps/api`, D1 `meme-db`, R2 `meme-media`, `WEUR` / `LHR`):

1. **Anonymous creators** who want instant, frictionless meme creation and clean watermark-free downloads in the browser with zero sign-up or tracking.
2. **Signed-in users, agents, and privileged operators** who save cloud libraries, publish shareable slugs, mint scoped `meme_*` API keys for REST/MCP automation, manage moderation queues, and administer feature flags or takedowns.

Without an explicit boundary, auth hygiene and privileged-access controls tend to drift under shipping pressure. This ADR locks in:

- Secure SDLC review triggers (**PRJ-4985**).
- The permanent anonymous-create vs account-required cloud-publish contract (**PRJ-4986**).
- Managed OIDC and phishing-resistant MFA requirements for admins and moderators (**PRJ-4987**).
- OAuth scope minimisation and safe account-linking invariants (**PRJ-4993**).

Zero secrets, tokens, or credentials appear in this document.

---

## Decision 1: Secure SDLC Review Triggers (PRJ-4985)

Any pull request, config change, or operational change touching one or more triggers below **MUST** undergo an explicit security review before merge or deploy.

| Trigger Category | Concrete Paths / Changes | Mandatory Review Checks |
| --- | --- | --- |
| **Authentication, Sessions & Cookies** | `apps/api/src/lib/auth.ts`, `auth-security.ts`, `/api/v1/auth/*`, password reset, magic link, cookie attributes | `PBKDF2-SHA256` params, constant-time compare, `HttpOnly`/`Secure`/`SameSite`, CSRF checks, idle/absolute expiry, enumeration-safe responses (`PRJ-4991`) |
| **OAuth, OIDC & Account Linking** | `social-auth-flows.ts`, `analytics-and-auth-plan.ts`, new identity providers or scopes | Minimal scopes, PKCE `S256`, CSRF `state` TTL, exact `redirect_uri`, verified-email gate before linking (`PRJ-4993`), fail-closed env checks |
| **Authorization, RBAC & MCP Scopes** | `admin.ts`, `guest-tiers.ts`, `DELETE`/`PUT` routes, `POST /api/v1/mcp` tool dispatch | Object-level IDOR checks (`checkObjectAccess`), admin RBAC enforcement, anonymous MCP mutation blocking, immutable audit logging (`PRJ-4994`) |
| **Uploads, Storage, Signed URLs & Media** | `upload-security.ts`, `upload-pipeline-security.ts`, R2 bindings, `/cdn/*`, SVG/GIF/WebP/video handling | Magic-byte MIME validation, decompression/frame limits (`PRJ-4996`, `PRJ-5002`), fail-closed malware scan (`PRJ-4998`), quarantine state machine (`PRJ-4999`), private R2 signed URLs (`PRJ-5000`), consent/AI-disclosure gate (`PRJ-5004`), hotlink/bandwidth limits (`PRJ-5008`) |
| **Outbound Requests, Webhooks & Imports** | `webhooks.ts`, `webhook-delivery.ts`, `remote-import-guard.ts`, any new `fetch()` of user-supplied URLs | SSRF blocking (HTTPS-only, private/loopback/metadata/CGNAT/IPv6 ranges), HMAC-SHA256 verification + replay window (`PRJ-5010`), redirect & byte caps |
| **HTTP Security Headers & CORS** | `security-headers.ts`, `cache-headers.ts`, CORS middleware, SSR OG tag injection (`/m/:slug`) | Explicit origin allowlist when `credentials: true`, CSP/HSTS/nosniff/frame protections, HTML escaping of dynamic metadata |
| **Data Schema, PII & Audit Persistence** | `apps/api/migrations/*`, export/deletion helpers, telemetry/logging | Data classification delta, IP truncation, secret stripping in logs/exports, tamper-evident audit chain |
| **AI Spend Cap & Paid Providers** | `/api/v1/ai/*`, `ai-provider-adapters.ts`, `credits-ledger.ts` | Default `$0` spend cap preserved, server-verified approval required for paid execution, prompt safety screen active |
| **Secrets, CI/CD & Dependencies** | `wrangler.jsonc`, `.github/workflows/*`, `package-lock.json` (crypto/parser/auth deps) | Zero committed secrets, least-privilege tokens, lockfile review, rollback path verified |

### Required Evidence on Triggered PRs
1. **Threat delta summary** (1 short paragraph: what trust boundary changed, what failure mode matters, how it fails closed).
2. **Targeted unit/negative tests** proving rejection paths (e.g., invalid origin, spoofed MIME, unverified email link, SSRF metadata IP, expired signature).
3. **Zero-secret verification** (no tokens, keys, or raw credentials in diffs, fixtures, or logs).
4. **Rollback / kill-switch note** (feature flag toggle or fail-closed env unset path).

---

## Decision 2: Anonymous Create vs Account-Required Cloud Publish (PRJ-4986)

We establish a permanent two-tier product and security boundary:

| Capability | Anonymous (No Account) | Authenticated Account / Scoped API Key |
| --- | --- | --- |
| Browse templates & open editor | **Yes — Forever** | Yes |
| Import local BYO images into browser Canvas | **Yes — Local memory only** (never uploaded) | Yes |
| Export PNG / JPEG / WebP (all aspect ratios) | **Yes — Watermark-free forever** | Yes — Watermark-free forever |
| Tracking cookies / forced signup wall | **Forbidden** | Strictly essential `HttpOnly` session cookie only |
| Save/sync cloud memes & permanent `/m/:slug` links | No (ephemeral local draft only) | **Required** (owner-bound in D1 `memes`) |
| Upload rendered media to R2 (`meme-media`) | No (signed upload requires auth) | **Required** (passes upload pipeline security gates) |
| Mint `meme_*` API keys & MCP write scopes | No | **Required** (scoped, SHA-256 hashed in D1) |
| Schedule / publish to `@unsolicited.lore.drops` | No | **Required** (account + safety + rights gates) |
| Paid AI generation above `$0` default cap | No (`402 approval_required`) | **Required** (account + explicit spend approval + ledger) |

### Permanent Guarantees & Handoff Flow
1. **Watermark-free forever:** Export quality and absence of watermarks are **never** paywalled or account-gated.
2. **Privacy by default:** Anonymous editor state and BYO images stay client-side in browser memory (`customBackgroundDataUrl` is stripped before any D1 write).
3. **Guest-to-account claim handoff:** Optional temporary guest drafts use single-use, expiring, SHA-256-hashed claim tokens (`InMemoryGuestClaimStore` in `apps/api/src/lib/social-auth-flows.ts`). Consuming a claim token binds drafts to `user_id` atomically and rejects replay or expiry.
4. **Anti-abuse parity:** Account-required writes enforce rate limits (`ADR-0001`), object-level ownership (`checkObjectAccess`), and consent/rights attestation (`PRJ-5004`) before public publishing.

---

## Decision 3: Managed OIDC & MFA Policy for Admin & Moderators (PRJ-4987)

Standard creator accounts use salted `PBKDF2-SHA256` email/password, magic links, or minimal OAuth. Privileged principals (`owner`, `admin`, `moderator`, and API keys carrying `admin:read` / `admin:write`) are subject to stricter controls:

### Policy Requirements
1. **Managed OIDC / SSO Gate (*Target for GA / Multi-Operator*):**
   - Privileged admin and moderation routes (`/api/v1/admin/*` and moderator dashboards) must sit behind a managed OIDC identity boundary (e.g., **Cloudflare Access / Zero Trust** enforcing SSO + MFA) in addition to Worker-level RBAC (`isAdminRequest()` in `apps/api/src/lib/admin.ts`).
   - Defense in depth: edge Access JWT verification **never** replaces in-Worker RBAC checks.
2. **Phishing-Resistant MFA:**
   - **Mandatory** for all `owner`, `admin`, and `moderator` accounts.
   - **Preferred:** WebAuthn / FIDO2 passkeys or hardware security keys.
   - **Fallback (transition only):** App-based TOTP with encrypted recovery codes stored offline by the operator.
   - **Prohibited:** SMS/voice OTP as a sole MFA factor for privileged roles.
3. **Session & Credential Hygiene:**
   - Privileged sessions use shorter lifetimes than end-user sessions (target: **60 min idle / 8 h absolute**; step-up re-auth within **15 min** for destructive actions such as role changes, user deletion, takedown overrides, or AI spend-cap changes).
   - **No shared admin accounts.** Every action attributes to an individual `actorId` and `actorRole`.
   - Break-glass recovery requires out-of-band operator verification and immediately emits a critical audit alert.
4. **Least-Privilege Roles:**
   - `moderator`: review reports, quarantine/unpublish abusive content, view redacted moderation queue; **cannot** toggle global flags, change roles, rotate secrets, or alter AI spend caps.
   - `admin`: manage feature flags, investigate audit logs, suspend accounts, approve quarantine re-scans; **cannot** remove the last `owner`.
   - `owner`: full governance, role assignment, secret rotation, and spend-cap policy.
5. **Sensitive-Action Alerting & Auditability:**
   - Every privileged mutation writes an immutable, hash-chained record to the admin audit store (`ImmutableAdminAuditStore`, `PRJ-4994`) with sensitive-action alert fan-out.
   - Quarterly access review removes stale `ADMIN_EMAILS`, inactive privileged roles, and unused `admin:*` API keys.

### Current Implementation vs Target Production State

| Control | Current v1 Repo State | Target Production Gate |
| --- | --- | --- |
| Worker RBAC (`role`, `ADMIN_EMAILS`, `admin:*` scopes) | **Implemented** (`apps/api/src/lib/admin.ts`) | Retain as inner authorization layer |
| Immutable hash-chained audit + sensitive-action alerts | **Implemented helper** (`upload-pipeline-security.ts`, `PRJ-4994`) | Persist to D1 `audit_log` & wire alert sink |
| Managed OIDC + phishing-resistant MFA (Cloudflare Access) | *Target* (not yet provisioned in `wrangler.jsonc`) | Enable before granting `admin`/`moderator` to additional humans |
| Step-up re-auth for destructive admin actions | *Target* | Enforce prior to multi-moderator launch |

---

## Decision 4: OAuth Scope Minimisation & Account-Linking Safety (PRJ-4993)

### Minimal Provider Scopes (Matching `OAUTH_PROVIDER_SPECS`)

Every OAuth provider adapter requests **only** the minimal identity scopes required to sign in and link an account. Extra scopes (repositories, Drive, calendars, guilds, DMs, offline refresh tokens) are prohibited unless justified by a new ADR amendment.

| Provider | Allowed Default Scopes | Explicitly Disallowed | Extra Parameters |
| --- | --- | --- | --- |
| **Google** | `openid`, `email`, `profile` | Gmail, Drive, Calendar, YouTube, offline refresh tokens | `access_type=online`, `prompt=select_account` |
| **GitHub** | `read:user`, `user:email` | `repo`, `admin:org`, `workflow`, `write:public_key` | PKCE `S256` + `state` |
| **Discord** | `identify`, `email` | `guilds.join`, `messages.read`, `bot` | PKCE `S256` + `state` |

### Protocol & Fail-Closed Requirements
1. **PKCE (`S256`) mandatory** on every authorization request (`buildOAuthAuthUrl` in `apps/api/src/lib/social-auth-flows.ts`).
2. **CSRF `state` token:** minimum 24 random bytes (base64url), single-use, **10-minute TTL**, verified in constant time.
3. **Strict `redirect_uri`:** `https:` only (`http://localhost` / `http://127.0.0.1` permitted solely for local development).
4. **Fail closed when unconfigured:** Missing client ID or secret returns `{ ok: false, error: "not_configured", missingEnv }` — never simulates a successful login.
5. **Token minimisation:** Access tokens fetched during OAuth callback are used solely to read the identity profile and discarded immediately; never persisted to D1, sessions, exports, or logs.

### Account-Linking Safety Invariants (Anti-Pre-Account Takeover)
1. **External identity primary key:** Persist and match returning logins on `(provider, provider_account_id)`, **never** on mutable email strings alone.
2. **Verified-email gate before auto-linking:**
   - Linking a new OAuth provider to an existing user account by email is **ONLY** allowed when **both**:
     1. The incoming OAuth provider asserts `email_verified === true` (for GitHub, selecting only a `primary && verified` address from `/user/emails`).
     2. The existing local account's email is also verified (or the user is already authenticated in an active session and explicitly confirms linking).
   - If either email is unverified, **fail closed** (reject automatic merge and require email verification or password re-authentication).
   - *Follow-up tracked in repo:* `resolveOAuthLinkAction()` in `apps/api/src/lib/analytics-and-auth-plan.ts` currently matches existing users solely by normalized email; callers wiring live OAuth routes **MUST** enforce `emailVerified` and session confirmation before invoking `link_provider`.
3. **No silent privilege inheritance or downgrade:** Linking a social login must never elevate `role`, bypass MFA for privileged accounts, or overwrite an existing verified primary email without explicit user action.
4. **Unlink safety:** Users cannot unlink their last remaining sign-in method (must keep either a password, a verified magic-link email, or at least one other linked provider).
5. **Audit trail:** Linking, unlinking, and rejected unverified-link attempts must be recorded as security/audit events without exposing tokens or secrets.

---

## Consequences

### Positive
- Anonymous creators retain zero-friction, zero-tracking, watermark-free creation and export permanently.
- Security review load stays focused on high-risk PR triggers rather than rubber-stamping every copy tweak.
- Privileged roles have a clear path to phishing-resistant MFA + managed OIDC without weakening Worker-level RBAC.
- OAuth attack surface is minimal and immune to pre-account-takeover email merges once the verified-email gate is enforced on live routes.

### Trade-Offs & Deferred Items
- Cloudflare Access / WebAuthn MFA rollout adds a setup step before onboarding external moderators or additional admins.
- Enforcement of `emailVerified` during `link_provider` must be wired at route integration time alongside existing `social-auth-flows.ts` and `analytics-and-auth-plan.ts` helpers.
- `ImmutableAdminAuditStore` provides tamper-evident semantics in memory today; durable D1 persistence (`audit_log`) and alert delivery (webhook/email) remain tracked as launch-hardening follow-ups.
