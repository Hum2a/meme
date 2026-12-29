import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type MemeDocument } from "./schemas";
import {
  MAX_BATCH_RENDER_ITEMS,
  RENDER_PARITY_FONTS,
  SPEC_SCHEMA_ID,
  SUPPORTED_ANIMATED_FORMATS,
  buildBatchRenderManifest,
  buildHeadlessRenderDescriptor,
  buildNotionEmbedPayload,
  buildSignedHotlinkUrl,
  buildSlackUnfurlPayload,
  buildSocialCardMeta,
  buildWordPressOEmbedPayload,
  canonicalizeMemeDocument,
  computeRenderParityWrap,
  exportMemeDocumentJsonSchema,
  hmacSha256Hex,
  resolveFullTextStyle,
  resolveImageSlot,
  resolveParityFont,
  sha256Hex,
  timingSafeEqualHex,
  validateAnimatedRenderRequest,
  validateBatchRenderRequest,
  validateSpecPortabilityRoundTrip,
  verifySignedHotlinkUrl,
} from "./spec-rendering";

function makeDoc(overrides: Partial<MemeDocument> = {}): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    templateId: "classic-two-line",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "top",
        text: "When the spec compiles on the first try",
        x: 0.5,
        y: 0.14,
        maxWidth: 0.9,
        fontSize: 0.075,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
      {
        id: "bottom",
        text: "Wait a second I forgot to run the tests",
        x: 0.5,
        y: 0.86,
        maxWidth: 0.9,
        fontSize: 0.075,
        fontFamily: "Impact, 'Arial Black', sans-serif",
        fill: "#FFFFFF",
        stroke: "#000000",
        strokeWidth: 6,
        uppercase: true,
        align: "center",
      },
    ],
    captionMode: "short",
    createdBy: "agent",
    ...overrides,
  };
}

describe("spec-rendering: crypto primitives (edge-safe)", () => {
  it("matches NIST/FIPS SHA-256 test vectors", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("matches RFC 4231 HMAC-SHA256 test vector #2", () => {
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("handles keys longer than SHA-256 block size (>64 bytes)", () => {
    const longKey = "k".repeat(131);
    const sig1 = hmacSha256Hex(longKey, "payload");
    const sig2 = hmacSha256Hex(longKey, "payload");
    expect(sig1).toMatch(/^[0-9a-f]{64}$/);
    expect(timingSafeEqualHex(sig1, sig2)).toBe(true);
    expect(timingSafeEqualHex(sig1, sig1.slice(0, 63) + (sig1[63] === "0" ? "1" : "0"))).toBe(false);
    expect(timingSafeEqualHex(sig1, "short")).toBe(false);
    expect(timingSafeEqualHex("", "")).toBe(false);
  });
});

describe("spec-rendering: JSON Schema export & portability round-trip", () => {
  it("exports Draft 2020-12 JSON Schema for MemeDocument v1", () => {
    const schema = exportMemeDocumentJsonSchema() as {
      $schema: string;
      $id: string;
      required: string[];
      properties: Record<string, Record<string, unknown>>;
      $defs: Record<string, unknown>;
    };
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.$id).toBe(SPEC_SCHEMA_ID);
    expect(schema.required).toEqual([
      "schemaVersion",
      "templateId",
      "width",
      "height",
      "layers",
    ]);
    expect(schema.properties.schemaVersion).toEqual({ const: 1 });
    expect(schema.properties.layers.maxItems).toBe(20);
    expect(schema.$defs.TextLayer).toBeDefined();
    expect(schema.$defs.ImageLayer).toBeDefined();
  });

  it("allows custom schemaId and title overrides", () => {
    const schema = exportMemeDocumentJsonSchema({
      schemaId: "https://example.com/custom.json",
      title: "Custom Meme Spec",
    });
    expect(schema.$id).toBe("https://example.com/custom.json");
    expect(schema.title).toBe("Custom Meme Spec");
  });

  it("round-trips valid MemeDocument v1 deterministically with sorted keys", () => {
    const doc = makeDoc({
      id: "doc-123",
      altText: "Two-line meme about compiling",
      captionText: "Archived lore",
      captionMode: "long-lore-drop",
    });
    const res = validateSpecPortabilityRoundTrip(doc);
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
    expect(res.preservedFields).toContain("schemaVersion");
    expect(res.preservedFields).toContain("captionText");
    expect(res.serialized).toBe(canonicalizeMemeDocument(res.normalized!));

    const reordered = {
      layers: doc.layers,
      height: doc.height,
      width: doc.width,
      templateId: doc.templateId,
      schemaVersion: doc.schemaVersion,
      createdBy: doc.createdBy,
      captionMode: doc.captionMode,
      captionText: doc.captionText,
      altText: doc.altText,
      id: doc.id,
    };
    expect(canonicalizeMemeDocument(reordered)).toBe(res.serialized);
  });

  it("rejects invalid schemaVersion or out-of-range dimensions", () => {
    const badVersion = validateSpecPortabilityRoundTrip({ ...makeDoc(), schemaVersion: 2 });
    expect(badVersion.ok).toBe(false);
    expect(badVersion.issues.length).toBeGreaterThan(0);

    const badSize = validateSpecPortabilityRoundTrip({ ...makeDoc(), width: 50 });
    expect(badSize.ok).toBe(false);
  });
});

describe("spec-rendering: full text styling, font parity wrap & headless descriptor", () => {
  it("resolves defaults and custom overrides in FullTextStyle", () => {
    const defaults = resolveFullTextStyle({});
    expect(defaults.fontWeight).toBe(900);
    expect(defaults.strokeJoin).toBe("round");
    expect(defaults.paintOrder).toBe("stroke-first");
    expect(defaults.uppercase).toBe(true);

    const custom = resolveFullTextStyle({
      fontWeight: 700,
      fontStyle: "italic",
      lineHeight: 1.4,
      letterSpacing: 2,
      backgroundColor: "#000000",
      backgroundPaddingX: 12,
      gradientEnabled: true,
      gradientStops: ["#ef4444", "#eab308"],
    });
    expect(custom.fontWeight).toBe(700);
    expect(custom.fontStyle).toBe("italic");
    expect(custom.backgroundColor).toBe("#000000");
    expect(custom.gradientEnabled).toBe(true);
  });

  it("resolves parity fonts accurately", () => {
    expect(RENDER_PARITY_FONTS).toHaveLength(4);
    expect(resolveParityFont("JetBrains Mono, Menlo").id).toBe("mono");
    expect(resolveParityFont("Georgia, serif").id).toBe("serif");
    expect(resolveParityFont("Inter, system-ui, sans-serif").id).toBe("inter");
    expect(resolveParityFont("Impact, sans-serif").id).toBe("impact");
    expect(resolveParityFont(undefined).id).toBe("impact");
  });

  it("wraps long text deterministically and supports maxLines truncation", () => {
    const wrapped = computeRenderParityWrap({
      text: "This is a deliberately long meme caption designed to wrap cleanly across multiple lines",
      canvasWidth: 800,
      canvasHeight: 800,
      maxWidth: 0.7,
      fontSize: 0.08,
      uppercase: true,
    });
    expect(wrapped.lines.length).toBeGreaterThan(1);
    expect(wrapped.fontSizePx).toBe(64);
    expect(wrapped.maxWidthPx).toBe(560);
    expect(wrapped.totalHeightPx).toBe(wrapped.lines.length * wrapped.lineHeightPx);
    expect(wrapped.truncated).toBe(false);

    const truncated = computeRenderParityWrap({
      text: "one two three four five six seven eight nine ten eleven twelve thirteen",
      canvasWidth: 500,
      canvasHeight: 500,
      maxWidth: 0.6,
      fontSize: 0.1,
      maxLines: 2,
    });
    expect(truncated.lines).toHaveLength(2);
    expect(truncated.truncated).toBe(true);
    expect(truncated.lines[1].endsWith("…")).toBe(true);
  });

  it("builds deterministic headless render descriptor with $0 cost and cacheKey", () => {
    const doc = makeDoc();
    const d1 = buildHeadlessRenderDescriptor(doc, { format: "webp", scale: 2, quality: 0.88 });
    const d2 = buildHeadlessRenderDescriptor(doc, { format: "webp", scale: 2, quality: 0.88 });
    const d3 = buildHeadlessRenderDescriptor(doc, { format: "png", scale: 1 });

    expect(d1.engine).toBe("headless-edge-v1");
    expect(d1.estimatedCostUsd).toBe(0);
    expect(d1.scaledWidth).toBe(2160);
    expect(d1.scaledHeight).toBe(2160);
    expect(d1.background).toEqual({ kind: "template", ref: "classic-two-line" });
    expect(d1.layers).toHaveLength(2);
    expect(d1.layers[0].xPx).toBe(540);
    expect(d1.cacheKey).toBe(d2.cacheKey);
    expect(d1.cacheKey).not.toBe(d3.cacheKey);
  });
});

describe("spec-rendering: animated GIF/MP4/WebM validation", () => {
  it("validates GIF, MP4, and WebM requests and computes frames/size", () => {
    expect(SUPPORTED_ANIMATED_FORMATS).toEqual(["gif", "mp4", "webm"]);
    for (const format of SUPPORTED_ANIMATED_FORMATS) {
      const res = validateAnimatedRenderRequest({
        document: makeDoc({ width: 512, height: 512 }),
        format,
        fps: 12,
        durationMs: 2000,
        layerAnimations: [
          { layerId: "top", preset: "pop", textEffect: "wiggle", startMs: 0, endMs: 1500 },
        ],
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.totalFrames).toBe(24);
        expect(res.estimatedDurationSec).toBe(2);
        expect(res.estimatedBytes).toBeGreaterThan(0);
      }
    }
  });

  it("rejects GIF > 30fps, excessive frame count, unknown layerId, and bad timing", () => {
    const gifHighFps = validateAnimatedRenderRequest({
      document: makeDoc(),
      format: "gif",
      fps: 45,
      durationMs: 1000,
    });
    expect(gifHighFps.ok).toBe(false);

    const tooManyFrames = validateAnimatedRenderRequest({
      document: makeDoc(),
      format: "mp4",
      fps: 60,
      durationMs: 15_000,
    });
    expect(tooManyFrames.ok).toBe(false);

    const badLayer = validateAnimatedRenderRequest({
      document: makeDoc({ width: 400, height: 400 }),
      format: "webm",
      fps: 10,
      durationMs: 1000,
      layerAnimations: [{ layerId: "missing", startMs: 800, endMs: 200 }],
    });
    expect(badLayer.ok).toBe(false);
    if (!badLayer.ok) {
      expect(badLayer.issues.some((i) => i.path.includes("layerId"))).toBe(true);
      expect(badLayer.issues.some((i) => i.path.includes("endMs"))).toBe(true);
    }
  });
});

describe("spec-rendering: batch up to 50 validator & manifest builder", () => {
  it("accepts exactly 50 items and builds deterministic manifest", () => {
    const items = Array.from({ length: MAX_BATCH_RENDER_ITEMS }, (_, idx) => ({
      id: `meme-${idx + 1}`,
      document: makeDoc({ templateId: idx % 2 === 0 ? "classic-two-line" : "statement-card" }),
      format: idx % 3 === 0 ? ("webp" as const) : idx % 3 === 1 ? ("jpeg" as const) : ("png" as const),
      scale: 1 as const,
    }));

    const validation = validateBatchRenderRequest({
      items,
      webhookUrl: "https://example.com/hooks/batch",
    });
    expect(validation.ok).toBe(true);

    const manifest = buildBatchRenderManifest(
      { items, failFast: true, webhookUrl: "https://example.com/hooks/batch" },
      { createdAtIso: "2026-12-29T00:00:00.000Z" },
    );
    expect(manifest.totalItems).toBe(50);
    expect(manifest.maxBatchSize).toBe(50);
    expect(manifest.estimatedCostUsd).toBe(0);
    expect(manifest.failFast).toBe(true);
    expect(manifest.formatCounts.webp + manifest.formatCounts.jpeg + manifest.formatCounts.png).toBe(50);
    expect(manifest.items[0].status).toBe("queued");
    expect(manifest.items[0].cacheKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects 51 items, duplicate item IDs, empty batch, and non-HTTPS webhook", () => {
    const fiftyOne = Array.from({ length: 51 }, () => ({ document: makeDoc() }));
    expect(validateBatchRenderRequest({ items: fiftyOne }).ok).toBe(false);
    expect(validateBatchRenderRequest({ items: [] }).ok).toBe(false);
    expect(
      validateBatchRenderRequest({
        items: [
          { id: "dup", document: makeDoc() },
          { id: "dup", document: makeDoc() },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validateBatchRenderRequest({
        items: [{ document: makeDoc() }],
        webhookUrl: "http://example.com/hook",
      }).ok,
    ).toBe(false);
  });
});

describe("spec-rendering: image slot resolver (asset_id / URL / $0-gated AI)", () => {
  it("resolves valid asset_id and rejects traversal or missing registry IDs", () => {
    const ok = resolveImageSlot(
      { kind: "asset_id", assetId: "hero_01.png" },
      { allowedAssetIds: ["hero_01.png"] },
    );
    expect(ok.ok).toBe(true);
    expect(ok.resolvedUrl).toBe("https://meme.humza.website/cdn/assets/hero_01.png");
    expect(ok.estimatedUsd).toBe(0);

    const traversal = resolveImageSlot({ kind: "asset_id", assetId: "../secret.png" });
    expect(traversal.ok).toBe(false);
    expect(traversal.errorCode).toBe("invalid_asset_id");

    const missing = resolveImageSlot(
      { kind: "asset_id", assetId: "ghost.png" },
      { allowedAssetIds: ["hero_01.png"] },
    );
    expect(missing.ok).toBe(false);
    expect(missing.errorCode).toBe("asset_not_found");
  });

  it("allows safe https URLs and blocks private/loopback/insecure URLs", () => {
    expect(resolveImageSlot({ kind: "url", url: "https://images.example.com/cat.png" }).ok).toBe(true);
    expect(resolveImageSlot({ kind: "url", url: "http://images.example.com/cat.png" }).ok).toBe(false);
    expect(resolveImageSlot({ kind: "url", url: "https://127.0.0.1/admin" }).ok).toBe(false);
    expect(resolveImageSlot({ kind: "url", url: "https://169.254.169.254/latest/meta-data" }).ok).toBe(false);
    expect(resolveImageSlot({ kind: "url", url: "https://10.0.0.5/internal.png" }).ok).toBe(false);
    expect(resolveImageSlot({ kind: "url", url: "javascript:alert(1)" }).ok).toBe(false);
  });

  it("gates AI prompt slots at $0 by default and respects kill switch", () => {
    const blocked = resolveImageSlot({
      kind: "ai_prompt",
      prompt: "a retro pixel cat",
      estimatedUsd: 0.05,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe("approval_required");
    expect(blocked.requiresApproval).toBe(true);

    const approved = resolveImageSlot({
      kind: "ai_prompt",
      prompt: "a retro pixel cat",
      estimatedUsd: 0.05,
      approvalConfirmed: true,
    });
    expect(approved.ok).toBe(true);

    const zeroCost = resolveImageSlot({
      kind: "ai_prompt",
      prompt: "deterministic svg placeholder",
      estimatedUsd: 0,
    });
    expect(zeroCost.ok).toBe(true);
    expect(zeroCost.requiresApproval).toBe(false);

    const killed = resolveImageSlot({
      kind: "ai_prompt",
      prompt: "a retro pixel cat",
      estimatedUsd: 0.05,
      approvalConfirmed: true,
      killSwitchEngaged: true,
    });
    expect(killed.ok).toBe(false);
    expect(killed.errorCode).toBe("kill_switch");
  });
});

describe("spec-rendering: signed hotlink URLs", () => {
  const secret = "test-signing-secret-do-not-use-in-prod";
  const now = 1_767_000_000;

  it("builds and verifies a signed hotlink URL with format and width bindings", () => {
    const signed = buildSignedHotlinkUrl({
      assetKey: "memes/2026/sample.png",
      secret,
      ttlSeconds: 300,
      nowEpochSeconds: now,
      format: "webp",
      maxWidth: 800,
    });
    expect(signed.expiresAt).toBe(now + 300);
    expect(signed.signature).toMatch(/^[0-9a-f]{64}$/);

    const ok = verifySignedHotlinkUrl({
      url: signed.url,
      secret,
      nowEpochSeconds: now + 100,
    });
    expect(ok).toEqual({
      ok: true,
      assetKey: "memes/2026/sample.png",
      expiresAt: now + 300,
      format: "webp",
      maxWidth: 800,
    });

    const expired = verifySignedHotlinkUrl({
      url: signed.url,
      secret,
      nowEpochSeconds: now + 301,
    });
    expect(expired).toEqual({ ok: false, reason: "expired" });

    const tampered = signed.url.replace("w=800", "w=1600");
    expect(
      verifySignedHotlinkUrl({ url: tampered, secret, nowEpochSeconds: now }),
    ).toEqual({ ok: false, reason: "invalid_signature" });

    expect(
      verifySignedHotlinkUrl({ url: signed.url, secret: "wrong", nowEpochSeconds: now }),
    ).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("rejects traversal keys, missing secret, and missing params", () => {
    expect(() =>
      buildSignedHotlinkUrl({ assetKey: "../etc/passwd", secret }),
    ).toThrow();
    expect(() =>
      buildSignedHotlinkUrl({ assetKey: "a.png", secret: "" }),
    ).toThrow();
    expect(
      verifySignedHotlinkUrl({
        url: "https://meme.humza.website/cdn/a.png",
        secret,
      }),
    ).toEqual({ ok: false, reason: "missing_params" });
  });
});

describe("spec-rendering: WordPress, Notion, Slack unfurls & social meta cards", () => {
  const sample = {
    title: 'Deploy Friday "YOLO" <v1>',
    description: "One typo woke three microservices.",
    pageUrl: "https://meme.humza.website/m/deploy-friday",
    imageUrl: "https://meme.humza.website/cdn/deploy-friday.png",
    width: 1080,
    height: 1350,
    authorName: "humza",
    templateName: "Classic Two-Line",
    altText: "Meme about deploying on Friday",
  };

  it("builds escaped WordPress oEmbed 1.0 payload", () => {
    const wp = buildWordPressOEmbedPayload(sample);
    expect(wp.version).toBe("1.0");
    expect(wp.type).toBe("photo");
    expect(wp.width).toBe(1080);
    expect(wp.height).toBe(1350);
    expect(wp.html).toContain('width="1080"');
    expect(wp.html).toContain("href=\"https://meme.humza.website/m/deploy-friday\"");
  });

  it("builds Notion embed payload and Slack Block Kit unfurl payload", () => {
    const notion = buildNotionEmbedPayload(sample);
    expect(notion.type).toBe("embed");
    expect(notion.attributes.some((a) => a.value === "1080×1350")).toBe(true);
    expect(notion.embedBlock.embed.url).toBe(sample.pageUrl);

    const slack = buildSlackUnfurlPayload(sample);
    expect(slack.blocks).toHaveLength(3);
    expect(slack.blocks[1].type).toBe("image");
    expect(slack.attachments[0].image_url).toBe(sample.imageUrl);
  });

  it("builds HTML-escaped OpenGraph and Twitter card meta tags", () => {
    const meta = buildSocialCardMeta({ ...sample, twitterHandle: "humza" });
    expect(meta.tags.some((t) => t.key === "og:image" && t.content === sample.imageUrl)).toBe(true);
    expect(meta.tags.some((t) => t.key === "twitter:card" && t.content === "summary_large_image")).toBe(true);
    expect(meta.tags.some((t) => t.key === "twitter:site" && t.content === "@humza")).toBe(true);
    expect(meta.html).toContain("&quot;YOLO&quot; &lt;v1&gt;");
    expect(meta.html).not.toContain("<v1>");
  });
});
