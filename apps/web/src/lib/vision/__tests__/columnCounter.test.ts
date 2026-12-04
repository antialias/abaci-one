// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import {
  COUNTER_C1,
  COUNTER_H,
  COUNTER_OUTPUTS,
  COUNTER_W,
  countColumns,
  estWidthMm,
  HEATMAP_BINS,
  heatPeaks,
  readCount,
  straightenForCounter,
  trueShape,
} from '../columnCounter'
import type { Quad } from '../frameFinder'

const COUNT_CLASSES = COUNTER_C1.classes.length + 1

/** Network output: heat logits +6 at the given bins, −6 elsewhere; count logits favouring one class */
function output(peaks: number[], cls: number, margin: number): Float32Array {
  const out = new Float32Array(COUNTER_OUTPUTS).fill(-6)
  for (const b of peaks) out[b] = 6
  for (let i = 0; i < COUNT_CLASSES; i++) out[HEATMAP_BINS + i] = 0
  out[HEATMAP_BINS + cls] = margin
  return out
}
const bins = (n: number) => Array.from({ length: n }, (_, k) => 10 + k * 8)

describe('readCount (the accept rule)', () => {
  it('counts when the count head is sure and the heatmap has that many peaks', () => {
    // margin 9 over 19 others: p = e^9 / (e^9 + 19) ≈ 0.998
    expect(readCount(output(bins(7), 7 - 3, 9))).toMatchObject({ count: 7, top: 7, peaks: 7 })
    expect(readCount(output(bins(21), 21 - 3, 9)).count).toBe(21)
    expect(readCount(output(bins(3), 0, 9)).count).toBe(3)
  })

  it('is not sure below 95 %', () => {
    // margin 5: p = e^5 / (e^5 + 19) ≈ 0.886
    const r = readCount(output(bins(7), 4, 5))
    expect(r.top).toBe(7)
    expect(r.p).toBeLessThan(0.95)
    expect(r.count).toBeNull()
  })

  it("is not sure when the heatmap's peaks disagree", () => {
    expect(readCount(output(bins(6), 4, 9))).toMatchObject({ count: null, top: 7, peaks: 6 })
  })

  it('is not sure when the head says it cannot count', () => {
    expect(readCount(output([], COUNT_CLASSES - 1, 9))).toMatchObject({ count: null, top: null })
  })
})

describe('heatPeaks', () => {
  it('finds local maxima at or above the threshold, refined between bins', () => {
    const h = new Float64Array(HEATMAP_BINS)
    h[20] = 0.9
    h[19] = 0.6
    h[21] = 0.3
    h[50] = 0.49
    h[80] = 0.7
    h[81] = 0.7 // a flat top counts once, at its right end
    const p = heatPeaks(h)
    expect(p).toHaveLength(2)
    // the vertex of the parabola through 0.6, 0.9, 0.3
    const d = (0.5 * (0.6 - 0.3)) / (0.6 - 1.8 + 0.3)
    expect(p[0]).toBeCloseTo((20 + Math.max(-0.5, Math.min(0.5, d))) * 2 + 0.5)
    expect(p[1]).toBeCloseTo(81 * 2 + 0.5 + Math.min(0.5, (0.5 * 0.7) / (0.7 - 1.4)) * 2)
  })
})

describe('trueShape', () => {
  it('falls back to the picture-space ratio for a rectangle seen square on', () => {
    const q: Quad = [
      [100, 500],
      [400, 500],
      [400, 600],
      [100, 600],
    ]
    expect(trueShape(q, 720, 1280)).toBeCloseTo(3, 5)
    expect(estWidthMm(q, 720, 1280)).toBeCloseTo(3 * 86.5, 3)
  })

  it('recovers the shape of a tilted rectangle from its perspective', () => {
    // A 216 × 86.5 rectangle tilted 35° back and turned 20°, 500 px from a camera with f = 900 px
    // centred on the picture (Python's nets.true_shape gives 2.4971096 for these corners)
    const f = 900
    const [a, b] = [(35 * Math.PI) / 180, (20 * Math.PI) / 180]
    const project = (x: number, y: number): [number, number] => {
      const Y = y * Math.cos(a)
      const z = y * Math.sin(a)
      const X = x * Math.cos(b) + z * Math.sin(b)
      const Z = 500 - x * Math.sin(b) + z * Math.cos(b)
      return [360 + (f * X) / Z, 640 + (f * Y) / Z]
    }
    const q: Quad = [project(-108, -43), project(108, -43), project(108, 43.5), project(-108, 43.5)]
    expect(trueShape(q, 720, 1280)).toBeCloseTo(216 / 86.5, 4)
  })

  it('falls back when the width has no vanishing point (tilted about one axis only)', () => {
    const q: Quad = [
      [100, 500],
      [400, 500],
      [420, 600],
      [80, 600],
    ]
    expect(trueShape(q, 720, 1280)).toBeCloseTo(640 / Math.hypot(20, 100) / 2, 4)
  })
})

describe('straightenForCounter', () => {
  const picture = (w: number, h: number, v: number) => ({
    width: w,
    height: h,
    channels: 4,
    data: new Uint8ClampedArray(w * h * 4).fill(v),
  })
  const quad = (x0: number, x1: number, y0: number, y1: number): QuadCorners => ({
    topLeft: { x: x0, y: y0 },
    topRight: { x: x1, y: y0 },
    bottomRight: { x: x1, y: y1 },
    bottomLeft: { x: x0, y: y1 },
  })

  it.each([
    ['as it is', 200],
    ['shrunk first (a big abacus)', 700],
  ])('makes a 96 × 384 BGR picture, black outside the frame (%s)', (_, wide) => {
    const p = picture(720, 1280, 120)
    const out = straightenForCounter(p, quad(10, 10 + wide, 600, 680))
    expect(out).toHaveLength(COUNTER_H * COUNTER_W * 3)
    // the middle is the picture; the bottom left corner is beyond its left edge
    const at = (x: number, y: number) => out[(y * COUNTER_W + x) * 3]
    expect(at(COUNTER_W / 2, COUNTER_H / 2)).toBe(120)
    expect(at(0, COUNTER_H - 1)).toBe(0)
  })

  it('takes blue, green and red from an RGBA picture', async () => {
    const p = picture(720, 1280, 0)
    for (let i = 0; i < 720 * 1280; i++) p.data.set([10, 20, 30, 255], i * 4)
    let seen: Float32Array | null = null
    const r = await countColumns(p, quad(100, 400, 600, 700), async (x) => {
      seen = x
      return output(bins(5), 2, 9)
    })
    expect(r.count).toBe(5)
    const mid = ((COUNTER_H / 2) * COUNTER_W + COUNTER_W / 2) * 3
    expect(Array.from(seen!.slice(mid, mid + 3))).toEqual([30, 20, 10])
  })
})
