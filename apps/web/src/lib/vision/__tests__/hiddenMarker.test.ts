// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { type FoundMarker, inferHiddenMarker } from '../hiddenMarker'

type Pt = { x: number; y: number }

/** A camera looking at the abacus from an angle: a plane-to-picture homography with perspective. */
const H = [
  [1.1, 0.15, 100],
  [0.05, 0.9, 80],
  [0.0006, 0.0004, 1],
]
function project(x: number, y: number): Pt {
  const w = H[2][0] * x + H[2][1] * y + H[2][2]
  return {
    x: (H[0][0] * x + H[0][1] * y + H[0][2]) / w,
    y: (H[1][0] * x + H[1][1] * y + H[1][2]) / w,
  }
}

/** Marker centres on the abacus (mm): a 400 × 520 rectangle, ids 0-3 clockwise from top-left. */
const CENTRES: Pt[] = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 520 },
  { x: 0, y: 520 },
]
const HALF = 20

/** Each marker as the picture shows it; `turns` quarter-turns of the print change its corner order. */
function marker(id: number, turns = 0, jitter = 0, seed = 1): FoundMarker {
  const c = CENTRES[id]
  let s = seed
  const noise = () => {
    s = (s * 16807) % 2147483647
    return (s / 2147483647 - 0.5) * 2 * jitter
  }
  const square = [
    project(c.x - HALF, c.y - HALF),
    project(c.x + HALF, c.y - HALF),
    project(c.x + HALF, c.y + HALF),
    project(c.x - HALF, c.y + HALF),
  ].map((p) => ({ x: p.x + noise(), y: p.y + noise() }))
  const r = [0, 1, 2, 3].map((i) => square[(i + turns) % 4])
  const center = {
    x: (r[0].x + r[1].x + r[2].x + r[3].x) / 4,
    y: (r[0].y + r[1].y + r[2].y + r[3].y) / 4,
  }
  return { topLeft: r[0], topRight: r[1], bottomRight: r[2], bottomLeft: r[3], center }
}

function withHidden(hidden: number, build: (id: number) => FoundMarker) {
  return new Map([0, 1, 2, 3].filter((id) => id !== hidden).map((id) => [id, build(id)] as const))
}

/** Where the hidden marker's centre really is in the picture (mean of its projected corners). */
function truth(id: number): Pt {
  return marker(id).center
}

describe('inferHiddenMarker', () => {
  it.each([0, 1, 2, 3])('puts hidden marker %i where it is, in perspective', (hidden) => {
    const got = inferHiddenMarker(withHidden(hidden, (id) => marker(id)))
    expect(got?.id).toBe(hidden)
    const t = truth(hidden)
    expect(Math.hypot(got!.center.x - t.x, got!.center.y - t.y)).toBeLessThan(1)
    // and this view is one where the plain parallelogram would be well off
    const [a, b] = { 0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2] }[hidden] as [number, number]
    const o = (hidden + 2) % 4
    const para = {
      x: truth(a).x + truth(b).x - truth(o).x,
      y: truth(a).y + truth(b).y - truth(o).y,
    }
    expect(Math.hypot(para.x - t.x, para.y - t.y)).toBeGreaterThan(10)
  })

  it('does not mind markers printed turned a quarter', () => {
    const got = inferHiddenMarker(withHidden(2, (id) => marker(id, id)))
    const t = truth(2)
    expect(Math.hypot(got!.center.x - t.x, got!.center.y - t.y)).toBeLessThan(1)
  })

  it("stays well inside the parallelogram's miss when the corners are found half a pixel out", () => {
    // markers 44 px across, the hidden one 300 px from them: corner noise is magnified; the
    // parallelogram misses this view's hidden marker by about 84 px
    const errors: number[] = []
    for (let seed = 1; seed <= 40; seed++) {
      const got = inferHiddenMarker(withHidden(3, (id) => marker(id, 0, 0.5, seed * 7 + id)))
      const t = truth(3)
      errors.push(Math.hypot(got!.center.x - t.x, got!.center.y - t.y))
    }
    errors.sort((a, b) => a - b)
    expect(errors[20]).toBeLessThan(6)
    expect(errors[39]).toBeLessThan(15)
  })

  it('answers nothing unless exactly one marker is missing', () => {
    const all = new Map([0, 1, 2, 3].map((id) => [id, marker(id)] as const))
    expect(inferHiddenMarker(all)).toBeNull()
    const two = new Map([0, 1].map((id) => [id, marker(id)] as const))
    expect(inferHiddenMarker(two)).toBeNull()
  })

  it('answers nothing when the three found markers are in a line', () => {
    const inLine = withHidden(3, (id) => marker(id))
    const m1 = inLine.get(1)!
    const m0 = inLine.get(0)!
    const m2 = inLine.get(2)!
    // put marker 1 halfway between 0 and 2
    const shift = {
      x: (m0.center.x + m2.center.x) / 2 - m1.center.x,
      y: (m0.center.y + m2.center.y) / 2 - m1.center.y,
    }
    const moved = (p: Pt) => ({ x: p.x + shift.x, y: p.y + shift.y })
    inLine.set(1, {
      topLeft: moved(m1.topLeft),
      topRight: moved(m1.topRight),
      bottomRight: moved(m1.bottomRight),
      bottomLeft: moved(m1.bottomLeft),
      center: moved(m1.center),
    })
    expect(inferHiddenMarker(inLine)).toBeNull()
  })
})
