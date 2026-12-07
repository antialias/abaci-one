/**
 * @vitest-environment node
 *
 * The pad's record of a try's digits (practice-kinds A51) through the real
 * write path: the screen's envelope (`envelopeOfScreenTry`) into `recordTry`.
 * A well-formed `entry` is stored on the row's payload; an empty one is
 * stored as empty (present means recorded); a malformed one, or none, stores
 * none and the try is kept as it would be without it. The verdict, the
 * outcome, the retry queue, the skills and the evidence never move with it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type {
  GeneratedProblem,
  ProblemSlot,
  SessionPart,
  SessionPlan,
  SlotResult,
} from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import {
  everydayRunOf,
  type FlashDials,
  type FlashRun,
  findingRunOf,
} from '../presentations/flash-anzan/dials'
import { flashProblemAt } from '../presentations/flash-anzan/make'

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
const { getCurrentProblemInfo } = await import('@/lib/curriculum/parts/arithmetic/state')
const { envelopeOfScreenTry } = await import('@/lib/curriculum/try-wire')

const FIXED = new Date('2026-12-07T12:00:00.000Z')
let tryNo = 0
const tryId = () => `00000000-0000-4000-8000-${String(++tryNo).padStart(12, '0')}`

function problem(s: number): GeneratedProblem {
  return { terms: [s + 11, 4], answer: s + 15, skillsRequired: ['basic.directAddition'] }
}

function slots(): ProblemSlot[] {
  return [0, 1, 2].map(
    (s): ProblemSlot => ({
      slotId: `p0s${s}`,
      index: s,
      purpose: 'focus',
      constraints: {},
      problem: problem(s),
    })
  )
}

function abacusPart(): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'abacus',
    format: 'vertical',
    useAbacus: true,
    slots: slots(),
    estimatedMinutes: 2,
  }
}

/** A paced card (K10): its pad never refuses, so its record has erasures only */
function listeningPart(): SessionPart {
  return {
    ...abacusPart(),
    type: 'listening',
    presentation: 'listening',
    useAbacus: false,
    level: 3,
    pacing: { gapMs: 500, perTermMs: 1400 },
  } as unknown as SessionPart
}

const HAND = { numbers: 3, perTermMs: 1500, sums: 3 } as FlashDials
const BOUNDS = { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] } as FlashRun['bounds']
const ALLOWED = {
  basic: { directAddition: true, heavenBead: true, simpleCombinations: true },
} as ProblemSlot['constraints']['allowedSkills']

/** A Flash part (A47): each slot made at the hand's dials, its run finding the level unless `everyday` */
function flashPart(everyday = false): SessionPart {
  return {
    ...abacusPart(),
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    useAbacus: false,
    pacing: { perTermMs: HAND.perTermMs },
    flash: everyday ? everydayRunOf(HAND, BOUNDS) : findingRunOf('hand', HAND, BOUNDS),
    slots: [0, 1, 2].map((index): ProblemSlot => {
      const made = flashProblemAt(HAND, { allowedSkills: ALLOWED }, BOUNDS)!
      return {
        slotId: `p0s${index}`,
        index,
        purpose: 'focus',
        constraints: made.constraints,
        problem: made.problem,
        flash: made.dials,
      } as ProblemSlot
    }),
  } as unknown as SessionPart
}

async function insertPlan(playerId: string, part: SessionPart = abacusPart()) {
  const id = `entry-${Math.random().toString(36).slice(2, 10)}`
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

const planOf = async (planId: string) => (await getSessionPlan(planId))!

type Verdict = 'right' | 'wrong' | 'skip'

/**
 * The try the screen sends for what is shown now (`handleSubmit` /
 * `handleSkip`), through the screen's own wire; `entry` goes on the payload
 * as `ItemView`'s `tryPayloadOf` puts it, or not at all
 */
async function send(planId: string, verdict: Verdict, entry?: unknown) {
  return sendWith(planId, verdict, entry !== undefined ? { entry } : undefined)
}

/** The same, with these fields on the try's payload (none: no payload) */
async function sendWith(planId: string, verdict: Verdict, fields?: Record<string, unknown>) {
  const plan = await planOf(planId)
  const at = getCurrentProblemInfo(plan)!
  const skip = verdict === 'skip'
  const envelope = envelopeOfScreenTry(
    {
      tryId: tryId(),
      slotId: at.slotId,
      epochNumber: at.epochNumber,
      studentAnswer: verdict === 'wrong' ? at.problem.answer + 1 : at.problem.answer,
      responseTimeMs: 3000,
      usedOnScreenAbacus: false,
      incorrectAttempts: 0,
      hadHelp: skip,
      ...(skip ? { helpTrigger: 'manual' as const, outcome: 'skipped' as const } : {}),
      ...(fields !== undefined ? { payload: { kind: 'arithmetic', ...fields } } : {}),
    },
    { mode: 'first_or_retry', partIndex: plan.currentPartIndex }
  )
  return (await recordTry(planId, envelope)).plan
}

const WELL_FORMED = {
  refused: [
    { step: 0, after: '', digit: '9' },
    { step: 1, after: '', digit: '7' },
    { step: 1, after: '4', digit: '3' },
  ],
  backspaces: 2,
}

/** What a tab might send that is not a record: every one stores none */
const MALFORMED: Array<[string, unknown]> = [
  [
    'too many refusals',
    { refused: Array(9).fill({ step: 0, after: '1', digit: '2' }), backspaces: 0 },
  ],
  ['a non-digit after', { refused: [{ step: 0, after: '1a', digit: '2' }], backspaces: 0 }],
  [
    'an after too long',
    { refused: [{ step: 0, after: '1234567890123', digit: '2' }], backspaces: 0 },
  ],
  ['two digits', { refused: [{ step: 0, after: '1', digit: '23' }], backspaces: 0 }],
  ['no digit', { refused: [{ step: 0, after: '1', digit: '' }], backspaces: 0 }],
  ['a number for a digit', { refused: [{ step: 0, after: '1', digit: 2 }], backspaces: 0 }],
  [
    'an object for a digit',
    { refused: [{ step: 0, after: '1', digit: { d: '2' } }], backspaces: 0 },
  ],
  ['no step', { refused: [{ after: '1', digit: '2' }], backspaces: 0 }],
  ['a negative step', { refused: [{ step: -1, after: '1', digit: '2' }], backspaces: 0 }],
  ['a step past 20', { refused: [{ step: 21, after: '1', digit: '2' }], backspaces: 0 }],
  ['a fraction for a step', { refused: [{ step: 1.5, after: '1', digit: '2' }], backspaces: 0 }],
  ['a string for a step', { refused: [{ step: '1', after: '1', digit: '2' }], backspaces: 0 }],
  ['a refusal that is not an object', { refused: ['12'], backspaces: 0 }],
  ['refused not a list', { refused: 'x', backspaces: 0 }],
  ['negative backspaces', { refused: [], backspaces: -1 }],
  ['a string for the count', { refused: [], backspaces: '2' }],
  ['a fraction for the count', { refused: [], backspaces: 1.5 }],
  ['no count', { refused: [] }],
  ['null', null],
  ['a list', []],
  ['a string', 'refused'],
]

const lastRow = (plan: SessionPlan): SlotResult => plan.results[plan.results.length - 1]

/** A row without what differs between two plans' writes of the same try */
function comparable(r: SlotResult) {
  const { tryId: _t, timestamp: _ts, payload, ...rest } = r
  const { entry: _e, ...payloadRest } = (payload ?? {}) as Record<string, unknown>
  return { ...rest, payload: payloadRest }
}

describe('the pad’s record of a try’s digits through recordTry (A51)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'entry-record'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('stores a well-formed record on the row’s payload', async () => {
    const planId = await insertPlan(playerId)
    const plan = await send(planId, 'right', WELL_FORMED)
    expect(plan.results).toHaveLength(1)
    expect(lastRow(plan).payload).toEqual({ kind: 'arithmetic', entry: WELL_FORMED })
    // and it is what the database holds
    expect(lastRow(await planOf(planId)).payload?.entry).toEqual(WELL_FORMED)
  })

  it('stores only the fields it names', async () => {
    const planId = await insertPlan(playerId)
    const plan = await send(planId, 'right', {
      refused: [{ step: 0, after: '1', digit: '3', extra: 'x' }],
      backspaces: 0,
      extra: true,
    })
    expect(lastRow(plan).payload?.entry).toEqual({
      refused: [{ step: 0, after: '1', digit: '3' }],
      backspaces: 0,
    })
  })

  it('holds too many erasures to 99 and keeps the refusals', async () => {
    const planId = await insertPlan(playerId)
    const refused = [{ step: 1, after: '', digit: '7' }]
    const plan = await send(planId, 'right', { refused, backspaces: 150 })
    expect(lastRow(plan).payload?.entry).toEqual({ refused, backspaces: 99 })
  })

  it('keeps a stretch slot’s record beside its size', async () => {
    const part = abacusPart()
    part.size = { level: 2, digits: 2, stretch: { digits: 3, count: 1 } }
    part.slots[0] = { ...part.slots[0], stretch: { digits: 3 } }
    const planId = await insertPlan(playerId, part)
    const plan = await send(planId, 'right', WELL_FORMED)
    expect(lastRow(plan).payload).toEqual({
      kind: 'arithmetic',
      size: { level: 2, digits: 3 },
      entry: WELL_FORMED,
    })
  })

  it('keeps a Flash try’s record beside its dials', async () => {
    const planId = await insertPlan(playerId, flashPart())
    const entry = { refused: [], backspaces: 2 }
    const plan = await send(planId, 'right', entry)
    expect(lastRow(plan).payload).toMatchObject({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      flash: HAND,
      entry,
    })
  })

  it('stores an empty record as empty: present means recorded', async () => {
    const planId = await insertPlan(playerId)
    const plan = await send(planId, 'right', { refused: [], backspaces: 0 })
    expect(lastRow(plan).payload).toEqual({
      kind: 'arithmetic',
      entry: { refused: [], backspaces: 0 },
    })
  })

  it('stores none for a try that sent none (an older tab)', async () => {
    const planId = await insertPlan(playerId)
    const plan = await send(planId, 'right')
    expect(lastRow(plan).payload).toEqual({ kind: 'arithmetic' })
    expect(lastRow(plan).payload).not.toHaveProperty('entry')
  })

  it.each(MALFORMED)('stores none for %s, and keeps the try as it is without', async (_, entry) => {
    const withBad = await insertPlan(playerId)
    const without = await insertPlan(playerId)
    const a = await send(withBad, 'wrong', entry)
    const b = await send(without, 'wrong')
    expect(a.results).toHaveLength(1)
    expect(lastRow(a).payload).toEqual({ kind: 'arithmetic' })
    expect(comparable(lastRow(a))).toEqual(comparable(lastRow(b)))
    expect(a.partStates).toEqual(b.partStates)
  })

  it('keeps a skip’s record', async () => {
    const planId = await insertPlan(playerId)
    const entry = { refused: [{ step: 0, after: '', digit: '7' }], backspaces: 1 }
    const plan = await send(planId, 'skip', entry)
    expect(lastRow(plan)).toMatchObject({ outcome: 'skipped', payload: { entry } })
  })

  it('keeps a paced card’s record (erasures only) beside the part’s own payload', async () => {
    const planId = await insertPlan(playerId, listeningPart())
    const entry = { refused: [], backspaces: 3 }
    const plan = await send(planId, 'right', entry)
    expect(lastRow(plan).payload).toMatchObject({
      kind: 'arithmetic',
      presentation: 'listening',
      level: 3,
      entry,
    })
  })

  it('moves nothing: verdicts, outcomes, the retry queue, skills and evidence match a walk without it', async () => {
    const withEntry = await insertPlan(playerId)
    const without = await insertPlan(playerId)
    // s0 wrong, s1 right, s2 skipped; round 1: s0 right, s2 wrong; round 2: s2 right
    const walk: Verdict[] = ['wrong', 'right', 'skip', 'right', 'wrong', 'right']
    let a: SessionPlan | undefined
    let b: SessionPlan | undefined
    for (const [i, verdict] of walk.entries()) {
      a = await send(withEntry, verdict, WELL_FORMED)
      b = await send(without, verdict)
      expect(a.partStates).toEqual(b.partStates)
      // the queue is there to compare: after round 0, the missed and skipped slots
      if (i === 2) expect(JSON.stringify(a.partStates)).toMatch(/p0s0[\s\S]*p0s2/)
    }
    expect(a!.results).toHaveLength(walk.length)
    expect(a!.results.map(comparable)).toEqual(b!.results.map(comparable))
    expect(a!.results.map((r) => [r.isCorrect, r.outcome, r.skillsExercised, r.evidence])).toEqual(
      b!.results.map((r) => [r.isCorrect, r.outcome, r.skillsExercised, r.evidence])
    )
    expect(a!.results.every((r) => r.payload?.entry !== undefined)).toBe(true)
    expect(b!.results.some((r) => r.payload?.entry !== undefined)).toBe(false)
  })
})

/** A row without its payload's `helpedTerms` and what differs between two plans' writes */
function comparableHelped(r: SlotResult) {
  const { tryId: _t, timestamp: _ts, payload, ...rest } = r
  const { helpedTerms: _h, ...payloadRest } = (payload ?? {}) as Record<string, unknown>
  return { ...rest, payload: payloadRest }
}

/** What a tab might send for `helpedTerms` that is not a list of positions: each stores none */
const MALFORMED_HELPED: Array<[string, unknown]> = [
  ['not an array', { 0: 1 }],
  ['a string', '1'],
  ['a string in the list', ['1']],
  ['a fraction', [0.5]],
  ['a negative', [-1]],
  ['20 or more', [20]],
  ['out of order', [1, 0]],
  ['a repeat', [1, 1]],
  ['too many', Array.from({ length: 21 }, (_, i) => i)],
  ['at the slot’s term count (two numbers)', [2]],
  ['null', null],
]

describe('which numbers help was used on, through recordTry (A52)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'helped-record'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('stores a well-formed list on the row’s payload, beside the record of digits', async () => {
    const planId = await insertPlan(playerId)
    const entry = { refused: [], backspaces: 0 }
    const plan = await sendWith(planId, 'right', { entry, helpedTerms: [1] })
    expect(lastRow(plan).payload).toEqual({ kind: 'arithmetic', entry, helpedTerms: [1] })
    expect(lastRow(await planOf(planId)).payload?.helpedTerms).toEqual([1])
  })

  it('stores an empty list as empty: present means recorded', async () => {
    const planId = await insertPlan(playerId)
    const plan = await sendWith(planId, 'right', { helpedTerms: [] })
    expect(lastRow(plan).payload).toEqual({ kind: 'arithmetic', helpedTerms: [] })
  })

  it('stores none for a try that sent none (an older tab)', async () => {
    const planId = await insertPlan(playerId)
    const plan = await sendWith(planId, 'right', {})
    expect(lastRow(plan).payload).toEqual({ kind: 'arithmetic' })
  })

  it.each(
    MALFORMED_HELPED
  )('stores none for %s, and keeps the try as it is without', async (_, helpedTerms) => {
    const withBad = await insertPlan(playerId)
    const without = await insertPlan(playerId)
    const a = await sendWith(withBad, 'wrong', { helpedTerms })
    const b = await sendWith(without, 'wrong')
    expect(a.results).toHaveLength(1)
    expect(lastRow(a).payload).toEqual({ kind: 'arithmetic' })
    expect(comparableHelped(lastRow(a))).toEqual(comparableHelped(lastRow(b)))
    expect(a.partStates).toEqual(b.partStates)
  })

  it('keeps a skip’s list', async () => {
    const planId = await insertPlan(playerId)
    const plan = await sendWith(planId, 'skip', { helpedTerms: [0, 1] })
    expect(lastRow(plan)).toMatchObject({
      outcome: 'skipped',
      hadHelp: true,
      payload: { helpedTerms: [0, 1] },
    })
  })

  it('keeps none on a paced card (they have no help on a number)', async () => {
    const planId = await insertPlan(playerId, flashPart())
    const plan = await sendWith(planId, 'right', { helpedTerms: [1] })
    expect(lastRow(plan).payload).not.toHaveProperty('helpedTerms')
  })

  it('moves nothing: verdicts, outcomes, the retry queue, skills and evidence match a walk without it', async () => {
    const withHelped = await insertPlan(playerId)
    const without = await insertPlan(playerId)
    const walk: Verdict[] = ['wrong', 'right', 'skip', 'right', 'wrong', 'right']
    let a: SessionPlan | undefined
    let b: SessionPlan | undefined
    for (const verdict of walk) {
      a = await sendWith(withHelped, verdict, { helpedTerms: [1] })
      b = await sendWith(without, verdict)
      expect(a.partStates).toEqual(b.partStates)
    }
    expect(a!.results).toHaveLength(walk.length)
    expect(a!.results.map(comparableHelped)).toEqual(b!.results.map(comparableHelped))
    expect(a!.results.map((r) => [r.isCorrect, r.outcome, r.skillsExercised, r.evidence])).toEqual(
      b!.results.map((r) => [r.isCorrect, r.outcome, r.skillsExercised, r.evidence])
    )
    expect(a!.results.every((r) => r.payload?.helpedTerms !== undefined)).toBe(true)
  })
})

describe('whether a Flash try was finding the level, decided by the server (A52)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'finding-record'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('a try while the run is finding the level stores finding: true, whatever the tab says', async () => {
    const planId = await insertPlan(playerId, flashPart())
    const plan = await sendWith(planId, 'wrong', { finding: false })
    expect(lastRow(plan).payload).toMatchObject({ presentation: 'flash_anzan', finding: true })
  })

  it('a try at the found level stores finding: false, whatever the tab says', async () => {
    const planId = await insertPlan(playerId, flashPart(true))
    const plan = await sendWith(planId, 'wrong', { finding: true })
    expect(lastRow(plan).payload).toMatchObject({ presentation: 'flash_anzan', finding: false })
  })

  it('a give-up while finding stores finding: true beside gaveUp', async () => {
    const planId = await insertPlan(playerId, flashPart())
    const plan = await sendWith(planId, 'skip', { gaveUp: true })
    expect(lastRow(plan).payload).toMatchObject({ gaveUp: true, finding: true })
  })

  it('an older tab’s try (no payload) still carries it: the server’s own', async () => {
    const planId = await insertPlan(playerId, flashPart())
    const plan = await sendWith(planId, 'right')
    expect(lastRow(plan).payload).toMatchObject({ finding: true })
  })

  it('an Abacus try carries none', async () => {
    const planId = await insertPlan(playerId)
    const plan = await sendWith(planId, 'right', { finding: true })
    expect(lastRow(plan).payload).not.toHaveProperty('finding')
  })

  // A run one dial short of found, as `buildFlashPart` stamps its slots
  // (`flashFinding`): sums is the last dial, HAND's 3 its top, so a right
  // answer finds it there (finding ends, the run asks for the same dials)
  // and a miss finds it one step easier (finding ends at sums 1)
  const nearlyFound = (): FlashRun => ({
    ...findingRunOf('hand', HAND, BOUNDS),
    found: { numbers: true, perTermMs: true, sums: false },
    foothold: true,
  })

  const NO_SKILLS = {
    basic: { directAddition: false, heavenBead: false, simpleCombinations: false },
  } as ProblemSlot['constraints']['allowedSkills']

  function stampedPart(run: FlashRun, noSkillsAt?: number): SessionPart {
    const part = flashPart() as unknown as { slots: ProblemSlot[] }
    return {
      ...part,
      flash: run,
      slots: part.slots.map((s, i) => ({
        ...s,
        flashFinding: run.mode === 'finding',
        ...(i === noSkillsAt
          ? { constraints: { ...s.constraints, allowedSkills: NO_SKILLS } }
          : {}),
      })),
    } as unknown as SessionPart
  }

  /** A first try from a screen that holds for the reply: it says the dials it showed */
  async function sendFlash(planId: string, verdict: Verdict) {
    const plan = await planOf(planId)
    const at = getCurrentProblemInfo(plan)!
    const slot = plan.parts[0].slots.find((s) => s.slotId === at.slotId)!
    return sendWith(planId, verdict, { dialsShown: slot.flash })
  }

  async function sendDoOver(planId: string, slotId: string) {
    const plan = await planOf(planId)
    const slot = plan.parts[0].slots.find((s) => s.slotId === slotId)!
    const envelope = envelopeOfScreenTry(
      {
        tryId: tryId(),
        slotId,
        studentAnswer: slot.problem!.answer,
        responseTimeMs: 3000,
        usedOnScreenAbacus: false,
        incorrectAttempts: 0,
        hadHelp: false,
        payload: { kind: 'arithmetic', dialsShown: slot.flash },
      },
      { mode: 'do_over', partIndex: 0, itemId: slotId }
    )
    return (await recordTry(planId, envelope)).plan
  }

  const runModeOf = (plan: SessionPlan) =>
    (plan.parts[0] as unknown as { flash: FlashRun }).flash.mode

  it.each([
    ['stamped slots', true],
    ['slots from before A52 (no stamp: the run as the try found it)', false],
  ])('the try that ends finding stores true; the next first try stores false (%s)', async (_name, stamped) => {
    const part = stampedPart(nearlyFound())
    const planId = await insertPlan(
      playerId,
      stamped
        ? part
        : ({
            ...part,
            slots: part.slots.map(({ flashFinding: _f, ...s }) => s),
          } as SessionPart)
    )
    let plan = await sendFlash(planId, 'wrong')
    expect(runModeOf(plan)).toBe('everyday')
    expect(lastRow(plan).payload).toMatchObject({ finding: true })
    // The next slot was made again at the found dials (sums one step
    // easier: BOUNDS offers 1 and 3), after finding
    expect(plan.parts[0].slots[1]).toMatchObject({ flash: { sums: 1 }, flashFinding: false })
    plan = await sendFlash(planId, 'right')
    expect(lastRow(plan).payload).toMatchObject({ finding: false })
  })

  it('a slot kept as it was when finding ends is the found level’s: its try stores false', async () => {
    const planId = await insertPlan(playerId, stampedPart(nearlyFound()))
    let plan = await sendFlash(planId, 'right')
    expect(runModeOf(plan)).toBe('everyday')
    expect(lastRow(plan).payload).toMatchObject({ finding: true })
    expect(plan.parts[0].slots[1]).toMatchObject({ flash: HAND, flashFinding: false })
    plan = await sendFlash(planId, 'right')
    expect(lastRow(plan).payload).toMatchObject({ finding: false })
  })

  it('a do-over after finding ended, of a slot set while finding, stores true', async () => {
    const planId = await insertPlan(playerId, stampedPart(nearlyFound()))
    await sendFlash(planId, 'right')
    await sendFlash(planId, 'right')
    const plan = await sendDoOver(planId, 'p0s0')
    expect(runModeOf(plan)).toBe('everyday')
    expect(lastRow(plan)).toMatchObject({ slotId: 'p0s0' })
    expect(lastRow(plan).payload).toMatchObject({ finding: true })
  })

  it('a slot the server could not make again keeps its finding-era settings: its try stores true', async () => {
    // No skills on slot 1: nothing can be made there, so it keeps HAND
    const planId = await insertPlan(playerId, stampedPart(nearlyFound(), 1))
    let plan = await sendFlash(planId, 'wrong')
    expect(runModeOf(plan)).toBe('everyday')
    expect(plan.parts[0].slots[1]).toMatchObject({ flash: HAND, flashFinding: true })
    plan = await sendFlash(planId, 'right')
    expect(lastRow(plan).payload).toMatchObject({ finding: true })
  })
})
