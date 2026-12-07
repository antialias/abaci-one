/**
 * @vitest-environment node
 *
 * The history query against a real database (A49): it returns the kid's
 * completed plans and the ones left unfinished (`abandoned`, `in_progress`),
 * each with its status, never a deleted, draft or approved one; unfinished
 * plans never push a completed one out of the other readers' rows; and the
 * real abandon (the next session's start) leaves Flash's history as the
 * start screen read it while the session was still open.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type {
  ProblemSlot,
  SessionPart,
  SessionPlan,
  SessionStatus,
  SlotResult,
} from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { type FlashDials, type FlashRun, findingRunOf } from '../dials'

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

const { loadPacedHistoryRows } = await import('../../paced/history-query')
const { flashHistoryOf, flashLevelSessionsOf } = await import('../history')
const { findingOf } = await import('../finding')
const { abandonSessionPlan } = await import('@/lib/curriculum/session-planner')

const BOUNDS = { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] } as FlashRun['bounds']
const DIALS = { numbers: 3, perTermMs: 1500, sums: 1 } as FlashDials
const DAY = (d: number, h = 10) => new Date(Date.UTC(2026, 11, d, h))

function flashPart(run: FlashRun): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    flash: run,
    slots: [0, 1].map(
      (index) =>
        ({
          slotId: `s${index}`,
          index,
          purpose: 'focus',
          constraints: {},
          problem: { terms: [1, 2], answer: 3, skillsRequired: [] },
          flash: DIALS,
        }) as unknown as ProblemSlot
    ),
  } as unknown as SessionPart
}

/** Two counted first tries of Flash, the newest at `lastTry` */
function triesUpTo(lastTry: Date): SlotResult[] {
  return [0, 1].map(
    (i) =>
      ({
        slotId: `s${i}`,
        partNumber: 1,
        slotIndex: i,
        problem: { terms: [1, 2], answer: 3, skillsRequired: [] },
        studentAnswer: 3,
        isCorrect: i === 0,
        responseTimeMs: 4000,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        hadHelp: false,
        incorrectAttempts: 0,
        kind: 'first',
        round: 0,
        practiceOnly: false,
        timestamp: new Date(lastTry.getTime() - (1 - i) * 60_000),
        payload: { kind: 'arithmetic', presentation: 'flash_anzan', flash: DIALS },
      }) as unknown as SlotResult
  )
}

let seq = 0
async function insertPlan(
  playerId: string,
  status: SessionStatus,
  opts: { createdAt: Date; completedAt?: Date | null; lastTry?: Date | null; run?: FlashRun }
) {
  const id = `plan-${status}-${seq++}`
  await getCurrentEphemeralDb()
    .insert(schema.sessionPlans)
    .values({
      id,
      playerId,
      targetDurationMinutes: 6,
      estimatedProblemCount: 2,
      avgTimePerProblemSeconds: 20,
      gameBreakSettings: {
        enabled: false,
        maxDurationMinutes: 5,
        selectionMode: 'kid-chooses',
        selectedGame: null,
      },
      parts: [flashPart(opts.run ?? findingRunOf('first', DIALS, BOUNDS))],
      summary: {} as SessionPlan['summary'],
      masteredSkillIds: [],
      status,
      flowState: status === 'completed' ? 'completed' : 'practicing',
      flowUpdatedAt: opts.createdAt,
      flowVersion: 0,
      currentPartIndex: 0,
      results: opts.lastTry ? triesUpTo(opts.lastTry) : [],
      adjustments: [],
      createdAt: opts.createdAt,
      approvedAt: opts.createdAt,
      startedAt: opts.createdAt,
      completedAt: opts.completedAt ?? null,
    })
  return id
}

describe('the history query reads unfinished plans too (A49)', () => {
  let eph: EphemeralDbResult
  let playerId: string

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ playerId } = await createTestStudent(eph.db, 'flash-unfinished'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    eph.cleanup?.()
  })

  it('completed, abandoned and open plans with their status; never deleted, draft or approved', async () => {
    const done = await insertPlan(playerId, 'completed', {
      createdAt: DAY(1),
      completedAt: DAY(1, 11),
      lastTry: DAY(1, 10),
    })
    const left = await insertPlan(playerId, 'abandoned', {
      createdAt: DAY(2),
      completedAt: DAY(4),
      lastTry: DAY(2, 10),
    })
    const open = await insertPlan(playerId, 'in_progress', {
      createdAt: DAY(4),
      lastTry: DAY(4, 10),
    })
    for (const status of ['deleted', 'draft', 'approved'] as const) {
      await insertPlan(playerId, status, {
        createdAt: DAY(3),
        completedAt: DAY(3, 11),
        lastTry: DAY(3, 10),
      })
    }
    const other = (await createTestStudent(eph.db, 'someone-else')).playerId
    await insertPlan(other, 'abandoned', {
      createdAt: DAY(3),
      completedAt: DAY(3),
      lastTry: DAY(3),
    })

    const rows = await loadPacedHistoryRows(playerId)
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      [done, 'completed'],
      [open, 'in_progress'],
      [left, 'abandoned'],
    ])
    expect(flashHistoryOf(rows).map((s) => [s.at, s.finished])).toEqual([
      [DAY(4, 10).toISOString(), false],
      [DAY(2, 10).toISOString(), false],
      // Completed at 11:00, timed at its last Flash try (A50 §3)
      [DAY(1, 10).toISOString(), true],
    ])
    expect(flashLevelSessionsOf(rows).map((s) => s.sessionId)).toEqual([done])
  })

  it('unfinished plans never push a completed one out of the rows', async () => {
    const done = await insertPlan(playerId, 'completed', {
      createdAt: DAY(1),
      completedAt: DAY(1, 11),
      lastTry: DAY(1, 10),
    })
    for (let i = 0; i < 31; i++) {
      await insertPlan(playerId, 'abandoned', {
        createdAt: DAY(2, i % 24),
        completedAt: DAY(3),
        lastTry: null,
      })
    }
    const rows = await loadPacedHistoryRows(playerId)
    expect(rows.filter((r) => r.status === 'completed').map((r) => r.id)).toEqual([done])
    expect(rows.filter((r) => r.status === 'abandoned')).toHaveLength(30)
  })

  it('the start screen (still open) and the next session (its abandon) read the same start', async () => {
    const stopped = {
      ...findingRunOf('first', DIALS, BOUNDS),
      found: { numbers: true, perTermMs: false, sums: false },
      foothold: true,
    } as FlashRun
    await insertPlan(playerId, 'completed', {
      createdAt: DAY(1),
      completedAt: DAY(1, 11),
      lastTry: DAY(1, 10),
    })
    const open = await insertPlan(playerId, 'in_progress', {
      createdAt: DAY(2),
      lastTry: DAY(2, 10),
      run: stopped,
    })
    const now = DAY(5)
    const screen = flashHistoryOf(await loadPacedHistoryRows(playerId))
    await abandonSessionPlan(open)
    const rows = await loadPacedHistoryRows(playerId)
    expect(rows.find((r) => r.id === open)?.status).toBe('abandoned')
    const session = flashHistoryOf(rows)
    expect(session).toEqual(screen)
    const start = findingOf(session, null, BOUNDS, now)
    expect(findingOf(screen, null, BOUNDS, now)).toEqual(start)
    expect(start.reason).toBe('unfinished')
    expect(start.run.dials).toEqual(DIALS)
  })
})
