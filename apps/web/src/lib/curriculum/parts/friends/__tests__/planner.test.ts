/**
 * @vitest-environment node
 *
 * Friends of 5 and 10's planner through the host (K9, A28.7, A28.8,
 * A34.1), on `EphemeralDatabase`: the flag; the targets from arithmetic's
 * `facts.practisingSkillIds`; the ladder over its own history (a timeout a
 * wrong first try); looks-mastered and a new target taking it back.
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
import { type FriendsPart, friendsAnswerOf } from '../content'
import { FRIENDS_LEVELS } from '../levels'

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
    key === 'practice_kinds.friends' ? { enabled: flagState.on, config: null } : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../plan/offers')
const { traceOf } = await import('../../../plan/trace')

const KEY = 'friends:quickfire'
const arithmetic = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})
const friends = (settings?: unknown) => ({
  kind: 'friends',
  presentation: 'quickfire',
  share: 1,
  gameAfter: true,
  ...(settings !== undefined && { settings }),
})

function friendsPartOf(parts: readonly unknown[]): FriendsPart {
  const part = parts.find((p) => (p as { kind?: string }).kind === 'friends')
  if (!part) throw new Error('no friends part')
  return part as FriendsPart
}

describe("Friends of 5 and 10's planner (K9)", () => {
  let eph: EphemeralDbResult
  let n = 0
  let day = 1

  async function practise(playerId: string, skillId: string) {
    await eph.db.insert(schema.playerSkillMastery).values({
      playerId,
      skillId,
      isPracticing: true,
      practiceLevel: 'visual',
      lastHadHelp: false,
      createdAt: new Date(),
      lastPracticedAt: null,
    })
  }

  async function kid(skillIds: string[] = ['fiveComplements.4=5-1']): Promise<string> {
    const { playerId } = await createTestStudent(eph.db, `friends-${++n}`)
    await practise(playerId, 'basic.directAddition')
    for (const id of skillIds) await practise(playerId, id)
    return playerId
  }

  /** A completed session of the part: `right` first tries right, the rest timed out */
  async function completedSession(playerId: string, right: number, settings?: unknown) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [friends(settings)] },
      overrideProblemsPerPart: 10,
    })
    const part = friendsPartOf(plan.parts)
    const results = part.content.items.map((item, i) => {
      const answered = i < right
      return {
        slotId: item.itemId,
        partNumber: part.partNumber,
        slotIndex: i,
        studentAnswer: answered ? friendsAnswerOf(item) : 0,
        isCorrect: answered,
        responseTimeMs: 2000,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        timestamp: new Date(),
        hadHelp: false,
        incorrectAttempts: 0,
        kind: 'first',
        round: 0,
        outcome: answered ? 'answered' : 'timeout',
        practiceOnly: false,
        evidence: null,
        payload: {
          kind: 'friends',
          presentation: 'quickfire',
          item: { target: item.target, shown: item.shown },
          level: part.content.level,
          limitMs: null,
        },
      } as unknown as SlotResult
    })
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
      plan: { parts: [friends(settings)] },
    })
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, plan.id))
    return friendsPartOf(plan.parts)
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
    expect(offers.kinds.map((k) => k.kind)).not.toContain('friends')
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), friends()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(session.summary)!.satOut).toEqual([{ key: KEY, reason: 'off' }])
  })

  it('flag on, no friends skill: offered as not yet, with C54; a plan with it sits it out', async () => {
    const playerId = await kid([])
    const offer = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(offer?.standing).toEqual({
      state: 'not-yet',
      reason: 'opens when a friends-of-5 or friends-of-10 skill is in practice.',
      code: 'not-ready',
    })
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), friends()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
  })

  it('flag on: in /offers, ready, at level 1 of 3 (C53, C55)', async () => {
    const playerId = await kid()
    const offer = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(offer).toMatchObject({
      name: 'Friends of 5 and 10',
      family: 'abacus',
      sentence: 'Quick facts: what goes with a number to make 5 or 10.',
      startingMinutes: 2,
      standing: { state: 'ready' },
      level: {
        level: 1,
        of: 3,
        label: 'No clock',
        labels: ['No clock', '5 seconds each', '3 seconds each'],
      },
      secondsPerItem: 5,
    })
    expect(FRIENDS_LEVELS.map((l) => l.label)).toEqual(offer?.level?.labels)
  })

  it('a session: after arithmetic, its items from the targets in practice', async () => {
    const playerId = await kid(['fiveComplements.4=5-1', 'tenComplementsSub.-3=+7-10'])
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [friends(), arithmetic('abacus')] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'friends'])
    const part = friendsPartOf(session.parts)
    expect(part.content.level).toBe(1)
    expect(part.content.targets).toEqual([5, 10])
    // 5 minutes at 5 s an item
    expect(part.content.items).toHaveLength(60)
    expect(new Set(part.content.items.map((i) => i.target))).toEqual(new Set([5, 10]))
  })

  it('climbs at 9 of 10; a timeout is a wrong first try: drops at 5', async () => {
    const playerId = await kid()
    expect(await completedSession(playerId, 9)).toBe(1)
    expect((await nextPart(playerId)).content.level).toBe(2)
    expect(await completedSession(playerId, 8)).toBe(2)
    expect((await nextPart(playerId)).content.level).toBe(2)
    expect(await completedSession(playerId, 5)).toBe(2)
    expect((await nextPart(playerId)).content.level).toBe(1)
  })

  it('looks mastered after three sessions at level 3 drilling every target; a new target takes it back', async () => {
    const playerId = await kid()
    const nudge = { level: { level: 3, at: new Date(Date.UTC(2026, 9, day++)).toISOString() } }
    for (let i = 0; i < 2; i++) expect(await completedSession(playerId, 7, nudge)).toBe(3)
    const standing = async () =>
      (await getOffers(playerId)).kinds.find((k) => k.key === KEY)?.standing
    // two is not three
    expect(await standing()).toEqual({ state: 'ready' })
    expect(await completedSession(playerId, 7, nudge)).toBe(3)
    expect(await standing()).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
    // friends of 10 joins the kid's practice: not drilled yet, so ready again
    await practise(playerId, 'tenComplements.9=10-1')
    expect(await standing()).toEqual({ state: 'ready' })
  })
})
