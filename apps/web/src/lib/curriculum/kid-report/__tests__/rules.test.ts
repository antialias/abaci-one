/**
 * Each rule's edges, on small made-up histories: the minimum (19 against 20),
 * the 0.20 gaps, the hold in both directions, the focus staying, ties for the
 * lowest line, and what counts as an answer.
 */

import { describe, expect, it } from 'vitest'
import { isUnreadable, readSession, type StoredSession } from '../answers'

/** A readable session's answers (undefined when unfinished or unreadable) */
function answersOf(s: StoredSession) {
  const r = readSession(s)
  return r && !isUnreadable(r) ? r.answers : undefined
}
import {
  heldMarkOf,
  kidReportAsOf,
  lowestLineFocus,
  markOf,
  QUICK_LADDER,
  SHARE_LADDER,
  walkKidReport,
} from '../reading'
import { kidReportWords } from '../words'
import { type AnswerSpec, DAY, MOVES, START, session } from './made-up-kids'

const linear = (right: number, of: number): AnswerSpec[] =>
  Array.from({ length: of }, (_, i) => ({ pres: 'linear', right: i < right }))

const at = (i: number) => START + i * DAY
const FAR = START + 1000 * DAY

describe('rule 2: one minimum', () => {
  it('Gets it right says "not enough yet" on 19 sums and speaks on 20', () => {
    const r19 = kidReportAsOf([session({ at: at(0), answers: linear(19, 19) })], FAR)
    expect(r19.getsItRight.state).toBe('not-enough-yet')
    expect(r19.getsItRight.tally).toEqual({ right: 19, of: 19 })
    const r20 = kidReportAsOf([session({ at: at(0), answers: linear(20, 20) })], FAR)
    expect(r20.getsItRight.state).toBe('yes')
  })

  it('Quick needs 20 right, timed Abacus sums', () => {
    const abacus = (n: number): AnswerSpec[] =>
      Array.from({ length: n }, () => ({ pres: 'abacus', entry: 'clean', spn: 3 }))
    expect(kidReportAsOf([session({ at: at(0), answers: abacus(19) })], FAR).quick.state).toBe(
      'not-enough-yet'
    )
    expect(kidReportAsOf([session({ at: at(0), answers: abacus(20) })], FAR).quick.state).toBe(
      'yes'
    )
  })
})

describe('rule 3: one bar (no hold)', () => {
  it('shares: 0.80 yes, 0.60 getting there, under that not yet', () => {
    expect(markOf(0.8, SHARE_LADDER)).toBe('yes')
    expect(markOf(0.7999, SHARE_LADDER)).toBe('getting-there')
    expect(markOf(0.6, SHARE_LADDER)).toBe('getting-there')
    expect(markOf(0.5999, SHARE_LADDER)).toBe('not-yet')
  })
  it('seconds: 4 or less yes, 8 or less getting there, else not yet', () => {
    expect(markOf(4, QUICK_LADDER)).toBe('yes')
    expect(markOf(4.01, QUICK_LADDER)).toBe('getting-there')
    expect(markOf(8, QUICK_LADDER)).toBe('getting-there')
    expect(markOf(8.01, QUICK_LADDER)).toBe('not-yet')
  })
})

describe('rule 5: hold', () => {
  it('a share mark moves up only 0.03 past the bar, and down only 0.03 short of it', () => {
    expect(heldMarkOf(0.82, 'getting-there', SHARE_LADDER)).toBe('getting-there')
    expect(heldMarkOf(0.83, 'getting-there', SHARE_LADDER)).toBe('yes')
    expect(heldMarkOf(0.78, 'yes', SHARE_LADDER)).toBe('yes')
    expect(heldMarkOf(0.77, 'yes', SHARE_LADDER)).toBe('getting-there')
    expect(heldMarkOf(0.62, 'not-yet', SHARE_LADDER)).toBe('not-yet')
    expect(heldMarkOf(0.63, 'not-yet', SHARE_LADDER)).toBe('getting-there')
    expect(heldMarkOf(0.58, 'getting-there', SHARE_LADDER)).toBe('getting-there')
    expect(heldMarkOf(0.57, 'getting-there', SHARE_LADDER)).toBe('not-yet')
  })
  it('a mark can cross two bars at once, each by its hold', () => {
    expect(heldMarkOf(0.9, 'not-yet', SHARE_LADDER)).toBe('yes')
    expect(heldMarkOf(0.82, 'not-yet', SHARE_LADDER)).toBe('getting-there')
    expect(heldMarkOf(0.5, 'yes', SHARE_LADDER)).toBe('not-yet')
    expect(heldMarkOf(0.58, 'yes', SHARE_LADDER)).toBe('getting-there')
  })
  it('a seconds mark moves only 5 % of the bar past it', () => {
    expect(heldMarkOf(3.9, 'getting-there', QUICK_LADDER)).toBe('getting-there')
    expect(heldMarkOf(3.8, 'getting-there', QUICK_LADDER)).toBe('yes')
    expect(heldMarkOf(4.1, 'yes', QUICK_LADDER)).toBe('yes')
    expect(heldMarkOf(4.2, 'yes', QUICK_LADDER)).toBe('getting-there')
    expect(heldMarkOf(8.3, 'getting-there', QUICK_LADDER)).toBe('getting-there')
    expect(heldMarkOf(8.4, 'getting-there', QUICK_LADDER)).toBe('not-yet')
    expect(heldMarkOf(7.7, 'not-yet', QUICK_LADDER)).toBe('not-yet')
    expect(heldMarkOf(7.6, 'not-yet', QUICK_LADDER)).toBe('getting-there')
  })
  it('a line with no mark before takes the plain mark', () => {
    expect(heldMarkOf(0.8, null, SHARE_LADDER)).toBe('yes')
  })
})

/** Moves sessions: `groups` of 20 A/V sums, each sum needing one move */
function moveSums(rights: Record<string, number>, of = 20): AnswerSpec[] {
  return Object.entries(rights).flatMap(([skill, right]) =>
    Array.from({ length: of }, (_, i) => ({
      pres: 'abacus' as const,
      entry: 'clean' as const,
      skills: [skill],
      right: i < right,
    }))
  )
}

const FIVE = MOVES.slice(0, 5)
const allRight = (except: Record<string, number>) =>
  Object.fromEntries(FIVE.map((m) => [m, except[m] ?? 20]))

describe('Knows the moves', () => {
  it('three moves standing out are named in quotes, as a list, a name with commas kept whole', () => {
    const r = kidReportAsOf(
      [
        session({
          at: at(0),
          answers: moveSums({
            'basic.simpleCombinations': 5,
            'fiveComplements.4=5-1': 5,
            'tenComplements.6=10-4': 5,
            'basic.directAddition': 20,
            'basic.heavenBead': 20,
            'basic.directSubtraction': 20,
          }),
        }),
      ],
      FAR
    )
    expect(r.knowsTheMoves.standingOut).toHaveLength(3)
    expect(kidReportWords(r)).toContain(
      "Knows the moves: getting there. For 3 moves, sums that need the move came out wrong much more often than this kid's other sums: “Adding 6, 7, 8 or 9 in one go”, “Adding 4 with the five bead” and “Adding 6 when there's no room” (6 moves compared)."
    )
  })

  it('a gap of exactly 0.20 does not stand out; 0.25 does', () => {
    // move 0: 16 of 20 with it (0.80), 80 of 80 without (1.00): gap 0.20
    const at20 = kidReportAsOf(
      [session({ at: at(0), answers: moveSums(allRight({ [FIVE[0]]: 16 })) })],
      FAR
    )
    expect(at20.knowsTheMoves.judged.find((m) => m.skillId === FIVE[0])?.gap).toBeCloseTo(0.2)
    expect(at20.knowsTheMoves.standingOut).toEqual([])
    expect(at20.knowsTheMoves.state).toBe('yes')
    const at25 = kidReportAsOf(
      [session({ at: at(0), answers: moveSums(allRight({ [FIVE[0]]: 15 })) })],
      FAR
    )
    expect(at25.knowsTheMoves.standingOut.map((m) => m.skillId)).toEqual([FIVE[0]])
    expect(at25.knowsTheMoves.state).toBe('getting-there')
    expect(at25.focus).toMatchObject({ kind: 'move', move: { skillId: FIVE[0] } })
  })

  it('a move is judged on 20 sums each side; with 19 it is too new; the line speaks on 5 judged', () => {
    const sums = [
      ...moveSums(Object.fromEntries(FIVE.slice(0, 4).map((m) => [m, 20]))),
      ...moveSums({ [FIVE[4]]: 19 }, 19),
    ]
    const r = kidReportAsOf([session({ at: at(0), answers: sums })], FAR)
    expect(r.knowsTheMoves.judged.map((m) => m.skillId).sort()).toEqual(FIVE.slice(0, 4).sort())
    expect(r.knowsTheMoves.tooNew).toBe(1)
    expect(r.knowsTheMoves.state).toBe('not-enough-yet')
    const five = kidReportAsOf([session({ at: at(0), answers: moveSums(allRight({})) })], FAR)
    expect(five.knowsTheMoves.judged).toHaveLength(5)
    expect(five.knowsTheMoves.state).toBe('yes')
  })

  it('a move that stands out keeps standing out until its gap is under 0.15', () => {
    const history = [
      // 15 of 20: gap 0.25, stands out
      session({ at: at(0), answers: moveSums(allRight({ [FIVE[0]]: 15 })) }),
      // then 18 of 20: 33 of 40, gap 0.175: under 0.20, still standing out
      session({ at: at(1), answers: moveSums(allRight({ [FIVE[0]]: 18 })) }),
      // then 20 of 20: 53 of 60, gap 0.117: no longer
      session({ at: at(2), answers: moveSums(allRight({})) }),
    ]
    const steps = walkKidReport(history, FAR)
    const gapOf = (i: number) =>
      steps[i].report.knowsTheMoves.judged.find((m) => m.skillId === FIVE[0])?.gap as number
    expect(gapOf(1)).toBeCloseTo(0.175)
    expect(steps[1].report.knowsTheMoves.standingOut.map((m) => m.skillId)).toEqual([FIVE[0]])
    expect(steps[1].report.focus).toMatchObject({ kind: 'move', move: { skillId: FIVE[0] } })
    expect(gapOf(2)).toBeLessThan(0.15)
    expect(steps[2].report.knowsTheMoves.standingOut).toEqual([])
    expect(steps[2].report.knowsTheMoves.state).toBe('yes')
    // Read in one go (no step before to hold it), 33 of 40 does not stand out
    const fresh = kidReportAsOf(
      [session({ at: at(0), answers: moveSums(allRight({ [FIVE[0]]: 33 }), 40) })],
      FAR
    )
    expect(fresh.knowsTheMoves.standingOut).toEqual([])
  })

  it('the focus stays the same move while it stands out, even when another moves past it', () => {
    const history = [
      session({ at: at(0), answers: moveSums(allRight({ [FIVE[0]]: 13 })) }),
      session({ at: at(1), answers: moveSums(allRight({ [FIVE[0]]: 15, [FIVE[1]]: 2 })) }),
    ]
    const steps = walkKidReport(history, FAR)
    expect(steps[0].report.focus).toMatchObject({ kind: 'move', move: { skillId: FIVE[0] } })
    const second = steps[1].report.knowsTheMoves.standingOut.map((m) => m.skillId)
    expect(second).toEqual([FIVE[1], FIVE[0]]) // move 1 now has the biggest gap
    expect(steps[1].report.focus).toMatchObject({ kind: 'move', move: { skillId: FIVE[0] } })
    // Read without the step before, the biggest gap would be the focus
    const fresh = kidReportAsOf(
      [
        session({
          at: at(0),
          answers: [
            ...moveSums(allRight({ [FIVE[0]]: 13 })),
            ...moveSums(allRight({ [FIVE[0]]: 15, [FIVE[1]]: 2 })),
          ],
        }),
      ],
      FAR
    )
    expect(fresh.focus).toMatchObject({ kind: 'move', move: { skillId: FIVE[1] } })
  })
})

describe('Steady day to day', () => {
  const sessionsOf = (shares: number[]) =>
    shares.map((right, i) => session({ at: at(i), answers: linear(right, 10) }))

  it('an off day is more than 0.20 below the usual: exactly 0.20 is not one', () => {
    // 10, 10, 7 of 10: usual 0.90, the third 0.70: 0.20 below
    const r = kidReportAsOf(sessionsOf([10, 10, 7]), FAR)
    expect(r.steady.judged).toBe(3)
    expect(r.steady.offDays).toBe(0)
    // 10, 10, 6: usual 0.867, the third 0.60: 0.267 below
    expect(kidReportAsOf(sessionsOf([10, 10, 6]), FAR).steady.offDays).toBe(1)
  })

  it('a session with 9 sums is not judged; the line speaks on 10 judged sessions', () => {
    const nine = [session({ at: at(0), answers: linear(9, 9) })]
    expect(kidReportAsOf(nine, FAR).steady.judged).toBe(0)
    expect(kidReportAsOf(sessionsOf(Array(9).fill(10)), FAR).steady.state).toBe('not-enough-yet')
    expect(kidReportAsOf(sessionsOf(Array(10).fill(10)), FAR).steady.state).toBe('yes')
  })
})

describe('Next session: the lowest line', () => {
  it('ties break Gets it right, Quick, Steady, Holds numbers', () => {
    expect(
      lowestLineFocus(
        [
          ['getsItRight', 'getting-there'],
          ['quick', 'getting-there'],
          ['steady', 'getting-there'],
          ['holdsNumbers', 'not-enough-yet'],
        ],
        'yes'
      )
    ).toEqual({ kind: 'line', line: 'getsItRight', mark: 'getting-there' })
    expect(
      lowestLineFocus(
        [
          ['getsItRight', 'yes'],
          ['quick', 'getting-there'],
          ['steady', 'getting-there'],
          ['holdsNumbers', 'getting-there'],
        ],
        'yes'
      )
    ).toEqual({ kind: 'line', line: 'quick', mark: 'getting-there' })
    expect(
      lowestLineFocus(
        [
          ['getsItRight', 'getting-there'],
          ['quick', 'yes'],
          ['steady', 'not-yet'],
          ['holdsNumbers', 'no-bar-yet'],
        ],
        'yes'
      )
    ).toEqual({ kind: 'line', line: 'steady', mark: 'not-yet' })
  })
  it('nothing to fix when every line that speaks says yes; not enough yet when none speaks', () => {
    const quiet = [
      ['getsItRight', 'not-enough-yet'],
      ['quick', 'not-enough-yet'],
      ['steady', 'not-enough-yet'],
      ['holdsNumbers', 'not-enough-yet'],
    ] as const
    expect(lowestLineFocus([...quiet], 'not-enough-yet')).toEqual({ kind: 'not-enough-yet' })
    expect(lowestLineFocus([...quiet], 'yes')).toEqual({ kind: 'nothing-to-fix' })
    expect(lowestLineFocus([['getsItRight', 'yes'], ...quiet.slice(1)], 'not-enough-yet')).toEqual({
      kind: 'nothing-to-fix',
    })
  })
  it('in the walk: Gets it right and Quick both getting there names Gets it right', () => {
    const answers: AnswerSpec[] = Array.from({ length: 30 }, (_, i) => ({
      pres: 'abacus',
      entry: 'clean',
      right: i % 10 < 7,
      spn: 6,
    }))
    const r = kidReportAsOf([session({ at: at(0), answers })], FAR)
    expect(r.getsItRight.state).toBe('getting-there')
    expect(r.quick.state).toBe('getting-there')
    expect(r.focus).toEqual({ kind: 'line', line: 'getsItRight', mark: 'getting-there' })
  })
})

describe('what is an answer, and what is right', () => {
  it('only counted first tries of round 0 in finished sessions; abandoned sessions are left out', () => {
    const s = session({
      at: at(0),
      answers: [
        { pres: 'linear' },
        { pres: 'linear', kind: 'retry', round: 1 },
        { pres: 'linear', kind: 'do_over', round: 1 },
        { pres: 'linear', practiceOnly: true },
        { pres: 'linear', voided: true },
        { pres: 'linear', legacy: true, kind: 'retry' },
        { pres: 'linear', legacy: true },
      ],
    })
    expect(answersOf(s)).toHaveLength(2)
    expect(readSession({ ...s, status: 'abandoned' })).toBeNull()
    expect(readSession({ ...s, status: 'in_progress' })).toBeNull()
  })

  it('right = correct, no help, and no refused digit where the pad kept a record', () => {
    const s = session({
      at: at(0),
      answers: [
        { pres: 'abacus', entry: 'clean' },
        { pres: 'abacus', entry: 'refused' },
        { pres: 'abacus', entry: 'clean', help: true },
        { pres: 'abacus', entry: 'clean', right: false },
        { pres: 'abacus' },
      ],
    })
    expect(answersOf(s)?.map((a) => [a.right, a.entryRecorded])).toEqual([
      [true, true],
      [false, true],
      [false, true],
      [false, true],
      [true, false],
    ])
  })

  it('Gets it right reads Linear always, Abacus and Visualize only with the pad record', () => {
    const s = session({
      at: at(0),
      answers: [
        ...linear(20, 20),
        { pres: 'abacus' },
        { pres: 'visualization' },
        { pres: 'abacus', entry: 'refused' },
        { pres: 'visualization', entry: 'clean' },
      ],
    })
    const r = kidReportAsOf([s], FAR)
    expect(r.getsItRight.tally).toEqual({ right: 21, of: 22 })
    expect(r.getsItRight.leftOut).toBe(2)
    expect(r.usual).toEqual({ right: 23, of: 24 })
  })

  it('Quick ignores tries under 1 s, over 300 s and idle-capped, and divides by the numbers', () => {
    const s = session({
      at: at(0),
      answers: [
        { pres: 'abacus', terms: 4, ms: 8000 },
        { pres: 'abacus', terms: 2, ms: 900 },
        { pres: 'abacus', terms: 2, ms: 301_000 },
        { pres: 'abacus', terms: 2, ms: 6000, idleCapped: true },
        { pres: 'abacus', terms: 2, ms: 300_000 },
      ],
    })
    expect(answersOf(s)?.map((a) => a.secondsPerNumber)).toEqual([2, null, null, null, 150])
  })
})

describe('rule 1: one window', () => {
  it('reads the last 20 finished sessions with an answer', () => {
    const history = Array.from({ length: 21 }, (_, i) =>
      session({ at: at(i), answers: linear(i === 0 ? 0 : 10, 10) })
    )
    history.push(session({ at: at(30), answers: [] }))
    history.push(session({ at: at(31), status: 'abandoned', answers: linear(0, 10) }))
    const r = kidReportAsOf(history, FAR)
    expect(r.window.sessions).toBe(20)
    expect(r.window.first).toBe(at(1))
    expect(r.getsItRight.tally).toEqual({ right: 200, of: 200 })
    expect(r.newerSpan).toEqual({ sessions: 10, first: at(11), last: at(20) })
    expect(r.olderSpan).toEqual({ sessions: 10, first: at(1), last: at(10) })
  })

  it('the report as of a moment depends only on the history up to it', () => {
    const history = Array.from({ length: 30 }, (_, i) =>
      session({ at: at(i), answers: linear(i % 3 === 0 ? 12 : 18, 20) })
    )
    const asOf = at(17) + 3600
    expect(kidReportAsOf(history, asOf)).toEqual(kidReportAsOf(history.slice(0, 18), asOf))
    expect(kidReportAsOf([...history].reverse(), asOf)).toEqual(kidReportAsOf(history, asOf))
  })
})

describe("Holds numbers in the head: the first setting is Flash's own starting dials", () => {
  const flash = (n: number, extra: Partial<AnswerSpec> = {}): AnswerSpec[] =>
    Array.from({ length: n }, () => ({ pres: 'flash_anzan', ...extra }))
  const EASIEST = { numbers: 2, perTermMs: 2000, sums: 1 }

  it('the starting dials, and an old row at level 1 (or with no level), are the first setting', () => {
    const r = kidReportAsOf(
      [
        session({
          at: at(0),
          answers: [...flash(10, { flashDials: EASIEST }), ...flash(5, { level: 1 }), ...flash(5)],
        }),
      ],
      FAR
    )
    expect(r.holdsNumbers.everPastFirstSetting).toBe(false)
    expect(r.holdsNumbers.state).toBe('not-enough-yet')
    expect(r.holdsNumbers.settings.map((s) => [s.setting.key, s.setting.words, s.of])).toEqual([
      ['dials:2:2000:1', '2 numbers, 2 seconds each, sums like 3 + 5', 10],
      ['level:1', '2 numbers, 1.5 seconds each', 10],
    ])
  })

  it('any one dial off the start is past it: sums, numbers, or seconds; an old row past level 1 too', () => {
    for (const extra of [
      { flashDials: { ...EASIEST, sums: 2 } },
      { flashDials: { ...EASIEST, numbers: 3 } },
      { flashDials: { ...EASIEST, perTermMs: 1500 } },
      { level: 2 },
    ]) {
      const r = kidReportAsOf([session({ at: at(0), answers: flash(20, extra) })], FAR)
      expect(r.holdsNumbers.everPastFirstSetting).toBe(true)
      expect(r.holdsNumbers.state).toBe('no-bar-yet')
    }
  })

  it('the words name each setting in full, never two under one name', () => {
    const r = kidReportAsOf(
      [
        session({
          at: at(0),
          answers: [...flash(3, { flashDials: EASIEST }), ...flash(2, { level: 1, right: false })],
        }),
      ],
      FAR
    )
    expect(kidReportWords(r)).toContain(
      'In these sessions: 2 numbers, 2 seconds each, sums like 3 + 5: 3 of 3 right; 2 numbers, 1.5 seconds each: 0 of 2 right.'
    )
    expect(kidReportWords(r)).not.toMatch(/first setting|old level|level 1/)
  })

  it('"ever" reaches back past the window', () => {
    const history = [
      session({ at: at(0), answers: flash(20, { level: 3 }) }),
      ...Array.from({ length: 20 }, (_, i) =>
        session({ at: at(1 + i), answers: flash(5, { flashDials: EASIEST }) })
      ),
    ]
    expect(kidReportAsOf(history, FAR).holdsNumbers.everPastFirstSetting).toBe(true)
  })

  it('a kid who never did Flash is told there are no Flash answers yet', () => {
    const r = kidReportAsOf([session({ at: at(0), answers: linear(20, 20) })], FAR)
    expect(kidReportWords(r)).toContain(
      'Holds numbers in the head: not enough yet. No Flash answers yet.'
    )
    expect(kidReportWords(r)).not.toMatch(/never past/)
  })
})

describe('rule 5: the hold survives a line falling silent', () => {
  it('0.82 yes, 0.78 held yes, silent, 0.78 again: still yes', () => {
    const flashOnly = (i: number) =>
      session({
        at: at(i),
        answers: Array.from({ length: 3 }, () => ({ pres: 'flash_anzan' as const })),
      })
    const history = [
      session({ at: at(0), answers: linear(82, 100) }),
      // 858 of 1100 = 0.78 together; 0.776 alone once the first leaves the window
      session({ at: at(1), answers: linear(776, 1000) }),
      ...Array.from({ length: 20 }, (_, i) => flashOnly(2 + i)),
      session({ at: at(30), answers: linear(78, 100) }),
    ]
    const steps = walkKidReport(history, FAR).map((s) => s.report.getsItRight)
    expect(steps[0].state).toBe('yes')
    expect(steps[1].share).toBeCloseTo(0.78)
    expect(steps[1].state).toBe('yes')
    expect(steps[20].share).toBeCloseTo(0.776)
    expect(steps[20].state).toBe('yes')
    expect(steps[21].state).toBe('not-enough-yet')
    expect(steps[22].share).toBeCloseTo(0.78)
    expect(steps[22].state).toBe('yes')
  })
})

describe('a move that stands out always speaks', () => {
  it('4 moves judged, one far behind: getting there, and it is the focus', () => {
    const four = MOVES.slice(0, 4)
    const sums = moveSums(Object.fromEntries(four.map((m, i) => [m, i === 0 ? 10 : 20])))
    const r = kidReportAsOf([session({ at: at(0), answers: sums })], FAR)
    expect(r.knowsTheMoves.judged).toHaveLength(4)
    expect(r.knowsTheMoves.state).toBe('getting-there')
    expect(r.focus).toMatchObject({ kind: 'move', move: { skillId: four[0] } })
    // 4 judged and none far behind: not enough yet
    const even = moveSums(Object.fromEntries(four.map((m) => [m, 20])))
    expect(kidReportAsOf([session({ at: at(0), answers: even })], FAR).knowsTheMoves.state).toBe(
      'not-enough-yet'
    )
  })
})

describe('times a grown-up corrected', () => {
  it('Quick reads a corrected time even where the idle cap would drop it; an omitted one is dropped', () => {
    const s = session({
      at: at(0),
      answers: [
        { pres: 'abacus', terms: 2, ms: 300_000, idleCapped: true, adjustedMs: 6000 },
        { pres: 'abacus', terms: 2, ms: 300_000, idleCapped: true },
      ],
    })
    expect(answersOf(s)?.map((a) => a.secondsPerNumber)).toEqual([3, null])
  })
})

describe('bad rows', () => {
  const good = (i: number) => session({ at: at(i), answers: linear(18, 20) })

  it('a session that cannot be read is left out whole, counted, never thrown', () => {
    const base = good(0)
    const bad: StoredSession[] = [
      { ...good(1), parts: 'not an array' },
      { ...good(2), results: { 0: 'x' } },
      { ...good(3), results: [...(good(3).results as unknown[]), null] },
      {
        ...good(4),
        results: (good(4).results as Record<string, unknown>[]).map((r, k) =>
          k === 0 ? { ...r, isCorrect: undefined } : r
        ),
      },
      { ...good(5), parts: [null] },
      { ...good(6), completedAt: null },
      {
        ...good(7),
        results: [{ ...(good(7).results as object[])[0], partNumber: 9, partIndex: 9 }],
      },
    ]
    for (const b of bad) expect(readSession(b)).toMatchObject({ unreadable: true })
    const r = kidReportAsOf([base, ...bad], FAR)
    expect(r.window.sessions).toBe(1)
    expect(r.getsItRight.tally).toEqual({ right: 18, of: 20 })
    expect(r.unreadableSessions).toBe(bad.length)
    expect(kidReportWords(r)).toContain(
      `${bad.length} sessions could not be read and are left out.`
    )
    const one = kidReportAsOf([base, bad[0]], FAR)
    expect(kidReportWords(one)).toContain('1 session could not be read and is left out.')
    // An unreadable session takes no place in the window
    const many = [
      ...Array.from({ length: 20 }, (_, i) => good(i)),
      ...bad.map((b, k) => ({ ...b, completedAt: at(100 + k) })),
    ]
    expect(kidReportAsOf(many, FAR).window.sessions).toBe(20)
  })
})

describe('two sessions sharing a completion time', () => {
  it('both are read, in one order whatever the input order', () => {
    const a = session({ id: 'aaaa-1', at: at(0), answers: linear(20, 20) })
    const b = session({ id: 'bbbb-2', at: at(0), answers: linear(10, 20) })
    const ab = walkKidReport([a, b], FAR)
    const ba = walkKidReport([b, a], FAR)
    expect(ab.map((s) => s.sessionId)).toEqual(['aaaa-1', 'bbbb-2'])
    expect(ba).toEqual(ab)
    expect(ab[1].report.window.sessions).toBe(2)
    expect(ab[1].report.getsItRight.tally).toEqual({ right: 30, of: 40 })
  })
})
