/**
 * The server times a level nudge (K7 review E2), for every kind: a part
 * whose `settings.level` is new or changed gets the server's now, whatever
 * `at` the browser sent; an unchanged level keeps its stored `at`.
 */

import { describe, expect, it, vi } from 'vitest'
import type {
  PlayerSessionPreferencesConfig,
  PracticePlan,
} from '@/db/schema/player-session-preferences'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))
const { mergePreferences } = await import('../preferences')
const { findingOf } = await import('../../parts/arithmetic/presentations/flash-anzan/finding')
const { boundsOf, everydayRunOf } = await import(
  '../../parts/arithmetic/presentations/flash-anzan/dials'
)

const SERVER_NOW = new Date('2026-11-28T12:00:00.000Z')
const STALE = '2000-01-01T00:00:00.000Z'
const STORED_AT = '2026-11-20T09:00:00.000Z'

function planWith(level: number | null, at: string): PracticePlan {
  return {
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true },
      {
        kind: 'read_abacus',
        presentation: 'static',
        share: 1,
        gameAfter: true,
        ...(level !== null && { settings: { level: { level, at } } }),
      },
    ],
  } as PracticePlan
}

function readLevelOf(prefs: PlayerSessionPreferencesConfig) {
  const part = prefs.plan?.parts.find((p) => p.kind === 'read_abacus')
  return (part?.settings as { level?: { level: number; at: string } } | undefined)?.level
}

const stored = (plan: PracticePlan) => ({ plan }) as PlayerSessionPreferencesConfig

describe("the server stamps a level nudge's time (E2)", () => {
  it("a changed level with a stale `at` is stored at the server's now", () => {
    const merged = mergePreferences(
      stored(planWith(3, STORED_AT)),
      { plan: planWith(4, STALE) },
      SERVER_NOW
    )
    expect(readLevelOf(merged)).toEqual({ level: 4, at: SERVER_NOW.toISOString() })
  })

  it("a new level (none stored) is stored at the server's now", () => {
    const merged = mergePreferences(
      stored(planWith(null, '')),
      { plan: planWith(2, STALE) },
      SERVER_NOW
    )
    expect(readLevelOf(merged)).toEqual({ level: 2, at: SERVER_NOW.toISOString() })
    const fresh = mergePreferences(null, { plan: planWith(2, STALE) }, SERVER_NOW)
    expect(readLevelOf(fresh)?.at).toBe(SERVER_NOW.toISOString())
  })

  it('an unchanged level keeps its stored `at`, whatever the browser sent', () => {
    const merged = mergePreferences(
      stored(planWith(3, STORED_AT)),
      { plan: planWith(3, STALE) },
      SERVER_NOW
    )
    expect(readLevelOf(merged)).toEqual({ level: 3, at: STORED_AT })
  })

  it('a save without a plan leaves the stored plan as it was', () => {
    const merged = mergePreferences(
      stored(planWith(3, STORED_AT)),
      { durationMinutes: 10 },
      SERVER_NOW
    )
    expect(readLevelOf(merged)).toEqual({ level: 3, at: STORED_AT })
  })
})

describe("the server stamps Flash's dials and switch (A47)", () => {
  type FlashSettings = {
    dials?: { numbers: number; perTermMs: number; sums: number; at: string; tap?: string }
    finding?: { on: boolean; at: string; tap?: string }
  }
  const flashPlan = (settings: FlashSettings): PracticePlan =>
    ({
      parts: [
        { kind: 'arithmetic', presentation: 'flash_anzan', share: 1, gameAfter: true, settings },
      ],
    }) as PracticePlan
  const flashOf = (prefs: PlayerSessionPreferencesConfig) =>
    prefs.plan?.parts[0].settings as FlashSettings
  const DIALS = { numbers: 4, perTermMs: 1000, sums: 3 }
  const NOW = SERVER_NOW.toISOString()

  it('changed dials and a flipped switch are stamped now; ones sent back untouched keep their time', () => {
    const before = stored(
      flashPlan({ dials: { ...DIALS, at: STORED_AT }, finding: { on: true, at: STORED_AT } })
    )
    const sent = flashPlan({
      dials: { ...DIALS, numbers: 5, at: STALE },
      finding: { on: true, at: STORED_AT },
    })
    // The browser's time is kept only as the tap's name (F1)
    expect(flashOf(mergePreferences(before, { plan: sent }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, numbers: 5, at: NOW, tap: STALE },
      finding: { on: true, at: STORED_AT },
    })
    const flipped = flashPlan({
      dials: { ...DIALS, at: STORED_AT },
      finding: { on: false, at: STALE },
    })
    expect(flashOf(mergePreferences(before, { plan: flipped }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, at: STORED_AT },
      finding: { on: false, at: NOW, tap: STALE },
    })
  })

  it('a level nudge repeating the stored level keeps its time, whatever `at` it carries (other kinds)', () => {
    const merged = mergePreferences(
      stored(planWith(3, STORED_AT)),
      { plan: planWith(3, STALE) },
      SERVER_NOW
    )
    expect(readLevelOf(merged)).toEqual({ level: 3, at: STORED_AT })
  })

  describe('a tap repeating a stored value is a new act (review F1)', () => {
    const LONG_AGO = '2026-10-01T09:00:00.000Z'
    const FINISHED = '2026-11-20T18:00:00.000Z'
    // The browser's placeholder time for a tap in this visit
    const TAPPED = '2026-11-28T11:59:00.000Z'
    const BOUNDS = boundsOf(['basic.directAddition', 'tenComplements.9=10-1'])
    const FOUND = { numbers: 6, perTermMs: 700, sums: 3 } as const
    const foundSession = {
      at: FINISHED,
      finished: true,
      run: {
        ...everydayRunOf(FOUND, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: FINISHED }),
      },
      level: null,
      gaveUp: false,
    }
    const startAfter = (before: FlashSettings, sent: FlashSettings, history = [foundSession]) => {
      const saved = flashOf(
        mergePreferences(stored(flashPlan(before)), { plan: flashPlan(sent) }, SERVER_NOW)
      )
      return findingOf(history, saved, BOUNDS, SERVER_NOW)
    }

    it('the switch stored on long ago, the level found since: turned on again, finding is on', () => {
      const before = { finding: { on: true, at: LONG_AGO } }
      expect(startAfter(before, before).reason).toBeNull()
      const start = startAfter(before, { finding: { on: true, at: TAPPED } })
      expect(start.reason).toBe('switch')
    })

    it('the switch stored off, a three-week gap turned finding on: turned off again, it is off', () => {
      const gapSession = { ...foundSession, at: '2026-11-01T18:00:00.000Z' }
      const before = { finding: { on: false, at: LONG_AGO } }
      expect(startAfter(before, before, [gapSession]).reason).toBe('gap')
      const start = startAfter(before, { finding: { on: false, at: TAPPED } }, [gapSession])
      expect(start.reason).toBeNull()
    })

    it('the same visit saving again sends the tap again: it keeps its time, the order of two taps stands', () => {
      const LATER = new Date('2026-11-28T12:05:00.000Z')
      // Switch off at 11:59, saved; then a dial at 12:01, saved with the switch's tap again
      const first = mergePreferences(
        stored(flashPlan({ finding: { on: true, at: LONG_AGO } })),
        { plan: flashPlan({ finding: { on: false, at: TAPPED } }) },
        SERVER_NOW
      )
      const DIAL_TAP = '2026-11-28T12:01:00.000Z'
      const second = flashOf(
        mergePreferences(
          first,
          {
            plan: flashPlan({
              finding: { on: false, at: TAPPED },
              dials: { numbers: 4, perTermMs: 1000, sums: 3, at: DIAL_TAP },
            }),
          },
          LATER
        )
      )
      expect(second.finding).toEqual({ on: false, at: NOW, tap: TAPPED })
      expect(second.dials).toMatchObject({ at: LATER.toISOString(), tap: DIAL_TAP })
      // The dial came after the off: finding is on for it
      expect(findingOf([foundSession], second, BOUNDS, LATER).reason).toBe('hand')
    })

    it('the dials stepped back to an old hand-set level: finding starts there', () => {
      const OLD = { numbers: 4, perTermMs: 1000, sums: 3 }
      const before = { dials: { ...OLD, at: LONG_AGO } }
      expect(startAfter(before, before).run.dials).toEqual(FOUND)
      const start = startAfter(before, { dials: { ...OLD, at: TAPPED } })
      expect(start).toMatchObject({ reason: 'hand', run: { mode: 'finding', dials: OLD } })
    })
  })

  it('new dials and a new switch (none stored) are stamped now', () => {
    const sent = flashPlan({ dials: { ...DIALS, at: STALE }, finding: { on: true, at: STALE } })
    expect(flashOf(mergePreferences(null, { plan: sent }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, at: NOW, tap: STALE },
      finding: { on: true, at: NOW, tap: STALE },
    })
  })
})
