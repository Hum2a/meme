import { describe, expect, it } from "vitest";
import {
  AI_IMAGE_STYLE_IDS,
  AI_IMAGE_STYLE_PRESETS,
  BASE_NO_TEXT_NEGATIVE_TOKENS,
  buildAiProvenanceEnvelope,
  buildBaseImageGenSpec,
  buildCharacterReferenceSpec,
  buildComicPanelBatchSpec,
  buildGenerationRetryPlan,
  buildImageEditSpec,
  buildPartialGenerationManifest,
  buildQuickFixPassSpec,
  buildSeedRerunPlan,
  buildStickerCutoutSpec,
  deriveDeterministicSeed,
  getAiImageStylePreset,
  normalizeImageSeed,
  planOutpaintBounds,
  stripBakedCaptionText,
  validateInpaintMaskSpec,
} from "./ai-image-gen";
import { checkCopyrightPrompt } from "./ai-policy";
import { DEFAULT_AI_SPEND_CAP_USD } from "./policy";
import { screenAiPrompt } from "./safety";

describe("@meme/shared ai-image-gen", () => {
  describe("AI_IMAGE_STYLE_PRESETS (PRJ-4689)", () => {
    it("exposes all six required style presets with safe original descriptors", () => {
      expect(AI_IMAGE_STYLE_IDS).toEqual([
        "photo",
        "cartoon",
        "anime",
        "pixel",
        "sticker",
        "3d-render",
      ]);

      for (const id of AI_IMAGE_STYLE_IDS) {
        const preset = getAiImageStylePreset(id);
        expect(preset).toBe(AI_IMAGE_STYLE_PRESETS[id]);
        expect(preset.id).toBe(id);
        expect(preset.label.length).toBeGreaterThan(0);
        expect(preset.promptSuffix.length).toBeGreaterThan(10);
        expect(preset.negativeTokens.length).toBeGreaterThan(0);
        expect(preset.guidanceScale).toBeGreaterThan(0);
        expect(preset.recommendedSteps).toBeGreaterThan(0);
        expect(screenAiPrompt(preset.promptSuffix)).toEqual({ ok: true });
        expect(checkCopyrightPrompt(preset.promptSuffix).flagged).toBe(false);
      }

      expect(AI_IMAGE_STYLE_PRESETS.sticker.supportsTransparency).toBe(true);
      expect(AI_IMAGE_STYLE_PRESETS.photo.supportsTransparency).toBe(false);
    });
  });

  describe("stripBakedCaptionText & buildBaseImageGenSpec (PRJ-4685)", () => {
    it("strips quoted and directive caption text while preserving visual scene", () => {
      const result = stripBakedCaptionText(
        'A tired frog sipping espresso at a desk, with text "MONDAY AGAIN", in impact font'
      );
      expect(result.hadBakedTextRequest).toBe(true);
      expect(result.strippedSegments.length).toBeGreaterThanOrEqual(2);
      expect(result.cleanPrompt).toBe("A tired frog sipping espresso at a desk");
    });

    it("strips top/bottom caption lines cleanly", () => {
      const result = stripBakedCaptionText(
        'A dramatic pigeon on a balcony, top text: "WHO ATE MY FRIES", bottom text: "CONFESS"'
      );
      expect(result.hadBakedTextRequest).toBe(true);
      expect(result.cleanPrompt).toBe("A dramatic pigeon on a balcony");
    });

    it("leaves pure visual prompts untouched", () => {
      const result = stripBakedCaptionText("Cozy orange cat staring at a glowing monitor");
      expect(result.hadBakedTextRequest).toBe(false);
      expect(result.strippedSegments).toEqual([]);
      expect(result.cleanPrompt).toBe("Cozy orange cat staring at a glowing monitor");
    });

    it("builds a spec enforcing no-text negatives and $0 default spend gate", () => {
      const res = buildBaseImageGenSpec({
        prompt: 'A surprised raccoon holding a laptop with caption "PROD IS DOWN"',
        style: "cartoon",
        width: 1080,
        height: 1350,
        seed: 42,
        quality: "draft",
        negativeTokens: ["blurry", "Text"],
        provider: "mock-sandbox",
        model: "sandbox-v1",
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.spec.mode).toBe("text-to-image");
      expect(res.spec.cleanPrompt).toBe("A surprised raccoon holding a laptop");
      expect(res.spec.hadBakedTextRequest).toBe(true);
      expect(res.spec.noTextEnforced).toBe(true);
      for (const token of BASE_NO_TEXT_NEGATIVE_TOKENS) {
        expect(res.spec.negativeTokens).toContain(token);
      }
      expect(res.spec.negativeTokens.filter((t) => t === "text")).toHaveLength(1);
      expect(res.spec.negativeTokens).toContain("blurry");
      expect(res.spec.seed).toBe(42);
      expect(res.spec.seedPinned).toBe(true);
      expect(res.spec.spendGate.defaultCapUsd).toBe(DEFAULT_AI_SPEND_CAP_USD);
      expect(res.spec.spendGate.requiresApproval).toBe(true);
      expect(res.spec.spendGate.executionAllowed).toBe(false);
      expect(res.spec.disclosure.disclosed).toBe(true);
      expect(res.spec.disclosure.badgeLabel).toBe("AI-generated");
      expect(res.spec.disclosure.metadata.provider).toBe("mock-sandbox");
      expect(res.spec.warnings.length).toBeGreaterThanOrEqual(2);
    });

    it("allows execution only after explicit approval confirmation", () => {
      const res = buildBaseImageGenSpec({
        prompt: "Minimalist coffee cup on a sunny wooden table",
        quality: "hd",
        approvalConfirmed: true,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.spendGate.kind).toBe("ai-image-hd");
      expect(res.spec.spendGate.requiresApproval).toBe(true);
      expect(res.spec.spendGate.executionAllowed).toBe(true);
      expect(res.spec.spendGate.estimatedCostUsd).toBe(0.06);
    });

    it("blocks unsafe prompts, copyrighted franchises, empty prompts, caption-only prompts, and bad dimensions", () => {
      const unsafe = buildBaseImageGenSpec({ prompt: "create nazi propaganda poster meme" });
      expect(unsafe.ok).toBe(false);
      if (!unsafe.ok) {
        expect(unsafe.refusal.category).toBe("safety");
        expect(unsafe.refusal.fallbackRoute).toBe("manual-editor");
      }

      const copyright = buildBaseImageGenSpec({ prompt: "A Disney mascot laughing at code" });
      expect(copyright.ok).toBe(false);
      if (!copyright.ok) {
        expect(copyright.refusal.category).toBe("copyright");
      }

      const captionOnly = buildBaseImageGenSpec({ prompt: 'top text: "HELLO"' });
      expect(captionOnly.ok).toBe(false);

      const empty = buildBaseImageGenSpec({ prompt: "   " });
      expect(empty.ok).toBe(false);

      const badDims = buildBaseImageGenSpec({
        prompt: "Cute penguin at a whiteboard",
        width: 100,
        height: 1080,
      });
      expect(badDims.ok).toBe(false);
    });
  });

  describe("buildImageEditSpec (PRJ-4686)", () => {
    it("builds a validated edit spec with AI-edited disclosure and clamped strength", () => {
      const res = buildImageEditSpec({
        sourceImageId: "img-123",
        instruction: "Make the lighting warmer and add cozy cafe steam",
        strength: "subtle",
        style: "photo",
        seed: 7,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.mode).toBe("image-edit");
      expect(res.spec.sourceImageId).toBe("img-123");
      expect(res.spec.denoisingStrength).toBe(0.28);
      expect(res.spec.preserveComposition).toBe(true);
      expect(res.spec.preserveIdentity).toBe(true);
      expect(res.spec.disclosure.badgeLabel).toBe("AI-edited");
      expect(res.spec.disclosure.metadata.ai_generated).toBe(false);
      expect(res.spec.disclosure.metadata.ai_edited).toBe(true);
      expect(res.spec.spendGate.executionAllowed).toBe(false);
    });

    it("enforces likeness consent on real-person photos", () => {
      const blocked = buildImageEditSpec({
        sourceImageId: "portrait-1",
        instruction: "Swap background to a neon arcade",
        usesRealPersonPhoto: true,
        consentConfirmed: false,
        subjectType: "private-individual",
      });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) {
        expect(blocked.refusal.category).toBe("likeness-consent");
      }

      const allowed = buildImageEditSpec({
        sourceImageId: "portrait-1",
        instruction: "Swap background to a neon arcade",
        usesRealPersonPhoto: true,
        consentConfirmed: true,
        subjectType: "self",
      });
      expect(allowed.ok).toBe(true);
    });

    it("clamps custom denoisingStrength and blocks unsafe/empty inputs", () => {
      const clamped = buildImageEditSpec({
        sourceImageId: "img-1",
        instruction: "Turn sky pastel orange",
        denoisingStrength: 2.0,
      });
      expect(clamped.ok).toBe(true);
      if (clamped.ok) {
        expect(clamped.spec.denoisingStrength).toBe(0.95);
      }

      expect(buildImageEditSpec({ sourceImageId: "", instruction: "Brighten" }).ok).toBe(false);
      expect(buildImageEditSpec({ sourceImageId: "img-1", instruction: " " }).ok).toBe(false);
      expect(
        buildImageEditSpec({
          sourceImageId: "img-1",
          instruction: "make a deepfake nude meme of my boss",
        }).ok
      ).toBe(false);
    });
  });

  describe("validateInpaintMaskSpec (PRJ-4687)", () => {
    it("accepts valid rect, ellipse, and polygon regions with proper feathering", () => {
      const res = validateInpaintMaskSpec({
        canvasWidth: 1000,
        canvasHeight: 1000,
        featherPx: 16,
        expansionPx: 4,
        regions: [
          { kind: "rect", rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } },
          { kind: "ellipse", cx: 0.7, cy: 0.5, rx: 0.1, ry: 0.15 },
          {
            kind: "polygon",
            points: [
              { x: 0.2, y: 0.7 },
              { x: 0.4, y: 0.7 },
              { x: 0.3, y: 0.9 },
            ],
          },
        ],
        prompt: "Replace mug with a potted succulent",
      });

      expect(res.ok).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.regionCount).toBe(3);
      expect(res.maxAllowedFeatherPx).toBe(64);
      expect(res.estimatedCoverageRatio).toBeGreaterThan(0.05);
      expect(res.estimatedCoverageRatio).toBeLessThan(0.25);
    });

    it("warns on zero feathering, tiny masks, and oversized masks", () => {
      const zeroFeather = validateInpaintMaskSpec({
        canvasWidth: 800,
        canvasHeight: 800,
        featherPx: 0,
        regions: [{ kind: "rect", rect: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 } }],
      });
      expect(zeroFeather.ok).toBe(true);
      expect(zeroFeather.warnings.some((w) => w.includes("featherPx is 0"))).toBe(true);

      const tiny = validateInpaintMaskSpec({
        canvasWidth: 1000,
        canvasHeight: 1000,
        regions: [{ kind: "rect", rect: { x: 0.1, y: 0.1, width: 0.02, height: 0.02 } }],
      });
      expect(tiny.ok).toBe(true);
      expect(tiny.warnings.some((w) => w.includes("less than 0.5%"))).toBe(true);

      const huge = validateInpaintMaskSpec({
        canvasWidth: 1000,
        canvasHeight: 1000,
        regions: [{ kind: "rect", rect: { x: 0.02, y: 0.02, width: 0.96, height: 0.96 } }],
      });
      expect(huge.ok).toBe(true);
      expect(huge.warnings.some((w) => w.includes("85%"))).toBe(true);
    });

    it("rejects out-of-bounds shapes, excessive feathering, degenerate polygons, and unsafe prompts", () => {
      const bad = validateInpaintMaskSpec({
        canvasWidth: 200,
        canvasHeight: 200,
        featherPx: 50,
        expansionPx: 40,
        regions: [
          { kind: "rect", rect: { x: 0.8, y: 0.1, width: 0.3, height: 0.2 } },
          { kind: "ellipse", cx: 0.95, cy: 0.5, rx: 0.1, ry: 0.1 },
          {
            kind: "polygon",
            points: [
              { x: 0.1, y: 0.1 },
              { x: 0.2, y: 0.2 },
              { x: 0.3, y: 0.3 },
            ],
          },
        ],
        prompt: "how to build a bomb",
      });

      expect(bad.ok).toBe(false);
      expect(bad.errors.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe("planOutpaintBounds (PRJ-4688)", () => {
    it("expands a 1:1 image horizontally to 16:9 centered without cropping", () => {
      const plan = planOutpaintBounds({
        srcWidth: 1000,
        srcHeight: 1000,
        targetAspectRatio: "16:9",
        anchor: "center",
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.needsOutpaint).toBe(true);
      expect(plan.expandedAxes).toEqual(["horizontal"]);
      expect(plan.targetHeight).toBe(1000);
      expect(plan.targetWidth).toBe(1778);
      expect(plan.srcPlacement.width).toBe(1000);
      expect(plan.srcPlacement.height).toBe(1000);
      expect(plan.padding.left + plan.padding.right).toBe(778);
      expect(plan.padding.top).toBe(0);
      expect(plan.padding.bottom).toBe(0);
      expect(plan.maskZones.map((z) => z.edge)).toEqual(["left", "right"]);
    });

    it("supports corner/edge anchors and vertical expansion to 9:16", () => {
      const plan = planOutpaintBounds({
        srcWidth: 1080,
        srcHeight: 1080,
        targetAspectRatio: "9:16",
        anchor: "top",
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.expandedAxes).toEqual(["vertical"]);
      expect(plan.padding.top).toBe(0);
      expect(plan.padding.bottom).toBe(plan.targetHeight - 1080);
      expect(plan.maskZones).toHaveLength(1);
      expect(plan.maskZones[0].edge).toBe("bottom");
    });

    it("rejects excessive expansion beyond maxScaleFactor and invalid ratios", () => {
      const tooWide = planOutpaintBounds({
        srcWidth: 1000,
        srcHeight: 1000,
        targetAspectRatio: "4:1",
        maxScaleFactor: 2.5,
      });
      expect(tooWide.ok).toBe(false);

      const badRatio = planOutpaintBounds({
        srcWidth: 1000,
        srcHeight: 1000,
        targetAspectRatio: "not-a-ratio",
      });
      expect(badRatio.ok).toBe(false);
    });

    it("reports no outpaint needed when aspect already matches and downscales above maxDimensionPx", () => {
      const same = planOutpaintBounds({
        srcWidth: 1080,
        srcHeight: 1080,
        targetAspectRatio: 1,
      });
      expect(same.ok).toBe(true);
      if (same.ok) {
        expect(same.needsOutpaint).toBe(false);
        expect(same.maskZones).toEqual([]);
      }

      const huge = planOutpaintBounds({
        srcWidth: 3000,
        srcHeight: 3000,
        targetAspectRatio: "16:9",
        maxDimensionPx: 2048,
      });
      expect(huge.ok).toBe(true);
      if (huge.ok) {
        expect(huge.targetWidth).toBe(2048);
        expect(huge.warnings.length).toBeGreaterThan(0);
      }
    });
  });

  describe("buildCharacterReferenceSpec (PRJ-4690)", () => {
    it("produces deterministic character token and normalizes reference weights", () => {
      const res = buildCharacterReferenceSpec({
        characterName: "Byte the Owl",
        characterDescription: "Small teal owl wearing round glasses and a mustard scarf",
        style: "cartoon",
        seed: 99,
        references: [
          { assetId: "ref-face", role: "identity", weight: 1.5 },
          { assetId: "ref-scarf", role: "outfit" },
        ],
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.characterToken).toMatch(/^char-byte-the-owl-[0-9a-f]{6}$/);
      expect(res.spec.references[0].weight).toBe(1);
      expect(res.spec.references[1].weight).toBe(0.7);
      expect(res.spec.consistencyPromptAnchor).toContain(res.spec.characterToken);
      expect(res.spec.spendGate.executionAllowed).toBe(false);
      expect(res.spec.disclosure.badgeLabel).toBe("AI-generated");
    });

    it("warns when identity reference is missing and blocks unconsented real-person refs", () => {
      const warn = buildCharacterReferenceSpec({
        characterName: "Desk Frog",
        characterDescription: "Cheerful frog wearing a hoodie",
        references: [{ assetId: "ref-hoodie", role: "outfit" }],
      });
      expect(warn.ok).toBe(true);
      if (warn.ok) {
        expect(warn.spec.warnings.some((w) => w.includes("identity"))).toBe(true);
      }

      const blocked = buildCharacterReferenceSpec({
        characterName: "Friend Avatar",
        characterDescription: "Cartoon avatar",
        references: [
          {
            assetId: "photo-9",
            role: "identity",
            usesRealPersonPhoto: true,
            consentConfirmed: false,
          },
        ],
      });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) {
        expect(blocked.refusal.category).toBe("likeness-consent");
      }
    });
  });

  describe("seed control & buildSeedRerunPlan (PRJ-4691)", () => {
    it("normalizes seeds to uint32 and derives repeatable child seeds", () => {
      expect(normalizeImageSeed(undefined)).toEqual({ seed: 0, pinned: false });
      expect(normalizeImageSeed(Number.NaN)).toEqual({ seed: 0, pinned: false });
      expect(normalizeImageSeed(-1)).toEqual({ seed: 0xffffffff, pinned: true });
      expect(normalizeImageSeed(123.9)).toEqual({ seed: 123, pinned: true });

      const a = deriveDeterministicSeed(42, "panel:0");
      const b = deriveDeterministicSeed(42, "panel:0");
      const c = deriveDeterministicSeed(42, "panel:1");
      expect(a).toBe(b);
      expect(a).not.toBe(c);
    });

    it("plans exact, increment, offset, and unique batch reruns with cost gating", () => {
      const exact = buildSeedRerunPlan({ baseSeed: 777, mode: "exact" });
      expect(exact.seeds).toEqual([777]);
      expect(exact.reproducible).toBe(true);

      const drifted = buildSeedRerunPlan({
        baseSeed: 777,
        mode: "exact",
        promptChanged: true,
      });
      expect(drifted.reproducible).toBe(false);

      const inc = buildSeedRerunPlan({ baseSeed: 0xffffffff, mode: "increment" });
      expect(inc.seeds).toEqual([0]);

      const off = buildSeedRerunPlan({ baseSeed: 100, mode: "offset", offset: 25 });
      expect(off.seeds).toEqual([125]);

      const batch = buildSeedRerunPlan({ baseSeed: 55, mode: "batch", count: 4, quality: "draft" });
      expect(batch.seeds).toHaveLength(4);
      expect(new Set(batch.seeds).size).toBe(4);
      expect(batch.spendGate.unitCount).toBe(4);
      expect(batch.spendGate.estimatedCostUsd).toBe(0.08);
      expect(batch.spendGate.executionAllowed).toBe(false);
    });
  });

  describe("buildQuickFixPassSpec (PRJ-4692)", () => {
    it("builds conservative repair specs with validated regions and negative anatomy tokens", () => {
      const res = buildQuickFixPassSpec({
        sourceImageId: "gen-42",
        target: "hands",
        regions: [{ x: 0.4, y: 0.5, width: 0.18, height: 0.18 }],
        canvasWidth: 1080,
        canvasHeight: 1080,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.mode).toBe("quick-fix-pass");
      expect(res.spec.denoisingStrength).toBe(0.38);
      expect(res.spec.negativeTokens).toContain("extra fingers");
      expect(res.spec.preserveOriginalComposition).toBe(true);
      expect(res.spec.maskValidation?.ok).toBe(true);
      expect(res.spec.disclosure.badgeLabel).toBe("AI-edited");
    });

    it("rejects out-of-bounds region boxes and unconsented real-person photos", () => {
      const badBox = buildQuickFixPassSpec({
        sourceImageId: "gen-42",
        target: "face",
        regions: [{ x: 0.9, y: 0.1, width: 0.3, height: 0.2 }],
      });
      expect(badBox.ok).toBe(false);

      const noConsent = buildQuickFixPassSpec({
        sourceImageId: "photo-1",
        target: "eyes",
        usesRealPersonPhoto: true,
        consentConfirmed: false,
      });
      expect(noConsent.ok).toBe(false);
      if (!noConsent.ok) {
        expect(noConsent.refusal.category).toBe("likeness-consent");
      }
    });
  });

  describe("buildStickerCutoutSpec (PRJ-4693)", () => {
    it("builds transparent PNG cutout specs with computed safe content size", () => {
      const res = buildStickerCutoutSpec({
        subject: "happy dumpling holding a tiny keyboard",
        size: 512,
        outlinePx: 12,
        outlineColorHex: "#FFFFFF",
        paddingPx: 20,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.outputFormat).toBe("png");
      expect(res.spec.transparentBackground).toBe(true);
      expect(res.spec.alphaChannel).toBe(true);
      expect(res.spec.backgroundRemovalPass).toBe(true);
      expect(res.spec.safeContentSizePx).toBe(448);
      expect(res.spec.disclosure.badgeLabel).toBe("AI-generated");
      expect(res.spec.spendGate.executionAllowed).toBe(false);
    });

    it("validates hex outline color, margin room, and warns on opaque styles", () => {
      const opaque = buildStickerCutoutSpec({
        subject: "tiny espresso mug",
        style: "photo",
      });
      expect(opaque.ok).toBe(true);
      if (opaque.ok) {
        expect(opaque.spec.warnings.some((w) => w.includes("opaque"))).toBe(true);
      }

      expect(
        buildStickerCutoutSpec({
          subject: "tiny mug",
          outlineColorHex: "white",
        }).ok
      ).toBe(false);

      expect(
        buildStickerCutoutSpec({
          subject: "tiny mug",
          size: 256,
          paddingPx: 100,
          outlinePx: 16,
        }).ok
      ).toBe(false);
    });
  });

  describe("buildComicPanelBatchSpec (PRJ-4694)", () => {
    it("reuses panel-layouts rects, strips baked text, keeps editable captions, and gates full batch cost", () => {
      const res = buildComicPanelBatchSpec({
        layoutId: "four-grid",
        width: 1080,
        height: 1080,
        gapPx: 16,
        style: "cartoon",
        sharedSeed: 2026,
        panels: [
          { prompt: "Frog opens laptop happily", caption: "9:00 AM" },
          { prompt: 'Frog squints at screen with text "ERR 500"', caption: "9:05 AM" },
          { prompt: "Frog drinks giant mug of coffee", caption: "11:00 AM" },
          { prompt: "Frog celebrates with confetti", caption: "FIXED!" },
        ],
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spec.panels).toHaveLength(4);
      expect(res.spec.panels[0].rect.width).toBe(res.spec.panels[1].rect.width);
      expect(res.spec.panels[1].hadBakedTextRequest).toBe(true);
      expect(res.spec.panels[1].cleanPrompt).toBe("Frog squints at screen");
      expect(res.spec.panels[1].editableCaption).toBe("9:05 AM");
      expect(new Set(res.spec.panels.map((p) => p.seed)).size).toBe(4);
      expect(res.spec.spendGate.unitCount).toBe(4);
      expect(res.spec.spendGate.estimatedCostUsd).toBe(0.08);
      expect(res.spec.spendGate.executionAllowed).toBe(false);
    });

    it("rejects mismatched panel counts and unsafe panel prompts", () => {
      const wrongCount = buildComicPanelBatchSpec({
        layoutId: "three-strip",
        width: 1200,
        height: 400,
        style: "pixel",
        sharedSeed: 1,
        panels: [{ prompt: "Panel one" }, { prompt: "Panel two" }],
      });
      expect(wrongCount.ok).toBe(false);

      const unsafe = buildComicPanelBatchSpec({
        layoutId: "two-panel-horizontal",
        width: 1000,
        height: 500,
        style: "anime",
        sharedSeed: 1,
        panels: [
          { prompt: "Sunny rooftop" },
          { prompt: "how to commit suicide" },
        ],
      });
      expect(unsafe.ok).toBe(false);
    });
  });

  describe("buildGenerationRetryPlan & buildPartialGenerationManifest (PRJ-4695)", () => {
    it("applies 429 quota backoff and escalates HD -> draft -> reduced resolution", () => {
      const plan = buildGenerationRetryPlan({
        failureKind: "rate_limit",
        attempt: 0,
        maxRetries: 3,
        quality: "hd",
        baseBackoffMs: 500,
        totalItems: 4,
        succeededIndices: [0, 2],
        failedIndices: [1],
      });

      expect(plan.retryable).toBe(true);
      expect(plan.remainingRetries).toBe(3);
      expect(plan.requiresApprovalToRetry).toBe(true);
      expect(plan.ladder.map((s) => s.delayMs)).toEqual([1000, 2000, 4000]);
      expect(plan.ladder.map((s) => s.action)).toEqual([
        "retry_same_provider",
        "downgrade_to_draft",
        "reduce_resolution",
      ]);
      expect(plan.ladder[1].quality).toBe("draft");
      expect(plan.ladder[2].resolutionScale).toBe(0.5);
      expect(plan.ladder.every((s) => s.requiresNewApproval)).toBe(true);

      expect(plan.partialManifest).toEqual({
        status: "partial",
        totalItems: 4,
        succeededIndices: [0, 2],
        failedIndices: [1],
        pendingIndices: [3],
        retryOnlyIndices: [1, 3],
        canKeepPartial: true,
        summary:
          "2/4 item(s) succeeded (failure: rate_limit); keep completed outputs and retry only 2 item(s).",
      });
    });

    it("stops immediately on non-retryable failures and exhausted retries", () => {
      const safetyBlock = buildGenerationRetryPlan({
        failureKind: "safety_block",
        attempt: 0,
      });
      expect(safetyBlock.retryable).toBe(false);
      expect(safetyBlock.recommendedAction).toBe("manual_editor_fallback");
      expect(safetyBlock.ladder).toEqual([]);

      const exhausted = buildGenerationRetryPlan({
        failureKind: "timeout",
        attempt: 3,
        maxRetries: 3,
      });
      expect(exhausted.retryable).toBe(false);
      expect(exhausted.nextDelayMs).toBeNull();
      expect(exhausted.recommendedAction).toBe("manual_editor_fallback");
    });

    it("builds complete and failed manifests accurately", () => {
      const complete = buildPartialGenerationManifest({
        totalItems: 2,
        succeededIndices: [1, 0, 0],
        failedIndices: [],
      });
      expect(complete.status).toBe("complete");
      expect(complete.canKeepPartial).toBe(false);
      expect(complete.retryOnlyIndices).toEqual([]);

      const failed = buildPartialGenerationManifest({
        totalItems: 2,
        succeededIndices: [],
        failedIndices: [0, 1],
      });
      expect(failed.status).toBe("failed");
      expect(failed.canKeepPartial).toBe(false);
      expect(failed.retryOnlyIndices).toEqual([0, 1]);
    });
  });

  describe("buildAiProvenanceEnvelope (PRJ-4696)", () => {
    it("emits C2PA-aligned provenance, hashes prompts, and enables watermark for AI-generated assets", () => {
      const secretPrompt = "private humorous cat prompt about spreadsheets";
      const envelope = buildAiProvenanceEnvelope({
        isAiGenerated: true,
        isAiEdited: false,
        provider: "mock-sandbox",
        model: "sandbox-v1",
        seed: 4242,
        prompt: secretPrompt,
        style: "cartoon",
        createdAtIso: "2026-12-29T18:00:00.000Z",
        operation: "text-to-image",
      });

      expect(envelope.version).toBe("meme-ai-provenance.v1");
      expect(envelope.disclosure.badgeLabel).toBe("AI-generated");
      expect(envelope.c2paLike.digitalSourceType).toBe("trainedAlgorithmicMedia");
      expect(envelope.c2paLike.promptHash).toMatch(/^fnv1a32:[0-9a-f]{8}$/);
      expect(envelope.watermark.enabled).toBe(true);
      expect(envelope.watermark.removableByUser).toBe(false);
      expect(envelope.exportHeaders["X-AI-Disclosure"]).toBe("AI-generated");
      expect(envelope.exportHeaders["X-AI-Seed"]).toBe("4242");
      expect(envelope.metadataFields.ai_generated).toBe("true");
      expect(JSON.stringify(envelope)).not.toContain(secretPrompt);

      // Deterministic for identical inputs
      const second = buildAiProvenanceEnvelope({
        isAiGenerated: true,
        isAiEdited: false,
        provider: "mock-sandbox",
        model: "sandbox-v1",
        seed: 4242,
        prompt: secretPrompt,
        style: "cartoon",
        createdAtIso: "2026-12-29T18:00:00.000Z",
        operation: "text-to-image",
      });
      expect(second.provenanceId).toBe(envelope.provenanceId);
    });

    it("distinguishes AI-edited composite media and non-AI human media", () => {
      const edited = buildAiProvenanceEnvelope({
        isAiGenerated: false,
        isAiEdited: true,
        parentAssetId: "orig-1",
      });
      expect(edited.c2paLike.digitalSourceType).toBe("compositeWithTrainedAlgorithmicMedia");
      expect(edited.disclosure.badgeLabel).toBe("AI-edited");
      expect(edited.watermark.enabled).toBe(true);
      expect(edited.metadataFields.parent_asset_id).toBe("orig-1");

      const manual = buildAiProvenanceEnvelope({
        isAiGenerated: false,
        isAiEdited: false,
      });
      expect(manual.c2paLike.digitalSourceType).toBe("humanCaptured");
      expect(manual.disclosure.disclosed).toBe(false);
      expect(manual.watermark.enabled).toBe(false);
      expect(manual.watermark.removableByUser).toBe(true);
      expect(manual.exportHeaders["X-AI-Disclosure"]).toBe("none");
    });
  });
});
