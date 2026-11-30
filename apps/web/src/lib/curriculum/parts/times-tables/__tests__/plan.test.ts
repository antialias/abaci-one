/**
 * Times tables' lines and items (multiply-divide L1, §6.4): each level's
 * lines in both orders; passes over them, a line never twice running, a
 * shaky line dealt three times a pass; deterministic under a seeded random.
 */

import { describe, expect, it } from 'vitest'
import { kukuLineId } from '../../soroban/generate'
import { TIMES_TABLES_LEVELS, timesTablesLevel } from '../levels'
import { lineIdOf, timesTablesItems, timesTablesLinesOf } from '../plan'

/** A seeded source (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let n = 0
const ids = () => `i${n++}`

describe('the ladder (L1)', () => {
  it('seven levels with the copy deck labels and paces; a clock at 6 and 7 only', () => {
    expect(
      TIMES_TABLES_LEVELS.map((l) => [l.level, l.label, l.secondsPerItem, l.limitMs ?? null])
    ).toEqual([
      [1, '2s and 5s', 6, null],
      [2, '3s and 4s', 6, null],
      [3, '6s and 7s', 6, null],
      [4, '8s and 9s', 6, null],
      [5, 'All tables', 6, null],
      [6, 'All tables, 5 seconds each', 6, 5000],
      [7, 'All tables, 3 seconds each', 5, 3000],
    ])
  })

  it('clamps a level into the ladder; not a number is 1', () => {
    expect(timesTablesLevel(0).level).toBe(1)
    expect(timesTablesLevel(9).level).toBe(7)
    expect(timesTablesLevel(Number.NaN).level).toBe(1)
  })
})

describe('the lines', () => {
  it('level 1: the 2s and 5s times 2 to 9, both orders, each line once, as `kukuLineId` keys them', () => {
    const lines = timesTablesLinesOf(1)
    const keys = lines.map(lineIdOf)
    expect(new Set(keys).size).toBe(keys.length)
    // 2×2…2×9 and 5×2…5×9 (16), their reverses (16), less the four counted twice (2×2, 5×5, 2×5, 5×2)
    expect(lines).toHaveLength(28)
    for (const { a, b } of lines) {
      expect([a, b].some((x) => x === 2 || x === 5)).toBe(true)
      expect(Math.min(a, b)).toBeGreaterThanOrEqual(2)
      expect(Math.max(a, b)).toBeLessThanOrEqual(9)
      expect(lineIdOf({ a, b })).toBe(kukuLineId(a, b))
    }
    expect(keys).toContain('3x2')
    expect(keys).toContain('2x3')
  })

  it('levels 5 to 7: all 64 lines 2×2 … 9×9', () => {
    for (const level of [5, 6, 7]) expect(timesTablesLinesOf(level)).toHaveLength(64)
  })
})

describe('the items (§6.4)', () => {
  it('a pass deals every line once before any line comes again', () => {
    const lines = timesTablesLinesOf(2)
    const items = timesTablesItems(2, lines.length, new Set(), seeded(1), ids)
    expect(new Set(items.map(lineIdOf)).size).toBe(lines.length)
  })

  it('never the same line twice running, over many passes and seeds', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const level = 1 + (seed % 7)
      const shaky = new Set(['2x5', '5x2', '3x4', '7x8', '9x9'])
      const items = timesTablesItems(level, 150, shaky, seeded(seed), ids)
      expect(items).toHaveLength(150)
      for (let i = 1; i < items.length; i++) {
        expect(lineIdOf(items[i])).not.toBe(lineIdOf(items[i - 1]))
      }
    }
  })

  it('a shaky line is dealt three times a pass', () => {
    const lines = timesTablesLinesOf(1)
    const pass = lines.length + 2
    const items = timesTablesItems(1, pass, new Set(['2x7']), seeded(3), ids)
    expect(items.filter((i) => lineIdOf(i) === '2x7')).toHaveLength(3)
    expect(new Set(items.map(lineIdOf)).size).toBe(lines.length)
  })

  it('the same seed gives the same items; another seed others', () => {
    const one = timesTablesItems(5, 20, new Set(), seeded(7), () => 'x')
    const two = timesTablesItems(5, 20, new Set(), seeded(7), () => 'x')
    const three = timesTablesItems(5, 20, new Set(), seeded(8), () => 'x')
    expect(one).toEqual(two)
    expect(one).not.toEqual(three)
  })

  it('never throws: a level outside the ladder is clamped, a count of 0 gives none', () => {
    expect(timesTablesItems(0, 3, new Set(), seeded(1), ids)).toHaveLength(3)
    expect(timesTablesItems(99, 3, new Set(), seeded(1), ids)).toHaveLength(3)
    expect(timesTablesItems(3, 0, new Set(), seeded(1), ids)).toEqual([])
  })
})
