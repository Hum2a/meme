/**
 * In-memory webhook subscriptions, event fan-out, HMAC-signed delivery with
 * exponential backoff retries, and dead-letter queue (DLQ) replay.
 *
 * Covers:
 * - PRJ-4825: Webhook subscription management & signed event delivery
 * - PRJ-4826: Exponential backoff retries, DLQ transition, and replay
 */

import { signWebhookPayload, validateWebhookTargetUrl } from "./webhooks";

export const WEBHOOK_EVENTS = [
  "meme.created",
  "meme.rendered",
  "meme.published",
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export type WebhookDeliveryStatus = "pending" | "delivered" | "dlq";

export const WEBHOOK_SIGNATURE_HEADER = "X-Webhook-Signature";
export const WEBHOOK_EVENT_HEADER = "X-Webhook-Event";
export const WEBHOOK_DELIVERY_ID_HEADER = "X-Webhook-Delivery-Id";

const ALLOWED_EVENTS_SET = new Set<string>(WEBHOOK_EVENTS);
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 1000;

export interface WebhookSubscription {
  id: string;
  url: string;
  events: WebhookEvent[];
  secret: string;
  active: boolean;
  createdAtMs: number;
}

export interface SubscribeWebhookInput {
  url: string;
  events: readonly string[];
  secret: string;
  nowMs?: number;
}

export type SubscribeWebhookResult =
  | { ok: true; subscription: WebhookSubscription }
  | { ok: false; error: string; message: string };

export interface WebhookDeliveryRecord {
  id: string;
  subscriptionId: string;
  url: string;
  event: WebhookEvent;
  payload: unknown;
  body: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  nextAttemptAtMs: number | null;
  lastAttemptAtMs: number | null;
  lastStatusCode: number | null;
  lastError: string | null;
  deliveredAtMs: number | null;
  deadLetteredAtMs: number | null;
  createdAtMs: number;
}

export interface ProcessDeliveryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  nowMs?: number;
}

export type ProcessDeliveryResult =
  | {
      ok: true;
      status: "delivered";
      delivery: WebhookDeliveryRecord;
    }
  | {
      ok: true;
      status: "pending";
      retryAfterMs: number;
      delivery: WebhookDeliveryRecord;
    }
  | {
      ok: true;
      status: "dlq";
      delivery: WebhookDeliveryRecord;
    }
  | {
      ok: false;
      error: "not_found" | "subscription_not_found" | "invalid_state";
      message: string;
    };

export type ReplayDeadLetterResult =
  | { ok: true; delivery: WebhookDeliveryRecord }
  | { ok: false; error: "not_found" | "not_dead_letter"; message: string };

export type WebhookFetchImpl = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
  }
) => Promise<{ ok: boolean; status: number }>;

export interface ListDeliveriesFilter {
  status?: WebhookDeliveryStatus;
  subscriptionId?: string;
  event?: WebhookEvent;
}

function cloneSubscription(sub: WebhookSubscription): WebhookSubscription {
  return {
    ...sub,
    events: [...sub.events],
  };
}

function cloneDelivery(record: WebhookDeliveryRecord): WebhookDeliveryRecord {
  return { ...record };
}

export class InMemoryWebhookStore {
  private readonly subscriptions = new Map<string, WebhookSubscription>();
  private readonly deliveries = new Map<string, WebhookDeliveryRecord>();
  private subSeq = 0;
  private deliverySeq = 0;

  subscribe(input: SubscribeWebhookInput): SubscribeWebhookResult {
    const urlCheck = validateWebhookTargetUrl(input.url);
    if (!urlCheck.ok) {
      return {
        ok: false,
        error: urlCheck.error,
        message: urlCheck.message,
      };
    }

    if (!Array.isArray(input.events) || input.events.length === 0) {
      return {
        ok: false,
        error: "invalid_events",
        message: "Webhook subscription must specify at least one event.",
      };
    }

    const dedupedEvents: WebhookEvent[] = [];
    const seen = new Set<WebhookEvent>();
    for (const rawEvent of input.events) {
      if (typeof rawEvent !== "string" || !ALLOWED_EVENTS_SET.has(rawEvent)) {
        return {
          ok: false,
          error: "invalid_events",
          message: `Unsupported webhook event: ${String(rawEvent)}.`,
        };
      }
      const event = rawEvent as WebhookEvent;
      if (!seen.has(event)) {
        seen.add(event);
        dedupedEvents.push(event);
      }
    }

    const secret = typeof input.secret === "string" ? input.secret.trim() : "";
    if (!secret) {
      return {
        ok: false,
        error: "invalid_secret",
        message: "Webhook signing secret must be a non-empty string.",
      };
    }

    this.subSeq += 1;
    const subscription: WebhookSubscription = {
      id: `whsub_${this.subSeq}`,
      url: urlCheck.url,
      events: dedupedEvents,
      secret,
      active: true,
      createdAtMs: input.nowMs ?? Date.now(),
    };

    this.subscriptions.set(subscription.id, subscription);
    return { ok: true, subscription: cloneSubscription(subscription) };
  }

  getSubscription(subscriptionId: string): WebhookSubscription | undefined {
    const sub = this.subscriptions.get(subscriptionId);
    return sub ? cloneSubscription(sub) : undefined;
  }

  listSubscriptions(): WebhookSubscription[] {
    return Array.from(this.subscriptions.values(), cloneSubscription);
  }

  setSubscriptionActive(subscriptionId: string, active: boolean): boolean {
    const sub = this.subscriptions.get(subscriptionId);
    if (!sub) return false;
    sub.active = active;
    return true;
  }

  enqueueEvent(
    event: WebhookEvent,
    payload: unknown,
    nowMs = Date.now()
  ): WebhookDeliveryRecord[] {
    const created: WebhookDeliveryRecord[] = [];

    for (const sub of this.subscriptions.values()) {
      if (!sub.active || !sub.events.includes(event)) {
        continue;
      }

      this.deliverySeq += 1;
      const id = `whdel_${this.deliverySeq}`;
      const body = JSON.stringify({
        id,
        event,
        createdAtMs: nowMs,
        payload,
      });

      const record: WebhookDeliveryRecord = {
        id,
        subscriptionId: sub.id,
        url: sub.url,
        event,
        payload,
        body,
        status: "pending",
        attempts: 0,
        nextAttemptAtMs: nowMs,
        lastAttemptAtMs: null,
        lastStatusCode: null,
        lastError: null,
        deliveredAtMs: null,
        deadLetteredAtMs: null,
        createdAtMs: nowMs,
      };

      this.deliveries.set(id, record);
      created.push(cloneDelivery(record));
    }

    return created;
  }

  getDelivery(deliveryId: string): WebhookDeliveryRecord | undefined {
    const record = this.deliveries.get(deliveryId);
    return record ? cloneDelivery(record) : undefined;
  }

  listDeliveries(filter: ListDeliveriesFilter = {}): WebhookDeliveryRecord[] {
    const results: WebhookDeliveryRecord[] = [];
    for (const record of this.deliveries.values()) {
      if (filter.status && record.status !== filter.status) continue;
      if (filter.subscriptionId && record.subscriptionId !== filter.subscriptionId) {
        continue;
      }
      if (filter.event && record.event !== filter.event) continue;
      results.push(cloneDelivery(record));
    }
    return results;
  }

  listDeadLetters(): WebhookDeliveryRecord[] {
    return this.listDeliveries({ status: "dlq" });
  }

  async processDelivery(
    deliveryId: string,
    fetchImpl: WebhookFetchImpl,
    options: ProcessDeliveryOptions = {}
  ): Promise<ProcessDeliveryResult> {
    const record = this.deliveries.get(deliveryId);
    if (!record) {
      return {
        ok: false,
        error: "not_found",
        message: `Webhook delivery ${deliveryId} was not found.`,
      };
    }

    if (record.status !== "pending") {
      return {
        ok: false,
        error: "invalid_state",
        message: `Webhook delivery ${deliveryId} is in status "${record.status}" and cannot be processed.`,
      };
    }

    const sub = this.subscriptions.get(record.subscriptionId);
    if (!sub) {
      return {
        ok: false,
        error: "subscription_not_found",
        message: `Webhook subscription ${record.subscriptionId} was not found.`,
      };
    }

    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    const nowMs = options.nowMs ?? Date.now();
    const timestampSec = Math.floor(nowMs / 1000);

    const signature = await signWebhookPayload(sub.secret, timestampSec, record.body);

    record.attempts += 1;
    record.lastAttemptAtMs = nowMs;

    let statusCode: number | null = null;
    let errorMessage: string | null = null;

    try {
      const response = await fetchImpl(record.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [WEBHOOK_SIGNATURE_HEADER]: signature,
          [WEBHOOK_EVENT_HEADER]: record.event,
          [WEBHOOK_DELIVERY_ID_HEADER]: record.id,
        },
        body: record.body,
      });

      statusCode = response.status;
      if (response.ok && response.status >= 200 && response.status < 300) {
        record.status = "delivered";
        record.lastStatusCode = response.status;
        record.lastError = null;
        record.nextAttemptAtMs = null;
        record.deliveredAtMs = nowMs;
        return {
          ok: true,
          status: "delivered",
          delivery: cloneDelivery(record),
        };
      }

      errorMessage = `HTTP ${response.status}`;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    record.lastStatusCode = statusCode;
    record.lastError = errorMessage;

    if (record.attempts >= maxAttempts) {
      record.status = "dlq";
      record.nextAttemptAtMs = null;
      record.deadLetteredAtMs = nowMs;
      return {
        ok: true,
        status: "dlq",
        delivery: cloneDelivery(record),
      };
    }

    const retryAfterMs = baseDelayMs * 2 ** (record.attempts - 1);
    record.status = "pending";
    record.nextAttemptAtMs = nowMs + retryAfterMs;
    return {
      ok: true,
      status: "pending",
      retryAfterMs,
      delivery: cloneDelivery(record),
    };
  }

  replayDeadLetter(
    deliveryId: string,
    nowMs = Date.now()
  ): ReplayDeadLetterResult {
    const record = this.deliveries.get(deliveryId);
    if (!record) {
      return {
        ok: false,
        error: "not_found",
        message: `Webhook delivery ${deliveryId} was not found.`,
      };
    }

    if (record.status !== "dlq") {
      return {
        ok: false,
        error: "not_dead_letter",
        message: `Webhook delivery ${deliveryId} is in status "${record.status}", expected "dlq".`,
      };
    }

    record.status = "pending";
    record.attempts = 0;
    record.nextAttemptAtMs = nowMs;
    record.lastAttemptAtMs = null;
    record.lastStatusCode = null;
    record.lastError = null;
    record.deliveredAtMs = null;
    record.deadLetteredAtMs = null;

    return {
      ok: true,
      delivery: cloneDelivery(record),
    };
  }
}
