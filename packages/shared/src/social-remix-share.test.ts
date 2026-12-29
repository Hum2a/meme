import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type MemeDocument } from "./schemas";
import {
  DEFAULT_REMIX_PERMISSIONS,
  PLATFORM_SHARE_INTENTS,
  SHARE_ANALYTICS_CHANNELS,
  SOCIAL_DOWNLOAD_FORMATS,
  aggregateCookielessShareAnalytics,
  buildDownloadDescriptor,
  buildDynamicSocialCard,
  buildPlatformShareIntents,
  buildRemixAttributionChain,
  buildRemixNotifications,
  buildRemixTreeVisualization,
  buildShareQrMatrix,
  buildShareQrSvg,
  buildShortSharePath,
  buildSocialRemixFork,
  buildWebSharePayload,
  classifyShareReferrer,
  computeAncestorRemixStats,
  computeRemixCreditSignature,
  mergeSocialRemixPermissions,
  normalizeSocialRemixPermissions,
  planRemixTakedownPropagation,
  renderRemixTreeText,
  resolveShareLinkLandingState,
  resolveShortSlugRedirect,
  verifyUnstrippableCredit,
  type RemixTakedownRecord,
  type RemixTreeRecord,
  type ShortSlugTarget,
} from "./social-remix-share";

function makeDoc(overrides: Partial<MemeDocument> = {}): MemeDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "meme-orig",
    templateId: "drake",
    width: 1080,
    height: 1080,
    layers: [
      {
        id: "top",
        text: "Manual credit",
        x: 0.5,
        y: 0.2,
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
        text: "Unstrippable chain",
        x: 0.5,
        y: 0.8,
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
    createdBy: "human",
    ...overrides,
  };
}

describe("remix permissions & attribution chain", () => {
  it("normalizes permissions with secure defaults", () => {
    expect(normalizeSocialRemixPermissions()).toEqual(DEFAULT_REMIX_PERMISSIONS);
    expect(
      normalizeSocialRemixPermissions({ allowDownload: false, allowCommercialUse: true }),
    ).toEqual({
      allowRemix: true,
      allowDownload: false,
      allowCommercialUse: true,
      requireAttribution: true,
      unstrippableCredit: true,
    });
  });

  it("enforces monotonic permission restriction from parent to child", () => {
    const merged = mergeSocialRemixPermissions(
      {
        allowRemix: true,
        allowDownload: false,
        allowCommercialUse: false,
        requireAttribution: true,
        unstrippableCredit: true,
      },
      {
        allowRemix: false,
        allowDownload: true, // cannot re-enable
        allowCommercialUse: true, // cannot re-enable
        requireAttribution: false, // cannot disable
        unstrippableCredit: false, // cannot disable
      },
    );

    expect(merged).toEqual({
      allowRemix: false,
      allowDownload: false,
      allowCommercialUse: false,
      requireAttribution: true,
      unstrippableCredit: true,
    });
  });

  it("builds multi-hop attribution chains preserving root, parent, ancestors, and depth", () => {
    const d1 = buildRemixAttributionChain({
      parent: {
        id: "m1",
        slug: "origin-meme",
        creatorId: "u1",
        creatorHandle: "@Alice",
      },
      nowIso: "2026-12-01T00:00:00.000Z",
      signingSecret: "secret-k",
    });

    expect(d1.depth).toBe(1);
    expect(d1.root.slug).toBe("origin-meme");
    expect(d1.parent.slug).toBe("origin-meme");
    expect(d1.ancestors.map((a) => a.id)).toEqual(["m1"]);
    expect(d1.creditText).toBe('Remixed from "origin-meme" by Alice');

    const d2 = buildRemixAttributionChain({
      parent: {
        id: "m2",
        slug: "remix-one",
        creatorId: "u2",
        creatorHandle: "bob",
      },
      parentChain: d1,
      nowIso: "2026-12-02T00:00:00.000Z",
      signingSecret: "secret-k",
    });

    expect(d2.depth).toBe(2);
    expect(d2.root.id).toBe("m1");
    expect(d2.parent.id).toBe("m2");
    expect(d2.ancestors.map((a) => a.id)).toEqual(["m1", "m2"]);
    expect(d2.creditText).toContain('original "origin-meme" by Alice');
    expect(d2.creditText).toContain("depth 2");

    // Signature depends on secret (HMAC vs SHA-256).
    const unsignedSig = computeRemixCreditSignature({
      parent: d2.parent,
      root: d2.root,
      ancestors: d2.ancestors,
      depth: d2.depth,
      permissions: d2.permissions,
      lineage: d2.lineage,
    });
    expect(d2.creditSignature).not.toBe(unsignedSig);
  });

  it("validates required node ref fields", () => {
    expect(() =>
      buildRemixAttributionChain({
        parent: { id: "", slug: "x", creatorId: "u1", creatorHandle: "a" },
      }),
    ).toThrow(/parent node ref/i);
  });
});

describe("buildSocialRemixFork", () => {
  it("deep-clones the source doc and attaches synchronized lineage & chain", () => {
    const src = makeDoc();
    const res = buildSocialRemixFork({
      sourceDoc: src,
      newId: "meme-fork-1",
      parent: { id: "m1", slug: "origin-meme", creatorId: "u1", creatorHandle: "alice" },
      nowIso: "2026-12-05T10:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    res.document.layers[0].text = "Mutated";
    expect(src.layers[0].text).toBe("Manual credit");
    expect(res.document.id).toBe("meme-fork-1");
    expect(res.document.lineage.depth).toBe(1);
    expect(res.attributionChain.depth).toBe(1);
    expect(res.creditBadgeText).toBe(res.attributionChain.creditText);
  });

  it("blocks forks when parent disallows remixing", () => {
    const res = buildSocialRemixFork({
      sourceDoc: makeDoc(),
      parent: { id: "m1", slug: "locked", creatorId: "u1", creatorHandle: "alice" },
      parentPermissions: { allowRemix: false },
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe("remix_disallowed");
  });

  it("blocks forks exceeding maxDepth", () => {
    const c1 = buildRemixAttributionChain({
      parent: { id: "m1", slug: "a", creatorId: "u1", creatorHandle: "alice" },
    });
    const res = buildSocialRemixFork({
      sourceDoc: makeDoc(),
      parent: { id: "m2", slug: "b", creatorId: "u2", creatorHandle: "bob" },
      parentChain: c1,
      maxDepth: 1,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe("max_depth_exceeded");
  });
});

describe("verifyUnstrippableCredit", () => {
  const secret = "edge-hmac-secret";
  const d1 = buildRemixAttributionChain({
    parent: { id: "m1", slug: "root-slug", creatorId: "u1", creatorHandle: "alice" },
    signingSecret: secret,
  });
  const d2 = buildRemixAttributionChain({
    parent: { id: "m2", slug: "mid-slug", creatorId: "u2", creatorHandle: "bob" },
    parentChain: d1,
    signingSecret: secret,
  });

  it("passes when credit text, chain, signature, and watermark are intact", () => {
    const result = verifyUnstrippableCredit({
      expectedChain: d2,
      candidateChain: d2,
      renderedCreditText: d2.creditText,
      watermarkPresent: true,
      signingSecret: secret,
    });
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("detects stripped credit text, missing root/parent/creator, weakened perms, bad sig, and missing watermark", () => {
    const emptyText = verifyUnstrippableCredit({
      expectedChain: d2,
      renderedCreditText: "   ",
      watermarkPresent: false,
    });
    expect(emptyText.ok).toBe(false);
    expect(emptyText.violations.map((v) => v.code)).toContain("missing_credit_text");
    expect(emptyText.violations.map((v) => v.code)).toContain("watermark_stripped");
    expect(emptyText.repairedChain).toEqual(d2);

    const missingParts = verifyUnstrippableCredit({
      expectedChain: d2,
      renderedCreditText: "Cool meme",
    });
    expect(missingParts.violations.map((v) => v.code)).toEqual(
      expect.arrayContaining([
        "missing_parent_attribution",
        "missing_root_attribution",
        "missing_creator_handle",
      ]),
    );

    const tampered = verifyUnstrippableCredit({
      expectedChain: d2,
      candidateChain: {
        ...d2,
        depth: 1,
        permissions: { ...d2.permissions, unstrippableCredit: false, allowCommercialUse: true },
        creditSignature: "0".repeat(64),
      },
      signingSecret: secret,
    });
    expect(tampered.ok).toBe(false);
    expect(tampered.violations.map((v) => v.code)).toEqual(
      expect.arrayContaining(["depth_mismatch", "permissions_weakened", "signature_mismatch"]),
    );
  });

  it("detects stripped candidateChain object", () => {
    const stripped = verifyUnstrippableCredit({
      expectedChain: d1,
      candidateChain: null,
    });
    expect(stripped.ok).toBe(false);
    expect(stripped.violations[0]?.code).toBe("missing_credit_text");
  });
});

describe("remix tree visualization, notifications, stats & takedown propagation", () => {
  const sampleRecords: RemixTakedownRecord[] = [
    {
      id: "m1",
      slug: "root",
      title: "Root",
      creatorId: "u1",
      creatorHandle: "alice",
      parentId: null,
      createdAt: "2026-12-01T00:00:00Z",
      views: 100,
      likes: 10,
    },
    {
      id: "m2",
      slug: "child-a",
      title: "Child A",
      creatorId: "u2",
      creatorHandle: "bob",
      parentId: "m1",
      createdAt: "2026-12-02T00:00:00Z",
      views: 50,
      likes: 5,
    },
    {
      id: "m3",
      slug: "child-b",
      title: "Child B",
      creatorId: "u3",
      creatorHandle: "carol",
      parentId: "m1",
      createdAt: "2026-12-03T00:00:00Z",
      views: 30,
      likes: 3,
    },
    {
      id: "m4",
      slug: "grandchild",
      title: "Grandchild",
      creatorId: "u2",
      creatorHandle: "Bob",
      parentId: "m2",
      createdAt: "2026-12-04T00:00:00Z",
      views: 20,
      likes: 4,
    },
  ];

  it("builds deterministic remix tree with counts, edges, and text rendering", () => {
    const withOrphan: RemixTreeRecord[] = [
      ...sampleRecords,
      {
        id: "m99",
        slug: "orphan",
        title: "Orphan",
        creatorHandle: "eve",
        parentId: "missing-parent",
        createdAt: "2026-12-05T00:00:00Z",
      },
    ];
    const tree = buildRemixTreeVisualization(withOrphan);

    expect(tree.rootId).toBe("m1");
    expect(tree.totalNodes).toBe(4);
    expect(tree.maxDepth).toBe(2);
    expect(tree.edges).toHaveLength(3);
    expect(tree.root.directChildCount).toBe(2);
    expect(tree.root.descendantCount).toBe(3);
    expect(tree.nodesByDepth[2]?.map((n) => n.id)).toEqual(["m4"]);
    expect(tree.orphanIds).toEqual(["m99"]);
    expect(tree.cycleIds).toEqual([]);

    const ascii = renderRemixTreeText(tree);
    expect(ascii).toContain("root (@alice)");
    expect(ascii).toContain("├─ child-a (@bob)");
    expect(ascii).toContain("└─ grandchild (@Bob)");
  });

  it("handles cycles safely without infinite recursion", () => {
    const cyclic: RemixTreeRecord[] = [
      { id: "a", slug: "a", title: "A", creatorHandle: "x", parentId: null, createdAt: "2026-01-01T00:00:00Z" },
      { id: "b", slug: "b", title: "B", creatorHandle: "y", parentId: "c", createdAt: "2026-01-02T00:00:00Z" },
      { id: "c", slug: "c", title: "C", creatorHandle: "z", parentId: "b", createdAt: "2026-01-03T00:00:00Z" },
    ];
    const tree = buildRemixTreeVisualization(cyclic, "a");
    expect(tree.totalNodes).toBe(1);
    expect(tree.cycleIds).toEqual(["b", "c"]);
  });

  it("throws on empty tree record list", () => {
    expect(() => buildRemixTreeVisualization([])).toThrow(/empty/i);
  });

  it("builds deduplicated remix notifications suppressing self notifications", () => {
    const c1 = buildRemixAttributionChain({
      parent: { id: "m1", slug: "root", creatorId: "u1", creatorHandle: "alice" },
    });
    const c2 = buildRemixAttributionChain({
      parent: { id: "m2", slug: "mid", creatorId: "u2", creatorHandle: "bob" },
      parentChain: c1,
    });
    const notifs = buildRemixNotifications({
      remixMemeId: "m3",
      remixSlug: "leaf",
      remixerId: "u2", // Bob remixes his own child; only Alice should be notified
      remixerHandle: "bob",
      chain: c2,
      nowIso: "2026-12-06T00:00:00Z",
    });

    expect(notifs).toHaveLength(1);
    expect(notifs[0]?.recipientCreatorId).toBe("u1");
    expect(notifs[0]?.recipientRole).toBe("root");
    expect(notifs[0]?.id).toMatch(/^notif_[a-f0-9]{12}$/);
  });

  it("computes ancestor stats including aggregate views, likes, depth, and unique remixers", () => {
    const stats = computeAncestorRemixStats(sampleRecords);
    expect(stats["m1"]).toEqual({
      memeId: "m1",
      slug: "root",
      directRemixes: 2,
      totalDescendants: 3,
      maxSubtreeDepth: 2,
      aggregateViews: 200,
      aggregateLikes: 22,
      uniqueRemixers: 2, // bob & Bob deduped
    });
    expect(stats["m2"]?.totalDescendants).toBe(1);
    expect(stats["m4"]?.totalDescendants).toBe(0);
  });

  it("plans hard DMCA takedowns and soft owner-deletion tombstones", () => {
    const dmcaPlan = planRemixTakedownPropagation({
      targetMemeId: "m1",
      records: sampleRecords,
      reason: "dmca",
    });
    expect(dmcaPlan.severity).toBe("hard");
    expect(dmcaPlan.affectedCount).toBe(4);
    expect(dmcaPlan.steps.every((s) => s.action === "remove_immediately")).toBe(true);
    expect(dmcaPlan.steps.every((s) => s.invalidateShareLinks)).toBe(true);

    const softDmca = planRemixTakedownPropagation({
      targetMemeId: "m1",
      records: sampleRecords,
      reason: "dmca",
      hardRemoveDescendants: false,
    });
    expect(softDmca.steps[0]?.action).toBe("remove_immediately");
    expect(softDmca.steps.slice(1).every((s) => s.action === "strip_source_preview")).toBe(true);

    const ownerDel = planRemixTakedownPropagation({
      targetMemeId: "m2",
      records: sampleRecords,
      reason: "owner_deleted",
    });
    expect(ownerDel.severity).toBe("soft");
    expect(ownerDel.affectedCount).toBe(2);
    expect(ownerDel.steps[0]?.action).toBe("remove_immediately");
    expect(ownerDel.steps[1]?.action).toBe("detach_and_tombstone");
    expect(ownerDel.steps[1]?.invalidateShareLinks).toBe(false);

    const privacyPlan = planRemixTakedownPropagation({
      targetMemeId: "m1",
      records: sampleRecords,
      reason: "privacy_change",
    });
    expect(privacyPlan.steps[0]?.action).toBe("restrict_visibility");
    expect(privacyPlan.steps[1]?.action).toBe("detach_and_tombstone");
  });
});

describe("short canonical /m/:id redirect resolver", () => {
  const table: Record<string, ShortSlugTarget> = {
    abc123: { id: "abc123", canonicalSlug: "Drake Hotline", status: "active" },
    old1: { id: "old1", canonicalSlug: "old", status: "rotated", rotatedToId: "old2" },
    old2: { id: "old2", canonicalSlug: "mid", status: "rotated", rotatedToId: "abc123" },
    loop1: { id: "loop1", canonicalSlug: "l1", status: "rotated", rotatedToId: "loop2" },
    loop2: { id: "loop2", canonicalSlug: "l2", status: "rotated", rotatedToId: "loop1" },
    priv1: { id: "priv1", canonicalSlug: "secret", status: "private" },
    del1: { id: "del1", canonicalSlug: "gone", status: "deleted" },
    td1: { id: "td1", canonicalSlug: "dmca", status: "taken_down" },
  };
  const lookup = (id: string) => table[id] ?? null;

  it("formats short share paths and rejects invalid ids", () => {
    expect(buildShortSharePath("abc123")).toBe("/m/abc123");
    expect(() => buildShortSharePath("../admin")).toThrow(/Invalid short share id/);
  });

  it("resolves active /m/:id preserving sanitized ref and UTM params", () => {
    const res = resolveShortSlugRedirect({
      rawPathOrId: "/m/abc123?ref=Alice_99&utm_source=x&evil=drop",
      origin: "https://meme.humza.website",
      lookup,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.statusCode).toBe(302);
    expect(res.refCode).toBe("alice_99");
    expect(res.location).toBe(
      "https://meme.humza.website/memes/drake-hotline?ref=alice_99&utm_source=x",
    );
  });

  it("follows rotation chains with 301 permanent redirect and blocks loops", () => {
    const rotated = resolveShortSlugRedirect({ rawPathOrId: "old1", lookup });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.statusCode).toBe(301);
    expect(rotated.rotatedFromId).toBe("old1");
    expect(rotated.id).toBe("abc123");

    const loop = resolveShortSlugRedirect({ rawPathOrId: "loop1", lookup });
    expect(loop.ok).toBe(false);
    if (loop.ok) return;
    expect(loop.statusCode).toBe(400);
    expect(loop.reason).toBe("redirect_loop");
  });

  it("maps private, deleted, taken_down, missing, and malformed slugs accurately", () => {
    expect(resolveShortSlugRedirect({ rawPathOrId: "priv1", lookup })).toMatchObject({
      ok: false,
      statusCode: 403,
      reason: "private",
    });
    expect(resolveShortSlugRedirect({ rawPathOrId: "del1", lookup })).toMatchObject({
      ok: false,
      statusCode: 410,
      reason: "deleted",
    });
    expect(resolveShortSlugRedirect({ rawPathOrId: "td1", lookup })).toMatchObject({
      ok: false,
      statusCode: 410,
      reason: "taken_down",
    });
    expect(resolveShortSlugRedirect({ rawPathOrId: "nope404", lookup })).toMatchObject({
      ok: false,
      statusCode: 404,
      reason: "not_found",
    });
    expect(resolveShortSlugRedirect({ rawPathOrId: "/m/bad%2Fslug", lookup })).toMatchObject({
      ok: false,
      statusCode: 400,
      reason: "invalid_slug",
    });
  });
});

describe("buildDynamicSocialCard", () => {
  it("generates escaped OG/Twitter cards for meme, profile, and collection", () => {
    const memeCard = buildDynamicSocialCard({
      entity: "meme",
      id: "m123",
      slug: "Ship It",
      title: `Ship <It> "Now"`,
      caption: "Friday deploy energy",
      authorHandle: "@alice",
      imageUrl: "https://cdn.meme.humza.website/m123.png",
      remixDepth: 2,
    });
    expect(memeCard.entity).toBe("meme");
    expect(memeCard.ogType).toBe("website");
    expect(memeCard.shortUrl).toBe("https://meme.humza.website/m/m123");
    expect(memeCard.html).toContain("&lt;It&gt; &quot;Now&quot;");
    expect(memeCard.html).toContain('property="og:image:type" content="image/png"');
    expect(memeCard.html).toContain('name="twitter:creator" content="@alice"');

    const profileCard = buildDynamicSocialCard({
      entity: "profile",
      handle: "@bob",
      displayName: "Bob",
      bio: "Professional memer",
      avatarUrl: "https://cdn.meme.humza.website/bob.jpg",
      memeCount: 42,
      remixCount: 7,
    });
    expect(profileCard.ogType).toBe("profile");
    expect(profileCard.html).toContain('property="profile:username" content="bob"');
    expect(profileCard.html).toContain("42 memes, 7 remixes");
    expect(profileCard.html).toContain('property="og:image:type" content="image/jpeg"');

    const collectionCard = buildDynamicSocialCard({
      entity: "collection",
      id: "c1",
      slug: "Top Deploys",
      title: "Top Deploys",
      coverImageUrl: "https://cdn.meme.humza.website/c1.webp",
      itemCount: 15,
    });
    expect(collectionCard.entity).toBe("collection");
    expect(collectionCard.canonicalUrl).toBe("https://meme.humza.website/collections/top-deploys");
    expect(collectionCard.html).toContain("15 curated memes.");
    expect(collectionCard.html).toContain('property="og:image:type" content="image/webp"');
  });

  it("rejects unsafe image URL protocols", () => {
    expect(() =>
      buildDynamicSocialCard({
        entity: "meme",
        id: "m1",
        slug: "bad",
        title: "Bad",
        imageUrl: "javascript:alert(1)",
      }),
    ).toThrow(/Unsafe imageUrl/);
  });
});

describe("buildDownloadDescriptor", () => {
  const chain = buildRemixAttributionChain({
    parent: { id: "m1", slug: "orig", creatorId: "u1", creatorHandle: "alice" },
  });

  it("supports all 4 download formats with proper MIME types and headers", () => {
    const expectedMimes = {
      png: "image/png",
      jpg: "image/jpeg",
      gif: "image/gif",
      webm: "video/webm",
    } as const;

    for (const format of SOCIAL_DOWNLOAD_FORMATS) {
      const res = buildDownloadDescriptor({
        memeId: "m1",
        slug: "My Cool Meme!",
        format,
        permissions: DEFAULT_REMIX_PERMISSIONS,
        isAnimated: true,
        assetUrl: `https://cdn.meme.humza.website/m1.${format}`,
        attributionChain: chain,
        signingSecret: "dl-secret",
        nowEpochSeconds: 1_700_000_000,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.mimeType).toBe(expectedMimes[format]);
      expect(res.filename).toBe(`my-cool-meme.${format}`);
      expect(res.watermarkRequired).toBe(true);
      expect(res.embeddedCredit).toBe(chain.creditText);
      expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
      expect(res.headers["X-Meme-Credit"]).toBe(chain.creditText);
      expect(res.downloadUrl).toContain("sig=");
      expect(res.expiresAt).toBe(1_700_000_300);
    }
  });

  it("enforces privacy, allowDownload, animated check, safe URL, and non-empty credit", () => {
    expect(
      buildDownloadDescriptor({
        memeId: "m1",
        slug: "s",
        format: "png",
        permissions: DEFAULT_REMIX_PERMISSIONS,
        visibility: "private",
        isOwner: false,
        assetUrl: "https://cdn.meme.humza.website/m1.png",
      }),
    ).toMatchObject({ ok: false, statusCode: 403, reason: "private_unauthorized" });

    expect(
      buildDownloadDescriptor({
        memeId: "m1",
        slug: "s",
        format: "png",
        permissions: { ...DEFAULT_REMIX_PERMISSIONS, allowDownload: false },
        isOwner: false,
        assetUrl: "https://cdn.meme.humza.website/m1.png",
      }),
    ).toMatchObject({ ok: false, statusCode: 403, reason: "download_disabled" });

    expect(
      buildDownloadDescriptor({
        memeId: "m1",
        slug: "s",
        format: "webm",
        permissions: DEFAULT_REMIX_PERMISSIONS,
        isAnimated: false,
        assetUrl: "https://cdn.meme.humza.website/m1.webm",
      }),
    ).toMatchObject({ ok: false, statusCode: 415, reason: "animated_format_required" });

    expect(
      buildDownloadDescriptor({
        memeId: "m1",
        slug: "s",
        format: "png",
        permissions: DEFAULT_REMIX_PERMISSIONS,
        assetUrl: "data:image/png;base64,abc",
      }),
    ).toMatchObject({ ok: false, statusCode: 400, reason: "unsafe_asset_url" });

    expect(
      buildDownloadDescriptor({
        memeId: "m1",
        slug: "s",
        format: "png",
        permissions: DEFAULT_REMIX_PERMISSIONS,
        assetUrl: "https://cdn.meme.humza.website/m1.png",
        creditText: "   ",
      }),
    ).toMatchObject({ ok: false, statusCode: 403, reason: "credit_required" });
  });
});

describe("Web Share payload & deterministic SVG QR renderer", () => {
  it("builds a sanitized Web Share payload with ref and hashtags", () => {
    const payload = buildWebSharePayload({
      url: "https://meme.humza.website/m/abc123",
      title: "Friday Deploy",
      text: "We shipped anyway",
      refCode: "Alice_1",
      hashtags: ["#dev", "meme", "dev"],
    });
    expect(payload.url).toBe("https://meme.humza.website/m/abc123?ref=alice_1");
    expect(payload.text).toBe("We shipped anyway #dev #meme");
    expect(payload.canShareFiles).toBe(false);
  });

  it("renders deterministic ISO/IEC 18004 QR matrices across versions 1..6", () => {
    const url = "https://meme.humza.website/m/abc123";
    const m1 = buildShareQrMatrix(url, { mask: 0 });
    const m2 = buildShareQrMatrix(url, { mask: 0 });
    expect(m1).toEqual(m2);
    expect(m1.version).toBe(3); // 35 bytes fits in v3 (max 53 bytes)
    expect(m1.moduleCount).toBe(29);

    // Top-left 7x7 finder corners are dark.
    expect(m1.modules[0][0]).toBe(true);
    expect(m1.modules[0][6]).toBe(true);
    expect(m1.modules[6][0]).toBe(true);
    expect(m1.modules[6][6]).toBe(true);
    expect(m1.modules[3][3]).toBe(true);
    expect(m1.modules[1][1]).toBe(false);

    // Dark module always set at (4 * version + 9, 8).
    expect(m1.modules[4 * m1.version + 9][8]).toBe(true);

    // Verify BCH(15,5) format bits for EC-L + mask 0 == 0x77C4 (MSB first).
    // Row 8 cols 0..5 = bits 14..9 -> 1,1,1,0,1,1 (0x77C4 = 0b111_0111_1100_0100)
    expect(m1.modules[8].slice(0, 6)).toEqual([true, true, true, false, true, true]);
    expect(m1.modules[8][7]).toBe(true);
    expect(m1.modules[8][8]).toBe(true);
    expect(m1.modules[7][8]).toBe(true);

    // Version 6 (2 RS blocks) works for long URLs up to 134 bytes.
    const longUrl = `https://meme.humza.website/m/${"a".repeat(80)}`;
    const mv6 = buildShareQrMatrix(longUrl);
    expect(mv6.version).toBe(6);
    expect(mv6.moduleCount).toBe(41);

    expect(() => buildShareQrMatrix("x".repeat(135))).toThrow(/134 bytes/);
    expect(() => buildShareQrMatrix("   ")).toThrow(/non-empty/);
  });

  it("renders a compact, deterministic, XSS-safe SVG string", () => {
    const svg1 = buildShareQrSvg("https://meme.humza.website/m/abc123", {
      size: 320,
      margin: 4,
      title: `QR <for> "meme"`,
      foreground: 'red" onclick="alert(1)', // rejected by color sanitizer
    });
    const svg2 = buildShareQrSvg("https://meme.humza.website/m/abc123", {
      size: 320,
      margin: 4,
      title: `QR <for> "meme"`,
      foreground: 'red" onclick="alert(1)',
    });
    expect(svg1).toBe(svg2);
    expect(svg1.startsWith("<svg ")).toBe(true);
    expect(svg1.endsWith("</svg>")).toBe(true);
    expect(svg1).toContain('width="320" height="320"');
    expect(svg1).toContain('fill="#111827"');
    expect(svg1).not.toContain("onclick=");
    expect(svg1).toContain("QR &lt;for&gt; &quot;meme&quot;");
  });
});

describe("buildPlatformShareIntents", () => {
  it("builds intents for all 6 platforms with attribution params", () => {
    const intents = buildPlatformShareIntents({
      url: "https://meme.humza.website/m/abc123",
      caption: "Monday mood",
      title: "Monday Mood Meme",
      hashtags: ["#work", "relatable"],
      refCode: "Humza_01",
      utmSource: "share_modal",
    });

    expect(Object.keys(intents).sort()).toEqual([...PLATFORM_SHARE_INTENTS].sort());
    expect(intents.x.href).toContain("https://x.com/intent/tweet?");
    expect(intents.x.href).toContain("ref%3Dhumza_01");
    expect(intents.reddit.href).toContain("https://www.reddit.com/submit?");
    expect(intents.whatsapp.href).toContain("https://wa.me/?text=");
    expect(intents.discord.delivery).toBe("copy_payload");
    expect(intents.discord.text).toContain("ref=humza_01");
    expect(intents.telegram.href).toContain("https://t.me/share/url?");
    expect(intents.facebook.href).toContain("https://www.facebook.com/sharer/sharer.php?");
  });
});

describe("cookieless referrer share analytics", () => {
  it("classifies referrers into coarse cookieless channels", () => {
    expect(SHARE_ANALYTICS_CHANNELS).toContain("qr");
    expect(classifyShareReferrer("https://t.co/xyz?token=secret")).toBe("x");
    expect(classifyShareReferrer("https://x.com/home")).toBe("x");
    expect(classifyShareReferrer("https://twitter.com/user")).toBe("x");
    expect(classifyShareReferrer("https://old.reddit.com/r/memes")).toBe("reddit");
    expect(classifyShareReferrer("https://wa.me/?text=hi")).toBe("whatsapp");
    expect(classifyShareReferrer("https://discord.com/channels/1/2")).toBe("discord");
    expect(classifyShareReferrer("https://t.me/share")).toBe("telegram");
    expect(classifyShareReferrer("https://m.facebook.com/story")).toBe("facebook");
    expect(classifyShareReferrer("https://bsky.app/profile/x")).toBe("bluesky");
    expect(classifyShareReferrer(null, "qr")).toBe("qr");
    expect(classifyShareReferrer("mailto:friend@example.com")).toBe("email");
    expect(classifyShareReferrer("")).toBe("direct");
    expect(classifyShareReferrer("https://example.org/blog")).toBe("other");
  });

  it("aggregates events strictly cookieless with time/meme filters and ref rankings", () => {
    const summary = aggregateCookielessShareAnalytics(
      [
        { memeId: "m1", event: "visit", referrer: "https://t.co/a?u=private", refCode: "Alice", timestampIso: "2026-12-01T10:00:00Z" },
        { memeId: "m1", event: "visit", referrer: "https://t.co/b", refCode: "alice", timestampIso: "2026-12-01T11:00:00Z" },
        { memeId: "m1", event: "remix", referrer: "https://x.com/home", refCode: "bob", timestampIso: "2026-12-01T12:00:00Z" },
        { memeId: "m1", event: "download", utmSource: "qr", refCode: "bad ref!!", timestampIso: "2026-12-01T13:00:00Z" },
        { memeId: "m2", event: "share_click", referrer: "https://reddit.com", timestampIso: "2026-12-01T14:00:00Z" },
        { memeId: "m1", event: "visit", referrer: "https://reddit.com", timestampIso: "2026-11-01T00:00:00Z" },
      ],
      { memeId: "m1", sinceIso: "2026-12-01T00:00:00Z" },
    );

    expect(summary.cookieless).toBe(true);
    expect(summary.piiStored).toBe(false);
    expect(summary.memeId).toBe("m1");
    expect(summary.totalEvents).toBe(4);
    expect(summary.totals).toEqual({ shareClicks: 0, visits: 2, remixes: 1, downloads: 1 });
    expect(summary.byChannel[0]).toEqual({
      channel: "x",
      shareClicks: 0,
      visits: 2,
      remixes: 1,
      downloads: 0,
      totalEvents: 3,
      visitToRemixRate: 0.5,
    });
    expect(summary.topRefCodes).toEqual([
      { refCode: "alice", count: 2 },
      { refCode: "bob", count: 1 },
    ]);
    expect(JSON.stringify(summary)).not.toContain("private");
  });
});

describe("resolveShareLinkLandingState", () => {
  it("resolves invalid, missing, rotated, expired, deleted, taken_down, private, and active states", () => {
    expect(resolveShareLinkLandingState({ requestedId: "../bad", record: null }).httpStatus).toBe(400);
    expect(resolveShareLinkLandingState({ requestedId: "missing1", record: null }).httpStatus).toBe(404);

    const rotated = resolveShareLinkLandingState({
      requestedId: "old1",
      record: { id: "old1", status: "rotated", rotatedToId: "new2" },
    });
    expect(rotated.kind).toBe("rotated");
    expect(rotated.httpStatus).toBe(301);
    expect(rotated.canonicalRedirectPath).toBe("/m/new2");

    const expired = resolveShareLinkLandingState({
      requestedId: "exp1",
      record: { id: "exp1", status: "active", expiresAtIso: "2026-12-01T00:00:00Z" },
      nowIso: "2026-12-02T00:00:00Z",
    });
    expect(expired.kind).toBe("expired");
    expect(expired.httpStatus).toBe(410);
    expect(expired.robotsMeta).toBe("noindex,nofollow");

    const dmca = resolveShareLinkLandingState({
      requestedId: "td1",
      record: { id: "td1", status: "taken_down", takedownReason: "dmca" },
    });
    expect(dmca.kind).toBe("taken_down");
    expect(dmca.httpStatus).toBe(410);
    expect(dmca.message).toMatch(/copyright/i);

    const deleted = resolveShareLinkLandingState({
      requestedId: "del1",
      record: { id: "del1", status: "deleted" },
    });
    expect(deleted.kind).toBe("deleted");
    expect(deleted.httpStatus).toBe(410);

    const privateAnon = resolveShareLinkLandingState({
      requestedId: "p1",
      record: { id: "p1", status: "private", ownerId: "u1", title: "Secret Meme" },
      isAuthenticated: false,
    });
    expect(privateAnon.kind).toBe("private");
    expect(privateAnon.httpStatus).toBe(401);
    expect(privateAnon.ogCard.html).not.toContain("Secret Meme");

    const privateOther = resolveShareLinkLandingState({
      requestedId: "p1",
      record: { id: "p1", status: "private", ownerId: "u1" },
      viewerId: "u2",
      isAuthenticated: true,
    });
    expect(privateOther.httpStatus).toBe(403);
    expect(privateOther.actions[0]?.kind).toBe("request_access");

    const privateOwner = resolveShareLinkLandingState({
      requestedId: "p1",
      record: { id: "p1", status: "private", ownerId: "u1", title: "My Draft" },
      viewerId: "u1",
      isAuthenticated: true,
    });
    expect(privateOwner.kind).toBe("active");
    expect(privateOwner.httpStatus).toBe(200);
    expect(privateOwner.robotsMeta).toBe("noindex,nofollow");

    const active = resolveShareLinkLandingState({
      requestedId: "pub1",
      record: { id: "pub1", slug: "public-meme", title: "Public Meme", status: "active" },
    });
    expect(active.kind).toBe("active");
    expect(active.httpStatus).toBe(200);
    expect(active.robotsMeta).toBe("index,follow");
    expect(active.actions[0]?.href).toBe("/memes/public-meme");
  });
});
