/**
 * The summary card's facts (A47, picture 3), from a part's stored run and its
 * counted first tries, made here by the engine itself: the marks, each dial's
 * note, every reason, the not-finished variant, no card for an everyday part
 * or a part from before A47, and the owner's eight-problem sample giving
 * exactly the picture's card.
 */

import { describe, expect, it } from 'vitest'
import {
  boundsOf,
  everydayRunOf,
  FLASH_EASIEST,
  type FlashBounds,
  type FlashDials,
  type FlashReason,
  type FlashRun,
  findingRunOf,
  stepDials,
} from '../dials'
import {
  aboutTimeOf,
  type FlashSummaryTry,
  flashFindingSummaryOf,
  flashNoteLine,
  flashReasonLine,
} from '../summary'

const TENS = boundsOf(['basic.directAddition', 'tenComplements.9=10-1'])
const NO_TENS = boundsOf(['basic.directAddition'])
const START = Date.parse('2026-12-06T10:00:00.000Z')

function d(numbers: number, perTermMs: number, sums: number): FlashDials {
  return { numbers, perTermMs, sums } as FlashDials
}

interface Played {
  part: { partNumber: number; presentation: string; flash: FlashRun }
  tries: FlashSummaryTry[]
}

/**
 * A Flash part played through the engine: one counted first try per answer
 * (true = right), `gap` ms apart, each at the run's dials then, stored as the
 * server stores it; `extra` tries are added as they are
 */
function play(
  start: FlashRun,
  answers: readonly (boolean | 'gave-up')[],
  gap = 90_000 / 7
): Played {
  let run = start
  const tries: FlashSummaryTry[] = answers.map((answer, i) => {
    const at = new Date(START + Math.round(i * gap))
    const dials = run.dials
    const right = answer === true
    run = stepDials(
      run,
      { right, quick: right, ...(answer === 'gave-up' ? { gaveUp: true } : {}) },
      at.toISOString()
    )
    return {
      partNumber: 2,
      kind: 'first',
      round: 0,
      isCorrect: right,
      timestamp: at,
      payload: {
        kind: 'arithmetic',
        presentation: 'flash_anzan',
        flash: dials,
        dialsShown: dials,
        ...(answer === 'gave-up' ? { gaveUp: true } : {}),
      },
    }
  })
  return { part: { partNumber: 2, presentation: 'flash_anzan', flash: run }, tries }
}

const first = (bounds: FlashBounds = TENS) => findingRunOf('first', FLASH_EASIEST, bounds)

/** The owner's run: 2 ✓ 3 ✓ 4 ✓ 5 ✗, then 1.5 s ✓ 1 s ✗, then 7 + 8 ✓ 23 + 50 ✗ */
const OWNER = [true, true, true, false, true, false, true, false]

describe('flashFindingSummaryOf', () => {
  it("the owner's eight-problem sample gives exactly the picture's card", () => {
    const { part, tries } = play(first(), OWNER)
    expect(part.flash.mode).toBe('everyday')
    const s = flashFindingSummaryOf(part, tries)
    expect(s).not.toBeNull()
    expect(s?.finished).toBe(true)
    expect(s?.marks.map((m) => m.right)).toEqual(OWNER)
    expect(aboutTimeOf(s?.spanMs ?? 0)).toBe('about a minute and a half')
    expect(
      s?.dials.map((row) => [row.label, row.valueLabel, flashNoteLine(row.note, true)])
    ).toEqual([
      ['NUMBERS', '4', 'missed at 5'],
      ['SECONDS EACH', '1.5', 'missed at 1'],
      ['SUMS LIKE', '7 + 8', 'missed at 23 + 50'],
    ])
    expect(flashReasonLine(s?.reason as FlashReason)).toBe(
      "It looked because this was <Name>'s first Flash."
    )
  })

  it('a give-up is a miss', () => {
    const { part, tries } = play(first(), [true, true, true, 'gave-up', true, false, true, false])
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.marks.map((m) => m.right)).toEqual(OWNER)
    expect(s?.dials[0].note).toEqual({ kind: 'missed-at', label: '5' })
  })

  it('only the tries finding read: not a retry, a practice-only do-over, a voided try, nor one whose screen said no dials', () => {
    const { part, tries } = play(first(), OWNER)
    const extra: FlashSummaryTry[] = [
      { ...tries[3], kind: 'retry', round: 1, isCorrect: true },
      { ...tries[2], kind: 'do_over', round: 1, practiceOnly: true },
      { ...tries[1], voided: true },
      { ...tries[0], payload: { kind: 'arithmetic', flash: d(2, 2000, 1) } },
      { ...tries[0], partNumber: 1 },
    ]
    const s = flashFindingSummaryOf(part, [...tries, ...extra])
    expect(s?.marks).toHaveLength(8)
  })

  it('the tries after finding ended are not marks, and the level is the one found', () => {
    // Found in eight, then five quick rights: the everyday rule steps numbers harder
    const { part, tries } = play(first(), [...OWNER, ...Array(5).fill(true)])
    expect(part.flash.dials).toEqual(d(5, 1500, 2))
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.marks).toHaveLength(8)
    expect(s?.dials.map((row) => row.valueLabel)).toEqual(['4', '1.5', '7 + 8'])
  })

  it('went to the top, at each dial’s hardest value', () => {
    const { part, tries } = play(findingRunOf('hand', d(7, 700, 4), TENS), [true])
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.finished).toBe(true)
    expect(s?.dials.map((row) => flashNoteLine(row.note, true))).toEqual([
      'went to the top',
      'went to the top',
      'went to the top',
    ])
    expect(aboutTimeOf(s?.spanMs ?? 0)).toBe('under a minute')
  })

  it("as far as the kid's skills go, where the bounds stop a dial", () => {
    // No carrying ready: sums stops at 23 + 50; and 5 numbers at 3 + 5
    const { part, tries } = play(findingRunOf('hand', d(7, 700, 3), NO_TENS), [true])
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.dials.map((row) => [row.valueLabel, flashNoteLine(row.note, true)])).toEqual([
      ['7', 'went to the top'],
      ['0.7', 'went to the top'],
      ['23 + 50', "as far as <Name>'s skills go"],
    ])
    const five = play(findingRunOf('hand', d(5, 700, 1), NO_TENS), [true, false])
    const t = flashFindingSummaryOf(five.part, five.tries)
    expect(t?.dials.map((row) => [row.valueLabel, flashNoteLine(row.note, true)])).toEqual([
      ['5', "as far as <Name>'s skills go"],
      ['0.7', 'went to the top'],
      ['3 + 5', 'missed at 23 + 50'],
    ])
  })

  it('not finished: still finding, found dials keep their note, the rest read "so far"', () => {
    const { part, tries } = play(first(), [true, true, true, false, true])
    expect(part.flash.mode).toBe('finding')
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.finished).toBe(false)
    expect(s?.marks.map((m) => m.right)).toEqual([true, true, true, false, true])
    expect(s?.dials.map((row) => [row.valueLabel, flashNoteLine(row.note, false)])).toEqual([
      ['4', 'missed at 5'],
      ['1.5', 'so far'],
      ['3 + 5', 'so far'],
    ])
  })

  it('not finished before any right answer: the dials it will start at, all "so far"', () => {
    const { part, tries } = play(findingRunOf('hand', d(3, 1000, 3), TENS), [false])
    const s = flashFindingSummaryOf(part, tries)
    expect(s?.finished).toBe(false)
    expect(s?.marks).toEqual([{ right: false }])
    expect(s?.dials.map((row) => [row.valueLabel, flashNoteLine(row.note, false)])).toEqual([
      ['2', 'so far'],
      ['1', 'so far'],
      ['23 + 50', 'so far'],
    ])
  })

  it.each<[FlashReason, string]>([
    ['first', "It looked because this was <Name>'s first Flash."],
    ['hand', 'It looked because the level was changed by hand.'],
    ['gap', "It looked because it had been 3 weeks or more since <Name>'s last Flash."],
    ['gave-up', 'It looked because <Name> stopped answering last time.'],
    ['unfinished', 'It looked because it was still finding the level.'],
    ['switch', 'It looked because you turned it on.'],
    ['new-dials', "It looked because Flash's level is now three parts."],
  ])('reason %s, finished or not', (reason, line) => {
    const done = play(findingRunOf(reason, FLASH_EASIEST, TENS), OWNER)
    expect(flashFindingSummaryOf(done.part, done.tries)?.reason).toBe(reason)
    const going = play(findingRunOf(reason, FLASH_EASIEST, TENS), [true])
    expect(flashFindingSummaryOf(going.part, going.tries)?.reason).toBe(reason)
    expect(flashReasonLine(reason)).toBe(line)
  })

  it('no card for an everyday part, nor for a part from before A47', () => {
    const everyday = play(everydayRunOf(d(4, 1500, 2), TENS), [true, true])
    expect(flashFindingSummaryOf(everyday.part, everyday.tries)).toBeNull()
    const old = { partNumber: 2, presentation: 'flash_anzan', level: 3 }
    expect(flashFindingSummaryOf(old, everyday.tries)).toBeNull()
  })
})

describe('aboutTimeOf', () => {
  it.each([
    [0, 'under a minute'],
    [44_000, 'under a minute'],
    [50_000, 'about a minute'],
    [90_000, 'about a minute and a half'],
    [120_000, 'about 2 minutes'],
    [150_000, 'about 2 and a half minutes'],
    [300_000, 'about 5 minutes'],
  ])('%i ms → %s', (ms, words) => {
    expect(aboutTimeOf(ms)).toBe(words)
  })
})
