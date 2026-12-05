/**
 * The phone's two cuts of a frame, in plain TypeScript (no DOM, no OpenCV.js), so they run in the
 * page or in a worker:
 *
 * - the slot canvas (Gitea #68, slotCut.ts) when the columns are counted: OpenCV's
 *   warpPerspective with INTER_LINEAR | WARP_INVERSE_MAP and BORDER_REPLICATE through
 *   slotCanvasMap (warpSlotCanvas);
 * - the plain 300 × 400 cut at the corners otherwise: OpenCV's getPerspectiveTransform from the
 *   corners onto the output's rectangle, then warpPerspective with INTER_LINEAR and
 *   BORDER_CONSTANT (black, transparent), as rectifyQuadrilateral did with OpenCV.js.
 *
 * Both are cvPort's warpLinear, OpenCV's bilinear warp to the byte at float coordinates.
 */

import type { QuadCorners } from '@/types/vision'
import { type Pixels, warpLinear } from './cvPort'
import { perspective } from './frameFinder'
import { quadOf, warpSlotCanvas } from './slotCut'

/** An RGBA picture (an ImageData's fields) */
export interface RgbaPicture {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

/** The plain cut's size: the abacus is 4 units high by 3 wide */
export const CUT_WIDTH = 300
export const CUT_HEIGHT = 400

/** The slot canvas for n columns at these corners, RGBA, opaque */
export function cutSlotCanvas(pixels: Pixels, corners: QuadCorners, n: number): RgbaPicture {
  const { width, height, data } = warpSlotCanvas({ ...pixels, channels: 4 }, corners, n)
  return { width, height, data }
}

/**
 * The plain cut at these corners (top-left, top-right, bottom-right, bottom-left onto the output's
 * corners), RGBA. Outside the frame it is black and transparent, as OpenCV's constant border.
 */
export function cutQuad(
  pixels: Pixels,
  corners: QuadCorners,
  width = CUT_WIDTH,
  height = CUT_HEIGHT
): RgbaPicture {
  // Output px -> frame px: OpenCV inverts the corners -> output map; this is that inverse
  const m = perspective(
    [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ],
    quadOf(corners)
  )
  const data = new Uint8ClampedArray(width * height * 4)
  warpLinear(pixels, m, width, height, 'constant', { data, channels: 4, take: [0, 1, 2, 3] })
  return { width, height, data }
}
