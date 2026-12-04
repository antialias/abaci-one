// @vitest-environment node
/**
 * The counter's and the soroban cut's ports against the Python they port (Gitea #70), on numbers
 * made by scripts/train-column-classifier/drawn/counter_fixtures.py from counter/nets.py (c1),
 * counter/nets2.py (c2) and slots/cut_soroban1.py. Numbers only: no picture, no label.
 */
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import {
  COUNTER_C1,
  type CounterSpec,
  counterCanvasMap,
  countColumns,
  estWidthMm,
  parseCounterSpec,
  readCount,
  rodRow,
} from '../columnCounter'
import type { Quad } from '../frameFinder'
import { DEFAULT_SOROBAN_DEPTH, parseSorobanCut, virtualQuad } from '../sorobanCut'
import fixture from './fixtures/counter-parity.json'

const quad = (flat: number[]): Quad => [
  [flat[0], flat[1]],
  [flat[2], flat[3]],
  [flat[4], flat[5]],
  [flat[6], flat[7]],
]
const corners = (flat: number[]): QuadCorners => ({
  topLeft: { x: flat[0], y: flat[1] },
  topRight: { x: flat[2], y: flat[3] },
  bottomRight: { x: flat[4], y: flat[5] },
  bottomLeft: { x: flat[6], y: flat[7] },
})
const flat = (c: QuadCorners) =>
  [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].flatMap((p) => [p.x, p.y])

/** Counter c2 as its counter.json names it */
const C2 = parseCounterSpec({
  version: 1,
  classes: fixture.meta.c2_classes,
  marginXMm: fixture.meta.c2_mx_mm,
  maxWidthMm: 760,
}) as CounterSpec

describe('counter.json', () => {
  it('reads c2: Studio 3..21, the soroban counts, 32 mm margins, widths to 760 mm', () => {
    expect(C2.classes).toHaveLength(28)
    expect(C2.classes[0]).toEqual({ kind: 'studio', count: 3 })
    expect(C2.classes[19]).toEqual({ kind: 'soroban', count: 9 })
    expect(C2.classes[27]).toEqual({ kind: 'soroban', count: 27 })
    expect(C2.marginXMm).toBe(32)
  })

  it('refuses what it cannot run', () => {
    expect(parseCounterSpec(null)).toBeNull()
    // a count the relay would not pass on (3..27)
    expect(
      parseCounterSpec({ version: 1, classes: [['soroban', 29]], marginXMm: 32, maxWidthMm: 760 })
    ).toBeNull()
    expect(
      parseCounterSpec({ version: 2, classes: [['studio', 3]], marginXMm: 20, maxWidthMm: 330 })
    ).toBeNull()
    expect(
      parseCounterSpec({ version: 1, classes: [['abacus', 3]], marginXMm: 20, maxWidthMm: 330 })
    ).toBeNull()
    expect(
      parseCounterSpec({ version: 1, classes: [['studio', 3]], marginXMm: 0, maxWidthMm: 330 })
    ).toBeNull()
  })
})

describe('straighten parameters, c1 and c2, as nets.py and nets2.py make them', () => {
  it.each(fixture.straighten.map((s, i) => [i, s] as const))('quad %i', (_, s) => {
    const q = quad(s.quad)
    for (const [spec, want] of [
      [COUNTER_C1, s.c1],
      [C2, s.c2],
    ] as const) {
      const wmm = estWidthMm(q, 720, 1280, spec)
      expect(wmm).toBeCloseTo(want.wmm, 3)
      const m = counterCanvasMap(q, want.wmm, spec)
      for (let i = 0; i < 9; i++) expect(m[i]).toBeCloseTo(want.map[i], 6)
    }
  })
})

describe('reading a c2 output, as nets2.py and cut_soroban1.py do', () => {
  it.each(fixture.reads.map((r, i) => [i, r] as const))('output %i', (_, r) => {
    const reading = readCount(r.out, C2)
    const [kind, count] = fixture.meta.c2_classes[r.top] as [string, number]
    expect(reading.topKind).toBe(kind)
    expect(reading.top).toBe(count)
    expect(reading.p).toBeCloseTo(r.p, 5)
    expect(reading.peakX).toHaveLength(r.peaks.length)
    reading.peakX.forEach((x, i) => expect(x).toBeCloseTo(r.peaks[i], 3))
    expect(reading.count !== null).toBe(r.sure)
    if (!r.sure) {
      expect(reading.kind).toBeNull()
      return
    }
    expect(reading.kind).toBe(r.kind)
    expect(reading.count).toBe(r.count)
    const row = rodRow(reading.peakX, r.wmm as number, C2)
    expect(row.a).toBeCloseTo(r.a as number, 5)
    expect(row.b).toBeCloseTo(r.b as number, 5)
  })

  it('gives the rod row from a picture, with the width estimated from its own size', async () => {
    const r = fixture.reads[0]
    const picture = {
      width: 720,
      height: 1280,
      channels: 4,
      data: new Uint8ClampedArray(720 * 1280 * 4),
    }
    const got = await countColumns(picture, corners(r.quad), async () => r.out, C2)
    expect(got).toMatchObject({ kind: 'soroban', count: 13 })
    expect(got.row?.a).toBeCloseTo(r.a as number, 5)
    expect(got.row?.b).toBeCloseTo(r.b as number, 5)
  })

  it('gives no row when not sure', async () => {
    const r = fixture.reads.find((x) => !x.sure)!
    const picture = {
      width: 720,
      height: 1280,
      channels: 4,
      data: new Uint8ClampedArray(720 * 1280 * 4),
    }
    const got = await countColumns(picture, corners(r.quad), async () => r.out, C2)
    expect(got.count).toBeNull()
    expect(got.row).toBeNull()
  })
})

describe('the virtual quad, as cut_soroban1.virtual_quad makes it', () => {
  it.each(fixture.virtual.map((v, i) => [i, v] as const))('quad %i', (_, v) => {
    for (const span of v.spans) {
      const depth = parseSorobanCut({ version: 1, depth: span.depth })!
      const got = flat(virtualQuad(corners(v.quad), { a: v.a, b: v.b }, v.n, depth))
      got.forEach((x, i) => expect(x).toBeCloseTo(span.corners[i], 2))
    }
  })

  it('is 0..1 deep for a reader that says nothing', () => {
    expect(DEFAULT_SOROBAN_DEPTH).toEqual({ v0: 0, v1: 1 })
    expect(parseSorobanCut({ version: 1, depth: [1, 0] })).toBeNull()
    expect(parseSorobanCut({ depth: [0, 1] })).toBeNull()
  })
})
