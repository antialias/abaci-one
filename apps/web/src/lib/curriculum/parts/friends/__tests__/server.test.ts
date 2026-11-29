/**
 * @vitest-environment node
 *
 * Friends of 5 and 10, the server's kind (A34.1, K9): the judge, the
 * payload the server builds, a non-digit answer refused, and, through the
 * recorder on an ephemeral database, a right, a wrong and a timeout (judged
 * wrong, stored `timeout`), their retries, `payload.level` on every try and
 * no evidence.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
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
import type { FriendsPart } from '../content'
import { friendsSessionsOf } from '../history'
import { parseFriendsSettings } from '../presentations'
import { friendsKind } from '../server'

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

const part: FriendsPart = {
  kind: 'friends',
  presentation: 'quickfire',
  partNumber: 1,
  content: {
    level: 2,
    targets: [5, 10],
    items: [
      { itemId: 'a', target: 5, shown: 3 },
      { itemId: 'b', target: 10, shown: 7 },
      { itemId: 'c', target: 10, shown: 1 },
    ],
  },
}
const content = friendsKind.contentOf(part)

describe('the kind, pure', () => {
  it('judges the digit against target − shown', () => {
    expect(friendsKind.judge(content, 'a', 2)).toBe(true)
    expect(friendsKind.judge(content, 'a', 3)).toBe(false)
    expect(friendsKind.judge(content, 'b', 3)).toBe(true)
    expect(friendsKind.judge(content, 'nope', 2)).toBe(false)
  })

  it('builds the payload from the part, keeping only well-formed replays', () => {
    const snap = (payload: Record<string, unknown>, outcome: 'answered' | 'timeout' = 'answered') =>
      friendsKind.snapshotOf?.(content, 'b', {
        outcome,
        answer: outcome === 'answered' ? 4 : null,
        payload: {
          kind: 'arithmetic',
          level: 3,
          limitMs: 1,
          item: { target: 5, shown: 1 },
          ...payload,
        },
      })
    expect(snap({ replays: 2 })?.payload).toEqual({
      kind: 'friends',
      presentation: 'quickfire',
      item: { target: 10, shown: 7 },
      level: 2,
      limitMs: 5000,
      replays: 2,
    })
    for (const replays of [-1, 1.5, '2', 1e6, null]) {
      expect(snap({ replays })?.payload).not.toHaveProperty('replays')
    }
    expect(snap({})?.fields).toMatchObject({ slotId: 'b', slotIndex: 1, studentAnswer: 4 })
    // A timeout typed nothing
    expect(snap({}, 'timeout')?.fields).toMatchObject({ studentAnswer: 0 })
    expect(snap({}, 'timeout')?.fields).not.toHaveProperty('hadHelp')
  })

  it('refuses an answered try whose answer is not a digit (as K7)', () => {
    for (const answer of ['2', null, Number.NaN, 2.5, -1, 10, 12, { value: 2 }]) {
      expect(() =>
        friendsKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'friends' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
  })

  it('records and does not count; describes a timeout', () => {
    const payload = friendsKind.snapshotOf!(content, 'a', {
      outcome: 'timeout',
      answer: null,
      payload: { kind: 'friends' },
    })!.payload
    const result = { studentAnswer: 0, isCorrect: false } as SlotResult
    expect(friendsKind.evidenceOf(part, { result, outcome: 'timeout', payload })).toBeNull()
    expect(friendsKind.describe(part, { result, outcome: 'timeout', payload })).toBe(
      'ran out of time on 3 + ▢ = 5'
    )
    const right = { studentAnswer: 2 } as SlotResult
    expect(friendsKind.describe(part, { result: right, outcome: 'answered', payload })).toBe(
      '3 + 2 = 5'
    )
    const wrong = { studentAnswer: 4 } as SlotResult
    expect(friendsKind.describe(part, { result: wrong, outcome: 'answered', payload })).toBe(
      '3 + ▢ = 5 as 4'
    )
  })

  it('takes a nudge (1 to 3) as its only setting', () => {
    const at = '2026-11-28T00:00:00.000Z'
    expect(parseFriendsSettings({})).toEqual({})
    expect(parseFriendsSettings({ level: { level: 3, at } })).toEqual({ level: { level: 3, at } })
    expect(parseFriendsSettings({ level: { level: 4, at } })).toBe(null)
    expect(parseFriendsSettings('x')).toBe(null)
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
    const id = `friends-${++n}`
    const at = new Date('2026-11-29T00:00:00.000Z')
    await getCurrentEphemeralDb()
      .insert(schema.sessionPlans)
      .values({
        id,
        playerId,
        targetDurationMinutes: 2,
        estimatedProblemCount: 3,
        avgTimePerProblemSeconds: 5,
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
    payload: { kind: 'arithmetic', presentation: 'quickfire', replays: 1 },
    timing: { responseTimeMs: outcome === 'timeout' ? 5000 : 1200 },
    help: { hadHelp: false, incorrectAttempts: 0 },
  })

  it('a right, a wrong fixed in a retry, a timeout judged wrong: the stored rows', async () => {
    const { playerId } = await createTestStudent(eph.db, 'friends-record')
    const planId = await planWith(playerId)
    const verdicts: unknown[] = []
    const record = async (s: TrySubmission) => verdicts.push((await recordTry(planId, s)).try)
    await record(submission('a', 0, 'answered', 2))
    await record(submission('b', 0, 'answered', 4))
    await record(submission('c', 0, 'timeout'))
    // The retry round: b and c again, b right, c out of time again
    await record(submission('b', 1, 'answered', 3))
    await record(submission('c', 1, 'timeout'))
    expect(verdicts.map((v) => (v as { isCorrect: boolean }).isCorrect)).toEqual([
      true,
      false,
      false,
      true,
      false,
    ])
    expect(verdicts.map((v) => (v as { outcome: string }).outcome)).toEqual([
      'answered',
      'answered',
      'timeout',
      'answered',
      'timeout',
    ])

    const plan = (await getSessionPlan(planId))!
    for (const row of plan.results) {
      expect(row.payload).toMatchObject({ kind: 'friends', level: 2, limitMs: 5000, replays: 1 })
      expect(row.evidence).toBeNull()
    }
    expect(plan.results.map((r) => [r.itemId, r.kind, r.round, r.outcome, r.answer])).toEqual([
      ['a', 'first', 0, 'answered', 2],
      ['b', 'first', 0, 'answered', 4],
      ['c', 'first', 0, 'timeout', null],
      ['b', 'retry', 1, 'answered', 3],
      ['c', 'retry', 1, 'timeout', null],
    ])

    // The ladder reads the timeout as a wrong first try
    const sessions = friendsSessionsOf(
      [{ id: planId, completedAt: new Date(), parts: plan.parts, results: plan.results }],
      'quickfire'
    )
    expect(sessions).toEqual([
      expect.objectContaining({ level: 2, targets: [5, 10], firstTries: [true, false, false] }),
    ])
    expect(
      normalizeTries(plan.id, plan.parts, plan.results).filter((x) => x.outcome === 'timeout')
    ).toHaveLength(2)
  })

  it('refuses an answered try whose answer is not a digit', async () => {
    const { playerId } = await createTestStudent(eph.db, 'friends-refuse')
    const planId = await planWith(playerId)
    await expect(recordTry(planId, submission('a', 0, 'answered', '2'))).rejects.toThrow(
      MalformedTrySubmissionError
    )
    await expect(recordTry(planId, submission('a', 0, 'answered', 23))).rejects.toThrow(
      MalformedTrySubmissionError
    )
  })
})
