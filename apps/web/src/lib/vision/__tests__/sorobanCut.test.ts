import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import { apply3, perspective, type Quad } from '../frameFinder'
import { quadOf, quadWidthMm, slotCentreMm } from '../slotCut'
import { STUDIO_OFF_LAYOUT_MM, studioCutQuad } from '../sorobanCut'

const QUAD: QuadCorners = {
  topLeft: { x: 110, y: 90 },
  topRight: { x: 505, y: 120 },
  bottomRight: { x: 540, y: 420 },
  bottomLeft: { x: 80, y: 380 },
}
const UNIT: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]
/** The standard frame's rods at n columns, as shares of the quad's width */
const standard = (n: number) => ({ a: slotCentreMm(0) / quadWidthMm(n), b: 13 / quadWidthMm(n) })

describe('studioCutQuad', () => {
  it.each([3, 5, 13, 21])('keeps the corners when %i rods sit on the standard layout', (n) => {
    expect(studioCutQuad(QUAD, standard(n), n)).toBe(QUAD)
  })

  it('keeps the corners when the counter gave no rods', () => {
    expect(studioCutQuad(QUAD, null, 5)).toBe(QUAD)
  })

  it('follows the rods once the furthest is over the limit, from either end', () => {
    const n = 5
    const { a, b } = standard(n)
    const mm = 1 / quadWidthMm(n)
    const inside = (STUDIO_OFF_LAYOUT_MM - 0.1) * mm
    const over = (STUDIO_OFF_LAYOUT_MM + 0.1) * mm
    for (const sign of [1, -1]) {
      // The whole row moved
      expect(studioCutQuad(QUAD, { a: a + sign * inside, b }, n)).toBe(QUAD)
      expect(studioCutQuad(QUAD, { a: a + sign * over, b }, n)).not.toBe(QUAD)
      // Only the last rod that far out
      expect(studioCutQuad(QUAD, { a, b: b + (sign * inside) / (n - 1) }, n)).toBe(QUAD)
      expect(studioCutQuad(QUAD, { a, b: b + (sign * over) / (n - 1) }, n)).not.toBe(QUAD)
    }
  })

  /** QUAD with its left edge out (+) or in (-) by a share of its width */
  const leftBy = (f: number): QuadCorners => {
    const H = perspective(UNIT, quadOf(QUAD))
    const [tx, ty] = apply3(H, [-f, 0])
    const [bx, by] = apply3(H, [-f, 1])
    return { ...QUAD, topLeft: { x: tx, y: ty }, bottomLeft: { x: bx, y: by } }
  }
  /** Rods at shares `at(k)` of QUAD's width, as the row a counter reads on another quad */
  const rowOn = (quad: QuadCorners, at: (k: number) => number, n: number) => {
    const H = perspective(UNIT, quadOf(QUAD))
    const back = perspective(quadOf(quad), UNIT)
    const u = (k: number) => apply3(back, apply3(H, [at(k), 0.5]))[0]
    return { a: u(0), b: (u(n - 1) - u(0)) / (n - 1) }
  }

  it('keeps a standard frame on the corners once a poor quad it was counted on is corrected', () => {
    const n = 21
    const poor = leftBy(0.019)
    const { a, b } = standard(n)
    const row = rowOn(poor, (k) => a + b * k, n)
    // Still on the poor quad, the rods are followed
    expect(studioCutQuad(poor, row, n, poor)).not.toBe(poor)
    expect(studioCutQuad(QUAD, row, n, poor)).toBe(QUAD)
  })

  it('keeps a standard frame on the corners when the abacus moved after the count', () => {
    const moved: QuadCorners = {
      topLeft: { x: 120, y: 93 },
      topRight: { x: 515, y: 123 },
      bottomRight: { x: 550, y: 423 },
      bottomLeft: { x: 90, y: 383 },
    }
    expect(studioCutQuad(moved, standard(21), 21, QUAD)).toBe(moved)
  })

  it('follows the rods of another frame after a small move or correction', () => {
    const n = 5
    const step = (13 * 1.15) / quadWidthMm(n)
    const row = { a: 0.5 - 2 * step, b: step }
    for (const f of [0.01, -0.01]) {
      expect(studioCutQuad(leftBy(f), row, n, QUAD)).not.toEqual(leftBy(f))
    }
  })

  it('puts every slot on its rod, over the whole depth', () => {
    const n = 5
    const b = (13 * 1.15) / quadWidthMm(n)
    const row = { a: 0.5 - 2 * b, b }
    const cut = studioCutQuad(QUAD, row, n)
    const fromCut = perspective(UNIT, quadOf(cut))
    const toShares = perspective(quadOf(QUAD), UNIT)
    for (let k = 0; k < n; k++) {
      for (const v of [0, 1]) {
        const [x, y] = apply3(fromCut, [slotCentreMm(k) / quadWidthMm(n), v])
        const [u, depth] = apply3(toShares, [x, y])
        expect(u).toBeCloseTo(row.a + row.b * k, 6)
        expect(depth).toBeCloseTo(v, 6)
      }
    }
  })
})
