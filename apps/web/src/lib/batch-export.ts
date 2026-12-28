import type { LicenseType, MemeDocument, TextLayer } from "@meme/shared";

export type WatermarkPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  position: WatermarkPosition;
  opacity: number;
}

/**
 * Default watermark settings (PRJ-4641).
 * Watermarks are strictly OFF by default to keep free exports watermark-free.
 */
export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: false,
  text: "meme.humza.website",
  position: "bottom-right",
  opacity: 0.55,
};

export interface AttributionInput {
  templateName?: string;
  license?: LicenseType | string;
  source?: string;
}

const LICENSE_LABELS: Record<string, string> = {
  original: "Original",
  cc0: "CC0",
  licensed: "Licensed",
  byo: "BYO",
};

function formatLicenseLabel(license: string): string {
  const normalized = license.trim().toLowerCase();
  return LICENSE_LABELS[normalized] ?? license.trim();
}

/**
 * Builds a concise template/stock attribution line (PRJ-4642).
 * Empty or missing fields are omitted cleanly.
 */
export function buildAttributionLine({
  templateName,
  license,
  source,
}: AttributionInput): string {
  const parts: string[] = [];

  const cleanTemplate = templateName?.trim();
  if (cleanTemplate) {
    parts.push(`Template: ${cleanTemplate}`);
  }

  const cleanLicense = license?.trim();
  if (cleanLicense) {
    parts.push(formatLicenseLabel(cleanLicense));
  }

  const cleanSource = source?.trim();
  if (cleanSource) {
    parts.push(`Source: ${cleanSource}`);
  }

  return parts.join(" · ");
}

function cloneLayer(layer: TextLayer): TextLayer {
  return {
    ...layer,
    ...(layer.gradientStops ? { gradientStops: [...layer.gradientStops] } : {}),
  };
}

function cloneBaseDocument(baseDoc: MemeDocument): MemeDocument {
  return {
    ...baseDoc,
    layers: baseDoc.layers.map(cloneLayer),
    ...(baseDoc.imageCrop ? { imageCrop: { ...baseDoc.imageCrop } } : {}),
    ...(baseDoc.imageMask ? { imageMask: { ...baseDoc.imageMask } } : {}),
    ...(baseDoc.imageAdjustments
      ? { imageAdjustments: { ...baseDoc.imageAdjustments } }
      : {}),
  };
}

/**
 * Clones `baseDoc` once per caption variant, replacing each layer's text cleanly
 * without mutating `baseDoc` or sharing mutable references across variants (PRJ-4643).
 */
export function generateCaptionVariants(
  baseDoc: MemeDocument,
  variantLines: string[][],
): MemeDocument[] {
  return variantLines.map((lines) => {
    const variant = cloneBaseDocument(baseDoc);
    variant.layers = variant.layers.map((layer, index) => {
      const nextText = lines[index];
      if (nextText === undefined) {
        return layer;
      }
      return {
        ...layer,
        text: nextText,
      };
    });
    return variant;
  });
}

/**
 * Clones `baseDoc` once per image URL/data URL while preserving layers, crop,
 * mask, and image adjustments without mutating `baseDoc` (PRJ-4644).
 */
export function generateImageSwapVariants(
  baseDoc: MemeDocument,
  imageDataUrls: string[],
): MemeDocument[] {
  return imageDataUrls
    .map((url) => url.trim())
    .filter((url) => url.length > 0)
    .map((url) => {
      const variant = cloneBaseDocument(baseDoc);
      variant.customBackgroundDataUrl = url;
      return variant;
    });
}
