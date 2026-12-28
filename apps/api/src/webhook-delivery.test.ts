import { describe, expect, it, vi } from "vitest";
import { verifyWebhookSignature } from "./lib/webhooks";
import {
  InMemoryWebhookStore,
  WEBHOOK_DELIVERY_ID_HEADER,
  WEBHOOK_EVENT_HEADER,
  WEBHOOK_EVENTS,
  WEBHOOK_SIGNATURE_HEADER,
  type WebhookFetchImpl,
} from "./lib/webhook-delivery";

describe("InMemoryWebhookStore (PRJ-4825, PRJ-4826)", () => {
  it("exposes supported webhook events", () => {
    expect(WEBHOOK_EVENTS).toEqual([
      "meme.created",
      "meme.rendered",
      "meme.published",
    ]);
  });

  it("rejects SSRF-unsafe URLs, invalid events, and empty secrets on subscribe", () => {
    const store = new InMemoryWebhookStore();

    const unsafeUrls = [
      "http://hooks.example.com/webhook",
      "https://localhost/webhook",
      "https://127.0.0.1/webhook",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/webhook",
      "https://192.168.1.1/webhook",
      "https://[::1]/webhook",
    ];

    for (const url of unsafeUrls) {
      const result = store.subscribe({
        url,
        events: ["meme.created"],
        secret: "whsec_valid",
      });
      expect(result.ok).toBe(false);
    }

    const emptyEvents = store.subscribe({
      url: "https://hooks.example.com/webhook",
      events: [],
      secret: "whsec_valid",
    });
    expect(emptyEvents.ok).toBe(false);
    if (!emptyEvents.ok) {
      expect(emptyEvents.error).toBe("invalid_events");
    }

    const unknownEvent = store.subscribe({
      url: "https://hooks.example.com/webhook",
      events: ["meme.deleted"],
      secret: "whsec_valid",
    });
    expect(unknownEvent.ok).toBe(false);
    if (!unknownEvent.ok) {
      expect(unknownEvent.error).toBe("invalid_events");
    }

    const emptySecret = store.subscribe({
      url: "https://hooks.example.com/webhook",
      events: ["meme.created"],
      secret: "   ",
    });
    expect(emptySecret.ok).toBe(false);
    if (!emptySecret.ok) {
      expect(emptySecret.error).toBe("invalid_secret");
    }
  });

  it("fans out enqueued events only to matching active subscribers", () => {
    const store = new InMemoryWebhookStore();

    const subCreated = store.subscribe({
      url: "https://a.example.com/hook",
      events: ["meme.created", "meme.created"],
      secret: "whsec_a",
    });
    const subPublished = store.subscribe({
      url: "https://b.example.com/hook",
      events: ["meme.published"],
      secret: "whsec_b",
    });
    const subInactive = store.subscribe({
      url: "https://c.example.com/hook",
      events: ["meme.published"],
      secret: "whsec_c",
    });

    expect(subCreated.ok).toBe(true);
    expect(subPublished.ok).toBe(true);
    expect(subInactive.ok).toBe(true);

    if (subCreated.ok) {
      expect(subCreated.subscription.events).toEqual(["meme.created"]);
    }
    if (subInactive.ok) {
      expect(store.setSubscriptionActive(subInactive.subscription.id, false)).toBe(true);
    }

    const deliveries = store.enqueueEvent(
      "meme.published",
      { slug: "doge-42" },
      1_700_000_000_000
    );

    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].url).toBe("https://b.example.com/hook");
    expect(deliveries[0].event).toBe("meme.published");
    expect(deliveries[0].status).toBe("pending");
    expect(deliveries[0].attempts).toBe(0);
  });

  it("signs webhook deliveries with HMAC-SHA256 and marks 2xx as delivered", async () => {
    const store = new InMemoryWebhookStore();
    const secret = "whsec_sign_test_123";
    const sub = store.subscribe({
      url: "https://hooks.example.com/events",
      events: ["meme.rendered"],
      secret,
    });
    expect(sub.ok).toBe(true);

    const nowMs = 1_700_000_000_000;
    const [delivery] = store.enqueueEvent("meme.rendered", { slug: "render-1" }, nowMs);

    const fetchImpl = vi.fn<WebhookFetchImpl>(async () => ({ ok: true, status: 204 }));
    const result = await store.processDelivery(delivery.id, fetchImpl, { nowMs });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.status).toBe("delivered");
    expect(result.delivery.attempts).toBe(1);
    expect(result.delivery.lastStatusCode).toBe(204);
    expect(result.delivery.deliveredAtMs).toBe(nowMs);
    expect(result.delivery.nextAttemptAtMs).toBeNull();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchImpl.mock.calls[0];
    expect(calledUrl).toBe("https://hooks.example.com/events");
    expect(init.method).toBe("POST");
    expect(init.headers[WEBHOOK_EVENT_HEADER]).toBe("meme.rendered");
    expect(init.headers[WEBHOOK_DELIVERY_ID_HEADER]).toBe(delivery.id);

    const sigHeader = init.headers[WEBHOOK_SIGNATURE_HEADER];
    expect(sigHeader).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);

    const verified = await verifyWebhookSignature({
      secret,
      header: sigHeader,
      body: init.body,
      nowSec: Math.floor(nowMs / 1000),
    });
    expect(verified).toEqual({ ok: true, timestampSec: 1_700_000_000 });
  });

  it("retries with exponential backoff and moves to DLQ after 3 failures", async () => {
    const store = new InMemoryWebhookStore();
    const sub = store.subscribe({
      url: "https://flaky.example.com/hook",
      events: ["meme.created"],
      secret: "whsec_flaky",
    });
    expect(sub.ok).toBe(true);

    const [delivery] = store.enqueueEvent("meme.created", { slug: "flaky-1" }, 10_000);
    const baseDelayMs = 1000;

    // Attempt 1 fails with HTTP 500 -> backoff 1000ms
    const fail1 = await store.processDelivery(
      delivery.id,
      async () => ({ ok: false, status: 500 }),
      { maxAttempts: 3, baseDelayMs, nowMs: 10_000 }
    );
    expect(fail1.ok).toBe(true);
    if (!fail1.ok) return;
    expect(fail1.status).toBe("pending");
    if (fail1.status === "pending") {
      expect(fail1.retryAfterMs).toBe(1000);
    }
    expect(fail1.delivery.attempts).toBe(1);
    expect(fail1.delivery.nextAttemptAtMs).toBe(11_000);
    expect(fail1.delivery.lastStatusCode).toBe(500);
    expect(fail1.delivery.lastError).toBe("HTTP 500");

    // Attempt 2 fails with network error -> backoff 2000ms
    const fail2 = await store.processDelivery(
      delivery.id,
      async () => {
        throw new Error("connection reset");
      },
      { maxAttempts: 3, baseDelayMs, nowMs: 11_000 }
    );
    expect(fail2.ok).toBe(true);
    if (!fail2.ok) return;
    expect(fail2.status).toBe("pending");
    if (fail2.status === "pending") {
      expect(fail2.retryAfterMs).toBe(2000);
    }
    expect(fail2.delivery.attempts).toBe(2);
    expect(fail2.delivery.nextAttemptAtMs).toBe(13_000);
    expect(fail2.delivery.lastStatusCode).toBeNull();
    expect(fail2.delivery.lastError).toBe("connection reset");

    // Attempt 3 fails with HTTP 503 -> transitions to DLQ
    const fail3 = await store.processDelivery(
      delivery.id,
      async () => ({ ok: false, status: 503 }),
      { maxAttempts: 3, baseDelayMs, nowMs: 13_000 }
    );
    expect(fail3.ok).toBe(true);
    if (!fail3.ok) return;
    expect(fail3.status).toBe("dlq");
    expect(fail3.delivery.attempts).toBe(3);
    expect(fail3.delivery.nextAttemptAtMs).toBeNull();
    expect(fail3.delivery.deadLetteredAtMs).toBe(13_000);
    expect(store.listDeadLetters()).toHaveLength(1);
  });

  it("replays a DLQ item by resetting status to pending and attempts to 0", async () => {
    const store = new InMemoryWebhookStore();
    store.subscribe({
      url: "https://recover.example.com/hook",
      events: ["meme.published"],
      secret: "whsec_recover",
    });

    const [delivery] = store.enqueueEvent("meme.published", { slug: "rec-1" }, 1_000);

    // Reject replay while still pending
    const earlyReplay = store.replayDeadLetter(delivery.id);
    expect(earlyReplay.ok).toBe(false);
    if (!earlyReplay.ok) {
      expect(earlyReplay.error).toBe("not_dead_letter");
    }

    // Drive to DLQ
    for (let i = 0; i < 3; i++) {
      await store.processDelivery(
        delivery.id,
        async () => ({ ok: false, status: 502 }),
        { maxAttempts: 3, baseDelayMs: 500, nowMs: 2_000 + i * 1_000 }
      );
    }
    expect(store.getDelivery(delivery.id)?.status).toBe("dlq");

    // Replay resets back to pending with attempts = 0
    const replayed = store.replayDeadLetter(delivery.id, 9_000);
    expect(replayed.ok).toBe(true);
    if (!replayed.ok) return;
    expect(replayed.delivery.status).toBe("pending");
    expect(replayed.delivery.attempts).toBe(0);
    expect(replayed.delivery.nextAttemptAtMs).toBe(9_000);
    expect(replayed.delivery.lastError).toBeNull();
    expect(replayed.delivery.deadLetteredAtMs).toBeNull();
    expect(store.listDeadLetters()).toHaveLength(0);

    // Subsequent delivery succeeds
    const delivered = await store.processDelivery(
      delivery.id,
      async () => ({ ok: true, status: 200 }),
      { maxAttempts: 3, nowMs: 9_500 }
    );
    expect(delivered.ok).toBe(true);
    if (!delivered.ok) return;
    expect(delivered.status).toBe("delivered");
    expect(delivered.delivery.attempts).toBe(1);
  });
});
