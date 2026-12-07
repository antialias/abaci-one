/**
 * Flash's give-up on the server (A48): the stored payload keeps `gaveUp`
 * only on a try with no answer (a skip), never on an answered one; through
 * the flow machine the try is a counted first try the engine takes as a
 * miss (the run steps easier) and its slot is not queued for the retry
 * rounds (a wrong answer's is); the next session's start reads `gave-up`
 * from the stored tries. Listening's and an abacus part's wrong tries queue
 * as before.
 */

import { describe, expect, it, vi } from 'vitest'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemSlot, SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'

vi.mock('server-only', () => ({}))

const { arithmeticKind } = await import('../../../server')
const { applyFlowEvent } = await import('@/lib/curriculum/session-flow')
const { buildConstraintsFromPracticingSkills } = await import('../../../plan')
const { boundsOf, everydayRunOf, findingRunOf, FLASH_FINDING } = await import('../dials')
const { flashProblemAt } = await import('../make')
const { flashPayloadOf } = await import('../server')
const { flashHistoryOf } = await import('../history')
const { findingOf } = await import('../finding')
const { isFlashGiveUp } = await import('../presentation')
type FlashDials = import('../dials').FlashDials
type FlashRun = import('../dials').FlashRun

const READY = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations']
const BOUNDS = boundsOf(READY)
const allowedSkills = buildConstraintsFromPracticingSkills(
  READY.map(
    (skillId) =>
      ({
        playerId: 'p',
        skillId,
        isPracticing: true,
        practiceLevel: 'visual',
      }) as PlayerSkillMastery
  )
).allowedSkills
const AT = '2026-12-06T10:00:00.000Z'
const HAND = { numbers: 3, perTermMs: 1000, sums: 3 } as FlashDials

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

function flashPart(run: FlashRun): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    pacing: { perTermMs: run.dials.perTermMs },
    slots: [0, 1, 2].map((i) => slotAt(i, run.dials)),
    flash: run,
  } as unknown as SessionPart
}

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

/** The first slot's try as the server stores it: its outcome, and a payload built by the kind */
function recorded(part: SessionPart, outcome: 'answered' | 'skipped', sent: object) {
  const slot = part.slots[0]
  const payload = flashPayloadOf(part, sent as never, slot, outcome)
  return {
    type: 'TRY_RECORDED' as const,
    row: {
      tryId: 'try-1',
      slotId: slot.slotId,
      partNumber: 1,
      slotIndex: 0,
      // The server's verdict: a try with no answer is wrong (record-try)
      isCorrect: false,
      responseTimeMs: 4000,
      timestamp: new Date(AT),
      kind: 'first',
      round: 0,
      practiceOnly: false,
      outcome,
      payload,
    } as unknown as SlotResult,
    try: {
      partIndex: 0,
      itemId: slot.slotId,
      kind: 'first' as const,
      round: 0,
      practiceOnly: false,
      isCorrect: false,
    },
  }
}

const SENT_GAVE_UP = { dialsShown: HAND, replays: 0, gaveUp: true }
const pendingOf = (patch: { partStates?: unknown }) =>
  (patch.partStates as Record<string, { retry?: { pendingRetries: { slotId: string }[] } }>)['0']
    .retry?.pendingRetries ?? []

describe('the stored payload (A48)', () => {
  const part = flashPart(findingRunOf('hand', HAND, BOUNDS))

  it('keeps gaveUp on a skip', () => {
    expect(flashPayloadOf(part, SENT_GAVE_UP as never, part.slots[0], 'skipped')).toMatchObject({
      presentation: 'flash_anzan',
      gaveUp: true,
    })
  })

  it('never on an answered try, whatever the screen says', () => {
    expect(
      flashPayloadOf(part, SENT_GAVE_UP as never, part.slots[0], 'answered')
    ).not.toHaveProperty('gaveUp')
  })

  it('nor when the screen did not say it (an old bundle’s skip)', () => {
    expect(
      flashPayloadOf(part, { dialsShown: HAND } as never, part.slots[0], 'skipped')
    ).not.toHaveProperty('gaveUp')
  })

  it('the kind’s snapshot builds it from the outcome sent', () => {
    const snap = arithmeticKind.snapshotOf!(
      part.slots,
      'slot-0',
      { outcome: 'skipped', answer: null, payload: SENT_GAVE_UP } as never,
      part
    )!
    expect(snap.payload).toMatchObject({ gaveUp: true })
    // No answer: the stored answer is the right total, as any skip's
    expect(snap.fields.studentAnswer).toBe(part.slots[0].problem!.answer)
  })
})

describe('the flow machine (A48)', () => {
  it('a give-up: a miss (the run steps easier), and its slot is not in the retry rounds', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS))
    const { patch } = applyFlowEvent(planOf(part), recorded(part, 'skipped', SENT_GAVE_UP))
    expect(patch.partStates).toMatchObject({ '0': { slotIndex: 1 } })
    const run = (patch.parts![0] as { flash?: FlashRun }).flash!
    expect(run.dials.numbers).toBeLessThan(HAND.numbers)
    expect(pendingOf(patch)).toEqual([])
  })

  it('a wrong answer, since A50, is not queued either: a Flash part has no rounds', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS))
    const { patch } = applyFlowEvent(
      planOf(part),
      recorded(part, 'answered', { dialsShown: HAND, replays: 0 })
    )
    expect(pendingOf(patch)).toEqual([])
  })

  it('a retry queued before A50 (a stored session) is served; a miss there ends it, its answer shown', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS))
    const slot0 = part.slots[0]
    const queued = {
      slotId: slot0.slotId,
      originalSlotIndex: 0,
      problem: slot0.problem!,
      epochNumber: 1,
      originalPurpose: slot0.purpose,
    }
    const stored = {
      slotIndex: 3,
      retry: {
        currentEpoch: 1,
        pendingRetries: [],
        currentEpochItems: [queued],
        currentRetryIndex: 0,
      },
    }
    // The stored round still shows its retry
    expect(arithmeticKind.expectedItem(part.slots, stored)).toMatchObject({
      slotId: slot0.slotId,
      epochNumber: 1,
    })
    const plan = { ...planOf(part), partStates: { '0': stored } } as SessionPlan
    const event = recorded(part, 'answered', { dialsShown: HAND, replays: 0 })
    const retryTry = { ...event.try, kind: 'retry' as const, round: 1 }
    const row = { ...event.row, kind: 'retry', round: 1, epochNumber: 1, isRetry: true }
    const { patch } = applyFlowEvent(plan, { ...event, row: row as SlotResult, try: retryTry })
    const after = (patch.partStates as Record<string, typeof stored>)['0']
    expect(pendingOf(patch)).toEqual([])
    expect(arithmeticKind.expectedItem(part.slots, after)).toBeNull()
    const tries = [{ ...retryTry, payload: row.payload }]
    expect(arithmeticKind.answerShown(tries, slot0.slotId)).toBe(true)
  })

  it('an abacus part’s skip is queued as before (the rule reads Flash’s own payload)', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS))
    const abacus = { ...part, type: 'abacus', presentation: 'abacus' } as SessionPart
    const event = recorded(part, 'skipped', SENT_GAVE_UP)
    const row = { ...event.row, payload: { kind: 'arithmetic', gaveUp: true } } as SlotResult
    const { patch } = applyFlowEvent(planOf(abacus), { ...event, row })
    expect(pendingOf(patch).map((p) => p.slotId)).toEqual(['slot-0'])
  })

  it('isFlashGiveUp: only a Flash try with no answer that says so', () => {
    const payload = { presentation: 'flash_anzan', gaveUp: true }
    expect(isFlashGiveUp({ outcome: 'skipped', payload })).toBe(true)
    expect(isFlashGiveUp({ outcome: 'answered', payload })).toBe(false)
    expect(isFlashGiveUp({ outcome: 'skipped', payload: { ...payload, gaveUp: false } })).toBe(
      false
    )
    expect(
      isFlashGiveUp({ outcome: 'skipped', payload: { ...payload, presentation: 'listening' } })
    ).toBe(false)
    expect(isFlashGiveUp({ payload })).toBe(false)
  })
})

describe('the next start reads it from the stored tries (A47 §4)', () => {
  /** A give-up stored on the part's slot `i` */
  function gaveUpAt(part: SessionPart, i: number): SlotResult {
    const slot = part.slots[i]
    return {
      ...recorded(part, 'skipped', SENT_GAVE_UP).row,
      tryId: `try-${i}`,
      slotId: slot.slotId,
      slotIndex: i,
      payload: flashPayloadOf(part, SENT_GAVE_UP as never, slot, 'skipped'),
    } as SlotResult
  }
  /** A right answer stored on the part's slot `i` */
  function rightAt(part: SessionPart, i: number): SlotResult {
    const slot = part.slots[i]
    return {
      ...recorded(part, 'answered', { dialsShown: HAND }).row,
      tryId: `try-${i}`,
      slotId: slot.slotId,
      slotIndex: i,
      isCorrect: true,
      payload: flashPayloadOf(part, { dialsShown: HAND } as never, slot),
    } as SlotResult
  }
  const historyOf = (part: SessionPart, results: SlotResult[]) =>
    flashHistoryOf([
      { id: 's1', status: 'completed', completedAt: new Date(AT), parts: [part], results },
    ])
  const NEXT_DAY = '2026-12-07T10:00:00.000Z'
  /** A session whose level is found, so only a give-up can turn finding on */
  const foundPart = () =>
    flashPart(everydayRunOf(HAND, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT }))

  it(`${FLASH_FINDING.giveUps} give-ups in a session: findingOf says gave-up, one step easier`, () => {
    const part = foundPart()
    const history = historyOf(part, [rightAt(part, 0), gaveUpAt(part, 1), gaveUpAt(part, 2)])
    expect(history).toHaveLength(1)
    expect(history[0].gaveUp).toBe(true)
    const start = findingOf(history, null, BOUNDS, NEXT_DAY)
    expect(start.reason).toBe('gave-up')
    expect(start.run.dials.numbers).toBeLessThan(HAND.numbers)
  })

  it('one give-up in a session is only a miss: the next start is everyday, at the same level', () => {
    const part = foundPart()
    const history = historyOf(part, [rightAt(part, 0), gaveUpAt(part, 1), rightAt(part, 2)])
    expect(history[0].gaveUp).toBe(false)
    const start = findingOf(history, null, BOUNDS, NEXT_DAY)
    expect(start.reason).toBeNull()
    expect(start.run.mode).toBe('everyday')
    expect(start.run.dials).toEqual(HAND)
  })

  it('one give-up in a run still finding: the next start carries on (unfinished), not gave-up', () => {
    const part = flashPart(findingRunOf('hand', HAND, BOUNDS))
    const history = historyOf(part, [gaveUpAt(part, 0)])
    expect(history[0]).toMatchObject({ gaveUp: false, run: { mode: 'finding' } })
    expect(findingOf(history, null, BOUNDS, NEXT_DAY).reason).toBe('unfinished')
  })

  it('gave-up and unfinished arising together: gave-up wins (the tie order)', () => {
    // Both arise from the newest session at the same moment: enough give-ups
    // in a run still finding. The order is the approved table's (TIE_ORDER in
    // finding.ts): gave-up before unfinished. To flip it, move 'unfinished'
    // before 'gave-up' in TIE_ORDER and change WHEN_BOTH here
    const WHEN_BOTH = 'gave-up' as const
    const run = findingRunOf('hand', HAND, BOUNDS)
    expect(run.mode).toBe('finding')
    const part = flashPart(run)
    const history = historyOf(part, [gaveUpAt(part, 0), gaveUpAt(part, 1)])
    expect(history[0]).toMatchObject({ gaveUp: true, run: { mode: 'finding' } })
    const start = findingOf(history, null, BOUNDS, NEXT_DAY)
    expect(start.reason).toBe(WHEN_BOTH)
    // The gave-up start: one step easier on each dial than where it stood
    expect(start.run.dials.numbers).toBeLessThan(HAND.numbers)
  })

  it('a session without one does not', () => {
    const part = foundPart()
    const history = historyOf(part, [rightAt(part, 0)])
    expect(history[0].gaveUp).toBe(false)
    expect(findingOf(history, null, BOUNDS, NEXT_DAY).reason).toBeNull()
  })
})
