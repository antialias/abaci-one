/**
 * @vitest-environment node
 *
 * A Flash try that loses a write race (A47, plan §5 risk 2, review F8): the
 * row changes between the try's read and its write, so `withRowCas` reads
 * again and the flow machine runs the kind's `afterTry` again on the newer
 * row. One try is stored, the run moves once, and the next slot fits the
 * run's dials: the second decision replaces the first, nothing of the first
 * is written.
 */

import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { ProblemSlot, SessionPart, SessionPlan } from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { type FlashDials, type FlashRun, findingRunOf } from '../dials'
import { flashProblemAt } from '../make'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('@/lib/session-share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session-share')>()),
  revokeSharesForSession: vi.fn(async () => {}),
}))
vi.mock('@/lib/curriculum/progress-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/curriculum/progress-manager')>()),
  recordSkillAttemptsWithHelp: vi.fn(async () => []),
}))

const { recordTry } = await import('@/lib/curriculum/record-try')
const { getSessionPlan } = await import('@/lib/curriculum/session-planner')
const { arithmeticKind } = await import('../../../server')

const FIXED = new Date('2026-12-06T12:00:00.000Z')
const HAND = { numbers: 4, perTermMs: 1500, sums: 3 } as FlashDials
const BOUNDS = { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] } as FlashRun['bounds']
const ALLOWED = {
  basic: { directAddition: true, heavenBead: true, simpleCombinations: true },
} as ProblemSlot['constraints']['allowedSkills']

function flashPart(): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    pacing: { perTermMs: HAND.perTermMs },
    flash: findingRunOf('hand', HAND, BOUNDS),
    slots: [0, 1, 2].map((index): ProblemSlot => {
      const made = flashProblemAt(HAND, { allowedSkills: ALLOWED }, BOUNDS)!
      return {
        slotId: `p1s${index}`,
        index,
        purpose: 'focus',
        constraints: made.constraints,
        problem: made.problem,
        flash: made.dials,
      } as ProblemSlot
    }),
  } as unknown as SessionPart
}

async function insertPlan(playerId: string) {
  const id = `flash-race-${Math.random().toString(36).slice(2, 10)}`
  await getCurrentEphemeralDb()
    .insert(schema.sessionPlans)
    .values({
      id,
      playerId,
      targetDurationMinutes: 6,
      estimatedProblemCount: 3,
      avgTimePerProblemSeconds: 20,
      gameBreakSettings: {
        enabled: false,
        maxDurationMinutes: 5,
        selectionMode: 'kid-chooses',
        selectedGame: null,
      },
      parts: [flashPart()],
      summary: {} as SessionPlan['summary'],
      masteredSkillIds: [],
      status: 'in_progress',
      flowState: 'practicing',
      flowUpdatedAt: FIXED,
      flowVersion: 0,
      currentPartIndex: 0,
      results: [],
      adjustments: [],
      createdAt: FIXED,
      approvedAt: FIXED,
      startedAt: FIXED,
    })
  return id
}

describe('a Flash try that loses a write race (plan §5 risk 2)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'flash-race'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('runs afterTry again on the newer row and writes one valid step', async () => {
    const planId = await insertPlan(playerId)
    const before = (await getSessionPlan(planId))!
    const slot0 = (before.parts[0] as unknown as { slots: ProblemSlot[] }).slots[0]

    // Another writer bumps the row once, right after the try's first read
    const db = getCurrentEphemeralDb()
    const findFirst = db.query.sessionPlans.findFirst.bind(db.query.sessionPlans)
    let armed = true
    vi.spyOn(db.query.sessionPlans, 'findFirst').mockImplementation(((
      ...args: Parameters<typeof findFirst>
    ) =>
      findFirst(...args).then(async (row) => {
        if (armed && row) {
          armed = false
          await db
            .update(schema.sessionPlans)
            .set({ rowVersion: sql`${schema.sessionPlans.rowVersion} + 1` })
            .where(eq(schema.sessionPlans.id, planId))
        }
        return row
      })) as typeof findFirst)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const afterTry = vi.spyOn(arithmeticKind, 'afterTry')

    // A right answer at 4 numbers: finding steps numbers to 5
    await recordTry(planId, {
      tryId: '00000000-0000-4000-8000-000000000001',
      partIndex: 0,
      itemId: slot0.slotId,
      mode: 'first_or_retry',
      round: 0,
      outcome: 'answered',
      answer: slot0.problem!.answer,
      payload: { kind: 'arithmetic', termsRevealedAtMs: [700], dialsShown: HAND },
      timing: { responseTimeMs: 2000 },
      help: { hadHelp: false, incorrectAttempts: 0 },
    })

    expect(armed).toBe(false)
    expect(warn).toHaveBeenCalledWith('[withRowCas] lost a write race; re-reading', {
      planId,
      attempt: 1,
    })
    expect(afterTry).toHaveBeenCalledTimes(2)

    const after = (await getSessionPlan(planId))!
    expect(after.results).toHaveLength(1)
    const part = after.parts[0] as unknown as { flash: FlashRun; slots: ProblemSlot[] }
    // One step, from the stored run: numbers 4 → 5, nothing found yet
    expect(part.flash).toMatchObject({
      mode: 'finding',
      dials: { ...HAND, numbers: 5 },
      lastRight: HAND,
    })
    const next = part.slots[1]
    expect(next.flash).toEqual(part.flash.dials)
    expect(next.problem!.terms).toHaveLength(5)
    // The slot after it, untouched
    expect(part.slots[2]).toEqual(
      (before.parts[0] as unknown as { slots: ProblemSlot[] }).slots[2]
    )
  })
})
