/**
 * Comment utilities for mention extraction, edit/delete authorization, and sorting.
 *
 * Covers:
 * - PRJ-4897: Edit window enforcement and moderator deletion override
 * - PRJ-4898: Pinned-first comment sorting (newest, oldest, top)
 * - PRJ-4899: Mention extraction (normalized, deduplicated, email-safe)
 */

export const DEFAULT_COMMENT_EDIT_WINDOW_MS = 900_000;

export type CommentSortMode = "newest" | "oldest" | "top";

/**
 * Matches `@username` handles while excluding email addresses such as
 * `alice@example.com`, `first.last@domain.co`, or `user+tag@example.org`.
 */
const MENTION_PATTERN =
  /(?<![a-zA-Z0-9._%+-])@([a-zA-Z0-9](?:[a-zA-Z0-9_-]*[a-zA-Z0-9])?)/g;

/**
 * Extracts normalized (lowercased), unique `@username` handles from text
 * in order of first appearance, ignoring email addresses.
 */
export function extractMentions(text: string): string[] {
  if (!text) return [];

  const seen = new Set<string>();
  const mentions: string[] = [];

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const handle = match[1].toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      mentions.push(handle);
    }
  }

  return mentions;
}

export interface CommentPermissionInput {
  authorId: string;
  actorId: string;
  isModerator: boolean;
  createdAtMs: number;
  nowMs: number;
  editWindowMs?: number;
}

export interface CommentPermissions {
  canEdit: boolean;
  canDelete: boolean;
}

/**
 * Evaluates whether an actor may edit or delete a comment.
 *
 * - Authors may edit only within `editWindowMs` (default 15 minutes).
 * - Authors may delete their own comments; moderators may delete any comment.
 */
export function canEditOrDeleteComment({
  authorId,
  actorId,
  isModerator,
  createdAtMs,
  nowMs,
  editWindowMs = DEFAULT_COMMENT_EDIT_WINDOW_MS,
}: CommentPermissionInput): CommentPermissions {
  const isAuthor = actorId.length > 0 && authorId === actorId;
  const withinEditWindow = nowMs - createdAtMs <= editWindowMs;

  return {
    canEdit: isAuthor && withinEditWindow,
    canDelete: isAuthor || isModerator,
  };
}

export interface SortableComment {
  createdAtMs: number;
  score?: number;
  isPinned?: boolean;
}

/**
 * Returns a new array of comments with pinned comments always first,
 * then sorted by the selected mode (`newest`, `oldest`, or `top`).
 */
export function sortComments<T extends SortableComment>(
  comments: readonly T[],
  mode: CommentSortMode
): T[] {
  return [...comments].sort((a, b) => {
    const aPinned = Boolean(a.isPinned);
    const bPinned = Boolean(b.isPinned);
    if (aPinned !== bPinned) {
      return aPinned ? -1 : 1;
    }

    switch (mode) {
      case "oldest":
        return a.createdAtMs - b.createdAtMs;
      case "top": {
        const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        return b.createdAtMs - a.createdAtMs;
      }
      case "newest":
      default:
        return b.createdAtMs - a.createdAtMs;
    }
  });
}
