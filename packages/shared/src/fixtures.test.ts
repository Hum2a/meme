import { describe, expect, it } from "vitest";
import { checkCaptionSafety } from "./caption";
import {
  buildBatchMemeDocs,
  buildResponsiveEmbedSnippet,
  DEFAULT_BATCH_TEMPLATE_IDS,
  SANDBOX_EMBED_THEMES,
  SANDBOX_FIXTURE_MEMES,
  SANDBOX_FIXTURE_REQUESTS,
  SANDBOX_FIXTURE_TIMESTAMP,
  SANDBOX_FIXTURE_USERS,
} from "./fixtures";
import { buildInstagramDryRunPackage } from "./policy";
import {
  AiEstimateRequestSchema,
  CaptionCheckRequestSchema,
  IgDryRunRequestSchema,
  MemeDocumentSchema,
  SCHEMA_VERSION,
} from "./schemas";
import { getTemplateById } from "./templates";

describe("Sandbox Fixtures (PRJ-4839, PRJ-4842)", () => {
  it("validates every SANDBOX_FIXTURE_MEMES entry against MemeDocumentSchema", () => {
    expect(SANDBOX_FIXTURE_MEMES.length).toBeGreaterThanOrEqual(4);
    const ids = new Set<string>();

    for (const meme of SANDBOX_FIXTURE_MEMES) {
      const parsed = MemeDocumentSchema.safeParse(meme);
      expect(parsed.success, `fixture ${meme.id} failed schema validation`).toBe(true);
      expect(meme.schemaVersion).toBe(SCHEMA_VERSION);
      expect(meme.id).toBeTruthy();
      expect(ids.has(meme.id!)).toBe(false);
      ids.add(meme.id!);

      expect(getTemplateById(meme.templateId)).toBeDefined();
      expect(meme.altText && meme.altText.trim().length).toBeGreaterThanOrEqual(20);

      const safety = checkCaptionSafety(
        meme.captionText ?? "",
        "@unsolicited.lore.drops",
        meme.captionMode
      );
      expect(safety.ok).toBe(true);
      expect(safety.flaggedTerms).toEqual([]);
    }
  });

  it("provides deterministic sandbox users with zero real PII", () => {
    expect(SANDBOX_FIXTURE_USERS.length).toBeGreaterThanOrEqual(4);
    const ids = new Set<string>();

    for (const user of SANDBOX_FIXTURE_USERS) {
      expect(ids.has(user.id)).toBe(false);
      ids.add(user.id);
      expect(user.isSandbox).toBe(true);
      expect(user.createdAt).toBe(SANDBOX_FIXTURE_TIMESTAMP);
      expect(user.accountScope).toBe("@unsolicited.lore.drops");
      expect(user.handle.startsWith("@")).toBe(true);
    }
  });

  it("validates sandbox requests against API schemas and expected outcomes", () => {
    expect(SANDBOX_FIXTURE_REQUESTS.length).toBeGreaterThanOrEqual(4);

    const okCaptionReq = SANDBOX_FIXTURE_REQUESTS.find((r) => r.id === "sandbox-req-caption-ok")!;
    const okParsed = CaptionCheckRequestSchema.parse(okCaptionReq.payload);
    expect(checkCaptionSafety(okParsed.caption, okParsed.account, okParsed.mode).ok).toBe(true);

    const flaggedReq = SANDBOX_FIXTURE_REQUESTS.find((r) => r.id === "sandbox-req-caption-flagged")!;
    const flaggedParsed = CaptionCheckRequestSchema.parse(flaggedReq.payload);
    const flaggedCheck = checkCaptionSafety(
      flaggedParsed.caption,
      flaggedParsed.account,
      flaggedParsed.mode
    );
    expect(flaggedCheck.ok).toBe(false);
    expect(flaggedCheck.flaggedTerms.length).toBeGreaterThan(0);

    const estimateReq = SANDBOX_FIXTURE_REQUESTS.find((r) => r.id === "sandbox-req-ai-estimate-cap")!;
    expect(AiEstimateRequestSchema.safeParse(estimateReq.payload).success).toBe(true);

    const dryRunReq = SANDBOX_FIXTURE_REQUESTS.find((r) => r.id === "sandbox-req-ig-dry-run")!;
    const dryRunParsed = IgDryRunRequestSchema.parse(dryRunReq.payload);
    const pkg = buildInstagramDryRunPackage(
      dryRunParsed.document,
      dryRunParsed.account,
      dryRunParsed.altText,
      dryRunParsed.scheduledForIso
    );
    expect(pkg.ok).toBe(true);
  });
});

describe("buildBatchMemeDocs (PRJ-4843, PRJ-4844, PRJ-4864)", () => {
  it("generates N deterministic schema-valid MemeDocument v1 payloads with accessible alt text", () => {
    const lines = [
      ["FIRST LINE OF LORE", "SECOND LINE OF LORE"],
      ["PAYING FOR WATERMARKS", "USING FREE OPEN TEMPLATES"],
      ["SHIP IT", "FIX IT IN PROD", "DENY EVERYTHING"],
    ];

    const first = buildBatchMemeDocs("late night deploys", lines, {
      idPrefix: "nightly",
      captionMode: "long-lore-drop",
      createdBy: "agent",
    });
    const second = buildBatchMemeDocs("late night deploys", lines, {
      idPrefix: "nightly",
      captionMode: "long-lore-drop",
      createdBy: "agent",
    });

    expect(first).toEqual(second);
    expect(first.count).toBe(3);
    expect(first.docs).toHaveLength(3);
    expect(first.metadata).toHaveLength(3);
    expect(first.allPolicySafe).toBe(true);

    first.docs.forEach((doc, idx) => {
      expect(MemeDocumentSchema.safeParse(doc).success).toBe(true);
      expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(doc.id).toBe(`nightly-late-night-deploys-0${idx + 1}`);
      expect(doc.templateId).toBe(DEFAULT_BATCH_TEMPLATE_IDS[idx]);
      expect(doc.createdBy).toBe("agent");
      expect(doc.captionMode).toBe("long-lore-drop");
      expect(doc.altText).toBeTruthy();
      expect(doc.altText!.length).toBeGreaterThanOrEqual(40);
      expect(doc.altText!.length).toBeLessThanOrEqual(250);
      expect(first.metadata[idx].altText).toBe(doc.altText);
      expect(first.metadata[idx].captionSafety.ok).toBe(true);
    });
  });

  it("scrubs personal names by default under @unsolicited.lore.drops", () => {
    const result = buildBatchMemeDocs("Humza lore drop", [["Turtwig shipped a fix"]]);
    expect(result.allPolicySafe).toBe(true);
    expect(result.topic.toLowerCase()).not.toContain("humza");
    expect(result.docs[0].captionText?.toLowerCase()).not.toContain("humza");
    expect(result.docs[0].captionText?.toLowerCase()).not.toContain("turtwig");
    expect(result.docs[0].altText?.toLowerCase()).not.toContain("humza");
    expect(result.docs[0].altText?.toLowerCase()).not.toContain("turtwig");
  });

  it("throws when strictPolicy is enabled and personal names are present", () => {
    expect(() =>
      buildBatchMemeDocs("Humza edition", [["Clean line"]], { strictPolicy: true })
    ).toThrow(/policy/i);

    expect(() =>
      buildBatchMemeDocs("Clean topic", [["Shoutout to baseer"]], { strictPolicy: true })
    ).toThrow(/policy/i);
  });

  it("flags unsafe captions when scrubPersonalNames is explicitly disabled", () => {
    const result = buildBatchMemeDocs("Humza test", [["A note from humza"]], {
      scrubPersonalNames: false,
    });
    expect(result.allPolicySafe).toBe(false);
    expect(result.metadata[0].captionSafety.ok).toBe(false);
    expect(result.metadata[0].captionSafety.flaggedTerms).toContain("humza");
  });

  it("supports custom templateIds, dimensions, short mode, and extra/empty lines", () => {
    const result = buildBatchMemeDocs(
      "ui polish",
      [
        [],
        ["Line 1", "Line 2", "Line 3", "Line 4"],
      ],
      {
        templateIds: ["classic-macro"],
        width: 1200,
        height: 675,
        captionMode: "short",
        createdBy: "human",
      }
    );

    expect(result.count).toBe(2);
    expect(result.docs[0].width).toBe(1200);
    expect(result.docs[0].height).toBe(675);
    expect(result.docs[0].captionMode).toBe("short");
    expect(result.docs[0].createdBy).toBe("human");
    expect(result.docs[1].layers).toHaveLength(4);
    expect(MemeDocumentSchema.safeParse(result.docs[1]).success).toBe(true);
  });

  it("rejects empty topic or empty linesPerMeme", () => {
    expect(() => buildBatchMemeDocs("   ", [["ok"]])).toThrow();
    expect(() => buildBatchMemeDocs("topic", [])).toThrow();
  });
});

describe("buildResponsiveEmbedSnippet (PRJ-4867)", () => {
  it("builds theme-aware snippets reusing buildIframeEmbedCode and buildOEmbedResponse", () => {
    for (const theme of SANDBOX_EMBED_THEMES) {
      const snippet = buildResponsiveEmbedSnippet({
        embedUrl: "https://meme.humza.website/embed/sandbox-meme-001",
        title: "Sandbox Meme",
        theme,
        width: 1080,
        height: 1350,
        providerName: "Meme Studio",
      });

      expect(snippet.theme).toBe(theme);
      expect(snippet.embedUrl).toContain(`theme=${theme}`);
      expect(snippet.iframeHtml).toContain("<iframe");
      expect(snippet.iframeHtml).toContain("aspect-ratio:1080 / 1350");
      expect(snippet.html).toContain(`data-meme-theme="${theme}"`);
      expect(snippet.html).toContain(snippet.iframeHtml);
      expect(snippet.oembed.version).toBe("1.0");
      expect(snippet.oembed.type).toBe("rich");
      expect(snippet.oembed.html).toBe(snippet.iframeHtml);
      expect(snippet.oembed.provider_name).toBe("Meme Studio");
      expect(snippet.attributes["data-meme-theme"]).toBe(theme);
    }
  });

  it("clamps dimensions via oEmbed maxWidth/maxHeight and escapes untrusted titles", () => {
    const snippet = buildResponsiveEmbedSnippet({
      embedUrl: "https://meme.humza.website/embed/test",
      title: `Bad "Title" <script>alert(1)</script>`,
      theme: "dark",
      width: 1200,
      height: 600,
      maxWidth: 600,
    });

    expect(snippet.width).toBe(600);
    expect(snippet.height).toBe(300);
    expect(snippet.html).not.toContain("<script>");
    expect(snippet.html).toContain("&lt;script&gt;");
    expect(snippet.wrapperStyle).toContain("color-scheme:dark");
  });

  it("rejects unsafe URL protocols", () => {
    expect(() =>
      buildResponsiveEmbedSnippet({
        embedUrl: "javascript:alert(1)",
        theme: "light",
      })
    ).toThrow(/protocol/i);
  });
});

describe("MemeDocumentSchema v1 Backward-Compatibility Contracts", () => {
  it("parses a minimal legacy v1 document and applies defaults", () => {
    const legacy = {
      schemaVersion: 1,
      templateId: "classic-macro",
      width: 1080,
      height: 1080,
      layers: [
        {
          id: "top",
          text: "LEGACY PAYLOAD",
          x: 0.5,
          y: 0.1,
        },
      ],
    };

    const parsed = MemeDocumentSchema.parse(legacy);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.captionMode).toBe("short");
    expect(parsed.createdBy).toBe("human");
    expect(parsed.layers[0].align).toBe("center");
    expect(parsed.layers[0].uppercase).toBe(true);
    expect(parsed.layers[0].opacity).toBe(1);
    expect(parsed.layers[0].effectPreset).toBe("none");
    expect(parsed.layers[0].arcBend).toBe(0);
    expect(parsed.layers[0].gradientEnabled).toBe(false);
    expect(parsed.altText).toBeUndefined();
  });

  it("rejects incompatible schema versions and invalid bounds", () => {
    const base = {
      schemaVersion: 1,
      templateId: "classic-macro",
      width: 1080,
      height: 1080,
      layers: [],
    };

    expect(MemeDocumentSchema.safeParse({ ...base, schemaVersion: 2 }).success).toBe(false);
    expect(MemeDocumentSchema.safeParse({ ...base, schemaVersion: 0 }).success).toBe(false);
    expect(MemeDocumentSchema.safeParse({ ...base, width: 100 }).success).toBe(false);
    expect(MemeDocumentSchema.safeParse({ ...base, height: 9999 }).success).toBe(false);

    const tooManyLayers = Array.from({ length: 21 }, (_, i) => ({
      id: `l-${i}`,
      text: "x",
      x: 0.5,
      y: 0.5,
    }));
    expect(MemeDocumentSchema.safeParse({ ...base, layers: tooManyLayers }).success).toBe(false);
  });

  it("round-trips a full v1 document with optional metadata intact", () => {
    const full = SANDBOX_FIXTURE_MEMES[0];
    const serialized = JSON.stringify(full);
    const rehydrated = MemeDocumentSchema.parse(JSON.parse(serialized));
    expect(rehydrated.id).toBe(full.id);
    expect(rehydrated.altText).toBe(full.altText);
    expect(rehydrated.captionMode).toBe(full.captionMode);
    expect(rehydrated.captionText).toBe(full.captionText);
    expect(rehydrated.layers).toHaveLength(full.layers.length);
  });
});
