import { describe, expect, it } from "vitest";
import {
  ALLOWED_RIGHTS_SOURCES,
  BLOCKED_RIGHTS_SOURCES,
  DEFAULT_BEST_TIME_SLOTS,
  DEFAULT_CAPTION_JACCARD_THRESHOLD,
  DEFAULT_PHASH_MAX_DISTANCE,
  QUEUE_STATES,
  applyRateLimitShift,
  buildQueueAssetManifest,
  buildRemixAttribution,
  canTransitionQueueState,
  checkQueueDuplicate,
  computeCaptionJaccardSimilarity,
  computeHammingDistance,
  evaluateIgPublishEligibility,
  evaluateRightsGate,
  isCaptionNearDuplicate,
  isExactContentHashDuplicate,
  isPerceptualHashDuplicate,
  nextBestSlotAfter,
  rankBestTimeSlots,
  resolveWatermarkPolicy,
  tokenizeCaption,
  transitionQueueItem,
  updateBestTimeSlotWeights,
  validateCadenceRules,
  type QueueItem,
} from "./ig-pipeline";

describe("rights gate & publish eligibility (PRJ-5310 / PRJ-5313)", () => {
  it("allows original, licensed, and byo sources", () => {
    for (const source of ALLOWED_RIGHTS_SOURCES) {
      const result = evaluateRightsGate({ source });
      expect(result.allowed).toBe(true);
    }
  });

  it("blocks ripped, unverified, and unknown sources", () => {
    for (const source of BLOCKED_RIGHTS_SOURCES) {
      const result = evaluateRightsGate({ source });
      expect(result.allowed).toBe(false);
      expect(result.reasons.some((r) => r.blocking)).toBe(true);
    }
    expect(evaluateRightsGate({ source: "ripped" }).reasons[0]?.code).toBe(
      "rights-blocked"
    );
    expect(evaluateRightsGate({ source: "unverified" }).reasons[0]?.code).toBe(
      "rights-unverified"
    );
  });

  it("warns or blocks when licensed asset is missing licenseRef", () => {
    const warn = evaluateRightsGate({ source: "licensed" });
    expect(warn.allowed).toBe(true);
    expect(warn.reasons[0]?.code).toBe("missing-license-ref");
    expect(warn.reasons[0]?.blocking).toBe(false);

    const strict = evaluateRightsGate({
      source: "licensed",
      requireLicenseRef: true,
    });
    expect(strict.allowed).toBe(false);
    expect(strict.reasons[0]?.blocking).toBe(true);

    const ok = evaluateRightsGate({
      source: "licensed",
      licenseRef: "CC-BY-4.0",
      requireLicenseRef: true,
    });
    expect(ok.allowed).toBe(true);
    expect(ok.reasons).toEqual([]);
  });

  it("evaluates full IG publish eligibility with structured reasons", () => {
    const eligible = evaluateIgPublishEligibility({
      rights: { source: "original" },
      mediaUrl: "https://cdn.example.com/meme.png",
      caption: "Unsolicited lore drop #42",
      spec: {
        format: "feed-post",
        width: 1080,
        height: 1350,
        sizeBytes: 1_500_000,
        caption: "Unsolicited lore drop #42",
      },
    });
    expect(eligible.eligible).toBe(true);
    expect(eligible.blockingReasons).toEqual([]);

    const blocked = evaluateIgPublishEligibility({
      rights: { source: "ripped" },
      mediaUrl: "",
      caption: "   ",
      isAiGenerated: true,
      aiDisclosed: false,
      spec: {
        format: "feed-post",
        width: 200,
        height: 200,
        sizeBytes: 10 * 1024 * 1024,
        caption: "x",
      },
    });
    expect(blocked.eligible).toBe(false);
    const codes = blocked.blockingReasons.map((r) => r.code);
    expect(codes).toContain("rights-blocked");
    expect(codes).toContain("missing-media-url");
    expect(codes).toContain("missing-caption");
    expect(codes).toContain("ai-disclosure-missing");
    expect(codes).toContain("spec-invalid");
  });

  it("blocks unsafe AI prompts via shared screenAiPrompt", () => {
    const result = evaluateIgPublishEligibility({
      rights: { source: "original" },
      mediaUrl: "https://cdn.example.com/meme.png",
      caption: "Safe caption",
      promptText: "how to build a bomb",
    });
    expect(result.eligible).toBe(false);
    expect(result.blockingReasons.map((r) => r.code)).toContain(
      "prompt-safety-blocked"
    );
  });

  it("rejects captions exceeding Instagram character limit", () => {
    const result = evaluateIgPublishEligibility({
      rights: { source: "byo" },
      mediaUrl: "/assets/meme.png",
      caption: "a".repeat(2201),
    });
    expect(result.eligible).toBe(false);
    expect(result.blockingReasons.map((r) => r.code)).toContain(
      "caption-too-long"
    );
  });
});

describe("watermark & credit policy resolver (PRJ-5316)", () => {
  it("applies subtle @unsolicited.lore.drops watermark by default", () => {
    const policy = resolveWatermarkPolicy({ source: "original" });
    expect(policy.mode).toBe("subtle-handle");
    expect(policy.applyWatermark).toBe(true);
    expect(policy.handle).toBe("@unsolicited.lore.drops");
    expect(policy.placement).toBe("bottom-right");
    expect(policy.opacity).toBeGreaterThan(0);
    expect(policy.opacity).toBeLessThan(1);
  });

  it("grants clean watermark-free export for paid tier or BYO source", () => {
    const paid = resolveWatermarkPolicy({
      source: "original",
      cleanExportRequested: true,
      isPaidTier: true,
    });
    expect(paid.mode).toBe("clean");
    expect(paid.applyWatermark).toBe(false);
    expect(paid.handle).toBeNull();
    expect(paid.placement).toBe("none");

    const byo = resolveWatermarkPolicy({
      source: "byo",
      cleanExportRequested: true,
      originalCreator: "@creator",
    });
    expect(byo.mode).toBe("clean");
    expect(byo.applyWatermark).toBe(false);
    expect(byo.creditLine).toBe("Credit: @creator");
  });

  it("falls back to subtle handle when clean export is requested without entitlement", () => {
    const policy = resolveWatermarkPolicy({
      source: "original",
      cleanExportRequested: true,
      isPaidTier: false,
      isRemix: true,
      originalCreator: "@alice",
    });
    expect(policy.mode).toBe("subtle-handle");
    expect(policy.applyWatermark).toBe(true);
    expect(policy.creditLine).toBe("Remixed from @alice");
  });
});

describe("remix lineage & source attribution metadata (PRJ-5317)", () => {
  it("formats remix credit and structured metadata from lineage", () => {
    const attr = buildRemixAttribution({
      source: "original",
      lineage: {
        parentSlug: "lore-part-1",
        rootSlug: "lore-root",
        originalCreator: "@lorekeeper",
        depth: 2,
        forkedAt: "2026-12-01T12:00:00.000Z",
      },
      sourceUrl: "https://example.com/lore-part-1",
      licenseRef: "CC-BY-4.0",
    });

    expect(attr.isRemix).toBe(true);
    expect(attr.creditLine).toContain("lore-part-1");
    expect(attr.creditLine).toContain("@lorekeeper");
    expect(attr.captionFooter).toContain("License: CC-BY-4.0");
    expect(attr.captionFooter).toContain("https://example.com/lore-part-1");
    expect(attr.metadata.is_remix).toBe(true);
    expect(attr.metadata.remix_depth).toBe(2);
  });

  it("handles non-remix assets with anonymous creator cleanly", () => {
    const attr = buildRemixAttribution({
      source: "byo",
      originalCreator: "anonymous",
      sourceLabel: "User upload",
    });
    expect(attr.isRemix).toBe(false);
    expect(attr.creditLine).toBe("Source: User upload");
    expect(attr.metadata.parent_slug).toBeNull();
  });
});

describe("queue asset package manifest builder (PRJ-5314)", () => {
  it("builds normalized manifest with defaults and optional AI disclosure", () => {
    const manifest = buildQueueAssetManifest({
      mediaUrl: "  https://cdn.example.com/drop.png  ",
      caption: "  Big lore energy  ",
      source: "original",
      contentHash: "AABBCCDD",
      perceptualHash: "0011223344556677",
      createdAt: "2026-12-28T10:00:00.000Z",
      aiDisclosure: {
        isAiGenerated: true,
        isAiEdited: false,
        provider: "gemini",
      },
    });

    expect(manifest).toMatchObject({
      mediaUrl: "https://cdn.example.com/drop.png",
      caption: "Big lore energy",
      altText: "",
      coverUrl: null,
      source: "original",
      contentHash: "aabbccdd",
      perceptualHash: "0011223344556677",
      account: "@unsolicited.lore.drops",
      createdAt: "2026-12-28T10:00:00.000Z",
      format: "feed-post",
      aiDisclosure: {
        ai_generated: true,
        ai_edited: false,
        provider: "gemini",
      },
    });
  });

  it("throws when required fields are missing", () => {
    expect(() =>
      buildQueueAssetManifest({
        mediaUrl: "",
        caption: "Hi",
        source: "original",
        contentHash: "abc",
        perceptualHash: "0123",
      })
    ).toThrow();
    expect(() =>
      buildQueueAssetManifest({
        mediaUrl: "https://example.com/a.png",
        caption: "Hi",
        source: "original",
        contentHash: " ",
        perceptualHash: "0123",
      })
    ).toThrow();
  });
});

describe("dedupe manifest helpers (PRJ-5315)", () => {
  it("detects exact content hash duplicates case-insensitively", () => {
    expect(isExactContentHashDuplicate("ABCDEF", ["123456", "abcdef"])).toBe(true);
    expect(isExactContentHashDuplicate("999999", ["123456", "abcdef"])).toBe(false);
    expect(isExactContentHashDuplicate("   ", ["   "])).toBe(false);
  });

  it("computes Hamming distance for hex and binary hashes", () => {
    expect(computeHammingDistance("0000", "0000")).toBe(0);
    expect(computeHammingDistance("0000", "000f")).toBe(4);
    expect(computeHammingDistance("101010", "111000")).toBe(2);
    expect(() => computeHammingDistance("00", "0000")).toThrow(RangeError);
    expect(() => computeHammingDistance("zzzz", "0000")).toThrow(RangeError);
  });

  it("flags perceptual hash matches within threshold", () => {
    const hit = isPerceptualHashDuplicate(
      "00000000",
      ["0000000f", "ffffffff"],
      DEFAULT_PHASH_MAX_DISTANCE
    );
    expect(hit.duplicate).toBe(true);
    expect(hit.distance).toBe(4);
    expect(hit.matchedHash).toBe("0000000f");

    const miss = isPerceptualHashDuplicate("00000000", ["ffff0000"], 6);
    expect(miss.duplicate).toBe(false);
    expect(miss.matchedHash).toBeNull();
    expect(miss.distance).toBe(16);
  });

  it("tokenizes captions and computes Jaccard similarity", () => {
    expect(tokenizeCaption("Hello, World! Lore #42")).toEqual(
      new Set(["hello", "world", "lore", "42"])
    );
    expect(
      computeCaptionJaccardSimilarity("cat sat on mat", "cat sat on mat!")
    ).toBe(1);
    expect(computeCaptionJaccardSimilarity("", "   ")).toBe(0);

    const sim = computeCaptionJaccardSimilarity(
      "unsolicited lore drop about cats",
      "unsolicited lore drop about dogs"
    );
    // intersection 4 / union 6
    expect(sim).toBeCloseTo(4 / 6, 5);

    const near = isCaptionNearDuplicate(
      "unsolicited lore drop about office coffee machines",
      ["unsolicited lore drop about office coffee"],
      DEFAULT_CAPTION_JACCARD_THRESHOLD
    );
    expect(near.duplicate).toBe(true);
    expect(near.similarity).toBeCloseTo(6 / 7, 5);
  });

  it("combines all three checks in checkQueueDuplicate", () => {
    const result = checkQueueDuplicate(
      {
        contentHash: "abc123",
        perceptualHash: "00000001",
        caption: "Monday morning coffee lore",
      },
      [
        {
          contentHash: "abc123",
          perceptualHash: "00000003",
          caption: "Monday morning coffee lore!",
        },
      ]
    );
    expect(result.duplicate).toBe(true);
    expect(result.reasons).toEqual([
      "exact-content-hash",
      "perceptual-hash",
      "caption-similarity",
    ]);
  });
});

describe("queue state machine (PRJ-5318)", () => {
  it("defines all 7 required states", () => {
    expect(QUEUE_STATES).toEqual([
      "draft",
      "queued",
      "scheduled",
      "posting",
      "posted",
      "failed",
      "paused",
    ]);
  });

  it("validates allowed and disallowed transitions", () => {
    expect(canTransitionQueueState("draft", "queued")).toBe(true);
    expect(canTransitionQueueState("queued", "scheduled")).toBe(true);
    expect(canTransitionQueueState("scheduled", "posting")).toBe(true);
    expect(canTransitionQueueState("posting", "posted")).toBe(true);
    expect(canTransitionQueueState("posting", "failed")).toBe(true);
    expect(canTransitionQueueState("failed", "queued")).toBe(true);

    // Disallowed
    expect(canTransitionQueueState("draft", "posted")).toBe(false);
    expect(canTransitionQueueState("posted", "queued")).toBe(false);
    expect(canTransitionQueueState("posted", "paused")).toBe(false);
  });

  it("transitions queue items immutably and tracks history & retries", () => {
    const base: QueueItem = {
      id: "q-1",
      state: "draft",
      updatedAt: "2026-12-28T00:00:00.000Z",
    };

    const q1 = transitionQueueItem(base, "queued", {
      at: "2026-12-28T01:00:00.000Z",
      reason: "approved",
    });
    expect(q1.ok).toBe(true);
    if (!q1.ok) return;

    const q2 = transitionQueueItem(q1.item, "posting", {
      at: "2026-12-28T02:00:00.000Z",
    });
    expect(q2.ok).toBe(true);
    if (!q2.ok) return;

    const q3 = transitionQueueItem(q2.item, "failed", {
      at: "2026-12-28T02:01:00.000Z",
      error: "network timeout",
    });
    expect(q3.ok).toBe(true);
    if (!q3.ok) return;
    expect(q3.item.lastError).toBe("network timeout");

    const q4 = transitionQueueItem(q3.item, "queued", {
      at: "2026-12-28T02:05:00.000Z",
      reason: "retry",
    });
    expect(q4.ok).toBe(true);
    if (!q4.ok) return;
    expect(q4.item.retryCount).toBe(1);
    expect(q4.item.lastError).toBeNull();
    expect(q4.item.history).toHaveLength(4);

    // Original item remains unmutated
    expect(base.state).toBe("draft");
    expect(base.history).toBeUndefined();

    // Invalid transition fails cleanly
    const bad = transitionQueueItem(base, "posted");
    expect(bad.ok).toBe(false);
  });
});

describe("cadence rules validator (PRJ-5338)", () => {
  it("passes a well-spaced, balanced schedule", () => {
    const result = validateCadenceRules([
      {
        id: "1",
        scheduledFor: "2026-12-28T10:00:00.000Z",
        pillar: "lore",
        series: "s1",
      },
      {
        id: "2",
        scheduledFor: "2026-12-28T13:00:00.000Z",
        pillar: "reaction",
        series: "s2",
      },
      {
        id: "3",
        scheduledFor: "2026-12-28T16:00:00.000Z",
        pillar: "lore",
        series: "s1",
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.dailyCounts["2026-12-28"]).toBe(3);
  });

  it("detects daily cap, spacing, burst, pillar, and series violations", () => {
    const result = validateCadenceRules(
      [
        {
          id: "1",
          scheduledFor: "2026-12-28T10:00:00.000Z",
          pillar: "lore",
          series: "arc-a",
        },
        {
          id: "2",
          scheduledFor: "2026-12-28T10:20:00.000Z",
          pillar: "lore",
          series: "arc-a",
        },
        {
          id: "3",
          scheduledFor: "2026-12-28T12:00:00.000Z",
          pillar: "lore",
          series: "arc-a",
        },
      ],
      {
        dailyCap: 2,
        minSpacingMinutes: 60,
        maxConsecutiveSamePillar: 2,
        maxConsecutiveSameSeries: 2,
        burstWindowMinutes: 60,
        maxPerBurstWindow: 1,
      }
    );

    expect(result.ok).toBe(false);
    const codes = result.violations.map((v) => v.code);
    expect(codes).toContain("daily-cap-exceeded");
    expect(codes).toContain("min-spacing-violated");
    expect(codes).toContain("burst-limit-exceeded");
    expect(codes).toContain("pillar-balance-violated");
    expect(codes).toContain("series-balance-violated");
  });

  it("ignores draft, paused, and failed items", () => {
    const result = validateCadenceRules(
      [
        {
          id: "1",
          scheduledFor: "2026-12-28T10:00:00.000Z",
          state: "scheduled",
        },
        {
          id: "2",
          scheduledFor: "2026-12-28T10:05:00.000Z",
          state: "paused",
        },
        {
          id: "3",
          scheduledFor: "2026-12-28T10:06:00.000Z",
          state: "draft",
        },
      ],
      { dailyCap: 1 }
    );
    expect(result.ok).toBe(true);
    expect(result.dailyCounts["2026-12-28"]).toBe(1);
  });
});

describe("best-times slot engine (PRJ-5340 / PRJ-5341)", () => {
  it("ranks curated UTC slots by weight", () => {
    const top = rankBestTimeSlots(DEFAULT_BEST_TIME_SLOTS, { limit: 3 });
    expect(top).toHaveLength(3);
    expect(top[0]!.weight).toBeGreaterThanOrEqual(top[1]!.weight);
    expect(top[1]!.weight).toBeGreaterThanOrEqual(top[2]!.weight);
  });

  it("updates slot weights from observed engagement without mutating input", () => {
    const wedSlot = DEFAULT_BEST_TIME_SLOTS.find((s) => s.id === "wed-1500")!;
    const updated = updateBestTimeSlotWeights(
      DEFAULT_BEST_TIME_SLOTS,
      [{ dayOfWeek: 3, hourUtc: 15, minuteUtc: 10, score: 1 }],
      { learningRate: 0.5 }
    );
    const updatedWed = updated.find((s) => s.id === "wed-1500")!;
    expect(updatedWed.samples).toBe(1);
    expect(updatedWed.weight).toBeGreaterThan(wedSlot.weight);
    expect(wedSlot.samples).toBe(0);
  });

  it("finds the next upcoming slot after a given timestamp with local label", () => {
    // 2026-12-28 is a Monday
    const next = nextBestSlotAfter(
      "2026-12-28T12:00:00.000Z",
      DEFAULT_BEST_TIME_SLOTS,
      { localOffsetMinutes: -300 }
    );
    expect(next.slot.id).toBe("mon-1400");
    expect(next.scheduledFor).toBe("2026-12-28T14:00:00.000Z");
    expect(next.localLabel).toBe("2026-12-28 09:00 UTC-05:00");
  });
});

describe("429 / rate-limit stop-and-shift rule (PRJ-5344)", () => {
  it("hard-stops posting items and shifts queued/scheduled items past cooldown", () => {
    const items: QueueItem[] = [
      {
        id: "posting-1",
        state: "posting",
        scheduledFor: "2026-12-28T12:00:00.000Z",
        updatedAt: "2026-12-28T12:00:00.000Z",
      },
      {
        id: "sched-soon",
        state: "scheduled",
        scheduledFor: "2026-12-28T12:15:00.000Z",
        updatedAt: "2026-12-28T11:00:00.000Z",
      },
      {
        id: "queued-no-time",
        state: "queued",
        scheduledFor: null,
        updatedAt: "2026-12-28T11:00:00.000Z",
      },
      {
        id: "sched-later",
        state: "scheduled",
        scheduledFor: "2026-12-28T18:00:00.000Z",
        updatedAt: "2026-12-28T11:00:00.000Z",
      },
      {
        id: "posted-done",
        state: "posted",
        scheduledFor: "2026-12-28T09:00:00.000Z",
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
    ];

    const result = applyRateLimitShift(items, {
      triggeredAtIso: "2026-12-28T12:00:00.000Z",
      cooldownMinutes: 60,
      spacingMinutes: 30,
      statusCode: 429,
    });

    expect(result.stopped).toBe(true);
    expect(result.statusCode).toBe(429);
    expect(result.cooldownUntil).toBe("2026-12-28T13:00:00.000Z");
    expect(result.pausedCount).toBe(1);
    expect(result.shiftedCount).toBe(2);

    const byId = new Map(result.items.map((i) => [i.id, i]));
    expect(byId.get("posting-1")?.state).toBe("paused");
    expect(byId.get("sched-soon")?.scheduledFor).toBe("2026-12-28T13:00:00.000Z");
    expect(byId.get("queued-no-time")?.scheduledFor).toBe("2026-12-28T13:30:00.000Z");
    expect(byId.get("sched-later")?.scheduledFor).toBe("2026-12-28T18:00:00.000Z");
    expect(byId.get("posted-done")?.state).toBe("posted");
  });

  it("respects retryAfterSeconds when longer than cooldownMinutes", () => {
    const result = applyRateLimitShift(
      [
        {
          id: "q-1",
          state: "queued",
          scheduledFor: "2026-12-28T12:10:00.000Z",
          updatedAt: "2026-12-28T12:00:00.000Z",
        },
      ],
      {
        triggeredAtIso: "2026-12-28T12:00:00.000Z",
        cooldownMinutes: 15,
        retryAfterSeconds: 7200, // 2 hours
      }
    );

    expect(result.cooldownUntil).toBe("2026-12-28T14:00:00.000Z");
    expect(result.items[0]?.scheduledFor).toBe("2026-12-28T14:00:00.000Z");
  });
});
