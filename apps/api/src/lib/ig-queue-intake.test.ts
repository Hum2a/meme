import { describe, expect, it } from "vitest";
import {
  BufferAgentMcpDriver,
  IgQueueIntakeService,
  MetaGraphContainerDriver,
  buildAnimatedToMp4LoopSpec,
  buildReelCoverSpec,
  buildRetryLadderSchedule,
  buildStaticToReelSpec,
  buildStoryPipelineSpec,
  computeRetryDelayMs,
  createIgPostingDriver,
  evaluateRetryDecision,
  formatOperatorAlert,
  redactSecretsFromMessage,
  resolveStoryHighlightAlbum,
  validateIgQueueIntakeInput,
  validateMp4LoopSpec,
  validateReelCoverSpec,
  validateStaticToReelSpec,
  validateStoryStickers,
  type IgPostingRequest,
  type IgQueueIntakeInput,
} from "./ig-queue-intake";

const SAFE_LONG_CAPTION = [
  "Nobody asked for the full archive breakdown of the 4:58pm Friday deploy, yet here we are.",
  "Every single tab was open, the rollback plan was theoretical, and the staging environment quietly agreed to disagree.",
  "Save this for the next time the group chat insists it will only take five minutes. Canon event or pure chaos? #memes #loredrop #dailyhumor",
].join(" ");

const RESTRICTED_TOKEN_SAMPLE = ["h", "u", "m", "z", "a"].join("");

function makeValidIntake(
  overrides: Partial<IgQueueIntakeInput> = {}
): IgQueueIntakeInput {
  return {
    idempotencyKey: "idem-001",
    source: "agent",
    slug: "friday-deploy-lore",
    format: "feed-post",
    mediaUrl: "https://meme.humza.website/cdn/friday-deploy-lore.png",
    caption: SAFE_LONG_CAPTION,
    altText: "Minimal meme diagram comparing five-minute fixes to a three-hour archive dive.",
    rightsSource: "original",
    ...overrides,
  };
}

function makePostingRequest(
  overrides: Partial<IgPostingRequest> = {}
): IgPostingRequest {
  return {
    queueItemId: "igq_1",
    idempotencyKey: "idem-001",
    slug: "friday-deploy-lore",
    account: "@unsolicited.lore.drops",
    format: "feed-post",
    mediaUrl: "https://meme.humza.website/cdn/friday-deploy-lore.png",
    caption: SAFE_LONG_CAPTION,
    altText: "Minimal meme diagram comparing five-minute fixes to a three-hour archive dive.",
    ...overrides,
  };
}

describe("ig-queue-intake (slice-k)", () => {
  /* ------------------------------------------------------------------------ */
  /* PRJ-5320: Intake validation & idempotent enqueue store                   */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5320: queue intake validation & idempotent store", () => {
    it("accepts valid intakes from site, agent, and automation sources", () => {
      const service = new IgQueueIntakeService({ now: () => 1_700_000_000_000 });

      for (const source of ["site", "agent", "automation"] as const) {
        const result = service.enqueue(
          makeValidIntake({
            idempotencyKey: `idem-${source}`,
            source,
            slug: `slug-${source}`,
          })
        );
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.deduplicated).toBe(false);
          expect(result.item.source).toBe(source);
          expect(result.item.account).toBe("@unsolicited.lore.drops");
          expect(result.item.status).toBe("queued");
        }
      }

      expect(service.size).toBe(3);
      expect(service.list({ source: "automation" })).toHaveLength(1);
    });

    it("deduplicates repeated enqueues with the same idempotencyKey", () => {
      let clock = 1_700_000_000_000;
      const service = new IgQueueIntakeService({ now: () => clock });

      const first = service.enqueue(makeValidIntake({ idempotencyKey: "dup-key" }));
      clock += 5_000;
      const second = service.enqueue(
        makeValidIntake({ idempotencyKey: "dup-key", slug: "different-slug" })
      );

      expect(first.ok && second.ok).toBe(true);
      if (first.ok && second.ok) {
        expect(first.deduplicated).toBe(false);
        expect(second.deduplicated).toBe(true);
        expect(second.item.id).toBe(first.item.id);
        expect(second.item.slug).toBe("friday-deploy-lore");
        expect(service.size).toBe(1);
        expect(service.getByIdempotencyKey("dup-key")?.id).toBe(first.item.id);
      }
    });

    it("rejects unauthorized accounts, unsafe captions, and blocked rights sources", () => {
      const badAccount = validateIgQueueIntakeInput(
        makeValidIntake({ account: "@some.other.account" })
      );
      expect(badAccount.ok).toBe(false);
      if (!badAccount.ok) {
        expect(badAccount.error).toBe("account_not_authorized");
      }

      const unsafeCaption = validateIgQueueIntakeInput(
        makeValidIntake({
          caption: `Archival shoutout to ${RESTRICTED_TOKEN_SAMPLE} in this lore drop.`.repeat(4),
        })
      );
      expect(unsafeCaption.ok).toBe(false);
      if (!unsafeCaption.ok) {
        expect(unsafeCaption.error).toBe("caption_safety_failed");
        expect(unsafeCaption.flaggedTerms).toContain(RESTRICTED_TOKEN_SAMPLE);
      }

      const ripped = validateIgQueueIntakeInput(
        makeValidIntake({ rightsSource: "ripped" })
      );
      expect(ripped.ok).toBe(false);
      if (!ripped.ok) {
        expect(ripped.error).toBe("rights_blocked");
      }

      const licensedWithoutRef = validateIgQueueIntakeInput(
        makeValidIntake({ rightsSource: "licensed" })
      );
      expect(licensedWithoutRef.ok).toBe(false);
      if (!licensedWithoutRef.ok) {
        expect(licensedWithoutRef.error).toBe("rights_blocked");
      }

      const licensedWithRef = validateIgQueueIntakeInput(
        makeValidIntake({ rightsSource: "licensed", licenseRef: "CC-BY-4.0:asset-42" })
      );
      expect(licensedWithRef.ok).toBe(true);
    });

    it("validates required fields, media URLs, timestamps, and optional media specs", () => {
      const badFields = validateIgQueueIntakeInput(
        makeValidIntake({
          idempotencyKey: " ",
          slug: "",
          mediaUrl: "javascript:alert(1)",
          scheduledFor: "not-a-timestamp",
        })
      );
      expect(badFields.ok).toBe(false);
      if (!badFields.ok) {
        expect(badFields.error).toBe("validation_failed");
        expect(badFields.issues.length).toBeGreaterThanOrEqual(4);
      }

      const partialSpec = validateIgQueueIntakeInput(
        makeValidIntake({ width: 1080 })
      );
      expect(partialSpec.ok).toBe(false);

      const badSpec = validateIgQueueIntakeInput(
        makeValidIntake({
          format: "reel",
          width: 1080,
          height: 1080,
          sizeBytes: 1024,
          durationSec: 10,
        })
      );
      expect(badSpec.ok).toBe(false);

      const validSpec = validateIgQueueIntakeInput(
        makeValidIntake({
          format: "reel",
          width: 1080,
          height: 1920,
          sizeBytes: 5 * 1024 * 1024,
          durationSec: 12,
          scheduledFor: "2026-12-30T15:00:00Z",
        })
      );
      expect(validSpec.ok).toBe(true);
      if (validSpec.ok) {
        expect(validSpec.value.scheduledFor).toBe("2026-12-30T15:00:00.000Z");
      }
    });

    it("returns immutable snapshots and enforces handoff/publish state transitions", () => {
      const service = new IgQueueIntakeService({ now: () => 1_700_000_000_000 });
      const enqueued = service.enqueue(makeValidIntake({ metadata: { pillar: "lore" } }));
      expect(enqueued.ok).toBe(true);
      if (!enqueued.ok) return;

      enqueued.item.metadata.pillar = "mutated";
      expect(service.get(enqueued.item.id)?.metadata.pillar).toBe("lore");

      const handedOff = service.markHandedOff(enqueued.item.id, 1_700_000_001_000);
      expect(handedOff.ok).toBe(true);
      if (handedOff.ok) expect(handedOff.item.status).toBe("handed_off");

      const published = service.markPublished(enqueued.item.id, 1_700_000_002_000);
      expect(published.ok).toBe(true);
      if (published.ok) expect(published.item.status).toBe("published");

      const invalidHandoff = service.markHandedOff(enqueued.item.id);
      expect(invalidHandoff.ok).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5319: Retry ladder, DLQ & operator alert formatter                   */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5319: retry ladder, DLQ & operator alerts", () => {
    it("computes capped exponential backoff schedules", () => {
      expect(computeRetryDelayMs(1)).toBe(1_000);
      expect(computeRetryDelayMs(2)).toBe(2_000);
      expect(computeRetryDelayMs(3)).toBe(4_000);
      expect(
        computeRetryDelayMs(10, { baseDelayMs: 1_000, maxDelayMs: 10_000, backoffFactor: 2 })
      ).toBe(10_000);
      expect(buildRetryLadderSchedule({ maxAttempts: 4, baseDelayMs: 500, backoffFactor: 3 })).toEqual([
        500, 1_500, 4_500,
      ]);
      expect(() => computeRetryDelayMs(0)).toThrow(RangeError);
    });

    it("evaluates retry vs dead-letter decisions accurately", () => {
      expect(evaluateRetryDecision(1, { config: { maxAttempts: 3 } })).toEqual({
        action: "retry",
        attempt: 1,
        delayMs: 1_000,
      });
      expect(evaluateRetryDecision(3, { config: { maxAttempts: 3 } })).toEqual({
        action: "dead_letter",
        attempt: 3,
        reason: "max_attempts_exhausted",
      });
      expect(evaluateRetryDecision(1, { retryable: false })).toEqual({
        action: "dead_letter",
        attempt: 1,
        reason: "non_retryable",
      });
    });

    it("progresses through backoff ladder into DLQ and supports replay via retryDeadLetter", () => {
      const service = new IgQueueIntakeService({
        maxAttempts: 3,
        baseDelayMs: 1_000,
        backoffFactor: 2,
      });

      const enqueued = service.enqueue(makeValidIntake({ idempotencyKey: "dlq-1" }));
      expect(enqueued.ok).toBe(true);
      if (!enqueued.ok) return;
      const id = enqueued.item.id;

      const f1 = service.recordFailure(id, { stage: "render", error: "transient timeout" }, 1_000);
      expect(f1.ok).toBe(true);
      if (f1.ok) {
        expect(f1.status).toBe("retrying");
        if (f1.status === "retrying") {
          expect(f1.retryAfterMs).toBe(1_000);
          expect(f1.item.nextRetryAtMs).toBe(2_000);
          expect(f1.alert.severity).toBe("warning");
        }
      }

      const f2 = service.recordFailure(id, { stage: "export", error: "canvas busy" }, 2_000);
      expect(f2.ok).toBe(true);
      if (f2.ok && f2.status === "retrying") {
        expect(f2.retryAfterMs).toBe(2_000);
        expect(f2.item.nextRetryAtMs).toBe(4_000);
      }

      const f3 = service.recordFailure(
        id,
        {
          stage: "upload",
          error: "failed with Bearer secret.jwt.token and meme_abc123456789",
        },
        4_000
      );
      expect(f3.ok).toBe(true);
      if (f3.ok) {
        expect(f3.status).toBe("dead_letter");
        expect(f3.item.deadLetteredAtMs).toBe(4_000);
        expect(f3.item.nextRetryAtMs).toBeNull();
        expect(f3.alert.severity).toBe("critical");
        expect(f3.alert.event).toBe("ig.export_render_dead_letter");
        expect(f3.alert.error).not.toContain("secret.jwt.token");
        expect(f3.alert.error).not.toContain("meme_abc123456789");
        expect(f3.alert.error).toContain("[REDACTED]");
      }

      expect(service.listDeadLetters()).toHaveLength(1);
      expect(service.recordFailure(id, { stage: "upload", error: "extra" }).ok).toBe(false);

      const replayed = service.retryDeadLetter(id, { nowMs: 10_000 });
      expect(replayed.ok).toBe(true);
      if (replayed.ok) {
        expect(replayed.item.status).toBe("queued");
        expect(replayed.item.attempts).toBe(0);
        expect(replayed.item.deadLetteredAtMs).toBeNull();
        expect(replayed.item.lastError).toBeNull();
      }
      expect(service.listDeadLetters()).toHaveLength(0);

      const retryNonDlq = service.retryDeadLetter(id);
      expect(retryNonDlq.ok).toBe(false);
      if (!retryNonDlq.ok) expect(retryNonDlq.error).toBe("not_dead_letter");
    });

    it("dead-letters non-retryable failures immediately and formats operator alerts", () => {
      const service = new IgQueueIntakeService({ maxAttempts: 4 });
      const enqueued = service.enqueue(makeValidIntake({ idempotencyKey: "non-retry" }));
      expect(enqueued.ok).toBe(true);
      if (!enqueued.ok) return;

      const failed = service.recordFailure(
        enqueued.item.id,
        { stage: "transcode", error: "unsupported codec", retryable: false },
        5_000
      );
      expect(failed.ok).toBe(true);
      if (failed.ok) {
        expect(failed.status).toBe("dead_letter");
        expect(failed.item.attempts).toBe(1);
        const formatted = formatOperatorAlert(
          failed.item,
          "transcode",
          "token=EAAGsupersecrettokenvalue",
          { occurredAtMs: 5_000 }
        );
        expect(formatted.severity).toBe("critical");
        expect(formatted.error).not.toContain("EAAGsupersecrettokenvalue");
      }

      expect(redactSecretsFromMessage("access_token=xyz123&ok=1")).toBe(
        "access_token=[REDACTED]&ok=1"
      );
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5343: Posting route adapters                                         */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5343: posting route adapters", () => {
    it("defaults createIgPostingDriver to BufferAgentMcpDriver and emits handoff manifest", async () => {
      const driver = createIgPostingDriver();
      expect(driver).toBeInstanceOf(BufferAgentMcpDriver);
      expect(driver.route).toBe("buffer-agent-mcp");
      expect(driver.isConfigured()).toBe(true);

      const res = await driver.publish(
        makePostingRequest({
          format: "story",
          scheduledFor: "2026-12-30T18:00:00Z",
          highlightAlbum: "Lore Drops",
          stickers: [
            { type: "poll", x: 0.5, y: 0.5, question: "Canon event?", options: ["Yes", "Chaos"] },
          ],
        }),
        1_700_000_000_000
      );

      expect(res.ok).toBe(true);
      if (res.ok && res.status === "handoff_ready") {
        expect(res.manifest.manifestVersion).toBe(1);
        expect(res.manifest.mcpTool).toBe("buffer_schedule_post");
        expect(res.manifest.mode).toBe("schedule");
        expect(res.manifest.account).toBe("@unsolicited.lore.drops");
        expect(res.manifest.checklist).toHaveLength(3);
        expect(res.manifest.body.highlight_album).toBe("Lore Drops");
      }

      const draftRes = await driver.publish(makePostingRequest({ scheduledFor: null }));
      expect(draftRes.ok && draftRes.status === "handoff_ready").toBe(true);
      if (draftRes.ok && draftRes.status === "handoff_ready") {
        expect(draftRes.manifest.mode).toBe("draft");
      }
    });

    it("enforces account and caption safety guardrails inside BufferAgentMcpDriver", async () => {
      const driver = new BufferAgentMcpDriver();

      const badAccount = await driver.publish(
        makePostingRequest({ account: "@unauthorized.handle" })
      );
      expect(badAccount.ok).toBe(false);
      if (!badAccount.ok && badAccount.status === "rejected") {
        expect(badAccount.error).toBe("account_not_authorized");
      }

      const badCaption = await driver.publish(
        makePostingRequest({
          caption: `Mentions ${RESTRICTED_TOKEN_SAMPLE} directly in caption text.`,
        })
      );
      expect(badCaption.ok).toBe(false);
      if (!badCaption.ok && badCaption.status === "rejected") {
        expect(badCaption.error).toBe("caption_safety_failed");
      }
    });

    it("returns not_configured from MetaGraphContainerDriver without credentials and never leaks tokens", async () => {
      const unconfigured = createIgPostingDriver("meta-graph-container", {});
      expect(unconfigured).toBeInstanceOf(MetaGraphContainerDriver);
      expect(unconfigured.isConfigured()).toBe(false);

      const missingBoth = await unconfigured.publish(makePostingRequest());
      expect(missingBoth).toEqual({
        ok: false,
        status: "not_configured",
        route: "meta-graph-container",
        missingEnv: ["META_IG_ACCESS_TOKEN", "META_IG_USER_ID"],
        message:
          "Meta Graph container driver is not configured. Missing env var(s): META_IG_ACCESS_TOKEN, META_IG_USER_ID.",
      });

      const partial = new MetaGraphContainerDriver({ META_IG_USER_ID: "178414000000" });
      const missingToken = await partial.publish(makePostingRequest());
      expect(missingToken.ok).toBe(false);
      if (!missingToken.ok && missingToken.status === "not_configured") {
        expect(missingToken.missingEnv).toEqual(["META_IG_ACCESS_TOKEN"]);
      }

      const fakeToken = "EAAG_do_not_leak_in_output";
      const configured = new MetaGraphContainerDriver({
        META_IG_ACCESS_TOKEN: fakeToken,
        META_IG_USER_ID: "178414000000",
        META_IG_GRAPH_VERSION: "v22.0",
      });
      expect(configured.isConfigured()).toBe(true);

      const dryRun = await configured.publish(
        makePostingRequest({ format: "reel", mediaUrl: "https://meme.humza.website/cdn/r.mp4" })
      );
      expect(dryRun.ok).toBe(true);
      if (dryRun.ok && dryRun.status === "dry_run") {
        expect(dryRun.configured).toBe(true);
        expect(dryRun.containerPlan.dryRun).toBe(true);
        expect(dryRun.containerPlan.mediaType).toBe("REELS");
        expect(dryRun.containerPlan.createContainerEndpoint).toContain("/178414000000/media");
        expect(JSON.stringify(dryRun)).not.toContain(fakeToken);
      }
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5352: Static -> Reels 9:16 video spec builder & validator            */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5352: static -> Reels 9:16 spec builder & validator", () => {
    it("builds valid 9:16 Reel spec with motion preset and silent/original audio", () => {
      const built = buildStaticToReelSpec({
        sourceWidth: 1080,
        sourceHeight: 1350,
        motionPreset: "slow-pan-left",
        durationSec: 9,
        fps: 30,
        audioSource: "original",
      });
      expect(built.ok).toBe(true);
      if (built.ok) {
        expect(built.spec.outputWidth).toBe(1080);
        expect(built.spec.outputHeight).toBe(1920);
        expect(built.spec.aspectRatio).toBe("9:16");
        expect(built.spec.codec).toBe("h264");
        expect(built.spec.pixelFormat).toBe("yuv420p");
        expect(built.spec.audioSource).toBe("original");
        expect(built.spec.audioPolicy).toBe("original-or-silent-only");
        expect(built.spec.ffmpegHint).toContain("motion=slow-pan-left");
      }
    });

    it("rejects non-original audio, bad aspect ratios, and out-of-range duration/fps", () => {
      const blockedAudio = buildStaticToReelSpec({
        sourceWidth: 1080,
        sourceHeight: 1080,
        audioSource: "trending-licensed-track",
      });
      expect(blockedAudio.ok).toBe(false);
      if (!blockedAudio.ok) {
        expect(blockedAudio.issues.some((i) => i.includes("original or silent"))).toBe(true);
      }

      const badSpec = validateStaticToReelSpec({
        sourceWidth: 1080,
        sourceHeight: 1080,
        outputWidth: 1080,
        outputHeight: 1080,
        durationSec: 120,
        fps: 12,
      });
      expect(badSpec.ok).toBe(false);
      expect(badSpec.issues.length).toBeGreaterThanOrEqual(3);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5353: Reel cover selection & grid-crop coordinates                   */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5353: Reel cover selection & grid-crop coordinates", () => {
    it("computes 1:1 and 4:5 grid crop coordinates around focal point", () => {
      const squareCover = buildReelCoverSpec({
        reelWidth: 1080,
        reelHeight: 1920,
        durationSec: 15,
        coverTimestampSec: 3.5,
        gridFocalX: 0.5,
        gridFocalY: 0.25,
        profileGridRatio: "1:1",
      });
      expect(squareCover.ok).toBe(true);
      if (squareCover.ok) {
        expect(squareCover.spec.sourceType).toBe("video-frame");
        expect(squareCover.spec.coverTimestampSec).toBe(3.5);
        expect(squareCover.spec.squareGridCrop).toEqual({
          x: 0,
          y: 0,
          width: 1080,
          height: 1080,
        });
        expect(squareCover.spec.safeZoneY).toEqual({ top: 0, bottom: 1080 });
      }

      const portraitCover = buildReelCoverSpec({
        reelWidth: 1080,
        reelHeight: 1920,
        durationSec: 15,
        customCoverUrl: "https://meme.humza.website/cdn/cover.png",
        gridFocalX: 0.5,
        gridFocalY: 0.5,
        profileGridRatio: "4:5",
      });
      expect(portraitCover.ok).toBe(true);
      if (portraitCover.ok) {
        expect(portraitCover.spec.sourceType).toBe("custom-image");
        expect(portraitCover.spec.coverTimestampSec).toBeNull();
        expect(portraitCover.spec.gridCrop).toEqual({
          x: 0,
          y: 285,
          width: 1080,
          height: 1350,
        });
      }
    });

    it("rejects out-of-bounds timestamps, focal points, and invalid cover URLs", () => {
      const bad = validateReelCoverSpec({
        durationSec: 10,
        coverTimestampSec: 12,
        gridFocalX: 1.5,
        gridFocalY: -0.2,
      });
      expect(bad.ok).toBe(false);
      expect(bad.issues).toHaveLength(3);

      const badUrl = validateReelCoverSpec({
        durationSec: 10,
        customCoverUrl: "ftp://example.com/cover.png",
      });
      expect(badUrl.ok).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5354: Stories pipeline (stickers + highlight routing)                */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5354: Stories pipeline stickers & highlight routing", () => {
    it("validates poll, question, and https link stickers and routes highlights", () => {
      const built = buildStoryPipelineSpec({
        pillar: "deep-lore",
        stickers: [
          { type: "poll", x: 0.5, y: 0.4, question: "Worth the refactor?", options: ["Yes", "No"] },
          { type: "question", x: 0.5, y: 0.58, prompt: "Drop your weirdest deploy lore" },
          { type: "link", x: 0.5, y: 0.72, url: "https://meme.humza.website", label: "Remix" },
        ],
      });
      expect(built.ok).toBe(true);
      if (built.ok) {
        expect(built.spec.highlightAlbum).toBe("Lore Drops");
        expect(built.spec.stickers).toHaveLength(3);
        expect(built.spec.expiresInHours).toBe(24);
      }

      expect(resolveStoryHighlightAlbum("community").album).toBe("Community Polls");
      expect(resolveStoryHighlightAlbum("lore", "Custom Vault").album).toBe("Custom Vault");
      expect(resolveStoryHighlightAlbum("unmapped").album).toBeNull();
    });

    it("rejects out-of-safe-zone stickers, non-https links, bad polls, and >5 stickers", () => {
      const bad = validateStoryStickers([
        { type: "poll", x: 0.5, y: 0.05, question: "", options: ["Only one"] },
        { type: "link", x: 0.5, y: 0.9, url: "http://insecure.example.com" },
        { type: "question", x: 0.5, y: 0.5, prompt: " " },
        { type: "link", x: 0.5, y: 0.5, url: "https://a.example" },
        { type: "link", x: 0.5, y: 0.5, url: "https://b.example" },
        { type: "link", x: 0.5, y: 0.5, url: "https://c.example" },
      ]);
      expect(bad.ok).toBe(false);
      expect(bad.issues.some((i) => i.includes("At most 5"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("safe zone"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("https://"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("between 2 and 4"))).toBe(true);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-5356: GIF / animated -> MP4 loop spec builder & validator            */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-5356: GIF / animated -> MP4 loop spec builder & validator", () => {
    it("rounds odd dimensions up to even and auto-loops short GIFs to >= 3s", () => {
      const built = buildAnimatedToMp4LoopSpec({
        sourceFormat: "gif",
        sourceWidth: 641,
        sourceHeight: 479,
        sourceDurationSec: 1.2,
        fps: 30,
      });
      expect(built.ok).toBe(true);
      if (built.ok) {
        expect(built.spec.container).toBe("mp4");
        expect(built.spec.codec).toBe("h264");
        expect(built.spec.pixelFormat).toBe("yuv420p");
        expect(built.spec.width).toBe(642);
        expect(built.spec.height).toBe(480);
        expect(built.spec.loopCount).toBe(3);
        expect(built.spec.outputDurationSec).toBeCloseTo(3.6);
        expect(built.spec.hasAudio).toBe(false);
        expect(built.spec.ffmpegArgs).toContain("+faststart");
      }
    });

    it("rejects incompatible codecs, pixel formats, odd sizes, bad fps, and over-long loops", () => {
      const bad = validateMp4LoopSpec({
        sourceFormat: "webp",
        container: "webm",
        codec: "vp9",
        pixelFormat: "yuv444p",
        sourceWidth: 641,
        sourceHeight: 481,
        sourceDurationSec: 10,
        loopCount: 7,
        fps: 10,
        fastStart: false,
      });
      expect(bad.ok).toBe(false);
      expect(bad.issues.some((i) => i.includes('container must be "mp4"'))).toBe(true);
      expect(bad.issues.some((i) => i.includes('codec must be "h264"'))).toBe(true);
      expect(bad.issues.some((i) => i.includes('pixelFormat must be "yuv420p"'))).toBe(true);
      expect(bad.issues.some((i) => i.includes("even integer"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("fps must be between"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("output duration"))).toBe(true);
      expect(bad.issues.some((i) => i.includes("fastStart"))).toBe(true);
    });
  });
});
