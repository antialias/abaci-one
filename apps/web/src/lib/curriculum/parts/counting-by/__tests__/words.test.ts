/**
 * Counting by's words (counting by CB8, T8, A39): the grown-up's line over a
 * stretch and over a held one (C93–C98), filled, for a same-step chain up
 * and down and the running sum up and down; the accessible names; the cards.
 */

import { describe, expect, it } from 'vitest'
import {
  grownLineWords,
  heldLineWords,
  ITS_SET,
  onTheWayMarkWords,
  slipTagWords,
  stretchLineWords,
  stretchShortWords,
  SUBMIT,
  WHAT_DOES_IT_SHOW,
} from '../browser/words'
import type { ChainRun, CountingItem } from '../content'

const item = (from: number, count: number): CountingItem => ({
  itemId: 'a',
  run: 0,
  from,
  count,
  cue: { cue: 'count', n: count },
})

const up: ChainRun = { chain: { shape: 'same', step: 3 }, direction: 'up', start: 12 }
const down: ChainRun = { chain: { shape: 'same', step: 4 }, direction: 'down', start: 47 }
const sumUp: ChainRun = { chain: { shape: 'running' }, direction: 'up', start: 0 }
const sumDown: ChainRun = { chain: { shape: 'running' }, direction: 'down', start: 55 }

describe('the fixed rows', () => {
  it('C68, C74 and the ✓', () => {
    expect(WHAT_DOES_IT_SHOW).toBe('What does your abacus show?')
    expect(ITS_SET).toBe("It's set")
    expect(SUBMIT).toBe('Submit')
  })
})

describe("the grown-up's line over a stretch (C93–C96, the sketches' lines)", () => {
  it('a same-step chain up and down', () => {
    expect(grownLineWords(up, item(0, 3))).toBe('Add 3 each hop. Type what your abacus shows.')
    expect(grownLineWords(down, item(0, 4))).toBe(
      'Take away 4 each hop. Type what your abacus shows.'
    )
  })
  it("the running sum: a run's first stretch names three numbers, a later one two", () => {
    expect(grownLineWords(sumUp, item(0, 10))).toBe(
      'Add 1, then 2, then 3… up to 10. Type what your abacus shows.'
    )
    expect(grownLineWords(sumUp, item(30, 40))).toBe(
      'Add 31, then 32… up to 40. Type what your abacus shows.'
    )
    expect(grownLineWords(sumDown, item(0, 10))).toBe(
      'Take away 1, then 2, then 3… up to 10. Type what your abacus shows.'
    )
  })
})

describe("the grown-up's line over a held stretch (C97, C98)", () => {
  it('a same-step chain up and down', () => {
    expect(heldLineWords(up, item(0, 3))).toBe(
      'Counting by 3 from 12 gets to 21. Set 21 and carry on.'
    )
    expect(heldLineWords(down, item(0, 4))).toBe(
      'Taking away 4 from 47 gets to 31. Set 31 and carry on.'
    )
  })
  it('the running sum up and down', () => {
    expect(heldLineWords(sumUp, item(30, 40))).toBe(
      'Adding 31 to 40 from 465 gets to 820. Set 820 and carry on.'
    )
    expect(heldLineWords(sumDown, item(0, 10))).toBe(
      'Taking away 1 to 10 from 55 gets to 0. Set 0 and carry on.'
    )
  })
  it("a run's last stretch: nothing to set, the next run starts from its own start (F1)", () => {
    expect(heldLineWords(up, item(0, 3), false)).toBe('Counting by 3 from 12 gets to 21.')
    expect(heldLineWords(sumDown, item(0, 10), false)).toBe(
      'Taking away 1 to 10 from 55 gets to 0.'
    )
  })
})

describe('the summary and the cards (C82, CB7)', () => {
  it('the mark of the check-ins on the way', () => {
    expect(onTheWayMarkWords(2, 0)).toBe('checked in 2 times')
    expect(onTheWayMarkWords(1, 0)).toBe('checked in once')
    expect(onTheWayMarkWords(2, 1)).toBe('one check-in off the way')
    expect(onTheWayMarkWords(3, 2)).toBe('2 check-ins off the way')
  })

  it('the stretch as a line, small, and the slip as a tag', () => {
    expect(stretchLineWords(12, [3, 3, 3], 21)).toBe('12 → +3 +3 +3 → 21')
    expect(stretchLineWords(30, [-3, -3], 24)).toBe('30 → −3 −3 → 24')
    expect(stretchShortWords([3, 3, 3], 21, false)).toBe('+3 → 21')
    expect(stretchShortWords([-4, -4], 39, false)).toBe('−4 → 39')
    expect(stretchShortWords([11, 12, 20], 210, true)).toBe('+11…+20')
    expect(slipTagWords({ slip: 'too-many', by: 1 })).toBe('one hop too many')
    expect(slipTagWords({ slip: 'too-many', by: 3 })).toBe('3 hops too many')
    expect(slipTagWords({ slip: 'too-few', by: 1 })).toBe('not there yet')
    expect(slipTagWords({ slip: 'bead-astray' })).toBe('a bead went astray')
  })
})
