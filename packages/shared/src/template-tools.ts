import {
  TemplateSchema,
  type LicenseType,
  type MemeDocument,
  type Template,
} from "./schemas";

export type TemplateVariableValue = string | number | boolean | null | undefined;
export type TemplateVariables = Record<string, TemplateVariableValue>;

export interface TemplateExportMeta {
  id: string;
  name: string;
  license: LicenseType;
  slug?: string;
  description?: string;
  category?: Template["category"];
  source?: string;
  tags?: string[];
  artworkSvg?: string;
}

const MIN_CANVAS_DIM = 200;
const MAX_CANVAS_DIM = 4096;
const MIN_FONT_SIZE = 0.02;
const MAX_FONT_SIZE = 0.25;
const MIN_MAX_WIDTH = 0.1;
const SAFE_MARGIN_X = 0.05;
const SAFE_MARGIN_Y = 0.05;
const TOKEN_PATTERN = /\{([a-zA-Z0-9_.-]+)\}/g;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "custom-template";
}

function defaultArtworkSvg(width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#18181b"/></svg>`;
}

/**
 * Safely substitutes `{key}` tokens in `text` using own properties of `vars`.
 * Unknown tokens, null/undefined values, and prototype keys are preserved unchanged (PRJ-4595).
 */
export function substituteTemplateVariables(
  text: string,
  vars: TemplateVariables,
): string {
  return text.replace(TOKEN_PATTERN, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) {
      return match;
    }
    const value = vars[key];
    if (value === null || value === undefined) {
      return match;
    }
    return String(value);
  });
}

/**
 * Proportionally resizes a meme document to target dimensions, adjusting layer
 * `fontSize`, `maxWidth`, and safe-area clamping so text stays readable across
 * aspect ratios without mutating the source document (PRJ-4594).
 */
export function smartResizeDocument(
  doc: MemeDocument,
  targetWidth: number,
  targetHeight: number,
): MemeDocument {
  if (
    !Number.isFinite(targetWidth) ||
    !Number.isFinite(targetHeight) ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    throw new RangeError(
      "Target dimensions must be positive finite numbers.",
    );
  }

  const nextWidth = clamp(
    Math.round(targetWidth),
    MIN_CANVAS_DIM,
    MAX_CANVAS_DIM,
  );
  const nextHeight = clamp(
    Math.round(targetHeight),
    MIN_CANVAS_DIM,
    MAX_CANVAS_DIM,
  );

  const scaleFactor = Math.min(nextWidth / doc.width, nextHeight / doc.height);
  const maxSafeWidth = 1 - SAFE_MARGIN_X * 2;
  const cloned = structuredClone(doc);

  const nextLayers = cloned.layers.map((layer) => {
    const rawFontSize = (layer.fontSize * doc.height * scaleFactor) / nextHeight;
    const fontSize = roundTo(clamp(rawFontSize, MIN_FONT_SIZE, MAX_FONT_SIZE));

    const rawMaxWidth = (layer.maxWidth * doc.width * scaleFactor) / nextWidth;
    const maxWidth = roundTo(clamp(rawMaxWidth, MIN_MAX_WIDTH, maxSafeWidth));

    const halfWidth = maxWidth / 2;
    const minX = Math.max(SAFE_MARGIN_X, halfWidth);
    const maxX = Math.min(1 - SAFE_MARGIN_X, 1 - halfWidth);
    const x = roundTo(clamp(layer.x, minX, maxX));

    const verticalMargin = Math.max(SAFE_MARGIN_Y, fontSize / 2 + 0.02);
    const y = roundTo(clamp(layer.y, verticalMargin, 1 - verticalMargin));

    return {
      ...layer,
      x,
      y,
      maxWidth,
      fontSize,
    };
  });

  return {
    ...cloned,
    width: nextWidth,
    height: nextHeight,
    layers: nextLayers,
  };
}

/**
 * Swaps the text content between two layer slots while preserving each slot's
 * position, dimensions, and styles. Does not mutate the source document (PRJ-4593).
 */
export function swapLayerSlots(
  doc: MemeDocument,
  indexA: number,
  indexB: number,
): MemeDocument {
  if (
    !Number.isInteger(indexA) ||
    !Number.isInteger(indexB) ||
    indexA < 0 ||
    indexB < 0 ||
    indexA >= doc.layers.length ||
    indexB >= doc.layers.length
  ) {
    throw new RangeError(
      `Layer indices (${indexA}, ${indexB}) are out of bounds for ${doc.layers.length} layer(s).`,
    );
  }

  const cloned = structuredClone(doc);
  if (indexA === indexB) {
    return cloned;
  }

  const textA = cloned.layers[indexA].text;
  const textB = cloned.layers[indexB].text;
  cloned.layers[indexA].text = textB;
  cloned.layers[indexB].text = textA;

  return cloned;
}

/**
 * Converts a meme document and metadata into a `TemplateSchema`-validated
 * template object, enforcing license values (`original | cc0 | licensed | byo`)
 * (PRJ-4592, PRJ-4596).
 */
export function exportDocAsTemplate(
  doc: MemeDocument,
  meta: TemplateExportMeta,
): Template {
  const candidate = {
    id: meta.id,
    slug: meta.slug ?? slugify(meta.name),
    name: meta.name,
    description: meta.description ?? "",
    category: meta.category ?? "classic",
    width: doc.width,
    height: doc.height,
    license: meta.license,
    source: meta.source ?? "custom",
    tags: meta.tags ? [...meta.tags] : [],
    artworkSvg: meta.artworkSvg ?? defaultArtworkSvg(doc.width, doc.height),
    defaultLayers: structuredClone(doc.layers),
  };

  return TemplateSchema.parse(candidate);
}

/**
 * Parses and validates raw JSON text as a `Template` using `TemplateSchema`,
 * enforcing `license: "original" | "cc0" | "licensed" | "byo"` (PRJ-4592, PRJ-4596).
 */
export function importTemplateJson(raw: string): Template {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown parse error";
    throw new Error(`Invalid template JSON: ${message}`);
  }

  return TemplateSchema.parse(parsed);
}
