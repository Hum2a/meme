import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LORE_DROPS_ACCOUNT,
  IG_MAX_CAPTION_CHARS,
  IG_MAX_HASHTAGS,
} from "@meme/shared";
import {
  buildCalendarDays,
  computeGridCropObjectPosition,
  countCaptionLineBreaks,
  evaluateLoreQueueSend,
  extractCaptionHashtags,
  formatSlotDateKey,
  formatSlotTime,
  IG_CAPTION_FOLD_CHARS,
  IG_EXPORT_PRESETS,
  IgCaptionEditor,
  IgExportPresetSelector,
  IgProfileGridPreview,
  IgScheduleCalendar,
  InstagramPipelinePanel,
  lintIgCaption,
  rescheduleSlotByStep,
  resolveSafeTimeZone,
  screenMisinfoClaims,
  SendToLoreQueueButton,
  validateIgExportPreset,
  type IgCalendarSlot,
  type IgProfileGridItem,
} from "./InstagramPipelinePanel";

const SAMPLE_CAPTION =
  "Nobody asked for this lore drop, yet the timeline demanded receipts.\n\nArchive entry No. 42 confirms this was indeed a canon event.\n\n#memes #loredrop #unsolicitedlore";

describe("PRJ-5311 SendToLoreQueueButton & evaluateLoreQueueSend", () => {
  it("evaluates eligible assets and builds a queue manifest when hashes are provided", () => {
    const result = evaluateLoreQueueSend({
      rights: { source: "original" },
      mediaUrl: "https://cdn.example.com/meme-1.png",
      caption: SAMPLE_CAPTION,
      altText: "A meme explaining group chat lore.",
      spec: {
        format: "feed-post",
        width: 1080,
        height: 1350,
        sizeBytes: 512_000,
        caption: SAMPLE_CAPTION,
      },
      manifestInput: {
        contentHash: "abcdef1234",
        perceptualHash: "0f0f0f0f",
        pillar: "deep-lore",
        createdAt: "2026-12-29T18:00:00.000Z",
      },
    });

    expect(result.eligible).toBe(true);
    expect(result.account).toBe(DEFAULT_LORE_DROPS_ACCOUNT);
    expect(result.manifest).not.toBeNull();
    expect(result.manifest?.account).toBe(DEFAULT_LORE_DROPS_ACCOUNT);
    expect(result.manifest?.pillar).toBe("deep-lore");
  });

  it("blocks ineligible assets with explicit reasons", () => {
    const result = evaluateLoreQueueSend({
      rights: { source: "ripped" },
      mediaUrl: "",
      caption: "",
    });

    expect(result.eligible).toBe(false);
    expect(result.manifest).toBeNull();
    expect(result.blockingReasons.length).toBeGreaterThanOrEqual(3);
    expect(result.summaryReason).toContain("not eligible");
  });

  it("renders eligible, blocked, and already-queued button states", () => {
    const eligibleHtml = renderToStaticMarkup(
      createElement(SendToLoreQueueButton, {
        eligible: true,
        reason: "All checks passed.",
        onSend: () => {},
      })
    );
    expect(eligibleHtml).toContain('data-eligibility="eligible"');
    expect(eligibleHtml).toContain("Eligible");
    expect(eligibleHtml).toContain("All checks passed.");
    expect(eligibleHtml).toContain("Send to Lore Queue");

    const blockedHtml = renderToStaticMarkup(
      createElement(SendToLoreQueueButton, {
        eligible: false,
        reason: "Source is ripped.",
        onSend: () => {},
      })
    );
    expect(blockedHtml).toContain('data-eligibility="blocked"');
    expect(blockedHtml).toContain("Blocked");
    expect(blockedHtml).toContain("Source is ripped.");
    expect(blockedHtml).toContain("disabled");

    const queuedHtml = renderToStaticMarkup(
      createElement(SendToLoreQueueButton, {
        eligible: true,
        alreadyQueued: true,
        onSend: () => {},
      })
    );
    expect(queuedHtml).toContain('data-eligibility="queued"');
    expect(queuedHtml).toContain("Sent to Lore Queue");
  });
});

describe("PRJ-5312 IgExportPresetSelector", () => {
  it("validates 4:5, 1:1, and 9:16 presets against shared IG specs", () => {
    expect(IG_EXPORT_PRESETS.map((p) => p.aspect)).toEqual(["4:5", "1:1", "9:16"]);
    for (const preset of IG_EXPORT_PRESETS) {
      const validation = validateIgExportPreset(preset.id);
      expect(validation.ok).toBe(true);
    }
  });

  it("renders aspect options and safe-zone overlay indicator", () => {
    const html = renderToStaticMarkup(
      createElement(IgExportPresetSelector, {
        selectedPresetId: "reel-9x16",
        onSelectPreset: () => {},
        showSafeZone: true,
        onToggleSafeZone: () => {},
      })
    );
    expect(html).toContain("4:5 Feed");
    expect(html).toContain("1:1 Square");
    expect(html).toContain("9:16 Reel / Story");
    expect(html).toContain("1080×1920");
    expect(html).toContain('data-testid="safe-zone-overlay"');
    expect(html).toContain("top 14%");
    expect(html).toContain("bottom 20%");

    const hiddenOverlay = renderToStaticMarkup(
      createElement(IgExportPresetSelector, {
        selectedPresetId: "square-1x1",
        onSelectPreset: () => {},
        showSafeZone: false,
      })
    );
    expect(hiddenOverlay).not.toContain('data-testid="safe-zone-overlay"');
  });
});

describe("PRJ-5321 IgProfileGridPreview", () => {
  it("computes crop-safe focal object positions for non-square images", () => {
    expect(
      computeGridCropObjectPosition({
        srcWidth: 1080,
        srcHeight: 1920,
        focalX: 0.5,
        focalY: 0,
      })
    ).toBe("50% 28%");

    expect(
      computeGridCropObjectPosition({
        srcWidth: 1080,
        srcHeight: 1080,
        focalX: 0.5,
        focalY: 0.5,
      })
    ).toBe("50% 50%");
  });

  it("renders 3-column grid with queued items before existing items and format badges", () => {
    const items: IgProfileGridItem[] = [
      {
        id: "live-1",
        altText: "Live meme 1",
        title: "Old Drop",
        status: "existing",
      },
      {
        id: "q-1",
        imageUrl: "https://cdn.example.com/q1.png",
        altText: "Queued reel",
        status: "queued",
        format: "reel",
        srcWidth: 1080,
        srcHeight: 1920,
        focalY: 0.3,
      },
      {
        id: "q-2",
        altText: "Queued carousel",
        title: "Lore Carousel",
        status: "queued",
        format: "carousel",
      },
    ];

    const html = renderToStaticMarkup(
      createElement(IgProfileGridPreview, { items })
    );
    expect(html).toContain("grid-cols-3");
    expect(html).toContain("aspect-square");
    expect(html).toContain("2 queued");
    expect(html).toContain("1 live");
    expect(html).toContain("object-cover");
    // Queued items should appear before existing items
    expect(html.indexOf('data-status="queued"')).toBeLessThan(
      html.indexOf('data-status="existing"')
    );
  });

  it("renders empty state cleanly", () => {
    const html = renderToStaticMarkup(
      createElement(IgProfileGridPreview, { items: [] })
    );
    expect(html).toContain("No queued or existing posts to preview yet.");
  });
});

describe("PRJ-5335 / PRJ-5336 IgCaptionEditor & lintIgCaption", () => {
  it("counts line breaks, hashtags, and flags misinfo claims", () => {
    expect(countCaptionLineBreaks("a\nb\r\nc")).toBe(2);
    expect(countCaptionLineBreaks("")).toBe(0);
    expect(extractCaptionHashtags("Hello #Memes #Lore_Drop #2026")).toEqual([
      "memes",
      "lore_drop",
      "2026",
    ]);
    expect(screenMisinfoClaims("Regular office meme caption").ok).toBe(true);
    expect(screenMisinfoClaims("This miracle cure fixes everything").ok).toBe(false);
  });

  it("detects personal names, banned phrases, misinfo, slurs, copyright, and over-limit captions", () => {
    const clean = lintIgCaption(SAMPLE_CAPTION, { mode: "short" });
    expect(clean.ok).toBe(true);
    expect(clean.maxCharacters).toBe(IG_MAX_CAPTION_CHARS);
    expect(clean.maxHashtags).toBe(IG_MAX_HASHTAGS);
    expect(clean.foldChars).toBe(IG_CAPTION_FOLD_CHARS);
    expect(clean.exceedsFold).toBe(true);
    expect(clean.lineBreakCount).toBe(4);
    expect(clean.hashtagCount).toBe(3);

    const flagged = lintIgCaption(
      "Shoutout to Humza — drink bleach, copy Disney, follow for follow, kill yourself #likeforlike",
      { account: DEFAULT_LORE_DROPS_ACCOUNT, mode: "short" }
    );
    expect(flagged.ok).toBe(false);
    const byId = new Map(flagged.badges.map((b) => [b.id, b.status]));
    expect(byId.get("personal-names")).toBe("fail");
    expect(byId.get("banned-phrases")).toBe("fail");
    expect(byId.get("misinfo")).toBe("fail");
    expect(byId.get("slurs-safety")).toBe("fail");
    expect(byId.get("copyright")).toBe("fail");
    expect(byId.get("hashtags")).toBe("fail");
  });

  it("renders caption metrics, fold marker, mode selector, and live lint badges", () => {
    const html = renderToStaticMarkup(
      createElement(IgCaptionEditor, {
        value: SAMPLE_CAPTION,
        onChange: () => {},
        mode: "long-lore-drop",
        onModeChange: () => {},
      })
    );
    expect(html).toContain(`${SAMPLE_CAPTION.length} / ${IG_MAX_CAPTION_CHARS}`);
    expect(html).toContain(`Fold: ${IG_CAPTION_FOLD_CHARS} chars (truncated)`);
    expect(html).toContain("Line breaks: 4");
    expect(html).toContain(`Hashtags: 3 / ${IG_MAX_HASHTAGS}`);
    expect(html).toContain('data-testid="caption-fold-preview"');
    expect(html).toContain("... more");
    expect(html).toContain("No personal names");
    expect(html).toContain("Banned phrases");
    expect(html).toContain("Misinfo screen");
    expect(html).toContain("Slur / harm screen");
    expect(html).toContain("Copyright screen");
    expect(html).toContain('data-lint-status="pass"');
  });
});

describe("PRJ-5339 IgScheduleCalendar & scheduling helpers", () => {
  it("handles timezone fallback, formatting, rescheduling steps, and calendar day generation", () => {
    expect(resolveSafeTimeZone("America/Toronto")).toBe("America/Toronto");
    expect(resolveSafeTimeZone("Invalid/Zone")).toBe("UTC");

    expect(formatSlotDateKey("2026-12-29T18:30:00.000Z", "UTC")).toBe("2026-12-29");
    expect(formatSlotTime("2026-12-29T18:30:00.000Z", "UTC")).toBe("18:30");
    expect(formatSlotTime("2026-12-29T18:30:00.000Z", "America/New_York")).toBe("13:30");

    expect(rescheduleSlotByStep("2026-12-29T18:00:00.000Z", "earlier", 90)).toBe(
      "2026-12-29T16:30:00.000Z"
    );
    expect(rescheduleSlotByStep("2026-12-29T18:00:00.000Z", "later", 60)).toBe(
      "2026-12-29T19:00:00.000Z"
    );

    const weekDays = buildCalendarDays("2026-12-29T12:00:00.000Z", "week", "UTC");
    expect(weekDays).toHaveLength(7);

    const monthDays = buildCalendarDays("2026-12-29T12:00:00.000Z", "month", "UTC");
    expect(monthDays.length % 7).toBe(0);
    expect(monthDays.some((d) => d.dateKey === "2026-12-29" && d.inCurrentMonth)).toBe(true);
  });

  it("renders week and month calendar views with timezone, status chips, and Move Earlier / Later controls", () => {
    const slots: IgCalendarSlot[] = [
      {
        id: "slot-1",
        title: "Morning Lore Drop",
        scheduledFor: "2026-12-29T15:00:00.000Z",
        status: "scheduled",
      },
      {
        id: "slot-2",
        title: "Posted Recap",
        scheduledFor: "2026-12-29T20:00:00.000Z",
        status: "posted",
      },
    ];

    const weekHtml = renderToStaticMarkup(
      createElement(IgScheduleCalendar, {
        slots,
        anchorDateIso: "2026-12-29T12:00:00.000Z",
        viewMode: "week",
        onViewModeChange: () => {},
        timeZone: "America/Toronto",
        onReschedule: () => {},
      })
    );
    expect(weekHtml).toContain("America/Toronto");
    expect(weekHtml).toContain("Morning Lore Drop");
    expect(weekHtml).toContain("Scheduled");
    expect(weekHtml).toContain("Posted");
    expect(weekHtml).toContain('aria-label="Move Earlier: Morning Lore Drop"');
    expect(weekHtml).toContain('aria-label="Move Later: Morning Lore Drop"');
    expect(weekHtml).toContain('aria-label="Move Earlier: Posted Recap"');
    expect(weekHtml).toContain("disabled");

    const monthHtml = renderToStaticMarkup(
      createElement(IgScheduleCalendar, {
        slots,
        anchorDateIso: "2026-12-29T12:00:00.000Z",
        viewMode: "month",
        onViewModeChange: () => {},
        timeZone: "UTC",
        onReschedule: () => {},
      })
    );
    expect(monthHtml).toContain("grid-cols-7");
    expect(monthHtml).toContain("Sun");
    expect(monthHtml).toContain("Sat");
    expect(monthHtml).toContain("UTC");
  });
});

describe("InstagramPipelinePanel composed SSR", () => {
  it("renders all five IG pipeline sections together", () => {
    const html = renderToStaticMarkup(
      createElement(InstagramPipelinePanel, {
        queueEligible: true,
        onSendToQueue: () => {},
        selectedPresetId: "feed-4x5",
        onSelectPreset: () => {},
        gridItems: [
          { id: "g-1", altText: "Sample grid post", status: "queued" },
        ],
        caption: SAMPLE_CAPTION,
        onCaptionChange: () => {},
        captionMode: "long-lore-drop",
        onCaptionModeChange: () => {},
        calendarSlots: [
          {
            id: "s-1",
            title: "Launch Meme",
            scheduledFor: "2026-12-29T16:00:00.000Z",
            status: "queued",
          },
        ],
        anchorDateIso: "2026-12-29T12:00:00.000Z",
        calendarViewMode: "week",
        onCalendarViewModeChange: () => {},
        onRescheduleSlot: () => {},
      })
    );

    expect(html).toContain("Send to Lore Queue");
    expect(html).toContain("IG Export Presets");
    expect(html).toContain("Caption Editor");
    expect(html).toContain("grid-cols-3");
    expect(html).toContain("Schedule Calendar");
  });
});
