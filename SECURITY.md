# Security Policy

## Reporting a Vulnerability
Please report security issues privately via GitHub Security Advisories on `Hum2a/meme`. Do not open public issues with exploit details or credentials.

## Core Safeguards
- **No secrets in git:** Wrangler secrets, API keys, and tokens must never be committed.
- **Password hashing:** Salted `PBKDF2-SHA256` (100,000 iterations) with constant-time comparison via Web Crypto.
- **Session cookies:** `HttpOnly`, `Secure`, `SameSite=Lax`, stored server-side in D1 `sessions`.
- **Agent API keys:** SHA-256 hashed in D1 `api_keys`; raw keys (`meme_...`) are shown once on creation.
- **Default AI spend cap:** `$0` — paid generation endpoints return HTTP `402 approval_required` unless explicitly approved.
- **Response headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`.
