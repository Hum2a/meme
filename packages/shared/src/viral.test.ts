import { describe, expect, it } from "vitest";
import {
  DEFAULT_EMBED_HEIGHT,
  DEFAULT_EMBED_WIDTH,
  DEFAULT_OEMBED_CACHE_AGE,
  DEFAULT_SHARE_PROMPT_COOLDOWN_MS,
  MAX_REFERRAL_CODE_LENGTH,
  OFFLINE_MANIFEST_VERSION,
  SHARE_DESTINATIONS,
  buildIframeEmbedCode,
  buildOEmbedResponse,
  buildOfflineShareManifest,
  buildShareDestinations,
  buildShareUrlWithRef,
  escapeHtml,
  parseReferralCode,
  shouldShowPostExportPrompt,
} from "./viral";

describe("escapeHtml", () => {
  it("escapes all HTML special characters", () => {
    expect(escapeHtml(`<script attr="x" alt='y'>&</script>`)).toBe(
      "&lt;script attr=&quot;x&quot; alt=&#39;y&#39;&gt;&amp;&lt;/script&gt;",
    );
  });

  it("leaves safe plain text untouched", () => {
    expect(escapeHtml("Hello meme world 2026")).toBe("Hello meme world 2026");
  });
});

describe("buildIframeEmbedCode", () => {
  it("generates a responsive escaped iframe by default", () => {
    const html = buildIframeEmbedCode({
      embedUrl: "https://meme.example/embed/42?a=1&b=2",
      title: `My "Spicy" <Meme> & More`,
      width: 800,
      height: 450,
    });

    expect(html).toContain("max-width:800px;aspect-ratio:800 / 450;");
    expect(html).toContain(`src="https://meme.example/embed/42?a=1&amp;b=2"`);
    expect(html).toContain(`title="My &quot;Spicy&quot; &lt;Meme&gt; &amp; More"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"');
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(html).not.toContain("allowfullscreen");
  });

  it("supports fixed non-responsive iframe mode with allowFullscreen and custom sandbox", () => {
    const html = buildIframeEmbedCode({
      embedUrl: "https://meme.example/embed/7",
      responsive: false,
      lazy: false,
      allowFullscreen: true,
      sandbox: "allow-scripts",
    });

    expect(html.startsWith("<iframe ")).toBe(true);
    expect(html).toContain(`width="${DEFAULT_EMBED_WIDTH}"`);
    expect(html).toContain(`height="${DEFAULT_EMBED_HEIGHT}"`);
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).toContain("allowfullscreen");
    expect(html).not.toContain('loading="lazy"');
  });

  it("clamps invalid or extreme dimensions safely", () => {
    const html = buildIframeEmbedCode({
      embedUrl: "https://meme.example/embed/1",
      width: 99999,
      height: -50,
      responsive: false,
    });

    expect(html).toContain('width="4096"');
    expect(html).toContain('height="1"');
  });

  it("rejects unsafe URL schemes", () => {
    expect(() =>
      buildIframeEmbedCode({ embedUrl: "javascript:alert(1)" }),
    ).toThrow(/Unsafe embedUrl protocol/);
    expect(() =>
      buildIframeEmbedCode({ embedUrl: "data:text/html,<h1>hi</h1>" }),
    ).toThrow(/Unsafe embedUrl protocol/);
    expect(() =>
      buildIframeEmbedCode({ embedUrl: "not a url" }),
    ).toThrow(/Invalid embedUrl/);
  });
});

describe("buildOEmbedResponse", () => {
  it("builds a valid oEmbed 1.0 rich response with defaults", () => {
    const res = buildOEmbedResponse({
      embedUrl: "https://meme.example/embed/99",
      title: "Historical Lore Drop",
    });

    expect(res.version).toBe("1.0");
    expect(res.type).toBe("rich");
    expect(res.title).toBe("Historical Lore Drop");
    expect(res.width).toBe(DEFAULT_EMBED_WIDTH);
    expect(res.height).toBe(DEFAULT_EMBED_HEIGHT);
    expect(res.provider_name).toBe("Meme Studio");
    expect(res.cache_age).toBe(DEFAULT_OEMBED_CACHE_AGE);
    expect(res.html).toContain("https://meme.example/embed/99");
  });

  it("scales down proportionally to fit maxWidth and maxHeight without upscaling", () => {
    const scaled = buildOEmbedResponse({
      embedUrl: "https://meme.example/embed/10",
      title: "Wide Meme",
      width: 1200,
      height: 600,
      maxWidth: 600,
      maxHeight: 500,
    });
    expect(scaled.width).toBe(600);
    expect(scaled.height).toBe(300);

    const notUpscaled = buildOEmbedResponse({
      embedUrl: "https://meme.example/embed/10",
      title: "Small Meme",
      width: 300,
      height: 200,
      maxWidth: 1000,
      maxHeight: 1000,
    });
    expect(notUpscaled.width).toBe(300);
    expect(notUpscaled.height).toBe(200);
  });

  it("includes optional provider, author, and thumbnail metadata", () => {
    const res = buildOEmbedResponse({
      embedUrl: "https://meme.example/embed/11",
      title: "Artifact #11",
      providerName: "Lore Drops",
      providerUrl: "https://meme.example",
      authorName: "@archivist",
      authorUrl: "https://meme.example/u/archivist",
      thumbnailUrl: "https://meme.example/thumbs/11.png",
      thumbnailWidth: 400,
      thumbnailHeight: 400,
      cacheAge: 7200,
    });

    expect(res.provider_url).toBe("https://meme.example/");
    expect(res.author_name).toBe("@archivist");
    expect(res.author_url).toBe("https://meme.example/u/archivist");
    expect(res.thumbnail_url).toBe("https://meme.example/thumbs/11.png");
    expect(res.thumbnail_width).toBe(400);
    expect(res.thumbnail_height).toBe(400);
    expect(res.cache_age).toBe(7200);
  });

  it("rejects unsafe optional URLs", () => {
    expect(() =>
      buildOEmbedResponse({
        embedUrl: "https://meme.example/embed/12",
        title: "Bad",
        thumbnailUrl: "javascript:void(0)",
      }),
    ).toThrow(/Unsafe thumbnailUrl protocol/);
  });
});

describe("parseReferralCode", () => {
  it("extracts and normalizes valid referral codes from multiple input shapes", () => {
    expect(parseReferralCode("https://meme.example/m/1?ref=Alice_42&foo=bar#top")).toBe("alice_42");
    expect(parseReferralCode(new URL("https://meme.example/m/1?ref=Lore-Bot"))).toBe("lore-bot");
    expect(parseReferralCode(new URLSearchParams("ref=User_99"))).toBe("user_99");
    expect(parseReferralCode("?ref=  Creator01  ")).toBe("creator01");
    expect(parseReferralCode("ref=RemixKing")).toBe("remixking");
    expect(parseReferralCode("/m/1?a=1&ref=PathRef")).toBe("pathref");
    expect(parseReferralCode("BareCode_1")).toBe("barecode_1");
  });

  it("returns null for missing, empty, oversized, or unsafe codes", () => {
    expect(parseReferralCode(null)).toBeNull();
    expect(parseReferralCode(undefined)).toBeNull();
    expect(parseReferralCode("")).toBeNull();
    expect(parseReferralCode("https://meme.example/m/1")).toBeNull();
    expect(parseReferralCode("/m/1")).toBeNull();
    expect(parseReferralCode("?ref=<script>")).toBeNull();
    expect(parseReferralCode("?ref=-leading-dash")).toBeNull();
    expect(parseReferralCode("?ref=a b")).toBeNull();
    expect(parseReferralCode("a".repeat(MAX_REFERRAL_CODE_LENGTH + 1))).toBeNull();
  });
});

describe("buildShareUrlWithRef", () => {
  it("attaches sanitized ref, remix_of, and UTM parameters while preserving existing query and hash", () => {
    const url = buildShareUrlWithRef(
      "https://meme.example/m/42?lang=en#details",
      "Alice_01",
      {
        remixOf: "Orig_9",
        utmSource: "x",
        utmMedium: "social",
        utmCampaign: "launch",
      },
    );

    const parsed = new URL(url);
    expect(parsed.searchParams.get("lang")).toBe("en");
    expect(parsed.searchParams.get("ref")).toBe("alice_01");
    expect(parsed.searchParams.get("remix_of")).toBe("orig_9");
    expect(parsed.searchParams.get("utm_source")).toBe("x");
    expect(parsed.searchParams.get("utm_medium")).toBe("social");
    expect(parsed.searchParams.get("utm_campaign")).toBe("launch");
    expect(parsed.hash).toBe("#details");
  });

  it("removes existing ref when provided refCode is invalid", () => {
    const url = buildShareUrlWithRef("https://meme.example/m/42?ref=old", "<bad>");
    expect(url).toBe("https://meme.example/m/42");
  });

  it("rejects non-http(s) URLs", () => {
    expect(() => buildShareUrlWithRef("javascript:alert(1)", "alice")).toThrow();
  });
});

describe("buildShareDestinations", () => {
  it("builds all five destinations with strict percent-encoding and normalized hashtags", () => {
    const links = buildShareDestinations({
      url: "https://meme.example/m/77",
      caption: "Certified archive classic & more!",
      hashtags: ["#Memes", "memes", "#LoreDrop", "bad-tag!", "GroupChat"],
      subject: "Archive drop #77",
      refCode: "Sender_7",
    });

    expect(Object.keys(links).sort()).toEqual([...SHARE_DESTINATIONS].sort());

    const expectedUrl = "https://meme.example/m/77?ref=sender_7";
    const encodedUrl = encodeURIComponent(expectedUrl);

    expect(links.x.href).toContain("https://x.com/intent/tweet?");
    expect(links.x.href).toContain(`url=${encodedUrl}`);
    expect(links.x.href).toContain(`text=${encodeURIComponent("Certified archive classic & more!")}`);
    expect(links.x.href).toContain(`hashtags=${encodeURIComponent("Memes,LoreDrop,GroupChat")}`);
    expect(links.x.href).not.toContain("+");

    expect(links.bluesky.href.startsWith("https://bsky.app/intent/compose?text=")).toBe(true);
    expect(links.bluesky.href).toContain(encodedUrl);
    expect(links.bluesky.href).toContain("%23Memes");
    expect(links.bluesky.href).toContain("%20");

    expect(links.reddit.href).toBe(
      `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodeURIComponent("Certified archive classic & more!")}`,
    );

    expect(links.whatsapp.href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(links.whatsapp.href).toContain(encodedUrl);

    expect(links.email.href.startsWith("mailto:?subject=")).toBe(true);
    expect(links.email.href).toContain(`subject=${encodeURIComponent("Archive drop #77")}`);
    expect(links.email.href).toContain(encodedUrl);
  });
});

describe("shouldShowPostExportPrompt", () => {
  const baseNow = 1_700_000_000_000;

  it("never shows before download completes", () => {
    const result = shouldShowPostExportPrompt({
      downloadCompleted: false,
      nowMs: baseNow,
    });
    expect(result).toEqual({
      show: false,
      reason: "download_incomplete",
      nextEligibleAtMs: null,
    });
  });

  it("respects dismissal and alreadyShared flags", () => {
    expect(
      shouldShowPostExportPrompt({
        downloadCompleted: true,
        dismissed: true,
        nowMs: baseNow,
      }),
    ).toEqual({ show: false, reason: "dismissed", nextEligibleAtMs: null });

    expect(
      shouldShowPostExportPrompt({
        downloadCompleted: true,
        alreadyShared: true,
        nowMs: baseNow,
      }),
    ).toEqual({ show: false, reason: "already_shared", nextEligibleAtMs: null });
  });

  it("enforces cooldown window and unlocks after cooldown expires", () => {
    const lastShownAtMs = baseNow - DEFAULT_SHARE_PROMPT_COOLDOWN_MS + 5_000;
    const blocked = shouldShowPostExportPrompt({
      downloadCompleted: true,
      nowMs: baseNow,
      lastShownAtMs,
    });
    expect(blocked.show).toBe(false);
    expect(blocked.reason).toBe("cooldown_active");
    expect(blocked.nextEligibleAtMs).toBe(lastShownAtMs + DEFAULT_SHARE_PROMPT_COOLDOWN_MS);

    const eligible = shouldShowPostExportPrompt({
      downloadCompleted: true,
      nowMs: baseNow + 5_000,
      lastShownAtMs,
    });
    expect(eligible).toEqual({ show: true, reason: "eligible", nextEligibleAtMs: null });
  });

  it("enforces minExports and maxShows thresholds", () => {
    expect(
      shouldShowPostExportPrompt({
        downloadCompleted: true,
        nowMs: baseNow,
        exportCount: 1,
        minExports: 2,
      }).reason,
    ).toBe("min_exports_not_met");

    expect(
      shouldShowPostExportPrompt({
        downloadCompleted: true,
        nowMs: baseNow,
        showCount: 3,
        maxShows: 3,
      }).reason,
    ).toBe("max_shows_reached");
  });

  it("shows on first completed export with no prior history", () => {
    expect(
      shouldShowPostExportPrompt({
        downloadCompleted: true,
        nowMs: baseNow,
      }),
    ).toEqual({ show: true, reason: "eligible", nextEligibleAtMs: null });
  });
});

describe("buildOfflineShareManifest", () => {
  it("builds a validated manifest with computed totals and attributed shareUrl", () => {
    const digest = "a".repeat(64);
    const manifest = buildOfflineShareManifest({
      id: "bundle-42",
      title: "Offline Lore Bundle",
      caption: "Saved for airplane mode",
      hashtags: ["#offline", "Memes", "#OFFLINE"],
      shareUrl: "https://meme.example/m/42",
      refCode: "OfflineUser",
      createdAt: "2026-12-28T12:00:00Z",
      assets: [
        {
          path: "media/meme.png",
          mimeType: "image/png",
          bytes: 120_000,
          role: "image",
          sha256: digest.toUpperCase(),
        },
        {
          path: "meta/caption.txt",
          mimeType: "text/plain",
          bytes: 256,
          role: "caption",
        },
      ],
    });

    expect(manifest.manifestVersion).toBe(OFFLINE_MANIFEST_VERSION);
    expect(manifest.id).toBe("bundle-42");
    expect(manifest.title).toBe("Offline Lore Bundle");
    expect(manifest.caption).toBe("Saved for airplane mode");
    expect(manifest.hashtags).toEqual(["offline", "Memes"]);
    expect(manifest.refCode).toBe("offlineuser");
    expect(manifest.shareUrl).toBe("https://meme.example/m/42?ref=offlineuser");
    expect(manifest.createdAt).toBe("2026-12-28T12:00:00.000Z");
    expect(manifest.totalBytes).toBe(120_256);
    expect(manifest.assetCount).toBe(2);
    expect(manifest.assets[0]?.sha256).toBe(digest);
  });

  it("rejects unsafe paths, empty assets, negative bytes, and invalid sha256", () => {
    expect(() =>
      buildOfflineShareManifest({
        id: "b1",
        title: "T",
        createdAt: 0,
        assets: [],
      }),
    ).toThrow(/at least one asset/);

    expect(() =>
      buildOfflineShareManifest({
        id: "b2",
        title: "T",
        createdAt: 0,
        assets: [{ path: "../secret.txt", mimeType: "text/plain", bytes: 1, role: "metadata" }],
      }),
    ).toThrow(/Unsafe offline asset path/);

    expect(() =>
      buildOfflineShareManifest({
        id: "b3",
        title: "T",
        createdAt: 0,
        assets: [{ path: "a.png", mimeType: "image/png", bytes: -10, role: "image" }],
      }),
    ).toThrow(/non-negative integer/);

    expect(() =>
      buildOfflineShareManifest({
        id: "b4",
        title: "T",
        createdAt: 0,
        assets: [{ path: "a.png", mimeType: "image/png", bytes: 10, role: "image", sha256: "xyz" }],
      }),
    ).toThrow(/invalid sha256/);
  });
});
