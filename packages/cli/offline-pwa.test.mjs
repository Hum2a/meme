import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "../../apps/web/public");

describe("PWA manifest and service worker shell (PRJ-4657, PRJ-4658)", () => {
  it("ships a valid manifest.webmanifest with standalone display, icon, and share_target", () => {
    const raw = readFileSync(resolve(PUBLIC_DIR, "manifest.webmanifest"), "utf8");
    const manifest = JSON.parse(raw);

    expect(manifest.name).toBe("Meme Studio");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(1);
    expect(manifest.share_target?.action).toBe("/share-target");
    expect(manifest.share_target?.method).toBe("POST");
  });

  it("ships an offline service worker that skips /api/* and non-GET requests", () => {
    const sw = readFileSync(resolve(PUBLIC_DIR, "sw.js"), "utf8");
    expect(sw).toContain("meme-shell-v1");
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('caches.match("/")');
  });
});
