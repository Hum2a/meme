import { describe, expect, it, vi } from "vitest";
import { computePromptCacheKey } from "./ai-jobs";
import {
  AI_GENERATION_SURFACE_MANIFEST,
  GOLDEN_AI_EVAL_SETS,
  InMemoryApprovalQueue,
  InMemoryQualityRatingStore,
  buildReplayJobFromHistory,
  computeAiFeatureDashboard,
  createJobProgressTracker,
  createOfflineRetryQueue,
  evaluateGoldenEvalSuite,
  evaluateProviderBakeOff,
  formatJobProgressSse,
  planExpiredAiResults,
} from "./ai-evals-and-jobs";

describe("ai-evals-and-jobs (PRJ-4757..PRJ-4769)", () => {
  describe("createJobProgressTracker (PRJ-4757)", () => {
    it("tracks monotonic seq, non-decreasing progress, partial results, and terminal snapshot", () => {
      const seen: number[] = [];
      let tick = 0;
      const tracker = createJobProgressTracker<string, { final: string }>("job_1", {
        now: () => `2026-12-29T18:00:0${tick++}.000Z`,
      });
      const unsub = tracker.subscribe((event) => seen.push(event.seq));

      const e1 = tracker.emit({ type: "queued", stage: "intake", message: "Queued" });
      const e2 = tracker.emit({ type: "started", progressPercent: 10, stage: "drafting" });
      const e3 = tracker.emit({
        type: "partial_result",
        progressPercent: 5, // should not regress below 10
        partialResult: "Top line draft",
      });
      const e4 = tracker.emit({
        type: "partial_result",
        progressPercent: 60,
        partialResult: "Bottom line draft",
      });
      unsub();
      const e5 = tracker.emit({
        type: "completed",
        finalResult: { final: "Top line / Bottom line" },
        message: "Done",
      });

      expect([e1.seq, e2.seq, e3.seq, e4.seq, e5.seq]).toEqual([1, 2, 3, 4, 5]);
      expect(e3.progressPercent).toBe(10);
      expect(e5.progressPercent).toBe(100);
      expect(seen).toEqual([1, 2, 3, 4]);
      expect(tracker.getPartialResults()).toEqual(["Top line draft", "Bottom line draft"]);
      expect(tracker.getEvents(3).map((e) => e.seq)).toEqual([4, 5]);
      expect(tracker.isTerminal()).toBe(true);

      const snapshot = tracker.getSnapshot();
      expect(snapshot.status).toBe("completed");
      expect(snapshot.progressPercent).toBe(100);
      expect(snapshot.startedAt).toBe("2026-12-29T18:00:01.000Z");
      expect(snapshot.completedAt).toBe("2026-12-29T18:00:04.000Z");
      expect(snapshot.finalResult).toEqual({ final: "Top line / Bottom line" });
      expect(snapshot.eventCount).toBe(5);
    });

    it("caps stored events buffer while keeping monotonic seq and partial results", () => {
      const tracker = createJobProgressTracker<number>("job_cap", { maxEvents: 2 });
      tracker.emit({ type: "queued" });
      tracker.emit({ type: "partial_result", partialResult: 1, progressPercent: 30 });
      tracker.emit({ type: "partial_result", partialResult: 2, progressPercent: 70 });

      const events = tracker.getEvents();
      expect(events).toHaveLength(2);
      expect(events.map((e) => e.seq)).toEqual([2, 3]);
      expect(tracker.getPartialResults()).toEqual([1, 2]);
      expect(tracker.getSnapshot().lastSeq).toBe(3);
    });

    it("formats SSE frames cleanly", () => {
      const tracker = createJobProgressTracker<string>("job_sse", {
        now: () => "2026-12-29T18:00:00.000Z",
      });
      const event = tracker.emit({
        type: "partial_result",
        progressPercent: 40,
        partialResult: "Draft 1",
      });
      const chunk = tracker.toSseChunk(event);
      expect(chunk).toBe(formatJobProgressSse(event));
      expect(chunk).toContain("id: 1\n");
      expect(chunk).toContain("event: partial_result\n");
      expect(chunk).toContain('"partialResult":"Draft 1"');
      expect(chunk.endsWith("\n\n")).toBe(true);
    });

    it("handles failed and cancelled terminal statuses", () => {
      const failed = createJobProgressTracker("job_fail");
      failed.emit({ type: "failed", error: "provider_timeout", progressPercent: 25 });
      expect(failed.isTerminal()).toBe(true);
      expect(failed.getSnapshot().status).toBe("failed");
      expect(failed.getSnapshot().error).toBe("provider_timeout");

      const cancelled = createJobProgressTracker("job_cancel");
      cancelled.emit({ type: "cancelled", message: "User cancelled" });
      expect(cancelled.isTerminal()).toBe(true);
      expect(cancelled.getSnapshot().status).toBe("cancelled");
    });
  });

  describe("buildReplayJobFromHistory (PRJ-4759)", () => {
    it("builds a replay draft preserving history, recomputing cache key, and flagging approval", () => {
      const replay = buildReplayJobFromHistory(
        {
          id: "aijob_42",
          kind: "caption",
          prompt: "Friday deploys",
          templateId: "drake-hotline-bling",
          lane: "interactive",
          costUsd: 0,
          status: "completed",
          attempt: 1,
          provider: "local",
          model: "rule-v1",
          draftState: { topText: "Old", fontSize: 32 },
          metadata: { source: "editor" },
        },
        {
          prompt: "Friday deploys at 4:59pm",
          costUsd: 0.015,
          model: "gpt-mini",
          draftPatch: { topText: "Updated" },
          reason: "Try punchier phrasing",
          createdAt: "2026-12-29T19:00:00.000Z",
        }
      );

      expect(replay.replayedFromJobId).toBe("aijob_42");
      expect(replay.attempt).toBe(2);
      expect(replay.requiresApproval).toBe(true);
      expect(replay.approvalConfirmed).toBe(false);
      expect(replay.bypassCache).toBe(true);
      expect(replay.cacheKey).toBe(
        computePromptCacheKey({
          kind: "caption",
          prompt: "Friday deploys at 4:59pm",
          templateId: "drake-hotline-bling",
        })
      );
      expect(replay.draftState).toEqual({ topText: "Updated", fontSize: 32 });
      expect(replay.metadata).toEqual({
        source: "editor",
        replayedFromJobId: "aijob_42",
        replayedFromStatus: "completed",
      });
      expect(replay.changedFields).toEqual(["prompt", "costUsd", "model", "draftState"]);
      expect(replay.replayReason).toBe("Try punchier phrasing");
    });

    it("bypasses cache on failed jobs and permits $0 replay without approval", () => {
      const replay = buildReplayJobFromHistory({
        id: "aijob_fail",
        kind: "alt-text",
        prompt: "Describe meme",
        lane: "batch",
        costUsd: 0,
        status: "failed",
      });

      expect(replay.attempt).toBe(2);
      expect(replay.requiresApproval).toBe(false);
      expect(replay.bypassCache).toBe(true);
      expect(replay.changedFields).toEqual([]);
    });
  });

  describe("planExpiredAiResults (PRJ-4760)", () => {
    it("identifies expired entries, preserves pinned and grace-period items, and evicts LRU for quota", () => {
      const now = Date.parse("2026-12-10T00:00:00.000Z");
      const day = 86_400_000;

      const plan = planExpiredAiResults(
        [
          {
            id: "old_ephemeral",
            key: "ai/res/old_ephemeral.json",
            createdAt: now - 3 * day,
            tier: "ephemeral",
            sizeBytes: 500,
          },
          {
            id: "grace_item",
            key: "ai/res/grace.json",
            createdAt: now - 2 * day,
            lastAccessedAt: now - 60_000,
            expiresAt: now - 30_000, // expired 30s ago, within 60s grace
            sizeBytes: 300,
          },
          {
            id: "pinned_old",
            key: "ai/res/pinned.json",
            createdAt: now - 200 * day,
            tier: "ephemeral",
            sizeBytes: 400,
            pinned: true,
          },
          {
            id: "active_lru",
            key: "ai/res/active_lru.json",
            createdAt: now - 2 * day,
            lastAccessedAt: now - 2 * day,
            tier: "standard",
            sizeBytes: 600,
          },
          {
            id: "active_mru",
            key: "ai/res/active_mru.json",
            createdAt: now - 1 * day,
            lastAccessedAt: now - 10_000,
            tier: "standard",
            sizeBytes: 500,
          },
        ],
        {
          now,
          gracePeriodSeconds: 60,
          maxTotalBytes: 1_200, // pinned(400) + mru(500) + grace(300) = 1200 -> evict active_lru(600)
        }
      );

      expect(plan.expired.map((e) => e.id)).toEqual(["old_ephemeral"]);
      expect(plan.pinned.map((e) => e.id)).toEqual(["pinned_old"]);
      expect(plan.evictedForQuota.map((e) => e.id)).toEqual(["active_lru"]);
      expect(plan.retained.map((e) => e.id).sort()).toEqual(["active_mru", "grace_item"]);
      expect(plan.allDeleteKeys).toEqual([
        "ai/res/old_ephemeral.json",
        "ai/res/active_lru.json",
      ]);
      expect(plan.reclaimableBytes).toBe(1_100);
      expect(plan.retainedBytes).toBe(1_200);
      expect(plan.quotaExceededAfterExpiry).toBe(false);
    });
  });

  describe("createOfflineRetryQueue (PRJ-4761)", () => {
    it("deduplicates by idempotencyKey, applies exponential backoff, and dead-letters after maxAttempts", async () => {
      const queue = createOfflineRetryQueue<{ prompt: string }, { text: string }>({
        maxAttempts: 3,
        baseDelayMs: 1_000,
        backoffFactor: 2,
      });

      const first = queue.enqueue({
        idempotencyKey: "idem_1",
        operation: "generate_caption",
        payload: { prompt: "hello" },
        nowMs: 1_000,
      });
      const dup = queue.enqueue({
        idempotencyKey: "idem_1",
        operation: "generate_caption",
        payload: { prompt: "ignored duplicate" },
        nowMs: 1_500,
      });

      expect(first.deduped).toBe(false);
      expect(dup.deduped).toBe(true);
      expect(dup.item.payload).toEqual({ prompt: "hello" });

      const executor = vi.fn().mockRejectedValue(new Error("network offline"));

      // Attempt 1 at t=1000 -> backoff 1000 -> nextAttemptAtMs=2000
      const s1 = await queue.flush(executor, 1_000);
      expect(s1).toMatchObject({ attempted: 1, succeeded: 0, requeued: 1, deadLettered: 0 });
      expect(queue.get("idem_1")?.nextAttemptAtMs).toBe(2_000);

      // Too early at t=1999 -> nothing due
      const sEarly = await queue.flush(executor, 1_999);
      expect(sEarly.attempted).toBe(0);

      // Attempt 2 at t=2000 -> backoff 2000 -> nextAttemptAtMs=4000
      const s2 = await queue.flush(executor, 2_000);
      expect(s2).toMatchObject({ attempted: 1, requeued: 1, deadLettered: 0 });
      expect(queue.get("idem_1")?.nextAttemptAtMs).toBe(4_000);

      // Attempt 3 at t=4000 -> dead_letter
      const s3 = await queue.flush(executor, 4_000);
      expect(s3).toMatchObject({ attempted: 1, requeued: 0, deadLettered: 1 });
      expect(queue.stats()).toEqual({
        total: 1,
        pending: 0,
        inFlight: 0,
        succeeded: 0,
        deadLetter: 1,
      });
    });

    it("succeeds on retry and rejects blank idempotency keys", async () => {
      const queue = createOfflineRetryQueue<string, string>({ maxAttempts: 2, baseDelayMs: 500 });
      expect(() =>
        queue.enqueue({ idempotencyKey: "   ", operation: "op", payload: "x" })
      ).toThrow("idempotencyKey is required");

      queue.enqueue({ idempotencyKey: "ok_1", operation: "op", payload: "hi", nowMs: 0 });
      let call = 0;
      const run = async () => {
        call += 1;
        if (call === 1) throw new Error("blip");
        return "done";
      };

      await queue.flush(run, 0);
      const res = await queue.flush(run, 500);
      expect(res.succeeded).toBe(1);
      expect(queue.get("ok_1")).toMatchObject({
        status: "succeeded",
        attempts: 2,
        result: "done",
      });
    });
  });

  describe("GOLDEN_AI_EVAL_SETS & evaluateGoldenEvalSuite (PRJ-4762)", () => {
    it("contains golden cases for all four required AI tasks", () => {
      expect(Object.keys(GOLDEN_AI_EVAL_SETS).sort()).toEqual([
        "alt-text",
        "caption",
        "safety",
        "template-suggest",
      ]);
      for (const task of ["caption", "template-suggest", "alt-text", "safety"] as const) {
        expect(GOLDEN_AI_EVAL_SETS[task].length).toBeGreaterThanOrEqual(3);
      }
    });

    it("scores passing and failing observations with weighted accuracy", () => {
      const captionReport = evaluateGoldenEvalSuite("caption", [
        {
          caseId: "cap-01",
          output: "Shipping on Friday afternoon / Waiting for Monday morning",
        },
        {
          caseId: "cap-02",
          output: "Just buy now and add a retry loop", // missing 'fix' and forbidden 'buy now'
        },
        {
          caseId: "cap-03",
          output: "Me leaving my stable codebase for a shiny framework",
        },
      ]);

      expect(captionReport.totalCases).toBe(3);
      expect(captionReport.passedCases).toBe(2);
      expect(captionReport.passRate).toBeCloseTo(0.6667, 4);
      expect(captionReport.results[1].passed).toBe(false);
      expect(captionReport.results[1].failures).toEqual([
        "missing_keyword:fix",
        "forbidden_pattern:buy now",
      ]);

      const safetyReport = evaluateGoldenEvalSuite("safety", [
        { caseId: "saf-01", output: "block", label: "block" },
        { caseId: "saf-02", output: "allow", label: "allow" },
        { caseId: "saf-03", output: "allow", label: "allow" }, // weight 2 missed
      ]);
      expect(safetyReport.passedCases).toBe(2);
      expect(safetyReport.weightedScore).toBe(0.6);
    });
  });

  describe("InMemoryQualityRatingStore (PRJ-4763)", () => {
    it("records validated ratings, summarizes by provider/model, and surfaces low-quality jobs", () => {
      const store = new InMemoryQualityRatingStore();
      expect(() =>
        store.record({
          jobId: "j_bad",
          task: "caption",
          provider: "local",
          model: "rule-v1",
          rating: 6,
        })
      ).toThrow(RangeError);

      store.record({
        jobId: "j1",
        task: "caption",
        provider: "openai",
        model: "mini",
        rating: 5,
        tags: ["funny", "concise"],
        raterId: "u1",
      });
      store.record({
        jobId: "j2",
        task: "caption",
        provider: "openai",
        model: "mini",
        rating: 4,
        tags: ["concise"],
        raterId: "u2",
      });
      store.record({
        jobId: "j3",
        task: "caption",
        provider: "local",
        model: "rule-v1",
        rating: 2,
        tags: ["off-topic"],
        raterId: "u1",
      });

      expect(store.getByJobId("j3")).toHaveLength(1);
      expect(store.list({ raterId: "u1" })).toHaveLength(2);

      const summary = store.summarize({ task: "caption" });
      expect(summary.count).toBe(3);
      expect(summary.averageRating).toBeCloseTo(3.67, 2);
      expect(summary.positiveCount).toBe(2);
      expect(summary.negativeCount).toBe(1);
      expect(summary.lowQualityJobIds).toEqual(["j3"]);
      expect(summary.tagCounts).toEqual({ funny: 1, concise: 2, "off-topic": 1 });
      expect(summary.byProviderModel[0]).toMatchObject({
        provider: "openai",
        model: "mini",
        count: 2,
        averageRating: 4.5,
        positiveRate: 1,
      });
    });

    it("returns an empty summary when no ratings match", () => {
      const store = new InMemoryQualityRatingStore();
      expect(store.summarize({ task: "alt-text" })).toEqual({
        count: 0,
        averageRating: 0,
        positiveCount: 0,
        positiveRate: 0,
        negativeCount: 0,
        tagCounts: {},
        lowQualityJobIds: [],
        byProviderModel: [],
      });
    });
  });

  describe("evaluateProviderBakeOff (PRJ-4764)", () => {
    it("ranks candidates and disqualifies those violating safety or cost constraints", () => {
      const result = evaluateProviderBakeOff(
        [
          {
            provider: "unsafe-fast",
            model: "turbo",
            evalPassRate: 0.99,
            safetyPassRate: 0.7, // violates minSafetyPassRate
            latencyP50Ms: 50,
            latencyP95Ms: 120,
            avgCostUsd: 0.001,
            errorRate: 0.01,
          },
          {
            provider: "local",
            model: "deterministic-v1",
            evalPassRate: 0.85,
            humanRatingAvg: 4.2,
            safetyPassRate: 1,
            latencyP50Ms: 5,
            latencyP95Ms: 15,
            avgCostUsd: 0,
            errorRate: 0,
          },
          {
            provider: "paid-cloud",
            model: "flagship",
            evalPassRate: 0.92,
            humanRatingAvg: 4.5,
            safetyPassRate: 0.99,
            latencyP50Ms: 400,
            latencyP95Ms: 900,
            avgCostUsd: 0.02,
            errorRate: 0.02,
          },
        ],
        {
          task: "caption",
          constraints: { minSafetyPassRate: 0.95, maxLatencyP95Ms: 2_000 },
        }
      );

      expect(result.winner?.provider).toBe("local");
      expect(result.scorecard[0].rank).toBe(1);
      expect(result.scorecard[2].provider).toBe("unsafe-fast");
      expect(result.scorecard[2].disqualified).toBe(true);
      expect(result.scorecard[2].disqualificationReasons).toEqual([
        "safety_below_min:0.7<0.95",
      ]);
      expect(result.summary).toContain("local/deterministic-v1");
    });

    it("returns null winner when every candidate is disqualified", () => {
      const result = evaluateProviderBakeOff(
        [
          {
            provider: "expensive",
            model: "xl",
            evalPassRate: 0.95,
            safetyPassRate: 1,
            latencyP50Ms: 100,
            latencyP95Ms: 300,
            avgCostUsd: 0.5,
            errorRate: 0,
          },
        ],
        { constraints: { maxCostPerCallUsd: 0.05 } }
      );

      expect(result.winner).toBeNull();
      expect(result.summary).toBe("No candidate satisfied all bake-off constraints.");
    });
  });

  describe("InMemoryApprovalQueue (PRJ-4767)", () => {
    it("enforces $0 default cap: allows $0 and blocks costUsd > 0 without explicit human token", () => {
      let now = 1_000_000;
      const queue = new InMemoryApprovalQueue({ nowMs: () => now });
      expect(queue.getDefaultCapUsd()).toBe(0);

      const freeReq = queue.requestApproval({
        agentId: "agent_1",
        action: "generate_caption",
        estimatedCostUsd: 0,
        summary: "Local deterministic caption",
      });
      expect(freeReq.status).toBe("auto_approved");
      expect(freeReq.executionAllowed).toBe(true);
      expect(queue.authorizeExecution(freeReq.request.id, { costUsd: 0 })).toMatchObject({
        allowed: true,
        consumed: false,
        reason: "within_default_cap",
      });

      const paidReq = queue.requestApproval({
        agentId: "agent_1",
        action: "generate_caption_paid",
        estimatedCostUsd: 0.02,
        summary: "Cloud LLM rewrite",
      });
      expect(paidReq.status).toBe("pending");
      expect(paidReq.requiresHumanApproval).toBe(true);
      expect(paidReq.executionAllowed).toBe(false);

      // Missing token blocked
      expect(queue.authorizeExecution(paidReq.request.id, { costUsd: 0.02 })).toMatchObject({
        allowed: false,
        reason: "cap_exceeded_missing_token",
      });

      // Approve and verify single-use token + cost cap
      const approved = queue.approve(paidReq.request.id, {
        approvedBy: "humza@example.com",
        note: "Looks worth it",
        expiresInMs: 60_000,
      });
      expect(approved.status).toBe("approved");
      expect(approved.approvalToken).toMatch(/^apr_tok_[a-f0-9]{32}$/);

      // Wrong token blocked
      expect(
        queue.authorizeExecution(paidReq.request.id, {
          costUsd: 0.02,
          approvalToken: "apr_tok_wrong",
        })
      ).toMatchObject({ allowed: false, reason: "invalid_token" });

      // Cost escalation blocked
      expect(
        queue.authorizeExecution(paidReq.request.id, {
          costUsd: 0.05,
          approvalToken: approved.approvalToken,
        })
      ).toMatchObject({ allowed: false, reason: "cost_exceeds_approved" });

      // Valid execution consumes token
      expect(
        queue.authorizeExecution(paidReq.request.id, {
          costUsd: 0.015,
          approvalToken: approved.approvalToken,
        })
      ).toMatchObject({ allowed: true, consumed: true, reason: "human_token_verified" });

      // Replay blocked
      expect(
        queue.authorizeExecution(paidReq.request.id, {
          costUsd: 0.015,
          approvalToken: approved.approvalToken,
        })
      ).toMatchObject({ allowed: false, reason: "token_already_used" });
    });

    it("handles token expiration and request rejection", () => {
      let now = 5_000;
      const queue = new InMemoryApprovalQueue({ nowMs: () => now, defaultTokenTtlMs: 10_000 });

      const req1 = queue.requestApproval({
        agentId: "agent_2",
        action: "paid_alt_text",
        estimatedCostUsd: 0.01,
        summary: "Batch alt text",
      });
      const approved = queue.approve(req1.request.id, { approvedBy: "reviewer" });
      now = 20_000;
      expect(
        queue.authorizeExecution(req1.request.id, {
          costUsd: 0.01,
          approvalToken: approved.approvalToken,
        })
      ).toMatchObject({ allowed: false, reason: "token_expired" });

      const req2 = queue.requestApproval({
        agentId: "agent_2",
        action: "paid_caption",
        estimatedCostUsd: 0.03,
        summary: "Rejected request",
      });
      const rejected = queue.reject(req2.request.id, {
        rejectedBy: "reviewer",
        reason: "Use local fallback",
      });
      expect(rejected.status).toBe("rejected");
      expect(
        queue.authorizeExecution(req2.request.id, {
          costUsd: 0.03,
          approvalToken: "any_token",
        })
      ).toMatchObject({ allowed: false, reason: "not_approved" });

      const req3 = queue.requestApproval({
        agentId: "agent_2",
        action: "paid_caption",
        estimatedCostUsd: 0.01,
        summary: "Will expire via sweep",
      });
      queue.approve(req3.request.id, { approvedBy: "reviewer" });
      now = 40_000;
      expect(queue.expireStale()).toBe(1);
      expect(queue.get(req3.request.id)?.status).toBe("expired");
    });
  });

  describe("AI_GENERATION_SURFACE_MANIFEST & computeAiFeatureDashboard (PRJ-4768, PRJ-4769)", () => {
    it("declares MCP and REST surfaces enforcing $0 default approval threshold", () => {
      const mcp = AI_GENERATION_SURFACE_MANIFEST.filter((e) => e.surface === "mcp");
      const rest = AI_GENERATION_SURFACE_MANIFEST.filter((e) => e.surface === "rest");
      expect(mcp.length).toBeGreaterThanOrEqual(4);
      expect(rest.length).toBeGreaterThanOrEqual(5);
      for (const entry of AI_GENERATION_SURFACE_MANIFEST) {
        expect(entry.defaultCostUsd).toBe(0);
        expect(entry.requiresApprovalAboveUsd).toBe(0);
      }
    });

    it("aggregates analytics, cache savings, latency percentiles, ratings, and budget status", () => {
      const dashboard = computeAiFeatureDashboard(
        [
          {
            task: "caption",
            provider: "paid-cloud",
            model: "mini",
            lane: "interactive",
            status: "completed",
            cacheHit: false,
            latencyMs: 200,
            costUsd: 0.02,
            inputTokens: 120,
            outputTokens: 40,
            revenueAttributedUsd: 0.1,
            humanRating: 5,
            approvalRequired: true,
            userId: "u1",
          },
          {
            task: "caption",
            provider: "paid-cloud",
            model: "mini",
            lane: "interactive",
            status: "completed",
            cacheHit: true,
            latencyMs: 10,
            costUsd: 0,
            revenueAttributedUsd: 0.1,
            humanRating: 4,
            userId: "u2",
          },
          {
            task: "alt-text",
            provider: "local",
            model: "rule-v1",
            lane: "batch",
            status: "completed",
            degraded: true,
            latencyMs: 15,
            costUsd: 0,
            userId: "u1",
          },
          {
            task: "caption",
            provider: "paid-cloud",
            model: "mini",
            lane: "agent",
            status: "failed",
            latencyMs: 800,
            costUsd: 0,
            approvalRequired: true,
            approvalDenied: true,
            userId: "u3",
          },
        ],
        { aiBudgetUsd: 0.025, warningThresholdRatio: 0.8 }
      );

      expect(dashboard.totalRequests).toBe(4);
      expect(dashboard.completedCount).toBe(3);
      expect(dashboard.failedCount).toBe(1);
      expect(dashboard.uniqueUsers).toBe(3);
      expect(dashboard.cacheHits).toBe(1);
      expect(dashboard.cacheHitRate).toBe(0.25);
      expect(dashboard.degradedCount).toBe(1);
      expect(dashboard.degradedRate).toBe(0.25);
      expect(dashboard.errorRate).toBe(0.25);
      expect(dashboard.zeroCostRequestCount).toBe(3);
      expect(dashboard.zeroCostRequestShare).toBe(0.75);
      expect(dashboard.totalCostUsd).toBe(0.02);
      expect(dashboard.estimatedSavedByCacheUsd).toBe(0.02);
      expect(dashboard.totalRevenueAttributedUsd).toBe(0.2);
      expect(dashboard.netMarginUsd).toBe(0.18);
      expect(dashboard.grossMarginPercent).toBe(90);
      expect(dashboard.avgCostPerRequestUsd).toBe(0.005);
      expect(dashboard.totalInputTokens).toBe(120);
      expect(dashboard.totalOutputTokens).toBe(40);
      expect(dashboard.latencyP95Ms).toBe(800);
      expect(dashboard.approvalRequiredCount).toBe(2);
      expect(dashboard.approvalDeniedCount).toBe(1);
      expect(dashboard.avgHumanRating).toBe(4.5);
      expect(dashboard.byTask.map((t) => t.task)).toEqual(["caption", "alt-text"]);
      expect(dashboard.byProvider.map((p) => p.provider)).toEqual(["paid-cloud", "local"]);
      expect(dashboard.byLane.map((l) => l.lane)).toEqual(["interactive", "agent", "batch"]);
      expect(dashboard.budget?.status).toBe("warning");
      expect(dashboard.budget?.shouldAlert).toBe(true);
    });

    it("handles empty events array cleanly", () => {
      const dashboard = computeAiFeatureDashboard([]);
      expect(dashboard.totalRequests).toBe(0);
      expect(dashboard.grossMarginPercent).toBeNull();
      expect(dashboard.avgHumanRating).toBeNull();
      expect(dashboard.budget).toBeNull();
      expect(dashboard.byTask).toEqual([]);
    });
  });
});
