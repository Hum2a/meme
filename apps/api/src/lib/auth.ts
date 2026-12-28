/**
 * Edge-safe Web Crypto authentication utilities for Cloudflare Workers.
 * Uses PBKDF2-SHA256 with random 16-byte salt (100,000 iterations) and
 * constant-time comparison. Zero Node-only dependencies.
 */

const PBKDF2_ITERATIONS = 100_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const SESSION_COOKIE_NAME = "meme_session";

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(hex.length / 2);
  const arr = new Uint8Array(buf);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return toHex(new Uint8Array(digest));
}

export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    expected.length * 8
  );
  return timingSafeEqual(new Uint8Array(bits), expected);
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function buildSessionCookie(token: string, isHttps: boolean): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps ? "; Secure" : ""}`;
}

export function clearSessionCookie(isHttps: boolean): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? "; Secure" : ""}`;
}

export function sessionExpiryUnix(): number {
  return Math.floor((Date.now() + SESSION_TTL_MS) / 1000);
}

export function generateSlug(prefix = "meme"): string {
  const rand = randomToken(4);
  return `${prefix}-${rand}`;
}

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  username: string | null;
  role: string;
}

export async function getSessionUser(db: D1Database | undefined, cookieHeader: string | undefined, authHeader: string | undefined): Promise<AuthUser | null> {
  if (!db) return null;

  // 1. Check Bearer API key (for agents calling REST/MCP)
  if (authHeader?.startsWith("Bearer meme_")) {
    const rawKey = authHeader.slice(7).trim();
    const keyHash = await sha256Hex(rawKey);
    const row = await db
      .prepare(
        `SELECT u.id, u.email, u.name, u.username, u.role, k.id as key_id
         FROM api_keys k
         JOIN users u ON u.id = k.user_id
         WHERE k.key_hash = ?`
      )
      .bind(keyHash)
      .first<AuthUser & { key_id: string }>();
    if (row) {
      await db
        .prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`)
        .bind(Math.floor(Date.now() / 1000), row.key_id)
        .run();
      return { id: row.id, email: row.email, name: row.name, username: row.username, role: row.role };
    }
  }

  // 2. Check HttpOnly session cookie
  const token = parseCookie(cookieHeader, SESSION_COOKIE_NAME);
  if (!token) return null;
  const now = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.username, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .bind(token, now)
    .first<AuthUser>();
  return row ?? null;
}
