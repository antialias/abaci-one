import type { CalibrationGrid, QuadCorners } from '@/types/vision'
import { slotDividers } from './slotCut'

/**
 * The grid the phone's camera page draws over its video.
 *
 * The column count is the one the phone counted from the picture (Gitea #68),
 * and then the dividers sit halfway between the Studio abacus's slots
 * (`onSlots`); or the laptop's setting, split evenly. With neither the grid has
 * no dividers, so just the outline and corners are drawn; its columnCount is
 * then 0, meaning unknown. This grid is only drawn: nothing cuts or reads
 * columns with it.
 */
export function buildPhoneGrid(
  corners: QuadCorners,
  columnCount: number | null,
  onSlots = false
): CalibrationGrid {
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
    columnDividers:
      onSlots && cols > 0
        ? slotDividers(cols)
        : Array.from({ length: Math.max(0, cols - 1) }, (_, i) => (i + 1) / cols),
    rotation: 0,
  }
}
