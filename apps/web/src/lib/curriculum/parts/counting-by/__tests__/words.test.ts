/**
 * Counting by's words (counting by CB8, T8): every copy row, filled, for a
 * same-step chain up and down and the running sum up and down.
 */

import { describe, expect, it } from 'vitest'
import {
  carryOnWords,
  cueButtonWords,
  cueWords,
  ITS_SET,
  ON_TRACK,
  setGateWords,
  slipTagWords,
  slipWords,
  stretchLineWords,
  stretchShortWords,
  TYPE_WHAT_IT_SHOWS,
  timedMarkWords,
  timedOffWords,
  timedOnWords,
  WHAT_DOES_IT_SHOW,
  WHERE_ARE_YOU,
  youreOnWords,
} from '../browser/words'
import { diagnose } from '../chain'
import type { ChainRun, CountingItem } from '../content'

const up: ChainRun = { chain: { shape: 'same', step: 3 }, direction: 'up', start: 12 }
/** 12, 15, 18, 21: until you pass 20 */
const pass20: CountingItem = {
  itemId: 'a',
  run: 0,
  from: 0,
  count: 3,
  cue: { cue: 'pass', target: 20 },
}

const down: ChainRun = { chain: { shape: 'same', step: 3 }, direction: 'down', start: 30 }
/** 30, 27, 24, 21: until you go below 22 */
const below22: CountingItem = { ...pass20, cue: { cue: 'pass', target: 22 } }

const runningUp: ChainRun = { chain: { shape: 'running' }, direction: 'up', start: 0 }
const toTen: CountingItem = {
  itemId: 'r',
  run: 0,
  from: 0,
  count: 10,
  cue: { cue: 'count', n: 10 },
}
const toTwenty: CountingItem = {
  itemId: 's',
  run: 0,
  from: 10,
  count: 20,
  cue: { cue: 'count', n: 20 },
}
const runningDown: ChainRun = { chain: { shape: 'running' }, direction: 'down', start: 55 }

const slip = (run: ChainRun, item: CountingItem, value: number) =>
  slipWords(run, item, value, diagnose(run, item, value))

describe('the fixed rows', () => {
  it('C68, C69, C74, C75, C76', () => {
    expect(WHAT_DOES_IT_SHOW).toBe('What does your abacus show?')
    expect(ON_TRACK).toBe('On track, keep going.')
    expect(ITS_SET).toBe("It's set")
    expect(WHERE_ARE_YOU).toBe('Where are you now?')
    expect(TYPE_WHAT_IT_SHOWS).toBe('Type what your abacus shows.')
  })

  it('C80, C65, C73', () => {
    expect(setGateWords(12)).toBe('Set your abacus to 12.')
    expect(youreOnWords(12)).toBe("You're on 12.")
    expect(carryOnWords(21)).toBe('Set 21 and carry on.')
  })
})

describe('the prompt (C66, C66d, C67, C67d)', () => {
  it('a same-step chain up and down', () => {
    expect(cueWords(up, pass20)).toBe('Keep adding 3 until you pass 20.')
    expect(cueButtonWords(up, pass20)).toBe('I passed it')
    expect(cueWords(down, below22)).toBe('Keep taking away 3 until you go below 22.')
    expect(cueButtonWords(down, below22)).toBe("I'm below it")
  })

  it('the running sum up and down; a later stretch names its own first numbers', () => {
    expect(cueWords(runningUp, toTen)).toBe('Add 1, then 2, then 3… up to 10.')
    expect(cueButtonWords(runningUp, toTen)).toBe('I added them all')
    expect(cueWords(runningDown, toTen)).toBe('Take away 1, then 2, then 3… up to 10.')
    expect(cueButtonWords(runningDown, toTen)).toBe('I took them all away')
    expect(cueWords(runningUp, toTwenty)).toBe('Add 11, then 12, then 13… up to 20.')
  })
})

describe('a wrong check-in (C70–C73, C70d–C72d)', () => {
  it('up: one too many, two too many, not there yet, a bead astray', () => {
    expect(slip(up, pass20, 24)).toEqual({
      title: 'One too many.',
      line: 'You passed 20 at 21.',
      way: 'Set 21 and carry on.',
    })
    expect(slip(up, pass20, 27).title).toBe('2 too many.')
    expect(slip(up, pass20, 18)).toEqual({
      title: 'Not there yet.',
      line: "18 isn't past 20.",
      way: 'Set 21 and carry on.',
    })
    expect(slip(up, pass20, 22)).toEqual({
      title: 'A bead went astray.',
      line: 'Counting by 3 from 12 gets to 21, not 22.',
      way: 'Set 21 and carry on.',
    })
  })

  it('down: "below" for "past", "taking away" for "counting by"', () => {
    expect(slip(down, below22, 18)).toEqual({
      title: 'One too many.',
      line: 'You went below 22 at 21.',
      way: 'Set 21 and carry on.',
    })
    expect(slip(down, below22, 24).line).toBe("24 isn't below 22.")
    expect(slip(down, below22, 20).line).toBe('Taking away 3 from 30 gets to 21, not 20.')
  })

  it('the running sum swaps the cue', () => {
    expect(slip(runningUp, toTen, 66)).toEqual({
      title: 'One too many.',
      line: 'Adding 1 to 10 from 0 gets to 55.',
      way: 'Set 55 and carry on.',
    })
    expect(slip(runningUp, toTen, 45).title).toBe('Not there yet.')
    expect(slip(runningUp, toTen, 50).line).toBe('Adding 1 to 10 from 0 gets to 55, not 50.')
    expect(slip(runningDown, toTen, 3).line).toBe('Taking away 1 to 10 from 55 gets to 0, not 3.')
    expect(slip(runningUp, toTwenty, 200).line).toBe(
      'Adding 11 to 20 from 55 gets to 210, not 200.'
    )
  })
})

describe('the timed check-in (C78, C79)', () => {
  it('on the way, per cue', () => {
    expect(timedOnWords(up, pass20)).toBe('On track. Keep going until you pass 20.')
    expect(timedOnWords(down, below22)).toBe('On track. Keep going until you go below 22.')
    expect(timedOnWords(runningUp, toTen)).toBe("On track. Keep going until you've added 10.")
    expect(timedOnWords(runningDown, toTen)).toBe(
      "On track. Keep going until you've taken away 10."
    )
  })

  it('off the way, then C73 with the nearest value', () => {
    expect(timedOffWords(17, 18)).toEqual({
      title: "17 isn't on the way.",
      line: 'You should be on 18.',
      way: 'Set 18 and carry on.',
    })
  })
})

describe('the summary and the cards (C82, CB7)', () => {
  it('the timed mark', () => {
    expect(timedMarkWords(2, 0)).toBe('checked in 2 times')
    expect(timedMarkWords(1, 0)).toBe('checked in 1 time')
    expect(timedMarkWords(2, 1)).toBe('one check-in off the way')
    expect(timedMarkWords(3, 2)).toBe('2 check-ins off the way')
  })

  it('the stretch as a line, small, and the slip as a tag', () => {
    expect(stretchLineWords(12, [3, 3, 3], 21)).toBe('12 → +3 +3 +3 → 21')
    expect(stretchLineWords(30, [-3, -3], 24)).toBe('30 → −3 −3 → 24')
    expect(stretchShortWords([3, 3, 3], { cue: 'pass', target: 20 })).toBe('+3 → 20')
    expect(stretchShortWords([11, 12, 20], { cue: 'count', n: 20 })).toBe('+11…+20')
    expect(slipTagWords({ slip: 'too-many', by: 1 })).toBe('one too many')
    expect(slipTagWords({ slip: 'too-many', by: 3 })).toBe('3 too many')
    expect(slipTagWords({ slip: 'too-few', by: 1 })).toBe('not there yet')
    expect(slipTagWords({ slip: 'bead-astray' })).toBe('a bead went astray')
  })
})
