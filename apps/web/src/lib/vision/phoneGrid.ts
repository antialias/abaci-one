import type { CalibrationGrid, QuadCorners } from '@/types/vision'

/**
 * The grid the phone's camera page draws over its video.
 *
 * Only the laptop knows how many columns the abacus has. Until it has sent a
 * count the grid has no dividers, so just the outline and corners are drawn;
 * its columnCount is then 0, meaning unknown. This grid is only drawn: nothing
 * cuts or reads columns with it.
 */
export function buildPhoneGrid(corners: QuadCorners, columnCount: number | null): CalibrationGrid {
  const cols = columnCount ?? 0
  const left = Math.min(corners.topLeft.x, corners.bottomLeft.x)
  const top = Math.min(corners.topLeft.y, corners.topRight.y)
  return {
    roi: {
      x: left,
      y: top,
      width: Math.max(corners.topRight.x, corners.bottomRight.x) - left,
      height: Math.max(corners.bottomLeft.y, corners.bottomRight.y) - top,
    },
    corners,
    columnCount: cols,
    columnDividers: Array.from({ length: Math.max(0, cols - 1) }, (_, i) => (i + 1) / cols),
    rotation: 0,
  }
}
