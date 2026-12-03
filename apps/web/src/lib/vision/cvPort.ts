/**
 * The OpenCV steps the vision networks were trained through, in plain TypeScript (no DOM, no
 * OpenCV.js), so the phone, the laptop and a Node check compute the pixels the Python did.
 *
 * The Python is OpenCV 5 (float coordinates and weights in its warps). Where OpenCV sums in
 * float32 (INTER_AREA), the sums here are rounded to float32 at every step as well. Agreement is
 * measured picture by picture against the Python outside the repo (the pictures stay on the
 * laptop); the unit tests pin the pieces it rests on.
 */

/** A picture: `channels` numbers a pixel, row by row. */
export interface Pixels {
  width: number
  height: number
  channels: number
  data: ArrayLike<number>
}

/** An ImageData (or its like) as RGBA Pixels. Not a spread: ImageData's fields are getters. */
export function rgbaPixels(image: {
  width: number
  height: number
  data: ArrayLike<number>
}): Pixels {
  return { width: image.width, height: image.height, channels: 4, data: image.data }
}

/** cvRound: nearest, halves to even. */
export function toInt(v: number): number {
  const f = Math.floor(v)
  const d = v - f
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f
}

/** OpenCV's saturate_cast to a byte: nearest, halves to even (its cvRound is rint). */
export function toByte(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 255) return 255
  return toInt(v)
}

/** Where a warp writes: `channels` numbers a pixel from `offset`; channel c is source channel `take[c]`, the rest 255. */
export interface WarpTarget {
  data: { [index: number]: number; length: number }
  offset?: number
  channels: number
  take: readonly number[]
}

/**
 * OpenCV's warpPerspective with INTER_LINEAR | WARP_INVERSE_MAP: output pixel (x, y) is the
 * source at m · (x, y, 1), bilinear at float coordinates, rounded to bytes half to even. Outside
 * the source: black ('constant') or the nearest edge pixel ('replicate', each tap clamped).
 */
export function warpLinear(
  src: Pixels,
  m: ArrayLike<number>,
  width: number,
  height: number,
  border: 'constant' | 'replicate',
  target: WarpTarget
): void {
  const { width: sw, height: sh, channels: sc, data } = src
  const { data: out, channels: oc, take } = target
  const offset = target.offset ?? 0
  const replicate = border === 'replicate'
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const w = m[6] * x + m[7] * y + m[8]
      const fx = w ? (m[0] * x + m[1] * y + m[2]) / w : 0
      const fy = w ? (m[3] * x + m[4] * y + m[5]) / w : 0
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const ax = fx - x0
      const ay = fy - y0
      const o = offset + (y * width + x) * oc
      for (let c = 0; c < take.length; c++) {
        const sch = take[c]
        let v = 0
        for (let dy = 0; dy < 2; dy++) {
          let yy = y0 + dy
          if (yy < 0 || yy >= sh) {
            if (!replicate) continue
            yy = yy < 0 ? 0 : sh - 1
          }
          const wy = dy ? ay : 1 - ay
          for (let dx = 0; dx < 2; dx++) {
            let xx = x0 + dx
            if (xx < 0 || xx >= sw) {
              if (!replicate) continue
              xx = xx < 0 ? 0 : sw - 1
            }
            v += data[(yy * sw + xx) * sc + sch] * wy * (dx ? ax : 1 - ax)
          }
        }
        out[o + c] = toByte(v)
      }
      for (let c = take.length; c < oc; c++) out[o + c] = 255
    }
  }
}

/** One axis of OpenCV's INTER_AREA (computeResizeAreaTab): output `di` takes source `si` at weight `alpha`. */
export interface AreaTab {
  di: Int32Array
  si: Int32Array
  alpha: Float32Array
}

/** OpenCV's computeResizeAreaTab, `scale` source pixels per output pixel (at least 1). */
export function areaTab(ssize: number, dsize: number, scale: number): AreaTab {
  const di: number[] = []
  const si: number[] = []
  const alpha: number[] = []
  for (let dx = 0; dx < dsize; dx++) {
    const fsx1 = dx * scale
    const fsx2 = fsx1 + scale
    const cellWidth = Math.min(scale, ssize - fsx1)
    let sx1 = Math.ceil(fsx1)
    let sx2 = Math.floor(fsx2)
    sx2 = Math.min(sx2, ssize - 1)
    sx1 = Math.min(sx1, sx2)
    if (sx1 - fsx1 > 1e-3) {
      di.push(dx)
      si.push(sx1 - 1)
      alpha.push((sx1 - fsx1) / cellWidth)
    }
    for (let sx = sx1; sx < sx2; sx++) {
      di.push(dx)
      si.push(sx)
      alpha.push(1 / cellWidth)
    }
    if (fsx2 - sx2 > 1e-3) {
      di.push(dx)
      si.push(sx2)
      alpha.push(Math.min(Math.min(fsx2 - sx2, 1), cellWidth) / cellWidth)
    }
  }
  return { di: Int32Array.from(di), si: Int32Array.from(si), alpha: Float32Array.from(alpha) }
}

/** Output columns / rows [x0, x1) × [y0, y1) of a resize. */
export interface Window {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * OpenCV's resize with INTER_AREA when it shrinks by a non-whole factor (ResizeArea_Invoker):
 * float32 sums, in OpenCV's order. `scaleX`, `scaleY` are source pixels per output pixel (OpenCV:
 * width / dsize.width, or 1 / fx when fx is given). Only the output pixels inside `window` are
 * computed (the same numbers as a whole resize); the result is that window, row by row, as
 * float32 (round with toByte for a byte picture, as OpenCV does for one).
 *
 * Not ported: OpenCV's whole-factor path (both factors whole numbers), which a caller must not need.
 */
export function resizeAreaWindow(
  src: Pixels,
  dstWidth: number,
  dstHeight: number,
  scaleX: number,
  scaleY: number,
  window: Window = { x0: 0, y0: 0, x1: dstWidth, y1: dstHeight }
): Float32Array {
  const { width: sw, channels: cn, data } = src
  const xt = areaTab(sw, dstWidth, scaleX)
  const yt = areaTab(src.height, dstHeight, scaleY)
  const ww = window.x1 - window.x0
  const out = new Float32Array(Math.max(0, ww * (window.y1 - window.y0) * cn))
  if (ww <= 0) return out
  // The x taps that land in the window
  const xs: number[] = []
  for (let k = 0; k < xt.di.length; k++) {
    if (xt.di[k] >= window.x0 && xt.di[k] < window.x1) xs.push(k)
  }
  const buf = new Float32Array(ww * cn)
  const f = Math.fround
  for (let j = 0; j < yt.di.length; j++) {
    const dy = yt.di[j]
    if (dy < window.y0 || dy >= window.y1) continue
    const row = yt.si[j] * sw * cn
    buf.fill(0)
    for (const k of xs) {
      const d = (xt.di[k] - window.x0) * cn
      const s = row + xt.si[k] * cn
      const a = xt.alpha[k]
      for (let c = 0; c < cn; c++) buf[d + c] = f(buf[d + c] + f(data[s + c] * a))
    }
    const beta = yt.alpha[j]
    const o = (dy - window.y0) * ww * cn
    for (let i = 0; i < ww * cn; i++) out[o + i] = f(out[o + i] + f(beta * buf[i]))
  }
  return out
}
