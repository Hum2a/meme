const base = (process.argv[2] || "https://meme.humza.website").replace(/\/+$/, "");

async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    console.error(`FAIL  ${name} — ${err.message}`);
    process.exitCode = 1;
  }
}

await check("GET /", async () => {
  const r = await fetch(`${base}/`);
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return `HTTP ${r.status}`;
});

await check("GET /api/v1/health", async () => {
  const r = await fetch(`${base}/api/v1/health`);
  const j = await r.json();
  if (!j.ok || !j.bindings?.d1 || !j.bindings?.r2 || !j.bindings?.assets) {
    throw new Error(`unexpected payload: ${JSON.stringify(j)}`);
  }
  return `d1=${j.bindings.d1} r2=${j.bindings.r2} assets=${j.bindings.assets}`;
});

await check("GET /api/v1/stats", async () => {
  const r = await fetch(`${base}/api/v1/stats`);
  const j = await r.json();
  if (j.templates < 1 || j.mcpTools < 1) throw new Error(JSON.stringify(j));
  return `templates=${j.templates} mcpTools=${j.mcpTools} cap=$${j.defaultAiSpendCapUsd}`;
});

await check("GET /api/v1/openapi.json", async () => {
  const r = await fetch(`${base}/api/v1/openapi.json`);
  const j = await r.json();
  if (!j.openapi?.startsWith("3.")) throw new Error("missing openapi 3.x");
  return `openapi=${j.openapi}`;
});

await check("GET /llms.txt", async () => {
  const r = await fetch(`${base}/llms.txt`);
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const t = await r.text();
  if (!t.includes("/api/v1/mcp")) throw new Error("missing MCP URL");
  return "ok";
});

await check("POST /api/v1/mcp (tools/list)", async () => {
  const r = await fetch(`${base}/api/v1/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const j = await r.json();
  const count = j.result?.tools?.length ?? 0;
  if (count < 5) throw new Error(`only ${count} tools`);
  return `${count} tools`;
});
