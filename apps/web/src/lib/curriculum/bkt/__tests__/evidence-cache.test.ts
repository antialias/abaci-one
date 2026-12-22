/**
 * @vitest-environment node
 *
 * The practice picker's evidence through the cache: a repeat read takes nothing
 * from the session rows, and a row that was written since is read again. The
 * writes go through `row-cas.ts`, as every one in the app does; its version
 * step is what retires a cached copy.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SlotResult } from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { setPlanFields } from '../../row-cas'
import { readEvidenceCache } from '../evidence-cache'
import { batchGetRecentBktEvidence } from '../evidence-query'

const fake = vi.hoisted(() => ({
  store: new Map<string, string>(),
  up: true,
  mget: null as null | ((keys: string[]) => Promise<(string | null)[]>),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('@/lib/redis', () => ({
  isRedisAvailable: () => fake.up,
  getRedisClient: () => ({
    mget: (keys: string[]) =>
      fake.mget ? fake.mget(keys) : Promise.resolve(keys.map((key) => fake.store.get(key) ?? null)),
    pipeline: () => ({
      set: (key: string, value: string) => fake.store.set(key, value),
      exec: () => Promise.resolve([]),
    }),
  }),
}))

function answer(skill: string, overrides: Partial<SlotResult> = {}): SlotResult {
  return {
    slotId: `slot-${skill}`,
    partNumber: 1,
    slotIndex: 0,
    problem: { terms: [1, 2], skillIds: [skill] } as never,
    studentAnswer: 3,
    isCorrect: true,
    responseTimeMs: 5_000,
    skillsExercised: [skill],
    usedOnScreenAbacus: false,
    timestamp: new Date('2026-01-01T12:00:00Z'),
    hadHelp: false,
    incorrectAttempts: 0,
    ...overrides,
  }
}

describe('batchGetRecentBktEvidence through the cache', () => {
  let ephemeralDb: EphemeralDbResult
  let playerId: string

  async function insertSession(id: string, results: SlotResult[]) {
    await getCurrentEphemeralDb()
      .insert(schema.sessionPlans)
      .values({
        id,
        playerId,
        status: 'completed',
        parts: [{ partNumber: 1, type: 'linear', slots: [] } as never],
        results,
        completedAt: new Date('2026-01-01T13:00:00Z'),
        targetDurationMinutes: 12,
        estimatedProblemCount: results.length,
        avgTimePerProblemSeconds: 5,
        summary: { parts: [] } as never,
      })
  }

  const read = async () => (await batchGetRecentBktEvidence([playerId])).get(playerId) ?? []
  const skills = async () => (await read()).map((item) => item.evidence?.skills[0]).sort()

  /** Change a row behind the cache's back, so a read that shows it came from the row. */
  const rewriteWithoutVersion = (id: string, results: SlotResult[]) =>
    ephemeralDb.sqlite
      .prepare('UPDATE session_plans SET results = ? WHERE id = ?')
      .run(JSON.stringify(results), id)

  beforeEach(async () => {
    fake.store.clear()
    fake.up = true
    fake.mget = null
    ephemeralDb = createEphemeralDatabase()
    setCurrentEphemeralDb(ephemeralDb.db)
    playerId = (await createTestStudent(ephemeralDb.db, 'cached')).playerId
    await insertSession('first', [answer('a'), answer('b', { isCorrect: false })])
  })

  afterEach(() => {
    setCurrentEphemeralDb(null)
    ephemeralDb.cleanup()
  })

  it('answers a repeat read from the cache, exactly as the rows did', async () => {
    const fromRows = await read()
    expect(fromRows).toHaveLength(2)
    rewriteWithoutVersion('first', [])
    expect(await read()).toEqual(fromRows)
  })

  it('reads only the sessions it has not seen', async () => {
    await read()
    rewriteWithoutVersion('first', [])
    await insertSession('second', [answer('c')])
    expect(await skills()).toEqual(['a', 'b', 'c'])
  })

  it('shows a correction, a voided answer and a removed session at once', async () => {
    await read()

    await setPlanFields('first', { results: [answer('a'), answer('b', { isCorrect: true })] })
    expect((await read()).every((item) => item.isCorrect)).toBe(true)

    await setPlanFields('first', {
      results: [answer('a'), answer('b', { voided: true } as Partial<SlotResult>)],
    })
    expect(await skills()).toEqual(['a'])

    await setPlanFields('first', { status: 'deleted' })
    expect(await skills()).toEqual([])
  })

  it.each([
    ['is down', () => void (fake.up = false)],
    ['fails', () => void (fake.mget = () => Promise.reject(new Error('gone')))],
    ['never answers', () => void (fake.mget = () => new Promise(() => {}))],
  ])('reads the rows when Redis %s', async (_name, breakRedis) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    breakRedis()
    expect(await skills()).toEqual(['a', 'b'])
  })

  it('keeps what came in time when a large read runs past its deadline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const keys = Array.from({ length: 250 }, (_, index) => `key-${index}`)
    let asked = 0
    fake.mget = (batch) => {
      asked += 1
      return asked === 3 ? new Promise(() => {}) : Promise.resolve(batch.map((key) => `of ${key}`))
    }
    const found = await readEvidenceCache(keys)
    expect(found.size).toBe(200)
    expect(found.get('key-150')).toBe('of key-150')
  })
})
