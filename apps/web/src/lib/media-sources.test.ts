import { describe, expect, it, vi } from "vitest";
import {
  ALLOWED_GIF_RATINGS,
  ALLOWED_IMAGE_LICENSES,
  BUILTIN_GIF_STICKER_CATALOG,
  BUILTIN_STOCK_IMAGE_CATALOG,
  DEFAULT_GIF_RATING,
  GIPHY_ENV_KEY,
  PEXELS_ENV_KEY,
  TENOR_ENV_KEY,
  UNSPLASH_ENV_KEY,
  computeContentHash,
  createGiphyGifStickerAdapter,
  createLocalGifStickerAdapter,
  createLocalStockSearchAdapter,
  createPexelsStockAdapter,
  createRecentUploadsStore,
  createTenorGifStickerAdapter,
  createTenorStockAdapter,
  createUnsplashStockAdapter,
  filterSafeGifStickers,
  filterVerifiedLicensedStockImages,
  isAllowedGifRating,
  isAllowedImageLicense,
  isSafeMediaUrl,
  normalizeGifRating,
  searchGifStickers,
  searchStockImages,
  type GifStickerItem,
  type GifStickerSearchAdapter,
  type ImageLicense,
  type StockImageItem,
  type StockSearchAdapter,
} from "./media-sources";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const TINY_GIF =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const TINY_SVG_A =
  "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Ccircle%20r%3D%225%22%2F%3E%3C%2Fsvg%3E";
const TINY_SVG_B =
  "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%225%22%20height%3D%225%22%2F%3E%3C%2Fsvg%3E";

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("media-sources shared helpers", () => {
  it("validates allowed image licenses strictly", () => {
    expect(ALLOWED_IMAGE_LICENSES).toEqual([
      "original",
      "cc0",
      "public-domain",
      "licensed",
    ]);
    for (const license of ALLOWED_IMAGE_LICENSES) {
      expect(isAllowedImageLicense(license)).toBe(true);
    }
    expect(isAllowedImageLicense("unverified")).toBe(false);
    expect(isAllowedImageLicense("copyrighted")).toBe(false);
    expect(isAllowedImageLicense("editorial")).toBe(false);
    expect(isAllowedImageLicense("")).toBe(false);
    expect(isAllowedImageLicense(null)).toBe(false);
  });

  it("validates and normalizes GIF ratings strictly", () => {
    expect(ALLOWED_GIF_RATINGS).toEqual(["g", "pg", "pg-13"]);
    expect(DEFAULT_GIF_RATING).toBe("pg");
    expect(isAllowedGifRating("g")).toBe(true);
    expect(isAllowedGifRating("pg")).toBe(true);
    expect(isAllowedGifRating("pg-13")).toBe(true);
    expect(isAllowedGifRating("r")).toBe(false);
    expect(isAllowedGifRating("nc-17")).toBe(false);
    expect(isAllowedGifRating("unrated")).toBe(false);

    expect(normalizeGifRating()).toBe("pg");
    expect(normalizeGifRating("   ")).toBe("pg");
    expect(normalizeGifRating("G")).toBe("g");
    expect(normalizeGifRating(" PG-13 ")).toBe("pg-13");
    expect(() => normalizeGifRating("r")).toThrow(/Unsupported GIF rating/i);
    expect(() => normalizeGifRating("nsfw")).toThrow(/Unsupported GIF rating/i);
  });

  it("accepts safe URLs/data URIs and rejects unsafe schemes or scriptable SVGs", () => {
    expect(isSafeMediaUrl("https://example.com/meme.png")).toBe(true);
    expect(isSafeMediaUrl("http://localhost:5173/test.webp")).toBe(true);
    expect(isSafeMediaUrl(TINY_PNG)).toBe(true);
    expect(isSafeMediaUrl(TINY_SVG_A)).toBe(true);

    expect(isSafeMediaUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeMediaUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeMediaUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(
      isSafeMediaUrl(
        "data:image/svg+xml;charset=utf-8,%3Csvg%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E%3C%2Fsvg%3E",
      ),
    ).toBe(false);
    expect(
      isSafeMediaUrl(
        "data:image/svg+xml;charset=utf-8,%3Csvg%20onload%3D%22evil()%22%3E%3C%2Fsvg%3E",
      ),
    ).toBe(false);
    expect(isSafeMediaUrl("")).toBe(false);
    expect(isSafeMediaUrl(undefined)).toBe(false);
  });

  it("computes deterministic pure-TS content hashes", () => {
    const h1 = computeContentHash(TINY_PNG);
    const h2 = computeContentHash(TINY_PNG);
    const h3 = computeContentHash(TINY_GIF);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^fnv64-[0-9a-f]{16}$/);
    expect(h1).not.toBe(h3);
  });
});

describe("PRJ-4560 createRecentUploadsStore", () => {
  it("stores metadata, inferred mimeType, byteSize, hash, dimensions, and license", () => {
    let clock = 1_000;
    const store = createRecentUploadsStore({
      now: () => {
        clock += 100;
        return clock;
      },
    });

    const item = store.add({
      name: "  My Cat.png  ",
      dataUri: TINY_PNG,
      dimensions: { width: 640, height: 480 },
      license: "original",
      attribution: "Shot by me",
    });

    expect(store.size).toBe(1);
    expect(item.id).toBe("upload-1");
    expect(item.name).toBe("My Cat.png");
    expect(item.mimeType).toBe("image/png");
    expect(item.dimensions).toEqual({ width: 640, height: 480 });
    expect(item.byteSize).toBeGreaterThan(0);
    expect(item.hash).toBe(computeContentHash(TINY_PNG));
    expect(item.license).toBe("original");
    expect(item.source).toBe("user-upload");
    expect(item.attribution).toBe("Shot by me");
    expect(item.createdAtMs).toBe(1_100);
    expect(item.lastUsedAtMs).toBe(1_100);
  });

  it("deduplicates by computed hash and promotes existing entry to front", () => {
    let clock = 10;
    const store = createRecentUploadsStore({
      maxItems: 3,
      now: () => ++clock,
    });

    const first = store.add({
      name: "First",
      dataUri: TINY_PNG,
      dimensions: { width: 100, height: 100 },
    });
    const second = store.add({
      name: "Second",
      dataUri: TINY_GIF,
      dimensions: { width: 200, height: 200 },
    });
    const dup = store.add({
      name: "First Renamed",
      dataUri: TINY_PNG,
      dimensions: { width: 120, height: 120 },
    });

    expect(store.size).toBe(2);
    expect(dup.id).toBe(first.id);
    expect(dup.createdAtMs).toBe(first.createdAtMs);
    expect(dup.lastUsedAtMs).toBeGreaterThan(second.lastUsedAtMs);
    expect(dup.name).toBe("First Renamed");
    expect(store.list().map((i) => i.id)).toEqual([first.id, second.id]);
  });

  it("deduplicates by explicit hash when supplied", () => {
    const store = createRecentUploadsStore({ maxItems: 5 });
    const a = store.add({
      name: "Variant A",
      dataUri: TINY_SVG_A,
      dimensions: { width: 50, height: 50 },
      hash: "sha256-same",
    });
    const b = store.add({
      name: "Variant B",
      dataUri: TINY_SVG_B,
      dimensions: { width: 60, height: 60 },
      hash: "sha256-same",
    });

    expect(store.size).toBe(1);
    expect(b.id).toBe(a.id);
    expect(store.getByHash("sha256-same")?.name).toBe("Variant B");
  });

  it("enforces ring-buffer maxItems by evicting oldest entries", () => {
    const store = createRecentUploadsStore({ maxItems: 2 });
    const a = store.add({
      name: "A",
      dataUri: TINY_PNG,
      dimensions: { width: 10, height: 10 },
      hash: "h-a",
    });
    const b = store.add({
      name: "B",
      dataUri: TINY_GIF,
      dimensions: { width: 10, height: 10 },
      hash: "h-b",
    });
    const c = store.add({
      name: "C",
      dataUri: TINY_SVG_A,
      dimensions: { width: 10, height: 10 },
      hash: "h-c",
    });

    expect(store.maxItems).toBe(2);
    expect(store.size).toBe(2);
    expect(store.list().map((i) => i.id)).toEqual([c.id, b.id]);
    expect(store.getById(a.id)).toBeNull();
    expect(store.remove(b.id)).toBe(true);
    expect(store.remove("missing")).toBe(false);
    expect(store.size).toBe(1);
    store.clear();
    expect(store.size).toBe(0);
  });

  it("supports maxItems 0 and initialItems ingestion", () => {
    const zeroStore = createRecentUploadsStore({ maxItems: 0 });
    zeroStore.add({
      name: "Ephemeral",
      dataUri: TINY_PNG,
      dimensions: { width: 10, height: 10 },
    });
    expect(zeroStore.size).toBe(0);
    expect(zeroStore.list()).toEqual([]);

    const seeded = createRecentUploadsStore({
      maxItems: 2,
      initialItems: [
        { name: "One", dataUri: TINY_PNG, dimensions: { width: 1, height: 1 }, hash: "1" },
        { name: "Two", dataUri: TINY_GIF, dimensions: { width: 1, height: 1 }, hash: "2" },
        { name: "Three", dataUri: TINY_SVG_A, dimensions: { width: 1, height: 1 }, hash: "3" },
      ],
    });
    expect(seeded.list().map((i) => i.name)).toEqual(["Three", "Two"]);
  });

  it("rejects unsafe data URIs, invalid dimensions, and disallowed licenses", () => {
    const store = createRecentUploadsStore();

    expect(() =>
      store.add({
        name: "Evil",
        dataUri: "javascript:alert(1)",
        dimensions: { width: 10, height: 10 },
      }),
    ).toThrow(/unsafe/i);

    expect(() =>
      store.add({
        name: "Zero",
        dataUri: TINY_PNG,
        dimensions: { width: 0, height: 100 },
      }),
    ).toThrow(/dimensions/i);

    expect(() =>
      store.add({
        name: "BadLicense",
        dataUri: TINY_PNG,
        dimensions: { width: 100, height: 100 },
        license: "scraped" as ImageLicense,
      }),
    ).toThrow(/license/i);
  });

  it("returns cloned items so caller mutations cannot corrupt internal state", () => {
    const store = createRecentUploadsStore();
    const added = store.add({
      name: "Immutable",
      dataUri: TINY_PNG,
      dimensions: { width: 400, height: 300 },
    });
    added.name = "Mutated";
    added.dimensions.width = 9999;

    const stored = store.getById(added.id);
    expect(stored?.name).toBe("Immutable");
    expect(stored?.dimensions).toEqual({ width: 400, height: 300 });
  });
});

describe("PRJ-4560 stock image search adapter", () => {
  it("ships a verified $0 built-in catalog covering original, cc0, and public-domain licenses", () => {
    expect(BUILTIN_STOCK_IMAGE_CATALOG.length).toBeGreaterThanOrEqual(6);
    const licenses = new Set(BUILTIN_STOCK_IMAGE_CATALOG.map((item) => item.license));
    expect(licenses.has("original")).toBe(true);
    expect(licenses.has("cc0")).toBe(true);
    expect(licenses.has("public-domain")).toBe(true);
    for (const item of BUILTIN_STOCK_IMAGE_CATALOG) {
      expect(item.verified).toBe(true);
      expect(isAllowedImageLicense(item.license)).toBe(true);
      expect(isSafeMediaUrl(item.url)).toBe(true);
      expect(isSafeMediaUrl(item.thumbnailUrl)).toBe(true);
    }
  });

  it("defaults searchStockImages to built-in $0 local catalog with query & license filtering", async () => {
    const all = await searchStockImages();
    expect(all.provider).toBe("local");
    expect(all.usedFallback).toBe(false);
    expect(all.estimatedCostUsd).toBe(0);
    expect(all.rejectedCount).toBe(0);
    expect(all.items.length).toBe(BUILTIN_STOCK_IMAGE_CATALOG.length);

    const gridMatches = await searchStockImages({ query: "GRID" });
    expect(gridMatches.items.length).toBeGreaterThanOrEqual(2);
    expect(
      gridMatches.items.every(
        (item) =>
          item.title.toLowerCase().includes("grid") ||
          item.tags.some((tag) => tag.includes("grid")),
      ),
    ).toBe(true);

    const cc0Only = await searchStockImages({ licenses: ["cc0"] });
    expect(cc0Only.items.length).toBeGreaterThan(0);
    expect(cc0Only.items.every((item) => item.license === "cc0")).toBe(true);

    const limited = await searchStockImages({ limit: 2 });
    expect(limited.items).toHaveLength(2);
    expect(limited.totalMatched).toBe(BUILTIN_STOCK_IMAGE_CATALOG.length);
  });

  it("strictly rejects unverified sources, unlicensed items, unsafe URLs, and undersized images", () => {
    const candidates: StockImageItem[] = [
      {
        id: "ok",
        title: "Valid CC0",
        url: "https://example.com/ok.jpg",
        thumbnailUrl: "https://example.com/ok-sm.jpg",
        dimensions: { width: 1200, height: 800 },
        provider: "local",
        license: "cc0",
        verified: true,
        tags: [],
      },
      {
        id: "unverified",
        title: "Unverified Source",
        url: "https://example.com/u.jpg",
        thumbnailUrl: "https://example.com/u-sm.jpg",
        dimensions: { width: 1200, height: 800 },
        provider: "unknown",
        license: "licensed",
        verified: false,
        tags: [],
      },
      {
        id: "bad-license",
        title: "Unknown License",
        url: "https://example.com/b.jpg",
        thumbnailUrl: "https://example.com/b-sm.jpg",
        dimensions: { width: 1200, height: 800 },
        provider: "unknown",
        license: "all-rights-reserved" as ImageLicense,
        verified: true,
        tags: [],
      },
      {
        id: "unsafe-url",
        title: "XSS URL",
        url: "javascript:alert(1)",
        thumbnailUrl: "https://example.com/x.jpg",
        dimensions: { width: 1200, height: 800 },
        provider: "local",
        license: "original",
        verified: true,
        tags: [],
      },
      {
        id: "too-small",
        title: "Tiny",
        url: "https://example.com/t.jpg",
        thumbnailUrl: "https://example.com/t-sm.jpg",
        dimensions: { width: 100, height: 100 },
        provider: "local",
        license: "original",
        verified: true,
        tags: [],
      },
    ];

    const filtered = filterVerifiedLicensedStockImages(candidates, {
      minWidth: 400,
      minHeight: 400,
    });
    expect(filtered.items.map((item) => item.id)).toEqual(["ok"]);
    expect(filtered.rejectedCount).toBe(4);
  });

  it("enforces strict license & verification checks on custom StockSearchAdapter outputs", async () => {
    const customAdapter: StockSearchAdapter = {
      id: "custom",
      name: "Custom Adapter",
      requiresApiKey: false,
      isConfigured: () => true,
      async search() {
        return {
          provider: "custom",
          usedFallback: false,
          estimatedCostUsd: 0,
          totalMatched: 2,
          rejectedCount: 0,
          items: [
            {
              id: "good",
              title: "Good",
              url: "https://cdn.example.com/good.png",
              thumbnailUrl: "https://cdn.example.com/good-t.png",
              dimensions: { width: 800, height: 600 },
              provider: "custom",
              license: "licensed",
              verified: true,
              tags: [],
            },
            {
              id: "sneaky-unverified",
              title: "Sneaky",
              url: "https://cdn.example.com/bad.png",
              thumbnailUrl: "https://cdn.example.com/bad-t.png",
              dimensions: { width: 800, height: 600 },
              provider: "custom",
              license: "licensed",
              verified: false,
              tags: [],
            },
          ],
        };
      },
    };

    const result = await searchStockImages({ adapter: customAdapter });
    expect(result.items.map((item) => item.id)).toEqual(["good"]);
    expect(result.rejectedCount).toBe(1);
  });

  it("supports pluggable Unsplash, Pexels, and Tenor stock adapters via env keys", async () => {
    const unsplashFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        results: [
          {
            id: "u1",
            alt_description: "Funny cat",
            width: 1200,
            height: 900,
            urls: {
              regular: "https://images.unsplash.com/cat.jpg",
              small: "https://images.unsplash.com/cat-sm.jpg",
            },
            user: { name: "Alex" },
            tags: [{ title: "cat" }],
          },
          {
            id: "u2",
            alt_description: "Missing author",
            width: 800,
            height: 600,
            urls: {
              regular: "https://images.unsplash.com/no-author.jpg",
              small: "https://images.unsplash.com/no-author-sm.jpg",
            },
            user: {},
          },
        ],
      }),
    );

    const unsplash = createUnsplashStockAdapter({ fetcher: unsplashFetch });
    expect(unsplash.isConfigured({})).toBe(false);
    expect(unsplash.isConfigured({ [UNSPLASH_ENV_KEY]: "test-key" })).toBe(true);

    const uRes = await searchStockImages({
      provider: "unsplash",
      query: "cat",
      env: { [UNSPLASH_ENV_KEY]: "test-unsplash-key" },
      fetcher: unsplashFetch,
    });
    expect(uRes.provider).toBe("unsplash");
    expect(uRes.items.map((i) => i.id)).toEqual(["u1"]);
    expect(uRes.rejectedCount).toBe(1);
    expect(uRes.usedFallback).toBe(false);
    expect(unsplashFetch).toHaveBeenCalledTimes(1);
    const [uUrl, uInit] = unsplashFetch.mock.calls[0];
    expect(String(uUrl)).toContain("api.unsplash.com/search/photos");
    expect((uInit?.headers as Record<string, string>).Authorization).toBe(
      "Client-ID test-unsplash-key",
    );

    const pexelsFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        photos: [
          {
            id: 42,
            alt: "Neon room",
            width: 1600,
            height: 1000,
            photographer: "Sam",
            src: {
              large: "https://images.pexels.com/42.jpg",
              medium: "https://images.pexels.com/42-md.jpg",
            },
          },
        ],
      }),
    );
    const pexels = createPexelsStockAdapter({
      env: { [PEXELS_ENV_KEY]: "test-pexels-key" },
      fetcher: pexelsFetch,
    });
    expect(pexels.isConfigured()).toBe(true);
    const pRes = await searchStockImages({ adapter: pexels, query: "neon" });
    expect(pRes.provider).toBe("pexels");
    expect(pRes.items[0].id).toBe("42");
    expect(pRes.items[0].license).toBe("licensed");

    const tenorFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        results: [
          {
            id: "t1",
            content_description: "Shocked gasp",
            media_formats: {
              gif: { url: "https://media.tenor.com/t1.gif", dims: [480, 360] },
              tinygif: { url: "https://media.tenor.com/t1-t.gif", dims: [240, 180] },
            },
            tags: ["gasp", "shock"],
          },
        ],
      }),
    );
    const tenor = createTenorStockAdapter({
      env: { [TENOR_ENV_KEY]: "test-tenor-key" },
      fetcher: tenorFetch,
    });
    const tRes = await searchStockImages({ adapter: tenor, query: "shock" });
    expect(tRes.provider).toBe("tenor");
    expect(tRes.items[0].id).toBe("t1");
    expect(tRes.items[0].dimensions).toEqual({ width: 480, height: 360 });
  });

  it("falls back to built-in $0 catalog when remote key is missing or fails, unless disabled", async () => {
    const fallbackUnconfigured = await searchStockImages({
      provider: "unsplash",
      query: "comic",
      env: {},
    });
    expect(fallbackUnconfigured.provider).toBe("local");
    expect(fallbackUnconfigured.usedFallback).toBe(true);
    expect(fallbackUnconfigured.estimatedCostUsd).toBe(0);
    expect(fallbackUnconfigured.items.length).toBeGreaterThan(0);

    await expect(
      searchStockImages({
        provider: "pexels",
        env: {},
        allowFallback: false,
      }),
    ).rejects.toThrow(PEXELS_ENV_KEY);

    const failingFetch = vi.fn<typeof fetch>().mockResolvedValue(makeJsonResponse({}, 503));
    const fallbackOnError = await searchStockImages({
      provider: "unsplash",
      query: "whiteboard",
      env: { [UNSPLASH_ENV_KEY]: "k" },
      fetcher: failingFetch,
    });
    expect(fallbackOnError.provider).toBe("local");
    expect(fallbackOnError.usedFallback).toBe(true);

    await expect(
      searchStockImages({
        provider: "unsplash",
        env: { [UNSPLASH_ENV_KEY]: "k" },
        fetcher: failingFetch,
        allowFallback: false,
      }),
    ).rejects.toThrow(/503/);

    await expect(
      searchStockImages({ provider: "nonexistent-provider" }),
    ).rejects.toThrow(/Unknown stock image provider/i);
  });

  it("createLocalStockSearchAdapter reports $0 cost and never needs an API key", async () => {
    const local = createLocalStockSearchAdapter();
    expect(local.requiresApiKey).toBe(false);
    expect(local.isConfigured()).toBe(true);
    const res = await local.search({ query: "blueprint" });
    expect(res.items.length).toBe(1);
    expect(res.items[0].id).toBe("stock-graph-paper");
    expect(res.estimatedCostUsd).toBe(0);
  });
});

describe("PRJ-4563 GIF sticker search adapter", () => {
  it("defaults to pg rating, safeMode true, and deterministic $0 local catalog", async () => {
    const res = await searchGifStickers();
    expect(res.provider).toBe("local");
    expect(res.rating).toBe("pg");
    expect(res.safeMode).toBe(true);
    expect(res.usedFallback).toBe(false);
    expect(res.estimatedCostUsd).toBe(0);
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.every((item) => item.rating === "g" || item.rating === "pg")).toBe(
      true,
    );
    expect(res.blockedCount).toBe(
      BUILTIN_GIF_STICKER_CATALOG.filter((item) => item.rating === "pg-13").length,
    );
  });

  it("filters deterministically across g, pg, and pg-13 rating ceilings", async () => {
    const gOnly = await searchGifStickers({ rating: "g" });
    expect(gOnly.rating).toBe("g");
    expect(gOnly.items.length).toBeGreaterThan(0);
    expect(gOnly.items.every((item) => item.rating === "g")).toBe(true);

    const pg13 = await searchGifStickers({ rating: "pg-13" });
    expect(pg13.rating).toBe("pg-13");
    expect(pg13.items.length).toBe(BUILTIN_GIF_STICKER_CATALOG.length);
    expect(pg13.blockedCount).toBe(0);
    expect(pg13.items.some((item) => item.rating === "pg-13")).toBe(true);

    const queryMatch = await searchGifStickers({
      query: "side eye",
      rating: "pg",
    });
    expect(queryMatch.items.map((i) => i.id)).toEqual(["gif-side-eye-pg"]);
  });

  it("enforces strict rating bounds and safe-mode filtering", async () => {
    await expect(
      searchGifStickers({ rating: "r" as "pg" }),
    ).rejects.toThrow(/Unsupported GIF rating/i);
    await expect(
      searchGifStickers({ rating: "nc-17" as "pg" }),
    ).rejects.toThrow(/Unsupported GIF rating/i);

    const candidates: GifStickerItem[] = [
      {
        id: "safe-sticker",
        title: "Happy Wave",
        url: "https://media.example.com/wave.gif",
        previewUrl: "https://media.example.com/wave-sm.gif",
        dimensions: { width: 200, height: 200 },
        provider: "local",
        rating: "g",
        tags: ["wave", "hi"],
        isSticker: true,
        license: "original",
      },
      {
        id: "r-rated",
        title: "Too Spicy",
        url: "https://media.example.com/r.gif",
        previewUrl: "https://media.example.com/r-sm.gif",
        dimensions: { width: 200, height: 200 },
        provider: "giphy",
        rating: "r" as "pg",
        tags: ["spicy"],
        isSticker: true,
        license: "licensed",
      },
      {
        id: "nsfw-tagged",
        title: "Bad Tag",
        url: "https://media.example.com/n.gif",
        previewUrl: "https://media.example.com/n-sm.gif",
        dimensions: { width: 200, height: 200 },
        provider: "tenor",
        rating: "pg",
        tags: ["nsfw"],
        isSticker: true,
        license: "licensed",
      },
      {
        id: "not-sticker",
        title: "Full GIF Clip",
        url: "https://media.example.com/clip.gif",
        previewUrl: "https://media.example.com/clip-sm.gif",
        dimensions: { width: 480, height: 270 },
        provider: "giphy",
        rating: "g",
        tags: ["clip"],
        isSticker: false,
        license: "licensed",
      },
      {
        id: "xss-sticker",
        title: "Unsafe URL",
        url: "javascript:alert(1)",
        previewUrl: "https://media.example.com/x.gif",
        dimensions: { width: 100, height: 100 },
        provider: "local",
        rating: "g",
        tags: [],
        isSticker: true,
        license: "original",
      },
    ];

    const strict = filterSafeGifStickers(candidates, {
      rating: "pg",
      safeMode: true,
      stickersOnly: true,
    });
    expect(strict.items.map((item) => item.id)).toEqual(["safe-sticker"]);
    expect(strict.blockedCount).toBe(4);

    const allowNonStickers = filterSafeGifStickers(candidates, {
      rating: "pg-13",
      safeMode: true,
      stickersOnly: false,
    });
    expect(allowNonStickers.items.map((item) => item.id)).toEqual([
      "safe-sticker",
      "not-sticker",
    ]);
  });

  it("supports pluggable Tenor and Giphy GIF sticker adapters with strict safe-mode", async () => {
    const tenorFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        results: [
          {
            id: "tg1",
            content_description: "Dance sticker",
            rating: "g",
            media_formats: {
              gif: { url: "https://media.tenor.com/tg1.gif", dims: [256, 256] },
              tinygif: { url: "https://media.tenor.com/tg1-s.gif", dims: [128, 128] },
            },
            tags: ["dance", "happy"],
            hasaudio: false,
          },
          {
            id: "tg2",
            content_description: "PG-13 roast",
            rating: "pg-13",
            media_formats: {
              gif: { url: "https://media.tenor.com/tg2.gif", dims: [256, 256] },
              tinygif: { url: "https://media.tenor.com/tg2-s.gif", dims: [128, 128] },
            },
            tags: ["roast"],
            hasaudio: false,
          },
          {
            id: "tg3",
            content_description: "Unrated blocked",
            rating: "off",
            media_formats: {
              gif: { url: "https://media.tenor.com/tg3.gif", dims: [256, 256] },
              tinygif: { url: "https://media.tenor.com/tg3-s.gif", dims: [128, 128] },
            },
            tags: [],
            hasaudio: false,
          },
        ],
      }),
    );

    const tenor = createTenorGifStickerAdapter({ fetcher: tenorFetch });
    expect(tenor.isConfigured({})).toBe(false);
    expect(tenor.isConfigured({ [TENOR_ENV_KEY]: "k" })).toBe(true);

    const tenorRes = await searchGifStickers({
      provider: "tenor",
      query: "dance",
      rating: "pg",
      env: { [TENOR_ENV_KEY]: "test-tenor" },
      fetcher: tenorFetch,
    });
    expect(tenorRes.provider).toBe("tenor");
    expect(tenorRes.items.map((item) => item.id)).toEqual(["tg1"]);
    expect(tenorRes.blockedCount).toBe(2);
    const tenorUrl = String(tenorFetch.mock.calls[0][0]);
    expect(tenorUrl).toContain("contentfilter=medium");
    expect(tenorUrl).toContain("searchfilter=sticker");

    const giphyFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        data: [
          {
            id: "gp1",
            title: "Cheer Sticker",
            rating: "g",
            is_sticker: 1,
            images: {
              original: {
                url: "https://media.giphy.com/gp1.gif",
                width: "200",
                height: "200",
              },
              fixed_width: {
                url: "https://media.giphy.com/gp1-fw.gif",
                width: "120",
                height: "120",
              },
            },
          },
          {
            id: "gp2",
            title: "Blocked R Sticker",
            rating: "r",
            is_sticker: 1,
            images: {
              original: {
                url: "https://media.giphy.com/gp2.gif",
                width: "200",
                height: "200",
              },
            },
          },
        ],
      }),
    );

    const giphy = createGiphyGifStickerAdapter({ fetcher: giphyFetch });
    expect(giphy.isConfigured({})).toBe(false);
    expect(giphy.isConfigured({ [GIPHY_ENV_KEY]: "k" })).toBe(true);

    const giphyRes = await searchGifStickers({
      provider: "giphy",
      query: "cheer",
      rating: "g",
      env: { [GIPHY_ENV_KEY]: "test-giphy" },
      fetcher: giphyFetch,
    });
    expect(giphyRes.provider).toBe("giphy");
    expect(giphyRes.items.map((item) => item.id)).toEqual(["gp1"]);
    expect(giphyRes.blockedCount).toBe(1);
    const giphyUrl = String(giphyFetch.mock.calls[0][0]);
    expect(giphyUrl).toContain("/stickers/search");
    expect(giphyUrl).toContain("rating=g");
  });

  it("falls back to local catalog when GIF provider is unconfigured or errors", async () => {
    const fallbackRes = await searchGifStickers({
      provider: "giphy",
      query: "fire",
      env: {},
    });
    expect(fallbackRes.provider).toBe("local");
    expect(fallbackRes.usedFallback).toBe(true);
    expect(fallbackRes.estimatedCostUsd).toBe(0);
    expect(fallbackRes.items.map((i) => i.id)).toEqual(["gif-this-is-fine-pg"]);

    await expect(
      searchGifStickers({
        provider: "tenor",
        env: {},
        allowFallback: false,
      }),
    ).rejects.toThrow(TENOR_ENV_KEY);

    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    const offlineFallback = await searchGifStickers({
      provider: "giphy",
      query: "thumbs",
      env: { [GIPHY_ENV_KEY]: "k" },
      fetcher: failingFetch,
    });
    expect(offlineFallback.provider).toBe("local");
    expect(offlineFallback.usedFallback).toBe(true);
    expect(offlineFallback.items.map((i) => i.id)).toEqual(["gif-thumbs-up-g"]);
  });

  it("re-enforces safe-mode on custom GifStickerSearchAdapter results", async () => {
    const custom: GifStickerSearchAdapter = {
      id: "custom-gif",
      name: "Custom GIF",
      requiresApiKey: false,
      isConfigured: () => true,
      async search() {
        return {
          provider: "custom-gif",
          rating: "pg",
          safeMode: true,
          usedFallback: false,
          estimatedCostUsd: 0,
          totalMatched: 2,
          blockedCount: 0,
          items: [
            {
              id: "ok",
              title: "Ok Sticker",
              url: "https://media.example.com/ok.gif",
              previewUrl: "https://media.example.com/ok-s.gif",
              dimensions: { width: 128, height: 128 },
              provider: "custom-gif",
              rating: "pg",
              tags: ["ok"],
              isSticker: true,
              license: "licensed",
            },
            {
              id: "blocked-r",
              title: "Explicit R",
              url: "https://media.example.com/r.gif",
              previewUrl: "https://media.example.com/r-s.gif",
              dimensions: { width: 128, height: 128 },
              provider: "custom-gif",
              rating: "r" as "pg",
              tags: ["explicit"],
              isSticker: true,
              license: "licensed",
            },
          ],
        };
      },
    };

    const res = await searchGifStickers({ adapter: custom, rating: "pg" });
    expect(res.items.map((i) => i.id)).toEqual(["ok"]);
    expect(res.blockedCount).toBe(1);
  });

  it("createLocalGifStickerAdapter works directly at $0 without API keys", async () => {
    const local = createLocalGifStickerAdapter();
    expect(local.requiresApiKey).toBe(false);
    expect(local.isConfigured()).toBe(true);
    const res = await local.search({ query: "sparkle", rating: "g" });
    expect(res.items.map((i) => i.id)).toEqual(["gif-sparkles-g"]);
    expect(res.estimatedCostUsd).toBe(0);
  });
});
