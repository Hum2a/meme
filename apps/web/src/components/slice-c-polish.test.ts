import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EditorCrosshair, formatCrosshairCoords } from "./EditorCrosshair";
import {
  DEFAULT_FOOTER_LINKS,
  FeaturedMemeSlot,
  SiteFooter,
} from "./FeaturedAndFooter";
import {
  ErrorStateView,
  ONBOARDING_STEPS,
  ONBOARDING_STORAGE_KEY,
  OnboardingCoachMarks,
  markOnboardingDismissed,
  shouldShowOnboarding,
  type StorageLike,
} from "./StateViews";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem() {
      throw new Error("storage blocked");
    },
    setItem() {
      throw new Error("storage blocked");
    },
  };
}

describe("formatCrosshairCoords", () => {
  it("formats pixel coordinates and rounded percentages", () => {
    expect(formatCrosshairCoords(120, 240, 600, 600)).toBe("120, 240 (20%, 40%)");
  });

  it("clamps out-of-bounds coordinates and rounds fractional pixels", () => {
    expect(formatCrosshairCoords(-12.4, 999.9, 800, 600)).toBe("0, 600 (0%, 100%)");
    expect(formatCrosshairCoords(199.6, 150.2, 400, 300)).toBe("200, 150 (50%, 50%)");
  });

  it("handles zero or invalid dimensions safely", () => {
    expect(formatCrosshairCoords(45.2, 90.8, 0, 0)).toBe("45, 91");
    expect(formatCrosshairCoords(Number.NaN, -5, 0, -10)).toBe("0, 0");
    expect(formatCrosshairCoords(Number.NaN, Number.POSITIVE_INFINITY, 500, 500)).toBe(
      "0, 0 (0%, 0%)"
    );
  });
});

describe("onboarding helpers and step progression", () => {
  it("defines unique, non-empty onboarding steps", () => {
    expect(ONBOARDING_STEPS.length).toBeGreaterThanOrEqual(3);
    const ids = new Set(ONBOARDING_STEPS.map((step) => step.id));
    expect(ids.size).toBe(ONBOARDING_STEPS.length);
    for (const step of ONBOARDING_STEPS) {
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("shows onboarding when storage is empty and hides once dismissed", () => {
    const storage = createMemoryStorage();
    expect(shouldShowOnboarding(storage)).toBe(true);

    expect(markOnboardingDismissed(storage)).toBe(true);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe("true");
    expect(shouldShowOnboarding(storage)).toBe(false);
  });

  it("respects custom storage keys and legacy '1' marker", () => {
    const customKey = "custom:onboarding";
    const storage = createMemoryStorage({ [customKey]: "1" });
    expect(shouldShowOnboarding(storage, customKey)).toBe(false);
    expect(shouldShowOnboarding(storage, "other:key")).toBe(true);
  });

  it("fails safely when storage is null or throws", () => {
    expect(shouldShowOnboarding(null)).toBe(false);
    expect(markOnboardingDismissed(null)).toBe(false);

    const broken = createThrowingStorage();
    expect(shouldShowOnboarding(broken)).toBe(false);
    expect(markOnboardingDismissed(broken)).toBe(false);
  });
});

describe("Slice-C component SSR sanity", () => {
  it("renders EditorCrosshair with controlled pointer and pointer-events-none", () => {
    const html = renderToStaticMarkup(
      createElement(EditorCrosshair, {
        enabled: true,
        width: 800,
        height: 600,
        pointer: { x: 200, y: 150 },
      })
    );
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("200, 150 (25%, 25%)");

    const disabledHtml = renderToStaticMarkup(
      createElement(EditorCrosshair, {
        enabled: false,
        width: 800,
        height: 600,
      })
    );
    expect(disabledHtml).toBe("");
  });

  it("renders all ErrorStateView variants", () => {
    const notFound = renderToStaticMarkup(
      createElement(ErrorStateView, {
        variant: "not-found",
        onPrimaryAction: () => {},
      })
    );
    expect(notFound).toContain("404");
    expect(notFound).toContain("Back to templates");

    const offline = renderToStaticMarkup(
      createElement(ErrorStateView, {
        variant: "offline",
        onPrimaryAction: () => {},
      })
    );
    expect(offline).toContain("Offline");
    expect(offline).toContain("Try again");

    const uploadFailed = renderToStaticMarkup(
      createElement(ErrorStateView, {
        variant: "upload-failed",
        detail: "Payload too large",
        onPrimaryAction: () => {},
      })
    );
    expect(uploadFailed).toContain("Upload failed");
    expect(uploadFailed).toContain("Payload too large");
  });

  it("renders OnboardingCoachMarks step progression states", () => {
    const first = renderToStaticMarkup(
      createElement(OnboardingCoachMarks, { initialStep: 0 })
    );
    expect(first).toContain(`Step 1 of ${ONBOARDING_STEPS.length}`);
    expect(first).toContain(ONBOARDING_STEPS[0].title);
    expect(first).toContain("Next");
    expect(first).toContain("Skip");

    const last = renderToStaticMarkup(
      createElement(OnboardingCoachMarks, {
        initialStep: ONBOARDING_STEPS.length - 1,
      })
    );
    expect(last).toContain(`Step ${ONBOARDING_STEPS.length} of ${ONBOARDING_STEPS.length}`);
    expect(last).toContain("Done");
    expect(last).toContain("Back");
  });

  it("renders FeaturedMemeSlot and SiteFooter with giant MEME wordmark and links", () => {
    const featured = renderToStaticMarkup(
      createElement(FeaturedMemeSlot, {
        meme: {
          id: "m-1",
          title: "Deploying on Friday",
          templateName: "This Is Fine",
          author: "humza",
          remixCount: 42,
        },
        onRemix: () => {},
      })
    );
    expect(featured).toContain("Meme of the Day");
    expect(featured).toContain("Deploying on Friday");
    expect(featured).toContain("Remix this meme");
    expect(featured).toContain("42 remixes");

    const footer = renderToStaticMarkup(createElement(SiteFooter));
    expect(footer).toContain("MEME");
    for (const link of DEFAULT_FOOTER_LINKS) {
      expect(footer).toContain(link.href);
      expect(footer).toContain(link.label);
    }
  });
});
