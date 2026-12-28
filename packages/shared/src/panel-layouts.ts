export type PanelLayoutId =
  | "two-panel-vertical"
  | "two-panel-horizontal"
  | "three-strip"
  | "four-grid"
  | "six-grid";

export const PANEL_BORDER_STYLES = [
  "none",
  "solid",
  "rounded",
  "torn",
] as const;

export type PanelBorderStyle = (typeof PANEL_BORDER_STYLES)[number];

export interface PanelRect {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface GridSpec {
  readonly rows: number;
  readonly cols: number;
}

const LAYOUT_GRIDS: Record<PanelLayoutId, GridSpec> = {
  "two-panel-vertical": { rows: 2, cols: 1 },
  "two-panel-horizontal": { rows: 1, cols: 2 },
  "three-strip": { rows: 1, cols: 3 },
  "four-grid": { rows: 2, cols: 2 },
  "six-grid": { rows: 2, cols: 3 },
};

/**
 * Computes exact, non-overlapping panel rectangles fitting inside
 * `(0, 0, width, height)` with the given inter-panel gutter (`gapPx`).
 */
export function computePanelRects(
  layoutId: PanelLayoutId,
  width: number,
  height: number,
  gapPx = 12
): PanelRect[] {
  if (!Number.isFinite(width) || width <= 0) {
    throw new RangeError(`Panel layout width must be a positive finite number, got ${width}`);
  }
  if (!Number.isFinite(height) || height <= 0) {
    throw new RangeError(`Panel layout height must be a positive finite number, got ${height}`);
  }
  if (!Number.isFinite(gapPx) || gapPx < 0) {
    throw new RangeError(`Panel layout gapPx must be a non-negative finite number, got ${gapPx}`);
  }

  const grid = LAYOUT_GRIDS[layoutId];
  const totalGapX = gapPx * (grid.cols - 1);
  const totalGapY = gapPx * (grid.rows - 1);

  if (totalGapX >= width) {
    throw new RangeError(
      `Horizontal gaps (${totalGapX}px) must be smaller than width (${width}px) for layout "${layoutId}"`
    );
  }
  if (totalGapY >= height) {
    throw new RangeError(
      `Vertical gaps (${totalGapY}px) must be smaller than height (${height}px) for layout "${layoutId}"`
    );
  }

  const cellWidth = (width - totalGapX) / grid.cols;
  const cellHeight = (height - totalGapY) / grid.rows;

  const rects: PanelRect[] = [];
  let index = 0;

  for (let row = 0; row < grid.rows; row += 1) {
    const y = row * (cellHeight + gapPx);
    const panelHeight = row === grid.rows - 1 ? height - y : cellHeight;

    for (let col = 0; col < grid.cols; col += 1) {
      const x = col * (cellWidth + gapPx);
      const panelWidth = col === grid.cols - 1 ? width - x : cellWidth;

      rects.push({
        index,
        x,
        y,
        width: panelWidth,
        height: panelHeight,
      });
      index += 1;
    }
  }

  return rects;
}
