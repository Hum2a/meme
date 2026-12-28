import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const assetsDir = path.resolve(process.cwd(), "apps/web/dist/assets");
const maxJsGzipKb = Number.parseFloat(process.env.MAX_JS_GZIP_KB ?? "250");
const maxCssGzipKb = Number.parseFloat(process.env.MAX_CSS_GZIP_KB ?? "35");

if (!Number.isFinite(maxJsGzipKb) || maxJsGzipKb <= 0) {
  console.error(`Invalid MAX_JS_GZIP_KB value: ${process.env.MAX_JS_GZIP_KB}`);
  process.exit(1);
}

if (!Number.isFinite(maxCssGzipKb) || maxCssGzipKb <= 0) {
  console.error(`Invalid MAX_CSS_GZIP_KB value: ${process.env.MAX_CSS_GZIP_KB}`);
  process.exit(1);
}

if (!fs.existsSync(assetsDir) || !fs.statSync(assetsDir).isDirectory()) {
  console.error(`Bundle assets directory not found: ${assetsDir}`);
  console.error("Run `npm run build` first.");
  process.exit(1);
}

const entries = fs
  .readdirSync(assetsDir, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
  .filter((name) => name.endsWith(".js") || name.endsWith(".mjs") || name.endsWith(".css"))
  .sort();

if (entries.length === 0) {
  console.error(`No JS or CSS bundle files found in ${assetsDir}`);
  process.exit(1);
}

const toKb = (bytes) => bytes / 1024;
const fmtKb = (bytes) => `${toKb(bytes).toFixed(2)} KB`;

const rows = entries.map((name) => {
  const fullPath = path.join(assetsDir, name);
  const content = fs.readFileSync(fullPath);
  const gzipped = zlib.gzipSync(content, { level: 9 });
  const type = name.endsWith(".css") ? "CSS" : "JS";
  return {
    type,
    name,
    rawBytes: content.byteLength,
    gzipBytes: gzipped.byteLength,
  };
});

const jsRows = rows.filter((r) => r.type === "JS");
const cssRows = rows.filter((r) => r.type === "CSS");

const totalJsRaw = jsRows.reduce((sum, r) => sum + r.rawBytes, 0);
const totalJsGzip = jsRows.reduce((sum, r) => sum + r.gzipBytes, 0);
const totalCssRaw = cssRows.reduce((sum, r) => sum + r.rawBytes, 0);
const totalCssGzip = cssRows.reduce((sum, r) => sum + r.gzipBytes, 0);

const fileColWidth = Math.max("File".length, ...rows.map((r) => r.name.length));
const header = `${"Type".padEnd(4)}  ${"File".padEnd(fileColWidth)}  ${"Raw".padStart(10)}  ${"Gzip".padStart(10)}`;
const separator = "-".repeat(header.length);

console.log(`Bundle size report (${assetsDir})`);
console.log(separator);
console.log(header);
console.log(separator);
for (const row of rows) {
  console.log(
    `${row.type.padEnd(4)}  ${row.name.padEnd(fileColWidth)}  ${fmtKb(row.rawBytes).padStart(10)}  ${fmtKb(row.gzipBytes).padStart(10)}`,
  );
}
console.log(separator);

const jsPass = toKb(totalJsGzip) <= maxJsGzipKb;
const cssPass = toKb(totalCssGzip) <= maxCssGzipKb;

console.log(
  `JS  total: ${fmtKb(totalJsRaw).padStart(10)} raw | ${fmtKb(totalJsGzip).padStart(10)} gzip (budget: ${maxJsGzipKb.toFixed(2)} KB) [${jsPass ? "PASS" : "FAIL"}]`,
);
console.log(
  `CSS total: ${fmtKb(totalCssRaw).padStart(10)} raw | ${fmtKb(totalCssGzip).padStart(10)} gzip (budget: ${maxCssGzipKb.toFixed(2)} KB) [${cssPass ? "PASS" : "FAIL"}]`,
);

if (!jsPass || !cssPass) {
  console.error("Bundle size budget exceeded.");
  process.exit(1);
}

console.log("All bundle size budgets passed.");
