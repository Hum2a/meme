/**
 * Visibility states, share-link access control, robots headers, and immutable
 * version snapshots for @meme/api:
 * - PRJ-4970: 5-state meme visibility schema & access evaluation
 * - PRJ-4971: Expiring share-link token verification
 * - PRJ-4972: X-Robots-Tag indexing headers for non-public states
 * - PRJ-4978: Immutable version snapshots and layer diffing
 *
 * Edge-safe with zero Node-only dependencies.
 */

import { z } from "zod";

export const MemeVisibilitySchema = z.enum([
  "public",
  "unlisted",
  "followers",
  "private",
  "draft",
]);

export type MemeVisibility = z.infer<typeof MemeVisibilitySchema>;

export interface MemeAccessInput {
  visibility: MemeVisibility;
  ownerId: string;
  viewerId?: string | null;
  isFollower?: boolean;
  shareToken?: string | null;
  expectedShareToken?: string | null;
  shareExpiresAtMs?: number | null;
  nowMs?: number;
}

export interface MemeAccessResult {
  allowed: boolean;
  reason: string;
  isIndexable: boolean;
  includeInDiscovery: boolean;
}

export interface SnapshotLayer {
  id: string;
  [key: string]: unknown;
}

export interface SnapshotDocument {
  id?: string;
  layers: readonly SnapshotLayer[];
  [key: string]: unknown;
}

export interface VersionSnapshot<
  TDoc extends SnapshotDocument = SnapshotDocument,
> {
  readonly id: string;
  readonly docId: string | null;
  readonly note: string;
  readonly createdAtMs: number;
  readonly createdAt: string;
  readonly layerCount: number;
  readonly doc: TDoc;
}

export interface LayerDiffResult {
  added: string[];
  removed: string[];
  modified: string[];
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

type ShareTokenStatus = "missing" | "invalid" | "expired" | "valid";

function evaluateShareToken(
  shareToken: string | null | undefined,
  expectedShareToken: string | null | undefined,
  shareExpiresAtMs: number | null | undefined,
  nowMs: number
): ShareTokenStatus {
  if (!shareToken || !expectedShareToken) {
    return "missing";
  }
  if (!constantTimeEqual(shareToken, expectedShareToken)) {
    return "invalid";
  }
  if (typeof shareExpiresAtMs === "number" && nowMs >= shareExpiresAtMs) {
    return "expired";
  }
  return "valid";
}

/**
 * Evaluates whether a viewer can access a meme given its visibility state,
 * ownership/follower relationship, and optional expiring share token.
 */
export function canAccessMeme(input: MemeAccessInput): MemeAccessResult {
  const {
    visibility,
    ownerId,
    viewerId,
    isFollower = false,
    shareToken,
    expectedShareToken,
    shareExpiresAtMs,
    nowMs = Date.now(),
  } = input;

  const isOwner = Boolean(viewerId) && viewerId === ownerId;

  switch (visibility) {
    case "public":
      return {
        allowed: true,
        reason: "public",
        isIndexable: true,
        includeInDiscovery: true,
      };

    case "unlisted": {
      if (isOwner) {
        return {
          allowed: true,
          reason: "owner",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      if (expectedShareToken) {
        const tokenStatus = evaluateShareToken(
          shareToken,
          expectedShareToken,
          shareExpiresAtMs,
          nowMs
        );
        if (tokenStatus === "valid") {
          return {
            allowed: true,
            reason: "share_token",
            isIndexable: false,
            includeInDiscovery: false,
          };
        }
        return {
          allowed: false,
          reason:
            tokenStatus === "expired"
              ? "share_token_expired"
              : "share_token_required",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      return {
        allowed: true,
        reason: "unlisted_link",
        isIndexable: false,
        includeInDiscovery: false,
      };
    }

    case "followers": {
      if (isOwner) {
        return {
          allowed: true,
          reason: "owner",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      if (isFollower) {
        return {
          allowed: true,
          reason: "follower",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      return {
        allowed: false,
        reason: "followers_only",
        isIndexable: false,
        includeInDiscovery: false,
      };
    }

    case "private":
    case "draft": {
      if (isOwner) {
        return {
          allowed: true,
          reason: "owner",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      const tokenStatus = evaluateShareToken(
        shareToken,
        expectedShareToken,
        shareExpiresAtMs,
        nowMs
      );
      if (tokenStatus === "valid") {
        return {
          allowed: true,
          reason: "share_token",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      if (tokenStatus === "expired") {
        return {
          allowed: false,
          reason: "share_token_expired",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      if (tokenStatus === "invalid") {
        return {
          allowed: false,
          reason: "invalid_share_token",
          isIndexable: false,
          includeInDiscovery: false,
        };
      }
      return {
        allowed: false,
        reason: visibility === "draft" ? "draft_restricted" : "private_restricted",
        isIndexable: false,
        includeInDiscovery: false,
      };
    }
  }
}

/**
 * Returns HTTP headers controlling search-engine indexing for the given
 * visibility state. Non-public states emit `X-Robots-Tag: noindex, nofollow`.
 */
export function buildVisibilityHeaders(
  visibility: MemeVisibility
): Record<string, string> {
  if (visibility === "public") {
    return {};
  }
  return { "X-Robots-Tag": "noindex, nofollow" };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Date) {
      return value.toISOString();
    }
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Creates a deeply frozen, immutable version snapshot of a meme document.
 */
export function createVersionSnapshot<TDoc extends SnapshotDocument>(
  doc: TDoc,
  note: string,
  nowMs: number = Date.now()
): VersionSnapshot<TDoc> {
  const clonedDoc = cloneValue(doc);
  const docId = typeof clonedDoc.id === "string" ? clonedDoc.id : null;
  const trimmedNote = note.trim();
  const id = `snap_${nowMs}_${clonedDoc.layers.length}`;

  const snapshot: VersionSnapshot<TDoc> = {
    id,
    docId,
    note: trimmedNote,
    createdAtMs: nowMs,
    createdAt: new Date(nowMs).toISOString(),
    layerCount: clonedDoc.layers.length,
    doc: clonedDoc,
  };

  return deepFreeze(snapshot);
}

/**
 * Computes added, removed, and modified layer IDs between two snapshot layer lists.
 * Property order within a layer object does not count as a modification.
 */
export function diffSnapshotLayers(
  prevLayers: readonly SnapshotLayer[],
  nextLayers: readonly SnapshotLayer[]
): LayerDiffResult {
  const prevMap = new Map<string, string>();
  for (const layer of prevLayers) {
    prevMap.set(layer.id, stableStringify(layer));
  }

  const nextMap = new Map<string, string>();
  for (const layer of nextLayers) {
    nextMap.set(layer.id, stableStringify(layer));
  }

  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const [id, nextSerialized] of nextMap) {
    const prevSerialized = prevMap.get(id);
    if (prevSerialized === undefined) {
      added.push(id);
    } else if (prevSerialized !== nextSerialized) {
      modified.push(id);
    }
  }

  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      removed.push(id);
    }
  }

  return {
    added: added.sort(),
    removed: removed.sort(),
    modified: modified.sort(),
  };
}
