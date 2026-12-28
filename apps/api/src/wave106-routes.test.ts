import { describe, expect, it } from "vitest";
import app from "./index";

describe("wave106 live API routes", () => {
  it("applies policy Cache-Control headers on public GET and private routes", async () => {
    const pubRes = await app.request("/api/v1/templates");
    expect(pubRes.status).toBe(200);
    expect(pubRes.headers.get("cache-control")).toBe(
      "public, max-age=30, stale-while-revalidate=120"
    );

    const authRes = await app.request("/api/v1/auth/me");
    expect(authRes.headers.get("cache-control")).toBe("no-store");
  });

  it("serves standard oEmbed 1.0 JSON for /m/:slug URLs and rejects invalid URLs", async () => {
    const missing = await app.request("/api/v1/oembed");
    expect(missing.status).toBe(400);

    const unsupported = await app.request(
      "/api/v1/oembed?url=https://meme.humza.website/other/page"
    );
    expect(unsupported.status).toBe(404);

    const ok = await app.request(
      "/api/v1/oembed?url=https://meme.humza.website/m/test-slug-1&maxwidth=600"
    );
    expect(ok.status).toBe(200);
    const json = (await ok.json()) as {
      version: string;
      type: string;
      width: number;
      provider_name: string;
    };
    expect(json.version).toBe("1.0");
    expect(json.type).toBe("rich");
    expect(json.width).toBe(600);
    expect(json.provider_name).toBe("meme.humza.website");
  });

  it("supports template request submission, listing, and idempotent vote toggling", async () => {
    const created = await app.request("/api/v1/template-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Two Raccoons Arguing",
        description: "Original vector format for friendly debates",
        category: "reaction",
      }),
    });
    expect(created.status).toBe(201);
    const createdJson = (await created.json()) as {
      ok: boolean;
      request: { id: string; slug: string };
    };
    expect(createdJson.ok).toBe(true);
    expect(createdJson.request.slug).toBe("two-raccoons-arguing");

    const vote1 = await app.request(
      `/api/v1/template-requests/${createdJson.request.id}/vote`,
      { method: "POST" }
    );
    expect(vote1.status).toBe(200);
    expect(((await vote1.json()) as { voted: boolean; votes: number }).voted).toBe(true);

    const vote2 = await app.request(
      `/api/v1/template-requests/${createdJson.request.id}/vote`,
      { method: "POST" }
    );
    expect(((await vote2.json()) as { voted: boolean; votes: number }).voted).toBe(false);

    const list = await app.request("/api/v1/template-requests?category=reaction");
    expect(list.status).toBe(200);
    const listJson = (await list.json()) as { total: number };
    expect(listJson.total).toBeGreaterThanOrEqual(1);
  });

  it("accepts public trust-safety reports and guards the listing endpoint", async () => {
    const submit = await app.request("/api/v1/moderation/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "meme",
        targetId: "slug-123",
        reason: "spam",
        details: "Repeated duplicate post",
      }),
    });
    expect(submit.status).toBe(201);
    const json = (await submit.json()) as {
      ok: boolean;
      report: { id: string; targetId: string };
    };
    expect(json.ok).toBe(true);
    expect(json.report.targetId).toBe("slug-123");

    const unauthList = await app.request("/api/v1/moderation/reports");
    expect(unauthList.status).toBe(403);
  });

  it("gates analytics events on consent/DNT and strips PII keys", async () => {
    const denied = await app.request("/api/v1/analytics/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", DNT: "1" },
      body: JSON.stringify({
        consent: { analyticsOptIn: true },
        type: "export_completed",
        sessionId: "sess-1",
      }),
    });
    expect(denied.status).toBe(202);
    expect(((await denied.json()) as { recorded: boolean }).recorded).toBe(false);

    const accepted = await app.request("/api/v1/analytics/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        consent: { analyticsOptIn: true },
        type: "export_completed",
        sessionId: "sess-2",
        properties: {
          templateId: "classic-macro",
          email: "should-be-stripped@example.com",
          ip: "1.2.3.4",
        },
      }),
    });
    expect(accepted.status).toBe(202);
    const json = (await accepted.json()) as {
      recorded: boolean;
      event: { properties: Record<string, unknown> };
    };
    expect(json.recorded).toBe(true);
    expect(json.event.properties.templateId).toBe("classic-macro");
    expect(json.event.properties.email).toBeUndefined();
    expect(json.event.properties.ip).toBeUndefined();
  });
});
