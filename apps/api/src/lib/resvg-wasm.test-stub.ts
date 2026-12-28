// Test-only stub: vitest alias for *.wasm (wrangler handles real import in prod).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const candidates = [
  join(process.cwd(), "node_modules/@resvg/resvg-wasm/index_bg.wasm"),
  join(process.cwd(), "../../node_modules/@resvg/resvg-wasm/index_bg.wasm"),
];
const wasmPath = candidates.find((p) => existsSync(p))!;
export default await WebAssembly.compile(readFileSync(wasmPath));
