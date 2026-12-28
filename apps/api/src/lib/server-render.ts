import { Resvg, initWasm } from "@resvg/resvg-wasm";
// @ts-expect-error wasm module import handled by wrangler/vitest transform
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { ANTON_FONT_BASE64 } from "./anton-font";
import { validateRemoteImportRequest, validateRemoteImportResponse, REMOTE_IMPORT_LIMITS } from "./remote-import-guard";
import type { ImageLayer } from "@meme/shared";

let wasmReady: Promise<void> | null = null;
function ensureWasm(): Promise<void> {
  if (!wasmReady) wasmReady = initWasm(resvgWasm as WebAssembly.Module).catch((e) => { wasmReady = null; throw e; });
  return wasmReady;
}

function fontBytes(): Uint8Array {
  const bin = atob(ANTON_FONT_BASE64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
let cachedFont: Uint8Array | null = null;

/** Rasterize SVG -> exact PNG bytes (Anton embedded, no system fonts). */
export async function renderSvgToPng(svg: string, width: number): Promise<Uint8Array> {
  await ensureWasm();
  if (!cachedFont) cachedFont = fontBytes();
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { fontBuffers: [cachedFont], defaultFontFamily: "Anton", loadSystemFonts: false },
    background: "#020617",
  });
  return resvg.render().asPng();
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

/**
 * Resolve image layers to data URIs. https URLs are fetched with SSRF guard,
 * size cap and raster allowlist; data: URLs pass through after validation.
 * Failed layers are skipped (reported), never fatal — post still renders.
 */
export async function resolveImageLayers(
  layers: ImageLayer[],
  fetchFn: typeof fetch = fetch
): Promise<{ resolved: Map<number, string>; warnings: string[] }> {
  const resolved = new Map<number, string>();
  const warnings: string[] = [];
  for (let i = 0; i < layers.length; i++) {
    const url = layers[i].url;
    try {
      if (url.startsWith("data:")) {
        if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) throw new Error("invalid data URL (png/jpeg/webp base64 only)");
        if (url.length > 12_000_000) throw new Error("data URL too large");
        resolved.set(i, url);
        continue;
      }
      const check = validateRemoteImportRequest({ url, featureEnabled: true });
      if (!check.ok) throw new Error(check.message);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), REMOTE_IMPORT_LIMITS.timeoutMs);
      let res: Response;
      try {
        res = await fetchFn(check.url, { signal: ctrl.signal, redirect: "follow", headers: { "user-agent": "meme.humza.website-render/1.0" } });
      } finally {
        clearTimeout(timer);
      }
      // re-validate final URL after redirects (SSRF)
      if (res.url && res.url !== check.url) {
        const final = validateRemoteImportRequest({ url: res.url, featureEnabled: true });
        if (!final.ok) throw new Error(`redirect blocked: ${final.message}`);
      }
      const v = validateRemoteImportResponse({
        status: res.status,
        contentType: res.headers.get("content-type"),
        contentLength: Number(res.headers.get("content-length") ?? NaN) || null,
      });
      if (!v.ok) throw new Error(v.message);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > REMOTE_IMPORT_LIMITS.maxBytes) throw new Error("image size out of range");
      resolved.set(i, `data:${v.contentType};base64,${toBase64(buf)}`);
    } catch (e) {
      warnings.push(`image layer ${i} (${layers[i].role}) skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { resolved, warnings };
}
