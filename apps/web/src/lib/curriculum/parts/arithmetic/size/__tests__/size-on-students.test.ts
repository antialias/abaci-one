/**
 * @vitest-environment node
 *
 * Number size on the seeded skill ladder (N9.2), on `EphemeralDatabase`
 * through the real planner: with the flag off, no level and no stretch; on,
 * the Beginner is not ready (C87) and builds today's part; the Advanced
 * (made ready with `minTerms 0`) gets two stretch slots in a part of ten,
 * the part's `size`, and the ladder climbs on those tries alone, after
 * which Visualize may stretch; a kid's 3 rods cap Abacus at level 1. An
 * older tab's tries, recorded through the legacy `record` path, carry no
 * size, and the ladder skips that session.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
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
vi.mock('@/lib/session-share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session-share')>()),
  revokeSharesForSession: vi.fn(async () => {}),
}))
vi.mock('@/lib/curriculum/progress-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/curriculum/progress-manager')>()),
  // The legacy recording below leaves the kid's skills as seeded
  recordSkillAttemptsWithHelp: vi.fn(async () => []),
}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { size: true, config: { stretchShare: 0.2, minTerms: 0 } as unknown }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.number_size'
      ? { enabled: flagState.size, config: flagState.config }
      : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../../plan/offers')
const { traceOf } = await import('../../../../plan/trace')
const { arithmeticPlanner } = await import('../../planner')
const { stretchPayloadOf } = await import('../../server')
const { getCurrentProblemInfo } = await import('../../state')
const { sendRecord } = await import('@/test/fixtures/legacy-try-bodies')
const { getSessionPlan } = await import('@/lib/curriculum/session-planner')

const plain = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})

describe('number size on the skill ladder (N9.2)', () => {
  let eph: EphemeralDbResult
  const ids = new Map<string, string>()
  let day = 1

  beforeAll(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'size-user', guestId: 'guest-size', createdAt: new Date() })
    for (const [i, name] of (['Beginner', 'Advanced'] as const).entries()) {
      const profile = TEST_PROFILES.find((p) => p.name === name)!
      const originalRandom = Math.random
      Math.random = new SeededRandom(700 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, 'size-user')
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
    flagState.size = true
    flagState.config = { stretchShare: 0.2, minTerms: 0 }
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  async function session(playerId: string, parts: unknown[], minutes = 10, override?: number) {
    return generateSessionPlan({
      playerId,
      durationMinutes: minutes,
      plan: { parts: parts as never },
      ...(override !== undefined && { overrideProblemsPerPart: override }),
    })
  }

  /** The session completed with every first try right (or the first `wrong` stretch tries wrong) */
  async function complete(plan: SessionPlan, wrongStretch = 0) {
    let wrong = wrongStretch
    const results = plan.parts.flatMap((part: SessionPart) =>
      part.slots.map((slot, i) => {
        const isCorrect = !(slot.stretch && wrong-- > 0)
        return {
          slotId: slot.slotId,
          partNumber: part.partNumber,
          slotIndex: i,
          problem: slot.problem,
          studentAnswer: isCorrect ? slot.problem!.answer : slot.problem!.answer + 1,
          isCorrect,
          responseTimeMs: 4000,
          skillsExercised: slot.problem!.skillsRequired,
          usedOnScreenAbacus: false,
          timestamp: new Date(Date.UTC(2026, 9, day)),
          hadHelp: false,
          incorrectAttempts: 0,
          kind: 'first',
          round: 0,
          practiceOnly: false,
          // What the server's snapshotOf writes, whatever the tab sent
          payload: stretchPayloadOf(part, slot),
        } as unknown as SlotResult
      })
    )
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: new Date(Date.UTC(2026, 9, day++)), results })
      .where(eq(schema.sessionPlans.id, plan.id))
  }

  async function drop(id: string) {
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, id))
  }

  const offerOf = async (playerId: string, presentation: string) =>
    (await getOffers(playerId)).kinds.find((k) => k.key === `arithmetic:${presentation}`)!

  it('flag off: no level for the three, no stretch, no size', async () => {
    flagState.size = false
    const playerId = ids.get('Advanced')!
    expect((await offerOf(playerId, 'abacus')).level).toBeNull()
    const plan = await session(playerId, [plain('abacus')], 10, 10)
    expect(plan.parts[0]).not.toHaveProperty('size')
    expect(plan.parts[0].slots.some((s) => s.stretch)).toBe(false)
    expect(traceOf(plan.summary)!.parts[0].level).toBeNull()
    await drop(plan.id)
  })

  it('Beginner, flag on: not ready (C87); the part is the flag-off part', async () => {
    flagState.config = { stretchShare: 0.2, minTerms: 5 }
    const playerId = ids.get('Beginner')!
    const ctx = await arithmeticPlanner.loadContext(playerId, new Date())
    expect(ctx.size!.entries.abacus).toMatchObject({ ready: false })
    const offer = await offerOf(playerId, 'abacus')
    expect(offer.level).toMatchObject({ level: 1, of: 2, label: '2-digit numbers' })
    expect(offer.level!.note).toMatch(/^Wider numbers open/)

    const strip = (plan: SessionPlan) =>
      plan.parts.map(({ slots, ...rest }) => ({
        ...rest,
        slots: slots.map(({ slotId: _id, ...slot }) => slot),
      }))
    const build = async () => {
      const originalRandom = Math.random
      Math.random = new SeededRandom(42).createMathRandomMock()
      try {
        return await session(playerId, [plain('abacus')], 10)
      } finally {
        Math.random = originalRandom
      }
    }
    const on = await build()
    await drop(on.id)
    flagState.size = false
    const off = await build()
    await drop(off.id)
    expect(strip(on)).toEqual(strip(off))
  })

  it('Advanced, ready: 2 stretch slots in 10, 3 digits, solid skills; the part’s size', async () => {
    const playerId = ids.get('Advanced')!
    const ctx = await arithmeticPlanner.loadContext(playerId, new Date())
    const solid = ctx.size!.solidSkillIds
    expect(solid.size).toBeGreaterThan(0)
    expect(ctx.size!.entries.abacus).toEqual({ ready: true })

    const plan = await session(playerId, [plain('abacus')], 10, 10)
    const part = plan.parts[0]
    const wide = part.slots.filter((s) => s.stretch)
    expect(wide).toHaveLength(2)
    for (const slot of wide) {
      expect(slot).toMatchObject({ purpose: 'challenge', stretch: { digits: 3 } })
      const { terms, skillsRequired } = slot.problem!
      expect(terms[0]).toBeGreaterThanOrEqual(100)
      for (const term of terms) expect(Math.abs(term)).toBeLessThan(1000)
      for (const skill of skillsRequired) {
        expect(solid.has(skill) || skill === 'basic.directAddition').toBe(true)
      }
    }
    expect(part.size).toEqual({ level: 1, digits: 2, stretch: { digits: 3, count: 2 } })
    expect(traceOf(plan.summary)!.parts[0].level).toMatchObject({
      level: 1,
      of: 2,
      note: expect.stringMatching(/^Every fifth problem/),
    })
    await drop(plan.id)
  })

  it('the build time of a session with stretch slots against one without', async () => {
    const playerId = ids.get('Advanced')!
    const timed = async () => {
      const start = performance.now()
      const plan = await session(playerId, [plain('abacus'), plain('visualization')], 20)
      const ms = performance.now() - start
      await drop(plan.id)
      return {
        ms,
        stretch: plan.parts.flatMap((p) => p.slots).filter((s) => s.stretch).length,
        slots: plan.parts.flatMap((p) => p.slots).length,
      }
    }
    flagState.size = false
    const off = [await timed(), await timed(), await timed()]
    flagState.size = true
    const on = [await timed(), await timed(), await timed()]
    expect(on[0].stretch).toBeGreaterThan(0)
    const median = (xs: { ms: number }[]) => xs.map((x) => x.ms).sort((a, b) => a - b)[1]
    console.info(
      `[number-size] 20-minute Abacus + Visualize session: without stretch ${median(off).toFixed(0)} ms ` +
        `(${off[0].slots} slots), with ${on[0].stretch} stretch slots ${median(on).toFixed(0)} ms (${on[0].slots} slots)`
    )
  }, 120_000)

  it('an older tab’s stretch tries (the legacy record path) carry no size; the ladder skips that session', async () => {
    const playerId = ids.get('Advanced')!
    const plan = await session(playerId, [plain('abacus')], 10, 10)
    expect(plan.parts[0].slots.filter((s) => s.stretch)).toHaveLength(2)
    const at = new Date(Date.UTC(2026, 8, 1))
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'in_progress', flowState: 'practicing', approvedAt: at, startedAt: at })
      .where(eq(schema.sessionPlans.id, plan.id))
    for (let i = 0; i < 10; i++) {
      const current = (await getSessionPlan(plan.id))!
      const info = getCurrentProblemInfo(current)
      if (!info) break
      await sendRecord(plan.id, {
        slotId: info.slotId,
        slotIndex: info.originalSlotIndex,
        epochNumber: info.epochNumber,
        problem: info.problem,
        studentAnswer: info.problem.answer,
        isCorrect: true,
        responseTimeMs: 3000,
        skillsExercised: info.problem.skillsRequired,
        usedOnScreenAbacus: false,
        incorrectAttempts: 0,
        hadHelp: false,
        partIndex: current.currentPartIndex,
      })
    }
    const recorded = (await getSessionPlan(plan.id))!
    const stretchIds = new Set(plan.parts[0].slots.filter((s) => s.stretch).map((s) => s.slotId))
    const stretchRows = recorded.results.filter((r) => stretchIds.has(r.slotId))
    expect(stretchRows).toHaveLength(2)
    for (const row of stretchRows) expect(row.payload).toEqual({ kind: 'arithmetic' })
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: at })
      .where(eq(schema.sessionPlans.id, plan.id))
    try {
      const ctx = await arithmeticPlanner.loadContext(playerId, new Date())
      expect(ctx.size!.histories.abacus.map((h) => h.sessionId)).not.toContain(plan.id)
    } finally {
      await drop(plan.id)
    }
  })

  it('climbs on the stretch tries alone; then Visualize may stretch', async () => {
    const playerId = ids.get('Advanced')!
    // Five sessions of 2 stretch problems each, 9 of the 10 right
    for (let i = 0; i < 5; i++) {
      const plan = await session(playerId, [plain('abacus')], 10, 10)
      expect(plan.parts[0].size?.level).toBe(1)
      await complete(plan, i === 0 ? 1 : 0)
    }
    const abacus = await offerOf(playerId, 'abacus')
    expect(abacus.level).toMatchObject({
      level: 2,
      label: '3-digit numbers',
      note: 'The widest numbers this practice has.',
    })
    const next = await session(playerId, [plain('abacus'), plain('visualization')], 10, 10)
    const [beads, head] = next.parts
    expect(beads.size).toEqual({ level: 2, digits: 3, stretch: null })
    expect(beads.slots.some((s) => s.stretch)).toBe(false)
    for (const slot of beads.slots) {
      expect(slot.constraints.digitRange).toEqual({ min: 1, max: 3 })
      expect(slot.constraints.sampleCandidates).toBe(120)
    }
    // Abacus's history is at 2: Visualize, ready with minTerms 0, stretches from 1
    expect(head.size).toMatchObject({ level: 1, stretch: { digits: 3 } })
    await drop(next.id)

    // Easier on this plan's Abacus: Visualize is held to Abacus's level, no wider
    const easier = { level: { level: 1, at: new Date().toISOString() } }
    const held = await session(
      playerId,
      [{ ...plain('abacus'), settings: easier }, plain('visualization')],
      10,
      10
    )
    expect(held.parts[0].size?.level ?? 1).toBe(1)
    expect(held.parts[1].slots.some((s) => s.stretch)).toBe(false)
    expect(held.parts[1]).not.toHaveProperty('size')
    expect(traceOf(held.summary)!.parts[1].level).toMatchObject({
      level: 1,
      max: 1,
      note: 'Visualize goes wider once Abacus has.',
    })
    await drop(held.id)
  }, 120_000)

  it('3 rods on the kid’s abacus: Abacus held at level 1, no stretch, C90', async () => {
    const playerId = ids.get('Beginner')!
    flagState.config = { stretchShare: 0.2, minTerms: 0 }
    await eph.db
      .insert(schema.playerAbacusIdentity)
      .values({ playerId, columns: 3, updatedAt: Date.now() })
    try {
      const offer = await offerOf(playerId, 'abacus')
      expect(offer.level).toMatchObject({ level: 1, max: 1 })
      expect(offer.level!.note).toMatch(/more than 3 rods/)
      const plan = await session(playerId, [plain('abacus')], 10, 10)
      expect(plan.parts[0].slots.some((s) => s.stretch)).toBe(false)
      expect(plan.parts[0]).not.toHaveProperty('size')
      await drop(plan.id)
    } finally {
      await eph.db
        .delete(schema.playerAbacusIdentity)
        .where(eq(schema.playerAbacusIdentity.playerId, playerId))
    }
  })
})
