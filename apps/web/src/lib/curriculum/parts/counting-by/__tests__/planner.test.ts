/**
 * @vitest-environment node
 *
 * Counting by's planner through the host (counting by CB4, CB6, T5), on
 * `EphemeralDatabase`: the flag; not yet without a skill in practice, ready
 * with one; placement 1/2/3 from arithmetic's `facts.practisingSkillIds`;
 * the level's labels and the pace; a session's part; the ladder over its
 * own history; looks mastered after three sessions at the top; the
 * outline's count is the built part's, for any kid at any level.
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
import { cueHolds, expectedOf } from '../chain'
import type { CountingPart } from '../content'
import { COUNTING_LEVELS, COUNTING_STEPS } from '../levels'
import { countingKind } from '../server'
import { ALL_SKILLS } from './helpers'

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
    key === 'practice_kinds.counting_by' ? { enabled: flagState.on, config: null } : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../plan/offers')
const { traceOf } = await import('../../../plan/trace')
const { countingPlanner } = await import('../planner')

const KEY = 'counting_by:chain'
const LABELS = COUNTING_LEVELS.map((l) => l.label)
const arithmetic = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})
const counting = (settings?: unknown) => ({
  kind: 'counting_by',
  presentation: 'chain',
  share: 1,
  gameAfter: true,
  ...(settings !== undefined && { settings }),
})

function countingPartOf(parts: readonly unknown[]): CountingPart {
  const part = parts.find((p) => (p as { kind?: string }).kind === 'counting_by')
  if (!part) throw new Error('no counting part')
  return part as CountingPart
}

describe("Counting by's planner (CB10 PR 1)", () => {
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

  async function kid(skillIds: string[] = ['basic.directAddition']): Promise<string> {
    const { playerId } = await createTestStudent(eph.db, `counting-${++n}`)
    for (const id of skillIds) await practise(playerId, id)
    return playerId
  }

  /** A completed session of the part: `right` first tries right, the rest wrong */
  async function completedSession(playerId: string, right: number, settings?: unknown) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [counting(settings)] },
      overrideProblemsPerPart: 10,
    })
    const part = countingPartOf(plan.parts)
    const results = part.content.items.map((item, i) => {
      const answer = expectedOf(part.content.runs[item.run], item) + (i < right ? 0 : 1)
      const snap = countingKind.snapshotOf!(part.content, item.itemId, {
        outcome: 'answered',
        answer,
        payload: { kind: 'counting_by' },
      })!
      return {
        ...snap.fields,
        itemId: item.itemId,
        partNumber: part.partNumber,
        isCorrect: i < right,
        responseTimeMs: 30_000,
        timestamp: new Date(),
        hadHelp: false,
        incorrectAttempts: 0,
        tryId: `t-${plan.id}-${i}`,
        kind: 'first',
        round: 0,
        outcome: 'answered',
        answer,
        practiceOnly: false,
        evidence: null,
        payload: snap.payload,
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
      plan: { parts: [counting(settings)] },
    })
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, plan.id))
    return countingPartOf(plan.parts)
  }

  const offerOf = async (playerId: string) =>
    (await getOffers(playerId)).kinds.find((k) => k.key === KEY)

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
    expect((await getOffers(playerId)).kinds.map((k) => k.kind)).not.toContain('counting_by')
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), counting()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(session.summary)!.satOut).toEqual([{ key: KEY, reason: 'off' }])
  })

  it('flag on, no skill in practice: not yet, with C64', async () => {
    const playerId = await kid([])
    expect((await offerOf(playerId))?.standing).toEqual({
      state: 'not-yet',
      reason: 'opens when an abacus skill is in practice.',
      code: 'not-ready',
    })
  })

  it('flag on: offered, ready, at level 1 of 10 with the labels (C63, C77, C83) and its pace', async () => {
    const playerId = await kid()
    const offer = await offerOf(playerId)
    expect(offer).toMatchObject({
      name: 'Counting by',
      family: 'abacus',
      sentence: 'Keep adding the same number on your abacus and check in when you pass a target.',
      startingMinutes: 3,
      standing: { state: 'ready' },
      level: { level: 1, of: 10, label: 'By 1s and 10s', labels: LABELS },
      // 5 additions × 6 s + 8 s for the check-in
      secondsPerItem: 38,
    })
    expect(LABELS).toEqual([
      'By 1s and 10s',
      'By 2s and 5s',
      'By 3s and 4s',
      'By 6s to 9s',
      'Counting down',
      'Counting down, big steps',
      'Add 1 to 10',
      'Take 1 to 10 back',
      'Add 1 to 20 and on',
      'Add 1 to 100',
    ])
  })

  it('placement: 2 with a five complement in practice, 3 with a ten complement', async () => {
    const five = await kid(['basic.directAddition', 'fiveComplements.4=5-1'])
    expect((await offerOf(five))?.level).toMatchObject({ level: 2, label: 'By 2s and 5s' })
    const ten = await kid([
      'basic.directAddition',
      'fiveComplements.4=5-1',
      'tenComplements.9=10-1',
    ])
    expect((await offerOf(ten))?.level).toMatchObject({ level: 3, label: 'By 3s and 4s' })
    // Only a subtraction complement: level 1
    const sub = await kid(['basic.directSubtraction', 'fiveComplementsSub.-4=-5+1'])
    expect((await offerOf(sub))?.level).toMatchObject({ level: 1 })
  })

  it('a session: after arithmetic, a playable chain with the pace and the kid’s rods', async () => {
    const playerId = await kid(['basic.directAddition', 'fiveComplements.4=5-1'])
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [counting(), arithmetic('abacus')] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'counting_by'])
    const part = countingPartOf(session.parts)
    expect(part.presentation).toBe('chain')
    expect(part.content.level).toBe(2)
    expect(part.content.secondsPerAddition).toBe(6)
    expect(part.content.items.length).toBeGreaterThan(0)
    expect(countingKind.isPlayable(part.content)).toBe(true)
    for (const item of part.content.items) {
      expect(cueHolds(part.content.runs[item.run], item)).toBe(true)
    }
  })

  it('climbs at 9 of 10 clean stretches; drops at 5', async () => {
    // Every skill, so the full ten stretches fit inside them; placed at 3
    const playerId = await kid([...ALL_SKILLS])
    expect(await completedSession(playerId, 9)).toBe(3)
    expect((await nextPart(playerId)).content.level).toBe(4)
    expect(await completedSession(playerId, 8)).toBe(4)
    expect((await nextPart(playerId)).content.level).toBe(4)
    expect(await completedSession(playerId, 5)).toBe(4)
    expect((await nextPart(playerId)).content.level).toBe(3)
  })

  it('looks mastered after three sessions at level 10', async () => {
    const playerId = await kid([...ALL_SKILLS])
    const nudge = { level: { level: 10, at: new Date(Date.UTC(2026, 9, day++)).toISOString() } }
    for (let i = 0; i < 2; i++) expect(await completedSession(playerId, 7, nudge)).toBe(10)
    expect((await offerOf(playerId))?.standing).toEqual({ state: 'ready' })
    expect(await completedSession(playerId, 7, nudge)).toBe(10)
    expect((await offerOf(playerId))?.standing).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
  })
})

describe('the outline and the part agree', () => {
  it('the outline names as many stretches as the part holds, for a basic, an every-skill and a factless kid', async () => {
    const kids = {
      basic: { practisingSkillIds: ['basic.directAddition', 'basic.heavenBead'] },
      every: { practisingSkillIds: [...ALL_SKILLS] },
      none: {},
    }
    const ctx = { history: [] }
    for (const [name, facts] of Object.entries(kids)) {
      for (let level = 1; level <= COUNTING_STEPS; level++) {
        for (const minutes of [1, 3, 10]) {
          const spec = {
            part: counting(),
            firstPartNumber: 1,
            minutes,
            fraction: 1,
            level: { level, of: COUNTING_STEPS, label: '', labels: [] },
          }
          const request = { facts } as unknown as Parameters<typeof countingPlanner.plan>[2]
          const [outline] = countingPlanner.outline(spec, ctx, request)
          const [built] = await countingPlanner.plan(spec, ctx, request)
          expect(built.content.items, `${name} level ${level} ${minutes} min`).toHaveLength(
            outline.problemCount
          )
          expect(countingKind.isPlayable(built.content)).toBe(true)
        }
      }
    }
  })
})
