/**
 * @vitest-environment node
 *
 * Times tables, the server's kind (multiply-divide T12): the judge, the
 * payload the server builds from the part (whatever the client sent), an
 * answer that is not one or two digits refused, the report's lines (describe,
 * story, item facts), and, through the recorder on an ephemeral database, a
 * right, a wrong fixed in a retry and a timeout judged wrong, with
 * `payload.level` and the clock on every try and no evidence; the stored
 * rows then give the table facts (T11).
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
import type { TimesTablesPart } from '../content'
import { timesTablesContextOf } from '../planner'
import { parseTimesTablesSettings } from '../presentations'
import { timesTablesKind } from '../server'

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

const part: TimesTablesPart = {
  kind: 'times_tables',
  presentation: 'tables',
  partNumber: 1,
  content: {
    level: 6,
    items: [
      { itemId: 'a', a: 3, b: 4 },
      { itemId: 'b', a: 7, b: 8 },
      { itemId: 'c', a: 9, b: 2 },
    ],
  },
}
const content = timesTablesKind.contentOf(part)

describe('the kind, pure (T12)', () => {
  it('judges the number typed against the product', () => {
    expect(timesTablesKind.judge(content, 'a', 12)).toBe(true)
    expect(timesTablesKind.judge(content, 'a', 15)).toBe(false)
    expect(timesTablesKind.judge(content, 'b', 56)).toBe(true)
    expect(timesTablesKind.judge(content, 'nope', 12)).toBe(false)
  })

  it('builds the payload from the part, keeping only well-formed replays', () => {
    const snap = (payload: Record<string, unknown>, outcome: 'answered' | 'timeout' = 'answered') =>
      timesTablesKind.snapshotOf?.(content, 'b', {
        outcome,
        answer: outcome === 'answered' ? 54 : null,
        payload: { kind: 'arithmetic', level: 1, limitMs: 1, item: { a: 2, b: 2 }, ...payload },
      })
    expect(snap({ replays: 2 })?.payload).toEqual({
      kind: 'times_tables',
      presentation: 'tables',
      item: { a: 7, b: 8 },
      level: 6,
      limitMs: 5000,
      replays: 2,
    })
    for (const replays of [-1, 1.5, '2', 1e6, null]) {
      expect(snap({ replays })?.payload).not.toHaveProperty('replays')
    }
    expect(snap({})?.fields).toMatchObject({
      slotId: 'b',
      slotIndex: 1,
      studentAnswer: 54,
      skillsExercised: [],
    })
    // A timeout typed nothing
    expect(snap({}, 'timeout')?.fields).toMatchObject({ studentAnswer: 0 })
    expect(snap({}, 'timeout')?.fields).not.toHaveProperty('hadHelp')
    // No clock below level 6
    const calm = timesTablesKind.contentOf({ ...part, content: { ...part.content, level: 5 } })
    expect(
      timesTablesKind.snapshotOf?.(calm, 'a', {
        outcome: 'answered',
        answer: 12,
        payload: { kind: 'times_tables' },
      })?.payload
    ).toMatchObject({ level: 5, limitMs: null })
  })

  it('refuses an answered try whose answer is not one or two digits', () => {
    for (const answer of ['12', null, Number.NaN, 2.5, -1, 100, { value: 12 }]) {
      expect(() =>
        timesTablesKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'times_tables' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
    for (const answer of [0, 9, 99]) {
      expect(() =>
        timesTablesKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'times_tables' },
        })
      ).not.toThrow()
    }
  })

  it('refuses a time-up at a level with no clock (1 to 5); takes one at 6 and 7', () => {
    for (const level of [1, 5]) {
      const calm = timesTablesKind.contentOf({ ...part, content: { ...part.content, level } })
      expect(() =>
        timesTablesKind.snapshotOf?.(calm, 'a', {
          outcome: 'timeout',
          answer: null,
          payload: { kind: 'times_tables' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
    for (const level of [6, 7]) {
      const timed = timesTablesKind.contentOf({ ...part, content: { ...part.content, level } })
      expect(
        timesTablesKind.snapshotOf?.(timed, 'a', {
          outcome: 'timeout',
          answer: null,
          payload: { kind: 'times_tables' },
        })?.payload
      ).toMatchObject({ level, limitMs: level === 6 ? 5000 : 3000 })
    }
  })

  it('records and does not count; describes, tells the song and states its items (§11)', () => {
    const payload = timesTablesKind.snapshotOf!(content, 'a', {
      outcome: 'timeout',
      answer: null,
      payload: { kind: 'times_tables' },
    })!.payload
    const timeout = { studentAnswer: 0, isCorrect: false } as SlotResult
    const right = { studentAnswer: 12, isCorrect: true } as SlotResult
    const wrong = { studentAnswer: 15, isCorrect: false } as SlotResult
    const rec = (result: SlotResult, outcome: 'answered' | 'timeout' = 'answered') => ({
      result,
      outcome,
      payload,
    })
    expect(timesTablesKind.evidenceOf(part, rec(timeout, 'timeout'))).toBeNull()
    expect(timesTablesKind.describe(part, rec(timeout, 'timeout'))).toBe('ran out of time on 3 × 4')
    expect(timesTablesKind.describe(part, rec(right))).toBe('3 × 4 = 12')
    expect(timesTablesKind.describe(part, rec(wrong))).toBe('3 × 4 as 15')
    expect(timesTablesKind.storyOf?.(part, rec(wrong))).toEqual({
      answer: 12,
      kidAnswer: 15,
      itemSkills: [],
      strategySteps: [],
      helpTags: [],
    })
    expect(timesTablesKind.itemFacts?.(content)).toEqual([
      { operands: [3, 4], answer: 12, operator: '×' },
      { operands: [7, 8], answer: 56, operator: '×' },
      { operands: [9, 2], answer: 18, operator: '×' },
    ])
  })

  it('takes a nudge (1 to 7) as its only setting', () => {
    const at = '2026-11-28T00:00:00.000Z'
    expect(parseTimesTablesSettings({})).toEqual({})
    expect(parseTimesTablesSettings({ level: { level: 7, at } })).toEqual({
      level: { level: 7, at },
    })
    expect(parseTimesTablesSettings({ level: { level: 8, at } })).toBe(null)
    expect(parseTimesTablesSettings('x')).toBe(null)
  })

  it('is presentation tables, recorded not counted, self-paced (autoPause false), no abacus', () => {
    const p = timesTablesKind.presentationOf(part)
    expect(p).toMatchObject({
      id: 'tables',
      label: 'Times tables',
      family: 'abacus',
      sentence: 'Quick times-table facts, from the 2s to the 9s.',
      startingMinutes: 2,
      masteryMode: null,
      autoPause: false,
      axes: { layer: 'quickfire', modality: 'symbolic', abacusAvailable: false, input: 'keypad' },
    })
    expect(p.needsPhysicalAbacus(part)).toBe(false)
  })
})

describe('through the recorder (T12, T11)', () => {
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
    const id = `times-tables-${++n}`
    const at = new Date('2026-11-29T00:00:00.000Z')
    await getCurrentEphemeralDb()
      .insert(schema.sessionPlans)
      .values({
        id,
        playerId,
        targetDurationMinutes: 2,
        estimatedProblemCount: 3,
        avgTimePerProblemSeconds: 6,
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
    round: number,
    outcome: 'answered' | 'timeout',
    answer: unknown = null
  ): TrySubmission => ({
    tryId: `00000000-0000-4000-8000-${String(++t).padStart(12, '0')}`,
    partIndex: 0,
    itemId,
    mode: 'first_or_retry',
    round,
    outcome,
    answer,
    // What a client might claim: the server keeps only the well-formed replays
    payload: { kind: 'arithmetic', presentation: 'tables', item: { a: 2, b: 2 }, replays: 1 },
    timing: { responseTimeMs: outcome === 'timeout' ? 5000 : 1200 },
    help: { hadHelp: false, incorrectAttempts: 0 },
  })

  it('a right, a wrong fixed in a retry, a timeout judged wrong: the stored rows and the facts', async () => {
    const { playerId } = await createTestStudent(eph.db, 'times-tables-record')
    const planId = await planWith(playerId)
    const verdicts: { isCorrect: boolean; outcome: string }[] = []
    const record = async (s: TrySubmission) =>
      verdicts.push((await recordTry(planId, s)).try as { isCorrect: boolean; outcome: string })
    await record(submission('a', 0, 'answered', 12))
    await record(submission('b', 0, 'answered', 54))
    await record(submission('c', 0, 'timeout'))
    // The retry round: b and c again, b right, c out of time again
    await record(submission('b', 1, 'answered', 56))
    await record(submission('c', 1, 'timeout'))
    expect(verdicts.map((v) => [v.isCorrect, v.outcome])).toEqual([
      [true, 'answered'],
      [false, 'answered'],
      [false, 'timeout'],
      [true, 'answered'],
      [false, 'timeout'],
    ])

    const plan = (await getSessionPlan(planId))!
    for (const row of plan.results) {
      expect(row.payload).toMatchObject({
        kind: 'times_tables',
        presentation: 'tables',
        level: 6,
        limitMs: 5000,
        replays: 1,
      })
      expect(row.evidence).toBeNull()
    }
    expect(
      plan.results.map((r) => [r.itemId, r.kind, r.round, r.outcome, r.studentAnswer])
    ).toEqual([
      ['a', 'first', 0, 'answered', 12],
      ['b', 'first', 0, 'answered', 54],
      ['c', 'first', 0, 'timeout', 0],
      ['b', 'retry', 1, 'answered', 56],
      ['c', 'retry', 1, 'timeout', 0],
    ])
    expect(plan.results.map((r) => (r.payload as { item?: unknown }).item)).toEqual([
      { a: 3, b: 4 },
      { a: 7, b: 8 },
      { a: 9, b: 2 },
      { a: 7, b: 8 },
      { a: 9, b: 2 },
    ])

    // The stored rows as the planner reads them: first tries only, a timeout wrong
    const ctx = timesTablesContextOf([
      { id: planId, completedAt: new Date(), parts: plan.parts, results: plan.results },
    ])
    expect(ctx.history).toEqual([
      expect.objectContaining({ level: 6, firstTries: [true, false, false] }),
    ])
    // Each line seen once: none known yet (three right are); the two missed are shaky,
    // the one right is in neither list
    expect(ctx.tableFacts).toEqual({ known: [], shaky: ['7x8', '9x2'] })
  })

  it('refuses an answered try whose answer is not a number of one or two digits', async () => {
    const { playerId } = await createTestStudent(eph.db, 'times-tables-refuse')
    const planId = await planWith(playerId)
    await expect(recordTry(planId, submission('a', 0, 'answered', '12'))).rejects.toThrow(
      MalformedTrySubmissionError
    )
    await expect(recordTry(planId, submission('a', 0, 'answered', 123))).rejects.toThrow(
      MalformedTrySubmissionError
    )
  })
})
