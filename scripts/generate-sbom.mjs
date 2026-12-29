#!/usr/bin/env node
// Generate a minimal, valid CycloneDX 1.5 JSON SBOM from package-lock.json.
// Zero external dependencies; never reads secrets, .env files, or environment tokens.
//
// Usage:
//   node scripts/generate-sbom.mjs
//   node scripts/generate-sbom.mjs --out sbom.cdx.json
//   node scripts/generate-sbom.mjs --lockfile ./package-lock.json --out ./sbom.cdx.json

import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL_NAME = "meme-generate-sbom";
const TOOL_VERSION = "1.0.0";

const SRI_ALG_MAP = Object.freeze({
  sha512: "SHA-512",
  sha384: "SHA-384",
  sha256: "SHA-256",
  sha1: "SHA-1",
  md5: "MD5",
});

/**
 * Parse CLI flags without reading any environment variables.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  let lockfile = "package-lock.json";
  let out = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--out requires a file path");
      }
      out = next;
      i += 1;
    } else if (arg.startsWith("--out=")) {
      out = arg.slice("--out=".length);
      if (!out) {
        throw new Error("--out requires a file path");
      }
    } else if (arg === "--lockfile") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--lockfile requires a file path");
      }
      lockfile = next;
      i += 1;
    } else if (arg.startsWith("--lockfile=")) {
      lockfile = arg.slice("--lockfile=".length);
      if (!lockfile) {
        throw new Error("--lockfile requires a file path");
      }
    } else if (arg === "--help" || arg === "-h") {
      return { help: true, lockfile, out };
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { help: false, lockfile, out };
}

/**
 * Derive an npm package name from a lockfile v2/v3 `packages` key.
 * Returns null for the root entry or workspace directories.
 * @param {string} pkgPath
 */
export function packageNameFromPath(pkgPath) {
  const marker = "node_modules/";
  const idx = pkgPath.lastIndexOf(marker);
  if (idx === -1) return null;
  const name = pkgPath.slice(idx + marker.length);
  return name.length > 0 ? name : null;
}

/**
 * Build a Package URL (purl) for an npm package.
 * @param {string} name
 * @param {string} version
 */
export function buildNpmPurl(name, version) {
  if (name.startsWith("@")) {
    const slash = name.indexOf("/");
    if (slash > 1) {
      const scope = name.slice(1, slash);
      const pkg = name.slice(slash + 1);
      return `pkg:npm/%40${encodeURIComponent(scope)}/${encodeURIComponent(pkg)}@${encodeURIComponent(version)}`;
    }
  }
  return `pkg:npm/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;
}

/**
 * Convert an npm SRI integrity string (e.g. `sha512-<base64>`) into CycloneDX hash entries.
 * @param {string | undefined} integrity
 */
export function parseIntegrityHashes(integrity) {
  if (typeof integrity !== "string" || !integrity.trim()) return [];
  const hashes = [];
  for (const token of integrity.trim().split(/\s+/)) {
    const dash = token.indexOf("-");
    if (dash <= 0) continue;
    const rawAlg = token.slice(0, dash).toLowerCase();
    const alg = SRI_ALG_MAP[rawAlg];
    if (!alg) continue;
    const digestB64 = token.slice(dash + 1);
    if (!digestB64) continue;
    const content = Buffer.from(digestB64, "base64").toString("hex");
    if (content.length > 0) {
      hashes.push({ alg, content });
    }
  }
  return hashes;
}

/**
 * Return a sanitized HTTPS distribution URL without query, fragment, or credentials.
 * @param {string | undefined} resolved
 */
export function sanitizeResolvedUrl(resolved) {
  if (typeof resolved !== "string" || !resolved) return null;
  try {
    const url = new URL(resolved);
    if (url.protocol !== "https:") return null;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Build a CycloneDX 1.5 JSON SBOM object from a parsed npm lockfile (v2/v3).
 * @param {object} lockfile
 * @param {{ timestamp?: string, serialNumber?: string }} [options]
 */
export function buildSbom(lockfile, options = {}) {
  if (!lockfile || typeof lockfile !== "object" || !lockfile.packages || typeof lockfile.packages !== "object") {
    throw new Error("Invalid package-lock.json: expected a lockfileVersion 2 or 3 file with a `packages` object");
  }

  const rootMeta = lockfile.packages[""] ?? {};
  const rootName = String(rootMeta.name || lockfile.name || "unknown-project");
  const rootVersion = String(rootMeta.version || lockfile.version || "0.0.0");
  const timestamp = options.timestamp ?? new Date().toISOString();
  const serialNumber = options.serialNumber ?? `urn:uuid:${randomUUID()}`;

  /** @type {Map<string, object>} */
  const componentsByRef = new Map();

  for (const [pkgPath, entry] of Object.entries(lockfile.packages)) {
    if (pkgPath === "" || !entry || typeof entry !== "object") continue;
    // Skip workspace symlink pointers (real workspace packages have their own non-link entries).
    if (entry.link === true) continue;

    const npmName = packageNameFromPath(pkgPath);
    const isWorkspace = npmName === null;
    const name = isWorkspace ? String(entry.name || pkgPath) : npmName;
    const version = String(entry.version || "");
    if (!name || !version) continue;

    const bomRef = isWorkspace
      ? `workspace:${name}@${version}`
      : buildNpmPurl(name, version);

    const isOptional = entry.optional === true;
    const isDev = entry.dev === true;
    const existing = componentsByRef.get(bomRef);
    if (existing) {
      // Promote scope to required if any occurrence is non-optional.
      if (existing.scope === "optional" && !isOptional) {
        existing.scope = "required";
      }
      if (!isDev && Array.isArray(existing.properties)) {
        existing.properties = existing.properties.filter((p) => p.name !== "meme:dev");
      }
      continue;
    }

    /** @type {Record<string, unknown>} */
    const component = {
      type: isWorkspace ? "application" : "library",
      "bom-ref": bomRef,
      name,
      version,
      scope: isOptional ? "optional" : "required",
    };

    if (!isWorkspace) {
      component.purl = bomRef;
    }

    if (typeof entry.license === "string" && entry.license.trim()) {
      component.licenses = [{ expression: entry.license.trim() }];
    }

    const hashes = parseIntegrityHashes(entry.integrity);
    if (hashes.length > 0) {
      component.hashes = hashes;
    }

    const distUrl = sanitizeResolvedUrl(entry.resolved);
    if (distUrl) {
      component.externalReferences = [{ type: "distribution", url: distUrl }];
    }

    const properties = [];
    if (isWorkspace) {
      properties.push({ name: "meme:workspace", value: "true" });
    }
    if (isDev) {
      properties.push({ name: "meme:dev", value: "true" });
    }
    if (properties.length > 0) {
      component.properties = properties;
    }

    componentsByRef.set(bomRef, component);
  }

  const components = Array.from(componentsByRef.values()).sort((a, b) =>
    String(a["bom-ref"]).localeCompare(String(b["bom-ref"])),
  );

  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber,
    version: 1,
    metadata: {
      timestamp,
      tools: [
        {
          vendor: "meme.humza.website",
          name: TOOL_NAME,
          version: TOOL_VERSION,
        },
      ],
      component: {
        type: "application",
        "bom-ref": `workspace:${rootName}@${rootVersion}`,
        name: rootName,
        version: rootVersion,
      },
    },
    components,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      "Usage: node scripts/generate-sbom.mjs [--lockfile <path>] [--out <path>]\n",
    );
    return;
  }

  const lockfilePath = resolve(process.cwd(), args.lockfile);
  const raw = readFileSync(lockfilePath, "utf8");
  const lockfile = JSON.parse(raw);
  const sbom = buildSbom(lockfile);
  const output = `${JSON.stringify(sbom, null, 2)}\n`;

  if (args.out) {
    const outPath = resolve(process.cwd(), args.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, output, "utf8");
  } else {
    process.stdout.write(output);
  }
}

const isEntryPoint =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  try {
    main();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`ERROR: ${message}\n`);
    process.exit(1);
  }
}
