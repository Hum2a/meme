import { z } from "zod";
import type { MemeDocument, TextLayer } from "./schemas";

export const ANONYMOUS_CREATOR = "anonymous" as const;

export const RemixLineageSchema = z.object({
  parentSlug: z.string().min(1),
  rootSlug: z.string().min(1),
  originalCreator: z.string().min(1).default(ANONYMOUS_CREATOR),
  depth: z.number().int().min(1),
  forkedAt: z.string().min(1),
});
export type RemixLineage = z.infer<typeof RemixLineageSchema>;

export type RemixedMemeDocument = MemeDocument & {
  lineage: RemixLineage;
};

export interface ForkMemeOptions {
  newId?: string;
  sourceSlug: string;
  originalCreator?: string;
  nowIso?: string;
}

export interface LayerModification {
  id: string;
  fields: string[];
}

export interface MemeDocumentDiff {
  dimensionsChanged: boolean;
  templateChanged: boolean;
  captionChanged: boolean;
  layersAdded: string[];
  layersRemoved: string[];
  layersModified: LayerModification[];
  summary: string;
}

type MaybeRemixedMemeDocument = MemeDocument & {
  lineage?: RemixLineage;
};

function normalizeCreator(raw?: string): string {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.toLowerCase() === ANONYMOUS_CREATOR) {
    return ANONYMOUS_CREATOR;
  }
  return trimmed;
}

function isAnonymousCreator(creator?: string): boolean {
  const trimmed = creator?.trim();
  return !trimmed || trimmed.toLowerCase() === ANONYMOUS_CREATOR;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Deep-clones a meme document for remixing without mutating the source,
 * attaching normalized remix lineage metadata (PRJ-4646 / PRJ-4647).
 */
export function forkMemeForRemix(
  sourceDoc: MaybeRemixedMemeDocument,
  options: ForkMemeOptions,
): RemixedMemeDocument {
  const sourceSlug = options.sourceSlug.trim();
  if (!sourceSlug) {
    throw new Error("sourceSlug is required to fork a meme for remix.");
  }

  const cloned = deepClone(sourceDoc) as MaybeRemixedMemeDocument;

  if (options.newId !== undefined) {
    cloned.id = options.newId;
  } else {
    delete cloned.id;
  }

  const existingLineage = sourceDoc.lineage;
  const lineage: RemixLineage = {
    parentSlug: sourceSlug,
    rootSlug: existingLineage ? existingLineage.rootSlug : sourceSlug,
    originalCreator: existingLineage
      ? normalizeCreator(options.originalCreator ?? existingLineage.originalCreator)
      : normalizeCreator(options.originalCreator),
    depth: existingLineage ? existingLineage.depth + 1 : 1,
    forkedAt: options.nowIso ?? new Date().toISOString(),
  };

  return {
    ...cloned,
    lineage,
  };
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!valuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  return false;
}

function diffLayerFields(original: TextLayer, remixed: TextLayer): string[] {
  const keys = new Set([
    ...Object.keys(original),
    ...Object.keys(remixed),
  ]) as Set<keyof TextLayer>;

  const changed: string[] = [];
  for (const key of keys) {
    if (key === "id") continue;
    if (!valuesEqual(original[key], remixed[key])) {
      changed.push(key);
    }
  }
  return changed.sort();
}

/**
 * Produces a structured side-by-side diff between an original meme document
 * and a remixed version (PRJ-4648).
 */
export function compareMemeDocuments(
  original: MemeDocument,
  remixed: MemeDocument,
): MemeDocumentDiff {
  const dimensionsChanged =
    original.width !== remixed.width || original.height !== remixed.height;
  const templateChanged = original.templateId !== remixed.templateId;
  const captionChanged =
    (original.captionText ?? "") !== (remixed.captionText ?? "") ||
    original.captionMode !== remixed.captionMode;

  const originalById = new Map<string, TextLayer>();
  for (const layer of original.layers) {
    originalById.set(layer.id, layer);
  }

  const remixedById = new Map<string, TextLayer>();
  for (const layer of remixed.layers) {
    remixedById.set(layer.id, layer);
  }

  const layersAdded: string[] = [];
  const layersRemoved: string[] = [];
  const layersModified: LayerModification[] = [];

  for (const layer of remixed.layers) {
    const prev = originalById.get(layer.id);
    if (!prev) {
      layersAdded.push(layer.id);
      continue;
    }
    const fields = diffLayerFields(prev, layer);
    if (fields.length > 0) {
      layersModified.push({ id: layer.id, fields });
    }
  }

  for (const layer of original.layers) {
    if (!remixedById.has(layer.id)) {
      layersRemoved.push(layer.id);
    }
  }

  const parts: string[] = [];
  if (templateChanged) parts.push("template changed");
  if (dimensionsChanged) parts.push("dimensions changed");
  if (captionChanged) parts.push("caption changed");
  if (layersAdded.length > 0) {
    parts.push(
      `${layersAdded.length} layer${layersAdded.length === 1 ? "" : "s"} added`,
    );
  }
  if (layersRemoved.length > 0) {
    parts.push(
      `${layersRemoved.length} layer${layersRemoved.length === 1 ? "" : "s"} removed`,
    );
  }
  if (layersModified.length > 0) {
    parts.push(
      `${layersModified.length} layer${layersModified.length === 1 ? "" : "s"} modified`,
    );
  }

  const summary = parts.length > 0 ? parts.join(", ") : "No changes";

  return {
    dimensionsChanged,
    templateChanged,
    captionChanged,
    layersAdded,
    layersRemoved,
    layersModified,
    summary,
  };
}

/**
 * Formats a human-readable attribution line for a remix lineage.
 * Omits creator names entirely when the original creator is anonymous.
 */
export function formatRemixCredit(lineage: RemixLineage): string {
  const anonymous = isAnonymousCreator(lineage.originalCreator);
  const creator = anonymous ? "" : lineage.originalCreator.trim();

  if (lineage.depth > 1 && lineage.rootSlug !== lineage.parentSlug) {
    const origin = anonymous
      ? `root "${lineage.rootSlug}"`
      : `original "${lineage.rootSlug}" by ${creator}`;
    return `Remixed from "${lineage.parentSlug}" (${origin}, depth ${lineage.depth})`;
  }

  if (anonymous) {
    return `Remixed from "${lineage.parentSlug}"`;
  }

  return `Remixed from "${lineage.parentSlug}" by ${creator}`;
}
