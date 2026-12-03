/**
 * @vitest-environment node
 *
 * Counting by, the server's kind (counting by CB3, CB5.4, T3): the judge,
 * the payload the server builds, the timed check-ins it keeps and
 * re-judges, an answer that is not a whole number refused, and, through
 * the recorder on an ephemeral database, a right check-in, each slip, a
 * skip, a timeout, a second run from its own start, and the cursor moving
 * one item per first try with no retry round.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import type { TrySubmission } from '@/lib/curriculum/record-try'
import { MalformedTrySubmissionError } from '@/lib/curriculum/record-try-errors'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import type { CountingPart } from '../content'
import { countingSessionsOf } from '../history'
import { parseCountingSettings } from '../presentations'
import { countingKind } from '../server'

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
vi.mock('@/lib/classroom/socket-emitter', () => ({ emitSessionStartedToPlayer: vi.fn() }))

const { recordTry } = await import('@/lib/curriculum/record-try')
const { getSessionPlan } = await import('@/lib/curriculum/session-planner')
const { expectedItemOf } = await import('@/lib/curriculum/parts/registry')

/**
 * Two runs. By 3 from 12: 21 (past 20), 30 (past 28), 39 (past 38), 48
 * (past 45), 54 (past 52); then by 4 from 7: 23 (past 20)
 */
const part: CountingPart = {
  kind: 'counting_by',
  presentation: 'chain',
  partNumber: 1,
  content: {
    level: 3,
    runs: [
      {
        chain: { shape: 'same', step: 3 },
        direction: 'up',
        start: 12,
        skills: ['basic.directAddition'],
      },
      {
        chain: { shape: 'same', step: 4 },
        direction: 'up',
        start: 7,
        skills: ['basic.directAddition', 'tenComplements.4=10-6'],
      },
    ],
    secondsPerAddition: 7,
    items: [
      { itemId: 'a', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
      { itemId: 'b', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 28 } },
      { itemId: 'c', run: 0, from: 6, count: 9, cue: { cue: 'pass', target: 38 } },
      { itemId: 'd', run: 0, from: 9, count: 12, cue: { cue: 'pass', target: 45 } },
      { itemId: 'e', run: 0, from: 12, count: 14, cue: { cue: 'pass', target: 52 } },
      { itemId: 'f', run: 1, from: 0, count: 4, cue: { cue: 'pass', target: 20 } },
    ],
  },
}
const content = countingKind.contentOf(part)

const snap = (itemId: string, answer: unknown, payload: Record<string, unknown> = {}) =>
  countingKind.snapshotOf?.(content, itemId, {
    outcome: answer === null ? 'skipped' : 'answered',
    answer,
    payload: { kind: 'counting_by', ...payload },
  })

describe('the kind, pure', () => {
  it('judges the value against the chain', () => {
    expect(countingKind.isPlayable(content)).toBe(true)
    expect(countingKind.judge(content, 'a', 21)).toBe(true)
    // A hop or two past the end, short of the next stretch's end (30): right
    expect(countingKind.judge(content, 'a', 24)).toBe(true)
    expect(countingKind.judge(content, 'a', 27)).toBe(true)
    expect(countingKind.judge(content, 'a', 30)).toBe(false)
    expect(countingKind.judge(content, 'a', 25)).toBe(false)
    // The run's last stretch (54): up to three past
    expect(countingKind.judge(content, 'e', 63)).toBe(true)
    expect(countingKind.judge(content, 'e', 66)).toBe(false)
    expect(countingKind.judge(content, 'b', 30)).toBe(true)
    // The second run counts from its own start
    expect(countingKind.judge(content, 'f', 23)).toBe(true)
    expect(countingKind.judge(content, 'f', 57)).toBe(false)
    expect(countingKind.judge(content, 'nope', 21)).toBe(false)
  })

  it('builds the payload from the part, whatever the client sent', () => {
    const s = snap('b', 33, {
      kind: 'arithmetic',
      level: 9,
      item: { from: 0, count: 1, expected: 1 },
      slip: { slip: 'right' },
      secondsPerAddition: 1,
    })
    expect(s?.payload).toEqual({
      kind: 'counting_by',
      presentation: 'chain',
      level: 3,
      item: {
        run: 0,
        chain: { shape: 'same', step: 3 },
        direction: 'up',
        start: 12,
        from: 3,
        count: 6,
        cue: { cue: 'pass', target: 28 },
        startValue: 21,
        expected: 30,
        terms: [3, 3, 3],
      },
      slip: { slip: 'too-many', by: 1 },
      secondsPerAddition: 7,
    })
    expect(s?.fields).toMatchObject({
      slotId: 'b',
      slotIndex: 1,
      studentAnswer: 33,
      skillsExercised: [],
      usedOnScreenAbacus: false,
    })
    // A skip records the value shown, with help, and no slip
    const skip = snap('b', null)
    expect(skip?.fields).toMatchObject({ studentAnswer: 30, hadHelp: true, helpTrigger: 'manual' })
    expect(skip?.payload).not.toHaveProperty('slip')
    // A timeout records the value shown too (0 is a real answer), without help
    const timeout = countingKind.snapshotOf?.(content, 'b', {
      outcome: 'timeout',
      answer: null,
      payload: { kind: 'counting_by' },
    })
    expect(timeout?.fields.studentAnswer).toBe(30)
    expect(timeout?.fields).not.toHaveProperty('hadHelp')
    expect(timeout?.payload).not.toHaveProperty('slip')
    // The second run's item carries its own run, start and shape
    expect(snap('f', 23)?.payload.item).toEqual({
      run: 1,
      chain: { shape: 'same', step: 4 },
      direction: 'up',
      start: 7,
      from: 0,
      count: 4,
      cue: { cue: 'pass', target: 20 },
      startValue: 7,
      expected: 23,
      terms: [4, 4, 4, 4],
    })
  })

  it('keeps well-formed check-ins on the way (under `timed`), each placed by the server; drops the rest', () => {
    const timed = [
      { atMs: 20_000, value: 24, placement: { on: false } },
      { atMs: 41_000, value: 26, placement: { on: true, index: 4 } },
    ]
    expect(snap('b', 30, { timed })?.payload.timed).toEqual([
      { atMs: 20_000, value: 24, placement: { on: true, index: 4 } },
      { atMs: 41_000, value: 26, placement: { on: false } },
    ])
    const one = { atMs: 1000, value: 24 }
    // Up to twelve (A39; an old tab sends at most three)
    const twelve = Array.from({ length: 12 }, (_, i) => ({ atMs: 1000 + i, value: 24 }))
    expect(snap('b', 30, { timed: twelve })?.payload.timed).toHaveLength(12)
    expect(snap('b', 30, { timed: [one, one, one] })?.payload.timed).toHaveLength(3)
    for (const bad of [
      [...twelve, one],
      [{ atMs: 1000.5, value: 24 }],
      [{ atMs: 1000, value: 24.5 }],
      [{ atMs: -1, value: 24 }],
      [{ atMs: 1000, value: -24 }],
      [{ atMs: 3_600_001, value: 24 }],
      [{ atMs: 1000, value: 100_000 }],
      [one, 'x'],
      [],
      'x',
      { atMs: 1000, value: 24 },
    ]) {
      const s = snap('b', 30, { timed: bad })
      expect(s?.payload, JSON.stringify(bad)).not.toHaveProperty('timed')
      // The check-in itself stands
      expect(s?.fields.studentAnswer).toBe(30)
    }
  })

  it('refuses an answered try whose answer is not a whole number from 0', () => {
    for (const answer of ['21', Number.NaN, 21.5, -3, Number.POSITIVE_INFINITY, { value: 21 }]) {
      expect(() =>
        countingKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'counting_by' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
  })

  it('records and does not count; describes each try; a story and the facts of each item', () => {
    const payloadOf = (itemId: string, answer: unknown, extra: Record<string, unknown> = {}) =>
      snap(itemId, answer, extra)!.payload
    const record = (studentAnswer: number) => ({ result: { studentAnswer } as SlotResult })
    const right = { ...record(21), outcome: 'answered' as const, payload: payloadOf('a', 21) }
    expect(countingKind.evidenceOf(part, right)).toBeNull()
    expect(countingKind.describe(part, right)).toBe('counted by 3 from 12 to 21: 21')
    expect(
      countingKind.describe(part, {
        ...record(24),
        outcome: 'answered',
        payload: payloadOf('a', 24),
      })
    ).toBe('counted by 3 from 12 to 21: said 24, one hop too many')
    expect(
      countingKind.describe(part, {
        ...record(13),
        outcome: 'answered',
        payload: payloadOf('a', 13),
      })
    ).toBe('counted by 3 from 12 to 21: said 13, a bead went astray')
    expect(
      countingKind.describe(part, {
        ...record(21),
        outcome: 'skipped',
        payload: payloadOf('a', null),
      })
    ).toBe('skipped counting by 3 from 12 to 21')
    expect(
      countingKind.describe(part, {
        ...record(21),
        outcome: 'timeout',
        payload: snap('a', null)!.payload,
      })
    ).toBe('timed out counting by 3 from 12 to 21')
    expect(
      countingKind.describe(part, {
        ...record(21),
        outcome: 'answered',
        payload: payloadOf('a', 21, {
          timed: [
            { atMs: 1, value: 15 },
            { atMs: 2, value: 16 },
          ],
        }),
      })
    ).toBe('counted by 3 from 12 to 21: 21; checked in 2 times, 1 off the way')

    expect(countingKind.storyOf?.(part, right)).toEqual({
      answer: 21,
      kidAnswer: 21,
      itemSkills: ['basic.directAddition'],
      strategySteps: ['Count by 3 from 12 to 21'],
      helpTags: [],
    })
    expect(countingKind.itemFacts?.(content)[1]).toEqual({
      operands: [21, 3, 3, 3],
      answer: 30,
    })
    // The second run's story and facts are its own
    const f = { ...record(23), outcome: 'answered' as const, payload: payloadOf('f', 23) }
    expect(countingKind.describe(part, f)).toBe('counted by 4 from 7 to 23: 23')
    expect(countingKind.storyOf?.(part, f)?.itemSkills).toEqual([
      'basic.directAddition',
      'tenComplements.4=10-6',
    ])
    expect(countingKind.itemFacts?.(content)[5]).toEqual({
      operands: [7, 4, 4, 4, 4],
      answer: 23,
    })
  })

  it('describes the running sum and counting down', () => {
    const running: CountingPart = {
      ...part,
      content: {
        ...part.content,
        level: 7,
        runs: [{ chain: { shape: 'running' }, direction: 'up', start: 0, skills: [] }],
        items: [{ itemId: 'r', run: 0, from: 0, count: 10, cue: { cue: 'count', n: 10 } }],
      },
    }
    const rc = countingKind.contentOf(running)
    const payload = countingKind.snapshotOf!(rc, 'r', {
      outcome: 'answered',
      answer: 55,
      payload: { kind: 'counting_by' },
    })!.payload
    expect(
      countingKind.describe(running, {
        result: { studentAnswer: 55 } as SlotResult,
        outcome: 'answered',
        payload,
      })
    ).toBe('added 1 to 10 from 0: 55')
    expect(countingKind.itemFacts?.(rc)[0]?.operands).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const down: CountingPart = {
      ...part,
      content: {
        ...part.content,
        level: 5,
        runs: [{ chain: { shape: 'same', step: 3 }, direction: 'down', start: 30, skills: [] }],
        items: [{ itemId: 'd', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 22 } }],
      },
    }
    const dc = countingKind.contentOf(down)
    const dp = countingKind.snapshotOf!(dc, 'd', {
      outcome: 'answered',
      answer: 21,
      payload: { kind: 'counting_by' },
    })!.payload
    expect(
      countingKind.describe(down, {
        result: { studentAnswer: 21 } as SlotResult,
        outcome: 'answered',
        payload: dp,
      })
    ).toBe('counted down by 3 from 30 to 21: 21')
    expect(
      countingKind.storyOf?.(down, {
        result: { studentAnswer: 21 } as SlotResult,
        outcome: 'answered',
        payload: dp,
      })?.strategySteps
    ).toEqual(['Count down by 3 from 30 to 21'])
    expect(countingKind.itemFacts?.(dc)[0]?.operands).toEqual([30, -3, -3, -3])
  })

  it('an item whose cue does not hold, or whose run is wrong, makes the part unplayable', () => {
    const items = content.items
    const broken = {
      ...content,
      items: [
        { itemId: 'a', run: 0, from: 0, count: 3, cue: { cue: 'pass' as const, target: 21 } },
      ],
    }
    expect(countingKind.isPlayable(broken)).toBe(false)
    expect(countingKind.isPlayable({ ...content, items: [] })).toBe(false)
    // A run the part does not hold
    const f = items[5]
    expect(
      countingKind.isPlayable({ ...content, items: [...items.slice(0, 5), { ...f, run: 2 }] })
    ).toBe(false)
    // Runs out of order, and a run with no item
    expect(countingKind.isPlayable({ ...content, items: [f, ...items.slice(0, 5)] })).toBe(false)
    expect(countingKind.isPlayable({ ...content, items: items.slice(0, 5) })).toBe(false)
    // A run's first stretch from anywhere but 0, a later one not from the last one's count
    expect(
      countingKind.isPlayable({ ...content, items: [...items.slice(0, 5), { ...f, from: 1 }] })
    ).toBe(false)
    expect(
      countingKind.isPlayable({
        ...content,
        items: [items[0], { ...items[1], from: 2 }, ...items.slice(2)],
      })
    ).toBe(false)
    // A stored part from before runs reads as empty
    expect(
      countingKind.contentOf({ ...part, content: { level: 3, items } } as unknown as CountingPart)
    ).toMatchObject({ runs: [], items: [] })
  })

  it('takes a nudge (1 to 9; a stored 10 from before A39 reads as 9) as its only setting', () => {
    const at = '2026-11-29T00:00:00.000Z'
    expect(parseCountingSettings({})).toEqual({})
    expect(parseCountingSettings({ level: { level: 9, at } })).toEqual({
      level: { level: 9, at },
    })
    expect(parseCountingSettings({ level: { level: 10, at } })).toEqual({
      level: { level: 9, at },
    })
    expect(parseCountingSettings({ level: { level: 0, at } })).toBe(null)
    expect(parseCountingSettings('x')).toBe(null)
  })
})

describe('through the recorder', () => {
  let eph: EphemeralDbResult
  let n = 0
  beforeAll(() => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  async function planWith(playerId: string): Promise<string> {
    const id = `counting-${++n}`
    const at = new Date('2026-11-29T00:00:00.000Z')
    await getCurrentEphemeralDb()
      .insert(schema.sessionPlans)
      .values({
        id,
        playerId,
        targetDurationMinutes: 3,
        estimatedProblemCount: 5,
        avgTimePerProblemSeconds: 30,
        gameBreakSettings: {
          enabled: false,
          maxDurationMinutes: 5,
          selectionMode: 'kid-chooses',
          selectedGame: null,
        },
        parts: [part] as unknown as SessionPart[],
        summary: {} as SessionPlan['summary'],
        masteredSkillIds: [],
        status: 'in_progress',
        flowState: 'practicing',
        flowUpdatedAt: at,
        flowVersion: 0,
        currentPartIndex: 0,
        results: [],
        adjustments: [],
        createdAt: at,
        approvedAt: at,
        startedAt: at,
      })
    return id
  }

  let t = 0
  const submission = (
    itemId: string,
    outcome: 'answered' | 'skipped' | 'timeout',
    answer: unknown,
    payload: Record<string, unknown> = {}
  ): TrySubmission => ({
    tryId: `00000000-0000-4000-8000-${String(++t).padStart(12, '0')}`,
    partIndex: 0,
    itemId,
    mode: 'first_or_retry',
    round: 0,
    outcome,
    answer,
    payload: { kind: 'counting_by', presentation: 'chain', ...payload },
    timing: { responseTimeMs: 21_000 },
    help: { hadHelp: false, incorrectAttempts: 0 },
  })

  it('a right check-in, each slip and a skip: the stored rows, one item per first try', async () => {
    const { playerId } = await createTestStudent(eph.db, 'counting-record')
    const planId = await planWith(playerId)
    const shown: (string | null)[] = []
    const record = async (s: TrySubmission) => {
      const { plan, try: verdict } = await recordTry(planId, s)
      shown.push(expectedItemOf(plan.parts[0], plan.partStates['0'])?.itemId ?? null)
      return verdict
    }
    const verdicts = [
      // Right, after a timed check-in off the chain (the client claimed it was on)
      await record(
        submission('a', 'answered', 21, {
          timed: [{ atMs: 9000, value: 16, placement: { on: true, index: 1 } }],
        })
      ),
      await record(submission('b', 'answered', 33)),
      await record(submission('c', 'answered', 36)),
      await record(submission('d', 'answered', 47)),
      await record(submission('e', 'skipped', null)),
      await record(submission('f', 'timeout', null)),
    ]
    // b: one hop past its end, short of c's: right (sketch 3)
    expect(verdicts.map((v) => v?.isCorrect)).toEqual([true, true, false, false, false, false])
    // No retry round: each first try moves on, and the part is done after the last
    expect(shown).toEqual(['b', 'c', 'd', 'e', 'f', null])

    const plan = (await getSessionPlan(planId))!
    expect(
      plan.results.map((r) => [r.itemId, r.kind, r.round, r.outcome, r.studentAnswer])
    ).toEqual([
      ['a', 'first', 0, 'answered', 21],
      ['b', 'first', 0, 'answered', 33],
      ['c', 'first', 0, 'answered', 36],
      ['d', 'first', 0, 'answered', 47],
      ['e', 'first', 0, 'skipped', 54],
      ['f', 'first', 0, 'timeout', 23],
    ])
    expect(plan.results.map((r) => (r.payload as { slip?: unknown }).slip)).toEqual([
      { slip: 'right' },
      { slip: 'too-many', by: 1 },
      { slip: 'too-few', by: 1 },
      { slip: 'bead-astray' },
      undefined,
      undefined,
    ])
    expect(plan.results[0].payload).toMatchObject({
      timed: [{ atMs: 9000, value: 16, placement: { on: false } }],
    })
    for (const row of plan.results) {
      expect(row.evidence).toBeNull()
      expect(row.payload).toMatchObject({ kind: 'counting_by', presentation: 'chain', level: 3 })
    }

    // The ladder reads the right check-in after an off-chain timed one as not
    // clean, and the right one a hop past its end as half
    const sessions = countingSessionsOf(
      [{ id: planId, completedAt: new Date(), parts: plan.parts, results: plan.results }],
      'chain'
    )
    expect(sessions).toEqual([
      expect.objectContaining({
        level: 3,
        firstTries: [false, 0.5, false, false, false, false],
      }),
    ])
  })

  it('refuses an answered try whose answer is not a whole number', async () => {
    const { playerId } = await createTestStudent(eph.db, 'counting-refuse')
    const planId = await planWith(playerId)
    await expect(recordTry(planId, submission('a', 'answered', '21'))).rejects.toThrow(
      MalformedTrySubmissionError
    )
    await expect(recordTry(planId, submission('a', 'answered', 20.5))).rejects.toThrow(
      MalformedTrySubmissionError
    )
  })
})
