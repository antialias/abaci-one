/**
 * The marker-free Studio frame finder, as the phone runs it (Gitea #60, #62).
 *
 * Two small networks find the abacus's four corners without printed markers. `find` sees the whole
 * picture shrunk to 192 × 320 and gives one map per corner plus an "abacus here" score. `refine`
 * sees a 64 × 64 close-up of each corner, cut through the current corners, and moves it; it runs
 * twice. The corners are where the four markers' centres would be (marker ids 0-3 = top-left,
 * top-right, bottom-right, bottom-left, heaven on top), so they feed the marker path's
 * straightening as they are.
 *
 * Every step mirrors the Python that trained and scored the networks (the finder's nets.py and
 * score.py): pictures in BGR order, OpenCV's area shrinking and its bilinear warp (as OpenCV 5
 * does them: float coordinates and weights, bytes rounded half to even). The networks are passed in, so the same code runs in the browser
 * (TensorFlow.js, frameFinderNets.ts) and in a Node check against the Python.
 */

import type { QuadCorners } from '@/types/vision'

/** The picture the networks were trained on: upright, 9:16, 720 × 1280. */
export const PICTURE_W = 720
export const PICTURE_H = 1280
export const CANVAS_W = 192
export const CANVAS_H = 320
const STRIDE = 4
const MAP_W = CANVAS_W / STRIDE // 48
const MAP_H = CANVAS_H / STRIDE // 80
/** The find network's output: four corner maps, then the "abacus here" logit. */
export const FIND_OUTPUTS = MAP_H * MAP_W * 4 + 1
const SCALE = CANVAS_H / PICTURE_H // 0.25
const PAD = (CANVAS_W - PICTURE_W * SCALE) / 2 // 6 px each side
/** A corner close-up: PATCH × PATCH px over ±SPAN of the abacus's depth. */
export const PATCH = 64
const SPAN = 0.3
/** The close-up network's map: GRID × GRID cells, cell centres at 2k + 0.5 px. */
export const GRID = 32
const REFINE_ROUNDS = 2

export type Vec2 = [number, number]
/** Corners in the order top-left, top-right, bottom-right, bottom-left (heaven on top). */
export type Quad = [Vec2, Vec2, Vec2, Vec2]
/** A 3 × 3 matrix, row by row. */
export type Mat3 = number[]

/** Four bytes a pixel, red first (canvas ImageData). */
export interface RgbaImage {
  width: number
  height: number
  data: ArrayLike<number>
}

/** Three bytes a pixel, blue first: OpenCV's order, which the networks were trained on. */
export interface BgrImage {
  width: number
  height: number
  data: Uint8Array
}

/** The two networks, run by the caller. */
export interface FrameFinderNets {
  /** One 320 × 192 × 3 canvas (BGR, 0-255) -> FIND_OUTPUTS numbers. */
  find(canvas: Float32Array): Promise<ArrayLike<number>>
  /** `count` close-ups of PATCH × PATCH × 3 (BGR, 0-255) -> count × GRID² probabilities. */
  refine(patches: Float32Array, count: number): Promise<ArrayLike<number>>
}

export interface FoundFrame {
  /** After the close-ups, in the frame's own pixels. */
  corners: QuadCorners
  /** The find network's own corners, before the close-ups. */
  first: QuadCorners
  /** How sure it is that an abacus is in view, 0-1; the model's threshold decides. */
  here: number
}

// ------------------------------------------------------------------ the picture

interface Taps {
  index: Int32Array
  weight: Float32Array
  /** Taps of output n are index/weight[start[n] .. start[n + 1]). */
  start: Int32Array
}

/** OpenCV's saturate_cast to a byte: nearest, halves to even (its cvRound is rint). */
export function toByte(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 255) return 255
  return toInt(v)
}

/** Area weights along one axis: each output pixel averages the source span it covers. */
function areaTaps(src: number, dst: number): Taps {
  const s = src / dst
  const index: number[] = []
  const weight: number[] = []
  const start = new Int32Array(dst + 1)
  for (let d = 0; d < dst; d++) {
    start[d] = index.length
    const a = d * s
    const b = (d + 1) * s
    for (let k = Math.floor(a); k < Math.min(Math.ceil(b), src); k++) {
      const overlap = Math.min(b, k + 1) - Math.max(a, k)
      if (overlap > 1e-9) {
        index.push(k)
        weight.push(overlap / s)
      }
    }
  }
  start[dst] = index.length
  return { index: Int32Array.from(index), weight: Float32Array.from(weight), start }
}

/**
 * Where OpenCV's INTER_AREA enlarges, it blends two neighbours only at a source pixel's edge
 * (resize.cpp's area_mode coefficients), in fixed point: weights of 2048, rounded the way its SIMD
 * vertical pass rounds. Per output pixel: the two source pixels and their weights.
 */
function enlargeTaps(src: number, dst: number): Int32Array {
  const taps = new Int32Array(dst * 4)
  for (let d = 0; d < dst; d++) {
    let sx = Math.floor((d * src) / dst)
    let fx = Math.fround(d + 1 - (sx + 1) * (dst / src))
    fx = fx <= 0 ? 0 : fx - Math.floor(fx)
    if (sx >= src - 1) {
      sx = src - 1
      fx = 0
    }
    taps.set(
      [sx, Math.min(sx + 1, src - 1), toInt(Math.fround(1 - fx) * 2048), toInt(fx * 2048)],
      d * 4
    )
  }
  return taps
}

/** cvRound: nearest, halves to even. */
function toInt(v: number): number {
  const f = Math.floor(v)
  const d = v - f
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f
}

function enlarge(src: BgrImage, width: number, height: number): BgrImage {
  const tx = enlargeTaps(src.width, width)
  const ty = enlargeTaps(src.height, height)
  const rows = new Int32Array(src.height * width * 3)
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < width; x++) {
      const a = (y * src.width + tx[x * 4]) * 3
      const b = (y * src.width + tx[x * 4 + 1]) * 3
      const o = (y * width + x) * 3
      for (let c = 0; c < 3; c++) {
        rows[o + c] = src.data[a + c] * tx[x * 4 + 2] + src.data[b + c] * tx[x * 4 + 3]
      }
    }
  }
  const out = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    const a = ty[y * 4] * width * 3
    const b = ty[y * 4 + 1] * width * 3
    const wa = ty[y * 4 + 2]
    const wb = ty[y * 4 + 3]
    for (let k = 0; k < width * 3; k++) {
      // (wa·(D0 >> 4) >> 16) + (wb·(D1 >> 4) >> 16), then + 2 >> 2: 22 bits off in all
      const v =
        (Math.floor((wa * (rows[a + k] >> 4)) / 65536) +
          Math.floor((wb * (rows[b + k] >> 4)) / 65536) +
          2) >>
        2
      out[y * width * 3 + k] = v < 0 ? 0 : v > 255 ? 255 : v
    }
  }
  return { width, height, data: out }
}

/**
 * OpenCV's resize with INTER_AREA, rounded to bytes as OpenCV 5 does: coverage averaging when
 * shrinking both ways, its fixed-point edge blend otherwise (a frame below 720 x 1280).
 */
export function resizeArea(src: BgrImage, width: number, height: number): BgrImage {
  if (width > src.width || height > src.height) return enlarge(src, width, height)
  const tx = areaTaps(src.width, width)
  const ty = areaTaps(src.height, height)
  const rows = new Float32Array(src.height * width * 3)
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < width; x++) {
      let b = 0
      let g = 0
      let r = 0
      for (let t = tx.start[x]; t < tx.start[x + 1]; t++) {
        const s = (y * src.width + tx.index[t]) * 3
        const w = tx.weight[t]
        b += src.data[s] * w
        g += src.data[s + 1] * w
        r += src.data[s + 2] * w
      }
      const o = (y * width + x) * 3
      rows[o] = b
      rows[o + 1] = g
      rows[o + 2] = r
    }
  }
  const out = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let b = 0
      let g = 0
      let r = 0
      for (let t = ty.start[y]; t < ty.start[y + 1]; t++) {
        const s = (ty.index[t] * width + x) * 3
        const w = ty.weight[t]
        b += rows[s] * w
        g += rows[s + 1] * w
        r += rows[s + 2] * w
      }
      const o = (y * width + x) * 3
      out[o] = toByte(b)
      out[o + 1] = toByte(g)
      out[o + 2] = toByte(r)
    }
  }
  return { width, height, data: out }
}

/**
 * A camera frame as the networks' 720 × 1280 picture: a sideways frame is stood up (turned a
 * quarter clockwise), any other shape is padded with black to 9:16 (never cut, so no corner is
 * lost), then it is shrunk or grown to 720 × 1280. `toFrame` takes a picture point back.
 */
export function toPicture(frame: RgbaImage): { picture: BgrImage; toFrame: (p: Vec2) => Vec2 } {
  const w0 = frame.width
  const h0 = frame.height
  const turned = w0 > h0
  const w = turned ? h0 : w0
  const h = turned ? w0 : h0
  const [W, H] = w * 16 > h * 9 ? [w, Math.round((w * 16) / 9)] : [Math.round((h * 9) / 16), h]
  const px = Math.floor((W - w) / 2)
  const py = Math.floor((H - h) / 2)
  const padded = new Uint8Array(W * H * 3)
  const d = frame.data
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // turned a quarter clockwise: upright (x, y) shows the frame's (y, h0 - 1 - x)
      const s = turned ? ((h0 - 1 - x) * w0 + y) * 4 : (y * w0 + x) * 4
      const o = ((y + py) * W + x + px) * 3
      padded[o] = d[s + 2]
      padded[o + 1] = d[s + 1]
      padded[o + 2] = d[s]
    }
  }
  const upright = { width: W, height: H, data: padded }
  const picture =
    W === PICTURE_W && H === PICTURE_H ? upright : resizeArea(upright, PICTURE_W, PICTURE_H)
  const kx = W / PICTURE_W
  const ky = H / PICTURE_H
  const toFrame = ([x, y]: Vec2): Vec2 => {
    const u = x * kx - px
    const v = y * ky - py
    return turned ? [v, h0 - 1 - u] : [u, v]
  }
  return { picture, toFrame }
}

/** The find network's input: the picture shrunk to 180 × 320, centred on 192 × 320. */
export function toCanvas(picture: BgrImage): Float32Array {
  const zw = Math.round((CANVAS_H * picture.width) / picture.height)
  const z = resizeArea(picture, zw, CANVAS_H)
  const x0 = Math.floor((CANVAS_W - zw) / 2)
  const out = new Float32Array(CANVAS_H * CANVAS_W * 3)
  const cols = Math.min(zw, CANVAS_W - x0)
  for (let y = 0; y < CANVAS_H; y++) {
    for (let x = 0; x < cols; x++) {
      const s = (y * zw + x) * 3
      const o = (y * CANVAS_W + x + x0) * 3
      out[o] = z.data[s]
      out[o + 1] = z.data[s + 1]
      out[o + 2] = z.data[s + 2]
    }
  }
  return out
}

// ------------------------------------------------------------------ stage 1

/**
 * One find output -> corners on the canvas and P(abacus). Each map is a softmax over its cells,
 * read at its strongest cell, then averaged over the 5 × 5 cells around it, so a map torn between
 * two places gives one of them, not the point between.
 */
export function decodeFind(out: ArrayLike<number>): { quad: Quad; here: number } {
  const cells = MAP_H * MAP_W
  const quad: Vec2[] = []
  const p = new Float64Array(cells)
  for (let c = 0; c < 4; c++) {
    let best = 0
    for (let k = 1; k < cells; k++) if (out[k * 4 + c] > out[best * 4 + c]) best = k
    const top = out[best * 4 + c]
    for (let k = 0; k < cells; k++) p[k] = Math.exp(out[k * 4 + c] - top)
    const by = Math.floor(best / MAP_W)
    const bx = best % MAP_W
    let s = 0
    let sx = 0
    let sy = 0
    for (let y = Math.max(by - 2, 0); y < Math.min(by + 3, MAP_H); y++) {
      for (let x = Math.max(bx - 2, 0); x < Math.min(bx + 3, MAP_W); x++) {
        const w = p[y * MAP_W + x]
        s += w
        sx += x * w
        sy += y * w
      }
    }
    quad.push([(sx / s + 0.5) * STRIDE - 0.5, (sy / s + 0.5) * STRIDE - 0.5])
  }
  return { quad: quad as Quad, here: 1 / (1 + Math.exp(-out[cells * 4])) }
}

/** Canvas px -> picture px. */
export function fromCanvas([x, y]: Vec2): Vec2 {
  return [(x - PAD) / SCALE, y / SCALE]
}

// ------------------------------------------------------------------ stage 2

const UNIT: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const m: Mat3 = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      m.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c])
    }
  }
  return m
}

export function apply3(m: Mat3, [x, y]: Vec2): Vec2 {
  const w = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}

/** The homography taking `from` onto `to` (OpenCV's getPerspectiveTransform). */
export function perspective(from: Quad, to: Quad): Mat3 {
  const A: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i]
    const [X, Y] = to[i]
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X])
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y])
  }
  for (let c = 0; c < 8; c++) {
    let pivot = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[pivot][c])) pivot = r
    ;[A[c], A[pivot]] = [A[pivot], A[c]]
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]
    }
  }
  return [...A.map((row, i) => row[8] / A[i][i]), 1]
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1])

/**
 * Close-up px -> picture px for corner `i` of `q`. The corner itself is at the close-up's centre
 * when `q` is exact; the close-up is turned so the frame lies down and right of it, and measured
 * in units of the abacus's depth so every width looks alike.
 */
export function patchMap(q: Quad, i: number): Mat3 {
  const H = perspective(UNIT, q)
  const aspect = Math.min(
    8,
    Math.max(
      0.2,
      (dist(q[1], q[0]) + dist(q[2], q[3])) / Math.max(dist(q[3], q[0]) + dist(q[2], q[1]), 1e-3)
    )
  )
  const [u0, v0] = UNIT[i]
  const su = u0 === 0 ? 1 : -1
  const sv = v0 === 0 ? 1 : -1
  const k = (2 * SPAN) / (PATCH - 1)
  return mul3(H, [
    (su * k) / aspect,
    0,
    u0 - (su * SPAN) / aspect,
    0,
    sv * k,
    v0 - sv * SPAN,
    0,
    0,
    1,
  ])
}

/**
 * Cut the close-up through `m` (close-up px -> picture px) into `out` at `offset`: OpenCV's
 * warpPerspective with WARP_INVERSE_MAP, bilinear at float coordinates (OpenCV 5; OpenCV 4 snapped
 * them to a 1/32 px grid), black outside the picture, rounded to bytes half to even.
 */
export function cutPatch(picture: BgrImage, m: Mat3, out: Float32Array, offset: number): void {
  const { width, height, data } = picture
  for (let y = 0; y < PATCH; y++) {
    for (let x = 0; x < PATCH; x++) {
      const w = m[6] * x + m[7] * y + m[8]
      const fx = w ? (m[0] * x + m[1] * y + m[2]) / w : 0
      const fy = w ? (m[3] * x + m[4] * y + m[5]) / w : 0
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const ax = fx - x0
      const ay = fy - y0
      const o = offset + (y * PATCH + x) * 3
      for (let c = 0; c < 3; c++) {
        let v = 0
        for (let dy = 0; dy < 2; dy++) {
          const yy = y0 + dy
          if (yy < 0 || yy >= height) continue
          const wy = dy ? ay : 1 - ay
          for (let dx = 0; dx < 2; dx++) {
            const xx = x0 + dx
            if (xx < 0 || xx >= width) continue
            v += data[(yy * width + xx) * 3 + c] * wy * (dx ? ax : 1 - ax)
          }
        }
        out[o + c] = toByte(v)
      }
    }
  }
}

/** The mean place of one close-up's GRID² probabilities, in close-up px. */
export function softPlace(p: ArrayLike<number>, offset: number): Vec2 {
  let x = 0
  let y = 0
  for (let k = 0; k < GRID * GRID; k++) {
    const w = p[offset + k]
    x += w * ((k % GRID) * 2 + 0.5)
    y += w * (Math.floor(k / GRID) * 2 + 0.5)
  }
  return [x, y]
}

function area(q: Quad): number {
  let s = 0
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = q[i]
    const [x2, y2] = q[(i + 1) % 4]
    s += x1 * y2 - x2 * y1
  }
  return s / 2
}

/** Move each corner to where the close-up network puts it; twice. */
export async function refineQuad(
  picture: BgrImage,
  quad: Quad,
  run: FrameFinderNets['refine']
): Promise<Quad> {
  let q = quad
  for (let round = 0; round < REFINE_ROUNDS; round++) {
    if (!q.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) break
    if (Math.abs(area(q)) < 16) break
    const maps = [0, 1, 2, 3].map((i) => patchMap(q, i))
    const patches = new Float32Array(4 * PATCH * PATCH * 3)
    maps.forEach((m, i) => cutPatch(picture, m, patches, i * PATCH * PATCH * 3))
    const p = await run(patches, 4)
    q = maps.map((m, i) => apply3(m, softPlace(p, i * GRID * GRID))) as Quad
  }
  return q
}

function toCorners(q: Vec2[]): QuadCorners {
  const pt = ([x, y]: Vec2) => ({ x, y })
  return { topLeft: pt(q[0]), topRight: pt(q[1]), bottomRight: pt(q[2]), bottomLeft: pt(q[3]) }
}

/** Find the abacus's corners in one camera frame. */
export async function findFrame(frame: RgbaImage, nets: FrameFinderNets): Promise<FoundFrame> {
  const { picture, toFrame } = toPicture(frame)
  const { quad, here } = decodeFind(await nets.find(toCanvas(picture)))
  const first = quad.map(fromCanvas) as Quad
  const last = await refineQuad(picture, first, nets.refine)
  return { corners: toCorners(last.map(toFrame)), first: toCorners(first.map(toFrame)), here }
}
