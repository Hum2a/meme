import { describe, expect, it } from "vitest";
import {
  DEFAULT_GUEST_DRAFT_TTL_MS,
  DEFAULT_USER_DRAFT_TTL_MS,
  applyFollowAction,
  buildCreatorCreditPayload,
  buildFollowerEventPayload,
  canonicalizeTag,
  canonicalizeTags,
  compareLwwStamps,
  computeCreatorStats,
  computeTemplateTrendingScore,
  createCloudDraftStore,
  createFollowState,
  createTypoTolerantSearchIndex,
  expandTagSynonyms,
  isFollowing,
  levenshteinDistance,
  listActivePresence,
  maxTypoDistanceForToken,
  mergeLayerStatesLww,
  planVisibilityPropagation,
  rankTemplateGallery,
  removePresence,
  searchWithTypoTolerance,
  toggleFollowState,
  upsertPresence,
  type LayerRecord,
  type PresenceMap,
  type SearchIndexDocument,
  type TemplateGalleryItem,
} from "./social-collab-search";

const BASE_NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("social-collab-search: tag canonicalization & synonyms", () => {
  it("normalizes hashtags, casing, accents, whitespace, underscores, and punctuation", () => {
    expect(canonicalizeTag("  #TypeScript_Memes!! ")).toBe("typescript-memes");
    expect(canonicalizeTag("Café   Latte")).toBe("cafe-latte");
    expect(canonicalizeTag("___---___")).toBe("");
    expect(canonicalizeTag("  ###  ")).toBe("");
  });

  it("maps synonyms by default and supports custom or disabled synonym maps", () => {
    expect(canonicalizeTag("#React JS")).toBe("react");
    expect(canonicalizeTag("doggos")).toBe("dog");
    expect(canonicalizeTag("coding")).toBe("programming");
    expect(canonicalizeTag("ts")).toBe("typescript");
    expect(canonicalizeTag("ts", { synonyms: null })).toBe("ts");
    expect(canonicalizeTag("lolz", { synonyms: { lolz: "humor" } })).toBe("humor");
  });

  it("handles synonym cycles safely and enforces maxLength", () => {
    const cyclic = { a: "b", b: "a" };
    expect(canonicalizeTag("a", { synonyms: cyclic })).toBe("a");
    expect(canonicalizeTag("super-long-tag-name", { maxLength: 10 })).toBe("super-long");
  });

  it("deduplicates canonicalized tags preserving first-seen order and caps count", () => {
    expect(canonicalizeTags(["#Cats", "kitty", "  ", "DOGGO", "puppy", "js"])).toEqual([
      "cat",
      "dog",
      "javascript",
    ]);
    expect(canonicalizeTags(["cats", "dogs", "ts", "js"], { maxTags: 2 })).toEqual([
      "cat",
      "dog",
    ]);
    expect(canonicalizeTags(["cats"], { maxTags: 0 })).toEqual([]);
  });

  it("expands a tag into its canonical form and all mapped aliases", () => {
    expect(expandTagSynonyms("kitty")).toEqual(["cat", "cats", "kitten", "kittens", "kitty"]);
    expect(expandTagSynonyms("  ")).toEqual([]);
  });
});

describe("social-collab-search: creator credits, stats & follower events", () => {
  it("builds normalized creator credit payloads with deduplicated co-authors", () => {
    const credit = buildCreatorCreditPayload({
      creatorId: "u-alice",
      handle: "@Alice",
      displayName: "Alice Meme",
      verified: true,
      rights: "original",
      coAuthorHandles: ["@charlie", "bob", "@alice", "BOB"],
    });

    expect(credit).toEqual({
      creatorId: "u-alice",
      handle: "alice",
      displayName: "Alice Meme",
      profileUrl: "/@alice",
      attributionText: "By @alice with @bob, @charlie",
      verified: true,
      rights: "original",
      coAuthorHandles: ["bob", "charlie"],
    });
    expect(Object.isFrozen(credit)).toBe(true);
  });

  it("computes creator stats safely with clamping and zero-view guard", () => {
    expect(
      computeCreatorStats({
        templatesPublished: 4,
        memesCreated: 12,
        totalViews: 1000,
        totalLikes: 100,
        totalShares: 20,
        totalSaves: 15,
        totalRemixes: 5,
        followerCount: 250,
        followingCount: 40,
      }),
    ).toEqual({
      templatesPublished: 4,
      memesCreated: 12,
      totalViews: 1000,
      totalLikes: 100,
      totalShares: 20,
      totalSaves: 15,
      totalRemixes: 5,
      followerCount: 250,
      followingCount: 40,
      weightedEngagement: 100 + 40 + 45 + 20,
      engagementRate: 0.14,
    });

    const zero = computeCreatorStats({ totalLikes: -5, totalViews: 0, totalSaves: Number.NaN });
    expect(zero.totalLikes).toBe(0);
    expect(zero.totalSaves).toBe(0);
    expect(zero.engagementRate).toBe(0);
  });

  it("builds immutable follower events and rejects self-follows", () => {
    const follow = buildFollowerEventPayload({
      type: "follow",
      actorId: "u1",
      targetId: "u2",
      occurredAtMs: BASE_NOW,
      source: "profile_header",
    });
    expect(follow).toEqual({
      eventId: `follow:u1:u2:${BASE_NOW}`,
      type: "follow",
      actorId: "u1",
      targetId: "u2",
      delta: 1,
      occurredAtMs: BASE_NOW,
      source: "profile_header",
    });

    const unfollow = buildFollowerEventPayload({
      eventId: "evt-99",
      type: "unfollow",
      actorId: "u1",
      targetId: "u2",
      occurredAtMs: BASE_NOW + 5000,
    });
    expect(unfollow.delta).toBe(-1);
    expect(unfollow.eventId).toBe("evt-99");

    expect(() =>
      buildFollowerEventPayload({
        type: "follow",
        actorId: "u1",
        targetId: "u1",
        occurredAtMs: BASE_NOW,
      }),
    ).toThrow(/themselves/i);
  });

  it("manages immutable follow state transitions with no-op detection", () => {
    const s0 = createFollowState("u1", ["u3", "u1", "u3"], BASE_NOW);
    expect(s0.followingIds).toEqual(["u3"]);
    expect(isFollowing(s0, "u3")).toBe(true);
    expect(isFollowing(s0, "u2")).toBe(false);

    const followRes = applyFollowAction(s0, "u2", "follow", BASE_NOW + 100);
    expect(followRes.changed).toBe(true);
    expect(followRes.delta).toBe(1);
    expect(followRes.state.followingIds).toEqual(["u2", "u3"]);
    expect(followRes.event?.type).toBe("follow");
    // Original state unchanged.
    expect(s0.followingIds).toEqual(["u3"]);

    const dupFollow = applyFollowAction(followRes.state, "u2", "follow", BASE_NOW + 200);
    expect(dupFollow.changed).toBe(false);
    expect(dupFollow.delta).toBe(0);
    expect(dupFollow.event).toBeNull();

    const toggledOff = toggleFollowState(followRes.state, "u2", BASE_NOW + 300);
    expect(toggledOff.changed).toBe(true);
    expect(toggledOff.delta).toBe(-1);
    expect(toggledOff.state.followingIds).toEqual(["u3"]);
    expect(toggledOff.event?.type).toBe("unfollow");

    const toggledOn = toggleFollowState(toggledOff.state, "u4", BASE_NOW + 400);
    expect(toggledOn.delta).toBe(1);
    expect(toggledOn.state.followingIds).toEqual(["u3", "u4"]);

    expect(() => toggleFollowState(s0, "u1", BASE_NOW)).toThrow(/themselves/i);
  });
});

describe("social-collab-search: Levenshtein & typo-tolerant search index", () => {
  const docs: SearchIndexDocument[] = [
    {
      id: "d1",
      title: "TypeScript Strict Mode Drake",
      description: "Rejecting any type and approving unknown narrowing",
      category: "tech",
      tags: ["ts", "dev"],
      authorHandle: "alice",
      popularity: 150,
      createdAtMs: BASE_NOW - 2 * HOUR,
      safetyStatus: "safe",
      visibility: "public",
    },
    {
      id: "d2",
      title: "Debugging Kittens at 3AM",
      description: "Production logs scrolling while sipping coffee",
      category: "animals",
      tags: ["kittens", "coding"],
      authorHandle: "bob",
      popularity: 90,
      createdAtMs: BASE_NOW - 5 * HOUR,
      safetyStatus: "safe",
      visibility: "public",
    },
    {
      id: "d3",
      title: "TypeScript Sensitive Roast",
      description: "Borderline spicy meme",
      category: "tech",
      tags: ["typescript"],
      authorHandle: "carol",
      popularity: 400,
      safetyStatus: "sensitive",
      visibility: "public",
    },
    {
      id: "d4",
      title: "TypeScript NSFW Blocked",
      description: "Unsafe item",
      category: "tech",
      tags: ["typescript"],
      authorHandle: "dave",
      popularity: 999,
      safetyStatus: "nsfw",
      visibility: "public",
    },
    {
      id: "d5",
      title: "TypeScript Unlisted Draft",
      description: "Hidden from search",
      category: "tech",
      tags: ["typescript"],
      authorHandle: "alice",
      popularity: 500,
      safetyStatus: "safe",
      visibility: "unlisted",
    },
    {
      id: "d6",
      title: "TypeScript Private Note",
      description: "Private item",
      category: "tech",
      tags: ["typescript"],
      authorHandle: "alice",
      popularity: 600,
      safetyStatus: "safe",
      visibility: "private",
    },
  ];

  it("computes Levenshtein distance accurately with early-exit maxDistance", () => {
    expect(levenshteinDistance("kitten", "sitting")).toBe(3);
    expect(levenshteinDistance("typescrpt", "typescript")).toBe(1);
    expect(levenshteinDistance("cat", "cat")).toBe(0);
    expect(levenshteinDistance("abc", "")).toBe(3);
    expect(levenshteinDistance("abcdef", "xyz", 1)).toBe(2);
    expect(levenshteinDistance("kitten", "sitting", 2)).toBe(3);
    expect(maxTypoDistanceForToken("ai")).toBe(0);
    expect(maxTypoDistanceForToken("cats")).toBe(1);
    expect(maxTypoDistanceForToken("typescript")).toBe(2);
  });

  it("matches typos, synonyms, and prefixes while filtering unsafe and hidden docs", () => {
    const index = createTypoTolerantSearchIndex(docs);

    // Typo "typescrpt" -> "typescript", filters out sensitive/nsfw/unlisted/private.
    const typoRes = searchWithTypoTolerance(index, { query: "typescrpt" });
    expect(typoRes.hits.map((h) => h.doc.id)).toEqual(["d1"]);
    expect(typoRes.correctedTokens).toEqual({ typescrpt: "typescript" });
    expect(typoRes.hits[0].fuzzyMatches[0]).toEqual({
      queryToken: "typescrpt",
      matchedToken: "typescript",
      distance: 1,
    });
    expect(typoRes.filteredBySafetyCount).toBe(2);
    expect(typoRes.filteredByVisibilityCount).toBe(2);

    // Opting into sensitive surfaces d3 without surfacing nsfw d4.
    const sensitiveRes = searchWithTypoTolerance(index, {
      query: "typescript",
      includeSensitive: true,
    });
    expect(sensitiveRes.hits.map((h) => h.doc.id).sort()).toEqual(["d1", "d3"]);
    expect(sensitiveRes.filteredBySafetyCount).toBe(1);

    // Synonym match: "cats" resolves to canonical "cat" which matches "kittens" doc.
    const synRes = searchWithTypoTolerance(index, { query: "cats" });
    expect(synRes.hits.map((h) => h.doc.id)).toEqual(["d2"]);

    // Tag filter uses canonicalization ("dev" == "programming" == "coding").
    const tagRes = searchWithTypoTolerance(index, { query: "", tags: ["programming"] });
    expect(tagRes.hits.map((h) => h.doc.id)).toEqual(["d1", "d2"]);
  });

  it("supports category, author, unlisted opt-in, and pagination", () => {
    const index = createTypoTolerantSearchIndex(docs);
    const res = searchWithTypoTolerance(index, {
      query: "typescript",
      authorHandle: "@Alice",
      includeUnlisted: true,
    });
    expect(res.hits.map((h) => h.doc.id).sort()).toEqual(["d1", "d5"]);

    const paged = searchWithTypoTolerance(index, {
      query: "",
      limit: 1,
      offset: 1,
    });
    expect(paged.total).toBe(2);
    expect(paged.hits.map((h) => h.doc.id)).toEqual(["d2"]);
  });
});

describe("social-collab-search: template gallery ranker", () => {
  const templates: TemplateGalleryItem[] = [
    {
      id: "t1",
      slug: "drake-strict",
      title: "Drake Strict TypeScript",
      category: "Tech",
      tags: ["ts", "drake"],
      authorId: "u1",
      authorHandle: "alice",
      likes: 100,
      shares: 10,
      saves: 20,
      remixes: 15,
      createdAtMs: BASE_NOW - 48 * HOUR,
    },
    {
      id: "t2",
      slug: "fresh-cat-deploy",
      title: "Fresh Cat Friday Deploy",
      category: "Animals",
      tags: ["kitty", "devops"],
      authorId: "u2",
      authorHandle: "bob",
      likes: 60,
      shares: 15,
      saves: 25,
      remixes: 12,
      createdAtMs: BASE_NOW - 2 * HOUR,
    },
    {
      id: "t3",
      slug: "legacy-doge",
      title: "Classic Doge Reaction",
      category: "Animals",
      tags: ["doggo"],
      authorId: "u3",
      authorHandle: "carol",
      likes: 500,
      shares: 20,
      saves: 40,
      remixes: 30,
      createdAtMs: BASE_NOW - 240 * HOUR,
    },
    {
      id: "t4",
      slug: "disabled-tpl",
      title: "Disabled Template",
      category: "Tech",
      tags: ["ts"],
      authorId: "u1",
      authorHandle: "alice",
      likes: 9999,
      shares: 999,
      saves: 999,
      remixes: 999,
      createdAtMs: BASE_NOW - HOUR,
      disabled: true,
    },
    {
      id: "t5",
      slug: "unsafe-tpl",
      title: "Unsafe Template",
      category: "Tech",
      tags: ["ts"],
      authorId: "u4",
      authorHandle: "mallory",
      likes: 9999,
      shares: 999,
      saves: 999,
      remixes: 999,
      createdAtMs: BASE_NOW - HOUR,
      safetyStatus: "blocked",
    },
  ];

  it("ranks templates by time-decayed trending score and excludes disabled/unsafe items", () => {
    expect(computeTemplateTrendingScore(templates[1], BASE_NOW)).toBeGreaterThan(
      computeTemplateTrendingScore(templates[2], BASE_NOW),
    );

    const trending = rankTemplateGallery(templates, { sort: "trending", nowMs: BASE_NOW });
    expect(trending.items.map((i) => i.template.id)).toEqual(["t2", "t1", "t3"]);
    expect(trending.facets.categories).toEqual({ animals: 2, tech: 1 });
    expect(trending.facets.tags.cat).toBe(1);
    expect(trending.facets.tags.dog).toBe(1);
    expect(trending.facets.tags.typescript).toBe(1);
  });

  it("supports newest, popular, remixes sorts, category filter, and typo-tolerant query", () => {
    expect(
      rankTemplateGallery(templates, { sort: "newest", nowMs: BASE_NOW }).items.map(
        (i) => i.template.id,
      ),
    ).toEqual(["t2", "t1", "t3"]);

    expect(
      rankTemplateGallery(templates, { sort: "remixes", nowMs: BASE_NOW }).items.map(
        (i) => i.template.id,
      ),
    ).toEqual(["t3", "t1", "t2"]);

    expect(
      rankTemplateGallery(templates, {
        category: "ANIMALS",
        sort: "popular",
        nowMs: BASE_NOW,
      }).items.map((i) => i.template.id),
    ).toEqual(["t3", "t2"]);

    const searched = rankTemplateGallery(templates, {
      query: "typescrpt",
      nowMs: BASE_NOW,
    });
    expect(searched.items.map((i) => i.template.id)).toEqual(["t1"]);
    expect(searched.correctedTokens).toEqual({ typescrpt: "typescript" });
  });
});

describe("social-collab-search: visibility propagation planner", () => {
  it("returns noop across all channels when visibility is unchanged", () => {
    const plan = planVisibilityPropagation({
      resourceType: "meme",
      resourceId: "m1",
      previousVisibility: "public",
      nextVisibility: "public",
      changedAtMs: BASE_NOW,
    });
    expect(plan.changed).toBe(false);
    expect(plan.affectedChannels).toEqual([]);
    expect(plan.operations.every((op) => op.operation === "noop" && op.keys.length === 0)).toBe(
      true,
    );
  });

  it("plans public -> private as immediate purge, deindex, tombstone, and sitemap remove", () => {
    const plan = planVisibilityPropagation({
      resourceType: "template",
      resourceId: "tpl-42",
      slug: "drake-mode",
      authorHandle: "@Alice",
      category: "Tech",
      tags: ["TS", "coding"],
      previousVisibility: "public",
      nextVisibility: "private",
      changedAtMs: BASE_NOW,
      reason: "author hid template",
    });

    expect(plan.changed).toBe(true);
    expect(plan.affectedChannels).toEqual(["caches", "search", "embeds", "sitemap"]);
    expect(plan.actions.caches.operation).toBe("purge");
    expect(plan.actions.caches.priority).toBe("immediate");
    expect(plan.actions.caches.keys).toContain("gallery:trending");
    expect(plan.actions.caches.keys).toContain("tag:typescript");
    expect(plan.actions.caches.keys).toContain("tag:programming");
    expect(plan.actions.caches.keys).toContain("author:alice");
    expect(plan.actions.search.operation).toBe("deindex");
    expect(plan.actions.embeds.operation).toBe("tombstone");
    expect(plan.actions.sitemap.operation).toBe("remove");
    expect(plan.actions.caches.target).toBe("/templates/drake-mode");
  });

  it("plans private -> public as purge, index, embed update, and sitemap add", () => {
    const plan = planVisibilityPropagation({
      resourceType: "meme",
      resourceId: "m9",
      previousVisibility: "private",
      nextVisibility: "public",
      changedAtMs: BASE_NOW,
    });
    expect(plan.actions.caches.operation).toBe("purge");
    expect(plan.actions.search.operation).toBe("index");
    expect(plan.actions.embeds.operation).toBe("update");
    expect(plan.actions.sitemap.operation).toBe("add");
    expect(plan.actions.caches.keys).toContain("feed:discover");
  });

  it("plans public -> unlisted and unlisted -> private accurately", () => {
    const toUnlisted = planVisibilityPropagation({
      resourceType: "meme",
      resourceId: "m10",
      previousVisibility: "public",
      nextVisibility: "unlisted",
      changedAtMs: BASE_NOW,
    });
    expect(toUnlisted.actions.search.operation).toBe("deindex");
    expect(toUnlisted.actions.embeds.operation).toBe("update");
    expect(toUnlisted.actions.sitemap.operation).toBe("remove");

    const toPrivate = planVisibilityPropagation({
      resourceType: "meme",
      resourceId: "m10",
      previousVisibility: "unlisted",
      nextVisibility: "private",
      changedAtMs: BASE_NOW,
    });
    expect(toPrivate.actions.search.operation).toBe("noop");
    expect(toPrivate.actions.embeds.operation).toBe("tombstone");
    expect(toPrivate.actions.sitemap.operation).toBe("noop");
    expect(toPrivate.affectedChannels).toEqual(["caches", "embeds"]);
  });

  it("plans deletions from public vs private properly", () => {
    const delPublic = planVisibilityPropagation({
      resourceType: "profile",
      resourceId: "u1",
      slug: "@Alice",
      previousVisibility: "public",
      nextVisibility: "deleted",
      changedAtMs: BASE_NOW,
    });
    expect(delPublic.actions.caches.target).toBe("/@alice");
    expect(delPublic.actions.search.operation).toBe("deindex");
    expect(delPublic.actions.embeds.operation).toBe("tombstone");
    expect(delPublic.actions.sitemap.operation).toBe("remove");

    const delPrivate = planVisibilityPropagation({
      resourceType: "profile",
      resourceId: "u1",
      previousVisibility: "private",
      nextVisibility: "deleted",
      changedAtMs: BASE_NOW,
    });
    expect(delPrivate.actions.search.operation).toBe("noop");
    expect(delPrivate.actions.sitemap.operation).toBe("noop");
    expect(delPrivate.actions.embeds.operation).toBe("tombstone");
  });
});

describe("social-collab-search: cloud drafts store", () => {
  it("tracks autosave timestamps, versions, isolation, and TTL defaults", () => {
    let now = BASE_NOW;
    const store = createCloudDraftStore<{ text: string }>({ now: () => now });

    const created = store.saveDraft({
      id: "draft-1",
      ownerId: "guest-a",
      ownerType: "guest",
      templateId: "tpl-drake",
      title: "First draft",
      payload: { text: "hello" },
    });
    expect(created.version).toBe(1);
    expect(created.autosavedAtMs).toBe(BASE_NOW);
    expect(created.expiresAtMs).toBe(BASE_NOW + DEFAULT_GUEST_DRAFT_TTL_MS);

    // Owner isolation prevents reading or overwriting.
    expect(store.getDraft("draft-1", "guest-b")).toBeNull();
    expect(() =>
      store.saveDraft({
        id: "draft-1",
        ownerId: "guest-b",
        ownerType: "guest",
        title: "Hijack",
        payload: { text: "bad" },
      }),
    ).toThrow(/another user/i);

    // Manual update with isAutosave: false preserves previous autosavedAtMs.
    now += 60_000;
    const renamed = store.saveDraft({
      id: "draft-1",
      ownerId: "guest-a",
      ownerType: "guest",
      title: "Renamed draft",
      payload: { text: "hello world" },
      isAutosave: false,
    });
    expect(renamed.version).toBe(2);
    expect(renamed.updatedAtMs).toBe(BASE_NOW + 60_000);
    expect(renamed.autosavedAtMs).toBe(BASE_NOW);

    // Returned records are defensively cloned.
    renamed.payload.text = "mutated";
    expect(store.getDraft("draft-1", "guest-a")?.payload.text).toBe("hello world");
  });

  it("transfers non-expired guest drafts to a user and extends TTL", () => {
    const store = createCloudDraftStore<{ caption: string }>({
      guestTtlMs: 2 * DAY,
      userTtlMs: DEFAULT_USER_DRAFT_TTL_MS,
      maxDraftsPerOwner: 3,
    });

    store.saveDraft(
      {
        id: "g-old",
        ownerId: "guest-1",
        ownerType: "guest",
        title: "Expired",
        payload: { caption: "old" },
        ttlMs: 1500,
      },
      BASE_NOW + 3 * DAY,
    );
    store.saveDraft(
      {
        id: "g-new-1",
        ownerId: "guest-1",
        ownerType: "guest",
        title: "Fresh 1",
        payload: { caption: "fresh1" },
      },
      BASE_NOW + 3 * DAY,
    );
    store.saveDraft(
      {
        id: "g-new-2",
        ownerId: "guest-1",
        ownerType: "guest",
        title: "Fresh 2",
        payload: { caption: "fresh2" },
      },
      BASE_NOW + 3 * DAY + 1000,
    );
    // User already has 2 active drafts, leaving 1 slot due to cap=3.
    store.saveDraft(
      {
        id: "u-existing-1",
        ownerId: "user-1",
        ownerType: "user",
        title: "Existing 1",
        payload: { caption: "keep1" },
      },
      BASE_NOW + 3 * DAY,
    );
    store.saveDraft(
      {
        id: "u-existing-2",
        ownerId: "user-1",
        ownerType: "user",
        title: "Existing 2",
        payload: { caption: "keep2" },
      },
      BASE_NOW + 3 * DAY - 1000,
    );

    const claimTime = BASE_NOW + 3 * DAY + 2000;
    const claim = store.claimGuestDrafts("guest-1", "user-1", claimTime);
    expect(claim.expiredSkipped).toBe(1);
    expect(claim.capSkipped).toBe(1);
    expect(claim.claimedIds).toEqual(["g-new-2"]);
    expect(claim.transferred[0].ownerType).toBe("user");
    expect(claim.transferred[0].claimedFromGuestId).toBe("guest-1");
    expect(claim.transferred[0].expiresAtMs).toBe(claimTime + DEFAULT_USER_DRAFT_TTL_MS);

    expect(store.listDrafts("user-1", claimTime).map((d) => d.id)).toEqual([
      "g-new-2",
      "u-existing-1",
      "u-existing-2",
    ]);
    expect(store.getDraft("g-old", "guest-1", claimTime)).toBeNull();
  });

  it("purges expired drafts and reports stats accurately", () => {
    const store = createCloudDraftStore({ guestTtlMs: 1000, userTtlMs: 5000 });
    store.saveDraft(
      { id: "d-guest", ownerId: "g1", ownerType: "guest", title: "G", payload: {} },
      BASE_NOW,
    );
    store.saveDraft(
      { id: "d-user", ownerId: "u1", ownerType: "user", title: "U", payload: {} },
      BASE_NOW,
    );

    expect(store.getStats(BASE_NOW + 1500)).toEqual({
      totalActive: 1,
      guestCount: 0,
      userCount: 1,
      expiredPending: 1,
    });
    expect(store.purgeExpired(BASE_NOW + 1500)).toEqual({
      purgedCount: 1,
      purgedIds: ["d-guest"],
    });
    expect(store.deleteDraft("d-user", "wrong")).toBe(false);
    expect(store.deleteDraft("d-user", "u1")).toBe(true);
  });
});

describe("social-collab-search: co-editing presence & LWW layer CRDT", () => {
  it("tracks presence, downgrades idle users, and prunes stale sessions", () => {
    let presence: PresenceMap = {};
    presence = upsertPresence(presence, {
      userId: "alice",
      displayName: "Alice",
      color: "#ec4899",
      status: "active",
      sessionId: "s1",
      cursor: { x: 0.2, y: 0.4 },
      selectedLayerId: "layer-1",
      lastSeenAtMs: BASE_NOW,
    });
    presence = upsertPresence(presence, {
      userId: "bob",
      displayName: "Bob",
      color: "#22d3ee",
      status: "active",
      sessionId: "s2",
      lastSeenAtMs: BASE_NOW - 15_000,
    });
    presence = upsertPresence(presence, {
      userId: "carol",
      displayName: "Carol",
      color: "#f59e0b",
      status: "active",
      sessionId: "s3",
      lastSeenAtMs: BASE_NOW - 45_000,
    });

    const active = listActivePresence(presence, BASE_NOW, {
      idleAfterMs: 10_000,
      staleAfterMs: 30_000,
    });
    expect(active.map((e) => [e.userId, e.status])).toEqual([
      ["alice", "active"],
      ["bob", "idle"],
    ]);

    const afterRemove = removePresence(presence, "bob");
    expect(afterRemove.bob).toBeUndefined();
    expect(presence.bob).toBeDefined();
  });

  it("compares LWW stamps deterministically (timestamp -> lamport -> actorId)", () => {
    expect(
      compareLwwStamps(
        { timestampMs: 20, lamport: 1, actorId: "a" },
        { timestampMs: 10, lamport: 99, actorId: "z" },
      ),
    ).toBeGreaterThan(0);

    expect(
      compareLwwStamps(
        { timestampMs: 10, lamport: 5, actorId: "a" },
        { timestampMs: 10, lamport: 2, actorId: "z" },
      ),
    ).toBeGreaterThan(0);

    expect(
      compareLwwStamps(
        { timestampMs: 10, lamport: 2, actorId: "b" },
        { timestampMs: 10, lamport: 2, actorId: "a" },
      ),
    ).toBeGreaterThan(0);
  });

  it("merges concurrent non-overlapping property edits without losing either edit", () => {
    const local: LayerRecord[] = [
      {
        id: "txt-1",
        zIndex: 1,
        props: { text: "Hello", x: 100 },
        stamp: { timestampMs: 1000, lamport: 2, actorId: "alice" },
        fieldStamps: {
          "props.text": { timestampMs: 1000, lamport: 2, actorId: "alice" },
          "props.x": { timestampMs: 500, lamport: 1, actorId: "alice" },
        },
      },
    ];
    const remote: LayerRecord[] = [
      {
        id: "txt-1",
        zIndex: 1,
        props: { text: "Old", x: 240, color: "#fff" },
        stamp: { timestampMs: 900, lamport: 3, actorId: "bob" },
        fieldStamps: {
          "props.text": { timestampMs: 400, lamport: 1, actorId: "bob" },
          "props.x": { timestampMs: 900, lamport: 3, actorId: "bob" },
          "props.color": { timestampMs: 900, lamport: 3, actorId: "bob" },
        },
      },
    ];

    const res = mergeLayerStatesLww(local, remote);
    expect(res.merged).toHaveLength(1);
    expect(res.merged[0].props).toEqual({
      text: "Hello",
      x: 240,
      color: "#fff",
    });
    expect(res.conflicts.length).toBe(2);
    expect(res.stats.conflictCount).toBe(2);
  });

  it("satisfies commutativity, associativity, idempotency, and remove-wins tombstone ties", () => {
    const a: LayerRecord[] = [
      {
        id: "l1",
        zIndex: 0,
        props: { text: "A", size: 24 },
        stamp: { timestampMs: 100, lamport: 1, actorId: "a" },
      },
      {
        id: "l2",
        zIndex: 1,
        deleted: false,
        props: { text: "Stay" },
        stamp: { timestampMs: 200, lamport: 2, actorId: "a" },
      },
    ];
    const b: LayerRecord[] = [
      {
        id: "l1",
        zIndex: 2,
        props: { text: "B", fill: "#000" },
        stamp: { timestampMs: 100, lamport: 1, actorId: "b" },
      },
      {
        id: "l2",
        zIndex: 1,
        deleted: true,
        props: { text: "Stay" },
        stamp: { timestampMs: 200, lamport: 2, actorId: "a" },
      },
    ];
    const c: LayerRecord[] = [
      {
        id: "l1",
        zIndex: 1,
        props: { text: "C", size: 32 },
        stamp: { timestampMs: 100, lamport: 2, actorId: "a" },
      },
      {
        id: "l3",
        zIndex: 3,
        props: { text: "New" },
        stamp: { timestampMs: 300, lamport: 1, actorId: "c" },
      },
    ];

    // Commutativity: merge(A, B) == merge(B, A)
    const ab = mergeLayerStatesLww(a, b);
    const ba = mergeLayerStatesLww(b, a);
    expect(ab.merged).toEqual(ba.merged);

    // Tombstone remove-wins on exact tie
    const l2 = ab.merged.find((l) => l.id === "l2");
    expect(l2?.deleted).toBe(true);
    expect(ab.stats.tombstones).toBe(1);

    // Associativity: merge(merge(A, B), C) == merge(A, merge(B, C))
    const ab_c = mergeLayerStatesLww(ab.merged, c);
    const a_bc = mergeLayerStatesLww(a, mergeLayerStatesLww(b, c).merged);
    expect(ab_c.merged).toEqual(a_bc.merged);

    // Idempotency: merge(AB, AB) == AB
    const idem = mergeLayerStatesLww(ab.merged, ab.merged);
    expect(idem.merged).toEqual(ab.merged);
    expect(idem.conflicts).toEqual([]);
  });
});
