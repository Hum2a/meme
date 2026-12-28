import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PUBLIC_ORIGIN,
  buildDeepLinkUrl,
  shareMemeFileOrFallback,
} from "./share";

function createTestFile(): File {
  return new File(["png-bytes"], "meme.png", { type: "image/png" });
}

describe("buildDeepLinkUrl", () => {
  it("builds a canonical deep link using the default origin", () => {
    expect(buildDeepLinkUrl("drake-hotline")).toBe(
      `${DEFAULT_PUBLIC_ORIGIN}/m/drake-hotline`,
    );
  });

  it("trims whitespace and strips surrounding slashes from slugs", () => {
    expect(buildDeepLinkUrl("  /my-meme/  ")).toBe(
      "https://meme.humza.website/m/my-meme",
    );
  });

  it("normalizes custom origins and removes trailing paths/slashes", () => {
    expect(buildDeepLinkUrl("cool-cat", "https://example.com/")).toBe(
      "https://example.com/m/cool-cat",
    );
    expect(buildDeepLinkUrl("cool-cat", "http://localhost:5173/extra")).toBe(
      "http://localhost:5173/m/cool-cat",
    );
  });

  it("percent-encodes special characters and unicode in slugs", () => {
    expect(buildDeepLinkUrl("meme #1? yes!")).toBe(
      "https://meme.humza.website/m/meme%20%231%3F%20yes!",
    );
    expect(buildDeepLinkUrl("a/b")).toBe(
      "https://meme.humza.website/m/a%2Fb",
    );
  });

  it("rejects empty, dot-segment, and invalid-origin inputs", () => {
    expect(() => buildDeepLinkUrl("")).toThrow();
    expect(() => buildDeepLinkUrl("   ")).toThrow();
    expect(() => buildDeepLinkUrl("///")).toThrow();
    expect(() => buildDeepLinkUrl(".")).toThrow();
    expect(() => buildDeepLinkUrl("..")).toThrow();
    expect(() => buildDeepLinkUrl("valid", "javascript:alert(1)")).toThrow();
  });
});

describe("shareMemeFileOrFallback", () => {
  it("uses Web Share API when canShare accepts files", async () => {
    const file = createTestFile();
    const canShare = vi.fn().mockReturnValue(true);
    const share = vi.fn().mockResolvedValue(undefined);
    const onFallbackDownload = vi.fn();

    const result = await shareMemeFileOrFallback({
      file,
      title: "My Meme",
      text: "Check this out",
      url: "https://meme.humza.website/m/my-meme",
      navigatorLike: { canShare, share },
      onFallbackDownload,
    });

    expect(result).toEqual({ method: "web-share" });
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
    expect(share).toHaveBeenCalledWith({
      files: [file],
      title: "My Meme",
      text: "Check this out",
      url: "https://meme.humza.website/m/my-meme",
    });
    expect(onFallbackDownload).not.toHaveBeenCalled();
  });

  it("returns cancelled when the user aborts the Web Share dialog", async () => {
    const file = createTestFile();
    const abortError = new DOMException("Share cancelled", "AbortError");
    const canShare = vi.fn().mockReturnValue(true);
    const share = vi.fn().mockRejectedValue(abortError);
    const onFallbackDownload = vi.fn();

    const result = await shareMemeFileOrFallback({
      file,
      title: "My Meme",
      navigatorLike: { canShare, share },
      onFallbackDownload,
    });

    expect(result).toEqual({ method: "cancelled" });
    expect(onFallbackDownload).not.toHaveBeenCalled();
  });

  it("falls back to download when Web Share does not support files", async () => {
    const file = createTestFile();
    const canShare = vi.fn().mockReturnValue(false);
    const share = vi.fn();
    const onFallbackDownload = vi.fn();

    const result = await shareMemeFileOrFallback({
      file,
      navigatorLike: { canShare, share },
      onFallbackDownload,
    });

    expect(result).toEqual({ method: "download-fallback" });
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
    expect(share).not.toHaveBeenCalled();
    expect(onFallbackDownload).toHaveBeenCalledWith(file);
  });

  it("falls back to download when navigatorLike is unavailable", async () => {
    const file = createTestFile();
    const onFallbackDownload = vi.fn();

    const result = await shareMemeFileOrFallback({
      file,
      navigatorLike: null,
      onFallbackDownload,
    });

    expect(result).toEqual({ method: "download-fallback" });
    expect(onFallbackDownload).toHaveBeenCalledWith(file);
  });

  it("falls back to download when share rejects with a non-AbortError", async () => {
    const file = createTestFile();
    const canShare = vi.fn().mockReturnValue(true);
    const share = vi.fn().mockRejectedValue(new Error("Share failed"));
    const onFallbackDownload = vi.fn();

    const result = await shareMemeFileOrFallback({
      file,
      navigatorLike: { canShare, share },
      onFallbackDownload,
    });

    expect(result).toEqual({ method: "download-fallback" });
    expect(onFallbackDownload).toHaveBeenCalledWith(file);
  });
});
