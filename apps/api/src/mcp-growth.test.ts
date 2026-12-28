import { describe, expect, it } from "vitest";
import { app } from "./index";

async function rpc(
  method: string,
  params?: Record<string, unknown>,
  headers?: Record<string, string>
) {
  const res = await app.request("/api/v1/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: res.status, body: (await res.json()) as { result?: Record<string, unknown> } };
}

describe("MCP growth tools, resources, and prompts", () => {
  it("lists 19 tools, resources, and prompts", async () => {
    const tools = await rpc("tools/list");
    expect(tools.status).toBe(200);
    expect((tools.body.result?.tools as unknown[]).length).toBe(19);

    const resources = await rpc("resources/list");
    expect(resources.status).toBe(200);
    expect((resources.body.result?.resources as unknown[]).length).toBeGreaterThanOrEqual(4);

    const prompts = await rpc("prompts/list");
    expect(prompts.status).toBe(200);
    expect((prompts.body.result?.prompts as unknown[]).length).toBeGreaterThanOrEqual(3);
  });

  it("schedules safe post, lists queue, rejects unsafe pause without confirm", async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const sched = await rpc("tools/call", {
      name: "schedule_meme",
      arguments: {
        slug: "test-lore-1",
        caption: "The printer remembered every deadline silently. #lore #memes",
        scheduledAt: future,
      },
    });
    const schedData = JSON.parse(
      ((sched.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { ok: boolean; item?: { id: string } };
    expect(schedData.ok).toBe(true);

    const list = await rpc("tools/call", { name: "list_queue", arguments: {} });
    const listData = JSON.parse(
      ((list.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { items: Array<{ slug: string }> };
    expect(listData.items.some((i) => i.slug === "test-lore-1")).toBe(true);

    const unconfirmed = await rpc("tools/call", {
      name: "pause_queue",
      arguments: { paused: true, confirm: false },
    });
    expect(unconfirmed.body.result?.isError).toBe(true);
  });

  it("runs suggest_next_posts and analyze_best_times via MCP", async () => {
    const suggestions = await rpc("tools/call", {
      name: "suggest_next_posts",
      arguments: { recentHistory: [], count: 3 },
    });
    const sData = JSON.parse(
      ((suggestions.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { suggestions: unknown[] };
    expect(sData.suggestions).toHaveLength(3);

    const best = await rpc("tools/call", {
      name: "analyze_best_times",
      arguments: {
        history: [
          { postedAt: "2026-12-28T18:00:00Z", engagementScore: 10 },
          { postedAt: "2026-12-28T18:15:00Z", engagementScore: 14 },
        ],
      },
    });
    const bData = JSON.parse(
      ((best.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { slots: Array<{ avgEngagement: number }> };
    expect(bData.slots[0]?.avgEngagement).toBe(12);
  });

  it("runs analytics_query and enforces scopes for api_key callers", async () => {
    const analytics = await rpc("tools/call", {
      name: "analytics_query",
      arguments: {
        groupBy: "format",
        records: [
          {
            slug: "m1",
            format: "square",
            mode: "lore",
            postedAt: "2026-12-28T18:00:00Z",
            views: 1000,
            likes: 100,
            saves: 20,
            shares: 30,
          },
          {
            slug: "m2",
            format: "portrait",
            mode: "lore",
            postedAt: "2026-12-29T18:00:00Z",
            views: 500,
            likes: 25,
            saves: 5,
            shares: 5,
          },
        ],
      },
    });
    expect(analytics.status).toBe(200);
    const aData = JSON.parse(
      ((analytics.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { groupBy: string; aggregates: Array<{ key: string; engagementRate: number }> };
    expect(aData.groupBy).toBe("format");
    expect(aData.aggregates[0]?.key).toBe("square");
    expect(aData.aggregates[0]?.engagementRate).toBe(0.15);

    const denied = await rpc(
      "tools/call",
      {
        name: "schedule_meme",
        arguments: {
          slug: "scoped-test",
          caption: "Safe caption for scope check. #lore",
          scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
      },
      { Authorization: "Bearer meme_unscoped_test_key" }
    );
    expect(denied.status).toBe(200);
    expect(denied.body.result?.isError).toBe(true);
    const deniedData = JSON.parse(
      ((denied.body.result?.content as Array<{ text: string }>)[0]).text
    ) as { error: string; requiredScope?: string; reason?: string };
    expect(deniedData.error).toBe("scope_denied");
    expect(deniedData.requiredScope).toBe("queue:write");
    expect(deniedData.reason).toBe("missing_scope");
  });
});
