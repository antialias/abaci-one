/**
 * @vitest-environment node
 *
 * Pace is arithmetic's (K7 review D): its planner sizes a part by the kid's
 * pace, so a read try in the history must not move it. Adding read tries to
 * a kid's sessions, and a session of read tries only, leaves the pace and
 * arithmetic's plan for that kid byte-identical.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import { READ_VALUES, readRowOf } from './fixtures/three-kind-plan'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from './journey-simulator/EphemeralDatabase'

vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async () => null,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { classifyAttemptTiming } = await import('@/lib/curriculum/timing/effective-time')
const { getPaceAssessment, getTimingReviewData } = await import('@/lib/curriculum/progress-manager')

const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')

/** Arithmetic's plan for the kid, ids masked */
async function arithmeticPlan(playerId: string): Promise<string> {
  const originalRandom = Math.random
  Math.random = new SeededRandom(7).createMathRandomMock()
  try {
    const plan = (await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: {
        parts: ['abacus', 'visualization', 'linear'].map((presentation) => ({
          kind: 'arithmetic',
          presentation,
          share: 1,
          gameAfter: true,
        })),
      },
      problemGenerationMode: 'adaptive-bkt',
    })) as SessionPlan
    await getCurrentEphemeralDb()
      .delete(schema.sessionPlans)
      .where(eq(schema.sessionPlans.id, plan.id))
    return JSON.stringify(
      {
        parts: plan.parts.map((p) => ({
          ...p,
          slots: p.slots.map(({ slotId: _id, ...rest }) => rest),
        })),
        estimatedProblemCount: plan.estimatedProblemCount,
        avgTimePerProblemSeconds: plan.avgTimePerProblemSeconds,
      },
      null,
      0
    )
  } finally {
    Math.random = originalRandom
  }
}

/** Slow read tries (so a reader that took them would see them), one of them 8 hours (Tier-1) */
function readTries(): SlotResult[] {
  return READ_VALUES.map((v, i) =>
    readRowOf(i, i % 2 ? v : v + 1, 10 * i, 0, i === 0 ? 28_860_000 : 40_000 + 1000 * i)
  )
}

describe('pace reads arithmetic tries only (D)', () => {
  let ephemeralDb: EphemeralDbResult
  let playerId = ''

  beforeAll(async () => {
    vi.setSystemTime(FROZEN_NOW)
    ephemeralDb = createEphemeralDatabase()
    setCurrentEphemeralDb(ephemeralDb.db)
    await ephemeralDb.db
      .insert(schema.users)
      .values({ id: 'pace-user', guestId: 'guest-pace', createdAt: FROZEN_NOW })
    const profile = TEST_PROFILES.find((p) => p.name === '🟢 Progressing Nicely')!
    const originalRandom = Math.random
    Math.random = new SeededRandom(1000).createMathRandomMock()
    try {
      playerId = (await seedStudent(profile, 'pace-user')).playerId
    } finally {
      Math.random = originalRandom
    }
  }, 300_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    ephemeralDb?.cleanup()
    vi.useRealTimers()
  })

  it('read tries in the history leave the pace and the plan byte-identical', async () => {
    const db = getCurrentEphemeralDb()
    const sessions = await db
      .select()
      .from(schema.sessionPlans)
      .where(eq(schema.sessionPlans.playerId, playerId))
    const finished = sessions.filter((s) => s.status === 'completed')
    expect(finished.length).toBeGreaterThan(0)

    const paceBefore = await getPaceAssessment(playerId)
    const planBefore = await arithmeticPlan(playerId)

    // Every finished session gets read tries, and one more session has only read tries
    for (const s of finished) {
      await db
        .update(schema.sessionPlans)
        .set({ results: [...(s.results as SlotResult[]), ...readTries()] })
        .where(eq(schema.sessionPlans.id, s.id))
    }
    const newest = finished.reduce((a, b) =>
      (a.completedAt?.getTime() ?? 0) > (b.completedAt?.getTime() ?? 0) ? a : b
    )
    await db.insert(schema.sessionPlans).values({
      ...newest,
      id: 'read-only-session',
      results: readTries(),
      completedAt: new Date(FROZEN_NOW.getTime() - 60_000),
    })

    expect(await getPaceAssessment(playerId)).toEqual(paceBefore)
    expect(await arithmeticPlan(playerId)).toBe(planBefore)
  }, 300_000)

  it("timing review lists no read try, and its pace is the planner's", async () => {
    // The 8-hour read try would be flagged if the review took it
    expect(classifyAttemptTiming(readTries()[0]).tier).toBe('tier1')
    const review = await getTimingReviewData(playerId)
    expect(review.assessment).toEqual(await getPaceAssessment(playerId))
    for (const f of review.flagged) {
      expect(Array.isArray(f.result.problem?.terms)).toBe(true)
    }
  }, 300_000)
})
