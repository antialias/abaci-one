/**
 * @vitest-environment node
 *
 * Read the abacus's planner through the host (K7, A28.7, A28.8), on
 * `EphemeralDatabase`: the flag; placement from arithmetic's
 * `facts.widestAnswerDigits`; the ladder over its own history query; the
 * nudge; looks-mastered; the part's content and its level.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SlotResult } from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import type { ReadAbacusPart } from '../content'
import { READ_ABACUS_LEVELS } from '../levels'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { on: true }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.read_abacus' ? { enabled: flagState.on, config: null } : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../plan/offers')
const { traceOf } = await import('../../../plan/trace')

const arithmetic = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})
const readAbacus = (settings?: unknown) => ({
  kind: 'read_abacus',
  presentation: 'static',
  share: 1,
  gameAfter: true,
  ...(settings !== undefined && { settings }),
})

function readPartOf(parts: readonly unknown[]): ReadAbacusPart {
  const part = parts.find((p) => (p as { kind?: string }).kind === 'read_abacus')
  if (!part) throw new Error('no read_abacus part')
  return part as ReadAbacusPart
}

describe("Read the abacus's planner (K7)", () => {
  let eph: EphemeralDbResult
  let n = 0
  let day = 1

  async function kid(): Promise<string> {
    const { playerId } = await createTestStudent(eph.db, `read-${++n}`)
    await eph.db.insert(schema.playerSkillMastery).values({
      playerId,
      skillId: 'basic.directAddition',
      isPracticing: true,
      practiceLevel: 'visual',
      lastHadHelp: false,
      createdAt: new Date(),
      lastPracticedAt: null,
    })
    return playerId
  }

  /** Build a session of the plan, answer its read_abacus items (`right` of them right), complete it */
  async function completedSession(playerId: string, right: number, settings?: unknown) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [readAbacus(settings)] },
      overrideProblemsPerPart: 10,
    })
    const part = readPartOf(plan.parts)
    const results = part.content.items.map(
      (item, i) =>
        ({
          slotId: item.itemId,
          partNumber: part.partNumber,
          slotIndex: i,
          studentAnswer: i < right ? item.value : item.value + 1,
          isCorrect: i < right,
          responseTimeMs: 2000,
          skillsExercised: [],
          usedOnScreenAbacus: false,
          timestamp: new Date(),
          hadHelp: false,
          incorrectAttempts: 0,
          kind: 'first',
          round: 0,
          practiceOnly: false,
          evidence: null,
          payload: { kind: 'read_abacus', item, level: part.content.level },
        }) as unknown as SlotResult
    )
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: new Date(Date.UTC(2026, 9, day++)), results })
      .where(eq(schema.sessionPlans.id, plan.id))
    return part.content.level
  }

  async function nextPart(playerId: string, settings?: unknown) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [readAbacus(settings)] },
    })
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, plan.id))
    return { part: readPartOf(plan.parts), plan }
  }

  beforeAll(() => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
  })

  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  beforeEach(() => {
    flagState.on = true
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  it('flag off: absent from /offers, a stored plan part sits out `off`', async () => {
    flagState.on = false
    const playerId = await kid()
    const offers = await getOffers(playerId)
    expect(offers.kinds.map((k) => k.kind)).not.toContain('read_abacus')
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), readAbacus()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(session.summary)!.satOut).toEqual([{ key: 'read_abacus:static', reason: 'off' }])
  })

  it('flag on: in /offers, ready, at level 1 of 6 with no arithmetic answer to place by', async () => {
    const playerId = await kid()
    const offers = await getOffers(playerId)
    const offer = offers.kinds.find((k) => k.key === 'read_abacus:static')
    expect(offer).toMatchObject({
      name: 'Read the abacus',
      emoji: '👀',
      family: 'abacus',
      sentence: 'See a number on the abacus and type it.',
      startingMinutes: 2,
      standing: { state: 'ready' },
      level: { level: 1, of: 6, label: '1 column', labels: READ_ABACUS_LEVELS.map((l) => l.label) },
      secondsPerItem: 12,
    })
  })

  it('a session: the part after arithmetic, its items at its level, the count from the pace', async () => {
    const playerId = await kid()
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [readAbacus(), arithmetic('abacus')] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'read_abacus'])
    const part = readPartOf(session.parts)
    expect(part.presentation).toBe('static')
    expect(part.content.level).toBe(1)
    // 5 minutes at 12 s an item
    expect(part.content.items).toHaveLength(25)
    for (const item of part.content.items) {
      expect(item.columns).toBe(1)
      expect(item.value).toBeGreaterThanOrEqual(1)
      expect(item.value).toBeLessThanOrEqual(9)
      expect(item.beads).toEqual([item.value])
      expect(item.skills).toEqual(['place.ones'])
    }
    const trace = traceOf(session.summary)!
    expect(trace.parts.find((p) => p.key === 'read_abacus:static')?.level).toMatchObject({
      level: 1,
      of: 6,
      label: '1 column',
    })
  })

  it("places by arithmetic's widest answer (min 4), through facts", async () => {
    const playerId = await kid()
    // An arithmetic session whose widest answer has three digits
    const arith = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [arithmetic('abacus')] },
    })
    const slot = (arith.parts[0] as { slots: Array<{ slotId: string; problem: unknown }> }).slots[0]
    await eph.db
      .update(schema.sessionPlans)
      .set({
        status: 'completed',
        completedAt: new Date(Date.UTC(2026, 9, day++)),
        results: [
          {
            slotId: slot.slotId,
            partNumber: 1,
            slotIndex: 0,
            problem: { terms: [100, 23], answer: 123, skillsRequired: ['basic.directAddition'] },
            studentAnswer: 123,
            isCorrect: true,
            responseTimeMs: 3000,
            skillsExercised: ['basic.directAddition'],
            usedOnScreenAbacus: false,
            timestamp: new Date(),
            hadHelp: false,
            incorrectAttempts: 0,
          } as unknown as SlotResult,
        ],
      })
      .where(eq(schema.sessionPlans.id, arith.id))
    const offers = await getOffers(playerId)
    expect(offers.kinds.find((k) => k.key === 'read_abacus:static')?.level?.level).toBe(3)
    expect((await nextPart(playerId)).part.content.level).toBe(3)
  })

  it('climbs at 9 of 10, holds at 8, drops at 5', async () => {
    const playerId = await kid()
    expect(await completedSession(playerId, 9)).toBe(1)
    expect((await nextPart(playerId)).part.content.level).toBe(2)
    expect(await completedSession(playerId, 8)).toBe(2)
    expect((await nextPart(playerId)).part.content.level).toBe(2)
    expect(await completedSession(playerId, 5)).toBe(2)
    expect((await nextPart(playerId)).part.content.level).toBe(1)
  })

  it('a nudge sets the level until a session after its `at` moves it', async () => {
    const playerId = await kid()
    await completedSession(playerId, 10)
    const nudge = { level: { level: 5, at: new Date(Date.UTC(2026, 9, day++)).toISOString() } }
    const { part } = await nextPart(playerId, nudge)
    expect(part.content.level).toBe(5)
    for (const item of part.content.items) expect(item.columns).toBe(4)
    // A session after the nudge at 5, 9 right: up to 6
    expect(await completedSession(playerId, 9, nudge)).toBe(5)
    expect((await nextPart(playerId, nudge)).part.content.level).toBe(6)
  })

  it('looks mastered after three sessions at the top (C45), and still runs', async () => {
    const playerId = await kid()
    const nudge = { level: { level: 6, at: new Date(Date.UTC(2026, 9, day++)).toISOString() } }
    for (let i = 0; i < 3; i++) expect(await completedSession(playerId, 7, nudge)).toBe(6)
    const offers = await getOffers(playerId)
    expect(offers.kinds.find((k) => k.key === 'read_abacus:static')?.standing).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
    const { plan } = await nextPart(playerId, nudge)
    expect(traceOf(plan.summary)!.standing['read_abacus:static']).toMatchObject({
      state: 'looks-mastered',
    })
  })
})
