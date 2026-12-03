/**
 * Counting by's chain, pure (counting by CB2, T1): the values and terms of
 * a same-step chain up and down and the running sum up and down; where a
 * typed value sits on the chain; the four slips with `by`; and the cue
 * invariant over a thousand drawn contents.
 */

import { describe, expect, it } from 'vitest'
import {
  cueHolds,
  diagnose,
  expectedOf,
  landingOf,
  nearest,
  nextInRun,
  placeOnChain,
  termAt,
  termsOf,
  valueAt,
} from '../chain'
import type { ChainRun, CountingItem } from '../content'
import { COUNTING_STEPS } from '../levels'
import { drawCountingContent } from '../plan'
import { yieldToRunner } from '@/test/golden-plan-sample'
import { ALL_SKILLS, seeded } from './helpers'

const byThreeFrom12: ChainRun = {
  chain: { shape: 'same', step: 3 },
  direction: 'up',
  start: 12,
}
const downByThreeFrom30: ChainRun = {
  chain: { shape: 'same', step: 3 },
  direction: 'down',
  start: 30,
}
const runningUp: ChainRun = {
  chain: { shape: 'running' },
  direction: 'up',
  start: 0,
}
const runningDown: ChainRun = {
  chain: { shape: 'running' },
  direction: 'down',
  start: 55,
}

/** By 3 from 12, three additions, until you pass 20 → 21 */
const passTwenty: CountingItem = {
  itemId: 'a',
  run: 0,
  from: 0,
  count: 3,
  cue: { cue: 'pass', target: 20 },
}

describe('values and terms', () => {
  it('a same-step chain up and down', () => {
    expect([0, 1, 2, 3].map((n) => valueAt(byThreeFrom12, n))).toEqual([12, 15, 18, 21])
    expect(termAt(byThreeFrom12, 2)).toBe(3)
    expect([0, 1, 2, 3].map((n) => valueAt(downByThreeFrom30, n))).toEqual([30, 27, 24, 21])
    expect(termAt(downByThreeFrom30, 1)).toBe(-3)
    expect(expectedOf(byThreeFrom12, passTwenty)).toBe(21)
    expect(termsOf(byThreeFrom12, { ...passTwenty, from: 1 })).toEqual([3, 3])
  })

  it('the running sum up and down: 1 to 10 is 55, 1 to 100 is 5050, 55 back to 0', () => {
    expect(valueAt(runningUp, 10)).toBe(55)
    expect(valueAt(runningUp, 20)).toBe(210)
    expect(valueAt(runningUp, 100)).toBe(5050)
    expect(termAt(runningUp, 7)).toBe(7)
    expect(valueAt(runningDown, 10)).toBe(0)
    expect(termAt(runningDown, 4)).toBe(-4)
    const second: CountingItem = {
      itemId: 'b',
      run: 0,
      from: 10,
      count: 20,
      cue: { cue: 'count', n: 20 },
    }
    expect(termsOf(runningUp, second)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
  })
})

describe('placeOnChain', () => {
  it('on the chain from the stretch start to three past the cue; off it otherwise', () => {
    expect(placeOnChain(byThreeFrom12, passTwenty, 12)).toEqual({ on: true, index: 0 })
    expect(placeOnChain(byThreeFrom12, passTwenty, 18)).toEqual({ on: true, index: 2 })
    expect(placeOnChain(byThreeFrom12, passTwenty, 30)).toEqual({ on: true, index: 6 })
    // Past the bound: four additions past the cue
    expect(placeOnChain(byThreeFrom12, passTwenty, 33)).toEqual({ on: false })
    // Not a multiple of the step
    expect(placeOnChain(byThreeFrom12, passTwenty, 20)).toEqual({ on: false })
    // Before the stretch's start
    const later = { ...passTwenty, from: 2, count: 4 }
    expect(placeOnChain(byThreeFrom12, later, 15)).toEqual({ on: false })
    expect(placeOnChain(downByThreeFrom30, passTwenty, 24)).toEqual({ on: true, index: 2 })
    expect(placeOnChain(downByThreeFrom30, passTwenty, 25)).toEqual({ on: false })
  })

  it('the running sum by a scan of the stretch', () => {
    const first: CountingItem = {
      itemId: 'a',
      run: 0,
      from: 0,
      count: 10,
      cue: { cue: 'count', n: 10 },
    }
    expect(placeOnChain(runningUp, first, 45)).toEqual({ on: true, index: 9 })
    expect(placeOnChain(runningUp, first, 66)).toEqual({ on: true, index: 11 })
    expect(placeOnChain(runningUp, first, 91)).toEqual({ on: true, index: 13 })
    expect(placeOnChain(runningUp, first, 105)).toEqual({ on: false })
    expect(placeOnChain(runningUp, first, 50)).toEqual({ on: false })
    expect(placeOnChain(runningDown, first, 10)).toEqual({ on: true, index: 9 })
    expect(placeOnChain(runningDown, first, 1)).toEqual({ on: false })
  })
})

describe('nearest (C79)', () => {
  it('the closest chain value in the stretch, a tie to the lower value', () => {
    // 12, 15, 18, 21
    expect(nearest(byThreeFrom12, passTwenty, 17)).toEqual({ index: 2, value: 18 })
    expect(nearest(byThreeFrom12, passTwenty, 16)).toEqual({ index: 1, value: 15 })
    // A tie can only fall between two values an even step apart: by 2, 13 sits between 12 and 14
    const byTwo: ChainRun = { ...byThreeFrom12, chain: { shape: 'same', step: 2 } }
    expect(
      nearest(byTwo, { ...passTwenty, count: 5, cue: { cue: 'pass', target: 21 } }, 13)
    ).toEqual({ index: 0, value: 12 })
    // Only within the stretch: far past the cue is its cue's value, far below its start
    expect(nearest(byThreeFrom12, passTwenty, 99)).toEqual({ index: 3, value: 21 })
    expect(nearest(byThreeFrom12, { ...passTwenty, from: 1 }, 0)).toEqual({ index: 1, value: 15 })
  })

  it('counting down, the tie still goes to the lower value', () => {
    // 30, 27, 24, 21: 25.5 cannot be typed; 22 is nearest 21
    const below22: CountingItem = { ...passTwenty, cue: { cue: 'pass', target: 22 } }
    expect(nearest(downByThreeFrom30, below22, 22)).toEqual({ index: 3, value: 21 })
    const byTwoDown: ChainRun = { ...downByThreeFrom30, chain: { shape: 'same', step: 2 } }
    // 30, 28, 26: 27 ties 28 and 26, goes to 26
    expect(
      nearest(byTwoDown, { ...passTwenty, count: 2, cue: { cue: 'pass', target: 27 } }, 27)
    ).toEqual({ index: 2, value: 26 })
  })

  it('the running sum: within the stretch only', () => {
    const second: CountingItem = {
      itemId: 'b',
      run: 0,
      from: 10,
      count: 20,
      cue: { cue: 'count', n: 20 },
    }
    // 55, 66, 78, …: 60 is nearest 55 (5 away) over 66 (6 away)
    expect(nearest(runningUp, second, 60)).toEqual({ index: 10, value: 55 })
    expect(nearest(runningUp, second, 500)).toEqual({ index: 20, value: 210 })
  })
})

describe('diagnose', () => {
  it('right, too many, too few, a bead astray, with by', () => {
    expect(diagnose(byThreeFrom12, passTwenty, 21)).toEqual({ slip: 'right' })
    expect(diagnose(byThreeFrom12, passTwenty, 24)).toEqual({ slip: 'too-many', by: 1 })
    expect(diagnose(byThreeFrom12, passTwenty, 30)).toEqual({ slip: 'too-many', by: 3 })
    expect(diagnose(byThreeFrom12, passTwenty, 15)).toEqual({ slip: 'too-few', by: 2 })
    expect(diagnose(byThreeFrom12, passTwenty, 18)).toEqual({ slip: 'too-few', by: 1 })
    // Off the chain, far past it, or never moved from the stretch's start
    expect(diagnose(byThreeFrom12, passTwenty, 20)).toEqual({ slip: 'bead-astray' })
    expect(diagnose(byThreeFrom12, passTwenty, 33)).toEqual({ slip: 'bead-astray' })
    expect(diagnose(byThreeFrom12, passTwenty, 12)).toEqual({ slip: 'bead-astray' })
    // Counting down, taken away once too often
    const below22: CountingItem = { ...passTwenty, cue: { cue: 'pass', target: 22 } }
    expect(diagnose(downByThreeFrom30, below22, 18)).toEqual({ slip: 'too-many', by: 1 })
  })
})

describe('cueHolds', () => {
  it('a pass cue lies in the last addition; a count cue names the count', () => {
    expect(cueHolds(byThreeFrom12, passTwenty)).toBe(true)
    // 18 is reached one addition early: "past 18" is 21 too
    expect(cueHolds(byThreeFrom12, { ...passTwenty, cue: { cue: 'pass', target: 18 } })).toBe(true)
    // "past 21" is 24, not 21
    expect(cueHolds(byThreeFrom12, { ...passTwenty, cue: { cue: 'pass', target: 21 } })).toBe(false)
    // "past 17" is met at 18
    expect(cueHolds(byThreeFrom12, { ...passTwenty, cue: { cue: 'pass', target: 17 } })).toBe(false)
    expect(cueHolds(downByThreeFrom30, { ...passTwenty, cue: { cue: 'pass', target: 22 } })).toBe(
      true
    )
    expect(cueHolds(downByThreeFrom30, { ...passTwenty, cue: { cue: 'pass', target: 21 } })).toBe(
      false
    )
    expect(
      cueHolds(runningUp, { itemId: 'a', run: 0, from: 0, count: 10, cue: { cue: 'count', n: 10 } })
    ).toBe(true)
    expect(
      cueHolds(runningUp, { itemId: 'a', run: 0, from: 0, count: 10, cue: { cue: 'count', n: 9 } })
    ).toBe(false)
    expect(cueHolds(byThreeFrom12, { ...passTwenty, count: 0 })).toBe(false)
  })

  it('holds on every item of a thousand drawn contents, and the stretches join in each run', async () => {
    const random = seeded(7)
    for (let i = 0; i < 1000; i++) {
      if (i % 100 === 0) await yieldToRunner()
      const level = 1 + (i % COUNTING_STEPS)
      const content = drawCountingContent(
        {
          level,
          itemCount: 2 + (i % 11),
          secondsPerAddition: 6,
          facts: { practisingSkillIds: ALL_SKILLS, abacusRods: 1 + (i % 4) },
        },
        random,
        () => `i${i}`
      )
      expect(content.items.length).toBeGreaterThan(0)
      let from = 0
      let run = 0
      for (const item of content.items) {
        if (item.run !== run) {
          expect(item.run).toBe(run + 1)
          run = item.run
          from = 0
        }
        expect(cueHolds(content.runs[item.run], item), JSON.stringify({ content, item })).toBe(true)
        expect(item.from).toBe(from)
        from = item.count
      }
      expect(run).toBe(content.runs.length - 1)
    }
  })
})

describe('landingOf: a hop or few past the end is right (sketch 3, the review)', () => {
  const item = (from: number, count: number): CountingItem => ({
    itemId: 'x',
    run: 0,
    from,
    count,
    cue: { cue: 'count', n: count },
  })
  it("the end is 0; past it by up to three, strictly before the next stretch's end", () => {
    // By 3 from 12: this stretch ends at 21 (index 3), the next at 30 (index 6)
    const a = item(0, 3)
    const next = item(3, 6)
    expect(landingOf(byThreeFrom12, a, next, 21)).toBe(0)
    expect(landingOf(byThreeFrom12, a, next, 24)).toBe(1)
    expect(landingOf(byThreeFrom12, a, next, 27)).toBe(2)
    // The next stretch's end: the cap
    expect(landingOf(byThreeFrom12, a, next, 30)).toBeNull()
    // Before the end, off the chain, before the stretch: not a landing
    expect(landingOf(byThreeFrom12, a, next, 18)).toBeNull()
    expect(landingOf(byThreeFrom12, a, next, 25)).toBeNull()
    // A next stretch of one hop leaves no room past the end
    expect(landingOf(byThreeFrom12, a, item(3, 4), 24)).toBeNull()
  })
  it("a run's last stretch: up to PAST_CUE (3) past", () => {
    const a = item(0, 3)
    expect(landingOf(byThreeFrom12, a, undefined, 30)).toBe(3)
    expect(landingOf(byThreeFrom12, a, undefined, 33)).toBeNull()
  })
  it('counting down and the running sum', () => {
    // Down by 3 from 30: ends at 21; one past is 18
    expect(landingOf(downByThreeFrom30, item(0, 3), item(3, 7), 18)).toBe(1)
    expect(landingOf(downByThreeFrom30, item(0, 3), item(3, 7), 24)).toBeNull()
    // Running sum up: 1..10 ends at 55; one past (adding 11) is 66
    expect(landingOf(runningUp, item(0, 10), item(10, 20), 66)).toBe(1)
    expect(landingOf(runningUp, item(0, 10), item(10, 20), 67)).toBeNull()
  })
  it('nextInRun: the stretch that starts where this one ends, in its run', () => {
    const items: CountingItem[] = [
      { ...item(0, 3), itemId: 'a' },
      { ...item(3, 6), itemId: 'b' },
      { ...item(0, 4), itemId: 'c', run: 1 },
    ]
    expect(nextInRun(items, items[0])?.itemId).toBe('b')
    expect(nextInRun(items, items[1])).toBeUndefined()
    expect(nextInRun(items, items[2])).toBeUndefined()
  })
})
