import { describe, expect, it, vi } from "vitest";
import {
  BREAKPOINTS_PX,
  CONTRAST_TOKEN_MAP,
  DEFAULT_NOTIFICATION_COOLDOWN_MS,
  ERGONOMIC_TARGET_PX,
  HAPTIC_PATTERNS,
  LOW_END_ANDROID_PERF_BUDGET,
  MIN_WCAG_TARGET_PX,
  NOTIFICATION_OPT_IN_STORAGE_KEY,
  PERFORMANCE_BUDGETS,
  REFLOW_VIEWPORT_WIDTH_PX,
  applyAppBadge,
  auditContrastTokenPalette,
  buildFormFieldA11yDescriptor,
  buildMotionCssVars,
  buildSafeAreaCssPadding,
  checkPerformanceBudget,
  classifyThumbZone,
  computeFocusTrapOrder,
  computeSafeAreaInsets,
  detectPerformanceTier,
  evaluateNotificationOptIn,
  evaluateReflow,
  evaluateTouchTargets,
  evaluateVisibleFocus,
  evaluateVttReadability,
  formatTranscript,
  formatVttTimestamp,
  getActiveVttCues,
  parseVttTimestamp,
  parseWebVtt,
  prefersReducedMotion,
  recordNotificationPromptOutcome,
  resolveAppBadgeCount,
  resolveBottomBarLayout,
  resolveContrastTokens,
  resolveFocusTrapNextIndex,
  resolveMotionConfig,
  resolveResponsiveLayout,
  serializeWebVtt,
  triggerSafeHaptic,
  validateLandmarks,
  validateLiveRegions,
} from "./a11y-mobile-suite";
import type { PwaStorageLike } from "./pwa";

function createMemoryStorage(): PwaStorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe("focus trap order & visible focus helper", () => {
  it("orders positive tabindex ascending before zero tabindex and skips non-focusable nodes", () => {
    const order = computeFocusTrapOrder([
      { id: "a", tabIndex: 0 },
      { id: "skip-disabled", disabled: true },
      { id: "skip-hidden", hidden: true },
      { id: "skip-inert", inert: true },
      { id: "skip-aria", ariaHidden: true },
      { id: "skip-neg", tabIndex: -1 },
      { id: "p2", tabIndex: 2 },
      { id: "p1", tabIndex: 1 },
      { id: "b" },
      { id: "p1-b", tabIndex: 1 },
    ]);
    expect(order).toEqual(["p1", "p1-b", "p2", "a", "b"]);
  });

  it("wraps focus forward and backward cleanly inside a trap", () => {
    const ids = ["close", "input", "save"];
    expect(resolveFocusTrapNextIndex(ids, null, "forward")).toEqual({
      targetId: "close",
      index: 0,
      wrapped: false,
    });
    expect(resolveFocusTrapNextIndex(ids, null, "backward")).toEqual({
      targetId: "save",
      index: 2,
      wrapped: false,
    });
    expect(resolveFocusTrapNextIndex(ids, "save", "forward")).toEqual({
      targetId: "close",
      index: 0,
      wrapped: true,
    });
    expect(resolveFocusTrapNextIndex(ids, "close", "backward")).toEqual({
      targetId: "save",
      index: 2,
      wrapped: true,
    });
    expect(resolveFocusTrapNextIndex([], "a", "forward")).toEqual({
      targetId: null,
      index: -1,
      wrapped: false,
    });
  });

  it("validates focus ring thickness, contrast, and sticky-chrome obstruction", () => {
    const pass = evaluateVisibleFocus({
      outlineWidthPx: 2,
      outlineColor: "#818cf8",
      backgroundColor: "#09090b",
      targetRect: { x: 10, y: 120, width: 100, height: 40 },
      viewportHeight: 600,
      stickyTopInsetPx: 64,
      stickyBottomInsetPx: 64,
    });
    expect(pass.pass).toBe(true);
    expect(pass.contrast).toBeGreaterThanOrEqual(3);

    const obscured = evaluateVisibleFocus({
      outlineWidthPx: 2,
      outlineColor: "#818cf8",
      backgroundColor: "#09090b",
      targetRect: { x: 10, y: 50, width: 100, height: 40 },
      viewportHeight: 600,
      stickyTopInsetPx: 64,
    });
    expect(obscured.pass).toBe(false);
    expect(obscured.notObscured).toBe(false);

    const weak = evaluateVisibleFocus({
      outlineWidthPx: 1,
      outlineColor: "#27272a",
      backgroundColor: "#09090b",
    });
    expect(weak.pass).toBe(false);
    expect(weak.meetsAppearance).toBe(false);
    expect(weak.reasons.length).toBeGreaterThanOrEqual(2);
  });
});

describe("screen-reader landmark & live-region validator", () => {
  it("passes valid semantic landmarks with unique duplicate nav labels", () => {
    const report = validateLandmarks([
      { role: "banner" },
      { role: "navigation", label: "Primary" },
      { role: "navigation", label: "Footer links" },
      { role: "main" },
      { role: "contentinfo" },
    ]);
    expect(report.valid).toBe(true);
    expect(report.errors).toHaveLength(0);
    expect(report.warnings).toHaveLength(0);
  });

  it("flags missing/duplicate main and unlabeled duplicate landmarks", () => {
    const missing = validateLandmarks([{ role: "region" }]);
    expect(missing.valid).toBe(false);
    expect(missing.errors.some((e) => e.code === "landmark-main-missing")).toBe(true);
    expect(missing.errors.some((e) => e.code === "landmark-region-unlabeled")).toBe(true);

    const dup = validateLandmarks([
      { role: "main" },
      { role: "main" },
      { role: "navigation", id: "n1" },
      { role: "navigation", id: "n2", label: "Tools" },
      { role: "navigation", id: "n3", label: "tools" },
    ]);
    expect(dup.valid).toBe(false);
    expect(dup.errors.some((e) => e.code === "landmark-main-duplicate")).toBe(true);
    expect(dup.errors.some((e) => e.code === "landmark-duplicate-unlabeled")).toBe(true);
    expect(dup.errors.some((e) => e.code === "landmark-duplicate-label")).toBe(true);
  });

  it("validates live region uniqueness, politeness, and aria-atomic", () => {
    const report = validateLiveRegions([
      { id: "status-bar", role: "status", ariaAtomic: true },
      { id: "error-alert", role: "alert", ariaAtomic: true, isUrgentError: true },
      { id: "error-alert", role: "status" },
      { id: "noisy", ariaLive: "assertive" },
      { id: "muted", ariaLive: "off" },
    ]);
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === "live-region-id-duplicate")).toBe(true);
    expect(report.warnings.some((w) => w.code === "live-region-assertive-non-urgent")).toBe(true);
    expect(report.warnings.some((w) => w.code === "live-region-silent")).toBe(true);
    expect(report.warnings.some((w) => w.code === "live-region-atomic-unspecified")).toBe(true);
  });
});

describe("reduced-motion helper", () => {
  it("detects preference from override or injected matchMedia safely", () => {
    expect(prefersReducedMotion({ reducedMotion: true })).toBe(true);
    expect(prefersReducedMotion({ reducedMotion: false })).toBe(false);
    expect(
      prefersReducedMotion({
        matchMedia: (q) => ({ matches: q.includes("reduce") }),
      }),
    ).toBe(true);
    expect(prefersReducedMotion({ matchMedia: null })).toBe(false);
  });

  it("zeroes movement durations and emits CSS variables when reduced", () => {
    const reduced = resolveMotionConfig(true);
    expect(reduced.fastMs).toBe(0);
    expect(reduced.allowParallax).toBe(false);
    expect(reduced.allowAutoplay).toBe(false);
    expect(reduced.opacityFadeMs).toBe(90);

    expect(buildMotionCssVars(true, { allowOpacityFade: false })).toEqual({
      "--motion-duration-fast": "0ms",
      "--motion-duration-normal": "0ms",
      "--motion-duration-slow": "0ms",
      "--motion-duration-fade": "0ms",
      "--motion-scale": "0",
    });

    const normal = buildMotionCssVars(false);
    expect(normal["--motion-scale"]).toBe("1");
    expect(normal["--motion-duration-normal"]).toBe("180ms");
  });
});

describe("44px touch target & spacing checker", () => {
  it("distinguishes 24px WCAG AA from 44px ergonomic target sizing and spacing", () => {
    expect(MIN_WCAG_TARGET_PX).toBe(24);
    expect(ERGONOMIC_TARGET_PX).toBe(44);

    const audit = evaluateTouchTargets([
      { id: "save", x: 0, y: 0, width: 44, height: 44 },
      { id: "share", x: 52, y: 0, width: 32, height: 32 },
      { id: "tiny", x: 56, y: 40, width: 18, height: 18 },
      { id: "inline-link", x: 0, y: 0, width: 12, height: 14, inlineException: true },
    ]);

    expect(audit.allWcagAaPass).toBe(false);
    expect(audit.allErgonomic44Pass).toBe(false);
    expect(audit.spacingPass).toBe(true);
    expect(audit.targets.find((t) => t.id === "share")?.wcagAaPass).toBe(true);
    expect(audit.targets.find((t) => t.id === "share")?.ergonomic44Pass).toBe(false);
    expect(audit.targets.find((t) => t.id === "share")?.shortfallWidthPx).toBe(12);
    expect(audit.targets.find((t) => t.id === "inline-link")?.ergonomic44Pass).toBe(true);
  });

  it("reports spacing violations between close non-inline targets", () => {
    const audit = evaluateTouchTargets([
      { id: "a", x: 0, y: 0, width: 44, height: 44 },
      { id: "b", x: 48, y: 0, width: 44, height: 44 },
    ]);
    expect(audit.allErgonomic44Pass).toBe(true);
    expect(audit.spacingPass).toBe(false);
    expect(audit.spacingViolations).toHaveLength(1);
    expect(audit.spacingViolations[0].gapPx).toBe(4);
  });
});

describe("200% zoom & 320px reflow checker", () => {
  it("flags horizontal overflow, 200% clipping, and excessive sticky chrome", () => {
    expect(REFLOW_VIEWPORT_WIDTH_PX).toBe(320);

    const ok = evaluateReflow([
      { id: "page", scrollWidth: 320, clientWidth: 320 },
      { id: "canvas", scrollWidth: 800, clientWidth: 320, exemptTwoDimensional: true },
    ]);
    expect(ok.pass).toBe(true);

    const bad = evaluateReflow(
      [
        { id: "toolbar", scrollWidth: 410, clientWidth: 320 },
        { id: "heading", scrollWidth: 320, clientWidth: 320, fontClippedAt200: true },
      ],
      { viewportHeight: 256, stickyChromeHeightPx: 120 },
    );
    expect(bad.pass).toBe(false);
    expect(bad.issues.map((i) => i.code)).toEqual([
      "horizontal-overflow",
      "zoom-200-clipping",
      "sticky-chrome-excess",
    ]);
  });
});

describe("form a11y descriptor builder", () => {
  it("wires label, hint, error, and valid autocomplete attributes", () => {
    const desc = buildFormFieldA11yDescriptor({
      id: "contact-email",
      label: "Email address",
      hint: "Used only for reply notifications.",
      error: "Enter a valid email address.",
      required: true,
      autocomplete: "email",
      inputMode: "email",
    });

    expect(desc.labelFor).toBe("contact-email");
    expect(desc.autoCompleteValid).toBe(true);
    expect(desc.inputProps["aria-labelledby"]).toBe("contact-email-label");
    expect(desc.inputProps["aria-describedby"]).toBe("contact-email-hint contact-email-error");
    expect(desc.inputProps["aria-invalid"]).toBe(true);
    expect(desc.inputProps["aria-errormessage"]).toBe("contact-email-error");
    expect(desc.inputProps.autoComplete).toBe("email");
    expect(desc.errorProps).toEqual({
      id: "contact-email-error",
      role: "alert",
      "aria-live": "polite",
    });
  });

  it("drops invalid autocomplete tokens and hides error props when showError is false", () => {
    const desc = buildFormFieldA11yDescriptor({
      id: "caption",
      label: "Top caption",
      error: "Required",
      showError: false,
      autocomplete: "not-a-real-token",
    });
    expect(desc.autoCompleteValid).toBe(false);
    expect(desc.inputProps.autoComplete).toBeUndefined();
    expect(desc.inputProps["aria-invalid"]).toBe(false);
    expect(desc.errorProps).toBeNull();
  });
});

describe("WebVTT caption/transcript parser & serializer", () => {
  const sampleVtt = `WEBVTT

NOTE intro comment ignored

1
00:00.000 --> 00:02.500 align:center
Welcome to Meme Studio.

2
00:00:02.500 --> 00:00:05.000
Press Tab to navigate controls.
`;

  it("parses, serializes, formats transcripts, and resolves active cues", () => {
    const parsed = parseWebVtt(sampleVtt);
    expect(parsed.valid).toBe(true);
    expect(parsed.cues).toHaveLength(2);
    expect(parsed.cues[0]).toEqual({
      id: "1",
      startMs: 0,
      endMs: 2500,
      text: "Welcome to Meme Studio.",
      settings: "align:center",
    });

    expect(parseVttTimestamp("01:02:03.450")).toBe(3_723_450);
    expect(parseVttTimestamp("00:75.000")).toBeNull();
    expect(formatVttTimestamp(3_723_450)).toBe("01:02:03.450");

    const serialized = serializeWebVtt(parsed.cues);
    expect(serialized.startsWith("WEBVTT\n\n")).toBe(true);
    expect(parseWebVtt(serialized).cues).toEqual(parsed.cues);

    expect(formatTranscript(parsed.cues)).toBe(
      "Welcome to Meme Studio.\nPress Tab to navigate controls.",
    );
    expect(formatTranscript(parsed.cues, { includeTimestamps: true })).toContain(
      "[00:00:02.500] Press Tab to navigate controls.",
    );

    expect(getActiveVttCues(parsed.cues, 1000).map((c) => c.id)).toEqual(["1"]);
    expect(getActiveVttCues(parsed.cues, 2500).map((c) => c.id)).toEqual(["2"]);
    expect(getActiveVttCues(parsed.cues, 6000)).toEqual([]);
  });

  it("reports malformed WebVTT and readability issues", () => {
    const bad = parseWebVtt("BAD HEADER\n\n00:05.000 --> 00:02.000\n\n");
    expect(bad.valid).toBe(false);
    expect(bad.issues.length).toBeGreaterThanOrEqual(2);

    const readability = evaluateVttReadability([
      { id: "fast", startMs: 0, endMs: 1000, text: "This line is much too fast to read comfortably." },
      { id: "overlap", startMs: 500, endMs: 2500, text: "Overlaps!" },
    ]);
    expect(readability.overlappingCues).toBe(1);
    expect(readability.maxCharsPerSecond).toBeGreaterThan(21);
    expect(readability.issues).toHaveLength(2);
  });
});

describe("forced-colors / high-contrast token map", () => {
  it("resolves contrast tokens and passes WCAG AA checks for all hex palettes", () => {
    expect(resolveContrastTokens({ forcedColors: true })).toBe(CONTRAST_TOKEN_MAP["forced-colors"]);
    expect(resolveContrastTokens({ forcedColors: true }).bg).toBe("Canvas");
    expect(resolveContrastTokens({ prefersContrastMore: true, colorScheme: "dark" }).mode).toBe(
      "high-contrast-dark",
    );
    expect(resolveContrastTokens({ prefersContrastMore: true, colorScheme: "light" }).mode).toBe(
      "high-contrast-light",
    );
    expect(resolveContrastTokens({ colorScheme: "light" }).mode).toBe("default-light");
    expect(resolveContrastTokens().mode).toBe("default-dark");

    for (const mode of [
      "default-dark",
      "default-light",
      "high-contrast-dark",
      "high-contrast-light",
    ] as const) {
      expect(auditContrastTokenPalette(mode)).toEqual({ pass: true, failures: [] });
    }
  });
});

describe("mobile thumb-zone & safe-area inset helper", () => {
  it("normalizes safe-area insets and computes bottom bar geometry", () => {
    const insets = computeSafeAreaInsets({ top: 47, bottom: 34, left: -5 }, 8);
    expect(insets).toEqual({ top: 47, right: 8, bottom: 34, left: 8 });
    expect(buildSafeAreaCssPadding(insets, 12)).toContain("env(safe-area-inset-bottom, 34px)");

    const bar = resolveBottomBarLayout({ bottom: 34, left: 0, right: 20 });
    expect(bar.totalHeightPx).toBe(90);
    expect(bar.paddingRightPx).toBe(20);
    expect(bar.paddingLeftPx).toBe(16);
  });

  it("classifies thumb-zone reachability by handedness", () => {
    const viewport = { width: 390, height: 844 };
    expect(classifyThumbZone({ x: 340, y: 760 }, viewport, "right").zone).toBe("easy");
    expect(classifyThumbZone({ x: 50, y: 120 }, viewport, "right").zone).toBe("hard");
    expect(classifyThumbZone({ x: 50, y: 760 }, viewport, "left").zone).toBe("easy");
    expect(classifyThumbZone({ x: 260, y: 560 }, viewport, "left").zone).toBe("stretch");
    expect(classifyThumbZone({ x: 350, y: 650 }, viewport, "left").zone).toBe("hard");
  });
});

describe("tablet / foldable breakpoint layout resolver", () => {
  it("resolves breakpoints, dual-screen segments, and half-opened postures", () => {
    expect(BREAKPOINTS_PX.desktop).toBe(1280);
    expect(resolveResponsiveLayout({ width: 390, height: 844 }).breakpoint).toBe("compact-phone");
    expect(resolveResponsiveLayout({ width: 640, height: 900 }).layoutMode).toBe("single-column");
    expect(resolveResponsiveLayout({ width: 820, height: 1180 }).inspectorPlacement).toBe(
      "side-drawer",
    );
    expect(resolveResponsiveLayout({ width: 1440, height: 900 }).layoutMode).toBe(
      "three-pane-studio",
    );

    const bookFold = resolveResponsiveLayout({
      width: 1100,
      height: 800,
      viewportSegments: [
        { x: 0, y: 0, width: 540, height: 800 },
        { x: 560, y: 0, width: 540, height: 800 },
      ],
    });
    expect(bookFold.layoutMode).toBe("dual-screen-vertical");
    expect(bookFold.hingeGutterPx).toBe(20);

    const tabletop = resolveResponsiveLayout({
      width: 720,
      height: 900,
      posture: "half-opened",
      hingeWidthPx: 28,
    });
    expect(tabletop.layoutMode).toBe("dual-screen-horizontal");
    expect(tabletop.hingeGutterPx).toBe(28);
  });
});

describe("reduced-motion-safe haptics trigger", () => {
  it("blocks haptics on reduced motion, user opt-out, or missing activation", () => {
    const vibrate = vi.fn(() => true);

    expect(
      triggerSafeHaptic("success", { reducedMotion: true, vibrate }).reason,
    ).toBe("reduced-motion");
    expect(
      triggerSafeHaptic("success", { userEnabled: false, vibrate }).reason,
    ).toBe("disabled-by-user");
    expect(
      triggerSafeHaptic("success", { hasUserActivation: false, vibrate }).reason,
    ).toBe("no-user-activation");
    expect(triggerSafeHaptic("success", { vibrate: null }).reason).toBe("unsupported");
    expect(vibrate).not.toHaveBeenCalled();

    const ok = triggerSafeHaptic("success", {
      reducedMotion: false,
      userEnabled: true,
      hasUserActivation: true,
      vibrate,
    });
    expect(ok).toEqual({
      triggered: true,
      reason: "ok",
      pattern: HAPTIC_PATTERNS.success,
    });
    expect(vibrate).toHaveBeenCalledWith([...HAPTIC_PATTERNS.success]);
  });
});

describe("respectful app-badge & notification opt-in gate", () => {
  it("enforces user intent, engagement threshold, cooldown, and max prompts", () => {
    const storage = createMemoryStorage();
    const baseNow = 1_700_000_000_000;

    expect(
      evaluateNotificationOptIn({
        permission: "denied",
        userInitiated: true,
        completedActions: 5,
        storage,
        now: baseNow,
      }).reason,
    ).toBe("denied");

    expect(
      evaluateNotificationOptIn({
        permission: "default",
        userInitiated: false,
        completedActions: 5,
        storage,
        now: baseNow,
      }).reason,
    ).toBe("not-user-initiated");

    expect(
      evaluateNotificationOptIn({
        permission: "default",
        userInitiated: true,
        completedActions: 1,
        storage,
        now: baseNow,
      }).reason,
    ).toBe("insufficient-engagement");

    expect(
      evaluateNotificationOptIn({
        permission: "default",
        userInitiated: true,
        completedActions: 3,
        storage,
        now: baseNow,
      }).canPrompt,
    ).toBe(true);

    expect(recordNotificationPromptOutcome(storage, "dismissed", baseNow)).toBe(true);
    expect(storage.store.has(NOTIFICATION_OPT_IN_STORAGE_KEY)).toBe(true);

    const duringCooldown = evaluateNotificationOptIn({
      permission: "default",
      userInitiated: true,
      completedActions: 3,
      storage,
      now: baseNow + 1000,
    });
    expect(duringCooldown.canPrompt).toBe(false);
    expect(duringCooldown.reason).toBe("cooldown-active");

    const afterCooldown = evaluateNotificationOptIn({
      permission: "default",
      userInitiated: true,
      completedActions: 3,
      storage,
      now: baseNow + DEFAULT_NOTIFICATION_COOLDOWN_MS,
    });
    expect(afterCooldown.canPrompt).toBe(true);

    recordNotificationPromptOutcome(storage, "opt-out", baseNow + DEFAULT_NOTIFICATION_COOLDOWN_MS);
    expect(
      evaluateNotificationOptIn({
        permission: "default",
        userInitiated: true,
        completedActions: 10,
        storage,
        now: baseNow + DEFAULT_NOTIFICATION_COOLDOWN_MS * 3,
      }).reason,
    ).toBe("opted-out");
  });

  it("normalizes and safely applies/clears app badge counts", async () => {
    expect(resolveAppBadgeCount(150)).toBe(99);
    expect(resolveAppBadgeCount(5, { muted: true })).toBe(0);
    expect(resolveAppBadgeCount(-2)).toBe(0);

    const setAppBadge = vi.fn(async () => undefined);
    const clearAppBadge = vi.fn(async () => undefined);

    expect(await applyAppBadge(7, { setAppBadge, clearAppBadge })).toEqual({
      applied: true,
      count: 7,
    });
    expect(setAppBadge).toHaveBeenCalledWith(7);

    expect(await applyAppBadge(0, { setAppBadge, clearAppBadge })).toEqual({
      applied: true,
      count: 0,
    });
    expect(clearAppBadge).toHaveBeenCalledOnce();
  });
});

describe("low-end Android performance budget config", () => {
  it("classifies devices and checks Web Vitals against tier budgets", () => {
    expect(LOW_END_ANDROID_PERF_BUDGET).toBe(PERFORMANCE_BUDGETS.low);
    expect(detectPerformanceTier({ saveData: true })).toBe("low");
    expect(detectPerformanceTier({ deviceMemoryGb: 2, hardwareConcurrency: 4 })).toBe("low");
    expect(detectPerformanceTier({ effectiveType: "3g" })).toBe("low");
    expect(detectPerformanceTier({ deviceMemoryGb: 4, hardwareConcurrency: 6 })).toBe("standard");
    expect(detectPerformanceTier({ deviceMemoryGb: 8, hardwareConcurrency: 8 })).toBe("high");

    const passReport = checkPerformanceBudget(
      { lcpMs: 2100, inpMs: 160, cls: 0.04, initialJsGzipKb: 155 },
      "low",
    );
    expect(passReport.pass).toBe(true);
    expect(passReport.violations).toHaveLength(0);

    const failReport = checkPerformanceBudget(
      { lcpMs: 3200, inpMs: 260, initialJsGzipKb: 220 },
      "low",
    );
    expect(failReport.pass).toBe(false);
    expect(failReport.violations.map((v) => v.metric)).toEqual([
      "lcpMs",
      "inpMs",
      "initialJsGzipKb",
    ]);
  });
});
