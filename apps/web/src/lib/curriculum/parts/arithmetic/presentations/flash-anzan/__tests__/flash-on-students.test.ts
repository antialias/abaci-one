/**
 * @vitest-environment node
 *
 * Flash on the seeded skill ladder (K8), on `EphemeralDatabase` through the
 * real planner: with its flag off, absent from `/offers` and a stored plan
 * part sits out `off`; on, the Beginner is not yet with the frontier's
 * sentence (C44) and the Advanced is ready, whatever
 * `linear_readiness.enabled` says; its part is the level's (terms and
 * pacing) on the linear-ready skills alone; its level climbs on its own
 * history.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import {
  createEphemeralDatabase,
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
const flagState = { flash: true, linearReadiness: false }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.flash_anzan'
      ? { enabled: flagState.flash, config: null }
      : key === 'linear_readiness.enabled'
        ? { enabled: flagState.linearReadiness, config: null }
        : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../../../plan/offers')
const { traceOf } = await import('../../../../../plan/trace')
const { arithmeticPlanner } = await import('../../../planner')

const FLASH = 'arithmetic:flash_anzan'
const plain = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})
const flash = (level?: number) => ({
  ...plain('flash_anzan'),
  ...(level !== undefined && { settings: { level: { level, at: '2000-01-01T00:00:00.000Z' } } }),
})

type FlashSessionPart = SessionPart & { level: number; pacing: { perTermMs: number } }
const flashPartOf = (parts: readonly SessionPart[]) =>
  parts.find((p) => p.presentation === 'flash_anzan') as FlashSessionPart | undefined

describe('Flash on the skill ladder (K8)', () => {
  let eph: EphemeralDbResult
  const ids = new Map<string, string>()
  let day = 1

  beforeAll(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'flash-user', guestId: 'guest-flash', createdAt: new Date() })
    for (const [i, name] of (['Beginner', 'Advanced'] as const).entries()) {
      const profile = TEST_PROFILES.find((p) => p.name === name)!
      const originalRandom = Math.random
      Math.random = new SeededRandom(500 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, 'flash-user')
        ids.set(name, playerId)
      } finally {
        Math.random = originalRandom
      }
    }
  }, 300_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  beforeEach(() => {
    flagState.flash = true
    flagState.linearReadiness = false
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  async function session(playerId: string, parts: unknown[], minutes = 10, override?: number) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: minutes,
      plan: { parts: parts as never },
      ...(override !== undefined && { overrideProblemsPerPart: override }),
    })
    return plan
  }

  async function drop(id: string) {
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, id))
  }

  it('flag off: absent from /offers; a stored plan part sits out `off`', async () => {
    flagState.flash = false
    const playerId = ids.get('Advanced')!
    const offers = await getOffers(playerId)
    expect(offers.kinds.map((k) => k.key)).not.toContain(FLASH)
    const plan = await session(playerId, [plain('abacus'), flash()])
    expect(plan.parts.map((p) => p.presentation)).toEqual(['abacus'])
    expect(traceOf(plan.summary)!.satOut).toEqual([{ key: FLASH, reason: 'off' }])
    await drop(plan.id)
  })

  it("publishes the explanation's learned skills as learnedSkillIds whatever the flags (multiply-divide §4)", async () => {
    const playerId = ids.get('Advanced')!
    const flashOn = await arithmeticPlanner.loadContext(playerId, new Date())
    flagState.flash = false
    const allOff = await arithmeticPlanner.loadContext(playerId, new Date())
    expect(allOff.flash).toBeNull()
    expect(allOff.listening).toBeNull()
    const learned = allOff.learnedSkillIds ?? new Set<string>()
    expect(learned.size).toBeGreaterThan(0)
    expect([...(flashOn.learnedSkillIds ?? [])].sort()).toEqual([...learned].sort())
    // Linear's membership set, Flash's, is inside it
    for (const id of flashOn.flash!.readySkillIds) expect(learned.has(id), id).toBe(true)
    expect(arithmeticPlanner.facts!(allOff).learnedSkillIds).toEqual([...allOff.learnedSkillIds!])
  })

  it('Beginner: not yet, with the frontier line', async () => {
    const offers = await getOffers(ids.get('Beginner')!)
    const offer = offers.kinds.find((k) => k.key === FLASH)!
    expect(offer).toMatchObject({ name: 'Flash', emoji: '⚡', family: 'head', startingMinutes: 2 })
    expect(offer.standing).toMatchObject({ state: 'not-yet', code: 'not-ready' })
    const reason = (offer.standing as { reason: string }).reason
    expect(reason).toMatch(/^opens when .+ are practiced and mastered\. \d+ of \d+ there\.$/)
    // The same line Linear gives with its flag on (C44 = C41)
    flagState.linearReadiness = true
    const linear = (await getOffers(ids.get('Beginner')!)).kinds.find(
      (k) => k.key === 'arithmetic:linear'
    )!
    expect(linear.standing).toEqual(offer.standing)
  })

  it('Advanced: ready, at level 1 of 9, 9 s an item, whatever the linear flag says', async () => {
    for (const linearReadiness of [false, true]) {
      flagState.linearReadiness = linearReadiness
      const offer = (await getOffers(ids.get('Advanced')!)).kinds.find((k) => k.key === FLASH)!
      expect(offer).toMatchObject({
        standing: { state: 'ready' },
        level: { level: 1, of: 9, label: '2 numbers, 1.5 seconds each' },
        secondsPerItem: 9,
        hasSettings: true,
      })
    }
  })

  it('a nudge to level 3: 3 terms a problem, 1000 ms a term, on the ready skills only', async () => {
    const playerId = ids.get('Advanced')!
    const ctx = await arithmeticPlanner.loadContext(playerId, new Date())
    const ready = ctx.flash!.readySkillIds
    expect(ready.size).toBeGreaterThan(0)

    const plan = await session(playerId, [plain('abacus'), flash(3)], 10)
    const part = flashPartOf(plan.parts)!
    expect(part).toMatchObject({
      kind: 'arithmetic',
      type: 'flash_anzan',
      useAbacus: false,
      level: 3,
      pacing: { perTermMs: 1000 },
    })
    // 5 minutes at 3 × 1 s + 6 s an item
    expect(part.slots).toHaveLength(Math.floor(300 / 9))
    for (const slot of part.slots) {
      expect(slot.problem!.terms).toHaveLength(3)
      for (const skill of slot.problem!.skillsRequired) expect(ready.has(skill)).toBe(true)
    }
    expect(traceOf(plan.summary)!.parts.find((p) => p.key === FLASH)?.level).toMatchObject({
      level: 3,
      label: '3 numbers, 1 second each',
    })
    await drop(plan.id)
  })

  it('level 8: 5 terms at 700 ms', async () => {
    const plan = await session(ids.get('Advanced')!, [flash(8)], 5, 3)
    const part = flashPartOf(plan.parts)!
    expect(part.level).toBe(8)
    expect(part.pacing).toEqual({ perTermMs: 700 })
    for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(5)
    await drop(plan.id)
  })

  it('climbs on its own history: 10 of 10 right at level 1 makes level 2', async () => {
    const playerId = ids.get('Advanced')!
    const plan = await session(playerId, [flash()], 5, 10)
    const part = flashPartOf(plan.parts)!
    expect(part.level).toBe(1)
    const results = part.slots.map(
      (slot, i) =>
        ({
          slotId: slot.slotId,
          partNumber: part.partNumber,
          slotIndex: i,
          problem: slot.problem,
          studentAnswer: slot.problem!.answer,
          isCorrect: true,
          responseTimeMs: 2000,
          skillsExercised: slot.problem!.skillsRequired,
          usedOnScreenAbacus: false,
          timestamp: new Date(),
          hadHelp: false,
          incorrectAttempts: 0,
          kind: 'first',
          round: 0,
          practiceOnly: false,
          evidence: null,
          payload: {
            kind: 'arithmetic',
            presentation: 'flash_anzan',
            level: 1,
            pacing: part.pacing,
          },
        }) as unknown as SlotResult
    )
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: new Date(Date.UTC(2026, 9, day++)), results })
      .where(eq(schema.sessionPlans.id, plan.id))
    const offer = (await getOffers(playerId)).kinds.find((k) => k.key === FLASH)!
    expect(offer.level?.level).toBe(2)
    const next = await session(playerId, [flash()], 5, 2)
    expect(flashPartOf(next.parts)!.level).toBe(2)
    expect(flashPartOf(next.parts)!.slots[0].problem!.terms).toHaveLength(3)
    await drop(next.id)
  })
})
