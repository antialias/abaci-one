/**
 * @vitest-environment node
 *
 * Divide, the server's kind (multiply-divide T12): the judge, the payload
 * the server builds from the part, malformed answers refused, the row's
 * `studentAnswer` the quotient, the slip stored; and, through the recorder
 * on an ephemeral database, a right, a named slip, a refused body, no
 * evidence. Also the report's and the song's pieces (§11).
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
import type { DividePart, DividePayload } from '../content'
import { slipLineOf } from '../copy'
import { divideSessionsOf } from '../history'
import {
  isSelfPacedTry,
  masteryModeOf,
  presentationLabelOf,
} from '@/lib/curriculum/parts/presentations'
import { parseDivideSettings } from '../presentations'
import { divideKind } from '../server'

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

const part: DividePart = {
  kind: 'divide',
  presentation: 'divide',
  partNumber: 1,
  content: {
    level: 5,
    rods: 4,
    showRemainder: true,
    items: [
      { itemId: 'a', dividend: 86, divisor: 4 },
      { itemId: 'b', dividend: 84, divisor: 4 },
      { itemId: 'c', dividend: 75, divisor: 3 },
    ],
  },
}
const content = divideKind.contentOf(part)

describe('the kind, pure', () => {
  it("the shared readers name Divide's own presentation id, unique across kinds", () => {
    expect(isSelfPacedTry({ payload: { kind: 'divide', presentation: 'divide' } })).toBe(true)
    expect(presentationLabelOf('divide')).toEqual({
      id: 'divide',
      label: 'Divide',
      emoji: '➗',
      registered: true,
    })
    expect(masteryModeOf('divide')).toBeNull()
  })

  it('judges both boxes against the quotient and the remainder', () => {
    expect(divideKind.judge(content, 'a', { quotient: 21, remainder: 2 })).toBe(true)
    expect(divideKind.judge(content, 'a', { quotient: 21, remainder: 0 })).toBe(false)
    expect(divideKind.judge(content, 'a', { quotient: 20, remainder: 6 })).toBe(false)
    expect(divideKind.judge(content, 'b', { quotient: 21, remainder: 0 })).toBe(true)
    // The old-bundle shape (a bare number) is never right
    expect(divideKind.judge(content, 'b', 21)).toBe(false)
    expect(divideKind.judge(content, 'nope', { quotient: 21, remainder: 2 })).toBe(false)
  })

  it('builds the payload from the part, whatever the client sent; studentAnswer is the quotient; the slip is stored', () => {
    const snap = divideKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: { quotient: 20, remainder: 6 },
      payload: {
        kind: 'arithmetic',
        level: 9,
        rods: 21,
        item: { dividend: 1, divisor: 1, skills: [] },
        slip: 'quotient-too-high',
        help: true,
      },
    })!
    expect(snap.payload).toEqual({
      kind: 'divide',
      presentation: 'divide',
      level: 5,
      rods: 4,
      item: { dividend: 86, divisor: 4, skills: expect.any(Array) },
      said: { quotient: 20, remainder: 6 },
      slip: 'remainder-too-big',
      help: true,
    })
    expect((snap.payload as unknown as DividePayload).item.skills.length).toBeGreaterThan(0)
    expect(snap.fields).toMatchObject({
      slotId: 'a',
      slotIndex: 0,
      studentAnswer: 20,
      skillsExercised: [],
    })
    // The right answer names no slip; a skip records the quotient shown
    const right = divideKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: { quotient: 21, remainder: 2 },
      payload: { kind: 'divide' },
    })!
    expect(right.payload).not.toHaveProperty('slip')
    expect(right.payload).not.toHaveProperty('help')
    const skipped = divideKind.snapshotOf!(content, 'a', {
      outcome: 'skipped',
      answer: null,
      payload: { kind: 'divide' },
    })!
    expect(skipped.fields).toMatchObject({ studentAnswer: 21, hadHelp: true })
    expect(skipped.payload).not.toHaveProperty('said')
  })

  it('refuses an answered try whose answer is not two whole numbers from 0', () => {
    for (const answer of [
      21,
      '21 r 2',
      null,
      [21, 2],
      { quotient: 21 },
      { quotient: 21, remainder: -1 },
      { quotient: 2.5, remainder: 0 },
      { quotient: '21', remainder: 2 },
      { quotient: 21, remainder: 2, extra: 1 },
      { quotient: 1e6, remainder: 0 },
    ]) {
      expect(() =>
        divideKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'divide' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
  })

  it('records and does not count; describes the line as the report says it (§11)', () => {
    const payloadOf = (answer: { quotient: number; remainder: number }, itemId = 'a') =>
      divideKind.snapshotOf!(content, itemId, {
        outcome: 'answered',
        answer,
        payload: { kind: 'divide' },
      })!.payload
    const result = { studentAnswer: 21, isCorrect: true } as SlotResult
    const right = payloadOf({ quotient: 21, remainder: 2 })
    expect(divideKind.evidenceOf(part, { result, outcome: 'answered', payload: right })).toBeNull()
    expect(divideKind.describe(part, { result, outcome: 'answered', payload: right })).toBe(
      '86 ÷ 4 = 21 r 2'
    )
    const wrong = payloadOf({ quotient: 21, remainder: 6 })
    expect(divideKind.describe(part, { result, outcome: 'answered', payload: wrong })).toBe(
      '86 ÷ 4 as 21 r 6'
    )
    // r 0 shows where the level shows a remainder
    const even = payloadOf({ quotient: 21, remainder: 0 }, 'b')
    expect(divideKind.describe(part, { result, outcome: 'answered', payload: even })).toBe(
      '84 ÷ 4 = 21 r 0'
    )
    // …and not at level 1, which shows none
    const one = { ...even, level: 1 }
    expect(divideKind.describe(part, { result, outcome: 'answered', payload: one })).toBe(
      '84 ÷ 4 = 21'
    )
  })

  it('drops help on a first try: Show me opens only on an item that came back', () => {
    const snap = (tryKind: 'first' | 'retry' | 'do_over') =>
      divideKind.snapshotOf!(content, 'a', {
        outcome: 'answered',
        answer: { quotient: 21, remainder: 2 },
        payload: { kind: 'divide', help: true },
        tryKind,
      })!
    expect(snap('first').payload).not.toHaveProperty('help')
    expect(snap('first').fields).not.toHaveProperty('hadHelp')
    for (const later of ['retry', 'do_over'] as const) {
      expect(snap(later).payload).toMatchObject({ help: true })
      expect(snap(later).fields).toMatchObject({ hadHelp: true, helpTrigger: 'manual' })
    }
  })

  it('tells the song the worked steps and the help, and the share card the facts (§11)', () => {
    const payload = divideKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: { quotient: 21, remainder: 2 },
      payload: { kind: 'divide', help: true },
    })!.payload
    const story = divideKind.storyOf!(part, {
      result: { studentAnswer: 21 } as SlotResult,
      outcome: 'answered',
      payload,
    })!
    expect(story.answer).toBe(21)
    expect(story.kidAnswer).toBe(21)
    expect(story.helpTags).toEqual(['step-help'])
    expect(story.strategySteps.length).toBe(story.complexity)
    expect(story.strategySteps.at(-1)).toMatch(/remainder: 2/)
    expect(divideKind.itemFacts!(content)[0]).toEqual({
      operands: [86, 4],
      answer: 21,
      operator: '÷',
      remainder: 2,
    })
  })

  it('says each slip in its copy row (DV-E1 … DV-E4)', () => {
    const p = { dividend: 86, divisor: 4 }
    expect(slipLineOf('remainder-too-big', p, { quotient: 20, remainder: 6 })).toBe(
      '6 is not smaller than 4: 4 fits one more time.'
    )
    expect(slipLineOf('quotient-rod-off', p, { quotient: 210, remainder: 2 })).toBe(
      "Right digits, wrong rod: the answer's last digit sits 2 rods in from the right edge."
    )
    expect(slipLineOf('remainder-forgotten', p, { quotient: 21, remainder: 0 })).toBe(
      "The answer is right. Something is still on the rods — that's the remainder."
    )
    expect(slipLineOf('quotient-too-high', p, { quotient: 22, remainder: 0 })).toBe(
      '22 fours are 88 — more than 86. Try one fewer.'
    )
    expect(slipLineOf(null, p, { quotient: 1, remainder: 0 })).toBeNull()
  })

  it('takes a nudge (1 to 10) as its only setting', () => {
    const at = '2026-11-29T00:00:00.000Z'
    expect(parseDivideSettings({})).toEqual({})
    expect(parseDivideSettings({ level: { level: 10, at } })).toEqual({ level: { level: 10, at } })
    expect(parseDivideSettings({ level: { level: 11, at } })).toBe(null)
    expect(parseDivideSettings('x')).toBe(null)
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
    const id = `divide-${++n}`
    const at = new Date('2026-11-29T00:00:00.000Z')
    await getCurrentEphemeralDb()
      .insert(schema.sessionPlans)
      .values({
        id,
        playerId,
        targetDurationMinutes: 2,
        estimatedProblemCount: 3,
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
    round: number,
    answer: unknown,
    hadHelp = false
  ): TrySubmission => ({
    tryId: `00000000-0000-4000-8000-${String(++t).padStart(12, '0')}`,
    partIndex: 0,
    itemId,
    mode: 'first_or_retry',
    round,
    outcome: 'answered',
    answer,
    payload: { kind: 'arithmetic', presentation: 'abacus', ...(hadHelp ? { help: true } : {}) },
    timing: { responseTimeMs: 20_000 },
    help: hadHelp
      ? { hadHelp: true, incorrectAttempts: 0, helpTrigger: 'manual' }
      : { hadHelp: false, incorrectAttempts: 0 },
  })

  it('a right, a named slip fixed in a retry after the help: the stored rows', async () => {
    const { playerId } = await createTestStudent(eph.db, 'divide-record')
    const planId = await planWith(playerId)
    const verdicts: boolean[] = []
    const record = async (s: TrySubmission) =>
      verdicts.push((await recordTry(planId, s)).try?.isCorrect === true)
    await record(submission('a', 0, { quotient: 21, remainder: 2 }))
    await record(submission('b', 0, { quotient: 20, remainder: 4 }))
    await record(submission('c', 0, { quotient: 25, remainder: 0 }))
    await record(submission('b', 1, { quotient: 21, remainder: 0 }, true))
    expect(verdicts).toEqual([true, false, true, true])

    const plan = (await getSessionPlan(planId))!
    expect(plan.results.map((r) => [r.itemId, r.studentAnswer, r.isCorrect])).toEqual([
      ['a', 21, true],
      ['b', 20, false],
      ['c', 25, true],
      ['b', 21, true],
    ])
    for (const row of plan.results) {
      expect(row.payload).toMatchObject({
        kind: 'divide',
        presentation: 'divide',
        level: 5,
        rods: 4,
      })
      expect(row.evidence).toBeNull()
    }
    expect(plan.results[1].payload).toMatchObject({
      said: { quotient: 20, remainder: 4 },
      slip: 'remainder-too-big',
    })
    expect(plan.results[3]).toMatchObject({ hadHelp: true, payload: { help: true } })

    // The report's row says what was typed; the watcher's list prints it
    const { buildSessionReport } = await import('@/lib/curriculum/session-report')
    const { readTriesSync } = await import('@/lib/curriculum/read-tries')
    const { observedResultsFromReport } = await import('@/lib/curriculum/observer-report')
    const report = buildSessionReport({ plan, tries: readTriesSync(plan), now: Date.now() })
    expect(report.tries.map((r) => [r.answer, r.answerText])).toEqual([
      [21, '21 r 2'],
      [20, '20 r 4'],
      [25, '25 r 0'],
      [21, '21 r 0'],
    ])
    const watched = observedResultsFromReport(report, plan.parts)
    expect(watched[1]).toMatchObject({
      terms: [84, 4],
      operator: '÷',
      studentAnswer: '20 r 4',
      isCorrect: false,
      // The right answer as the kid's screen writes it, remainder 0 included
      rightAnswerText: '21 r 0',
    })
    expect(report.tries.map((r) => r.rightAnswerText)).toEqual(
      watched.map((w) => `${w.answer} r ${w.remainder ?? 0}`)
    )

    // The ladder reads the first tries
    const sessions = divideSessionsOf([
      { id: planId, completedAt: new Date(), parts: plan.parts, results: plan.results },
    ])
    expect(sessions).toEqual([
      expect.objectContaining({ level: 5, firstTries: [true, false, true] }),
    ])
  })

  it('refuses a malformed answer (a 400 at the route)', async () => {
    const { playerId } = await createTestStudent(eph.db, 'divide-refuse')
    const planId = await planWith(playerId)
    for (const answer of [21, { quotient: 21 }, { quotient: 21, remainder: -2 }]) {
      await expect(recordTry(planId, submission('a', 0, answer))).rejects.toThrow(
        MalformedTrySubmissionError
      )
    }
  })
})
