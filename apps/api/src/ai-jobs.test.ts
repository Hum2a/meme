import { describe, expect, it } from "vitest";
import {
  InMemoryAiJobQueue,
  computePromptCacheKey,
  runWithFallbackChain,
} from "./lib/ai-jobs";

describe("computePromptCacheKey", () => {
  it("normalizes whitespace and case into identical deterministic keys", () => {
    const k1 = computePromptCacheKey({
      kind: "Caption",
      prompt: "  Make a   meme about   deploying on Friday\n",
      templateId: " Drake ",
    });
    const k2 = computePromptCacheKey({
      kind: "caption",
      prompt: "make a meme about deploying on friday",
      templateId: "drake",
    });

    expect(k1).toBe(k2);
    expect(k1).toMatch(/^ai:caption:drake:[0-9a-f]{16}$/);
  });

  it("distinguishes different kinds, templates, and prompts", () => {
    const base = computePromptCacheKey({
      kind: "caption",
      prompt: "ship it on friday",
      templateId: "drake",
    });
    const diffKind = computePromptCacheKey({
      kind: "alt_text",
      prompt: "ship it on friday",
      templateId: "drake",
    });
    const diffTemplate = computePromptCacheKey({
      kind: "caption",
      prompt: "ship it on friday",
      templateId: "distracted-bf",
    });
    const diffPrompt = computePromptCacheKey({
      kind: "caption",
      prompt: "ship it on monday",
      templateId: "drake",
    });

    expect(base).not.toBe(diffKind);
    expect(base).not.toBe(diffTemplate);
    expect(base).not.toBe(diffPrompt);
  });
});

describe("InMemoryAiJobQueue", () => {
  it("orders dequeueNext by lane priority (interactive > agent > batch) then FIFO", () => {
    const queue = new InMemoryAiJobQueue<string>();

    queue.enqueue({ kind: "caption", prompt: "batch-1", lane: "batch" });
    queue.enqueue({ kind: "caption", prompt: "agent-1", lane: "agent" });
    queue.enqueue({ kind: "caption", prompt: "interactive-1", lane: "interactive" });
    queue.enqueue({ kind: "caption", prompt: "batch-2", lane: "batch" });
    queue.enqueue({ kind: "caption", prompt: "interactive-2", lane: "interactive" });
    queue.enqueue({ kind: "caption", prompt: "agent-2", lane: "agent" });

    expect(queue.size()).toBe(6);

    const order: string[] = [];
    let job = queue.dequeueNext();
    while (job) {
      order.push(job.prompt);
      job = queue.dequeueNext();
    }

    expect(order).toEqual([
      "interactive-1",
      "interactive-2",
      "agent-1",
      "agent-2",
      "batch-1",
      "batch-2",
    ]);
    expect(queue.dequeueNext()).toBeNull();
  });

  it("returns cached result immediately on duplicate prompt key (deduped: true)", () => {
    const queue = new InMemoryAiJobQueue<{ caption: string }>();

    const first = queue.enqueue({
      kind: "caption",
      prompt: "  Funny   cat meme  ",
      templateId: "cat-1",
      lane: "interactive",
    });
    expect(first.ok).toBe(true);
    if (!first.ok || first.deduped) throw new Error("Expected first enqueue to queue a job");

    queue.completeJob(first.job.id, { caption: "When the build passes on the first try" });

    const duplicate = queue.enqueue({
      kind: "CAPTION",
      prompt: "funny cat meme",
      templateId: "CAT-1",
      lane: "batch",
    });

    expect(duplicate.ok).toBe(true);
    if (!duplicate.ok) throw new Error("Expected deduped hit");
    expect(duplicate.deduped).toBe(true);
    if (!duplicate.deduped) return;
    expect(duplicate.cacheKey).toBe(first.cacheKey);
    expect(duplicate.result).toEqual({
      caption: "When the build passes on the first try",
    });
    // Still only the original job in the queue (not duplicated)
    expect(queue.size()).toBe(1);
  });

  it("blocks paid jobs when approvalConfirmed is falsy with approval_required", () => {
    const queue = new InMemoryAiJobQueue<string>();

    const blocked = queue.enqueue({
      kind: "image_gen",
      prompt: "dramatic cyberpunk raccoon",
      lane: "interactive",
      costUsd: 0.04,
      approvalConfirmed: false,
    });

    expect(blocked.ok).toBe(false);
    if (blocked.ok) throw new Error("Expected approval_required");
    expect(blocked.error).toBe("approval_required");
    expect(blocked.estimatedCostUsd).toBe(0.04);
    expect(queue.size()).toBe(0);

    const allowed = queue.enqueue({
      kind: "image_gen",
      prompt: "dramatic cyberpunk raccoon",
      lane: "interactive",
      costUsd: 0.04,
      approvalConfirmed: true,
    });

    expect(allowed.ok).toBe(true);
    if (!allowed.ok || allowed.deduped) throw new Error("Expected queued paid job");
    expect(allowed.job.costUsd).toBe(0.04);
    expect(queue.size()).toBe(1);
  });
});

describe("runWithFallbackChain", () => {
  it("fails over across providers and returns the first success with attempted list", async () => {
    const result = await runWithFallbackChain(
      ["primary-llm", "secondary-llm", "tertiary-llm"],
      async (provider) => {
        if (provider === "primary-llm") {
          throw new Error("rate_limited");
        }
        return `generated-by:${provider}`;
      }
    );

    expect(result.ok).toBe(true);
    expect(result.degraded).toBe(false);
    expect(result.providerUsed).toBe("secondary-llm");
    expect(result.attempted).toEqual(["primary-llm", "secondary-llm"]);
    expect(result.errors).toEqual([
      { provider: "primary-llm", message: "rate_limited" },
    ]);
    expect(result.value).toBe("generated-by:secondary-llm");
  });

  it("degrades cleanly to deterministic fallback when all providers fail", async () => {
    const result = await runWithFallbackChain(
      ["provider-a", "provider-b"],
      async (provider) => {
        throw new Error(`${provider}_down`);
      },
      {
        deterministicFallback: (attempted) =>
          `fallback-template(${attempted.length})`,
      }
    );

    expect(result.ok).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.providerUsed).toBe("deterministic-fallback");
    expect(result.attempted).toEqual(["provider-a", "provider-b"]);
    expect(result.errors).toEqual([
      { provider: "provider-a", message: "provider-a_down" },
      { provider: "provider-b", message: "provider-b_down" },
    ]);
    expect(result.value).toBe("fallback-template(2)");
  });

  it("returns null value with degraded: true when no deterministicFallback is provided", async () => {
    const result = await runWithFallbackChain([], async (provider) => provider);

    expect(result.ok).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.providerUsed).toBe("deterministic-fallback");
    expect(result.attempted).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.value).toBeNull();
  });
});
