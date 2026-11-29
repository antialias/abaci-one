/**
 * @vitest-environment node
 *
 * Flash's tries stay out of arithmetic's other readers (K8): its screen
 * paces its items (`autoPause` false), so its response times are not the
 * kid's pace. Adding Flash tries to a kid's sessions (each with a Flash
 * part, the tries recorded, not counted), and a session of Flash tries only,
 * leaves the pace, the timing review, the auto-pause statistics, the live
 * help and auto-pause thresholds scaled by complexity, and an
 * Abacus + Visualize plan for that kid byte-identical.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  calculateAutoPauseInfo,
  calculateComplexityScaledThresholds,
  calculateNormalizedResponseTimeStats,
} from '@/components/practice/autoPauseCalculator'
import { filterProblemsNeedingAttention } from '@/components/practice/sessionSummaryUtils'
import { getProgressiveAssistanceTiming } from '@/constants/helpTiming'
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
const { getPaceAssessment, getTimingReviewData } = await import('@/lib/curriculum/progress-manager')

const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')

/** An Abacus + Visualize plan for the kid, ids masked */
async function arithmeticPlan(playerId: string): Promise<string> {
  const originalRandom = Math.random
  Math.random = new SeededRandom(7).createMathRandomMock()
  try {
    const plan = (await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: {
        parts: ['abacus', 'visualization'].map((presentation) => ({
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
    return JSON.stringify({
      parts: plan.parts.map((p) => ({
        ...p,
        slots: p.slots.map(({ slotId: _id, ...rest }) => rest),
      })),
      estimatedProblemCount: plan.estimatedProblemCount,
      avgTimePerProblemSeconds: plan.avgTimePerProblemSeconds,
    })
  } finally {
    Math.random = originalRandom
  }
}

/**
 * A Flash part after a session's parts, and its tries as the recorder writes
 * them: arithmetic rows of the part, slow (so a reader that took them would
 * see them; one of them 8 hours, Tier-1), half wrong, payload Flash's,
 * evidence null
 */
function withFlash(parts: SessionPart[], results: SlotResult[], tag: string) {
  const partNumber = parts.length + 1
  const source = results.filter((r) => r.problem).slice(0, 6)
  const slots = source.map((r, i) => ({
    slotId: `${tag}-flash-${i}`,
    index: i,
    purpose: 'focus' as const,
    constraints: {},
    problem: r.problem,
  }))
  const flashPart = {
    kind: 'arithmetic',
    partNumber,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    slots,
    level: 3,
    pacing: { perTermMs: 1000 },
  } as unknown as SessionPart
  const tries = source.map(
    (r, i) =>
      ({
        ...r,
        tryId: `${tag}-try-${i}`,
        slotId: slots[i].slotId,
        itemId: slots[i].slotId,
        partNumber,
        slotIndex: i,
        isCorrect: i % 2 === 0,
        studentAnswer: i % 2 === 0 ? r.problem.answer : r.problem.answer + 1,
        responseTimeMs: i === 0 ? 28_860_000 : 40_000 + 1000 * i,
        kind: 'first',
        round: 0,
        practiceOnly: false,
        evidence: null,
        payload: {
          kind: 'arithmetic',
          presentation: 'flash_anzan',
          level: 3,
          pacing: { perTermMs: 1000 },
          termsRevealedAtMs: [700, 1700, 2700],
          replays: 0,
        },
      }) as unknown as SlotResult
  )
  return { parts: [...parts, flashPart], results: [...results, ...tries], tries }
}

describe("Flash tries stay out of arithmetic's pace (K8)", () => {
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

  it('Flash tries in the history leave the pace, the review and the plan byte-identical', async () => {
    const db = getCurrentEphemeralDb()
    const sessions = await db
      .select()
      .from(schema.sessionPlans)
      .where(eq(schema.sessionPlans.playerId, playerId))
    const finished = sessions.filter((s) => s.status === 'completed')
    expect(finished.length).toBeGreaterThan(0)

    const paceBefore = await getPaceAssessment(playerId)
    const reviewBefore = await getTimingReviewData(playerId)
    const planBefore = await arithmeticPlan(playerId)
    const allBefore = finished.flatMap((s) => s.results as SlotResult[])
    const autoPauseBefore = calculateAutoPauseInfo(allBefore)

    // Every finished session gets a Flash part and its tries, and one more
    // session has only Flash tries
    const added: SlotResult[] = []
    for (const s of finished) {
      const next = withFlash(s.parts as SessionPart[], s.results as SlotResult[], s.id)
      added.push(...next.tries)
      await db
        .update(schema.sessionPlans)
        .set({ parts: next.parts, results: next.results })
        .where(eq(schema.sessionPlans.id, s.id))
    }
    const newest = finished.reduce((a, b) =>
      (a.completedAt?.getTime() ?? 0) > (b.completedAt?.getTime() ?? 0) ? a : b
    )
    const only = withFlash([], newest.results as SlotResult[], 'only')
    await db.insert(schema.sessionPlans).values({
      ...newest,
      id: 'flash-only-session',
      parts: only.parts,
      results: only.tries,
      completedAt: new Date(FROZEN_NOW.getTime() - 60_000),
    })
    expect(added.length).toBeGreaterThan(0)

    expect(await getPaceAssessment(playerId)).toEqual(paceBefore)
    const review = await getTimingReviewData(playerId)
    expect(review.assessment).toEqual(reviewBefore.assessment)
    for (const f of review.flagged) {
      expect((f.result.payload as { presentation?: string } | undefined)?.presentation).not.toBe(
        'flash_anzan'
      )
    }
    expect(calculateAutoPauseInfo([...allBefore, ...added])).toEqual(autoPauseBefore)
    // The live help and auto-pause timers' thresholds (review F2): Flash
    // tries carry a complexity cost, so a reader that took them would move
    const flashHistory = [...allBefore, ...added]
    expect(added.filter((t) => t.problem?.generationTrace).length).toBeGreaterThan(0)
    expect(calculateNormalizedResponseTimeStats(flashHistory)).toEqual(
      calculateNormalizedResponseTimeStats(allBefore)
    )
    // A slow Flash answer is not a "would have auto-paused" problem
    const slowFlash = { ...added[0], isCorrect: true, hadHelp: false, responseTimeMs: 999_999 }
    const flagged = filterProblemsNeedingAttention(
      [{ result: slowFlash, slot: null, index: 0, part: {} as never, problemNumber: 1 }],
      1000
    )
    expect(flagged.flatMap((p) => p.reasons)).not.toContain('slow')
    const timing = getProgressiveAssistanceTiming(false)
    for (const cost of [1, 4, 12]) {
      expect(calculateComplexityScaledThresholds(flashHistory, timing, cost)).toEqual(
        calculateComplexityScaledThresholds(allBefore, timing, cost)
      )
    }
    expect(await arithmeticPlan(playerId)).toBe(planBefore)
  }, 300_000)
})
