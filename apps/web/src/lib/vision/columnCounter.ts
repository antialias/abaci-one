/**
 * The column counter c1 (Gitea #68), as the phone runs it: counts a Studio abacus's columns from
 * its four corners. A port of the counter's nets.py (straighten, decode, peaks) and of the rule
 * its scoring chose (score.py, RULE=both TAU=0.95 THR=0.5), in
 * ~/abaci-vision-data/derived/studio2/counter/.
 *
 * Input: the frame straightened from the corners (top-left, top-right, bottom-right, bottom-left,
 * heaven on top: the marker-centre quad) onto a 96 × 384 canvas, BGR 0-255. The quad's width
 * spans the middle of the canvas with 20 mm (estimated) of margin each side and 12 mm above and
 * below, so the frame's outer edges show. The mm scale across comes from the corners' estimated
 * true shape (Zhang & He, the principal point at the picture's centre). A big abacus is shrunk
 * first (OpenCV's INTER_AREA) so it doesn't alias. Bilinear, black outside the picture.
 *
 * Output: 192 slot-heatmap logits, then 20 count logits (counts 3 to 21, then "can't count").
 * A count is given only when the count head is at least 95 % sure of it AND the heatmap has
 * exactly that many peaks at or above 0.5; otherwise "not sure", and the laptop's setting stands.
 */

import type { QuadCorners } from '@/types/vision'
import { type Pixels, resizeAreaWindow, toByte, toInt, warpLinear } from './cvPort'
import { apply3, type Mat3, mul3, perspective, type Quad, type Vec2 } from './frameFinder'
import { MAX_COLUMNS, MIN_COLUMNS } from './frameColumns'
import { QUAD_DEPTH_MM, quadOf } from './slotCut'

export const COUNTER_W = 384
export const COUNTER_H = 96
export const HEATMAP_BINS = COUNTER_W / 2
/** Counts 3..21, then "can't count" */
export const COUNT_CLASSES = MAX_COLUMNS - MIN_COLUMNS + 2
const CANT_COUNT = COUNT_CLASSES - 1
export const COUNTER_OUTPUTS = HEATMAP_BINS + COUNT_CLASSES
/** The count head must be at least this sure */
export const MIN_COUNT_P = 0.95
/** A heatmap peak counts at or above this */
export const PEAK_THRESHOLD = 0.5
const MARGIN_X_MM = 20
const MARGIN_Y_MM = 12

const UNIT: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

type V3 = [number, number, number]
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const f32 = Math.fround
const norm32 = (a: Vec2, b: Vec2) => f32(Math.hypot(f32(a[0] - b[0]), f32(a[1] - b[1])))

/**
 * Width / depth of the rectangle seen as quad q in a w × h picture (Zhang & He, principal point
 * at the picture's centre, the focal length solved from the corners); the picture-space ratio
 * when the focal length can't be solved.
 */
export function trueShape(q: Quad, w: number, h: number): number {
  const [tl, tr, br, bl] = q.map(([x, y]) => [x, y, 1] as V3)
  const [m1, m2, m3, m4] = [tl, tr, bl, br]
  const u0 = w / 2
  const v0 = h / 2
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3)
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2)
  const n2 = m2.map((v, i) => k2 * v - m1[i]) as V3
  const n3 = m3.map((v, i) => k3 * v - m1[i]) as V3
  const den = n2[2] * n3[2]
  if (Math.abs(den) > 1e-9) {
    const f2 =
      -(
        n2[0] * n3[0] -
        (n2[0] * n3[2] + n2[2] * n3[0]) * u0 +
        den * u0 ** 2 +
        (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + den * v0 ** 2)
      ) / den
    if (f2 > 0) {
      // B = A⁻ᵀ A⁻¹ for A = [[f, 0, u0], [0, f, v0], [0, 0, 1]]
      const f = Math.sqrt(f2)
      const quadForm = (n: V3) => {
        const a = (n[0] - u0 * n[2]) / f
        const b = (n[1] - v0 * n[2]) / f
        return a * a + b * b + n[2] * n[2]
      }
      const a = Math.sqrt(quadForm(n2) / quadForm(n3))
      if (Number.isFinite(a) && a > 0) return a
    }
  }
  const across = f32(norm32(q[1], q[0]) + norm32(q[2], q[3]))
  const down = f32(norm32(q[3], q[0]) + norm32(q[2], q[1]))
  return f32(across / Math.max(down, 1e-3))
}

/** The abacus's estimated width (between the corner points), mm */
export function estWidthMm(q: Quad, w: number, h: number): number {
  return Math.min(330, Math.max(35, trueShape(q, w, h) * QUAD_DEPTH_MM))
}

/** Counter canvas px -> picture px */
export function counterCanvasMap(q: Quad, wmm: number): Mat3 {
  const mu = MARGIN_X_MM / wmm
  const mv = MARGIN_Y_MM / QUAD_DEPTH_MM
  const S = [
    (1 + 2 * mu) / COUNTER_W,
    0,
    -mu + (0.5 * (1 + 2 * mu)) / COUNTER_W,
    0,
    (1 + 2 * mv) / COUNTER_H,
    -mv + (0.5 * (1 + 2 * mv)) / COUNTER_H,
    0,
    0,
    1,
  ]
  return mul3(perspective(UNIT, q), S)
}

/**
 * The counter's input from a picture (RGBA, or 3 channels with `bgr` naming them): CH × CW × 3,
 * BGR, 0-255. `bgr` gives the picture's blue, green and red channels (RGBA: 2, 1, 0).
 */
export function straightenForCounter(
  picture: Pixels,
  corners: QuadCorners,
  bgr: readonly [number, number, number] = [2, 1, 0]
): Float32Array {
  const q = quadOf(corners)
  const wmm = estWidthMm(q, picture.width, picture.height)
  const span = COUNTER_W / (1 + (2 * MARGIN_X_MM) / wmm)
  const wpx = f32(f32(norm32(q[1], q[0]) + norm32(q[2], q[3])) / 2)
  const out = new Float32Array(COUNTER_H * COUNTER_W * 3)
  const target = { data: out, channels: 3, take: bgr }
  const map = counterCanvasMap(q, wmm)
  if (!(wpx > 1.5 * span)) {
    warpLinear(picture, map, COUNTER_W, COUNTER_H, 'constant', target)
    return out
  }
  // A big abacus: shrink the picture by k first (cv2.resize with fx = fy = k, INTER_AREA), only
  // where the warp will look
  // float32, as NumPy 2 computes it (a Python float meeting np.float32 wpx)
  const k = f32(f32(1.5 * span) / wpx)
  // OpenCV's dsize from fx: saturate_cast<int>, nearest, halves to even
  const sw = toInt(picture.width * k)
  const sh = toInt(picture.height * k)
  const M = mul3([k, 0, 0, 0, k, 0, 0, 0, 1], map)
  const win = sampledWindow(M, sw, sh)
  // Nothing of the picture in view: all black
  if (win.x1 <= win.x0 || win.y1 <= win.y0) return out
  const small = resizeAreaWindow(picture, sw, sh, 1 / k, 1 / k, win)
  const bytes = new Uint8Array(small.length)
  for (let i = 0; i < small.length; i++) bytes[i] = toByte(small[i])
  const shift: Mat3 = [1, 0, -win.x0, 0, 1, -win.y0, 0, 0, 1]
  warpLinear(
    { width: win.x1 - win.x0, height: win.y1 - win.y0, channels: picture.channels, data: bytes },
    mul3(shift, M),
    COUNTER_W,
    COUNTER_H,
    'constant',
    target
  )
  return out
}

/**
 * The pixels of a sw × sh picture that the warp through M (canvas px -> picture px) can read:
 * the box around the canvas's corners, two pixels wider, inside the picture. Its outside is
 * outside the picture or never read, so a warp of the box alone is the warp of the whole.
 * The whole picture when a corner maps to infinity or behind the camera.
 */
function sampledWindow(M: Mat3, sw: number, sh: number) {
  const pts: Vec2[] = [
    [0, 0],
    [COUNTER_W - 1, 0],
    [COUNTER_W - 1, COUNTER_H - 1],
    [0, COUNTER_H - 1],
  ]
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pts) {
    const w = M[6] * p[0] + M[7] * p[1] + M[8]
    if (!(w > 0)) return { x0: 0, y0: 0, x1: sw, y1: sh }
    const [x, y] = apply3(M, p)
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return {
    x0: Math.max(0, Math.floor(x0) - 2),
    y0: Math.max(0, Math.floor(y0) - 2),
    x1: Math.min(sw, Math.ceil(x1) + 3),
    y1: Math.min(sh, Math.ceil(y1) + 3),
  }
}

/** The heatmap as probabilities and the counts' probabilities, from the network's output */
export function decodeCounter(out: ArrayLike<number>): { heat: Float64Array; p: Float64Array } {
  const heat = new Float64Array(HEATMAP_BINS)
  for (let i = 0; i < HEATMAP_BINS; i++) heat[i] = 1 / (1 + Math.exp(-out[i]))
  let top = -Infinity
  for (let i = 0; i < COUNT_CLASSES; i++) top = Math.max(top, out[HEATMAP_BINS + i])
  const p = new Float64Array(COUNT_CLASSES)
  let s = 0
  for (let i = 0; i < COUNT_CLASSES; i++) {
    p[i] = Math.exp(out[HEATMAP_BINS + i] - top)
    s += p[i]
  }
  for (let i = 0; i < COUNT_CLASSES; i++) p[i] /= s
  return { heat, p }
}

/** Counter-canvas x of the heatmap's local maxima at or above `thr`, refined by a parabola through 3 bins */
export function heatPeaks(h: ArrayLike<number>, thr = PEAK_THRESHOLD): number[] {
  const out: number[] = []
  for (let i = 0; i < HEATMAP_BINS; i++) {
    const v = h[i]
    if (v < thr || (i > 0 && h[i - 1] > v) || (i < HEATMAP_BINS - 1 && h[i + 1] >= v)) continue
    let d = 0
    if (i > 0 && i < HEATMAP_BINS - 1) {
      const den = h[i - 1] - 2 * v + h[i + 1]
      if (den < 0) d = Math.min(0.5, Math.max(-0.5, (0.5 * (h[i - 1] - h[i + 1])) / den))
    }
    out.push((i + d) * 2 + 0.5)
  }
  return out
}

export interface CountReading {
  /** The count, or null: not sure (the laptop's setting stands) */
  count: number | null
  /** The count head's top choice (a count, or null for "can't count") and how sure it is */
  top: number | null
  p: number
  /** Heatmap peaks at or above PEAK_THRESHOLD */
  peaks: number
}

/** The accept rule: the count head at least MIN_COUNT_P sure, and exactly that many heatmap peaks */
export function readCount(out: ArrayLike<number>): CountReading {
  const { heat, p } = decodeCounter(out)
  let a = 0
  for (let i = 1; i < COUNT_CLASSES; i++) if (p[i] > p[a]) a = i
  const peaks = heatPeaks(heat).length
  const top = a === CANT_COUNT ? null : a + MIN_COLUMNS
  const sure = top !== null && p[a] >= MIN_COUNT_P ? top : null
  return { count: sure !== null && sure === peaks ? sure : null, top, p: p[a], peaks }
}

/** The network, run by the caller: one CH × CW × 3 input -> COUNTER_OUTPUTS numbers */
export type ColumnCounterNet = (input: Float32Array) => Promise<ArrayLike<number>>

/** Count the columns of the abacus at these corners in one picture */
export async function countColumns(
  picture: Pixels,
  corners: QuadCorners,
  net: ColumnCounterNet
): Promise<CountReading> {
  return readCount(await net(straightenForCounter(picture, corners)))
}
