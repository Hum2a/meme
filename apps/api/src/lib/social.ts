/**
 * Social graph, likes, reactions, and blocking primitives for @meme/api:
 * - PRJ-4895: Idempotent like toggling and counts
 * - PRJ-4896: Validated reactions and per-target reaction count maps
 * - PRJ-4900: Follow / unfollow graph with self-follow and block checks
 * - PRJ-4941: Bidirectional user blocking with auto-unfollow in both directions
 *
 * Edge-safe with zero Node-only dependencies.
 */

export const ALLOWED_REACTIONS = [
  "like",
  "skull",
  "fire",
  "mindblown",
  "cry",
] as const;

export type ReactionType = (typeof ALLOWED_REACTIONS)[number];

const ALLOWED_REACTION_SET = new Set<string>(ALLOWED_REACTIONS);

export type ReactionCounts = Record<ReactionType, number>;

export interface ToggleLikeResult {
  liked: boolean;
  count: number;
}

export interface FollowCounts {
  followers: number;
  following: number;
}

function createEmptyReactionCounts(): ReactionCounts {
  return {
    like: 0,
    skull: 0,
    fire: 0,
    mindblown: 0,
    cry: 0,
  };
}

function addToSetMap(
  map: Map<string, Set<string>>,
  key: string,
  value: string
): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  set.add(value);
}

function deleteFromSetMap(
  map: Map<string, Set<string>>,
  key: string,
  value: string
): boolean {
  const set = map.get(key);
  if (!set) return false;
  const removed = set.delete(value);
  if (set.size === 0) {
    map.delete(key);
  }
  return removed;
}

export class InMemorySocialStore {
  /** targetId -> set of userIds who liked the target */
  private readonly likesByTarget = new Map<string, Set<string>>();

  /** targetId -> (userId -> reaction) */
  private readonly reactionsByTarget = new Map<
    string,
    Map<string, ReactionType>
  >();

  /** followerId -> set of target userIds they follow */
  private readonly followingByUser = new Map<string, Set<string>>();

  /** target userId -> set of follower userIds */
  private readonly followersByUser = new Map<string, Set<string>>();

  /** blockerId -> set of blocked userIds */
  private readonly blocksByUser = new Map<string, Set<string>>();

  /**
   * Toggles a user's like on a target (idempotent flip).
   */
  toggleLike(userId: string, targetId: string): ToggleLikeResult {
    const likers = this.likesByTarget.get(targetId);
    let liked: boolean;

    if (likers?.has(userId)) {
      deleteFromSetMap(this.likesByTarget, targetId, userId);
      liked = false;
    } else {
      addToSetMap(this.likesByTarget, targetId, userId);
      liked = true;
    }

    const count = this.likesByTarget.get(targetId)?.size ?? 0;
    return { liked, count };
  }

  /**
   * Sets, switches, or clears (`null`) a user's reaction on a target.
   * Throws if `reaction` is not in `ALLOWED_REACTIONS`.
   */
  setReaction(
    userId: string,
    targetId: string,
    reaction: ReactionType | null
  ): ReactionCounts {
    if (reaction !== null && !ALLOWED_REACTION_SET.has(reaction)) {
      throw new Error(`Invalid reaction: ${String(reaction)}`);
    }

    if (reaction === null) {
      const targetReactions = this.reactionsByTarget.get(targetId);
      if (targetReactions) {
        targetReactions.delete(userId);
        if (targetReactions.size === 0) {
          this.reactionsByTarget.delete(targetId);
        }
      }
    } else {
      let targetReactions = this.reactionsByTarget.get(targetId);
      if (!targetReactions) {
        targetReactions = new Map<string, ReactionType>();
        this.reactionsByTarget.set(targetId, targetReactions);
      }
      targetReactions.set(userId, reaction);
    }

    return this.getReactionCounts(targetId);
  }

  /**
   * Returns aggregated reaction counts for a target across all allowed reactions.
   */
  getReactionCounts(targetId: string): ReactionCounts {
    const counts = createEmptyReactionCounts();
    const targetReactions = this.reactionsByTarget.get(targetId);
    if (!targetReactions) return counts;

    for (const reaction of targetReactions.values()) {
      counts[reaction] += 1;
    }
    return counts;
  }

  /**
   * Follows `targetId` as `followerId`.
   * Rejects self-follows and respects blocks in either direction.
   */
  follow(followerId: string, targetId: string): void {
    if (followerId === targetId) {
      throw new Error("Users cannot follow themselves");
    }
    if (this.isBlockedEitherWay(followerId, targetId)) {
      throw new Error("Cannot follow while a block exists between users");
    }

    addToSetMap(this.followingByUser, followerId, targetId);
    addToSetMap(this.followersByUser, targetId, followerId);
  }

  /**
   * Removes a follow edge from `followerId` to `targetId` if present.
   */
  unfollow(followerId: string, targetId: string): void {
    deleteFromSetMap(this.followingByUser, followerId, targetId);
    deleteFromSetMap(this.followersByUser, targetId, followerId);
  }

  /**
   * Returns whether `followerId` currently follows `targetId`.
   */
  isFollowing(followerId: string, targetId: string): boolean {
    return this.followingByUser.get(followerId)?.has(targetId) ?? false;
  }

  /**
   * Returns follower and following counts for `userId`.
   */
  getFollowCounts(userId: string): FollowCounts {
    return {
      followers: this.followersByUser.get(userId)?.size ?? 0,
      following: this.followingByUser.get(userId)?.size ?? 0,
    };
  }

  /**
   * Blocks `blockedId` on behalf of `blockerId` and auto-unfollows in both directions.
   */
  blockUser(blockerId: string, blockedId: string): void {
    if (blockerId === blockedId) {
      throw new Error("Users cannot block themselves");
    }

    addToSetMap(this.blocksByUser, blockerId, blockedId);
    this.unfollow(blockerId, blockedId);
    this.unfollow(blockedId, blockerId);
  }

  /**
   * Returns true if either user has blocked the other (bidirectional invisibility).
   */
  isBlockedEitherWay(a: string, b: string): boolean {
    return Boolean(
      this.blocksByUser.get(a)?.has(b) || this.blocksByUser.get(b)?.has(a)
    );
  }
}
