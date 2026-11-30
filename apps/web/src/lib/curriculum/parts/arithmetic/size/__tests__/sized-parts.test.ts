/**
 * @vitest-environment node
 *
 * The planner's own build of parts at a chosen number size level
 * (`buildSizedParts`, N9.3; the debug route's `sizeLevel`): level 1 with its
 * stretch slots, level 2 at 3-digit numbers, Visualize alone held behind the
 * kid's Abacus as in production, and Linear's nudge kept beside its abacus
 * choice. Runs on `EphemeralDatabase` through the real load and `plan`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPart } from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))

const { buildSizedParts, SIZE_STEPS } = await import('../../planner')
const { setPracticingSkills } = await import('@/lib/curriculum/progress-manager')
const { updateFlag } = await import('@/lib/feature-flags')

type Presentation = 'abacus' | 'visualization' | 'linear'

/** The held parts a session has before they are built again (the fields the build reads) */
function held(presentations: Presentation[]): SessionPart[] {
  return presentations.map(
    (presentation, i) =>
      ({
        partNumber: i + 1,
        type: presentation,
        presentation,
        gameAfter: false,
        estimatedMinutes: 1,
      }) as unknown as SessionPart
  )
}

const widest = (part: SessionPart) =>
  Math.max(...part.slots.flatMap((s) => s.problem!.terms.map((t) => Math.abs(t))))

describe('buildSizedParts (N9.3)', () => {
  let eph: EphemeralDbResult
  let playerId = ''

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'sized'))
    await setPracticingSkills(playerId, ['basic.+1', 'basic.+2', 'basic.+3'])
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  it('the ladder has two steps', () => {
    expect(SIZE_STEPS).toBe(2)
  })

  it('level 1: Abacus at 2 digits, with stretch slots into 3 at their fixed places', async () => {
    const built = await buildSizedParts(playerId, held(['abacus']), {
      level: 1,
      share: 0.5,
      durationMinutes: 2,
      problemsPerPart: 4,
    })
    const part = built.get(1)!
    expect(part.size).toEqual({ level: 1, digits: 2, stretch: { digits: 3, count: 2 } })
    expect(part.slots.map((s) => s.stretch?.digits ?? null)).toEqual([null, 3, null, 3])
  }, 60_000)

  it('level 2 beside an Abacus part: all three at 3 digits, Linear keeping its nudge', async () => {
    // Linear on the visual coupling (its readiness flag off), so a new kid has it
    expect(await updateFlag('linear_readiness.enabled', { enabled: false })).toBe(true)
    const built = await buildSizedParts(playerId, held(['abacus', 'visualization', 'linear']), {
      level: 2,
      durationMinutes: 3,
      problemsPerPart: 2,
    })
    await updateFlag('linear_readiness.enabled', { enabled: true })
    expect([...built.keys()]).toEqual([1, 2, 3])
    for (const part of built.values()) {
      expect(part.size, part.presentation).toEqual({ level: 2, digits: 3, stretch: null })
      expect(widest(part)).toBeLessThan(1000)
    }
  }, 120_000)

  it("Visualize alone at level 2: held behind the kid's Abacus at level 1", async () => {
    const built = await buildSizedParts(playerId, held(['visualization']), {
      level: 2,
      durationMinutes: 2,
      problemsPerPart: 2,
    })
    const part = built.get(1)!
    expect(part.size).toBeUndefined()
    expect(widest(part)).toBeLessThan(100)
  }, 60_000)
})
