/**
 * The slot cut (Gitea #68): one column picture per slot of a Studio abacus, centred on its slot,
 * the same size at every count from 3 to 21. A port of slotcut.py's `slot_columns` (the step 3-4
 * work in ~/abaci-vision-data/derived/studio2/slots/).
 *
 * The corners are the marker-centre quad, top-left, top-right, bottom-right, bottom-left, heaven
 * on top. At n columns that quad is W(n) = 22.5 + 13 (n - 1) mm wide and 86.5 mm deep, and slot k
 * is 11.25 + 13 k mm from its left line.
 *
 *  1. The phone straightens the quad onto the slot canvas: SX = 300 / 61.5 px/mm across and
 *     SY = 400 / 86.5 px/mm down (today's 4-column cut's scale), with a 1 mm pad all round, so
 *     the canvas grows with n (310 × 410 at 4 columns, 1388 × 410 at 21). Bilinear, the edge
 *     pixel repeated outside the frame (warpSlotCanvas, OpenCV's warpPerspective through
 *     slotCanvasMap in plain TypeScript). It sends the canvas as a JPEG at quality 0.8.
 *  2. The laptop cuts each slot's 72 × 384 px window (14.76 × 83.04 mm, today's 4-column column),
 *     left edge round((11.25 + 13 k + 1) · SX − 35.5), top edge 13, turns it grey
 *     (0.299 R + 0.587 G + 0.114 B, rounded) and shrinks it to 64 × 128 (OpenCV's INTER_AREA).
 *
 * At 4 columns this is today's column window moved onto the slots.
 */

import type { QuadCorners } from '@/types/vision'
import { type Pixels, resizeAreaWindow, toInt, warpLinear } from './cvPort'
import { type Mat3, mul3, perspective, type Quad } from './frameFinder'

export const SLOT_SX = 300 / 61.5
export const SLOT_SY = 400 / 86.5
/** The quad's depth at every count, mm */
export const QUAD_DEPTH_MM = 86.5
/** Canvas pad beyond the quad on every side, mm */
const PAD_MM = 1
/** The column window, px of the canvas (today's 4-column column: 288 / 4 by 392 − 8) */
export const SLOT_WINDOW_W = 72
export const SLOT_WINDOW_H = 384
/** The window's top edge, px of the canvas: round((8 / SY + PAD) · SY) */
export const SLOT_WINDOW_TOP = toInt((8 / SLOT_SY + PAD_MM) * SLOT_SY)
/** What the reader takes */
export const COLUMN_W = 64
export const COLUMN_H = 128

/** The quad's width at n columns, mm */
export function quadWidthMm(n: number): number {
  return 22.5 + 13 * (n - 1)
}

/** Slot k's centre from the quad's left line, mm */
export function slotCentreMm(k: number): number {
  return 11.25 + 13 * k
}

/** The slot canvas for n columns, px */
export function slotCanvasSize(n: number): { width: number; height: number } {
  return {
    width: Math.ceil((quadWidthMm(n) + 2 * PAD_MM) * SLOT_SX),
    height: Math.ceil((QUAD_DEPTH_MM + 2 * PAD_MM) * SLOT_SY),
  }
}

const f32 = Math.fround

/** The corners as a quad, at float32 (the Python's np.float32 corners) */
export function quadOf(c: QuadCorners): Quad {
  return [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].map((p) => [
    f32(p.x),
    f32(p.y),
  ]) as Quad
}

/** Canvas px -> picture px, for the corners at n columns */
export function slotCanvasMap(corners: QuadCorners, n: number): Mat3 {
  const W = quadWidthMm(n)
  const mmToPicture = perspective(
    [
      [0, 0],
      [W, 0],
      [W, QUAD_DEPTH_MM],
      [0, QUAD_DEPTH_MM],
    ],
    quadOf(corners)
  )
  return mul3(mmToPicture, [1 / SLOT_SX, 0, -PAD_MM, 0, 1 / SLOT_SY, -PAD_MM, 0, 0, 1])
}

/**
 * The slot canvas for n columns from a picture (RGBA, or any channel order with 3 channels): the
 * same channel order out, and for RGBA an opaque alpha.
 */
export function warpSlotCanvas(
  picture: Pixels,
  corners: QuadCorners,
  n: number
): { width: number; height: number; channels: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const { width, height } = slotCanvasSize(n)
  const channels = picture.channels === 4 ? 4 : 3
  const data = new Uint8ClampedArray(width * height * channels)
  warpLinear(picture, slotCanvasMap(corners, n), width, height, 'replicate', {
    data,
    channels,
    take: [0, 1, 2],
  })
  return { width, height, channels, data }
}

/** Slot k's window's left edge on the canvas, px */
export function slotWindowLeft(k: number): number {
  return toInt((slotCentreMm(k) + PAD_MM) * SLOT_SX - (SLOT_WINDOW_W - 1) / 2)
}

/**
 * The columns of a slot canvas for n columns, each 64 × 128 grey bytes, row by row. `rgb` names
 * the canvas's red, green and blue channels (an RGBA canvas: 0, 1, 2; OpenCV's BGR: 2, 1, 0).
 * Null when the canvas is not the slot canvas for n.
 */
export function cutSlotColumns(
  canvas: Pixels,
  n: number,
  rgb: readonly [number, number, number] = [0, 1, 2]
): Uint8Array[] | null {
  const size = slotCanvasSize(n)
  if (canvas.width !== size.width || canvas.height !== size.height) return null
  const { channels: cn, data } = canvas
  const [r, g, b] = rgb
  // float32 grey, as the Python computes it (numpy float32 arithmetic), rounded half to even
  const kr = f32(0.299)
  const kg = f32(0.587)
  const kb = f32(0.114)
  const scaleX = 1 / (COLUMN_W / SLOT_WINDOW_W)
  const scaleY = 1 / (COLUMN_H / SLOT_WINDOW_H)
  const grey = new Float32Array(SLOT_WINDOW_W * SLOT_WINDOW_H)
  const columns: Uint8Array[] = []
  for (let k = 0; k < n; k++) {
    const x0 = slotWindowLeft(k)
    for (let y = 0; y < SLOT_WINDOW_H; y++) {
      for (let x = 0; x < SLOT_WINDOW_W; x++) {
        const s = ((SLOT_WINDOW_TOP + y) * size.width + x0 + x) * cn
        grey[y * SLOT_WINDOW_W + x] = toInt(
          f32(f32(f32(kr * data[s + r]) + f32(kg * data[s + g])) + f32(kb * data[s + b]))
        )
      }
    }
    const small = resizeAreaWindow(
      { width: SLOT_WINDOW_W, height: SLOT_WINDOW_H, channels: 1, data: grey },
      COLUMN_W,
      COLUMN_H,
      scaleX,
      scaleY
    )
    // clipped, then cut to a byte (numpy's astype(uint8) truncates)
    const column = new Uint8Array(COLUMN_W * COLUMN_H)
    for (let i = 0; i < column.length; i++) column[i] = Math.min(255, Math.max(0, small[i]))
    columns.push(column)
  }
  return columns
}

/** Where the grid draws its lines between columns: halfway between slots, as shares of the quad's width */
export function slotDividers(n: number): number[] {
  return Array.from({ length: n - 1 }, (_, k) => (slotCentreMm(k) + 6.5) / quadWidthMm(n))
}
