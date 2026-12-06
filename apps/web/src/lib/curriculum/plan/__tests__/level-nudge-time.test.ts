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
    dials?: { numbers: number; perTermMs: number; sums: number; at: string }
    finding?: { on: boolean; at: string }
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

  it('changed dials and a flipped switch are stamped now; unchanged ones keep their time', () => {
    const before = stored(
      flashPlan({ dials: { ...DIALS, at: STORED_AT }, finding: { on: true, at: STORED_AT } })
    )
    const sent = flashPlan({
      dials: { ...DIALS, numbers: 5, at: STALE },
      finding: { on: true, at: STALE },
    })
    expect(flashOf(mergePreferences(before, { plan: sent }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, numbers: 5, at: NOW },
      finding: { on: true, at: STORED_AT },
    })
    const flipped = flashPlan({
      dials: { ...DIALS, at: STALE },
      finding: { on: false, at: STALE },
    })
    expect(flashOf(mergePreferences(before, { plan: flipped }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, at: STORED_AT },
      finding: { on: false, at: NOW },
    })
  })

  it('new dials and a new switch (none stored) are stamped now', () => {
    const sent = flashPlan({ dials: { ...DIALS, at: STALE }, finding: { on: true, at: STALE } })
    expect(flashOf(mergePreferences(null, { plan: sent }, SERVER_NOW))).toEqual({
      dials: { ...DIALS, at: NOW },
      finding: { on: true, at: NOW },
    })
  })
})
