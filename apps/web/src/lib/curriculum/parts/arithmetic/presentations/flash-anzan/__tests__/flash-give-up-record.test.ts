/**
 * @vitest-environment node
 *
 * Flash's give-up through the real write path (A48): `recordTry` stores a
 * skip whose payload says `gaveUp`, judged wrong, as a counted first try;
 * the run steps easier; the item is not asked again in the retry rounds;
 * its answer counts as shown (A17), so the dot offers no redo and the
 * server refuses one (409 `divulged`), whatever the screen sends. Since A50
 * a plain wrong answer goes the same way (a Flash part has no retry rounds);
 * a Listening part's wrong answer, by contrast, is queued and may be redone.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type {
  ProblemSlot,
  SessionPart,
  SessionPlan,
  SlotResultSubmission,
} from '@/db/schema/session-plans'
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
const { answerShownIn } = await import('@/lib/curriculum/parts/answer-shown')
const { normalizeTries } = await import('@/db/schema/session-plan-normalize')

const FIXED = new Date('2026-12-06T12:00:00.000Z')
const HAND = { numbers: 4, perTermMs: 1500, sums: 3 } as FlashDials
const BOUNDS = { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] } as FlashRun['bounds']
const ALLOWED = {
  basic: { directAddition: true, heavenBead: true, simpleCombinations: true },
} as ProblemSlot['constraints']['allowedSkills']

/** A Listening part of the same slots: a paced presentation that keeps its rounds */
function listeningPart(): SessionPart {
  return {
    ...flashPart(),
    type: 'listening',
    presentation: 'listening',
    level: 3,
    pacing: { gapMs: 500, perTermMs: 1400 },
    flash: undefined,
  } as unknown as SessionPart
}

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

async function insertPlan(playerId: string, part: SessionPart = flashPart()) {
  const id = `flash-give-up-${Math.random().toString(36).slice(2, 10)}`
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
      parts: [part],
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

type Slots = { flash: FlashRun; slots: ProblemSlot[] }
const partOf = (plan: SessionPlan) => plan.parts[0] as unknown as Slots
let tryNo = 0
const tryId = () => `00000000-0000-4000-8000-${String(++tryNo).padStart(12, '0')}`

function answered(slot: ProblemSlot, right: boolean) {
  return {
    tryId: tryId(),
    partIndex: 0,
    itemId: slot.slotId,
    mode: 'first_or_retry' as const,
    round: 0,
    outcome: 'answered' as const,
    answer: right ? slot.problem!.answer : slot.problem!.answer + 1,
    payload: { kind: 'arithmetic', termsRevealedAtMs: [700], dialsShown: slot.flash },
    timing: { responseTimeMs: 2000 },
    help: { hadHelp: false, incorrectAttempts: 0 },
  }
}

function gaveUp(slot: ProblemSlot) {
  return {
    tryId: tryId(),
    partIndex: 0,
    itemId: slot.slotId,
    mode: 'first_or_retry' as const,
    round: 0,
    outcome: 'skipped' as const,
    answer: null,
    payload: {
      kind: 'arithmetic',
      termsRevealedAtMs: [700],
      dialsShown: slot.flash,
      replays: 0,
      gaveUp: true,
    },
    timing: { responseTimeMs: 6000 },
    help: { hadHelp: true, incorrectAttempts: 0 },
  }
}

/** A redo of `slot`, right: what a tapped dot would send */
function redo(slot: ProblemSlot) {
  return { ...answered(slot, true), mode: 'do_over' as const, round: undefined }
}

describe('a Flash give-up through recordTry (A48)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'flash-give-up'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('stored as a skip saying gaveUp, wrong, a miss that steps easier, never asked again, no redo', async () => {
    const planId = await insertPlan(playerId)
    const before = (await getSessionPlan(planId))!
    const slot0 = partOf(before).slots[0]

    await recordTry(planId, gaveUp(slot0))
    let plan = (await getSessionPlan(planId))!
    expect(plan.results).toHaveLength(1)
    const [stored] = normalizeTries(plan.id, plan.parts, plan.results)
    expect(stored).toMatchObject({ kind: 'first', isCorrect: false, outcome: 'skipped' })
    expect(stored.practiceOnly).toBe(false)
    expect(stored.payload).toMatchObject({ presentation: 'flash_anzan', gaveUp: true })
    // A miss before a foothold: one dial easier
    expect(partOf(plan).flash.dials.numbers).toBeLessThan(HAND.numbers)
    // Its answer was shown: the dot offers no redo, and the server refuses one
    expect(answerShownIn(plan.parts, plan.results, 0, slot0.slotId)).toBe(true)
    await expect(recordTry(planId, redo(slot0))).rejects.toMatchObject({
      name: 'SlotResultMismatchError',
      reason: 'divulged',
    })

    // The rest of the part, right: it ends with no retry round for the give-up
    for (const index of [1, 2]) {
      await recordTry(planId, answered(partOf(plan).slots[index], true))
      plan = (await getSessionPlan(planId))!
    }
    const tries = normalizeTries(plan.id, plan.parts, plan.results)
    expect(tries.map((t) => [t.itemId, t.kind])).toEqual([
      ['p1s0', 'first'],
      ['p1s1', 'first'],
      ['p1s2', 'first'],
    ])
    expect(plan.currentPartIndex).toBe(1)
  })

  it('a plain wrong answer (A50): wrong, the run steps easier, never asked again, no redo', async () => {
    const planId = await insertPlan(playerId)
    const before = (await getSessionPlan(planId))!
    const slot0 = partOf(before).slots[0]
    await recordTry(planId, answered(slot0, false))
    let plan = (await getSessionPlan(planId))!
    const [stored] = normalizeTries(plan.id, plan.parts, plan.results)
    expect(stored).toMatchObject({ kind: 'first', isCorrect: false, outcome: 'answered' })
    expect(partOf(plan).flash.dials.numbers).toBeLessThan(HAND.numbers)
    // Not queued; its answer was shown: no redo for credit, whatever the screen sends
    const state = (plan.partStates as Record<string, { retry?: { pendingRetries: unknown[] } }>)[
      '0'
    ]
    expect(state.retry?.pendingRetries ?? []).toEqual([])
    expect(answerShownIn(plan.parts, plan.results, 0, slot0.slotId)).toBe(true)
    await expect(recordTry(planId, redo(slot0))).rejects.toMatchObject({
      name: 'SlotResultMismatchError',
      reason: 'divulged',
    })
    // The rest of the part, right: it ends with no retry round
    for (const index of [1, 2]) {
      await recordTry(planId, answered(partOf(plan).slots[index], true))
      plan = (await getSessionPlan(planId))!
    }
    const tries = normalizeTries(plan.id, plan.parts, plan.results)
    expect(tries.map((t) => [t.itemId, t.kind])).toEqual([
      ['p1s0', 'first'],
      ['p1s1', 'first'],
      ['p1s2', 'first'],
    ])
    expect(plan.currentPartIndex).toBe(1)
  })

  it('a Listening wrong answer, by contrast: queued for the rounds and open to a redo', async () => {
    const planId = await insertPlan(playerId, listeningPart())
    const slot0 = partOf((await getSessionPlan(planId))!).slots[0]
    await recordTry(planId, answered(slot0, false))
    const plan = (await getSessionPlan(planId))!
    expect(normalizeTries(plan.id, plan.parts, plan.results)[0].payload).toMatchObject({
      presentation: 'listening',
    })
    expect(answerShownIn(plan.parts, plan.results, 0, slot0.slotId)).toBe(false)
    const pending = (
      plan.partStates as Record<string, { retry?: { pendingRetries: { slotId: string }[] } }>
    )['0'].retry?.pendingRetries
    expect(pending?.map((p) => p.slotId)).toEqual(['p1s0'])
    const { try: redone } = await recordTry(planId, redo(slot0))
    expect(redone).toMatchObject({ isCorrect: true })
  })

  it('a legacy body (a hand-made or very old client) on a Flash part is refused, nothing stored (A50 §1)', async () => {
    const planId = await insertPlan(playerId)
    const slot0 = partOf((await getSessionPlan(planId))!).slots[0]
    const problem = slot0.problem!
    // The legacy `record` body: no envelope, no payload, so no presentation
    const legacy = {
      tryId: tryId(),
      slotId: slot0.slotId,
      slotIndex: 0,
      epochNumber: 0,
      problem,
      studentAnswer: problem.answer + 1,
      isCorrect: false,
      responseTimeMs: 3000,
      skillsExercised: problem.skillsRequired,
      usedOnScreenAbacus: false,
      incorrectAttempts: 1,
      hadHelp: false,
      partIndex: 0,
    } as SlotResultSubmission
    await expect(recordTry(planId, { action: 'record', result: legacy })).rejects.toMatchObject({
      name: 'SlotResultMismatchError',
      reason: 'not_accepted',
    })
    // A legacy do-over, after a real wrong answer: refused the same way
    await recordTry(planId, answered(slot0, false))
    await expect(
      recordTry(planId, {
        action: 'record_redo',
        result: { ...legacy, tryId: tryId(), studentAnswer: problem.answer, isCorrect: true },
        redoContext: { originalPartIndex: 0, originalSlotIndex: 0, itemId: slot0.slotId },
      } as Parameters<typeof recordTry>[1])
    ).rejects.toMatchObject({ name: 'SlotResultMismatchError', reason: 'not_accepted' })
    const plan = (await getSessionPlan(planId))!
    expect(plan.results).toHaveLength(1)
    expect(answerShownIn(plan.parts, plan.results, 0, slot0.slotId)).toBe(true)
  })

  it('a legacy body on a Listening part is still taken, and queued as before', async () => {
    const planId = await insertPlan(playerId, listeningPart())
    const slot0 = partOf((await getSessionPlan(planId))!).slots[0]
    const problem = slot0.problem!
    await recordTry(planId, {
      action: 'record',
      result: {
        tryId: tryId(),
        slotId: slot0.slotId,
        slotIndex: 0,
        epochNumber: 0,
        problem,
        studentAnswer: problem.answer + 1,
        isCorrect: false,
        responseTimeMs: 3000,
        skillsExercised: problem.skillsRequired,
        usedOnScreenAbacus: false,
        incorrectAttempts: 1,
        hadHelp: false,
        partIndex: 0,
      } as SlotResultSubmission,
    })
    const plan = (await getSessionPlan(planId))!
    const pending = (
      plan.partStates as Record<string, { retry?: { pendingRetries: { slotId: string }[] } }>
    )['0'].retry?.pendingRetries
    expect(pending?.map((p) => p.slotId)).toEqual(['p1s0'])
  })
})
