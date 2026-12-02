/**
 * Read the abacus's ladder (A38.3): four levels by columns whose picture
 * stays, then five that hide the beads, each half a second quicker than the
 * one before, from 3 seconds to 1.
 */
import { describe, expect, it } from 'vitest'
import { READ_ABACUS_LEVELS, READ_ABACUS_STEPS, readAbacusLevel } from '../levels'

describe("Read the abacus's ladder", () => {
  it('has nine steps, numbered 1 to 9 in order', () => {
    expect(READ_ABACUS_STEPS).toBe(9)
    expect(READ_ABACUS_LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('levels 1 to 4 are 1 to 4 columns and never hide', () => {
    for (const level of [1, 2, 3, 4]) {
      expect(readAbacusLevel(level)).toMatchObject({ level, columns: level })
      expect(readAbacusLevel(level).hideAfterMs).toBeUndefined()
    }
  })

  it('levels 5 to 9 are 4 columns, hidden after 3, 2.5, 2, 1.5 and 1 seconds', () => {
    const hiding = READ_ABACUS_LEVELS.slice(4)
    expect(hiding.map((l) => l.columns)).toEqual([4, 4, 4, 4, 4])
    expect(hiding.map((l) => l.hideAfterMs)).toEqual([3000, 2500, 2000, 1500, 1000])
  })

  it('each label says its own time (C51)', () => {
    expect(READ_ABACUS_LEVELS.map((l) => l.label)).toEqual([
      '1 column',
      '2 columns',
      '3 columns',
      '4 columns',
      '4 columns, hidden after 3 seconds',
      '4 columns, hidden after 2.5 seconds',
      '4 columns, hidden after 2 seconds',
      '4 columns, hidden after 1.5 seconds',
      '4 columns, hidden after 1 second',
    ])
    for (const l of READ_ABACUS_LEVELS) {
      if (l.hideAfterMs === undefined) continue
      const seconds = l.hideAfterMs / 1000
      expect(l.label).toContain(`hidden after ${seconds} second${seconds === 1 ? '' : 's'}`)
    }
  })

  it('a level outside the ladder is held to its ends', () => {
    expect(readAbacusLevel(0).level).toBe(1)
    expect(readAbacusLevel(12).level).toBe(9)
  })
})
