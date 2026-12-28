import { describe, expect, it } from "vitest";
import {
  buildVisibilityHeaders,
  canAccessMeme,
  createVersionSnapshot,
  diffSnapshotLayers,
  MemeVisibilitySchema,
} from "./lib/visibility";

describe("MemeVisibilitySchema", () => {
  it("accepts all 5 visibility states and rejects invalid values", () => {
    for (const state of [
      "public",
      "unlisted",
      "followers",
      "private",
      "draft",
    ] as const) {
      expect(MemeVisibilitySchema.parse(state)).toBe(state);
    }

    expect(MemeVisibilitySchema.safeParse("friends").success).toBe(false);
    expect(MemeVisibilitySchema.safeParse("").success).toBe(false);
  });
});

describe("canAccessMeme", () => {
  const ownerId = "usr_owner";
  const nowMs = 1_760_000_000_000;

  it("allows anyone on public memes with indexing and discovery enabled", () => {
    expect(
      canAccessMeme({ visibility: "public", ownerId, viewerId: null })
    ).toEqual({
      allowed: true,
      reason: "public",
      isIndexable: true,
      includeInDiscovery: true,
    });
  });

  it("allows link access on unlisted memes without indexing or discovery", () => {
    expect(
      canAccessMeme({ visibility: "unlisted", ownerId, viewerId: "usr_guest" })
    ).toEqual({
      allowed: true,
      reason: "unlisted_link",
      isIndexable: false,
      includeInDiscovery: false,
    });

    // Owner is always allowed
    expect(
      canAccessMeme({
        visibility: "unlisted",
        ownerId,
        viewerId: ownerId,
        expectedShareToken: "tok_secret",
      })
    ).toEqual({
      allowed: true,
      reason: "owner",
      isIndexable: false,
      includeInDiscovery: false,
    });

    // When an expectedShareToken is configured on unlisted, non-owners need it
    expect(
      canAccessMeme({
        visibility: "unlisted",
        ownerId,
        viewerId: "usr_guest",
        expectedShareToken: "tok_secret",
        nowMs,
      })
    ).toEqual({
      allowed: false,
      reason: "share_token_required",
      isIndexable: false,
      includeInDiscovery: false,
    });

    expect(
      canAccessMeme({
        visibility: "unlisted",
        ownerId,
        viewerId: "usr_guest",
        shareToken: "tok_secret",
        expectedShareToken: "tok_secret",
        shareExpiresAtMs: nowMs + 60_000,
        nowMs,
      })
    ).toEqual({
      allowed: true,
      reason: "share_token",
      isIndexable: false,
      includeInDiscovery: false,
    });
  });

  it("restricts followers memes strictly to owner or followers", () => {
    expect(
      canAccessMeme({ visibility: "followers", ownerId, viewerId: ownerId })
    ).toEqual({
      allowed: true,
      reason: "owner",
      isIndexable: false,
      includeInDiscovery: false,
    });

    expect(
      canAccessMeme({
        visibility: "followers",
        ownerId,
        viewerId: "usr_fan",
        isFollower: true,
      })
    ).toEqual({
      allowed: true,
      reason: "follower",
      isIndexable: false,
      includeInDiscovery: false,
    });

    expect(
      canAccessMeme({
        visibility: "followers",
        ownerId,
        viewerId: "usr_stranger",
        isFollower: false,
      })
    ).toEqual({
      allowed: false,
      reason: "followers_only",
      isIndexable: false,
      includeInDiscovery: false,
    });
  });

  it("restricts private and draft memes to owner or valid unexpired share token", () => {
    for (const visibility of ["private", "draft"] as const) {
      expect(
        canAccessMeme({ visibility, ownerId, viewerId: ownerId })
      ).toEqual({
        allowed: true,
        reason: "owner",
        isIndexable: false,
        includeInDiscovery: false,
      });

      expect(
        canAccessMeme({
          visibility,
          ownerId,
          viewerId: "usr_other",
          shareToken: "tok_valid",
          expectedShareToken: "tok_valid",
          shareExpiresAtMs: nowMs + 10_000,
          nowMs,
        })
      ).toEqual({
        allowed: true,
        reason: "share_token",
        isIndexable: false,
        includeInDiscovery: false,
      });

      expect(
        canAccessMeme({
          visibility,
          ownerId,
          viewerId: "usr_other",
          shareToken: "tok_wrong",
          expectedShareToken: "tok_valid",
          shareExpiresAtMs: nowMs + 10_000,
          nowMs,
        })
      ).toEqual({
        allowed: false,
        reason: "invalid_share_token",
        isIndexable: false,
        includeInDiscovery: false,
      });

      expect(
        canAccessMeme({
          visibility,
          ownerId,
          viewerId: "usr_other",
          expectedShareToken: "tok_valid",
          nowMs,
        })
      ).toEqual({
        allowed: false,
        reason:
          visibility === "draft" ? "draft_restricted" : "private_restricted",
        isIndexable: false,
        includeInDiscovery: false,
      });
    }
  });

  it("rejects expired share tokens across unlisted, private, and draft", () => {
    for (const visibility of ["unlisted", "private", "draft"] as const) {
      const result = canAccessMeme({
        visibility,
        ownerId,
        viewerId: "usr_other",
        shareToken: "tok_valid",
        expectedShareToken: "tok_valid",
        shareExpiresAtMs: nowMs,
        nowMs,
      });
      expect(result).toEqual({
        allowed: false,
        reason: "share_token_expired",
        isIndexable: false,
        includeInDiscovery: false,
      });
    }
  });
});

describe("buildVisibilityHeaders", () => {
  it("returns empty headers for public and noindex/nofollow for all non-public states", () => {
    expect(buildVisibilityHeaders("public")).toEqual({});

    for (const visibility of [
      "unlisted",
      "followers",
      "private",
      "draft",
    ] as const) {
      expect(buildVisibilityHeaders(visibility)).toEqual({
        "X-Robots-Tag": "noindex, nofollow",
      });
    }
  });
});

describe("createVersionSnapshot", () => {
  it("creates an immutable snapshot detached from source document mutations", () => {
    const nowMs = 1_760_000_000_000;
    const sourceDoc = {
      id: "meme_42",
      title: "Initial",
      layers: [{ id: "layer_1", type: "text", text: "Top" }],
    };

    const snapshot = createVersionSnapshot(sourceDoc, "  Initial draft  ", nowMs);

    expect(snapshot.id).toBe(`snap_${nowMs}_1`);
    expect(snapshot.docId).toBe("meme_42");
    expect(snapshot.note).toBe("Initial draft");
    expect(snapshot.createdAtMs).toBe(nowMs);
    expect(snapshot.createdAt).toBe(new Date(nowMs).toISOString());
    expect(snapshot.layerCount).toBe(1);

    // Mutating the original document must not affect the snapshot
    sourceDoc.title = "Changed";
    sourceDoc.layers[0].text = "Modified";
    sourceDoc.layers.push({ id: "layer_2", type: "text", text: "Bottom" });

    expect(snapshot.doc.title).toBe("Initial");
    expect(snapshot.doc.layers).toHaveLength(1);
    expect(snapshot.doc.layers[0].text).toBe("Top");

    // Snapshot and nested structures are frozen
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.doc)).toBe(true);
    expect(Object.isFrozen(snapshot.doc.layers)).toBe(true);
    expect(Object.isFrozen(snapshot.doc.layers[0])).toBe(true);
  });
});

describe("diffSnapshotLayers", () => {
  it("identifies added, removed, and modified layer IDs deterministically", () => {
    const prev = [
      { id: "layer_same", type: "text", x: 10, y: 20 },
      { id: "layer_mod", type: "text", text: "Before" },
      { id: "layer_removed", type: "image", src: "old.png" },
    ];
    const next = [
      // Same content with different key order must not be marked modified
      { y: 20, x: 10, type: "text", id: "layer_same" },
      { id: "layer_mod", type: "text", text: "After" },
      { id: "layer_added_b", type: "sticker", name: "fire" },
      { id: "layer_added_a", type: "text", text: "New" },
    ];

    expect(diffSnapshotLayers(prev, next)).toEqual({
      added: ["layer_added_a", "layer_added_b"],
      removed: ["layer_removed"],
      modified: ["layer_mod"],
    });
  });

  it("returns empty diff lists when layers match", () => {
    const layers = [{ id: "layer_1", type: "text", text: "Hello" }];
    expect(diffSnapshotLayers(layers, layers)).toEqual({
      added: [],
      removed: [],
      modified: [],
    });
  });
});
