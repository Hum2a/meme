import { describe, expect, it } from "vitest";
import {
  COMMENT_LIMIT_DEFAULTS,
  CollectionStoreError,
  DEFAULT_PROFILE_PRIVACY,
  InMemoryCollectionStore,
  InMemoryMuteStore,
  PROFILE_BADGE_DEFINITIONS,
  PROFILE_MEDIA_RULES,
  SETTINGS_HUB_SECTIONS,
  SMART_COLLECTION_DEFINITIONS,
  buildFeedCacheKey,
  buildFeedItemA11yMetadata,
  buildMemeDetailSocialPayload,
  buildProfilePath,
  canViewProfileSection,
  checkCommentLimits,
  createDefaultSettingsHub,
  extractCommentLinks,
  getFeedEmptyState,
  parseProfilePath,
  parseUserProfile,
  reconcileEngagementCounters,
  resolveProfileBadges,
  resolveProfileVisibility,
  updateSettingsHubSection,
  validateProfileMedia,
} from "./social-hub";

describe("@meme/shared social-hub", () => {
  describe("badges & privacy controls", () => {
    it("defines creator, staff, and founding-member badges and sorts by priority", () => {
      expect(Object.keys(PROFILE_BADGE_DEFINITIONS).sort()).toEqual([
        "creator",
        "founding-member",
        "staff",
      ]);

      const resolved = resolveProfileBadges([
        "creator",
        "founding-member",
        "staff",
        "creator",
      ]);
      expect(resolved.map((b) => b.id)).toEqual([
        "staff",
        "founding-member",
        "creator",
      ]);
    });

    it("enforces public, followers, and private visibility scopes", () => {
      const anonymous = { viewerId: null, isOwner: false, isFollower: false };
      const stranger = { viewerId: "u_stranger", isOwner: false, isFollower: false };
      const follower = { viewerId: "u_follower", isOwner: false, isFollower: true };
      const owner = { viewerId: "u_owner", isOwner: true, isFollower: false };
      const staff = { viewerId: "u_staff", isOwner: false, isFollower: false, isStaff: true };

      expect(canViewProfileSection("public", anonymous)).toBe(true);
      expect(canViewProfileSection("followers", anonymous)).toBe(false);
      expect(canViewProfileSection("followers", stranger)).toBe(false);
      expect(canViewProfileSection("followers", follower)).toBe(true);
      expect(canViewProfileSection("private", follower)).toBe(false);
      expect(canViewProfileSection("private", owner)).toBe(true);
      expect(canViewProfileSection("private", staff)).toBe(true);

      const access = resolveProfileVisibility(
        {
          likesVisibility: "private",
          followersVisibility: "followers",
          collectionsVisibility: "public",
        },
        follower,
      );
      expect(access).toEqual({
        likes: false,
        followers: true,
        collections: true,
      });
    });
  });

  describe("avatar & banner crop and safety validation", () => {
    it("validates a valid square avatar crop and computes pixel dimensions", () => {
      const result = validateProfileMedia({
        kind: "avatar",
        url: "https://cdn.example.com/avatars/alice.webp",
        mimeType: "image/webp",
        width: 1000,
        height: 1000,
        byteSize: 250_000,
        crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
        nsfwScore: 0.05,
        altText: "  Alice smiling  ",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.pixelCrop).toEqual({
          x: 250,
          y: 250,
          width: 500,
          height: 500,
        });
        expect(result.altText).toBe("Alice smiling");
      }
    });

    it("validates a valid 3:1 banner upload and accepts safe base64 data URIs", () => {
      const result = validateProfileMedia({
        kind: "banner",
        url: "data:image/png;base64,iVBORw0KGgo=",
        mimeType: "image/png",
        width: 1500,
        height: 500,
        byteSize: 400_000,
        nsfwScore: 0.1,
      });

      expect(result.ok).toBe(true);
    });

    it("rejects SVG data URIs, unsafe URL schemes, bad MIME types, oversized files, bad aspect ratios, small crops, and NSFW media", () => {
      expect(
        validateProfileMedia({
          kind: "avatar",
          url: "data:image/svg+xml;base64,PHN2Zz4=",
          mimeType: "image/svg+xml",
          width: 512,
          height: 512,
          byteSize: 10_000,
        }).ok,
      ).toBe(false);

      expect(
        validateProfileMedia({
          kind: "avatar",
          url: "javascript:alert(1)",
          mimeType: "image/png",
          width: 512,
          height: 512,
          byteSize: 10_000,
        }).ok,
      ).toBe(false);

      const multiError = validateProfileMedia({
        kind: "avatar",
        url: "https://cdn.example.com/bad.jpg",
        mimeType: "image/jpeg",
        width: 1000,
        height: 500,
        byteSize: PROFILE_MEDIA_RULES.avatar.maxBytes + 1,
        crop: { x: 0, y: 0, w: 0.1, h: 0.1 },
        nsfwScore: 0.9,
      });
      expect(multiError.ok).toBe(false);
      if (!multiError.ok) {
        expect(multiError.errors.length).toBeGreaterThanOrEqual(4);
      }

      const outOfBoundsCrop = validateProfileMedia({
        kind: "banner",
        url: "https://cdn.example.com/banner.png",
        mimeType: "image/png",
        width: 1500,
        height: 500,
        byteSize: 100_000,
        crop: { x: 0.8, y: 0, w: 0.5, h: 1 },
      });
      expect(outOfBoundsCrop.ok).toBe(false);
    });
  });

  describe("/u/:username profile schema & path helpers", () => {
    it("builds and parses canonical /u/:username paths", () => {
      expect(buildProfilePath("  Alice_42 ")).toBe("/u/alice_42");
      expect(() => buildProfilePath("admin")).toThrow(/reserved/i);

      expect(parseProfilePath("/u/Alice_42")).toBe("alice_42");
      expect(parseProfilePath("/u/alice_42/?tab=likes#top")).toBe("alice_42");
      expect(parseProfilePath("/u/admin")).toBeNull();
      expect(parseProfilePath("/@alice")).toBeNull();
    });

    it("parses valid profiles and rejects reserved usernames, unsafe links, or unsafe avatar URLs", () => {
      const okResult = parseUserProfile({
        id: "u_1",
        username: "  Alice_99 ",
        displayName: "  Alice  ",
        bio: "Meme scientist",
        status: "active",
        avatarUrl: "https://cdn.example.com/a.png",
        links: [{ label: "Site", url: "https://example.com" }],
        badges: ["creator", "creator", "founding-member"],
        createdAtMs: 1_000,
        updatedAtMs: 2_000,
      });

      expect(okResult.ok).toBe(true);
      if (okResult.ok) {
        expect(okResult.profile.username).toBe("alice_99");
        expect(okResult.profile.displayName).toBe("Alice");
        expect(okResult.profile.badges).toEqual(["creator", "founding-member"]);
        expect(okResult.profile.privacy).toEqual(DEFAULT_PROFILE_PRIVACY);
        expect(okResult.profile.stats.memes).toBe(0);
      }

      const badResult = parseUserProfile({
        id: "u_2",
        username: "staff_fake",
        displayName: "Impostor",
        avatarUrl: "data:image/svg+xml;base64,PHN2Zz4=",
        links: [{ label: "X", url: "javascript:void(0)" }],
        createdAtMs: 1_000,
        updatedAtMs: 2_000,
      });
      expect(badResult.ok).toBe(false);
      if (!badResult.ok) {
        expect(badResult.errors.length).toBeGreaterThanOrEqual(3);
      }
    });
  });

  describe("settings hub model", () => {
    it("exposes sections and supports immutable validated updates", () => {
      expect(SETTINGS_HUB_SECTIONS.map((s) => s.id)).toEqual([
        "profile",
        "privacy",
        "safety-mutes",
        "notifications",
        "appearance",
        "account",
      ]);

      const model = createDefaultSettingsHub();
      const updated = updateSettingsHubSection(model, "privacy", {
        likesVisibility: "private",
      });

      expect(model.privacy.likesVisibility).toBe("public");
      expect(updated.privacy.likesVisibility).toBe("private");
      expect(updated.privacy.collectionsVisibility).toBe("public");
    });
  });

  describe("meme detail social payload, empty states, cache key & a11y", () => {
    it("builds normalized meme detail social hub payload", () => {
      const payload = buildMemeDetailSocialPayload({
        memeId: "m_1",
        slug: "/Drake-Deploy-Friday",
        title: "  Deploy Friday  ",
        altText: "Developer choosing to deploy on Friday",
        tags: ["#DevOps", "devops", "Friday"],
        createdAtMs: 100_000,
        author: {
          id: "u_1",
          username: "Alice",
          displayName: "Alice",
          badges: ["creator", "creator"],
        },
        counters: { likes: 42, shares: 7, saves: 15, remixes: 3 },
        viewer: { liked: true, collectionIds: ["col_1", "col_1"] },
        commentsPreview: [
          {
            id: "c_1",
            authorUsername: "bob",
            text: "Too real",
            createdAtMs: 105_000,
            score: 5,
            isPinned: false,
          },
        ],
        imageUrl: "https://cdn.example.com/m_1.png",
        baseUrl: "https://meme.example.com/",
      });

      expect(payload.canonicalPath).toBe("/m/drake-deploy-friday");
      expect(payload.tags).toEqual(["devops", "friday"]);
      expect(payload.author.username).toBe("alice");
      expect(payload.author.badges).toEqual(["creator"]);
      expect(payload.viewer.collectionIds).toEqual(["col_1"]);
      expect(payload.totalComments).toBe(1);
      expect(payload.og.url).toBe("https://meme.example.com/m/drake-deploy-friday");
    });

    it("provides teaching actions for all feed empty-state reasons", () => {
      const following = getFeedEmptyState("following-empty");
      expect(following.actions.some((a) => a.actionKind === "follow-suggested")).toBe(true);

      const filtered = getFeedEmptyState("filtered-empty", { activeFilterCount: 3 });
      expect(filtered.message).toContain("3 active filters");
      expect(filtered.actions[0].actionKind).toBe("clear-filters");

      const muted = getFeedEmptyState("muted-all", { mutedCount: 1 });
      expect(muted.message).toContain("1 active mute rule");
      expect(muted.actions[0].actionKind).toBe("open-mutes");

      const search = getFeedEmptyState("search-empty", { query: "cats" });
      expect(search.title).toContain("cats");

      const coldStart = getFeedEmptyState("cold-start");
      expect(coldStart.actions.length).toBeGreaterThanOrEqual(3);
    });

    it("builds deterministic feed cache keys and a11y metadata", () => {
      const keyA = buildFeedCacheKey({
        surface: "discover",
        mode: "ranked",
        tag: "#DevOps",
        limit: 20,
        muteHash: "abcd1234",
      });
      const keyB = buildFeedCacheKey({
        limit: 20,
        muteHash: "abcd1234",
        tag: "devops",
        mode: "ranked",
        surface: "discover",
      });

      expect(keyA).toBe(keyB);
      expect(keyA).toContain("feed:v1:discover:");
      expect(keyA).toContain("viewer=anon");
      expect(keyA).toContain("tag=devops");

      const a11y = buildFeedItemA11yMetadata(
        {
          id: "m_9",
          title: "Friday Ship",
          authorUsername: "@alice",
          templateName: "Distracted Dev",
          likes: 10,
          comments: 2,
          shares: 3,
          saves: 4,
          hasAnimation: true,
          isSensitive: true,
        },
        0,
        5,
      );

      expect(a11y.role).toBe("article");
      expect(a11y.ariaPosInSet).toBe(1);
      expect(a11y.ariaSetSize).toBe(5);
      expect(a11y.ariaLabel).toContain("Sensitive content warning");
      expect(a11y.ariaLabel).toContain("Animated meme");
      expect(a11y.imgAlt).toBe("Friday Ship (Distracted Dev template) meme by @alice");
      expect(a11y.liveAnnouncement).toBeDefined();
    });
  });

  describe("InMemoryMuteStore", () => {
    it("mutes users, tags, and templates without blocking and filters feed items", () => {
      const store = new InMemoryMuteStore();
      const now = 1_000_000;

      const userMute = store.mute("viewer_1", "user", "@Troll", {
        nowMs: now,
        reason: "noisy",
      });
      store.mute("viewer_1", "tag", "#Politics", { nowMs: now });
      store.mute("viewer_1", "template", "tpl_overused", {
        nowMs: now,
        ttlMs: 10_000,
      });

      expect(userMute.blocksUser).toBe(false);
      expect(store.isMuted("viewer_1", "user", "troll", now)).toBe(true);
      expect(store.isMuted("viewer_1", "tag", "politics", now)).toBe(true);

      const items = [
        { id: "1", authorUsername: "troll", tags: ["fun"], templateId: "tpl_a" },
        { id: "2", authorUsername: "alice", tags: ["politics"], templateId: "tpl_a" },
        { id: "3", authorUsername: "bob", tags: ["cats"], templateId: "tpl_overused" },
        { id: "4", authorUsername: "carol", tags: ["cats"], templateId: "tpl_good" },
      ];

      expect(store.filterItems("viewer_1", items, now).map((i) => i.id)).toEqual(["4"]);

      const hashBefore = store.computeMuteHash("viewer_1", now);
      expect(hashBefore).not.toBe("none");

      // After TTL expires, template mute clears automatically.
      const later = now + 20_000;
      expect(store.isMuted("viewer_1", "template", "tpl_overused", later)).toBe(false);
      expect(store.filterItems("viewer_1", items, later).map((i) => i.id)).toEqual([
        "3",
        "4",
      ]);

      expect(store.computeMuteHash("viewer_1", later)).not.toBe(hashBefore);
      expect(store.unmute("viewer_1", "tag", "politics")).toBe(true);
      store.clear("viewer_1");
      expect(store.computeMuteHash("viewer_1", later)).toBe("none");
    });
  });

  describe("comment slow-mode & new-account link limits", () => {
    it("extracts links without flagging email addresses or mentions", () => {
      const links = extractCommentLinks(
        "Hey @alice email me at bob@example.com or visit https://meme.app/x and www.cool.io/test or cats.dev!",
      );
      expect(links).toEqual([
        "https://meme.app/x",
        "www.cool.io/test",
        "cats.dev",
      ]);
    });

    it("enforces slow-mode, empty/length checks, new-account link limits, and moderator bypass", () => {
      const now = 100 * 60 * 60 * 1000;
      const newAcct = now - 2 * 60 * 60 * 1000; // 2h old
      const oldAcct = now - (COMMENT_LIMIT_DEFAULTS.newAccountAgeHours + 5) * 60 * 60 * 1000;

      const slow = checkCommentLimits({
        authorId: "u_old",
        text: "Nice one!",
        accountCreatedAtMs: oldAcct,
        lastCommentAtMs: now - 10_000,
        nowMs: now,
        policy: { slowModeSeconds: 30 },
      });
      expect(slow.allowed).toBe(false);
      if (!slow.allowed) {
        expect(slow.reason).toBe("slow-mode");
        expect(slow.retryAfterMs).toBe(20_000);
      }

      const newAcctLink = checkCommentLimits({
        authorId: "u_new",
        text: "Check https://spam.example.com",
        accountCreatedAtMs: newAcct,
        nowMs: now,
      });
      expect(newAcctLink.allowed).toBe(false);
      if (!newAcctLink.allowed) {
        expect(newAcctLink.reason).toBe("new-account-links");
        expect(newAcctLink.isNewAccount).toBe(true);
      }

      const modBypass = checkCommentLimits({
        authorId: "u_mod",
        text: "See https://docs.example.com",
        accountCreatedAtMs: newAcct,
        lastCommentAtMs: now - 1_000,
        nowMs: now,
        isModerator: true,
        policy: { slowModeSeconds: 60 },
      });
      expect(modBypass.allowed).toBe(true);

      const oldAcctTooMany = checkCommentLimits({
        authorId: "u_old",
        text: "https://a.com https://b.com https://c.com https://d.com",
        accountCreatedAtMs: oldAcct,
        nowMs: now,
      });
      expect(oldAcctTooMany.allowed).toBe(false);
      if (!oldAcctTooMany.allowed) {
        expect(oldAcctTooMany.reason).toBe("too-many-links");
      }

      const ok = checkCommentLimits({
        authorId: "u_old",
        text: "Great remix! https://example.com",
        accountCreatedAtMs: oldAcct,
        lastCommentAtMs: now - 60_000,
        nowMs: now,
        policy: { slowModeSeconds: 30 },
      });
      expect(ok.allowed).toBe(true);
      expect(ok.linkCount).toBe(1);
    });
  });

  describe("reconcileEngagementCounters", () => {
    it("detects in-sync counters and computes drift + alert threshold accurately", () => {
      const inSync = reconcileEngagementCounters(
        "m_1",
        { likes: 5, comments: 2, shares: 1, saves: 3, remixes: 0 },
        { likes: 5, comments: 2, shares: 1, saves: 3, remixes: 0 },
        { checkedAtMs: 500 },
      );
      expect(inSync.inSync).toBe(true);
      expect(inSync.driftCount).toBe(0);
      expect(inSync.needsAlert).toBe(false);

      const drifted = reconcileEngagementCounters(
        "m_2",
        { likes: 100, comments: -3, shares: Number.NaN, saves: 10, remixes: 2 },
        { likes: 108, comments: 2, shares: 1, saves: 9, remixes: 2 },
        { alertThreshold: 5, checkedAtMs: 999 },
      );
      expect(drifted.inSync).toBe(false);
      expect(drifted.driftCount).toBe(4);
      expect(drifted.maxAbsDelta).toBe(8);
      expect(drifted.needsAlert).toBe(true);
      expect(drifted.reconciled).toEqual({
        likes: 108,
        comments: 2,
        shares: 1,
        saves: 9,
        remixes: 2,
      });
    });
  });

  describe("InMemoryCollectionStore", () => {
    it("supports public/private CRUD, unique slugs, and ownership enforcement", () => {
      const store = new InMemoryCollectionStore();

      const pub = store.create({
        ownerId: "alice",
        title: "Work Memes",
        description: "Monday to Friday survival pack",
        visibility: "public",
        memeIds: ["m1", "m2", "m1"],
        nowMs: 100,
      });
      const dupSlug = store.create({
        ownerId: "bob",
        title: "Work Memes",
        visibility: "private",
        nowMs: 200,
      });

      expect(pub.slug).toBe("work-memes");
      expect(pub.memeIds).toEqual(["m1", "m2"]);
      expect(pub.coverMemeId).toBe("m1");
      expect(dupSlug.slug).toBe("work-memes-2");

      expect(store.get(pub.id, null)?.id).toBe(pub.id);
      expect(store.getBySlug("work-memes", "charlie")?.id).toBe(pub.id);
      expect(store.get(dupSlug.id, "alice")).toBeNull();
      expect(store.get(dupSlug.id, "bob")?.id).toBe(dupSlug.id);

      expect(() =>
        store.update(pub.id, "bob", { title: "Hijack" }),
      ).toThrowError(CollectionStoreError);

      const updated = store.update(pub.id, "alice", {
        description: "Updated pack",
        coverMemeId: "m2",
        nowMs: 300,
      });
      expect(updated.description).toBe("Updated pack");
      expect(updated.coverMemeId).toBe("m2");

      expect(() => store.delete(dupSlug.id, "alice")).toThrowError(
        CollectionStoreError,
      );
      expect(store.delete(dupSlug.id, "bob")).toBe(true);
      expect(store.listPublic().map((c) => c.id)).toEqual([pub.id]);
    });

    it("handles bookmarking, reordering, following, and collaborative editors", () => {
      const store = new InMemoryCollectionStore();
      const col = store.create({
        ownerId: "alice",
        title: "Cat Classics",
        visibility: "public",
        nowMs: 100,
      });

      expect(store.getRole(col.id, "alice")).toBe("owner");
      expect(store.getRole(col.id, "bob")).toBe("viewer");

      // Bob cannot edit before being added as editor.
      expect(() => store.addMeme(col.id, "bob", "m_cat_1")).toThrowError(
        CollectionStoreError,
      );

      store.addEditor(col.id, "alice", "bob", 110);
      expect(store.getRole(col.id, "bob")).toBe("editor");

      store.addMeme(col.id, "bob", "m_cat_1", 120);
      store.addMeme(col.id, "alice", "m_cat_2", 130);
      const reordered = store.reorderMemes(
        col.id,
        "bob",
        ["m_cat_2", "m_cat_1"],
        140,
      );
      expect(reordered.memeIds).toEqual(["m_cat_2", "m_cat_1"]);

      expect(
        store.getBookmarkCollectionsForMeme("bob", "m_cat_1").map((c) => c.id),
      ).toEqual([col.id]);

      // Carol can follow public collection; owner cannot self-follow.
      expect(() => store.follow(col.id, "alice")).toThrowError(
        CollectionStoreError,
      );
      store.follow(col.id, "carol", 150);
      expect(store.listFollowed("carol").map((c) => c.id)).toEqual([col.id]);
      expect(store.unfollow(col.id, "carol")).toBe(true);
      expect(store.listFollowed("carol")).toEqual([]);

      // Removing cover meme promotes the next meme.
      const afterRemove = store.removeMeme(col.id, "bob", "m_cat_1", 160);
      expect(afterRemove.coverMemeId).toBe("m_cat_2");

      // Editor can remove themselves.
      store.removeEditor(col.id, "bob", "bob", 170);
      expect(store.getRole(col.id, "bob")).toBe("viewer");
    });

    it("manages smart collections (Saved, Liked, My remixes, Drafts)", () => {
      const store = new InMemoryCollectionStore();
      expect(SMART_COLLECTION_DEFINITIONS.map((d) => d.label)).toEqual([
        "Saved",
        "Liked",
        "My remixes",
        "Drafts",
      ]);

      const col = store.create({
        ownerId: "alice",
        title: "Favorites",
        visibility: "private",
      });
      store.addMeme(col.id, "alice", "m_saved_1", 10);
      store.recordSmartItem("alice", "liked", "m_like_1", 20);
      store.recordSmartItem("alice", "my-remixes", "m_remix_1", 30);
      store.recordSmartItem("alice", "drafts", "m_draft_1", 40);

      const all = store.listSmartCollections("alice");
      expect(all.map((s) => s.label)).toEqual([
        "Saved",
        "Liked",
        "My remixes",
        "Drafts",
      ]);
      expect(all.map((s) => s.memeIds)).toEqual([
        ["m_saved_1"],
        ["m_like_1"],
        ["m_remix_1"],
        ["m_draft_1"],
      ]);

      expect(store.removeSmartItem("alice", "drafts", "m_draft_1")).toBe(true);
      expect(store.getSmartCollection("alice", "drafts").itemCount).toBe(0);
    });

    it("builds share, OG metadata, and bulk-download manifest with privacy gating", () => {
      const store = new InMemoryCollectionStore();
      const pub = store.create({
        ownerId: "alice",
        title: "Best of 2026",
        description: "Top memes",
        visibility: "public",
        memeIds: ["m1", "m2"],
        nowMs: 100,
      });
      const priv = store.create({
        ownerId: "alice",
        title: "Secret Stash",
        visibility: "private",
        memeIds: ["m3"],
        nowMs: 200,
      });

      const bundle = store.buildShareBundle(pub.id, {
        baseUrl: "https://meme.example.com",
        nowMs: 500,
        resolveAsset: (memeId, pos) => ({
          url: `https://cdn.example.com/${memeId}.webp`,
          mimeType: "image/webp",
          filename: `meme-${pos + 1}:final.webp`,
          altText: `Alt for ${memeId}`,
          byteSize: memeId === "m1" ? 1200 : 800,
        }),
      });

      expect(bundle).not.toBeNull();
      expect(bundle!.isShareable).toBe(true);
      expect(bundle!.canonicalPath).toBe("/c/best-of-2026");
      expect(bundle!.og).toEqual({
        title: "Best of 2026",
        description: "Top memes",
        type: "website",
        url: "https://meme.example.com/c/best-of-2026",
        imageUrl: "https://cdn.example.com/m1.webp",
        itemCount: 2,
      });
      expect(bundle!.bulkDownloadManifest.totalBytes).toBe(2000);
      expect(bundle!.bulkDownloadManifest.items[0].filename).toBe(
        "meme-1_final.webp",
      );

      // Private collection is hidden from outsiders and non-shareable for owner.
      expect(store.buildShareBundle(priv.id, { viewerId: "bob" })).toBeNull();
      const ownerPrivateBundle = store.buildShareBundle(priv.id, {
        viewerId: "alice",
      });
      expect(ownerPrivateBundle?.isShareable).toBe(false);
    });
  });
});
