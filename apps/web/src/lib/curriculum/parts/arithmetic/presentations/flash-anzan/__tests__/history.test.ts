/**
 * Flash's history (A47): the next start reads each session's run as its part
 * ended (an old session through its old level), and whether the kid gave up
 * more than once;
 * the shared ladder, which Listening reads, sees a new session as the old
 * level nearest its dials. Also the fallback chain a slot is made down.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SessionStatus, SlotResult } from '@/db/schema/session-plans'
import { boundsOf, everydayRunOf, type FlashDials, findingRunOf } from '../dials'
import { flashHistoryOf, flashLevelSessionsOf } from '../history'
import { sizeLevelSessionsOf } from '../../../size/history'
import { listeningLevelSessionsOf } from '../../listening/history'
import { pacedLevelSessionsOf } from '../../paced/history'
import { findingOf } from '../finding'
import { fallbackDialsOf } from '../make'

const AT = '2026-12-05T10:00:00.000Z'
const BOUNDS = boundsOf(['basic.directAddition'])

function rowOf(
  id: string,
  part: object,
  payloads: object[],
  completedAt: string | null = AT,
  status: SessionStatus = 'completed',
  /** Each try's time (a payload's `at`, else `AT`) */
  tryAt: (i: number) => string = () => AT
): Parameters<typeof flashHistoryOf>[0][number] {
  return {
    id,
    status,
    completedAt: completedAt ? new Date(completedAt) : null,
    parts: [
      {
        kind: 'arithmetic',
        partNumber: 1,
        type: 'flash_anzan',
        presentation: 'flash_anzan',
        slots: [],
        ...part,
      },
    ] as unknown as SessionPart[],
    results: payloads.map((payload, i) => ({
      slotId: `${id}-slot-${i}`,
      partNumber: 1,
      slotIndex: i,
      isCorrect: true,
      kind: 'first',
      round: 0,
      practiceOnly: false,
      timestamp: new Date(tryAt(i)),
      payload: { kind: 'arithmetic', presentation: 'flash_anzan', ...payload },
    })) as unknown as SlotResult[],
  }
}

describe('flashHistoryOf', () => {
  const dials = { numbers: 5, perTermMs: 1000, sums: 3 } as FlashDials
  const everyday = everydayRunOf(dials, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })

  it('a session from A47 on: its run; one from before: its old level', () => {
    const rows = [
      rowOf('new', { flash: everyday }, [
        { flash: dials },
        { flash: dials, gaveUp: true },
        { flash: dials, gaveUp: true },
      ]),
      rowOf('old', { level: 4 }, [{ level: 4 }]),
    ]
    expect(flashHistoryOf(rows)).toEqual([
      { at: AT, finished: true, run: everyday, level: null, gaveUp: true },
      { at: AT, finished: true, run: null, level: 4, gaveUp: false },
    ])
  })

  it('one give-up in a session is a miss like any other: the next start does not read it', () => {
    const rows = [
      rowOf('one', { flash: everyday }, [{ flash: dials }, { flash: dials, gaveUp: true }]),
    ]
    expect(flashHistoryOf(rows)).toEqual([
      { at: AT, finished: true, run: everyday, level: null, gaveUp: false },
    ])
  })

  it('skips a completed row with no completedAt, one without Flash and one with no counted first try', () => {
    const rows = [
      rowOf('open', { flash: everyday }, [{}], null),
      {
        ...rowOf('abacus', {}, [{}]),
        parts: [{ kind: 'arithmetic', type: 'abacus', presentation: 'abacus', slots: [] }] as never,
      },
      rowOf('none', { flash: everyday }, []),
      rowOf('kept', { flash: everyday }, [{}]),
    ]
    expect(flashHistoryOf(rows).map((s) => s.run)).toEqual([everyday])
  })

  it('the shared ladder reads a session from A47 on as its nearest old level', () => {
    const rows = [
      rowOf('new', { flash: everyday }, [{ flash: dials }]),
      rowOf(
        'finding',
        { flash: findingRunOf('first', { numbers: 2, perTermMs: 2000, sums: 1 }, BOUNDS) },
        [{}]
      ),
      rowOf('old', { level: 4 }, [{ level: 4 }]),
    ]
    expect(flashLevelSessionsOf(rows).map((s) => s.level)).toEqual([5, 1, 4])
  })
})

describe('a Flash session left unfinished still counts toward the next start (A49)', () => {
  const dials = { numbers: 5, perTermMs: 1000, sums: 3 } as FlashDials
  const everyday = everydayRunOf(dials, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })
  /** The kid's last Flash try, then the next session made (the abandon) the next morning */
  const LAST_TRY = '2026-12-05T10:05:00.000Z'
  const FIRST_TRY = '2026-12-05T10:01:00.000Z'
  const ABANDONED_AT = '2026-12-06T09:00:00.000Z'
  const NOW = '2026-12-06T09:00:01.000Z'
  const tryAt = (i: number) => (i === 0 ? FIRST_TRY : LAST_TRY)
  const left = (status: SessionStatus, part: object, payloads: object[]) =>
    rowOf(status, part, payloads, status === 'abandoned' ? ABANDONED_AT : null, status, tryAt)
  /** Still finding: numbers found (a miss at 4), sums still to find; the last start was a gap */
  const stopped = {
    ...findingRunOf('gap', { numbers: 3, perTermMs: 1500, sums: 1 }, BOUNDS),
    found: { numbers: true, perTermMs: false, sums: false },
    how: { numbers: { by: 'miss' as const, at: 4 } },
    foothold: true,
    lastRight: { numbers: 3, perTermMs: 1500, sums: 1 } as FlashDials,
    gapWeeks: 4,
  }

  it.each([
    'abandoned',
    'in_progress',
  ] as const)('a %s row with counted Flash tries is read, at its last try', (status) => {
    expect(flashHistoryOf([left(status, { flash: everyday }, [{}, {}])])).toEqual([
      { at: LAST_TRY, finished: false, run: everyday, level: null, gaveUp: false },
    ])
  })

  it('an unfinished one with no counted Flash first try is skipped', () => {
    const open = left('in_progress', { flash: everyday }, [{}, {}])
    const rows = [
      left('abandoned', { flash: everyday }, []),
      // Practice-only and an adult's exclusion: not counted, as for a completed one
      {
        ...open,
        results: [
          { ...open.results[0], practiceOnly: true },
          { ...open.results[1], source: 'teacher-excluded' },
        ] as SlotResult[],
      },
    ]
    expect(flashHistoryOf(rows)).toEqual([])
  })

  it.each([
    'deleted',
    'draft',
    'approved',
    'recency-refresh',
  ] as const)('a %s row is never read', (status) => {
    expect(flashHistoryOf([rowOf('x', { flash: everyday }, [{}], AT, status)])).toEqual([])
  })

  it('newest first by its time: an unfinished one by its last try, not by its completedAt', () => {
    const before = rowOf(
      'before',
      { flash: everyday },
      [{}],
      '2026-12-05T09:00:00.000Z',
      'completed',
      () => '2026-12-05T08:55:00.000Z'
    )
    const between = rowOf(
      'between',
      { level: 4 },
      [{ level: 4 }],
      '2026-12-05T12:00:00.000Z',
      'completed',
      () => '2026-12-05T11:55:00.000Z'
    )
    const sessions = flashHistoryOf([
      between,
      before,
      left('abandoned', { flash: stopped }, [{}, {}]),
    ])
    expect(sessions.map((s) => [s.at, s.finished])).toEqual([
      ['2026-12-05T11:55:00.000Z', true],
      [LAST_TRY, false],
      ['2026-12-05T08:55:00.000Z', true],
    ])
  })

  const BOTH = ['abandoned', 'in_progress'] as const

  it.each(
    BOTH
  )('an unfinished finding (%s) carries on next time, at its dials, without the last start’s gap', (status) => {
    const start = findingOf(
      flashHistoryOf([left(status, { flash: stopped }, [{}, {}])]),
      null,
      BOUNDS,
      NOW
    )
    expect(start.reason).toBe('unfinished')
    expect(start.run).toMatchObject({
      mode: 'finding',
      dials: stopped.dials,
      found: stopped.found,
      how: stopped.how,
      foothold: true,
    })
    expect(start.run).not.toHaveProperty('gapWeeks')
    expect(start.gapWeeks).toBeUndefined()
  })

  it.each(
    BOTH
  )('an unfinished everyday session (%s) starts at its dials, with nothing of its card', (status) => {
    const ended = {
      ...everyday,
      dials: { numbers: 6, perTermMs: 1000, sums: 3 } as FlashDials,
      foundBy: 'gap' as const,
      found: { dials, how: {} },
      gapWeeks: 3,
    }
    const start = findingOf(
      flashHistoryOf([left(status, { flash: ended }, [{}])]),
      null,
      BOUNDS,
      NOW
    )
    expect(start.reason).toBeNull()
    expect(start.run).toEqual(
      everydayRunOf(ended.dials, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })
    )
    expect(start.foundAt).toBe(AT)
  })

  it.each(BOTH)('two give-ups in an unfinished session (%s) turn finding on', (status) => {
    const start = findingOf(
      flashHistoryOf([left(status, { flash: everyday }, [{ gaveUp: true }, { gaveUp: true }])]),
      null,
      BOUNDS,
      NOW
    )
    expect(start.reason).toBe('gave-up')
  })

  it('a hand change after the last try, before the abandon, still stands', () => {
    const HAND = '2026-12-05T18:00:00.000Z'
    const settings = { dials: { numbers: 2, perTermMs: 2000, sums: 1, at: HAND } }
    const start = findingOf(
      flashHistoryOf([left('abandoned', { flash: stopped }, [{}, {}])]),
      settings,
      BOUNDS,
      NOW
    )
    expect(start.reason).toBe('hand')
    expect(start.run.dials).toEqual({ numbers: 2, perTermMs: 2000, sums: 1 })
  })

  it('a switch-off after the last try, before the abandon, silences the unfinished finding', () => {
    const OFF = '2026-12-05T18:00:00.000Z'
    const start = findingOf(
      flashHistoryOf([left('abandoned', { flash: stopped }, [{}, {}])]),
      { finding: { on: false, at: OFF } },
      BOUNDS,
      NOW
    )
    expect(start.reason).toBeNull()
    expect(start.offByHand).toBe(true)
    expect(start.run.dials).toEqual(stopped.dials)
  })

  it('a try whose time does not parse never drops the session: the others time it', () => {
    const row = left('abandoned', { flash: everyday }, [{}, {}, {}])
    ;(row.results[2] as { timestamp: unknown }).timestamp = 'not a time'
    expect(flashHistoryOf([row])).toEqual([
      { at: LAST_TRY, finished: false, run: everyday, level: null, gaveUp: false },
    ])
  })

  it('the gap counts from the last try, not from the abandon', () => {
    // Left open a month: the next session made today abandons it
    const row = rowOf(
      'old',
      { flash: everyday },
      [{}],
      NOW,
      'abandoned',
      () => '2026-10-31T10:00:00.000Z'
    )
    const start = findingOf(flashHistoryOf([row]), null, BOUNDS, NOW)
    expect(start.reason).toBe('gap')
    expect(start.gapWeeks).toBe(5)
  })

  it('the start screen (the old session still open) and the session made next agree', () => {
    const open = left('in_progress', { flash: stopped }, [{}, {}])
    const abandoned = left('abandoned', { flash: stopped }, [{}, {}])
    const earlier = rowOf('earlier', { flash: everyday }, [{}], '2026-12-01T10:00:00.000Z')
    const screen = flashHistoryOf([earlier, open])
    const session = flashHistoryOf([earlier, abandoned])
    expect(screen).toEqual(session)
    expect(findingOf(screen, null, BOUNDS, NOW)).toEqual(findingOf(session, null, BOUNDS, NOW))
  })

  it('the other readers read completed sessions only', () => {
    const threeParts = [
      { kind: 'arithmetic', partNumber: 1, type: 'flash_anzan', presentation: 'flash_anzan' },
      { kind: 'arithmetic', partNumber: 2, type: 'listening', presentation: 'listening' },
      { kind: 'arithmetic', partNumber: 3, type: 'abacus', presentation: 'abacus' },
    ]
    const sessionOf = (id: string, status: SessionStatus, completedAt: string | null) => ({
      id,
      status,
      completedAt,
      parts: threeParts as unknown as SessionPart[],
      results: [1, 2, 3].map((partNumber) => ({
        slotId: `${id}-${partNumber}`,
        partNumber,
        slotIndex: 0,
        isCorrect: true,
        kind: 'first',
        round: 0,
        practiceOnly: false,
        timestamp: new Date(LAST_TRY),
        payload: { kind: 'arithmetic', level: 4, size: { level: 2 } },
      })) as unknown as SlotResult[],
    })
    const rows = [
      sessionOf('done', 'completed', AT),
      sessionOf('left', 'abandoned', ABANDONED_AT),
      sessionOf('open', 'in_progress', null),
    ]
    const ids = (sessions: { sessionId: string }[]) => sessions.map((s) => s.sessionId)
    expect(ids(flashLevelSessionsOf(rows))).toEqual(['done'])
    expect(ids(listeningLevelSessionsOf(rows))).toEqual(['done'])
    expect(ids(pacedLevelSessionsOf(rows, { isPart: () => true, levelOf: () => 1 }))).toEqual([
      'done',
    ])
    expect(ids(sizeLevelSessionsOf(rows, 'abacus'))).toEqual(['done'])
    // Flash's next start reads all three
    expect(
      flashHistoryOf(rows)
        .map((s) => s.finished)
        .sort()
    ).toEqual([false, false, true])
  })
})

describe('every session is timed at its last Flash answer, finished or not (A50 §3)', () => {
  const dials = { numbers: 5, perTermMs: 1000, sums: 3 } as FlashDials
  const everyday = everydayRunOf(dials, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })
  /** The kid's last Flash answer; the session completes later (the parts after Flash) */
  const LAST_FLASH = '2026-12-05T10:05:00.000Z'
  const COMPLETED = '2026-12-05T10:30:00.000Z'
  /** A grown-up's change between the two */
  const BETWEEN = '2026-12-05T10:20:00.000Z'
  const NOW = '2026-12-06T09:00:00.000Z'
  const still = {
    ...findingRunOf('gap', { numbers: 3, perTermMs: 1500, sums: 1 }, BOUNDS),
    found: { numbers: true, perTermMs: false, sums: false },
    foothold: true,
  }
  const done = (part: object, tryAt: (i: number) => string = () => LAST_FLASH) =>
    rowOf('done', part, [{}, {}], COMPLETED, 'completed', tryAt)

  it('a completed session: its newest counted Flash first try, not its completedAt', () => {
    const row = done({ flash: everyday }, (i) =>
      i === 0 ? '2026-12-05T10:01:00.000Z' : LAST_FLASH
    )
    expect(flashHistoryOf([row])).toEqual([
      { at: LAST_FLASH, finished: true, run: everyday, level: null, gaveUp: false },
    ])
  })

  it('a completed session whose tries carry no time that parses: its completedAt', () => {
    const row = done({ flash: everyday }, () => 'not a time')
    expect(flashHistoryOf([row]).map((s) => s.at)).toEqual([COMPLETED])
  })

  it('a hand change after the last Flash answer, before the session completed, stands', () => {
    const settings = { dials: { numbers: 2, perTermMs: 2000, sums: 1, at: BETWEEN } }
    const start = findingOf(flashHistoryOf([done({ flash: everyday })]), settings, BOUNDS, NOW)
    expect(start.reason).toBe('hand')
    expect(start.run.dials).toEqual({ numbers: 2, perTermMs: 2000, sums: 1 })
  })

  it('a switch-on in that window stands', () => {
    const start = findingOf(
      flashHistoryOf([done({ flash: everyday })]),
      { finding: { on: true, at: BETWEEN } },
      BOUNDS,
      NOW
    )
    expect(start.reason).toBe('switch')
  })

  it('a switch-off in that window silences what the session left (its unfinished finding)', () => {
    const history = flashHistoryOf([done({ flash: still })])
    expect(findingOf(history, null, BOUNDS, NOW).reason).toBe('unfinished')
    const start = findingOf(history, { finding: { on: false, at: BETWEEN } }, BOUNDS, NOW)
    expect(start.reason).toBeNull()
    expect(start.offByHand).toBe(true)
  })

  it('the three-week gap counts from the last Flash answer', () => {
    // The last answer 21 days before now; the session completed a day later
    const row = rowOf(
      'old',
      { flash: everyday },
      [{}],
      '2026-11-15T10:00:00.000Z',
      'completed',
      () => '2026-11-14T09:00:00.000Z'
    )
    const start = findingOf(flashHistoryOf([row]), null, BOUNDS, '2026-12-05T09:00:00.000Z')
    expect(start.reason).toBe('gap')
    expect(start.gapWeeks).toBe(3)
  })

  it('newest first by the last Flash answer, completed and unfinished alike', () => {
    const early = rowOf(
      'early',
      { flash: everyday },
      [{}],
      '2026-12-05T12:00:00.000Z',
      'completed',
      () => '2026-12-05T09:00:00.000Z'
    )
    const open = rowOf(
      'open',
      { flash: still },
      [{}],
      null,
      'in_progress',
      () => '2026-12-05T10:00:00.000Z'
    )
    expect(flashHistoryOf([early, open]).map((s) => [s.at, s.finished])).toEqual([
      ['2026-12-05T10:00:00.000Z', false],
      ['2026-12-05T09:00:00.000Z', true],
    ])
  })
})

describe('fallbackDialsOf', () => {
  it('sums one step easier first, then one number fewer, down to the easiest offered', () => {
    expect(fallbackDialsOf({ numbers: 4, perTermMs: 700, sums: 3 }, BOUNDS)).toEqual([
      { numbers: 4, perTermMs: 700, sums: 3 },
      { numbers: 4, perTermMs: 700, sums: 1 },
      { numbers: 3, perTermMs: 700, sums: 1 },
      { numbers: 2, perTermMs: 700, sums: 1 },
    ])
  })

  it('starts from the nearest dials the bounds offer', () => {
    expect(fallbackDialsOf({ numbers: 7, perTermMs: 1000, sums: 4 }, BOUNDS)[0]).toEqual({
      numbers: 7,
      perTermMs: 1000,
      sums: 3,
    })
  })
})
