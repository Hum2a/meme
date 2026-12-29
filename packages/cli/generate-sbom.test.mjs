import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildNpmPurl,
  buildSbom,
  packageNameFromPath,
  parseArgs,
  parseIntegrityHashes,
  sanitizeResolvedUrl,
} from "../../scripts/generate-sbom.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const SCRIPT_PATH = resolve(REPO_ROOT, "scripts/generate-sbom.mjs");
const LOCKFILE_PATH = resolve(REPO_ROOT, "package-lock.json");

const tempDirs = [];

function createTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "meme-sbom-test-"));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("scripts/generate-sbom.mjs (PRJ-5071)", () => {
  it("parses CLI flags and rejects missing values", () => {
    expect(parseArgs([])).toEqual({ help: false, lockfile: "package-lock.json", out: null });
    expect(parseArgs(["--out", "dist/sbom.json", "--lockfile=custom.json"])).toEqual({
      help: false,
      lockfile: "custom.json",
      out: "dist/sbom.json",
    });
    expect(() => parseArgs(["--out"])).toThrow();
    expect(() => parseArgs(["--unknown"])).toThrow();
  });

  it("extracts scoped and nested npm names and builds valid purls", () => {
    expect(packageNameFromPath("apps/api")).toBeNull();
    expect(packageNameFromPath("node_modules/hono")).toBe("hono");
    expect(packageNameFromPath("node_modules/@resvg/resvg-wasm")).toBe("@resvg/resvg-wasm");
    expect(packageNameFromPath("apps/web/node_modules/vite")).toBe("vite");

    expect(buildNpmPurl("hono", "4.7.5")).toBe("pkg:npm/hono@4.7.5");
    expect(buildNpmPurl("@resvg/resvg-wasm", "2.6.2")).toBe("pkg:npm/%40resvg/resvg-wasm@2.6.2");
  });

  it("converts npm SRI integrity strings to CycloneDX hex hashes and sanitizes URLs", () => {
    const sampleB64 = Buffer.from("hello-sbom").toString("base64");
    const hashes = parseIntegrityHashes(`sha512-${sampleB64}`);
    expect(hashes).toEqual([
      {
        alg: "SHA-512",
        content: Buffer.from("hello-sbom").toString("hex"),
      },
    ]);
    expect(parseIntegrityHashes("")).toEqual([]);
    expect(sanitizeResolvedUrl("https://registry.npmjs.org/hono/-/hono-4.7.5.tgz?token=abc#frag")).toBe(
      "https://registry.npmjs.org/hono/-/hono-4.7.5.tgz",
    );
    expect(sanitizeResolvedUrl("http://insecure.example/pkg.tgz")).toBeNull();
  });

  it("builds a valid CycloneDX 1.5 SBOM from a fixture lockfile", () => {
    const fixture = {
      name: "fixture-app",
      version: "1.2.3",
      lockfileVersion: 3,
      packages: {
        "": { name: "fixture-app", version: "1.2.3" },
        "apps/api": { name: "@fixture/api", version: "1.2.3" },
        "node_modules/@fixture/api": { resolved: "apps/api", link: true },
        "node_modules/@scope/pkg": {
          version: "2.0.0",
          resolved: "https://registry.npmjs.org/@scope/pkg/-/pkg-2.0.0.tgz",
          integrity: `sha256-${Buffer.alloc(32, 7).toString("base64")}`,
          license: "MIT",
          optional: true,
        },
        "apps/web/node_modules/@scope/pkg": {
          version: "2.0.0",
          resolved: "https://registry.npmjs.org/@scope/pkg/-/pkg-2.0.0.tgz",
          license: "MIT",
          dev: false,
        },
        "node_modules/dev-tool": {
          version: "0.5.0",
          dev: true,
          license: "Apache-2.0",
        },
      },
    };

    const sbom = buildSbom(fixture, {
      timestamp: "2026-12-29T00:00:00.000Z",
      serialNumber: "urn:uuid:11111111-2222-4333-8444-555555555555",
    });

    expect(sbom.bomFormat).toBe("CycloneDX");
    expect(sbom.specVersion).toBe("1.5");
    expect(sbom.version).toBe(1);
    expect(sbom.serialNumber).toBe("urn:uuid:11111111-2222-4333-8444-555555555555");
    expect(sbom.metadata.timestamp).toBe("2026-12-29T00:00:00.000Z");
    expect(sbom.metadata.component).toMatchObject({
      type: "application",
      name: "fixture-app",
      version: "1.2.3",
    });

    // Deduplicated @scope/pkg, workspace link skipped, dev-tool included
    expect(sbom.components).toHaveLength(3);
    const scoped = sbom.components.find((c) => c.name === "@scope/pkg");
    expect(scoped).toBeDefined();
    expect(scoped.purl).toBe("pkg:npm/%40scope/pkg@2.0.0");
    expect(scoped.scope).toBe("required");
    expect(scoped.hashes?.[0]).toEqual({
      alg: "SHA-256",
      content: Buffer.alloc(32, 7).toString("hex"),
    });
    expect(scoped.licenses).toEqual([{ expression: "MIT" }]);

    const devTool = sbom.components.find((c) => c.name === "dev-tool");
    expect(devTool?.properties).toContainEqual({ name: "meme:dev", value: "true" });
  });

  it("rejects invalid lockfiles missing packages", () => {
    expect(() => buildSbom({ name: "bad", lockfileVersion: 1 })).toThrow(/Invalid package-lock\.json/);
  });

  it("generates a valid CycloneDX 1.5 SBOM from the repository package-lock.json", () => {
    const outDir = createTempDir();
    const outFile = join(outDir, "nested", "sbom.cdx.json");

    execFileSync(
      process.execPath,
      [SCRIPT_PATH, "--lockfile", LOCKFILE_PATH, "--out", outFile],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );

    const sbom = JSON.parse(readFileSync(outFile, "utf8"));
    expect(sbom.bomFormat).toBe("CycloneDX");
    expect(sbom.specVersion).toBe("1.5");
    expect(sbom.version).toBe(1);
    expect(sbom.serialNumber).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(Number.isNaN(Date.parse(sbom.metadata.timestamp))).toBe(false);
    expect(sbom.metadata.component.name).toBe("meme-humza-website");
    expect(sbom.components.length).toBeGreaterThan(50);

    const refs = new Set(sbom.components.map((c) => c["bom-ref"]));
    expect(refs.size).toBe(sbom.components.length);

    const names = new Set(sbom.components.map((c) => c.name));
    expect(names.has("hono")).toBe(true);
    expect(names.has("@resvg/resvg-wasm")).toBe(true);
    expect(names.has("zod")).toBe(true);
  });

  it("writes valid JSON to stdout when --out is omitted and never reads secrets", () => {
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH, "--lockfile", LOCKFILE_PATH], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    expect(parsed.bomFormat).toBe("CycloneDX");
    expect(parsed.specVersion).toBe("1.5");

    const source = readFileSync(SCRIPT_PATH, "utf8");
    expect(source).not.toMatch(/process\.env/);
    expect(source).not.toMatch(/\.dev\.vars/);
  });
});
