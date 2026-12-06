/**
 * The server's step after a Flash try (A47): a counted first try on the
 * cursor moves the dials, and the next first-pass slot, when its dials are not
 * the engine's now, gets a problem made at them (down the fallback chain; a
 * slot is never left empty). Anything else changes nothing. Through the
 * arithmetic kind's `afterTry` and the flow machine, which writes `parts` only
 * for a kind that returns a part.
 */

import { describe, expect, it, vi } from 'vitest'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemSlot, SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import type { KindTry, KindTryRecord } from '../../../../kind'

vi.mock('server-only', () => ({}))
// A switch to make the generator fail at every dial (the fallback chain's end)
const starve = { on: false }
vi.mock('../../paced/problem', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../paced/problem')>()
  const { ProblemGenerationError } = await import('../../../../../problem-generator')
  return {
    ...real,
    problemOf: (constraints: never, cost: never) => {
      if (starve.on) throw new ProblemGenerationError('starved', constraints)
      return real.problemOf(constraints, cost)
    },
  }
})

const { arithmeticKind } = await import('../../../server')
const { applyFlowEvent } = await import('@/lib/curriculum/session-flow')
const { buildConstraintsFromPracticingSkills } = await import('../../../plan')
const { boundsOf, everydayRunOf, FLASH_EASIEST, findingRunOf, fits } = await import('../dials')
const { flashProblemAt } = await import('../make')
const { flashAfterTry } = await import('../server')
type FlashDials = import('../dials').FlashDials
type FlashRun = import('../dials').FlashRun

const READY = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations']
const BOUNDS = boundsOf(READY)
const { allowedSkills } = buildConstraintsFromPracticingSkills(
  READY.map(
    (skillId) =>
      ({
        playerId: 'p',
        skillId,
        isPracticing: true,
        practiceLevel: 'visual',
      }) as PlayerSkillMastery
  )
)
const AT = '2026-12-06T10:00:00.000Z'
/** The cursor after the first slot's try: the next first-pass slot is 1 */
const AT_1 = { slotIndex: 1, retry: undefined }

function slotAt(index: number, dials: FlashDials): ProblemSlot {
  const made = flashProblemAt(dials, { allowedSkills }, BOUNDS)!
  return {
    slotId: `slot-${index}`,
    index,
    purpose: 'focus',
    constraints: made.constraints,
    problem: made.problem,
    flash: made.dials,
  }
}

function flashPart(run: FlashRun | null, dials: FlashDials[]): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    pacing: { perTermMs: run?.dials.perTermMs ?? 1500 },
    slots: dials.map((d, i) => slotAt(i, d)),
    ...(run ? { flash: run } : { level: 2 }),
  } as unknown as SessionPart
}

function tryOf(
  slotIndex: number,
  isCorrect: boolean,
  over: Partial<KindTry> & { responseTimeMs?: number; payload?: object } = {}
): KindTry & KindTryRecord {
  const { responseTimeMs = 2000, payload = {}, ...t } = over
  return {
    partIndex: 0,
    itemId: `slot-${slotIndex}`,
    kind: 'first',
    round: 0,
    practiceOnly: false,
    isCorrect,
    ...t,
    result: {
      slotId: `slot-${slotIndex}`,
      isCorrect,
      responseTimeMs,
      timestamp: new Date(AT),
      practiceOnly: t.practiceOnly ?? false,
    } as never,
    outcome: 'answered',
    payload: { kind: 'arithmetic', ...payload },
  } as KindTry & KindTryRecord
}

const flashOf = (part: SessionPart | null) => (part as { flash?: FlashRun } | null)?.flash

describe('flashAfterTry (A47)', () => {
  const HAND = { numbers: 4, perTermMs: 1500, sums: 3 } as FlashDials

  it('a miss before a foothold: the run steps easier, the next slot is made anew at its dials', () => {
    const run = findingRunOf('hand', HAND, BOUNDS)
    const part = flashPart(run, [HAND, HAND, HAND])
    const after = flashAfterTry(part, AT_1, tryOf(0, false))!
    const moved = flashOf(after)!
    expect(moved.dials.numbers).toBeLessThan(HAND.numbers)
    expect(after.slots[1].flash).toEqual(moved.dials)
    expect(fits(after.slots[1].problem!, moved.dials)).toBe(true)
    expect(after.slots[1].slotId).toBe('slot-1')
    // The answered slot and the ones after the next keep their problems
    expect(after.slots[0]).toBe(part.slots[0])
    expect(after.slots[2]).toBe(part.slots[2])
  })

  it('a quick right answer from the easiest climbs; the next slot follows', () => {
    const run = findingRunOf('first', FLASH_EASIEST, BOUNDS)
    const part = flashPart(run, [FLASH_EASIEST, FLASH_EASIEST])
    const after = flashAfterTry(part, AT_1, tryOf(0, true))!
    const moved = flashOf(after)!
    expect(moved.dials).not.toEqual(FLASH_EASIEST)
    expect(after.slots[1].flash).toEqual(moved.dials)
    expect(fits(after.slots[1].problem!, moved.dials)).toBe(true)
  })

  it('dials unmoved and the next slot already at them: only the run is written', () => {
    const run = everydayRunOf(HAND, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })
    const part = flashPart(run, [HAND, HAND])
    const after = flashAfterTry(part, AT_1, tryOf(0, true))!
    expect(flashOf(after)).toMatchObject({ mode: 'everyday', dials: HAND })
    expect((flashOf(after) as { run: number }).run).toBeGreaterThan(0)
    expect(after.slots).toBe(part.slots)
  })

  it('the last slot answered: the run moves, no slot to make', () => {
    const run = findingRunOf('hand', HAND, BOUNDS)
    const part = flashPart(run, [HAND])
    const after = flashAfterTry(part, AT_1, tryOf(0, false))!
    expect(flashOf(after)!.dials).not.toEqual(HAND)
    expect(after.slots).toBe(part.slots)
  })

  it('a give-up is a miss whatever the answer', () => {
    const run = everydayRunOf(HAND, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })
    const part = flashPart(run, [HAND, HAND])
    const after = flashAfterTry(part, AT_1, tryOf(0, true, { payload: { gaveUp: true } }))
    expect(flashOf(after)).toMatchObject({ run: 0, missesInRow: 1 })
  })

  it('a retry, a practice-only try, a later round and a part from before A47 change nothing', () => {
    const run = findingRunOf('hand', HAND, BOUNDS)
    const part = flashPart(run, [HAND, HAND])
    expect(flashAfterTry(part, AT_1, tryOf(0, false, { kind: 'retry' }))).toBeNull()
    expect(flashAfterTry(part, AT_1, tryOf(0, false, { practiceOnly: true }))).toBeNull()
    expect(flashAfterTry(part, AT_1, tryOf(0, false, { round: 1 }))).toBeNull()
    expect(flashAfterTry(flashPart(null, [HAND, HAND]), AT_1, tryOf(0, false))).toBeNull()
  })

  it('no problem can be made even at the easiest: the slot keeps its problem', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const run = findingRunOf('hand', HAND, BOUNDS)
    const part = flashPart(run, [HAND, HAND])
    starve.on = true
    const after = flashAfterTry(part, AT_1, tryOf(0, false))!
    starve.on = false
    expect(flashOf(after)!.dials).not.toEqual(HAND)
    expect(after.slots[1]).toBe(part.slots[1])
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })

  it("arithmetic's afterTry answers only for a Flash part", () => {
    const run = findingRunOf('hand', HAND, BOUNDS)
    const part = flashPart(run, [HAND, HAND])
    expect(arithmeticKind.afterTry!(part, AT_1, [], tryOf(0, false))).not.toBeNull()
    const abacus = { ...part, type: 'abacus', presentation: 'abacus' } as SessionPart
    expect(arithmeticKind.afterTry!(abacus, AT_1, [], tryOf(0, false))).toBeNull()
  })
})

describe('the flow machine writes `parts` only for a kind that returns a part', () => {
  function planOf(part: SessionPart): SessionPlan {
    return {
      id: 'plan_1',
      playerId: 'player_1',
      status: 'in_progress',
      flowState: 'practicing',
      flowUpdatedAt: new Date(AT),
      flowVersion: 0,
      currentPartIndex: 0,
      parts: [part, { ...part, partNumber: 2 }],
      partStates: { '0': { slotIndex: 0 } },
      results: [],
      breaks: [],
      pauses: [],
    } as unknown as SessionPlan
  }
  const recorded = (isCorrect: boolean) => ({
    type: 'TRY_RECORDED' as const,
    row: {
      tryId: 'try-1',
      slotId: 'slot-0',
      partNumber: 1,
      slotIndex: 0,
      isCorrect,
      responseTimeMs: 2000,
      timestamp: new Date(AT),
      kind: 'first',
      round: 0,
      practiceOnly: false,
      payload: { kind: 'arithmetic', presentation: 'flash_anzan' },
    } as unknown as SlotResult,
    try: {
      partIndex: 0,
      itemId: 'slot-0',
      kind: 'first' as const,
      round: 0,
      practiceOnly: false,
      isCorrect,
    },
  })
  const HAND = { numbers: 4, perTermMs: 1500, sums: 3 } as FlashDials

  it('a Flash miss: the part is written with the try, its next slot made anew', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS), [HAND, HAND])
    const plan = planOf(part)
    const { patch } = applyFlowEvent(plan, recorded(false))
    expect(patch.partStates).toMatchObject({ '0': { slotIndex: 1 } })
    const written = patch.parts![0]
    expect(flashOf(written)!.dials).not.toEqual(HAND)
    expect(written.slots[1].flash).toEqual(flashOf(written)!.dials)
    // The other parts are passed through as they were
    expect(patch.parts![1]).toBe(plan.parts[1])
  })

  it('an abacus part: no `parts` in the patch', () => {
    const abacus = {
      ...flashPart(null, [HAND, HAND]),
      type: 'abacus',
      presentation: 'abacus',
    } as SessionPart
    const { patch } = applyFlowEvent(planOf(abacus), recorded(false))
    expect(patch).not.toHaveProperty('parts')
  })
})
