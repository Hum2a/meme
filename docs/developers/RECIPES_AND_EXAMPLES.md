# Recipes & Example Integrations

> Copy-paste recipes for `https://meme.humza.website` using the real TypeScript SDK ([`packages/sdk/src/index.ts`](../../packages/sdk/src/index.ts)), zero-dependency Python SDK ([`packages/sdk-python/humza_meme.py`](../../packages/sdk-python/humza_meme.py)), REST API v1, and JSON-RPC 2.0 MCP server (`POST /api/v1/mcp`).
>
> All examples honor the **`$0` default AI spend cap**, the **`@unsolicited.lore.drops` no-personal-names guardrail**, and never hardcode secrets or tokens.

> [!NOTE]
> The zero-dependency Node CLI is now available at [`packages/cli/meme-cli.mjs`](../../packages/cli/meme-cli.mjs) (tests in `packages/cli/meme-cli.test.mjs`). You can use it alongside the SDKs, `curl`, or direct `fetch` / `urllib` calls shown below against `https://meme.humza.website`.

---

## Prerequisites & Environment Variables

Read-only endpoints and read-only MCP tools work anonymously. For mutating MCP tools (`create_meme`, `schedule_meme`, `reschedule_post`, `pause_queue`) or deleting memes you own, mint a scoped `meme_*` key via `POST /api/v1/auth/api-keys` (see [API_AND_ERROR_CATALOGUE.md](./API_AND_ERROR_CATALOGUE.md)) and export it via environment variables:

```bash
export MEME_API_BASE_URL="https://meme.humza.website"
export MEME_API_KEY="your-scoped-meme-api-key" # optional for read-only / $0 caption flows
export DISCORD_BOT_TOKEN="your-discord-bot-token" # Recipe 4 only
```

Required scopes for automated posting workflows:

- `templates:read`, `memes:read`, `memes:write`, `growth:read`, `queue:read`, `queue:write`

---

## 1. Daily Meme Cron Recipe (`@unsolicited.lore.drops`, Safety Check + Queue)

This script runs on a daily cron (for example, `0 16 * * *` UTC) to:
1. Check API health.
2. Estimate cost (`deterministic-caption` -> `$0`, `requiresApproval: false`).
3. Create a meme from a real starter template (`classic-macro`).
4. Generate a `$0` `long-lore-drop` caption via MCP `generate_caption`.
5. Validate the caption with `checkCaption()` for `@unsolicited.lore.drops`.
6. Schedule the post via MCP `schedule_meme`.

### `scripts/daily-lore-cron.ts`

```ts
import { MemeClient, type MemeDocument } from "../packages/sdk/src/index";

const ACCOUNT = "@unsolicited.lore.drops";

async function runDailyCron() {
  const client = new MemeClient({
    baseUrl: process.env.MEME_API_BASE_URL ?? "https://meme.humza.website",
    apiKey: process.env.MEME_API_KEY,
  });

  // 1. Verify worker health
  const health = await client.health();
  if (!health.ok) {
    throw new Error("Meme API is not healthy.");
  }

  // 2. Enforce $0 default cap before generating captions
  const estimate = await client.estimateAiCost("deterministic-caption", 1);
  if (estimate.requiresApproval) {
    throw new Error(`Blocked by $${estimate.defaultCapUsd} default AI spend cap.`);
  }

  // 3. Create a meme document matching MemeDocument v1 schema
  const lines = [
    "deploying a harmless CSS tweak on Friday",
    "summons three unrelated incident channels",
  ];
  const doc: MemeDocument = {
    schemaVersion: 1,
    templateId: "classic-macro",
    width: 1080,
    height: 1080,
    captionMode: "long-lore-drop",
    createdBy: "agent",
    layers: [
      { id: "top", type: "text", text: lines[0], x: 0.5, y: 0.1 },
      { id: "bottom", type: "text", text: lines[1], x: 0.5, y: 0.88 },
    ],
  };

  const created = await client.createMeme(doc);

  // 4. Generate a $0 deterministic lore-drop caption via MCP
  const captionRpc = await client.mcpCall<{
    content: Array<{ text: string }>;
    isError?: boolean;
  }>("tools/call", {
    name: "generate_caption",
    arguments: {
      templateId: "classic-macro",
      lines,
      mode: "long-lore-drop",
    },
  });

  if (captionRpc.error || captionRpc.result?.isError) {
    throw new Error(`MCP generate_caption failed: ${JSON.stringify(captionRpc)}`);
  }

  const generated = JSON.parse(captionRpc.result!.content[0].text) as {
    caption: string;
    costUsd: number;
  };

  // 5. Run @unsolicited.lore.drops no-personal-names safety check
  const safety = await client.checkCaption(generated.caption, ACCOUNT);
  if (!safety.ok) {
    throw new Error(
      `Caption failed safety check for ${ACCOUNT}: ${JSON.stringify({
        flaggedTerms: safety.flaggedTerms,
        warnings: safety.warnings,
      })}`
    );
  }

  // 6. Schedule for 24h from now via MCP
  const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
  const scheduleRpc = await client.mcpCall<{
    content: Array<{ text: string }>;
    isError?: boolean;
  }>("tools/call", {
    name: "schedule_meme",
    arguments: {
      slug: created.slug,
      caption: generated.caption,
      scheduledAt,
      account: ACCOUNT,
    },
  });

  if (scheduleRpc.error || scheduleRpc.result?.isError) {
    throw new Error(`MCP schedule_meme failed: ${JSON.stringify(scheduleRpc)}`);
  }

  console.log("Queued daily meme:", {
    slug: created.slug,
    url: created.url,
    scheduledAt,
    costUsd: generated.costUsd,
  });
}

runDailyCron().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

### Example Cron Entry

```cron
0 16 * * * MEME_API_KEY="$MEME_API_KEY" npx tsx scripts/daily-lore-cron.ts
```

---

## 2. Multi-Variant A/B Caption Series Recipe

Use the MCP `generate_caption` tool with `tone`, `series`, and `variants` to generate deterministic (`$0`) A/B caption variants for a single meme, then verify every variant against `@unsolicited.lore.drops` before testing or queuing.

Supported `tone` values in `apps/api/src/index.ts`: `deadpan` (default), `chaotic`, `philosophical`, `archival`.

```bash
curl -sS -X POST https://meme.humza.website/api/v1/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "generate_caption",
      "arguments": {
        "templateId": "two-buttons",
        "lines": ["fix the flaky test", "add another retry loop"],
        "mode": "long-lore-drop",
        "tone": "archival",
        "series": "ci-cd-lore",
        "variants": 3
      }
    }
  }'
```

### TypeScript Helper to Compare Variants & Filter Unsafe Copy

```ts
import { MemeClient } from "../packages/sdk/src/index";

type CaptionVariantPayload = {
  variants?: Array<{ caption: string; tone?: string }>;
  caption?: string;
};

export async function buildAbCaptionSeries(
  templateId: string,
  lines: string[],
  series: string
) {
  const client = new MemeClient();
  const tones = ["deadpan", "archival"] as const;
  const approved: Array<{ tone: string; caption: string; length: number }> = [];

  for (const tone of tones) {
    const rpc = await client.mcpCall<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>("tools/call", {
      name: "generate_caption",
      arguments: {
        templateId,
        lines,
        mode: "long-lore-drop",
        tone,
        series,
        variants: 2,
      },
    });

    if (rpc.error || rpc.result?.isError) continue;

    const payload = JSON.parse(rpc.result!.content[0].text) as CaptionVariantPayload;
    const candidates = payload.variants?.length
      ? payload.variants
      : payload.caption
        ? [{ caption: payload.caption, tone }]
        : [];

    for (const candidate of candidates) {
      const check = await client.checkCaption(candidate.caption, "@unsolicited.lore.drops");
      if (check.ok) {
        approved.push({
          tone: candidate.tone ?? tone,
          caption: candidate.caption,
          length: candidate.caption.length,
        });
      }
    }
  }

  return approved;
}
```

---

## 3. Next.js Meme-Button & Remix Link Snippet

Embed a zero-dependency **Meme / Remix** action in a Next.js App Router component. Clicking **Create Meme** calls your server action (or Route Handler) to persist a `MemeDocument` v1 and returns the shareable URL (`https://meme.humza.website/m/{slug}`), while the **Remix** link opens the canonical meme page directly.

### `app/api/meme/route.ts` (Server Route Handler)

```ts
import { NextResponse } from "next/server";
import { MemeClient, MemeApiError } from "@/lib/meme-sdk"; // re-export packages/sdk/src/index.ts

export async function POST(req: Request) {
  const body = (await req.json()) as { topText?: string; bottomText?: string };
  const top = (body.topText ?? "shipped without tests").slice(0, 140);
  const bottom = (body.bottomText ?? "monitoring became the test suite").slice(0, 140);

  const client = new MemeClient({
    baseUrl: process.env.MEME_API_BASE_URL ?? "https://meme.humza.website",
    apiKey: process.env.MEME_API_KEY, // optional for anonymous creation
  });

  try {
    const created = await client.createMeme({
      schemaVersion: 1,
      templateId: "classic-macro",
      width: 1080,
      height: 1080,
      captionMode: "long-lore-drop",
      createdBy: "human",
      layers: [
        { id: "top", type: "text", text: top, x: 0.5, y: 0.1 },
        { id: "bottom", type: "text", text: bottom, x: 0.5, y: 0.88 },
      ],
    });

    return NextResponse.json({
      slug: created.slug,
      url: created.url,
      imageCdnUrl: created.imageCdnUrl,
    });
  } catch (err) {
    if (err instanceof MemeApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unexpected error" }, { status: 500 });
  }
}
```

### `components/MemeRemixButton.tsx` (Client Component)

```tsx
"use client";

import { useState } from "react";

export function MemeRemixButton({
  topText,
  bottomText,
  existingSlug,
}: {
  topText: string;
  bottomText: string;
  existingSlug?: string;
}) {
  const [url, setUrl] = useState<string | null>(
    existingSlug ? `https://meme.humza.website/m/${encodeURIComponent(existingSlug)}` : null
  );
  const [busy, setBusy] = useState(false);

  async function handleCreate() {
    setBusy(true);
    try {
      const res = await fetch("/api/meme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topText, bottomText }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { url: string };
      setUrl(data.url);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={handleCreate} disabled={busy}>
        {busy ? "Creating..." : "Create Meme"}
      </button>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer">
          Remix / Share Meme
        </a>
      )}
    </div>
  );
}
```

---

## 4. Discord Bot Starter Calling `POST /api/v1/mcp`

A minimal Discord bot command handler (`discord.js` v14) that invokes `POST https://meme.humza.website/api/v1/mcp` directly with JSON-RPC 2.0 to generate a `$0` lore caption and reply in-channel. No paid AI providers are called.

### `discord-meme-bot.mjs`

```js
import { Client, GatewayIntentBits } from "discord.js";

const MCP_URL = `${process.env.MEME_API_BASE_URL ?? "https://meme.humza.website"}/api/v1/mcp`;
const DISCORD_TOKEN = process.env.DISCORD_BOT_TOKEN;

if (!DISCORD_TOKEN) {
  throw new Error("Set DISCORD_BOT_TOKEN in your environment.");
}

async function callMcpTool(name, args) {
  const headers = { "Content-Type": "application/json" };
  if (process.env.MEME_API_KEY) {
    headers.Authorization = `Bearer ${process.env.MEME_API_KEY}`;
  }

  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  if (!res.ok) {
    throw new Error(`MCP HTTP ${res.status}`);
  }

  const rpc = await res.json();
  if (rpc.error) {
    throw new Error(`MCP error ${rpc.error.code}: ${rpc.error.message}`);
  }
  if (rpc.result?.isError) {
    throw new Error(`Tool error: ${rpc.result.content?.[0]?.text ?? "unknown"}`);
  }

  return JSON.parse(rpc.result.content[0].text);
}

const bot = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// Usage in Discord: !lore first line | second line
bot.on("messageCreate", async (message) => {
  if (message.author.bot || !message.content.startsWith("!lore ")) return;

  const raw = message.content.slice("!lore ".length).trim();
  const lines = raw
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    await message.reply("Usage: `!lore top line | bottom line`");
    return;
  }

  try {
    const result = await callMcpTool("generate_caption", {
      templateId: "classic-macro",
      lines,
      mode: "long-lore-drop",
    });

    if (!result.safety?.ok) {
      await message.reply("Blocked by `@unsolicited.lore.drops` safety policy.");
      return;
    }

    await message.reply(`${result.caption}\n\n_(cost: $${result.costUsd ?? 0})_`);
  } catch (err) {
    console.error(err);
    await message.reply("Could not reach the meme MCP server right now.");
  }
});

bot.login(DISCORD_TOKEN);
```

---

## 5. Autonomous Agent Script with `$0` Default Cap Handling (TS & Python)

Always call `estimateAiCost` / `estimate_ai_cost` before any generation step and branch on `requiresApproval`. Under the default `$0` cap, `deterministic-caption` succeeds automatically while paid kinds (`ai-caption`, `ai-image-draft`, `ai-image-hd`) are stopped unless a human explicitly approves spend.

### TypeScript (`packages/sdk/src/index.ts`)

```ts
import {
  MemeApiError,
  MemeClient,
  type AiGenerationKind,
} from "../packages/sdk/src/index";

async function runWithBudgetGuard(kind: AiGenerationKind, count = 1) {
  const client = new MemeClient({
    baseUrl: process.env.MEME_API_BASE_URL ?? "https://meme.humza.website",
    apiKey: process.env.MEME_API_KEY,
  });

  // 1. Check spend estimate against $0 default cap
  const estimate = await client.estimateAiCost(kind, count);
  if (estimate.requiresApproval) {
    console.log(
      `Halted: ${kind} x${count} requires human approval (defaultCapUsd=$${estimate.defaultCapUsd}).`
    );
    // Fall back to $0 deterministic MCP captioning
    const fallback = await client.mcpCall<{ content: Array<{ text: string }> }>(
      "tools/call",
      {
        name: "generate_caption",
        arguments: {
          templateId: "approve-reject",
          lines: ["paying for AI captions", "deterministic $0 lore drops"],
          mode: "long-lore-drop",
        },
      }
    );
    return JSON.parse(fallback.result!.content[0].text);
  }

  // 2. Safe to continue at $0
  const templates = await client.listTemplates({ category: "reaction" });
  console.log(`Approved at $0. Available reaction templates: ${templates.total}`);
  return { kind, estimatedCostUsd: estimate.estimatedCostUsd, templates: templates.total };
}

runWithBudgetGuard("ai-image-draft", 1).catch((err) => {
  if (err instanceof MemeApiError) {
    console.error(`API error ${err.status}: ${err.message}`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
```

### Python (`packages/sdk-python/humza_meme.py`)

Zero external dependencies — uses only Python stdlib `urllib.request`.

```python
import json
import os
# Run with: PYTHONPATH=packages/sdk-python python agent.py
from humza_meme import MemeApiError, MemeClient


def run_agent(kind: str = "ai-caption", count: int = 1) -> dict:
    client = MemeClient(
        base_url=os.environ.get("MEME_API_BASE_URL", "https://meme.humza.website"),
        api_key=os.environ.get("MEME_API_KEY"),
    )

    # 1. Estimate cost before any AI generation request
    estimate = client.estimate_ai_cost(kind=kind, count=count)
    if estimate.get("requiresApproval"):
        print(
            f"Halted: {kind} x{count} exceeds defaultCapUsd="
            f"${estimate.get('defaultCapUsd', 0)}. Falling back to $0 deterministic caption."
        )
        rpc = client.mcp_call(
            "tools/call",
            {
                "name": "generate_caption",
                "arguments": {
                    "templateId": "approve-reject",
                    "lines": ["exceeding the $0 cap", "using deterministic lore mode"],
                    "mode": "long-lore-drop",
                },
            },
        )
        if "error" in rpc or rpc.get("result", {}).get("isError"):
            raise RuntimeError(f"MCP fallback failed: {rpc}")
        payload = json.loads(rpc["result"]["content"][0]["text"])

        # 2. Verify @unsolicited.lore.drops safety rules
        safety = client.check_caption(payload["caption"], account="@unsolicited.lore.drops")
        if not safety.get("ok"):
            raise RuntimeError(f"Safety check failed: {safety}")
        return {"source": "deterministic-fallback", "costUsd": 0, "caption": payload["caption"]}

    # Safe to proceed within $0 cap
    tools = client.list_mcp_tools()
    return {"source": kind, "costUsd": 0, "mcpToolCount": len(tools.get("tools", []))}


if __name__ == "__main__":
    try:
        result = run_agent(kind="ai-caption", count=1)
        print(json.dumps(result, indent=2))
    except MemeApiError as exc:
        print(f"API error {exc.status}: {exc}")
        raise SystemExit(1)
```

> [!TIP]
> Note on Python import paths: the repo directory is named `packages/sdk-python` (with a hyphen). Run from the repo root with `PYTHONPATH=packages/sdk-python python your_script.py` and use `from humza_meme import MemeApiError, MemeClient` instead of a dotted `packages.sdk_python` import.
