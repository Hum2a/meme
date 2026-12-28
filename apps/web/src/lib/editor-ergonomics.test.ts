import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALT_TRANSCRIPT_MAX_LENGTH,
  DEFAULT_DOUBLE_TAP_DELAY_MS,
  DEFAULT_DOUBLE_TAP_DISTANCE_PX,
  DEFAULT_FRAME_BUDGET_MS,
  DEFAULT_LONG_PRESS_MS,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_WORKING_COPY_MAX_EDGE,
  DEFAULT_WORKING_COPY_MAX_PIXELS,
  MIN_TOUCH_TARGET_PX,
  buildMemeAltTranscript,
  classifyTapGesture,
  computePinchGesture,
  computeTouchHitBox,
  createLayerCacheKey,
  evaluateFrameBudget,
  formatEditorAnnouncement,
  planWorkingCopySize,
} from "./editor-ergonomics";

describe("computePinchGesture", () => {
  it("zooms in when fingers spread apart and keeps midpoint anchored", () => {
    const result = computePinchGesture({
      startPoints: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      currentPoints: [
        { x: 50, y: 100 },
        { x: 250, y: 100 },
      ],
      startZoom: 1,
      startPan: { x: 0, y: 0 },
    });

    expect(result.isDegenerate).toBe(false);
    expect(result.scaleFactor).toBeCloseTo(2);
    expect(result.zoom).toBeCloseTo(2);
    expect(result.startMidpoint).toEqual({ x: 150, y: 100 });
    expect(result.currentMidpoint).toEqual({ x: 150, y: 100 });
    // Anchor math: 150 - (150 - 0) * 2 = -150
    expect(result.pan.x).toBeCloseTo(-150);
    expect(result.pan.y).toBeCloseTo(-100);
    expect(result.rotationDeltaDeg).toBeCloseTo(0);
  });

  it("clamps zoom to minZoom and maxZoom", () => {
    const zoomedOut = computePinchGesture({
      startPoints: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      currentPoints: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      startZoom: 0.5,
      startPan: { x: 0, y: 0 },
    });
    expect(zoomedOut.zoom).toBe(DEFAULT_MIN_ZOOM);

    const zoomedIn = computePinchGesture({
      startPoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      currentPoints: [
        { x: 0, y: 0 },
        { x: 500, y: 0 },
      ],
      startZoom: 2,
      startPan: { x: 0, y: 0 },
    });
    expect(zoomedIn.zoom).toBe(DEFAULT_MAX_ZOOM);
  });

  it("computes pan delta and rotation delta for two-finger drag and twist", () => {
    const result = computePinchGesture({
      startPoints: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      currentPoints: [
        { x: 50, y: 20 },
        { x: 50, y: 120 },
      ],
      startZoom: 1,
      startPan: { x: 10, y: 20 },
    });

    expect(result.zoom).toBeCloseTo(1);
    expect(result.panDelta).toEqual({ x: 0, y: 70 });
    expect(result.rotationDeltaDeg).toBeCloseTo(90);
  });

  it("clamps pan when panBounds are provided", () => {
    const result = computePinchGesture({
      startPoints: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      currentPoints: [
        { x: 500, y: -500 },
        { x: 600, y: -500 },
      ],
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      panBounds: { minX: -200, maxX: 200, minY: -100, maxY: 100 },
    });

    expect(result.pan).toEqual({ x: 200, y: -100 });
  });

  it("handles degenerate zero-distance start points safely", () => {
    const result = computePinchGesture({
      startPoints: [
        { x: 10, y: 10 },
        { x: 10, y: 10 },
      ],
      currentPoints: [
        { x: 20, y: 10 },
        { x: 40, y: 10 },
      ],
      startZoom: 1.5,
      startPan: { x: 5, y: 5 },
    });

    expect(result.isDegenerate).toBe(true);
    expect(result.zoom).toBe(1.5);
    expect(result.scaleFactor).toBe(1);
    expect(result.pan).toEqual({ x: 25, y: 5 });
  });
});

describe("computeTouchHitBox", () => {
  it("enlarges small handles to minimum 44px centered on the original rect", () => {
    const box = computeTouchHitBox({ x: 100, y: 100, width: 12, height: 12 });

    expect(MIN_TOUCH_TARGET_PX).toBe(44);
    expect(box.width).toBe(44);
    expect(box.height).toBe(44);
    expect(box.padX).toBe(16);
    expect(box.padY).toBe(16);
    expect(box.x).toBe(84);
    expect(box.y).toBe(84);
    expect(box.enlarged).toBe(true);
  });

  it("does not shrink handles that already meet the 44px minimum", () => {
    const box = computeTouchHitBox({ x: 10, y: 20, width: 60, height: 48 });

    expect(box.width).toBe(60);
    expect(box.height).toBe(48);
    expect(box.padX).toBe(0);
    expect(box.padY).toBe(0);
    expect(box.enlarged).toBe(false);
  });

  it("never allows minSizePx below 44px and scales correctly with zoom", () => {
    const box = computeTouchHitBox(
      { x: 50, y: 50, width: 10, height: 10 },
      { minSizePx: 20, zoom: 0.5 },
    );

    expect(box.effectiveMinSizePx).toBe(88);
    expect(box.width).toBe(88);
    expect(box.height).toBe(88);
    expect(box.x).toBe(11);
    expect(box.y).toBe(11);
  });
});

describe("classifyTapGesture", () => {
  it("classifies a short stationary press as a single tap", () => {
    const result = classifyTapGesture({
      startPoint: { x: 100, y: 100 },
      endPoint: { x: 102, y: 101 },
      startTimeMs: 1000,
      endTimeMs: 1090,
    });

    expect(result.kind).toBe("tap");
    expect(result.tapCount).toBe(1);
    expect(result.nextPreviousTap).toEqual({
      point: { x: 102, y: 101 },
      endTimeMs: 1090,
    });
  });

  it("classifies a second nearby tap within the delay window as double-tap", () => {
    const result = classifyTapGesture({
      startPoint: { x: 110, y: 105 },
      endPoint: { x: 110, y: 105 },
      startTimeMs: 1000 + DEFAULT_DOUBLE_TAP_DELAY_MS,
      endTimeMs: 1050 + DEFAULT_DOUBLE_TAP_DELAY_MS,
      previousTap: {
        point: { x: 100, y: 100 },
        endTimeMs: 1000,
      },
    });

    expect(result.kind).toBe("double-tap");
    expect(result.tapCount).toBe(2);
    expect(result.nextPreviousTap).toBeNull();
  });

  it("does not classify as double-tap if too far away or too late", () => {
    const tooFar = classifyTapGesture({
      startPoint: { x: 100 + DEFAULT_DOUBLE_TAP_DISTANCE_PX + 1, y: 100 },
      endPoint: { x: 100 + DEFAULT_DOUBLE_TAP_DISTANCE_PX + 1, y: 100 },
      startTimeMs: 1100,
      endTimeMs: 1150,
      previousTap: { point: { x: 100, y: 100 }, endTimeMs: 1000 },
    });
    expect(tooFar.kind).toBe("tap");

    const tooLate = classifyTapGesture({
      startPoint: { x: 100, y: 100 },
      endPoint: { x: 100, y: 100 },
      startTimeMs: 1000 + DEFAULT_DOUBLE_TAP_DELAY_MS + 1,
      endTimeMs: 1400,
      previousTap: { point: { x: 100, y: 100 }, endTimeMs: 1000 },
    });
    expect(tooLate.kind).toBe("tap");
  });

  it("classifies a stationary hold >= longPressMs as long-press", () => {
    const result = classifyTapGesture({
      startPoint: { x: 50, y: 50 },
      endPoint: { x: 53, y: 54 },
      startTimeMs: 0,
      endTimeMs: DEFAULT_LONG_PRESS_MS,
    });

    expect(result.kind).toBe("long-press");
    expect(result.nextPreviousTap).toBeNull();
  });

  it("classifies movement beyond tolerance as drag and cancelled gestures as cancel", () => {
    const drag = classifyTapGesture({
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 25, y: 0 },
      startTimeMs: 0,
      endTimeMs: 600,
    });
    expect(drag.kind).toBe("drag");
    expect(drag.nextPreviousTap).toBeNull();

    const cancel = classifyTapGesture({
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 0, y: 0 },
      startTimeMs: 0,
      endTimeMs: 50,
      cancelled: true,
    });
    expect(cancel.kind).toBe("cancel");
    expect(cancel.nextPreviousTap).toBeNull();
  });
});

describe("formatEditorAnnouncement", () => {
  it("formats polite announcements for canvas actions", () => {
    const moved = formatEditorAnnouncement({
      action: "layer_moved",
      label: "Top caption",
      x: 120.4,
      y: 44.8,
    });
    expect(moved).toEqual({
      message: "Moved Top caption to 120, 45.",
      politeness: "polite",
      role: "status",
    });

    const selected = formatEditorAnnouncement({
      action: "layer_selected",
      label: "Sticker",
      layerIndex: 1,
      layerCount: 3,
    });
    expect(selected.message).toBe("Selected Sticker, 2 of 3.");

    const zoom = formatEditorAnnouncement({ action: "zoom_changed", zoom: 1.5 });
    expect(zoom.message).toBe("Zoom set to 150%.");
  });

  it("formats assertive alert announcements for errors", () => {
    const err = formatEditorAnnouncement({
      action: "error",
      message: "  Export failed: network offline  ",
    });
    expect(err).toEqual({
      message: "Export failed: network offline",
      politeness: "assertive",
      role: "alert",
    });
  });

  it("supports custom messages and politeness overrides", () => {
    const custom = formatEditorAnnouncement({
      action: "custom",
      message: "Layer locked",
      politeness: "assertive",
    });
    expect(custom).toEqual({
      message: "Layer locked",
      politeness: "assertive",
      role: "alert",
    });
  });
});

describe("buildMemeAltTranscript", () => {
  it("orders captions by explicit order, then reading position (y, x)", () => {
    const result = buildMemeAltTranscript({
      templateName: "Drake Hotline Bling",
      captions: [
        { text: "Using memes", y: 300, region: "Bottom" },
        { text: "Writing plain docs", y: 50, region: "Top" },
        { text: "  ", y: 100 },
      ],
    });

    expect(result.captionCount).toBe(2);
    expect(result.truncated).toBe(false);
    expect(result.transcript).toBe(
      'Drake Hotline Bling meme. Top: "Writing plain docs" Bottom: "Using memes"',
    );
    expect(result.altText).toBe(result.transcript);
  });

  it("truncates altText at maxAltLength while preserving full transcript", () => {
    const longText = "word ".repeat(80);
    const result = buildMemeAltTranscript({
      templateName: "Long Meme",
      captions: [{ text: longText }],
      maxAltLength: 80,
    });

    expect(DEFAULT_ALT_TRANSCRIPT_MAX_LENGTH).toBe(250);
    expect(result.truncated).toBe(true);
    expect(result.altText.length).toBeLessThanOrEqual(80);
    expect(result.altText.endsWith("…")).toBe(true);
    expect(result.transcript.length).toBeGreaterThan(80);
  });

  it("handles memes with no captions gracefully", () => {
    const result = buildMemeAltTranscript({ captions: [] });
    expect(result.altText).toBe("Meme image.");
    expect(result.captionCount).toBe(0);
    expect(result.truncated).toBe(false);
  });
});

describe("planWorkingCopySize", () => {
  it("leaves images within budget untouched and never upscales", () => {
    const plan = planWorkingCopySize({ width: 1200, height: 800 });

    expect(plan).toEqual({
      exportWidth: 1200,
      exportHeight: 800,
      workingWidth: 1200,
      workingHeight: 800,
      scale: 1,
      shouldDownscale: false,
      pixelReductionRatio: 0,
    });
  });

  it("downscales large images to fit maxEdge while preserving aspect ratio and export size", () => {
    const plan = planWorkingCopySize({ width: 6000, height: 4000 });

    expect(DEFAULT_WORKING_COPY_MAX_EDGE).toBe(2048);
    expect(plan.exportWidth).toBe(6000);
    expect(plan.exportHeight).toBe(4000);
    expect(plan.shouldDownscale).toBe(true);
    expect(plan.workingWidth).toBe(2048);
    expect(plan.workingHeight).toBe(1365);
    expect(plan.workingWidth / plan.workingHeight).toBeCloseTo(6000 / 4000, 2);
    expect(plan.pixelReductionRatio).toBeGreaterThan(0.8);
  });

  it("respects maxPixels even when edges are within maxEdge", () => {
    const plan = planWorkingCopySize({
      width: 2000,
      height: 2000,
      maxEdge: 4000,
      maxPixels: 1_000_000,
    });

    expect(DEFAULT_WORKING_COPY_MAX_PIXELS).toBe(2048 * 2048);
    expect(plan.shouldDownscale).toBe(true);
    expect(plan.workingWidth).toBe(1000);
    expect(plan.workingHeight).toBe(1000);
    expect(plan.scale).toBeCloseTo(0.5);
  });
});

describe("evaluateFrameBudget", () => {
  it("reports ok status for frames comfortably inside budget", () => {
    const evalResult = evaluateFrameBudget({
      frameTimesMs: [8, 9, 10, 11, 10],
    });

    expect(evalResult.budgetMs).toBe(DEFAULT_FRAME_BUDGET_MS);
    expect(evalResult.status).toBe("ok");
    expect(evalResult.droppedFrames).toBe(0);
    expect(evalResult.shouldDegradeEffects).toBe(false);
    expect(evalResult.estimatedFps).toBeGreaterThan(90);
  });

  it("reports warning when utilization approaches budget without dropping frames", () => {
    const evalResult = evaluateFrameBudget({
      frameTimesMs: [14.5, 15, 15.2, 14.8],
    });

    expect(evalResult.status).toBe("warning");
    expect(evalResult.shouldDegradeEffects).toBe(false);
  });

  it("reports over-budget and recommends degrading effects when frames drop", () => {
    const evalResult = evaluateFrameBudget({
      frameTimesMs: [12, 14, 18, 22, 24],
    });

    expect(evalResult.status).toBe("over-budget");
    expect(evalResult.droppedFrames).toBe(3);
    expect(evalResult.maxFrameMs).toBe(24);
    expect(evalResult.shouldDegradeEffects).toBe(true);
  });

  it("handles empty sample arrays safely", () => {
    const evalResult = evaluateFrameBudget({ frameTimesMs: [] });
    expect(evalResult.sampleCount).toBe(0);
    expect(evalResult.status).toBe("ok");
    expect(evalResult.estimatedFps).toBe(0);
  });
});

describe("createLayerCacheKey", () => {
  it("produces identical keys regardless of style object property order", () => {
    const keyA = createLayerCacheKey({
      id: "layer-1",
      type: "text",
      width: 400,
      height: 120,
      content: "Hello world",
      style: { color: "#fff", fontSize: 42, bold: true },
    });
    const keyB = createLayerCacheKey({
      id: "layer-1",
      type: "text",
      width: 400,
      height: 120,
      content: "Hello world",
      style: { bold: true, color: "#fff", fontSize: 42 },
    });

    expect(keyA).toBe(keyB);
    expect(keyA.startsWith("layer:text:layer-1:")).toBe(true);
  });

  it("changes key when any visual property changes", () => {
    const base = {
      id: "layer-1",
      type: "text",
      width: 400,
      height: 120,
      dpr: 2,
      content: "Hello",
      style: { color: "#ffffff" },
    };

    const k1 = createLayerCacheKey(base);
    const k2 = createLayerCacheKey({ ...base, content: "Hello!" });
    const k3 = createLayerCacheKey({ ...base, dpr: 1 });
    const k4 = createLayerCacheKey({ ...base, style: { color: "#000000" } });

    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);
  });
});
