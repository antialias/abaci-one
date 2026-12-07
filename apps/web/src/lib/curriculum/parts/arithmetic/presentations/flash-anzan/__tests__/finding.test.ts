/**
 * How the next Flash session starts (A47 §4): each reason and the dials it
 * starts at, the newest reason winning, a grown-up's off silencing what
 * arose before it, the found level carried as everyday, and the old level
 * and an old `settings.level` nudge read as dials.
 */

import { describe, expect, it } from 'vitest'
import {
  boundsOf,
  everydayRunOf,
  FLASH_EASIEST,
  type FlashDials,
  type FlashFindingRun,
  type FlashRun,
  findingRunOf,
} from '../dials'
import { type FlashFindingSettings, type FlashHistorySession, findingOf } from '../finding'

const TENS = boundsOf(['basic.directAddition', 'tenComplements.9=10-1'])
const NO_TENS = boundsOf(['basic.directAddition'])

const NOW = '2026-12-06T12:00:00.000Z'
const RECENT = '2026-12-01T12:00:00.000Z' // 5 days before
const LONG_AGO = '2026-11-01T12:00:00.000Z' // 35 days before: 5 weeks
const BEFORE_RECENT = '2026-11-30T12:00:00.000Z'
const AFTER_RECENT = '2026-12-02T12:00:00.000Z'
const LATER = '2026-12-03T12:00:00.000Z'

function d(numbers: number, perTermMs: number, sums: number): FlashDials {
  return { numbers, perTermMs, sums } as FlashDials
}

function session(
  completedAt: string,
  run: FlashRun | null,
  extra: Partial<FlashHistorySession> = {}
): FlashHistorySession {
  return { completedAt, run, level: null, gaveUp: false, ...extra }
}

const FOUND_AT = '2026-11-20T12:00:00.000Z'
const found = (dials: FlashDials = d(5, 1000, 3)) => ({
  ...everydayRunOf(dials, TENS),
  lastHarder: 'perTermMs' as const,
  next: 'sums' as const,
  run: 6,
  missesInRow: 1,
  foundAt: FOUND_AT,
  foundBy: 'first' as const,
})

const unfinished: FlashFindingRun = {
  ...findingRunOf('first', FLASH_EASIEST, TENS),
  dials: d(4, 1500, 1),
  found: { numbers: true, perTermMs: false, sums: false },
  foothold: true,
  lastRight: d(4, 2000, 1),
}

describe('each reason and where it starts', () => {
  it.each<[string, FlashHistorySession[], FlashFindingSettings | null, object]>([
    [
      'first: no Flash yet → the easiest',
      [],
      null,
      { reason: 'first', dials: FLASH_EASIEST, foothold: false },
    ],
    [
      'hand: a dial changed by hand → the hand-set dials, a foothold first',
      [session(RECENT, found())],
      { dials: { numbers: 6, perTermMs: 1000, sums: 2, at: AFTER_RECENT } },
      { reason: 'hand', dials: d(6, 1000, 2), foothold: false },
    ],
    [
      'hand: an old settings.level nudge → the dials that level meant',
      [session(RECENT, found())],
      { level: { level: 6, at: AFTER_RECENT } },
      { reason: 'hand', dials: d(7, 1500, 3), foothold: false },
    ],
    [
      'gap: three weeks or more → one easier on each dial',
      [session(LONG_AGO, found())],
      null,
      { reason: 'gap', dials: d(4, 1500, 2), foothold: false },
    ],
    [
      'gave-up: a give-up last time → one easier on each dial',
      [session(RECENT, found(), { gaveUp: true })],
      null,
      { reason: 'gave-up', dials: d(4, 1500, 2), foothold: false },
    ],
    [
      'switch: a grown-up turned it on → the level shown',
      [session(RECENT, found())],
      { finding: { on: true, at: AFTER_RECENT } },
      { reason: 'switch', dials: d(5, 1000, 3), foothold: false },
    ],
    [
      'new-dials: Flash from before A47 → the old level’s dials',
      [session(RECENT, null, { level: 4 }), session(BEFORE_RECENT, null, { level: 2 })],
      null,
      { reason: 'new-dials', dials: d(5, 1500, 3), foothold: false },
    ],
  ])('%s', (_, history, settings, expected) => {
    const start = findingOf(history, settings, TENS, NOW)
    expect(start.reason).toBe((expected as { reason: string }).reason)
    expect(start.run).toMatchObject({ mode: 'finding', ...expected })
    expect(start.offByHand).toBe(false)
  })

  it('unfinished: carries on from where it stopped, found flags and foothold kept', () => {
    const start = findingOf([session(RECENT, unfinished)], null, TENS, NOW)
    expect(start.reason).toBe('unfinished')
    expect(start.run).toEqual({ ...unfinished, reason: 'unfinished' })
  })

  it('gap: says how many whole weeks, on the start and on its run (the card reads the run)', () => {
    const gap = findingOf([session(LONG_AGO, found())], null, TENS, NOW)
    expect(gap.gapWeeks).toBe(5)
    expect(gap.run).toMatchObject({ mode: 'finding', reason: 'gap', gapWeeks: 5 })
    const recent = findingOf([session(RECENT, found())], null, TENS, NOW)
    expect(recent.gapWeeks).toBeUndefined()
    expect(recent.run).not.toHaveProperty('gapWeeks')
  })

  it('unfinished: keeps how each dial was found last time, not the last start gap', () => {
    const stopped: FlashFindingRun = {
      ...unfinished,
      reason: 'gap',
      gapWeeks: 4,
      how: { numbers: { by: 'miss', at: 5 } },
    }
    const start = findingOf([session(RECENT, stopped)], null, TENS, NOW)
    expect(start.reason).toBe('unfinished')
    expect(start.run).toMatchObject({ how: { numbers: { by: 'miss', at: 5 } } })
    expect(start.run).not.toHaveProperty('gapWeeks')
  })

  it('the found level and how are the part where finding ended only: the next start carries neither', () => {
    const ended = {
      ...found(),
      found: { dials: d(5, 1000, 3), how: { numbers: { by: 'top' as const } } },
      gapWeeks: 4,
    }
    const start = findingOf([session(RECENT, ended)], null, TENS, NOW)
    expect(start.reason).toBeNull()
    expect(start.run).not.toHaveProperty('found')
    expect(start.run).not.toHaveProperty('foundBy')
    expect(start.run).not.toHaveProperty('gapWeeks')
  })

  it.each([
    ['20 days', '2026-11-16T12:00:00.000Z', null],
    ['21 days', '2026-11-15T12:00:00.000Z', 'gap'],
  ])('gap: %s since the last Flash → %s', (_, completedAt, reason) => {
    expect(findingOf([session(completedAt, found())], null, TENS, NOW).reason).toBe(reason)
  })

  it('one easier on each dial keeps within the bounds: no 7 + 8 without a ten-friend', () => {
    const start = findingOf(
      [session(LONG_AGO, { ...everydayRunOf(d(5, 1000, 3), NO_TENS) })],
      null,
      NO_TENS,
      NOW
    )
    expect(start.run.dials).toEqual(d(4, 1500, 1))
  })

  it('hand-set dials the kid’s skills cannot make are brought within the bounds', () => {
    const start = findingOf(
      [],
      { dials: { numbers: 7, perTermMs: 700, sums: 4, at: RECENT } },
      NO_TENS,
      NOW
    )
    expect(start).toMatchObject({ reason: 'hand', run: { dials: d(7, 700, 3) } })
  })

  it('a hand change before any Flash wins over first', () => {
    const start = findingOf(
      [],
      { dials: { numbers: 3, perTermMs: 1500, sums: 1, at: RECENT } },
      TENS,
      NOW
    )
    expect(start).toMatchObject({ reason: 'hand', run: { dials: d(3, 1500, 1), foothold: false } })
  })
})

describe('the level found', () => {
  it('no reason: everyday at the found level, its turn carried, the points afresh', () => {
    const start = findingOf([session(RECENT, found())], null, TENS, NOW)
    expect(start).toEqual({
      run: {
        mode: 'everyday',
        dials: d(5, 1000, 3),
        run: 0,
        missesInRow: 0,
        lastHarder: 'perTermMs',
        next: 'sums',
        bounds: TENS,
        foundAt: FOUND_AT,
      },
      reason: null,
      foundAt: FOUND_AT,
      offByHand: false,
    })
  })

  it('a hand change is spent once a Flash completes after it', () => {
    const start = findingOf(
      [session(RECENT, found())],
      { dials: { numbers: 6, perTermMs: 1000, sums: 2, at: BEFORE_RECENT } },
      TENS,
      NOW
    )
    expect(start.reason).toBeNull()
    expect(start.run.dials).toEqual(d(5, 1000, 3))
  })

  it('a grown-up’s on is spent once a Flash completes after it', () => {
    const start = findingOf(
      [session(RECENT, found())],
      { finding: { on: true, at: BEFORE_RECENT } },
      TENS,
      NOW
    )
    expect(start.reason).toBeNull()
  })

  it('an old nudge older than the newest session: the old level’s dials, as new-dials', () => {
    // Production's case: a kid with a stored settings.level and Flash since
    const start = findingOf(
      [session(RECENT, null, { level: 3 })],
      { level: { level: 6, at: BEFORE_RECENT } },
      TENS,
      NOW
    )
    expect(start).toMatchObject({ reason: 'new-dials', run: { dials: d(3, 1000, 3) } })
  })
})

describe('the newest reason wins', () => {
  it.each<[string, FlashHistorySession[], FlashFindingSettings, string, FlashDials]>([
    [
      'a grown-up’s on after a hand change: on, at the hand-set dials',
      [session(RECENT, found())],
      {
        dials: { numbers: 6, perTermMs: 1000, sums: 2, at: AFTER_RECENT },
        finding: { on: true, at: LATER },
      },
      'switch',
      d(6, 1000, 2),
    ],
    [
      'a hand change while finding is unfinished: the hand-set dials',
      [session(RECENT, unfinished)],
      { dials: { numbers: 3, perTermMs: 1000, sums: 1, at: AFTER_RECENT } },
      'hand',
      d(3, 1000, 1),
    ],
    [
      'a gap after a hand change: one easier than the hand-set dials',
      [session(LONG_AGO, found())],
      { dials: { numbers: 6, perTermMs: 1000, sums: 2, at: '2026-11-02T12:00:00.000Z' } },
      'gap',
      d(5, 1500, 1), // numbers first to 5, so sums has room back to 3 + 5
    ],
    [
      'a gap over an unfinished finding: one easier, a fresh finding',
      [session(LONG_AGO, unfinished)],
      {},
      'gap',
      d(3, 2000, 1),
    ],
  ])('%s', (_, history, settings, reason, dials) => {
    const start = findingOf(history, settings, TENS, NOW)
    expect(start.reason).toBe(reason)
    expect(start.run.dials).toEqual(dials)
    expect(start.run).toMatchObject({ mode: 'finding', reason })
  })

  it('a give-up and an unfinished finding from the same session: gave-up (the table’s order)', () => {
    const start = findingOf([session(RECENT, unfinished, { gaveUp: true })], null, TENS, NOW)
    expect(start.reason).toBe('gave-up')
    expect(start.run).toMatchObject({ dials: d(3, 2000, 1), found: { numbers: false } })
  })
})

describe('the off switch', () => {
  it('silences a reason that arose before it: everyday at the level shown, the "Off." line', () => {
    const start = findingOf(
      [session(RECENT, unfinished)],
      { finding: { on: false, at: AFTER_RECENT } },
      TENS,
      NOW
    )
    expect(start).toMatchObject({
      reason: null,
      offByHand: true,
      foundAt: null,
      run: { mode: 'everyday', dials: d(4, 1500, 1), run: 0, missesInRow: 0 },
    })
  })

  it('silences a reason that arose at the same moment', () => {
    const start = findingOf(
      [session(RECENT, unfinished)],
      { finding: { on: false, at: RECENT } },
      TENS,
      NOW
    )
    expect(start.reason).toBeNull()
  })

  it('silences first: a new kid at the easiest, everyday', () => {
    const start = findingOf([], { finding: { on: false, at: RECENT } }, TENS, NOW)
    expect(start).toMatchObject({
      reason: null,
      offByHand: true,
      run: { mode: 'everyday', dials: FLASH_EASIEST },
    })
  })

  it('silences a hand change before it, and runs at the hand-set dials', () => {
    const start = findingOf(
      [session(RECENT, found())],
      {
        dials: { numbers: 6, perTermMs: 1000, sums: 2, at: AFTER_RECENT },
        finding: { on: false, at: LATER },
      },
      TENS,
      NOW
    )
    expect(start).toMatchObject({
      reason: null,
      offByHand: true,
      run: { mode: 'everyday', dials: d(6, 1000, 2) },
    })
  })

  it.each<[string, FlashHistorySession[], FlashFindingSettings, string]>([
    [
      'a hand change after it',
      [session(RECENT, found())],
      {
        finding: { on: false, at: AFTER_RECENT },
        dials: { numbers: 6, perTermMs: 1000, sums: 2, at: LATER },
      },
      'hand',
    ],
    [
      'a gap that arose after it',
      [session(LONG_AGO, found())],
      { finding: { on: false, at: '2026-11-02T12:00:00.000Z' } },
      'gap',
    ],
  ])('holds until a new reason arises: %s', (_, history, settings, reason) => {
    expect(findingOf(history, settings, TENS, NOW).reason).toBe(reason)
  })

  it('a level found after the off shows the "Found on" line, not "Off."', () => {
    const start = findingOf(
      [session(RECENT, found())],
      { finding: { on: false, at: '2026-11-10T12:00:00.000Z' } },
      TENS,
      NOW
    )
    expect(start).toMatchObject({ reason: null, offByHand: false, foundAt: FOUND_AT })
  })

  it('a level found before the off shows "Off."', () => {
    const start = findingOf(
      [session(RECENT, found())],
      { finding: { on: false, at: '2026-11-25T12:00:00.000Z' } },
      TENS,
      NOW
    )
    expect(start).toMatchObject({ reason: null, offByHand: true, foundAt: FOUND_AT })
  })
})
