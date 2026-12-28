import { describe, expect, it } from "vitest";
import {
  DEFAULT_INSTALL_COOLDOWN_MS,
  INSTALL_DISMISS_STORAGE_KEY,
  isIosSafari,
  parseShareTargetParams,
  recordInstallDismissal,
  shouldShowInstallPrompt,
  type PwaStorageLike,
} from "./pwa";

function createMemoryStorage(initial: Record<string, string> = {}): PwaStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

describe("PWA install prompt eligibility", () => {
  it("shows when eligible and not dismissed", () => {
    const storage = createMemoryStorage();
    expect(
      shouldShowInstallPrompt({
        storage,
        isStandalone: false,
        hasDeferredPrompt: true,
        now: 1_000_000,
      }),
    ).toBe(true);
  });

  it("hides when already standalone or prompt unavailable", () => {
    const storage = createMemoryStorage();
    expect(
      shouldShowInstallPrompt({
        storage,
        isStandalone: true,
        hasDeferredPrompt: true,
      }),
    ).toBe(false);
    expect(
      shouldShowInstallPrompt({
        storage,
        isStandalone: false,
        hasDeferredPrompt: false,
      }),
    ).toBe(false);
  });

  it("respects dismissal cooldown window", () => {
    const storage = createMemoryStorage();
    const dismissedAt = 10_000;
    expect(recordInstallDismissal(storage, dismissedAt)).toBe(true);
    expect(storage.getItem(INSTALL_DISMISS_STORAGE_KEY)).toBe("10000");

    expect(
      shouldShowInstallPrompt({
        storage,
        now: dismissedAt + DEFAULT_INSTALL_COOLDOWN_MS - 1,
      }),
    ).toBe(false);
    expect(
      shouldShowInstallPrompt({
        storage,
        now: dismissedAt + DEFAULT_INSTALL_COOLDOWN_MS,
      }),
    ).toBe(true);
  });

  it("handles storage errors and invalid stored values gracefully", () => {
    const throwingStorage: PwaStorageLike = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("quota");
      },
    };
    expect(recordInstallDismissal(throwingStorage, 5000)).toBe(false);
    expect(recordInstallDismissal(null, 5000)).toBe(false);
    expect(recordInstallDismissal(createMemoryStorage(), Number.NaN)).toBe(false);
    expect(shouldShowInstallPrompt({ storage: throwingStorage })).toBe(true);

    const corruptStorage = createMemoryStorage({
      [INSTALL_DISMISS_STORAGE_KEY]: "not-a-number",
    });
    expect(shouldShowInstallPrompt({ storage: corruptStorage })).toBe(true);
  });
});

describe("isIosSafari", () => {
  const iphoneSafariUa =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
  const iphoneChromeUa =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1";
  const ipadDesktopUa =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
  const macSafariUa =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

  it("returns true for iPhone Safari and iPadOS Safari", () => {
    expect(isIosSafari({ userAgent: iphoneSafariUa })).toBe(true);
    expect(isIosSafari({ userAgent: ipadDesktopUa, maxTouchPoints: 5 })).toBe(true);
  });

  it("returns false for standalone mode, non-Safari iOS browsers, and desktop macOS", () => {
    expect(isIosSafari({ userAgent: iphoneSafariUa, isStandalone: true })).toBe(false);
    expect(isIosSafari({ userAgent: iphoneChromeUa })).toBe(false);
    expect(isIosSafari({ userAgent: macSafariUa, maxTouchPoints: 0 })).toBe(false);
    expect(isIosSafari({ userAgent: "" })).toBe(false);
  });
});

describe("parseShareTargetParams", () => {
  it("parses query strings, full URLs, and URLSearchParams", () => {
    expect(
      parseShareTargetParams("?title=Check+this&text=Funny+meme&url=https://example.com/m/1"),
    ).toEqual({
      title: "Check this",
      text: "Funny meme",
      url: "https://example.com/m/1",
    });

    expect(
      parseShareTargetParams(
        "https://meme.humza.website/?title=Hi&url=http%3A%2F%2Fexample.com%2Ffoo",
      ),
    ).toEqual({
      title: "Hi",
      text: null,
      url: "http://example.com/foo",
    });

    const params = new URLSearchParams({
      title: "  Trim me  ",
      text: "   ",
      url: "https://example.com/ok",
    });
    expect(parseShareTargetParams(params)).toEqual({
      title: "Trim me",
      text: null,
      url: "https://example.com/ok",
    });
  });

  it("rejects non-http(s) and malformed URLs", () => {
    expect(parseShareTargetParams("?url=javascript:alert(1)")).toEqual({
      title: null,
      text: null,
      url: null,
    });
    expect(parseShareTargetParams("?url=data:text/html,hi")).toEqual({
      title: null,
      text: null,
      url: null,
    });
    expect(parseShareTargetParams("?url=not-a-url")).toEqual({
      title: null,
      text: null,
      url: null,
    });
    expect(parseShareTargetParams(null)).toEqual({
      title: null,
      text: null,
      url: null,
    });
  });
});
