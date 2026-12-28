import { describe, expect, it } from "vitest";
import { app } from "./index";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

describe("create_post pipeline", () => {
  it("POST /api/v1/posts/render returns exact 1080x1350 PNG", async () => {
    const res = await app.request("/api/v1/posts/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headline: "Londoners are *fleeing* the capital", persist: false }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.subarray(0, 4)]).toEqual(PNG_MAGIC);
    // IHDR width/height big-endian at bytes 16..24
    const dv = new DataView(bytes.buffer, bytes.byteOffset);
    expect(dv.getUint32(16)).toBe(1080);
    expect(dv.getUint32(20)).toBe(1350);
    expect(bytes.byteLength).toBeGreaterThan(10_000);
  }, 30_000);

  it("MCP create_post from BiasLens brief returns caption+alt (no bindings -> not persisted)", async () => {
    const res = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "create_post", arguments: { brief: { headline: "Fire truck turns *40*", summary: "Still in service.", sourceName: "RNZ" } } },
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    const payload = JSON.parse(json.result.content[0].text);
    expect(payload.ok).toBe(true);
    expect(payload.width).toBe(1080);
    expect(payload.caption).toContain("Source: RNZ");
    expect(payload.altText).toContain("40");
    expect(payload.safety.ok).toBe(true);
    expect(payload.costUsd).toBe(0);
  }, 30_000);

  it("MCP render_meme thumbnail returns 1280x720 image content", async () => {
    const res = await app.request("/api/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 2, method: "tools/call",
        params: { name: "render_meme", arguments: { format: "youtube-thumbnail", headline: "I *quit* everything" } },
      }),
    });
    const json = (await res.json()) as any;
    const payload = JSON.parse(json.result.content[0].text);
    expect(payload).toMatchObject({ ok: true, width: 1280, height: 720 });
    expect(json.result.content[1].type).toBe("image");
    expect(json.result.content[1].mimeType).toBe("image/png");
  }, 30_000);

  it("rejects missing headline", async () => {
    const res = await app.request("/api/v1/posts", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
