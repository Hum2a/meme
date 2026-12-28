import { describe, expect, it } from "vitest";
import {
  TIKTOK_MAX_CAPTION_CHARS,
  TIKTOK_MAX_HASHTAGS,
  X_MAX_ALT_TEXT_CHARS,
  X_MAX_TWEET_CHARS,
  YOUTUBE_SHORTS_MAX_DESCRIPTION_CHARS,
  YOUTUBE_SHORTS_MAX_TAGS,
  YOUTUBE_SHORTS_MAX_TITLE_CHARS,
  adaptForTikTok,
  adaptForX,
  adaptForYouTubeShorts,
  buildMultiDestinationPlan,
  splitIntoXThread,
  type CrossPostDestination,
} from "./cross-post";

describe("@meme/shared cross-post pipelines", () => {
  describe("adaptForX / splitIntoXThread", () => {
    it("keeps short captions as a single tweet without numbering", () => {
      const result = adaptForX({
        slug: "short-lore",
        caption: "Quick deploy on a Friday afternoon. What could possibly go wrong?",
        altText: "Two panel meme about deploying on Friday.",
      });

      expect(result.destination).toBe("x");
      expect(result.threadCount).toBe(1);
      expect(result.tweets).toHaveLength(1);
      expect(result.tweets[0]).not.toContain("(1/1)");
      expect(result.altText).toBe("Two panel meme about deploying on Friday.");
      expect(result.altTextTruncated).toBe(false);
    });

    it("splits long lore captions cleanly into thread tweets <= 280 chars each", () => {
      const longLore = Array.from(
        { length: 12 },
        (_, i) =>
          `Lore drop section ${i + 1}: nobody in the group chat expected the archive to surface this timeline artifact right before the standup meeting.`
      ).join("\n\n");

      const result = adaptForX({
        slug: "long-lore-thread",
        caption: longLore,
        altText: "x".repeat(X_MAX_ALT_TEXT_CHARS + 250),
      });

      expect(result.threadCount).toBeGreaterThan(2);
      expect(result.tweets).toHaveLength(result.threadCount);

      result.tweets.forEach((tweet, idx) => {
        expect(tweet.length).toBeLessThanOrEqual(X_MAX_TWEET_CHARS);
        expect(tweet.endsWith(`(${idx + 1}/${result.threadCount})`)).toBe(true);
      });

      expect(result.altText.length).toBeLessThanOrEqual(X_MAX_ALT_TEXT_CHARS);
      expect(result.altTextTruncated).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
    });

    it("handles a single oversized token without exceeding 280 chars", () => {
      const giantToken = "a".repeat(650);
      const tweets = splitIntoXThread(giantToken);

      expect(tweets.length).toBeGreaterThan(2);
      for (const tweet of tweets) {
        expect(tweet.length).toBeLessThanOrEqual(X_MAX_TWEET_CHARS);
      }
    });
  });

  describe("adaptForYouTubeShorts", () => {
    it("enforces title <= 100 chars, description <= 5000 chars, and caps tags cleanly", () => {
      const rawTags = Array.from({ length: 22 }, (_, i) => `#Tag${i + 1}`);
      rawTags.push("tag1"); // duplicate should be dropped

      const result = adaptForYouTubeShorts({
        slug: "yt-short-lore",
        title: "Extremely verbose YouTube Shorts meme title ".repeat(5),
        caption: "Deep lore narrative sentence. ".repeat(300),
        tags: rawTags,
      });

      expect(result.destination).toBe("youtube-shorts");
      expect(result.title.length).toBeLessThanOrEqual(YOUTUBE_SHORTS_MAX_TITLE_CHARS);
      expect(result.titleTruncated).toBe(true);
      expect(result.description.length).toBeLessThanOrEqual(YOUTUBE_SHORTS_MAX_DESCRIPTION_CHARS);
      expect(result.descriptionTruncated).toBe(true);
      expect(result.tags.length).toBe(YOUTUBE_SHORTS_MAX_TAGS);
      expect(result.droppedTags.length).toBe(7);
      expect(result.warnings.length).toBe(3);
    });
  });

  describe("adaptForTikTok", () => {
    it("requires separate authorization flag and blocks when unauthorized", () => {
      const result = adaptForTikTok({
        slug: "tt-unauth",
        caption: "Fresh lore drop for the timeline.",
        hashtags: ["memes", "loredrop"],
        authorized: false,
      });

      expect(result.destination).toBe("tiktok");
      expect(result.authorized).toBe(false);
      expect(result.ready).toBe(false);
      expect(result.blockedReason).toContain("authorization");
    });

    it("enforces caption <= 2200 chars and max 10 deduplicated hashtags", () => {
      const hashtags = Array.from({ length: 14 }, (_, i) => `#LoreTag${i + 1}`);
      hashtags.push("loretag1");

      const result = adaptForTikTok({
        slug: "tt-auth",
        caption: "Long TikTok lore explanation. ".repeat(150),
        hashtags,
        authorized: true,
      });

      expect(result.authorized).toBe(true);
      expect(result.ready).toBe(true);
      expect(result.blockedReason).toBeNull();
      expect(result.hashtags).toHaveLength(TIKTOK_MAX_HASHTAGS);
      expect(result.droppedHashtags).toHaveLength(4);
      expect(result.caption.length).toBeLessThanOrEqual(TIKTOK_MAX_CAPTION_CHARS);
      expect(result.captionTruncated).toBe(true);
    });
  });

  describe("buildMultiDestinationPlan", () => {
    it("is opt-in only and skips unauthorized destinations with explicit reasons", () => {
      const destinations: CrossPostDestination[] = [
        "instagram",
        "x",
        "tiktok",
        "youtube-shorts",
      ];

      const plan = buildMultiDestinationPlan({
        meme: {
          slug: "opt-in-plan",
          title: "Group chat lore drop",
          caption:
            "Nobody asked for the full breakdown of how this group chat meme became canon lore, yet here are the receipts formatted cleanly for every timeline. Save this for later reference.",
          altText: "Meme image showing dramatic archive reveal.",
          tags: ["memes", "loredrop", "relatable"],
          hashtags: ["#memes", "#loredrop"],
        },
        destinations,
        authorizedDestinations: ["instagram", "x"],
      });

      expect(plan.readyDestinations).toEqual(["instagram", "x"]);
      expect(plan.skippedDestinations).toEqual(["tiktok", "youtube-shorts"]);
      expect(plan.blockedDestinations).toEqual([]);

      const tiktokEntry = plan.entries.find((e) => e.destination === "tiktok");
      expect(tiktokEntry?.status).toBe("skipped");
      expect(tiktokEntry?.reason).toContain("separate authorization");
      expect(tiktokEntry?.payload).toBeNull();

      const ytEntry = plan.entries.find((e) => e.destination === "youtube-shorts");
      expect(ytEntry?.status).toBe("skipped");
      expect(ytEntry?.reason).toContain("not authorized");
    });

    it("blocks @unsolicited.lore.drops captions containing flagged personal tokens", () => {
      const plan = buildMultiDestinationPlan({
        meme: {
          slug: "unsafe-lore-drop",
          title: "Unsafe caption test",
          caption: "Shoutout to humza for making this meme template in the middle of the night.",
          account: "@unsolicited.lore.drops",
        },
        destinations: ["instagram", "x", "tiktok", "youtube-shorts"],
        authorizedDestinations: ["instagram", "x", "tiktok", "youtube-shorts"],
      });

      expect(plan.safety.ok).toBe(false);
      expect(plan.safety.flaggedTerms).toContain("humza");
      expect(plan.readyDestinations).toEqual([]);
      expect(plan.blockedDestinations).toEqual([
        "instagram",
        "x",
        "tiktok",
        "youtube-shorts",
      ]);

      for (const entry of plan.entries) {
        expect(entry.status).toBe("blocked");
        expect(entry.reason).toContain("humza");
        expect(entry.payload).toBeNull();
      }
    });

    it("allows personal names on non-lore accounts while skipping unauthorized destinations", () => {
      const plan = buildMultiDestinationPlan({
        meme: {
          slug: "personal-account",
          title: "Personal post",
          caption: "Made by humza during a weekend hackathon.",
          account: "@personal.dev",
        },
        destinations: ["x", "youtube-shorts"],
        authorizedDestinations: ["x", "youtube-shorts"],
      });

      expect(plan.safety.flaggedTerms).toEqual([]);
      expect(plan.readyDestinations).toEqual(["x", "youtube-shorts"]);
      expect(plan.blockedDestinations).toEqual([]);
    });
  });
});
