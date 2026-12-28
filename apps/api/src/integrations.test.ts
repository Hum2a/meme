import { describe, expect, it } from "vitest";
import {
  API_VERSIONING_POLICY,
  CROSS_POST_TARGETS,
  buildCrossPostPayload,
  buildDeprecationHeaders,
  parseBotMemeCommand,
} from "./lib/integrations";

const SAFE_CAPTION =
  "Nobody asked for this lore drop, yet the timeline demanded receipts. We are unpacking the exact chain of events that turned a quiet Tuesday into pure group-chat chaos. Save this for the next debate and drop your verdict below. #memes #loredrop #relatable #groupchat";

describe("API_VERSIONING_POLICY", () => {
  it("exposes the canonical v1 versioning policy", () => {
    expect(API_VERSIONING_POLICY).toEqual({
      current: "v1",
      additiveChangesAllowed: true,
      breakingRequiresNewMajor: true,
    });
  });
});

describe("buildDeprecationHeaders", () => {
  it("formats Deprecation, Sunset (RFC 7231), and Link headers", () => {
    const headers = buildDeprecationHeaders({
      sunsetIso: "2027-07-01T00:00:00Z",
      replacementPath: "/v2/memes",
    });

    expect(headers).toEqual({
      Deprecation: "true",
      Sunset: "Thu, 01 Jul 2027 00:00:00 GMT",
      Link: '</v2/memes>; rel="successor-version"',
    });
  });

  it("includes deprecation documentation URL when provided", () => {
    const headers = buildDeprecationHeaders({
      sunsetIso: "2027-09-15T12:30:00Z",
      replacementPath: "/v2/render",
      docUrl: "https://docs.example.com/deprecations/render-v1",
    });

    expect(headers.Deprecation).toBe("true");
    expect(headers.Sunset).toBe("Wed, 15 Sep 2027 12:30:00 GMT");
    expect(headers.Link).toBe(
      '</v2/render>; rel="successor-version", <https://docs.example.com/deprecations/render-v1>; rel="deprecation"'
    );
  });

  it("throws on invalid sunsetIso or empty replacementPath", () => {
    expect(() =>
      buildDeprecationHeaders({
        sunsetIso: "not-a-timestamp",
        replacementPath: "/v2/memes",
      })
    ).toThrow(/Invalid sunsetIso/);

    expect(() =>
      buildDeprecationHeaders({
        sunsetIso: "2027-07-01T00:00:00Z",
        replacementPath: "   ",
      })
    ).toThrow(/replacementPath/);
  });
});

describe("buildCrossPostPayload", () => {
  it("builds normalized ready-to-upload payloads for all supported targets", () => {
    for (const target of CROSS_POST_TARGETS) {
      const res = buildCrossPostPayload({
        slug: "canon-event-042",
        imageCdnUrl: "https://cdn.example.com/memes/canon-event-042.png",
        caption: SAFE_CAPTION,
        account: "@unsolicited.lore.drops",
        target,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.payload.target).toBe(target);
      expect(res.payload.slug).toBe("canon-event-042");
      expect(res.payload.status).toBe("ready");
      expect(res.payload.scheduledAt).toBeUndefined();
      expect(res.payload.body).toBeTruthy();
    }
  });

  it("normalizes scheduledAt when provided", () => {
    const res = buildCrossPostPayload({
      slug: "scheduled-001",
      imageCdnUrl: "https://cdn.example.com/memes/scheduled-001.png",
      caption: SAFE_CAPTION,
      account: "@unsolicited.lore.drops",
      scheduledAt: "2027-08-01T18:00:00Z",
      target: "instagram",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.payload.status).toBe("scheduled");
    expect(res.payload.scheduledAt).toBe("2027-08-01T18:00:00.000Z");
    expect(res.payload.body.scheduled_publish_time).toBe(
      "2027-08-01T18:00:00.000Z"
    );
  });

  it("rejects unsupported targets cleanly", () => {
    const res = buildCrossPostPayload({
      slug: "bad-target",
      imageCdnUrl: "https://cdn.example.com/memes/bad.png",
      caption: SAFE_CAPTION,
      account: "@unsolicited.lore.drops",
      target: "myspace",
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe("invalid_target");
  });

  it("blocks unsafe captions before building a payload", () => {
    const res = buildCrossPostPayload({
      slug: "unsafe-001",
      imageCdnUrl: "https://cdn.example.com/memes/unsafe.png",
      caption:
        "Shoutout to humza for this chaotic lore drop that accidentally reveals personal info in the caption before anyone could review it properly in the cross-post adapter.",
      account: "@unsolicited.lore.drops",
      target: "buffer",
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe("caption_safety_failed");
    expect(res.flaggedTerms).toContain("humza");
    expect(res.issues?.length).toBeGreaterThan(0);
  });

  it("rejects invalid scheduledAt timestamps", () => {
    const res = buildCrossPostPayload({
      slug: "bad-time",
      imageCdnUrl: "https://cdn.example.com/memes/bad-time.png",
      caption: SAFE_CAPTION,
      account: "@unsolicited.lore.drops",
      scheduledAt: "next tuesday",
      target: "moonpost",
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe("invalid_scheduled_at");
  });
});

describe("parseBotMemeCommand", () => {
  it("parses key/value /meme commands with template, top, and bottom", () => {
    const res = parseBotMemeCommand(
      '/meme template="drake-hotline" top="Manual deploys" bottom="Automated checks"'
    );

    expect(res).toEqual({
      ok: true,
      templateHint: "drake-hotline",
      lines: ["Manual deploys", "Automated checks"],
    });
  });

  it("handles escaped quotes and unquoted template slugs", () => {
    const res = parseBotMemeCommand(
      '/meme template=two-buttons top="Ship \\"fast\\"" bottom="Write tests"'
    );

    expect(res).toEqual({
      ok: true,
      templateHint: "two-buttons",
      lines: ['Ship "fast"', "Write tests"],
    });
  });

  it("parses positional quoted strings cleanly", () => {
    const res = parseBotMemeCommand('/meme "first line" "second line"');

    expect(res).toEqual({
      ok: true,
      lines: ["first line", "second line"],
    });
  });

  it("rejects empty commands or commands with no text lines", () => {
    expect(parseBotMemeCommand("").ok).toBe(false);
    expect(parseBotMemeCommand("   ").ok).toBe(false);
    expect(parseBotMemeCommand("/meme").ok).toBe(false);
    expect(parseBotMemeCommand('/meme template="drake"').ok).toBe(false);
    expect(parseBotMemeCommand('/meme "" ""').ok).toBe(false);
  });
});
