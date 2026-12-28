export type ChatBubbleStyle = "imessage" | "whatsapp" | "minimal";

export type ChatSender = "me" | "them";

export interface ChatMessageInput {
  id?: string;
  text: string;
  sender: ChatSender;
  timestamp?: string;
}

export interface ChatBubbleLayoutOptions {
  style?: ChatBubbleStyle;
  canvasWidth: number;
  paddingX?: number;
  paddingY?: number;
  bubbleGap?: number;
  maxBubbleWidthRatio?: number;
  fontSize?: number;
  lineHeight?: number;
  bubblePaddingX?: number;
  bubblePaddingY?: number;
  charWidthFactor?: number;
  showTails?: boolean;
  tailSize?: number;
  showTimestamps?: boolean;
  timestampFontSize?: number;
  timestampGap?: number;
}

export interface ChatBubbleTail {
  side: "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChatBubbleTimestamp {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  align: "left" | "right";
}

export interface ChatBubbleItem {
  id: string;
  text: string;
  lines: string[];
  sender: ChatSender;
  align: "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
  backgroundColor: string;
  textColor: string;
  hasTail: boolean;
  tail: ChatBubbleTail | null;
  timestamp: ChatBubbleTimestamp | null;
  textX: number;
  textY: number;
  fontSize: number;
  lineHeight: number;
}

export interface ChatBubbleLayout {
  style: ChatBubbleStyle;
  canvasWidth: number;
  totalHeight: number;
  bubbles: ChatBubbleItem[];
}

interface StyleTheme {
  borderRadius: number;
  meBg: string;
  meText: string;
  themBg: string;
  themText: string;
  timestampColor: string;
  defaultShowTails: boolean;
  sameSenderGapFactor: number;
}

const CHAT_STYLE_THEMES: Record<ChatBubbleStyle, StyleTheme> = {
  imessage: {
    borderRadius: 18,
    meBg: "#007AFF",
    meText: "#FFFFFF",
    themBg: "#E9E9EB",
    themText: "#000000",
    timestampColor: "#8E8E93",
    defaultShowTails: true,
    sameSenderGapFactor: 0.4,
  },
  whatsapp: {
    borderRadius: 12,
    meBg: "#DCF8C6",
    meText: "#111B21",
    themBg: "#FFFFFF",
    themText: "#111B21",
    timestampColor: "#667781",
    defaultShowTails: true,
    sameSenderGapFactor: 0.45,
  },
  minimal: {
    borderRadius: 8,
    meBg: "#18181B",
    meText: "#FAFAFA",
    themBg: "#F4F4F5",
    themText: "#18181B",
    timestampColor: "#71717A",
    defaultShowTails: false,
    sameSenderGapFactor: 0.75,
  },
};

function wrapTextToLines(text: string, maxCharsPerLine: number): string[] {
  const limit = Math.max(1, Math.floor(maxCharsPerLine));
  const normalized = text.replace(/\r\n/g, "\n");
  if (normalized.length === 0) {
    return [""];
  }

  const paragraphs = normalized.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (trimmed.length === 0) {
      lines.push("");
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = "";

    for (const word of words) {
      if (word.length > limit) {
        if (current.length > 0) {
          lines.push(current);
          current = "";
        }
        for (let i = 0; i < word.length; i += limit) {
          const chunk = word.slice(i, i + limit);
          if (chunk.length === limit && i + limit < word.length) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
        continue;
      }

      if (current.length === 0) {
        current = word;
      } else if (current.length + 1 + word.length <= limit) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }

    if (current.length > 0) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [""];
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * Pure layout builder for chat-message bubble memes/mockups.
 * Computes positions, wrapped text lines, sender/receiver alignment,
 * optional tails (shown on the last bubble of a consecutive sender run),
 * and optional timestamps for `imessage`, `whatsapp`, and `minimal` styles.
 */
export function buildChatBubbleLayout(
  messages: ChatMessageInput[],
  options: ChatBubbleLayoutOptions
): ChatBubbleLayout {
  const style: ChatBubbleStyle =
    options.style && options.style in CHAT_STYLE_THEMES
      ? options.style
      : "imessage";
  const theme = CHAT_STYLE_THEMES[style];

  const canvasWidth =
    Number.isFinite(options.canvasWidth) && options.canvasWidth > 0
      ? options.canvasWidth
      : 360;
  const paddingX = Math.max(0, options.paddingX ?? 16);
  const paddingY = Math.max(0, options.paddingY ?? 16);
  const bubbleGap = Math.max(0, options.bubbleGap ?? 10);
  const maxBubbleWidthRatio = clampNumber(
    options.maxBubbleWidthRatio ?? 0.72,
    0.2,
    1
  );
  const fontSize = Math.max(8, options.fontSize ?? 15);
  const lineHeight = Math.max(fontSize, options.lineHeight ?? Math.round(fontSize * 1.35));
  const bubblePaddingX = Math.max(4, options.bubblePaddingX ?? 12);
  const bubblePaddingY = Math.max(4, options.bubblePaddingY ?? 8);
  const charWidthFactor = clampNumber(options.charWidthFactor ?? 0.56, 0.25, 1.2);
  const showTails = options.showTails ?? theme.defaultShowTails;
  const tailSize = Math.max(0, options.tailSize ?? 8);
  const showTimestamps = options.showTimestamps ?? true;
  const timestampFontSize = Math.max(8, options.timestampFontSize ?? 11);
  const timestampGap = Math.max(0, options.timestampGap ?? 4);

  if (messages.length === 0) {
    return {
      style,
      canvasWidth,
      totalHeight: paddingY * 2,
      bubbles: [],
    };
  }

  const availableWidth = Math.max(24, canvasWidth - paddingX * 2);
  const maxBubbleWidth = Math.max(
    bubblePaddingX * 2 + fontSize,
    Math.floor(availableWidth * maxBubbleWidthRatio)
  );
  const avgCharWidth = fontSize * charWidthFactor;
  const maxTextWidth = Math.max(avgCharWidth, maxBubbleWidth - bubblePaddingX * 2);
  const maxCharsPerLine = Math.max(1, Math.floor(maxTextWidth / avgCharWidth));

  const bubbles: ChatBubbleItem[] = [];
  let cursorY = paddingY;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const nextMsg = i + 1 < messages.length ? messages[i + 1] : null;
    const isLastInRun = !nextMsg || nextMsg.sender !== msg.sender;
    const align: "left" | "right" = msg.sender === "me" ? "right" : "left";

    const lines = wrapTextToLines(msg.text, maxCharsPerLine);
    const longestLineChars = lines.reduce(
      (max, line) => Math.max(max, line.length),
      0
    );
    const measuredTextWidth = Math.ceil(longestLineChars * avgCharWidth);
    const bubbleWidth = clampNumber(
      measuredTextWidth + bubblePaddingX * 2,
      bubblePaddingX * 2 + Math.ceil(avgCharWidth),
      maxBubbleWidth
    );
    const bubbleHeight = lines.length * lineHeight + bubblePaddingY * 2;

    const x =
      align === "right"
        ? canvasWidth - paddingX - bubbleWidth
        : paddingX;
    const y = cursorY;

    const hasTail = showTails && tailSize > 0 && isLastInRun;
    const tail: ChatBubbleTail | null = hasTail
      ? {
          side: align,
          x: align === "right" ? x + bubbleWidth : x - tailSize,
          y: y + bubbleHeight - tailSize,
          width: tailSize,
          height: tailSize,
        }
      : null;

    const hasTimestamp =
      showTimestamps &&
      typeof msg.timestamp === "string" &&
      msg.timestamp.trim().length > 0;
    const timestampText = hasTimestamp ? msg.timestamp!.trim() : "";

    const timestamp: ChatBubbleTimestamp | null = hasTimestamp
      ? {
          text: timestampText,
          x: align === "right" ? x + bubbleWidth : x,
          y: y + bubbleHeight + timestampGap,
          fontSize: timestampFontSize,
          color: theme.timestampColor,
          align,
        }
      : null;

    bubbles.push({
      id: msg.id ?? `msg-${i}`,
      text: msg.text,
      lines,
      sender: msg.sender,
      align,
      x,
      y,
      width: bubbleWidth,
      height: bubbleHeight,
      borderRadius: theme.borderRadius,
      backgroundColor: msg.sender === "me" ? theme.meBg : theme.themBg,
      textColor: msg.sender === "me" ? theme.meText : theme.themText,
      hasTail,
      tail,
      timestamp,
      textX: x + bubblePaddingX,
      textY: y + bubblePaddingY,
      fontSize,
      lineHeight,
    });

    cursorY += bubbleHeight;
    if (timestamp) {
      cursorY += timestampGap + timestampFontSize;
    }

    if (i + 1 < messages.length) {
      const gap = isLastInRun
        ? bubbleGap
        : Math.round(bubbleGap * theme.sameSenderGapFactor);
      cursorY += gap;
    }
  }

  return {
    style,
    canvasWidth,
    totalHeight: cursorY + paddingY,
    bubbles,
  };
}

export type PanelSplitOrientation = "horizontal" | "vertical";

export interface PanelSplitOptions {
  minRatio?: number;
  maxRatio?: number;
  minFirstPx?: number;
  minSecondPx?: number;
  dividerSize?: number;
  defaultRatio?: number;
}

export interface PanelSplitResult {
  orientation: PanelSplitOrientation;
  ratio: number;
  firstSize: number;
  secondSize: number;
  dividerPosition: number;
  clamped: boolean;
}

/**
 * Pure panel divider resize math for horizontal (left/right) and vertical
 * (top/bottom) splits. Enforces min/max ratio bounds and optional minimum
 * pixel sizes for either pane.
 */
export function resizePanelSplit(
  orientation: PanelSplitOrientation,
  containerSize: number,
  pointerPos: number,
  options: PanelSplitOptions = {}
): PanelSplitResult {
  const dividerSize = Math.max(0, options.dividerSize ?? 0);
  const defaultRatio = clampNumber(options.defaultRatio ?? 0.5, 0, 1);

  if (!Number.isFinite(containerSize) || containerSize <= 0) {
    return {
      orientation,
      ratio: defaultRatio,
      firstSize: 0,
      secondSize: 0,
      dividerPosition: 0,
      clamped: true,
    };
  }

  const usableSize = Math.max(0, containerSize - dividerSize);
  const rawMinRatio = clampNumber(options.minRatio ?? 0.15, 0, 1);
  const rawMaxRatio = clampNumber(options.maxRatio ?? 0.85, 0, 1);
  let minRatio = Math.min(rawMinRatio, rawMaxRatio);
  let maxRatio = Math.max(rawMinRatio, rawMaxRatio);

  if (usableSize > 0) {
    const minFirstPx = Math.max(0, options.minFirstPx ?? 0);
    const minSecondPx = Math.max(0, options.minSecondPx ?? 0);
    const minFromPx = minFirstPx / usableSize;
    const maxFromPx = 1 - minSecondPx / usableSize;
    minRatio = Math.max(minRatio, minFromPx);
    maxRatio = Math.min(maxRatio, maxFromPx);
    if (minRatio > maxRatio) {
      const mid = clampNumber((minRatio + maxRatio) / 2, 0, 1);
      minRatio = mid;
      maxRatio = mid;
    }
  }

  const rawRatio =
    usableSize > 0 && Number.isFinite(pointerPos)
      ? (pointerPos - dividerSize / 2) / usableSize
      : defaultRatio;

  const ratio = clampNumber(rawRatio, minRatio, maxRatio);
  const clamped = Math.abs(ratio - rawRatio) > 1e-9;

  const firstSize = Math.round(usableSize * ratio);
  const secondSize = Math.max(0, usableSize - firstSize);

  return {
    orientation,
    ratio,
    firstSize,
    secondSize,
    dividerPosition: firstSize,
    clamped,
  };
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BeforeAfterSplitOptions {
  orientation?: "vertical" | "horizontal";
  minRatio?: number;
  maxRatio?: number;
}

export interface BeforeAfterSplitResult {
  orientation: "vertical" | "horizontal";
  ratio: number;
  beforeClip: NormalizedRect;
  afterClip: NormalizedRect;
  beforeRect: NormalizedRect;
  afterRect: NormalizedRect;
  handle: {
    x: number;
    y: number;
    normalizedX: number;
    normalizedY: number;
  };
  divider: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
}

/**
 * Computes normalized [0..1] and pixel-space clip rects plus divider/handle
 * coordinates for a before/after comparison slider.
 */
export function computeBeforeAfterSplit(
  ratio: number,
  width: number,
  height: number,
  options: BeforeAfterSplitOptions = {}
): BeforeAfterSplitResult {
  const orientation = options.orientation ?? "vertical";
  const rawMin = clampNumber(options.minRatio ?? 0, 0, 1);
  const rawMax = clampNumber(options.maxRatio ?? 1, 0, 1);
  const minRatio = Math.min(rawMin, rawMax);
  const maxRatio = Math.max(rawMin, rawMax);
  const clampedRatio = Number.isFinite(ratio)
    ? clampNumber(ratio, minRatio, maxRatio)
    : clampNumber(0.5, minRatio, maxRatio);

  const safeW = Number.isFinite(width) && width > 0 ? width : 0;
  const safeH = Number.isFinite(height) && height > 0 ? height : 0;

  if (orientation === "horizontal") {
    const splitY = safeH * clampedRatio;
    return {
      orientation,
      ratio: clampedRatio,
      beforeClip: { x: 0, y: 0, w: 1, h: clampedRatio },
      afterClip: { x: 0, y: clampedRatio, w: 1, h: 1 - clampedRatio },
      beforeRect: { x: 0, y: 0, w: safeW, h: splitY },
      afterRect: { x: 0, y: splitY, w: safeW, h: safeH - splitY },
      handle: {
        x: safeW * 0.5,
        y: splitY,
        normalizedX: 0.5,
        normalizedY: clampedRatio,
      },
      divider: { x1: 0, y1: splitY, x2: safeW, y2: splitY },
    };
  }

  const splitX = safeW * clampedRatio;
  return {
    orientation,
    ratio: clampedRatio,
    beforeClip: { x: 0, y: 0, w: clampedRatio, h: 1 },
    afterClip: { x: clampedRatio, y: 0, w: 1 - clampedRatio, h: 1 },
    beforeRect: { x: 0, y: 0, w: splitX, h: safeH },
    afterRect: { x: splitX, y: 0, w: safeW - splitX, h: safeH },
    handle: {
      x: splitX,
      y: safeH * 0.5,
      normalizedX: clampedRatio,
      normalizedY: 0.5,
    },
    divider: { x1: splitX, y1: 0, x2: splitX, y2: safeH },
  };
}

export type RgbaColor = readonly [number, number, number, number];

export interface FloodFillOptions {
  tolerance?: number;
  maxPixels?: number;
  connectivity?: 4 | 8;
}

export interface FloodFillBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FloodFillResult {
  pixels: Uint8ClampedArray;
  filledCount: number;
  visitedCount: number;
  aborted: boolean;
  bounds: FloodFillBounds | null;
}

const DEFAULT_MAX_FLOOD_PIXELS = 500_000;

function matchesWithinTolerance(
  data: Uint8ClampedArray,
  idx: number,
  targetR: number,
  targetG: number,
  targetB: number,
  targetA: number,
  tolerance: number
): boolean {
  const dr = Math.abs(data[idx] - targetR);
  if (dr > tolerance) return false;
  const dg = Math.abs(data[idx + 1] - targetG);
  if (dg > tolerance) return false;
  const db = Math.abs(data[idx + 2] - targetB);
  if (db > tolerance) return false;
  const da = Math.abs(data[idx + 3] - targetA);
  return da <= tolerance;
}

/**
 * Pure, iterative RGBA flood-fill bucket algorithm.
 * - Never mutates the input buffer.
 * - Supports per-channel tolerance [0..255] and 4- or 8-connectivity.
 * - Enforces a `maxPixels` visit guard to prevent hangs on huge images.
 */
export function floodFillRgba(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillColor: RgbaColor,
  options: FloodFillOptions = {}
): FloodFillResult {
  const out = new Uint8ClampedArray(pixels);
  const w = Math.floor(width);
  const h = Math.floor(height);
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(startX) ||
    !Number.isFinite(startY) ||
    w <= 0 ||
    h <= 0 ||
    pixels.length < w * h * 4 ||
    sx < 0 ||
    sx >= w ||
    sy < 0 ||
    sy >= h
  ) {
    return {
      pixels: out,
      filledCount: 0,
      visitedCount: 0,
      aborted: false,
      bounds: null,
    };
  }

  const tolerance = clampNumber(options.tolerance ?? 0, 0, 255);
  const maxPixels =
    Number.isFinite(options.maxPixels) && (options.maxPixels ?? 0) >= 0
      ? Math.floor(options.maxPixels!)
      : DEFAULT_MAX_FLOOD_PIXELS;
  const connectivity = options.connectivity === 8 ? 8 : 4;

  const fillR = clampNumber(Math.round(fillColor[0]), 0, 255);
  const fillG = clampNumber(Math.round(fillColor[1]), 0, 255);
  const fillB = clampNumber(Math.round(fillColor[2]), 0, 255);
  const fillA = clampNumber(Math.round(fillColor[3]), 0, 255);

  const startIdx = (sy * w + sx) * 4;
  const targetR = pixels[startIdx];
  const targetG = pixels[startIdx + 1];
  const targetB = pixels[startIdx + 2];
  const targetA = pixels[startIdx + 3];

  if (maxPixels === 0) {
    return {
      pixels: out,
      filledCount: 0,
      visitedCount: 0,
      aborted: true,
      bounds: null,
    };
  }

  if (
    targetR === fillR &&
    targetG === fillG &&
    targetB === fillB &&
    targetA === fillA &&
    tolerance === 0
  ) {
    return {
      pixels: out,
      filledCount: 0,
      visitedCount: 1,
      aborted: false,
      bounds: null,
    };
  }

  const visited = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  visited[sy * w + sx] = 1;

  let visitedCount = 0;
  let filledCount = 0;
  let aborted = false;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  const dirs =
    connectivity === 8
      ? [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];

  while (stack.length > 0) {
    if (visitedCount >= maxPixels) {
      aborted = true;
      break;
    }

    const pos = stack.pop()!;
    visitedCount += 1;

    const pxIdx = pos * 4;
    if (
      !matchesWithinTolerance(
        pixels,
        pxIdx,
        targetR,
        targetG,
        targetB,
        targetA,
        tolerance
      )
    ) {
      continue;
    }

    out[pxIdx] = fillR;
    out[pxIdx + 1] = fillG;
    out[pxIdx + 2] = fillB;
    out[pxIdx + 3] = fillA;
    filledCount += 1;

    const x = pos % w;
    const y = (pos - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    for (let d = 0; d < dirs.length; d += 1) {
      const nx = x + dirs[d][0];
      const ny = y + dirs[d][1];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const nPos = ny * w + nx;
      if (visited[nPos] === 1) continue;
      visited[nPos] = 1;
      stack.push(nPos);
    }
  }

  return {
    pixels: out,
    filledCount,
    visitedCount,
    aborted,
    bounds:
      filledCount > 0
        ? {
            x: minX,
            y: minY,
            w: maxX - minX + 1,
            h: maxY - minY + 1,
          }
        : null,
  };
}
