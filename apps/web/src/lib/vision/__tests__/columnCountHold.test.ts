// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import {
  COUNT_GAP_MS,
  type CountHold,
  type Counted,
  MOVED_SHARE,
  NO_COUNT,
  quadMoved,
  RECOUNT_MS,
  startCount,
  stepCount,
  wantCount,
} from '../columnCountHold'

/** An abacus 400 px wide: 10 % is 40 px */
const A: QuadCorners = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 500, y: 100 },
  bottomRight: { x: 500, y: 300 },
  bottomLeft: { x: 100, y: 300 },
}
const shift = (q: QuadCorners, dx: number): QuadCorners => ({
  topLeft: { x: q.topLeft.x + dx, y: q.topLeft.y },
  topRight: { x: q.topRight.x + dx, y: q.topRight.y },
  bottomRight: { x: q.bottomRight.x + dx, y: q.bottomRight.y },
  bottomLeft: { x: q.bottomLeft.x + dx, y: q.bottomLeft.y },
})
/** A bare number is a Studio abacus's count */
const run = (hold: CountHold, results: (number | Counted | null)[], q = A) =>
  results.reduce(
    (h, c) => stepCount(h, typeof c === 'number' ? { kind: 'studio', count: c, row: null } : c, q),
    hold
  )

describe('quadMoved', () => {
  it('moves past MOVED_SHARE of the width', () => {
    expect(MOVED_SHARE).toBe(0.1)
    expect(quadMoved(null, A)).toBe(true)
    expect(quadMoved(A, shift(A, 39))).toBe(false)
    expect(quadMoved(A, shift(A, 41))).toBe(true)
  })
})

describe('stepCount', () => {
  it('takes a count only when two runs in a row agree', () => {
    expect(run(NO_COUNT, [7]).count).toBeNull()
    expect(run(NO_COUNT, [7, 7]).count?.count).toBe(7)
    expect(run(NO_COUNT, [7, 8]).count).toBeNull()
    expect(run(NO_COUNT, [7, null, 7]).count).toBeNull()
  })

  it('changes a count only when two runs agree on the new one', () => {
    const held = run(NO_COUNT, [7, 7])
    expect(run(held, [8]).count?.count).toBe(7)
    expect(run(held, [8, 7]).count?.count).toBe(7)
    expect(run(held, [8, 8]).count?.count).toBe(8)
  })

  it('keeps the count through "not sure" while the abacus stays put (a hand over it)', () => {
    const held = run(NO_COUNT, [7, 7])
    expect(run(held, [null, null, null, null]).count?.count).toBe(7)
    expect(run(held, [null, null], shift(A, 20)).count?.count).toBe(7)
  })

  it('drops the count after two "not sure" runs in a row once the abacus has moved', () => {
    const held = run(NO_COUNT, [7, 7])
    const far = shift(A, 100)
    expect(run(held, [null], far).count?.count).toBe(7)
    expect(run(held, [null, null], far).count).toBeNull()
    // a sure count in between starts the streak again
    expect(run(held, [null, 7, null], far).count?.count).toBe(7)
  })
})

describe('stepCount with kinds (Gitea #70)', () => {
  const soroban = (count: number, a = 0.04): Counted => ({
    kind: 'soroban',
    count,
    row: { a, b: 0.07 },
  })

  it('keeps the kind with the count: a Studio 9 and a soroban 9 do not agree', () => {
    expect(run(NO_COUNT, [9, soroban(9)]).count).toBeNull()
    const held = run(NO_COUNT, [soroban(9), soroban(9)])
    expect(held.count).toMatchObject({ kind: 'soroban', count: 9 })
    expect(run(held, [9]).count?.kind).toBe('soroban')
    expect(run(held, [9, 9]).count).toMatchObject({ kind: 'studio', count: 9 })
  })

  it("takes a soroban's rods from the latest run that agreed", () => {
    const held = run(NO_COUNT, [soroban(13, 0.04), soroban(13, 0.05)])
    expect(held.count?.row?.a).toBe(0.05)
    expect(run(held, [soroban(13, 0.06)]).count?.row?.a).toBe(0.06)
  })
})

describe('wantCount', () => {
  it('counts at once, then every COUNT_GAP_MS until settled, then every RECOUNT_MS', () => {
    expect(wantCount(NO_COUNT, A, 0)).toBe(true)
    let h = startCount(NO_COUNT, 1000)
    expect(wantCount(h, A, 1000 + COUNT_GAP_MS - 1)).toBe(false)
    expect(wantCount(h, A, 1000 + COUNT_GAP_MS)).toBe(true)
    h = startCount(run(h, [7, 7]), 2000)
    expect(wantCount(h, A, 2000 + COUNT_GAP_MS)).toBe(false)
    expect(wantCount(h, A, 2000 + RECOUNT_MS)).toBe(true)
    // the abacus moved: unsettled again
    expect(wantCount(h, shift(A, 100), 2000 + COUNT_GAP_MS)).toBe(true)
    // a new count waiting for agreement: unsettled
    expect(wantCount(run(h, [8]), A, 2000 + COUNT_GAP_MS)).toBe(true)
  })
})
